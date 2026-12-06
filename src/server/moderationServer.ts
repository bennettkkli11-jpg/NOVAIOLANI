import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import type { UserDirectoryRecord } from './userDirectoryServer.ts';
import type { SupportRequestRecord } from './supportServer.ts';
import { findProhibitedUsernameWord } from '../shared/usernameProfanity.ts';
import {
  ALL_PARTIAL_CAPABILITIES,
  PARTIAL_CAPABILITY_META,
  type ModerationBlockType,
  type ModerationDurationMode,
  type PartialCapability,
  type ModerationBlockRecord,
  type RemoteControlActionType,
  type RemoteControlCommand,
  type TrueAdminLevel,
  type TrueAdminVerification,
} from '../shared/moderationTypes.ts';
import {
  syncModerationBlockToFirestore,
  listModerationBlocksFromFirestore,
  deleteModerationBlockFromFirestore,
} from './firestoreVaultBridge.ts';

export {
  ALL_PARTIAL_CAPABILITIES,
  PARTIAL_CAPABILITY_META,
  type ModerationBlockType,
  type ModerationDurationMode,
  type PartialCapability,
  type ModerationBlockRecord,
  type RemoteControlActionType,
  type RemoteControlCommand,
  type TrueAdminLevel,
  type TrueAdminVerification,
};

export interface BlockedUsernameRule {
  id: string;
  pattern: string;
  matchType: 'exact' | 'contains';
  reason: string;
  createdBy: string;
  createdAt: number;
}

export type UnblockRequestStatus = 'pending' | 'approved' | 'denied';

export interface UnblockRequestRecord {
  id: string;
  blockId: string | null;
  blockType: ModerationBlockType | null;
  targetClientId: string | null;
  targetUsername: string | null;
  targetIp: string | null;
  blockReasonSnapshot: string;
  requesterClientId: string | null;
  requesterUsername: string;
  requesterEmail: string;
  appealMessage: string;
  status: UnblockRequestStatus;
  adminNote: string;
  reviewedBy: string | null;
  reviewedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface AdminGrantRecord {
  id: string;
  targetClientId: string | null;
  targetUsername: string | null;
  grantedBy: string;
  grantedAt: number;
  revokedAt: number | null;
  revokedBy: string | null;
}

export interface AccessEvaluationResult {
  clientId: string | null;
  username: string | null;
  hardBlocked: ModerationBlockRecord | null;
  softBlocked: ModerationBlockRecord | null;
  partialBlocked: ModerationBlockRecord | null;
  blockedApps: string[];
  blockedCapabilities: PartialCapability[];
  usernameViolation: ModerationBlockRecord | null;
  messagingBlocked: ModerationBlockRecord | null;
  usernameRuleViolation: BlockedUsernameRule | null;
  activeBlocks: ModerationBlockRecord[];
  explicitHardBlocked: boolean;
  explicitSoftBlocked: boolean;
  explicitPartialBlocked: boolean;
  explicitUsernameViolation: boolean;
  explicitMessagingBlocked: boolean;
  requiresRename: boolean;
  forcedHandle: string | null;
  isIssuedAdmin: boolean;
  adminGrantStatus: 'active' | 'revoked' | 'none';
  isTrueAdmin?: boolean;
  trueAdminLevel?: TrueAdminLevel;
  randomAccessEnabled?: boolean;
  accountDeleted?: boolean;
  remoteCommands: RemoteControlCommand[];
  checkedAt: number;
}

export interface GlobalUserEntry {
  clientId: string;
  username: string;
  emails: string[];
  ipAddress: string;
  locationSummary: string;
  timezone: string;
  platform: string;
  language: string;
  isOnline: boolean;
  isAdmin: boolean;
  isGuest: boolean;
  handleLocked: boolean;
  chatStatus?: string;
  visitCount: number;
  firstSeenAt: number;
  lastSeenAt: number;
  sources: string[];
  activeBlocks: ModerationBlockRecord[];
  effectiveStatus:
    | 'active'
    | 'hard_blocked'
    | 'soft_blocked'
    | 'partial_blocked'
    | 'username_violation'
    | 'messaging_blocked';
}

interface PersistedModerationStore {
  version: 1;
  blocks: ModerationBlockRecord[];
  usernameRules: BlockedUsernameRule[];
  unblockRequests?: UnblockRequestRecord[];
  adminGrants?: AdminGrantRecord[];
  bureaucratTokens?: string[];
  deletedAccounts?: string[];
}

const DATA_FILE = path.resolve(process.cwd(), '.novaos-moderation.json');
const MAX_STORED_BLOCKS = 2000;
const MAX_USERNAME_RULES = 500;
const MAX_UNBLOCK_REQUESTS = 1000;
const MAX_ADMIN_GRANTS = 500;
const MAX_BUREAUCRAT_TOKENS = 50;
const BUREAUCRAT_PASSCODE = process.env.NOVAOS_BUREAUCRAT_PASSCODE || 'Wikipedia';
export const ADMIN_REENTRY_PASSCODE = process.env.NOVAOS_ADMIN_REENTRY_PASSCODE || 'W1kipedia';

export function isValidBlockType(val: unknown): val is ModerationBlockType {
  return (
    val === 'hard_block' ||
    val === 'soft_block' ||
    val === 'partial_block' ||
    val === 'username_violation' ||
    val === 'messaging_block'
  );
}

const VALID_PARTIAL_CAPABILITY_SET = new Set<string>(ALL_PARTIAL_CAPABILITIES);

export function sanitizeBlockedApps(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const clean = String(item || '').trim().slice(0, 48);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
      if (out.length >= 50) break;
    }
  }
  return out;
}

export function sanitizeBlockedCapabilities(raw: unknown): PartialCapability[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<PartialCapability>();
  const out: PartialCapability[] = [];
  for (const item of raw) {
    const clean = String(item || '').trim() as PartialCapability;
    if (VALID_PARTIAL_CAPABILITY_SET.has(clean) && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
      if (out.length >= 20) break;
    }
  }
  return out;
}

export function isValidRemoteControlAction(val: unknown): val is RemoteControlActionType {
  return (
    val === 'close_all_windows' ||
    val === 'close_app' ||
    val === 'open_app' ||
    val === 'force_logout' ||
    val === 'send_notice' ||
    val === 'set_theme'
  );
}

export function sanitizeBlockForPublic(block: ModerationBlockRecord): ModerationBlockRecord {
  return {
    ...block,
    issuedBy: 'Administrator',
    revokedBy: block.revokedBy ? 'Administrator' : null,
    targetIp: null,
  };
}

export function sanitizeRemoteCommandForPublic(cmd: RemoteControlCommand): RemoteControlCommand {
  return {
    ...cmd,
    issuedBy: 'Administrator',
    targetIp: null,
  };
}

export function sanitizeRuleForPublic(rule: BlockedUsernameRule): BlockedUsernameRule {
  return {
    ...rule,
    createdBy: 'Administrator',
  };
}

export function sanitizeUnblockRequestForPublic(
  request: UnblockRequestRecord
): UnblockRequestRecord {
  return {
    ...request,
    reviewedBy: request.reviewedBy ? 'Administrator' : null,
  };
}

export function isBlockCurrentlyActive(
  block: ModerationBlockRecord,
  now: number = Date.now()
): boolean {
  if (block.revokedAt && block.revokedAt <= now) return false;
  if (block.resolvedAt && block.resolvedAt <= now) return false;
  if (block.durationMode === 'timed' && block.expiresAt !== null && block.expiresAt <= now) {
    return false;
  }
  return true;
}

export class ModerationService {
  private blocks: ModerationBlockRecord[] = [];
  private usernameRules: BlockedUsernameRule[] = [];
  private unblockRequests: UnblockRequestRecord[] = [];
  private adminGrants: AdminGrantRecord[] = [];
  private bureaucratTokens: Set<string> = new Set();
  private deletedAccounts: Set<string> = new Set();
  private remoteCommands: RemoteControlCommand[] = [];
  private dataFile: string;
  private firestoreEnabled: boolean;
  private lastFirestoreSyncAt = 0;
  private firestoreSyncInFlight: Promise<void> | null = null;

  constructor(dataFile: string = DATA_FILE) {
    this.dataFile = dataFile;
    this.firestoreEnabled = dataFile === DATA_FILE;
    this.load();
    if (this.firestoreEnabled) {
      void this.hydrateFromFirestore(true);
    }
  }

  private syncBlockToCloud(block: ModerationBlockRecord) {
    if (!this.firestoreEnabled) return;
    void syncModerationBlockToFirestore(block);
  }

  private deleteBlockFromCloud(blockId: string) {
    if (!this.firestoreEnabled) return;
    void deleteModerationBlockFromFirestore(blockId);
  }

  public async hydrateFromFirestore(force = false): Promise<void> {
    if (!this.firestoreEnabled) return;
    const now = Date.now();
    if (!force && now - this.lastFirestoreSyncAt < 10_000) return;
    if (this.firestoreSyncInFlight) return this.firestoreSyncInFlight;

    this.firestoreSyncInFlight = (async () => {
      try {
        const remote = await listModerationBlocksFromFirestore();
        this.lastFirestoreSyncAt = Date.now();
        if (!remote || remote.length === 0) return;

        const byId = new Map(this.blocks.map((b) => [b.id, b]));
        let changed = false;
        for (const rb of remote) {
          if (!isValidBlockType(rb.type)) continue;
          const record: ModerationBlockRecord = {
            id: rb.id,
            type: rb.type,
            targetClientId: rb.targetClientId,
            targetUsername: rb.targetUsername,
            targetIp: rb.targetIp,
            matchIp: rb.matchIp,
            durationMode: rb.durationMode,
            durationMinutes: rb.durationMinutes,
            reason: rb.reason,
            issuedBy: rb.issuedBy,
            createdAt: rb.createdAt,
            expiresAt: rb.expiresAt,
            revokedAt: rb.revokedAt,
            revokedBy: rb.revokedBy,
            forcedHandle: rb.forcedHandle ?? null,
            resolvedAt: rb.resolvedAt ?? null,
            blockedApps: sanitizeBlockedApps(rb.blockedApps),
            blockedCapabilities: sanitizeBlockedCapabilities(rb.blockedCapabilities),
          };
          const existing = byId.get(record.id);
          if (!existing) {
            this.blocks.push(record);
            changed = true;
          } else {
            if (!existing.revokedAt && record.revokedAt) {
              existing.revokedAt = record.revokedAt;
              existing.revokedBy = record.revokedBy;
              changed = true;
            }
            if (!existing.resolvedAt && record.resolvedAt) {
              existing.resolvedAt = record.resolvedAt;
              changed = true;
            }
          }
        }
        if (changed) {
          this.blocks.sort((a, b) => b.createdAt - a.createdAt);
          this.blocks = this.blocks.slice(0, MAX_STORED_BLOCKS);
          this.save();
        }
      } catch {
        // non-fatal when running outside Cloud Run metadata environment
      } finally {
        this.firestoreSyncInFlight = null;
      }
    })();
    return this.firestoreSyncInFlight;
  }

  private load() {
    try {
      if (!fs.existsSync(this.dataFile)) return;
      const raw = fs.readFileSync(this.dataFile, 'utf8');
      const parsed = JSON.parse(raw) as PersistedModerationStore;
      if (Array.isArray(parsed.blocks)) {
        this.blocks = parsed.blocks.filter((b) => b && b.id && isValidBlockType(b.type));
      }
      if (Array.isArray(parsed.usernameRules)) {
        this.usernameRules = parsed.usernameRules.filter((r) => r && r.id && r.pattern);
      }
      if (Array.isArray(parsed.unblockRequests)) {
        this.unblockRequests = parsed.unblockRequests.filter(
          (u) => u && u.id && typeof u.appealMessage === 'string'
        );
      }
      if (Array.isArray(parsed.adminGrants)) {
        this.adminGrants = parsed.adminGrants.filter(
          (g) => g && g.id && (g.targetClientId || g.targetUsername)
        );
      }
      if (Array.isArray(parsed.bureaucratTokens)) {
        this.bureaucratTokens = new Set(
          parsed.bureaucratTokens.filter((t) => typeof t === 'string' && t.startsWith('brc_'))
        );
      }
      if (Array.isArray(parsed.deletedAccounts)) {
        this.deletedAccounts = new Set(
          parsed.deletedAccounts.filter((s) => typeof s === 'string' && s.trim())
        );
      }
    } catch {
      this.blocks = [];
      this.usernameRules = [];
      this.unblockRequests = [];
      this.adminGrants = [];
      this.bureaucratTokens = new Set();
      this.deletedAccounts = new Set();
    }
  }

  private save() {
    try {
      const payload: PersistedModerationStore = {
        version: 1,
        blocks: this.blocks.slice(0, MAX_STORED_BLOCKS),
        usernameRules: this.usernameRules.slice(0, MAX_USERNAME_RULES),
        unblockRequests: this.unblockRequests.slice(0, MAX_UNBLOCK_REQUESTS),
        adminGrants: this.adminGrants.slice(0, MAX_ADMIN_GRANTS),
        bureaucratTokens: Array.from(this.bureaucratTokens).slice(-MAX_BUREAUCRAT_TOKENS),
        deletedAccounts: Array.from(this.deletedAccounts).slice(-1000),
      };
      const tmp = `${this.dataFile}.tmp.${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tmp, this.dataFile);
    } catch (err) {
      console.error('[Moderation] Failed to persist moderation store:', err);
    }
  }

  public clearAllForTesting() {
    this.blocks = [];
    this.usernameRules = [];
    this.unblockRequests = [];
    this.adminGrants = [];
    this.bureaucratTokens.clear();
    this.deletedAccounts.clear();
    this.remoteCommands = [];
    this.save();
  }

  public addUsernameRule(input: {
    pattern: string;
    matchType?: 'exact' | 'contains';
    reason?: string;
    createdBy?: string;
  }): BlockedUsernameRule {
    const cleanPattern = String(input.pattern || '').trim().slice(0, 48);
    if (!cleanPattern) {
      throw new Error('Username pattern cannot be empty.');
    }
    const matchType: 'exact' | 'contains' = input.matchType === 'contains' ? 'contains' : 'exact';
    const existing = this.usernameRules.find(
      (r) => r.pattern.toLowerCase() === cleanPattern.toLowerCase() && r.matchType === matchType
    );
    if (existing) {
      existing.reason = String(input.reason || existing.reason).trim().slice(0, 240);
      this.save();
      return existing;
    }

    const rule: BlockedUsernameRule = {
      id: `unr_${crypto.randomBytes(6).toString('hex')}`,
      pattern: cleanPattern,
      matchType,
      reason: String(input.reason || 'Blocked for username policy violation').trim().slice(0, 240),
      createdBy: String(input.createdBy || 'Admin').trim().slice(0, 48),
      createdAt: Date.now(),
    };
    this.usernameRules.unshift(rule);
    this.usernameRules = this.usernameRules.slice(0, MAX_USERNAME_RULES);
    this.save();
    return rule;
  }

  public removeUsernameRule(id: string): boolean {
    const before = this.usernameRules.length;
    this.usernameRules = this.usernameRules.filter((r) => r.id !== id);
    const changed = this.usernameRules.length !== before;
    if (changed) this.save();
    return changed;
  }

  public listUsernameRules(): BlockedUsernameRule[] {
    return [...this.usernameRules];
  }

  public checkUsernameRule(username?: string | null): BlockedUsernameRule | null {
    const clean = String(username || '').trim().toLowerCase();
    if (!clean) return null;
    for (const rule of this.usernameRules) {
      const pat = rule.pattern.toLowerCase();
      if (!pat) continue;
      if (rule.matchType === 'exact' && clean === pat) {
        return rule;
      }
      if (rule.matchType === 'contains' && clean.includes(pat)) {
        return rule;
      }
    }
    const prohibitedMatch = findProhibitedUsernameWord(username);
    if (prohibitedMatch) {
      return {
        id: 'builtin_profanity_filter',
        pattern: prohibitedMatch,
        matchType: 'contains',
        reason: 'Prohibited language or bad words are not allowed in usernames.',
        createdBy: 'System',
        createdAt: 0,
      };
    }
    return null;
  }

  public issueBlock(input: {
    type: ModerationBlockType;
    targetClientId?: string | null;
    targetUsername?: string | null;
    targetIp?: string | null;
    matchIp?: boolean;
    durationMode?: ModerationDurationMode;
    durationMinutes?: number | null;
    reason?: string;
    issuedBy?: string;
    blacklistUsername?: boolean;
    forcedHandle?: string | null;
    blockedApps?: string[];
    blockedCapabilities?: PartialCapability[];
  }): ModerationBlockRecord {
    if (!isValidBlockType(input.type)) {
      throw new Error('Invalid moderation block type.');
    }
    const targetClientId = input.targetClientId
      ? String(input.targetClientId).trim().slice(0, 64)
      : null;
    const targetUsername = input.targetUsername
      ? String(input.targetUsername).trim().slice(0, 48)
      : null;
    const rawIp = input.targetIp ? String(input.targetIp).trim().slice(0, 64) : null;
    const targetIp = rawIp && rawIp !== 'unknown' ? rawIp : null;

    if (!targetClientId && !targetUsername && !targetIp) {
      throw new Error('At least one target (clientId, username, or IP) is required.');
    }

    const blockedApps = input.type === 'partial_block' ? sanitizeBlockedApps(input.blockedApps) : [];
    const blockedCapabilities =
      input.type === 'partial_block' ? sanitizeBlockedCapabilities(input.blockedCapabilities) : [];

    if (input.type === 'partial_block' && blockedApps.length === 0 && blockedCapabilities.length === 0) {
      throw new Error('Select at least one app or capability for a Partial Block.');
    }

    const durationMode: ModerationDurationMode =
      input.durationMode === 'timed' ? 'timed' : 'indefinite';

    let durationMinutes: number | null = null;
    let expiresAt: number | null = null;
    const now = Date.now();

    if (durationMode === 'timed') {
      const mins = Number(input.durationMinutes);
      if (!Number.isFinite(mins) || mins <= 0) {
        throw new Error('Timed block requires a positive duration in minutes.');
      }
      durationMinutes = Math.min(5256000, Math.max(1, Math.round(mins))); // 1m up to 10 years
      expiresAt = now + durationMinutes * 60_000;
    }

    const defaultReasons: Record<ModerationBlockType, string> = {
      hard_block: 'Access suspended by NovaOS Administrator.',
      soft_block: 'Account placed in restricted soft-block mode by Administrator.',
      partial_block: 'Specific apps or capabilities have been restricted by Administrator.',
      username_violation: 'Username violates NovaOS naming policy. Rename required.',
      messaging_block: 'Nova Messaging access has been suspended by Administrator.',
    };

    const record: ModerationBlockRecord = {
      id: `blk_${crypto.randomBytes(6).toString('hex')}`,
      type: input.type,
      targetClientId,
      targetUsername,
      targetIp,
      matchIp: Boolean(input.matchIp && targetIp),
      durationMode,
      durationMinutes,
      reason: String(input.reason || defaultReasons[input.type]).trim().slice(0, 320),
      issuedBy: String(input.issuedBy || 'Administrator').trim().slice(0, 48),
      createdAt: now,
      expiresAt,
      revokedAt: null,
      revokedBy: null,
      forcedHandle: input.forcedHandle
        ? String(input.forcedHandle).trim().slice(0, 32)
        : null,
      resolvedAt: null,
      blockedApps,
      blockedCapabilities,
    };

    // Revoke previous active block of the exact same type & primary target so lists stay tidy
    const superseded: ModerationBlockRecord[] = [];
    for (const prev of this.blocks) {
      if (
        prev.type === record.type &&
        isBlockCurrentlyActive(prev, now) &&
        ((targetClientId && prev.targetClientId === targetClientId) ||
          (!targetClientId &&
            targetUsername &&
            prev.targetUsername?.toLowerCase() === targetUsername.toLowerCase()))
      ) {
        prev.revokedAt = now;
        prev.revokedBy = `Superseded by ${record.id}`;
        superseded.push(prev);
      }
    }

    this.blocks.unshift(record);
    this.blocks = this.blocks.slice(0, MAX_STORED_BLOCKS);

    if (
      input.type === 'username_violation' &&
      input.blacklistUsername !== false &&
      targetUsername &&
      !/^(Member|User|Renamed)-[A-Za-z0-9]{4}$/i.test(targetUsername)
    ) {
      this.addUsernameRule({
        pattern: targetUsername,
        matchType: 'exact',
        reason: record.reason,
        createdBy: record.issuedBy,
      });
    }

    this.save();
    this.syncBlockToCloud(record);
    for (const s of superseded) {
      this.syncBlockToCloud(s);
    }
    return record;
  }

  public revokeBlock(blockId: string, revokedBy: string = 'Administrator'): ModerationBlockRecord | null {
    const found = this.blocks.find((b) => b.id === blockId);
    if (!found) return null;
    if (!found.revokedAt) {
      found.revokedAt = Date.now();
      found.revokedBy = String(revokedBy || 'Administrator').trim().slice(0, 48);
      this.save();
      this.syncBlockToCloud(found);
    }
    return found;
  }

  public revokeBlocksForTarget(
    target: { clientId?: string | null; username?: string | null; type?: ModerationBlockType },
    revokedBy: string = 'Administrator'
  ): number {
    const now = Date.now();
    const cleanCid = target.clientId ? String(target.clientId).trim() : '';
    const cleanUser = target.username ? String(target.username).trim().toLowerCase() : '';
    let count = 0;

    for (const b of this.blocks) {
      if (!isBlockCurrentlyActive(b, now)) continue;
      if (target.type && b.type !== target.type) continue;
      const cidMatch = Boolean(cleanCid && b.targetClientId === cleanCid);
      const userMatch = Boolean(cleanUser && b.targetUsername?.toLowerCase() === cleanUser);
      const syntheticMatch = Boolean(
        cleanUser &&
          b.targetClientId?.startsWith('name:') &&
          b.targetClientId.slice(5).trim().toLowerCase() === cleanUser
      );
      if (cidMatch || userMatch || syntheticMatch) {
        b.revokedAt = now;
        b.revokedBy = String(revokedBy || 'Administrator').trim().slice(0, 48);
        this.syncBlockToCloud(b);
        count++;
      }
    }
    if (count > 0) this.save();
    return count;
  }

  public resolveUsernameViolation(clientId: string, newUsername: string): boolean {
    const cleanCid = String(clientId || '').trim();
    if (!cleanCid) return false;
    const rule = this.checkUsernameRule(newUsername);
    if (rule) return false;

    const now = Date.now();
    let changed = false;
    for (const b of this.blocks) {
      if (
        b.type === 'username_violation' &&
        b.targetClientId === cleanCid &&
        isBlockCurrentlyActive(b, now) &&
        b.durationMode === 'indefinite'
      ) {
        b.resolvedAt = now;
        this.syncBlockToCloud(b);
        changed = true;
      }
    }
    if (changed) this.save();
    return changed;
  }

  public deleteBlockRecord(blockId: string): boolean {
    const before = this.blocks.length;
    this.blocks = this.blocks.filter((b) => b.id !== blockId);
    const changed = this.blocks.length !== before;
    if (changed) {
      this.save();
      this.deleteBlockFromCloud(blockId);
    }
    return changed;
  }

  public listBlocks(now: number = Date.now()): ModerationBlockRecord[] {
    return this.blocks.map((b) => ({ ...b })).sort((a, b) => {
      const aAct = isBlockCurrentlyActive(a, now) ? 1 : 0;
      const bAct = isBlockCurrentlyActive(b, now) ? 1 : 0;
      if (aAct !== bAct) return bAct - aAct;
      return b.createdAt - a.createdAt;
    });
  }

  private getQueryClientIds(query: {
    clientId?: string | null;
    clientIds?: Array<string | null | undefined>;
  }): string[] {
    const out: string[] = [];
    const push = (val?: string | null) => {
      const clean = val ? String(val).trim() : '';
      if (clean && !out.includes(clean)) out.push(clean);
    };
    push(query.clientId);
    if (Array.isArray(query.clientIds)) {
      for (const cid of query.clientIds) push(cid);
    }
    return out;
  }

  private matchesTargetExplicitly(
    target: { targetClientId: string | null; targetUsername: string | null },
    query: {
      clientId?: string | null;
      clientIds?: Array<string | null | undefined>;
      username?: string | null;
    }
  ): boolean {
    const cids = this.getQueryClientIds(query);
    const uname = query.username ? String(query.username).trim().toLowerCase() : '';

    if (target.targetClientId && cids.includes(target.targetClientId)) {
      return true;
    }
    if (uname && target.targetUsername && target.targetUsername.toLowerCase() === uname) {
      return true;
    }
    if (
      uname &&
      target.targetClientId?.startsWith('name:') &&
      target.targetClientId.slice(5).trim().toLowerCase() === uname
    ) {
      return true;
    }
    if (target.targetUsername) {
      const tName = target.targetUsername.toLowerCase();
      for (const cid of cids) {
        if (cid.startsWith('name:') && cid.slice(5).trim().toLowerCase() === tName) {
          return true;
        }
      }
    }
    return false;
  }

  private matchesTarget(
    target: {
      targetClientId: string | null;
      targetUsername: string | null;
      targetIp: string | null;
      matchIp: boolean;
    },
    query: {
      clientId?: string | null;
      clientIds?: Array<string | null | undefined>;
      username?: string | null;
      ipAddress?: string | null;
    }
  ): boolean {
    if (this.matchesTargetExplicitly(target, query)) {
      return true;
    }
    const ip = query.ipAddress ? String(query.ipAddress).trim() : '';
    if (
      target.matchIp &&
      ip &&
      ip !== 'unknown' &&
      target.targetIp &&
      target.targetIp === ip
    ) {
      return true;
    }
    return false;
  }

  private purgeExpiredRemoteCommands(now: number = Date.now()) {
    this.remoteCommands = this.remoteCommands.filter((c) => c.expiresAt > now).slice(-200);
  }

  public issueRemoteControl(input: {
    action: RemoteControlActionType;
    appId?: string | null;
    message?: string | null;
    theme?: 'dark' | 'light' | null;
    targetClientId?: string | null;
    targetUsername?: string | null;
    targetIp?: string | null;
    matchIp?: boolean;
    issuedBy?: string;
    ttlMs?: number;
  }): RemoteControlCommand {
    if (!isValidRemoteControlAction(input.action)) {
      throw new Error('Invalid remote control action.');
    }

    const targetClientId = input.targetClientId
      ? String(input.targetClientId).trim().slice(0, 64)
      : null;
    const targetUsername = input.targetUsername
      ? String(input.targetUsername).trim().slice(0, 48)
      : null;
    const rawIp = input.targetIp ? String(input.targetIp).trim().slice(0, 64) : null;
    const targetIp = rawIp && rawIp !== 'unknown' ? rawIp : null;

    if (!targetClientId && !targetUsername && !targetIp) {
      throw new Error('At least one target (clientId, username, or IP) is required.');
    }

    const appId = input.appId ? String(input.appId).trim().slice(0, 48) : null;
    const message = input.message ? String(input.message).trim().slice(0, 500) : null;
    const theme = input.theme === 'light' || input.theme === 'dark' ? input.theme : null;

    if ((input.action === 'close_app' || input.action === 'open_app') && !appId) {
      throw new Error('An app must be selected for this action.');
    }
    if (input.action === 'send_notice' && !message) {
      throw new Error('A notice message cannot be empty.');
    }
    if (input.action === 'set_theme' && !theme) {
      throw new Error('Theme must be "dark" or "light".');
    }

    const now = Date.now();
    this.purgeExpiredRemoteCommands(now);
    const ttlMs = Math.max(10_000, Math.min(300_000, Number(input.ttlMs) || 90_000));

    const cmd: RemoteControlCommand = {
      id: `ctl_${crypto.randomBytes(6).toString('hex')}`,
      action: input.action,
      appId,
      message,
      theme,
      targetClientId,
      targetUsername,
      targetIp,
      matchIp: Boolean(input.matchIp && targetIp),
      issuedBy: String(input.issuedBy || 'Administrator').trim().slice(0, 48),
      createdAt: now,
      expiresAt: now + ttlMs,
    };

    this.remoteCommands.push(cmd);
    if (this.remoteCommands.length > 200) {
      this.remoteCommands = this.remoteCommands.slice(-200);
    }
    return { ...cmd };
  }

  public getMatchingRemoteCommands(query: {
    clientId?: string | null;
    clientIds?: Array<string | null | undefined>;
    username?: string | null;
    ipAddress?: string | null;
    now?: number;
    includeAdminIdentity?: boolean;
  }): RemoteControlCommand[] {
    const now = query.now ?? Date.now();
    this.purgeExpiredRemoteCommands(now);
    const includeAdmin = Boolean(query.includeAdminIdentity);
    return this.remoteCommands
      .filter((cmd) => cmd.expiresAt > now && this.matchesTarget(cmd, query))
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((cmd) => (includeAdmin ? { ...cmd } : sanitizeRemoteCommandForPublic(cmd)));
  }

  public evaluateAccess(query: {
    clientId?: string | null;
    clientIds?: Array<string | null | undefined>;
    username?: string | null;
    ipAddress?: string | null;
    now?: number;
    includeAdminIdentity?: boolean;
  }): AccessEvaluationResult {
    const now = query.now ?? Date.now();
    const includeAdmin = Boolean(query.includeAdminIdentity);
    const activeBlocks: ModerationBlockRecord[] = [];

    for (const block of this.blocks) {
      if (!isBlockCurrentlyActive(block, now)) continue;
      if (this.matchesTarget(block, query)) {
        activeBlocks.push(block);
      }
    }

    const pickTop = (type: ModerationBlockType): ModerationBlockRecord | null => {
      const matches = activeBlocks.filter((b) => b.type === type);
      if (matches.length === 0) return null;
      // Prefer indefinite, otherwise longest remaining expiration
      matches.sort((a, b) => {
        if (a.durationMode !== b.durationMode) {
          return a.durationMode === 'indefinite' ? -1 : 1;
        }
        return (b.expiresAt || 0) - (a.expiresAt || 0);
      });
      return matches[0];
    };

    const rawHardBlocked = pickTop('hard_block');
    const rawSoftBlocked = pickTop('soft_block');
    const rawPartialBlocks = activeBlocks.filter((b) => b.type === 'partial_block');
    const rawPartialBlocked = pickTop('partial_block');
    const rawUsernameViolation = pickTop('username_violation');
    const rawMessagingBlocked = pickTop('messaging_block');
    const rawUsernameRuleViolation = this.checkUsernameRule(query.username);

    const blockedAppsSet = new Set<string>();
    const blockedCapsSet = new Set<PartialCapability>();
    for (const pb of rawPartialBlocks) {
      for (const appId of sanitizeBlockedApps(pb.blockedApps)) blockedAppsSet.add(appId);
      for (const cap of sanitizeBlockedCapabilities(pb.blockedCapabilities)) blockedCapsSet.add(cap);
    }

    const explicitHardBlocked = Boolean(
      rawHardBlocked && this.matchesTargetExplicitly(rawHardBlocked, query)
    );
    const explicitSoftBlocked = Boolean(
      rawSoftBlocked && this.matchesTargetExplicitly(rawSoftBlocked, query)
    );
    const explicitPartialBlocked = rawPartialBlocks.some((pb) =>
      this.matchesTargetExplicitly(pb, query)
    );
    const explicitUsernameViolation = Boolean(
      rawUsernameViolation && this.matchesTargetExplicitly(rawUsernameViolation, query)
    );
    const explicitMessagingBlocked = Boolean(
      rawMessagingBlocked && this.matchesTargetExplicitly(rawMessagingBlocked, query)
    );
    const requiresRename = Boolean(rawUsernameViolation || rawUsernameRuleViolation);
    const forcedHandle = rawUsernameViolation?.forcedHandle || null;
    const adminGrantStatus = this.evaluateAdminGrantStatus(query);

    const formatBlock = (blk: ModerationBlockRecord | null): ModerationBlockRecord | null =>
      blk ? (includeAdmin ? blk : sanitizeBlockForPublic(blk)) : null;

    const cids = this.getQueryClientIds(query);
    const accountDeleted = cids.some((c) => this.isAccountDeleted(c));
    const remoteCommands = this.getMatchingRemoteCommands(query);

    const isAdminToolsBlocked =
      blockedAppsSet.has('admindash') || blockedCapsSet.has('admin_tools');
    const blockedByModeration = Boolean(
      explicitHardBlocked || explicitSoftBlocked || (explicitPartialBlocked && isAdminToolsBlocked)
    );
    const trueAdminActive = adminGrantStatus === 'active' && !blockedByModeration && !accountDeleted;

    return {
      clientId: cids[0] || null,
      username: query.username ? String(query.username).trim() : null,
      hardBlocked: formatBlock(rawHardBlocked),
      softBlocked: formatBlock(rawSoftBlocked),
      partialBlocked: formatBlock(rawPartialBlocked),
      blockedApps: Array.from(blockedAppsSet),
      blockedCapabilities: Array.from(blockedCapsSet),
      usernameViolation: formatBlock(rawUsernameViolation),
      messagingBlocked: formatBlock(rawMessagingBlocked),
      usernameRuleViolation: rawUsernameRuleViolation
        ? includeAdmin
          ? rawUsernameRuleViolation
          : sanitizeRuleForPublic(rawUsernameRuleViolation)
        : null,
      activeBlocks: includeAdmin ? activeBlocks : activeBlocks.map(sanitizeBlockForPublic),
      explicitHardBlocked,
      explicitSoftBlocked,
      explicitPartialBlocked,
      explicitUsernameViolation,
      explicitMessagingBlocked,
      requiresRename,
      forcedHandle,
      isIssuedAdmin: adminGrantStatus === 'active',
      adminGrantStatus,
      isTrueAdmin: trueAdminActive,
      trueAdminLevel: trueAdminActive ? 'granted_admin' : 'none',
      randomAccessEnabled: trueAdminActive,
      accountDeleted,
      remoteCommands,
      checkedAt: now,
    };
  }

  public submitUnblockRequest(input: {
    clientId?: string | null;
    clientIds?: Array<string | null | undefined>;
    username?: string | null;
    ipAddress?: string | null;
    requesterEmail?: string;
    appealMessage: string;
  }): { request: UnblockRequestRecord; updated: boolean } {
    const appealMessage = String(input.appealMessage || '')
      .replace(/\r\n/g, '\n')
      .trim()
      .slice(0, 1500);
    if (appealMessage.length < 3) {
      throw new Error('Please enter a brief explanation for your unblock request.');
    }

    const access = this.evaluateAccess({
      clientId: input.clientId,
      clientIds: input.clientIds,
      username: input.username,
      ipAddress: input.ipAddress,
    });

    const primaryBlock =
      access.hardBlocked ||
      access.softBlocked ||
      access.partialBlocked ||
      access.usernameViolation ||
      access.messagingBlocked;

    if (!primaryBlock) {
      throw new Error('No active moderation block was found for your account.');
    }

    const cids = this.getQueryClientIds(input);
    const cleanUsername = String(input.username || primaryBlock.targetUsername || 'Anonymous')
      .trim()
      .slice(0, 48);
    const cleanEmail = String(input.requesterEmail || '').trim().slice(0, 140);
    const cleanIp =
      input.ipAddress && String(input.ipAddress).trim() !== 'unknown'
        ? String(input.ipAddress).trim().slice(0, 64)
        : null;
    const now = Date.now();

    const existingPending = this.unblockRequests.find(
      (r) =>
        r.status === 'pending' &&
        ((r.blockId && r.blockId === primaryBlock.id) ||
          (r.requesterClientId && cids.includes(r.requesterClientId) && r.blockType === primaryBlock.type))
    );

    if (existingPending) {
      existingPending.appealMessage = appealMessage;
      if (cleanEmail) existingPending.requesterEmail = cleanEmail;
      if (cleanUsername && existingPending.requesterUsername === 'Anonymous') {
        existingPending.requesterUsername = cleanUsername;
      }
      existingPending.updatedAt = now;
      this.save();
      return { request: { ...existingPending }, updated: true };
    }

    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = 'UBR-';
    for (let i = 0; i < 4; i++) code += chars[crypto.randomInt(chars.length)];
    const id = this.unblockRequests.some((r) => r.id === code)
      ? `UBR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
      : code;

    const record: UnblockRequestRecord = {
      id,
      blockId: primaryBlock.id,
      blockType: primaryBlock.type,
      targetClientId: primaryBlock.targetClientId,
      targetUsername: primaryBlock.targetUsername,
      targetIp: primaryBlock.targetIp || cleanIp,
      blockReasonSnapshot: primaryBlock.reason,
      requesterClientId: cids[0] || primaryBlock.targetClientId || null,
      requesterUsername: cleanUsername || 'Anonymous',
      requesterEmail: cleanEmail,
      appealMessage,
      status: 'pending',
      adminNote: '',
      reviewedBy: null,
      reviewedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    this.unblockRequests.unshift(record);
    this.unblockRequests = this.unblockRequests.slice(0, MAX_UNBLOCK_REQUESTS);
    this.save();
    return { request: { ...record }, updated: false };
  }

  public listUnblockRequests(filter?: {
    clientId?: string | null;
    clientIds?: Array<string | null | undefined>;
    username?: string | null;
    ipAddress?: string | null;
  }): UnblockRequestRecord[] {
    if (!filter) {
      return this.unblockRequests
        .map((r) => ({ ...r }))
        .sort((a, b) => {
          const rank = (s: UnblockRequestStatus) => (s === 'pending' ? 0 : s === 'approved' ? 1 : 2);
          if (rank(a.status) !== rank(b.status)) return rank(a.status) - rank(b.status);
          return b.updatedAt - a.updatedAt;
        });
    }

    const cids = this.getQueryClientIds(filter);
    const uname = filter.username ? String(filter.username).trim().toLowerCase() : '';
    const ip = filter.ipAddress ? String(filter.ipAddress).trim() : '';

    return this.unblockRequests
      .filter((r) => {
        if (r.requesterClientId && cids.includes(r.requesterClientId)) return true;
        if (r.targetClientId && cids.includes(r.targetClientId)) return true;
        if (uname && r.requesterUsername && r.requesterUsername.toLowerCase() === uname) return true;
        if (uname && r.targetUsername && r.targetUsername.toLowerCase() === uname) return true;
        if (ip && ip !== 'unknown' && r.targetIp && r.targetIp === ip) return true;
        return false;
      })
      .map((r) => ({ ...r }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  public resolveUnblockRequest(input: {
    id: string;
    decision: 'approved' | 'denied';
    adminNote?: string;
    reviewedBy?: string;
  }): UnblockRequestRecord | null {
    const reqRec = this.unblockRequests.find((r) => r.id === input.id);
    if (!reqRec) return null;

    const now = Date.now();
    const reviewer = String(input.reviewedBy || 'Administrator').trim().slice(0, 48);
    reqRec.status = input.decision === 'approved' ? 'approved' : 'denied';
    reqRec.adminNote = String(input.adminNote || '').trim().slice(0, 400);
    reqRec.reviewedBy = reviewer;
    reqRec.reviewedAt = now;
    reqRec.updatedAt = now;

    if (reqRec.status === 'approved') {
      if (reqRec.blockId) {
        this.revokeBlock(reqRec.blockId, `${reviewer} (Appeal ${reqRec.id})`);
      }
      this.revokeBlocksForTarget(
        {
          clientId: reqRec.targetClientId || reqRec.requesterClientId,
          username: reqRec.targetUsername || reqRec.requesterUsername,
          type: reqRec.blockType || undefined,
        },
        `${reviewer} (Appeal ${reqRec.id})`
      );
    }

    this.save();
    return { ...reqRec };
  }

  public deleteUnblockRequest(id: string): boolean {
    const before = this.unblockRequests.length;
    this.unblockRequests = this.unblockRequests.filter((r) => r.id !== id);
    const changed = this.unblockRequests.length !== before;
    if (changed) this.save();
    return changed;
  }

  public renameUserTargets(clientId: string, newUsername: string): void {
    const cleanId = String(clientId || '').trim();
    const cleanName = String(newUsername || '').trim();
    if (!cleanId || !cleanName) return;
    let changed = false;

    for (const b of this.blocks) {
      if (b.targetClientId === cleanId) {
        b.targetUsername = cleanName;
        changed = true;
      }
    }
    for (const u of this.unblockRequests) {
      if (u.targetClientId === cleanId) {
        u.targetUsername = cleanName;
        changed = true;
      }
      if (u.requesterClientId === cleanId) {
        u.requesterUsername = cleanName;
        changed = true;
      }
    }
    for (const g of this.adminGrants) {
      if (g.targetClientId === cleanId) {
        g.targetUsername = cleanName;
        changed = true;
      }
    }
    if (this.deletedAccounts.has(cleanId)) {
      this.deletedAccounts.delete(cleanId);
      changed = true;
    }
    if (changed) this.save();
  }

  public markAccountDeleted(clientId: string, username?: string | null): void {
    const cleanId = String(clientId || '').trim();
    const rawUname = String(username || '').trim().toLowerCase();
    const extractedName = cleanId.startsWith('name:') ? cleanId.slice(5).trim().toLowerCase() : '';
    const matchNameLower = rawUname || extractedName;
    const isGenericName =
      !matchNameLower ||
      matchNameLower === 'anonymous' ||
      matchNameLower === 'guest' ||
      matchNameLower === 'support user';

    if (!cleanId && !matchNameLower) return;
    if (cleanId) {
      this.deletedAccounts.add(cleanId);
    }
    if (!isGenericName && cleanId.startsWith('name:')) {
      this.deletedAccounts.add(`name:${matchNameLower}`);
    }

    const removedBlockIds: string[] = [];
    this.blocks = this.blocks.filter((b) => {
      const hit =
        (cleanId && b.targetClientId === cleanId) ||
        (!isGenericName && b.targetUsername?.toLowerCase() === matchNameLower);
      if (hit) removedBlockIds.push(b.id);
      return !hit;
    });
    for (const bid of removedBlockIds) {
      this.deleteBlockFromCloud(bid);
    }
    this.unblockRequests = this.unblockRequests.filter(
      (u) =>
        !(
          (cleanId && (u.requesterClientId === cleanId || u.targetClientId === cleanId)) ||
          (!isGenericName &&
            (u.requesterUsername?.toLowerCase() === matchNameLower ||
              u.targetUsername?.toLowerCase() === matchNameLower))
        )
    );
    this.adminGrants = this.adminGrants.filter(
      (g) =>
        !(
          (cleanId && g.targetClientId === cleanId) ||
          (!isGenericName && g.targetUsername?.toLowerCase() === matchNameLower)
        )
    );
    this.save();
  }

  public isAccountDeleted(clientId?: string | null): boolean {
    const cleanId = clientId ? String(clientId).trim() : '';
    return Boolean(cleanId && this.deletedAccounts.has(cleanId));
  }

  public clearAccountDeleted(clientId?: string | null): void {
    const cleanId = clientId ? String(clientId).trim() : '';
    if (cleanId && this.deletedAccounts.delete(cleanId)) {
      this.save();
    }
  }

  // ---- Bureaucrat-Only Authority (Issue/Revoke Adminship) ----

  public verifyBureaucratPasswordAndIssueToken(password: string): string | null {
    const expected = Buffer.from(BUREAUCRAT_PASSCODE, 'utf8');
    const provided = Buffer.from(String(password || '').trim(), 'utf8');
    if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) {
      return null;
    }
    const token = `brc_${crypto.randomBytes(24).toString('hex')}`;
    this.bureaucratTokens.add(token);
    while (this.bureaucratTokens.size > MAX_BUREAUCRAT_TOKENS) {
      const oldest = this.bureaucratTokens.values().next().value;
      if (!oldest) break;
      this.bureaucratTokens.delete(oldest);
    }
    this.save();
    return token;
  }

  public isValidBureaucratToken(token?: string | null): boolean {
    const clean = typeof token === 'string' ? token.trim() : '';
    return Boolean(clean && this.bureaucratTokens.has(clean));
  }

  public revokeBureaucratToken(token?: string | null): boolean {
    const clean = typeof token === 'string' ? token.trim() : '';
    if (!clean) return false;
    const deleted = this.bureaucratTokens.delete(clean);
    if (deleted) this.save();
    return deleted;
  }

  public verifyAdminReentryPasscode(password: string): boolean {
    const expected = Buffer.from(ADMIN_REENTRY_PASSCODE, 'utf8');
    const provided = Buffer.from(String(password || '').trim(), 'utf8');
    return expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
  }

  private matchesAdminGrant(
    grant: AdminGrantRecord,
    query: {
      clientId?: string | null;
      clientIds?: Array<string | null | undefined>;
      username?: string | null;
    }
  ): boolean {
    const cids = this.getQueryClientIds(query);
    const uname = query.username ? String(query.username).trim().toLowerCase() : '';
    if (grant.targetClientId && cids.includes(grant.targetClientId)) {
      return true;
    }
    if (
      uname &&
      uname !== 'guest' &&
      uname !== 'anonymous' &&
      grant.targetUsername &&
      grant.targetUsername.toLowerCase() === uname
    ) {
      return true;
    }
    return false;
  }

  public evaluateAdminGrantStatus(query: {
    clientId?: string | null;
    clientIds?: Array<string | null | undefined>;
    username?: string | null;
  }): 'active' | 'revoked' | 'none' {
    const matches = this.adminGrants.filter((g) => this.matchesAdminGrant(g, query));
    if (matches.length === 0) return 'none';
    if (matches.some((g) => g.revokedAt === null)) return 'active';
    return 'revoked';
  }

  public listAdminGrants(): AdminGrantRecord[] {
    return this.adminGrants.map((g) => ({ ...g }));
  }

  public grantAdminship(input: {
    targetClientId?: string | null;
    targetUsername?: string | null;
    grantedBy?: string;
  }): { grant: AdminGrantRecord; alreadyActive: boolean } {
    const targetClientId = input.targetClientId
      ? String(input.targetClientId).trim().slice(0, 64)
      : null;
    let targetUsername = input.targetUsername
      ? String(input.targetUsername).trim().slice(0, 48)
      : null;
    if (
      targetClientId &&
      targetUsername &&
      (targetUsername.toLowerCase() === 'guest' || targetUsername.toLowerCase() === 'anonymous')
    ) {
      targetUsername = null;
    }
    if (!targetClientId && !targetUsername) {
      throw new Error('Provide a target user or client ID to issue adminship.');
    }

    const existingActive = this.adminGrants.find(
      (g) =>
        g.revokedAt === null &&
        this.matchesAdminGrant(g, {
          clientId: targetClientId,
          username: targetUsername,
        })
    );
    if (existingActive) {
      return { grant: { ...existingActive }, alreadyActive: true };
    }

    const grant: AdminGrantRecord = {
      id: `adm_${crypto.randomBytes(6).toString('hex')}`,
      targetClientId,
      targetUsername,
      grantedBy: String(input.grantedBy || 'Bureaucrat').trim().slice(0, 48),
      grantedAt: Date.now(),
      revokedAt: null,
      revokedBy: null,
    };
    this.adminGrants.unshift(grant);
    this.adminGrants = this.adminGrants.slice(0, MAX_ADMIN_GRANTS);
    this.save();
    return { grant: { ...grant }, alreadyActive: false };
  }

  public revokeAdminship(input: {
    targetClientId?: string | null;
    targetUsername?: string | null;
    revokedBy?: string;
  }): { revokedCount: number } {
    const targetClientId = input.targetClientId
      ? String(input.targetClientId).trim().slice(0, 64)
      : null;
    const targetUsername = input.targetUsername
      ? String(input.targetUsername).trim().slice(0, 48)
      : null;
    if (!targetClientId && !targetUsername) {
      throw new Error('Provide a target user or client ID to revoke adminship.');
    }

    const now = Date.now();
    const revokedBy = String(input.revokedBy || 'Bureaucrat').trim().slice(0, 48);
    let count = 0;

    for (const g of this.adminGrants) {
      if (
        g.revokedAt === null &&
        this.matchesAdminGrant(g, { clientId: targetClientId, username: targetUsername })
      ) {
        g.revokedAt = now;
        g.revokedBy = revokedBy;
        count += 1;
      }
    }

    if (count === 0) {
      // Ensure explicit revocation tombstone so local/legacy flags are cleared
      this.adminGrants.unshift({
        id: `adm_${crypto.randomBytes(6).toString('hex')}`,
        targetClientId,
        targetUsername,
        grantedBy: revokedBy,
        grantedAt: now,
        revokedAt: now,
        revokedBy,
      });
      this.adminGrants = this.adminGrants.slice(0, MAX_ADMIN_GRANTS);
      count = 1;
    }

    this.save();
    return { revokedCount: count };
  }

  public buildGlobalUsersDirectory(input: {
    telemetryDirectory: {
      users: Array<UserDirectoryRecord & { online: boolean; chatStatus?: string }>;
    };
    registeredChatUsers: Array<{
      clientId: string;
      handle: string;
      statusText: string;
      handleLocked: boolean;
      online: boolean;
    }>;
    supportRequests: SupportRequestRecord[];
    now?: number;
  }): {
    stats: {
      totalUsers: number;
      onlineNow: number;
      hardBlocked: number;
      softBlocked: number;
      partialBlocked: number;
      messagingBlocked: number;
      usernameViolations: number;
      activeBlocksTotal: number;
      usernameRulesCount: number;
      pendingUnblockRequests: number;
    };
    users: GlobalUserEntry[];
    blocks: ModerationBlockRecord[];
    usernameRules: BlockedUsernameRule[];
    unblockRequests: UnblockRequestRecord[];
  } {
    const now = input.now ?? Date.now();
    const map = new Map<string, GlobalUserEntry>();

    const ensureEntry = (clientId: string, username: string): GlobalUserEntry => {
      const cleanId = String(clientId || '').trim() || `name:${username.toLowerCase()}`;
      const existing = map.get(cleanId);
      if (existing) return existing;
      const created: GlobalUserEntry = {
        clientId: cleanId,
        username: username || 'Anonymous',
        emails: [],
        ipAddress: 'unknown',
        locationSummary: '—',
        timezone: '',
        platform: '',
        language: '',
        isOnline: false,
        isAdmin: false,
        isGuest: false,
        handleLocked: false,
        visitCount: 0,
        firstSeenAt: now,
        lastSeenAt: now,
        sources: [],
        activeBlocks: [],
        effectiveStatus: 'active',
      };
      map.set(cleanId, created);
      return created;
    };

    const addSource = (entry: GlobalUserEntry, src: string) => {
      if (!entry.sources.includes(src)) entry.sources.push(src);
    };

    // 1. Telemetry directory (includes merged chat & support records)
    for (const u of input.telemetryDirectory.users) {
      const entry = ensureEntry(u.clientId, u.username);
      entry.username = u.username || entry.username;
      for (const em of u.emails || []) {
        if (em && !entry.emails.includes(em)) entry.emails.push(em);
      }
      if (u.ipAddress && u.ipAddress !== 'unknown') entry.ipAddress = u.ipAddress;
      if (u.location) {
        const locStr = [u.location.city, u.location.region, u.location.country]
          .filter(Boolean)
          .join(', ');
        if (locStr) entry.locationSummary = locStr;
        if (u.location.timezone) entry.timezone = u.location.timezone;
      }
      if (u.platform) entry.platform = u.platform;
      if (u.language) entry.language = u.language;
      entry.isOnline = entry.isOnline || Boolean(u.online);
      entry.isAdmin = entry.isAdmin || Boolean(u.isAdmin);
      entry.isGuest = Boolean(u.isGuest);
      if (u.chatStatus) entry.chatStatus = u.chatStatus;
      entry.visitCount = Math.max(entry.visitCount, u.visitCount || 0);
      entry.firstSeenAt = Math.min(entry.firstSeenAt, u.firstSeenAt || now);
      entry.lastSeenAt = Math.max(entry.lastSeenAt, u.lastSeenAt || now);
      addSource(entry, 'Telemetry');
    }

    // 2. Registered Messages users
    for (const cu of input.registeredChatUsers) {
      const entry = ensureEntry(cu.clientId, cu.handle);
      if (cu.handle && (entry.username === 'Anonymous' || cu.handleLocked)) {
        entry.username = cu.handle;
      }
      entry.isOnline = entry.isOnline || Boolean(cu.online);
      entry.handleLocked = entry.handleLocked || Boolean(cu.handleLocked);
      if (cu.statusText) entry.chatStatus = cu.statusText;
      addSource(entry, 'Messages');
    }

    // 3. Support tickets
    for (const reqItem of input.supportRequests) {
      const key = reqItem.clientId || `name:${reqItem.username.toLowerCase()}`;
      const entry = ensureEntry(key, reqItem.username || 'Support User');
      if (reqItem.contactEmail && !entry.emails.includes(reqItem.contactEmail.toLowerCase())) {
        entry.emails.push(reqItem.contactEmail.toLowerCase());
      }
      entry.firstSeenAt = Math.min(entry.firstSeenAt, reqItem.createdAt || now);
      entry.lastSeenAt = Math.max(entry.lastSeenAt, reqItem.updatedAt || reqItem.createdAt || now);
      addSource(entry, 'Support');
    }

    // 4. Standalone moderation block targets not yet seen in telemetry/messages
    const activeBlockList = this.blocks.filter((b) => isBlockCurrentlyActive(b, now));
    for (const blk of activeBlockList) {
      const key =
        blk.targetClientId ||
        (blk.targetUsername ? `name:${blk.targetUsername.toLowerCase()}` : `ip:${blk.targetIp}`);
      const existing =
        map.get(key) ||
        Array.from(map.values()).find(
          (u) =>
            (blk.targetUsername && u.username.toLowerCase() === blk.targetUsername.toLowerCase()) ||
            (blk.matchIp && blk.targetIp && u.ipAddress === blk.targetIp)
        );
      if (!existing) {
        const entry = ensureEntry(key, blk.targetUsername || blk.targetIp || key);
        if (blk.targetIp) entry.ipAddress = blk.targetIp;
        entry.firstSeenAt = blk.createdAt;
        entry.lastSeenAt = blk.createdAt;
        addSource(entry, 'Moderation');
      }
    }

    // Attach live moderation evaluation to every user in the global list (excluding deleted accounts)
    const users = Array.from(map.values())
      .filter(
        (u) =>
          !this.isAccountDeleted(u.clientId) &&
          !this.isAccountDeleted(`name:${u.username.toLowerCase()}`)
      )
      .map((u) => {
        const evalRes = this.evaluateAccess({
          clientId: u.clientId,
          username: u.username,
          ipAddress: u.ipAddress,
          now,
          includeAdminIdentity: true,
        });

        let effectiveStatus: GlobalUserEntry['effectiveStatus'] = 'active';
        if (evalRes.hardBlocked) effectiveStatus = 'hard_blocked';
        else if (evalRes.usernameViolation) effectiveStatus = 'username_violation';
        else if (evalRes.softBlocked) effectiveStatus = 'soft_blocked';
        else if (evalRes.partialBlocked) effectiveStatus = 'partial_blocked';
        else if (evalRes.messagingBlocked) effectiveStatus = 'messaging_blocked';

        const resolvedIsAdmin =
          evalRes.adminGrantStatus === 'revoked'
            ? false
            : evalRes.adminGrantStatus === 'active'
            ? true
            : u.isAdmin;

        return {
          ...u,
          isAdmin: resolvedIsAdmin,
          activeBlocks: evalRes.activeBlocks,
          effectiveStatus,
        };
      });

    users.sort((a, b) => {
      const aBlocked = a.activeBlocks.length > 0 ? 1 : 0;
      const bBlocked = b.activeBlocks.length > 0 ? 1 : 0;
      if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
      if (aBlocked !== bBlocked) return bBlocked - aBlocked;
      return b.lastSeenAt - a.lastSeenAt;
    });

    const allUnblockRequests = this.listUnblockRequests();
    return {
      stats: {
        totalUsers: users.length,
        onlineNow: users.filter((u) => u.isOnline).length,
        hardBlocked: users.filter((u) => u.activeBlocks.some((b) => b.type === 'hard_block')).length,
        softBlocked: users.filter((u) => u.activeBlocks.some((b) => b.type === 'soft_block')).length,
        partialBlocked: users.filter((u) => u.activeBlocks.some((b) => b.type === 'partial_block')).length,
        messagingBlocked: users.filter((u) =>
          u.activeBlocks.some((b) => b.type === 'messaging_block')
        ).length,
        usernameViolations: users.filter((u) =>
          u.activeBlocks.some((b) => b.type === 'username_violation')
        ).length,
        activeBlocksTotal: activeBlockList.length,
        usernameRulesCount: this.usernameRules.length,
        pendingUnblockRequests: allUnblockRequests.filter((r) => r.status === 'pending').length,
      },
      users,
      blocks: this.listBlocks(now),
      usernameRules: this.listUsernameRules(),
      unblockRequests: allUnblockRequests,
    };
  }

  // ---- True Admin Random Access Verification & Lookup ----

  public evaluateTrueAdmin(query: {
    clientId?: string | null;
    clientIds?: Array<string | null | undefined>;
    username?: string | null;
    ipAddress?: string | null;
    bureaucratToken?: string | null;
    now?: number;
  }): TrueAdminVerification {
    const adminGrantStatus = this.evaluateAdminGrantStatus(query);
    if (this.isValidBureaucratToken(query.bureaucratToken)) {
      return {
        isTrueAdmin: true,
        level: 'bureaucrat',
        adminGrantStatus,
        blockedByModeration: false,
        randomAccessEnabled: true,
      };
    }

    const access = this.evaluateAccess(query);
    const blockedCaps = access.blockedCapabilities || [];
    const blockedApps = access.blockedApps || [];
    const blockedByModeration = Boolean(
      access.accountDeleted ||
        access.explicitHardBlocked ||
        access.explicitSoftBlocked ||
        (access.explicitPartialBlocked &&
          (blockedApps.includes('admindash') || blockedCaps.includes('admin_tools')))
    );

    if (adminGrantStatus === 'active' && !blockedByModeration) {
      return {
        isTrueAdmin: true,
        level: 'granted_admin',
        adminGrantStatus,
        blockedByModeration: false,
        randomAccessEnabled: true,
      };
    }

    return {
      isTrueAdmin: false,
      level: 'none',
      adminGrantStatus,
      blockedByModeration,
      randomAccessEnabled: false,
    };
  }

  public pickRandomDirectoryUser(
    users: GlobalUserEntry[],
    opts?: {
      onlineOnly?: boolean;
      excludeClientIds?: string[];
      randomIndex?: number;
    }
  ): { target: GlobalUserEntry | null; poolSize: number } {
    const excluded = new Set((opts?.excludeClientIds || []).map((id) => String(id).trim()));
    let pool = users.filter((u) => {
      if (opts?.onlineOnly && !u.isOnline) return false;
      if (excluded.has(u.clientId)) return false;
      return true;
    });

    if (pool.length === 0 && excluded.size > 0) {
      // Fall back to allowing previously excluded targets if pool would otherwise be empty
      pool = users.filter((u) => !opts?.onlineOnly || u.isOnline);
    }

    if (pool.length === 0) {
      return { target: null, poolSize: 0 };
    }

    const idx =
      typeof opts?.randomIndex === 'number' && Number.isFinite(opts.randomIndex)
        ? Math.abs(Math.floor(opts.randomIndex)) % pool.length
        : crypto.randomInt(pool.length);

    return { target: pool[idx], poolSize: pool.length };
  }

  public findDirectoryUser(users: GlobalUserEntry[], rawTarget: string): GlobalUserEntry | null {
    const clean = String(rawTarget || '').trim();
    if (!clean) return null;
    const lower = clean.toLowerCase();

    return (
      users.find((u) => u.clientId === clean) ||
      users.find((u) => u.username.toLowerCase() === lower) ||
      users.find((u) => u.clientId.toLowerCase().includes(lower)) ||
      users.find((u) => u.username.toLowerCase().includes(lower)) ||
      users.find((u) => u.ipAddress === clean) ||
      users.find((u) => u.emails.some((em) => em.toLowerCase() === lower)) ||
      null
    );
  }
}

export const moderationService = new ModerationService();

export function registerModerationRoutes(
  app: express.Application,
  deps: {
    getClientIp: (req: express.Request) => string;
    getAggregatedDirectory: () => {
      users: Array<UserDirectoryRecord & { online: boolean; chatStatus?: string }>;
    };
    getRegisteredChatUsers: () => Array<{
      clientId: string;
      handle: string;
      statusText: string;
      handleLocked: boolean;
      online: boolean;
    }>;
    getSupportRequests: () => SupportRequestRecord[];
    onModerationChanged?: (opts: {
      clientId?: string | null;
      username?: string | null;
      enforceRenameHandle?: string | null;
      stripUsername?: boolean;
    }) => void;
    onAdminRenameUser?: (
      clientId: string,
      newUsername: string
    ) => { ok: boolean; username?: string; error?: string };
    onAdminDeleteUser?: (
      clientId: string,
      username?: string | null
    ) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
    onPurgeAllGuests?: () =>
      | Promise<{ ok: boolean; deletedCount: number; deletedClientIds: string[] }>
      | { ok: boolean; deletedCount: number; deletedClientIds: string[] };
    registerMidnightTrigger?: (
      emitMidnightSse: (day: string, purgedGuestCount: number) => void
    ) => void;
    onRemoteControl?: (cmd: RemoteControlCommand) => void;
    onForceLogoutUser?: (clientId?: string | null, username?: string | null) => void;
    syncFromFirestore?: () => Promise<void>;
    getMessagesOverview?: () => {
      rooms: any[];
      registeredUsers: any[];
      stats: any;
    };
  }
): void {
  type AccessStreamSubscriber = {
    res: express.Response;
    clientIds: string[];
    username: string | null;
    ipAddress: string;
  };
  const accessStreamSubscribers = new Set<AccessStreamSubscriber>();

  const parseQueryClientIds = (req: express.Request): string[] => {
    const ids: string[] = [];
    const add = (raw?: string | null) => {
      if (!raw) return;
      for (const part of raw.split(',')) {
        const clean = part.trim().slice(0, 64);
        if (clean && !ids.includes(clean)) ids.push(clean);
      }
    };
    if (typeof req.query.clientId === 'string') add(req.query.clientId);
    if (typeof req.query.clientIds === 'string') add(req.query.clientIds);
    return ids;
  };

  const broadcastAccessStreams = () => {
    for (const sub of accessStreamSubscribers) {
      try {
        const status = moderationService.evaluateAccess({
          clientIds: sub.clientIds,
          username: sub.username,
          ipAddress: sub.ipAddress,
        });
        sub.res.write(`event: moderation\ndata: ${JSON.stringify(status)}\n\n`);
      } catch {
        accessStreamSubscribers.delete(sub);
      }
    }
  };

  const broadcastControlToMatchingStreams = (rawCmd: RemoteControlCommand) => {
    const publicCmd = sanitizeRemoteCommandForPublic(rawCmd);
    for (const sub of accessStreamSubscribers) {
      try {
        const cmds = moderationService.getMatchingRemoteCommands({
          clientIds: sub.clientIds,
          username: sub.username,
          ipAddress: sub.ipAddress,
        });
        if (cmds.some((c) => c.id === publicCmd.id)) {
          sub.res.write(`event: control\ndata: ${JSON.stringify(publicCmd)}\n\n`);
        }
      } catch {
        accessStreamSubscribers.delete(sub);
      }
    }
  };

  deps.registerMidnightTrigger?.((day: string, purgedGuestCount: number) => {
    for (const sub of accessStreamSubscribers) {
      try {
        sub.res.write(
          `event: midnight_rollover\ndata: ${JSON.stringify({ day, purgedGuestCount })}\n\n`
        );
      } catch {
        accessStreamSubscribers.delete(sub);
      }
    }
    broadcastAccessStreams();
  });

  // Public access-status endpoint polled/queried by client OS & apps
  app.get('/api/identity/access-status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const clientIds = parseQueryClientIds(req);
    const username = typeof req.query.username === 'string' ? req.query.username.trim() : null;
    const ipAddress = deps.getClientIp(req);
    const status = moderationService.evaluateAccess({ clientIds, username, ipAddress });
    return res.json(status);
  });

  // Real-time Server-Sent Events stream for instant desktop lockout & unblock updates
  app.get('/api/identity/access-stream', (req, res) => {
    const clientIds = parseQueryClientIds(req);
    const username = typeof req.query.username === 'string' ? req.query.username.trim() : null;
    const ipAddress = deps.getClientIp(req);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sub: AccessStreamSubscriber = { res, clientIds, username, ipAddress };
    accessStreamSubscribers.add(sub);

    const initial = moderationService.evaluateAccess({ clientIds, username, ipAddress });
    res.write(`event: moderation\ndata: ${JSON.stringify(initial)}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAlive);
        accessStreamSubscribers.delete(sub);
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      accessStreamSubscribers.delete(sub);
    });
  });

  // Public blocked-user endpoints for submitting & checking unblock requests
  app.post('/api/moderation/unblock-requests', (req, res) => {
    try {
      const body = req.body || {};
      const clientIds: string[] = [];
      if (typeof body.clientId === 'string' && body.clientId.trim()) {
        clientIds.push(body.clientId.trim().slice(0, 64));
      }
      if (Array.isArray(body.clientIds)) {
        for (const c of body.clientIds) {
          if (typeof c === 'string' && c.trim() && !clientIds.includes(c.trim())) {
            clientIds.push(c.trim().slice(0, 64));
          }
        }
      }
      const username = typeof body.username === 'string' ? body.username.trim() : null;
      const ipAddress = deps.getClientIp(req);

      const { request, updated } = moderationService.submitUnblockRequest({
        clientIds,
        username,
        ipAddress,
        requesterEmail: body.requesterEmail,
        appealMessage: body.appealMessage,
      });

      return res.status(updated ? 200 : 201).json({
        ok: true,
        request: sanitizeUnblockRequestForPublic(request),
        updated,
      });
    } catch (err: any) {
      return res.status(400).json({ ok: false, error: err?.message || 'Failed to submit unblock request' });
    }
  });

  app.get('/api/moderation/unblock-requests/mine', (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const clientIds = parseQueryClientIds(req);
    const username = typeof req.query.username === 'string' ? req.query.username.trim() : null;
    const ipAddress = deps.getClientIp(req);
    const requests = moderationService
      .listUnblockRequests({ clientIds, username, ipAddress })
      .map(sanitizeUnblockRequestForPublic);
    const moderation = moderationService.evaluateAccess({ clientIds, username, ipAddress });
    return res.json({ ok: true, requests, moderation });
  });

  // Admin Global Users Directory + Blocks + Username Rules + Unblock Requests
  app.get('/api/admin/users', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    try {
      await Promise.all([
        deps.syncFromFirestore?.(),
        moderationService.hydrateFromFirestore(),
      ]);
    } catch {
      // ignore non-fatal sync failures
    }
    const payload = moderationService.buildGlobalUsersDirectory({
      telemetryDirectory: deps.getAggregatedDirectory(),
      registeredChatUsers: deps.getRegisteredChatUsers(),
      supportRequests: deps.getSupportRequests(),
    });
    return res.json(payload);
  });

  // Admin Account Rename API
  app.post('/api/admin/users/:clientId/rename', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    const clientId = String(req.params.clientId || '').trim();
    const newUsername = String(req.body?.newUsername || '').trim().replace(/\s+/g, ' ');
    if (!clientId) {
      return res.status(400).json({ ok: false, error: 'Target clientId is required.' });
    }
    if (newUsername.length < 3 || newUsername.length > 24) {
      return res.status(400).json({ ok: false, error: 'Username must be between 3 and 24 characters.' });
    }
    if (!/^[a-zA-Z0-9 ._-]+$/.test(newUsername)) {
      return res.status(400).json({
        ok: false,
        error: 'Use only letters, numbers, spaces, dots (.), underscores (_), or hyphens (-).',
      });
    }
    if (!/[a-zA-Z0-9]/.test(newUsername)) {
      return res.status(400).json({
        ok: false,
        error: 'Username must include at least one letter or number.',
      });
    }
    if (/^(Member|User)-[A-Fa-f0-9]{4}$/i.test(newUsername)) {
      return res.status(400).json({ ok: false, error: 'Please choose a custom personal username.' });
    }
    const ruleViolation = moderationService.checkUsernameRule(newUsername);
    if (ruleViolation) {
      return res.status(400).json({ ok: false, error: `Username blocked by policy: ${ruleViolation.reason}` });
    }

    if (deps.onAdminRenameUser) {
      const result = deps.onAdminRenameUser(clientId, newUsername);
      if (!result.ok) {
        return res.status(400).json({ ok: false, error: result.error || 'Failed to rename account.' });
      }
    } else {
      moderationService.renameUserTargets(clientId, newUsername);
    }

    broadcastAccessStreams();
    return res.json({ ok: true, username: newUsername, clientId });
  });

  // Admin Account Delete API
  app.delete('/api/admin/users/:clientId', async (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    const clientId = String(req.params.clientId || '').trim();
    const targetUsername =
      typeof req.query.username === 'string'
        ? req.query.username.trim()
        : typeof req.body?.username === 'string'
        ? req.body.username.trim()
        : null;
    if (!clientId) {
      return res.status(400).json({ ok: false, error: 'Target clientId is required.' });
    }

    if (deps.onAdminDeleteUser) {
      const result = await deps.onAdminDeleteUser(clientId, targetUsername);
      if (!result.ok) {
        return res.status(400).json({ ok: false, error: result.error || 'Failed to delete account.' });
      }
    } else {
      moderationService.markAccountDeleted(clientId, targetUsername);
    }

    broadcastAccessStreams();
    return res.json({ ok: true, deletedClientId: clientId });
  });

  // Admin Bulk Purge All Guest Accounts API
  app.post('/api/admin/users/purge-guests', async (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    try {
      const result = deps.onPurgeAllGuests
        ? await deps.onPurgeAllGuests()
        : { ok: true, deletedCount: 0, deletedClientIds: [] };
      broadcastAccessStreams();
      return res.json(result);
    } catch (err: any) {
      return res
        .status(500)
        .json({ ok: false, error: err?.message || 'Failed to purge guest accounts.' });
    }
  });

  // Issue a new block (Hard Block, Soft Block, Partial Block, Username Violation, or Nova Messaging Block; Indefinite or Timed)
  app.post('/api/admin/moderation/block', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    try {
      const body = req.body || {};
      const block = moderationService.issueBlock({
        type: body.type,
        targetClientId: body.targetClientId,
        targetUsername: body.targetUsername,
        targetIp: body.targetIp,
        matchIp: Boolean(body.matchIp),
        durationMode: body.durationMode === 'timed' ? 'timed' : 'indefinite',
        durationMinutes: body.durationMinutes !== undefined ? Number(body.durationMinutes) : null,
        reason: body.reason,
        issuedBy: body.issuedBy || 'Administrator',
        blacklistUsername: body.blacklistUsername !== false,
        forcedHandle: body.forcedHandle || null,
        blockedApps: Array.isArray(body.blockedApps) ? body.blockedApps : undefined,
        blockedCapabilities: Array.isArray(body.blockedCapabilities)
          ? body.blockedCapabilities
          : undefined,
      });

      deps.onModerationChanged?.({
        clientId: block.targetClientId,
        username: block.targetUsername,
        enforceRenameHandle:
          block.type === 'username_violation' ? block.forcedHandle || undefined : undefined,
        stripUsername: block.type === 'username_violation',
      });
      broadcastAccessStreams();

      return res.json({ ok: true, block });
    } catch (err: any) {
      return res.status(400).json({ ok: false, error: err?.message || 'Failed to issue block' });
    }
  });

  // Full Remote Control Console action (close windows, open/close app, force logout, send notice, set theme)
  app.post('/api/admin/moderation/control', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    try {
      const body = req.body || {};
      const cmd = moderationService.issueRemoteControl({
        action: body.action,
        appId: body.appId,
        message: body.message,
        theme: body.theme,
        targetClientId: body.targetClientId,
        targetUsername: body.targetUsername,
        targetIp: body.targetIp,
        matchIp: Boolean(body.matchIp),
        issuedBy: body.issuedBy || 'Administrator',
      });

      if (cmd.action === 'force_logout') {
        deps.onForceLogoutUser?.(cmd.targetClientId, cmd.targetUsername);
      }

      const publicCmd = sanitizeRemoteCommandForPublic(cmd);
      deps.onRemoteControl?.(publicCmd);
      broadcastControlToMatchingStreams(cmd);
      broadcastAccessStreams();

      return res.json({ ok: true, command: cmd });
    } catch (err: any) {
      return res.status(400).json({ ok: false, error: err?.message || 'Failed to issue remote control command' });
    }
  });

  // Revoke / Unblock by blockId or target
  app.post('/api/admin/moderation/unblock', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    const body = req.body || {};
    const revokedBy = String(body.revokedBy || 'Administrator').trim();
    if (body.blockId) {
      const block = moderationService.revokeBlock(String(body.blockId), revokedBy);
      if (!block) {
        return res.status(404).json({ ok: false, error: 'Block record not found' });
      }
      deps.onModerationChanged?.({
        clientId: block.targetClientId,
        username: block.targetUsername,
      });
      broadcastAccessStreams();
      return res.json({ ok: true, block });
    }

    const count = moderationService.revokeBlocksForTarget(
      {
        clientId: body.targetClientId,
        username: body.targetUsername,
        type: isValidBlockType(body.type) ? body.type : undefined,
      },
      revokedBy
    );
    deps.onModerationChanged?.({
      clientId: body.targetClientId,
      username: body.targetUsername,
    });
    broadcastAccessStreams();
    return res.json({ ok: true, revokedCount: count });
  });

  // Blocked Admin Self-Recovery / Re-Entry (requires active admin session + strict W1kipedia password)
  app.post('/api/moderation/admin-recover', (req, res) => {
    const isAdminHeader = req.headers['x-novaos-admin'] === 'true';
    const isBureaucratCaller = moderationService.isValidBureaucratToken(
      typeof req.headers['x-novaos-bureaucrat'] === 'string' ? req.headers['x-novaos-bureaucrat'].trim() : ''
    );
    if (!isAdminHeader && !isBureaucratCaller) {
      return res.status(403).json({ ok: false, error: 'Administrator session required.' });
    }
    const body = req.body || {};
    const passcode = typeof body.passcode === 'string' ? body.passcode : '';
    if (!moderationService.verifyAdminReentryPasscode(passcode)) {
      return res.status(403).json({ ok: false, error: 'Incorrect admin re-entry password.' });
    }

    const blockId = typeof body.blockId === 'string' ? body.blockId.trim() : '';
    const revokedBy = String(body.revokedBy || 'Administrator').trim();
    if (!blockId) {
      return res.status(400).json({ ok: false, error: 'blockId is required.' });
    }

    const block = moderationService.revokeBlock(blockId, revokedBy);
    if (!block) {
      return res.status(404).json({ ok: false, error: 'Block record not found' });
    }

    deps.onModerationChanged?.({
      clientId: block.targetClientId,
      username: block.targetUsername,
    });
    broadcastAccessStreams();
    return res.json({ ok: true, block });
  });

  // Approve or Deny an Unblock Request
  app.post('/api/admin/moderation/unblock-requests/:id/resolve', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    const body = req.body || {};
    const decision = body.decision === 'approved' ? 'approved' : body.decision === 'denied' ? 'denied' : null;
    if (!decision) {
      return res.status(400).json({ ok: false, error: 'decision must be "approved" or "denied"' });
    }
    const updated = moderationService.resolveUnblockRequest({
      id: req.params.id,
      decision,
      adminNote: body.adminNote,
      reviewedBy: body.reviewedBy || 'Administrator',
    });
    if (!updated) {
      return res.status(404).json({ ok: false, error: 'Unblock request not found' });
    }
    if (decision === 'approved') {
      deps.onModerationChanged?.({
        clientId: updated.targetClientId || updated.requesterClientId,
        username: updated.targetUsername || updated.requesterUsername,
      });
    }
    broadcastAccessStreams();
    return res.json({ ok: true, request: updated });
  });

  app.delete('/api/admin/moderation/unblock-requests/:id', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    const ok = moderationService.deleteUnblockRequest(req.params.id);
    return res.json({ ok });
  });

  app.delete('/api/admin/moderation/block/:id', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    const ok = moderationService.deleteBlockRecord(req.params.id);
    if (ok) broadcastAccessStreams();
    return res.json({ ok });
  });

  // Username Violation Rules CRUD
  app.post('/api/admin/moderation/username-rules', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    try {
      const body = req.body || {};
      const rule = moderationService.addUsernameRule({
        pattern: body.pattern,
        matchType: body.matchType === 'contains' ? 'contains' : 'exact',
        reason: body.reason,
        createdBy: body.createdBy || 'Administrator',
      });
      return res.json({ ok: true, rule });
    } catch (err: any) {
      return res.status(400).json({ ok: false, error: err?.message || 'Invalid username rule' });
    }
  });

  app.delete('/api/admin/moderation/username-rules/:id', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    const ok = moderationService.removeUsernameRule(req.params.id);
    return res.json({ ok });
  });

  // ---- Bureaucrat-Only Routes (Strict Wikipedia password token; Regular Admins CANNOT issue adminship) ----
  const getBureaucratToken = (req: express.Request): string => {
    const raw = req.headers['x-novaos-bureaucrat'];
    return typeof raw === 'string' ? raw.trim() : '';
  };

  app.post('/api/bureaucrat/unlock', (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const token = moderationService.verifyBureaucratPasswordAndIssueToken(password);
    if (!token) {
      return res.status(403).json({ ok: false, error: 'Incorrect bureaucrat password.' });
    }
    return res.json({ ok: true, token });
  });

  app.post('/api/bureaucrat/lock', (req, res) => {
    const token = getBureaucratToken(req);
    moderationService.revokeBureaucratToken(token);
    return res.json({ ok: true });
  });

  app.get('/api/bureaucrat/users', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (!moderationService.isValidBureaucratToken(getBureaucratToken(req))) {
      return res.status(403).json({
        ok: false,
        error: 'Bureaucrat privileges required (Settings > Admin Settings > Bureaucrat Settings).',
      });
    }
    try {
      await Promise.all([
        deps.syncFromFirestore?.(),
        moderationService.hydrateFromFirestore(),
      ]);
    } catch {
      // ignore non-fatal sync failures
    }
    const payload = moderationService.buildGlobalUsersDirectory({
      telemetryDirectory: deps.getAggregatedDirectory(),
      registeredChatUsers: deps.getRegisteredChatUsers(),
      supportRequests: deps.getSupportRequests(),
    });
    return res.json({
      ok: true,
      users: payload.users,
      stats: payload.stats,
      adminGrants: moderationService.listAdminGrants(),
    });
  });

  app.post('/api/bureaucrat/admins/grant', (req, res) => {
    if (!moderationService.isValidBureaucratToken(getBureaucratToken(req))) {
      return res.status(403).json({
        ok: false,
        error: 'Only Bureaucrats can issue adminship.',
      });
    }
    try {
      const body = req.body || {};
      const result = moderationService.grantAdminship({
        targetClientId: body.targetClientId,
        targetUsername: body.targetUsername,
        grantedBy: body.grantedBy || 'Bureaucrat',
      });
      deps.onModerationChanged?.({
        clientId: result.grant.targetClientId,
        username: result.grant.targetUsername,
      });
      broadcastAccessStreams();
      return res.json({ ok: true, ...result });
    } catch (err: any) {
      return res.status(400).json({ ok: false, error: err?.message || 'Failed to issue adminship.' });
    }
  });

  app.post('/api/bureaucrat/admins/revoke', (req, res) => {
    if (!moderationService.isValidBureaucratToken(getBureaucratToken(req))) {
      return res.status(403).json({
        ok: false,
        error: 'Only Bureaucrats can revoke adminship.',
      });
    }
    try {
      const body = req.body || {};
      const result = moderationService.revokeAdminship({
        targetClientId: body.targetClientId,
        targetUsername: body.targetUsername,
        revokedBy: body.revokedBy || 'Bureaucrat',
      });
      deps.onModerationChanged?.({
        clientId: body.targetClientId,
        username: body.targetUsername,
      });
      broadcastAccessStreams();
      return res.json({ ok: true, ...result });
    } catch (err: any) {
      return res.status(400).json({ ok: false, error: err?.message || 'Failed to revoke adminship.' });
    }
  });

  // ---- True Admin Random Access API Routes ----
  const parseRequestCookieMap = (cookieHeader?: string): Record<string, string> => {
    const out: Record<string, string> = {};
    if (!cookieHeader) return out;
    for (const part of cookieHeader.split(';')) {
      const idx = part.indexOf('=');
      if (idx <= 0) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
    return out;
  };

  const evaluateTrueAdminFromRequest = (req: express.Request): TrueAdminVerification => {
    const cookies = parseRequestCookieMap(req.headers.cookie);
    const headerCid =
      typeof req.headers['x-novaos-client-id'] === 'string'
        ? req.headers['x-novaos-client-id'].trim().slice(0, 64)
        : '';
    const queryCids = parseQueryClientIds(req);
    const cookieCid = cookies['novaos_cid']?.trim().slice(0, 64) || '';
    const clientIds = Array.from(new Set([headerCid, cookieCid, ...queryCids].filter(Boolean)));
    const username =
      (typeof req.headers['x-novaos-username'] === 'string'
        ? req.headers['x-novaos-username'].trim()
        : '') ||
      cookies['novaos_username_v1']?.trim() ||
      (typeof req.query.username === 'string' ? req.query.username.trim() : '') ||
      null;

    return moderationService.evaluateTrueAdmin({
      clientIds,
      username,
      ipAddress: deps.getClientIp(req),
      bureaucratToken: getBureaucratToken(req),
    });
  };

  app.get('/api/admin/random-access/status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const verification = evaluateTrueAdminFromRequest(req);
    return res.json({
      ok: true,
      ...verification,
    });
  });

  app.get('/api/admin/random-access/snapshot', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const verification = evaluateTrueAdminFromRequest(req);
    if (!verification.isTrueAdmin) {
      return res.status(403).json({
        ok: false,
        error: 'True Admin privileges required (unlock Bureaucrat Settings or receive active Adminship).',
        verification,
      });
    }
    try {
      await Promise.all([
        deps.syncFromFirestore?.(),
        moderationService.hydrateFromFirestore(),
      ]);
    } catch {
      // non-fatal
    }
    const dir = moderationService.buildGlobalUsersDirectory({
      telemetryDirectory: deps.getAggregatedDirectory(),
      registeredChatUsers: deps.getRegisteredChatUsers(),
      supportRequests: deps.getSupportRequests(),
    });
    const msgOverview = deps.getMessagesOverview?.() || { rooms: [], registeredUsers: [], stats: {} };
    const dmRooms = (msgOverview.rooms || []).filter((r: any) => r.kind === 'dm');
    const channels = (msgOverview.rooms || []).filter((r: any) => r.kind === 'channel');
    return res.json({
      ok: true,
      verification,
      stats: dir.stats,
      users: dir.users,
      adminGrants: moderationService.listAdminGrants(),
      activeBlocks: dir.blocks.filter((b) => isBlockCurrentlyActive(b)),
      pendingAppeals: (dir.unblockRequests || []).filter((a) => a.status === 'pending'),
      dmRooms,
      channels,
    });
  });

  app.post('/api/admin/random-access/pick', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const verification = evaluateTrueAdminFromRequest(req);
    if (!verification.isTrueAdmin) {
      return res.status(403).json({
        ok: false,
        error: 'True Admin privileges required for Random Access.',
        verification,
      });
    }
    try {
      await Promise.all([
        deps.syncFromFirestore?.(),
        moderationService.hydrateFromFirestore(),
      ]);
    } catch {
      // non-fatal
    }
    const dir = moderationService.buildGlobalUsersDirectory({
      telemetryDirectory: deps.getAggregatedDirectory(),
      registeredChatUsers: deps.getRegisteredChatUsers(),
      supportRequests: deps.getSupportRequests(),
    });
    const body = req.body || {};
    const onlineOnly = Boolean(body.onlineOnly);
    const excludeClientIds = Array.isArray(body.excludeClientIds)
      ? body.excludeClientIds.map(String)
      : [];
    const { target, poolSize } = moderationService.pickRandomDirectoryUser(dir.users, {
      onlineOnly,
      excludeClientIds,
    });

    const msgOverview = deps.getMessagesOverview?.() || { rooms: [], registeredUsers: [], stats: {} };
    const supportList = deps.getSupportRequests();

    const dmRooms = target
      ? (msgOverview.rooms || []).filter(
          (r: any) => r.kind === 'dm' && Array.isArray(r.participants) && r.participants.includes(target.clientId)
        )
      : [];
    const supportTickets = target
      ? supportList.filter(
          (s) =>
            (s.clientId && s.clientId === target.clientId) ||
            (target.username && s.username?.toLowerCase() === target.username.toLowerCase())
        )
      : [];
    const appeals = target
      ? moderationService.listUnblockRequests({
          clientId: target.clientId,
          username: target.username,
          ipAddress: target.ipAddress,
        })
      : [];

    return res.json({
      ok: true,
      verification,
      poolSize,
      target,
      dmRooms,
      supportTickets,
      appeals,
    });
  });

  app.get('/api/admin/random-access/lookup', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const verification = evaluateTrueAdminFromRequest(req);
    if (!verification.isTrueAdmin) {
      return res.status(403).json({
        ok: false,
        error: 'True Admin privileges required for Random Access.',
        verification,
      });
    }
    const rawTarget = typeof req.query.target === 'string' ? req.query.target.trim() : '';
    if (!rawTarget) {
      return res.status(400).json({ ok: false, error: 'Target username, clientId, IP, or email is required.' });
    }
    try {
      await Promise.all([
        deps.syncFromFirestore?.(),
        moderationService.hydrateFromFirestore(),
      ]);
    } catch {
      // non-fatal
    }
    const dir = moderationService.buildGlobalUsersDirectory({
      telemetryDirectory: deps.getAggregatedDirectory(),
      registeredChatUsers: deps.getRegisteredChatUsers(),
      supportRequests: deps.getSupportRequests(),
    });
    const target = moderationService.findDirectoryUser(dir.users, rawTarget);
    if (!target) {
      return res.status(404).json({ ok: false, error: `No user matched "${rawTarget}".` });
    }

    const msgOverview = deps.getMessagesOverview?.() || { rooms: [], registeredUsers: [], stats: {} };
    const supportList = deps.getSupportRequests();
    const dmRooms = (msgOverview.rooms || []).filter(
      (r: any) => r.kind === 'dm' && Array.isArray(r.participants) && r.participants.includes(target.clientId)
    );
    const supportTickets = supportList.filter(
      (s) =>
        (s.clientId && s.clientId === target.clientId) ||
        (target.username && s.username?.toLowerCase() === target.username.toLowerCase())
    );
    const appeals = moderationService.listUnblockRequests({
      clientId: target.clientId,
      username: target.username,
      ipAddress: target.ipAddress,
    });

    return res.json({
      ok: true,
      verification,
      target,
      dmRooms,
      supportTickets,
      appeals,
    });
  });
}
