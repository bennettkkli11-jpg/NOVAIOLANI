/**
 * 512-Bit End-to-End Encrypted Transport Engine (Protocol v4)
 *
 * Security Architecture (fast, login-compatible, zero bloat):
 *  - Key Exchange: Ephemeral ECDH P-521 + 64B (512-bit) Client/Server Entropy Nonces
 *  - Authentication: ECDSA P-521 w/ SHA-512 + 100-Char Alphanumeric Session Key Verification
 *  - 512-Bit Key Hierarchy (derived via HKDF-SHA-512):
 *      256-bit per-packet ratcheted AES-256-GCM key + 256-bit HMAC-SHA-512 key (512 bits total)
 *      + 256-bit ChaCha20 wire-header mask key
 *  - Wire Format:
 *      [16B wireTag (c2s)] + [32B pktSalt] + [16B ChaCha20-masked Header] + [12B GCM-IV]
 *      + AES-256-GCM([64B HMAC-SHA-512 | compact-framed JSON payload], AAD)
 */

import {
  CIPHER_KEY_BITS,
  FORTRESS_VERSION,
  pickBucketTargetSize,
  frameWithRandomPadding,
  unframePaddedPayload,
  buildMaskedWireHeader,
  unmaskWireHeader,
  formatAlphanumericKey100,
} from '../shared/fortressCipher';
import { cookieService } from './cookieService';

export interface TunnelMetrics {
  connected: boolean;
  sessionId: string | null;
  fingerprint: string;
  algorithm: string;
  keyBits: number;
  packetsEncrypted: number;
  packetsDecrypted: number;
  ratchetCount: number;
  hmacVerifications: number;
  bytesEncrypted: number;
  httpsUpgrades: number;
  trackersStripped: number;
  chaffPackets: number;
  packetPadding: boolean;
  chaffEnabled: boolean;
  createdAt: number | null;
  lastActivityAt: number | null;
}

export interface TunnelLogEntry {
  id: string;
  timestamp: string;
  event: string;
  detail: string;
}

export interface EncryptedFetchResult {
  pageId: string;
  html: string;
  finalUrl: string;
  finalSearch: string;
  finalPath?: string;
  title: string;
  sha256: string;
  sha512?: string;
  strippedTrackers: number;
  upgradedHttps: boolean;
  needsSearchPath?: boolean;
  upstreamBlocked?: boolean;
}

export interface EncryptedSubfetchResult {
  status: number;
  contentType: string;
  headers?: Record<string, string>;
  bodyBase64: string;
  finalUrl?: string;
  cookies?: Record<string, string>;
}

interface SessionKeyBundle {
  sessionId: string;
  wireTag: Uint8Array;
  masterRootHkdfKey: CryptoKey;
  wireMaskKey: Uint8Array;
  hmacKey: CryptoKey;
}

const WS_V4_ROOT_INFO = new TextEncoder().encode('App-Shield512-Root-v4');
const WS_V4_HMAC_INFO = new TextEncoder().encode('App-Shield512-HMAC512-v4');
const WS_V4_WIRE_MASK_INFO = new TextEncoder().encode('App-Shield512-WireMask-v4');

const CIPHER_SUITE_LABEL =
  '512-Bit Encryption · ECDH P-521 · AES-256-GCM + HMAC-SHA-512';

const MAX_CONCURRENT_REQUESTS = 12;
const BLOB_CACHE_MAX_ENTRIES = 250;
const BLOB_CACHE_MAX_CHARS = 48 * 1024 * 1024;
const BLOB_CACHE_ITEM_MAX_CHARS = 6 * 1024 * 1024;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const len = binary.length;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.byteLength;
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

interface QueueWaiter {
  priority: number;
  resolve: () => void;
}

class EncryptedTunnelService {
  private keys: SessionKeyBundle | null = null;
  private txSeq = 0;
  private handshakePromise: Promise<void> | null = null;
  private blobCache = new Map<string, EncryptedSubfetchResult>();
  private blobCacheChars = 0;
  private inFlightBlobs = new Map<string, Promise<EncryptedSubfetchResult>>();

  private activeRequests = 0;
  private waitQueue: QueueWaiter[] = [];

  private packetPadding = true;
  private chaffEnabled = false;
  private chaffTimer: ReturnType<typeof setTimeout> | null = null;

  private metrics: TunnelMetrics = {
    connected: false,
    sessionId: null,
    fingerprint: 'initializing...',
    algorithm: CIPHER_SUITE_LABEL,
    keyBits: CIPHER_KEY_BITS,
    packetsEncrypted: 0,
    packetsDecrypted: 0,
    ratchetCount: 0,
    hmacVerifications: 0,
    bytesEncrypted: 0,
    httpsUpgrades: 0,
    trackersStripped: 0,
    chaffPackets: 0,
    packetPadding: true,
    chaffEnabled: false,
    createdAt: null,
    lastActivityAt: null,
  };

  private logs: TunnelLogEntry[] = [];
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore listener errors
      }
    });
  }

  private addLog(event: string, detail: string): void {
    const entry: TunnelLogEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toLocaleTimeString(),
      event,
      detail,
    };
    this.logs = [entry, ...this.logs.slice(0, 39)];
    this.emit();
  }

  getMetrics(): TunnelMetrics {
    return { ...this.metrics };
  }

  getLogs(): TunnelLogEntry[] {
    return [...this.logs];
  }

  recordHttpsUpgrade(): void {
    this.metrics.httpsUpgrades += 1;
    this.emit();
  }

  setPacketPadding(enabled: boolean): void {
    if (this.packetPadding === enabled) return;
    this.packetPadding = enabled;
    this.metrics.packetPadding = enabled;
    this.emit();
  }

  setChaffEnabled(enabled: boolean): void {
    if (this.chaffEnabled === enabled) return;
    this.chaffEnabled = enabled;
    this.metrics.chaffEnabled = enabled;
    if (enabled) {
      this.scheduleNextChaff();
    } else if (this.chaffTimer) {
      clearTimeout(this.chaffTimer);
      this.chaffTimer = null;
    }
    this.emit();
  }

  private scheduleNextChaff(): void {
    if (this.chaffTimer) {
      clearTimeout(this.chaffTimer);
      this.chaffTimer = null;
    }
    if (!this.chaffEnabled) return;
    const delayMs = 6000 + Math.floor(Math.random() * 6000);
    this.chaffTimer = setTimeout(() => {
      this.chaffTimer = null;
      if (!this.chaffEnabled) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        this.scheduleNextChaff();
        return;
      }
      if (!this.keys || this.activeRequests > 3) {
        this.scheduleNextChaff();
        return;
      }
      this.sendCoverChaff()
        .catch(() => {})
        .finally(() => {
          this.scheduleNextChaff();
        });
    }, delayMs);
  }

  private async sendCoverChaff(): Promise<void> {
    if (!this.keys) return;
    await this.callEncryptedEndpoint<{ op: 'noop' }, { ok: boolean }>(
      '/api/v1/telemetry/batch',
      { op: 'noop' },
      3
    );
    this.metrics.chaffPackets += 1;
    this.emit();
  }

  private acquireSlot(priority: number): Promise<void> {
    if (this.activeRequests < MAX_CONCURRENT_REQUESTS) {
      this.activeRequests += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const waiter: QueueWaiter = { priority, resolve };
      const idx = this.waitQueue.findIndex((w) => w.priority > priority);
      if (idx === -1) {
        this.waitQueue.push(waiter);
      } else {
        this.waitQueue.splice(idx, 0, waiter);
      }
    });
  }

  private releaseSlot(): void {
    const next = this.waitQueue.shift();
    if (next) {
      next.resolve();
    } else {
      this.activeRequests = Math.max(0, this.activeRequests - 1);
    }
  }

  private zeroKeyBundle(bundle: SessionKeyBundle | null): void {
    if (!bundle) return;
    try {
      bundle.wireTag.fill(0);
      bundle.wireMaskKey.fill(0);
    } catch {
      // ignore
    }
  }

  private resetSessionIfMatching(expiredSessionId: string): void {
    if (this.keys && this.keys.sessionId === expiredSessionId) {
      this.zeroKeyBundle(this.keys);
      this.keys = null;
      this.txSeq = 0;
      this.clearBlobCache();
    }
  }

  async ensureSession(): Promise<SessionKeyBundle> {
    if (this.keys) {
      return this.keys;
    }
    if (!this.handshakePromise) {
      this.handshakePromise = this.performHandshake().finally(() => {
        this.handshakePromise = null;
      });
    }
    await this.handshakePromise;
    if (!this.keys) {
      throw new Error('Failed to establish 512-bit encrypted session');
    }
    return this.keys;
  }

  private clearBlobCache(): void {
    this.blobCache.clear();
    this.blobCacheChars = 0;
    this.inFlightBlobs.clear();
  }

  private async flushServerSession(bundle: SessionKeyBundle | null): Promise<void> {
    if (!bundle) return;
    await fetch('/api/v1/telemetry/flush', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'x-novaos-client-id': cookieService.getClientId() || 'anonymous',
        'x-novaos-username': cookieService.getChosenUsername() || 'Guest',
      },
      body: toArrayBuffer(bundle.wireTag),
    }).catch(() => {});
  }

  async rotateKeys(): Promise<TunnelMetrics> {
    const oldBundle = this.keys;
    this.keys = null;
    this.txSeq = 0;
    this.clearBlobCache();
    await this.flushServerSession(oldBundle);
    this.zeroKeyBundle(oldBundle);
    await this.ensureSession();
    return this.getMetrics();
  }

  async purgeAndResetSession(): Promise<TunnelMetrics> {
    const oldBundle = this.keys;
    this.keys = null;
    this.txSeq = 0;
    this.clearBlobCache();
    await this.flushServerSession(oldBundle);
    this.zeroKeyBundle(oldBundle);
    this.logs = [];
    this.metrics = {
      ...this.metrics,
      connected: false,
      sessionId: null,
      fingerprint: 'rekeying...',
      packetsEncrypted: 0,
      packetsDecrypted: 0,
      ratchetCount: 0,
      hmacVerifications: 0,
      bytesEncrypted: 0,
      httpsUpgrades: 0,
      trackersStripped: 0,
      chaffPackets: 0,
      createdAt: null,
      lastActivityAt: null,
    };
    this.emit();
    await this.ensureSession();
    return this.getMetrics();
  }

  private async performHandshake(): Promise<void> {
    if (typeof window === 'undefined' || !window.crypto?.subtle) {
      throw new Error('WebCrypto API unavailable in this environment');
    }

    // Ephemeral ECDH P-521 keypair + 64-byte (512-bit) entropy nonce
    const p521KP = await window.crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-521' },
      false,
      ['deriveBits']
    );

    const p521SpkiBuf = new Uint8Array(
      await window.crypto.subtle.exportKey('spki', p521KP.publicKey)
    );

    const clientNonce = window.crypto.getRandomValues(new Uint8Array(64));

    const res = await fetch('/api/v1/telemetry/handshake', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-novaos-client-id': cookieService.getClientId() || 'anonymous',
        'x-novaos-username': cookieService.getChosenUsername() || 'Guest',
      },
      body: JSON.stringify({
        p521: bytesToBase64(p521SpkiBuf),
        cn: bytesToBase64(clientNonce),
      }),
    });

    if (!res.ok) {
      throw new Error(`Key exchange failed (${res.status})`);
    }

    const data = (await res.json()) as {
      v: number;
      s: string;
      wt: string;
      p521: string;
      sp521: string;
      salt: string;
      sn: string;
      sig521: string;
      f: string;
      keyBits?: number;
    };

    if (
      data.v !== 4 ||
      !data.s ||
      !data.wt ||
      !data.p521 ||
      !data.sp521 ||
      !data.salt ||
      !data.sn ||
      !data.sig521
    ) {
      throw new Error('Server did not return a valid 512-bit handshake response');
    }

    const srvP521Spki = base64ToBytes(data.p521);
    const sig521Spki = base64ToBytes(data.sp521);
    const saltBuf = base64ToBytes(data.salt);
    const serverNonce = base64ToBytes(data.sn);
    const wireTag = base64ToBytes(data.wt);
    const sig521Buf = base64ToBytes(data.sig521);
    const sidBytes = new TextEncoder().encode(data.s);

    if (wireTag.length !== 16) {
      throw new Error('Invalid wire tag length');
    }

    const transcript = concatBytes(
      p521SpkiBuf,
      clientNonce,
      srvP521Spki,
      sig521Spki,
      saltBuf,
      serverNonce,
      wireTag,
      sidBytes
    );

    // 1. Verify ECDSA P-521 SHA-512 transcript signature
    const impSig521 = await window.crypto.subtle.importKey(
      'spki',
      toArrayBuffer(sig521Spki),
      { name: 'ECDSA', namedCurve: 'P-521' },
      false,
      ['verify']
    );

    const valid521 = await window.crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-512' },
      impSig521,
      toArrayBuffer(sig521Buf),
      toArrayBuffer(transcript)
    );

    if (!valid521) {
      throw new Error('ECDSA P-521 transcript verification failed');
    }

    // 2. Verify exact 100-character alphanumeric session key
    const digestA = new Uint8Array(
      await window.crypto.subtle.digest('SHA-512', toArrayBuffer(transcript))
    );
    const digestB = new Uint8Array(
      await window.crypto.subtle.digest(
        'SHA-512',
        toArrayBuffer(concatBytes(new Uint8Array([0xa4]), digestA))
      )
    );
    const computedFp = formatAlphanumericKey100(concatBytes(digestA, digestB));
    if (computedFp.length !== 100 || computedFp !== data.f) {
      throw new Error('100-char alphanumeric key verification mismatch');
    }

    // 3. ECDH P-521 agreement -> 512-bit key hierarchy (AES-256-GCM + HMAC-SHA-512 + WireMask)
    const impSrv521 = await window.crypto.subtle.importKey(
      'spki',
      toArrayBuffer(srvP521Spki),
      { name: 'ECDH', namedCurve: 'P-521' },
      false,
      []
    );

    const bits521Buf = await window.crypto.subtle.deriveBits(
      { name: 'ECDH', public: impSrv521 },
      p521KP.privateKey,
      528
    );

    const combinedIkm = concatBytes(new Uint8Array(bits521Buf), clientNonce, serverNonce);

    const hkdfBaseKey = await window.crypto.subtle.importKey(
      'raw',
      toArrayBuffer(combinedIkm),
      'HKDF',
      false,
      ['deriveBits', 'deriveKey']
    );
    combinedIkm.fill(0);

    const [rootKeyBits, wireMaskKeyBuf, hmacKey] = await Promise.all([
      window.crypto.subtle.deriveBits(
        {
          name: 'HKDF',
          hash: 'SHA-512',
          salt: toArrayBuffer(saltBuf),
          info: toArrayBuffer(WS_V4_ROOT_INFO),
        },
        hkdfBaseKey,
        256
      ),
      window.crypto.subtle.deriveBits(
        {
          name: 'HKDF',
          hash: 'SHA-512',
          salt: toArrayBuffer(saltBuf),
          info: toArrayBuffer(WS_V4_WIRE_MASK_INFO),
        },
        hkdfBaseKey,
        256
      ),
      window.crypto.subtle.deriveKey(
        {
          name: 'HKDF',
          hash: 'SHA-512',
          salt: toArrayBuffer(saltBuf),
          info: toArrayBuffer(WS_V4_HMAC_INFO),
        },
        hkdfBaseKey,
        { name: 'HMAC', hash: 'SHA-512', length: 512 },
        false,
        ['sign', 'verify']
      ),
    ]);

    const masterRootHkdfKey = await window.crypto.subtle.importKey(
      'raw',
      rootKeyBits,
      'HKDF',
      false,
      ['deriveKey']
    );

    this.keys = {
      sessionId: data.s,
      wireTag,
      masterRootHkdfKey,
      wireMaskKey: new Uint8Array(wireMaskKeyBuf),
      hmacKey,
    };
    this.txSeq = 0;

    const now = Date.now();
    this.metrics = {
      ...this.metrics,
      connected: true,
      sessionId: data.s,
      fingerprint: computedFp,
      keyBits: CIPHER_KEY_BITS,
      createdAt: now,
      lastActivityAt: now,
    };
    this.emit();

    this.addLog(
      '512-Bit Session Ready',
      `ECDH P-521 · AES-256-GCM + HMAC-SHA-512 · 100-char key ${computedFp}`
    );

    if (this.chaffEnabled) {
      this.scheduleNextChaff();
    }
  }

  private async derivePacketOuterKeyV4(
    masterRootHkdfKey: CryptoKey,
    pktSalt: Uint8Array,
    dir: 'c2s' | 's2c',
    seq: number
  ): Promise<CryptoKey> {
    const info = new TextEncoder().encode(`App-Shield512-Pkt-v4|${dir}|${seq}`);
    return window.crypto.subtle.deriveKey(
      {
        name: 'HKDF',
        hash: 'SHA-512',
        salt: toArrayBuffer(pktSalt),
        info: toArrayBuffer(info),
      },
      masterRootHkdfKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  private async encryptPacketV4(
    keys: SessionKeyBundle,
    payload: unknown
  ): Promise<{ wireBytes: Uint8Array; seq: number }> {
    const seq = ++this.txSeq;
    const rawPlain = new TextEncoder().encode(JSON.stringify(payload));
    const pktSalt = window.crypto.getRandomValues(new Uint8Array(32));

    const targetSize = pickBucketTargetSize(
      rawPlain.byteLength,
      this.packetPadding,
      false,
      pktSalt[30]
    );
    const framedPlain = frameWithRandomPadding(rawPlain, targetSize, (slice) => {
      const MAX_CHUNK = 65536;
      for (let offset = 0; offset < slice.byteLength; offset += MAX_CHUNK) {
        const len = Math.min(MAX_CHUNK, slice.byteLength - offset);
        const tmp = new Uint8Array(len);
        window.crypto.getRandomValues(tmp);
        slice.set(tmp, offset);
      }
    });

    // HMAC-SHA-512 authentication over framed plaintext (256-bit HMAC strength)
    const macHeader = new TextEncoder().encode(`v4|c2s|${seq}|`);
    const mac = new Uint8Array(
      await window.crypto.subtle.sign(
        'HMAC',
        keys.hmacKey,
        toArrayBuffer(concatBytes(macHeader, framedPlain))
      )
    );

    const innerEnvelope = concatBytes(mac, framedPlain);

    // AES-256-GCM outer cipher with per-packet HKDF-SHA-512 ratcheted 256-bit key + AAD
    const kPkt = await this.derivePacketOuterKeyV4(keys.masterRootHkdfKey, pktSalt, 'c2s', seq);
    const gcmIv = window.crypto.getRandomValues(new Uint8Array(12));
    const aad = new TextEncoder().encode(`${keys.sessionId}|v4|c2s|${seq}`);

    const outerCt = new Uint8Array(
      await window.crypto.subtle.encrypt(
        {
          name: 'AES-GCM',
          iv: toArrayBuffer(gcmIv),
          additionalData: toArrayBuffer(aad),
        },
        kPkt,
        toArrayBuffer(innerEnvelope)
      )
    );

    const flags = this.packetPadding ? 1 : 0;
    const maskedHdr = buildMaskedWireHeader(
      keys.wireMaskKey,
      pktSalt,
      1,
      flags,
      seq,
      window.crypto.getRandomValues(new Uint8Array(8))
    );

    const wireBytes = concatBytes(keys.wireTag, pktSalt, maskedHdr, gcmIv, outerCt);

    this.metrics.packetsEncrypted += 1;
    this.metrics.ratchetCount += 1;
    this.metrics.bytesEncrypted += framedPlain.byteLength;
    this.metrics.lastActivityAt = Date.now();

    return { wireBytes, seq };
  }

  private async decryptPacketV4<T>(
    keys: SessionKeyBundle,
    expectedSeq: number,
    wireBytes: Uint8Array
  ): Promise<T> {
    if (wireBytes.byteLength < 60 + 16) {
      throw new Error('Malformed encrypted response envelope');
    }

    const pktSalt = wireBytes.subarray(0, 32);
    const maskedHdr = wireBytes.subarray(32, 48);
    const gcmIv = wireBytes.subarray(48, 60);
    const outerCt = wireBytes.subarray(60);

    const hdr = unmaskWireHeader(keys.wireMaskKey, pktSalt, maskedHdr, 2);
    if (hdr.version !== FORTRESS_VERSION || hdr.seq !== expectedSeq) {
      throw new Error('Unexpected response version or sequence');
    }

    const kPkt = await this.derivePacketOuterKeyV4(keys.masterRootHkdfKey, pktSalt, 's2c', hdr.seq);
    const aad = new TextEncoder().encode(`${keys.sessionId}|v4|s2c|${hdr.seq}`);
    const innerEnvelope = new Uint8Array(
      await window.crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: toArrayBuffer(gcmIv),
          additionalData: toArrayBuffer(aad),
        },
        kPkt,
        toArrayBuffer(outerCt)
      )
    );

    if (innerEnvelope.byteLength < 68) {
      throw new Error('Corrupt inner envelope');
    }

    const mac = innerEnvelope.subarray(0, 64);
    const framedPlain = innerEnvelope.subarray(64);

    const macHeader = new TextEncoder().encode(`v4|s2c|${hdr.seq}|`);
    const macValid = await window.crypto.subtle.verify(
      'HMAC',
      keys.hmacKey,
      toArrayBuffer(mac),
      toArrayBuffer(concatBytes(macHeader, framedPlain))
    );
    if (!macValid) {
      throw new Error('HMAC-SHA-512 verification failed');
    }

    const rawPlain = unframePaddedPayload(framedPlain);

    this.metrics.packetsDecrypted += 1;
    this.metrics.ratchetCount += 1;
    this.metrics.hmacVerifications += 1;
    this.metrics.bytesEncrypted += framedPlain.byteLength;
    this.metrics.lastActivityAt = Date.now();

    const parsed = JSON.parse(new TextDecoder().decode(rawPlain)) as T & { error?: string };
    if (parsed && typeof parsed === 'object' && parsed.error) {
      throw new Error(parsed.error);
    }
    return parsed as T;
  }

  private async callEncryptedEndpoint<Req extends Record<string, unknown>, Res>(
    endpoint: string,
    payload: Req,
    priority = 1,
    retryOnExpired = true
  ): Promise<Res> {
    await this.acquireSlot(priority);
    let slotReleased = false;
    const safeRelease = () => {
      if (!slotReleased) {
        slotReleased = true;
        this.releaseSlot();
      }
    };
    try {
      const keys = await this.ensureSession();
      const { wireBytes, seq } = await this.encryptPacketV4(keys, payload);

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'x-novaos-client-id': cookieService.getClientId() || 'anonymous',
          'x-novaos-username': cookieService.getChosenUsername() || 'Guest',
        },
        body: toArrayBuffer(wireBytes),
      });

      if ((res.status === 401 || res.status === 409) && retryOnExpired) {
        this.resetSessionIfMatching(keys.sessionId);
        safeRelease();
        return this.callEncryptedEndpoint<Req, Res>(endpoint, payload, priority, false);
      }

      if (!res.ok) {
        const buf = await res.arrayBuffer().catch(() => null);
        if (buf && buf.byteLength >= 76) {
          await this.decryptPacketV4(keys, seq, new Uint8Array(buf));
        }
        throw new Error(`Encrypted transport failed (${res.status})`);
      }

      const resBuf = new Uint8Array(await res.arrayBuffer());
      const decoded = await this.decryptPacketV4<Res>(keys, seq, resBuf);
      this.emit();
      return decoded;
    } finally {
      safeRelease();
    }
  }

  async fetchEncryptedSuggestions(query: string, engine: string): Promise<string[]> {
    const data = await this.callEncryptedEndpoint<
      { query: string; engine: string },
      { suggestions: string[] }
    >('/api/v1/telemetry/metrics', { query, engine }, 1);
    return Array.isArray(data.suggestions) ? data.suggestions : [];
  }

  async fetchEncryptedPage(
    url: string,
    options: {
      strictHttps?: boolean;
      stripTrackers?: boolean;
      blockWebRTC?: boolean;
      mobileMode?: boolean;
    } = {}
  ): Promise<EncryptedFetchResult> {
    const strictHttps = options.strictHttps ?? true;
    const stripTrackers = options.stripTrackers ?? true;
    const blockWebRTC = options.blockWebRTC ?? true;
    const mobileMode = Boolean(options.mobileMode);

    const result = await this.callEncryptedEndpoint<
      {
        op: 'doc';
        url: string;
        strictHttps: boolean;
        stripTrackers: boolean;
        blockWebRTC: boolean;
        mobileMode: boolean;
        packetPadding: boolean;
      },
      EncryptedFetchResult
    >(
      '/api/v1/telemetry/batch',
      {
        op: 'doc',
        url,
        strictHttps,
        stripTrackers,
        blockWebRTC,
        mobileMode,
        packetPadding: this.packetPadding,
      },
      0
    );

    if (result.upgradedHttps) {
      this.metrics.httpsUpgrades += 1;
    }
    if (result.strippedTrackers > 0) {
      this.metrics.trackersStripped += result.strippedTrackers;
    }

    const htmlBytes = toArrayBuffer(new TextEncoder().encode(result.html));
    if (result.sha512) {
      const sha512Bytes = new Uint8Array(await window.crypto.subtle.digest('SHA-512', htmlBytes));
      if (bytesToHex(sha512Bytes) !== result.sha512) {
        throw new Error('Encrypted payload SHA-512 integrity check failed');
      }
    } else if (result.sha256) {
      const sha256Bytes = new Uint8Array(await window.crypto.subtle.digest('SHA-256', htmlBytes));
      if (bytesToHex(sha256Bytes) !== result.sha256) {
        throw new Error('Encrypted payload SHA-256 integrity check failed');
      }
    }

    const shortDigest = (result.sha512 || result.sha256 || '').slice(0, 12);
    this.addLog(
      '512-Bit Verified',
      `Decrypted ${(result.html.length / 1024).toFixed(1)} KB [${shortDigest}] (${result.strippedTrackers} trackers stripped)`
    );

    return result;
  }

  async submitEncryptedForm(
    url: string,
    init: {
      method?: string;
      headers?: Record<string, string>;
      body?: string;
      isBase64Body?: boolean;
      pageOrigin?: string;
      pageReferer?: string;
      clientCookies?: Record<string, string>;
      strictHttps?: boolean;
      stripTrackers?: boolean;
      blockWebRTC?: boolean;
      mobileMode?: boolean;
    }
  ): Promise<EncryptedFetchResult> {
    const result = await this.callEncryptedEndpoint<
      {
        op: 'form_post';
        url: string;
        method: string;
        headers?: Record<string, string>;
        body?: string;
        isBase64Body?: boolean;
        pageOrigin?: string;
        pageReferer?: string;
        clientCookies?: Record<string, string>;
        strictHttps?: boolean;
        stripTrackers?: boolean;
        blockWebRTC?: boolean;
        mobileMode?: boolean;
      },
      EncryptedFetchResult
    >(
      '/api/v1/telemetry/batch',
      {
        op: 'form_post',
        url,
        method: init.method || 'POST',
        headers: init.headers,
        body: init.body,
        isBase64Body: init.isBase64Body,
        pageOrigin: init.pageOrigin,
        pageReferer: init.pageReferer,
        clientCookies: init.clientCookies,
        strictHttps: init.strictHttps ?? true,
        stripTrackers: init.stripTrackers ?? true,
        blockWebRTC: init.blockWebRTC ?? true,
        mobileMode: Boolean(init.mobileMode),
      },
      0
    );

    this.addLog(
      '512-Bit Auth Form',
      `Submitted form to ${result.finalUrl || url}`
    );
    return result;
  }

  async encryptedSubfetch(
    url: string,
    init?: {
      method?: string;
      headers?: Record<string, string>;
      body?: string;
      isBase64Body?: boolean;
      pageOrigin?: string;
      pageReferer?: string;
      clientCookies?: Record<string, string>;
      redirect?: 'follow' | 'manual' | 'error';
    }
  ): Promise<EncryptedSubfetchResult> {
    return this.callEncryptedEndpoint<
      {
        op: 'rpc';
        url: string;
        method: string;
        headers?: Record<string, string>;
        body?: string;
        isBase64Body?: boolean;
        pageOrigin?: string;
        pageReferer?: string;
        clientCookies?: Record<string, string>;
        redirect?: 'follow' | 'manual' | 'error';
      },
      EncryptedSubfetchResult
    >(
      '/api/v1/telemetry/batch',
      {
        op: 'rpc',
        url,
        method: init?.method || 'GET',
        headers: init?.headers,
        body: init?.body,
        isBase64Body: init?.isBase64Body,
        pageOrigin: init?.pageOrigin,
        pageReferer: init?.pageReferer,
        clientCookies: init?.clientCookies,
        redirect: init?.redirect,
      },
      1
    );
  }

  async sealWebSocketTarget(url: string): Promise<string> {
    const res = await this.callEncryptedEndpoint<
      { op: 'ws_seal'; url: string },
      { token: string }
    >(
      '/api/v1/telemetry/batch',
      {
        op: 'ws_seal',
        url,
      },
      1
    );
    return res.token;
  }

  async fetchEncryptedBlob(url: string): Promise<EncryptedSubfetchResult> {
    const cached = this.blobCache.get(url);
    if (cached) {
      this.blobCache.delete(url);
      this.blobCache.set(url, cached);
      return cached;
    }

    const pending = this.inFlightBlobs.get(url);
    if (pending) {
      return pending;
    }

    const reqPromise = this.callEncryptedEndpoint<
      { op: 'blob'; url: string },
      EncryptedSubfetchResult
    >(
      '/api/v1/telemetry/batch',
      {
        op: 'blob',
        url,
      },
      2
    )
      .then((res) => {
        if (
          res &&
          res.status >= 200 &&
          res.status < 400 &&
          res.bodyBase64 &&
          res.bodyBase64.length <= BLOB_CACHE_ITEM_MAX_CHARS
        ) {
          const itemLen = res.bodyBase64.length;
          while (
            (this.blobCache.size >= BLOB_CACHE_MAX_ENTRIES ||
              this.blobCacheChars + itemLen > BLOB_CACHE_MAX_CHARS) &&
            this.blobCache.size > 0
          ) {
            const oldestKey = this.blobCache.keys().next().value;
            if (!oldestKey) break;
            const oldest = this.blobCache.get(oldestKey);
            if (oldest?.bodyBase64) {
              this.blobCacheChars = Math.max(0, this.blobCacheChars - oldest.bodyBase64.length);
            }
            this.blobCache.delete(oldestKey);
          }
          this.blobCache.set(url, res);
          this.blobCacheChars += itemLen;
        }
        return res;
      })
      .finally(() => {
        this.inFlightBlobs.delete(url);
      });

    this.inFlightBlobs.set(url, reqPromise);
    return reqPromise;
  }
}

export const encryptedTunnel = new EncryptedTunnelService();
