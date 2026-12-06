import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GlobalSuggestionsService } from '../src/server/globalSuggestionsServer.ts';

function createTempSuggestionsService(): {
  svc: GlobalSuggestionsService;
  filePath: string;
} {
  const filePath = path.join(
    os.tmpdir(),
    `novaos-sug-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`
  );
  const svc = new GlobalSuggestionsService(filePath);
  return { svc, filePath };
}

test('globalSuggestionsService creates anonymous suggestions with zero stored PII and toggles unlinkable votes', () => {
  const { svc, filePath } = createTempSuggestionsService();
  try {
    const created = svc.createSuggestion({
      title: 'Add dark slate wallpaper pack',
      body: 'Would love minimalist high-contrast desktop wallpapers.',
      category: 'UI & Design',
      voterKey: 'voter_secret_token_a',
    });

    assert.ok(created.id.startsWith('SUG-'));
    assert.equal(created.votes, 1);
    assert.equal(created.hasVoted, true);
    assert.equal(created.status, 'open');

    // Verify stored JSON contains no PII or raw voter key
    const persistedRaw = fs.readFileSync(filePath, 'utf8');
    assert.equal(persistedRaw.includes('voter_secret_token_a'), false);
    assert.equal(persistedRaw.includes('username'), false);
    assert.equal(persistedRaw.includes('ipAddress'), false);

    // Second voter upvotes
    const votedB = svc.toggleVote(created.id, 'voter_secret_token_b');
    assert.equal(votedB?.votes, 2);
    assert.equal(votedB?.hasVoted, true);

    // Voter A toggles off
    const unvotedA = svc.toggleVote(created.id, 'voter_secret_token_a');
    assert.equal(unvotedA?.votes, 1);
    assert.equal(unvotedA?.hasVoted, false);
  } finally {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
});

test('globalSuggestionsService handles comments, filtering, sorting, and admin moderation', () => {
  const { svc, filePath } = createTempSuggestionsService();
  try {
    const s1 = svc.createSuggestion({
      title: 'Keyboard shortcut to tile windows',
      body: 'Pressing Alt+Left / Alt+Right to snap windows cleanly.',
      category: 'Features',
      voterKey: 'v1',
    });
    const s2 = svc.createSuggestion({
      title: 'Fix audio crackle in Synth',
      body: 'Occasional click when switching waveforms rapidly.',
      category: 'Bugs',
      voterKey: 'v1',
    });

    svc.toggleVote(s2.id, 'v2');
    svc.addComment(s1.id, { text: 'Agree, split-screen snapping helps!', isAdmin: false });
    svc.addComment(s1.id, { text: 'Scheduled for next release.', isAdmin: true });

    const topSorted = svc.listSuggestions({ sort: 'top' });
    assert.equal(topSorted.suggestions[0].id, s2.id);

    const discussedSorted = svc.listSuggestions({ sort: 'discussed' });
    assert.equal(discussedSorted.suggestions[0].id, s1.id);
    assert.equal(discussedSorted.suggestions[0].comments[0].authorLabel, 'Anonymous');
    assert.equal(discussedSorted.suggestions[0].comments[1].authorLabel, 'Administrator');

    svc.updateModeration(s1.id, {
      status: 'planned',
      pinned: true,
      adminNote: 'Targeted for Q3 desktop update.',
    });
    const pinnedFirst = svc.listSuggestions({ sort: 'top' });
    assert.equal(pinnedFirst.suggestions[0].id, s1.id);
    assert.equal(pinnedFirst.suggestions[0].status, 'planned');
    assert.equal(pinnedFirst.suggestions[0].adminNote, 'Targeted for Q3 desktop update.');

    const deleted = svc.deleteSuggestion(s2.id);
    assert.equal(deleted, true);
    assert.equal(svc.listSuggestions().counts.total, 1);
  } finally {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
});
