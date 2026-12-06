/**
 * Deterministic XOR + URL-safe Base64url relay URL & payload obfuscation.
 * Eliminates plaintext hostnames (youtube, tiktok, instagram, facebook, etc.)
 * from fallback relay paths, <base> tags, Referer headers, and query strings.
 * Works identically in Node.js and browser environments with zero external deps.
 */

const MASK_SEED = [
  0x5a, 0x3c, 0x91, 0xe4, 0x2f, 0x77, 0xb8, 0x19,
  0xc3, 0x64, 0x8d, 0x0b, 0xa2, 0x51, 0xd6, 0x39,
];

function bytesToBase64Url(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64url');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(token: string): Uint8Array {
  const normalized = String(token || '').replace(/-/g, '+').replace(/_/g, '/');
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(normalized, 'base64'));
  }
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder();

export function maskOpaquePayload(plain: string): string {
  const input = utf8Encoder.encode(plain);
  const out = new Uint8Array(input.length + 1);
  // First byte acts as rotation salt derived cleanly from length + checksum so output stays valid base64url
  const salt = (input.length * 37 + (input[0] || 0x42)) & 0xff;
  out[0] = salt ^ 0x6b;
  for (let i = 0; i < input.length; i++) {
    out[i + 1] = input[i] ^ MASK_SEED[(i + salt) % MASK_SEED.length] ^ ((i * 13 + salt) & 0xff);
  }
  return bytesToBase64Url(out);
}

export function unmaskOpaquePayload(token: string): string | null {
  try {
    const raw = base64UrlToBytes(token);
    if (raw.length < 2) return null;
    const salt = raw[0] ^ 0x6b;
    const plain = new Uint8Array(raw.length - 1);
    for (let i = 0; i < plain.length; i++) {
      plain[i] = raw[i + 1] ^ MASK_SEED[(i + salt) % MASK_SEED.length] ^ ((i * 13 + salt) & 0xff);
    }
    return utf8Decoder.decode(plain);
  } catch {
    return null;
  }
}

export function encodeOpaqueRelayPath(targetUrl: string, appendTrailingSlash = false): string {
  const raw = String(targetUrl || '').trim();
  if (!raw) return raw;
  const token = maskOpaquePayload(raw);
  return appendTrailingSlash ? `/api/v1/cdn/x/${token}/` : `/api/v1/cdn/x/${token}`;
}

export function decodeOpaqueRelayTarget(token: string, tailWithQuery = ''): string | null {
  const baseUrl = unmaskOpaquePayload(token);
  if (!baseUrl || (!baseUrl.startsWith('http://') && !baseUrl.startsWith('https://'))) {
    return null;
  }
  if (!tailWithQuery || tailWithQuery === '/') {
    return baseUrl;
  }
  try {
    if (tailWithQuery.startsWith('?')) {
      const parsed = new URL(baseUrl);
      const qIdx = tailWithQuery.indexOf('#');
      const searchPart = qIdx === -1 ? tailWithQuery : tailWithQuery.slice(0, qIdx);
      const hashPart = qIdx === -1 ? '' : tailWithQuery.slice(qIdx);
      const extra = new URLSearchParams(searchPart.slice(1));
      extra.forEach((val, key) => parsed.searchParams.set(key, val));
      if (hashPart) parsed.hash = hashPart;
      return parsed.href;
    }
    const rel = tailWithQuery.replace(/^\/+/, '');
    const anchor = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    return new URL(rel, anchor).href;
  } catch {
    return baseUrl;
  }
}

/**
 * Browser-embeddable JS snippet string providing __wsMaskToken / __wsUnmaskToken
 * inside injected iframe scripts without external module imports.
 */
export const INLINE_RELAY_MASK_JS = `
  var __WS_MASK_SEED = [90,60,145,228,47,119,184,25,195,100,141,11,162,81,214,57];
  function __wsMaskToken(str) {
    try {
      var enc = new TextEncoder().encode(String(str || ''));
      var out = new Uint8Array(enc.length + 1);
      var salt = (enc.length * 37 + (enc[0] || 66)) & 255;
      out[0] = salt ^ 107;
      for (var i = 0; i < enc.length; i++) {
        out[i + 1] = enc[i] ^ __WS_MASK_SEED[(i + salt) % 16] ^ ((i * 13 + salt) & 255);
      }
      var bin = '';
      for (var j = 0; j < out.length; j++) bin += String.fromCharCode(out[j]);
      return btoa(bin).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/g, '');
    } catch (e) { return ''; }
  }
  function __wsUnmaskToken(tok) {
    try {
      var n = String(tok || '').replace(/-/g, '+').replace(/_/g, '/');
      var pad = n + '='.repeat((4 - (n.length % 4)) % 4);
      var bin = atob(pad);
      if (bin.length < 2) return null;
      var salt = bin.charCodeAt(0) ^ 107;
      var plain = new Uint8Array(bin.length - 1);
      for (var i = 0; i < plain.length; i++) {
        plain[i] = bin.charCodeAt(i + 1) ^ __WS_MASK_SEED[(i + salt) % 16] ^ ((i * 13 + salt) & 255);
      }
      return new TextDecoder().decode(plain);
    } catch (e) { return null; }
  }
`.trim();
