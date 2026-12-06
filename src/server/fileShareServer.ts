import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import {
  deleteSharedFileFromFirestore,
  hydrateBlobFromFirestore,
  incrementDownloadInFirestore,
  listSharedFilesFromFirestore,
  loadVaultPolicyFromFirestore,
  saveSharedFileToFirestore,
  saveVaultPolicyToFirestore,
  updateFileExpirationInFirestore,
} from './firestoreVaultBridge.ts';
import { moderationService } from './moderationServer.ts';
import { extractClientIp } from './userDirectoryServer.ts';

export type ShareCategory = 'archive' | 'document' | 'image' | 'media' | 'other';

export interface ZipEntrySummary {
  name: string;
  compressedSize: number;
  uncompressedSize: number;
  isDir: boolean;
}

export interface SharedFileRecord {
  id: string;
  shareCode: string;
  name: string;
  mimeType: string;
  category: ShareCategory;
  sizeBytes: number;
  sha256: string;
  description: string;
  ownerTokenHash: string;
  pinHash?: string | null;
  createdAt: number;
  expiresAt: number | null;
  downloadCount: number;
  zipEntries?: ZipEntrySummary[];
  zipTotalEntries?: number;
  zipUncompressedBytes?: number;
}

export interface PublicSharedFile {
  id: string;
  shareCode: string;
  name: string;
  mimeType: string;
  category: ShareCategory;
  sizeBytes: number;
  sha256: string;
  description: string;
  hasPin: boolean;
  isOwner: boolean;
  createdAt: number;
  expiresAt: number | null;
  downloadCount: number;
  zipEntries?: ZipEntrySummary[];
  zipTotalEntries?: number;
  zipUncompressedBytes?: number;
}

export interface CategoryStats {
  count: number;
  bytes: number;
}

interface UploadSession {
  uploadId: string;
  fileName: string;
  mimeType: string;
  category: ShareCategory;
  expectedBytes: number;
  receivedBytes: number;
  description: string;
  ownerTokenHash: string;
  pinHash: string | null;
  expiresInHours: number | null;
  tempPath: string;
  createdAt: number;
  lastChunkAt: number;
}

interface PersistedShareIndex {
  version: 2;
  files: SharedFileRecord[];
}

interface PersistedVaultSettings {
  retentionHours: number; // 0 = permanent, default 504 (3 weeks)
  updatedAt: number;
}

const SHARE_ROOT = path.resolve(process.cwd(), '.novaos-shares');
const BLOBS_DIR = path.join(SHARE_ROOT, 'blobs');
const TMP_DIR = path.join(SHARE_ROOT, 'tmp');
const INDEX_FILE = path.join(SHARE_ROOT, 'index.json');
const SETTINGS_FILE = path.join(SHARE_ROOT, 'settings.json');

export const DEFAULT_RETENTION_HOURS = 504; // 3 weeks (21 days)
export const MAX_RETENTION_HOURS = 87600; // 10 years
export const MAX_SINGLE_FILE_BYTES = 500 * 1024 * 1024; // 500 MB per file
export const MAX_TOTAL_VAULT_BYTES = 2 * 1024 * 1024 * 1024 * 1024; // 2 TB total vault
export const DEFAULT_CHUNK_SIZE_BYTES = 1536 * 1024; // 1.5 MB chunks (proxy-safe & fast)
const UPLOAD_SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const INLINE_FIRESTORE_SYNC_MAX_BYTES = 25 * 1024 * 1024; // Await Firestore sync up to 25 MB; async above

const MIME_BY_EXT: Record<string, string> = {
  '.zip': 'application/zip',
  '.tar': 'application/x-tar',
  '.gz': 'application/gzip',
  '.tgz': 'application/gzip',
  '.7z': 'application/x-7z-compressed',
  '.rar': 'application/vnd.rar',
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.heic': 'image/heic',
  '.avif': 'image/avif',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
  '.aac': 'audio/aac',
  '.opus': 'audio/opus',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.ts': 'text/plain; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

function ensureStorageDirs() {
  fs.mkdirSync(BLOBS_DIR, { recursive: true });
  fs.mkdirSync(TMP_DIR, { recursive: true });
}

function moveFileSync(src: string, dest: string) {
  try {
    fs.renameSync(src, dest);
  } catch (err: any) {
    if (err?.code === 'EXDEV') {
      fs.copyFileSync(src, dest);
      fs.unlinkSync(src);
    } else {
      throw err;
    }
  }
}

function sanitizeFilename(raw: unknown): string {
  const base = path
    .basename(String(raw || 'upload.bin'))
    .replace(/[\r\n\t\0<>:"/\\|?*]+/g, '_')
    .trim();
  if (!base || base === '.' || base === '..') return `file_${Date.now()}.bin`;
  return base.slice(0, 180);
}

function inferMimeType(filename: string, providedMime?: string): string {
  const ext = path.extname(filename).toLowerCase();
  if (MIME_BY_EXT[ext]) return MIME_BY_EXT[ext];
  if (providedMime && /^[a-z0-9.+-]+\/[a-z0-9.+-]+/i.test(providedMime)) {
    return providedMime.split(';')[0].trim();
  }
  return 'application/octet-stream';
}

function inferCategory(filename: string, mimeType: string): ShareCategory {
  const ext = path.extname(filename).toLowerCase();
  if (
    ['.zip', '.rar', '.7z', '.tar', '.gz', '.tgz', '.bz2', '.xz'].includes(ext) ||
    /zip|tar|gzip|compressed|archive/i.test(mimeType)
  ) {
    return 'archive';
  }
  if (
    ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg', '.bmp', '.avif', '.heic', '.ico'].includes(ext) ||
    mimeType.startsWith('image/')
  ) {
    return 'image';
  }
  if (
    ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.md', '.csv', '.rtf'].includes(ext) ||
    mimeType === 'application/pdf' ||
    mimeType.startsWith('text/')
  ) {
    return 'document';
  }
  if (
    ['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac', '.opus', '.mp4', '.webm', '.mov', '.mkv'].includes(ext) ||
    mimeType.startsWith('audio/') ||
    mimeType.startsWith('video/')
  ) {
    return 'media';
  }
  return 'other';
}

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function generateShareCode(existingCodes: Set<string>): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 25; attempt++) {
    let code = 'NV-';
    for (let i = 0; i < 4; i++) {
      code += alphabet[crypto.randomInt(alphabet.length)];
    }
    if (!existingCodes.has(code)) return code;
  }
  return `NV-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function inspectZipArchive(
  filePath: string,
  totalSize: number
): { entries: ZipEntrySummary[]; totalEntries: number; uncompressedBytes: number } | null {
  let fd: number | null = null;
  try {
    if (totalSize < 22) return null;
    fd = fs.openSync(filePath, 'r');
    const tailLen = Math.min(totalSize, 65557);
    const tailBuf = Buffer.allocUnsafe(tailLen);
    fs.readSync(fd, tailBuf, 0, tailLen, totalSize - tailLen);

    let eocdOffset = -1;
    for (let i = tailLen - 22; i >= 0; i--) {
      if (
        tailBuf[i] === 0x50 &&
        tailBuf[i + 1] === 0x4b &&
        tailBuf[i + 2] === 0x05 &&
        tailBuf[i + 3] === 0x06
      ) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) return null;

    const totalEntries = tailBuf.readUInt16LE(eocdOffset + 10);
    const cdSize = tailBuf.readUInt32LE(eocdOffset + 12);
    const cdOffset = tailBuf.readUInt32LE(eocdOffset + 16);
    if (cdOffset + cdSize > totalSize || cdSize === 0 || cdSize > 8 * 1024 * 1024) {
      return { entries: [], totalEntries, uncompressedBytes: 0 };
    }

    const cdBuf = Buffer.allocUnsafe(cdSize);
    fs.readSync(fd, cdBuf, 0, cdSize, cdOffset);

    const entries: ZipEntrySummary[] = [];
    let uncompressedBytes = 0;
    let pos = 0;
    const maxPreviewEntries = 200;

    while (pos + 46 <= cdBuf.length) {
      if (
        cdBuf[pos] !== 0x50 ||
        cdBuf[pos + 1] !== 0x4b ||
        cdBuf[pos + 2] !== 0x01 ||
        cdBuf[pos + 3] !== 0x02
      ) {
        break;
      }
      const compressedSize = cdBuf.readUInt32LE(pos + 20);
      const uncompressedSize = cdBuf.readUInt32LE(pos + 24);
      const fileNameLen = cdBuf.readUInt16LE(pos + 28);
      const extraLen = cdBuf.readUInt16LE(pos + 30);
      const commentLen = cdBuf.readUInt16LE(pos + 32);

      if (pos + 46 + fileNameLen > cdBuf.length) break;
      const name = cdBuf.subarray(pos + 46, pos + 46 + fileNameLen).toString('utf8');
      const isDir = name.endsWith('/');
      if (!isDir && Number.isFinite(uncompressedSize)) {
        uncompressedBytes += uncompressedSize;
      }
      if (entries.length < maxPreviewEntries) {
        entries.push({
          name,
          compressedSize,
          uncompressedSize,
          isDir,
        });
      }
      pos += 46 + fileNameLen + extraLen + commentLen;
    }

    return { entries, totalEntries, uncompressedBytes };
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
}

class FileShareService {
  private records: SharedFileRecord[] = [];
  private uploads = new Map<string, UploadSession>();
  private blobHydrations = new Map<string, Promise<boolean>>();
  private unlockSecret = crypto.randomBytes(32);
  private retentionHours = DEFAULT_RETENTION_HOURS; // 504h = 3 weeks
  private policyUpdatedAt = Date.now();
  private hydratedFromFirestore = false;
  private hydratingPromise: Promise<void> | null = null;

  constructor() {
    ensureStorageDirs();
    this.loadSettings();
    this.loadIndex();
    this.cleanupOrphanedTempFiles();
    void this.ensureHydratedFromFirestore();
    setInterval(() => {
      this.pruneExpired();
      this.cleanupStaleUploads();
    }, 5 * 60 * 1000).unref();
  }

  private stripLegacyCreator(raw: any): SharedFileRecord {
    const { uploaderName: _removed, ...rest } = raw || {};
    return rest as SharedFileRecord;
  }

  private loadSettings() {
    try {
      if (!fs.existsSync(SETTINGS_FILE)) {
        this.retentionHours = DEFAULT_RETENTION_HOURS;
        this.policyUpdatedAt = Date.now();
        this.saveSettings();
        return;
      }
      const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) as Partial<PersistedVaultSettings>;
      const hrs = Number(parsed.retentionHours);
      if (Number.isFinite(hrs) && hrs >= 0 && hrs <= MAX_RETENTION_HOURS) {
        this.retentionHours = Math.floor(hrs);
      } else {
        this.retentionHours = DEFAULT_RETENTION_HOURS;
      }
      this.policyUpdatedAt = Number(parsed.updatedAt) || Date.now();
    } catch {
      this.retentionHours = DEFAULT_RETENTION_HOURS;
      this.policyUpdatedAt = Date.now();
    }
  }

  private saveSettings() {
    try {
      ensureStorageDirs();
      const payload: PersistedVaultSettings = {
        retentionHours: this.retentionHours,
        updatedAt: this.policyUpdatedAt,
      };
      const tmp = `${SETTINGS_FILE}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tmp, SETTINGS_FILE);
    } catch (err) {
      console.error('[FileShare] Failed to save settings:', err);
    }
  }

  private loadIndex() {
    try {
      if (!fs.existsSync(INDEX_FILE)) {
        this.records = [];
        return;
      }
      const raw = fs.readFileSync(INDEX_FILE, 'utf8');
      const parsed = JSON.parse(raw) as { version?: number; files?: any[] };
      let needsRewrite = parsed.version !== 2;
      if (Array.isArray(parsed.files)) {
        this.records = parsed.files
          .filter((r) => r && typeof r.id === 'string' && fs.existsSync(this.getBlobPath(r.id)))
          .map((r) => {
            if ('uploaderName' in r) needsRewrite = true;
            return this.stripLegacyCreator(r);
          });
      }
      if (needsRewrite) {
        this.saveIndex();
      }
    } catch {
      this.records = [];
    }
    this.pruneExpired();
  }

  private saveIndex() {
    try {
      ensureStorageDirs();
      const payload: PersistedShareIndex = {
        version: 2,
        files: this.records.map((r) => this.stripLegacyCreator(r)),
      };
      const tmp = `${INDEX_FILE}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tmp, INDEX_FILE);
    } catch (err) {
      console.error('[FileShare] Failed to save index:', err);
    }
  }

  public async ensureHydratedFromFirestore(forceRefresh = false): Promise<void> {
    if (this.hydratedFromFirestore && !forceRefresh) return;
    if (this.hydratingPromise && !forceRefresh) return this.hydratingPromise;

    const run = async () => {
      try {
        const [policy, cloudFiles] = await Promise.all([
          loadVaultPolicyFromFirestore(),
          listSharedFilesFromFirestore(),
        ]);

        if (policy) {
          this.retentionHours = policy.retentionHours;
          this.policyUpdatedAt = policy.updatedAtMs;
          this.saveSettings();
        }

        if (Array.isArray(cloudFiles)) {
          const now = Date.now();
          const byId = new Map(this.records.map((r) => [r.id, r]));
          let changed = false;

          for (const cf of cloudFiles) {
            // Auto-clean already-expired cloud files instead of restoring them
            if (cf.expiresAt && cf.expiresAt <= now) {
              void deleteSharedFileFromFirestore(cf.id);
              continue;
            }
            const existing = byId.get(cf.id);
            if (!existing) {
              this.records.push(this.stripLegacyCreator(cf));
              changed = true;
            } else {
              if (cf.downloadCount > existing.downloadCount) {
                existing.downloadCount = cf.downloadCount;
                changed = true;
              }
              if (cf.expiresAt !== existing.expiresAt) {
                existing.expiresAt = cf.expiresAt;
                changed = true;
              }
            }
          }

          if (changed) {
            this.records.sort((a, b) => b.createdAt - a.createdAt);
            this.saveIndex();
          }
        }
      } catch {
        // non-fatal when offline/local
      } finally {
        this.hydratedFromFirestore = true;
      }
    };

    this.hydratingPromise = run().finally(() => {
      this.hydratingPromise = null;
    });
    return this.hydratingPromise;
  }

  public async ensureBlobOnDisk(id: string): Promise<boolean> {
    const diskPath = this.getBlobPath(id);
    if (fs.existsSync(diskPath)) return true;

    const existing = this.blobHydrations.get(id);
    if (existing) return existing;

    const promise = hydrateBlobFromFirestore(id, diskPath).finally(() => {
      this.blobHydrations.delete(id);
    });
    this.blobHydrations.set(id, promise);
    return promise;
  }

  private getBlobPath(id: string): string {
    return path.join(BLOBS_DIR, id.replace(/[^a-zA-Z0-9_-]/g, ''));
  }

  private cleanupOrphanedTempFiles() {
    try {
      const files = fs.readdirSync(TMP_DIR);
      for (const f of files) {
        try {
          fs.unlinkSync(path.join(TMP_DIR, f));
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }
  }

  private cleanupStaleUploads() {
    const cutoff = Date.now() - UPLOAD_SESSION_TTL_MS;
    for (const [id, sess] of this.uploads.entries()) {
      if (sess.lastChunkAt < cutoff) {
        try {
          if (fs.existsSync(sess.tempPath)) fs.unlinkSync(sess.tempPath);
        } catch {
          // ignore
        }
        this.uploads.delete(id);
      }
    }
  }

  public pruneExpired(): number {
    const now = Date.now();
    let removed = 0;
    const kept: SharedFileRecord[] = [];
    for (const rec of this.records) {
      if (rec.expiresAt && rec.expiresAt <= now) {
        removed++;
        try {
          const p = this.getBlobPath(rec.id);
          if (fs.existsSync(p)) fs.unlinkSync(p);
        } catch {
          // ignore
        }
        void deleteSharedFileFromFirestore(rec.id);
      } else {
        kept.push(rec);
      }
    }
    if (removed > 0) {
      this.records = kept;
      this.saveIndex();
    }
    return removed;
  }

  public getRetentionPolicy(): {
    retentionHours: number;
    defaultHours: number;
    updatedAt: number;
  } {
    return {
      retentionHours: this.retentionHours,
      defaultHours: DEFAULT_RETENTION_HOURS,
      updatedAt: this.policyUpdatedAt,
    };
  }

  public async updateRetentionPolicy(params: {
    retentionHours: number;
    applyToExisting?: boolean;
    updatedBy?: string;
  }): Promise<{ retentionHours: number; defaultHours: number; updatedAt: number; updatedFiles: number }> {
    await this.ensureHydratedFromFirestore();
    const raw = Number(params.retentionHours);
    if (!Number.isFinite(raw) || raw < 0 || raw > MAX_RETENTION_HOURS) {
      throw new Error(`Retention must be between 0 (permanent) and ${MAX_RETENTION_HOURS} hours`);
    }
    const clamped = Math.floor(raw);
    this.retentionHours = clamped;
    this.policyUpdatedAt = Date.now();
    this.saveSettings();
    await saveVaultPolicyToFirestore(clamped, params.updatedBy || 'Admin');

    let updatedFiles = 0;
    if (params.applyToExisting) {
      const updates: Promise<boolean>[] = [];
      for (const rec of this.records) {
        const nextExpires = clamped === 0 ? null : rec.createdAt + clamped * 3600 * 1000;
        if (rec.expiresAt !== nextExpires) {
          rec.expiresAt = nextExpires;
          updatedFiles += 1;
          updates.push(updateFileExpirationInFirestore(rec.id, nextExpires || 0));
        }
      }
      if (updatedFiles > 0) {
        this.saveIndex();
        await Promise.allSettled(updates);
      }
      this.pruneExpired();
    }

    return {
      retentionHours: this.retentionHours,
      defaultHours: DEFAULT_RETENTION_HOURS,
      updatedAt: this.policyUpdatedAt,
      updatedFiles,
    };
  }

  public async updateFileRetention(
    id: string,
    retentionHours: number
  ): Promise<PublicSharedFile | null> {
    await this.ensureHydratedFromFirestore();
    const rec = this.records.find((r) => r.id === id);
    if (!rec) return null;
    const raw = Number(retentionHours);
    if (!Number.isFinite(raw) || raw < 0 || raw > MAX_RETENTION_HOURS) {
      throw new Error(`Retention must be between 0 (permanent) and ${MAX_RETENTION_HOURS} hours`);
    }
    const clamped = Math.floor(raw);
    rec.expiresAt = clamped === 0 ? null : Date.now() + clamped * 3600 * 1000;
    this.saveIndex();
    await updateFileExpirationInFirestore(rec.id, rec.expiresAt || 0);
    return this.toPublic(rec);
  }

  public getTotalUsedBytes(): number {
    return this.records.reduce((sum, r) => sum + (r.sizeBytes || 0), 0);
  }

  public getCategoryBreakdown(): Record<ShareCategory, CategoryStats> {
    const stats: Record<ShareCategory, CategoryStats> = {
      archive: { count: 0, bytes: 0 },
      document: { count: 0, bytes: 0 },
      image: { count: 0, bytes: 0 },
      media: { count: 0, bytes: 0 },
      other: { count: 0, bytes: 0 },
    };
    for (const r of this.records) {
      const cat = stats[r.category] ? r.category : 'other';
      stats[cat].count += 1;
      stats[cat].bytes += r.sizeBytes || 0;
    }
    return stats;
  }

  public toPublic(rec: SharedFileRecord, ownerToken?: string): PublicSharedFile {
    const ownerHash = ownerToken ? hashToken(ownerToken) : '';
    return {
      id: rec.id,
      shareCode: rec.shareCode,
      name: rec.name,
      mimeType: rec.mimeType,
      category: rec.category,
      sizeBytes: rec.sizeBytes,
      sha256: rec.sha256,
      description: rec.description,
      hasPin: Boolean(rec.pinHash),
      isOwner: Boolean(ownerHash && ownerHash === rec.ownerTokenHash),
      createdAt: rec.createdAt,
      expiresAt: rec.expiresAt,
      downloadCount: rec.downloadCount,
      zipEntries: rec.zipEntries,
      zipTotalEntries: rec.zipTotalEntries,
      zipUncompressedBytes: rec.zipUncompressedBytes,
    };
  }

  public listFiles(options?: {
    q?: string;
    category?: string;
    code?: string;
    ownerToken?: string;
  }): {
    files: PublicSharedFile[];
    totalBytes: number;
    maxBytes: number;
    maxFileBytes: number;
    retentionHours: number;
    categoryBreakdown: Record<ShareCategory, CategoryStats>;
  } {
    this.pruneExpired();
    const q = (options?.q || '').trim().toLowerCase();
    const category = (options?.category || 'all').trim().toLowerCase();
    const code = (options?.code || '').trim().toUpperCase();

    const filtered = this.records
      .filter((r) => {
        if (code && r.shareCode.toUpperCase() !== code) return false;
        if (category && category !== 'all' && r.category !== category) return false;
        if (q) {
          const hay = `${r.name} ${r.shareCode} ${r.description} ${r.category}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((r) => this.toPublic(r, options?.ownerToken));

    return {
      files: filtered,
      totalBytes: this.getTotalUsedBytes(),
      maxBytes: MAX_TOTAL_VAULT_BYTES,
      maxFileBytes: MAX_SINGLE_FILE_BYTES,
      retentionHours: this.retentionHours,
      categoryBreakdown: this.getCategoryBreakdown(),
    };
  }

  public async listFilesAsync(options?: {
    q?: string;
    category?: string;
    code?: string;
    ownerToken?: string;
  }) {
    await this.ensureHydratedFromFirestore();
    return this.listFiles(options);
  }

  public findById(id: string): SharedFileRecord | undefined {
    this.pruneExpired();
    return this.records.find((r) => r.id === id);
  }

  public async findByIdAsync(id: string): Promise<SharedFileRecord | undefined> {
    await this.ensureHydratedFromFirestore();
    return this.findById(id);
  }

  public findByCode(code: string): SharedFileRecord | undefined {
    this.pruneExpired();
    const clean = code.trim().toUpperCase();
    return this.records.find((r) => r.shareCode.toUpperCase() === clean);
  }

  public async findByCodeAsync(code: string): Promise<SharedFileRecord | undefined> {
    await this.ensureHydratedFromFirestore();
    return this.findByCode(code);
  }

  /**
   * Resolves retention duration for an upload:
   * - Defaults to current Admin-configured retention policy (`this.retentionHours`, initially 504h = 3 weeks).
   * - Admins may override per upload (0 / 'never' = permanent, or 1..87600 hours).
   */
  private resolveExpiresInHours(raw: unknown, isAdmin = false): number | null {
    if (isAdmin && raw !== undefined && raw !== null && raw !== '' && raw !== 'policy') {
      if (raw === 'never' || raw === '0' || raw === 0) return null;
      const n = Number(raw);
      if (Number.isFinite(n) && n > 0) {
        return Math.min(MAX_RETENTION_HOURS, n);
      }
    }
    return this.retentionHours > 0 ? this.retentionHours : null;
  }

  private async finalizeTempFileToVault(params: {
    tempPath: string;
    fileName: string;
    mimeType: string;
    category: ShareCategory;
    expectedBytes: number;
    description: string;
    ownerTokenHash: string;
    pinHash: string | null;
    expiresInHours: number | null;
    ownerToken?: string;
    preferredId?: string;
    preferredShareCode?: string;
  }): Promise<PublicSharedFile> {
    ensureStorageDirs();
    const stat = fs.statSync(params.tempPath);
    if (stat.size !== params.expectedBytes) {
      throw new Error(`Incomplete upload (${stat.size} of ${params.expectedBytes} bytes received)`);
    }

    const safePreferredId = params.preferredId
      ? params.preferredId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128)
      : '';
    const existingRec = safePreferredId ? this.records.find((r) => r.id === safePreferredId) : undefined;
    if (existingRec && fs.existsSync(this.getBlobPath(existingRec.id))) {
      try {
        fs.unlinkSync(params.tempPath);
      } catch {}
      return this.toPublic(existingRec, params.ownerToken);
    }

    const id = safePreferredId.length >= 4 ? safePreferredId : crypto.randomBytes(12).toString('hex');
    const finalPath = this.getBlobPath(id);
    moveFileSync(params.tempPath, finalPath);

    const sha256 = await computeFileSha256(finalPath);
    const existingCodes = new Set(this.records.map((r) => r.shareCode));
    const preferredCode = (params.preferredShareCode || '').trim().toUpperCase();
    const shareCode =
      /^NV-[A-Z0-9]{3,13}$/.test(preferredCode) && !existingCodes.has(preferredCode)
        ? preferredCode
        : generateShareCode(existingCodes);

    let zipEntries: ZipEntrySummary[] | undefined;
    let zipTotalEntries: number | undefined;
    let zipUncompressedBytes: number | undefined;
    if (path.extname(params.fileName).toLowerCase() === '.zip') {
      const inspected = inspectZipArchive(finalPath, stat.size);
      if (inspected) {
        zipEntries = inspected.entries;
        zipTotalEntries = inspected.totalEntries;
        zipUncompressedBytes = inspected.uncompressedBytes;
      }
    }

    const now = Date.now();
    const record: SharedFileRecord = {
      id,
      shareCode,
      name: params.fileName,
      mimeType: params.mimeType,
      category: params.category,
      sizeBytes: stat.size,
      sha256,
      description: params.description,
      ownerTokenHash: params.ownerTokenHash,
      pinHash: params.pinHash,
      createdAt: now,
      expiresAt: params.expiresInHours ? now + params.expiresInHours * 3600 * 1000 : null,
      downloadCount: 0,
      zipEntries,
      zipTotalEntries,
      zipUncompressedBytes,
    };

    this.records.unshift(record);
    this.saveIndex();

    // Persist durably into Cloud Firestore so Cloud Run restarts never lose files
    if (stat.size <= INLINE_FIRESTORE_SYNC_MAX_BYTES) {
      await saveSharedFileToFirestore(record, finalPath);
    } else {
      void saveSharedFileToFirestore(record, finalPath);
    }

    return this.toPublic(record, params.ownerToken);
  }

  public initUpload(params: {
    fileName: string;
    fileSize: number;
    mimeType?: string;
    description?: string;
    ownerToken?: string;
    pin?: string;
    expiresInHours?: unknown;
    isAdmin?: boolean;
  }): { uploadId: string; chunkSize: number } {
    ensureStorageDirs();
    this.pruneExpired();
    const fileSize = Number(params.fileSize);
    if (!Number.isFinite(fileSize) || fileSize < 0) {
      throw new Error('Invalid file size');
    }
    if (fileSize > MAX_SINGLE_FILE_BYTES) {
      throw new Error(
        `File exceeds maximum allowed size of ${Math.round(MAX_SINGLE_FILE_BYTES / (1024 * 1024))} MB`
      );
    }

    const pendingBytes = Array.from(this.uploads.values()).reduce((s, u) => s + u.expectedBytes, 0);
    if (this.getTotalUsedBytes() + pendingBytes + fileSize > MAX_TOTAL_VAULT_BYTES) {
      throw new Error('Shared vault quota exceeded. Please delete older files first.');
    }

    const fileName = sanitizeFilename(params.fileName);
    const mimeType = inferMimeType(fileName, params.mimeType);
    const category = inferCategory(fileName, mimeType);
    const uploadId = crypto.randomBytes(16).toString('hex');
    const tempPath = path.join(TMP_DIR, `${uploadId}.part`);
    fs.writeFileSync(tempPath, Buffer.alloc(0));

    const description = String(params.description || '').trim().slice(0, 240);
    const ownerTokenHash = hashToken(params.ownerToken || crypto.randomUUID());
    const pinTrimmed = String(params.pin || '').trim();
    const pinHash = pinTrimmed ? hashToken(`pin:${pinTrimmed}`) : null;
    const expiresInHours = this.resolveExpiresInHours(params.expiresInHours, params.isAdmin);

    const now = Date.now();
    this.uploads.set(uploadId, {
      uploadId,
      fileName,
      mimeType,
      category,
      expectedBytes: fileSize,
      receivedBytes: 0,
      description,
      ownerTokenHash,
      pinHash,
      expiresInHours,
      tempPath,
      createdAt: now,
      lastChunkAt: now,
    });

    return { uploadId, chunkSize: DEFAULT_CHUNK_SIZE_BYTES };
  }

  public appendChunk(
    uploadId: string,
    chunk: Buffer,
    offsetHint?: number
  ): { receivedBytes: number; expectedBytes: number } {
    const sess = this.uploads.get(uploadId);
    if (!sess) {
      throw new Error('Upload session not found or expired');
    }
    if (!fs.existsSync(sess.tempPath)) {
      throw new Error('Temporary upload buffer missing on server');
    }

    const hasExplicitOffset =
      typeof offsetHint === 'number' && Number.isInteger(offsetHint) && offsetHint >= 0;

    if (hasExplicitOffset) {
      if (offsetHint + chunk.length > sess.expectedBytes + 1024) {
        throw new Error('Chunk exceeds expected file size');
      }
      if (chunk.length > 0) {
        const fd = fs.openSync(sess.tempPath, 'r+');
        try {
          fs.writeSync(fd, chunk, 0, chunk.length, offsetHint);
        } finally {
          fs.closeSync(fd);
        }
      }
      const stat = fs.statSync(sess.tempPath);
      sess.receivedBytes = Math.max(sess.receivedBytes, offsetHint + chunk.length, stat.size);
    } else {
      if (sess.receivedBytes + chunk.length > sess.expectedBytes + 1024) {
        throw new Error('Chunk exceeds expected file size');
      }
      if (chunk.length > 0) {
        fs.appendFileSync(sess.tempPath, chunk);
      }
      sess.receivedBytes += chunk.length;
    }

    sess.lastChunkAt = Date.now();
    return {
      receivedBytes: sess.receivedBytes,
      expectedBytes: sess.expectedBytes,
    };
  }

  public async completeUpload(uploadId: string, ownerToken?: string): Promise<PublicSharedFile> {
    const sess = this.uploads.get(uploadId);
    if (!sess) {
      throw new Error('Upload session not found');
    }

    const result = await this.finalizeTempFileToVault({
      tempPath: sess.tempPath,
      fileName: sess.fileName,
      mimeType: sess.mimeType,
      category: sess.category,
      expectedBytes: sess.expectedBytes,
      description: sess.description,
      ownerTokenHash: sess.ownerTokenHash,
      pinHash: sess.pinHash,
      expiresInHours: sess.expiresInHours,
      ownerToken,
    });

    this.uploads.delete(uploadId);
    return result;
  }

  public async storeDirectFile(params: {
    fileName: string;
    mimeType?: string;
    buffer: Buffer;
    description?: string;
    ownerToken?: string;
    pin?: string;
    expiresInHours?: unknown;
    isAdmin?: boolean;
    preferredId?: string;
    preferredShareCode?: string;
  }): Promise<PublicSharedFile> {
    await this.ensureHydratedFromFirestore();
    ensureStorageDirs();
    this.pruneExpired();

    const sizeBytes = params.buffer.length;
    if (sizeBytes > MAX_SINGLE_FILE_BYTES) {
      throw new Error(
        `File exceeds maximum allowed size of ${Math.round(MAX_SINGLE_FILE_BYTES / (1024 * 1024))} MB`
      );
    }
    if (this.getTotalUsedBytes() + sizeBytes > MAX_TOTAL_VAULT_BYTES) {
      throw new Error('Shared vault quota exceeded. Please delete older files first.');
    }

    const fileName = sanitizeFilename(params.fileName);
    const mimeType = inferMimeType(fileName, params.mimeType);
    const category = inferCategory(fileName, mimeType);
    const tempPath = path.join(TMP_DIR, `direct-${crypto.randomBytes(12).toString('hex')}.part`);
    fs.writeFileSync(tempPath, params.buffer);

    const description = String(params.description || '').trim().slice(0, 240);
    const ownerTokenHash = hashToken(params.ownerToken || crypto.randomUUID());
    const pinTrimmed = String(params.pin || '').trim();
    const pinHash = pinTrimmed ? hashToken(`pin:${pinTrimmed}`) : null;
    const expiresInHours = this.resolveExpiresInHours(params.expiresInHours, params.isAdmin);

    try {
      return await this.finalizeTempFileToVault({
        tempPath,
        fileName,
        mimeType,
        category,
        expectedBytes: sizeBytes,
        description,
        ownerTokenHash,
        pinHash,
        expiresInHours,
        ownerToken: params.ownerToken,
        preferredId: params.preferredId,
        preferredShareCode: params.preferredShareCode,
      });
    } catch (err) {
      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch {
        // ignore
      }
      throw err;
    }
  }

  public cancelUpload(uploadId: string) {
    const sess = this.uploads.get(uploadId);
    if (!sess) return;
    try {
      if (fs.existsSync(sess.tempPath)) fs.unlinkSync(sess.tempPath);
    } catch {
      // ignore
    }
    this.uploads.delete(uploadId);
  }

  public verifyPin(fileId: string, pin: string): string | null {
    const rec = this.findById(fileId);
    if (!rec) return null;
    if (!rec.pinHash) return this.issueUnlockToken(fileId);
    const candidateHash = hashToken(`pin:${String(pin || '').trim()}`);
    if (candidateHash !== rec.pinHash) return null;
    return this.issueUnlockToken(fileId);
  }

  private issueUnlockToken(fileId: string): string {
    const exp = Date.now() + 30 * 60 * 1000;
    const sig = crypto
      .createHmac('sha256', this.unlockSecret)
      .update(`${fileId}|${exp}`)
      .digest('hex')
      .slice(0, 24);
    return `${exp}.${sig}`;
  }

  public isUnlockTokenValid(fileId: string, token?: string): boolean {
    if (!token) return false;
    const parts = token.split('.');
    if (parts.length !== 2) return false;
    const exp = Number(parts[0]);
    if (!Number.isFinite(exp) || exp < Date.now()) return false;
    const expectedSig = crypto
      .createHmac('sha256', this.unlockSecret)
      .update(`${fileId}|${exp}`)
      .digest('hex')
      .slice(0, 24);
    return parts[1] === expectedSig;
  }

  public incrementDownload(id: string) {
    const rec = this.records.find((r) => r.id === id);
    if (rec) {
      rec.downloadCount += 1;
      this.saveIndex();
      void incrementDownloadInFirestore(id);
    }
  }

  public async deleteFile(
    id: string,
    ownerToken?: string,
    isAdmin = false
  ): Promise<{ ok: boolean; error?: string }> {
    await this.ensureHydratedFromFirestore();
    let idx = this.records.findIndex((r) => r.id === id);
    if (idx < 0) {
      await this.ensureHydratedFromFirestore(true);
      idx = this.records.findIndex((r) => r.id === id);
    }
    if (idx < 0) return { ok: false, error: 'File not found' };
    const rec = this.records[idx];
    const ownerHash = ownerToken ? hashToken(ownerToken) : '';
    if (!isAdmin && (!ownerHash || ownerHash !== rec.ownerTokenHash)) {
      return { ok: false, error: 'Only the file owner or an admin can delete this shared file' };
    }
    this.records.splice(idx, 1);
    try {
      const p = this.getBlobPath(id);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch {
      // ignore
    }
    this.saveIndex();
    await deleteSharedFileFromFirestore(id);
    return { ok: true };
  }

  public async deleteAllFiles(
    isAdmin = false
  ): Promise<{ ok: boolean; deletedCount: number; error?: string }> {
    if (!isAdmin) {
      return { ok: false, deletedCount: 0, error: 'Admin privileges required to delete all files' };
    }
    await this.ensureHydratedFromFirestore();
    const toDelete = [...this.records];
    const deletedCount = toDelete.length;
    for (const rec of toDelete) {
      try {
        const p = this.getBlobPath(rec.id);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // ignore
      }
    }
    this.records = [];
    this.saveIndex();
    await Promise.allSettled(toDelete.map((rec) => deleteSharedFileFromFirestore(rec.id)));
    return { ok: true, deletedCount };
  }

  public getFileDiskPath(id: string): string {
    return this.getBlobPath(id);
  }
}

export const fileShareService = new FileShareService();

function sendRangeFile(
  req: express.Request,
  res: express.Response,
  filePath: string,
  rec: SharedFileRecord,
  disposition: 'attachment' | 'inline'
) {
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'File blob missing on server' });
  }
  const stat = fs.statSync(filePath);
  const total = stat.size;
  const encodedName = encodeURIComponent(rec.name).replace(/['()]/g, escape).replace(/\*/g, '%2A');
  const asciiFallback = rec.name.replace(/[^a-zA-Z0-9._-]/g, '_');

  res.setHeader('Content-Type', rec.mimeType || 'application/octet-stream');
  res.setHeader(
    'Content-Disposition',
    `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodedName}`
  );
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const rangeHeader = req.headers.range;
  if (rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader)) {
    const [startStr, endStr] = rangeHeader.replace(/^bytes=/i, '').split('-');
    let start = startStr ? parseInt(startStr, 10) : 0;
    let end = endStr ? parseInt(endStr, 10) : total - 1;
    if (!startStr && endStr) {
      const suffixLen = parseInt(endStr, 10);
      start = Math.max(0, total - suffixLen);
      end = total - 1;
    }
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
      res.status(416).setHeader('Content-Range', `bytes */${total}`);
      return res.end();
    }
    end = Math.min(end, total - 1);
    const chunkLen = end - start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    res.setHeader('Content-Length', String(chunkLen));
    const stream = fs.createReadStream(filePath, { start, end });
    stream.pipe(res);
    return;
  }

  res.setHeader('Content-Length', String(total));
  if (total === 0) {
    return res.end();
  }
  const stream = fs.createReadStream(filePath);
  stream.pipe(res);
}

const rawChunkParser = express.raw({ type: '*/*', limit: '32mb' });

function extractChunkBuffer(req: express.Request): Buffer {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (req.body instanceof Uint8Array) return Buffer.from(req.body);
  if (typeof req.body === 'string') return Buffer.from(req.body, 'utf8');
  return Buffer.alloc(0);
}

function hasAdminHeader(req: express.Request): boolean {
  return req.headers['x-share-admin'] === 'true' || req.headers['x-novaos-admin'] === 'true';
}

function evaluateShareAccess(req: express.Request, bodyClientId?: unknown) {
  const cookieHeader = String(req.headers.cookie || '');
  const getCookie = (name: string): string => {
    const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
    if (!match) return '';
    try {
      return decodeURIComponent(match[1]).trim();
    } catch {
      return match[1].trim();
    }
  };
  const headerCid = String(req.headers['x-novaos-client-id'] || '').trim();
  const bodyCid = typeof bodyClientId === 'string' ? bodyClientId.trim() : '';
  const cookieCid = getCookie('novaos_cid');
  const clientIds = Array.from(new Set([headerCid, bodyCid, cookieCid].filter(Boolean)));
  const username = getCookie('novaos_username_v1') || null;
  return moderationService.evaluateAccess({
    clientIds,
    username,
    ipAddress: extractClientIp(req),
  });
}

export function registerFileShareRoutes(app: express.Express) {
  // Get current Vault retention policy (default 504h / 3 weeks)
  app.get('/api/share/retention', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    await fileShareService.ensureHydratedFromFirestore();
    return res.json(fileShareService.getRetentionPolicy());
  });

  // Admin: update global Vault retention policy (0 = permanent, or 1..87600 hours)
  const handleUpdateRetention: express.RequestHandler = async (req, res) => {
    if (!hasAdminHeader(req)) {
      return res.status(403).json({ error: 'Administrator privileges required to change retention policy' });
    }
    try {
      const result = await fileShareService.updateRetentionPolicy({
        retentionHours: req.body?.retentionHours,
        applyToExisting: Boolean(req.body?.applyToExisting),
        updatedBy: typeof req.body?.updatedBy === 'string' ? req.body.updatedBy : 'Admin',
      });
      return res.json({ ok: true, ...result });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Failed to update retention policy' });
    }
  };

  app.post('/api/share/retention', handleUpdateRetention);
  app.put('/api/admin/share/retention', handleUpdateRetention);

  // Admin: update single file retention period
  app.patch('/api/share/files/:id/retention', async (req, res) => {
    if (!hasAdminHeader(req)) {
      return res.status(403).json({ error: 'Administrator privileges required to modify file retention' });
    }
    try {
      const updated = await fileShareService.updateFileRetention(
        req.params.id,
        Number(req.body?.retentionHours)
      );
      if (!updated) {
        return res.status(404).json({ error: 'Shared file not found' });
      }
      return res.json({ ok: true, file: updated });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Failed to update file retention' });
    }
  });

  // List shared files (never expose creator names)
  app.get('/api/share/list', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ownerToken = String(req.headers['x-share-owner'] || req.query.owner || '');
    const data = await fileShareService.listFilesAsync({
      q: String(req.query.q || ''),
      category: String(req.query.category || 'all'),
      code: String(req.query.code || ''),
      ownerToken,
    });
    return res.json(data);
  });

  // Lookup by short Share Code (NV-XXXX)
  app.get('/api/share/code/:code', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const rec = await fileShareService.findByCodeAsync(req.params.code);
    if (!rec) {
      return res.status(404).json({ error: 'Share code not found or expired' });
    }
    const ownerToken = String(req.headers['x-share-owner'] || '');
    return res.json({ file: fileShareService.toPublic(rec, ownerToken) });
  });

  // Fast single-request direct upload (for files up to 24 MB)
  app.post('/api/share/upload/direct', rawChunkParser, async (req, res) => {
    try {
      const isAdmin = hasAdminHeader(req);
      const access = evaluateShareAccess(req);
      if (access.hardBlocked && (!isAdmin || access.explicitHardBlocked)) {
        return res.status(403).json({ error: access.hardBlocked.reason });
      }
      if (access.softBlocked && (!isAdmin || access.explicitSoftBlocked)) {
        return res.status(403).json({ error: `Uploads disabled during Soft Block: ${access.softBlocked.reason}` });
      }
      if (
        access.partialBlocked &&
        (!isAdmin || access.explicitPartialBlocked) &&
        (access.blockedApps.includes('fileshare') ||
          access.blockedCapabilities.includes('file_uploads'))
      ) {
        return res.status(403).json({ error: `Uploads restricted: ${access.partialBlocked.reason}` });
      }
      const ownerToken = String(req.headers['x-share-owner'] || '');
      const rawName = decodeURIComponent(String(req.headers['x-file-name'] || 'upload.bin'));
      const mimeType = String(req.headers['x-file-mime'] || req.headers['content-type'] || 'application/octet-stream');
      const description = decodeURIComponent(String(req.headers['x-file-description'] || ''));
      const pin = decodeURIComponent(String(req.headers['x-file-pin'] || ''));
      const expiresHours = String(req.headers['x-file-expires'] || '');
      const preferredId = String(req.headers['x-file-id'] || '').trim() || undefined;
      const preferredShareCode = String(req.headers['x-file-share-code'] || '').trim() || undefined;
      const buffer = extractChunkBuffer(req);

      const file = await fileShareService.storeDirectFile({
        fileName: rawName,
        mimeType,
        buffer,
        description,
        ownerToken,
        pin,
        expiresInHours: expiresHours,
        isAdmin,
        preferredId,
        preferredShareCode,
      });
      return res.json({ file });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Direct upload failed' });
    }
  });

  // Start chunked upload (creator name is never stored or accepted)
  app.post('/api/share/upload/init', async (req, res) => {
    try {
      const isAdmin = hasAdminHeader(req);
      const access = evaluateShareAccess(req, req.body?.clientId);
      if (access.hardBlocked && (!isAdmin || access.explicitHardBlocked)) {
        return res.status(403).json({ error: access.hardBlocked.reason });
      }
      if (access.softBlocked && (!isAdmin || access.explicitSoftBlocked)) {
        return res.status(403).json({ error: `Uploads disabled during Soft Block: ${access.softBlocked.reason}` });
      }
      if (
        access.partialBlocked &&
        (!isAdmin || access.explicitPartialBlocked) &&
        (access.blockedApps.includes('fileshare') ||
          access.blockedCapabilities.includes('file_uploads'))
      ) {
        return res.status(403).json({ error: `Uploads restricted: ${access.partialBlocked.reason}` });
      }
      await fileShareService.ensureHydratedFromFirestore();
      const ownerToken = String(req.headers['x-share-owner'] || req.body?.ownerToken || '');
      const rawSize = req.body?.fileSize ?? req.body?.sizeBytes;
      const result = fileShareService.initUpload({
        fileName: req.body?.fileName,
        fileSize: rawSize,
        mimeType: req.body?.mimeType,
        description: req.body?.description,
        expiresInHours: req.body?.expiresInHours ?? null,
        isAdmin,
        pin: req.body?.pin,
        ownerToken,
      });
      return res.json(result);
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Failed to initialize upload' });
    }
  });

  // Receive raw binary chunk via PUT or POST
  const handleChunkUpload: express.RequestHandler = (req, res) => {
    try {
      const chunk = extractChunkBuffer(req);
      const rawOffset = req.headers['x-chunk-offset'] ?? req.query.offset;
      const offsetHint =
        rawOffset !== undefined && rawOffset !== '' && !Number.isNaN(Number(rawOffset))
          ? Number(rawOffset)
          : undefined;
      const progress = fileShareService.appendChunk(req.params.uploadId, chunk, offsetHint);
      return res.json(progress);
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Failed to upload chunk' });
    }
  };

  app.put('/api/share/upload/:uploadId/chunk', rawChunkParser, handleChunkUpload);
  app.post('/api/share/upload/:uploadId/chunk', rawChunkParser, handleChunkUpload);

  // Finalize upload & index
  app.post('/api/share/upload/:uploadId/complete', async (req, res) => {
    try {
      const ownerToken = String(req.headers['x-share-owner'] || req.body?.ownerToken || '');
      const file = await fileShareService.completeUpload(req.params.uploadId, ownerToken);
      return res.json({ file });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Failed to finalize upload' });
    }
  });

  // Cancel incomplete upload
  app.delete('/api/share/upload/:uploadId', (req, res) => {
    fileShareService.cancelUpload(req.params.uploadId);
    return res.json({ ok: true });
  });

  // Verify PIN for protected shares
  app.post('/api/share/files/:id/verify-pin', async (req, res) => {
    await fileShareService.ensureHydratedFromFirestore();
    const token = fileShareService.verifyPin(req.params.id, String(req.body?.pin || ''));
    if (!token) {
      return res.status(403).json({ error: 'Incorrect PIN or file not found' });
    }
    return res.json({ token });
  });

  // Download file (supports Range requests + download counter + Firestore rehydration)
  app.get('/api/share/files/:id/download', async (req, res) => {
    const isAdmin = req.headers['x-share-admin'] === 'true' || req.query.admin === 'true' || hasAdminHeader(req);
    const access = evaluateShareAccess(req);
    if (
      (access.hardBlocked && (!isAdmin || access.explicitHardBlocked)) ||
      (access.softBlocked && (!isAdmin || access.explicitSoftBlocked)) ||
      (access.partialBlocked &&
        (!isAdmin || access.explicitPartialBlocked) &&
        (access.blockedApps.includes('fileshare') ||
          access.blockedCapabilities.includes('file_downloads')))
    ) {
      return res.status(403).json({ error: 'File downloads are restricted for this account.' });
    }
    const rec = await fileShareService.findByIdAsync(req.params.id);
    if (!rec) {
      return res.status(404).json({ error: 'Shared file not found or expired' });
    }
    if (rec.pinHash && !isAdmin) {
      const token = String(req.query.token || '');
      const ownerToken = String(req.headers['x-share-owner'] || req.query.owner || '');
      const isOwner = ownerToken && hashToken(ownerToken) === rec.ownerTokenHash;
      if (!isOwner && !fileShareService.isUnlockTokenValid(rec.id, token)) {
        return res.status(403).json({ error: 'PIN required to download this file' });
      }
    }
    const ready = await fileShareService.ensureBlobOnDisk(rec.id);
    if (!ready) {
      return res.status(404).json({ error: 'File blob unavailable' });
    }
    if (!req.headers.range || req.headers.range.startsWith('bytes=0-')) {
      fileShareService.incrementDownload(rec.id);
    }
    return sendRangeFile(req, res, fileShareService.getFileDiskPath(rec.id), rec, 'attachment');
  });

  // Direct short-code download link (/api/share/d/NV-XXXX)
  app.get('/api/share/d/:code', async (req, res) => {
    const isAdmin = hasAdminHeader(req);
    const access = evaluateShareAccess(req);
    if (
      (access.hardBlocked && (!isAdmin || access.explicitHardBlocked)) ||
      (access.softBlocked && (!isAdmin || access.explicitSoftBlocked)) ||
      (access.partialBlocked &&
        (!isAdmin || access.explicitPartialBlocked) &&
        (access.blockedApps.includes('fileshare') ||
          access.blockedCapabilities.includes('file_downloads')))
    ) {
      return res.status(403).send('File downloads are restricted for this account.');
    }
    const rec = await fileShareService.findByCodeAsync(req.params.code);
    if (!rec) {
      return res.status(404).send('Share code not found or expired.');
    }
    if (rec.pinHash) {
      const token = String(req.query.token || '');
      if (!fileShareService.isUnlockTokenValid(rec.id, token)) {
        return res
          .status(403)
          .send('This file is PIN protected. Open Nova Share inside NovaOS to enter the PIN.');
      }
    }
    const ready = await fileShareService.ensureBlobOnDisk(rec.id);
    if (!ready) {
      return res.status(404).send('Shared file contents unavailable.');
    }
    if (!req.headers.range || req.headers.range.startsWith('bytes=0-')) {
      fileShareService.incrementDownload(rec.id);
    }
    return sendRangeFile(req, res, fileShareService.getFileDiskPath(rec.id), rec, 'attachment');
  });

  // Inline preview (images, PDFs, audio, video, text)
  app.get('/api/share/files/:id/preview', async (req, res) => {
    const isAdmin = req.headers['x-share-admin'] === 'true' || req.query.admin === 'true' || hasAdminHeader(req);
    const access = evaluateShareAccess(req);
    if (
      (access.hardBlocked && (!isAdmin || access.explicitHardBlocked)) ||
      (access.softBlocked && (!isAdmin || access.explicitSoftBlocked)) ||
      (access.partialBlocked &&
        (!isAdmin || access.explicitPartialBlocked) &&
        (access.blockedApps.includes('fileshare') ||
          access.blockedCapabilities.includes('file_downloads')))
    ) {
      return res.status(403).json({ error: 'File previews are restricted for this account.' });
    }
    const rec = await fileShareService.findByIdAsync(req.params.id);
    if (!rec) {
      return res.status(404).json({ error: 'Shared file not found or expired' });
    }
    if (rec.pinHash && !isAdmin) {
      const token = String(req.query.token || '');
      const ownerToken = String(req.headers['x-share-owner'] || req.query.owner || '');
      const isOwner = ownerToken && hashToken(ownerToken) === rec.ownerTokenHash;
      if (!isOwner && !fileShareService.isUnlockTokenValid(rec.id, token)) {
        return res.status(403).json({ error: 'PIN required to preview this file' });
      }
    }
    const ready = await fileShareService.ensureBlobOnDisk(rec.id);
    if (!ready) {
      return res.status(404).json({ error: 'File blob unavailable' });
    }
    return sendRangeFile(req, res, fileShareService.getFileDiskPath(rec.id), rec, 'inline');
  });

  // Admin: Delete all shared files from vault
  app.delete('/api/share/files', async (req, res) => {
    const isAdmin = hasAdminHeader(req);
    const result = await fileShareService.deleteAllFiles(isAdmin);
    if (!result.ok) {
      return res.status(403).json({ error: result.error });
    }
    return res.json({ ok: true, deletedCount: result.deletedCount });
  });

  // Delete shared file (owner token or admin)
  app.delete('/api/share/files/:id', async (req, res) => {
    const ownerToken = String(req.headers['x-share-owner'] || '');
    const isAdmin = hasAdminHeader(req);
    const result = await fileShareService.deleteFile(req.params.id, ownerToken, isAdmin);
    if (!result.ok) {
      return res.status(403).json({ error: result.error });
    }
    return res.json({ ok: true });
  });
}
