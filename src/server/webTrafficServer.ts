import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import {
  syncWebTrafficToFirestore,
  listWebTrafficFromFirestore,
  deleteWebTrafficIdsFromFirestore,
} from './firestoreVaultBridge.ts';

export type WebTrafficMode =
  | 'e2ee'
  | 'chromium'
  | 'cf-proxy'
  | 'iframe'
  | 'proxy'
  | 'youtube'
  | 'internal';
export type WebTrafficKind =
  | 'page'
  | 'search'
  | 'youtube'
  | 'form'
  | 'api'
  | 'asset'
  | 'websocket';

export interface WebTrafficEntry {
  id: string;
  timestampMs: number;
  dayKey: string; // YYYY-MM-DD
  url: string;
  hostname: string;
  path: string;
  method: string;
  mode: WebTrafficMode;
  kind: WebTrafficKind;
  statusCode: number;
  blocked: boolean;
  title: string;
  clientId: string;
  username: string;
  ipAddress: string;
}

export interface RecordWebTrafficInput {
  url: string;
  method?: string;
  mode?: WebTrafficMode;
  kind?: WebTrafficKind;
  statusCode?: number;
  blocked?: boolean;
  title?: string;
  clientId?: string | null;
  username?: string | null;
  ipAddress?: string | null;
  timestampMs?: number;
  dayKey?: string;
}

export interface WebTrafficDaySummary {
  dayKey: string;
  label: string;
  totalRequests: number;
  pageVisits: number;
  blockedCount: number;
  uniqueUsers: number;
  uniqueDomains: number;
  topDomains: Array<{ hostname: string; count: number }>;
  entries: WebTrafficEntry[];
}

export interface WebTrafficUserOption {
  clientId: string;
  username: string;
  count: number;
}

export interface WebTrafficQueryOptions {
  day?: string;
  user?: string;
  mode?: WebTrafficMode | 'all';
  scope?: 'all' | 'pages' | 'blocked';
  search?: string;
  limitPerDay?: number;
}

export interface WebTrafficGroupedResponse {
  stats: {
    totalRequests: number;
    todayRequests: number;
    todayDayKey: string;
    totalDays: number;
    uniqueHosts: number;
    activeUsers: number;
    blockedCount: number;
    pageVisitCount: number;
  };
  availableDays: Array<{ dayKey: string; label: string; count: number; pageVisits: number }>;
  availableUsers: WebTrafficUserOption[];
  days: WebTrafficDaySummary[];
}

interface PersistedWebTrafficStore {
  version: 1;
  entries: WebTrafficEntry[];
}

const DEFAULT_DATA_FILE = path.resolve(process.cwd(), '.novaos-web-traffic.json');
const MAX_TOTAL_ENTRIES = 12_000;
const MAX_ASSET_ENTRIES = 3_500;
const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_MODES = new Set<WebTrafficMode>([
  'e2ee',
  'chromium',
  'cf-proxy',
  'iframe',
  'proxy',
  'youtube',
  'internal',
]);
const VALID_KINDS = new Set<WebTrafficKind>([
  'page',
  'search',
  'youtube',
  'form',
  'api',
  'asset',
  'websocket',
]);

export function sanitizeTrafficText(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/[\r\n\x00-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function getLocalTrafficDayKey(timestampMs: number = Date.now()): string {
  const safeTs = Number.isFinite(timestampMs) && timestampMs > 0 ? timestampMs : Date.now();
  const d = new Date(safeTs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatTrafficDayLabel(dayKey: string, nowMs: number = Date.now()): string {
  if (!DAY_KEY_RE.test(dayKey)) return dayKey;
  const todayKey = getLocalTrafficDayKey(nowMs);
  const yesterdayKey = getLocalTrafficDayKey(nowMs - 86_400_000);
  const [yStr, mStr, dStr] = dayKey.split('-');
  const dateObj = new Date(Number(yStr), Number(mStr) - 1, Number(dStr));
  let formatted = dayKey;
  try {
    formatted = dateObj.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    formatted = dayKey;
  }
  if (dayKey === todayKey) return `Today · ${formatted}`;
  if (dayKey === yesterdayKey) return `Yesterday · ${formatted}`;
  return formatted;
}

export function sanitizeTrafficUrl(
  rawUrl: unknown
): { url: string; hostname: string; path: string } | null {
  const cleaned = sanitizeTrafficText(rawUrl, 2048);
  if (!cleaned || cleaned === 'about:blank') return null;

  const lower = cleaned.toLowerCase();
  if (
    lower.startsWith('data:') ||
    lower.startsWith('blob:') ||
    lower.startsWith('javascript:') ||
    lower.startsWith('chrome:') ||
    lower.startsWith('devtools:')
  ) {
    return null;
  }

  if (lower.startsWith('nova://')) {
    const normalized = `nova://${cleaned.slice('nova://'.length)}`;
    const body = normalized.slice('nova://'.length);
    return {
      url: normalized.slice(0, 1024),
      hostname: 'nova.internal',
      path: `/${body}`.slice(0, 512),
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return null;
  }

  if (
    parsed.protocol !== 'http:' &&
    parsed.protocol !== 'https:' &&
    parsed.protocol !== 'ws:' &&
    parsed.protocol !== 'wss:'
  ) {
    return null;
  }

  // Strip embedded basic-auth credentials before storing audit records
  parsed.username = '';
  parsed.password = '';

  const hostname = sanitizeTrafficText(parsed.hostname.toLowerCase().replace(/\.$/, ''), 200);
  if (!hostname) return null;

  // Never store internal NovaOS telemetry loop paths
  if (
    (hostname === '127.0.0.1' || hostname === 'localhost') &&
    (parsed.pathname.startsWith('/api/v1/telemetry/') ||
      parsed.pathname.startsWith('/api/admin/') ||
      parsed.pathname.startsWith('/api/telemetry/'))
  ) {
    return null;
  }

  const combinedPath = `${parsed.pathname || '/'}${parsed.search || ''}`;
  return {
    url: parsed.href.slice(0, 1024),
    hostname,
    path: sanitizeTrafficText(combinedPath, 512) || '/',
  };
}

function classifyTraffic(
  urlInfo: { url: string; hostname: string; path: string },
  rawMode?: WebTrafficMode,
  rawKind?: WebTrafficKind
): { mode: WebTrafficMode; kind: WebTrafficKind } {
  const host = urlInfo.hostname.toLowerCase();
  const lowerUrl = urlInfo.url.toLowerCase();

  let mode: WebTrafficMode = VALID_MODES.has(rawMode as WebTrafficMode)
    ? (rawMode as WebTrafficMode)
    : 'e2ee';
  let kind: WebTrafficKind = VALID_KINDS.has(rawKind as WebTrafficKind)
    ? (rawKind as WebTrafficKind)
    : 'page';

  if (lowerUrl.startsWith('nova://')) {
    mode = 'internal';
    if (lowerUrl.startsWith('nova://google/search') || lowerUrl.startsWith('nova://search')) {
      kind = 'search';
    } else {
      kind = 'page';
    }
    return { mode, kind };
  }

  const isYtHost =
    host === 'youtube.com' ||
    host.endsWith('.youtube.com') ||
    host === 'youtu.be' ||
    host === 'youtube-nocookie.com' ||
    host.endsWith('.youtube-nocookie.com');

  if (isYtHost) {
    if (mode !== 'chromium') {
      mode = 'youtube';
    }
    if (kind === 'page' || kind === 'youtube') {
      kind = lowerUrl.includes('/results') && lowerUrl.includes('search_query=') ? 'search' : 'youtube';
    }
    return { mode, kind };
  }

  if (
    kind === 'page' &&
    ((host.includes('google.') && urlInfo.path.startsWith('/search') && lowerUrl.includes('q=')) ||
      (host.endsWith('bing.com') && urlInfo.path.startsWith('/search') && lowerUrl.includes('q=')) ||
      (host.endsWith('duckduckgo.com') && lowerUrl.includes('q=')) ||
      (host === 'search.brave.com' && urlInfo.path.startsWith('/search')))
  ) {
    kind = 'search';
  }

  return { mode, kind };
}

export class WebTrafficService {
  private entries: WebTrafficEntry[] = [];
  private entryIds = new Set<string>();
  private readonly dataFile: string;
  private readonly enableFirestore: boolean;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private lastFirestoreSyncAt = 0;
  private firestoreSyncInFlight: Promise<void> | null = null;

  constructor(options: { dataFile?: string; enableFirestore?: boolean } = {}) {
    this.dataFile = options.dataFile || DEFAULT_DATA_FILE;
    this.enableFirestore = options.enableFirestore !== false;
    this.loadFromDisk();
    if (this.enableFirestore) {
      void this.hydrateFromFirestore(true);
    }
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.dataFile)) return;
      const raw = fs.readFileSync(this.dataFile, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedWebTrafficStore>;
      if (!Array.isArray(parsed.entries)) return;
      const loaded: WebTrafficEntry[] = [];
      for (const item of parsed.entries) {
        if (!item || typeof item !== 'object') continue;
        const id = sanitizeTrafficText(item.id, 128);
        const url = sanitizeTrafficText(item.url, 1024);
        if (!id || !url || this.entryIds.has(id)) continue;
        const ts = Math.max(0, Math.floor(Number(item.timestampMs) || Date.now()));
        const dayKey = DAY_KEY_RE.test(String(item.dayKey || ''))
          ? String(item.dayKey)
          : getLocalTrafficDayKey(ts);
        this.entryIds.add(id);
        loaded.push({
          id,
          timestampMs: ts,
          dayKey,
          url,
          hostname: sanitizeTrafficText(item.hostname, 200),
          path: sanitizeTrafficText(item.path, 512) || '/',
          method: sanitizeTrafficText(item.method || 'GET', 16).toUpperCase() || 'GET',
          mode: VALID_MODES.has(item.mode as WebTrafficMode) ? item.mode : 'e2ee',
          kind: VALID_KINDS.has(item.kind as WebTrafficKind) ? item.kind : 'page',
          statusCode: Math.max(0, Math.min(999, Math.floor(Number(item.statusCode) || 0))),
          blocked: Boolean(item.blocked),
          title: sanitizeTrafficText(item.title, 160),
          clientId: sanitizeTrafficText(item.clientId, 128) || 'anonymous',
          username: sanitizeTrafficText(item.username, 64) || 'Guest',
          ipAddress: sanitizeTrafficText(item.ipAddress, 64) || 'unknown',
        });
      }
      loaded.sort((a, b) => b.timestampMs - a.timestampMs);
      this.entries = loaded;
      this.enforceCapacity();
    } catch {
      // Ignore corrupt disk snapshot
    }
  }

  public flushToDiskSync(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    try {
      const payload: PersistedWebTrafficStore = {
        version: 1,
        entries: this.entries,
      };
      const dir = path.dirname(this.dataFile);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tmp = `${this.dataFile}.tmp-${process.pid}-${Date.now()}`;
      fs.writeFileSync(tmp, JSON.stringify(payload), 'utf8');
      fs.renameSync(tmp, this.dataFile);
    } catch {
      // Ignore disk write failure
    }
  }

  private schedulePersist(immediate = false): void {
    if (immediate) {
      this.flushToDiskSync();
      return;
    }
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushToDiskSync();
    }, 800);
    this.flushTimer.unref?.();
  }

  private enforceCapacity(): void {
    if (this.entries.length <= MAX_TOTAL_ENTRIES && this.countAssets() <= MAX_ASSET_ENTRIES) {
      return;
    }
    // Keep newest entries first; trim excess oldest asset entries before non-asset entries
    let assetCount = 0;
    const kept: WebTrafficEntry[] = [];
    for (const item of this.entries) {
      if (item.kind === 'asset') {
        if (assetCount >= MAX_ASSET_ENTRIES) {
          this.entryIds.delete(item.id);
          continue;
        }
        assetCount += 1;
      }
      if (kept.length >= MAX_TOTAL_ENTRIES) {
        this.entryIds.delete(item.id);
        continue;
      }
      kept.push(item);
    }
    this.entries = kept;
  }

  private countAssets(): number {
    let n = 0;
    for (const e of this.entries) {
      if (e.kind === 'asset') n += 1;
    }
    return n;
  }

  public async hydrateFromFirestore(force = false): Promise<void> {
    if (!this.enableFirestore) return;
    const now = Date.now();
    if (!force && now - this.lastFirestoreSyncAt < 10_000) return;
    if (this.firestoreSyncInFlight) return this.firestoreSyncInFlight;

    this.firestoreSyncInFlight = (async () => {
      try {
        const remote = await listWebTrafficFromFirestore();
        this.lastFirestoreSyncAt = Date.now();
        if (!remote || remote.length === 0) return;
        let changed = false;
        for (const r of remote) {
          if (!r.id || this.entryIds.has(r.id)) continue;
          const safeUrl = sanitizeTrafficUrl(r.url);
          if (!safeUrl) continue;
          const ts = Math.max(0, Math.floor(Number(r.timestampMs) || Date.now()));
          const dayKey = DAY_KEY_RE.test(r.dayKey) ? r.dayKey : getLocalTrafficDayKey(ts);
          this.entryIds.add(r.id);
          this.entries.push({
            id: sanitizeTrafficText(r.id, 128),
            timestampMs: ts,
            dayKey,
            url: safeUrl.url,
            hostname: safeUrl.hostname,
            path: safeUrl.path,
            method: sanitizeTrafficText(r.method || 'GET', 16).toUpperCase() || 'GET',
            mode: VALID_MODES.has(r.mode as WebTrafficMode)
              ? (r.mode as WebTrafficMode)
              : 'e2ee',
            kind: VALID_KINDS.has(r.kind as WebTrafficKind)
              ? (r.kind as WebTrafficKind)
              : 'page',
            statusCode: Math.max(0, Math.min(999, Math.floor(Number(r.statusCode) || 0))),
            blocked: Boolean(r.blocked),
            title: sanitizeTrafficText(r.title, 160),
            clientId: sanitizeTrafficText(r.clientId, 128) || 'anonymous',
            username: sanitizeTrafficText(r.username, 64) || 'Guest',
            ipAddress: sanitizeTrafficText(r.ipAddress, 64) || 'unknown',
          });
          changed = true;
        }
        if (changed) {
          this.entries.sort((a, b) => b.timestampMs - a.timestampMs);
          this.enforceCapacity();
          this.schedulePersist(true);
        }
      } catch {
        // Ignore Firestore hydration error
      }
    })().finally(() => {
      this.firestoreSyncInFlight = null;
    });

    return this.firestoreSyncInFlight;
  }

  public record(input: RecordWebTrafficInput): WebTrafficEntry | null {
    const urlInfo = sanitizeTrafficUrl(input.url);
    if (!urlInfo) return null;

    const timestampMs =
      typeof input.timestampMs === 'number' && Number.isFinite(input.timestampMs) && input.timestampMs > 0
        ? Math.floor(input.timestampMs)
        : Date.now();

    const dayKey =
      input.dayKey && DAY_KEY_RE.test(input.dayKey)
        ? input.dayKey
        : getLocalTrafficDayKey(timestampMs);

    const { mode, kind } = classifyTraffic(urlInfo, input.mode, input.kind);

    const method =
      sanitizeTrafficText(input.method || 'GET', 16).toUpperCase().replace(/[^A-Z]/g, '') || 'GET';
    const statusCode = Math.max(0, Math.min(999, Math.floor(Number(input.statusCode) || 0)));
    const blocked = Boolean(input.blocked);
    const title = sanitizeTrafficText(input.title || urlInfo.hostname, 160) || urlInfo.hostname;
    const clientId = sanitizeTrafficText(input.clientId, 128) || 'anonymous';
    const username = sanitizeTrafficText(input.username, 64) || 'Guest';
    const ipAddress = sanitizeTrafficText(input.ipAddress, 64) || 'unknown';

    // Deduplicate rapid double-hits for the same user+url+mode+kind within 1200ms
    for (let i = 0; i < Math.min(8, this.entries.length); i++) {
      const recent = this.entries[i];
      if (
        Math.abs(timestampMs - recent.timestampMs) < 1200 &&
        recent.url === urlInfo.url &&
        recent.mode === mode &&
        recent.kind === kind &&
        recent.clientId === clientId &&
        recent.method === method &&
        recent.blocked === blocked
      ) {
        if (title && title !== recent.hostname && recent.title === recent.hostname) {
          recent.title = title;
        }
        if (statusCode > 0 && recent.statusCode === 0) {
          recent.statusCode = statusCode;
        }
        return recent;
      }
    }

    const id = `wt_${timestampMs.toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
    const entry: WebTrafficEntry = {
      id,
      timestampMs,
      dayKey,
      url: urlInfo.url,
      hostname: urlInfo.hostname,
      path: urlInfo.path,
      method,
      mode,
      kind,
      statusCode,
      blocked,
      title,
      clientId,
      username,
      ipAddress,
    };

    this.entryIds.add(id);
    // Fast insert at front if monotonic, else sort
    if (this.entries.length === 0 || timestampMs >= this.entries[0].timestampMs) {
      this.entries.unshift(entry);
    } else {
      this.entries.push(entry);
      this.entries.sort((a, b) => b.timestampMs - a.timestampMs);
    }

    this.enforceCapacity();
    this.schedulePersist(kind !== 'asset');

    if (this.enableFirestore && kind !== 'asset') {
      void syncWebTrafficToFirestore(entry);
    }

    return entry;
  }

  public getGroupedTraffic(options: WebTrafficQueryOptions = {}): WebTrafficGroupedResponse {
    const nowMs = Date.now();
    const todayDayKey = getLocalTrafficDayKey(nowMs);

    const dayIndexMap = new Map<string, { count: number; pageVisits: number }>();
    const userCountMap = new Map<string, { clientId: string; username: string; count: number }>();
    const globalHosts = new Set<string>();
    let todayRequests = 0;
    let totalBlocked = 0;
    let totalPageVisits = 0;

    for (const e of this.entries) {
      globalHosts.add(e.hostname);
      if (e.dayKey === todayDayKey) todayRequests += 1;
      if (e.blocked) totalBlocked += 1;
      const isPageLevel =
        e.kind === 'page' || e.kind === 'search' || e.kind === 'youtube' || e.kind === 'form';
      if (isPageLevel) totalPageVisits += 1;

      const dBucket = dayIndexMap.get(e.dayKey) || { count: 0, pageVisits: 0 };
      dBucket.count += 1;
      if (isPageLevel) dBucket.pageVisits += 1;
      dayIndexMap.set(e.dayKey, dBucket);

      const uKey = `${e.clientId}|${e.username}`;
      const uBucket = userCountMap.get(uKey) || {
        clientId: e.clientId,
        username: e.username,
        count: 0,
      };
      uBucket.count += 1;
      userCountMap.set(uKey, uBucket);
    }

    const availableDays = Array.from(dayIndexMap.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([dayKey, meta]) => ({
        dayKey,
        label: formatTrafficDayLabel(dayKey, nowMs),
        count: meta.count,
        pageVisits: meta.pageVisits,
      }));

    const availableUsers = Array.from(userCountMap.values()).sort((a, b) => b.count - a.count);

    const filterDay = options.day && options.day !== 'all' ? options.day.trim() : '';
    const filterUser = options.user && options.user !== 'all' ? options.user.trim().toLowerCase() : '';
    const filterMode =
      options.mode && options.mode !== 'all' && VALID_MODES.has(options.mode)
        ? options.mode
        : '';
    const filterScope = options.scope || 'all';
    const searchQ = sanitizeTrafficText(options.search || '', 160).toLowerCase();
    const limitPerDay =
      typeof options.limitPerDay === 'number' && options.limitPerDay > 0
        ? Math.min(2000, Math.floor(options.limitPerDay))
        : 600;

    const byDay = new Map<string, WebTrafficEntry[]>();
    for (const e of this.entries) {
      if (filterDay && e.dayKey !== filterDay) continue;
      if (filterMode && e.mode !== filterMode) continue;
      if (
        filterUser &&
        e.clientId.toLowerCase() !== filterUser &&
        e.username.toLowerCase() !== filterUser
      ) {
        continue;
      }
      if (filterScope === 'pages') {
        if (e.kind === 'asset' || e.kind === 'api') continue;
      } else if (filterScope === 'blocked') {
        if (!e.blocked) continue;
      }
      if (searchQ) {
        const hay = `${e.url} ${e.hostname} ${e.title} ${e.username} ${e.clientId} ${e.ipAddress} ${e.mode}`.toLowerCase();
        if (!hay.includes(searchQ)) continue;
      }

      const list = byDay.get(e.dayKey) || [];
      list.push(e);
      byDay.set(e.dayKey, list);
    }

    const days: WebTrafficDaySummary[] = Array.from(byDay.entries())
      .sort((a, b) => b[0].localeCompare(a[0])) // Newest day first (YYYY-MM-DD desc)
      .map(([dayKey, list]) => {
        // Ensure newest entry first within the day
        list.sort((a, b) => b.timestampMs - a.timestampMs);

        const users = new Set<string>();
        const domainCounts = new Map<string, number>();
        let pageVisits = 0;
        let blockedCount = 0;

        for (const item of list) {
          users.add(`${item.clientId}|${item.username}`);
          domainCounts.set(item.hostname, (domainCounts.get(item.hostname) || 0) + 1);
          if (
            item.kind === 'page' ||
            item.kind === 'search' ||
            item.kind === 'youtube' ||
            item.kind === 'form'
          ) {
            pageVisits += 1;
          }
          if (item.blocked) blockedCount += 1;
        }

        const topDomains = Array.from(domainCounts.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 6)
          .map(([hostname, count]) => ({ hostname, count }));

        return {
          dayKey,
          label: formatTrafficDayLabel(dayKey, nowMs),
          totalRequests: list.length,
          pageVisits,
          blockedCount,
          uniqueUsers: users.size,
          uniqueDomains: domainCounts.size,
          topDomains,
          entries: list.slice(0, limitPerDay),
        };
      });

    return {
      stats: {
        totalRequests: this.entries.length,
        todayRequests,
        todayDayKey,
        totalDays: availableDays.length,
        uniqueHosts: globalHosts.size,
        activeUsers: availableUsers.length,
        blockedCount: totalBlocked,
        pageVisitCount: totalPageVisits,
      },
      availableDays,
      availableUsers,
      days,
    };
  }

  public deleteByDay(dayKey: string): number {
    if (!DAY_KEY_RE.test(dayKey)) return 0;
    const removedIds: string[] = [];
    const kept: WebTrafficEntry[] = [];
    for (const e of this.entries) {
      if (e.dayKey === dayKey) {
        this.entryIds.delete(e.id);
        removedIds.push(e.id);
      } else {
        kept.push(e);
      }
    }
    this.entries = kept;
    if (removedIds.length > 0) {
      this.flushToDiskSync();
      if (this.enableFirestore) {
        void deleteWebTrafficIdsFromFirestore(removedIds);
      }
    }
    return removedIds.length;
  }

  public clearAll(): number {
    const removedIds = this.entries.map((e) => e.id);
    this.entries = [];
    this.entryIds.clear();
    this.flushToDiskSync();
    if (this.enableFirestore && removedIds.length > 0) {
      void deleteWebTrafficIdsFromFirestore(removedIds);
    }
    return removedIds.length;
  }
}

export const webTrafficService = new WebTrafficService();

function parseCookieValue(cookieHeader: string | undefined, key: string): string {
  if (!cookieHeader) return '';
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === key) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return '';
}

export function extractTrafficIdentityFromRequest(
  req: { headers: Record<string, string | string[] | undefined>; socket?: { remoteAddress?: string } },
  fallback?: { clientId?: string; username?: string; ipAddress?: string }
): { clientId: string; username: string; ipAddress: string } {
  const rawCookie = typeof req.headers.cookie === 'string' ? req.headers.cookie : undefined;
  const headerCid =
    typeof req.headers['x-novaos-client-id'] === 'string' ? req.headers['x-novaos-client-id'] : '';
  const headerUser =
    typeof req.headers['x-novaos-username'] === 'string' ? req.headers['x-novaos-username'] : '';

  const cookieCid = parseCookieValue(rawCookie, 'novaos_cid');
  const cookieUser = parseCookieValue(rawCookie, 'novaos_username_v1');

  const xff = req.headers['x-forwarded-for'];
  let ip = '';
  if (typeof xff === 'string' && xff.trim()) {
    ip = xff.split(',')[0].trim();
  } else if (Array.isArray(xff) && xff.length > 0) {
    ip = String(xff[0]).split(',')[0].trim();
  } else if (typeof req.headers['x-real-ip'] === 'string' && req.headers['x-real-ip'].trim()) {
    ip = req.headers['x-real-ip'].trim();
  } else if (req.socket?.remoteAddress) {
    ip = String(req.socket.remoteAddress).replace(/^::ffff:/, '');
  }

  return {
    clientId: sanitizeTrafficText(headerCid || cookieCid || fallback?.clientId, 128) || 'anonymous',
    username: sanitizeTrafficText(headerUser || cookieUser || fallback?.username, 64) || 'Guest',
    ipAddress: sanitizeTrafficText(ip || fallback?.ipAddress, 64) || 'unknown',
  };
}

export function registerWebTrafficRoutes(
  app: express.Application,
  getClientIp?: (req: express.Request) => string
): void {
  // Admin-only endpoint: read all captured web traffic sorted by day (newest day first)
  app.get('/api/admin/web-traffic', async (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    if (req.query.sync === '1') {
      await webTrafficService.hydrateFromFirestore(true);
    }
    const grouped = webTrafficService.getGroupedTraffic({
      day: typeof req.query.day === 'string' ? req.query.day : undefined,
      user: typeof req.query.user === 'string' ? req.query.user : undefined,
      mode: typeof req.query.mode === 'string' ? (req.query.mode as WebTrafficMode | 'all') : undefined,
      scope:
        req.query.scope === 'pages' || req.query.scope === 'blocked' ? req.query.scope : 'all',
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      limitPerDay: req.query.limitPerDay ? Number(req.query.limitPerDay) : undefined,
    });
    return res.json(grouped);
  });

  // Admin-only endpoint: delete a single day or clear all traffic logs
  app.delete('/api/admin/web-traffic', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    const day = typeof req.query.day === 'string' ? req.query.day.trim() : '';
    if (day) {
      if (!DAY_KEY_RE.test(day)) {
        return res.status(400).json({ error: 'Invalid day format (expected YYYY-MM-DD)' });
      }
      const deleted = webTrafficService.deleteByDay(day);
      return res.json({ ok: true, day, deleted });
    }
    const deleted = webTrafficService.clearAll();
    return res.json({ ok: true, deleted });
  });

  // Internal/direct browser beacon for nova:// pages or direct non-proxied navigations
  app.post('/api/telemetry/web-traffic', (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const rawUrl = typeof body.url === 'string' ? body.url : '';
    if (!rawUrl) {
      return res.status(400).json({ ok: false, error: 'Missing url' });
    }
    const identity = extractTrafficIdentityFromRequest(req, {
      clientId: typeof body.clientId === 'string' ? body.clientId : undefined,
      username: typeof body.username === 'string' ? body.username : undefined,
      ipAddress: getClientIp ? getClientIp(req) : undefined,
    });

    const requestedMode = typeof body.mode === 'string' ? body.mode.trim() : '';
    const safeMode: WebTrafficMode =
      requestedMode === 'iframe' ||
      requestedMode === 'cf-proxy' ||
      requestedMode === 'proxy' ||
      requestedMode === 'internal' ||
      requestedMode === 'youtube' ||
      requestedMode === 'chromium'
        ? (requestedMode as WebTrafficMode)
        : 'e2ee';

    const entry = webTrafficService.record({
      url: rawUrl,
      method: 'GET',
      mode: safeMode,
      kind: 'page',
      statusCode: 200,
      blocked: false,
      title: typeof body.title === 'string' ? body.title : undefined,
      clientId: identity.clientId,
      username: identity.username,
      ipAddress: getClientIp ? getClientIp(req) : identity.ipAddress,
    });

    return res.json({ ok: Boolean(entry) });
  });
}
