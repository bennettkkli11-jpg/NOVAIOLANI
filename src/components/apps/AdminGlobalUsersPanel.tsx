import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Cloud,
  Globe,
  Lock,
  Moon,
  Plus,
  Power,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldOff,
  SlidersHorizontal,
  Sun,
  Terminal,
  Trash2,
  Unlock,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import { sound } from '../../services/sound';
import { cookieService, validateUsernameCandidate } from '../../services/cookieService';
import { appRegistry } from '../../services/appRegistry';
import {
  ALL_PARTIAL_CAPABILITIES,
  PARTIAL_CAPABILITY_META,
  type ModerationBlockType as SharedModerationBlockType,
  type PartialCapability,
  type RemoteControlActionType,
} from '../../shared/moderationTypes';
import {
  broadcastModerationPing,
  formatBlockRemaining,
  type UnblockRequestClientRecord,
} from '../../services/userTelemetryClient';
import {
  auth,
  onFirebaseAuthChange,
  signInWithGoogleForVault,
  loadGlobalUsersFromFirestoreClient,
  subscribeGlobalUsersFromFirestoreClient,
  deleteGlobalUserFromFirestoreClient,
  syncGlobalUserToFirestoreClient,
  sanitizeGlobalUserDocIdClient,
  type FirestoreClientGlobalUser,
} from '../../services/firebaseService';

export type ModerationBlockType = SharedModerationBlockType;

export interface ModerationBlockRecord {
  id: string;
  type: ModerationBlockType;
  targetClientId: string | null;
  targetUsername: string | null;
  targetIp: string | null;
  matchIp: boolean;
  durationMode: 'indefinite' | 'timed';
  durationMinutes: number | null;
  reason: string;
  issuedBy: string;
  createdAt: number;
  expiresAt: number | null;
  revokedAt: number | null;
  revokedBy: string | null;
  forcedHandle?: string | null;
  resolvedAt?: number | null;
  blockedApps?: string[];
  blockedCapabilities?: PartialCapability[];
}

export interface BlockedUsernameRule {
  id: string;
  pattern: string;
  matchType: 'exact' | 'contains';
  reason: string;
  createdBy: string;
  createdAt: number;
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

export interface GlobalUsersPayload {
  stats: {
    totalUsers: number;
    onlineNow: number;
    hardBlocked: number;
    softBlocked: number;
    partialBlocked?: number;
    messagingBlocked: number;
    usernameViolations: number;
    activeBlocksTotal: number;
    usernameRulesCount: number;
    pendingUnblockRequests?: number;
  };
  users: GlobalUserEntry[];
  blocks: ModerationBlockRecord[];
  usernameRules: BlockedUsernameRule[];
  unblockRequests?: UnblockRequestClientRecord[];
}

interface AdminGlobalUsersPanelProps {
  adminUsername: string;
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
  onStatsChange?: (stats: GlobalUsersPayload['stats']) => void;
}

type DirectoryFilter =
  | 'all'
  | 'online'
  | 'guests'
  | 'blocked'
  | 'hard_block'
  | 'soft_block'
  | 'partial_block'
  | 'messaging_block'
  | 'username_violation';

type DurationUnit = 'minutes' | 'hours' | 'days';

const BLOCK_TYPE_META: Record<
  ModerationBlockType,
  {
    label: string;
    shortLabel: string;
    description: string;
    badgeClass: string;
    defaultReason: string;
  }
> = {
  hard_block: {
    label: 'Hard Block',
    shortLabel: 'Hard',
    description: 'Full OS lockout across desktop, identity, proxy, share, support & messaging.',
    badgeClass: 'bg-rose-500/15 border-rose-500/40 text-rose-300',
    defaultReason: 'Access suspended by NovaOS Administrator.',
  },
  soft_block: {
    label: 'Soft Block',
    shortLabel: 'Soft',
    description: 'Restricted read-only mode with top notice; blocks uploads, support & messaging writes.',
    badgeClass: 'bg-amber-500/15 border-amber-500/40 text-amber-300',
    defaultReason: 'Account placed in restricted soft-block mode by Administrator.',
  },
  partial_block: {
    label: 'Partial Block',
    shortLabel: 'Partial',
    description: 'Block only selected apps or capabilities (browsing, uploads, downloads, messaging, tickets, admin tools).',
    badgeClass: 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300',
    defaultReason: 'Selected apps or features have been restricted by Administrator.',
  },
  username_violation: {
    label: 'Username Violation',
    shortLabel: 'Name',
    description: 'Strips/blacklists username and forces a compliant rename or temporary handle lock.',
    badgeClass: 'bg-purple-500/15 border-purple-500/40 text-purple-300',
    defaultReason: 'Username violates NovaOS naming policy. Rename required.',
  },
  messaging_block: {
    label: 'Nova Messaging Block',
    shortLabel: 'Messaging',
    description: 'Suspends Nova Messages (sending, editing, reacting, creating DMs/channels).',
    badgeClass: 'bg-orange-500/15 border-orange-500/40 text-orange-300',
    defaultReason: 'Nova Messaging access has been suspended by Administrator.',
  },
};

function formatDateShort(ts: number): string {
  try {
    return new Date(ts).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export const AdminGlobalUsersPanel: React.FC<AdminGlobalUsersPanelProps> = ({
  adminUsername,
  onNotify,
  onStatsChange,
}) => {
  const [payload, setPayload] = useState<GlobalUsersPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<'directory' | 'blocks' | 'appeals' | 'rules'>('directory');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<DirectoryFilter>('all');
  const [nowTs, setNowTs] = useState<number>(() => Date.now());
  const [appealNotes, setAppealNotes] = useState<Record<string, string>>({});
  const [resolvingAppealId, setResolvingAppealId] = useState<string | null>(null);
  const currentClientIds = useMemo(() => cookieService.getAllKnownClientIds(), []);

  // Block composer modal state
  const [composerOpen, setComposerOpen] = useState(false);
  const [targetClientId, setTargetClientId] = useState('');
  const [targetUsername, setTargetUsername] = useState('');
  const [targetIp, setTargetIp] = useState('');
  const [matchIp, setMatchIp] = useState(false);
  const [blockType, setBlockType] = useState<ModerationBlockType>('hard_block');
  const [durationMode, setDurationMode] = useState<'indefinite' | 'timed'>('indefinite');
  const [durationAmount, setDurationAmount] = useState<string>('60');
  const [durationUnit, setDurationUnit] = useState<DurationUnit>('minutes');
  const [reason, setReason] = useState('');
  const [blacklistUsername, setBlacklistUsername] = useState(true);
  const [forcedHandle, setForcedHandle] = useState('');
  const [selectedBlockedApps, setSelectedBlockedApps] = useState<string[]>([]);
  const [selectedBlockedCapabilities, setSelectedBlockedCapabilities] = useState<PartialCapability[]>([]);
  const [submittingBlock, setSubmittingBlock] = useState(false);

  // Full Admin Remote Control Console state
  const [controlModalOpen, setControlModalOpen] = useState(false);
  const [controlTargetClientId, setControlTargetClientId] = useState('');
  const [controlTargetUsername, setControlTargetUsername] = useState('');
  const [controlTargetIp, setControlTargetIp] = useState('');
  const [controlMatchIp, setControlMatchIp] = useState(false);
  const [controlAppId, setControlAppId] = useState('browser');
  const [controlNoticeMsg, setControlNoticeMsg] = useState('');
  const [sendingControl, setSendingControl] = useState(false);
  const [controlFeedback, setControlFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [controlUserSnapshot, setControlUserSnapshot] = useState<GlobalUserEntry | null>(null);

  // Username rule creator state
  const [rulePattern, setRulePattern] = useState('');
  const [ruleMatchType, setRuleMatchType] = useState<'exact' | 'contains'>('contains');
  const [ruleReason, setRuleReason] = useState('Disallowed username pattern');
  const [submittingRule, setSubmittingRule] = useState(false);

  // Account Rename state
  const [renameModalUser, setRenameModalUser] = useState<GlobalUserEntry | null>(null);
  const [renameInput, setRenameInput] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [submittingRename, setSubmittingRename] = useState(false);

  // Account Delete & Bulk Guest Purge state
  const [deleteModalUser, setDeleteModalUser] = useState<GlobalUserEntry | null>(null);
  const [submittingDelete, setSubmittingDelete] = useState(false);
  const [purgeGuestsModalOpen, setPurgeGuestsModalOpen] = useState(false);
  const [submittingPurgeGuests, setSubmittingPurgeGuests] = useState(false);

  const [composerError, setComposerError] = useState<string | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(() => auth.currentUser);
  const [firestoreUsers, setFirestoreUsers] = useState<FirestoreClientGlobalUser[]>([]);
  const deletedIdsRef = useRef<Set<string>>(new Set());
  const allCatalogApps = useMemo(() => appRegistry.getApps(true, false), []);

  useEffect(() => {
    const unsub = onFirebaseAuthChange((fbUser) => {
      setFirebaseUser(fbUser);
      if (!fbUser || !fbUser.emailVerified) {
        setFirestoreUsers([]);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!firebaseUser?.emailVerified) return;
    let active = true;
    void loadGlobalUsersFromFirestoreClient()
      .then((list) => {
        if (active) {
          setFirestoreUsers(list.filter((u) => !deletedIdsRef.current.has(u.clientId)));
        }
      })
      .catch(() => {});

    const unsub = subscribeGlobalUsersFromFirestoreClient(
      (list) => {
        if (active) {
          setFirestoreUsers(list.filter((u) => !deletedIdsRef.current.has(u.clientId)));
        }
      },
      () => {}
    );
    return () => {
      active = false;
      unsub();
    };
  }, [firebaseUser]);

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/users', {
        headers: { 'x-novaos-admin': 'true' },
        cache: 'no-store',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setErrorMsg(err.error || `Failed to load global users (HTTP ${res.status})`);
        return;
      }
      const data = (await res.json()) as GlobalUsersPayload;
      setPayload(data);
      onStatsChange?.(data.stats);

      if (auth.currentUser?.emailVerified) {
        const existingFs = await loadGlobalUsersFromFirestoreClient().catch(() => []);
        const fsSet = new Set(existingFs.map((f) => f.clientId));
        setFirestoreUsers(existingFs.filter((u) => !deletedIdsRef.current.has(u.clientId)));

        if (auth.currentUser.email === 'bennettkkli11@gmail.com') {
          for (const srvUser of data.users || []) {
            if (deletedIdsRef.current.has(srvUser.clientId)) continue;
            const docId = sanitizeGlobalUserDocIdClient(srvUser.clientId);
            if (!docId || fsSet.has(docId) || deletedIdsRef.current.has(docId)) continue;
            void syncGlobalUserToFirestoreClient({
              clientId: srvUser.clientId,
              username: srvUser.username,
              isGuest: srvUser.isGuest,
              isAdmin: srvUser.isAdmin,
              platform: srvUser.platform,
              language: srvUser.language,
              firstSeenAtMs: srvUser.firstSeenAt,
              lastSeenAtMs: srvUser.lastSeenAt,
              visitCount: srvUser.visitCount,
            }).catch(() => {});
          }
        }
      }
    } catch {
      setErrorMsg('Network error loading global users list.');
    } finally {
      setLoading(false);
    }
  }, [onStatsChange]);

  useEffect(() => {
    void loadDirectory();
    const poll = window.setInterval(() => {
      void loadDirectory();
    }, 10000);
    return () => window.clearInterval(poll);
  }, [loadDirectory]);

  useEffect(() => {
    const ticker = window.setInterval(() => {
      setNowTs(Date.now());
    }, 1000);
    return () => window.clearInterval(ticker);
  }, []);

  const openBlockComposer = (
    presetType: ModerationBlockType,
    user?: GlobalUserEntry | null
  ) => {
    sound.playClick();
    setBlockType(presetType);
    const hasRealClientId = Boolean(
      user && !user.clientId.startsWith('name:') && !user.clientId.startsWith('ip:')
    );
    setTargetClientId(hasRealClientId && user ? user.clientId : '');
    const isGenericGuest = Boolean(
      user &&
        hasRealClientId &&
        (user.isGuest || user.username === 'Guest' || user.username === 'Anonymous')
    );
    setTargetUsername(
      user?.username && !isGenericGuest && user.username !== 'Anonymous' ? user.username : ''
    );
    setTargetIp(user?.ipAddress && user.ipAddress !== 'unknown' ? user.ipAddress : '');
    setMatchIp(false);
    setDurationMode('indefinite');
    setDurationAmount('60');
    setDurationUnit('minutes');
    setReason('');
    setBlacklistUsername(true);
    setForcedHandle('');
    setSelectedBlockedApps([]);
    setSelectedBlockedCapabilities([]);
    setComposerError(null);
    setComposerOpen(true);
  };

  const openControlConsole = (user?: GlobalUserEntry | null) => {
    sound.playClick();
    const hasRealClientId = Boolean(
      user && !user.clientId.startsWith('name:') && !user.clientId.startsWith('ip:')
    );
    setControlTargetClientId(hasRealClientId && user ? user.clientId : '');
    const isGenericGuest = Boolean(
      user &&
        hasRealClientId &&
        (user.isGuest || user.username === 'Guest' || user.username === 'Anonymous')
    );
    setControlTargetUsername(
      user?.username && !isGenericGuest && user.username !== 'Anonymous' ? user.username : ''
    );
    setControlTargetIp(user?.ipAddress && user.ipAddress !== 'unknown' ? user.ipAddress : '');
    setControlMatchIp(false);
    setControlAppId('browser');
    setControlNoticeMsg('');
    setControlFeedback(null);
    setControlUserSnapshot(user || null);
    setControlModalOpen(true);
  };

  const sendRemoteControl = async (
    action: RemoteControlActionType,
    extra?: { appId?: string; message?: string; theme?: 'dark' | 'light' }
  ) => {
    if (sendingControl) return;
    const cleanCid = controlTargetClientId.trim();
    const cleanUser = controlTargetUsername.trim();
    const cleanIp = controlTargetIp.trim();
    if (!cleanCid && !cleanUser && !cleanIp) {
      setControlFeedback({
        ok: false,
        text: 'Provide a Client ID, Username, or IP Address target first.',
      });
      return;
    }
    if (action === 'send_notice' && !extra?.message?.trim()) {
      setControlFeedback({ ok: false, text: 'Enter a notice message to send.' });
      return;
    }
    setSendingControl(true);
    setControlFeedback(null);
    sound.playClick();
    try {
      const res = await fetch('/api/admin/moderation/control', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-novaos-admin': 'true',
        },
        body: JSON.stringify({
          action,
          appId: extra?.appId,
          message: extra?.message?.trim(),
          theme: extra?.theme,
          targetClientId: cleanCid || null,
          targetUsername: cleanUser || null,
          targetIp: cleanIp || null,
          matchIp: controlMatchIp && Boolean(cleanIp),
          issuedBy: adminUsername || 'Administrator',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setControlFeedback({
          ok: false,
          text: data.error || 'Failed to send remote control command.',
        });
        return;
      }
      sound.playNotification();
      const targetLabel = cleanUser || cleanCid || cleanIp;
      const summary =
        action === 'close_all_windows'
          ? `Closed all windows for ${targetLabel}`
          : action === 'force_logout'
          ? `Forced log out for ${targetLabel}`
          : action === 'open_app'
          ? `Launched ${extra?.appId} for ${targetLabel}`
          : action === 'close_app'
          ? `Closed ${extra?.appId} for ${targetLabel}`
          : action === 'set_theme'
          ? `Set ${extra?.theme} theme for ${targetLabel}`
          : `Sent Administrator Notice to ${targetLabel}`;
      setControlFeedback({ ok: true, text: summary });
      if (action === 'send_notice') setControlNoticeMsg('');
      broadcastModerationPing();
      onNotify?.(summary, 'success');
      await loadDirectory();
    } catch {
      setControlFeedback({ ok: false, text: 'Network error sending control command.' });
    } finally {
      setSendingControl(false);
    }
  };

  const computedMinutes = useMemo(() => {
    const val = Number(durationAmount);
    if (!Number.isFinite(val) || val <= 0) return 0;
    if (durationUnit === 'hours') return Math.round(val * 60);
    if (durationUnit === 'days') return Math.round(val * 1440);
    return Math.round(val);
  }, [durationAmount, durationUnit]);

  const handleIssueBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingBlock) return;

    const cleanCid = targetClientId.trim();
    const cleanUser = targetUsername.trim();
    const cleanIp = targetIp.trim();
    if (!cleanCid && !cleanUser && !cleanIp) {
      setComposerError('Provide at least one target: Client ID, Username, or IP Address.');
      return;
    }
    if (durationMode === 'timed' && computedMinutes <= 0) {
      setComposerError('Enter a valid positive duration for timed blocks.');
      return;
    }
    if (
      blockType === 'partial_block' &&
      selectedBlockedApps.length === 0 &&
      selectedBlockedCapabilities.length === 0
    ) {
      setComposerError('Select at least one app or capability to restrict for a Partial Block.');
      return;
    }

    setSubmittingBlock(true);
    setComposerError(null);
    setErrorMsg(null);
    sound.playClick();

    try {
      const res = await fetch('/api/admin/moderation/block', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-novaos-admin': 'true',
        },
        body: JSON.stringify({
          type: blockType,
          targetClientId: cleanCid || null,
          targetUsername: cleanUser || null,
          targetIp: cleanIp || null,
          matchIp: matchIp && Boolean(cleanIp),
          durationMode,
          durationMinutes: durationMode === 'timed' ? computedMinutes : null,
          reason: reason.trim() || BLOCK_TYPE_META[blockType].defaultReason,
          issuedBy: adminUsername || 'Administrator',
          blacklistUsername: blockType === 'username_violation' ? blacklistUsername : false,
          forcedHandle: blockType === 'username_violation' && forcedHandle.trim() ? forcedHandle.trim() : null,
          blockedApps: blockType === 'partial_block' ? selectedBlockedApps : [],
          blockedCapabilities: blockType === 'partial_block' ? selectedBlockedCapabilities : [],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setComposerError(data.error || 'Failed to apply moderation block.');
        return;
      }
      sound.playNotification();
      setComposerOpen(false);
      await loadDirectory();
      broadcastModerationPing();
      onNotify?.(
        `Applied ${BLOCK_TYPE_META[blockType].label} (${
          durationMode === 'indefinite' ? 'Indefinite' : `${computedMinutes}m`
        }) to ${cleanUser || cleanCid || cleanIp}`,
        'success'
      );
    } catch {
      setComposerError('Network error issuing moderation block.');
    } finally {
      setSubmittingBlock(false);
    }
  };

  const handleRevokeBlock = async (blockId: string) => {
    sound.playClick();
    try {
      const res = await fetch('/api/admin/moderation/unblock', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-novaos-admin': 'true',
        },
        body: JSON.stringify({
          blockId,
          revokedBy: adminUsername || 'Administrator',
        }),
      });
      if (res.ok) {
        sound.playNotification();
        await loadDirectory();
        broadcastModerationPing();
        onNotify?.('Block revoked', 'success');
      }
    } catch {
      onNotify?.('Failed to revoke block', 'info');
    }
  };

  const handleUnblockAllForUser = async (user: GlobalUserEntry) => {
    sound.playClick();
    try {
      const res = await fetch('/api/admin/moderation/unblock', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-novaos-admin': 'true',
        },
        body: JSON.stringify({
          targetClientId: user.clientId.startsWith('name:') || user.clientId.startsWith('ip:') ? null : user.clientId,
          targetUsername: user.username !== 'Anonymous' ? user.username : null,
          revokedBy: adminUsername || 'Administrator',
        }),
      });
      if (res.ok) {
        sound.playNotification();
        await loadDirectory();
        broadcastModerationPing();
        onNotify?.(`Removed all active blocks for ${user.username}`, 'success');
      }
    } catch {
      onNotify?.('Failed to unblock user', 'info');
    }
  };

  const handleDeleteBlockRecord = async (blockId: string) => {
    sound.playClick();
    try {
      const res = await fetch(`/api/admin/moderation/block/${encodeURIComponent(blockId)}`, {
        method: 'DELETE',
        headers: { 'x-novaos-admin': 'true' },
      });
      if (res.ok) {
        await loadDirectory();
        broadcastModerationPing();
        onNotify?.('Removed block log record', 'info');
      }
    } catch {
      // ignore
    }
  };

  const handleResolveAppeal = async (id: string, decision: 'approved' | 'denied') => {
    if (resolvingAppealId) return;
    setResolvingAppealId(id);
    sound.playClick();
    try {
      const res = await fetch(`/api/admin/moderation/unblock-requests/${encodeURIComponent(id)}/resolve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-novaos-admin': 'true',
        },
        body: JSON.stringify({
          decision,
          adminNote: (appealNotes[id] || '').trim(),
          reviewedBy: adminUsername || 'Administrator',
        }),
      });
      if (res.ok) {
        sound.playNotification();
        await loadDirectory();
        broadcastModerationPing();
        onNotify?.(
          decision === 'approved'
            ? `Approved appeal ${id} and unblocked user`
            : `Denied unblock request ${id}`,
          decision === 'approved' ? 'success' : 'info'
        );
      }
    } catch {
      onNotify?.('Failed to resolve unblock request', 'info');
    } finally {
      setResolvingAppealId(null);
    }
  };

  const handleDeleteAppeal = async (id: string) => {
    sound.playClick();
    try {
      const res = await fetch(`/api/admin/moderation/unblock-requests/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'x-novaos-admin': 'true' },
      });
      if (res.ok) {
        await loadDirectory();
      }
    } catch {
      // ignore
    }
  };

  const handleAddUsernameRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rulePattern.trim() || submittingRule) return;
    setSubmittingRule(true);
    sound.playClick();
    try {
      const res = await fetch('/api/admin/moderation/username-rules', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-novaos-admin': 'true',
        },
        body: JSON.stringify({
          pattern: rulePattern.trim(),
          matchType: ruleMatchType,
          reason: ruleReason.trim() || 'Blocked username pattern',
          createdBy: adminUsername || 'Administrator',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to add username rule.');
        return;
      }
      setRulePattern('');
      await loadDirectory();
      onNotify?.(`Added username rule "${data.rule?.pattern}"`, 'success');
    } catch {
      setErrorMsg('Network error adding username rule.');
    } finally {
      setSubmittingRule(false);
    }
  };

  const handleRemoveUsernameRule = async (id: string) => {
    sound.playClick();
    try {
      const res = await fetch(`/api/admin/moderation/username-rules/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'x-novaos-admin': 'true' },
      });
      if (res.ok) {
        await loadDirectory();
        onNotify?.('Username violation rule deleted', 'info');
      }
    } catch {
      // ignore
    }
  };

  const mergedUsers = useMemo(() => {
    const base = payload?.users || [];
    const byId = new Map<string, GlobalUserEntry>();
    const sanitizedToOriginal = new Map<string, string>();

    for (const u of base) {
      if (deletedIdsRef.current.has(u.clientId)) continue;
      byId.set(u.clientId, { ...u, sources: [...u.sources] });
      const san = sanitizeGlobalUserDocIdClient(u.clientId);
      if (san) sanitizedToOriginal.set(san, u.clientId);
    }

    for (const fu of firestoreUsers) {
      if (deletedIdsRef.current.has(fu.clientId)) continue;
      const origKey = sanitizedToOriginal.get(fu.clientId) || fu.clientId;
      const existing = byId.get(origKey);
      if (existing) {
        if (!existing.sources.includes('Firestore')) {
          existing.sources.push('Firestore');
        }
        if (fu.lastSeenAtMs > existing.lastSeenAt) {
          existing.lastSeenAt = fu.lastSeenAtMs;
        }
        existing.visitCount = Math.max(existing.visitCount, fu.visitCount || 1);
      } else {
        byId.set(fu.clientId, {
          clientId: fu.clientId,
          username: fu.username,
          emails: [],
          ipAddress: 'unknown',
          locationSummary: '—',
          timezone: '',
          platform: fu.platform || '',
          language: fu.language || '',
          isOnline: false,
          isAdmin: Boolean(fu.isAdmin),
          isGuest: Boolean(fu.isGuest),
          handleLocked: true,
          visitCount: fu.visitCount || 1,
          firstSeenAt: fu.firstSeenAtMs,
          lastSeenAt: fu.lastSeenAtMs,
          sources: ['Firestore'],
          activeBlocks: [],
          effectiveStatus: 'active',
        });
      }
    }

    return Array.from(byId.values()).sort(
      (a, b) => Number(b.isOnline) - Number(a.isOnline) || b.lastSeenAt - a.lastSeenAt
    );
  }, [payload, firestoreUsers]);

  const guestUsersCount = useMemo(
    () => mergedUsers.filter((u) => u.isGuest || u.username.trim().toLowerCase() === 'guest').length,
    [mergedUsers]
  );

  const filteredUsers = useMemo(() => {
    const list = mergedUsers;
    const q = search.trim().toLowerCase();
    return list.filter((u) => {
      if (filter === 'online' && !u.isOnline) return false;
      if (filter === 'guests' && !(u.isGuest || u.username.trim().toLowerCase() === 'guest')) {
        return false;
      }
      if (filter === 'blocked' && u.activeBlocks.length === 0) return false;
      if (
        (filter === 'hard_block' ||
          filter === 'soft_block' ||
          filter === 'partial_block' ||
          filter === 'messaging_block' ||
          filter === 'username_violation') &&
        !u.activeBlocks.some((b) => b.type === filter)
      ) {
        return false;
      }
      if (!q) return true;
      const hay = [
        u.username,
        u.clientId,
        u.ipAddress,
        u.locationSummary,
        u.timezone,
        u.platform,
        ...u.emails,
        ...u.sources,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [mergedUsers, search, filter]);

  const stats = payload?.stats;

  return (
    <div className="space-y-4">
      {errorMsg && (
        <div className="p-3 rounded-lg bg-rose-950/60 border border-rose-800 text-xs text-rose-200 flex items-center justify-between gap-3">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-rose-300 hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 7-Card Global KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
        <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
          <div className="text-[11px] text-slate-400">Global Users</div>
          <div className="text-xl font-bold font-mono tabular-nums text-white mt-0.5">
            {mergedUsers.length}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
          <div className="text-[11px] text-slate-400">Online Now</div>
          <div className="text-xl font-bold font-mono tabular-nums text-emerald-400 mt-0.5">
            {stats?.onlineNow ?? 0}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
          <div className="text-[11px] text-slate-400">Hard Blocked</div>
          <div className="text-xl font-bold font-mono tabular-nums text-rose-400 mt-0.5">
            {stats?.hardBlocked ?? 0}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
          <div className="text-[11px] text-slate-400">Soft Blocked</div>
          <div className="text-xl font-bold font-mono tabular-nums text-amber-400 mt-0.5">
            {stats?.softBlocked ?? 0}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
          <div className="text-[11px] text-slate-400">Partial Blocked</div>
          <div className="text-xl font-bold font-mono tabular-nums text-cyan-400 mt-0.5">
            {stats?.partialBlocked ?? 0}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
          <div className="text-[11px] text-slate-400">Messaging Blocked</div>
          <div className="text-xl font-bold font-mono tabular-nums text-orange-400 mt-0.5">
            {stats?.messagingBlocked ?? 0}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
          <div className="text-[11px] text-slate-400">Name Violations</div>
          <div className="text-xl font-bold font-mono tabular-nums text-purple-400 mt-0.5">
            {stats?.usernameViolations ?? 0}
          </div>
        </div>
      </div>

      {/* Sub-Tabs & Global Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800">
          <button
            type="button"
            onClick={() => setSubTab('directory')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 ${
              subTab === 'directory'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Globe className="w-3.5 h-3.5 text-sky-400" />
            <span>Global Users ({mergedUsers.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('blocks')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 ${
              subTab === 'blocks'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Ban className="w-3.5 h-3.5 text-rose-400" />
            <span>Blocks Log ({payload?.blocks.length ?? 0})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('appeals')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 ${
              subTab === 'appeals'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Unlock className="w-3.5 h-3.5 text-emerald-400" />
            <span>
              Unblock Requests ({payload?.stats.pendingUnblockRequests ?? 0} pending)
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('rules')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 ${
              subTab === 'rules'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <UserX className="w-3.5 h-3.5 text-purple-400" />
            <span>Username Rules ({payload?.usernameRules.length ?? 0})</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {!firebaseUser?.emailVerified && (
            <button
              type="button"
              onClick={() => {
                sound.playClick();
                void signInWithGoogleForVault()
                  .then(() => {
                    onNotify?.('Signed in to Firestore Global Log sync.', 'success');
                    void loadDirectory();
                  })
                  .catch(() => {
                    onNotify?.('Firestore sign-in cancelled or failed.', 'info');
                  });
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white transition-colors"
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>Sync Firestore</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => openControlConsole(null)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-semibold text-white transition-colors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Control Console</span>
          </button>
          <button
            type="button"
            onClick={() => openBlockComposer('partial_block', null)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Issue Manual Block</span>
          </button>
          <button
            type="button"
            disabled={guestUsersCount === 0}
            onClick={() => {
              sound.playClick();
              setPurgeGuestsModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-950/90 hover:bg-red-700 disabled:opacity-40 border border-red-800 text-xs font-semibold text-red-200 hover:text-white transition-colors"
            title="Permanently delete all guest accounts and terminate active guest sessions"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Purge Guests ({guestUsersCount})</span>
          </button>
          <button
            type="button"
            onClick={() => void loadDirectory()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-medium text-slate-200 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* TAB 1: GLOBAL USERS LIST */}
      {subTab === 'directory' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by username, clientId, IP, email, location, source..."
                className="w-full bg-slate-900 border border-slate-800 focus:border-sky-500 rounded-lg pl-8 pr-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'online', label: 'Online' },
                  { id: 'guests', label: `Guests (${guestUsersCount})` },
                  { id: 'blocked', label: 'Blocked' },
                  { id: 'hard_block', label: 'Hard' },
                  { id: 'soft_block', label: 'Soft' },
                  { id: 'partial_block', label: 'Partial' },
                  { id: 'messaging_block', label: 'Messaging' },
                  { id: 'username_violation', label: 'Username' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilter(f.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-colors ${
                    filter === f.id
                      ? 'bg-sky-500/20 border-sky-500/50 text-sky-300'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
            {filteredUsers.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No users match the current filter.
              </div>
            ) : (
              <div className="divide-y divide-slate-800">
                {filteredUsers.map((u) => (
                  <div
                    key={u.clientId}
                    className="p-3.5 hover:bg-slate-950/60 space-y-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2.5">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              u.isOnline ? 'bg-emerald-400' : 'bg-slate-600'
                            }`}
                            title={u.isOnline ? 'Online' : 'Offline'}
                          />
                          <span className="font-semibold text-white">{u.username}</span>
                          {currentClientIds.includes(u.clientId) && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-500/40 text-sky-300 text-[9px] font-bold">
                              YOU
                            </span>
                          )}
                          {u.isAdmin && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[9px] font-bold">
                              ADMIN
                            </span>
                          )}
                          {u.isGuest && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[9px] font-semibold">
                              GUEST
                            </span>
                          )}
                          {u.activeBlocks.length === 0 && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400 font-medium">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Clear</span>
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
                          <span className="font-mono text-slate-500">{u.clientId}</span>
                          <span>·</span>
                          <span className="font-mono text-slate-300">{u.ipAddress || 'unknown'}</span>
                          {u.locationSummary && u.locationSummary !== '—' && (
                            <>
                              <span>·</span>
                              <span>{u.locationSummary}</span>
                            </>
                          )}
                          <span>·</span>
                          <span>
                            Seen {formatDateShort(u.lastSeenAt)} ({u.visitCount} visit
                            {u.visitCount === 1 ? '' : 's'})
                          </span>
                        </div>

                        {u.emails.length > 0 && (
                          <div className="text-[11px] text-sky-300 truncate">
                            {u.emails.join(', ')}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openControlConsole(u)}
                          className="px-2.5 py-1 rounded-md bg-cyan-950/90 hover:bg-cyan-600 border border-cyan-600/80 text-[11px] font-semibold text-cyan-200 hover:text-white inline-flex items-center gap-1 transition-colors"
                          title="Open Full Remote Control & Partial Restriction Console for this user"
                        >
                          <SlidersHorizontal className="w-3 h-3" />
                          <span>Control</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openBlockComposer('partial_block', u)}
                          className="px-2.5 py-1 rounded-md bg-teal-950/80 hover:bg-teal-600 border border-teal-700/80 text-[11px] font-semibold text-teal-200 hover:text-white transition-colors"
                          title="Configure Granular Partial Block (Selected Apps or Capabilities)"
                        >
                          Partial
                        </button>
                        <button
                          type="button"
                          onClick={() => openBlockComposer('hard_block', u)}
                          className="px-2.5 py-1 rounded-md bg-rose-950/80 hover:bg-rose-600 border border-rose-700/80 text-[11px] font-semibold text-rose-200 hover:text-white transition-colors"
                          title="Issue Hard Block (Full Lockout)"
                        >
                          Hard Block
                        </button>
                        <button
                          type="button"
                          onClick={() => openBlockComposer('soft_block', u)}
                          className="px-2.5 py-1 rounded-md bg-amber-950/80 hover:bg-amber-600 border border-amber-700/80 text-[11px] font-semibold text-amber-200 hover:text-white transition-colors"
                          title="Issue Soft Block"
                        >
                          Soft
                        </button>
                        <button
                          type="button"
                          onClick={() => openBlockComposer('username_violation', u)}
                          className="px-2.5 py-1 rounded-md bg-purple-950/80 hover:bg-purple-600 border border-purple-700/80 text-[11px] font-semibold text-purple-200 hover:text-white transition-colors"
                          title="Flag Username Violation"
                        >
                          Name
                        </button>
                        <button
                          type="button"
                          onClick={() => openBlockComposer('messaging_block', u)}
                          className="px-2.5 py-1 rounded-md bg-orange-950/80 hover:bg-orange-600 border border-orange-700/80 text-[11px] font-semibold text-orange-200 hover:text-white transition-colors"
                          title="Block Nova Messaging"
                        >
                          Msg
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            sound.playClick();
                            setRenameModalUser(u);
                            setRenameInput(u.username === 'Anonymous' ? '' : u.username);
                            setRenameError(null);
                          }}
                          className="px-2.5 py-1 rounded-md bg-sky-950/80 hover:bg-sky-600 border border-sky-700/80 text-[11px] font-semibold text-sky-200 hover:text-white inline-flex items-center gap-1 transition-colors"
                          title="Rename this user's account handle"
                        >
                          <UserCheck className="w-3 h-3" />
                          <span>Rename</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            sound.playClick();
                            setDeleteModalUser(u);
                          }}
                          className="px-2.5 py-1 rounded-md bg-red-950/80 hover:bg-red-700 border border-red-800 text-[11px] font-semibold text-red-200 hover:text-white inline-flex items-center gap-1 transition-colors"
                          title={
                            u.isGuest || u.username.trim().toLowerCase() === 'guest'
                              ? 'Permanently delete this guest account'
                              : "Permanently delete this user's account"
                          }
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>
                            {u.isGuest || u.username.trim().toLowerCase() === 'guest'
                              ? 'Delete Guest'
                              : 'Delete'}
                          </span>
                        </button>
                        {u.activeBlocks.length > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleUnblockAllForUser(u)}
                            className="px-2.5 py-1 rounded-md bg-emerald-950/80 hover:bg-emerald-600 border border-emerald-700 text-[11px] font-semibold text-emerald-200 hover:text-white inline-flex items-center gap-1 transition-colors"
                            title="Revoke all active blocks for user"
                          >
                            <Unlock className="w-3 h-3" />
                            <span>Unblock</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {u.activeBlocks.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {u.activeBlocks.map((blk) => {
                          const partialSummary =
                            blk.type === 'partial_block'
                              ? [
                                  blk.blockedApps && blk.blockedApps.length > 0
                                    ? `Apps: ${blk.blockedApps.join(', ')}`
                                    : null,
                                  blk.blockedCapabilities && blk.blockedCapabilities.length > 0
                                    ? `Caps: ${blk.blockedCapabilities
                                        .map((c) => PARTIAL_CAPABILITY_META[c]?.label || c)
                                        .join(', ')}`
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(' | ')
                              : '';
                          return (
                            <div
                              key={blk.id}
                              className={`inline-flex items-center gap-2 px-2 py-1 rounded-md border text-[10px] font-medium ${BLOCK_TYPE_META[blk.type].badgeClass}`}
                            >
                              <span className="font-bold">{BLOCK_TYPE_META[blk.type].label}</span>
                              {partialSummary && (
                                <>
                                  <span className="opacity-60">·</span>
                                  <span className="font-mono max-w-[260px] truncate" title={partialSummary}>
                                    {partialSummary}
                                  </span>
                                </>
                              )}
                              <span className="opacity-60">·</span>
                              <span className="font-mono">
                                {blk.durationMode === 'indefinite'
                                  ? 'Indefinite'
                                  : formatBlockRemaining(blk.expiresAt, nowTs)}
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleRevokeBlock(blk.id)}
                                className="hover:text-white shrink-0 ml-0.5"
                                title={`Revoke this ${BLOCK_TYPE_META[blk.type].label}`}
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: BLOCKS AUDIT LOG */}
      {subTab === 'blocks' && (
        <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
          {!payload?.blocks.length ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No moderation blocks have been issued yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950 border-b border-slate-800 text-[11px] text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Type &amp; Status</th>
                    <th className="px-4 py-2.5 font-semibold">Target</th>
                    <th className="px-4 py-2.5 font-semibold">Time Frame</th>
                    <th className="px-4 py-2.5 font-semibold">Reason &amp; Issuer</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {payload.blocks.map((blk) => {
                    const isRevoked = Boolean(blk.revokedAt);
                    const isResolved = Boolean(blk.resolvedAt);
                    const isExpired =
                      blk.durationMode === 'timed' &&
                      blk.expiresAt !== null &&
                      blk.expiresAt <= nowTs;
                    const isActive = !isRevoked && !isResolved && !isExpired;
                    return (
                      <tr key={blk.id} className="hover:bg-slate-950/60 align-top">
                        <td className="px-4 py-3 space-y-1">
                          <span
                            className={`inline-block px-2 py-0.5 rounded border text-[10px] font-bold ${BLOCK_TYPE_META[blk.type].badgeClass}`}
                          >
                            {BLOCK_TYPE_META[blk.type].label}
                          </span>
                          <div className="text-[10px] font-mono">
                            {isActive ? (
                              <span className="text-rose-300 font-semibold">● ACTIVE</span>
                            ) : isRevoked ? (
                              <span className="text-slate-400">Revoked ({blk.revokedBy})</span>
                            ) : isResolved ? (
                              <span className="text-emerald-400">Resolved via Rename</span>
                            ) : (
                              <span className="text-slate-400">Expired</span>
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-3 font-mono text-[11px] space-y-0.5">
                          {blk.targetUsername && (
                            <div className="text-white font-sans font-semibold">
                              {blk.targetUsername}
                            </div>
                          )}
                          {blk.targetClientId && (
                            <div className="text-slate-400">{blk.targetClientId}</div>
                          )}
                          {blk.targetIp && (
                            <div className="text-slate-500">
                              IP: {blk.targetIp} {blk.matchIp ? '(IP Match ON)' : ''}
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3 font-mono text-[11px]">
                          <div className="text-amber-300">
                            {blk.durationMode === 'indefinite'
                              ? 'Indefinite'
                              : isActive
                                ? formatBlockRemaining(blk.expiresAt, nowTs)
                                : `${blk.durationMinutes ?? 0}m window`}
                          </div>
                          <div className="text-[10px] text-slate-500 font-sans">
                            Issued {formatDateShort(blk.createdAt)}
                          </div>
                        </td>

                        <td className="px-4 py-3 max-w-xs space-y-1">
                          <div className="text-slate-200">{blk.reason}</div>
                          {blk.type === 'partial_block' &&
                            ((blk.blockedApps && blk.blockedApps.length > 0) ||
                              (blk.blockedCapabilities && blk.blockedCapabilities.length > 0)) && (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {blk.blockedApps?.map((appId) => (
                                  <span
                                    key={appId}
                                    className="px-1.5 py-0.5 rounded bg-cyan-950/60 border border-cyan-700/60 text-[10px] font-mono text-cyan-200"
                                  >
                                    {appId}
                                  </span>
                                ))}
                                {blk.blockedCapabilities?.map((cap) => (
                                  <span
                                    key={cap}
                                    className="px-1.5 py-0.5 rounded bg-amber-950/60 border border-amber-700/60 text-[10px] text-amber-200"
                                  >
                                    {PARTIAL_CAPABILITY_META[cap]?.label || cap}
                                  </span>
                                ))}
                              </div>
                            )}
                          <div className="text-[10px] text-slate-500">By {blk.issuedBy}</div>
                        </td>

                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {isActive && (
                              <button
                                type="button"
                                onClick={() => void handleRevokeBlock(blk.id)}
                                className="px-2.5 py-1 rounded bg-emerald-950 hover:bg-emerald-600 border border-emerald-700 text-[11px] font-semibold text-emerald-200 hover:text-white transition-colors"
                              >
                                Unblock
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleDeleteBlockRecord(blk.id)}
                              className="p-1.5 rounded bg-slate-800 hover:bg-rose-900/70 text-slate-400 hover:text-rose-200 transition-colors"
                              title="Delete log record"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: UNBLOCK REQUESTS / APPEALS */}
      {subTab === 'appeals' && (
        <div className="space-y-3">
          {!payload?.unblockRequests?.length ? (
            <div className="rounded-xl bg-slate-900 border border-slate-800 p-8 text-center text-xs text-slate-500">
              No unblock requests have been submitted yet. Blocked users can submit an appeal directly from the BLOCKED. lockout screen.
            </div>
          ) : (
            payload.unblockRequests.map((reqItem) => {
              const isPending = reqItem.status === 'pending';
              const blockMeta = reqItem.blockType ? BLOCK_TYPE_META[reqItem.blockType] : null;
              return (
                <div
                  key={reqItem.id}
                  className="rounded-xl bg-slate-900 border border-slate-800 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                        <span className="font-mono font-bold text-sky-300">{reqItem.id}</span>
                        <span>·</span>
                        <span
                          className={`font-semibold ${
                            reqItem.status === 'pending'
                              ? 'text-amber-300'
                              : reqItem.status === 'approved'
                                ? 'text-emerald-400'
                                : 'text-rose-400'
                          }`}
                        >
                          {reqItem.status === 'pending'
                            ? 'Pending Review'
                            : reqItem.status === 'approved'
                              ? 'Approved & Unblocked'
                              : 'Denied'}
                        </span>
                        {blockMeta && (
                          <>
                            <span>·</span>
                            <span className="text-slate-300">{blockMeta.label}</span>
                          </>
                        )}
                        <span>·</span>
                        <span className="font-mono">{formatDateShort(reqItem.createdAt)}</span>
                      </div>
                      <div className="text-xs text-white font-semibold flex flex-wrap items-center gap-x-2">
                        <span>{reqItem.requesterUsername}</span>
                        {reqItem.requesterClientId && (
                          <span className="font-mono text-[11px] text-slate-400 font-normal">
                            ({reqItem.requesterClientId})
                          </span>
                        )}
                        {reqItem.requesterEmail && (
                          <span className="font-mono text-[11px] text-sky-300 font-normal">
                            · {reqItem.requesterEmail}
                          </span>
                        )}
                        {reqItem.targetIp && (
                          <span className="font-mono text-[11px] text-slate-500 font-normal">
                            · IP {reqItem.targetIp}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Original Block Reason: <span className="text-slate-300">{reqItem.blockReasonSnapshot}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleDeleteAppeal(reqItem.id)}
                      className="p-1.5 rounded bg-slate-800 hover:bg-rose-900/70 text-slate-400 hover:text-rose-200 transition-colors shrink-0"
                      title="Delete appeal record"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 text-xs text-slate-200 whitespace-pre-wrap leading-relaxed">
                    {reqItem.appealMessage}
                  </div>

                  {isPending ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={appealNotes[reqItem.id] || ''}
                        onChange={(e) =>
                          setAppealNotes((prev) => ({ ...prev, [reqItem.id]: e.target.value }))
                        }
                        placeholder="Optional administrator note to user..."
                        maxLength={300}
                        className="flex-1 min-w-[200px] bg-slate-950 border border-slate-800 focus:border-sky-500 rounded-lg px-3 py-1.5 text-xs text-white outline-none"
                      />
                      <button
                        type="button"
                        disabled={resolvingAppealId === reqItem.id}
                        onClick={() => void handleResolveAppeal(reqItem.id, 'approved')}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors"
                      >
                        <Unlock className="w-3.5 h-3.5" />
                        <span>Approve &amp; Unblock</span>
                      </button>
                      <button
                        type="button"
                        disabled={resolvingAppealId === reqItem.id}
                        onClick={() => void handleResolveAppeal(reqItem.id, 'denied')}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-700 disabled:opacity-50 border border-slate-700 text-xs font-semibold text-slate-200 hover:text-white transition-colors"
                      >
                        Deny
                      </button>
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2">
                      <span>
                        Reviewed by <strong className="text-slate-200">{reqItem.reviewedBy || 'Administrator'}</strong>
                      </span>
                      {reqItem.reviewedAt && (
                        <>
                          <span>·</span>
                          <span>{formatDateShort(reqItem.reviewedAt)}</span>
                        </>
                      )}
                      {reqItem.adminNote && (
                        <>
                          <span>·</span>
                          <span className="text-slate-300">Note: {reqItem.adminNote}</span>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 4: USERNAME VIOLATION RULES */}
      {subTab === 'rules' && (
        <div className="space-y-4">
          <form
            onSubmit={handleAddUsernameRule}
            className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-wrap items-end gap-3"
          >
            <div className="flex-1 min-w-[180px] space-y-1">
              <label className="block text-[11px] font-semibold text-slate-400">
                Disallowed Username / Substring
              </label>
              <input
                type="text"
                value={rulePattern}
                onChange={(e) => setRulePattern(e.target.value)}
                placeholder="e.g. offensive_word or admin_fake"
                maxLength={48}
                className="w-full bg-slate-950 border border-slate-800 focus:border-purple-500 rounded-lg px-3 py-2 text-xs text-white font-mono outline-none"
              />
            </div>

            <div className="w-36 space-y-1">
              <label className="block text-[11px] font-semibold text-slate-400">Match Mode</label>
              <select
                value={ruleMatchType}
                onChange={(e) => setRuleMatchType(e.target.value === 'exact' ? 'exact' : 'contains')}
                className="w-full bg-slate-950 border border-slate-800 focus:border-purple-500 rounded-lg px-2.5 py-2 text-xs text-white outline-none"
              >
                <option value="contains">Contains</option>
                <option value="exact">Exact Match</option>
              </select>
            </div>

            <div className="flex-1 min-w-[200px] space-y-1">
              <label className="block text-[11px] font-semibold text-slate-400">Policy Reason</label>
              <input
                type="text"
                value={ruleReason}
                onChange={(e) => setRuleReason(e.target.value)}
                placeholder="Reason shown if user tries this name"
                maxLength={200}
                className="w-full bg-slate-950 border border-slate-800 focus:border-purple-500 rounded-lg px-3 py-2 text-xs text-white outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={!rulePattern.trim() || submittingRule}
              className="px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-xs font-semibold text-white transition-colors"
            >
              Add Username Rule
            </button>
          </form>

          <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
            {!payload?.usernameRules.length ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No blocked username rules configured yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950 border-b border-slate-800 text-[11px] text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Pattern</th>
                      <th className="px-4 py-2.5 font-semibold">Match Mode</th>
                      <th className="px-4 py-2.5 font-semibold">Policy Reason</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {payload.usernameRules.map((rule) => (
                      <tr key={rule.id} className="hover:bg-slate-950/60">
                        <td className="px-4 py-2.5 font-mono font-semibold text-purple-300">
                          {rule.pattern}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-300 uppercase">
                          {rule.matchType}
                        </td>
                        <td className="px-4 py-2.5 text-slate-300">{rule.reason}</td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => void handleRemoveUsernameRule(rule.id)}
                            className="p-1.5 rounded bg-slate-800 hover:bg-rose-900/70 text-slate-400 hover:text-rose-200 transition-colors"
                            title="Delete username rule"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* BLOCK COMPOSER MODAL */}
      {composerOpen && (
        <div className="fixed inset-0 z-[150] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-rose-400" />
                <h3 className="text-sm font-bold text-white">Configure Admin Block</h3>
              </div>
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleIssueBlock} className="space-y-4">
              {/* Target Selection */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-400">
                    Username Target
                  </label>
                  <input
                    type="text"
                    value={targetUsername}
                    onChange={(e) => setTargetUsername(e.target.value)}
                    placeholder="e.g. jdoe"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-sky-500 rounded-lg px-2.5 py-2 text-xs text-white font-mono outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-400">
                    Client ID Target
                  </label>
                  <input
                    type="text"
                    value={targetClientId}
                    onChange={(e) => setTargetClientId(e.target.value)}
                    placeholder="usr_..."
                    className="w-full bg-slate-950 border border-slate-800 focus:border-sky-500 rounded-lg px-2.5 py-2 text-xs text-white font-mono outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-400">
                    IP Address Target
                  </label>
                  <input
                    type="text"
                    value={targetIp}
                    onChange={(e) => setTargetIp(e.target.value)}
                    placeholder="Optional IP"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-sky-500 rounded-lg px-2.5 py-2 text-xs text-white font-mono outline-none"
                  />
                </div>
              </div>

              {targetIp.trim() && (
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={matchIp}
                    onChange={(e) => setMatchIp(e.target.checked)}
                    className="rounded border-slate-700 bg-slate-950"
                  />
                  <span>Enforce block against IP address ({targetIp.trim()}) across sessions</span>
                </label>
              )}

              {/* Block Type Cards */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Block Type
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(Object.keys(BLOCK_TYPE_META) as ModerationBlockType[]).map((typeKey) => {
                    const meta = BLOCK_TYPE_META[typeKey];
                    const selected = blockType === typeKey;
                    return (
                      <button
                        key={typeKey}
                        type="button"
                        onClick={() => setBlockType(typeKey)}
                        className={`p-3 rounded-xl border text-left transition-colors ${
                          selected
                            ? 'bg-slate-800 border-sky-500 text-white'
                            : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold">{meta.label}</span>
                          <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${meta.badgeClass}`}>
                            {meta.shortLabel}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-1 leading-snug">
                          {meta.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Duration / Time Frame Selector */}
              <div className="space-y-2">
                <label className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Time Frame
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDurationMode('indefinite')}
                    className={`py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                      durationMode === 'indefinite'
                        ? 'bg-rose-500/15 border-rose-500/60 text-rose-200'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Indefinite (Until Revoked)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDurationMode('timed')}
                    className={`py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                      durationMode === 'timed'
                        ? 'bg-amber-500/15 border-amber-500/60 text-amber-200'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>Certain Time Frame</span>
                  </button>
                </div>

                {durationMode === 'timed' && (
                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: '5m', val: '5', unit: 'minutes' as const },
                        { label: '15m', val: '15', unit: 'minutes' as const },
                        { label: '1h', val: '1', unit: 'hours' as const },
                        { label: '6h', val: '6', unit: 'hours' as const },
                        { label: '24h', val: '24', unit: 'hours' as const },
                        { label: '7d', val: '7', unit: 'days' as const },
                        { label: '30d', val: '30', unit: 'days' as const },
                      ].map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => {
                            setDurationAmount(p.val);
                            setDurationUnit(p.unit);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-mono text-slate-200"
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        value={durationAmount}
                        onChange={(e) => setDurationAmount(e.target.value)}
                        className="w-28 bg-slate-900 border border-slate-700 focus:border-amber-500 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono outline-none"
                      />
                      <select
                        value={durationUnit}
                        onChange={(e) => setDurationUnit(e.target.value as DurationUnit)}
                        className="bg-slate-900 border border-slate-700 focus:border-amber-500 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                      >
                        <option value="minutes">Minutes</option>
                        <option value="hours">Hours</option>
                        <option value="days">Days</option>
                      </select>
                      <span className="text-[11px] text-slate-400 font-mono">
                        ({computedMinutes} min total)
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Partial Block Scope Configuration */}
              {blockType === 'partial_block' && (
                <div className="p-3.5 rounded-xl bg-cyan-950/20 border border-cyan-800/50 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-cyan-200">
                      <ShieldOff className="w-4 h-4 text-cyan-400" />
                      <span>Select Apps &amp; Capabilities to Block</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBlockedApps(['browser', 'messages', 'fileshare', 'weather', 'flights']);
                          setSelectedBlockedCapabilities(['web_browsing']);
                        }}
                        className="px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] text-cyan-200"
                      >
                        Disable Online Apps
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBlockedCapabilities(['messaging_send', 'support_tickets', 'suggestions_post']);
                        }}
                        className="px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] text-amber-200"
                      >
                        Read-Only Social
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBlockedCapabilities(['file_uploads', 'file_downloads']);
                        }}
                        className="px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] text-sky-200"
                      >
                        No File Transfers
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBlockedApps([]);
                          setSelectedBlockedCapabilities([]);
                        }}
                        className="px-2 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[10px] text-slate-400"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-cyan-300/90">
                      Blocked Apps ({selectedBlockedApps.length} selected)
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto pr-1">
                      {allCatalogApps.map((app) => {
                        const checked = selectedBlockedApps.includes(app.id);
                        return (
                          <label
                            key={app.id}
                            className={`flex items-center gap-2 px-2 py-1.5 rounded-lg border text-[11px] cursor-pointer transition-colors ${
                              checked
                                ? 'bg-cyan-500/20 border-cyan-500/60 text-white'
                                : 'bg-slate-950/90 border-slate-800 text-slate-300 hover:border-slate-700'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedBlockedApps((prev) =>
                                  prev.includes(app.id)
                                    ? prev.filter((id) => id !== app.id)
                                    : [...prev, app.id]
                                )
                              }
                              className="rounded border-slate-700 bg-slate-900 shrink-0"
                            />
                            <span className="truncate">{app.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-amber-300/90">
                      Restricted Capabilities ({selectedBlockedCapabilities.length} selected)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {ALL_PARTIAL_CAPABILITIES.map((cap) => {
                        const checked = selectedBlockedCapabilities.includes(cap);
                        const meta = PARTIAL_CAPABILITY_META[cap];
                        return (
                          <label
                            key={cap}
                            className={`flex items-start gap-2 px-2.5 py-2 rounded-lg border text-[11px] cursor-pointer transition-colors ${
                              checked
                                ? 'bg-amber-500/15 border-amber-500/60 text-white'
                                : 'bg-slate-950/90 border-slate-800 text-slate-300 hover:border-slate-700'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedBlockedCapabilities((prev) =>
                                  prev.includes(cap)
                                    ? prev.filter((c) => c !== cap)
                                    : [...prev, cap]
                                )
                              }
                              className="rounded border-slate-700 bg-slate-900 mt-0.5 shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="font-semibold leading-tight">{meta.label}</div>
                              <div className="text-[10px] text-slate-400 leading-snug mt-0.5">
                                {meta.description}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Username Violation Options */}
              {blockType === 'username_violation' && (
                <div className="p-3 rounded-xl bg-purple-950/25 border border-purple-800/50 space-y-2.5">
                  <label className="flex items-center gap-2 text-xs text-purple-100 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={blacklistUsername}
                      onChange={(e) => setBlacklistUsername(e.target.checked)}
                      className="rounded border-purple-700 bg-slate-950"
                    />
                    <span>Blacklist violating username so it cannot be reclaimed</span>
                  </label>
                  <div className="space-y-1">
                    <label className="block text-[11px] text-purple-200">
                      Optional Temporary Handle Override
                    </label>
                    <input
                      type="text"
                      value={forcedHandle}
                      onChange={(e) => setForcedHandle(e.target.value)}
                      placeholder="Leave blank for automatic User-XXXX"
                      maxLength={24}
                      className="w-full bg-slate-950 border border-purple-800/60 focus:border-purple-500 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono outline-none"
                    />
                  </div>
                </div>
              )}

              {/* Reason */}
              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-slate-400">
                  Reason Shown to User
                </label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={BLOCK_TYPE_META[blockType].defaultReason}
                  maxLength={320}
                  className="w-full bg-slate-950 border border-slate-800 focus:border-sky-500 rounded-lg px-3 py-2 text-xs text-white outline-none"
                />
              </div>

              {composerError && (
                <div className="p-2.5 rounded-lg bg-rose-950/70 border border-rose-700 text-xs text-rose-200" role="alert">
                  {composerError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setComposerOpen(false)}
                  className="px-3 py-2 rounded-lg text-xs text-slate-400 hover:text-white hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingBlock}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-xs font-bold text-white transition-colors"
                >
                  {submittingBlock ? 'Applying Block...' : `Apply ${BLOCK_TYPE_META[blockType].label}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* FULL ADMIN REMOTE CONTROL CONSOLE MODAL */}
      {controlModalOpen && (
        <div className="fixed inset-0 z-[155] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-slate-900 border border-cyan-600/60 rounded-2xl shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/40 flex items-center justify-center text-cyan-400">
                  <SlidersHorizontal className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Full Admin Control Console</h3>
                  <p className="text-[11px] text-slate-400">
                    Issue live remote OS commands, partial blocks, or account overrides against any person.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setControlModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Target Details */}
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-400">
                    Username Target
                  </label>
                  <input
                    type="text"
                    value={controlTargetUsername}
                    onChange={(e) => setControlTargetUsername(e.target.value)}
                    placeholder="e.g. Alex Chen"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-cyan-500 rounded-lg px-2.5 py-2 text-xs text-white font-mono outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-400">
                    Client ID Target
                  </label>
                  <input
                    type="text"
                    value={controlTargetClientId}
                    onChange={(e) => setControlTargetClientId(e.target.value)}
                    placeholder="usr_..."
                    className="w-full bg-slate-950 border border-slate-800 focus:border-cyan-500 rounded-lg px-2.5 py-2 text-xs text-white font-mono outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-400">
                    IP Address Target
                  </label>
                  <input
                    type="text"
                    value={controlTargetIp}
                    onChange={(e) => setControlTargetIp(e.target.value)}
                    placeholder="Optional IP"
                    className="w-full bg-slate-950 border border-slate-800 focus:border-cyan-500 rounded-lg px-2.5 py-2 text-xs text-white font-mono outline-none"
                  />
                </div>
              </div>

              {controlTargetIp.trim() && (
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={controlMatchIp}
                    onChange={(e) => setControlMatchIp(e.target.checked)}
                    className="rounded border-slate-700 bg-slate-950"
                  />
                  <span>Also match active sessions on IP ({controlTargetIp.trim()})</span>
                </label>
              )}
            </div>

            {controlFeedback && (
              <div
                className={`p-2.5 rounded-xl border text-xs flex items-center gap-2 ${
                  controlFeedback.ok
                    ? 'bg-emerald-950/60 border-emerald-700 text-emerald-200'
                    : 'bg-rose-950/60 border-rose-700 text-rose-200'
                }`}
              >
                {controlFeedback.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                )}
                <span>{controlFeedback.text}</span>
              </div>
            )}

            {/* Live Session Controls */}
            <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5" />
                <span>Live Session Controls</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  disabled={sendingControl}
                  onClick={() => void sendRemoteControl('close_all_windows')}
                  className="px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 transition-colors"
                >
                  Close All Windows
                </button>
                <button
                  type="button"
                  disabled={sendingControl}
                  onClick={() => void sendRemoteControl('force_logout')}
                  className="px-3 py-2 rounded-lg bg-rose-950/70 hover:bg-rose-700 border border-rose-700/80 text-xs font-semibold text-rose-200 hover:text-white inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>Force Log Out</span>
                </button>
                <button
                  type="button"
                  disabled={sendingControl}
                  onClick={() => void sendRemoteControl('set_theme', { theme: 'dark' })}
                  className="px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Moon className="w-3.5 h-3.5 text-sky-400" />
                  <span>Dark Theme</span>
                </button>
                <button
                  type="button"
                  disabled={sendingControl}
                  onClick={() => void sendRemoteControl('set_theme', { theme: 'light' })}
                  className="px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                  <span>Light Theme</span>
                </button>
              </div>

              {/* Remote App Launch / Close */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <select
                  value={controlAppId}
                  onChange={(e) => setControlAppId(e.target.value)}
                  className="flex-1 min-w-[180px] bg-slate-900 border border-slate-700 focus:border-cyan-500 rounded-lg px-2.5 py-2 text-xs text-white outline-none"
                >
                  {allCatalogApps.map((app) => (
                    <option key={app.id} value={app.id}>
                      {app.name} ({app.id})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={sendingControl}
                  onClick={() => void sendRemoteControl('open_app', { appId: controlAppId })}
                  className="px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white transition-colors"
                >
                  Open App Remotely
                </button>
                <button
                  type="button"
                  disabled={sendingControl}
                  onClick={() => void sendRemoteControl('close_app', { appId: controlAppId })}
                  className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-rose-700 border border-slate-700 text-xs font-semibold text-slate-200 hover:text-white transition-colors"
                >
                  Close App Remotely
                </button>
              </div>

              {/* Send Administrator Notice */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="text"
                  value={controlNoticeMsg}
                  onChange={(e) => setControlNoticeMsg(e.target.value)}
                  maxLength={500}
                  placeholder="Send an instant popup notice as Administrator..."
                  className="flex-1 min-w-[220px] bg-slate-900 border border-slate-700 focus:border-cyan-500 rounded-lg px-3 py-2 text-xs text-white outline-none"
                />
                <button
                  type="button"
                  disabled={sendingControl || !controlNoticeMsg.trim()}
                  onClick={() =>
                    void sendRemoteControl('send_notice', { message: controlNoticeMsg })
                  }
                  className="px-3.5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-xs font-bold text-white inline-flex items-center gap-1.5 transition-colors"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send Notice</span>
                </button>
              </div>
            </div>

            {/* Quick Moderation & Account Actions */}
            <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Blocks &amp; Account Overrides
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const seedUser: GlobalUserEntry = controlUserSnapshot || {
                      clientId: controlTargetClientId.trim() || `name:${controlTargetUsername.trim().toLowerCase()}`,
                      username: controlTargetUsername.trim() || 'Anonymous',
                      emails: [],
                      ipAddress: controlTargetIp.trim() || 'unknown',
                      locationSummary: '—',
                      timezone: '',
                      platform: '',
                      language: '',
                      isOnline: false,
                      isAdmin: false,
                      isGuest: false,
                      handleLocked: false,
                      visitCount: 0,
                      firstSeenAt: Date.now(),
                      lastSeenAt: Date.now(),
                      sources: [],
                      activeBlocks: [],
                      effectiveStatus: 'active',
                    };
                    setControlModalOpen(false);
                    openBlockComposer('partial_block', seedUser);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-cyan-950/80 hover:bg-cyan-600 border border-cyan-700 text-xs font-semibold text-cyan-200 hover:text-white transition-colors"
                >
                  Configure Partial Block
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const seedUser: GlobalUserEntry = controlUserSnapshot || {
                      clientId: controlTargetClientId.trim() || `name:${controlTargetUsername.trim().toLowerCase()}`,
                      username: controlTargetUsername.trim() || 'Anonymous',
                      emails: [],
                      ipAddress: controlTargetIp.trim() || 'unknown',
                      locationSummary: '—',
                      timezone: '',
                      platform: '',
                      language: '',
                      isOnline: false,
                      isAdmin: false,
                      isGuest: false,
                      handleLocked: false,
                      visitCount: 0,
                      firstSeenAt: Date.now(),
                      lastSeenAt: Date.now(),
                      sources: [],
                      activeBlocks: [],
                      effectiveStatus: 'active',
                    };
                    setControlModalOpen(false);
                    openBlockComposer('hard_block', seedUser);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-rose-950/80 hover:bg-rose-600 border border-rose-700 text-xs font-semibold text-rose-200 hover:text-white transition-colors"
                >
                  Full Hard Block
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    sound.playClick();
                    const cleanCid = controlTargetClientId.trim();
                    const cleanUser = controlTargetUsername.trim();
                    if (!cleanCid && !cleanUser) return;
                    try {
                      const res = await fetch('/api/admin/moderation/unblock', {
                        method: 'POST',
                        headers: {
                          'Content-Type': 'application/json',
                          'x-novaos-admin': 'true',
                        },
                        body: JSON.stringify({
                          targetClientId: cleanCid || null,
                          targetUsername: cleanUser || null,
                          revokedBy: adminUsername || 'Administrator',
                        }),
                      });
                      if (res.ok) {
                        sound.playNotification();
                        setControlFeedback({
                          ok: true,
                          text: `All active blocks lifted for ${cleanUser || cleanCid}.`,
                        });
                        broadcastModerationPing();
                        await loadDirectory();
                      }
                    } catch {
                      setControlFeedback({ ok: false, text: 'Failed to lift blocks.' });
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-emerald-950/80 hover:bg-emerald-600 border border-emerald-700 text-xs font-semibold text-emerald-200 hover:text-white inline-flex items-center gap-1.5 transition-colors"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Lift All Blocks</span>
                </button>
                {controlUserSnapshot && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const target = controlUserSnapshot;
                        setControlModalOpen(false);
                        setRenameModalUser(target);
                        setRenameInput(target.username === 'Anonymous' ? '' : target.username);
                        setRenameError(null);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-sky-950/80 hover:bg-sky-600 border border-sky-700 text-xs font-semibold text-sky-200 hover:text-white transition-colors"
                    >
                      Rename Account
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const target = controlUserSnapshot;
                        setControlModalOpen(false);
                        setDeleteModalUser(target);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-red-950/80 hover:bg-red-700 border border-red-800 text-xs font-semibold text-red-200 hover:text-white transition-colors"
                    >
                      Delete Account
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setControlModalOpen(false)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 transition-colors"
              >
                Close Console
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Rename Account Modal */}
      {renameModalUser && (
        <div className="fixed inset-0 z-[130] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sky-400">
                <UserCheck className="w-5 h-5" />
                <h3 className="text-sm font-bold text-white">Rename User Account</h3>
              </div>
              <button
                type="button"
                onClick={() => setRenameModalUser(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-300">
              Change the authoritative username for{' '}
              <span className="font-semibold text-white font-mono">{renameModalUser.username}</span>{' '}
              (<span className="font-mono text-[11px] text-slate-400">{renameModalUser.clientId}</span>).
              This updates their chat profile, directory record, and synchronizes with their browser session.
            </p>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!renameModalUser) return;
                const cleanId = renameModalUser.clientId;
                const validation = validateUsernameCandidate(renameInput);
                if (!validation.ok) {
                  setRenameError(validation.error);
                  return;
                }
                const cleanName = validation.username;
                setSubmittingRename(true);
                setRenameError(null);
                try {
                  const res = await fetch(`/api/admin/users/${encodeURIComponent(cleanId)}/rename`, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      'x-novaos-admin': 'true',
                    },
                    body: JSON.stringify({ newUsername: cleanName }),
                  });
                  const data = await res.json();
                  if (!res.ok || !data.ok) {
                    setRenameError(data.error || 'Failed to rename account.');
                    return;
                  }
                  sound.playNotification();
                  if (auth.currentUser?.emailVerified) {
                    void syncGlobalUserToFirestoreClient({
                      clientId: cleanId,
                      username: data.username,
                    }).catch(() => {});
                  }
                  onNotify?.(`User account renamed to "${data.username}" successfully.`, 'success');
                  broadcastModerationPing();
                  setRenameModalUser(null);
                  void loadDirectory();
                } catch (err: any) {
                  setRenameError(err?.message || 'Network error renaming account.');
                } finally {
                  setSubmittingRename(false);
                }
              }}
              className="space-y-4"
            >
              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-slate-300">New Username</label>
                <input
                  type="text"
                  value={renameInput}
                  onChange={(e) => {
                    setRenameInput(e.target.value);
                    if (renameError) setRenameError(null);
                  }}
                  placeholder="Enter new username (3–24 chars)"
                  maxLength={24}
                  autoFocus
                  className="w-full bg-slate-950 border border-slate-700 focus:border-sky-500 rounded-lg px-3 py-2 text-xs text-white font-mono outline-none"
                />
                <p className="text-[10px] text-slate-400">
                  Allowed: letters, numbers, spaces, dots (.), underscores (_), hyphens (-).
                </p>
              </div>

              {renameError && (
                <div className="p-2.5 rounded-lg bg-rose-950/70 border border-rose-700 text-xs text-rose-200">
                  {renameError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setRenameModalUser(null)}
                  className="px-3 py-2 rounded-lg text-xs text-slate-400 hover:text-white hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingRename || !renameInput.trim()}
                  className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-xs font-bold text-white transition-colors"
                >
                  {submittingRename ? 'Renaming...' : 'Save Rename'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Admin Delete Account Confirmation Modal */}
      {deleteModalUser && (
        <div className="fixed inset-0 z-[130] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border border-rose-900/80 rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-rose-400">
                <Trash2 className="w-5 h-5" />
                <h3 className="text-sm font-bold text-white">
                  {deleteModalUser.isGuest ||
                  deleteModalUser.username.trim().toLowerCase() === 'guest'
                    ? 'Permanently Delete Guest Account'
                    : 'Delete User Account'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDeleteModalUser(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-rose-950/30 border border-rose-800/60 text-xs text-rose-200 space-y-1.5">
              <div className="font-semibold text-rose-100 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-rose-400" />
                <span>Permanent Account Deletion Warning</span>
              </div>
              <div>
                Are you sure you want to permanently delete{' '}
                {deleteModalUser.isGuest ||
                deleteModalUser.username.trim().toLowerCase() === 'guest'
                  ? 'the guest account'
                  : 'the account'}{' '}
                for{' '}
                <span className="font-bold text-white font-mono">{deleteModalUser.username}</span> (
                <span className="font-mono text-[11px] text-slate-300">{deleteModalUser.clientId}</span>)?
              </div>
              <div className="text-[11px] text-rose-300/80">
                This permanently removes the directory entry, Firestore record, active session, and support history. Online users will be logged out immediately.
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setDeleteModalUser(null)}
                className="px-3 py-2 rounded-lg text-xs text-slate-400 hover:text-white hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!deleteModalUser) return;
                  const cleanId = deleteModalUser.clientId;
                  const targetName = deleteModalUser.username;
                  setSubmittingDelete(true);
                  try {
                    const qs = targetName
                      ? `?username=${encodeURIComponent(targetName)}`
                      : '';
                    const res = await fetch(`/api/admin/users/${encodeURIComponent(cleanId)}${qs}`, {
                      method: 'DELETE',
                      headers: {
                        'x-novaos-admin': 'true',
                      },
                    });
                    const data = await res.json();
                    if (!res.ok || !data.ok) {
                      onNotify?.(data.error || 'Failed to delete account.');
                      return;
                    }
                    const sanId = sanitizeGlobalUserDocIdClient(cleanId);
                    deletedIdsRef.current.add(cleanId);
                    if (sanId) deletedIdsRef.current.add(sanId);
                    if (targetName && targetName !== 'Anonymous' && targetName !== 'Guest') {
                      deletedIdsRef.current.add(`name:${targetName.toLowerCase()}`);
                      deletedIdsRef.current.add(
                        sanitizeGlobalUserDocIdClient(`name:${targetName.toLowerCase()}`)
                      );
                    }
                    setFirestoreUsers((prev) =>
                      prev.filter((u) => !deletedIdsRef.current.has(u.clientId))
                    );
                    await deleteGlobalUserFromFirestoreClient(cleanId).catch(() => {});
                    if (targetName && targetName !== 'Anonymous' && targetName !== 'Guest') {
                      await deleteGlobalUserFromFirestoreClient(
                        `name:${targetName.toLowerCase()}`
                      ).catch(() => {});
                    }
                    sound.playNotification();
                    onNotify?.(`Account "${targetName}" permanently deleted.`, 'success');
                    broadcastModerationPing();
                    setDeleteModalUser(null);
                    void loadDirectory();
                  } catch {
                    onNotify?.('Network error deleting account.');
                  } finally {
                    setSubmittingDelete(false);
                  }
                }}
                disabled={submittingDelete}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-xs font-bold text-white transition-colors inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{submittingDelete ? 'Deleting...' : 'Delete Permanently'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Purge All Guest Accounts Modal */}
      {purgeGuestsModalOpen && (
        <div className="fixed inset-0 z-[130] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border border-rose-900/80 rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-rose-400">
                <Trash2 className="w-5 h-5" />
                <h3 className="text-sm font-bold text-white">Purge All Guest Accounts</h3>
              </div>
              <button
                type="button"
                onClick={() => setPurgeGuestsModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-rose-950/30 border border-rose-800/60 text-xs text-rose-200 space-y-1.5">
              <div className="font-semibold text-rose-100 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-rose-400" />
                <span>Permanent Bulk Guest Deletion</span>
              </div>
              <div>
                Permanently delete all <span className="font-bold text-white font-mono">{guestUsersCount}</span> guest account{guestUsersCount === 1 ? '' : 's'} now?
              </div>
              <div className="text-[11px] text-rose-300/80">
                Guest accounts are also automatically deleted and logged out at midnight each night.
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setPurgeGuestsModalOpen(false)}
                className="px-3 py-2 rounded-lg text-xs text-slate-400 hover:text-white hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  setSubmittingPurgeGuests(true);
                  try {
                    const res = await fetch('/api/admin/users/purge-guests', {
                      method: 'POST',
                      headers: { 'x-novaos-admin': 'true' },
                    });
                    const data = await res.json();
                    if (!res.ok || !data.ok) {
                      onNotify?.(data?.error || 'Failed to purge guest accounts.');
                      return;
                    }
                    const serverIds: string[] = Array.isArray(data.deletedClientIds)
                      ? data.deletedClientIds
                      : [];
                    const fsGuestIds = firestoreUsers
                      .filter((u) => u.isGuest || u.username.trim().toLowerCase() === 'guest')
                      .map((u) => u.clientId);
                    const allIds = Array.from(new Set([...serverIds, ...fsGuestIds]));
                    for (const id of allIds) {
                      deletedIdsRef.current.add(id);
                      const san = sanitizeGlobalUserDocIdClient(id);
                      if (san) deletedIdsRef.current.add(san);
                      await deleteGlobalUserFromFirestoreClient(id).catch(() => {});
                    }
                    setFirestoreUsers((prev) =>
                      prev.filter((u) => !deletedIdsRef.current.has(u.clientId))
                    );
                    sound.playNotification();
                    onNotify?.(
                      `Permanently deleted ${allIds.length} guest account${allIds.length === 1 ? '' : 's'}.`,
                      'success'
                    );
                    broadcastModerationPing();
                    setPurgeGuestsModalOpen(false);
                    void loadDirectory();
                  } catch {
                    onNotify?.('Network error purging guest accounts.');
                  } finally {
                    setSubmittingPurgeGuests(false);
                  }
                }}
                disabled={submittingPurgeGuests}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-xs font-bold text-white transition-colors inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{submittingPurgeGuests ? 'Purging...' : 'Delete All Guests'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
