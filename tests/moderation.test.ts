import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ADMIN_REENTRY_PASSCODE,
  ModerationService,
  isBlockCurrentlyActive,
  sanitizeUnblockRequestForPublic,
} from '../src/server/moderationServer.ts';

function createTempModerationService(): { svc: ModerationService; filePath: string } {
  const filePath = path.join(
    os.tmpdir(),
    `novaos-mod-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`
  );
  const svc = new ModerationService(filePath);
  return { svc, filePath };
}

test('hard_block, soft_block, messaging_block support indefinite and timed frames', () => {
  const { svc, filePath } = createTempModerationService();
  try {
    const hard = svc.issueBlock({
      type: 'hard_block',
      targetClientId: 'usr_alpha',
      targetUsername: 'alpha_user',
      durationMode: 'indefinite',
      reason: 'Severe abuse',
    });
    assert.equal(hard.durationMode, 'indefinite');
    assert.equal(hard.expiresAt, null);

    const timedMsg = svc.issueBlock({
      type: 'messaging_block',
      targetClientId: 'usr_beta',
      targetUsername: 'beta_user',
      durationMode: 'timed',
      durationMinutes: 15,
      reason: 'Spamming channels',
    });
    assert.equal(timedMsg.durationMode, 'timed');
    assert.equal(timedMsg.durationMinutes, 15);
    assert.ok(timedMsg.expiresAt !== null);

    const soft = svc.issueBlock({
      type: 'soft_block',
      targetClientId: 'usr_gamma',
      durationMode: 'timed',
      durationMinutes: 30,
      reason: 'Cooldown restriction',
    });

    const beforeExpiry = (timedMsg.expiresAt as number) - 1000;
    const afterExpiry = (timedMsg.expiresAt as number) + 1000;

    const alphaEval = svc.evaluateAccess({ clientId: 'usr_alpha', now: beforeExpiry });
    assert.ok(alphaEval.hardBlocked);
    assert.equal(alphaEval.hardBlocked?.id, hard.id);

    const betaActiveEval = svc.evaluateAccess({ clientId: 'usr_beta', now: beforeExpiry });
    assert.ok(betaActiveEval.messagingBlocked);
    assert.equal(isBlockCurrentlyActive(timedMsg, beforeExpiry), true);

    const betaExpiredEval = svc.evaluateAccess({ clientId: 'usr_beta', now: afterExpiry });
    assert.equal(betaExpiredEval.messagingBlocked, null);
    assert.equal(isBlockCurrentlyActive(timedMsg, afterExpiry), false);

    const gammaEval = svc.evaluateAccess({ clientId: 'usr_gamma', now: beforeExpiry });
    assert.ok(gammaEval.softBlocked);
    assert.equal(gammaEval.softBlocked?.id, soft.id);
  } finally {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
});

test('username_violation blacklists bad handle, forces rename, and resolves on compliant handle', () => {
  const { svc, filePath } = createTempModerationService();
  try {
    const blk = svc.issueBlock({
      type: 'username_violation',
      targetClientId: 'usr_violator',
      targetUsername: 'bad_handle_99',
      durationMode: 'indefinite',
      reason: 'Inappropriate username',
      blacklistUsername: true,
    });
    assert.equal(blk.type, 'username_violation');

    // Old username is blocked by exact rule too
    assert.ok(svc.checkUsernameRule('BAD_HANDLE_99'));

    const evalBefore = svc.evaluateAccess({
      clientId: 'usr_violator',
      username: 'bad_handle_99',
    });
    assert.equal(evalBefore.requiresRename, true);
    assert.ok(evalBefore.usernameViolation);

    // Add substring rule
    svc.addUsernameRule({
      pattern: 'bannedword',
      matchType: 'contains',
      reason: 'Contains forbidden substring',
    });
    assert.ok(svc.checkUsernameRule('my_bannedword_1'));
    assert.equal(svc.resolveUsernameViolation('usr_violator', 'my_bannedword_1'), false);

    // Resolve with compliant username
    assert.equal(svc.resolveUsernameViolation('usr_violator', 'clean_alex'), true);
    const evalAfter = svc.evaluateAccess({
      clientId: 'usr_violator',
      username: 'clean_alex',
    });
    assert.equal(evalAfter.requiresRename, false);
    assert.equal(evalAfter.usernameViolation, null);
  } finally {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
});

test('IP matching and revocation work cleanly', () => {
  const { svc, filePath } = createTempModerationService();
  try {
    const blk = svc.issueBlock({
      type: 'hard_block',
      targetClientId: 'usr_one',
      targetIp: '203.0.113.42',
      matchIp: true,
      durationMode: 'indefinite',
      reason: 'IP ban',
    });

    // Different clientId on same IP gets matched
    const altEval = svc.evaluateAccess({
      clientId: 'usr_alt_session',
      ipAddress: '203.0.113.42',
    });
    assert.ok(altEval.hardBlocked);
    assert.equal(altEval.hardBlocked?.id, blk.id);

    svc.revokeBlock(blk.id, 'RootAdmin');
    const afterRevoke = svc.evaluateAccess({
      clientId: 'usr_alt_session',
      ipAddress: '203.0.113.42',
    });
    assert.equal(afterRevoke.hardBlocked, null);
  } finally {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
});

test('buildGlobalUsersDirectory aggregates telemetry, messages, support, and moderation targets', () => {
  const { svc, filePath } = createTempModerationService();
  try {
    svc.issueBlock({
      type: 'messaging_block',
      targetClientId: 'usr_chat',
      targetUsername: 'chat_user',
      durationMode: 'indefinite',
    });
    svc.issueBlock({
      type: 'hard_block',
      targetUsername: 'prebanned_name',
      targetIp: '198.51.100.9',
      matchIp: true,
      durationMode: 'timed',
      durationMinutes: 60,
    });

    const dir = svc.buildGlobalUsersDirectory({
      telemetryDirectory: {
        users: [
          {
            clientId: 'usr_tel',
            username: 'telemetry_alice',
            emails: ['alice@example.com'],
            location: {
              city: 'Honolulu',
              region: 'HI',
              country: 'US',
              lat: 21.3,
              lon: -157.8,
              accuracyMeters: 20,
              timezone: 'Pacific/Honolulu',
              source: 'gps',
              updatedAt: 1000,
            },
            locationHistory: [],
            ipAddress: '10.0.0.5',
            userAgent: 'UA',
            language: 'en-US',
            platform: 'MacIntel',
            screenResolution: '1920x1080',
            cookiesConsent: 'allowed',
            locationConsent: 'allowed',
            isAdmin: false,
            isGuest: false,
            firstSeenAt: 1000,
            lastSeenAt: 2000,
            visitCount: 4,
            online: true,
          },
        ],
      },
      registeredChatUsers: [
        {
          clientId: 'usr_chat',
          handle: 'chat_user',
          statusText: 'Online',
          handleLocked: true,
          online: false,
        },
      ],
      supportRequests: [
        {
          id: 'REQ-1',
          clientId: 'usr_sup',
          username: 'support_bob',
          contactEmail: 'bob@example.com',
          category: 'General',
          subject: 'Help',
          message: 'Please help',
          status: 'open',
          createdAt: 1500,
          updatedAt: 1500,
          replies: [],
        },
      ],
    });

    assert.equal(dir.stats.totalUsers, 4);
    assert.equal(dir.stats.onlineNow, 1);
    assert.equal(dir.stats.hardBlocked, 1);
    assert.equal(dir.stats.messagingBlocked, 1);

    const chatEntry = dir.users.find((u) => u.clientId === 'usr_chat');
    assert.equal(chatEntry?.effectiveStatus, 'messaging_blocked');

    const prebanned = dir.users.find((u) => u.username === 'prebanned_name');
    assert.equal(prebanned?.effectiveStatus, 'hard_blocked');
    assert.ok(prebanned?.sources.includes('Moderation'));
  } finally {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
});

test('multi-clientId matching, explicitHardBlocked flag, and unblock request lifecycle work cleanly', () => {
  const { svc, filePath } = createTempModerationService();
  try {
    const blk = svc.issueBlock({
      type: 'hard_block',
      targetClientId: 'usr_tel_1',
      targetUsername: 'locked_user',
      targetIp: '198.51.100.77',
      matchIp: true,
      durationMode: 'indefinite',
      reason: 'Violation of policy',
    });

    // IP-only match (admin sharing NAT IP) is hardBlocked=true, explicitHardBlocked=false
    const ipCollateral = svc.evaluateAccess({
      clientIds: ['usr_admin_other'],
      username: 'other_admin',
      ipAddress: '198.51.100.77',
    });
    assert.ok(ipCollateral.hardBlocked);
    assert.equal(ipCollateral.explicitHardBlocked, false);

    // Multi-clientId match (legacy telemetry ID + chat ID) triggers explicitHardBlocked=true
    const explicitEval = svc.evaluateAccess({
      clientIds: ['usr_chat_2', 'usr_tel_1'],
      username: 'locked_user',
      ipAddress: '198.51.100.77',
    });
    assert.ok(explicitEval.hardBlocked);
    assert.equal(explicitEval.explicitHardBlocked, true);

    // Submit unblock request while blocked
    const sub1 = svc.submitUnblockRequest({
      clientIds: ['usr_chat_2', 'usr_tel_1'],
      username: 'locked_user',
      ipAddress: '198.51.100.77',
      requesterEmail: 'user@example.com',
      appealMessage: 'Please review my account, I will follow all rules.',
    });
    assert.equal(sub1.updated, false);
    assert.equal(sub1.request.status, 'pending');
    assert.equal(sub1.request.blockId, blk.id);

    // Updating existing pending appeal reuses same ticket
    const sub2 = svc.submitUnblockRequest({
      clientIds: ['usr_tel_1'],
      username: 'locked_user',
      appealMessage: 'Updated appeal: accidental spam.',
    });
    assert.equal(sub2.updated, true);
    assert.equal(sub2.request.id, sub1.request.id);

    // Caller sees only their own requests
    const mine = svc.listUnblockRequests({ clientIds: ['usr_tel_1'] });
    assert.equal(mine.length, 1);
    assert.equal(mine[0].appealMessage, 'Updated appeal: accidental spam.');

    // Deny first, then approve a fresh appeal
    const denied = svc.resolveUnblockRequest({
      id: sub1.request.id,
      decision: 'denied',
      adminNote: 'Wait 24 hours first.',
      reviewedBy: 'ModOne',
    });
    assert.equal(denied?.status, 'denied');
    assert.equal(denied?.adminNote, 'Wait 24 hours first.');
    assert.ok(svc.evaluateAccess({ clientId: 'usr_tel_1' }).hardBlocked);

    const sub3 = svc.submitUnblockRequest({
      clientId: 'usr_tel_1',
      username: 'locked_user',
      appealMessage: 'Requesting second review after waiting.',
    });
    assert.equal(sub3.updated, false);

    const approved = svc.resolveUnblockRequest({
      id: sub3.request.id,
      decision: 'approved',
      adminNote: 'Unblocked after review.',
      reviewedBy: 'ModOne',
    });
    assert.equal(approved?.status, 'approved');

    // Block should now be automatically revoked
    const afterApprove = svc.evaluateAccess({
      clientIds: ['usr_tel_1'],
      username: 'locked_user',
      ipAddress: '198.51.100.77',
    });
    assert.equal(afterApprove.hardBlocked, null);
  } finally {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
});

test('Bureaucrat Wikipedia auth, exclusive adminship issuance/revocation, and adminGrantStatus work cleanly', () => {
  const { svc, filePath } = createTempModerationService();
  try {
    // Only exact password 'Wikipedia' issues a valid Bureaucrat token
    assert.equal(svc.verifyBureaucratPasswordAndIssueToken('iolani'), null);
    assert.equal(svc.verifyBureaucratPasswordAndIssueToken('wikipedia'), null);
    const token = svc.verifyBureaucratPasswordAndIssueToken('Wikipedia');
    assert.ok(token && token.startsWith('brc_'));
    assert.equal(svc.isValidBureaucratToken(token), true);

    // Before grant, adminGrantStatus is 'none'
    const initial = svc.evaluateAccess({ clientId: 'usr_reg_1', username: 'RegularMod' });
    assert.equal(initial.adminGrantStatus, 'none');
    assert.equal(initial.isIssuedAdmin, false);

    // Bureaucrat grants adminship
    const issued = svc.grantAdminship({
      targetClientId: 'usr_reg_1',
      targetUsername: 'RegularMod',
      grantedBy: 'Bureaucrat',
    });
    assert.equal(issued.alreadyActive, false);

    const grantedEval = svc.evaluateAccess({ clientId: 'usr_reg_1', username: 'RegularMod' });
    assert.equal(grantedEval.adminGrantStatus, 'active');
    assert.equal(grantedEval.isIssuedAdmin, true);

    // Regular admin can still issue blocks (separate from Bureaucrat adminship issuance)
    const blk = svc.issueBlock({
      type: 'hard_block',
      targetClientId: 'usr_bad_1',
      targetUsername: 'BadActor',
      durationMode: 'indefinite',
      reason: 'Blocked by RegularMod',
      issuedBy: 'RegularMod',
    });
    assert.equal(blk.issuedBy, 'RegularMod');
    assert.ok(svc.evaluateAccess({ clientId: 'usr_bad_1' }).hardBlocked);

    // Bureaucrat revokes adminship -> status becomes 'revoked'
    const rev = svc.revokeAdminship({
      targetClientId: 'usr_reg_1',
      targetUsername: 'RegularMod',
      revokedBy: 'Bureaucrat',
    });
    assert.equal(rev.revokedCount, 1);

    const revokedEval = svc.evaluateAccess({ clientId: 'usr_reg_1', username: 'RegularMod' });
    assert.equal(revokedEval.adminGrantStatus, 'revoked');
    assert.equal(revokedEval.isIssuedAdmin, false);

    // Locking Bureaucrat invalidates the token
    assert.equal(svc.revokeBureaucratToken(token), true);
    assert.equal(svc.isValidBureaucratToken(token), false);
  } finally {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
});

test('blocking admin name is hidden from public evaluations and appeals but visible to admins', () => {
  const { svc, filePath } = createTempModerationService();
  try {
    svc.issueBlock({
      type: 'hard_block',
      targetClientId: 'usr_hidden_1',
      targetUsername: 'blocked_target',
      durationMode: 'indefinite',
      reason: 'Policy breach',
      issuedBy: 'SecretAdminAlice',
    });
    svc.issueBlock({
      type: 'username_violation',
      targetClientId: 'usr_hidden_2',
      targetUsername: 'bad_name_hidden',
      durationMode: 'indefinite',
      reason: 'Inappropriate handle',
      issuedBy: 'SecretAdminBob',
      blacklistUsername: true,
    });

    // Public evaluateAccess (default includeAdminIdentity = false) hides issuedBy & createdBy
    const pubHard = svc.evaluateAccess({ clientId: 'usr_hidden_1' });
    assert.equal(pubHard.hardBlocked?.issuedBy, 'Administrator');
    assert.equal(pubHard.activeBlocks[0]?.issuedBy, 'Administrator');

    const pubRule = svc.evaluateAccess({
      clientId: 'usr_hidden_2',
      username: 'bad_name_hidden',
    });
    assert.equal(pubRule.usernameViolation?.issuedBy, 'Administrator');
    assert.equal(pubRule.usernameRuleViolation?.createdBy, 'Administrator');

    // Admin includeAdminIdentity = true & Admin Global Users Directory retain real admin name
    const adminHard = svc.evaluateAccess({
      clientId: 'usr_hidden_1',
      includeAdminIdentity: true,
    });
    assert.equal(adminHard.hardBlocked?.issuedBy, 'SecretAdminAlice');

    const dir = svc.buildGlobalUsersDirectory({
      telemetryDirectory: { users: [] },
      registeredChatUsers: [],
      supportRequests: [],
    });
    const targetEntry = dir.users.find((u) => u.clientId === 'usr_hidden_1');
    assert.equal(targetEntry?.activeBlocks[0]?.issuedBy, 'SecretAdminAlice');

    // Public unblock request sanitization hides reviewedBy
    const sub = svc.submitUnblockRequest({
      clientId: 'usr_hidden_1',
      username: 'blocked_target',
      appealMessage: 'Please lift this block.',
    });
    const resolved = svc.resolveUnblockRequest({
      id: sub.request.id,
      decision: 'denied',
      adminNote: 'Stay blocked.',
      reviewedBy: 'SecretAdminAlice',
    });
    assert.equal(resolved?.reviewedBy, 'SecretAdminAlice');
    const pubReq = sanitizeUnblockRequestForPublic(resolved!);
    assert.equal(pubReq.reviewedBy, 'Administrator');
  } finally {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
});

test('partial_block unions apps/capabilities, supports timed expiry, and enforces validation', () => {
  const { svc, filePath } = createTempModerationService();
  try {
    assert.throws(
      () =>
        svc.issueBlock({
          type: 'partial_block',
          targetUsername: 'Jordan',
          durationMode: 'indefinite',
          blockedApps: [],
          blockedCapabilities: [],
        }),
      /at least one app or capability/i
    );

    const p1 = svc.issueBlock({
      type: 'partial_block',
      targetUsername: 'Jordan',
      durationMode: 'indefinite',
      reason: 'Browser restricted',
      issuedBy: 'AdminOne',
      blockedApps: ['browser'],
      blockedCapabilities: ['web_browsing'],
    });
    const p2 = svc.issueBlock({
      type: 'partial_block',
      targetClientId: 'usr_jordan_1',
      durationMode: 'timed',
      durationMinutes: 10,
      reason: 'Messaging send cooldown',
      issuedBy: 'AdminTwo',
      blockedApps: ['shop'],
      blockedCapabilities: ['messaging_send', 'file_uploads'],
    });

    const beforeExpiry = (p2.expiresAt as number) - 1000;
    const afterExpiry = (p2.expiresAt as number) + 1000;

    // Matching via synthetic clientId name:<username> + clientId unions apps & capabilities across scopes
    const evalActive = svc.evaluateAccess({
      clientIds: ['name:jordan', 'usr_jordan_1'],
      username: 'Jordan',
      now: beforeExpiry,
    });
    assert.ok(evalActive.partialBlocked);
    assert.equal(evalActive.explicitPartialBlocked, true);
    assert.deepEqual(evalActive.blockedApps.sort(), ['browser', 'shop']);
    assert.deepEqual(
      evalActive.blockedCapabilities.sort(),
      ['file_uploads', 'messaging_send', 'web_browsing']
    );
    // Blocking admin identity stays hidden on public evaluation
    assert.equal(evalActive.partialBlocked?.issuedBy, 'Administrator');

    const evalExpiredSecond = svc.evaluateAccess({
      clientId: 'usr_jordan_1',
      username: 'Jordan',
      now: afterExpiry,
    });
    assert.ok(evalExpiredSecond.partialBlocked);
    assert.equal(evalExpiredSecond.partialBlocked?.id, p1.id);
    assert.deepEqual(evalExpiredSecond.blockedApps, ['browser']);
    assert.deepEqual(evalExpiredSecond.blockedCapabilities, ['web_browsing']);

    // Appeal works on partial_block
    const appeal = svc.submitUnblockRequest({
      clientId: 'usr_jordan_1',
      username: 'Jordan',
      appealMessage: 'Please re-enable Nova Surf for class research.',
    });
    assert.equal(appeal.request.blockType, 'partial_block');
  } finally {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
});

test('explicit target matching for all block types + remote control commands redact issuer & validate', () => {
  const { svc, filePath } = createTempModerationService();
  try {
    svc.issueBlock({
      type: 'username_violation',
      targetClientId: 'usr_any_admin',
      targetUsername: 'AdminTarget',
      targetIp: '198.51.100.200',
      matchIp: true,
      durationMode: 'indefinite',
      reason: 'Forced rename test',
      issuedBy: 'SuperMod',
      blacklistUsername: false,
    });
    svc.issueBlock({
      type: 'messaging_block',
      targetUsername: 'AdminTarget',
      durationMode: 'indefinite',
      reason: 'Muted in chat',
      issuedBy: 'SuperMod',
    });

    const targeted = svc.evaluateAccess({
      clientId: 'usr_any_admin',
      username: 'AdminTarget',
      ipAddress: '198.51.100.200',
    });
    assert.equal(targeted.explicitUsernameViolation, true);
    assert.equal(targeted.explicitMessagingBlocked, true);
    assert.equal(targeted.requiresRename, true);

    assert.throws(
      () =>
        svc.issueRemoteControl({
          action: 'open_app',
          targetUsername: 'AdminTarget',
        }),
      /app must be selected/i
    );
    assert.throws(
      () =>
        svc.issueRemoteControl({
          action: 'send_notice',
          targetUsername: 'AdminTarget',
          message: '   ',
        }),
      /notice message cannot be empty/i
    );

    const cmd1 = svc.issueRemoteControl({
      action: 'send_notice',
      targetClientId: 'usr_any_admin',
      targetIp: '198.51.100.200',
      message: 'Please wrap up your session.',
      issuedBy: 'SecretController',
    });
    const cmd2 = svc.issueRemoteControl({
      action: 'set_theme',
      targetUsername: 'AdminTarget',
      theme: 'dark',
      issuedBy: 'SecretController',
    });
    assert.equal(cmd1.issuedBy, 'SecretController');

    const evalWithCmds = svc.evaluateAccess({
      clientId: 'usr_any_admin',
      username: 'AdminTarget',
    });
    assert.equal(evalWithCmds.remoteCommands?.length, 2);
    for (const c of evalWithCmds.remoteCommands || []) {
      assert.equal(c.issuedBy, 'Administrator');
      assert.equal(c.targetIp, null);
    }

    const dir = svc.buildGlobalUsersDirectory({
      telemetryDirectory: { users: [] },
      registeredChatUsers: [],
      supportRequests: [],
    });
    assert.ok(dir.stats.messagingBlocked >= 1);
  } finally {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
});

test('Blocked admin re-entry requires exact W1kipedia password', () => {
  const { svc, filePath } = createTempModerationService();
  try {
    assert.equal(ADMIN_REENTRY_PASSCODE, 'W1kipedia');
    assert.equal(svc.verifyAdminReentryPasscode('W1kipedia'), true);
    assert.equal(svc.verifyAdminReentryPasscode('iolani'), false);
    assert.equal(svc.verifyAdminReentryPasscode('Wikipedia'), false);
    assert.equal(svc.verifyAdminReentryPasscode('w1kipedia'), false);
    assert.equal(svc.verifyAdminReentryPasscode(''), false);

    // Block targeting an admin can be revoked cleanly after verifying W1kipedia
    const adminBlock = svc.issueBlock({
      type: 'hard_block',
      targetClientId: 'usr_admin_self',
      targetUsername: 'AdminUser',
      durationMode: 'indefinite',
      reason: 'Self-test block on admin',
      issuedBy: 'AdminUser',
    });
    assert.equal(svc.evaluateAccess({ clientId: 'usr_admin_self' }).explicitHardBlocked, true);
    assert.equal(svc.verifyAdminReentryPasscode('W1kipedia'), true);
    const revoked = svc.revokeBlock(adminBlock.id, 'AdminUser');
    assert.ok(revoked);
    assert.equal(svc.evaluateAccess({ clientId: 'usr_admin_self' }).hardBlocked, null);
  } finally {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
});


