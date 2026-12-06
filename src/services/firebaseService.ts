import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  increment,
  initializeFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  setLogLevel,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

const app = initializeApp(firebaseConfig);

function createFirestoreInstance(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        ignoreUndefinedProperties: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db: Firestore = createFirestoreInstance();
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function verifyFirestoreConnection(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch {
    // Ignore routine offline / connection probe warnings
  }
}

export function onFirebaseAuthChange(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

export async function signInWithGoogleForVault(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signOutFirebaseVault(): Promise<void> {
  await signOut(auth);
}

// --- Vault Retention & Anonymous File Persistence via Cloud Firestore ---

export const DEFAULT_VAULT_RETENTION_HOURS = 504; // 3 weeks (21 days)
export const FIRESTORE_CHUNK_RAW_BYTES = 524288; // 512 KB raw binary (~700 KB base64 < 1 MiB doc limit)
const CHUNKS_PER_BATCH = 6; // ~4.2 MB per batch (< 10 MiB Firestore batch limit)

export type VaultCategory = 'archive' | 'document' | 'image' | 'media' | 'other';

export interface VaultZipEntrySummary {
  name: string;
  compressedSize: number;
  uncompressedSize: number;
  isDir: boolean;
}

export interface PermanentSharedFile {
  id: string;
  shareCode: string;
  name: string;
  mimeType: string;
  category: VaultCategory;
  sizeBytes: number;
  sha256: string;
  description: string;
  visibility: 'vault' | 'private';
  ownerUid: string;
  ownerTokenHash: string;
  hasPin: boolean;
  pinHash: string;
  createdAtMs: number;
  expiresAtMs: number; // 0 = permanent
  downloadCount: number;
  chunkCount: number;
  chunkSize: number;
  zipTotalEntries: number;
  zipUncompressedBytes: number;
  zipEntries: VaultZipEntrySummary[];
}

function uint8ToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const sub = bytes.subarray(i, Math.min(i + CHUNK, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  if (!b64) return new Uint8Array(0);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export async function sha256HexBrowser(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256TextBrowser(text: string): Promise<string> {
  return sha256HexBrowser(new TextEncoder().encode(text));
}

function sanitizeSafeId(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 128);
  if (cleaned.length >= 4) return cleaned;
  const rand = new Uint8Array(12);
  crypto.getRandomValues(rand);
  return Array.from(rand, (b) => b.toString(16).padStart(2, '0')).join('');
}

function sanitizeShareCode(raw: string): string {
  const upper = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (/^NV-[A-Z0-9]{3,13}$/.test(upper)) return upper;
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `NV-${suffix}`;
}

function encodeZipSummaryEntries(entries?: VaultZipEntrySummary[]): string[] {
  if (!Array.isArray(entries) || entries.length === 0) return [];
  return entries.slice(0, 100).map((e) => {
    const safeName = String(e.name || '')
      .replace(/[\r\n|]/g, '_')
      .slice(0, 210);
    const comp = Math.max(0, Math.floor(Number(e.compressedSize) || 0));
    const uncomp = Math.max(0, Math.floor(Number(e.uncompressedSize) || 0));
    const dirFlag = e.isDir ? '1' : '0';
    return `${safeName}|${comp}|${uncomp}|${dirFlag}`.slice(0, 260);
  });
}

function decodeZipSummaryEntries(raw: unknown): VaultZipEntrySummary[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === 'string')
    .map((line) => {
      const parts = line.split('|');
      const isDir = parts.pop() === '1';
      const uncompressedSize = Math.max(0, Number(parts.pop()) || 0);
      const compressedSize = Math.max(0, Number(parts.pop()) || 0);
      const name = parts.join('|');
      return { name, compressedSize, uncompressedSize, isDir };
    });
}

function mapDocToPermanentFile(raw: Record<string, any>): PermanentSharedFile {
  return {
    id: String(raw.id || ''),
    shareCode: String(raw.shareCode || ''),
    name: String(raw.name || 'file.bin'),
    mimeType: String(raw.mimeType || 'application/octet-stream'),
    category: (['archive', 'document', 'image', 'media', 'other'].includes(raw.category)
      ? raw.category
      : 'other') as VaultCategory,
    sizeBytes: Number(raw.sizeBytes) || 0,
    sha256: String(raw.sha256 || ''),
    description: String(raw.description || ''),
    visibility: raw.visibility === 'private' ? 'private' : 'vault',
    ownerUid: String(raw.ownerUid || ''),
    ownerTokenHash: String(raw.ownerTokenHash || ''),
    hasPin: Boolean(raw.hasPin),
    pinHash: String(raw.pinHash || ''),
    createdAtMs: Number(raw.createdAtMs) || Date.now(),
    expiresAtMs: Number(raw.expiresAtMs) || 0,
    downloadCount: Number(raw.downloadCount) || 0,
    chunkCount: Number(raw.chunkCount) || 0,
    chunkSize: Number(raw.chunkSize) || FIRESTORE_CHUNK_RAW_BYTES,
    zipTotalEntries: Number(raw.zipTotalEntries) || 0,
    zipUncompressedBytes: Number(raw.zipUncompressedBytes) || 0,
    zipEntries: decodeZipSummaryEntries(raw.zipSummary),
  };
}

/**
 * Permanent Firebase write action: stores anonymous file metadata and all binary chunks
 * cleanly in Cloud Firestore without any creator/uploader attribution.
 */
export async function writeFilePermanentlyToFirestore(params: {
  id: string;
  shareCode: string;
  name: string;
  mimeType: string;
  category: VaultCategory;
  bytes: Uint8Array;
  sha256?: string;
  description?: string;
  ownerTokenHash?: string;
  anonClientId?: string;
  pin?: string;
  pinHash?: string;
  expiresAtMs?: number | null;
  zipTotalEntries?: number;
  zipUncompressedBytes?: number;
  zipEntries?: VaultZipEntrySummary[];
  onProgress?: (writtenBytes: number, totalBytes: number) => void;
}): Promise<PermanentSharedFile> {
  const user = auth.currentUser;
  const safeId = sanitizeSafeId(params.id);
  const rawAnonSeed = sanitizeSafeId(params.anonClientId || safeId).slice(0, 64);
  const anonSuffix = rawAnonSeed.length >= 4 ? rawAnonSeed : `${rawAnonSeed}0000`.slice(0, 4);
  const effectiveOwnerUid =
    user && user.emailVerified ? user.uid : `anon_${anonSuffix}`;
  const safeCode = sanitizeShareCode(params.shareCode);
  const safeName = String(params.name || 'file.bin').trim().slice(0, 180) || 'file.bin';
  const safeMime = String(params.mimeType || 'application/octet-stream').trim().slice(0, 120);
  const safeCategory: VaultCategory = ['archive', 'document', 'image', 'media', 'other'].includes(
    params.category
  )
    ? params.category
    : 'other';
  const safeDesc = String(params.description || '').trim().slice(0, 240);
  const sizeBytes = Math.max(0, Math.min(524288000, params.bytes.byteLength));
  const sha256 =
    params.sha256 && /^[a-f0-9]{64}$/.test(params.sha256)
      ? params.sha256
      : await sha256HexBrowser(params.bytes);
  const pinTrimmed = String(params.pin || '').trim();
  const computedPinHash = params.pinHash
    ? String(params.pinHash).slice(0, 128)
    : pinTrimmed
      ? await sha256TextBrowser(`pin:${pinTrimmed}`)
      : '';
  const hasPin = Boolean(computedPinHash);
  const providedOwnerHash = String(params.ownerTokenHash || '').trim().toLowerCase();
  const ownerTokenHash = /^[a-f0-9]{64}$/.test(providedOwnerHash)
    ? providedOwnerHash
    : await sha256TextBrowser(
        `${effectiveOwnerUid}:${safeId}:${typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : Date.now()}`
      );
  const chunkCount = sizeBytes === 0 ? 0 : Math.ceil(sizeBytes / FIRESTORE_CHUNK_RAW_BYTES);
  if (chunkCount > 2000) {
    throw new Error('File exceeds Firestore chunk cap');
  }

  const createdAtMs = Date.now();
  const expiresAtMs =
    params.expiresAtMs === 0
      ? 0
      : typeof params.expiresAtMs === 'number' && params.expiresAtMs > 0
        ? Math.floor(params.expiresAtMs)
        : createdAtMs + DEFAULT_VAULT_RETENTION_HOURS * 3600 * 1000; // Default 3 weeks (504h)
  const zipSummary = encodeZipSummaryEntries(params.zipEntries);
  const zipTotalEntries = Math.max(0, Math.floor(params.zipTotalEntries || 0));
  const zipUncompressedBytes = Math.max(0, Math.floor(params.zipUncompressedBytes || 0));

  const docPath = `shared_files/${safeId}`;
  const parentRef = doc(db, 'shared_files', safeId);

  const parentPayload = {
    id: safeId,
    shareCode: safeCode,
    name: safeName,
    mimeType: safeMime,
    category: safeCategory,
    sizeBytes,
    sha256,
    description: safeDesc,
    visibility: 'vault' as const,
    ownerUid: effectiveOwnerUid,
    ownerTokenHash,
    hasPin,
    pinHash: computedPinHash,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdAtMs,
    expiresAtMs,
    downloadCount: 0,
    chunkCount,
    chunkSize: FIRESTORE_CHUNK_RAW_BYTES,
    zipTotalEntries,
    zipUncompressedBytes,
    zipSummary,
  };

  try {
    // Write parent metadata + first batch of chunks atomically in one writeBatch
    let batch = writeBatch(db);
    batch.set(parentRef, parentPayload);
    let opsInBatch = 1;
    let writtenBytes = 0;

    if (chunkCount === 0) {
      await batch.commit();
      params.onProgress?.(0, 0);
    } else {
      for (let i = 0; i < chunkCount; i++) {
        const start = i * FIRESTORE_CHUNK_RAW_BYTES;
        const end = Math.min(sizeBytes, start + FIRESTORE_CHUNK_RAW_BYTES);
        const slice = params.bytes.subarray(start, end);
        const chunkRef = doc(db, 'shared_files', safeId, 'chunks', `chunk_${i}`);
        batch.set(chunkRef, {
          fileId: safeId,
          index: i,
          ownerUid: effectiveOwnerUid,
          visibility: 'vault' as const,
          sizeBytes: slice.byteLength,
          dataB64: uint8ToBase64(slice),
          createdAt: serverTimestamp(),
        });
        opsInBatch += 1;
        writtenBytes = end;

        if (opsInBatch >= CHUNKS_PER_BATCH || i === chunkCount - 1) {
          await batch.commit();
          params.onProgress?.(writtenBytes, sizeBytes);
          if (i < chunkCount - 1) {
            batch = writeBatch(db);
            opsInBatch = 0;
          }
        }
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }

  return mapDocToPermanentFile({
    ...parentPayload,
    zipSummary,
  });
}

export function subscribePermanentVaultFiles(
  onFiles: (files: PermanentSharedFile[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'shared_files';
  const q = query(collection(db, path), where('visibility', '==', 'vault'), limit(500));
  return onSnapshot(
    q,
    (snapshot) => {
      const now = Date.now();
      const items = snapshot.docs
        .map((d) => mapDocToPermanentFile(d.data()))
        .filter((f) => f.expiresAtMs === 0 || f.expiresAtMs > now)
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onFiles(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        } else {
          throw wrapped;
        }
      }
    }
  );
}

export async function findFileByCodeFromFirestore(
  shareCode: string
): Promise<PermanentSharedFile | null> {
  const clean = String(shareCode || '').trim().toUpperCase();
  if (!clean) return null;
  const path = 'shared_files';
  try {
    const q = query(
      collection(db, path),
      where('visibility', '==', 'vault'),
      where('shareCode', '==', clean),
      limit(5)
    );
    const snap = await getDocs(q);
    const now = Date.now();
    for (const d of snap.docs) {
      const mapped = mapDocToPermanentFile(d.data());
      if (mapped.expiresAtMs === 0 || mapped.expiresAtMs > now) {
        return mapped;
      }
    }
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadFileBytesFromFirestore(fileId: string): Promise<Uint8Array> {
  const safeId = sanitizeSafeId(fileId);
  const path = `shared_files/${safeId}/chunks`;
  try {
    const q = query(collection(db, path), where('visibility', '==', 'vault'));
    const snap = await getDocs(q);
    const chunks = snap.docs
      .map((d) => d.data() as { index?: number; dataB64?: string })
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      .map((c) => base64ToUint8(String(c.dataB64 || '')));
    const total = chunks.reduce((s, arr) => s + arr.byteLength, 0);
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const part of chunks) {
      merged.set(part, offset);
      offset += part.byteLength;
    }
    return merged;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function incrementFirestoreDownload(fileId: string): Promise<void> {
  const safeId = sanitizeSafeId(fileId);
  const path = `shared_files/${safeId}`;
  try {
    await updateDoc(doc(db, 'shared_files', safeId), {
      downloadCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteFileFromFirestore(
  fileId: string,
  chunkCountHint?: number
): Promise<void> {
  const safeId = sanitizeSafeId(fileId);
  const path = `shared_files/${safeId}`;
  try {
    const count = Math.max(0, Math.floor(chunkCountHint || 0));
    if (count > 0) {
      let batch = writeBatch(db);
      let ops = 0;
      for (let i = 0; i < count; i++) {
        batch.delete(doc(db, 'shared_files', safeId, 'chunks', `chunk_${i}`));
        ops += 1;
        if (ops >= 200 || i === count - 1) {
          await batch.commit();
          batch = writeBatch(db);
          ops = 0;
        }
      }
    } else {
      const q = query(
        collection(db, 'shared_files', safeId, 'chunks'),
        where('visibility', '==', 'vault')
      );
      const snap = await getDocs(q);
      if (!snap.empty) {
        const batch = writeBatch(db);
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }
    await deleteDoc(doc(db, 'shared_files', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteAllFilesFromFirestore(
  files: Array<{ id: string; chunkCount?: number }>
): Promise<void> {
  for (const f of files) {
    await deleteFileFromFirestore(f.id, f.chunkCount);
  }
}

export async function getVaultRetentionPolicyFromFirestore(): Promise<number> {
  const path = 'vault_settings/global';
  try {
    const snap = await getDoc(doc(db, 'vault_settings', 'global'));
    if (!snap.exists()) return DEFAULT_VAULT_RETENTION_HOURS;
    const hrs = Number(snap.data()?.retentionHours);
    if (!Number.isFinite(hrs) || hrs < 0 || hrs > 87600) {
      return DEFAULT_VAULT_RETENTION_HOURS;
    }
    return Math.floor(hrs);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function setVaultRetentionPolicyInFirestore(
  retentionHours: number,
  updatedBy = 'Admin'
): Promise<void> {
  const path = 'vault_settings/global';
  const clamped = Math.max(0, Math.min(87600, Math.floor(Number(retentionHours) || 0)));
  try {
    await setDoc(doc(db, 'vault_settings', 'global'), {
      id: 'global',
      retentionHours: clamped,
      updatedBy: String(updatedBy || 'Admin').slice(0, 128),
      updatedAt: serverTimestamp(),
      updatedAtMs: Date.now(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateFileRetentionInFirestore(
  fileId: string,
  expiresAtMs: number
): Promise<void> {
  const safeId = sanitizeSafeId(fileId);
  const path = `shared_files/${safeId}`;
  try {
    await updateDoc(doc(db, 'shared_files', safeId), {
      expiresAtMs: Math.max(0, Math.floor(expiresAtMs || 0)),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface FirestoreClientGeminiThread {
  code: string;
  title: string;
  model: string;
  codeControlEnabled: boolean;
  includeContext: boolean;
  messages: any[];
  createdAt: number;
  updatedAt: number;
}

export async function saveGeminiThreadToFirestoreClient(thread: {
  code: string;
  title: string;
  model: string;
  codeControlEnabled: boolean;
  includeContext: boolean;
  messages: any[];
  createdAt?: number;
  updatedAt?: number;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  const code = String(thread.code || '').trim().toUpperCase();
  if (!code || code.length !== 4) throw new Error('Thread save code must be 4 characters.');
  const path = `gemini_threads/${code}`;
  try {
    await setDoc(doc(db, 'gemini_threads', code), {
      code,
      title: String(thread.title || 'Gemini Thread').slice(0, 128),
      model: String(thread.model || 'gemini-3.1-flash-lite').slice(0, 64),
      codeControlEnabled: Boolean(thread.codeControlEnabled),
      includeContext: Boolean(thread.includeContext),
      messagesJson: JSON.stringify(thread.messages || []),
      createdAt: Number(thread.createdAt || Date.now()),
      updatedAt: Number(thread.updatedAt || Date.now()),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadGeminiThreadsFromFirestoreClient(): Promise<FirestoreClientGeminiThread[]> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return [];
  const path = 'gemini_threads';
  try {
    const snap = await getDocs(collection(db, path));
    const results: FirestoreClientGeminiThread[] = [];
    for (const d of snap.docs) {
      const data = d.data();
      const code = String(data.code || d.id || '').trim().toUpperCase();
      if (!code || code.length !== 4) continue;
      let messages: any[] = [];
      try {
        if (typeof data.messagesJson === 'string') {
          const parsed = JSON.parse(data.messagesJson);
          if (Array.isArray(parsed)) messages = parsed;
        }
      } catch {}
      results.push({
        code,
        title: String(data.title || 'Gemini Thread'),
        model: String(data.model || 'gemini-3.1-flash-lite'),
        codeControlEnabled: data.codeControlEnabled !== false,
        includeContext: Boolean(data.includeContext),
        messages,
        createdAt: Number(data.createdAt) || Date.now(),
        updatedAt: Number(data.updatedAt) || Date.now(),
      });
    }
    return results.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteGeminiThreadFromFirestoreClient(code: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  const safeCode = String(code || '').trim().toUpperCase();
  if (!safeCode) return;
  const path = `gemini_threads/${safeCode}`;
  try {
    await deleteDoc(doc(db, 'gemini_threads', safeCode));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface FirestoreClientGlobalUser {
  clientId: string;
  ownerUid: string;
  username: string;
  isGuest: boolean;
  isAdmin: boolean;
  platform: string;
  language: string;
  firstSeenAtMs: number;
  lastSeenAtMs: number;
  visitCount: number;
}

export function sanitizeGlobalUserDocIdClient(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/[:.\s]+/g, '_')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 128);
}

const BOOTSTRAPPED_ADMIN_EMAIL = 'bennettkkli11@gmail.com';

export async function syncGlobalUserToFirestoreClient(input: {
  clientId: string;
  username: string;
  isGuest?: boolean;
  isAdmin?: boolean;
  platform?: string;
  language?: string;
  firstSeenAtMs?: number;
  lastSeenAtMs?: number;
  visitCount?: number;
}): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const safeId = sanitizeGlobalUserDocIdClient(input.clientId);
  const cleanUsername = String(input.username || '').trim().slice(0, 64);
  if (!safeId || !cleanUsername) return false;

  const docPath = `global_users/${safeId}`;
  const docRef = doc(db, 'global_users', safeId);
  const now = Date.now();
  const firstSeenAtMs = Math.max(0, Math.floor(Number(input.firstSeenAtMs) || now));
  const lastSeenAtMs = Math.max(firstSeenAtMs, Math.floor(Number(input.lastSeenAtMs) || now));
  const visitCount = Math.max(1, Math.floor(Number(input.visitCount) || 1));

  try {
    let existingSnap: Awaited<ReturnType<typeof getDoc>> | null = null;
    try {
      existingSnap = await getDoc(docRef);
    } catch {
      existingSnap = null;
    }

    if (existingSnap && existingSnap.exists()) {
      await updateDoc(docRef, {
        username: cleanUsername,
        isGuest: Boolean(input.isGuest),
        isAdmin: Boolean(input.isAdmin),
        platform: String(input.platform || '').slice(0, 64),
        language: String(input.language || '').slice(0, 48),
        lastSeenAtMs,
        visitCount: Math.max(
          visitCount,
          Number((existingSnap.data() as Record<string, any> | undefined)?.visitCount) || 1
        ),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        clientId: safeId,
        ownerUid: user.uid,
        username: cleanUsername,
        isGuest: Boolean(input.isGuest),
        isAdmin: Boolean(input.isAdmin),
        platform: String(input.platform || '').slice(0, 64),
        language: String(input.language || '').slice(0, 48),
        firstSeenAtMs,
        lastSeenAtMs,
        visitCount,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function loadGlobalUsersFromFirestoreClient(): Promise<FirestoreClientGlobalUser[]> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return [];

  const path = 'global_users';
  try {
    const q =
      user.email === BOOTSTRAPPED_ADMIN_EMAIL
        ? collection(db, path)
        : query(collection(db, path), where('ownerUid', '==', user.uid));
    const snap = await getDocs(q);
    const out: FirestoreClientGlobalUser[] = [];
    for (const d of snap.docs) {
      const data = d.data();
      const clientId = String(data.clientId || d.id || '').trim();
      const username = String(data.username || '').trim();
      if (!clientId || !username) continue;
      out.push({
        clientId,
        ownerUid: String(data.ownerUid || ''),
        username,
        isGuest: Boolean(data.isGuest),
        isAdmin: Boolean(data.isAdmin),
        platform: String(data.platform || ''),
        language: String(data.language || ''),
        firstSeenAtMs: Number(data.firstSeenAtMs) || Date.now(),
        lastSeenAtMs: Number(data.lastSeenAtMs) || Date.now(),
        visitCount: Math.max(1, Number(data.visitCount) || 1),
      });
    }
    return out.sort((a, b) => b.lastSeenAtMs - a.lastSeenAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeGlobalUsersFromFirestoreClient(
  onUsers: (users: FirestoreClientGlobalUser[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    return () => {};
  }
  const path = 'global_users';
  const q =
    user.email === BOOTSTRAPPED_ADMIN_EMAIL
      ? collection(db, path)
      : query(collection(db, path), where('ownerUid', '==', user.uid));

  return onSnapshot(
    q,
    (snap) => {
      const out: FirestoreClientGlobalUser[] = [];
      for (const d of snap.docs) {
        const data = d.data();
        const clientId = String(data.clientId || d.id || '').trim();
        const username = String(data.username || '').trim();
        if (!clientId || !username) continue;
        out.push({
          clientId,
          ownerUid: String(data.ownerUid || ''),
          username,
          isGuest: Boolean(data.isGuest),
          isAdmin: Boolean(data.isAdmin),
          platform: String(data.platform || ''),
          language: String(data.language || ''),
          firstSeenAtMs: Number(data.firstSeenAtMs) || Date.now(),
          lastSeenAtMs: Number(data.lastSeenAtMs) || Date.now(),
          visitCount: Math.max(1, Number(data.visitCount) || 1),
        });
      }
      onUsers(out.sort((a, b) => b.lastSeenAtMs - a.lastSeenAtMs));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export async function deleteGlobalUserFromFirestoreClient(clientId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  const safeId = sanitizeGlobalUserDocIdClient(clientId);
  if (!safeId) return;
  const path = `global_users/${safeId}`;
  try {
    await deleteDoc(doc(db, 'global_users', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
