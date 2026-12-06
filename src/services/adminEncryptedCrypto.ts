export interface AdminEncryptedPlaintextPayload {
  author: string;
  text: string;
  sentAt: number;
}

export interface AdminEncryptedPacket {
  id: string;
  channel: string;
  keyFingerprint: string;
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
  hmacB64: string;
  createdAt: number;
}

export interface EncryptedEnvelopeUpload {
  channel: string;
  keyFingerprint: string;
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
  hmacB64: string;
}

export type DecryptedPacketResult =
  | {
      ok: true;
      payload: AdminEncryptedPlaintextPayload;
    }
  | {
      ok: false;
      reason: 'locked' | 'wrong-key' | 'tampered' | 'invalid';
    };

const PBKDF2_ITERATIONS = 310000;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunk, bytes.length)));
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function computeKeyFingerprint(passphrase: string): Promise<string> {
  const normalized = passphrase.trim();
  if (!normalized) return '';
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`novaos-admin-e2ee-fp-v1|${normalized}`)
  );
  const hex = Array.from(new Uint8Array(digest).subarray(0, 6), (b) =>
    b.toString(16).padStart(2, '0').toUpperCase()
  ).join('');
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
}

async function deriveKeysFromPassphrase(
  passphrase: string,
  salt: Uint8Array
): Promise<{ aesKey: CryptoKey; hmacKey: CryptoKey }> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-512',
    },
    baseKey,
    512
  );

  const full = new Uint8Array(derivedBits);
  const encRaw = full.subarray(0, 32);
  const macRaw = full.subarray(32, 64);

  const [aesKey, hmacKey] = await Promise.all([
    crypto.subtle.importKey('raw', toArrayBuffer(encRaw), { name: 'AES-GCM' }, false, [
      'encrypt',
      'decrypt',
    ]),
    crypto.subtle.importKey(
      'raw',
      toArrayBuffer(macRaw),
      { name: 'HMAC', hash: 'SHA-512' },
      false,
      ['sign', 'verify']
    ),
  ]);

  return { aesKey, hmacKey };
}

function buildAad(channel: string, keyFingerprint: string): Uint8Array {
  return new TextEncoder().encode(`novaos-admin-e2ee|v1|${channel}|${keyFingerprint}`);
}

export async function encryptAdminMessage(
  passphrase: string,
  channel: string,
  payload: AdminEncryptedPlaintextPayload
): Promise<EncryptedEnvelopeUpload> {
  const cleanPassphrase = passphrase.trim();
  if (!cleanPassphrase) {
    throw new Error('Enter a channel encryption passphrase first.');
  }

  const keyFingerprint = await computeKeyFingerprint(cleanPassphrase);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const { aesKey, hmacKey } = await deriveKeysFromPassphrase(cleanPassphrase, salt);

  const aad = buildAad(channel, keyFingerprint);
  const plainBytes = new TextEncoder().encode(JSON.stringify(payload));

  const encryptedBuf = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aad),
      tagLength: 128,
    },
    aesKey,
    toArrayBuffer(plainBytes)
  );
  const ciphertext = new Uint8Array(encryptedBuf);

  const macInput = new Uint8Array(aad.length + salt.length + iv.length + ciphertext.length);
  macInput.set(aad, 0);
  macInput.set(salt, aad.length);
  macInput.set(iv, aad.length + salt.length);
  macInput.set(ciphertext, aad.length + salt.length + iv.length);

  const hmacBuf = await crypto.subtle.sign('HMAC', hmacKey, toArrayBuffer(macInput));

  return {
    channel,
    keyFingerprint,
    saltB64: toBase64(salt),
    ivB64: toBase64(iv),
    ciphertextB64: toBase64(ciphertext),
    hmacB64: toBase64(new Uint8Array(hmacBuf)),
  };
}

export async function decryptAdminMessage(
  passphrase: string,
  packet: AdminEncryptedPacket,
  activeFingerprint?: string
): Promise<DecryptedPacketResult> {
  const cleanPassphrase = passphrase.trim();
  if (!cleanPassphrase) {
    return { ok: false, reason: 'locked' };
  }

  const fp = activeFingerprint || (await computeKeyFingerprint(cleanPassphrase));
  if (packet.keyFingerprint && packet.keyFingerprint !== fp) {
    return { ok: false, reason: 'wrong-key' };
  }

  try {
    const salt = fromBase64(packet.saltB64);
    const iv = fromBase64(packet.ivB64);
    const ciphertext = fromBase64(packet.ciphertextB64);
    const hmac = fromBase64(packet.hmacB64);

    if (salt.length !== 16 || iv.length !== 12 || ciphertext.length < 16 || hmac.length !== 64) {
      return { ok: false, reason: 'invalid' };
    }

    const { aesKey, hmacKey } = await deriveKeysFromPassphrase(cleanPassphrase, salt);
    const aad = buildAad(packet.channel, fp);

    const macInput = new Uint8Array(aad.length + salt.length + iv.length + ciphertext.length);
    macInput.set(aad, 0);
    macInput.set(salt, aad.length);
    macInput.set(iv, aad.length + salt.length);
    macInput.set(ciphertext, aad.length + salt.length + iv.length);

    const expectedMac = new Uint8Array(
      await crypto.subtle.sign('HMAC', hmacKey, toArrayBuffer(macInput))
    );
    if (!timingSafeEqualBytes(hmac, expectedMac)) {
      return { ok: false, reason: 'tampered' };
    }

    const decryptedBuf = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(aad),
        tagLength: 128,
      },
      aesKey,
      toArrayBuffer(ciphertext)
    );

    const parsed = JSON.parse(
      new TextDecoder().decode(new Uint8Array(decryptedBuf))
    ) as AdminEncryptedPlaintextPayload;
    return { ok: true, payload: parsed };
  } catch {
    return { ok: false, reason: 'wrong-key' };
  }
}
