import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { MessagesHub } from '../src/server/messagesServer.ts';
import { userDirectoryService } from '../src/server/userDirectoryServer.ts';
import { ModerationService } from '../src/server/moderationServer.ts';
import { supportService } from '../src/server/supportServer.ts';
import { containsProhibitedUsernameWord } from '../src/shared/usernameProfanity.ts';
import { validateUsernameCandidate } from '../src/services/cookieService.ts';

function createTempModerationService(): { svc: ModerationService; filePath: string } {
  const filePath = path.join(
    os.tmpdir(),
    `novaos-acct-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`
  );
  const svc = new ModerationService(filePath);
  return { svc, filePath };
}

test('MessagesHub adminRenameAccount validates and updates profile handle authoritatively', () => {
  const hub = new MessagesHub();
  const testCid = `usr_rename_test_${Date.now()}`;

  // Register initial username
  const lockRes = hub.lockUsernameForClient(testCid, 'OriginalName');
  assert.equal(lockRes.ok, true);
  assert.equal(hub.getLockedUsername(testCid), 'OriginalName');

  // Attempt invalid rename (< 3 chars)
  const invalidShort = hub.adminRenameAccount(testCid, 'ab');
  assert.equal(invalidShort.ok, false);

  // Attempt invalid rename (bad characters)
  const invalidChars = hub.adminRenameAccount(testCid, 'Bad Name With Spaces!');
  assert.equal(invalidChars.ok, false);

  // Attempt invalid rename (generic User-1234)
  const invalidGeneric = hub.adminRenameAccount(testCid, 'User-A1B2');
  assert.equal(invalidGeneric.ok, false);

  // Successful admin rename
  const renameRes = hub.adminRenameAccount(testCid, 'AuthoritativeRenamed');
  assert.equal(renameRes.ok, true);
  assert.equal(hub.getLockedUsername(testCid), 'AuthoritativeRenamed');
});

test('MessagesHub adminDeleteAccount purges profile and userLogout releases handle lock', () => {
  const hub = new MessagesHub();
  const testCid = `usr_del_test_${Date.now()}`;

  // Register username
  hub.lockUsernameForClient(testCid, 'TargetToDelete');
  assert.equal(hub.getLockedUsername(testCid), 'TargetToDelete');

  // Admin delete account
  const delRes = hub.adminDeleteAccount(testCid);
  assert.equal(delRes, true);
  assert.equal(hub.getLockedUsername(testCid), null);

  // Register new client and test logout
  const logoutCid = `usr_logout_test_${Date.now()}`;
  hub.lockUsernameForClient(logoutCid, 'UserToLogOut');
  assert.equal(hub.getLockedUsername(logoutCid), 'UserToLogOut');

  hub.userLogout(logoutCid);
  assert.equal(hub.getLockedUsername(logoutCid), null);
});

test('UserDirectoryService renameUserRecord and deleteRecord synchronize accurately', () => {
  const testCid = `usr_dir_sync_${Date.now()}`;

  userDirectoryService.recordTelemetry({
    clientId: testCid,
    username: 'InitialDirUser',
    email: 'test@example.com',
  });

  const renameOk = userDirectoryService.renameUserRecord(testCid, 'RenamedDirUser');
  assert.equal(renameOk, true);

  const agg1 = userDirectoryService.getAggregatedDirectory();
  const foundUser = agg1.users.find((u) => u.clientId === testCid);
  assert.ok(foundUser);
  assert.equal(foundUser.username, 'RenamedDirUser');

  const delOk = userDirectoryService.deleteRecord(testCid);
  assert.equal(delOk, true);

  const agg2 = userDirectoryService.getAggregatedDirectory();
  const deletedUser = agg2.users.find((u) => u.clientId === testCid);
  assert.equal(deletedUser, undefined);
});

test('ModerationService renameUserTargets and markAccountDeleted synchronize targets and tombstones', () => {
  const { svc, filePath } = createTempModerationService();
  try {
    const testCid = 'usr_mod_sync_1';
    svc.issueBlock({
      type: 'soft_block',
      targetClientId: testCid,
      targetUsername: 'OldName',
      durationMode: 'indefinite',
      reason: 'Rule review',
    });

    svc.renameUserTargets(testCid, 'NewName');
    const blocks = svc.listBlocks();
    const matchedBlock = blocks.find((b) => b.targetClientId === testCid);
    assert.ok(matchedBlock);
    assert.equal(matchedBlock.targetUsername, 'NewName');

    assert.equal(svc.isAccountDeleted(testCid), false);
    svc.markAccountDeleted(testCid);
    assert.equal(svc.isAccountDeleted(testCid), true);

    // Verify deleted blocks, appeals, and admin grants are physically purged
    const blocksAfterDel = svc.listBlocks();
    const delBlock = blocksAfterDel.find((b) => b.targetClientId === testCid);
    assert.equal(delBlock, undefined);
    assert.equal(svc.evaluateAccess({ clientId: testCid }).accountDeleted, true);

    // Clearing deletion tombstone on re-registration
    svc.clearAccountDeleted(testCid);
    assert.equal(svc.isAccountDeleted(testCid), false);
    assert.equal(svc.evaluateAccess({ clientId: testCid }).accountDeleted, false);
  } finally {
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {}
  }
});

test('Username profanity filter blocks bad words, leetspeak, and obfuscation while allowing innocent names', () => {
  // Blocked profanity & obfuscations
  assert.equal(containsProhibitedUsernameWord('fuck_you'), true);
  assert.equal(containsProhibitedUsernameWord('f.u.c.k'), true);
  assert.equal(containsProhibitedUsernameWord('fuuuuuck99'), true);
  assert.equal(containsProhibitedUsernameWord('sh1t_post'), true);
  assert.equal(containsProhibitedUsernameWord('b1tchBoy'), true);
  assert.equal(containsProhibitedUsernameWord('a55hole'), true);
  assert.equal(containsProhibitedUsernameWord('BigDick99'), true);
  assert.equal(containsProhibitedUsernameWord('n199er'), true);

  // Clean names should not trigger false positives (Scunthorpe check)
  assert.equal(containsProhibitedUsernameWord('HelloWorld'), false);
  assert.equal(containsProhibitedUsernameWord('ClassicUser'), false);
  assert.equal(containsProhibitedUsernameWord('AnalyticsPro'), false);
  assert.equal(containsProhibitedUsernameWord('Assistant_1'), false);
  assert.equal(containsProhibitedUsernameWord('DocumentReader'), false);
  assert.equal(containsProhibitedUsernameWord('GrapeSoda'), false);
  assert.equal(containsProhibitedUsernameWord('Michelle_99'), false);

  // Client validateUsernameCandidate integration
  const badRes = validateUsernameCandidate('sh1t_user');
  assert.equal(badRes.ok, false);
  const okRes = validateUsernameCandidate('Classic_Alex');
  assert.equal(okRes.ok, true);

  // Server ModerationService & MessagesHub integration
  const { svc, filePath } = createTempModerationService();
  try {
    const rule = svc.checkUsernameRule('B1tch_Admin');
    assert.ok(rule);
    assert.equal(rule.id, 'builtin_profanity_filter');
    assert.equal(svc.evaluateAccess({ username: 'B1tch_Admin' }).requiresRename, true);
    assert.equal(svc.checkUsernameRule('ClassicUser'), null);
  } finally {
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {}
  }

  const hub = new MessagesHub();
  const cid = `usr_prof_test_${Date.now()}`;
  const lockedBad = hub.lockUsernameForClient(cid, 'f_u_c_k_99');
  assert.equal(lockedBad.ok, false);

  const lockedGood = hub.lockUsernameForClient(cid, 'CleanAccount99');
  assert.equal(lockedGood.ok, true);

  const renameBad = hub.adminRenameAccount(cid, 'sh1thead');
  assert.equal(renameBad.ok, false);
  assert.equal(hub.getLockedUsername(cid), 'CleanAccount99');
});

test('Usernames allow spaces while normalizing whitespace and blocking spaced profanity', () => {
  const spacedOk = validateUsernameCandidate('Jane Doe');
  assert.equal(spacedOk.ok, true);
  if (spacedOk.ok) assert.equal(spacedOk.username, 'Jane Doe');

  const multiSpace = validateUsernameCandidate('  Alex   Chen  ');
  assert.equal(multiSpace.ok, true);
  if (multiSpace.ok) assert.equal(multiSpace.username, 'Alex Chen');

  const spacesOnly = validateUsernameCandidate('     ');
  assert.equal(spacesOnly.ok, false);

  const dotsOnly = validateUsernameCandidate('... ...');
  assert.equal(dotsOnly.ok, false);

  const spacedBadWord = validateUsernameCandidate('f u c k');
  assert.equal(spacedBadWord.ok, false);

  const hub = new MessagesHub();
  const cid = `usr_space_${Date.now()}`;
  const locked = hub.lockUsernameForClient(cid, 'Jane   Doe');
  assert.equal(locked.ok, true);
  if (locked.ok) assert.equal(locked.username, 'Jane Doe');

  const renamed = hub.adminRenameAccount(cid, 'Class Monitor');
  assert.equal(renamed.ok, true);
  assert.equal(hub.getLockedUsername(cid), 'Class Monitor');
});

test('Full user deletion purges directory, support tickets, moderation records, and global log', () => {
  const { svc, filePath } = createTempModerationService();
  const cid = `usr_full_purge_${Date.now()}`;
  const uname = 'Purge Target';

  try {
    userDirectoryService.recordTelemetry({
      clientId: cid,
      username: uname,
      email: 'purge@example.com',
      ipAddress: '10.0.0.55',
    });

    const supRes = supportService.createRequest({
      clientId: cid,
      username: uname,
      contactEmail: 'purge@example.com',
      subject: 'Need help',
      message: 'Please test deletion cleanup',
    });
    assert.ok(supRes.id);

    svc.issueBlock({
      type: 'hard_block',
      targetClientId: cid,
      targetUsername: uname,
      durationMode: 'indefinite',
      reason: 'Temporary test block',
    });
    svc.grantAdminship({ targetClientId: cid, targetUsername: uname, grantedBy: 'Bureaucrat' });

    const hub = new MessagesHub();
    hub.lockUsernameForClient(cid, uname);

    // Execute full deletion cascade
    hub.adminDeleteAccount(cid, uname);
    supportService.deleteRequestsForTarget(cid, uname);
    userDirectoryService.deleteRecord(cid, uname);
    svc.markAccountDeleted(cid, uname);

    assert.equal(hub.getLockedUsername(cid), null);
    assert.equal(
      supportService.listRequests({ isAdmin: true }).requests.some((r) => r.clientId === cid),
      false
    );

    const dir = svc.buildGlobalUsersDirectory({
      telemetryDirectory: userDirectoryService.getAggregatedDirectory({
        registeredChatUsers: hub.getAdminOverview().registeredUsers,
        supportRequests: supportService.listRequests({ isAdmin: true }).requests,
      }),
      registeredChatUsers: hub.getAdminOverview().registeredUsers,
      supportRequests: supportService.listRequests({ isAdmin: true }).requests,
    });

    assert.equal(
      dir.users.some((u) => u.clientId === cid || u.username === uname),
      false
    );
    assert.equal(dir.blocks.some((b) => b.targetClientId === cid), false);
    assert.equal(svc.evaluateAdminGrantStatus({ clientId: cid, username: uname }), 'none');
  } finally {
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {}
  }
});
