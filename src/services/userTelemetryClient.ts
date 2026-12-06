import { cookieService } from './cookieService';
import {
  ALL_PARTIAL_CAPABILITIES,
  PARTIAL_CAPABILITY_META,
  type ModerationBlockType,
  type PartialCapability,
  type RemoteControlActionType,
  type RemoteControlCommand,
  type TrueAdminLevel,
  type TrueAdminVerification,
} from '../shared/moderationTypes';

export {
  ALL_PARTIAL_CAPABILITIES,
  PARTIAL_CAPABILITY_META,
  type ModerationBlockType,
  type PartialCapability,
  type RemoteControlActionType,
  type RemoteControlCommand,
  type TrueAdminLevel,
  type TrueAdminVerification,
};

export interface TelemetryLocationPayload {
  city?: string;
  region?: string;
  country?: string;
  lat?: number | null;
  lon?: number | null;
  accuracyMeters?: number | null;
  timezone?: string;
  source?: 'gps' | 'timezone' | 'ip_header' | 'search';
}

export interface ModerationBlockClientRecord {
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

export interface UnblockRequestClientRecord {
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
  status: 'pending' | 'approved' | 'denied';
  adminNote: string;
  reviewedBy: string | null;
  reviewedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface ModerationAccessStatus {
  clientId: string | null;
  username: string | null;
  hardBlocked: ModerationBlockClientRecord | null;
  softBlocked: ModerationBlockClientRecord | null;
  partialBlocked: ModerationBlockClientRecord | null;
  blockedApps?: string[];
  blockedCapabilities?: PartialCapability[];
  usernameViolation: ModerationBlockClientRecord | null;
  messagingBlocked: ModerationBlockClientRecord | null;
  usernameRuleViolation: {
    id: string;
    pattern: string;
    matchType: 'exact' | 'contains';
    reason: string;
  } | null;
  activeBlocks: ModerationBlockClientRecord[];
  explicitHardBlocked?: boolean;
  explicitSoftBlocked?: boolean;
  explicitPartialBlocked?: boolean;
  explicitUsernameViolation?: boolean;
  explicitMessagingBlocked?: boolean;
  requiresRename: boolean;
  forcedHandle: string | null;
  isIssuedAdmin?: boolean;
  adminGrantStatus?: 'active' | 'revoked' | 'none';
  isTrueAdmin?: boolean;
  trueAdminLevel?: TrueAdminLevel;
  randomAccessEnabled?: boolean;
  accountDeleted?: boolean;
  remoteCommands?: RemoteControlCommand[];
  checkedAt: number;
}

const MOD_BROADCAST_CHANNEL = 'novaos-moderation';

export function emitRemoteControlCommand(cmd: RemoteControlCommand | null | undefined): void {
  if (typeof window === 'undefined' || !cmd) return;
  window.dispatchEvent(
    new CustomEvent<RemoteControlCommand>('novaos:remote-control', { detail: cmd })
  );
}

export function emitModerationStatus(status: ModerationAccessStatus | null | undefined): void {
  if (typeof window === 'undefined' || !status) return;
  window.dispatchEvent(
    new CustomEvent<ModerationAccessStatus>('novaos:moderation-updated', { detail: status })
  );
  if (Array.isArray(status.remoteCommands)) {
    for (const cmd of status.remoteCommands) {
      emitRemoteControlCommand(cmd);
    }
  }
}

export function broadcastModerationPing(): void {
  if (typeof window === 'undefined') return;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(MOD_BROADCAST_CHANNEL);
      ch.postMessage({ type: 'refresh', ts: Date.now() });
      ch.close();
    }
  } catch {
    // ignore
  }
  void fetchAccessStatus();
}

export function formatBlockRemaining(expiresAt: number | null | undefined, now: number = Date.now()): string {
  if (expiresAt === null || expiresAt === undefined) return 'Indefinite';
  const diffMs = Math.max(0, expiresAt - now);
  if (diffMs <= 0) return 'Expired';
  const totalSec = Math.ceil(diffMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

function buildIdentityQueryParams(): URLSearchParams {
  const canonicalId = cookieService.getOrCreateClientId();
  const knownIds = cookieService.getAllKnownClientIds();
  if (!knownIds.includes(canonicalId)) knownIds.unshift(canonicalId);
  const username = cookieService.getChosenUsername() || '';
  const params = new URLSearchParams();
  if (canonicalId) params.set('clientId', canonicalId);
  if (knownIds.length > 0) params.set('clientIds', knownIds.join(','));
  if (username) params.set('username', username);
  return params;
}

export async function fetchAccessStatus(): Promise<ModerationAccessStatus | null> {
  if (typeof window === 'undefined') return null;
  try {
    const params = buildIdentityQueryParams();
    const res = await fetch(`/api/identity/access-status?${params.toString()}`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as ModerationAccessStatus;
    emitModerationStatus(data);
    return data;
  } catch {
    return null;
  }
}

export async function fetchMyUnblockRequests(): Promise<{
  requests: UnblockRequestClientRecord[];
  moderation?: ModerationAccessStatus;
} | null> {
  if (typeof window === 'undefined') return null;
  try {
    const params = buildIdentityQueryParams();
    const res = await fetch(`/api/moderation/unblock-requests/mine?${params.toString()}`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.moderation) {
      emitModerationStatus(data.moderation);
    }
    return {
      requests: Array.isArray(data?.requests) ? data.requests : [],
      moderation: data?.moderation,
    };
  } catch {
    return null;
  }
}

export async function submitUnblockRequest(input: {
  appealMessage: string;
  requesterEmail?: string;
}): Promise<{ ok: true; request: UnblockRequestClientRecord; updated: boolean } | { ok: false; error: string }> {
  try {
    const canonicalId = cookieService.getOrCreateClientId();
    const knownIds = cookieService.getAllKnownClientIds();
    if (!knownIds.includes(canonicalId)) knownIds.unshift(canonicalId);
    const username = cookieService.getChosenUsername() || (cookieService.isGuestMode() ? 'Guest' : 'Anonymous');

    const res = await fetch('/api/moderation/unblock-requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId: canonicalId,
        clientIds: knownIds,
        username,
        requesterEmail: input.requesterEmail?.trim() || '',
        appealMessage: input.appealMessage,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.request) {
      return { ok: false, error: data?.error || 'Could not submit unblock request.' };
    }
    return { ok: true, request: data.request, updated: Boolean(data.updated) };
  } catch {
    return { ok: false, error: 'Network error submitting unblock request.' };
  }
}

export function subscribeToModerationStream(
  onStatus: (status: ModerationAccessStatus) => void,
  onControl?: (cmd: RemoteControlCommand) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  let closed = false;
  let es: EventSource | null = null;
  let reconnectTimer: number | null = null;
  let bc: BroadcastChannel | null = null;

  const connect = () => {
    if (closed || typeof EventSource === 'undefined') return;
    try {
      const params = buildIdentityQueryParams();
      es = new EventSource(`/api/identity/access-stream?${params.toString()}`);
      es.addEventListener('moderation', (evt) => {
        try {
          const parsed = JSON.parse((evt as MessageEvent).data) as ModerationAccessStatus;
          if (parsed) {
            emitModerationStatus(parsed);
            onStatus(parsed);
          }
        } catch {
          // ignore malformed event
        }
      });
      es.addEventListener('control', (evt) => {
        try {
          const parsed = JSON.parse((evt as MessageEvent).data) as RemoteControlCommand;
          if (parsed) {
            emitRemoteControlCommand(parsed);
            onControl?.(parsed);
          }
        } catch {
          // ignore malformed event
        }
      });
      es.addEventListener('midnight_rollover', (evt) => {
        try {
          const parsed = JSON.parse((evt as MessageEvent).data);
          window.dispatchEvent(new CustomEvent('novaos:midnight-rollover', { detail: parsed }));
        } catch {
          window.dispatchEvent(new CustomEvent('novaos:midnight-rollover'));
        }
      });
      es.onerror = () => {
        try {
          es?.close();
        } catch {
          // ignore
        }
        es = null;
        if (!closed && reconnectTimer === null) {
          reconnectTimer = window.setTimeout(() => {
            reconnectTimer = null;
            connect();
          }, 3000);
        }
      };
    } catch {
      // ignore SSE failures; polling fallback remains active
    }
  };

  connect();

  const onClientIdRotated = () => {
    if (closed) return;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    try {
      es?.close();
    } catch {
      // ignore
    }
    es = null;
    connect();
  };
  window.addEventListener('novaos:client-id-rotated', onClientIdRotated);

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(MOD_BROADCAST_CHANNEL);
      bc.onmessage = () => {
        void fetchAccessStatus().then((st) => {
          if (st) onStatus(st);
        });
      };
    }
  } catch {
    // ignore
  }

  return () => {
    closed = true;
    window.removeEventListener('novaos:client-id-rotated', onClientIdRotated);
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
    }
    try {
      es?.close();
    } catch {
      // ignore
    }
    try {
      bc?.close();
    } catch {
      // ignore
    }
  };
}

export async function syncPersonalTelemetry(extra?: {
  username?: string;
  email?: string;
  cookiesConsent?: 'allowed' | 'declined' | 'pending';
  locationConsent?: 'allowed' | 'denied' | 'pending';
  location?: TelemetryLocationPayload;
  incrementVisit?: boolean;
}): Promise<ModerationAccessStatus | null> {
  if (typeof window === 'undefined') return null;

  try {
    const isGuest = cookieService.isGuestMode();
    const clientId = cookieService.getOrCreateClientId();
    const username =
      extra?.username || cookieService.getChosenUsername() || (isGuest ? 'Guest' : undefined);

    const tz =
      extra?.location?.timezone ||
      Intl.DateTimeFormat().resolvedOptions().timeZone ||
      '';

    const cookiesConsent = extra?.cookiesConsent || cookieService.getCookiesConsent() || 'pending';
    const locationConsent = extra?.locationConsent || cookieService.getLocationConsent() || 'pending';
    const isAdmin = localStorage.getItem('novaos_messages_admin') === 'true';

    const res = await fetch('/api/identity/telemetry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId,
        username,
        email: extra?.email,
        location: extra?.location
          ? { ...extra.location, timezone: tz }
          : tz
            ? { timezone: tz, source: 'timezone' }
            : undefined,
        language: navigator.language || '',
        platform: navigator.platform || '',
        screenResolution: `${window.screen.width}x${window.screen.height}`,
        cookiesConsent,
        locationConsent,
        isAdmin,
        isGuest,
        incrementVisit: Boolean(extra?.incrementVisit),
      }),
    });

    if (res.ok) {
      const data = await res.json();
      if (data?.moderation) {
        emitModerationStatus(data.moderation);
        return data.moderation as ModerationAccessStatus;
      }
    }
  } catch {
    // ignore background telemetry sync errors
  }
  return null;
}

// ---- Bureaucrat-Only API Helpers ----

export interface BureaucratUserRow {
  clientId: string;
  username: string;
  emails: string[];
  ipAddress: string;
  platform: string;
  isOnline: boolean;
  isAdmin: boolean;
  isGuest: boolean;
  lastSeenAt: number;
  effectiveStatus: string;
}

export async function unlockBureaucratSession(
  password: string
): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  try {
    const res = await fetch('/api/bureaucrat/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.token) {
      return { ok: false, error: data?.error || 'Incorrect bureaucrat password.' };
    }
    return { ok: true, token: String(data.token) };
  } catch {
    return { ok: false, error: 'Network error verifying bureaucrat password.' };
  }
}

export async function lockBureaucratSession(token: string): Promise<void> {
  if (!token) return;
  try {
    await fetch('/api/bureaucrat/lock', {
      method: 'POST',
      headers: { 'x-novaos-bureaucrat': token },
    });
  } catch {
    // ignore
  }
}

export async function fetchBureaucratDirectory(
  token: string
): Promise<{ ok: true; users: BureaucratUserRow[] } | { ok: false; error: string }> {
  try {
    const res = await fetch('/api/bureaucrat/users', {
      cache: 'no-store',
      headers: { 'x-novaos-bureaucrat': token },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: data?.error || 'Unable to load Bureaucrat user directory.' };
    }
    return { ok: true, users: Array.isArray(data?.users) ? data.users : [] };
  } catch {
    return { ok: false, error: 'Network error loading Bureaucrat user directory.' };
  }
}

export async function issueUserAdminship(
  token: string,
  payload: { targetClientId?: string; targetUsername?: string; grantedBy?: string }
): Promise<{ ok: true; alreadyActive?: boolean } | { ok: false; error: string }> {
  try {
    const res = await fetch('/api/bureaucrat/admins/grant', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-novaos-bureaucrat': token,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: data?.error || 'Only Bureaucrats can issue adminship.' };
    }
    broadcastModerationPing();
    return { ok: true, alreadyActive: Boolean(data?.alreadyActive) };
  } catch {
    return { ok: false, error: 'Network error issuing adminship.' };
  }
}

export async function revokeUserAdminship(
  token: string,
  payload: { targetClientId?: string; targetUsername?: string; revokedBy?: string }
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetch('/api/bureaucrat/admins/revoke', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-novaos-bureaucrat': token,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: data?.error || 'Only Bureaucrats can revoke adminship.' };
    }
    broadcastModerationPing();
    return { ok: true };
  } catch {
    return { ok: false, error: 'Network error revoking adminship.' };
  }
}

// ---- True Admin Token & Random Access Helpers ----

const BUREAUCRAT_SESSION_STORAGE_KEY = 'novaos_bureaucrat_token';

export function getStoredBureaucratToken(): string {
  if (typeof window === 'undefined') return '';
  try {
    return sessionStorage.getItem(BUREAUCRAT_SESSION_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredBureaucratToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (token && token.trim()) {
      sessionStorage.setItem(BUREAUCRAT_SESSION_STORAGE_KEY, token.trim());
    } else {
      sessionStorage.removeItem(BUREAUCRAT_SESSION_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function getAdminAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'x-novaos-admin': 'true',
    ...(extra || {}),
  };
  if (typeof window !== 'undefined') {
    const cid = cookieService.getOrCreateClientId();
    const uname = cookieService.getChosenUsername();
    const token = getStoredBureaucratToken();
    if (cid) headers['x-novaos-client-id'] = cid;
    if (uname) headers['x-novaos-username'] = uname;
    if (token) headers['x-novaos-bureaucrat'] = token;
  }
  return headers;
}

export interface RandomAccessUserDossier {
  target: any;
  dmRooms: any[];
  supportTickets: any[];
  appeals: UnblockRequestClientRecord[];
  poolSize?: number;
  verification?: TrueAdminVerification;
}

export async function fetchTrueAdminVerification(): Promise<TrueAdminVerification | null> {
  if (typeof window === 'undefined') return null;
  try {
    const res = await fetch('/api/admin/random-access/status', {
      cache: 'no-store',
      headers: getAdminAuthHeaders(),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return {
      isTrueAdmin: Boolean(data.isTrueAdmin),
      level: data.level || 'none',
      adminGrantStatus: data.adminGrantStatus || 'none',
      blockedByModeration: Boolean(data.blockedByModeration),
      randomAccessEnabled: Boolean(data.randomAccessEnabled),
    };
  } catch {
    return null;
  }
}

export async function fetchRandomAccessSnapshot(): Promise<
  | {
      ok: true;
      verification: TrueAdminVerification;
      stats: any;
      users: any[];
      adminGrants: any[];
      activeBlocks: ModerationBlockClientRecord[];
      pendingAppeals: UnblockRequestClientRecord[];
      dmRooms: any[];
      channels: any[];
    }
  | { ok: false; error: string }
> {
  try {
    const res = await fetch('/api/admin/random-access/snapshot', {
      cache: 'no-store',
      headers: getAdminAuthHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || 'True Admin verification required.' };
    }
    return data;
  } catch {
    return { ok: false, error: 'Network error loading Random Access snapshot.' };
  }
}

export async function pickRandomAccessUser(opts?: {
  onlineOnly?: boolean;
  excludeClientIds?: string[];
}): Promise<({ ok: true } & RandomAccessUserDossier) | { ok: false; error: string }> {
  try {
    const res = await fetch('/api/admin/random-access/pick', {
      method: 'POST',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        onlineOnly: Boolean(opts?.onlineOnly),
        excludeClientIds: opts?.excludeClientIds || [],
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || 'Unable to pick random user target.' };
    }
    return {
      ok: true,
      target: data.target || null,
      dmRooms: Array.isArray(data.dmRooms) ? data.dmRooms : [],
      supportTickets: Array.isArray(data.supportTickets) ? data.supportTickets : [],
      appeals: Array.isArray(data.appeals) ? data.appeals : [],
      poolSize: Number(data.poolSize) || 0,
      verification: data.verification,
    };
  } catch {
    return { ok: false, error: 'Network error picking random user target.' };
  }
}

export async function lookupRandomAccessUser(
  target: string
): Promise<({ ok: true } & RandomAccessUserDossier) | { ok: false; error: string }> {
  try {
    const res = await fetch(
      `/api/admin/random-access/lookup?target=${encodeURIComponent(target.trim())}`,
      {
        cache: 'no-store',
        headers: getAdminAuthHeaders(),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error || 'User lookup failed.' };
    }
    return {
      ok: true,
      target: data.target,
      dmRooms: Array.isArray(data.dmRooms) ? data.dmRooms : [],
      supportTickets: Array.isArray(data.supportTickets) ? data.supportTickets : [],
      appeals: Array.isArray(data.appeals) ? data.appeals : [],
      verification: data.verification,
    };
  } catch {
    return { ok: false, error: 'Network error performing direct lookup.' };
  }
}

