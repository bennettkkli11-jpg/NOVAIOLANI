import fs from 'node:fs';
import path from 'node:path';
import type { ShareCategory, SharedFileRecord, ZipEntrySummary } from './fileShareServer.ts';

function loadFirebaseConfig(): { projectId: string; firestoreDatabaseId: string } {
  try {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string; firestoreDatabaseId?: string };
    if (parsed.projectId && parsed.firestoreDatabaseId) {
      return { projectId: parsed.projectId, firestoreDatabaseId: parsed.firestoreDatabaseId };
    }
  } catch {
    // Fallback to provisioned identifiers
  }
  return {
    projectId: 'skilled-empire-sxjsq',
    firestoreDatabaseId: 'ai-studio-novaoswebdesktop-73bed0c8-fcc1-4d11-9bc3-28f3fa16967a',
  };
}

const firebaseConfig = loadFirebaseConfig();

const FIRESTORE_CHUNK_RAW_BYTES = 524288; // 512 KB (matches client FIRESTORE_CHUNK_RAW_BYTES)
const CHUNKS_PER_COMMIT_BATCH = 6; // ~4.2 MB per :commit request (< 10 MiB Firestore limit)
const DOCS_BASE_URL = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;
const DOCS_NAME_PREFIX = `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;

interface CachedToken {
  accessToken: string;
  expiresAtMs: number;
}

let cachedToken: CachedToken | null = null;
let metadataUnavailableUntilMs = 0;

async function getGcpAccessToken(): Promise<string | null> {
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAtMs - 60_000 > now) {
    return cachedToken.accessToken;
  }
  if (now < metadataUnavailableUntilMs) {
    return null;
  }
  try {
    const res = await fetch(
      'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
      {
        headers: { 'Metadata-Flavor': 'Google' },
        signal: AbortSignal.timeout(1500),
      }
    );
    if (!res.ok) {
      metadataUnavailableUntilMs = now + 60_000;
      return null;
    }
    const data = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) {
      metadataUnavailableUntilMs = now + 60_000;
      return null;
    }
    cachedToken = {
      accessToken: data.access_token,
      expiresAtMs: now + Math.max(60, Number(data.expires_in) || 300) * 1000,
    };
    return cachedToken.accessToken;
  } catch {
    metadataUnavailableUntilMs = now + 60_000;
    return null;
  }
}

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreValue[] } };

function decodeValue(v: any): any {
  if (!v || typeof v !== 'object') return undefined;
  if ('stringValue' in v) return String(v.stringValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return Date.parse(String(v.timestampValue)) || 0;
  if ('arrayValue' in v) {
    const vals = v.arrayValue?.values;
    return Array.isArray(vals) ? vals.map(decodeValue) : [];
  }
  if ('mapValue' in v) {
    return decodeFields(v.mapValue?.fields);
  }
  return undefined;
}

function decodeFields(fields: Record<string, any> | undefined): Record<string, any> {
  const out: Record<string, any> = {};
  if (!fields) return out;
  for (const [k, val] of Object.entries(fields)) {
    out[k] = decodeValue(val);
  }
  return out;
}

function encodeZipSummaryEntries(entries?: ZipEntrySummary[]): string[] {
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

function decodeZipSummaryEntries(raw: unknown): ZipEntrySummary[] {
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

function sanitizeDocId(raw: string): string {
  return String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 128);
}

export interface VaultPolicyDoc {
  retentionHours: number; // 0 = permanent, >0 = hours (default 504 = 3 weeks)
  updatedBy: string;
  updatedAtMs: number;
}

export async function loadVaultPolicyFromFirestore(): Promise<VaultPolicyDoc | null> {
  const token = await getGcpAccessToken();
  if (!token) return null;
  try {
    const res = await fetch(`${DOCS_BASE_URL}/vault_settings/global`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const docJson = (await res.json()) as { fields?: Record<string, any> };
    const decoded = decodeFields(docJson.fields);
    const hours = Number(decoded.retentionHours);
    if (!Number.isFinite(hours) || hours < 0 || hours > 87600) return null;
    return {
      retentionHours: Math.floor(hours),
      updatedBy: String(decoded.updatedBy || 'Admin'),
      updatedAtMs: Number(decoded.updatedAtMs) || Date.now(),
    };
  } catch {
    return null;
  }
}

export async function saveVaultPolicyToFirestore(
  retentionHours: number,
  updatedBy = 'Admin'
): Promise<boolean> {
  const token = await getGcpAccessToken();
  if (!token) return false;
  const clamped = Math.max(0, Math.min(87600, Math.floor(Number(retentionHours) || 0)));
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  try {
    const res = await fetch(`${DOCS_BASE_URL}/vault_settings/global`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fields: {
          id: { stringValue: 'global' },
          retentionHours: { integerValue: String(clamped) },
          updatedBy: { stringValue: String(updatedBy || 'Admin').slice(0, 128) },
          updatedAt: { timestampValue: nowIso },
          updatedAtMs: { integerValue: String(nowMs) },
        },
      }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function listSharedFilesFromFirestore(): Promise<SharedFileRecord[] | null> {
  const token = await getGcpAccessToken();
  if (!token) return null;
  try {
    const records: SharedFileRecord[] = [];
    let pageToken = '';
    do {
      const qs = new URLSearchParams({ pageSize: '200' });
      if (pageToken) qs.set('pageToken', pageToken);
      const res = await fetch(`${DOCS_BASE_URL}/shared_files?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) return null;
      const body = (await res.json()) as {
        documents?: Array<{ name?: string; fields?: Record<string, any> }>;
        nextPageToken?: string;
      };
      for (const docItem of body.documents || []) {
        const d = decodeFields(docItem.fields);
        if (!d.id || d.visibility !== 'vault') continue;
        const expiresAtMs = Number(d.expiresAtMs) || 0;
        const zipEntries = decodeZipSummaryEntries(d.zipSummary);
        const category = (['archive', 'document', 'image', 'media', 'other'].includes(d.category)
          ? d.category
          : 'other') as ShareCategory;
        records.push({
          id: String(d.id),
          shareCode: String(d.shareCode || ''),
          name: String(d.name || 'file.bin'),
          mimeType: String(d.mimeType || 'application/octet-stream'),
          category,
          sizeBytes: Number(d.sizeBytes) || 0,
          sha256: String(d.sha256 || ''),
          description: String(d.description || ''),
          ownerTokenHash: String(d.ownerTokenHash || ''),
          pinHash: d.pinHash ? String(d.pinHash) : null,
          createdAt: Number(d.createdAtMs) || Date.now(),
          expiresAt: expiresAtMs > 0 ? expiresAtMs : null,
          downloadCount: Number(d.downloadCount) || 0,
          zipEntries: zipEntries.length > 0 ? zipEntries : undefined,
          zipTotalEntries: Number(d.zipTotalEntries) || undefined,
          zipUncompressedBytes: Number(d.zipUncompressedBytes) || undefined,
        });
      }
      pageToken = body.nextPageToken || '';
    } while (pageToken);

    return records.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return null;
  }
}

export async function saveSharedFileToFirestore(
  rec: SharedFileRecord,
  diskFilePath: string
): Promise<boolean> {
  const token = await getGcpAccessToken();
  if (!token) return false;
  if (!fs.existsSync(diskFilePath)) return false;

  const safeId = sanitizeDocId(rec.id);
  if (!safeId) return false;

  try {
    const bytes = fs.readFileSync(diskFilePath);
    const sizeBytes = bytes.length;
    const chunkCount = sizeBytes === 0 ? 0 : Math.ceil(sizeBytes / FIRESTORE_CHUNK_RAW_BYTES);
    if (chunkCount > 2000) return false;

    const createdIso = new Date(rec.createdAt || Date.now()).toISOString();
    const nowIso = new Date().toISOString();
    const zipSummary = encodeZipSummaryEntries(rec.zipEntries);

    const parentFields: Record<string, FirestoreValue> = {
      id: { stringValue: safeId },
      shareCode: { stringValue: String(rec.shareCode).slice(0, 16) },
      name: { stringValue: String(rec.name).slice(0, 180) },
      mimeType: { stringValue: String(rec.mimeType || 'application/octet-stream').slice(0, 120) },
      category: { stringValue: rec.category },
      sizeBytes: { integerValue: String(sizeBytes) },
      sha256: { stringValue: String(rec.sha256) },
      description: { stringValue: String(rec.description || '').slice(0, 240) },
      visibility: { stringValue: 'vault' },
      ownerUid: { stringValue: 'server_vault' },
      ownerTokenHash: { stringValue: String(rec.ownerTokenHash || '').slice(0, 128) },
      hasPin: { booleanValue: Boolean(rec.pinHash) },
      pinHash: { stringValue: String(rec.pinHash || '').slice(0, 128) },
      createdAt: { timestampValue: createdIso },
      updatedAt: { timestampValue: nowIso },
      createdAtMs: { integerValue: String(Math.floor(rec.createdAt || Date.now())) },
      expiresAtMs: { integerValue: String(rec.expiresAt ? Math.floor(rec.expiresAt) : 0) },
      downloadCount: { integerValue: String(Math.max(0, Math.floor(rec.downloadCount || 0))) },
      chunkCount: { integerValue: String(chunkCount) },
      chunkSize: { integerValue: String(FIRESTORE_CHUNK_RAW_BYTES) },
      zipTotalEntries: { integerValue: String(Math.max(0, Math.floor(rec.zipTotalEntries || 0))) },
      zipUncompressedBytes: {
        integerValue: String(Math.max(0, Math.floor(rec.zipUncompressedBytes || 0))),
      },
      zipSummary: {
        arrayValue: {
          values: zipSummary.map((line) => ({ stringValue: line })),
        },
      },
    };

    const parentWrite = {
      update: {
        name: `${DOCS_NAME_PREFIX}/shared_files/${safeId}`,
        fields: parentFields,
      },
    };

    if (chunkCount === 0) {
      const commitRes = await fetch(`${DOCS_BASE_URL}:commit`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ writes: [parentWrite] }),
        signal: AbortSignal.timeout(15000),
      });
      return commitRes.ok;
    }

    let pendingWrites: any[] = [parentWrite];
    for (let i = 0; i < chunkCount; i++) {
      const start = i * FIRESTORE_CHUNK_RAW_BYTES;
      const end = Math.min(sizeBytes, start + FIRESTORE_CHUNK_RAW_BYTES);
      const slice = bytes.subarray(start, end);
      pendingWrites.push({
        update: {
          name: `${DOCS_NAME_PREFIX}/shared_files/${safeId}/chunks/chunk_${i}`,
          fields: {
            fileId: { stringValue: safeId },
            index: { integerValue: String(i) },
            ownerUid: { stringValue: 'server_vault' },
            visibility: { stringValue: 'vault' },
            sizeBytes: { integerValue: String(slice.length) },
            dataB64: { stringValue: slice.toString('base64') },
            createdAt: { timestampValue: nowIso },
          },
        },
      });

      if (pendingWrites.length >= CHUNKS_PER_COMMIT_BATCH || i === chunkCount - 1) {
        const commitRes = await fetch(`${DOCS_BASE_URL}:commit`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ writes: pendingWrites }),
          signal: AbortSignal.timeout(30000),
        });
        if (!commitRes.ok) {
          return false;
        }
        pendingWrites = [];
      }
    }
    return true;
  } catch (err) {
    console.error('[FirestoreVaultBridge] Failed to sync file to Firestore:', err);
    return false;
  }
}

export async function hydrateBlobFromFirestore(
  fileId: string,
  destPath: string
): Promise<boolean> {
  const safeId = sanitizeDocId(fileId);
  if (!safeId) return false;
  const token = await getGcpAccessToken();
  if (!token) return false;

  try {
    // Check parent doc first so we know expected chunkCount (handles 0-byte files too)
    const parentRes = await fetch(`${DOCS_BASE_URL}/shared_files/${safeId}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!parentRes.ok) return false;
    const parentJson = (await parentRes.json()) as { fields?: Record<string, any> };
    const parentData = decodeFields(parentJson.fields);
    const expectedChunkCount = Number(parentData.chunkCount) || 0;

    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const tmpPath = `${destPath}.${process.pid}.rehydrate.tmp`;

    if (expectedChunkCount === 0 && (Number(parentData.sizeBytes) || 0) === 0) {
      fs.writeFileSync(tmpPath, Buffer.alloc(0));
      fs.renameSync(tmpPath, destPath);
      return true;
    }

    const chunks: Array<{ index: number; buf: Buffer }> = [];
    let pageToken = '';
    do {
      const qs = new URLSearchParams({ pageSize: '100' });
      if (pageToken) qs.set('pageToken', pageToken);
      const res = await fetch(`${DOCS_BASE_URL}/shared_files/${safeId}/chunks?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) return false;
      const body = (await res.json()) as {
        documents?: Array<{ fields?: Record<string, any> }>;
        nextPageToken?: string;
      };
      for (const item of body.documents || []) {
        const c = decodeFields(item.fields);
        chunks.push({
          index: Number(c.index) || 0,
          buf: Buffer.from(String(c.dataB64 || ''), 'base64'),
        });
      }
      pageToken = body.nextPageToken || '';
    } while (pageToken);

    if (chunks.length === 0) return false;
    chunks.sort((a, b) => a.index - b.index);
    const merged = Buffer.concat(chunks.map((c) => c.buf));
    fs.writeFileSync(tmpPath, merged);
    fs.renameSync(tmpPath, destPath);
    return true;
  } catch (err) {
    console.error('[FirestoreVaultBridge] Failed to rehydrate blob:', err);
    return false;
  }
}

export async function updateFileExpirationInFirestore(
  fileId: string,
  expiresAtMs: number
): Promise<boolean> {
  const safeId = sanitizeDocId(fileId);
  if (!safeId) return false;
  const token = await getGcpAccessToken();
  if (!token) return false;
  try {
    const qs = new URLSearchParams();
    qs.append('updateMask.fieldPaths', 'expiresAtMs');
    qs.append('updateMask.fieldPaths', 'updatedAt');
    const res = await fetch(`${DOCS_BASE_URL}/shared_files/${safeId}?${qs.toString()}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fields: {
          expiresAtMs: { integerValue: String(Math.max(0, Math.floor(expiresAtMs || 0))) },
          updatedAt: { timestampValue: new Date().toISOString() },
        },
      }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function incrementDownloadInFirestore(fileId: string): Promise<void> {
  const safeId = sanitizeDocId(fileId);
  if (!safeId) return;
  const token = await getGcpAccessToken();
  if (!token) return;
  try {
    await fetch(`${DOCS_BASE_URL}:commit`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        writes: [
          {
            transform: {
              document: `${DOCS_NAME_PREFIX}/shared_files/${safeId}`,
              fieldTransforms: [
                { fieldPath: 'downloadCount', increment: { integerValue: '1' } },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
          },
        ],
      }),
      signal: AbortSignal.timeout(6000),
    });
  } catch {
    // non-fatal
  }
}

export async function deleteSharedFileFromFirestore(fileId: string): Promise<void> {
  const safeId = sanitizeDocId(fileId);
  if (!safeId) return;
  const token = await getGcpAccessToken();
  if (!token) return;

  try {
    const chunkDocNames: string[] = [];
    let pageToken = '';
    do {
      const qs = new URLSearchParams({ pageSize: '200', 'mask.fieldPaths': 'fileId' });
      if (pageToken) qs.set('pageToken', pageToken);
      const res = await fetch(`${DOCS_BASE_URL}/shared_files/${safeId}/chunks?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) break;
      const body = (await res.json()) as {
        documents?: Array<{ name?: string }>;
        nextPageToken?: string;
      };
      for (const docItem of body.documents || []) {
        if (docItem.name) chunkDocNames.push(docItem.name);
      }
      pageToken = body.nextPageToken || '';
    } while (pageToken);

    const writes = [
      ...chunkDocNames.map((name) => ({ delete: name })),
      { delete: `${DOCS_NAME_PREFIX}/shared_files/${safeId}` },
    ];

    for (let i = 0; i < writes.length; i += 200) {
      await fetch(`${DOCS_BASE_URL}:commit`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ writes: writes.slice(i, i + 200) }),
        signal: AbortSignal.timeout(15000),
      });
    }
  } catch {
    // non-fatal
  }
}

export interface FirestoreGeminiThreadMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  createdAt: number;
  modelUsed?: string;
  tools?: any[];
}

export interface FirestoreGeminiThreadRecord {
  code: string;
  title: string;
  model: string;
  codeControlEnabled: boolean;
  includeContext: boolean;
  messages: FirestoreGeminiThreadMessage[];
  createdAt: number;
  updatedAt: number;
}

export async function saveGeminiThreadToFirestore(thread: FirestoreGeminiThreadRecord): Promise<boolean> {
  const token = await getGcpAccessToken();
  if (!token) return false;
  const code = sanitizeDocId(thread.code);
  if (!code || code.length !== 4) return false;

  try {
    const payload = {
      fields: {
        code: { stringValue: code },
        title: { stringValue: String(thread.title || '').slice(0, 128) },
        model: { stringValue: String(thread.model || '').slice(0, 64) },
        codeControlEnabled: { booleanValue: Boolean(thread.codeControlEnabled) },
        includeContext: { booleanValue: Boolean(thread.includeContext) },
        messagesJson: { stringValue: JSON.stringify(thread.messages || []) },
        createdAt: { integerValue: String(Math.floor(thread.createdAt || Date.now())) },
        updatedAt: { integerValue: String(Math.floor(thread.updatedAt || Date.now())) },
      },
    };

    const res = await fetch(`${DOCS_BASE_URL}/gemini_threads/${code}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch (err) {
    console.error('[FirestoreVaultBridge] Failed to save Gemini thread to Firestore:', err);
    return false;
  }
}

export async function deleteGeminiThreadFromFirestore(code: string): Promise<boolean> {
  const token = await getGcpAccessToken();
  if (!token) return false;
  const safeCode = sanitizeDocId(code);
  if (!safeCode) return false;

  try {
    const res = await fetch(`${DOCS_BASE_URL}/gemini_threads/${safeCode}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    return res.ok || res.status === 404;
  } catch {
    return false;
  }
}

export async function listGeminiThreadsFromFirestore(): Promise<FirestoreGeminiThreadRecord[] | null> {
  const token = await getGcpAccessToken();
  if (!token) return null;

  try {
    const threads: FirestoreGeminiThreadRecord[] = [];
    let pageToken = '';
    do {
      const qs = new URLSearchParams({ pageSize: '200' });
      if (pageToken) qs.set('pageToken', pageToken);
      const res = await fetch(`${DOCS_BASE_URL}/gemini_threads?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) return null;
      const body = (await res.json()) as {
        documents?: Array<{ name?: string; fields?: Record<string, any> }>;
        nextPageToken?: string;
      };
      for (const docItem of body.documents || []) {
        const d = decodeFields(docItem.fields);
        const code = String(d.code || '').trim().toUpperCase();
        if (!code || code.length !== 4) continue;
        let messages: FirestoreGeminiThreadMessage[] = [];
        try {
          if (typeof d.messagesJson === 'string') {
            const parsed = JSON.parse(d.messagesJson);
            if (Array.isArray(parsed)) messages = parsed;
          }
        } catch {
          // ignore
        }
        threads.push({
          code,
          title: String(d.title || 'Gemini Thread'),
          model: String(d.model || 'gemini-3.1-flash-lite'),
          codeControlEnabled: d.codeControlEnabled !== false,
          includeContext: Boolean(d.includeContext),
          messages,
          createdAt: Number(d.createdAt) || Date.now(),
          updatedAt: Number(d.updatedAt) || Date.now(),
        });
      }
      pageToken = body.nextPageToken || '';
    } while (pageToken);

    return threads;
  } catch {
    return null;
  }
}

export interface FirestoreGlobalUserRecord {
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

export function sanitizeGlobalUserDocId(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/[:.\s]+/g, '_')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 128);
}

export async function upsertGlobalUserInFirestore(input: {
  clientId: string;
  username: string;
  isGuest?: boolean;
  isAdmin?: boolean;
  platform?: string;
  language?: string;
  firstSeenAt?: number;
  lastSeenAt?: number;
  visitCount?: number;
}): Promise<boolean> {
  const token = await getGcpAccessToken();
  if (!token) return false;
  const safeId = sanitizeGlobalUserDocId(input.clientId);
  const cleanUsername = String(input.username || '').trim().slice(0, 64);
  if (!safeId || !cleanUsername) return false;

  const firstSeenAtMs = Math.max(0, Math.floor(Number(input.firstSeenAt) || Date.now()));
  const lastSeenAtMs = Math.max(firstSeenAtMs, Math.floor(Number(input.lastSeenAt) || Date.now()));
  const visitCount = Math.max(1, Math.floor(Number(input.visitCount) || 1));
  const nowIso = new Date().toISOString();
  const createdIso = new Date(firstSeenAtMs).toISOString();

  try {
    const res = await fetch(`${DOCS_BASE_URL}/global_users/${safeId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fields: {
          clientId: { stringValue: safeId },
          ownerUid: { stringValue: 'server_directory' },
          username: { stringValue: cleanUsername },
          isGuest: { booleanValue: Boolean(input.isGuest) },
          isAdmin: { booleanValue: Boolean(input.isAdmin) },
          platform: { stringValue: String(input.platform || '').slice(0, 64) },
          language: { stringValue: String(input.language || '').slice(0, 48) },
          firstSeenAtMs: { integerValue: String(firstSeenAtMs) },
          lastSeenAtMs: { integerValue: String(lastSeenAtMs) },
          visitCount: { integerValue: String(visitCount) },
          createdAt: { timestampValue: createdIso },
          updatedAt: { timestampValue: nowIso },
        },
      }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch (err) {
    console.error('[FirestoreVaultBridge] Failed to upsert global user to Firestore:', err);
    return false;
  }
}

export async function listGlobalUsersFromFirestore(): Promise<FirestoreGlobalUserRecord[] | null> {
  const token = await getGcpAccessToken();
  if (!token) return null;

  try {
    const users: FirestoreGlobalUserRecord[] = [];
    let pageToken = '';
    do {
      const qs = new URLSearchParams({ pageSize: '500' });
      if (pageToken) qs.set('pageToken', pageToken);
      const res = await fetch(`${DOCS_BASE_URL}/global_users?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) return null;
      const body = (await res.json()) as {
        documents?: Array<{ name?: string; fields?: Record<string, any> }>;
        nextPageToken?: string;
      };
      for (const docItem of body.documents || []) {
        const d = decodeFields(docItem.fields);
        const docId = docItem.name ? docItem.name.split('/').pop() || '' : '';
        const clientId = String(d.clientId || docId || '').trim();
        const username = String(d.username || '').trim();
        if (!clientId || !username) continue;
        users.push({
          clientId,
          ownerUid: String(d.ownerUid || 'server_directory'),
          username,
          isGuest: Boolean(d.isGuest),
          isAdmin: Boolean(d.isAdmin),
          platform: String(d.platform || ''),
          language: String(d.language || ''),
          firstSeenAtMs: Number(d.firstSeenAtMs) || Date.now(),
          lastSeenAtMs: Number(d.lastSeenAtMs) || Date.now(),
          visitCount: Math.max(1, Number(d.visitCount) || 1),
        });
      }
      pageToken = body.nextPageToken || '';
    } while (pageToken);

    return users;
  } catch {
    return null;
  }
}

export async function deleteGlobalUserFromFirestore(clientId: string): Promise<boolean> {
  const token = await getGcpAccessToken();
  if (!token) return false;
  const safeId = sanitizeGlobalUserDocId(clientId);
  if (!safeId) return false;

  try {
    const res = await fetch(`${DOCS_BASE_URL}/global_users/${safeId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    return res.ok || res.status === 404;
  } catch {
    return false;
  }
}

export interface FirestoreModerationBlockPayload {
  id: string;
  type: string;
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
  blockedCapabilities?: string[];
}

export async function syncModerationBlockToFirestore(
  block: FirestoreModerationBlockPayload
): Promise<boolean> {
  const token = await getGcpAccessToken();
  if (!token) return false;
  const safeId = sanitizeDocId(block.id);
  if (!safeId) return false;

  const apps = Array.isArray(block.blockedApps)
    ? block.blockedApps.map((a) => String(a || '').trim().slice(0, 48)).filter(Boolean).slice(0, 50)
    : [];
  const caps = Array.isArray(block.blockedCapabilities)
    ? block.blockedCapabilities.map((c) => String(c || '').trim().slice(0, 48)).filter(Boolean).slice(0, 20)
    : [];

  const nowIso = new Date().toISOString();
  try {
    const res = await fetch(`${DOCS_BASE_URL}/moderation_blocks/${safeId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fields: {
          id: { stringValue: safeId },
          type: { stringValue: String(block.type) },
          targetClientId: { stringValue: String(block.targetClientId || '').slice(0, 128) },
          targetUsername: { stringValue: String(block.targetUsername || '').slice(0, 64) },
          targetIp: { stringValue: String(block.targetIp || '').slice(0, 64) },
          matchIp: { booleanValue: Boolean(block.matchIp) },
          durationMode: { stringValue: block.durationMode === 'timed' ? 'timed' : 'indefinite' },
          durationMinutes: {
            integerValue: String(Math.max(0, Math.floor(Number(block.durationMinutes) || 0))),
          },
          reason: { stringValue: String(block.reason || '').slice(0, 360) },
          issuedBy: { stringValue: String(block.issuedBy || 'Administrator').slice(0, 64) },
          createdAt: { integerValue: String(Math.max(0, Math.floor(Number(block.createdAt) || Date.now()))) },
          expiresAt: { integerValue: String(Math.max(0, Math.floor(Number(block.expiresAt) || 0))) },
          revokedAt: { integerValue: String(Math.max(0, Math.floor(Number(block.revokedAt) || 0))) },
          revokedBy: { stringValue: String(block.revokedBy || '').slice(0, 64) },
          forcedHandle: { stringValue: String(block.forcedHandle || '').slice(0, 48) },
          resolvedAt: { integerValue: String(Math.max(0, Math.floor(Number(block.resolvedAt) || 0))) },
          blockedApps: {
            arrayValue: { values: apps.map((a) => ({ stringValue: a })) },
          },
          blockedCapabilities: {
            arrayValue: { values: caps.map((c) => ({ stringValue: c })) },
          },
          updatedAt: { timestampValue: nowIso },
        },
      }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch (err) {
    console.error('[FirestoreVaultBridge] Failed to sync moderation block:', err);
    return false;
  }
}

export async function listModerationBlocksFromFirestore(): Promise<FirestoreModerationBlockPayload[] | null> {
  const token = await getGcpAccessToken();
  if (!token) return null;

  try {
    const blocks: FirestoreModerationBlockPayload[] = [];
    let pageToken = '';
    do {
      const qs = new URLSearchParams({ pageSize: '500' });
      if (pageToken) qs.set('pageToken', pageToken);
      const res = await fetch(`${DOCS_BASE_URL}/moderation_blocks?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) return null;
      const body = (await res.json()) as {
        documents?: Array<{ name?: string; fields?: Record<string, any> }>;
        nextPageToken?: string;
      };
      for (const docItem of body.documents || []) {
        const d = decodeFields(docItem.fields);
        if (!d.id || !d.type) continue;
        const expiresAt = Number(d.expiresAt) || 0;
        const revokedAt = Number(d.revokedAt) || 0;
        const resolvedAt = Number(d.resolvedAt) || 0;
        const durationMinutes = Number(d.durationMinutes) || 0;
        blocks.push({
          id: String(d.id),
          type: String(d.type),
          targetClientId: d.targetClientId ? String(d.targetClientId) : null,
          targetUsername: d.targetUsername ? String(d.targetUsername) : null,
          targetIp: d.targetIp ? String(d.targetIp) : null,
          matchIp: Boolean(d.matchIp),
          durationMode: d.durationMode === 'timed' ? 'timed' : 'indefinite',
          durationMinutes: durationMinutes > 0 ? durationMinutes : null,
          reason: String(d.reason || ''),
          issuedBy: String(d.issuedBy || 'Administrator'),
          createdAt: Number(d.createdAt) || Date.now(),
          expiresAt: expiresAt > 0 ? expiresAt : null,
          revokedAt: revokedAt > 0 ? revokedAt : null,
          revokedBy: d.revokedBy ? String(d.revokedBy) : null,
          forcedHandle: d.forcedHandle ? String(d.forcedHandle) : null,
          resolvedAt: resolvedAt > 0 ? resolvedAt : null,
          blockedApps: Array.isArray(d.blockedApps) ? d.blockedApps.map(String) : [],
          blockedCapabilities: Array.isArray(d.blockedCapabilities)
            ? d.blockedCapabilities.map(String)
            : [],
        });
      }
      pageToken = body.nextPageToken || '';
    } while (pageToken);

    return blocks;
  } catch {
    return null;
  }
}

export async function deleteModerationBlockFromFirestore(blockId: string): Promise<boolean> {
  const token = await getGcpAccessToken();
  if (!token) return false;
  const safeId = sanitizeDocId(blockId);
  if (!safeId) return false;

  try {
    const res = await fetch(`${DOCS_BASE_URL}/moderation_blocks/${safeId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    return res.ok || res.status === 404;
  } catch {
    return false;
  }
}

export interface FirestoreWebTrafficPayload {
  id: string;
  timestampMs: number;
  dayKey: string;
  url: string;
  hostname: string;
  path: string;
  method: string;
  mode: string;
  kind: string;
  statusCode: number;
  blocked: boolean;
  title: string;
  clientId: string;
  username: string;
  ipAddress: string;
}

export async function syncWebTrafficToFirestore(
  entry: FirestoreWebTrafficPayload
): Promise<boolean> {
  const token = await getGcpAccessToken();
  if (!token) return false;
  const safeId = sanitizeDocId(entry.id);
  if (!safeId) return false;

  const nowIso = new Date().toISOString();
  try {
    const res = await fetch(`${DOCS_BASE_URL}/web_traffic/${safeId}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fields: {
          id: { stringValue: safeId },
          timestampMs: {
            integerValue: String(Math.max(0, Math.floor(Number(entry.timestampMs) || Date.now()))),
          },
          dayKey: { stringValue: String(entry.dayKey || '').slice(0, 16) },
          url: { stringValue: String(entry.url || '').slice(0, 1024) },
          hostname: { stringValue: String(entry.hostname || '').slice(0, 200) },
          path: { stringValue: String(entry.path || '/').slice(0, 512) },
          method: { stringValue: String(entry.method || 'GET').slice(0, 16) },
          mode: { stringValue: String(entry.mode || 'e2ee').slice(0, 24) },
          kind: { stringValue: String(entry.kind || 'page').slice(0, 24) },
          statusCode: {
            integerValue: String(Math.max(0, Math.min(999, Math.floor(Number(entry.statusCode) || 0)))),
          },
          blocked: { booleanValue: Boolean(entry.blocked) },
          title: { stringValue: String(entry.title || '').slice(0, 160) },
          clientId: { stringValue: String(entry.clientId || 'anonymous').slice(0, 128) },
          username: { stringValue: String(entry.username || 'Guest').slice(0, 64) },
          ipAddress: { stringValue: String(entry.ipAddress || 'unknown').slice(0, 64) },
          updatedAt: { timestampValue: nowIso },
        },
      }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function listWebTrafficFromFirestore(
  maxDocs = 2000
): Promise<FirestoreWebTrafficPayload[] | null> {
  const token = await getGcpAccessToken();
  if (!token) return null;

  try {
    const items: FirestoreWebTrafficPayload[] = [];
    let pageToken = '';
    do {
      const qs = new URLSearchParams({ pageSize: '500' });
      if (pageToken) qs.set('pageToken', pageToken);
      const res = await fetch(`${DOCS_BASE_URL}/web_traffic?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) return null;
      const body = (await res.json()) as {
        documents?: Array<{ name?: string; fields?: Record<string, any> }>;
        nextPageToken?: string;
      };
      for (const docItem of body.documents || []) {
        const d = decodeFields(docItem.fields);
        if (!d.id || !d.url || !d.dayKey) continue;
        items.push({
          id: String(d.id),
          timestampMs: Number(d.timestampMs) || Date.now(),
          dayKey: String(d.dayKey),
          url: String(d.url),
          hostname: String(d.hostname || ''),
          path: String(d.path || '/'),
          method: String(d.method || 'GET'),
          mode: String(d.mode || 'e2ee'),
          kind: String(d.kind || 'page'),
          statusCode: Number(d.statusCode) || 0,
          blocked: Boolean(d.blocked),
          title: String(d.title || ''),
          clientId: String(d.clientId || 'anonymous'),
          username: String(d.username || 'Guest'),
          ipAddress: String(d.ipAddress || 'unknown'),
        });
        if (items.length >= maxDocs) break;
      }
      pageToken = items.length >= maxDocs ? '' : body.nextPageToken || '';
    } while (pageToken);

    return items;
  } catch {
    return null;
  }
}

export async function deleteWebTrafficIdsFromFirestore(ids: string[]): Promise<boolean> {
  const token = await getGcpAccessToken();
  if (!token || !Array.isArray(ids) || ids.length === 0) return false;

  const uniqueIds = Array.from(new Set(ids.map((id) => sanitizeDocId(id)).filter(Boolean)));
  if (uniqueIds.length === 0) return true;

  try {
    for (let i = 0; i < uniqueIds.length; i += 200) {
      const slice = uniqueIds.slice(i, i + 200);
      await fetch(`${DOCS_BASE_URL}:commit`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          writes: slice.map((safeId) => ({
            delete: `${DOCS_NAME_PREFIX}/web_traffic/${safeId}`,
          })),
        }),
        signal: AbortSignal.timeout(10000),
      });
    }
    return true;
  } catch {
    return false;
  }
}

