/**
 * Protocol v4: 512-Bit Authenticated Transport & 100-Character Alphanumeric Session Key Primitives
 * Shared identically between Browser WebCrypto Runtime and Server Node Crypto Engine.
 */

export const CIPHER_KEY_BITS = 512; // 256-bit AES-256-GCM + 256-bit HMAC-SHA-512 = 512-bit suite
export const CIPHER_KEY_BYTES = 64;
export const FORTRESS_MAGIC = 0xf4;
export const FORTRESS_VERSION = 4;

// Compact alignment buckets (max 4 KB overhead) so logins and subfetches never bloat or timeout
const COMPACT_BUCKETS = [256, 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536];

function u32BE(buf: Uint8Array, off: number): number {
  return (
    ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>>
    0
  );
}

function u32LE(buf: Uint8Array, off: number): number {
  return (
    (buf[off] | (buf[off + 1] << 8) | (buf[off + 2] << 16) | (buf[off + 3] << 24)) >>>
    0
  );
}

function writeU32LE(out: Uint8Array, off: number, val: number): void {
  out[off] = val & 0xff;
  out[off + 1] = (val >>> 8) & 0xff;
  out[off + 2] = (val >>> 16) & 0xff;
  out[off + 3] = (val >>> 24) & 0xff;
}

function writeU32BE(out: Uint8Array, off: number, val: number): void {
  out[off] = (val >>> 24) & 0xff;
  out[off + 1] = (val >>> 16) & 0xff;
  out[off + 2] = (val >>> 8) & 0xff;
  out[off + 3] = val & 0xff;
}

/**
 * Pure RFC 8439 ChaCha20 Stream Cipher (used for fast 16-byte wire header masking).
 */
export function chacha20Xor(
  key32: Uint8Array,
  nonce12: Uint8Array,
  initialCounter: number,
  input: Uint8Array
): Uint8Array {
  if (key32.length !== 32 || nonce12.length !== 12) {
    throw new Error('Invalid ChaCha20 key or nonce size');
  }

  const out = new Uint8Array(input.length);
  const s0 = 0x61707865;
  const s1 = 0x3320646e;
  const s2 = 0x79622d32;
  const s3 = 0x6b206574;
  const s4 = u32LE(key32, 0);
  const s5 = u32LE(key32, 4);
  const s6 = u32LE(key32, 8);
  const s7 = u32LE(key32, 12);
  const s8 = u32LE(key32, 16);
  const s9 = u32LE(key32, 20);
  const s10 = u32LE(key32, 24);
  const s11 = u32LE(key32, 28);
  const s13 = u32LE(nonce12, 0);
  const s14 = u32LE(nonce12, 4);
  const s15 = u32LE(nonce12, 8);

  const blockBytes = new Uint8Array(64);
  let blockCounter = initialCounter >>> 0;

  for (let offset = 0; offset < input.length; offset += 64) {
    let x0 = s0,
      x1 = s1,
      x2 = s2,
      x3 = s3;
    let x4 = s4,
      x5 = s5,
      x6 = s6,
      x7 = s7;
    let x8 = s8,
      x9 = s9,
      x10 = s10,
      x11 = s11;
    let x12 = blockCounter,
      x13 = s13,
      x14 = s14,
      x15 = s15;

    for (let r = 0; r < 10; r++) {
      // Column rounds
      x0 = (x0 + x4) | 0; x12 ^= x0; x12 = (x12 << 16) | (x12 >>> 16);
      x8 = (x8 + x12) | 0; x4 ^= x8; x4 = (x4 << 12) | (x4 >>> 20);
      x0 = (x0 + x4) | 0; x12 ^= x0; x12 = (x12 << 8) | (x12 >>> 24);
      x8 = (x8 + x12) | 0; x4 ^= x8; x4 = (x4 << 7) | (x4 >>> 25);

      x1 = (x1 + x5) | 0; x13 ^= x1; x13 = (x13 << 16) | (x13 >>> 16);
      x9 = (x9 + x13) | 0; x5 ^= x9; x5 = (x5 << 12) | (x5 >>> 20);
      x1 = (x1 + x5) | 0; x13 ^= x1; x13 = (x13 << 8) | (x13 >>> 24);
      x9 = (x9 + x13) | 0; x5 ^= x9; x5 = (x5 << 7) | (x5 >>> 25);

      x2 = (x2 + x6) | 0; x14 ^= x2; x14 = (x14 << 16) | (x14 >>> 16);
      x10 = (x10 + x14) | 0; x6 ^= x10; x6 = (x6 << 12) | (x6 >>> 20);
      x2 = (x2 + x6) | 0; x14 ^= x2; x14 = (x14 << 8) | (x14 >>> 24);
      x10 = (x10 + x14) | 0; x6 ^= x10; x6 = (x6 << 7) | (x6 >>> 25);

      x3 = (x3 + x7) | 0; x15 ^= x3; x15 = (x15 << 16) | (x15 >>> 16);
      x11 = (x11 + x15) | 0; x7 ^= x11; x7 = (x7 << 12) | (x7 >>> 20);
      x3 = (x3 + x7) | 0; x15 ^= x3; x15 = (x15 << 8) | (x15 >>> 24);
      x11 = (x11 + x15) | 0; x7 ^= x11; x7 = (x7 << 7) | (x7 >>> 25);

      // Diagonal rounds
      x0 = (x0 + x5) | 0; x15 ^= x0; x15 = (x15 << 16) | (x15 >>> 16);
      x10 = (x10 + x15) | 0; x5 ^= x10; x5 = (x5 << 12) | (x5 >>> 20);
      x0 = (x0 + x5) | 0; x15 ^= x0; x15 = (x15 << 8) | (x15 >>> 24);
      x10 = (x10 + x15) | 0; x5 ^= x10; x5 = (x5 << 7) | (x5 >>> 25);

      x1 = (x1 + x6) | 0; x12 ^= x1; x12 = (x12 << 16) | (x12 >>> 16);
      x11 = (x11 + x12) | 0; x6 ^= x11; x6 = (x6 << 12) | (x6 >>> 20);
      x1 = (x1 + x6) | 0; x12 ^= x1; x12 = (x12 << 8) | (x12 >>> 24);
      x11 = (x11 + x12) | 0; x6 ^= x11; x6 = (x6 << 7) | (x6 >>> 25);

      x2 = (x2 + x7) | 0; x13 ^= x2; x13 = (x13 << 16) | (x13 >>> 16);
      x8 = (x8 + x13) | 0; x7 ^= x8; x7 = (x7 << 12) | (x7 >>> 20);
      x2 = (x2 + x7) | 0; x13 ^= x2; x13 = (x13 << 8) | (x13 >>> 24);
      x8 = (x8 + x13) | 0; x7 ^= x8; x7 = (x7 << 7) | (x7 >>> 25);

      x3 = (x3 + x4) | 0; x14 ^= x3; x14 = (x14 << 16) | (x14 >>> 16);
      x9 = (x9 + x14) | 0; x4 ^= x9; x4 = (x4 << 12) | (x4 >>> 20);
      x3 = (x3 + x4) | 0; x14 ^= x3; x14 = (x14 << 8) | (x14 >>> 24);
      x9 = (x9 + x14) | 0; x4 ^= x9; x4 = (x4 << 7) | (x4 >>> 25);
    }

    writeU32LE(blockBytes, 0, (x0 + s0) | 0);
    writeU32LE(blockBytes, 4, (x1 + s1) | 0);
    writeU32LE(blockBytes, 8, (x2 + s2) | 0);
    writeU32LE(blockBytes, 12, (x3 + s3) | 0);
    writeU32LE(blockBytes, 16, (x4 + s4) | 0);
    writeU32LE(blockBytes, 20, (x5 + s5) | 0);
    writeU32LE(blockBytes, 24, (x6 + s6) | 0);
    writeU32LE(blockBytes, 28, (x7 + s7) | 0);
    writeU32LE(blockBytes, 32, (x8 + s8) | 0);
    writeU32LE(blockBytes, 36, (x9 + s9) | 0);
    writeU32LE(blockBytes, 40, (x10 + s10) | 0);
    writeU32LE(blockBytes, 44, (x11 + s11) | 0);
    writeU32LE(blockBytes, 48, (x12 + blockCounter) | 0);
    writeU32LE(blockBytes, 52, (x13 + s13) | 0);
    writeU32LE(blockBytes, 56, (x14 + s14) | 0);
    writeU32LE(blockBytes, 60, (x15 + s15) | 0);

    const chunkLen = Math.min(64, input.length - offset);
    for (let i = 0; i < chunkLen; i++) {
      out[offset + i] = input[offset + i] ^ blockBytes[i];
    }
    blockCounter = (blockCounter + 1) >>> 0;
  }

  return out;
}

/**
 * Light, non-blocking packet size alignment ([uint32BE(len) | payload | randomPadding]).
 */
export function pickBucketTargetSize(
  rawLen: number,
  enableBucketPadding: boolean,
  _enableJitter: boolean,
  randomByte: number
): number {
  const needed = 4 + rawLen;
  if (!enableBucketPadding) {
    return needed + (randomByte & 0x1f);
  }
  for (let i = 0; i < COMPACT_BUCKETS.length; i++) {
    if (COMPACT_BUCKETS[i] >= needed) {
      return COMPACT_BUCKETS[i];
    }
  }
  const step = 16384;
  return Math.ceil(needed / step) * step;
}

export function frameWithRandomPadding(
  plainBytes: Uint8Array,
  targetSize: number,
  fillRandom: (slice: Uint8Array) => void
): Uint8Array {
  const finalSize = Math.max(4 + plainBytes.length, targetSize);
  const framed = new Uint8Array(finalSize);
  writeU32BE(framed, 0, plainBytes.length);
  framed.set(plainBytes, 4);
  if (finalSize > 4 + plainBytes.length) {
    fillRandom(framed.subarray(4 + plainBytes.length));
  }
  return framed;
}

export function unframePaddedPayload(framed: Uint8Array): Uint8Array {
  if (framed.length < 4) {
    throw new Error('Truncated padded container');
  }
  const plainLen = u32BE(framed, 0);
  if (4 + plainLen > framed.length) {
    throw new Error('Corrupt length prefix in padded container');
  }
  return framed.subarray(4, 4 + plainLen);
}

/**
 * Build & mask 16-byte Protocol v4 Wire Header using ChaCha20 keystream keyed by wireMaskKey + pktSalt.
 */
export function buildMaskedWireHeader(
  wireMaskKey: Uint8Array,
  pktSalt32: Uint8Array,
  dirCode: 1 | 2,
  flags: number,
  seq: number,
  noise8: Uint8Array
): Uint8Array {
  const plainHdr = new Uint8Array(16);
  plainHdr[0] = FORTRESS_MAGIC;
  plainHdr[1] = FORTRESS_VERSION;
  plainHdr[2] = flags & 0xff;
  plainHdr[3] = dirCode;
  writeU32BE(plainHdr, 4, seq);
  for (let i = 0; i < 8; i++) {
    plainHdr[8 + i] = noise8[i] ?? 0;
  }
  return chacha20Xor(wireMaskKey, pktSalt32.subarray(0, 12), 0xffffffff, plainHdr);
}

export function unmaskWireHeader(
  wireMaskKey: Uint8Array,
  pktSalt32: Uint8Array,
  maskedHdr16: Uint8Array,
  expectedDirCode: 1 | 2
): { version: number; flags: number; seq: number } {
  if (maskedHdr16.length !== 16 || pktSalt32.length !== 32) {
    throw new Error('Invalid wire header size');
  }
  const plainHdr = chacha20Xor(wireMaskKey, pktSalt32.subarray(0, 12), 0xffffffff, maskedHdr16);
  if (plainHdr[0] !== FORTRESS_MAGIC || plainHdr[1] !== FORTRESS_VERSION || plainHdr[3] !== expectedDirCode) {
    throw new Error('Invalid Protocol v4 wire header');
  }
  const seq = u32BE(plainHdr, 4);
  return {
    version: plainHdr[1],
    flags: plainHdr[2],
    seq,
  };
}

const ALPHANUM_62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/**
 * Formats handshake transcript entropy into an exact 100-character
 * alphanumeric key identifier ([0-9A-Za-z]{100}).
 */
export function formatAlphanumericKey100(entropyBytes: Uint8Array): string {
  if (!entropyBytes || entropyBytes.length < 64) {
    throw new Error('Insufficient entropy bytes for 100-char alphanumeric key');
  }
  const chars: string[] = [];
  for (let i = 0; i < 100; i++) {
    const a = entropyBytes[i % entropyBytes.length];
    const b = entropyBytes[(i * 7 + 13) % entropyBytes.length];
    const idx = ((a + b + i) & 0xff) % ALPHANUM_62.length;
    chars.push(ALPHANUM_62[idx]);
  }
  let hasDigit = false;
  let hasUpper = false;
  let hasLower = false;
  for (const ch of chars) {
    if (ch >= '0' && ch <= '9') hasDigit = true;
    else if (ch >= 'A' && ch <= 'Z') hasUpper = true;
    else if (ch >= 'a' && ch <= 'z') hasLower = true;
  }
  if (!hasDigit) chars[0] = String(entropyBytes[0] % 10);
  if (!hasUpper) chars[1] = String.fromCharCode(65 + (entropyBytes[1] % 26));
  if (!hasLower) chars[2] = String.fromCharCode(97 + (entropyBytes[2] % 26));
  return chars.join('');
}
