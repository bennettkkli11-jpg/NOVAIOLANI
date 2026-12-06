import { Readable } from 'node:stream';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import { WebSocketServer, WebSocket as UpstreamWS } from 'ws';
import {
  CIPHER_KEY_BITS,
  FORTRESS_VERSION,
  pickBucketTargetSize,
  frameWithRandomPadding,
  unframePaddedPayload,
  buildMaskedWireHeader,
  unmaskWireHeader,
  formatAlphanumericKey100,
} from './src/shared/fortressCipher.ts';
import {
  decodeOpaqueRelayTarget,
  encodeOpaqueRelayPath,
  INLINE_RELAY_MASK_JS,
  unmaskOpaquePayload,
} from './src/shared/relayMask.ts';
import { isYouTubePageUrl, buildStealthYouTubeHtml } from './src/server/youtubeEngine.ts';
import {
  buildStealthSocialHtml,
  isSocialProxyPageUrl,
  type SocialFetcherInit,
  type SocialFetcherResponse,
} from './src/server/socialProxyEngine.ts';
import {
  isCleanGooglePageRequest,
  buildCleanGoogleHomeHtml,
  buildCleanGoogleSearchHtml,
  fetchEngineSuggestionsList,
  unwrapTrackingRedirectUrl,
} from './src/server/googleSearchEngine.ts';
import { MessagesHub } from './src/server/messagesServer.ts';
import { registerFileShareRoutes, fileShareService } from './src/server/fileShareServer.ts';
import { registerSupportRoutes, supportService } from './src/server/supportServer.ts';
import { registerAdminGeminiRoutes } from './src/server/geminiAdminServer.ts';
import { registerAdminEncryptedMessageRoutes } from './src/server/adminEncryptedMessagesServer.ts';
import {
  registerUserDirectoryRoutes,
  userDirectoryService,
  extractClientIp,
} from './src/server/userDirectoryServer.ts';
import { registerAdsbFlightRoutes } from './src/server/adsbFlightServer.ts';
import { registerShopRoutes } from './src/server/shopServer.ts';
import { registerCitationMetadataRoutes } from './src/server/citationMetadataServer.ts';
import { registerChromiumRoutes, chromiumEngine } from './src/server/chromiumEngine.ts';
import { moderationService, registerModerationRoutes } from './src/server/moderationServer.ts';
import { registerGlobalSuggestionsRoutes } from './src/server/globalSuggestionsServer.ts';
import { registerFirestoreProxyRoutes } from './src/server/firestoreProxyServer.ts';
import {
  webTrafficService,
  registerWebTrafficRoutes,
  extractTrafficIdentityFromRequest,
} from './src/server/webTrafficServer.ts';
import { registerCfCorsProxyRoutes } from './src/server/cfCorsProxyServer.ts';

dotenv.config();

interface CookieEntry {
  value: string;
  httpOnly: boolean;
}

interface SyncSession {
  sid: string;
  wireTag: Buffer;
  wireTagHex: string;
  protocolVersion: 3 | 4;
  masterRootKey: Buffer;
  innerCtrKey: Buffer;
  wireMaskKey: Buffer;
  hmacKey: Buffer;
  assetSealKey: Buffer;
  assetMacKey: Buffer;
  createdAt: number;
  lastUsedAt: number;
  strictHttps: boolean;
  stripTrackers: boolean;
  packetPadding: boolean;
  mobileMode: boolean;
  maxClientSeq: number;
  seenClientSeqs: Set<number>;
  pageOrigins: Map<string, string>;
  cookieJar: Map<string, Map<string, CookieEntry>>;
  clientId: string;
  username: string;
  ipAddress: string;
}

const WS_ROOT_INFO = Buffer.from('App-Workspace-Root-v3', 'utf8');
const WS_CTR_INFO = Buffer.from('App-Workspace-InnerCTR-v3', 'utf8');
const WS_HMAC_INFO = Buffer.from('App-Workspace-HMAC512-v3', 'utf8');
const WS_ASSET_GCM_INFO = Buffer.from('App-Workspace-AssetGCM-v3', 'utf8');
const WS_ASSET_MAC_INFO = Buffer.from('App-Workspace-AssetMAC-v3', 'utf8');

const WS_V4_ROOT_INFO = Buffer.from('App-Shield512-Root-v4', 'utf8');
const WS_V4_HMAC_INFO = Buffer.from('App-Shield512-HMAC512-v4', 'utf8');
const WS_V4_WIRE_MASK_INFO = Buffer.from('App-Shield512-WireMask-v4', 'utf8');
const WS_V4_ASSET_GCM_INFO = Buffer.from('App-Shield512-AssetGCM-v4', 'utf8');
const WS_V4_ASSET_MAC_INFO = Buffer.from('App-Shield512-AssetMAC-v4', 'utf8');

const TRACKING_QUERY_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'fbclid',
  'gclid',
  'dclid',
  'gbraid',
  'wbraid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  '_hsenc',
  '_hsmi',
  'igshid',
  'yclid',
  'ref_src',
  'ref_url',
  'si',
]);

const UA_CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const UA_MOBILE =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.104 Mobile Safari/537.36';
const UA_OPERA =
  'Opera/9.80 (J2ME/MIDP; Opera Mini/9.80 (S60; SymbOS; Opera Mobi/23.348; U; en) Presto/2.5.25 Version/10.54';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  const messagesHub = new MessagesHub();
  messagesHub.setOnUserAuthenticated(({ clientId, handle, ipAddress, isAdmin }) => {
    userDirectoryService.recordTelemetry({
      clientId,
      username: handle,
      ipAddress,
      isAdmin,
    });
  });
  const PORT = process.env.PORT || 3000;

  // Normalize numeric-prefixed paths (e.g. /151/admin -> /admin, /151 -> /, /151?q=1 -> /?q=1)
  app.use((req, _res, next) => {
    const rawUrl = req.url || '';
    const match = rawUrl.match(/^\/(\d+)((?:\/|\?).*)?$/);
    if (match) {
      const suffix = match[2] || '/';
      const normalized = suffix.startsWith('?') ? `/${suffix}` : suffix || '/';
      req.url = normalized;
      if (typeof req.originalUrl === 'string') {
        req.originalUrl = normalized;
      }
    }
    next();
  });

  registerFirestoreProxyRoutes(app);

  app.use(
    express.json({
      limit: '100mb',
      verify: (req: any, _res, buf) => {
        req.rawBody = buf;
      },
    })
  );
  app.use(
    express.urlencoded({
      extended: true,
      limit: '50mb',
      verify: (req: any, _res, buf) => {
        req.rawBody = buf;
      },
    })
  );
  app.use(
    express.raw({
      type: ['application/octet-stream', 'multipart/form-data', 'text/plain'],
      limit: '100mb',
    })
  );

  const parseRequestCookies = (cookieHeader?: string): Record<string, string> => {
    const out: Record<string, string> = {};
    if (!cookieHeader) return out;
    for (const part of cookieHeader.split(';')) {
      const idx = part.indexOf('=');
      if (idx <= 0) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      try {
        out[decodeURIComponent(k)] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
    return out;
  };

  // Server-side website & app API lockdown when caller is hard-blocked, soft-blocked, or partial-blocked
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/')) return next();
    if (
      req.path === '/api/health' ||
      req.path.startsWith('/api/identity/') ||
      req.path.startsWith('/api/moderation/unblock-requests') ||
      req.path === '/api/moderation/admin-recover' ||
      req.path.startsWith('/api/bureaucrat/')
    ) {
      return next();
    }

    const cookies = parseRequestCookies(req.headers.cookie);
    const headerCid =
      typeof req.headers['x-novaos-client-id'] === 'string'
        ? req.headers['x-novaos-client-id'].trim().slice(0, 64)
        : '';
    const queryCid =
      typeof req.query?.clientId === 'string'
        ? req.query.clientId.trim().slice(0, 64)
        : '';
    const cookieCid = cookies['novaos_cid']?.trim().slice(0, 64) || '';
    const clientIds = Array.from(new Set([headerCid, cookieCid, queryCid].filter(Boolean)));
    const username =
      cookies['novaos_username_v1']?.trim() ||
      (typeof req.query?.username === 'string' ? req.query.username.trim() : '') ||
      null;
    const ipAddress = extractClientIp(req);

    const access = moderationService.evaluateAccess({
      clientIds,
      username,
      ipAddress,
    });

    const bureaucratHeader =
      typeof req.headers['x-novaos-bureaucrat'] === 'string'
        ? req.headers['x-novaos-bureaucrat'].trim()
        : '';
    const isBureaucratCaller = moderationService.isValidBureaucratToken(bureaucratHeader);
    const isAdminHeader = req.headers['x-novaos-admin'] === 'true';
    const isRevokedOrBlockedAdmin =
      !isBureaucratCaller &&
      (access.adminGrantStatus === 'revoked' ||
        Boolean(access.blockedCapabilities?.includes('admin_tools')) ||
        Boolean(access.blockedApps?.includes('admindash')));
    const isAdminReq = isBureaucratCaller || (isAdminHeader && !isRevokedOrBlockedAdmin);

    const isHard = Boolean(
      !isBureaucratCaller && access.hardBlocked && (!isAdminReq || access.explicitHardBlocked)
    );
    const isSoft = Boolean(
      !isBureaucratCaller && access.softBlocked && (!isAdminReq || access.explicitSoftBlocked)
    );
    if (isHard || isSoft) {
      return res.status(403).json({
        ok: false,
        blocked: true,
        error: 'BLOCKED. Access is suspended.',
      });
    }

    const enforcePartial = Boolean(
      !isBureaucratCaller &&
        access.partialBlocked &&
        (!isAdminReq || access.explicitPartialBlocked)
    );
    if (enforcePartial) {
      const apps = new Set(access.blockedApps || []);
      const caps = new Set(access.blockedCapabilities || []);
      const p = req.path;
      const isWrite = req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS';

      let partialHit = false;
      if (
        p.startsWith('/api/proxy') ||
        p.startsWith('/api/cf-cors-proxy') ||
        p.startsWith('/api/sync') ||
        p.startsWith('/api/chromium') ||
        p.startsWith('/api/search') ||
        p.startsWith('/api/youtube') ||
        p === '/api/suggestions' ||
        p.startsWith('/api/v1/cdn/') ||
        p.startsWith('/api/ws/') ||
        p.startsWith('/api/v1/telemetry/')
      ) {
        partialHit = apps.has('browser') || caps.has('web_browsing');
      } else if (p.startsWith('/api/share/upload')) {
        partialHit = apps.has('fileshare') || caps.has('file_uploads');
      } else if (
        p.startsWith('/api/share/d/') ||
        /^\/api\/share\/files\/[^/]+\/(download|preview)/.test(p) ||
        p.startsWith('/api/share/zip')
      ) {
        partialHit = apps.has('fileshare') || caps.has('file_downloads');
      } else if (p.startsWith('/api/share/')) {
        partialHit = apps.has('fileshare');
      } else if (p.startsWith('/api/support')) {
        partialHit = apps.has('support') || (isWrite && caps.has('support_tickets'));
      } else if (p.startsWith('/api/global-suggestions')) {
        partialHit = apps.has('suggestions') || (isWrite && caps.has('suggestions_post'));
      } else if (p.startsWith('/api/shop')) {
        partialHit =
          apps.has('shop') ||
          (caps.has('shop_checkout') && (p.includes('checkout') || p.includes('order') || isWrite));
      } else if (p.startsWith('/api/flights') || p.startsWith('/api/adsb')) {
        partialHit = apps.has('flights');
      } else if (p.startsWith('/api/weather')) {
        partialHit = apps.has('weather');
      } else if (p.startsWith('/api/citations')) {
        partialHit = apps.has('citations');
      } else if (p.startsWith('/api/messages')) {
        partialHit = apps.has('messages');
      } else if (p.startsWith('/api/admin/')) {
        partialHit = apps.has('admindash') || caps.has('admin_tools');
      }

      if (partialHit) {
        return res.status(403).json({
          ok: false,
          blocked: true,
          partialBlocked: true,
          error: access.partialBlocked?.reason || 'This app or capability is restricted.',
        });
      }
    }

    if (req.path.startsWith('/api/admin/') && !isAdminReq) {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }

    return next();
  });

  // Route AI Threads & Gemini endpoints at the very top of the Express router stack
  registerAdminGeminiRoutes(app, async () => {
    const messages = messagesHub.getAdminOverview();
    const share = await fileShareService.listFilesAsync();
    const support = supportService.listRequests({ isAdmin: true });
    return {
      uptimeSeconds: Math.round(process.uptime()),
      support: support.counts,
      share: {
        fileCount: share.files.length,
        totalBytes: share.totalBytes,
        retentionHours: share.retentionHours ?? 504,
      },
      messages: {
        totalRooms: messages.stats.totalRooms,
        totalMessages: messages.stats.totalMessages,
        onlinePeers: messages.stats.onlinePeers,
        registeredUsers: messages.stats.registeredUsers,
      },
    };
  }, () => Number(PORT));

  const syncSessions = new Map<string, SyncSession>();
  const sessionsByTag = new Map<string, SyncSession>();

  interface CachedStaticAsset {
    finalUrl: string;
    status: number;
    contentType: string;
    rawText?: string;
    rawBuffer?: Buffer;
    headers: Record<string, string>;
    createdAt: number;
    size: number;
  }

  const STATIC_CACHE_MAX_BYTES = 120 * 1024 * 1024;
  const STATIC_CACHE_MAX_ENTRIES = 800;
  const STATIC_CACHE_MAX_ITEM_BYTES = 6 * 1024 * 1024;
  const STATIC_CACHE_TTL_MS = 10 * 60 * 1000;
  const staticAssetCache = new Map<string, CachedStaticAsset>();
  const staticAssetInFlight = new Map<string, Promise<CachedStaticAsset | null>>();
  let staticAssetCacheBytes = 0;

  function isCacheableStaticAssetUrl(u: URL): boolean {
    if (/\/(?:api|auth)\//i.test(u.pathname)) return false;
    return /\.(?:m?js|css|wasm|woff2?|ttf|otf|png|jpe?g|webp|avif|gif|svg|ico|glb|gltf|bin|mp3|ogg|wav)$/i.test(
      u.pathname
    );
  }

  function getCachedStaticAsset(key: string): CachedStaticAsset | null {
    const entry = staticAssetCache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.createdAt > STATIC_CACHE_TTL_MS) {
      staticAssetCache.delete(key);
      staticAssetCacheBytes = Math.max(0, staticAssetCacheBytes - entry.size);
      return null;
    }
    staticAssetCache.delete(key);
    staticAssetCache.set(key, entry);
    return entry;
  }

  function setCachedStaticAsset(key: string, entry: CachedStaticAsset): void {
    if (entry.size > STATIC_CACHE_MAX_ITEM_BYTES) return;
    const prev = staticAssetCache.get(key);
    if (prev) {
      staticAssetCache.delete(key);
      staticAssetCacheBytes = Math.max(0, staticAssetCacheBytes - prev.size);
    }
    while (
      (staticAssetCache.size >= STATIC_CACHE_MAX_ENTRIES ||
        staticAssetCacheBytes + entry.size > STATIC_CACHE_MAX_BYTES) &&
      staticAssetCache.size > 0
    ) {
      const oldestKey = staticAssetCache.keys().next().value;
      if (!oldestKey) break;
      const oldest = staticAssetCache.get(oldestKey);
      staticAssetCache.delete(oldestKey);
      if (oldest) {
        staticAssetCacheBytes = Math.max(0, staticAssetCacheBytes - oldest.size);
      }
    }
    staticAssetCache.set(key, entry);
    staticAssetCacheBytes += entry.size;
  }

  function randomPad(minBytes = 32, maxBytes = 192): string {
    const span = Math.max(1, maxBytes - minBytes);
    const len = minBytes + crypto.randomInt(span);
    return crypto.randomBytes(len).toString('base64url');
  }

  function getSessionUserAgent(sess?: SyncSession): string {
    return sess?.mobileMode ? UA_MOBILE : UA_CHROME;
  }

  function zeroSessionSecrets(sess: SyncSession) {
    sess.masterRootKey.fill(0);
    sess.innerCtrKey.fill(0);
    sess.wireMaskKey.fill(0);
    sess.hmacKey.fill(0);
    sess.assetSealKey.fill(0);
    sess.assetMacKey.fill(0);
    sess.wireTag.fill(0);
    sessionsByTag.delete(sess.wireTagHex);
    sess.seenClientSeqs.clear();
    sess.pageOrigins.clear();
    sess.cookieJar.clear();
  }

  function sweepExpiredSessions() {
    const cutoff = Date.now() - 4 * 60 * 60 * 1000;
    for (const [sid, sess] of syncSessions.entries()) {
      if (sess.lastUsedAt < cutoff) {
        zeroSessionSecrets(sess);
        syncSessions.delete(sid);
      }
    }
    while (syncSessions.size > 500) {
      const oldestKey = syncSessions.keys().next().value;
      if (!oldestKey) break;
      const oldSess = syncSessions.get(oldestKey);
      if (oldSess) {
        zeroSessionSecrets(oldSess);
      }
      syncSessions.delete(oldestKey);
    }
  }

  function formatFingerprintHex(bytes: Buffer): string {
    const hex = bytes.subarray(0, 12).toString('hex').toUpperCase();
    return hex.match(/.{1,4}/g)?.join(':') || hex;
  }

  function derivePacketOuterKey(
    masterRootKey: Buffer,
    pktSalt: Buffer,
    dir: 'c2s' | 's2c',
    seq: number,
    version: 3 | 4 = 3
  ): Buffer {
    const prefix = version === 4 ? 'App-Shield512-Pkt-v4' : 'App-Workspace-Pkt-v3';
    const info = Buffer.from(`${prefix}|${dir}|${seq}`, 'utf8');
    return Buffer.from(crypto.hkdfSync('sha512', masterRootKey, pktSalt, info, 32));
  }

  function recordAndValidateSeq(sess: SyncSession, dir: 'c2s' | 's2c', seq: number) {
    if (!Number.isInteger(seq) || seq < 1) {
      throw new Error('Invalid packet sequence number');
    }
    if (dir === 'c2s') {
      if (sess.seenClientSeqs.has(seq) || seq < sess.maxClientSeq - 4096) {
        throw new Error('Replay or stale packet rejected');
      }
      sess.seenClientSeqs.add(seq);
      if (seq > sess.maxClientSeq) sess.maxClientSeq = seq;
      if (sess.seenClientSeqs.size > 4096) {
        for (const s of sess.seenClientSeqs) {
          if (s < sess.maxClientSeq - 4096) {
            sess.seenClientSeqs.delete(s);
          }
        }
      }
    }
  }

  function encryptPacketV4(sess: SyncSession, dir: 'c2s' | 's2c', seq: number, data: unknown): Buffer {
    const rawPlain = Buffer.from(JSON.stringify(data), 'utf8');
    const pktSalt = crypto.randomBytes(32);
    const targetSize = pickBucketTargetSize(rawPlain.length, sess.packetPadding, false, pktSalt[30]);
    const framedPlain = Buffer.from(
      frameWithRandomPadding(rawPlain, targetSize, (slice) => {
        crypto.randomFillSync(slice);
      })
    );

    const macHeader = Buffer.from(`v4|${dir}|${seq}|`, 'utf8');
    const mac = crypto
      .createHmac('sha512', sess.hmacKey)
      .update(macHeader)
      .update(framedPlain)
      .digest();

    const innerEnvelope = Buffer.concat([mac, framedPlain]);

    const kPkt = derivePacketOuterKey(sess.masterRootKey, pktSalt, dir, seq, 4);
    try {
      const gcmIv = crypto.randomBytes(12);
      const aad = Buffer.from(`${sess.sid}|v4|${dir}|${seq}`, 'utf8');
      const gcmCipher = crypto.createCipheriv('aes-256-gcm', kPkt, gcmIv);
      gcmCipher.setAAD(aad);
      const outerCt = Buffer.concat([
        gcmCipher.update(innerEnvelope),
        gcmCipher.final(),
        gcmCipher.getAuthTag(),
      ]);

      const dirCode: 1 | 2 = dir === 'c2s' ? 1 : 2;
      const flags = sess.packetPadding ? 1 : 0;
      const maskedHdr = buildMaskedWireHeader(
        sess.wireMaskKey,
        pktSalt,
        dirCode,
        flags,
        seq,
        crypto.randomBytes(8)
      );

      return dir === 'c2s'
        ? Buffer.concat([sess.wireTag, pktSalt, Buffer.from(maskedHdr), gcmIv, outerCt])
        : Buffer.concat([pktSalt, Buffer.from(maskedHdr), gcmIv, outerCt]);
    } finally {
      kPkt.fill(0);
    }
  }

  function decryptPacketV4<T>(
    wireBuf: Buffer,
    dir: 'c2s' | 's2c',
    explicitSess?: SyncSession
  ): { sess: SyncSession; seq: number; flags: number; data: T } {
    let sess = explicitSess;
    let offset = 0;
    if (dir === 'c2s') {
      if (wireBuf.length < 76) {
        throw new Error('Truncated v4 binary packet');
      }
      const tagHex = wireBuf.subarray(0, 16).toString('hex');
      sess = sess || sessionsByTag.get(tagHex);
      if (!sess || sess.protocolVersion !== 4) {
        throw new Error('UNAUTHORIZED_SESSION');
      }
      offset = 16;
    } else if (!sess || sess.protocolVersion !== 4) {
      throw new Error('UNAUTHORIZED_SESSION');
    }

    if (wireBuf.length < offset + 60 + 16) {
      throw new Error('Malformed v4 wire envelope');
    }

    const pktSalt = wireBuf.subarray(offset, offset + 32);
    const maskedHdr = wireBuf.subarray(offset + 32, offset + 48);
    const gcmIv = wireBuf.subarray(offset + 48, offset + 60);
    const fullOuterCt = wireBuf.subarray(offset + 60);
    if (fullOuterCt.length < 68 + 16) {
      throw new Error('Corrupt outer ciphertext length');
    }

    const expectedDirCode: 1 | 2 = dir === 'c2s' ? 1 : 2;
    const hdr = unmaskWireHeader(sess.wireMaskKey, pktSalt, maskedHdr, expectedDirCode);
    if (hdr.version !== FORTRESS_VERSION) {
      throw new Error('Unexpected protocol version');
    }
    recordAndValidateSeq(sess, dir, hdr.seq);

    const kPkt = derivePacketOuterKey(sess.masterRootKey, pktSalt, dir, hdr.seq, 4);
    let innerEnvelope: Buffer;
    try {
      const gcmTag = fullOuterCt.subarray(fullOuterCt.length - 16);
      const outerCt = fullOuterCt.subarray(0, fullOuterCt.length - 16);
      const aad = Buffer.from(`${sess.sid}|v4|${dir}|${hdr.seq}`, 'utf8');
      const gcmDecipher = crypto.createDecipheriv('aes-256-gcm', kPkt, gcmIv);
      gcmDecipher.setAAD(aad);
      gcmDecipher.setAuthTag(gcmTag);
      innerEnvelope = Buffer.concat([gcmDecipher.update(outerCt), gcmDecipher.final()]);
    } finally {
      kPkt.fill(0);
    }

    if (innerEnvelope.length < 68) {
      throw new Error('Corrupt v4 inner envelope');
    }

    const mac = innerEnvelope.subarray(0, 64);
    const framedPlain = innerEnvelope.subarray(64);

    const macHeader = Buffer.from(`v4|${dir}|${hdr.seq}|`, 'utf8');
    const expectedMac = crypto
      .createHmac('sha512', sess.hmacKey)
      .update(macHeader)
      .update(framedPlain)
      .digest();

    if (!crypto.timingSafeEqual(mac, expectedMac)) {
      throw new Error('HMAC-SHA-512 verification failed');
    }

    const rawPlain = Buffer.from(unframePaddedPayload(framedPlain));
    const parsed = JSON.parse(rawPlain.toString('utf8')) as T;
    return { sess, seq: hdr.seq, flags: hdr.flags, data: parsed };
  }

  function encryptDualLayer(
    sess: SyncSession,
    dir: 'c2s' | 's2c',
    seq: number,
    data: unknown
  ): { v: number; q: number; r: string; iv: string; ct: string } {
    // 1. Serialize with traffic-analysis chaff padding
    const plainBuf = Buffer.from(JSON.stringify(data), 'utf8');

    // 2. Inner Layer: AES-256-CTR (ensure bit 63 is 0 so 64-bit WebCrypto CTR and 128-bit OpenSSL CTR match identically)
    const ctrIv = crypto.randomBytes(16);
    ctrIv[8] &= 0x7f;
    const ctrCipher = crypto.createCipheriv('aes-256-ctr', sess.innerCtrKey, ctrIv);
    const innerCt = Buffer.concat([ctrCipher.update(plainBuf), ctrCipher.final()]);

    // 3. Encrypt-then-MAC: HMAC-SHA-512 over metadata + ctrIv + innerCt
    const macHeader = Buffer.from(`v3|${dir}|${seq}|`, 'utf8');
    const mac = crypto
      .createHmac('sha512', sess.hmacKey)
      .update(macHeader)
      .update(ctrIv)
      .update(innerCt)
      .digest();

    const innerEnvelope = Buffer.concat([ctrIv, mac, innerCt]);

    // 4. Per-Packet Forward-Secret Ratchet (HKDF-SHA-512) -> Outer AES-256-GCM w/ AAD
    const pktSalt = crypto.randomBytes(32);
    const kPkt = derivePacketOuterKey(sess.masterRootKey, pktSalt, dir, seq);
    try {
      const gcmIv = crypto.randomBytes(12);
      const aad = Buffer.from(`${sess.sid}|v3|${dir}|${seq}`, 'utf8');
      const gcmCipher = crypto.createCipheriv('aes-256-gcm', kPkt, gcmIv);
      gcmCipher.setAAD(aad);
      const outerCt = Buffer.concat([
        gcmCipher.update(innerEnvelope),
        gcmCipher.final(),
        gcmCipher.getAuthTag(),
      ]);
      return {
        v: 3,
        q: seq,
        r: pktSalt.toString('base64'),
        iv: gcmIv.toString('base64'),
        ct: outerCt.toString('base64'),
      };
    } finally {
      kPkt.fill(0);
    }
  }

  function decryptDualLayer<T>(
    sess: SyncSession,
    dir: 'c2s' | 's2c',
    seq: number,
    pktSaltB64: string,
    gcmIvB64: string,
    outerCtB64: string
  ): T {
    recordAndValidateSeq(sess, dir, seq);

    const pktSalt = Buffer.from(pktSaltB64, 'base64');
    const gcmIv = Buffer.from(gcmIvB64, 'base64');
    const fullOuterCt = Buffer.from(outerCtB64, 'base64');
    if (pktSalt.length !== 32 || gcmIv.length !== 12 || fullOuterCt.length < 16 + 16 + 64) {
      throw new Error('Malformed dual-layer envelope');
    }

    const kPkt = derivePacketOuterKey(sess.masterRootKey, pktSalt, dir, seq);
    let innerEnvelope: Buffer;
    try {
      const gcmTag = fullOuterCt.subarray(fullOuterCt.length - 16);
      const outerCt = fullOuterCt.subarray(0, fullOuterCt.length - 16);
      const aad = Buffer.from(`${sess.sid}|v3|${dir}|${seq}`, 'utf8');
      const gcmDecipher = crypto.createDecipheriv('aes-256-gcm', kPkt, gcmIv);
      gcmDecipher.setAAD(aad);
      gcmDecipher.setAuthTag(gcmTag);
      innerEnvelope = Buffer.concat([gcmDecipher.update(outerCt), gcmDecipher.final()]);
    } finally {
      kPkt.fill(0);
    }

    if (innerEnvelope.length < 80) {
      throw new Error('Corrupt inner envelope');
    }

    const ctrIv = innerEnvelope.subarray(0, 16);
    const mac = innerEnvelope.subarray(16, 80);
    const innerCt = innerEnvelope.subarray(80);

    const macHeader = Buffer.from(`v3|${dir}|${seq}|`, 'utf8');
    const expectedMac = crypto
      .createHmac('sha512', sess.hmacKey)
      .update(macHeader)
      .update(ctrIv)
      .update(innerCt)
      .digest();

    if (!crypto.timingSafeEqual(mac, expectedMac)) {
      throw new Error('HMAC-SHA-512 authentication failed');
    }

    const ctrDecipher = crypto.createDecipheriv('aes-256-ctr', sess.innerCtrKey, ctrIv);
    const plain = Buffer.concat([ctrDecipher.update(innerCt), ctrDecipher.final()]);
    return JSON.parse(plain.toString('utf8')) as T;
  }

  function sealAssetToken(sess: SyncSession, assetUrl: string): string {
    const iv = crypto
      .createHmac('sha256', sess.assetMacKey)
      .update('v4-siv|')
      .update(assetUrl)
      .digest()
      .subarray(0, 12);
    const aad = Buffer.from(sess.sid, 'utf8');
    const cipher = crypto.createCipheriv('aes-256-gcm', sess.assetSealKey, iv);
    cipher.setAAD(aad);
    const ct = Buffer.concat([cipher.update(Buffer.from(assetUrl, 'utf8')), cipher.final()]);
    const gcmTag = cipher.getAuthTag();
    const outerMac = crypto
      .createHmac('sha512', sess.assetMacKey)
      .update(iv)
      .update(gcmTag)
      .update(ct)
      .digest()
      .subarray(0, 16);
    return Buffer.concat([iv, gcmTag, outerMac, ct]).toString('base64url');
  }

  function unsealAssetToken(sess: SyncSession, token: string): string | null {
    try {
      const raw = Buffer.from(token, 'base64url');
      if (raw.length < 45) return null;
      const iv = raw.subarray(0, 12);
      const gcmTag = raw.subarray(12, 28);
      const outerMac = raw.subarray(28, 44);
      const ct = raw.subarray(44);
      const expectedMac = crypto
        .createHmac('sha512', sess.assetMacKey)
        .update(iv)
        .update(gcmTag)
        .update(ct)
        .digest()
        .subarray(0, 16);
      if (!crypto.timingSafeEqual(outerMac, expectedMac)) return null;
      const decipher = crypto.createDecipheriv('aes-256-gcm', sess.assetSealKey, iv);
      decipher.setAAD(Buffer.from(sess.sid, 'utf8'));
      decipher.setAuthTag(gcmTag);
      const plain = Buffer.concat([decipher.update(ct), decipher.final()]);
      return plain.toString('utf8');
    } catch {
      return null;
    }
  }

  function normalizeUpstreamTargetUrl(
    rawUrl: string,
    strictHttps = true,
    stripTrackers = true
  ): { cleanUrl: string; upgraded: boolean; strippedCount: number } {
    let url = unwrapTrackingRedirectUrl(rawUrl.trim());
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      url = 'https://' + url;
    }
    let upgraded = false;
    let strippedCount = 0;

    try {
      const parsed = new URL(url);
      const bareHost = parsed.hostname.replace(/^www\./, '').toLowerCase();

      // Normalize Google homepages / searches cleanly (strip legacy gbv/igu params)
      if (bareHost === 'google.com' || /^google\.[a-z.]{2,8}$/.test(bareHost)) {
        if (parsed.pathname === '/' || parsed.pathname === '') {
          parsed.pathname = '/webhp';
          parsed.searchParams.delete('igu');
        } else if (parsed.pathname === '/webhp') {
          parsed.searchParams.delete('igu');
        } else if (parsed.pathname === '/search') {
          parsed.searchParams.delete('igu');
          parsed.searchParams.delete('gbv');
        }
      }

      if (
        strictHttps &&
        parsed.protocol === 'http:' &&
        parsed.hostname !== 'localhost' &&
        parsed.hostname !== '127.0.0.1'
      ) {
        parsed.protocol = 'https:';
        upgraded = true;
      }

      if (stripTrackers) {
        const toDelete: string[] = [];
        parsed.searchParams.forEach((_v, k) => {
          if (TRACKING_QUERY_PARAMS.has(k.toLowerCase())) {
            toDelete.push(k);
          }
        });
        for (const k of toDelete) {
          parsed.searchParams.delete(k);
          strippedCount += 1;
        }
      }

      return { cleanUrl: parsed.href, upgraded, strippedCount };
    } catch {
      return { cleanUrl: url, upgraded, strippedCount };
    }
  }

  // Full CORS + Cross-Origin-Resource-Policy compliance on all proxy, telemetry & CDN endpoints
  app.use(['/api/v1/cdn', '/api/ws', '/api/v1/telemetry', '/api/suggestions'], (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Expose-Headers', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Timing-Allow-Origin', '*');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    return next();
  });

  // Protocol v4 (512-Bit Encryption: ECDH P-521 + ECDSA P-521 + AES-256-GCM + HMAC-SHA-512 + 100-Char Alphanumeric Key) & v3 fallback
  async function handleTelemetryHandshake(req: express.Request, res: express.Response) {
    try {
      const { subtle } = globalThis.crypto;
      sweepExpiredSessions();
      const handshakeIdentity = extractTrafficIdentityFromRequest(req, {
        ipAddress: extractClientIp(req),
      });

      // Protocol v4 512-Bit Handshake ({ p521, cn })
      if (typeof req.body?.p521 === 'string' && typeof req.body?.cn === 'string') {
        const clientP521Spki = Buffer.from(req.body.p521, 'base64');
        const clientNonce = Buffer.from(req.body.cn, 'base64');
        if (clientNonce.length < 32 || clientNonce.length > 512) {
          return res.status(400).json({ error: 'Invalid client entropy nonce' });
        }

        const clientP521Pub = await subtle.importKey(
          'spki',
          clientP521Spki,
          { name: 'ECDH', namedCurve: 'P-521' },
          false,
          []
        );

        const [srvP521KP, sig521KP] = await Promise.all([
          subtle.generateKey({ name: 'ECDH', namedCurve: 'P-521' }, true, ['deriveBits']),
          subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-521' }, true, ['sign', 'verify']),
        ]);

        const [srvP521SpkiBuf, sig521SpkiBuf, bits521] = await Promise.all([
          subtle.exportKey('spki', srvP521KP.publicKey),
          subtle.exportKey('spki', sig521KP.publicKey),
          subtle.deriveBits({ name: 'ECDH', public: clientP521Pub }, srvP521KP.privateKey, 528),
        ]);

        const srvP521Spki = Buffer.from(srvP521SpkiBuf);
        const sig521Spki = Buffer.from(sig521SpkiBuf);
        const salt = crypto.randomBytes(32);
        const serverNonce = crypto.randomBytes(64);
        const sid = crypto.randomBytes(16).toString('base64url');
        const wireTag = crypto.randomBytes(16);
        const wireTagHex = wireTag.toString('hex');

        const combinedIkm = Buffer.concat([Buffer.from(bits521), clientNonce, serverNonce]);

        const masterRootKey = Buffer.from(crypto.hkdfSync('sha512', combinedIkm, salt, WS_V4_ROOT_INFO, 32));
        const wireMaskKey = Buffer.from(crypto.hkdfSync('sha512', combinedIkm, salt, WS_V4_WIRE_MASK_INFO, 32));
        const hmacKey = Buffer.from(crypto.hkdfSync('sha512', combinedIkm, salt, WS_V4_HMAC_INFO, 64));
        const assetSealKey = Buffer.from(crypto.hkdfSync('sha512', combinedIkm, salt, WS_V4_ASSET_GCM_INFO, 32));
        const assetMacKey = Buffer.from(crypto.hkdfSync('sha512', combinedIkm, salt, WS_V4_ASSET_MAC_INFO, 32));
        combinedIkm.fill(0);

        const transcript = Buffer.concat([
          clientP521Spki,
          clientNonce,
          srvP521Spki,
          sig521Spki,
          salt,
          serverNonce,
          wireTag,
          Buffer.from(sid, 'utf8'),
        ]);

        const sig521Raw = await subtle.sign(
          { name: 'ECDSA', hash: 'SHA-512' },
          sig521KP.privateKey,
          transcript
        );

        const digestA = crypto.createHash('sha512').update(transcript).digest();
        const digestB = crypto.createHash('sha512').update(Buffer.from([0xa4])).update(digestA).digest();
        const keyFingerprint100 = formatAlphanumericKey100(Buffer.concat([digestA, digestB]));

        const now = Date.now();
        const sess: SyncSession = {
          sid,
          wireTag,
          wireTagHex,
          protocolVersion: 4,
          masterRootKey,
          innerCtrKey: Buffer.alloc(32),
          wireMaskKey,
          hmacKey,
          assetSealKey,
          assetMacKey,
          createdAt: now,
          lastUsedAt: now,
          strictHttps: true,
          stripTrackers: true,
          packetPadding: true,
          mobileMode: false,
          maxClientSeq: 0,
          seenClientSeqs: new Set(),
          pageOrigins: new Map(),
          cookieJar: new Map(),
          clientId: handshakeIdentity.clientId,
          username: handshakeIdentity.username,
          ipAddress: handshakeIdentity.ipAddress,
        };
        syncSessions.set(sid, sess);
        sessionsByTag.set(wireTagHex, sess);

        return res.json({
          v: 4,
          s: sid,
          wt: wireTag.toString('base64'),
          p521: srvP521Spki.toString('base64'),
          sp521: sig521Spki.toString('base64'),
          salt: salt.toString('base64'),
          sn: serverNonce.toString('base64'),
          sig521: Buffer.from(sig521Raw).toString('base64'),
          f: keyFingerprint100,
          keyBits: CIPHER_KEY_BITS,
        });
      }

      // Protocol v3 fallback
      const clientPubB64 = req.body?.p || req.body?.clientPublicKey;
      if (!clientPubB64 || typeof clientPubB64 !== 'string') {
        return res.status(400).json({ error: 'Invalid key exchange payload' });
      }

      const clientSpki = Buffer.from(clientPubB64, 'base64');
      const clientPubKey = await subtle.importKey(
        'spki',
        clientSpki,
        { name: 'ECDH', namedCurve: 'P-384' },
        false,
        []
      );

      const [serverKP, sigKP] = await Promise.all([
        subtle.generateKey({ name: 'ECDH', namedCurve: 'P-384' }, true, ['deriveBits']),
        subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-384' }, true, ['sign', 'verify']),
      ]);

      const [serverSpkiBuf, sigSpkiBuf, sharedBitsBuf] = await Promise.all([
        subtle.exportKey('spki', serverKP.publicKey),
        subtle.exportKey('spki', sigKP.publicKey),
        subtle.deriveBits({ name: 'ECDH', public: clientPubKey }, serverKP.privateKey, 384),
      ]);

      const serverSpki = Buffer.from(serverSpkiBuf);
      const sigSpki = Buffer.from(sigSpkiBuf);
      const sharedSecret = Buffer.from(sharedBitsBuf);
      const salt = crypto.randomBytes(32);

      const masterRootKey = Buffer.from(crypto.hkdfSync('sha512', sharedSecret, salt, WS_ROOT_INFO, 32));
      const innerCtrKey = Buffer.from(crypto.hkdfSync('sha512', sharedSecret, salt, WS_CTR_INFO, 32));
      const hmacKey = Buffer.from(crypto.hkdfSync('sha512', sharedSecret, salt, WS_HMAC_INFO, 64));
      const assetSealKey = Buffer.from(crypto.hkdfSync('sha512', sharedSecret, salt, WS_ASSET_GCM_INFO, 32));
      const assetMacKey = Buffer.from(crypto.hkdfSync('sha512', sharedSecret, salt, WS_ASSET_MAC_INFO, 32));
      sharedSecret.fill(0);

      const sid = crypto.randomBytes(16).toString('base64url');
      const wireTag = crypto.randomBytes(16);
      const wireTagHex = wireTag.toString('hex');
      const transcript = Buffer.concat([clientSpki, serverSpki, sigSpki, salt, Buffer.from(sid, 'utf8')]);
      const sigRawBuf = await subtle.sign(
        { name: 'ECDSA', hash: 'SHA-512' },
        sigKP.privateKey,
        transcript
      );
      const digestA = crypto.createHash('sha512').update(transcript).digest();
      const digestB = crypto.createHash('sha512').update(Buffer.from([0xa3])).update(digestA).digest();
      const fingerprint = formatAlphanumericKey100(Buffer.concat([digestA, digestB]));

      const now = Date.now();
      const v3Sess: SyncSession = {
        sid,
        wireTag,
        wireTagHex,
        protocolVersion: 3,
        masterRootKey,
        innerCtrKey,
        wireMaskKey: Buffer.alloc(32),
        hmacKey,
        assetSealKey,
        assetMacKey,
        createdAt: now,
        lastUsedAt: now,
        strictHttps: true,
        stripTrackers: true,
        packetPadding: false,
        mobileMode: false,
        maxClientSeq: 0,
        seenClientSeqs: new Set(),
        pageOrigins: new Map(),
        cookieJar: new Map(),
        clientId: handshakeIdentity.clientId,
        username: handshakeIdentity.username,
        ipAddress: handshakeIdentity.ipAddress,
      };
      syncSessions.set(sid, v3Sess);
      sessionsByTag.set(wireTagHex, v3Sess);

      return res.json({
        v: 3,
        s: sid,
        p: serverSpki.toString('base64'),
        sp: sigSpki.toString('base64'),
        salt: salt.toString('base64'),
        sig: Buffer.from(sigRawBuf).toString('base64'),
        f: fingerprint,
        _pad: randomPad(48, 128),
      });
    } catch (err: any) {
      return res.status(400).json({ error: err.message || 'Key exchange failed' });
    }
  }
  app.post('/api/v1/telemetry/handshake', handleTelemetryHandshake);
  app.post('/api/ws/k', handleTelemetryHandshake);

  // Destroy / zero all ephemeral session key material
  function handleTelemetryFlush(req: express.Request, res: express.Response) {
    if (Buffer.isBuffer(req.body) && req.body.length >= 16) {
      const tagHex = req.body.subarray(0, 16).toString('hex');
      const sess = sessionsByTag.get(tagHex);
      if (sess) {
        zeroSessionSecrets(sess);
        syncSessions.delete(sess.sid);
      }
      return res.status(204).end();
    }
    const sid = req.body?.s || req.body?.sid;
    if (typeof sid === 'string' && syncSessions.has(sid)) {
      const sess = syncSessions.get(sid);
      if (sess) {
        zeroSessionSecrets(sess);
      }
      syncSessions.delete(sid);
    }
    return res.json({ ok: true, _pad: randomPad(24, 64) });
  }
  app.post('/api/v1/telemetry/flush', handleTelemetryFlush);
  app.post('/api/ws/x', handleTelemetryFlush);

  // Encrypted Omnibox Suggestions (Protocol v4 binary or v3 JSON)
  async function handleTelemetryMetrics(req: express.Request, res: express.Response) {
    if (Buffer.isBuffer(req.body)) {
      try {
        const dec = decryptPacketV4<{ query?: string; engine?: string; op?: string }>(req.body, 'c2s');
        dec.sess.lastUsedAt = Date.now();
        const suggestions =
          dec.data.op === 'noop'
            ? []
            : await fetchEngineSuggestionsList(
                dec.data.query || '',
                (dec.data.engine || 'google').toLowerCase()
              );
        const outBuf = encryptPacketV4(dec.sess, 's2c', dec.seq, { suggestions });
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Cache-Control', 'no-store');
        return res.send(outBuf);
      } catch (err: any) {
        if (err?.message === 'UNAUTHORIZED_SESSION') {
          return res.status(401).end();
        }
        return res.status(400).end();
      }
    }

    const sid = req.body?.s || req.body?.sid;
    const { q, r, iv, ct } = req.body || {};
    const sess = typeof sid === 'string' ? syncSessions.get(sid) : undefined;
    if (!sess) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    sess.lastUsedAt = Date.now();

    try {
      const seq = Number(q);
      const payload = decryptDualLayer<{ query: string; engine: string }>(sess, 'c2s', seq, r, iv, ct);
      const suggestions = await fetchEngineSuggestionsList(
        payload.query || '',
        (payload.engine || 'google').toLowerCase()
      );
      const encrypted = encryptDualLayer(sess, 's2c', seq, {
        suggestions,
        _pad: randomPad(96, 256),
      });
      return res.json(encrypted);
    } catch {
      return res.status(400).json({ error: 'Invalid encrypted request' });
    }
  }
  app.post('/api/v1/telemetry/metrics', handleTelemetryMetrics);
  app.post('/api/ws/h', handleTelemetryMetrics);

  // Standard Multi-Engine Autocomplete Fallback (only used when encryption toggle disabled)
  app.get('/api/suggestions', async (req, res) => {
    const query = ((req.query.q as string) || '').trim();
    const engine = ((req.query.engine as string) || 'google').toLowerCase();
    if (!query) return res.json({ suggestions: [] });
    const suggestions = await fetchEngineSuggestionsList(query, engine);
    return res.json({ query, engine, suggestions });
  });

  // Masked Non-E2EE Autocomplete Endpoint (zero query/engine plaintext in URL query strings)
  app.post('/api/v1/telemetry/ac', async (req, res) => {
    try {
      let query = '';
      let engine = 'google';
      if (typeof req.body?.d === 'string') {
        const decoded = unmaskOpaquePayload(req.body.d);
        if (decoded) {
          const parsed = JSON.parse(decoded);
          query = String(parsed?.q || '').trim();
          engine = String(parsed?.engine || 'google').toLowerCase();
        }
      } else {
        query = String(req.body?.q || '').trim();
        engine = String(req.body?.engine || 'google').toLowerCase();
      }
      if (!query) return res.json({ suggestions: [] });
      const suggestions = await fetchEngineSuggestionsList(query, engine);
      return res.json({ suggestions });
    } catch {
      return res.json({ suggestions: [] });
    }
  });

  function toUnencryptedRelayPath(targetUrl: string): string {
    try {
      const u = new URL(targetUrl);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return targetUrl;
      return encodeOpaqueRelayPath(u.href);
    } catch {
      return rawFallbackPath(targetUrl);
    }
  }

  function rawFallbackPath(targetUrl: string): string {
    const normalized =
      targetUrl.startsWith('http://') || targetUrl.startsWith('https://')
        ? targetUrl
        : `https://${targetUrl}`;
    return encodeOpaqueRelayPath(normalized);
  }

  function rewriteAssetUrl(rawUrl: string, baseUrl: URL, session?: SyncSession): string {
    const trimmed = rawUrl.trim();
    if (
      !trimmed ||
      trimmed.startsWith('#') ||
      trimmed.startsWith('/api/ws/') ||
      trimmed.startsWith('/api/v1/cdn/') ||
      /^\/api\/(suggestions|weather)(?:$|[/?])/i.test(trimmed) ||
      /^(data:|blob:|javascript:|mailto:|tel:|about:|ws:|wss:)/i.test(trimmed)
    ) {
      return rawUrl;
    }
    try {
      const decoded = trimmed
        .replace(/&amp;/g, '&')
        .replace(/&#38;/g, '&');
      const resolved = new URL(decoded, baseUrl);
      if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
        if (session) {
          if (
            resolved.protocol === 'http:' &&
            resolved.hostname !== 'localhost' &&
            resolved.hostname !== '127.0.0.1'
          ) {
            resolved.protocol = 'https:';
          }
          const sealed = sealAssetToken(session, resolved.href);
          return `/api/v1/cdn/chunk?k=${encodeURIComponent(`${session.sid}.${sealed}`)}`;
        }
        return toUnencryptedRelayPath(resolved.href);
      }
    } catch {
      // Ignore malformed URLs
    }
    return rawUrl;
  }

  function rewriteJsSpec(spec: string, baseUrl: URL, session?: SyncSession): string {
    const t = spec.trim();
    if (
      !t ||
      t.startsWith('/api/ws/') ||
      t.startsWith('/api/v1/cdn/') ||
      t.startsWith('data:') ||
      t.startsWith('blob:')
    ) {
      return spec;
    }
    if (
      t.startsWith('./') ||
      t.startsWith('../') ||
      t.startsWith('/') ||
      t.startsWith('http://') ||
      t.startsWith('https://')
    ) {
      return rewriteAssetUrl(t, baseUrl, session);
    }
    return spec;
  }

  function rewriteJsForProxy(
    jsText: string,
    baseUrl: URL,
    session?: SyncSession,
    options?: { rewriteImports?: boolean; rewriteWorkers?: boolean }
  ): string {
    if (!jsText || jsText.length > 16 * 1024 * 1024) return jsText;
    const rewriteImports = options?.rewriteImports !== false;
    let out = jsText;

    if (rewriteImports) {
      // 1. ES module static import / export ... from "specifier"
      out = out.replace(
        /((?:^|[;{},()\n\r])\s*(?:import|export)\s*(?:(?:\*\s*(?:as\s+[\w$]+\s*)?|\{[^}]*\}|[\w$]+(?:\s*,\s*(?:\{[^}]*\}|\*\s*as\s+[\w$]+))?)\s*from\s*|\*\s*from\s*))(["'])([^"'`\n\r]+)\2/g,
        (_m, prefix: string, quote: string, spec: string) =>
          `${prefix}${quote}${rewriteJsSpec(spec, baseUrl, session)}${quote}`
      );

      // 2. Side-effect ES import "specifier"
      out = out.replace(
        /((?:^|[;{}\n\r])\s*import\s*)(["'])((?:https?:\/\/|\.\.?\/|\/)[^"'`\n\r]+)\2/g,
        (_m, prefix: string, quote: string, spec: string) =>
          `${prefix}${quote}${rewriteJsSpec(spec, baseUrl, session)}${quote}`
      );

      // 3. Dynamic import("specifier") (ignoring .import(...) method calls)
      out = out.replace(
        /(?<![.\w$])(import\s*\(\s*)(["'])((?:https?:\/\/|\.\.?\/|\/)[^"'`\n\r]+)\2(\s*(?:,|\)))/g,
        (_m, prefix: string, quote: string, spec: string, suffix: string) =>
          `${prefix}${quote}${rewriteJsSpec(spec, baseUrl, session)}${quote}${suffix}`
      );
    }

    // 4. Vite/Remix/WASM asset URL construction via new URL("...", import.meta.url)
    out = out.replace(
      /\bnew\s+URL\s*\(\s*(["'])([^"'`\n\r]+)\1\s*,\s*import\.meta\.url\s*\)/g,
      (full, _quote: string, spec: string) => {
        const trimmed = spec.trim();
        if (
          !trimmed ||
          trimmed === '.' ||
          trimmed === '..' ||
          trimmed.endsWith('/') ||
          /^(data:|blob:|\/api\/v1\/cdn\/|\/api\/ws\/)/i.test(trimmed)
        ) {
          return full;
        }
        const nextSpec = rewriteAssetUrl(trimmed, baseUrl, session);
        return `new URL(${JSON.stringify(nextSpec)}, (typeof self !== "undefined" && self.origin && self.origin !== "null") ? self.origin : import.meta.url)`;
      }
    );

    // 5. Framework bundler chunk/manifest asset literals (/assets/..., /_next/static/..., /build/..., etc.)
    out = out.replace(
      /(["'])(\/(?:assets|_next\/static|build|_nuxt|_app\/immutable|static\/(?:js|css|media|chunks))\/[^"'`\s\\<>]+\.(?:m?js|css|wasm|json|png|jpe?g|webp|avif|gif|svg|woff2?|ttf|otf|glb|gltf|bin|mp3|ogg|wav)(?:\?[^"'`\s\\<>]*)?)\1/gi,
      (_m, quote: string, assetPath: string) =>
        `${quote}${rewriteJsSpec(assetPath, baseUrl, session)}${quote}`
    );

    if (options?.rewriteWorkers) {
      out = out.replace(
        /\bimportScripts\s*\(([^)]+)\)/g,
        (full, argsRaw: string) => {
          const rewrittenArgs = argsRaw.replace(
            /(["'])((?:https?:\/\/|\.\.?\/|\/)[^"'`\n\r]+)\1/g,
            (_am, q: string, u: string) => `${q}${rewriteJsSpec(u, baseUrl, session)}${q}`
          );
          return `importScripts(${rewrittenArgs})`;
        }
      );
    }

    return out;
  }

  function rewriteImportMapJson(rawJson: string, baseUrl: URL, session?: SyncSession): string {
    try {
      const parsed = JSON.parse(rawJson);
      const mapRecord = (rec: Record<string, string>) => {
        const next: Record<string, string> = {};
        for (const [k, v] of Object.entries(rec)) {
          if (typeof v === 'string') {
            next[k] = rewriteJsSpec(v, baseUrl, session);
          }
        }
        return next;
      };
      if (parsed && typeof parsed === 'object') {
        if (parsed.imports && typeof parsed.imports === 'object') {
          parsed.imports = mapRecord(parsed.imports);
        }
        if (parsed.scopes && typeof parsed.scopes === 'object') {
          const nextScopes: Record<string, Record<string, string>> = {};
          for (const [scopeKey, scopeMap] of Object.entries(parsed.scopes)) {
            if (scopeMap && typeof scopeMap === 'object') {
              nextScopes[scopeKey] = mapRecord(scopeMap as Record<string, string>);
            }
          }
          parsed.scopes = nextScopes;
        }
      }
      return JSON.stringify(parsed);
    } catch {
      return rawJson;
    }
  }

  function isJavaScriptResponse(contentType: string, targetUrl: URL): boolean {
    const ct = contentType.toLowerCase();
    if (
      ct.includes('javascript') ||
      ct.includes('ecmascript') ||
      ct.includes('application/x-javascript')
    ) {
      return true;
    }
    const lowerPath = targetUrl.pathname.toLowerCase();
    if (
      (lowerPath.endsWith('.js') || lowerPath.endsWith('.mjs')) &&
      (ct.includes('text/plain') || ct.includes('octet-stream') || !ct)
    ) {
      return true;
    }
    return false;
  }

  function collectPageOriginSeals(
    rawHtml: string,
    baseUrl: URL,
    session?: SyncSession
  ): Record<string, string> {
    const seals: Record<string, string> = {};
    if (!session) return seals;
    const addOrigin = (rawOrigin: string) => {
      try {
        const u = new URL(rawOrigin);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
        if (
          session.strictHttps &&
          u.protocol === 'http:' &&
          u.hostname !== 'localhost' &&
          u.hostname !== '127.0.0.1'
        ) {
          u.protocol = 'https:';
        }
        if (!seals[u.origin] && Object.keys(seals).length < 48) {
          seals[u.origin] = sealAssetToken(session, u.origin);
        }
      } catch {
        // ignore invalid origins
      }
    };
    addOrigin(baseUrl.origin);
    const originMatches = rawHtml.matchAll(/https?:\/\/[a-zA-Z0-9.-]+(?::\d+)?/g);
    for (const m of originMatches) {
      addOrigin(m[0]);
      if (Object.keys(seals).length >= 48) break;
    }
    return seals;
  }

  function rewriteCssUrls(css: string, baseUrl: URL, session?: SyncSession): string {
    let out = css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (_m, quote, urlVal) => {
      const rewritten = rewriteAssetUrl(urlVal, baseUrl, session);
      const q = quote || '';
      return `url(${q}${rewritten}${q})`;
    });
    out = out.replace(/@import\s+(['"])([^'"]+)\1/gi, (_m, quote, urlVal) => {
      const rewritten = rewriteAssetUrl(urlVal, baseUrl, session);
      return `@import ${quote}${rewritten}${quote}`;
    });
    return out;
  }

  function isHlsManifestResponse(contentType: string, targetUrl: URL): boolean {
    const ct = contentType.toLowerCase();
    return (
      ct.includes('mpegurl') ||
      targetUrl.pathname.toLowerCase().endsWith('.m3u8')
    );
  }

  function rewriteHlsManifest(m3u8Text: string, baseUrl: URL, session?: SyncSession): string {
    return m3u8Text
      .split(/\r?\n/)
      .map((rawLine) => {
        const line = rawLine.trim();
        if (!line) return rawLine;
        if (line.startsWith('#')) {
          return rawLine.replace(/URI=(["'])([^"']+)\1/gi, (_m, q: string, uriVal: string) => {
            return `URI=${q}${rewriteAssetUrl(uriVal, baseUrl, session)}${q}`;
          });
        }
        return rewriteAssetUrl(line, baseUrl, session);
      })
      .join('\n');
  }

  function rewriteSrcSet(srcset: string, baseUrl: URL, session?: SyncSession): string {
    return srcset
      .split(',')
      .map((candidate) => {
        const parts = candidate.trim().split(/\s+/);
        if (!parts[0]) return candidate;
        parts[0] = rewriteAssetUrl(parts[0], baseUrl, session);
        return parts.join(' ');
      })
      .join(', ');
  }

  function rewriteTagAttributes(
    attrs: string,
    baseUrl: URL,
    tagName: string,
    session?: SyncSession
  ): string {
    let updated = attrs;
    const lowerTag = tagName.toLowerCase();

    if (lowerTag === 'script' || lowerTag === 'link') {
      updated = updated.replace(/\s+integrity\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    }

    if (lowerTag === 'a' || lowerTag === 'area') {
      updated = updated.replace(/\s+ping\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    }

    const rewriteHref = lowerTag !== 'a' && lowerTag !== 'area';

    updated = updated.replace(
      /\b(src|href|action|xlink:href|poster|data-src|data-audio|data-embed)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
      (match, attrName: string, dqVal?: string, sqVal?: string) => {
        const attrLower = attrName.toLowerCase();
        if (attrLower === 'href' && !rewriteHref) return match;
        const val = dqVal !== undefined ? dqVal : sqVal ?? '';
        if (attrLower === 'action') {
          if (lowerTag !== 'form' || session) return match;
          const quote = dqVal !== undefined ? '"' : "'";
          const nextVal = rewriteAssetUrl(val, baseUrl, undefined);
          return `${attrName}=${quote}${nextVal}${quote}`;
        }
        const quote = dqVal !== undefined ? '"' : "'";
        const nextVal = rewriteAssetUrl(val, baseUrl, session);
        return `${attrName}=${quote}${nextVal}${quote}`;
      }
    );

    if (lowerTag === 'object') {
      updated = updated.replace(
        /\bdata\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
        (_match, dqVal?: string, sqVal?: string) => {
          const quote = dqVal !== undefined ? '"' : "'";
          const val = dqVal !== undefined ? dqVal : sqVal ?? '';
          return `data=${quote}${rewriteAssetUrl(val, baseUrl, session)}${quote}`;
        }
      );
    }

    updated = updated.replace(
      /\bsrcset\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
      (_match, dqVal?: string, sqVal?: string) => {
        const quote = dqVal !== undefined ? '"' : "'";
        const val = dqVal !== undefined ? dqVal : sqVal ?? '';
        return `srcset=${quote}${rewriteSrcSet(val, baseUrl, session)}${quote}`;
      }
    );

    updated = updated.replace(
      /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
      (_match, dqVal?: string, sqVal?: string) => {
        const quote = dqVal !== undefined ? '"' : "'";
        const val = dqVal !== undefined ? dqVal : sqVal ?? '';
        return `style=${quote}${rewriteCssUrls(val, baseUrl, session)}${quote}`;
      }
    );

    return updated;
  }

  function rewriteHtmlForProxy(
    rawHtml: string,
    baseUrl: URL,
    session?: SyncSession
  ): string {
    const segments = rawHtml.split(/(<script\b[^>]*>[\s\S]*?<\/script>)/gi);

    return segments
      .map((seg, idx) => {
        if (idx % 2 === 1) {
          const m = seg.match(/^<script\b([^>]*)>([\s\S]*?)<\/script>$/i);
          if (!m) {
            return seg.replace(/^<script\b([^>]*)>/i, (_om, attrs) => {
              return `<script${rewriteTagAttributes(attrs, baseUrl, 'script', session)}>`;
            });
          }
          const rawAttrs = m[1] || '';
          const body = m[2] || '';
          const rewrittenAttrs = rewriteTagAttributes(rawAttrs, baseUrl, 'script', session);
          const typeMatch = rawAttrs.match(/\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
          const scriptType = (typeMatch?.[1] || typeMatch?.[2] || typeMatch?.[3] || '').trim().toLowerCase();

          if (scriptType === 'importmap') {
            return `<script${rewrittenAttrs}>${rewriteImportMapJson(body, baseUrl, session)}</script>`;
          }
          if (
            scriptType === 'application/json' ||
            scriptType === 'application/ld+json' ||
            scriptType === 'text/template' ||
            scriptType === 'text/html'
          ) {
            return `<script${rewrittenAttrs}>${body}</script>`;
          }
          const rewrittenBody =
            body.trim().length > 0
              ? rewriteJsForProxy(body, baseUrl, session, {
                  rewriteImports: true,
                })
              : body;
          return `<script${rewrittenAttrs}>${rewrittenBody}</script>`;
        }

        let cleaned = seg
          .replace(/<meta[^>]*http-equiv=["']?(Content-Security-Policy(?:-Report-Only)?|X-Frame-Options|Refresh)["']?[^>]*>/gi, '')
          .replace(/<meta[^>]*name=["']?referrer["']?[^>]*>/gi, '')
          .replace(/<link[^>]*rel=["']?[^"'>]*\b(dns-prefetch|preconnect|prerender|pingback)\b[^"'>]*["']?[^>]*>/gi, '')
          .replace(/<base\b[^>]*>/gi, '');

        cleaned = cleaned.replace(
          /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi,
          (_m, open, body, close) => `${open}${rewriteCssUrls(body, baseUrl, session)}${close}`
        );

        cleaned = cleaned.replace(
          /<([a-zA-Z0-9-]+)\b([^>]*?)(\/?)>/g,
          (full, tagName: string, attrs: string, selfClose: string) => {
            if (!attrs) return full;
            const rewrittenAttrs = rewriteTagAttributes(attrs, baseUrl, tagName, session);
            return `<${tagName}${rewrittenAttrs}${selfClose}>`;
          }
        );

        return cleaned;
      })
      .join('');
  }

  function prioritizeHeadStylesheets(html: string): string {
    return html.replace(/(<head\b[^>]*>)([\s\S]*?)(<\/head>)/i, (_full, open: string, headBody: string, close: string) => {
      const deferredPreloads: string[] = [];
      const parts = headBody.split(/(<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>)/gi);
      const updatedBody = parts
        .map((part, idx) => {
          if (idx % 2 === 1) return part;
          return part.replace(/<link\b[^>]*>/gi, (linkTag) => {
            if (
              /\brel\s*=\s*(?:"(?:[^"]*\b)?(?:modulepreload|preload)\b[^"]*"|'(?:[^']*\b)?(?:modulepreload|preload)\b[^']*')/i.test(
                linkTag
              ) &&
              !/\bas\s*=\s*["']?style["']?/i.test(linkTag)
            ) {
              deferredPreloads.push(linkTag);
              return '';
            }
            return linkTag;
          });
        })
        .join('');
      if (deferredPreloads.length === 0) return _full;
      return `${open}${updatedBody}${deferredPreloads.join('')}${close}`;
    });
  }

  function buildInjectedViewportScript(
    finalDestinationUrl: string,
    baseHref: string | null,
    syncCtx?: {
      sid: string;
      pageId: string;
      origin: string;
      originSeals?: Record<string, string>;
      initialCookies?: Record<string, string>;
      blockWebRTC?: boolean;
      stripTrackers?: boolean;
      mobileMode?: boolean;
    }
  ): string {
    const safeUrlJson = JSON.stringify(finalDestinationUrl);
    const sidJson = JSON.stringify(syncCtx?.sid || '');
    const pageIdJson = JSON.stringify(syncCtx?.pageId || '');
    const originJson = JSON.stringify(syncCtx?.origin || '');
    const originSealsJson = JSON.stringify(syncCtx?.originSeals || {});
    const initialCookiesJson = JSON.stringify(syncCtx?.initialCookies || {});
    const isEncrypted = Boolean(syncCtx?.sid && syncCtx?.pageId);
    const blockLeakyApis = syncCtx?.blockWebRTC !== false;
    const stripTrackers = syncCtx?.stripTrackers !== false;
    const mobileMode = Boolean(syncCtx?.mobileMode);

    const cspMeta =
      `<meta http-equiv="Content-Security-Policy" content="default-src 'self' blob: data:; script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: data:; style-src 'self' 'unsafe-inline' blob: data:; img-src 'self' blob: data:; font-src 'self' blob: data:; connect-src 'self' blob: data: ws: wss:; media-src 'self' blob: data:; worker-src 'self' blob: data:; child-src 'self' blob: data:; frame-src 'self' blob: data:; object-src 'none';">`;
    const mobileViewportTags = mobileMode
      ? `<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0, user-scalable=yes, viewport-fit=cover"><style id="__ws_mobile_css">html,body{max-width:100vw;overflow-x:hidden;-webkit-tap-highlight-color:transparent;touch-action:manipulation;}input,textarea,select,button{font-size:max(14px,1em);}</style>`
      : '';
    const baseTag = baseHref ? `<base href="${baseHref}">` : '';
    const referrerTag = `<meta name="referrer" content="no-referrer">`;

    return `${cspMeta}${mobileViewportTags}${baseTag}${referrerTag}
<script>
(function() {
  if (window.__WS_VIEW_INIT__) return;
  window.__WS_VIEW_INIT__ = true;
  ${INLINE_RELAY_MASK_JS}

  var currentFetchUrl = ${safeUrlJson};
  var syncSid = ${sidJson};
  var syncPageId = ${pageIdJson};
  var syncOrigin = ${originJson};
  var originSeals = ${originSealsJson};
  var initialCookiesMap = ${initialCookiesJson};
  var isEncrypted = ${isEncrypted ? 'true' : 'false'};
  var blockLeakyApis = ${blockLeakyApis ? 'true' : 'false'};
  var stripTrackers = ${stripTrackers ? 'true' : 'false'};
  var mobileMode = ${mobileMode ? 'true' : 'false'};
  var inHistoryCall = false;
  var hostWindow = window.parent;
  var topBrowserWin = window.parent;
  var rpcBridge = null;
  var syncBridge = null;

  try {
    var probe = window.parent;
    for (var depth = 0; depth < 10 && probe; depth++) {
      if (probe.__WS_RPC__) {
        rpcBridge = probe.__WS_RPC__;
        topBrowserWin = probe;
      }
      if (probe.__WS_SYNC__) {
        syncBridge = probe.__WS_SYNC__;
      }
      if (probe.__WS_HOST__) break;
      if (probe === probe.parent) break;
      probe = probe.parent;
    }
  } catch (e) {}

  var isTopProxiedFrame = true;
  try {
    isTopProxiedFrame = !topBrowserWin || window.parent === topBrowserWin;
  } catch (e) {}

  try { window.__WS_FRAME_ORIGIN__ = syncOrigin || ''; } catch (e) {}

  if (rpcBridge) {
    try { window.__WS_RPC__ = rpcBridge; } catch (e) {}
  }
  if (syncBridge) {
    try { window.__WS_SYNC__ = syncBridge; } catch (e) {}
  }

  // Global panic shortcut listener inside sandboxed iframe
  window.addEventListener('keydown', function(e) {
    if ((e.shiftKey && e.key === 'Escape') || e.key === 'F9') {
      e.preventDefault();
      e.stopPropagation();
      try {
        var panicTarget = topBrowserWin || hostWindow;
        if (panicTarget && panicTarget !== window) {
          panicTarget.postMessage({ type: 'ws_panic' }, '*');
        }
      } catch (err) {}
    }
  }, true);

  function resolveWsTargetUrl(rawUrl) {
    try {
      var u = new URL(String(rawUrl), currentFetchUrl);
      if (u.protocol === 'http:') u.protocol = 'ws:';
      if (u.protocol === 'https:') u.protocol = 'wss:';
      if (u.protocol !== 'ws:' && u.protocol !== 'wss:') return '';
      if (u.protocol === 'ws:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') {
        u.protocol = 'wss:';
      }
      return u.href;
    } catch (err) {
      return '';
    }
  }

  function createProxiedWebSocket(rawUrl, protocols) {
    var NativeWS = window.__WS_NATIVE_WS__ || window.WebSocket;
    if (!NativeWS) {
      throw new DOMException('WebSocket unavailable', 'NotSupportedError');
    }
    var rawStr = String(rawUrl || '');
    try {
      var sameCheck = new URL(rawStr, location.href);
      if (
        sameCheck.origin === location.origin &&
        (sameCheck.pathname.indexOf('/api/v1/cdn/socket') === 0 || sameCheck.pathname.indexOf('/api/ws/w') === 0)
      ) {
        return protocols !== undefined ? new NativeWS(sameCheck.href, protocols) : new NativeWS(sameCheck.href);
      }
    } catch (e) {}

    var targetWsUrl = resolveWsTargetUrl(rawStr);
    if (!targetWsUrl || !isEncrypted || !rpcBridge) {
      throw new DOMException('External socket blocked', 'SecurityError');
    }

    var emitter = typeof EventTarget !== 'undefined' ? new EventTarget() : document.createDocumentFragment();
    var realWs = null;
    var readyStateVal = 0;
    var binaryTypeVal = 'blob';
    var protocolVal = '';
    var extensionsVal = '';
    var pendingSends = [];
    var closedEarly = false;
    var earlyCloseArgs = null;

    var handlers = { open: null, message: null, error: null, close: null };
    function fireEvent(type, ev) {
      try { emitter.dispatchEvent(ev); } catch (err) {}
      var fn = handlers[type];
      if (typeof fn === 'function') {
        try { fn.call(wrapper, ev); } catch (err) {}
      }
    }

    var wrapper = {
      CONNECTING: 0,
      OPEN: 1,
      CLOSING: 2,
      CLOSED: 3,
      get readyState() { return realWs ? realWs.readyState : readyStateVal; },
      get url() { return targetWsUrl; },
      get protocol() { return realWs ? realWs.protocol : protocolVal; },
      get extensions() { return realWs ? realWs.extensions : extensionsVal; },
      get bufferedAmount() { return realWs ? realWs.bufferedAmount : 0; },
      get binaryType() { return realWs ? realWs.binaryType : binaryTypeVal; },
      set binaryType(v) {
        binaryTypeVal = v;
        if (realWs) {
          try { realWs.binaryType = v; } catch (e) {}
        }
      },
      get onopen() { return handlers.open; },
      set onopen(fn) { handlers.open = typeof fn === 'function' ? fn : null; },
      get onmessage() { return handlers.message; },
      set onmessage(fn) { handlers.message = typeof fn === 'function' ? fn : null; },
      get onerror() { return handlers.error; },
      set onerror(fn) { handlers.error = typeof fn === 'function' ? fn : null; },
      get onclose() { return handlers.close; },
      set onclose(fn) { handlers.close = typeof fn === 'function' ? fn : null; },
      addEventListener: function(type, listener, opts) {
        return emitter.addEventListener(type, listener, opts);
      },
      removeEventListener: function(type, listener, opts) {
        return emitter.removeEventListener(type, listener, opts);
      },
      dispatchEvent: function(ev) {
        return emitter.dispatchEvent(ev);
      },
      send: function(data) {
        if (closedEarly || readyStateVal >= 2) {
          return;
        }
        if (realWs && realWs.readyState === 1) {
          realWs.send(data);
        } else {
          pendingSends.push(data);
        }
      },
      close: function(code, reason) {
        if (readyStateVal >= 2) return;
        if (realWs) {
          readyStateVal = 2;
          realWs.close(code, reason);
          return;
        }
        closedEarly = true;
        earlyCloseArgs = { code: code || 1000, reason: reason || '' };
        readyStateVal = 3;
      }
    };

    rpcBridge(syncSid, 'ws_seal', targetWsUrl).then(function(res) {
      if (closedEarly) {
        fireEvent('close', new CloseEvent('close', {
          code: earlyCloseArgs ? earlyCloseArgs.code : 1000,
          reason: earlyCloseArgs ? earlyCloseArgs.reason : '',
          wasClean: true
        }));
        return;
      }
      if (!res || !res.token) {
        readyStateVal = 3;
        fireEvent('error', new Event('error'));
        fireEvent('close', new CloseEvent('close', { code: 1006, reason: 'Tunnel unavailable', wasClean: false }));
        return;
      }
      var wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      var proxyWsUrl = wsProto + '//' + location.host + '/api/v1/cdn/socket?k=' + encodeURIComponent(res.token);
      realWs = protocols !== undefined ? new NativeWS(proxyWsUrl, protocols) : new NativeWS(proxyWsUrl);
      realWs.binaryType = binaryTypeVal;

      realWs.onopen = function(ev) {
        readyStateVal = 1;
        protocolVal = realWs.protocol || '';
        extensionsVal = realWs.extensions || '';
        while (pendingSends.length > 0 && realWs.readyState === 1) {
          try { realWs.send(pendingSends.shift()); } catch (e) {}
        }
        fireEvent('open', new Event('open'));
      };
      realWs.onmessage = function(ev) {
        var msgEv;
        try {
          msgEv = new MessageEvent('message', {
            data: ev.data,
            origin: targetWsUrl
          });
        } catch (err) {
          msgEv = new Event('message');
          msgEv.data = ev.data;
        }
        fireEvent('message', msgEv);
      };
      realWs.onerror = function() {
        fireEvent('error', new Event('error'));
      };
      realWs.onclose = function(ev) {
        readyStateVal = 3;
        fireEvent('close', new CloseEvent('close', {
          code: ev.code,
          reason: ev.reason,
          wasClean: ev.wasClean
        }));
      };
    }).catch(function() {
      if (closedEarly) return;
      readyStateVal = 3;
      fireEvent('error', new Event('error'));
      fireEvent('close', new CloseEvent('close', { code: 1006, reason: 'Tunnel handshake failed', wasClean: false }));
    });

    return wrapper;
  }

  // Block WebRTC STUN leaks, EventSource, ServiceWorkers & Geolocation while routing WebSockets transparently over /api/ws/w
  if (blockLeakyApis) {
    try {
      var denyFn = function() {
        throw new DOMException('Disabled by policy', 'SecurityError');
      };
      Object.defineProperty(window, 'RTCPeerConnection', { value: denyFn, configurable: true });
      if ('webkitRTCPeerConnection' in window) {
        Object.defineProperty(window, 'webkitRTCPeerConnection', { value: denyFn, configurable: true });
      }
      if ('mozRTCPeerConnection' in window) {
        Object.defineProperty(window, 'mozRTCPeerConnection', { value: denyFn, configurable: true });
      }

      var NativeWS = window.WebSocket;
      if (NativeWS) {
        window.__WS_NATIVE_WS__ = NativeWS;
        var SafeWS = function(url, protocols) {
          return createProxiedWebSocket(url, protocols);
        };
        SafeWS.CONNECTING = 0;
        SafeWS.OPEN = 1;
        SafeWS.CLOSING = 2;
        SafeWS.CLOSED = 3;
        Object.defineProperty(window, 'WebSocket', { value: SafeWS, configurable: true });
      }

      if ('EventSource' in window) {
        Object.defineProperty(window, 'EventSource', { value: denyFn, configurable: true });
      }

      if (navigator && navigator.serviceWorker && navigator.serviceWorker.register) {
        navigator.serviceWorker.register = function() {
          return Promise.reject(new DOMException('ServiceWorker disabled', 'SecurityError'));
        };
      }

      if (navigator && navigator.geolocation) {
        var denyGeo = function(_ok, errCb) {
          if (typeof errCb === 'function') errCb({ code: 1, message: 'Unavailable' });
        };
        try {
          Object.defineProperty(navigator, 'geolocation', {
            value: {
              getCurrentPosition: denyGeo,
              watchPosition: function(_o, e) { denyGeo(_o, e); return 0; },
              clearWatch: function() {}
            },
            configurable: true
          });
        } catch (err) {}
      }

      if ('Notification' in window && window.Notification) {
        window.Notification.requestPermission = function() { return Promise.resolve('denied'); };
      }

      if (navigator && typeof navigator.getBattery === 'function') {
        try {
          Object.defineProperty(navigator, 'getBattery', {
            value: function() { return Promise.reject(new DOMException('Unavailable', 'NotAllowedError')); },
            configurable: true
          });
        } catch (err) {}
      }

      if (navigator && navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
        try {
          navigator.mediaDevices.enumerateDevices = function() { return Promise.resolve([]); };
        } catch (err) {}
      }

      if (navigator && 'connection' in navigator) {
        try {
          Object.defineProperty(navigator, 'connection', {
            value: { effectiveType: '4g', rtt: 50, downlink: 10, saveData: false },
            configurable: true
          });
        } catch (err) {}
      }
    } catch (e) {}
  }

  // Mobile touch profile emulation when mobile viewport/UA is active
  if (mobileMode) {
    try {
      Object.defineProperty(navigator, 'maxTouchPoints', { get: function() { return 5; }, configurable: true });
      if (!('ontouchstart' in window)) {
        Object.defineProperty(window, 'ontouchstart', { value: null, configurable: true, writable: true });
      }
    } catch (e) {}
  }

  // Partitioned in-RAM Storage shim shared per (session, origin) across navigation in current session
  if (isEncrypted || location.protocol === 'blob:' || location.origin === 'null') {
    try {
      var storageScopeKey = (syncSid || 'relay') + '|' + (syncOrigin || location.origin || 'default');
      var storageRoot = topBrowserWin || window;
      if (!storageRoot.__WS_MEM_STORAGE__) {
        storageRoot.__WS_MEM_STORAGE__ = Object.create(null);
      }
      var makeVirtualStorage = function(persistKey) {
        var localFallback = Object.create(null);
        var getMem = function() {
          if (persistKey) {
            if (!storageRoot.__WS_MEM_STORAGE__) {
              storageRoot.__WS_MEM_STORAGE__ = Object.create(null);
            }
            if (!storageRoot.__WS_MEM_STORAGE__[persistKey]) {
              storageRoot.__WS_MEM_STORAGE__[persistKey] = Object.create(null);
            }
            return storageRoot.__WS_MEM_STORAGE__[persistKey];
          }
          return localFallback;
        };
        return {
          get length() { return Object.keys(getMem()).length; },
          key: function(i) { var ks = Object.keys(getMem()); return i >= 0 && i < ks.length ? ks[i] : null; },
          getItem: function(k) { var m = getMem(); var sk = String(k); return Object.prototype.hasOwnProperty.call(m, sk) ? m[sk] : null; },
          setItem: function(k, v) { getMem()[String(k)] = String(v); },
          removeItem: function(k) { delete getMem()[String(k)]; },
          clear: function() {
            if (persistKey && storageRoot.__WS_MEM_STORAGE__) {
              storageRoot.__WS_MEM_STORAGE__[persistKey] = Object.create(null);
            } else {
              localFallback = Object.create(null);
            }
          }
        };
      };
      var lsStore = makeVirtualStorage(isEncrypted ? storageScopeKey : null);
      var ssStore = makeVirtualStorage(null);
      Object.defineProperty(window, 'localStorage', { get: function() { return lsStore; }, configurable: true });
      Object.defineProperty(window, 'sessionStorage', { get: function() { return ssStore; }, configurable: true });
    } catch (e) {}
  }

  // Expose virtual upstream MessageEvent.origin and allow cross-iframe postMessage within same-origin proxy
  try {
    var origMsgOriginDesc = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'origin');
    if (origMsgOriginDesc && origMsgOriginDesc.get && origMsgOriginDesc.configurable) {
      Object.defineProperty(MessageEvent.prototype, 'origin', {
        configurable: true,
        enumerable: origMsgOriginDesc.enumerable,
        get: function() {
          var realOrigin = origMsgOriginDesc.get.call(this);
          try {
            var srcWin = this.source;
            if (
              srcWin &&
              srcWin !== window &&
              srcWin.__WS_FRAME_ORIGIN__ &&
              (!realOrigin || realOrigin === 'null' || realOrigin === location.origin)
            ) {
              return srcWin.__WS_FRAME_ORIGIN__;
            }
          } catch (err) {}
          return realOrigin;
        }
      });
    }
  } catch (e) {}

  try {
    var nativePostMessage =
      window.__WS_NATIVE_PM__ ||
      (Object.prototype.hasOwnProperty.call(window, 'postMessage') && typeof window.postMessage === 'function'
        ? window.postMessage
        : null) ||
      (Window.prototype && typeof Window.prototype.postMessage === 'function' ? Window.prototype.postMessage : null);
    if (typeof nativePostMessage === 'function') {
      try { window.__WS_NATIVE_PM__ = nativePostMessage; } catch (e0) {}
    }
    var makeSafePostMessage = function(origFn) {
      var safeFn = function(message, targetOrigin, transfer) {
        var nextOpt = targetOrigin;
        var safeOrigin = '*';
        try {
          if (this && this.location && this.location.origin && this.location.origin !== 'null') {
            safeOrigin = this.location.origin;
          } else if (location.origin && location.origin !== 'null') {
            safeOrigin = location.origin;
          }
        } catch (err) {
          safeOrigin = '*';
        }
        if (typeof targetOrigin === 'string' && /^https?:\\/\\//i.test(targetOrigin)) {
          nextOpt = safeOrigin;
        } else if (
          targetOrigin &&
          typeof targetOrigin === 'object' &&
          typeof targetOrigin.targetOrigin === 'string' &&
          /^https?:\\/\\//i.test(targetOrigin.targetOrigin)
        ) {
          nextOpt = Object.assign({}, targetOrigin, { targetOrigin: safeOrigin });
        }
        return transfer !== undefined
          ? origFn.call(this, message, nextOpt, transfer)
          : origFn.call(this, message, nextOpt);
      };
      safeFn.__wsPatched = true;
      return safeFn;
    };
    var patchWindowPostMessage = function(win) {
      if (!win) return;
      try {
        var curPM = win.postMessage;
        if (typeof curPM === 'function' && !curPM.__wsPatched) {
          var wrappedPM = makeSafePostMessage(curPM);
          try {
            Object.defineProperty(win, 'postMessage', {
              value: wrappedPM,
              writable: true,
              configurable: true,
              enumerable: true
            });
          } catch (err1) {
            try { win.postMessage = wrappedPM; } catch (err2) {}
          }
        }
      } catch (err) {}
    };
    patchWindowPostMessage(window);
    if (typeof nativePostMessage === 'function' && Window.prototype) {
      var protoWrappedPM = makeSafePostMessage(nativePostMessage);
      try { Window.prototype.postMessage = protoWrappedPM; } catch (e3) {}
    }
    if (typeof HTMLIFrameElement !== 'undefined' && HTMLIFrameElement.prototype) {
      var cwDesc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
      if (cwDesc && cwDesc.get && cwDesc.configurable) {
        Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
          configurable: true,
          enumerable: cwDesc.enumerable,
          get: function() {
            var cw = cwDesc.get.call(this);
            if (cw) patchWindowPostMessage(cw);
            return cw;
          }
        });
      }
    }
  } catch (e) {}

  // Sync document.cookie in RAM per proxied frame so CSRF double-submit cookies & auth state work cleanly
  var virtualCookies = Object.assign(Object.create(null), initialCookiesMap || {});
  var mergeVirtualCookies = function(nextMap) {
    if (!nextMap || typeof nextMap !== 'object') return;
    Object.keys(nextMap).forEach(function(k) {
      if (nextMap[k] === '' || nextMap[k] === null || nextMap[k] === undefined) {
        delete virtualCookies[k];
      } else {
        virtualCookies[k] = String(nextMap[k]);
      }
    });
  };
  var getClientCookiesSnapshot = function() {
    var snap = {};
    var ks = Object.keys(virtualCookies);
    for (var i = 0; i < ks.length; i++) {
      snap[ks[i]] = virtualCookies[ks[i]];
    }
    return snap;
  };
  if (isEncrypted) {
    try {
      Object.defineProperty(Document.prototype, 'cookie', {
        configurable: true,
        get: function() {
          var pairs = [];
          var keys = Object.keys(virtualCookies);
          for (var ci = 0; ci < keys.length; ci++) {
            pairs.push(keys[ci] + '=' + virtualCookies[keys[ci]]);
          }
          return pairs.join('; ');
        },
        set: function(rawCookie) {
          var str = String(rawCookie || '');
          if (/;\\s*httponly\\b/i.test(str)) return;
          var first = str.split(';')[0] || '';
          var eq = first.indexOf('=');
          if (eq <= 0) return;
          var name = first.slice(0, eq).trim();
          var val = first.slice(eq + 1).trim();
          if (!name) return;
          if (/max-age=0\\b/i.test(str) || /expires=Thu,\\s*01\\s*Jan\\s*1970/i.test(str)) {
            delete virtualCookies[name];
          } else {
            virtualCookies[name] = val;
          }
        }
      });
    } catch (e) {}
  }

  function unwrapInternalPath(u) {
    if (!u || typeof u !== 'string') return u;
    var xm = u.match(/^(?:https?:\\/\\/[^/]+)?\\/api\\/v1\\/cdn\\/x\\/([^/?#]+)(.*)$/);
    if (xm) {
      var decodedX = __wsUnmaskToken(xm[1]);
      if (decodedX && (decodedX.indexOf('http://') === 0 || decodedX.indexOf('https://') === 0)) {
        var xTail = xm[2] || '';
        if (!xTail || xTail === '/') return decodedX;
        try {
          if (xTail.indexOf('?') === 0) {
            var baseU = new URL(decodedX);
            var qIdx = xTail.indexOf('#');
            var sPart = qIdx === -1 ? xTail : xTail.slice(0, qIdx);
            var hPart = qIdx === -1 ? '' : xTail.slice(qIdx);
            var extraP = new URLSearchParams(sPart.slice(1));
            extraP.forEach(function(v, k) { baseU.searchParams.set(k, v); });
            if (hPart) baseU.hash = hPart;
            return baseU.href;
          }
          var anchor = decodedX.charAt(decodedX.length - 1) === '/' ? decodedX : decodedX + '/';
          return new URL(xTail.replace(/^\\/+/, ''), anchor).href;
        } catch (e) {
          return decodedX;
        }
      }
    }
    var um = u.match(/^(?:https?:\\/\\/[^/]+)?\\/(?:api\\/v1\\/cdn\\/u|api\\/ws\\/u)\\/(https?)\\/([^/?#]+)(.*)$/);
    if (um) {
      return um[1] + '://' + um[2] + (um[3] || '/');
    }
    var prefixes = [
      '/api/v1/cdn/hub/' + syncSid + '/' + syncPageId,
      '/api/ws/r/' + syncSid + '/' + syncPageId
    ];
    for (var pi = 0; pi < prefixes.length; pi++) {
      var idx = u.indexOf(prefixes[pi]);
      if (isEncrypted && idx !== -1 && syncOrigin) {
        var tail = u.slice(idx + prefixes[pi].length) || '/';
        return syncOrigin + tail;
      }
    }
    return u;
  }

  function unwrapRedirectUrl(raw) {
    try {
      var p = new URL(raw, currentFetchUrl || 'https://www.google.com');
      if ((p.hostname.endsWith('google.com') || p.hostname.indexOf('google.') !== -1) && p.pathname === '/url') {
        var gq = p.searchParams.get('q') || p.searchParams.get('url');
        if (gq && (gq.indexOf('http://') === 0 || gq.indexOf('https://') === 0)) {
          return gq;
        }
      }
      if (p.hostname.endsWith('youtube.com') && p.pathname === '/redirect') {
        var yq = p.searchParams.get('q');
        if (yq && (yq.indexOf('http://') === 0 || yq.indexOf('https://') === 0)) {
          return yq;
        }
      }
      if (p.hostname.endsWith('bing.com') && p.pathname === '/ck/a') {
        var u = p.searchParams.get('u');
        if (u && u.indexOf('a1') === 0 && u.length > 2) {
          var b64 = u.slice(2).replace(/-/g, '+').replace(/_/g, '/');
          while (b64.length % 4 !== 0) b64 += '=';
          var decoded = atob(b64);
          if (decoded && (decoded.indexOf('http://') === 0 || decoded.indexOf('https://') === 0 || decoded.indexOf('/') === 0)) {
            return new URL(decoded, 'https://www.bing.com').href;
          }
        }
      }
      if (p.hostname.endsWith('duckduckgo.com') && p.pathname === '/l/') {
        var uddg = p.searchParams.get('uddg');
        if (uddg && (uddg.indexOf('http://') === 0 || uddg.indexOf('https://') === 0)) {
          return uddg;
        }
      }
    } catch (e) {}
    return raw;
  }

  function resolveFullUrl(href) {
    try {
      var unwrapped = unwrapInternalPath(href);
      return unwrapRedirectUrl(new URL(unwrapped, currentFetchUrl).href);
    } catch (e) {
      return href;
    }
  }

  function isLocalOrSealed(raw) {
    if (!raw || typeof raw !== 'string') return true;
    var trimmed = raw.trim();
    if (
      !trimmed ||
      trimmed.indexOf('#') === 0 ||
      trimmed.indexOf('/api/v1/cdn/') === 0 ||
      trimmed.indexOf('/api/ws/') === 0 ||
      /^\\/api\\/(suggestions|weather)(?:$|[/?])/i.test(trimmed) ||
      /^(data:|blob:|javascript:|mailto:|tel:|about:)/i.test(trimmed)
    ) {
      return true;
    }
    if (location.origin && location.origin !== 'null') {
      if (
        trimmed.indexOf(location.origin + '/api/v1/cdn/') === 0 ||
        trimmed.indexOf(location.origin + '/api/ws/') === 0 ||
        trimmed.indexOf(location.origin + '/api/suggestions') === 0 ||
        trimmed.indexOf(location.origin + '/api/weather') === 0
      ) {
        return true;
      }
    }
    return false;
  }

  function toRelayPath(raw) {
    if (isLocalOrSealed(raw)) return raw;
    try {
      var abs = resolveFullUrl(raw.trim());
      var parsed = new URL(abs);
      if (parsed.protocol === 'http:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
        parsed.protocol = 'https:';
      }
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        if (isEncrypted && parsed.origin === syncOrigin) {
          return '/api/v1/cdn/hub/' + syncSid + '/' + syncPageId + parsed.pathname + parsed.search + parsed.hash;
        }
        if (isEncrypted && originSeals && originSeals[parsed.origin]) {
          return '/api/v1/cdn/edge/' + syncSid + '/' + originSeals[parsed.origin] + parsed.pathname + parsed.search + parsed.hash;
        }
        return '/api/v1/cdn/x/' + __wsMaskToken(parsed.href);
      }
    } catch (e) {}
    return raw;
  }

  function rewriteSrcSetClient(srcsetVal) {
    if (!srcsetVal || typeof srcsetVal !== 'string') return srcsetVal;
    return srcsetVal.split(',').map(function(part) {
      var pieces = part.trim().split(/\\s+/);
      if (!pieces[0]) return part;
      pieces[0] = toRelayPath(pieces[0]);
      return pieces.join(' ');
    }).join(', ');
  }

  function requestParentNav(targetUrl) {
    var cleanTarget = unwrapRedirectUrl(targetUrl);
    try {
      var navHost = topBrowserWin || hostWindow;
      if (navHost && navHost !== window) {
        navHost.postMessage({ type: 'ws_nav', url: cleanTarget }, '*');
        return;
      }
    } catch (err) {}
    window.location.href = toRelayPath(cleanTarget);
  }

  function notifyParentMeta() {
    if (!isTopProxiedFrame) return;
    try {
      var metaHost = topBrowserWin || hostWindow;
      if (metaHost && metaHost !== window) {
        var liveUrl = currentFetchUrl;
        if (location.protocol !== 'blob:') {
          if (
            isEncrypted &&
            syncOrigin &&
            location.pathname.indexOf('/api/v1/cdn/') !== 0 &&
            location.pathname.indexOf('/api/ws/') !== 0
          ) {
            liveUrl = syncOrigin + location.pathname + location.search + location.hash;
          } else {
            var unwrapped = unwrapInternalPath(window.location.href);
            if (
              unwrapped &&
              unwrapped.indexOf('http') === 0 &&
              unwrapped.indexOf(location.origin) !== 0 &&
              unwrapped.indexOf('/api/v1/cdn/') === -1 &&
              unwrapped.indexOf('/api/ws/') === -1
            ) {
              liveUrl = unwrapped;
            }
          }
        }
        metaHost.postMessage({
          type: 'ws_meta',
          url: unwrapRedirectUrl(liveUrl),
          title: document.title || currentFetchUrl
        }, '*');
      }
    } catch (e) {}
  }

  function base64ToUint8(b64) {
    var bin = atob(b64);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function uint8ToBase64(bytes) {
    var binary = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, Array.prototype.slice.call(bytes.subarray(i, i + chunk)));
    }
    return btoa(binary);
  }

  function serializeBodyAsync(body, fallbackHeaders) {
    if (body === undefined || body === null) {
      return Promise.resolve({ body: undefined, isBase64Body: false });
    }
    if (typeof body === 'string') {
      return Promise.resolve({ body: body, isBase64Body: false });
    }
    if (typeof FormData !== 'undefined' && body instanceof FormData) {
      try {
        var fdRes = new Response(body);
        var fdCt = fdRes.headers.get('content-type');
        if (fdCt && fallbackHeaders) {
          delete fallbackHeaders['content-type'];
          delete fallbackHeaders['Content-Type'];
          fallbackHeaders['Content-Type'] = fdCt;
        }
        return fdRes.arrayBuffer().then(function(buf) {
          return { body: uint8ToBase64(new Uint8Array(buf)), isBase64Body: true };
        });
      } catch (e) {}
    }
    if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
      if (fallbackHeaders && !fallbackHeaders['content-type'] && !fallbackHeaders['Content-Type']) {
        fallbackHeaders['Content-Type'] = 'application/x-www-form-urlencoded;charset=UTF-8';
      }
      return Promise.resolve({ body: body.toString(), isBase64Body: false });
    }
    if (body instanceof ArrayBuffer) {
      return Promise.resolve({ body: uint8ToBase64(new Uint8Array(body)), isBase64Body: true });
    }
    if (ArrayBuffer.isView(body)) {
      return Promise.resolve({
        body: uint8ToBase64(new Uint8Array(body.buffer, body.byteOffset, body.byteLength)),
        isBase64Body: true
      });
    }
    if (typeof Blob !== 'undefined' && body instanceof Blob) {
      return body.arrayBuffer().then(function(buf) {
        return { body: uint8ToBase64(new Uint8Array(buf)), isBase64Body: true };
      });
    }
    return Promise.resolve(null);
  }

  function collectFetchHeaders(input, init) {
    var plainHeaders = {};
    var addEntry = function(k, v) { plainHeaders[k] = v; };
    if (typeof Request !== 'undefined' && input instanceof Request && input.headers) {
      input.headers.forEach(function(v, k) { addEntry(k, v); });
    }
    if (init && init.headers) {
      if (typeof Headers !== 'undefined' && init.headers instanceof Headers) {
        init.headers.forEach(function(v, k) { addEntry(k, v); });
      } else if (Array.isArray(init.headers)) {
        for (var hi = 0; hi < init.headers.length; hi++) {
          addEntry(init.headers[hi][0], init.headers[hi][1]);
        }
      } else if (typeof init.headers === 'object') {
        Object.keys(init.headers).forEach(function(k) { addEntry(k, init.headers[k]); });
      }
    }
    return plainHeaders;
  }

  // Seal runtime network requests (fetch, XHR, Web Workers, dynamic elements)
  try {
    var NativeWorker = window.Worker;
    if (typeof NativeWorker === 'function') {
      var SafeWorker = function(scriptURL, options) {
        var rawWorkerUrl = String(scriptURL || '');
        if (!isLocalOrSealed(rawWorkerUrl)) {
          rawWorkerUrl = toRelayPath(rawWorkerUrl);
        }
        return options !== undefined ? new NativeWorker(rawWorkerUrl, options) : new NativeWorker(rawWorkerUrl);
      };
      SafeWorker.prototype = NativeWorker.prototype;
      Object.defineProperty(window, 'Worker', { value: SafeWorker, configurable: true });
    }
  } catch (e) {}

  try {
    var origFetch = window.fetch;
    if (typeof origFetch === 'function') {
      var safeFetch = function(input, init) {
        var isReqObj = typeof Request !== 'undefined' && input instanceof Request;
        var reqUrl = typeof input === 'string'
          ? input
          : (input && typeof input.url === 'string'
              ? input.url
              : (input && typeof input.href === 'string' ? input.href : ''));
        if (isEncrypted && rpcBridge && !isLocalOrSealed(reqUrl)) {
          var absTarget = resolveFullUrl(reqUrl);
          if (absTarget.indexOf('http://') === 0 || absTarget.indexOf('https://') === 0) {
            var method = ((init && init.method) || (input && typeof input.method === 'string' && input.method) || 'GET').toUpperCase();
            var plainHeaders = collectFetchHeaders(input, init);
            var hasBody = method !== 'GET' && method !== 'HEAD';
            var rawBodyPromise;

            if (hasBody && init && init.body !== undefined) {
              rawBodyPromise = serializeBodyAsync(init.body, plainHeaders);
            } else if (hasBody && isReqObj && input.body) {
              rawBodyPromise = input.clone().arrayBuffer().then(function(buf) {
                return buf.byteLength > 0
                  ? { body: uint8ToBase64(new Uint8Array(buf)), isBase64Body: true }
                  : { body: undefined, isBase64Body: false };
              });
            } else {
              rawBodyPromise = Promise.resolve({ body: undefined, isBase64Body: false });
            }

            return rawBodyPromise.then(function(encodedBody) {
              if (!encodedBody) {
                var relayInput = isReqObj
                  ? new Request(toRelayPath(reqUrl), input)
                  : toRelayPath(reqUrl);
                return origFetch.call(window, relayInput, init);
              }
              var redirOpt = (init && init.redirect) || (isReqObj && input.redirect) || 'follow';
              return rpcBridge(syncSid, 'rpc', absTarget, {
                method: method,
                headers: plainHeaders,
                body: encodedBody.body,
                isBase64Body: encodedBody.isBase64Body,
                pageOrigin: syncOrigin,
                pageReferer: currentFetchUrl,
                clientCookies: getClientCookiesSnapshot(),
                redirect: redirOpt
              }).then(function(r) {
                if (r && r.cookies) {
                  mergeVirtualCookies(r.cookies);
                }
                var bodyBytes = r.bodyBase64 ? base64ToUint8(r.bodyBase64) : new Uint8Array(0);
                var safeStatus = r.status >= 200 && r.status <= 599 ? r.status : 502;
                var noBodyStatus = safeStatus === 204 || safeStatus === 304 || safeStatus === 205;
                var respHeaders = new Headers();
                if (r.headers && typeof r.headers === 'object') {
                  Object.keys(r.headers).forEach(function(hk) {
                    try { respHeaders.set(hk, String(r.headers[hk])); } catch (e) {}
                  });
                }
                if (!respHeaders.has('content-type')) {
                  respHeaders.set('Content-Type', r.contentType || 'application/octet-stream');
                }
                return new Response(noBodyStatus ? null : bodyBytes, {
                  status: safeStatus,
                  headers: respHeaders
                });
              });
            });
          }
        }

        if (typeof input === 'string') {
          input = toRelayPath(input);
        } else if (isReqObj && typeof input.url === 'string') {
          var nextUrl = toRelayPath(input.url);
          if (nextUrl !== input.url) {
            input = new Request(nextUrl, input);
          }
        } else if (input && typeof input === 'object' && typeof input.href === 'string') {
          input = toRelayPath(input.href);
        }
        return origFetch.call(window, input, init);
      };
      window.fetch = safeFetch;
      if (typeof globalThis !== 'undefined') {
        try { globalThis.fetch = safeFetch; } catch (e) {}
      }
    }

    // Intercept XMLHttpRequest over encrypted RPC when E2EE is active
    var NativeXhr = window.XMLHttpRequest;
    var origXhrOpen = NativeXhr.prototype.open;
    var origXhrSetHeader = NativeXhr.prototype.setRequestHeader;
    var origXhrSend = NativeXhr.prototype.send;
    var origXhrAbort = NativeXhr.prototype.abort;

    NativeXhr.prototype.open = function(method, url) {
      this.__wsXhr = null;
      var rawXhrUrl = typeof url === 'string'
        ? url
        : (url && typeof url.href === 'string' ? url.href : '');
      if (rawXhrUrl && !isLocalOrSealed(rawXhrUrl)) {
        var absUrl = resolveFullUrl(rawXhrUrl);
        if (isEncrypted && rpcBridge && (absUrl.indexOf('http://') === 0 || absUrl.indexOf('https://') === 0)) {
          this.__wsXhr = {
            method: String(method || 'GET').toUpperCase(),
            url: absUrl,
            headers: {},
            aborted: false,
            readyState: 1,
            status: 0,
            statusText: '',
            responseType: this.responseType || '',
            responseText: '',
            response: null,
            contentType: '',
            respHeaders: {}
          };
          return;
        }
        arguments[1] = toRelayPath(rawXhrUrl);
      }
      return origXhrOpen.apply(this, arguments);
    };

    NativeXhr.prototype.setRequestHeader = function(name, value) {
      if (this.__wsXhr) {
        this.__wsXhr.headers[name] = String(value);
        return;
      }
      return origXhrSetHeader.apply(this, arguments);
    };

    NativeXhr.prototype.abort = function() {
      if (this.__wsXhr) {
        this.__wsXhr.aborted = true;
        return;
      }
      return origXhrAbort.apply(this, arguments);
    };

    NativeXhr.prototype.send = function(body) {
      var meta = this.__wsXhr;
      if (!meta) {
        return origXhrSend.apply(this, arguments);
      }
      var self = this;
      meta.responseType = self.responseType || '';

      try {
        Object.defineProperties(self, {
          readyState: { get: function() { return meta.readyState; }, configurable: true },
          status: { get: function() { return meta.status; }, configurable: true },
          statusText: { get: function() { return meta.statusText; }, configurable: true },
          responseText: { get: function() { return meta.responseText; }, configurable: true },
          response: { get: function() { return meta.response; }, configurable: true },
          responseURL: { get: function() { return meta.url; }, configurable: true },
          getResponseHeader: {
            value: function(h) {
              var hl = String(h || '').toLowerCase();
              if (meta.respHeaders && meta.respHeaders[hl] !== undefined) {
                return String(meta.respHeaders[hl]);
              }
              return hl === 'content-type' ? (meta.contentType || null) : null;
            },
            configurable: true
          },
          getAllResponseHeaders: {
            value: function() {
              var out = [];
              var seenCt = false;
              if (meta.respHeaders) {
                Object.keys(meta.respHeaders).forEach(function(k) {
                  if (k === 'content-type') seenCt = true;
                  out.push(k + ': ' + meta.respHeaders[k]);
                });
              }
              if (!seenCt && meta.contentType) {
                out.push('content-type: ' + meta.contentType);
              }
              return out.length ? (out.join('\\r\\n') + '\\r\\n') : '';
            },
            configurable: true
          }
        });
      } catch (e) {}

      serializeBodyAsync(meta.method !== 'GET' && meta.method !== 'HEAD' ? body : undefined, meta.headers)
        .then(function(encBody) {
          return rpcBridge(syncSid, 'rpc', meta.url, {
            method: meta.method,
            headers: meta.headers,
            body: encBody ? encBody.body : undefined,
            isBase64Body: encBody ? encBody.isBase64Body : false,
            pageOrigin: syncOrigin,
            pageReferer: currentFetchUrl,
            clientCookies: getClientCookiesSnapshot()
          });
        })
        .then(function(r) {
          if (meta.aborted) return;
          if (r && r.cookies) {
            mergeVirtualCookies(r.cookies);
          }
          var bytes = r.bodyBase64 ? base64ToUint8(r.bodyBase64) : new Uint8Array(0);
          meta.status = r.status || 200;
          meta.statusText = meta.status >= 200 && meta.status < 300 ? 'OK' : String(meta.status);
          meta.contentType = r.contentType || 'application/octet-stream';
          meta.respHeaders = r.headers || {};
          if (!meta.respHeaders['content-type']) {
            meta.respHeaders['content-type'] = meta.contentType;
          }

          var curRt = self.responseType || meta.responseType || '';
          if (curRt === 'arraybuffer') {
            meta.response = bytes.buffer;
          } else if (curRt === 'blob') {
            meta.response = new Blob([bytes], { type: meta.contentType });
          } else {
            var decodedText = '';
            try {
              decodedText = new TextDecoder().decode(bytes);
            } catch (err) {}
            meta.responseText = decodedText;
            if (curRt === 'json') {
              try { meta.response = JSON.parse(decodedText); } catch (err) { meta.response = null; }
            } else if (curRt === 'document' && typeof DOMParser !== 'undefined') {
              try {
                meta.response = new DOMParser().parseFromString(decodedText, 'text/html');
              } catch (err) {
                meta.response = null;
              }
            } else {
              meta.response = decodedText;
            }
          }

          meta.readyState = 4;
          var progEv;
          try {
            progEv = new ProgressEvent('progress', {
              lengthComputable: true,
              loaded: bytes.byteLength,
              total: bytes.byteLength
            });
          } catch (err) {
            progEv = new Event('progress');
          }
          self.dispatchEvent(progEv);
          if (typeof self.onprogress === 'function') self.onprogress(progEv);

          self.dispatchEvent(new Event('readystatechange'));
          if (typeof self.onreadystatechange === 'function') self.onreadystatechange(new Event('readystatechange'));
          self.dispatchEvent(new ProgressEvent('load'));
          if (typeof self.onload === 'function') self.onload(new ProgressEvent('load'));
          self.dispatchEvent(new ProgressEvent('loadend'));
          if (typeof self.onloadend === 'function') self.onloadend(new ProgressEvent('loadend'));
        })
        .catch(function() {
          if (meta.aborted) return;
          meta.readyState = 4;
          meta.status = 0;
          self.dispatchEvent(new Event('readystatechange'));
          self.dispatchEvent(new ProgressEvent('error'));
          if (typeof self.onerror === 'function') self.onerror(new ProgressEvent('error'));
          self.dispatchEvent(new ProgressEvent('loadend'));
        });
    };

    // Silence tracking beacons when tracker blocking enabled
    var origSendBeacon = navigator.sendBeacon;
    if (typeof origSendBeacon === 'function') {
      navigator.sendBeacon = function(url, data) {
        if (stripTrackers) return true;
        return origSendBeacon.call(this, typeof url === 'string' ? toRelayPath(url) : url, data);
      };
    }

    function applyBlobOrRelay(el, desc, rawVal, propKind) {
      if (isLocalOrSealed(rawVal)) {
        el.__wsPendingUrl = '';
        return desc.set.call(el, rawVal);
      }
      var abs = resolveFullUrl(rawVal.trim());
      if (propKind === 'media' || propKind === 'source') {
        el.__wsPendingUrl = abs;
        return desc.set.call(el, toRelayPath(rawVal));
      }
      if (propKind === 'iframe') {
        if (isEncrypted && rpcBridge && (abs.indexOf('http://') === 0 || abs.indexOf('https://') === 0)) {
          var ifGen = (el.__wsLoadGen || 0) + 1;
          el.__wsLoadGen = ifGen;
          el.__wsPendingUrl = abs;
          rpcBridge(syncSid, 'doc', abs).then(function(frameRes) {
            if (el.__wsLoadGen !== ifGen) return;
            if (frameRes && frameRes.frameUrl) {
              desc.set.call(el, frameRes.frameUrl);
            } else {
              desc.set.call(el, toRelayPath(rawVal));
            }
          }).catch(function() {
            if (el.__wsLoadGen === ifGen) {
              desc.set.call(el, toRelayPath(rawVal));
            }
          });
          return;
        }
        return desc.set.call(el, toRelayPath(rawVal));
      }

      if (
        isEncrypted &&
        rpcBridge &&
        (abs.indexOf('http://') === 0 || abs.indexOf('https://') === 0)
      ) {
        if (propKind === 'link') {
          var rel = String(el.rel || '').toLowerCase();
          if (rel.indexOf('preconnect') !== -1 || rel.indexOf('dns-prefetch') !== -1 || rel.indexOf('pingback') !== -1) {
            return;
          }
          if (
            (rel.indexOf('modulepreload') !== -1 || rel.indexOf('preload') !== -1) &&
            rel.indexOf('stylesheet') === -1 &&
            rel.indexOf('icon') === -1
          ) {
            return desc.set.call(el, toRelayPath(rawVal));
          }
        }
        var gen = (el.__wsLoadGen || 0) + 1;
        el.__wsLoadGen = gen;
        el.__wsPendingUrl = abs;
        rpcBridge(syncSid, 'blob', abs).then(function(r) {
          if (el.__wsLoadGen !== gen) return;
          if (!r || r.status >= 400 || !r.bodyBase64) {
            el.dispatchEvent(new Event('error'));
            return;
          }
          var bytes = base64ToUint8(r.bodyBase64);
          var mime = r.contentType || (propKind === 'script' ? 'application/javascript' : propKind === 'link' ? 'text/css' : 'application/octet-stream');
          if (
            propKind === 'script' &&
            String(el.type || '').toLowerCase() === 'module' &&
            location.origin &&
            location.origin !== 'null'
          ) {
            try {
              var modSrc = new TextDecoder().decode(bytes);
              var absModSrc = modSrc.replace(/(['"])(\\/(?:api\\/v1\\/cdn\\/(?:chunk\\?k=|edge\\/|hub\\/)|api\\/ws\\/(?:a\\?k=|o\\/|r\\/)))/g, '$1' + location.origin + '$2');
              if (absModSrc !== modSrc) {
                bytes = new TextEncoder().encode(absModSrc);
              }
            } catch (e) {}
          }
          var objUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
          desc.set.call(el, objUrl);
        }).catch(function() {
          if (el.__wsLoadGen === gen) {
            el.dispatchEvent(new Event('error'));
          }
        });
        return;
      }
      return desc.set.call(el, toRelayPath(rawVal));
    }

    function wrapDescriptor(Proto, prop, propKind) {
      if (!Proto) return;
      var desc = Object.getOwnPropertyDescriptor(Proto, prop);
      if (desc && desc.set && desc.configurable) {
        Object.defineProperty(Proto, prop, {
          get: function() {
            var cur = desc.get ? desc.get.call(this) : '';
            return this.__wsPendingUrl || cur || '';
          },
          set: function(val) {
            if (typeof val === 'string' && this.tagName !== 'A' && this.tagName !== 'AREA') {
              return applyBlobOrRelay(this, desc, val, propKind);
            }
            return desc.set.call(this, val);
          },
          configurable: true,
          enumerable: desc.enumerable
        });
      }
    }
    wrapDescriptor(HTMLScriptElement.prototype, 'src', 'script');
    wrapDescriptor(HTMLImageElement.prototype, 'src', 'img');
    wrapDescriptor(HTMLLinkElement.prototype, 'href', 'link');
    wrapDescriptor(HTMLIFrameElement.prototype, 'src', 'iframe');
    if (typeof HTMLSourceElement !== 'undefined') {
      wrapDescriptor(HTMLSourceElement.prototype, 'src', 'source');
    }
    if (typeof HTMLMediaElement !== 'undefined') {
      wrapDescriptor(HTMLMediaElement.prototype, 'src', 'media');
    }

    var imgSrcsetDesc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'srcset');
    if (imgSrcsetDesc && imgSrcsetDesc.set && imgSrcsetDesc.configurable) {
      Object.defineProperty(HTMLImageElement.prototype, 'srcset', {
        get: imgSrcsetDesc.get,
        set: function(val) {
          return imgSrcsetDesc.set.call(this, typeof val === 'string' ? rewriteSrcSetClient(val) : val);
        },
        configurable: true,
        enumerable: imgSrcsetDesc.enumerable
      });
    }

    var origSetAttr = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function(name, value) {
      var lowerName = String(name).toLowerCase();
      var tag = this.tagName;
      if (typeof value === 'string' && lowerName === 'srcset') {
        value = rewriteSrcSetClient(value);
      } else if (
        typeof value === 'string' &&
        tag !== 'A' &&
        tag !== 'AREA' &&
        (lowerName === 'src' || lowerName === 'poster' || (lowerName === 'href' && tag !== 'BASE'))
      ) {
        if (!isLocalOrSealed(value) && isEncrypted && rpcBridge) {
          if ((tag === 'IMG' || tag === 'SCRIPT' || tag === 'IFRAME') && lowerName === 'src') {
            this.src = value;
            return;
          }
          if (tag === 'LINK' && lowerName === 'href') {
            this.href = value;
            return;
          }
        }
        value = toRelayPath(value);
      }
      return origSetAttr.call(this, name, value);
    };

    var origPushState = history.pushState;
    history.pushState = function(state, title, url) {
      if (typeof url === 'string' && url.length > 0) {
        if (isEncrypted) {
          try {
            var resolved = new URL(unwrapInternalPath(url), currentFetchUrl);
            if (resolved.origin === syncOrigin) {
              currentFetchUrl = resolved.href;
              if (location.protocol === 'blob:') {
                notifyParentMeta();
                return;
              }
              url = (resolved.pathname || '/') + resolved.search + resolved.hash;
            } else if (url.indexOf('/') !== 0 && url.indexOf('#') !== 0 && url.indexOf('?') !== 0) {
              return;
            }
          } catch (e) {}
        } else {
          url = toRelayPath(url);
        }
      }
      if (location.protocol === 'blob:') {
        notifyParentMeta();
        return;
      }
      inHistoryCall = true;
      try {
        var res = origPushState.call(this, state, title, url);
        notifyParentMeta();
        return res;
      } finally {
        inHistoryCall = false;
      }
    };

    var origReplaceState = history.replaceState;
    history.replaceState = function(state, title, url) {
      if (typeof url === 'string' && url.length > 0) {
        if (isEncrypted) {
          try {
            var resolved = new URL(unwrapInternalPath(url), currentFetchUrl);
            if (resolved.origin === syncOrigin) {
              currentFetchUrl = resolved.href;
              if (location.protocol === 'blob:') {
                notifyParentMeta();
                return;
              }
              url = (resolved.pathname || '/') + resolved.search + resolved.hash;
            } else if (url.indexOf('/') !== 0 && url.indexOf('#') !== 0 && url.indexOf('?') !== 0) {
              return;
            }
          } catch (e) {}
        } else {
          url = toRelayPath(url);
        }
      }
      if (location.protocol === 'blob:') {
        notifyParentMeta();
        return;
      }
      inHistoryCall = true;
      try {
        var res = origReplaceState.call(this, state, title, url);
        notifyParentMeta();
        return res;
      } finally {
        inHistoryCall = false;
      }
    };

    window.open = function(url) {
      if (url) requestParentNav(resolveFullUrl(String(url)));
      return window;
    };
  } catch (e) {}

  // Upgrade any un-rewritten dynamic elements added via innerHTML or runtime <style>/FontFace rules
  try {
    var rewriteStyleCssUrls = function(css) {
      if (!css || typeof css !== 'string' || css.indexOf('url(') === -1) return css;
      return css.replace(/url\\(\\s*(['"]?)([^'")]+)\\1\\s*\\)/gi, function(m, q, u) {
        if (isLocalOrSealed(u)) return m;
        return 'url(' + q + toRelayPath(u) + q + ')';
      });
    };
    if (typeof window.FontFace === 'function') {
      var NativeFontFace = window.FontFace;
      window.FontFace = function(family, source, descriptors) {
        if (typeof source === 'string') {
          source = rewriteStyleCssUrls(source);
        }
        return descriptors !== undefined
          ? new NativeFontFace(family, source, descriptors)
          : new NativeFontFace(family, source);
      };
      window.FontFace.prototype = NativeFontFace.prototype;
    }
    var origAppendChild = Node.prototype.appendChild;
    var origInsertBefore = Node.prototype.insertBefore;
    var sanitizeStyleChild = function(node) {
      if (node && node.nodeType === 1 && node.tagName === 'STYLE' && node.textContent && node.textContent.indexOf('url(') !== -1) {
        var nextCss = rewriteStyleCssUrls(node.textContent);
        if (nextCss !== node.textContent) node.textContent = nextCss;
      }
    };
    Node.prototype.appendChild = function(child) {
      sanitizeStyleChild(child);
      return origAppendChild.call(this, child);
    };
    Node.prototype.insertBefore = function(newNode, refNode) {
      sanitizeStyleChild(newNode);
      return origInsertBefore.call(this, newNode, refNode);
    };
    var fixDynamicEl = function(node) {
      if (!node || node.nodeType !== 1) return;
      var t = node.tagName;
      if (t === 'STYLE') {
        sanitizeStyleChild(node);
        return;
      }
      if (t && t !== 'A' && t !== 'AREA') {
        var rawSrc = node.getAttribute && node.getAttribute('src');
        if (rawSrc && !isLocalOrSealed(rawSrc)) {
          node.setAttribute('src', rawSrc);
        }
        var rawSrcset = node.getAttribute && node.getAttribute('srcset');
        if (rawSrcset && rawSrcset.indexOf('/api/ws/') === -1 && rawSrcset.indexOf('/api/v1/cdn/') === -1) {
          node.setAttribute('srcset', rewriteSrcSetClient(rawSrcset));
        }
        if (t === 'LINK') {
          var rawHref = node.getAttribute && node.getAttribute('href');
          if (rawHref && !isLocalOrSealed(rawHref)) {
            node.setAttribute('href', rawHref);
          }
        }
      }
    };
    var domObs = new MutationObserver(function(muts) {
      for (var mi = 0; mi < muts.length; mi++) {
        var added = muts[mi].addedNodes;
        for (var ai = 0; ai < added.length; ai++) {
          var n = added[ai];
          fixDynamicEl(n);
          if (n.querySelectorAll) {
            var kids = n.querySelectorAll('img[src],img[srcset],script[src],iframe[src],link[href],source[src],source[srcset],video[src],audio[src],style');
            for (var ki = 0; ki < kids.length; ki++) fixDynamicEl(kids[ki]);
          }
        }
      }
    });
    if (document.documentElement) {
      domObs.observe(document.documentElement, { childList: true, subtree: true });
    }
  } catch (e) {}

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', notifyParentMeta);
  } else {
    notifyParentMeta();
  }
  window.addEventListener('load', notifyParentMeta);

  try {
    var titleTimer = null;
    var obs = new MutationObserver(function() {
      if (titleTimer) clearTimeout(titleTimer);
      titleTimer = setTimeout(notifyParentMeta, 120);
    });
    if (document.head) {
      obs.observe(document.head, { childList: true, subtree: true, characterData: true });
    }
  } catch (e) {}

  function requestParentNewTab(targetUrl) {
    var cleanTarget = unwrapRedirectUrl(targetUrl);
    try {
      var navHost = topBrowserWin || hostWindow;
      if (navHost && navHost !== window) {
        navHost.postMessage({ type: 'ws_new_tab', url: cleanTarget }, '*');
        return;
      }
    } catch (err) {}
    requestParentNav(cleanTarget);
  }

  window.addEventListener('popstate', notifyParentMeta);
  window.addEventListener('hashchange', notifyParentMeta);

  document.addEventListener('auxclick', function(e) {
    if (e.button !== 1) return;
    var el = e.target;
    while (el && el.tagName !== 'A' && el !== document.body && el !== document.documentElement) {
      el = el.parentElement;
    }
    if (!el || el.tagName !== 'A') return;
    var rawHref = el.getAttribute('href');
    if (!rawHref || /^\\s*javascript:/i.test(rawHref) || rawHref.charAt(0) === '#') return;
    e.preventDefault();
    e.stopPropagation();
    requestParentNewTab(resolveFullUrl(rawHref));
  }, true);

  document.addEventListener('click', function(e) {
    if (e.button && e.button !== 0) return;
    var el = e.target;
    while (el && el.tagName !== 'A' && el !== document.body && el !== document.documentElement) {
      el = el.parentElement;
    }
    if (!el || el.tagName !== 'A') return;
    if (el.getAttribute('data-ws-skip-nav') === '1') return;

    var rawHref = el.getAttribute('href');
    if (!rawHref || /^\\s*javascript:/i.test(rawHref)) return;

    if (el.hasAttribute('download')) {
      if (rawHref.indexOf('blob:') === 0 || rawHref.indexOf('data:') === 0) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      var dlRelayUrl = toRelayPath(rawHref);
      var dlTrigger = document.createElement('a');
      dlTrigger.href = dlRelayUrl;
      dlTrigger.setAttribute('download', el.getAttribute('download') || '');
      dlTrigger.setAttribute('data-ws-skip-nav', '1');
      dlTrigger.style.display = 'none';
      (document.body || document.documentElement).appendChild(dlTrigger);
      dlTrigger.click();
      setTimeout(function() {
        if (dlTrigger.parentNode) dlTrigger.parentNode.removeChild(dlTrigger);
      }, 200);
      return;
    }

    if (rawHref.charAt(0) === '#') {
      e.preventDefault();
      var frag = rawHref.slice(1);
      if (!frag) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      var anchorEl = document.getElementById(frag) || document.getElementsByName(frag)[0];
      if (!anchorEl) {
        try {
          var decodedFrag = decodeURIComponent(frag);
          anchorEl = document.getElementById(decodedFrag) || document.getElementsByName(decodedFrag)[0];
        } catch (err) {}
      }
      if (anchorEl && typeof anchorEl.scrollIntoView === 'function') {
        anchorEl.scrollIntoView({ behavior: 'smooth' });
      }
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();

    var fullUrl = resolveFullUrl(rawHref);
    var targetAttr = (el.getAttribute('target') || '').toLowerCase();
    if (targetAttr === '_blank' || e.ctrlKey || e.metaKey || e.shiftKey) {
      requestParentNewTab(fullUrl);
    } else {
      requestParentNav(fullUrl);
    }
  }, true);

  function handleFormSubmit(form, submitter) {
    var method = (
      (submitter && submitter.getAttribute && submitter.getAttribute('formmethod')) ||
      form.getAttribute('method') ||
      form.method ||
      'GET'
    ).toUpperCase();
    var rawAction =
      (submitter && submitter.getAttribute && submitter.getAttribute('formaction')) ||
      form.getAttribute('action') ||
      currentFetchUrl;
    var resolvedAction = unwrapInternalPath(resolveFullUrl(rawAction));

    if (method === 'GET') {
      var formData = new FormData(form);
      if (submitter && submitter.name) {
        formData.append(submitter.name, submitter.value || '');
      }
      var params = new URLSearchParams();
      for (var pair of formData.entries()) {
        if (typeof pair[1] === 'string') {
          params.append(pair[0], pair[1]);
        }
      }
      var baseActionUrl = new URL(resolvedAction, currentFetchUrl);
      if (baseActionUrl.pathname === '/search') {
        ['start', 'ved', 'ei', 'sa', 'sxsrf', 'sca_esv', 'iflsig', 'uact', 'gs_lp', 'oq', 'aqs', 'sourceid'].forEach(function(p) {
          baseActionUrl.searchParams.delete(p);
        });
      }
      params.forEach(function(v, k) {
        if (['ved', 'ei', 'iflsig', 'sca_esv', 'sxsrf', 'gs_lp', 'aqs', 'uact'].indexOf(k) !== -1) return;
        if (k === 'q' && !v.trim()) return;
        baseActionUrl.searchParams.set(k, v);
      });
      if (baseActionUrl.pathname === '/search' && !baseActionUrl.searchParams.get('q')) {
        return false;
      }
      requestParentNav(baseActionUrl.href);
      return true;
    }

    if (isEncrypted && rpcBridge && (resolvedAction.indexOf('http://') === 0 || resolvedAction.indexOf('https://') === 0)) {
      var fd = new FormData(form);
      if (submitter && submitter.name) {
        fd.append(submitter.name, submitter.value || '');
      }
      var enctype = String(
        (submitter && submitter.getAttribute && submitter.getAttribute('formenctype')) ||
        form.getAttribute('enctype') ||
        'application/x-www-form-urlencoded'
      ).toLowerCase();
      var formHdrs = {};
      var bodyPromise;
      var hasFileEntry = false;
      fd.forEach(function(val) {
        if (typeof File !== 'undefined' && val instanceof File && val.size > 0) hasFileEntry = true;
      });
      if (enctype.indexOf('multipart/form-data') !== -1 || hasFileEntry) {
        bodyPromise = serializeBodyAsync(fd, formHdrs);
      } else {
        var urlParams = new URLSearchParams();
        fd.forEach(function(val, key) {
          if (typeof val === 'string') urlParams.append(key, val);
        });
        bodyPromise = serializeBodyAsync(urlParams, formHdrs);
      }

      Promise.resolve(bodyPromise).then(function(encBody) {
        return rpcBridge(syncSid, 'form_post', resolvedAction, {
          method: method,
          headers: formHdrs,
          body: encBody ? encBody.body : undefined,
          isBase64Body: encBody ? encBody.isBase64Body : false,
          pageOrigin: syncOrigin,
          pageReferer: currentFetchUrl,
          clientCookies: getClientCookiesSnapshot()
        });
      }).then(function(resPayload) {
        if (resPayload && resPayload.html) {
          var hostTarget = topBrowserWin || hostWindow;
          if (hostTarget && hostTarget !== window) {
            hostTarget.postMessage({ type: 'ws_form_result', payload: resPayload }, '*');
          } else {
            document.open();
            document.write(resPayload.html);
            document.close();
          }
        }
      }).catch(function() {});
      return true;
    }

    if (!isEncrypted && form.setAttribute) {
      form.setAttribute('action', toRelayPath(resolvedAction));
    }
    return false;
  }

  document.addEventListener('keydown', function(e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
      var target = e.target;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT') && target.name === 'q' && target.form) {
        if (handleFormSubmit(target.form, null)) {
          e.preventDefault();
          e.stopPropagation();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        }
      }
    }
  }, true);

  document.addEventListener('submit', function(e) {
    var form = e.target;
    if (!form || form.tagName !== 'FORM') return;
    if (e.defaultPrevented) return;
    if (handleFormSubmit(form, e.submitter || null)) {
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
    }
  }, false);

  try {
    var origFormSubmit = HTMLFormElement.prototype.submit;
    HTMLFormElement.prototype.submit = function() {
      if (handleFormSubmit(this, null)) return;
      return origFormSubmit.call(this);
    };
    if (typeof HTMLFormElement.prototype.requestSubmit === 'function') {
      var origRequestSubmit = HTMLFormElement.prototype.requestSubmit;
      HTMLFormElement.prototype.requestSubmit = function(submitter) {
        if (handleFormSubmit(this, submitter || null)) return;
        return origRequestSubmit.call(this, submitter);
      };
    }
  } catch (e) {}

  try {
    if (window.navigation && typeof window.navigation.addEventListener === 'function') {
      window.navigation.addEventListener('navigate', function(e) {
        if (inHistoryCall || !e || e.navigationType === 'reload' || e.navigationType === 'replace' || e.hashChange || !e.destination || !e.destination.url) return;
        var dest = String(e.destination.url);
        if (
          dest.indexOf('blob:') === 0 ||
          dest.indexOf('javascript:') === 0 ||
          dest.indexOf('data:') === 0 ||
          dest.indexOf('#') === 0 ||
          dest.split('#')[0] === location.href.split('#')[0]
        ) {
          return;
        }
        var unwrappedDest = unwrapInternalPath(dest);
        if (
          unwrappedDest.indexOf('http://') === 0 ||
          unwrappedDest.indexOf('https://') === 0 ||
          dest.indexOf(location.origin + '/search') === 0 ||
          dest.indexOf(location.origin + '/url?') === 0
        ) {
          var fullTarget = resolveFullUrl(
            dest.indexOf(location.origin + '/') === 0 && syncOrigin
              ? syncOrigin + dest.slice(location.origin.length)
              : dest
          );
          if (e.cancelable) e.preventDefault();
          requestParentNav(fullTarget);
        }
      });
    }
  } catch (e) {}
})();
</script>`;
  }



  function normalizeCookieDomain(rawDomain: string | undefined, requestHost: string): string {
    if (!rawDomain) return requestHost.toLowerCase();
    const clean = rawDomain.trim().replace(/^\.+/, '').toLowerCase();
    return clean || requestHost.toLowerCase();
  }

  function cookieDomainMatches(cookieDomain: string, requestHost: string): boolean {
    const cd = cookieDomain.replace(/^\.+/, '').toLowerCase();
    const rh = requestHost.toLowerCase();
    return rh === cd || rh.endsWith(`.${cd}`);
  }

  function collectMatchingCookiesMap(
    jarMap: Map<string, Map<string, CookieEntry>> | undefined,
    urlObj: URL,
    explicitBucket?: string
  ): Map<string, CookieEntry> {
    const merged = new Map<string, CookieEntry>();
    if (!jarMap) return merged;
    if (explicitBucket) {
      const bJar = jarMap.get(explicitBucket);
      if (bJar) {
        bJar.forEach((v, k) => merged.set(k, v));
      }
    } else {
      const reqHost = urlObj.hostname.toLowerCase();
      const entries = Array.from(jarMap.entries()).filter(([dom]) => {
        if (dom === 'google_legacy' || dom === 'google_home') return false;
        return cookieDomainMatches(dom, reqHost);
      });
      entries.sort((a, b) => a[0].length - b[0].length);
      for (const [, subJar] of entries) {
        subJar.forEach((v, k) => merged.set(k, v));
      }
    }
    return merged;
  }

  function getCookieHeaderForUrl(
    jarMap: Map<string, Map<string, CookieEntry>> | undefined,
    urlObj: URL,
    explicitBucket?: string
  ): string {
    const merged = collectMatchingCookiesMap(jarMap, urlObj, explicitBucket);
    return Array.from(merged.entries())
      .map(([k, entry]) => `${k}=${entry.value}`)
      .join('; ');
  }

  function getClientVisibleCookiesForUrl(
    jarMap: Map<string, Map<string, CookieEntry>> | undefined,
    urlObj: URL,
    explicitBucket?: string
  ): Record<string, string> {
    const merged = collectMatchingCookiesMap(jarMap, urlObj, explicitBucket);
    const out: Record<string, string> = {};
    merged.forEach((entry, k) => {
      if (!entry.httpOnly) {
        out[k] = entry.value;
      }
    });
    return out;
  }

  function mergeClientCookiesForUrl(
    jarMap: Map<string, Map<string, CookieEntry>> | undefined,
    urlObj: URL,
    clientCookies?: Record<string, string>
  ) {
    if (!jarMap || !clientCookies || typeof clientCookies !== 'object') return;
    const reqHost = urlObj.hostname.toLowerCase();
    const existing = collectMatchingCookiesMap(jarMap, urlObj);
    let hostJar = jarMap.get(reqHost);
    for (const [k, v] of Object.entries(clientCookies)) {
      if (!k || typeof v !== 'string') continue;
      const cur = existing.get(k);
      if (cur && cur.httpOnly) continue;
      if (cur && cur.value === v) continue;
      if (!hostJar) {
        hostJar = new Map<string, CookieEntry>();
        jarMap.set(reqHost, hostJar);
      }
      hostJar.set(k, { value: v, httpOnly: false });
    }
  }

  function storeSetCookiesForUrl(
    jarMap: Map<string, Map<string, CookieEntry>> | undefined,
    urlObj: URL,
    headers: Headers,
    explicitBucket?: string
  ) {
    if (!jarMap) return;
    const getSetCookieFn = (headers as any).getSetCookie;
    let setCookies: string[] =
      typeof getSetCookieFn === 'function' ? getSetCookieFn.call(headers) : [];
    if (!setCookies.length) {
      const single = headers.get('set-cookie');
      if (single) setCookies = [single];
    }
    if (!setCookies.length) return;
    const reqHost = urlObj.hostname.toLowerCase();

    for (const line of setCookies) {
      const parts = line.split(';');
      const pair = parts[0] || '';
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const val = pair.slice(eq + 1).trim();
      if (!name) continue;
      const httpOnly = /;\s*httponly\b/i.test(line);

      let bucketKey = explicitBucket;
      if (!bucketKey) {
        let domainAttr: string | undefined;
        for (let i = 1; i < parts.length; i++) {
          const attr = parts[i].trim();
          if (/^domain=/i.test(attr)) {
            domainAttr = attr.slice(7).trim();
            break;
          }
        }
        const normDom = normalizeCookieDomain(domainAttr, reqHost);
        bucketKey = cookieDomainMatches(normDom, reqHost) ? normDom : reqHost;
      }

      let jar = jarMap.get(bucketKey);
      if (!jar) {
        if (jarMap.size > 160) {
          const oldestDom = jarMap.keys().next().value;
          if (oldestDom) jarMap.delete(oldestDom);
        }
        jar = new Map<string, CookieEntry>();
        jarMap.set(bucketKey, jar);
      }
      if (val === '' || /max-age=0\b/i.test(line) || /expires=Thu,\s*01\s*Jan\s*1970/i.test(line)) {
        jar.delete(name);
      } else {
        jar.set(name, { value: val, httpOnly });
        if (jar.size > 200) {
          const oldestKey = jar.keys().next().value;
          if (oldestKey) jar.delete(oldestKey);
        }
      }
    }
  }

  function mergeCookieHeaders(baseCookie: string | undefined, overrideCookie: string | undefined): string {
    const map = new Map<string, string>();
    for (const src of [baseCookie, overrideCookie]) {
      if (!src) continue;
      for (const part of src.split(';')) {
        const trimmed = part.trim();
        if (!trimmed) continue;
        const eq = trimmed.indexOf('=');
        if (eq <= 0) continue;
        map.set(trimmed.slice(0, eq).trim(), trimmed.slice(eq + 1).trim());
      }
    }
    return Array.from(map.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  const UA_DESKTOP_POOL = [
    UA_CHROME,
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:134.0) Gecko/20100101 Firefox/134.0',
  ];

  const UA_MOBILE_POOL = [
    UA_MOBILE,
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1',
  ];

  function applyPlatformUpstreamHeaders(
    targetParsed: URL,
    headers: Record<string, string>,
    jarMap?: Map<string, Map<string, CookieEntry>>
  ) {
    const h = targetParsed.hostname.toLowerCase();
    const isTikTokCdn =
      h === 'tiktok.com' ||
      h.endsWith('.tiktok.com') ||
      h.endsWith('.tiktokcdn.com') ||
      h.endsWith('.tiktokcdn-us.com') ||
      h.endsWith('.tiktokcdn-eu.com') ||
      h.endsWith('.tiktokv.com') ||
      h.endsWith('.muscdn.com') ||
      h.endsWith('.ibytedtos.com');
    const isInstaCdn = h === 'instagram.com' || h.endsWith('.instagram.com') || h.endsWith('.cdninstagram.com');
    const isFbCdn = h === 'facebook.com' || h.endsWith('.facebook.com') || h.endsWith('.fbcdn.net');

    if (isTikTokCdn) {
      headers.Referer = 'https://www.tiktok.com/';
      headers.Origin = 'https://www.tiktok.com';
      const ttCookie = getCookieHeaderForUrl(jarMap, new URL('https://www.tiktok.com/'));
      if (ttCookie) {
        const existing = headers.Cookie || headers.cookie;
        delete headers.cookie;
        headers.Cookie = mergeCookieHeaders(existing, ttCookie);
      }
    } else if (isInstaCdn) {
      headers.Referer = 'https://www.instagram.com/';
      headers.Origin = 'https://www.instagram.com';
    } else if (isFbCdn) {
      headers.Referer = 'https://www.facebook.com/';
      headers.Origin = 'https://www.facebook.com';
    }
  }

  async function fetchViaConfiguredHttpProxy(
    targetUrl: string,
    proxyUrlStr: string,
    init: RequestInit
  ): Promise<Response> {
    const proxyParsed = new URL(proxyUrlStr);
    const targetParsed = new URL(targetUrl);
    const proxyHost = proxyParsed.hostname;
    const proxyPort = Number(proxyParsed.port || (proxyParsed.protocol === 'https:' ? 443 : 80));
    const targetPort = Number(targetParsed.port || (targetParsed.protocol === 'https:' ? 443 : 80));
    const proxyAuth =
      proxyParsed.username || proxyParsed.password
        ? `Basic ${Buffer.from(`${decodeURIComponent(proxyParsed.username)}:${decodeURIComponent(proxyParsed.password)}`).toString('base64')}`
        : '';

    const rawBody =
      init.body === undefined || init.body === null
        ? undefined
        : Buffer.isBuffer(init.body)
          ? init.body
          : typeof init.body === 'string'
            ? Buffer.from(init.body, 'utf8')
            : init.body instanceof Uint8Array
              ? Buffer.from(init.body)
              : Buffer.from(await new Response(init.body).arrayBuffer());

    const sendOverSocket = (sock: net.Socket | tls.TLSSocket): Promise<Response> =>
      new Promise((resolve, reject) => {
        const headers: Record<string, string> = {};
        if (init.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers)) {
          for (const [k, v] of Object.entries(init.headers)) {
            headers[k] = String(v);
          }
        }
        headers['Accept-Encoding'] = 'identity';
        if (rawBody && !headers['Content-Length'] && !headers['content-length']) {
          headers['Content-Length'] = String(rawBody.byteLength);
        }
        const transport = targetParsed.protocol === 'https:' ? https : http;
        const req = transport.request(
          {
            hostname: targetParsed.hostname,
            port: targetPort,
            path: `${targetParsed.pathname}${targetParsed.search}`,
            method: init.method || 'GET',
            headers,
            createConnection: () => sock,
          },
          (inRes) => {
            const chunks: Buffer[] = [];
            inRes.on('data', (c: Buffer) => chunks.push(c));
            inRes.on('end', () => {
              const outHdrs = new Headers();
              for (const [hk, hv] of Object.entries(inRes.headers)) {
                if (hv === undefined) continue;
                if (Array.isArray(hv)) {
                  hv.forEach((v) => outHdrs.append(hk, v));
                } else {
                  outHdrs.set(hk, hv);
                }
              }
              resolve(
                new Response(Buffer.concat(chunks), {
                  status: inRes.statusCode || 200,
                  statusText: inRes.statusMessage || '',
                  headers: outHdrs,
                })
              );
            });
            inRes.on('error', reject);
          }
        );
        req.on('error', reject);
        if (rawBody) req.write(rawBody);
        req.end();
      });

    const connectReq =
      proxyParsed.protocol === 'https:'
        ? tls.connect({ host: proxyHost, port: proxyPort, servername: proxyHost })
        : net.connect({ host: proxyHost, port: proxyPort });

    return new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = (err: Error) => {
        if (settled) return;
        settled = true;
        if (init.signal) init.signal.removeEventListener('abort', onAbort);
        try { connectReq.destroy(); } catch {}
        reject(err);
      };
      connectReq.on('error', cleanup);

      const onAbort = () => cleanup(new Error('Upstream proxy request aborted'));
      if (init.signal) {
        if (init.signal.aborted) return onAbort();
        init.signal.addEventListener('abort', onAbort, { once: true });
      }

      const sendConnect = () => {
        const authLine = proxyAuth ? `Proxy-Authorization: ${proxyAuth}\r\n` : '';
        connectReq.write(
          `CONNECT ${targetParsed.hostname}:${targetPort} HTTP/1.1\r\nHost: ${targetParsed.hostname}:${targetPort}\r\n${authLine}\r\n`
        );
      };

      if (proxyParsed.protocol === 'https:') {
        connectReq.once('secureConnect', sendConnect);
      } else {
        connectReq.once('connect', sendConnect);
      }

      let buf = '';
      const onData = (chunk: Buffer) => {
        buf += chunk.toString('latin1');
        const idx = buf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        connectReq.off('data', onData);
        const statusLine = buf.slice(0, buf.indexOf('\r\n'));
        if (!/HTTP\/1\.[01]\s+200\b/i.test(statusLine)) {
          return cleanup(new Error(`Upstream proxy CONNECT failed: ${statusLine}`));
        }
        const transportSock: net.Socket | tls.TLSSocket =
          targetParsed.protocol === 'https:'
            ? tls.connect({ socket: connectReq, servername: targetParsed.hostname })
            : connectReq;

        sendOverSocket(transportSock)
          .then((r) => {
            if (!settled) {
              settled = true;
              if (init.signal) init.signal.removeEventListener('abort', onAbort);
              resolve(r);
            }
          })
          .catch(cleanup);
      };
      connectReq.on('data', onData);
    });
  }

  async function fetchWithResilience(
    targetUrl: string,
    init: RequestInit,
    opts?: { mobileMode?: boolean; rotateUa?: boolean }
  ): Promise<Response> {
    const method = (init.method || 'GET').toUpperCase();
    const isIdempotent = method === 'GET' || method === 'HEAD';
    const maxAttempts = isIdempotent ? 3 : 1;
    const proxyUrl = (process.env.UPSTREAM_PROXY_URL || process.env.HTTPS_PROXY || '').trim();
    const parsed = new URL(targetUrl);
    const isGv = parsed.hostname.endsWith('.googlevideo.com');
    const uaPool = opts?.mobileMode ? UA_MOBILE_POOL : UA_DESKTOP_POOL;

    let lastErr: any = null;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (init.signal?.aborted) {
        throw new Error('Aborted');
      }
      const attemptHeaders: Record<string, string> = {};
      if (init.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers)) {
        Object.assign(attemptHeaders, init.headers);
      }
      if (attempt > 0 && opts?.rotateUa !== false && !isGv) {
        attemptHeaders['User-Agent'] = uaPool[attempt % uaPool.length];
      }
      try {
        const res = proxyUrl
          ? await fetchViaConfiguredHttpProxy(targetUrl, proxyUrl, { ...init, headers: attemptHeaders })
          : await fetch(targetUrl, { ...init, headers: attemptHeaders });

        if (
          isIdempotent &&
          attempt < maxAttempts - 1 &&
          (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504 || (res.status === 403 && !isGv))
        ) {
          await res.body?.cancel().catch(() => {});
          await new Promise((r) => setTimeout(r, 180 * (attempt + 1)));
          continue;
        }
        return res;
      } catch (err: any) {
        lastErr = err;
        if (init.signal?.aborted || attempt >= maxAttempts - 1) {
          throw err;
        }
        await new Promise((r) => setTimeout(r, 180 * (attempt + 1)));
      }
    }
    throw lastErr || new Error('Upstream fetch failed');
  }

  async function fetchUpstreamWithCookies(
    targetUrl: string,
    init: {
      method: string;
      headers: Record<string, string>;
      body?: BodyInit;
      redirectMode?: 'follow' | 'manual' | 'error';
      signal?: AbortSignal;
      rotateUa?: boolean;
      mobileMode?: boolean;
    },
    jarMap?: Map<string, Map<string, CookieEntry>>,
    explicitBucket?: string
  ): Promise<{ response: Response; finalUrl: string }> {
    let curUrl = targetUrl;
    let curMethod = (init.method || 'GET').toUpperCase();
    let curBody: BodyInit | undefined =
      curMethod !== 'GET' && curMethod !== 'HEAD' ? init.body : undefined;
    const baseHeaders: Record<string, string> = { ...init.headers };

    for (let hop = 0; hop < 10; hop++) {
      const parsedCur = new URL(curUrl);
      const jarCookie = getCookieHeaderForUrl(jarMap, parsedCur, explicitBucket);
      const hopHeaders: Record<string, string> = { ...baseHeaders };
      applyPlatformUpstreamHeaders(parsedCur, hopHeaders, jarMap);
      if (curMethod === 'GET' || curMethod === 'HEAD') {
        for (const k of Object.keys(hopHeaders)) {
          const kl = k.toLowerCase();
          if (kl === 'content-type' || kl === 'content-length') {
            delete hopHeaders[k];
          }
        }
      }
      const explicitCookie = hopHeaders.Cookie || hopHeaders.cookie;
      delete hopHeaders.cookie;
      const mergedCookie = mergeCookieHeaders(explicitCookie, jarCookie);
      if (mergedCookie) {
        hopHeaders.Cookie = mergedCookie;
      }

      const res = await fetchWithResilience(
        curUrl,
        {
          method: curMethod,
          headers: hopHeaders,
          body: curBody,
          redirect: 'manual',
          signal: init.signal || AbortSignal.timeout(45000),
        },
        { mobileMode: init.mobileMode, rotateUa: init.rotateUa }
      );

      storeSetCookiesForUrl(jarMap, parsedCur, res.headers, explicitBucket);

      if (init.redirectMode === 'manual') {
        return { response: res, finalUrl: curUrl };
      }

      const loc = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && loc) {
        if (init.redirectMode === 'error') {
          throw new Error('Upstream redirect disallowed');
        }
        const nextUrl = new URL(loc, parsedCur.href).href;
        if (res.status === 301 || res.status === 302 || res.status === 303) {
          if (curMethod !== 'GET' && curMethod !== 'HEAD') {
            curMethod = 'GET';
            curBody = undefined;
          }
        }
        curUrl = nextUrl;
        continue;
      }

      return { response: res, finalUrl: res.url || curUrl };
    }

    throw new Error('Too many redirects');
  }

  async function fetchWithCookieJar(
    targetUrl: string,
    overrideUa?: string,
    sessionCookieJar?: Map<string, Map<string, CookieEntry>>,
    mobileMode = false
  ): Promise<{ status: number; finalUrl: string; html: string }> {
    const parsedTarget = new URL(targetUrl);
    const bareHost = parsedTarget.hostname.replace(/^www\./, '').toLowerCase();
    const isGoogleHost = bareHost === 'google.com' || bareHost.startsWith('google.');

    // Keep Google's legacy SERP vs home jars isolated, and share domain-suffix jars everywhere else
    const explicitGoogleBucket = isGoogleHost
      ? parsedTarget.pathname.startsWith('/search') || parsedTarget.searchParams.get('gbv') === '1'
        ? 'google_legacy'
        : 'google_home'
      : undefined;

    const transientJar = sessionCookieJar || new Map<string, Map<string, CookieEntry>>();

    let ua = overrideUa;
    if (!ua) {
      if (isGoogleHost && parsedTarget.pathname.startsWith('/search')) {
        ua = UA_OPERA;
      } else {
        ua = mobileMode ? UA_MOBILE : UA_CHROME;
      }
    }

    let cur = targetUrl;
    let hops = 0;
    let lastStatus = 0;
    let lastHtml = '';

    while (hops < 10) {
      const curParsed = new URL(cur);
      const cookieHeader = getCookieHeaderForUrl(transientJar, curParsed, explicitGoogleBucket);

      const reqHeaders: Record<string, string> = {
        'User-Agent': ua,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Sec-CH-UA-Mobile': mobileMode ? '?1' : '?0',
        Referer: `${curParsed.origin}/`,
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      };
      applyPlatformUpstreamHeaders(curParsed, reqHeaders, transientJar);

      const res = await fetchWithResilience(
        cur,
        {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(35000),
          headers: reqHeaders,
        },
        { mobileMode, rotateUa: !overrideUa }
      );

      lastStatus = res.status;
      storeSetCookiesForUrl(transientJar, curParsed, res.headers, explicitGoogleBucket);

      const loc = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && loc) {
        const lowerLoc = loc.toLowerCase();
        if (
          isGoogleHost &&
          (lowerLoc.includes('accounts.google.com') ||
            lowerLoc.includes('servicelogin') ||
            lowerLoc.includes('signin') ||
            lowerLoc.includes('/sorry/'))
        ) {
          lastStatus = res.status;
          cur = new URL(loc, curParsed.origin).href;
          break;
        }
        cur = new URL(loc, curParsed.origin).href;
        hops++;
        continue;
      }

      lastHtml = await res.text();

      // Handle Google meta-refresh redirect notice
      if (isGoogleHost && (lastHtml.includes('/sorry/') || lastHtml.includes('enablejs'))) {
        const redirectMatch =
          lastHtml.match(/href="([^"]*\/webhp[^"]*)"/i) ||
          lastHtml.match(/<meta[^>]*http-equiv=["']?refresh["']?[^>]*content=["']?[^"'>]*url=([^"'\s>]+)/i);
        if (redirectMatch && redirectMatch[1] && hops < 9) {
          const rawDest = redirectMatch[1].replace(/&amp;/g, '&');
          if (rawDest && !rawDest.startsWith('/==')) {
            cur = new URL(rawDest, curParsed.origin).href;
            hops++;
            continue;
          }
        }
      }

      break;
    }

    return { status: lastStatus, finalUrl: cur, html: lastHtml };
  }

  function buildYouTubeProxyFetcher(
    jarMap?: Map<string, Map<string, CookieEntry>>,
    isMobile = false
  ) {
    const sessionJar = jarMap || new Map<string, Map<string, CookieEntry>>();
    return async (
      url: string,
      init?: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number }
    ) => {
      const method = (init?.method || 'GET').toUpperCase();
      const headers = {
        'User-Agent': isMobile ? UA_MOBILE : UA_CHROME,
        'Accept-Language': 'en-US,en;q=0.9',
        DNT: '1',
        'Sec-GPC': '1',
        ...(init?.headers || {}),
      };
      const { response, finalUrl } = await fetchUpstreamWithCookies(
        url,
        {
          method,
          headers,
          body: init?.body,
          signal: init?.timeoutMs ? AbortSignal.timeout(init.timeoutMs) : undefined,
          rotateUa: false,
          mobileMode: isMobile,
        },
        sessionJar
      );
      return {
        response,
        finalUrl,
        text: () => response.text(),
        json: () => response.json(),
        status: response.status,
      };
    };
  }

  function buildSocialProxyFetcher(
    jarMap?: Map<string, Map<string, CookieEntry>>,
    isMobile = false
  ) {
    const sessionJar = jarMap || new Map<string, Map<string, CookieEntry>>();
    return async (url: string, init?: SocialFetcherInit): Promise<SocialFetcherResponse> => {
      const method = (init?.method || 'GET').toUpperCase();
      const headers = {
        'User-Agent': isMobile ? UA_MOBILE : UA_CHROME,
        'Accept-Language': 'en-US,en;q=0.9',
        DNT: '1',
        'Sec-GPC': '1',
        ...(init?.headers || {}),
      };
      const { response, finalUrl } = await fetchUpstreamWithCookies(
        url,
        {
          method,
          headers,
          body: init?.body,
          signal: init?.timeoutMs ? AbortSignal.timeout(init.timeoutMs) : undefined,
          mobileMode: isMobile,
        },
        sessionJar
      );
      return {
        response,
        finalUrl,
        text: () => response.text(),
        json: () => response.json(),
        status: response.status,
      };
    };
  }

  async function fetchHtmlFollowingUnwraps(
    initialUrl: string,
    strictHttps: boolean,
    stripTrackers: boolean,
    session?: SyncSession
  ): Promise<{
    html: string;
    finalUrl: string;
    status: number;
    upstreamBlocked: boolean;
    upgradedHttps: boolean;
    strippedTrackers: number;
  }> {
    const { cleanUrl, upgraded: initUpgraded, strippedCount: initStripped } = normalizeUpstreamTargetUrl(
      initialUrl,
      strictHttps,
      stripTrackers
    );
    let upgraded = initUpgraded;
    let strippedCount = initStripped;
    const isMobile = Boolean(session?.mobileMode);

    // Fast clean ad-free Stealth YouTube, Social (TikTok/IG/FB) & Clean Google Search Engine interception
    try {
      const preParsed = new URL(cleanUrl);
      if (isYouTubePageUrl(preParsed)) {
        const ytRes = await buildStealthYouTubeHtml(
          preParsed,
          isMobile,
          buildYouTubeProxyFetcher(session?.cookieJar, isMobile)
        );
        if (ytRes) {
          return {
            html: ytRes.html,
            finalUrl: ytRes.finalUrl,
            status: ytRes.status,
            upstreamBlocked: false,
            upgradedHttps: upgraded,
            strippedTrackers: strippedCount,
          };
        }
      }
      if (isSocialProxyPageUrl(preParsed)) {
        const scRes = await buildStealthSocialHtml(
          preParsed,
          isMobile,
          buildSocialProxyFetcher(session?.cookieJar, isMobile),
          { enableHeadlessFallback: true }
        );
        if (scRes) {
          return {
            html: scRes.html,
            finalUrl: scRes.finalUrl,
            status: scRes.status,
            upstreamBlocked: false,
            upgradedHttps: upgraded,
            strippedTrackers: strippedCount,
          };
        }
      }
      if (isCleanGooglePageRequest(preParsed)) {
        const q = (preParsed.searchParams.get('q') || '').trim();
        if (preParsed.pathname === '/search' && q) {
          preParsed.searchParams.delete('gbv');
          preParsed.searchParams.delete('igu');
          const gHtml = await buildCleanGoogleSearchHtml(preParsed);
          return {
            html: gHtml,
            finalUrl: preParsed.href,
            status: 200,
            upstreamBlocked: false,
            upgradedHttps: upgraded,
            strippedTrackers: strippedCount,
          };
        }
        return {
          html: buildCleanGoogleHomeHtml(),
          finalUrl: 'https://www.google.com/webhp',
          status: 200,
          upstreamBlocked: false,
          upgradedHttps: upgraded,
          strippedTrackers: strippedCount,
        };
      }
    } catch {
      // fall through to normal fetch
    }

    let resData = await fetchWithCookieJar(cleanUrl, undefined, session?.cookieJar, isMobile);
    let finalDestinationUrl = resData.finalUrl || cleanUrl;
    let html = resData.html;
    let status = resData.status;
    let finalParsed = new URL(finalDestinationUrl);

    if (finalParsed.hostname.endsWith('bing.com') && finalParsed.pathname === '/ck/a') {
      const match = html.match(/var\s+u\s*=\s*"([^"]+)"/);
      if (match && match[1]) {
        const target = match[1]
          .replace(/\\u002f/gi, '/')
          .replace(/\\x([0-9a-fA-F]{2})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
        const resolved = normalizeUpstreamTargetUrl(
          new URL(target, finalParsed.origin).href,
          strictHttps,
          stripTrackers
        );
        upgraded = upgraded || resolved.upgraded;
        strippedCount += resolved.strippedCount;
        resData = await fetchWithCookieJar(resolved.cleanUrl, undefined, session?.cookieJar, isMobile);
        finalDestinationUrl = resData.finalUrl || resolved.cleanUrl;
        html = resData.html;
        status = resData.status;
        finalParsed = new URL(finalDestinationUrl);
      }
    }

    if (isYouTubePageUrl(finalParsed)) {
      const ytRes = await buildStealthYouTubeHtml(
        finalParsed,
        isMobile,
        buildYouTubeProxyFetcher(session?.cookieJar, isMobile)
      ).catch(() => null);
      if (ytRes) {
        return {
          html: ytRes.html,
          finalUrl: ytRes.finalUrl,
          status: ytRes.status,
          upstreamBlocked: false,
          upgradedHttps: upgraded,
          strippedTrackers: strippedCount,
        };
      }
    }
    if (isSocialProxyPageUrl(finalParsed)) {
      const scRes = await buildStealthSocialHtml(
        finalParsed,
        isMobile,
        buildSocialProxyFetcher(session?.cookieJar, isMobile),
        { enableHeadlessFallback: true }
      ).catch(() => null);
      if (scRes) {
        return {
          html: scRes.html,
          finalUrl: scRes.finalUrl,
          status: scRes.status,
          upstreamBlocked: false,
          upgradedHttps: upgraded,
          strippedTrackers: strippedCount,
        };
      }
    }

    if (
      strictHttps &&
      finalParsed.protocol === 'http:' &&
      finalParsed.hostname !== 'localhost' &&
      finalParsed.hostname !== '127.0.0.1'
    ) {
      finalParsed.protocol = 'https:';
      upgraded = true;
      finalDestinationUrl = finalParsed.href;
    }

    const reqParsed = new URL(cleanUrl);
    const reqIsGoogle =
      reqParsed.hostname.replace(/^www\./, '').toLowerCase() === 'google.com' ||
      reqParsed.hostname.toLowerCase().includes('google.');
    const isGoogleHost =
      finalParsed.hostname.replace(/^www\./, '').toLowerCase() === 'google.com' ||
      finalParsed.hostname.toLowerCase().includes('google.') ||
      reqIsGoogle;

    const lowerDest = finalDestinationUrl.toLowerCase();
    const lowerHtml = html.toLowerCase();

    let upstreamBlocked =
      status === 429 ||
      (status === 403 && isGoogleHost) ||
      (status >= 300 && status < 400 && isGoogleHost) ||
      lowerDest.includes('accounts.google.com') ||
      lowerDest.includes('servicelogin') ||
      lowerDest.includes('signin') ||
      /google\.[^/]+\/sorry/i.test(finalDestinationUrl) ||
      html.includes('httpservice/retry/enablejs') ||
      lowerHtml.includes('having trouble accessing google search') ||
      lowerHtml.includes('trouble accessing google search') ||
      html.includes("browser isn't supported anymore") ||
      lowerHtml.includes('sign in - google accounts') ||
      lowerHtml.includes('use your google account') ||
      lowerHtml.includes('sign in to google') ||
      lowerHtml.includes('accounts.google.com');

    // When Google's datacenter WAF blocks encrypted server-side search requests,
    // cleanly synthesize a live encrypted Google Search SERP under google.com instead of redirecting away
    if (upstreamBlocked && reqIsGoogle) {
      if (reqParsed.pathname === '/search' && reqParsed.searchParams.get('q')) {
        reqParsed.searchParams.delete('gbv');
        reqParsed.searchParams.delete('igu');
        html = await buildCleanGoogleSearchHtml(reqParsed);
        finalDestinationUrl = reqParsed.href;
        status = 200;
        upstreamBlocked = false;
      } else {
        html = buildCleanGoogleHomeHtml();
        finalDestinationUrl = 'https://www.google.com/webhp';
        status = 200;
        upstreamBlocked = false;
      }
    }

    return {
      html,
      finalUrl: finalDestinationUrl,
      status,
      upstreamBlocked,
      upgradedHttps: upgraded,
      strippedTrackers: strippedCount,
    };
  }

  // Protocol v4 (512-Bit Encryption + 100-Char Key) & v3 Sync Multiplexer
  interface SyncMuxRequest {
    op?: 'doc' | 'rpc' | 'blob' | 'ws_seal' | 'form_post' | 'noop';
    url?: string;
    strictHttps?: boolean;
    stripTrackers?: boolean;
    blockWebRTC?: boolean;
    mobileMode?: boolean;
    packetPadding?: boolean;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    isBase64Body?: boolean;
    pageOrigin?: string;
    pageReferer?: string;
    clientCookies?: Record<string, string>;
    redirect?: 'follow' | 'manual' | 'error';
  }

  async function processSyncMuxRequest(
    sess: SyncSession,
    requestData: SyncMuxRequest
  ): Promise<{ httpError?: number; payload?: Record<string, unknown>; errorMsg?: string }> {
    const op = requestData.op || 'doc';

    if (op === 'noop') {
      return {
        payload: {
          ok: true,
          ts: Date.now(),
        },
      };
    }

    if (op === 'ws_seal') {
      const rawWs = String(requestData.url || '').trim();
      let parsedWs: URL;
      try {
        parsedWs = new URL(rawWs);
      } catch {
        return { httpError: 400, errorMsg: 'Invalid WebSocket URL' };
      }
      if (parsedWs.protocol === 'http:') parsedWs.protocol = 'ws:';
      if (parsedWs.protocol === 'https:') parsedWs.protocol = 'wss:';
      if (parsedWs.protocol !== 'ws:' && parsedWs.protocol !== 'wss:') {
        return { httpError: 400, errorMsg: 'Invalid WebSocket protocol' };
      }
      if (
        sess.strictHttps &&
        parsedWs.protocol === 'ws:' &&
        parsedWs.hostname !== 'localhost' &&
        parsedWs.hostname !== '127.0.0.1'
      ) {
        parsedWs.protocol = 'wss:';
      }
      const sealed = sealAssetToken(sess, parsedWs.href);
      webTrafficService.record({
        url: parsedWs.href,
        method: 'WS',
        mode: 'e2ee',
        kind: 'websocket',
        statusCode: 101,
        blocked: false,
        title: `WebSocket (${parsedWs.hostname})`,
        clientId: sess.clientId,
        username: sess.username,
        ipAddress: sess.ipAddress,
      });
      return {
        payload: {
          token: `${sess.sid}.${sealed}`,
        },
      };
    }

    if (op === 'doc') {
      const strictHttps = requestData.strictHttps !== false;
      const stripTrackers = requestData.stripTrackers !== false;
      const blockWebRTC = requestData.blockWebRTC !== false;
      sess.strictHttps = strictHttps;
      sess.stripTrackers = stripTrackers;
      if (typeof requestData.mobileMode === 'boolean') {
        sess.mobileMode = requestData.mobileMode;
      }
      if (typeof requestData.packetPadding === 'boolean') {
        sess.packetPadding = requestData.packetPadding;
      }

      const {
        html: rawHtml,
        finalUrl,
        upstreamBlocked,
        upgradedHttps,
        strippedTrackers,
      } = await fetchHtmlFollowingUnwraps(String(requestData.url || ''), strictHttps, stripTrackers, sess);

      const baseUrl = new URL(finalUrl);
      const pageId = crypto.randomBytes(12).toString('base64url');
      sess.pageOrigins.set(pageId, baseUrl.origin);
      if (sess.pageOrigins.size > 80) {
        const oldest = sess.pageOrigins.keys().next().value;
        if (oldest) sess.pageOrigins.delete(oldest);
      }

      const bareHost = baseUrl.hostname.replace(/^www\./, '').toLowerCase();
      const isComplexSpaOrSubpath =
        baseUrl.pathname !== '/' ||
        baseUrl.search.length > 0 ||
        isYouTubePageUrl(baseUrl) ||
        (bareHost === 'duckduckgo.com' && baseUrl.search.includes('q=')) ||
        /<script\b[^>]*(?:type\s*=\s*["']?module|src\s*=)/i.test(rawHtml) ||
        /__reactRouterManifest|__NEXT_DATA__|__remixContext|webpack|rbxcdn|poki|jamango/i.test(rawHtml);

      const finalPath = `${baseUrl.pathname || '/'}${baseUrl.search || ''}${baseUrl.hash || ''}`;
      const originSeals = collectPageOriginSeals(rawHtml, baseUrl, sess);
      const initialCookies = getClientVisibleCookiesForUrl(sess.cookieJar, baseUrl);

      let rewrittenHtml = prioritizeHeadStylesheets(
        rewriteHtmlForProxy(rawHtml, baseUrl, sess)
      );
      const injectedScript = buildInjectedViewportScript(finalUrl, null, {
        sid: sess.sid,
        pageId,
        origin: baseUrl.origin,
        originSeals,
        initialCookies,
        blockWebRTC,
        stripTrackers,
        mobileMode: sess.mobileMode,
      });

      if (/<head(\s[^>]*)?>/i.test(rewrittenHtml)) {
        rewrittenHtml = rewrittenHtml.replace(/<head(\s[^>]*)?>/i, (m) => `${m}${injectedScript}`);
      } else {
        rewrittenHtml = injectedScript + rewrittenHtml;
      }

      const titleMatch = rewrittenHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const extractedTitle = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : bareHost;

      webTrafficService.record({
        url: finalUrl,
        method: 'GET',
        mode: 'e2ee',
        kind: 'page',
        statusCode: upstreamBlocked ? 403 : 200,
        blocked: Boolean(upstreamBlocked),
        title: extractedTitle,
        clientId: sess.clientId,
        username: sess.username,
        ipAddress: sess.ipAddress,
      });

      const sha512 = crypto.createHash('sha512').update(rewrittenHtml, 'utf8').digest('hex');
      const sha256 = crypto.createHash('sha256').update(rewrittenHtml, 'utf8').digest('hex');

      return {
        payload: {
          pageId,
          html: rewrittenHtml,
          finalUrl,
          finalSearch: isComplexSpaOrSubpath ? baseUrl.search || '' : '',
          finalPath: isComplexSpaOrSubpath ? finalPath : '',
          title: extractedTitle,
          sha256,
          sha512,
          strippedTrackers,
          upgradedHttps,
          needsSearchPath: isComplexSpaOrSubpath,
          upstreamBlocked,
        },
      };
    }

    if (op === 'form_post') {
      const strictHttps = requestData.strictHttps !== undefined ? requestData.strictHttps !== false : sess.strictHttps;
      const stripTrackers = requestData.stripTrackers !== undefined ? requestData.stripTrackers !== false : sess.stripTrackers;
      const blockWebRTC = requestData.blockWebRTC !== false;
      const { cleanUrl, upgraded, strippedCount } = normalizeUpstreamTargetUrl(
        String(requestData.url || ''),
        strictHttps,
        stripTrackers
      );
      const parsed = new URL(cleanUrl);
      if (requestData.clientCookies) {
        mergeClientCookiesForUrl(sess.cookieJar, parsed, requestData.clientCookies);
      }

      let safePageOrigin = parsed.origin;
      if (typeof requestData.pageOrigin === 'string') {
        try {
          const po = new URL(requestData.pageOrigin);
          if (po.protocol === 'http:' || po.protocol === 'https:') safePageOrigin = po.origin;
        } catch {}
      }
      let safePageReferer = `${parsed.origin}/`;
      if (typeof requestData.pageReferer === 'string') {
        try {
          const pr = new URL(requestData.pageReferer);
          if (pr.protocol === 'http:' || pr.protocol === 'https:') safePageReferer = pr.href;
        } catch {}
      }

      const method = (requestData.method || 'POST').toUpperCase();
      const upstreamHeaders: Record<string, string> = {
        'User-Agent': getSessionUserAgent(sess),
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Sec-CH-UA-Mobile': sess.mobileMode ? '?1' : '?0',
        Origin: safePageOrigin,
        Referer: safePageReferer,
      };
      if (requestData.headers) {
        for (const [k, v] of Object.entries(requestData.headers)) {
          const kl = k.toLowerCase();
          if (kl === 'content-type' || kl === 'authorization' || kl.startsWith('x-')) {
            upstreamHeaders[k] = String(v);
          }
        }
      }

      let upstreamBody: BodyInit | undefined;
      if (method !== 'GET' && method !== 'HEAD' && requestData.body !== undefined) {
        upstreamBody = requestData.isBase64Body
          ? Buffer.from(requestData.body, 'base64')
          : requestData.body;
      }

      const { response: upstreamRes, finalUrl } = await fetchUpstreamWithCookies(
        cleanUrl,
        {
          method,
          headers: upstreamHeaders,
          body: upstreamBody,
          signal: AbortSignal.timeout(45000),
        },
        sess.cookieJar
      );

      const baseUrl = new URL(finalUrl);
      const rawHtml = await upstreamRes.text();
      const pageId = crypto.randomBytes(12).toString('base64url');
      sess.pageOrigins.set(pageId, baseUrl.origin);
      if (sess.pageOrigins.size > 80) {
        const oldest = sess.pageOrigins.keys().next().value;
        if (oldest) sess.pageOrigins.delete(oldest);
      }

      const bareHost = baseUrl.hostname.replace(/^www\./, '').toLowerCase();
      const isComplexSpaOrSubpath =
        baseUrl.pathname !== '/' ||
        baseUrl.search.length > 0 ||
        /<script\b[^>]*(?:type\s*=\s*["']?module|src\s*=)/i.test(rawHtml) ||
        /__reactRouterManifest|__NEXT_DATA__|__remixContext|webpack|rbxcdn|poki|jamango/i.test(rawHtml);

      const finalPath = `${baseUrl.pathname || '/'}${baseUrl.search || ''}${baseUrl.hash || ''}`;
      const originSeals = collectPageOriginSeals(rawHtml, baseUrl, sess);
      const initialCookies = getClientVisibleCookiesForUrl(sess.cookieJar, baseUrl);

      let rewrittenHtml = prioritizeHeadStylesheets(
        rewriteHtmlForProxy(rawHtml, baseUrl, sess)
      );
      const injectedScript = buildInjectedViewportScript(finalUrl, null, {
        sid: sess.sid,
        pageId,
        origin: baseUrl.origin,
        originSeals,
        initialCookies,
        blockWebRTC,
        stripTrackers,
        mobileMode: sess.mobileMode,
      });

      if (/<head(\s[^>]*)?>/i.test(rewrittenHtml)) {
        rewrittenHtml = rewrittenHtml.replace(/<head(\s[^>]*)?>/i, (m) => `${m}${injectedScript}`);
      } else {
        rewrittenHtml = injectedScript + rewrittenHtml;
      }

      const titleMatch = rewrittenHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const extractedTitle = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : bareHost;
      webTrafficService.record({
        url: finalUrl,
        method,
        mode: 'e2ee',
        kind: 'form',
        statusCode: upstreamRes.status,
        blocked: false,
        title: extractedTitle,
        clientId: sess.clientId,
        username: sess.username,
        ipAddress: sess.ipAddress,
      });
      const sha512 = crypto.createHash('sha512').update(rewrittenHtml, 'utf8').digest('hex');
      const sha256 = crypto.createHash('sha256').update(rewrittenHtml, 'utf8').digest('hex');

      return {
        payload: {
          pageId,
          html: rewrittenHtml,
          finalUrl,
          finalSearch: isComplexSpaOrSubpath ? baseUrl.search || '' : '',
          finalPath: isComplexSpaOrSubpath ? finalPath : '',
          title: extractedTitle,
          sha256,
          sha512,
          strippedTrackers: strippedCount,
          upgradedHttps: upgraded,
          needsSearchPath: isComplexSpaOrSubpath,
          upstreamBlocked: false,
        },
      };
    }

    // Dynamic subresource RPC ('rpc') or binary asset blob ('blob')
    const { cleanUrl } = normalizeUpstreamTargetUrl(
      String(requestData.url || ''),
      sess.strictHttps,
      sess.stripTrackers
    );
    const parsed = new URL(cleanUrl);
    const method = op === 'blob' ? 'GET' : (requestData.method || 'GET').toUpperCase();
    if (op === 'rpc' && requestData.clientCookies) {
      mergeClientCookiesForUrl(sess.cookieJar, parsed, requestData.clientCookies);
    }
    const cookieHeader = getCookieHeaderForUrl(sess.cookieJar, parsed);

    let safePageOrigin = '';
    if (typeof requestData.pageOrigin === 'string') {
      try {
        const po = new URL(requestData.pageOrigin);
        if (po.protocol === 'http:' || po.protocol === 'https:') {
          safePageOrigin = po.origin;
        }
      } catch {}
    }
    let safePageReferer = '';
    if (typeof requestData.pageReferer === 'string') {
      try {
        const pr = new URL(requestData.pageReferer);
        if (pr.protocol === 'http:' || pr.protocol === 'https:') {
          safePageReferer = pr.href;
        }
      } catch {}
    }

    const gvClient = parsed.hostname.endsWith('.googlevideo.com') ? parsed.searchParams.get('c') : null;
    const gvUserAgent =
      gvClient === 'ANDROID_VR'
        ? 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip'
        : gvClient === 'IOS'
          ? 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X; en_US)'
          : gvClient === 'ANDROID'
            ? 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip'
            : getSessionUserAgent(sess);

    const upstreamHeaders: Record<string, string> = {
      'User-Agent': gvUserAgent,
      Accept: requestData.headers?.Accept || requestData.headers?.accept || '*/*',
      'Accept-Language': 'en-US,en;q=0.9',
      'Sec-CH-UA-Mobile': sess.mobileMode ? '?1' : '?0',
      Referer:
        parsed.hostname === 'links.duckduckgo.com'
          ? 'https://duckduckgo.com/'
          : parsed.hostname.endsWith('.googlevideo.com')
            ? 'https://www.youtube.com/'
            : safePageReferer || `${parsed.origin}/`,
      ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    };
    applyPlatformUpstreamHeaders(parsed, upstreamHeaders, sess.cookieJar);
    if (op === 'rpc') {
      if (method !== 'GET' && method !== 'HEAD') {
        upstreamHeaders.Origin = safePageOrigin || parsed.origin;
      } else if (safePageOrigin && safePageOrigin !== parsed.origin) {
        upstreamHeaders.Origin = safePageOrigin;
      }
      if (requestData.headers) {
        for (const [k, v] of Object.entries(requestData.headers)) {
          const kl = k.toLowerCase();
          if (
            kl === 'content-type' ||
            kl === 'accept' ||
            kl === 'authorization' ||
            kl === 'range' ||
            kl === 'if-none-match' ||
            kl === 'if-modified-since' ||
            kl.startsWith('x-')
          ) {
            upstreamHeaders[k] = String(v);
          }
        }
      }
    }

    const hasSensitiveReqHdr =
      Boolean(cookieHeader) ||
      Boolean(upstreamHeaders.authorization || upstreamHeaders.Authorization || upstreamHeaders.range || upstreamHeaders.Range || upstreamHeaders['if-none-match'] || upstreamHeaders['if-modified-since']);
    const canCacheStatic =
      method === 'GET' && !hasSensitiveReqHdr && isCacheableStaticAssetUrl(parsed);
    const cacheKey = `${sess.mobileMode ? 'm' : 'd'}|${cleanUrl}`;

    if (canCacheStatic) {
      let cached = getCachedStaticAsset(cacheKey);
      if (!cached) {
        let inflight = staticAssetInFlight.get(cacheKey);
        if (!inflight) {
          inflight = (async (): Promise<CachedStaticAsset | null> => {
            const upstreamRes = await fetchWithResilience(
              cleanUrl,
              {
                method: 'GET',
                headers: upstreamHeaders,
                redirect: 'follow',
                signal: AbortSignal.timeout(45000),
              },
              { mobileMode: sess.mobileMode }
            );
            const finalUpstreamUrl = new URL(upstreamRes.url || cleanUrl);
            let ct = upstreamRes.headers.get('content-type') || 'application/octet-stream';
            const lowerPath = finalUpstreamUrl.pathname.toLowerCase();
            if (lowerPath.endsWith('.wasm')) {
              ct = 'application/wasm';
            } else if ((lowerPath.endsWith('.js') || lowerPath.endsWith('.mjs')) && ct.includes('octet-stream')) {
              ct = 'application/javascript; charset=utf-8';
            }
            const getSetCookieFn = (upstreamRes.headers as any).getSetCookie;
            const setCookies: string[] =
              typeof getSetCookieFn === 'function' ? getSetCookieFn.call(upstreamRes.headers) : [];
            const cc = (upstreamRes.headers.get('cache-control') || '').toLowerCase();
            const isCss = ct.includes('text/css');
            const isJs = isJavaScriptResponse(ct, finalUpstreamUrl);
            const rawBuf = Buffer.from(await upstreamRes.arrayBuffer());
            const respHdrs: Record<string, string> = {};
            upstreamRes.headers.forEach((val, key) => {
              const kl = key.toLowerCase();
              if (
                kl === 'content-type' ||
                kl === 'content-range' ||
                kl === 'accept-ranges' ||
                kl === 'etag' ||
                kl === 'last-modified' ||
                kl === 'cache-control' ||
                kl === 'content-disposition' ||
                kl === 'location' ||
                kl === 'set-auth-token' ||
                kl === 'access-control-expose-headers' ||
                kl.startsWith('x-')
              ) {
                respHdrs[kl] = val;
              }
            });
            respHdrs['content-type'] = ct;
            const entry: CachedStaticAsset = {
              finalUrl: finalUpstreamUrl.href,
              status: upstreamRes.status,
              contentType: ct,
              rawText: isCss || isJs ? rawBuf.toString('utf8') : undefined,
              rawBuffer: isCss || isJs ? undefined : rawBuf,
              headers: respHdrs,
              createdAt: Date.now(),
              size: rawBuf.byteLength,
            };
            if (
              upstreamRes.status === 200 &&
              setCookies.length === 0 &&
              !cc.includes('no-store') &&
              !cc.includes('private') &&
              rawBuf.byteLength <= STATIC_CACHE_MAX_ITEM_BYTES
            ) {
              setCachedStaticAsset(cacheKey, entry);
            }
            return entry;
          })().finally(() => {
            staticAssetInFlight.delete(cacheKey);
          });
          staticAssetInFlight.set(cacheKey, inflight);
        }
        cached = await inflight;
      }
      if (cached) {
        const finalCachedUrl = new URL(cached.finalUrl);
        let bodyBytes: Buffer;
        if (cached.contentType.includes('text/css') && cached.rawText !== undefined) {
          bodyBytes = Buffer.from(rewriteCssUrls(cached.rawText, finalCachedUrl, sess), 'utf8');
        } else if (isJavaScriptResponse(cached.contentType, finalCachedUrl) && cached.rawText !== undefined) {
          bodyBytes = Buffer.from(
            rewriteJsForProxy(cached.rawText, finalCachedUrl, sess, {
              rewriteImports: true,
              rewriteWorkers: true,
            }),
            'utf8'
          );
        } else {
          bodyBytes = cached.rawBuffer || Buffer.alloc(0);
        }
        webTrafficService.record({
          url: cached.finalUrl,
          method,
          mode: 'e2ee',
          kind: op === 'blob' ? 'asset' : cached.contentType.includes('json') ? 'api' : 'asset',
          statusCode: cached.status,
          blocked: false,
          title: finalCachedUrl.hostname,
          clientId: sess.clientId,
          username: sess.username,
          ipAddress: sess.ipAddress,
        });
        return {
          payload: {
            status: cached.status,
            contentType: cached.contentType,
            headers: { ...cached.headers, 'content-type': cached.contentType },
            bodyBase64: bodyBytes.toString('base64'),
          },
        };
      }
    }

    let upstreamBody: BodyInit | undefined;
    if (method !== 'GET' && method !== 'HEAD' && requestData.body !== undefined) {
      upstreamBody = requestData.isBase64Body
        ? Buffer.from(requestData.body, 'base64')
        : requestData.body;
    }

    const { response: upstreamRes, finalUrl: resolvedFinalUrl } = await fetchUpstreamWithCookies(
      cleanUrl,
      {
        method,
        headers: upstreamHeaders,
        body: upstreamBody,
        redirectMode: op === 'rpc' ? requestData.redirect || 'follow' : 'follow',
        signal: AbortSignal.timeout(45000),
      },
      sess.cookieJar
    );

    const finalUpstreamUrl = new URL(resolvedFinalUrl || cleanUrl);

    let contentType = upstreamRes.headers.get('content-type') || 'application/octet-stream';
    const lowerPath = finalUpstreamUrl.pathname.toLowerCase();
    if (lowerPath.endsWith('.wasm')) {
      contentType = 'application/wasm';
    } else if ((lowerPath.endsWith('.js') || lowerPath.endsWith('.mjs')) && contentType.includes('octet-stream')) {
      contentType = 'application/javascript; charset=utf-8';
    }

    let bodyBytes: Buffer;
    if (method === 'HEAD' || upstreamRes.status === 204 || upstreamRes.status === 304) {
      bodyBytes = Buffer.alloc(0);
    } else if (contentType.includes('text/css')) {
      const css = await upstreamRes.text();
      bodyBytes = Buffer.from(rewriteCssUrls(css, finalUpstreamUrl, sess), 'utf8');
    } else if (isJavaScriptResponse(contentType, finalUpstreamUrl)) {
      const js = await upstreamRes.text();
      bodyBytes = Buffer.from(
        rewriteJsForProxy(js, finalUpstreamUrl, sess, {
          rewriteImports: true,
          rewriteWorkers: true,
        }),
        'utf8'
      );
    } else if (isHlsManifestResponse(contentType, finalUpstreamUrl)) {
      const m3u8 = await upstreamRes.text();
      bodyBytes = Buffer.from(rewriteHlsManifest(m3u8, finalUpstreamUrl, sess), 'utf8');
    } else {
      bodyBytes = Buffer.from(await upstreamRes.arrayBuffer());
    }

    const safeRespHeaders: Record<string, string> = {};
    upstreamRes.headers.forEach((val, key) => {
      const kl = key.toLowerCase();
      if (
        kl === 'content-type' ||
        kl === 'content-range' ||
        kl === 'accept-ranges' ||
        kl === 'etag' ||
        kl === 'last-modified' ||
        kl === 'cache-control' ||
        kl === 'content-disposition' ||
        kl === 'location' ||
        kl === 'set-auth-token' ||
        kl === 'access-control-expose-headers' ||
        kl.startsWith('x-')
      ) {
        safeRespHeaders[kl] = val;
      }
    });
    safeRespHeaders['content-type'] = contentType;

    webTrafficService.record({
      url: finalUpstreamUrl.href,
      method,
      mode: 'e2ee',
      kind:
        op === 'blob'
          ? 'asset'
          : contentType.includes('text/html')
            ? 'page'
            : contentType.includes('json') || op === 'rpc'
              ? 'api'
              : 'asset',
      statusCode: upstreamRes.status,
      blocked: false,
      title: finalUpstreamUrl.hostname,
      clientId: sess.clientId,
      username: sess.username,
      ipAddress: sess.ipAddress,
    });

    return {
      payload: {
        status: upstreamRes.status,
        contentType,
        headers: safeRespHeaders,
        bodyBase64: bodyBytes.toString('base64'),
        finalUrl: finalUpstreamUrl.href,
        cookies:
          op === 'rpc' ? getClientVisibleCookiesForUrl(sess.cookieJar, finalUpstreamUrl) : undefined,
      },
    };
  }

  async function handleTelemetryBatch(req: express.Request, res: express.Response) {
    if (Buffer.isBuffer(req.body)) {
      let dec: { sess: SyncSession; seq: number; flags: number; data: SyncMuxRequest };
      try {
        dec = decryptPacketV4<SyncMuxRequest>(req.body, 'c2s');
      } catch (err: any) {
        if (err?.message === 'UNAUTHORIZED_SESSION') {
          return res.status(401).end();
        }
        return res.status(400).end();
      }
      dec.sess.lastUsedAt = Date.now();
      dec.sess.packetPadding = (dec.flags & 1) === 1;
      const batchIdentity = extractTrafficIdentityFromRequest(req, {
        clientId: dec.sess.clientId,
        username: dec.sess.username,
        ipAddress: extractClientIp(req),
      });
      if (batchIdentity.clientId !== 'anonymous') dec.sess.clientId = batchIdentity.clientId;
      if (batchIdentity.username !== 'Guest') dec.sess.username = batchIdentity.username;
      if (batchIdentity.ipAddress !== 'unknown') dec.sess.ipAddress = batchIdentity.ipAddress;

      try {
        const result = await processSyncMuxRequest(dec.sess, dec.data);
        if (result.httpError) {
          return res.status(result.httpError).end();
        }
        const outBuf = encryptPacketV4(dec.sess, 's2c', dec.seq, result.payload);
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Cache-Control', 'no-store');
        return res.send(outBuf);
      } catch (err: any) {
        const errBuf = encryptPacketV4(dec.sess, 's2c', dec.seq, {
          error: err?.message || 'Batch sync failed',
        });
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Cache-Control', 'no-store');
        return res.status(500).send(errBuf);
      }
    }

    const sid = req.body?.s || req.body?.sid;
    const { q, r, iv, ct } = req.body || {};
    const sess = typeof sid === 'string' ? syncSessions.get(sid) : undefined;
    if (!sess) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    sess.lastUsedAt = Date.now();

    const seq = Number(q);
    let requestData: SyncMuxRequest;
    try {
      requestData = decryptDualLayer<SyncMuxRequest>(sess, 'c2s', seq, r, iv, ct);
    } catch {
      return res.status(400).json({ error: 'Invalid encrypted request' });
    }

    try {
      const result = await processSyncMuxRequest(sess, requestData);
      if (result.httpError) {
        return res.status(result.httpError).json({ error: result.errorMsg || 'Bad request' });
      }
      const encryptedResponse = encryptDualLayer(sess, 's2c', seq, {
        ...result.payload,
        _pad: randomPad(96, 288),
      });
      return res.json(encryptedResponse);
    } catch (err: any) {
      return res.status(500).json({ error: err.message || 'Sync request failed' });
    }
  }
  app.post('/api/v1/telemetry/batch', handleTelemetryBatch);
  app.post('/api/ws/s', handleTelemetryBatch);

  // Same-origin SPA/module frame shell hydrating encrypted HTML with accurate in-RAM path/search
  function handleCdnViewFrame(req: express.Request, res: express.Response) {
    const { sid, pageId } = req.params;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    res.removeHeader('X-Frame-Options');
    return res.send(`<!doctype html>
<html>
  <head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><script>
    (function() {
      try {
        var origPM = (Object.prototype.hasOwnProperty.call(window, 'postMessage') && typeof window.postMessage === 'function' ? window.postMessage : null) || (Window.prototype && Window.prototype.postMessage);
        if (typeof origPM === 'function') {
          window.__WS_NATIVE_PM__ = origPM;
          var safePM = function(msg, targetOrigin, transfer) {
            var nextOpt = targetOrigin;
            var safeOrigin = '*';
            try { if (this && this.location && this.location.origin && this.location.origin !== 'null') safeOrigin = this.location.origin; } catch (e) {}
            if (typeof targetOrigin === 'string' && /^https?:\\/\\//i.test(targetOrigin)) nextOpt = safeOrigin;
            else if (targetOrigin && typeof targetOrigin === 'object' && typeof targetOrigin.targetOrigin === 'string' && /^https?:\\/\\//i.test(targetOrigin.targetOrigin)) {
              nextOpt = Object.assign({}, targetOrigin, { targetOrigin: safeOrigin });
            }
            return transfer !== undefined ? origPM.call(this, msg, nextOpt, transfer) : origPM.call(this, msg, nextOpt);
          };
          safePM.__wsPatched = true;
          try { Object.defineProperty(window, 'postMessage', { value: safePM, writable: true, configurable: true, enumerable: true }); } catch (e) { window.postMessage = safePM; }
        }
      } catch (e) {}
    })();
  </script></head>
  <body>
    <script>
      (function() {
        function mountPayload() {
          try {
            var consumer = null;
            var p = window.parent;
            for (var i = 0; i < 10 && p; i++) {
              if (p.__WS_SYNC__) {
                consumer = p.__WS_SYNC__;
                break;
              }
              if (p === p.parent) break;
              p = p.parent;
            }
            var payload = consumer ? consumer(${JSON.stringify(sid)}, ${JSON.stringify(pageId)}) : null;
            if (!payload) {
              document.body.innerHTML = '<div style="font-family:sans-serif;padding:2rem;color:#94a3b8;background:#090d16;height:100vh;">Session state unavailable. Reload to retry.</div>';
              return;
            }
            var targetPath = payload.finalPath || (payload.finalSearch ? location.pathname + payload.finalSearch : '');
            if (targetPath) {
              try {
                history.replaceState(null, '', targetPath);
              } catch (e) {}
            }
            document.open();
            document.write(payload.html);
            document.close();
          } catch (err) {
            document.body.innerText = 'Viewport mount error';
          }
        }
        if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', function() { setTimeout(mountPayload, 0); });
        } else {
          setTimeout(mountPayload, 0);
        }
      })();
    </script>
  </body>
</html>`);
  }
  app.get('/api/v1/cdn/view/:sid/:pageId', handleCdnViewFrame);
  app.get('/api/ws/f/:sid/:pageId', handleCdnViewFrame);

  // Opaque Doubly-Authenticated Sealed Asset Endpoint (zero hostname, zero path, zero file extension in GET URL)
  async function handleCdnChunk(req: express.Request, res: express.Response) {
    const rawKey = (req.query.k as string) || '';
    const dotIdx = rawKey.indexOf('.');
    if (dotIdx <= 0) {
      return res.status(400).send('Invalid request');
    }
    const sid = rawKey.slice(0, dotIdx);
    const token = rawKey.slice(dotIdx + 1);
    const sess = syncSessions.get(sid);
    if (!sess) {
      return res.status(401).send('Session expired');
    }
    sess.lastUsedAt = Date.now();
    const targetUrl = unsealAssetToken(sess, token);
    if (!targetUrl) {
      return res.status(403).send('Forbidden');
    }
    res.setHeader('Referrer-Policy', 'no-referrer');
    return handleRelayRequest(req, res, targetUrl, sess);
  }
  app.all('/api/v1/cdn/chunk', handleCdnChunk);
  app.all('/api/ws/a', handleCdnChunk);

  // Sealed-Origin Subpath Relay (for Workers, importScripts, and dynamic CDN origin paths without hostname leaks)
  async function handleCdnEdge(req: express.Request, res: express.Response) {
    const { sid, originSeal } = req.params;
    const sess = syncSessions.get(sid);
    if (!sess) return res.status(401).send('Session expired');
    sess.lastUsedAt = Date.now();
    const origin = unsealAssetToken(sess, originSeal);
    if (!origin || (!origin.startsWith('http://') && !origin.startsWith('https://'))) {
      return res.status(403).send('Forbidden');
    }
    const prefix = req.path.startsWith('/api/v1/cdn/edge/')
      ? `/api/v1/cdn/edge/${sid}/${originSeal}`
      : `/api/ws/o/${sid}/${originSeal}`;
    const tail = req.originalUrl.slice(prefix.length) || '/';
    return handleRelayRequest(req, res, `${origin}${tail}`, sess);
  }
  app.all('/api/v1/cdn/edge/:sid/:originSeal/*', handleCdnEdge);
  app.all('/api/v1/cdn/edge/:sid/:originSeal', handleCdnEdge);
  app.all('/api/ws/o/:sid/:originSeal/*', handleCdnEdge);
  app.all('/api/ws/o/:sid/:originSeal', handleCdnEdge);

  // Sealed-Origin Dynamic Fallback Route (only used inside same-origin frames)
  async function handleCdnHub(req: express.Request, res: express.Response) {
    const { sid, pageId } = req.params;
    const sess = syncSessions.get(sid);
    if (!sess) return res.status(401).send('Session expired');
    sess.lastUsedAt = Date.now();
    const origin = sess.pageOrigins.get(pageId);
    if (!origin) return res.status(404).send('Not found');
    const prefix = req.path.startsWith('/api/v1/cdn/hub/')
      ? `/api/v1/cdn/hub/${sid}/${pageId}`
      : `/api/ws/r/${sid}/${pageId}`;
    const tail = req.originalUrl.slice(prefix.length) || '/';
    return handleRelayRequest(req, res, `${origin}${tail}`, sess);
  }
  app.all('/api/v1/cdn/hub/:sid/:pageId/*', handleCdnHub);
  app.all('/api/v1/cdn/hub/:sid/:pageId', handleCdnHub);
  app.all('/api/ws/r/:sid/:pageId/*', handleCdnHub);
  app.all('/api/ws/r/:sid/:pageId', handleCdnHub);

  async function handleRelayRequest(
    req: express.Request,
    res: express.Response,
    rawTargetUrl: string,
    syncSession?: SyncSession
  ) {
    if (!rawTargetUrl) {
      return res.status(400).send('Missing target');
    }

    const abortController = new AbortController();
    let headerTimeout: ReturnType<typeof setTimeout> | null = null;
    try {
      const { cleanUrl } = normalizeUpstreamTargetUrl(
        rawTargetUrl,
        syncSession ? syncSession.strictHttps : true,
        syncSession ? syncSession.stripTrackers : true
      );

      const targetParsed = new URL(cleanUrl);
      const isMobile = Boolean(syncSession?.mobileMode);
      const relayIdentity = extractTrafficIdentityFromRequest(req, {
        clientId: syncSession?.clientId,
        username: syncSession?.username,
        ipAddress: extractClientIp(req),
      });

      // Serve clean Stealth YouTube, Social (TikTok/IG/FB) & Clean Google pages directly in both sealed & unencrypted relay modes
      if (
        (isYouTubePageUrl(targetParsed) || isSocialProxyPageUrl(targetParsed) || isCleanGooglePageRequest(targetParsed)) &&
        (req.method === 'GET' || req.method === 'HEAD')
      ) {
        let syntheticRes: { html: string; finalUrl: string; status: number } | null = null;
        if (isYouTubePageUrl(targetParsed)) {
          syntheticRes = await buildStealthYouTubeHtml(
            targetParsed,
            isMobile,
            buildYouTubeProxyFetcher(syncSession?.cookieJar, isMobile)
          ).catch(() => null);
        } else if (isSocialProxyPageUrl(targetParsed)) {
          syntheticRes = await buildStealthSocialHtml(
            targetParsed,
            isMobile,
            buildSocialProxyFetcher(syncSession?.cookieJar, isMobile),
            { enableHeadlessFallback: true }
          ).catch(() => null);
        } else if (isCleanGooglePageRequest(targetParsed)) {
          const q = (targetParsed.searchParams.get('q') || '').trim();
          if (targetParsed.pathname === '/search' && q) {
            targetParsed.searchParams.delete('gbv');
            targetParsed.searchParams.delete('igu');
            const gHtml = await buildCleanGoogleSearchHtml(targetParsed).catch(() => null);
            if (gHtml) {
              syntheticRes = { html: gHtml, finalUrl: targetParsed.href, status: 200 };
            }
          } else {
            syntheticRes = {
              html: buildCleanGoogleHomeHtml(),
              finalUrl: 'https://www.google.com/webhp',
              status: 200,
            };
          }
        }
        if (syntheticRes) {
          res.removeHeader('X-Frame-Options');
          res.removeHeader('Content-Security-Policy');
          res.setHeader('Referrer-Policy', 'no-referrer');
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
          res.setHeader('Cache-Control', 'no-store');
          res.status(syntheticRes.status);
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          const baseUrl = new URL(syntheticRes.finalUrl);
          let pageHtml = rewriteHtmlForProxy(syntheticRes.html, baseUrl, syncSession);
          let injectedScript: string;
          if (syncSession) {
            const subPageId = crypto.randomBytes(12).toString('base64url');
            syncSession.pageOrigins.set(subPageId, baseUrl.origin);
            const subOriginSeals = collectPageOriginSeals(syntheticRes.html, baseUrl, syncSession);
            injectedScript = buildInjectedViewportScript(syntheticRes.finalUrl, null, {
              sid: syncSession.sid,
              pageId: subPageId,
              origin: baseUrl.origin,
              originSeals: subOriginSeals,
              blockWebRTC: true,
              stripTrackers: syncSession.stripTrackers,
              mobileMode: syncSession.mobileMode,
            });
          } else {
            injectedScript = buildInjectedViewportScript(
              syntheticRes.finalUrl,
              encodeOpaqueRelayPath(`${baseUrl.origin}/`, true)
            );
          }
          if (/<head(\s[^>]*)?>/i.test(pageHtml)) {
            pageHtml = pageHtml.replace(/<head(\s[^>]*)?>/i, (m) => `${m}${injectedScript}`);
          } else {
            pageHtml = injectedScript + pageHtml;
          }
          webTrafficService.record({
            url: syntheticRes.finalUrl,
            method: req.method,
            mode: 'proxy',
            kind: 'page',
            statusCode: syntheticRes.status,
            blocked: false,
            title: new URL(syntheticRes.finalUrl).hostname,
            clientId: relayIdentity.clientId,
            username: relayIdentity.username,
            ipAddress: relayIdentity.ipAddress,
          });
          return res.send(pageHtml);
        }
      }

      const cookieHeader = syncSession ? getCookieHeaderForUrl(syncSession.cookieJar, targetParsed) : '';
      const gvClientRelay = targetParsed.hostname.endsWith('.googlevideo.com')
        ? targetParsed.searchParams.get('c')
        : null;
      const relayUa =
        gvClientRelay === 'ANDROID_VR'
          ? 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip'
          : gvClientRelay === 'IOS'
            ? 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X; en_US)'
            : gvClientRelay === 'ANDROID'
              ? 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip'
              : getSessionUserAgent(syncSession);
      const upstreamHeaders: Record<string, string> = {
        'User-Agent': relayUa,
        Accept:
          (req.headers.accept as string) ||
          'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Sec-CH-UA-Mobile': isMobile ? '?1' : '?0',
        Referer:
          targetParsed.hostname === 'links.duckduckgo.com'
            ? 'https://duckduckgo.com/'
            : targetParsed.hostname.endsWith('.googlevideo.com')
              ? 'https://www.youtube.com/'
              : `${targetParsed.origin}/`,
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      };
      applyPlatformUpstreamHeaders(targetParsed, upstreamHeaders, syncSession?.cookieJar);

      for (const [hk, hv] of Object.entries(req.headers)) {
        if (!hv || Array.isArray(hv)) continue;
        const hkl = hk.toLowerCase();
        if (
          hkl === 'x-csrf-token' ||
          hkl === 'x-xsrf-token' ||
          hkl === 'authorization' ||
          hkl === 'range' ||
          hkl === 'if-range' ||
          hkl === 'if-none-match' ||
          hkl === 'if-modified-since' ||
          hkl.startsWith('x-')
        ) {
          upstreamHeaders[hk] = hv;
        }
      }

      // Header timeout only — never kill active 206 video/audio Range streams mid-watch
      headerTimeout = setTimeout(() => abortController.abort(), 45000);
      res.on('close', () => {
        if (!res.writableEnded) {
          abortController.abort();
        }
      });

      const hasSensitiveRelayReqHdr =
        Boolean(cookieHeader) ||
        Boolean(req.headers.authorization || req.headers.range || req.headers['if-none-match'] || req.headers['if-modified-since']);
      const canCacheRelayStatic =
        req.method === 'GET' && !hasSensitiveRelayReqHdr && isCacheableStaticAssetUrl(targetParsed);
      const relayCacheKey = `${isMobile ? 'm' : 'd'}|${cleanUrl}`;

      if (canCacheRelayStatic) {
        let cached = getCachedStaticAsset(relayCacheKey);
        if (!cached) {
          let inflight = staticAssetInFlight.get(relayCacheKey);
          if (!inflight) {
            inflight = (async (): Promise<CachedStaticAsset | null> => {
              const upRes = await fetchWithResilience(
                cleanUrl,
                {
                  method: 'GET',
                  headers: upstreamHeaders,
                  redirect: 'follow',
                  signal: abortController.signal,
                },
                { mobileMode: isMobile }
              );
              const finUrl = new URL(upRes.url || cleanUrl);
              let ct = upRes.headers.get('content-type') || 'application/octet-stream';
              const lp = finUrl.pathname.toLowerCase();
              if (lp.endsWith('.wasm')) {
                ct = 'application/wasm';
              } else if ((lp.endsWith('.js') || lp.endsWith('.mjs')) && ct.includes('octet-stream')) {
                ct = 'application/javascript; charset=utf-8';
              }
              const getSetCookieFn = (upRes.headers as any).getSetCookie;
              const setCookies: string[] =
                typeof getSetCookieFn === 'function' ? getSetCookieFn.call(upRes.headers) : [];
              const cc = (upRes.headers.get('cache-control') || '').toLowerCase();
              const isCss = ct.includes('text/css');
              const isJs = isJavaScriptResponse(ct, finUrl);
              const rawBuf = Buffer.from(await upRes.arrayBuffer());
              const respHdrs: Record<string, string> = {};
              upRes.headers.forEach((hv, hk) => {
                const hkl = hk.toLowerCase();
                if (
                  hkl === 'x-csrf-token' ||
                  hkl === 'content-range' ||
                  hkl === 'accept-ranges' ||
                  hkl === 'etag' ||
                  hkl === 'last-modified'
                ) {
                  respHdrs[hk] = hv;
                }
              });
              const entry: CachedStaticAsset = {
                finalUrl: finUrl.href,
                status: upRes.status,
                contentType: ct,
                rawText: isCss || isJs ? rawBuf.toString('utf8') : undefined,
                rawBuffer: isCss || isJs ? undefined : rawBuf,
                headers: respHdrs,
                createdAt: Date.now(),
                size: rawBuf.byteLength,
              };
              if (
                upRes.status === 200 &&
                setCookies.length === 0 &&
                !cc.includes('no-store') &&
                !cc.includes('private') &&
                rawBuf.byteLength <= STATIC_CACHE_MAX_ITEM_BYTES
              ) {
                setCachedStaticAsset(relayCacheKey, entry);
              }
              return entry;
            })().finally(() => {
              staticAssetInFlight.delete(relayCacheKey);
            });
            staticAssetInFlight.set(relayCacheKey, inflight);
          }
          cached = await inflight;
        }
        if (cached) {
          if (headerTimeout) {
            clearTimeout(headerTimeout);
            headerTimeout = null;
          }
          const finCachedUrl = new URL(cached.finalUrl);
          res.removeHeader('X-Frame-Options');
          res.removeHeader('Content-Security-Policy');
          res.removeHeader('Content-Security-Policy-Report-Only');
          res.removeHeader('Cross-Origin-Opener-Policy');
          res.removeHeader('Cross-Origin-Embedder-Policy');
          res.setHeader('Referrer-Policy', 'no-referrer');
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS');
          res.setHeader('Access-Control-Allow-Headers', '*');
          res.setHeader('Access-Control-Expose-Headers', '*');
          res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
          res.setHeader('Timing-Allow-Origin', '*');
          for (const [hk, hv] of Object.entries(cached.headers)) {
            res.setHeader(hk, hv);
          }
          if (cached.status >= 200 && cached.status < 400 && syncSession) {
            res.setHeader('Cache-Control', 'private, max-age=300');
          } else {
            res.setHeader('Cache-Control', 'no-store');
          }
          res.status(cached.status);
          res.setHeader('Content-Type', cached.contentType);
          webTrafficService.record({
            url: cached.finalUrl,
            method: req.method,
            mode: 'proxy',
            kind: 'asset',
            statusCode: cached.status,
            blocked: false,
            title: finCachedUrl.hostname,
            clientId: relayIdentity.clientId,
            username: relayIdentity.username,
            ipAddress: relayIdentity.ipAddress,
          });
          if (cached.contentType.includes('text/css') && cached.rawText !== undefined) {
            return res.send(rewriteCssUrls(cached.rawText, finCachedUrl, syncSession));
          }
          if (isJavaScriptResponse(cached.contentType, finCachedUrl) && cached.rawText !== undefined) {
            return res.send(
              rewriteJsForProxy(cached.rawText, finCachedUrl, syncSession, {
                rewriteImports: true,
                rewriteWorkers: true,
              })
            );
          }
          return res.send(cached.rawBuffer || Buffer.alloc(0));
        }
      }

      let relayBody: BodyInit | undefined;
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        if (Buffer.isBuffer(req.body)) {
          relayBody = new Uint8Array(req.body);
          if (req.headers['content-type']) {
            upstreamHeaders['Content-Type'] = String(req.headers['content-type']);
          }
        } else if (Buffer.isBuffer((req as any).rawBody)) {
          relayBody = new Uint8Array((req as any).rawBody);
          if (req.headers['content-type']) {
            upstreamHeaders['Content-Type'] = String(req.headers['content-type']);
          }
        } else if (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0) {
          const reqCt = String(req.headers['content-type'] || '');
          if (reqCt.includes('application/x-www-form-urlencoded')) {
            const params = new URLSearchParams();
            for (const [k, v] of Object.entries(req.body)) {
              params.append(k, String(v));
            }
            relayBody = params.toString();
            upstreamHeaders['Content-Type'] = reqCt;
          } else {
            relayBody = JSON.stringify(req.body);
            upstreamHeaders['Content-Type'] = 'application/json';
          }
        }
      }

      const { response, finalUrl: finalDestinationUrl } = await fetchUpstreamWithCookies(
        cleanUrl,
        {
          method: req.method,
          headers: upstreamHeaders,
          body: relayBody,
          redirectMode: 'follow',
          signal: abortController.signal,
        },
        syncSession?.cookieJar
      );
      if (headerTimeout) {
        clearTimeout(headerTimeout);
        headerTimeout = null;
      }

      const finalParsed = new URL(finalDestinationUrl);

      let contentType = response.headers.get('content-type') || 'application/octet-stream';
      const lowerPath = finalParsed.pathname.toLowerCase();
      if (lowerPath.endsWith('.wasm')) {
        contentType = 'application/wasm';
      } else if ((lowerPath.endsWith('.js') || lowerPath.endsWith('.mjs')) && contentType.includes('octet-stream')) {
        contentType = 'application/javascript; charset=utf-8';
      }

      res.removeHeader('X-Frame-Options');
      res.removeHeader('Content-Security-Policy');
      res.removeHeader('Content-Security-Policy-Report-Only');
      res.removeHeader('Cross-Origin-Opener-Policy');
      res.removeHeader('Cross-Origin-Embedder-Policy');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', '*');
      res.setHeader('Access-Control-Expose-Headers', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Timing-Allow-Origin', '*');

      response.headers.forEach((hv, hk) => {
        const hkl = hk.toLowerCase();
        if (
          hkl === 'x-csrf-token' ||
          hkl === 'content-disposition' ||
          hkl === 'content-range' ||
          hkl === 'accept-ranges' ||
          hkl === 'etag' ||
          hkl === 'last-modified'
        ) {
          res.setHeader(hk, hv);
        }
      });

      if (response.status === 204 || response.status === 304 || req.method === 'HEAD') {
        res.setHeader('Cache-Control', 'no-store');
        return res.status(response.status).end();
      }

      const bareReqHost = targetParsed.hostname.replace(/^www\./, '').toLowerCase();
      const reqIsGoogle = bareReqHost === 'google.com' || bareReqHost.startsWith('google.');

      if (contentType.includes('text/html') || (reqIsGoogle && (response.status === 429 || response.status === 403))) {
        res.setHeader('Cache-Control', 'no-store');
        let html = await response.text();
        let effectiveDestUrl = finalDestinationUrl;
        const lowerDest = finalDestinationUrl.toLowerCase();
        const lowerHtml = html.toLowerCase();

        const googleRelayBlocked =
          reqIsGoogle &&
          (response.status === 429 ||
            response.status === 403 ||
            lowerDest.includes('/sorry/') ||
            lowerDest.includes('accounts.google.com') ||
            lowerDest.includes('servicelogin') ||
            html.includes('httpservice/retry/enablejs') ||
            lowerHtml.includes('having trouble accessing google search') ||
            lowerHtml.includes('trouble accessing google search') ||
            lowerHtml.includes('sign in to google'));

        if (googleRelayBlocked) {
          if (targetParsed.pathname === '/search' && targetParsed.searchParams.get('q')) {
            targetParsed.searchParams.delete('gbv');
            targetParsed.searchParams.delete('igu');
            html = await buildCleanGoogleSearchHtml(targetParsed);
            effectiveDestUrl = targetParsed.href;
          } else {
            html = buildCleanGoogleHomeHtml();
            effectiveDestUrl = 'https://www.google.com/webhp';
          }
          res.status(200);
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
        } else {
          res.status(response.status);
          res.setHeader('Content-Type', contentType);
        }

        const baseUrl = new URL(effectiveDestUrl);

        if (baseUrl.hostname.endsWith('bing.com') && baseUrl.pathname === '/ck/a') {
          const match = html.match(/var\s+u\s*=\s*"([^"]+)"/);
          if (match && match[1]) {
            const target = match[1]
              .replace(/\\u002f/gi, '/')
              .replace(/\\x([0-9a-fA-F]{2})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
            const resolvedTarget = new URL(target, baseUrl.origin).href;
            return res.redirect(toUnencryptedRelayPath(resolvedTarget));
          }
        }

        html = prioritizeHeadStylesheets(rewriteHtmlForProxy(html, baseUrl, syncSession));
        let injectedScript: string;
        if (syncSession) {
          const subPageId = crypto.randomBytes(12).toString('base64url');
          syncSession.pageOrigins.set(subPageId, baseUrl.origin);
          if (syncSession.pageOrigins.size > 80) {
            const oldest = syncSession.pageOrigins.keys().next().value;
            if (oldest) syncSession.pageOrigins.delete(oldest);
          }
          const subOriginSeals = collectPageOriginSeals(html, baseUrl, syncSession);
          const subInitialCookies = getClientVisibleCookiesForUrl(syncSession.cookieJar, baseUrl);
          injectedScript = buildInjectedViewportScript(effectiveDestUrl, null, {
            sid: syncSession.sid,
            pageId: subPageId,
            origin: baseUrl.origin,
            originSeals: subOriginSeals,
            initialCookies: subInitialCookies,
            blockWebRTC: true,
            stripTrackers: syncSession.stripTrackers,
            mobileMode: syncSession.mobileMode,
          });
        } else {
          const dirPath = baseUrl.pathname.endsWith('/')
            ? baseUrl.pathname
            : baseUrl.pathname.slice(0, baseUrl.pathname.lastIndexOf('/') + 1) || '/';
          const baseRelayHref = encodeOpaqueRelayPath(`${baseUrl.origin}${dirPath}`, true);
          injectedScript = buildInjectedViewportScript(effectiveDestUrl, baseRelayHref);
        }

        if (/<head(\s[^>]*)?>/i.test(html)) {
          html = html.replace(/<head(\s[^>]*)?>/i, (m) => `${m}${injectedScript}`);
        } else {
          html = injectedScript + html;
        }

        const relayTitleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        const relayTitle = relayTitleMatch
          ? relayTitleMatch[1].replace(/\s+/g, ' ').trim()
          : baseUrl.hostname;
        webTrafficService.record({
          url: effectiveDestUrl,
          method: req.method,
          mode: 'proxy',
          kind: req.method === 'POST' ? 'form' : 'page',
          statusCode: googleRelayBlocked ? 200 : response.status,
          blocked: false,
          title: relayTitle,
          clientId: relayIdentity.clientId,
          username: relayIdentity.username,
          ipAddress: relayIdentity.ipAddress,
        });

        return res.send(html);
      }

      if (req.method === 'GET' && response.status >= 200 && response.status < 400 && syncSession) {
        res.setHeader('Cache-Control', 'private, max-age=300');
      } else {
        res.setHeader('Cache-Control', 'no-store');
      }

      webTrafficService.record({
        url: finalDestinationUrl,
        method: req.method,
        mode: 'proxy',
        kind: contentType.includes('json') ? 'api' : 'asset',
        statusCode: response.status,
        blocked: false,
        title: finalParsed.hostname,
        clientId: relayIdentity.clientId,
        username: relayIdentity.username,
        ipAddress: relayIdentity.ipAddress,
      });

      res.status(response.status);
      res.setHeader('Content-Type', contentType);

      if (contentType.includes('text/css')) {
        const cssText = await response.text();
        return res.send(rewriteCssUrls(cssText, finalParsed, syncSession));
      }

      if (isJavaScriptResponse(contentType, finalParsed)) {
        const jsText = await response.text();
        return res.send(
          rewriteJsForProxy(jsText, finalParsed, syncSession, {
            rewriteImports: true,
            rewriteWorkers: true,
          })
        );
      }

      if (isHlsManifestResponse(contentType, finalParsed)) {
        const m3u8Text = await response.text();
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
        return res.send(rewriteHlsManifest(m3u8Text, finalParsed, syncSession));
      }

      // Stream binary / WASM / MP4 / 206 Range media chunks without RAM buffering
      const contentEncoding = response.headers.get('content-encoding');
      const rawContentLen = response.headers.get('content-length');
      if (!contentEncoding && rawContentLen) {
        res.setHeader('Content-Length', rawContentLen);
      }

      if (response.body) {
        const nodeStream = Readable.fromWeb(response.body as any);
        nodeStream.on('error', () => {
          if (!res.headersSent) {
            res.status(502).end();
          } else {
            res.end();
          }
        });
        return nodeStream.pipe(res);
      }

      const buffer = await response.arrayBuffer();
      return res.send(Buffer.from(buffer));
    } catch {
      if (headerTimeout) clearTimeout(headerTimeout);
      if (res.headersSent) {
        return res.end();
      }
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      const secDest = String(req.headers['sec-fetch-dest'] || '').toLowerCase();
      const acceptHdr = String(req.headers.accept || '').toLowerCase();
      if (secDest === 'script' || /\.m?js(?:\?|$)/i.test(rawTargetUrl)) {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        return res.status(200).send('/* proxy subresource fallback */');
      }
      if (secDest === 'style' || acceptHdr.includes('text/css')) {
        res.setHeader('Content-Type', 'text/css; charset=utf-8');
        return res.status(200).send('/* */');
      }
      if (secDest === 'image') {
        res.setHeader('Content-Type', 'image/gif');
        return res.status(200).send(
          Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
        );
      }
      const safeRetryUrl = encodeOpaqueRelayPath(rawTargetUrl);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.status(200).send(`<!doctype html><html><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"></head><body style="margin:0;background:#090d16;color:#f8fafc;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;"><div style="max-width:440px;padding:28px;border-radius:14px;background:#111827;border:1px solid #1f2937;text-align:center;"><h2 style="margin:0 0 8px;font-size:17px;">Transient Upstream Timeout</h2><p style="margin:0 0 18px;font-size:13px;color:#94a3b8;line-height:1.5;">The remote server stalled or refused this connection. Retry via CORS proxy or launch live Chromium 155.</p><div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;"><a href="${safeRetryUrl}" style="background:#10b981;color:#fff;padding:8px 16px;border-radius:999px;text-decoration:none;font-size:13px;font-weight:600;">Retry Request</a><button type="button" onclick="try{window.parent.postMessage({type:'ws_switch_chromium',url:${JSON.stringify(rawTargetUrl)}},'*')}catch(e){}" style="background:#0284c7;color:#fff;border:0;padding:8px 16px;border-radius:999px;cursor:pointer;font-size:13px;font-weight:600;">Open in Chromium 155</button></div></div></body></html>`);
    }
  }

  // Opaque XOR-masked CDN relay route (zero plaintext domain or engine name on wire)
  async function handleOpaqueRelayRequest(req: express.Request, res: express.Response) {
    const token = String(req.params.token || '');
    const prefix = `/api/v1/cdn/x/${token}`;
    const tail = req.originalUrl.slice(prefix.length);
    const targetUrl = decodeOpaqueRelayTarget(token, tail);
    if (!targetUrl) {
      return res.status(400).send('Invalid request');
    }
    return handleRelayRequest(req, res, targetUrl);
  }
  app.all('/api/v1/cdn/x/:token/*', handleOpaqueRelayRequest);
  app.all('/api/v1/cdn/x/:token', handleOpaqueRelayRequest);

  // Standard path relay fallback (disguised CDN path + legacy /api/ws/u path)
  async function handleUnencryptedRelayWildcard(req: express.Request, res: express.Response) {
    const { proto, host } = req.params;
    if (proto !== 'http' && proto !== 'https') {
      return res.status(400).send('Invalid protocol');
    }
    const prefix = req.path.startsWith('/api/v1/cdn/u/')
      ? `/api/v1/cdn/u/${proto}/${host}`
      : `/api/ws/u/${proto}/${host}`;
    const restWithQuery = req.originalUrl.slice(prefix.length) || '/';
    const targetUrl = `${proto}://${host}${restWithQuery}`;
    return handleRelayRequest(req, res, targetUrl);
  }
  async function handleUnencryptedRelayRoot(req: express.Request, res: express.Response) {
    const { proto, host } = req.params;
    if (proto !== 'http' && proto !== 'https') {
      return res.status(400).send('Invalid protocol');
    }
    const prefix = req.path.startsWith('/api/v1/cdn/u/')
      ? `/api/v1/cdn/u/${proto}/${host}`
      : `/api/ws/u/${proto}/${host}`;
    const querySuffix = req.originalUrl.slice(prefix.length);
    const targetUrl = `${proto}://${host}/${querySuffix}`;
    return handleRelayRequest(req, res, targetUrl);
  }
  app.all('/api/v1/cdn/u/:proto/:host/*', handleUnencryptedRelayWildcard);
  app.all('/api/v1/cdn/u/:proto/:host', handleUnencryptedRelayRoot);
  app.all('/api/ws/u/:proto/:host/*', handleUnencryptedRelayWildcard);
  app.all('/api/ws/u/:proto/:host', handleUnencryptedRelayRoot);

  // Referer-aware safety net for root-relative fallback frames
  app.use(async (req, res, next) => {
    const reqPath = req.path;
    if (
      reqPath.startsWith('/api/v1/') ||
      reqPath.startsWith('/api/ws/') ||
      reqPath === '/api/suggestions' ||
      reqPath === '/api/weather' ||
      reqPath.startsWith('/src/') ||
      reqPath.startsWith('/node_modules/') ||
      reqPath.startsWith('/assets/') ||
      reqPath.startsWith('/@') ||
      reqPath === '/favicon.ico'
    ) {
      return next();
    }
    const referer = req.headers.referer;
    if (!referer) return next();

    const secDest = req.headers['sec-fetch-dest'];

    const encMatch = referer.match(/\/(?:api\/v1\/cdn\/(?:view|hub)|api\/ws\/f)\/([^/]+)\/([^/?#]+)/);
    if (encMatch) {
      const sess = syncSessions.get(encMatch[1]);
      const origin = sess?.pageOrigins.get(encMatch[2]);
      if (sess && origin) {
        const upstreamTarget = `${origin}${req.originalUrl}`;
        if (secDest === 'iframe' || secDest === 'document') {
          return res.send(
            `<script>window.parent.postMessage({ type: 'ws_nav', url: ${JSON.stringify(upstreamTarget)} }, '*');</script>`
          );
        }
        return handleRelayRequest(req, res, upstreamTarget, sess);
      }
    }

    const xMatch = referer.match(/\/api\/v1\/cdn\/x\/([^/?#]+)/);
    if (xMatch?.[1]) {
      const decodedRefTarget = decodeOpaqueRelayTarget(xMatch[1]);
      if (decodedRefTarget) {
        try {
          const refOrigin = new URL(decodedRefTarget).origin;
          const upstreamTarget = new URL(req.originalUrl, refOrigin).href;
          if (secDest === 'iframe' || secDest === 'document') {
            return res.redirect(toUnencryptedRelayPath(upstreamTarget));
          }
          return handleRelayRequest(req, res, upstreamTarget);
        } catch {
          // ignore invalid URL
        }
      }
    }

    const refMatch = referer.match(/\/(?:api\/v1\/cdn\/u|api\/ws\/u)\/(https?)\/([^/?#]+)/);
    if (!refMatch) return next();

    const upstreamTarget = `${refMatch[1]}://${refMatch[2]}${req.originalUrl}`;
    if (secDest === 'iframe' || secDest === 'document') {
      return res.redirect(toUnencryptedRelayPath(upstreamTarget));
    }
    return handleRelayRequest(req, res, upstreamTarget);
  });


  app.get('/api/messages/health', (_req, res) => {
    return res.json(messagesHub.getHealthStats());
  });

  // Server Weather API Route (supports auto-detection / geocoding)
  app.get('/api/weather', async (req, res) => {
    try {
      const city = req.query.city as string;
      let lat = Number(req.query.lat);
      let lon = Number(req.query.lon);
      let cityName = city || '';
      let region = '';
      let country = '';

      if (city) {
        const geoRes = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`
        );
        const geoData = await geoRes.json();
        if (geoData.results && geoData.results[0]) {
          const item = geoData.results[0];
          lat = item.latitude;
          lon = item.longitude;
          cityName = item.name;
          region = item.admin1 || '';
          country = item.country || '';
        }
      }

      if (!lat || !lon) {
        // Default to Honolulu (HST)
        lat = 21.3069;
        lon = -157.8583;
        cityName = 'Honolulu';
        region = 'Hawaii';
        country = 'United States';
      }

      const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&hourly=temperature_2m,weather_code&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=auto`;
      const weatherRes = await fetch(weatherUrl);
      const data = await weatherRes.json();

      return res.json({
        city: cityName,
        region,
        country,
        lat,
        lon,
        weather: data,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/identity/username', (req, res) => {
    const cookies = parseRequestCookies(req.headers.cookie);
    const cookieUser = cookies['novaos_username_v1']?.trim() || '';
    const clientId = typeof req.query.clientId === 'string' ? req.query.clientId.trim() : '';
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const sameSite = isHttps ? 'SameSite=None; Secure' : 'SameSite=Lax';

    if (clientId && moderationService.isAccountDeleted(clientId)) {
      res.setHeader('Set-Cookie', `novaos_username_v1=; Path=/; Max-Age=0; ${sameSite}`);
      return res.json({ chosen: false, username: null, deleted: true, moderation: null });
    }

    const serverLocked = clientId ? messagesHub.getLockedUsername(clientId) : null;
    const candidateUsername =
      serverLocked ||
      (cookieUser && !/^(Member|User)-[A-Fa-f0-9]{4}$/i.test(cookieUser) ? cookieUser : '') ||
      '';
    const ipAddress = extractClientIp(req);
    const moderation = moderationService.evaluateAccess({
      clientId: clientId || undefined,
      username: candidateUsername || undefined,
      ipAddress,
    });

    if (moderation.requiresRename) {
      if (cookieUser) {
        res.setHeader(
          'Set-Cookie',
          `novaos_username_v1=; Path=/; Max-Age=0; ${sameSite}`
        );
      }
      return res.json({ chosen: false, username: null, moderation });
    }

    if (serverLocked) {
      if (cookieUser !== serverLocked) {
        res.setHeader(
          'Set-Cookie',
          `novaos_username_v1=${encodeURIComponent(serverLocked)}; Path=/; Max-Age=315360000; ${sameSite}`
        );
      }
      userDirectoryService.recordTelemetry({
        clientId: clientId || undefined,
        username: serverLocked,
        ipAddress,
        userAgent: String(req.headers['user-agent'] || ''),
      });
      return res.json({ chosen: true, username: serverLocked, moderation });
    }

    if (cookieUser && !/^(Member|User)-[A-Fa-f0-9]{4}$/i.test(cookieUser)) {
      userDirectoryService.recordTelemetry({
        clientId: clientId || undefined,
        username: cookieUser,
        ipAddress,
        userAgent: String(req.headers['user-agent'] || ''),
      });
      return res.json({ chosen: true, username: cookieUser, moderation });
    }
    return res.json({ chosen: false, username: null, moderation });
  });

  const getLocalServerDay = (ts: number = Date.now()): string => {
    const d = new Date(ts);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const purgeAllGuestAccounts = async (): Promise<{
    ok: boolean;
    deletedCount: number;
    deletedClientIds: string[];
  }> => {
    const guestIdSet = new Set<string>([
      ...userDirectoryService.listGuestClientIds(),
      ...messagesHub.listGuestClientIds(),
    ]);
    for (const reqItem of supportService.listRequests({ isAdmin: true }).requests) {
      if (reqItem.clientId && reqItem.username.trim().toLowerCase() === 'guest') {
        guestIdSet.add(reqItem.clientId);
      }
    }

    const dirResult = userDirectoryService.purgeAllGuestRecords();
    for (const cid of dirResult.deletedClientIds) {
      guestIdSet.add(cid);
    }

    const allIds = Array.from(guestIdSet);
    for (const cid of allIds) {
      messagesHub.adminDeleteAccount(cid, 'Guest');
      supportService.deleteRequestsForTarget(cid, 'Guest');
      userDirectoryService.deleteRecord(cid, 'Guest');
      moderationService.markAccountDeleted(cid, 'Guest');
      messagesHub.pushModerationState({ clientId: cid, username: 'Guest' });
    }

    return {
      ok: true,
      deletedCount: allIds.length,
      deletedClientIds: allIds,
    };
  };

  app.post('/api/identity/logout', (req, res) => {
    const clientId = String(req.body?.clientId || '').trim().slice(0, 64);
    const knownGuests = new Set<string>([
      ...userDirectoryService.listGuestClientIds(),
      ...messagesHub.listGuestClientIds(),
    ]);
    const shouldDeleteGuest = Boolean(req.body?.deleteGuest) || (clientId ? knownGuests.has(clientId) : false);
    if (clientId) {
      if (shouldDeleteGuest) {
        messagesHub.adminDeleteAccount(clientId, 'Guest');
        supportService.deleteRequestsForTarget(clientId, 'Guest');
        userDirectoryService.deleteRecord(clientId, 'Guest');
        moderationService.markAccountDeleted(clientId, 'Guest');
        messagesHub.pushModerationState({ clientId, username: 'Guest' });
      } else {
        messagesHub.userLogout(clientId);
      }
    }
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const sameSite = isHttps ? 'SameSite=None; Secure' : 'SameSite=Lax';
    res.setHeader('Set-Cookie', `novaos_username_v1=; Path=/; Max-Age=0; ${sameSite}`);
    return res.json({ ok: true, deletedGuest: shouldDeleteGuest });
  });

  app.post('/api/identity/username', (req, res) => {
    const cookies = parseRequestCookies(req.headers.cookie);
    const cookieUser = cookies['novaos_username_v1']?.trim() || '';
    const clientId = String(req.body?.clientId || '').trim().slice(0, 64);
    const ipAddress = extractClientIp(req);
    const serverLocked = clientId ? messagesHub.getLockedUsername(clientId) : null;
    const existingCandidate =
      (cookieUser && !/^(Member|User)-[A-Fa-f0-9]{4}$/i.test(cookieUser) ? cookieUser : '') ||
      serverLocked ||
      '';

    const access = moderationService.evaluateAccess({
      clientId: clientId || undefined,
      username: existingCandidate || undefined,
      ipAddress,
    });

    if (access.hardBlocked) {
      return res.status(403).json({
        ok: false,
        error: access.hardBlocked.reason,
        moderation: access,
      });
    }

    if (access.usernameViolation && access.usernameViolation.durationMode === 'timed') {
      return res.status(403).json({
        ok: false,
        error: access.usernameViolation.reason,
        moderation: access,
      });
    }

    const canReplaceForViolation = access.requiresRename;

    if (!canReplaceForViolation && cookieUser && !/^(Member|User)-[A-Fa-f0-9]{4}$/i.test(cookieUser)) {
      return res.status(409).json({
        ok: false,
        error: `Username "${cookieUser}" was already chosen once and cannot be changed.`,
        existing: cookieUser,
      });
    }

    if (!canReplaceForViolation && clientId && serverLocked) {
      return res.status(409).json({
        ok: false,
        error: `Username "${serverLocked}" was already chosen once and cannot be changed.`,
        existing: serverLocked,
      });
    }

    const rawUsername = String(req.body?.username || '').trim().replace(/\s+/g, ' ');
    if (rawUsername.length < 3 || rawUsername.length > 24) {
      return res.status(400).json({ ok: false, error: 'Username must be between 3 and 24 characters.' });
    }
    if (!/^[a-zA-Z0-9 ._-]+$/.test(rawUsername)) {
      return res.status(400).json({
        ok: false,
        error: 'Use only letters, numbers, spaces, dots (.), underscores (_), or hyphens (-).',
      });
    }
    if (!/[a-zA-Z0-9]/.test(rawUsername)) {
      return res.status(400).json({
        ok: false,
        error: 'Username must include at least one letter or number.',
      });
    }
    if (/^(Member|User)-[A-Fa-f0-9]{4}$/i.test(rawUsername)) {
      return res.status(400).json({ ok: false, error: 'Please choose a custom personal username.' });
    }

    const blockedRule = moderationService.checkUsernameRule(rawUsername);
    if (blockedRule) {
      return res.status(403).json({
        ok: false,
        error: `Username blocked by policy: ${blockedRule.reason}`,
        usernameRuleViolation: blockedRule,
      });
    }

    if (canReplaceForViolation && clientId) {
      messagesHub.enforceUsernameReset(clientId, existingCandidate || undefined);
    }

    if (clientId) {
      moderationService.clearAccountDeleted(clientId);
      moderationService.clearAccountDeleted(`name:${rawUsername.toLowerCase()}`);
      const lockResult = messagesHub.lockUsernameForClient(clientId, rawUsername);
      if (!lockResult.ok) {
        return res.status(409).json({
          ok: false,
          error: lockResult.error,
          existing: lockResult.existing,
        });
      }
      moderationService.resolveUsernameViolation(clientId, rawUsername);
    }

    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const sameSite = isHttps ? 'SameSite=None; Secure' : 'SameSite=Lax';
    res.setHeader(
      'Set-Cookie',
      `novaos_username_v1=${encodeURIComponent(rawUsername)}; Path=/; Max-Age=315360000; ${sameSite}`
    );

    userDirectoryService.recordTelemetry({
      clientId: clientId || undefined,
      username: rawUsername,
      ipAddress,
      userAgent: String(req.headers['user-agent'] || ''),
      incrementVisit: true,
    });

    messagesHub.pushModerationState({ clientId: clientId || undefined, username: rawUsername });

    return res.json({
      ok: true,
      username: rawUsername,
      locked: true,
      moderation: moderationService.evaluateAccess({
        clientId: clientId || undefined,
        username: rawUsername,
        ipAddress,
      }),
    });
  });

  registerFileShareRoutes(app);
  registerSupportRoutes(app);
  registerAdminEncryptedMessageRoutes(app);
  registerAdsbFlightRoutes(app);
  registerShopRoutes(app);
  registerCitationMetadataRoutes(app);
  chromiumEngine.setTrafficRecorder((ev) => {
    webTrafficService.record({
      ...ev,
      mode: 'chromium',
    });
  });
  registerChromiumRoutes(app);
  registerCfCorsProxyRoutes(app, extractClientIp);
  registerWebTrafficRoutes(app, extractClientIp);
  registerGlobalSuggestionsRoutes(app);
  registerUserDirectoryRoutes(app, () => messagesHub.getAdminOverview().registeredUsers);
  registerModerationRoutes(app, {
    getClientIp: extractClientIp,
    getAggregatedDirectory: () =>
      userDirectoryService.getAggregatedDirectory({
        registeredChatUsers: messagesHub.getAdminOverview().registeredUsers,
        supportRequests: supportService.listRequests({ isAdmin: true }).requests,
      }),
    getRegisteredChatUsers: () => messagesHub.getAdminOverview().registeredUsers,
    getMessagesOverview: () => messagesHub.getAdminOverview(),
    getSupportRequests: () => supportService.listRequests({ isAdmin: true }).requests,
    onModerationChanged: ({ clientId, username, enforceRenameHandle, stripUsername }) => {
      if (stripUsername) {
        userDirectoryService.resetUsernameForTarget(clientId, username, enforceRenameHandle);
        messagesHub.enforceUsernameReset(clientId, username, enforceRenameHandle);
      }
      messagesHub.pushModerationState({ clientId, username });
    },
    onRemoteControl: (cmd) => {
      messagesHub.pushRemoteControl(cmd);
    },
    onForceLogoutUser: (clientId, username) => {
      messagesHub.userLogout(clientId, username);
    },
    syncFromFirestore: async () => {
      await Promise.all([
        userDirectoryService.hydrateFromFirestore(),
        moderationService.hydrateFromFirestore(),
      ]);
    },
    onAdminRenameUser: (clientId, newUsername) => {
      const result = messagesHub.adminRenameAccount(clientId, newUsername);
      if (!result.ok) return result;
      userDirectoryService.renameUserRecord(clientId, newUsername);
      moderationService.renameUserTargets(clientId, newUsername);
      messagesHub.pushModerationState({ clientId, username: newUsername });
      return { ok: true, username: newUsername };
    },
    onAdminDeleteUser: async (clientId, username) => {
      const dirMatch = userDirectoryService
        .getAggregatedDirectory({
          registeredChatUsers: messagesHub.getAdminOverview().registeredUsers,
          supportRequests: supportService.listRequests({ isAdmin: true }).requests,
        })
        .users.find((u) => u.clientId === clientId);
      const chatMatch = messagesHub
        .getAdminOverview()
        .registeredUsers.find((u) => u.clientId === clientId);
      const resolvedUsername =
        (username && username.trim()) ||
        dirMatch?.username ||
        chatMatch?.handle ||
        (clientId.startsWith('name:') ? clientId.slice(5) : null);

      messagesHub.adminDeleteAccount(clientId, resolvedUsername);
      supportService.deleteRequestsForTarget(clientId, resolvedUsername);
      userDirectoryService.deleteRecord(clientId, resolvedUsername);
      moderationService.markAccountDeleted(clientId, resolvedUsername);
      messagesHub.pushModerationState({ clientId, username: resolvedUsername });
      return { ok: true };
    },
    onPurgeAllGuests: purgeAllGuestAccounts,
    registerMidnightTrigger: (emitMidnightSse) => {
      const checkMidnight = async () => {
        const today = getLocalServerDay();
        const lastPurgeDay = userDirectoryService.getLastMidnightGuestPurgeDay();
        if (!lastPurgeDay) {
          userDirectoryService.setLastMidnightGuestPurgeDay(today);
          return;
        }
        if (today > lastPurgeDay) {
          userDirectoryService.setLastMidnightGuestPurgeDay(today);
          const result = await purgeAllGuestAccounts();
          messagesHub.broadcastMidnightLogout(today, result.deletedCount);
          emitMidnightSse(today, result.deletedCount);
        }
      };
      void checkMidnight();
      setInterval(() => {
        void checkMidnight();
      }, 15_000).unref?.();
    },
  });

  // Admin Dashboard Protected APIs (requires x-novaos-admin: true)
  app.get('/api/admin/overview', async (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    const messages = messagesHub.getAdminOverview();
    const share = await fileShareService.listFilesAsync();
    const support = supportService.listRequests({ isAdmin: true });
    return res.json({
      uptimeSeconds: Math.round(process.uptime()),
      messages,
      share,
      support,
    });
  });

  app.post('/api/admin/messages/purge', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    messagesHub.purgeAllMessagesDailyHST('All message threads purged by Administrator.');
    return res.json({ ok: true });
  });

  // Dist and Environment Detection for Cloud Run & Dev
  const distPath = path.resolve(process.cwd(), 'dist');
  const distIndex = path.resolve(distPath, 'index.html');
  const distExists = fs.existsSync(distIndex);
  const isDev = process.env.NODE_ENV === 'development';
  const isProd = process.env.NODE_ENV === 'production' || (!isDev && distExists);

  if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'custom',
    });
    app.use(vite.middlewares);
    app.use('*', async (req, res, next) => {
      const url = req.originalUrl;
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        const rawHtml = fs.existsSync(indexPath)
          ? fs.readFileSync(indexPath, 'utf8')
          : `<!doctype html>
<html lang="en" class="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>NovaOS - Web Desktop Operating System</title>
  </head>
  <body class="bg-slate-950 text-slate-100 select-none overflow-hidden m-0 p-0 font-sans antialiased">
    <div id="root" class="w-screen h-screen overflow-hidden"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>`;
        const template = await vite.transformIndexHtml(url, rawHtml);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (e: any) {
        vite.ssrFixStacktrace(e);
        next(e);
      }
    });
  } else {
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(distIndex);
    });
  }

  // Sealed same-origin WebSocket relay (/api/v1/cdn/socket & /api/ws/w) + Nova Messages WS (/api/messages/ws) coexisting cleanly with Vite HMR
  httpServer.on('upgrade', (req, socket, head) => {
    try {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      if (reqUrl.pathname === '/api/messages/ws') {
        messagesHub.handleUpgrade(req, socket, head);
        return;
      }
      if (
        reqUrl.pathname === '/api/ws/chromium' ||
        reqUrl.pathname === '/api/v1/cdn/socket' ||
        reqUrl.pathname === '/api/ws/w'
      ) {
        const cookies = parseRequestCookies(req.headers.cookie);
        const queryCid = reqUrl.searchParams.get('clientId')?.trim() || '';
        const cookieCid = cookies['novaos_cid']?.trim() || '';
        const clientIds = Array.from(new Set([cookieCid, queryCid].filter(Boolean)));
        const username = cookies['novaos_username_v1']?.trim() || null;
        const ipAddress = String(
          (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
            req.socket?.remoteAddress ||
            'unknown'
        ).replace(/^::ffff:/, '');
        const wsAccess = moderationService.evaluateAccess({
          clientIds,
          username,
          ipAddress,
        });
        const isWebBlocked =
          Boolean(wsAccess.hardBlocked || wsAccess.softBlocked) ||
          (Boolean(wsAccess.partialBlocked) &&
            (wsAccess.blockedApps.includes('browser') ||
              wsAccess.blockedCapabilities.includes('web_browsing')));
        if (isWebBlocked) {
          socket.destroy();
          return;
        }
      }
      if (reqUrl.pathname === '/api/ws/chromium') {
        chromiumEngine.handleUpgrade(req, socket, head);
        return;
      }
      if (reqUrl.pathname !== '/api/v1/cdn/socket' && reqUrl.pathname !== '/api/ws/w') {
        return;
      }
      const rawKey = reqUrl.searchParams.get('k') || '';
      const dotIdx = rawKey.indexOf('.');
      if (dotIdx <= 0) {
        socket.destroy();
        return;
      }
      const sid = rawKey.slice(0, dotIdx);
      const token = rawKey.slice(dotIdx + 1);
      const sess = syncSessions.get(sid);
      if (!sess) {
        socket.destroy();
        return;
      }
      sess.lastUsedAt = Date.now();
      const targetWsUrl = unsealAssetToken(sess, token);
      if (!targetWsUrl || (!targetWsUrl.startsWith('ws://') && !targetWsUrl.startsWith('wss://'))) {
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (clientWs) => {
        try {
          const parsedWs = new URL(targetWsUrl);
          webTrafficService.record({
            url: targetWsUrl,
            method: 'WS',
            mode: 'e2ee',
            kind: 'websocket',
            statusCode: 101,
            blocked: false,
            title: `WebSocket (${parsedWs.hostname})`,
            clientId: sess.clientId,
            username: sess.username,
            ipAddress: sess.ipAddress,
          });
          const cookieHeader = getCookieHeaderForUrl(sess.cookieJar, parsedWs);
          const reqProto = req.headers['sec-websocket-protocol'];
          const protocols =
            typeof reqProto === 'string'
              ? reqProto.split(',').map((s) => s.trim()).filter(Boolean)
              : undefined;

          const upstream = new UpstreamWS(targetWsUrl, protocols, {
            headers: {
              'User-Agent': getSessionUserAgent(sess),
              Origin: parsedWs.origin.replace(/^ws/i, 'http'),
              'Accept-Language': 'en-US,en;q=0.9',
              ...(cookieHeader ? { Cookie: cookieHeader } : {}),
            },
          });

          const pendingToUpstream: Array<{ data: any; isBinary: boolean }> = [];
          const isValidCloseCode = (code: number) => code === 1000 || (code >= 3000 && code <= 4999);

          upstream.on('open', () => {
            while (pendingToUpstream.length > 0 && upstream.readyState === UpstreamWS.OPEN) {
              const item = pendingToUpstream.shift()!;
              upstream.send(item.data, { binary: item.isBinary });
            }
          });

          clientWs.on('message', (data, isBinary) => {
            sess.lastUsedAt = Date.now();
            if (upstream.readyState === UpstreamWS.OPEN) {
              upstream.send(data, { binary: isBinary });
            } else if (upstream.readyState === UpstreamWS.CONNECTING) {
              pendingToUpstream.push({ data, isBinary });
            }
          });

          upstream.on('message', (data, isBinary) => {
            sess.lastUsedAt = Date.now();
            if (clientWs.readyState === clientWs.OPEN) {
              clientWs.send(data, { binary: isBinary });
            }
          });

          upstream.on('close', (code, reason) => {
            if (clientWs.readyState === clientWs.OPEN || clientWs.readyState === clientWs.CONNECTING) {
              try {
                if (isValidCloseCode(code)) {
                  clientWs.close(code, reason?.toString() || '');
                } else {
                  clientWs.close();
                }
              } catch {
                clientWs.terminate();
              }
            }
          });

          clientWs.on('close', (code, reason) => {
            if (upstream.readyState === UpstreamWS.OPEN || upstream.readyState === UpstreamWS.CONNECTING) {
              try {
                if (isValidCloseCode(code)) {
                  upstream.close(code, reason?.toString() || '');
                } else {
                  upstream.close();
                }
              } catch {
                upstream.terminate();
              }
            }
          });

          upstream.on('error', () => {
            try { clientWs.close(); } catch { clientWs.terminate(); }
          });
          clientWs.on('error', () => {
            try { upstream.close(); } catch { upstream.terminate(); }
          });
        } catch {
          try { clientWs.close(); } catch { clientWs.terminate(); }
        }
      });
    } catch {
      try { socket.destroy(); } catch {}
    }
  });

  const portNumber = parseInt(String(PORT), 10) || 3000;
  httpServer.listen(portNumber, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${portNumber} [mode: ${isProd ? 'production' : 'development'}]`);
  });
}

startServer();
