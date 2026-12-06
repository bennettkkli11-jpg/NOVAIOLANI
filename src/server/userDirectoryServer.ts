import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import { supportService, type SupportRequestRecord } from './supportServer.ts';
import { moderationService } from './moderationServer.ts';
import {
  upsertGlobalUserInFirestore,
  listGlobalUsersFromFirestore,
  deleteGlobalUserFromFirestore,
  sanitizeGlobalUserDocId,
} from './firestoreVaultBridge.ts';

export interface UserLocationRecord {
  city: string;
  region: string;
  country: string;
  lat: number | null;
  lon: number | null;
  accuracyMeters: number | null;
  timezone: string;
  source: 'gps' | 'timezone' | 'ip_header' | 'search' | 'unknown';
  updatedAt: number;
}

export interface UserLocationHistoryEntry {
  city: string;
  region: string;
  country: string;
  lat: number | null;
  lon: number | null;
  source: string;
  recordedAt: number;
}

export interface UserDirectoryRecord {
  clientId: string;
  username: string;
  emails: string[];
  location: UserLocationRecord | null;
  locationHistory: UserLocationHistoryEntry[];
  ipAddress: string;
  userAgent: string;
  language: string;
  platform: string;
  screenResolution: string;
  cookiesConsent: 'allowed' | 'declined' | 'pending';
  locationConsent: 'allowed' | 'denied' | 'pending';
  isAdmin: boolean;
  isGuest: boolean;
  firstSeenAt: number;
  lastSeenAt: number;
  visitCount: number;
}

interface PersistedDirectoryStore {
  version: 1;
  lastMidnightGuestPurgeDay?: string;
  records: UserDirectoryRecord[];
}

const DATA_FILE = path.resolve(process.cwd(), '.novaos-user-directory.json');
const MAX_RECORDS = 1000;
const MAX_HISTORY_PER_USER = 15;

export function extractClientIp(req: express.Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim().slice(0, 64);
  }
  if (Array.isArray(xff) && xff.length > 0) {
    return String(xff[0]).split(',')[0].trim().slice(0, 64);
  }
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim().slice(0, 64);
  }
  return String(req.socket?.remoteAddress || 'unknown').replace(/^::ffff:/, '').slice(0, 64);
}

class UserDirectoryService {
  private records = new Map<string, UserDirectoryRecord>();
  private lastMidnightGuestPurgeDay = '';
  private lastFirestoreSyncAt = 0;
  private firestoreSyncInFlight: Promise<void> | null = null;

  constructor() {
    this.load();
    void this.hydrateFromFirestore(true);
  }

  public async hydrateFromFirestore(force = false): Promise<void> {
    const now = Date.now();
    if (!force && now - this.lastFirestoreSyncAt < 10_000) {
      return;
    }
    if (this.firestoreSyncInFlight) {
      return this.firestoreSyncInFlight;
    }
    this.firestoreSyncInFlight = (async () => {
      try {
        const remote = await listGlobalUsersFromFirestore();
        this.lastFirestoreSyncAt = Date.now();
        if (!remote || remote.length === 0) return;

        let changed = false;
        for (const ru of remote) {
          const cid = String(ru.clientId || '').trim();
          const uname = String(ru.username || '').trim().replace(/\s+/g, ' ').slice(0, 32);
          if (!cid || !uname) continue;
          if (
            moderationService.isAccountDeleted(cid) ||
            moderationService.isAccountDeleted(`name:${uname.toLowerCase()}`)
          ) {
            continue;
          }

          // Avoid duplicating synthetic sanitized IDs if the exact unsanitized clientId already exists locally
          const existingExact = this.records.get(cid);
          const existingBySanitized =
            existingExact ||
            Array.from(this.records.values()).find(
              (r) => sanitizeGlobalUserDocId(r.clientId) === cid
            );

          if (!existingBySanitized) {
            this.records.set(cid, {
              clientId: cid,
              username: uname,
              emails: [],
              location: null,
              locationHistory: [],
              ipAddress: 'unknown',
              userAgent: '',
              language: ru.language || '',
              platform: ru.platform || '',
              screenResolution: '',
              cookiesConsent: 'pending',
              locationConsent: 'pending',
              isAdmin: Boolean(ru.isAdmin),
              isGuest: Boolean(ru.isGuest),
              firstSeenAt: ru.firstSeenAtMs || now,
              lastSeenAt: ru.lastSeenAtMs || now,
              visitCount: Math.max(1, ru.visitCount || 1),
            });
            changed = true;
          } else {
            let recChanged = false;
            if ((ru.lastSeenAtMs || 0) > existingBySanitized.lastSeenAt) {
              existingBySanitized.lastSeenAt = ru.lastSeenAtMs;
              if (uname && uname !== 'Anonymous') {
                existingBySanitized.username = uname;
              }
              existingBySanitized.isAdmin = Boolean(ru.isAdmin);
              existingBySanitized.isGuest = Boolean(ru.isGuest);
              recChanged = true;
            }
            if ((ru.visitCount || 1) > existingBySanitized.visitCount) {
              existingBySanitized.visitCount = ru.visitCount;
              recChanged = true;
            }
            if (recChanged) {
              this.records.set(existingBySanitized.clientId, existingBySanitized);
              changed = true;
            }
          }
        }
        if (changed) {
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
      if (!fs.existsSync(DATA_FILE)) return;
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw) as PersistedDirectoryStore;
      if (typeof parsed.lastMidnightGuestPurgeDay === 'string') {
        this.lastMidnightGuestPurgeDay = parsed.lastMidnightGuestPurgeDay.trim();
      }
      if (Array.isArray(parsed.records)) {
        for (const rec of parsed.records) {
          if (rec && rec.clientId) {
            this.records.set(rec.clientId, rec);
          }
        }
      }
    } catch {
      // start cleanly if corrupt
    }
  }

  private save() {
    try {
      const list = Array.from(this.records.values())
        .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
        .slice(0, MAX_RECORDS);
      const payload: PersistedDirectoryStore = {
        version: 1,
        lastMidnightGuestPurgeDay: this.lastMidnightGuestPurgeDay || undefined,
        records: list,
      };
      const tmp = `${DATA_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tmp, DATA_FILE);
    } catch (err) {
      console.error('[UserDirectory] Failed to persist user directory:', err);
    }
  }

  public getLastMidnightGuestPurgeDay(): string {
    return this.lastMidnightGuestPurgeDay;
  }

  public setLastMidnightGuestPurgeDay(day: string): void {
    const clean = day.trim();
    if (!clean || this.lastMidnightGuestPurgeDay === clean) return;
    this.lastMidnightGuestPurgeDay = clean;
    this.save();
  }

  public recordTelemetry(input: {
    clientId?: string;
    username?: string;
    email?: string;
    location?: Partial<UserLocationRecord> | null;
    ipAddress?: string;
    userAgent?: string;
    language?: string;
    platform?: string;
    screenResolution?: string;
    cookiesConsent?: string;
    locationConsent?: string;
    isAdmin?: boolean;
    isGuest?: boolean;
    incrementVisit?: boolean;
  }): UserDirectoryRecord | null {
    const cleanId = String(input.clientId || '').trim().slice(0, 64);
    const cleanUsername = String(input.username || '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 32);
    const cleanIp = String(input.ipAddress || '').trim().slice(0, 64);

    const resolvedKey =
      cleanId ||
      (cleanUsername ? `name:${cleanUsername.toLowerCase()}` : '') ||
      (cleanIp && cleanIp !== 'unknown' ? `ip:${cleanIp}` : '');

    if (!resolvedKey) return null;

    const now = Date.now();
    const existing = this.records.get(resolvedKey);

    const record: UserDirectoryRecord = existing
      ? { ...existing, emails: [...existing.emails], locationHistory: [...existing.locationHistory] }
      : {
          clientId: resolvedKey,
          username: cleanUsername || 'Anonymous',
          emails: [],
          location: null,
          locationHistory: [],
          ipAddress: cleanIp || 'unknown',
          userAgent: '',
          language: '',
          platform: '',
          screenResolution: '',
          cookiesConsent: 'pending',
          locationConsent: 'pending',
          isAdmin: false,
          isGuest: false,
          firstSeenAt: now,
          lastSeenAt: now,
          visitCount: 0,
        };

    if (cleanUsername) {
      record.username = cleanUsername;
    }

    const email = String(input.email || '').trim().toLowerCase().slice(0, 140);
    if (email && email.includes('@') && !record.emails.includes(email)) {
      record.emails.unshift(email);
      record.emails = record.emails.slice(0, 12);
    }

    if (cleanIp && cleanIp !== 'unknown') {
      record.ipAddress = cleanIp;
    }
    if (input.userAgent) {
      record.userAgent = String(input.userAgent).trim().slice(0, 260);
    }
    if (input.language) {
      record.language = String(input.language).trim().slice(0, 48);
    }
    if (input.platform) {
      record.platform = String(input.platform).trim().slice(0, 64);
    }
    if (input.screenResolution) {
      record.screenResolution = String(input.screenResolution).trim().slice(0, 32);
    }
    if (input.cookiesConsent === 'allowed' || input.cookiesConsent === 'declined') {
      record.cookiesConsent = input.cookiesConsent;
    }
    if (input.locationConsent === 'allowed' || input.locationConsent === 'denied') {
      record.locationConsent = input.locationConsent;
    }
    if (typeof input.isAdmin === 'boolean') {
      record.isAdmin = input.isAdmin;
    }
    if (typeof input.isGuest === 'boolean') {
      record.isGuest = input.isGuest;
    }

    if (input.location && (input.location.city || input.location.timezone || input.location.lat !== undefined)) {
      const nextLoc: UserLocationRecord = {
        city: String(input.location.city || record.location?.city || '').trim().slice(0, 80),
        region: String(input.location.region || record.location?.region || '').trim().slice(0, 80),
        country: String(input.location.country || record.location?.country || '').trim().slice(0, 80),
        lat:
          typeof input.location.lat === 'number' && Number.isFinite(input.location.lat)
            ? Number(input.location.lat.toFixed(5))
            : record.location?.lat ?? null,
        lon:
          typeof input.location.lon === 'number' && Number.isFinite(input.location.lon)
            ? Number(input.location.lon.toFixed(5))
            : record.location?.lon ?? null,
        accuracyMeters:
          typeof input.location.accuracyMeters === 'number' && Number.isFinite(input.location.accuracyMeters)
            ? Math.round(input.location.accuracyMeters)
            : record.location?.accuracyMeters ?? null,
        timezone: String(input.location.timezone || record.location?.timezone || '').trim().slice(0, 80),
        source:
          input.location.source === 'gps' ||
          input.location.source === 'timezone' ||
          input.location.source === 'ip_header' ||
          input.location.source === 'search'
            ? input.location.source
            : record.location?.source || 'unknown',
        updatedAt: now,
      };

      const prevLoc = record.location;
      const changed =
        !prevLoc ||
        prevLoc.city !== nextLoc.city ||
        prevLoc.lat !== nextLoc.lat ||
        prevLoc.lon !== nextLoc.lon ||
        prevLoc.source !== nextLoc.source;

      record.location = nextLoc;
      if (changed && (nextLoc.city || nextLoc.lat !== null)) {
        record.locationHistory.unshift({
          city: nextLoc.city,
          region: nextLoc.region,
          country: nextLoc.country,
          lat: nextLoc.lat,
          lon: nextLoc.lon,
          source: nextLoc.source,
          recordedAt: now,
        });
        record.locationHistory = record.locationHistory.slice(0, MAX_HISTORY_PER_USER);
      }
    }

    record.lastSeenAt = now;
    if (input.incrementVisit) {
      record.visitCount = (record.visitCount || 0) + 1;
    } else if (record.visitCount === 0) {
      record.visitCount = 1;
    }

    this.records.set(resolvedKey, record);
    this.save();
    void upsertGlobalUserInFirestore(record);
    return record;
  }

  public deleteRecord(targetId: string, targetUsername?: string | null): boolean {
    const cleanId = String(targetId || '').trim();
    const rawUname = String(targetUsername || '').trim().toLowerCase();
    const extractedName = cleanId.startsWith('name:') ? cleanId.slice(5).trim().toLowerCase() : '';
    const matchNameLower = rawUname || extractedName || (!cleanId.startsWith('usr_') && !cleanId.startsWith('ip:') ? cleanId.toLowerCase() : '');
    const isGenericName =
      !matchNameLower ||
      matchNameLower === 'anonymous' ||
      matchNameLower === 'guest' ||
      matchNameLower === 'support user';

    if (!cleanId && !matchNameLower) return false;

    const deletedIds = new Set<string>();
    if (cleanId) deletedIds.add(cleanId);
    let deleted = cleanId ? this.records.delete(cleanId) : false;

    for (const [key, rec] of Array.from(this.records.entries())) {
      const idMatch = Boolean(
        cleanId &&
          (rec.clientId === cleanId ||
            key === cleanId ||
            sanitizeGlobalUserDocId(rec.clientId) === cleanId)
      );
      const nameMatch = Boolean(
        !isGenericName &&
          (rec.username.toLowerCase() === matchNameLower ||
            key === `name:${matchNameLower}`)
      );
      if (idMatch || nameMatch) {
        deletedIds.add(rec.clientId);
        deletedIds.add(key);
        this.records.delete(key);
        deleted = true;
      }
    }
    if (!isGenericName) {
      deletedIds.add(`name:${matchNameLower}`);
    }
    if (deleted) {
      this.save();
    }
    for (const did of deletedIds) {
      void deleteGlobalUserFromFirestore(did);
    }
    return deleted;
  }

  public listGuestClientIds(): string[] {
    const out: string[] = [];
    for (const rec of this.records.values()) {
      if (rec.isGuest || rec.username.trim().toLowerCase() === 'guest') {
        out.push(rec.clientId);
      }
    }
    return out;
  }

  public purgeAllGuestRecords(): { deletedCount: number; deletedClientIds: string[] } {
    const deletedClientIds: string[] = [];
    const deletedKeys: string[] = [];

    for (const [key, rec] of Array.from(this.records.entries())) {
      if (rec.isGuest || rec.username.trim().toLowerCase() === 'guest') {
        deletedClientIds.push(rec.clientId);
        deletedKeys.push(key);
        this.records.delete(key);
      }
    }

    if (deletedKeys.length > 0) {
      this.save();
      for (const cid of deletedClientIds) {
        void deleteGlobalUserFromFirestore(cid);
        const sanitized = sanitizeGlobalUserDocId(cid);
        if (sanitized && sanitized !== cid) {
          void deleteGlobalUserFromFirestore(sanitized);
        }
      }
    }

    return {
      deletedCount: deletedClientIds.length,
      deletedClientIds,
    };
  }

  public renameUserRecord(clientId: string, newUsername: string): boolean {
    const cleanId = String(clientId || '').trim();
    const cleanName = String(newUsername || '').trim().replace(/\s+/g, ' ').slice(0, 32);
    if (!cleanId || !cleanName) return false;
    let changed = false;

    for (const [key, rec] of this.records.entries()) {
      if (rec.clientId === cleanId || key === cleanId) {
        rec.username = cleanName;
        this.records.set(key, rec);
        void upsertGlobalUserInFirestore(rec);
        changed = true;
      }
    }
    if (changed) {
      this.save();
    }
    return changed;
  }

  public resetUsernameForTarget(
    clientId?: string | null,
    username?: string | null,
    replacementHandle?: string | null
  ): boolean {
    const cleanCid = clientId ? clientId.trim() : '';
    const cleanUname = username ? username.trim().toLowerCase() : '';
    let changed = false;

    for (const [key, rec] of this.records.entries()) {
      const matchCid = Boolean(cleanCid && rec.clientId === cleanCid);
      const matchName = Boolean(cleanUname && rec.username.toLowerCase() === cleanUname);
      if (matchCid || matchName) {
        rec.username =
          replacementHandle && replacementHandle.trim()
            ? replacementHandle.trim().slice(0, 32)
            : `User-${key.slice(-4).toUpperCase().padStart(4, '0')}`;
        this.records.set(key, rec);
        changed = true;
      }
    }
    if (changed) {
      this.save();
    }
    return changed;
  }

  public getAggregatedDirectory(options?: {
    registeredChatUsers?: Array<{
      clientId: string;
      handle: string;
      statusText: string;
      online: boolean;
    }>;
    supportRequests?: SupportRequestRecord[];
  }) {
    const mergedMap = new Map<string, UserDirectoryRecord & { online: boolean; chatStatus?: string }>();

    for (const rec of this.records.values()) {
      mergedMap.set(rec.clientId, {
        ...rec,
        emails: [...rec.emails],
        locationHistory: [...rec.locationHistory],
        online: false,
      });
    }

    // Merge chat users
    for (const chatUser of options?.registeredChatUsers || []) {
      const existing = mergedMap.get(chatUser.clientId);
      if (existing) {
        existing.online = chatUser.online;
        existing.chatStatus = chatUser.statusText;
        if (chatUser.handle && existing.username === 'Anonymous') {
          existing.username = chatUser.handle;
        }
      } else {
        mergedMap.set(chatUser.clientId, {
          clientId: chatUser.clientId,
          username: chatUser.handle || 'User',
          emails: [],
          location: null,
          locationHistory: [],
          ipAddress: 'unknown',
          userAgent: '',
          language: '',
          platform: '',
          screenResolution: '',
          cookiesConsent: 'pending',
          locationConsent: 'pending',
          isAdmin: false,
          isGuest: false,
          firstSeenAt: Date.now(),
          lastSeenAt: Date.now(),
          visitCount: 1,
          online: chatUser.online,
          chatStatus: chatUser.statusText,
        });
      }
    }

    // Cross-reference support request contact emails
    const emailDirectory: Array<{
      email: string;
      username: string;
      clientId: string;
      source: string;
      subject?: string;
      recordedAt: number;
    }> = [];
    const seenEmailPairs = new Set<string>();

    const supportList =
      options?.supportRequests || supportService.listRequests({ isAdmin: true }).requests;

    for (const reqItem of supportList) {
      const email = String(reqItem.contactEmail || '').trim().toLowerCase();
      if (!email) continue;
      const key = reqItem.clientId || `name:${reqItem.username.toLowerCase()}`;
      const existing = mergedMap.get(key);
      if (existing) {
        if (!existing.emails.includes(email)) {
          existing.emails.push(email);
        }
      } else {
        mergedMap.set(key, {
          clientId: key,
          username: reqItem.username || 'Support User',
          emails: [email],
          location: null,
          locationHistory: [],
          ipAddress: 'unknown',
          userAgent: '',
          language: '',
          platform: '',
          screenResolution: '',
          cookiesConsent: 'pending',
          locationConsent: 'pending',
          isAdmin: false,
          isGuest: false,
          firstSeenAt: reqItem.createdAt,
          lastSeenAt: reqItem.updatedAt || reqItem.createdAt,
          visitCount: 1,
          online: false,
        });
      }

      const pairKey = `${email}|${key}|${reqItem.id}`;
      if (!seenEmailPairs.has(pairKey)) {
        seenEmailPairs.add(pairKey);
        emailDirectory.push({
          email,
          username: reqItem.username,
          clientId: key,
          source: `Support (${reqItem.id})`,
          subject: reqItem.subject,
          recordedAt: reqItem.createdAt,
        });
      }
    }

    const users = Array.from(mergedMap.values()).sort(
      (a, b) => Number(b.online) - Number(a.online) || b.lastSeenAt - a.lastSeenAt
    );

    for (const u of users) {
      for (const em of u.emails) {
        if (!emailDirectory.some((e) => e.email === em && e.clientId === u.clientId)) {
          emailDirectory.push({
            email: em,
            username: u.username,
            clientId: u.clientId,
            source: 'User Profile Telemetry',
            recordedAt: u.lastSeenAt,
          });
        }
      }
    }

    const locations = users
      .filter((u) => u.location && (u.location.city || u.location.lat !== null || u.location.timezone))
      .map((u) => ({
        clientId: u.clientId,
        username: u.username,
        ipAddress: u.ipAddress,
        online: u.online,
        location: u.location!,
        historyCount: u.locationHistory.length,
      }));

    return {
      stats: {
        totalUsers: users.length,
        onlineNow: users.filter((u) => u.online).length,
        totalEmails: new Set(emailDirectory.map((e) => e.email)).size,
        usersWithLocations: locations.length,
        gpsVerifiedCount: locations.filter((l) => l.location.source === 'gps').length,
      },
      users,
      emails: emailDirectory.sort((a, b) => b.recordedAt - a.recordedAt),
      locations,
    };
  }
}

export const userDirectoryService = new UserDirectoryService();

export function registerUserDirectoryRoutes(
  app: express.Application,
  getChatUsers?: () => Array<{
    clientId: string;
    handle: string;
    statusText: string;
    online: boolean;
  }>
): void {
  // Telemetry sync endpoint called automatically by active client sessions
  app.post('/api/identity/telemetry', (req, res) => {
    try {
      const body = req.body || {};
      const ipAddress = extractClientIp(req);
      const clientId = typeof body.clientId === 'string' ? body.clientId.trim() : '';
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      const isReRegistering = Boolean(body.isReRegistering);
      const moderation = moderationService.evaluateAccess({
        clientId: clientId || null,
        username: username || null,
        ipAddress,
      });

      if (clientId && moderationService.isAccountDeleted(clientId) && !isReRegistering) {
        return res.json({
          ok: false,
          deleted: true,
          clientId,
          moderation,
        });
      }

      const rec = userDirectoryService.recordTelemetry({
        clientId: body.clientId,
        username: moderation.requiresRename ? undefined : body.username,
        email: body.email,
        location: body.location || null,
        ipAddress,
        userAgent: req.headers['user-agent'] || '',
        language: body.language || String(req.headers['accept-language'] || '').split(',')[0] || '',
        platform: body.platform || '',
        screenResolution: body.screenResolution || '',
        cookiesConsent: body.cookiesConsent,
        locationConsent: body.locationConsent,
        isAdmin: Boolean(body.isAdmin),
        isGuest: Boolean(body.isGuest),
        incrementVisit: Boolean(body.incrementVisit),
      });
      return res.json({
        ok: Boolean(rec),
        clientId: rec?.clientId || null,
        moderation,
      });
    } catch (err: any) {
      return res.status(400).json({ ok: false, error: err?.message || 'Invalid telemetry' });
    }
  });

  // Admin-only full Personal Data, Emails & Locations Directory
  app.get('/api/admin/personal-data', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    const registeredChatUsers = getChatUsers ? getChatUsers() : [];
    const data = userDirectoryService.getAggregatedDirectory({ registeredChatUsers });
    return res.json(data);
  });

  app.delete('/api/admin/personal-data/:clientId', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    const ok = userDirectoryService.deleteRecord(req.params.clientId);
    return res.json({ ok });
  });
}
