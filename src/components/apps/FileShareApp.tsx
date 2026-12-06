import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  ArrowUpDown,
  Check,
  Cloud,
  CloudUpload,
  Copy,
  Crown,
  Download,
  Eye,
  FileArchive,
  FileAudio,
  FileImage,
  FileText,
  Film,
  HardDrive,
  KeyRound,
  LayoutGrid,
  LayoutList,
  Link2,
  Lock,
  LogIn,
  LogOut,
  Music,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { cookieService } from '../../services/cookieService';
import { sound } from '../../services/sound';
import {
  deleteAllFilesFromFirestore,
  deleteFileFromFirestore,
  findFileByCodeFromFirestore,
  incrementFirestoreDownload,
  loadFileBytesFromFirestore,
  onFirebaseAuthChange,
  sha256TextBrowser,
  signInWithGoogleForVault,
  signOutFirebaseVault,
  subscribePermanentVaultFiles,
  writeFilePermanentlyToFirestore,
  type PermanentSharedFile,
} from '../../services/firebaseService';

export type ShareCategory = 'archive' | 'document' | 'image' | 'media' | 'other';
type SortMode = 'newest' | 'largest' | 'downloads' | 'name';
type ViewMode = 'list' | 'grid';

export interface ZipEntrySummary {
  name: string;
  compressedSize: number;
  uncompressedSize: number;
  isDir: boolean;
}

export interface SharedFileItem {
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
  // Firebase permanent persistence fields
  inFirestore?: boolean;
  inServer?: boolean;
  ownerUid?: string;
  pinHash?: string;
  chunkCount?: number;
}

interface UploadTask {
  localId: string;
  uploadId?: string;
  fileRef: File;
  fileName: string;
  totalBytes: number;
  uploadedBytes: number;
  speedBps: number;
  status: 'queued' | 'uploading' | 'finalizing' | 'syncing-firebase' | 'error';
  error?: string;
  controller: AbortController;
}

interface FileShareAppProps {
  onOpenMusicTrack?: (track: { id: string; title: string; artist: string; url: string; sizeLabel: string }) => void;
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
}

const OWNER_TOKEN_KEY = 'novaos_share_owner_token_v1';
const DIRECT_UPLOAD_THRESHOLD_BYTES = 4 * 1024 * 1024;
const MAX_CONCURRENT_UPLOADS = 2;

function getOrCreateOwnerToken(): string {
  const existing = cookieService.getCookie(OWNER_TOKEN_KEY);
  if (existing && existing.length >= 16) return existing;
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  cookieService.setCookie(OWNER_TOKEN_KEY, token, 365);
  return token;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes < 1024 * 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  return `${(bytes / (1024 * 1024 * 1024 * 1024)).toFixed(2)} TB`;
}

function formatRelativeTime(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function formatExpiryLabel(expiresAt: number | null): string {
  if (!expiresAt) return 'Permanent';
  const remaining = expiresAt - Date.now();
  if (remaining <= 0) return 'Expiring soon';
  const hrs = Math.ceil(remaining / 3600000);
  if (hrs < 24) return `${hrs}h left`;
  const days = Math.ceil(hrs / 24);
  return `${days}d left`;
}

function formatRetentionHoursLabel(hours: number): string {
  if (!hours || hours <= 0) return 'Permanent (Never)';
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'}`;
  if (hours % 168 === 0) {
    const weeks = hours / 168;
    return `${weeks} week${weeks === 1 ? '' : 's'}`;
  }
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'}`;
}

function getExtensionBadge(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx < 0 || idx === name.length - 1) return 'FILE';
  return name.slice(idx + 1).toUpperCase().slice(0, 5);
}

function inferCategoryClient(name: string, mime: string): ShareCategory {
  const lower = name.toLowerCase();
  if (/\.(zip|rar|7z|tar|gz|tgz|bz2|xz)$/.test(lower) || /zip|tar|gzip|compressed|archive/i.test(mime)) {
    return 'archive';
  }
  if (/\.(jpg|jpeg|png|webp|gif|svg|bmp|avif|heic|ico)$/.test(lower) || mime.startsWith('image/')) {
    return 'image';
  }
  if (/\.(pdf|doc|docx|xls|xlsx|ppt|pptx|txt|md|csv|rtf)$/.test(lower) || mime === 'application/pdf' || mime.startsWith('text/')) {
    return 'document';
  }
  if (/\.(mp3|wav|ogg|m4a|flac|aac|opus|mp4|webm|mov|mkv)$/.test(lower) || mime.startsWith('audio/') || mime.startsWith('video/')) {
    return 'media';
  }
  return 'other';
}

function isPreviewableText(file: SharedFileItem): boolean {
  const lower = file.name.toLowerCase();
  return (
    file.mimeType.startsWith('text/') ||
    file.mimeType.includes('json') ||
    file.mimeType.includes('xml') ||
    file.mimeType.includes('javascript') ||
    /\.(txt|md|csv|json|xml|log|js|ts|tsx|jsx|css|html|py|sh|yml|yaml)$/i.test(lower)
  );
}

function isImageFile(file: SharedFileItem): boolean {
  return (
    file.mimeType.startsWith('image/') ||
    /\.(jpg|jpeg|png|webp|gif|svg|bmp|avif|ico)$/i.test(file.name)
  );
}

function isPdfFile(file: SharedFileItem): boolean {
  return file.mimeType === 'application/pdf' || /\.pdf$/i.test(file.name);
}

function isZipFile(file: SharedFileItem): boolean {
  return (
    file.mimeType === 'application/zip' ||
    file.mimeType === 'application/x-zip-compressed' ||
    /\.zip$/i.test(file.name)
  );
}

function isAudioFile(file: SharedFileItem): boolean {
  return (
    file.mimeType.startsWith('audio/') ||
    /\.(mp3|wav|ogg|m4a|flac|aac|opus)$/i.test(file.name)
  );
}

function isVideoFile(file: SharedFileItem): boolean {
  return (
    file.mimeType.startsWith('video/') ||
    /\.(mp4|webm|mov|mkv)$/i.test(file.name)
  );
}

async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const text = await res.text();
    if (!text) return `${fallback} (HTTP ${res.status})`;
    try {
      const json = JSON.parse(text);
      if (json?.error) return String(json.error);
    } catch {
      // plain text
    }
    if (res.status === 413) return 'Transfer chunk exceeded server limit';
    return `${fallback} (HTTP ${res.status})`;
  } catch {
    return fallback;
  }
}

export const FileShareApp: React.FC<FileShareAppProps> = ({ onOpenMusicTrack, onNotify }) => {
  const [ownerToken] = useState<string>(() => getOrCreateOwnerToken());
  const [ownerTokenHash, setOwnerTokenHash] = useState<string>('');
  const [isAdmin, setIsAdmin] = useState<boolean>(() => {
    try {
      return localStorage.getItem('novaos_messages_admin') === 'true';
    } catch {
      return false;
    }
  });
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [syncingVault, setSyncingVault] = useState(false);
  const [firestoreReady, setFirestoreReady] = useState(false);

  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [serverFiles, setServerFiles] = useState<SharedFileItem[]>([]);
  const [firestoreFiles, setFirestoreFiles] = useState<PermanentSharedFile[]>([]);
  const [totalBytes, setTotalBytes] = useState(0);
  const [maxBytes, setMaxBytes] = useState(2 * 1024 * 1024 * 1024 * 1024);
  const [maxFileBytes, setMaxFileBytes] = useState(500 * 1024 * 1024);
  const [vaultRetentionHours, setVaultRetentionHours] = useState<number>(504); // 3 weeks default
  const [loading, setLoading] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [hydratedBlobUrls, setHydratedBlobUrls] = useState<Record<string, string>>({});

  const [category, setCategory] = useState<'all' | ShareCategory>('all');
  const [sortBy, setSortBy] = useState<SortMode>('newest');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [search, setSearch] = useState('');
  const [codeLookup, setCodeLookup] = useState('');

  // Anonymous upload options
  const [description, setDescription] = useState('');
  const [expiresInHours, setExpiresInHours] = useState<string>('policy');
  const [uploadPin, setUploadPin] = useState('');
  const [showUploadOptions, setShowUploadOptions] = useState(false);

  const [uploads, setUploads] = useState<UploadTask[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedSha, setCopiedSha] = useState(false);
  const [copiedPreviewText, setCopiedPreviewText] = useState(false);

  // PIN unlock & preview state
  const [unlockTokens, setUnlockTokens] = useState<Record<string, string>>({});
  const [pinModal, setPinModal] = useState<{
    file: SharedFileItem;
    action: 'preview' | 'download';
  } | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');

  const [previewFile, setPreviewFile] = useState<SharedFileItem | null>(null);
  const [previewUrlOverride, setPreviewUrlOverride] = useState<string | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [previewTextLoading, setPreviewTextLoading] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeWorkersRef = useRef<number>(0);
  const pendingQueueRef = useRef<Array<{ localId: string; file: File; controller: AbortController }>>([]);
  const hydratingRef = useRef<Set<string>>(new Set());
  const autoSyncedIdsRef = useRef<Set<string>>(new Set());

  const fetchList = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/share/list', {
        cache: 'no-store',
        headers: { 'x-share-owner': ownerToken },
      });
      if (!res.ok) {
        setStatusError(await parseErrorMessage(res, 'Could not load Nova Share vault'));
        return;
      }
      const data = await res.json();
      setServerFiles(Array.isArray(data.files) ? data.files : []);
      if (typeof data.maxBytes === 'number') setMaxBytes(data.maxBytes);
      if (typeof data.maxFileBytes === 'number') setMaxFileBytes(data.maxFileBytes);
      if (typeof data.retentionHours === 'number') setVaultRetentionHours(data.retentionHours);
      setStatusError(null);
    } catch {
      setStatusError('Network error while connecting to Nova Share vault');
    } finally {
      setLoading(false);
    }
  }, [ownerToken]);

  useEffect(() => {
    fetchList();
  }, [fetchList]);

  useEffect(() => {
    let active = true;
    sha256TextBrowser(ownerToken)
      .then((hash) => {
        if (active) setOwnerTokenHash(hash);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [ownerToken]);

  // Listen to optional Firebase Auth state while keeping Global Vault subscription active for all users
  useEffect(() => {
    const unsubAuth = onFirebaseAuthChange((user) => {
      setFirebaseUser(user);
    });
    return () => unsubAuth();
  }, []);

  useEffect(() => {
    const unsubSnap = subscribePermanentVaultFiles(
      (docs) => {
        setFirestoreFiles(docs);
        setFirestoreReady(true);
      },
      (err) => {
        setStatusError(`Firebase sync error: ${err.message}`);
      }
    );
    return () => unsubSnap();
  }, []);

  // Merge local server cache files + permanent Firestore files without duplicate IDs
  const files = useMemo<SharedFileItem[]>(() => {
    const byId = new Map<string, SharedFileItem>();
    const serverIds = new Set(serverFiles.map((f) => f.id));

    for (const s of serverFiles) {
      byId.set(s.id, { ...s, inServer: true, inFirestore: false });
    }

    for (const ff of firestoreFiles) {
      const existing = byId.get(ff.id);
      const isTokenOwner = Boolean(
        ownerTokenHash && ff.ownerTokenHash && ff.ownerTokenHash === ownerTokenHash
      );
      const isUserOwner = Boolean(
        isTokenOwner || (firebaseUser?.uid && ff.ownerUid === firebaseUser.uid)
      );
      if (existing) {
        byId.set(ff.id, {
          ...existing,
          inFirestore: true,
          inServer: serverIds.has(ff.id),
          ownerUid: ff.ownerUid,
          pinHash: ff.pinHash,
          chunkCount: ff.chunkCount,
          downloadCount: Math.max(existing.downloadCount, ff.downloadCount),
          isOwner: existing.isOwner || isUserOwner,
        });
      } else {
        byId.set(ff.id, {
          id: ff.id,
          shareCode: ff.shareCode,
          name: ff.name,
          mimeType: ff.mimeType,
          category: ff.category,
          sizeBytes: ff.sizeBytes,
          sha256: ff.sha256,
          description: ff.description,
          hasPin: ff.hasPin,
          pinHash: ff.pinHash,
          isOwner: isUserOwner,
          ownerUid: ff.ownerUid,
          createdAt: ff.createdAtMs,
          expiresAt: ff.expiresAtMs > 0 ? ff.expiresAtMs : null,
          downloadCount: ff.downloadCount,
          zipEntries: ff.zipEntries,
          zipTotalEntries: ff.zipTotalEntries || undefined,
          zipUncompressedBytes: ff.zipUncompressedBytes || undefined,
          chunkCount: ff.chunkCount,
          inFirestore: true,
          inServer: false,
        });
      }
    }

    return Array.from(byId.values());
  }, [firebaseUser?.uid, firestoreFiles, ownerTokenHash, serverFiles]);

  useEffect(() => {
    const used = files.reduce((sum, f) => sum + (f.sizeBytes || 0), 0);
    setTotalBytes(used);
  }, [files]);

  // Sync admin state listeners
  useEffect(() => {
    const syncAdmin = () => {
      try {
        setIsAdmin(localStorage.getItem('novaos_messages_admin') === 'true');
      } catch {
        // ignore
      }
    };
    const onAdminEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ enabled?: boolean }>).detail;
      if (detail && typeof detail.enabled === 'boolean') {
        setIsAdmin(detail.enabled);
      } else {
        syncAdmin();
      }
    };
    const onRetentionUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ retentionHours?: number }>).detail;
      if (detail && typeof detail.retentionHours === 'number') {
        setVaultRetentionHours(detail.retentionHours);
      }
      fetchList();
    };
    window.addEventListener('novaos:admin-granted', syncAdmin);
    window.addEventListener('app:admin-mode', onAdminEvent);
    window.addEventListener('storage', syncAdmin);
    window.addEventListener('novaos:share-retention-updated', onRetentionUpdated);
    return () => {
      window.removeEventListener('novaos:admin-granted', syncAdmin);
      window.removeEventListener('app:admin-mode', onAdminEvent);
      window.removeEventListener('storage', syncAdmin);
      window.removeEventListener('novaos:share-retention-updated', onRetentionUpdated);
    };
  }, [fetchList]);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      Object.values(hydratedBlobUrls).forEach((u) => {
        try {
          URL.revokeObjectURL(u);
        } catch {}
      });
    };
  }, [hydratedBlobUrls]);

  // Helper: fetch bytes for a file from server OR Firestore, and warm local cache if restored from Firestore
  const ensureFileBytes = useCallback(
    async (file: SharedFileItem, tokenOverride?: string): Promise<{ bytes: Uint8Array; blobUrl: string }> => {
      const token = tokenOverride || unlockTokens[file.id];
      const params = new URLSearchParams();
      if (token) params.set('token', token);
      if (file.isOwner) params.set('owner', ownerToken);
      if (isAdmin) params.set('admin', 'true');
      const qs = params.toString();

      if (file.inServer) {
        try {
          const res = await fetch(
            `/api/share/files/${encodeURIComponent(file.id)}/preview${qs ? `?${qs}` : ''}`
          );
          if (res.ok) {
            const arr = new Uint8Array(await res.arrayBuffer());
            const blobUrl = URL.createObjectURL(new Blob([arr], { type: file.mimeType }));
            return { bytes: arr, blobUrl };
          }
        } catch {
          // fallback to Firestore below
        }
      }

      if (file.inFirestore) {
        const bytes = await loadFileBytesFromFirestore(file.id);
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const blobUrl = URL.createObjectURL(new Blob([copy], { type: file.mimeType }));
        setHydratedBlobUrls((prev) => ({ ...prev, [file.id]: blobUrl }));

        // Warm Express cache silently for Range/video/direct links if <= 24 MB
        if (bytes.byteLength <= 24 * 1024 * 1024 && !hydratingRef.current.has(file.id)) {
          hydratingRef.current.add(file.id);
          fetch('/api/share/upload/direct', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/octet-stream',
              'x-share-owner': ownerToken,
              'x-novaos-client-id': cookieService.getClientId() || '',
              'x-file-id': file.id,
              'x-file-share-code': file.shareCode,
              'x-file-name': encodeURIComponent(file.name),
              'x-file-mime': file.mimeType || 'application/octet-stream',
              'x-file-description': encodeURIComponent(file.description || ''),
              'x-file-expires': '',
            },
            body: copy.buffer,
          })
            .then(() => fetchList())
            .catch(() => {})
            .finally(() => hydratingRef.current.delete(file.id));
        }

        return { bytes, blobUrl };
      }

      throw new Error('File contents unavailable');
    },
    [fetchList, isAdmin, ownerToken, unlockTokens]
  );

  // Sync any local-only server files globally into Cloud Firestore for everyone
  const handleSyncLocalToFirebase = useCallback(async () => {
    const unsynced = files.filter((f) => f.inServer && !f.inFirestore);
    if (unsynced.length === 0) {
      onNotify?.('All vault files are already synced globally in Cloud Firestore', 'success');
      return;
    }

    setSyncingVault(true);
    let syncedCount = 0;
    try {
      const computedOwnerHash = ownerTokenHash || (await sha256TextBrowser(ownerToken));
      const anonClientId = cookieService.getOrCreateClientId();
      for (const f of unsynced) {
        const { bytes } = await ensureFileBytes(f);
        await writeFilePermanentlyToFirestore({
          id: f.id,
          shareCode: f.shareCode,
          name: f.name,
          mimeType: f.mimeType,
          category: f.category,
          bytes,
          sha256: f.sha256,
          description: f.description,
          ownerTokenHash: computedOwnerHash,
          anonClientId,
          expiresAtMs: f.expiresAt || 0,
          zipTotalEntries: f.zipTotalEntries || 0,
          zipUncompressedBytes: f.zipUncompressedBytes || 0,
          zipEntries: f.zipEntries || [],
        });
        syncedCount += 1;
      }
      sound.playNotification();
      onNotify?.(`Globally synced ${syncedCount} file(s) to Cloud Vault`, 'success');
    } catch (err: any) {
      const msg = err?.message || 'Firebase sync failed';
      setStatusError(msg);
      onNotify?.(msg, 'info');
    } finally {
      setSyncingVault(false);
    }
  }, [ensureFileBytes, files, onNotify, ownerToken, ownerTokenHash]);

  useEffect(() => {
    if (!firestoreReady || syncingVault) return;
    const pending = files.filter(
      (f) => f.inServer && !f.inFirestore && !autoSyncedIdsRef.current.has(f.id)
    );
    if (pending.length === 0) return;
    pending.forEach((f) => autoSyncedIdsRef.current.add(f.id));
    handleSyncLocalToFirebase();
  }, [files, firestoreReady, handleSyncLocalToFirebase, syncingVault]);

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    setStatusError(null);
    sound.playClick();
    try {
      await signInWithGoogleForVault();
      onNotify?.('Connected to Firebase Cloud Persistence', 'success');
    } catch (err: any) {
      const msg = err?.message || 'Google sign-in cancelled';
      setStatusError(msg);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleSignOut = async () => {
    setAuthBusy(true);
    sound.playClick();
    try {
      await signOutFirebaseVault();
      onNotify?.('Disconnected Firebase Cloud Sync', 'info');
    } finally {
      setAuthBusy(false);
    }
  };

  const runUploadTask = useCallback(
    async (localId: string, file: File, controller: AbortController) => {
      let activeUploadId: string | undefined;
      const startTime = performance.now();
      const expiresParam =
        !isAdmin || expiresInHours === 'policy'
          ? ''
          : expiresInHours === 'never'
            ? '0'
            : expiresInHours;
      const descValue = description.trim();
      const pinValue = uploadPin.trim();

      setUploads((prev) =>
        prev.map((u) => (u.localId === localId ? { ...u, status: 'uploading', error: undefined } : u))
      );

      try {
        let uploadedFile: SharedFileItem | undefined;
        const rawBytes = new Uint8Array(await file.arrayBuffer());

        // 1. Store on server cache & Cloud Firestore bridge (enforces active retention policy)
        if (file.size <= DIRECT_UPLOAD_THRESHOLD_BYTES) {
          const directRes = await fetch('/api/share/upload/direct', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/octet-stream',
              'x-share-owner': ownerToken,
              'x-share-admin': isAdmin ? 'true' : 'false',
              'x-novaos-client-id': cookieService.getClientId() || '',
              'x-file-name': encodeURIComponent(file.name),
              'x-file-mime': file.type || 'application/octet-stream',
              'x-file-description': encodeURIComponent(descValue),
              'x-file-pin': encodeURIComponent(pinValue),
              'x-file-expires': expiresParam,
            },
            body: rawBytes,
            signal: controller.signal,
          });
          if (!directRes.ok) {
            throw new Error(await parseErrorMessage(directRes, 'Direct upload failed'));
          }
          const directData = await directRes.json();
          uploadedFile = directData.file;
          setUploads((prev) =>
            prev.map((u) =>
              u.localId === localId
                ? {
                    ...u,
                    uploadedBytes: file.size,
                    speedBps: file.size / Math.max(0.05, (performance.now() - startTime) / 1000),
                    status: 'syncing-firebase',
                  }
                : u
            )
          );
        } else {
          const initRes = await fetch('/api/share/upload/init', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-share-owner': ownerToken,
              'x-share-admin': isAdmin ? 'true' : 'false',
              'x-novaos-client-id': cookieService.getClientId() || '',
            },
            body: JSON.stringify({
              fileName: file.name,
              fileSize: file.size,
              mimeType: file.type || 'application/octet-stream',
              description: descValue,
              expiresInHours:
                !isAdmin || expiresInHours === 'policy'
                  ? null
                  : expiresInHours === 'never'
                    ? 0
                    : Number(expiresInHours),
              pin: pinValue || undefined,
              ownerToken,
            }),
            signal: controller.signal,
          });

          if (!initRes.ok) {
            throw new Error(await parseErrorMessage(initRes, 'Failed to initialize upload'));
          }
          const initData = await initRes.json();
          activeUploadId = initData.uploadId;
          const chunkSize: number = initData.chunkSize || 1536 * 1024;
          setUploads((prev) =>
            prev.map((u) => (u.localId === localId ? { ...u, uploadId: activeUploadId } : u))
          );

          let offset = 0;
          while (offset < file.size) {
            if (controller.signal.aborted) {
              throw new Error('Upload cancelled');
            }
            const end = Math.min(file.size, offset + chunkSize);
            const slice = file.slice(offset, end);
            const chunkBuf = await slice.arrayBuffer();

            let chunkSuccess = false;
            let lastErr = 'Chunk upload failed';
            for (let attempt = 0; attempt < 3; attempt++) {
              if (controller.signal.aborted) throw new Error('Upload cancelled');
              try {
                const chunkRes = await fetch(
                  `/api/share/upload/${encodeURIComponent(activeUploadId!)}/chunk`,
                  {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/octet-stream',
                      'x-chunk-offset': String(offset),
                    },
                    body: chunkBuf,
                    signal: controller.signal,
                  }
                );
                if (chunkRes.ok) {
                  chunkSuccess = true;
                  break;
                }
                lastErr = await parseErrorMessage(chunkRes, 'Chunk upload failed');
              } catch (netErr: any) {
                if (controller.signal.aborted) throw netErr;
                lastErr = netErr?.message || 'Network interruption';
              }
              await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
            }

            if (!chunkSuccess) {
              throw new Error(lastErr);
            }

            offset = end;
            const elapsedSec = Math.max(0.05, (performance.now() - startTime) / 1000);
            const speedBps = offset / elapsedSec;
            setUploads((prev) =>
              prev.map((u) =>
                u.localId === localId
                  ? {
                      ...u,
                      uploadedBytes: offset,
                      speedBps,
                      status: offset >= file.size ? 'syncing-firebase' : 'uploading',
                    }
                  : u
              )
            );
          }

          const completeRes = await fetch(
            `/api/share/upload/${encodeURIComponent(activeUploadId!)}/complete`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-share-owner': ownerToken,
              },
              body: JSON.stringify({ ownerToken }),
              signal: controller.signal,
            }
          );

          if (!completeRes.ok) {
            throw new Error(await parseErrorMessage(completeRes, 'Failed to store file'));
          }
          const completeData = await completeRes.json();
          uploadedFile = completeData.file;
        }

        // 2. Global Firestore Cloud Vault Write Action (open to every Nova Share user)
        if (uploadedFile) {
          setUploads((prev) =>
            prev.map((u) => (u.localId === localId ? { ...u, status: 'syncing-firebase' } : u))
          );
          const computedOwnerHash = ownerTokenHash || (await sha256TextBrowser(ownerToken));
          const anonClientId = cookieService.getOrCreateClientId();
          await writeFilePermanentlyToFirestore({
            id: uploadedFile.id,
            shareCode: uploadedFile.shareCode,
            name: uploadedFile.name,
            mimeType: uploadedFile.mimeType,
            category: uploadedFile.category || inferCategoryClient(file.name, file.type),
            bytes: rawBytes,
            sha256: uploadedFile.sha256,
            description: uploadedFile.description,
            ownerTokenHash: computedOwnerHash,
            anonClientId,
            pin: pinValue || undefined,
            expiresAtMs: uploadedFile.expiresAt === null ? 0 : uploadedFile.expiresAt,
            zipTotalEntries: uploadedFile.zipTotalEntries || 0,
            zipUncompressedBytes: uploadedFile.zipUncompressedBytes || 0,
            zipEntries: uploadedFile.zipEntries || [],
          });
        }

        setUploads((prev) => prev.filter((u) => u.localId !== localId));
        setDescription('');
        setStatusError(null);
        await fetchList();
        sound.playNotification();
        onNotify?.(
          `Stored "${file.name}" (${uploadedFile?.shareCode || 'Ready'} · ${formatExpiryLabel(
            uploadedFile?.expiresAt ?? null
          )})`,
          'success'
        );
      } catch (err: any) {
        if (activeUploadId) {
          fetch(`/api/share/upload/${encodeURIComponent(activeUploadId)}`, {
            method: 'DELETE',
          }).catch(() => {});
        }
        if (controller.signal.aborted) {
          setUploads((prev) => prev.filter((u) => u.localId !== localId));
          return;
        }
        let message = err?.message || 'Upload failed';
        try {
          const parsed = JSON.parse(message);
          if (parsed?.error) message = parsed.error;
        } catch {}
        setStatusError(`Failed to store "${file.name}": ${message}`);
        onNotify?.(`Failed to store "${file.name}": ${message}`, 'info');
        setUploads((prev) =>
          prev.map((u) =>
            u.localId === localId ? { ...u, status: 'error', error: message } : u
          )
        );
      }
    },
    [description, expiresInHours, fetchList, isAdmin, onNotify, ownerToken, ownerTokenHash, uploadPin]
  );

  const pumpUploadQueue = useCallback(() => {
    while (activeWorkersRef.current < MAX_CONCURRENT_UPLOADS && pendingQueueRef.current.length > 0) {
      const next = pendingQueueRef.current.shift();
      if (!next) break;
      activeWorkersRef.current += 1;
      runUploadTask(next.localId, next.file, next.controller).finally(() => {
        activeWorkersRef.current = Math.max(0, activeWorkersRef.current - 1);
        pumpUploadQueue();
      });
    }
  }, [runUploadTask]);

  const enqueueFile = useCallback(
    (file: File) => {
      if (file.size > maxFileBytes) {
        const msg = `"${file.name}" exceeds the ${Math.round(maxFileBytes / (1024 * 1024))} MB per-file limit`;
        setStatusError(msg);
        onNotify?.(msg, 'info');
        return;
      }

      const localId = `up-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const controller = new AbortController();

      setUploads((prev) => [
        {
          localId,
          fileRef: file,
          fileName: file.name,
          totalBytes: file.size,
          uploadedBytes: 0,
          speedBps: 0,
          status: 'queued',
          controller,
        },
        ...prev,
      ]);

      pendingQueueRef.current.push({ localId, file, controller });
      pumpUploadQueue();
    },
    [maxFileBytes, onNotify, pumpUploadQueue]
  );

  const handleSelectedFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    Array.from(fileList).forEach((file) => {
      enqueueFile(file);
    });
  };

  const retryUploadTask = (task: UploadTask) => {
    const controller = new AbortController();
    setUploads((prev) =>
      prev.map((u) =>
        u.localId === task.localId
          ? {
              ...u,
              uploadId: undefined,
              uploadedBytes: 0,
              speedBps: 0,
              status: 'queued',
              error: undefined,
              controller,
            }
          : u
      )
    );
    pendingQueueRef.current.push({ localId: task.localId, file: task.fileRef, controller });
    pumpUploadQueue();
  };

  const cancelUploadTask = (task: UploadTask) => {
    pendingQueueRef.current = pendingQueueRef.current.filter((item) => item.localId !== task.localId);
    task.controller.abort();
    if (task.uploadId) {
      fetch(`/api/share/upload/${encodeURIComponent(task.uploadId)}`, {
        method: 'DELETE',
      }).catch(() => {});
    }
    setUploads((prev) => prev.filter((u) => u.localId !== task.localId));
  };

  const buildFileUrl = (file: SharedFileItem, mode: 'download' | 'preview', tokenOverride?: string) => {
    if (!file.inServer && hydratedBlobUrls[file.id]) {
      return hydratedBlobUrls[file.id];
    }
    const token = tokenOverride || unlockTokens[file.id];
    const params = new URLSearchParams();
    if (token) params.set('token', token);
    if (file.isOwner) params.set('owner', ownerToken);
    if (isAdmin) params.set('admin', 'true');
    const qs = params.toString();
    return `/api/share/files/${encodeURIComponent(file.id)}/${mode}${qs ? `?${qs}` : ''}`;
  };

  const triggerDownload = async (file: SharedFileItem, tokenOverride?: string) => {
    if (file.hasPin && !file.isOwner && !isAdmin && !tokenOverride && !unlockTokens[file.id]) {
      setPinInput('');
      setPinError('');
      setPinModal({ file, action: 'download' });
      return;
    }
    sound.playClick();

    if (file.inServer) {
      const url = buildFileUrl(file, 'download', tokenOverride);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      if (file.inFirestore) {
        incrementFirestoreDownload(file.id).catch(() => {});
      }
      setTimeout(() => fetchList(), 700);
      onNotify?.(`Downloading ${file.name} (${formatBytes(file.sizeBytes)})`, 'info');
      return;
    }

    // Rehydrate directly from permanent Firestore chunks
    try {
      onNotify?.(`Loading ${file.name} from Firebase...`, 'info');
      const { blobUrl } = await ensureFileBytes(file, tokenOverride);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      incrementFirestoreDownload(file.id).catch(() => {});
    } catch (err: any) {
      setStatusError(err?.message || 'Failed to load file from Firebase');
    }
  };

  const openPreview = async (file: SharedFileItem, tokenOverride?: string) => {
    if (file.hasPin && !file.isOwner && !isAdmin && !tokenOverride && !unlockTokens[file.id]) {
      setPinInput('');
      setPinError('');
      setPinModal({ file, action: 'preview' });
      return;
    }
    sound.playClick();
    setPreviewText(null);
    setPreviewUrlOverride(null);
    setCopiedSha(false);
    setCopiedPreviewText(false);
    setPreviewFile(file);

    try {
      if (!file.inServer && file.inFirestore) {
        const { bytes, blobUrl } = await ensureFileBytes(file, tokenOverride);
        setPreviewUrlOverride(blobUrl);
        if (isPreviewableText(file) && file.sizeBytes <= 512 * 1024) {
          setPreviewText(new TextDecoder().decode(bytes));
        }
        return;
      }

      if (isPreviewableText(file) && file.sizeBytes <= 512 * 1024) {
        setPreviewTextLoading(true);
        const res = await fetch(buildFileUrl(file, 'preview', tokenOverride));
        if (res.ok) {
          const text = await res.text();
          setPreviewText(text);
        }
      }
    } catch {
      setPreviewText(null);
    } finally {
      setPreviewTextLoading(false);
    }
  };

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinModal) return;
    try {
      if (pinModal.file.inServer) {
        const res = await fetch(`/api/share/files/${encodeURIComponent(pinModal.file.id)}/verify-pin`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin: pinInput }),
        });
        const data = await res.json();
        if (!res.ok || !data.token) {
          setPinError(data.error || 'Incorrect PIN');
          return;
        }
        const nextToken = String(data.token);
        setUnlockTokens((prev) => ({ ...prev, [pinModal.file.id]: nextToken }));
        const target = pinModal;
        setPinModal(null);
        if (target.action === 'download') {
          triggerDownload(target.file, nextToken);
        } else {
          openPreview(target.file, nextToken);
        }
        return;
      }

      // Firestore-only file PIN verification via SHA-256 comparison
      const candidateHash = await sha256TextBrowser(`pin:${pinInput.trim()}`);
      if (pinModal.file.pinHash && candidateHash !== pinModal.file.pinHash) {
        setPinError('Incorrect PIN');
        return;
      }
      const nextToken = `fs-${Date.now()}`;
      setUnlockTokens((prev) => ({ ...prev, [pinModal.file.id]: nextToken }));
      const target = pinModal;
      setPinModal(null);
      if (target.action === 'download') {
        triggerDownload(target.file, nextToken);
      } else {
        openPreview(target.file, nextToken);
      }
    } catch {
      setPinError('Failed to verify PIN');
    }
  };

  const handleLookupCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = codeLookup.trim().toUpperCase();
    if (!clean) return;
    const localMatch = files.find((f) => f.shareCode.toUpperCase() === clean);
    if (localMatch) {
      openPreview(localMatch);
      return;
    }
    try {
      const res = await fetch(`/api/share/code/${encodeURIComponent(clean)}`, {
        cache: 'no-store',
        headers: { 'x-share-owner': ownerToken },
      });
      const data = await res.json();
      if (res.ok && data.file) {
        openPreview(data.file);
        return;
      }
      const fsMatch = await findFileByCodeFromFirestore(clean).catch(() => null);
      if (fsMatch) {
        const isTokenOwner = Boolean(
          ownerTokenHash && fsMatch.ownerTokenHash && fsMatch.ownerTokenHash === ownerTokenHash
        );
        openPreview({
          id: fsMatch.id,
          shareCode: fsMatch.shareCode,
          name: fsMatch.name,
          mimeType: fsMatch.mimeType,
          category: fsMatch.category,
          sizeBytes: fsMatch.sizeBytes,
          sha256: fsMatch.sha256,
          description: fsMatch.description,
          hasPin: fsMatch.hasPin,
          pinHash: fsMatch.pinHash,
          isOwner: Boolean(
            isTokenOwner || (firebaseUser?.uid && fsMatch.ownerUid === firebaseUser.uid)
          ),
          ownerUid: fsMatch.ownerUid,
          createdAt: fsMatch.createdAtMs,
          expiresAt: fsMatch.expiresAtMs > 0 ? fsMatch.expiresAtMs : null,
          downloadCount: fsMatch.downloadCount,
          zipEntries: fsMatch.zipEntries,
          zipTotalEntries: fsMatch.zipTotalEntries || undefined,
          zipUncompressedBytes: fsMatch.zipUncompressedBytes || undefined,
          chunkCount: fsMatch.chunkCount,
          inFirestore: true,
          inServer: false,
        });
        return;
      }
      onNotify?.(data.error || `No file found for code ${clean}`, 'info');
    } catch {
      onNotify?.('Failed to lookup share code', 'info');
    }
  };

  const handleCopyShareLink = async (file: SharedFileItem) => {
    const url = `${window.location.origin}/api/share/d/${encodeURIComponent(file.shareCode)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(file.id);
      setTimeout(() => setCopiedId((cur) => (cur === file.id ? null : cur)), 1800);
      onNotify?.(`Copied download link (${file.shareCode})`, 'success');
    } catch {
      onNotify?.(`Share code: ${file.shareCode}`, 'info');
    }
  };

  const handleCopyShareCode = async (file: SharedFileItem) => {
    try {
      await navigator.clipboard.writeText(file.shareCode);
      setCopiedId(`code-${file.id}`);
      setTimeout(() => setCopiedId((cur) => (cur === `code-${file.id}` ? null : cur)), 1600);
      onNotify?.(`Copied code ${file.shareCode}`, 'success');
    } catch {
      onNotify?.(`Share code: ${file.shareCode}`, 'info');
    }
  };

  const handleDelete = async (file: SharedFileItem) => {
    sound.playClick();
    try {
      let deletedDirectlyInFirestore = false;
      if (file.inFirestore && firebaseUser?.emailVerified) {
        try {
          await deleteFileFromFirestore(file.id, file.chunkCount);
          deletedDirectlyInFirestore = true;
        } catch {
          // Non-Firebase-UID owners (e.g. token-authenticated unsigned uploaders) fall through to server deletion
        }
      }
      if (file.inServer || !deletedDirectlyInFirestore) {
        const res = await fetch(`/api/share/files/${encodeURIComponent(file.id)}`, {
          method: 'DELETE',
          headers: {
            'x-share-owner': ownerToken,
            ...(isAdmin ? { 'x-share-admin': 'true' } : {}),
          },
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          if (!deletedDirectlyInFirestore) {
            onNotify?.(err.error || 'Failed to delete shared file', 'info');
            return;
          }
        }
      }
      setServerFiles((prev) => prev.filter((f) => f.id !== file.id));
      if (previewFile?.id === file.id) setPreviewFile(null);
      await fetchList();
      onNotify?.(`Deleted "${file.name}"`, 'info');
    } catch (err: any) {
      let msg = err?.message || 'Failed to delete shared file';
      try {
        const parsed = JSON.parse(msg);
        if (parsed?.error) msg = parsed.error;
      } catch {}
      onNotify?.(msg, 'info');
    }
  };

  const handleDeleteAll = async () => {
    if (!isAdmin) return;
    sound.playClick();
    try {
      if (firebaseUser?.emailVerified && firestoreFiles.length > 0) {
        await deleteAllFilesFromFirestore(firestoreFiles);
      }
      const res = await fetch('/api/share/files', {
        method: 'DELETE',
        headers: {
          'x-share-owner': ownerToken,
          'x-share-admin': 'true',
        },
      });
      const data = await res.json().catch(() => ({}));
      setConfirmDeleteAll(false);
      if (res.ok) {
        setServerFiles([]);
        setPreviewFile(null);
        await fetchList();
        onNotify?.(
          `Admin purged ${typeof data.deletedCount === 'number' ? data.deletedCount : 'all'} shared file(s)`,
          'info'
        );
      } else {
        onNotify?.(data.error || 'Failed to delete all files', 'info');
      }
    } catch (err: any) {
      setConfirmDeleteAll(false);
      onNotify?.(err?.message || 'Failed to delete all files', 'info');
    }
  };

  const handlePlayInMusic = async (file: SharedFileItem) => {
    let url = buildFileUrl(file, 'preview');
    if (!file.inServer && file.inFirestore) {
      try {
        const { blobUrl } = await ensureFileBytes(file);
        url = blobUrl;
      } catch {
        // fallback
      }
    }
    const fullUrl =
      url.startsWith('http') || url.startsWith('blob:') ? url : `${window.location.origin}${url}`;
    if (onOpenMusicTrack) {
      onOpenMusicTrack({
        id: `shared-${file.id}`,
        title: file.name.replace(/\.[^.]+$/, ''),
        artist: 'Nova Share Vault',
        url: fullUrl,
        sizeLabel: formatBytes(file.sizeBytes),
      });
    } else {
      window.dispatchEvent(
        new CustomEvent('novaos:music-play-track', {
          detail: {
            id: `shared-${file.id}`,
            title: file.name.replace(/\.[^.]+$/, ''),
            artist: 'Nova Share Vault',
            url: fullUrl,
            sizeLabel: formatBytes(file.sizeBytes),
          },
        })
      );
    }
  };

  const getCategoryIcon = (file: SharedFileItem, sizeClass = 'w-4 h-4') => {
    if (file.category === 'archive' || isZipFile(file)) {
      return <FileArchive className={`${sizeClass} text-amber-400`} />;
    }
    if (file.category === 'image' || isImageFile(file)) {
      return <FileImage className={`${sizeClass} text-pink-400`} />;
    }
    if (isAudioFile(file)) {
      return <FileAudio className={`${sizeClass} text-emerald-400`} />;
    }
    if (isVideoFile(file)) {
      return <Film className={`${sizeClass} text-violet-400`} />;
    }
    if (file.category === 'document' || isPdfFile(file)) {
      return <FileText className={`${sizeClass} text-sky-400`} />;
    }
    return <FileText className={`${sizeClass} text-slate-400`} />;
  };

  const categoryCounts = useMemo(() => {
    const counts: Record<'all' | ShareCategory, number> = {
      all: files.length,
      archive: 0,
      document: 0,
      image: 0,
      media: 0,
      other: 0,
    };
    const bytes: Record<ShareCategory, number> = {
      archive: 0,
      document: 0,
      image: 0,
      media: 0,
      other: 0,
    };
    for (const f of files) {
      const cat = f.category in counts ? f.category : 'other';
      counts[cat] += 1;
      bytes[cat] += f.sizeBytes || 0;
    }
    return { counts, bytes };
  }, [files]);

  const unsyncedLocalCount = useMemo(
    () => files.filter((f) => f.inServer && !f.inFirestore).length,
    [files]
  );

  const filteredFiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matched = files.filter((f) => {
      if (category !== 'all' && f.category !== category) return false;
      if (q) {
        const hay = `${f.name} ${f.shareCode} ${f.description} ${f.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...matched].sort((a, b) => {
      if (sortBy === 'largest') return b.sizeBytes - a.sizeBytes;
      if (sortBy === 'downloads') return b.downloadCount - a.downloadCount || b.createdAt - a.createdAt;
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      return b.createdAt - a.createdAt;
    });
  }, [category, files, search, sortBy]);

  const canRenderThumb = (file: SharedFileItem) =>
    isImageFile(file) &&
    (!file.hasPin || file.isOwner || isAdmin || Boolean(unlockTokens[file.id])) &&
    (Boolean(file.inServer) || Boolean(hydratedBlobUrls[file.id]));

  const usedPct = Math.min(100, Math.round((totalBytes / Math.max(1, maxBytes)) * 100));

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
        handleSelectedFiles(e.dataTransfer.files);
      }}
      onPaste={(e) => {
        if (e.clipboardData?.files?.length) {
          handleSelectedFiles(e.clipboardData.files);
        }
      }}
      className="flex flex-col h-full w-full bg-slate-950 text-slate-100 select-none overflow-hidden relative"
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          handleSelectedFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {isDragOver && (
        <div className="absolute inset-0 z-40 bg-slate-950/90 backdrop-blur-sm border-2 border-dashed border-sky-400 m-2 rounded-xl flex flex-col items-center justify-center gap-2 pointer-events-none">
          <CloudUpload className="w-10 h-10 text-sky-400" />
          <p className="text-sm font-bold text-white">Drop files to store permanently in Nova Share</p>
          <p className="text-xs text-slate-400">
            ZIP, PDF, JPEG, PNG, Audio &amp; Video up to {Math.round(maxFileBytes / (1024 * 1024))} MB · Anonymous
          </p>
        </div>
      )}

      {/* Top Header */}
      <div className="px-3 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-400 flex items-center justify-center shrink-0">
            <Share2 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-xs font-bold text-white leading-tight truncate">Nova Share Vault</h1>
              <span className="hidden sm:inline-flex items-center gap-1 text-[10px] text-emerald-400 font-medium">
                <ShieldCheck className="w-3 h-3" />
                <span>Open Global Vault · Anonymous</span>
              </span>
            </div>
            <p className="text-[10px] text-slate-400 leading-tight truncate">
              2 TB Global Vault · Anyone can share · Retention: {formatRetentionHoursLabel(vaultRetentionHours)} (no sign-in required)
            </p>
          </div>
        </div>

        {/* Share Code Lookup + Admin Purge + Refresh */}
        <div className="flex items-center gap-1.5 shrink-0">
          {isAdmin && (
            <span
              className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[9px] font-bold"
              title="Super Admin: can delete any or all shared files"
            >
              <Crown className="w-2.5 h-2.5 text-amber-400" />
              <span>ADMIN</span>
            </span>
          )}

          {isAdmin && files.length > 0 && (
            confirmDeleteAll ? (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleDeleteAll}
                  className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-[10px] font-bold text-white transition-colors"
                >
                  Confirm Delete All
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteAll(false)}
                  className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300 transition-colors"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteAll(true)}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-950/60 hover:bg-rose-600 border border-rose-500/40 text-rose-300 hover:text-white text-[10px] font-semibold transition-colors"
                title="Admin: Delete all files in vault"
              >
                <Trash2 className="w-3 h-3" />
                <span className="hidden md:inline">Delete All</span>
              </button>
            )
          )}

          <form onSubmit={handleLookupCode} className="flex items-center gap-1">
            <input
              type="text"
              value={codeLookup}
              onChange={(e) => setCodeLookup(e.target.value)}
              placeholder="Code NV-XXXX"
              className="w-24 sm:w-28 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-[10px] font-mono uppercase text-slate-200 outline-none focus:border-sky-500"
            />
            <button
              type="submit"
              className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] font-medium text-slate-200"
            >
              Open
            </button>
          </form>

          <button
            type="button"
            onClick={() => fetchList()}
            className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-400 hover:text-white"
            title="Refresh Shared Vault"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Global Cloud Firestore Sync & Retention Banner */}
      <div className="px-3 py-1.5 bg-slate-900/60 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[10px] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Cloud className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="text-emerald-300 font-semibold">
            Global Vault Active ({formatRetentionHoursLabel(vaultRetentionHours)})
          </span>
          <span className="text-slate-500 hidden sm:inline">·</span>
          <span className="text-slate-400 truncate hidden sm:inline">
            {firestoreFiles.length} file{firestoreFiles.length === 1 ? '' : 's'} live worldwide · Anyone can upload &amp; share
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {unsyncedLocalCount > 0 && (
            <button
              type="button"
              disabled={syncingVault}
              onClick={handleSyncLocalToFirebase}
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold transition-colors"
            >
              <CloudUpload className="w-3 h-3" />
              <span>
                {syncingVault
                  ? 'Syncing globally...'
                  : `Sync ${unsyncedLocalCount} File${unsyncedLocalCount === 1 ? '' : 's'} Globally`}
              </span>
            </button>
          )}
          {firebaseUser && firebaseUser.emailVerified ? (
            <button
              type="button"
              disabled={authBusy}
              onClick={handleGoogleSignOut}
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
            >
              <LogOut className="w-3 h-3" />
              <span>Sign Out Google</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={authBusy}
              onClick={handleGoogleSignIn}
              className="flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 disabled:opacity-50 text-sky-300 font-semibold transition-colors shrink-0"
            >
              <LogIn className="w-3 h-3" />
              <span>{authBusy ? 'Connecting...' : 'Google Sync (Optional)'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Content Split */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Upload Sidebar */}
        <div className="w-52 sm:w-60 bg-slate-900/70 border-r border-slate-800 p-2.5 flex flex-col gap-2.5 shrink-0 overflow-y-auto">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full p-3 rounded-xl border border-dashed border-slate-700 hover:border-sky-500 bg-slate-950/80 hover:bg-sky-950/20 transition-all flex flex-col items-center justify-center text-center gap-1.5 group cursor-pointer"
          >
            <div className="w-9 h-9 rounded-full bg-sky-500/15 text-sky-400 flex items-center justify-center group-hover:scale-105 transition-transform">
              <Upload className="w-4 h-4" />
            </div>
            <span className="text-xs font-semibold text-white">Store &amp; Share Files</span>
            <span className="text-[10px] text-slate-400 leading-tight">
              Drop, click, or Ctrl+V paste · Up to {Math.round(maxFileBytes / (1024 * 1024))} MB
            </span>
          </button>

          {/* Share Options (Anonymous — no creator name field) */}
          <div className="bg-slate-950/75 border border-slate-800 rounded-xl p-2 space-y-2">
            <button
              type="button"
              onClick={() => setShowUploadOptions((v) => !v)}
              className="w-full flex items-center justify-between text-[11px] font-medium text-slate-300"
            >
              <span className="flex items-center gap-1.5">
                <SlidersHorizontal className="w-3 h-3 text-sky-400" />
                Storage &amp; Lock Options
              </span>
              <span className="text-[10px] text-slate-500">{showUploadOptions ? 'Hide' : 'Edit'}</span>
            </button>

            {showUploadOptions && (
              <div className="space-y-2 pt-1.5 border-t border-slate-800/80 text-[10px]">
                <div>
                  <label className="text-slate-400 block mb-0.5">Note / Description</label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Optional file note..."
                    className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1 text-[11px] text-white outline-none focus:border-sky-500"
                  />
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label className="text-slate-400 block mb-0.5">
                      Retention {isAdmin ? '(Admin)' : '(Policy)'}
                    </label>
                    {isAdmin ? (
                      <select
                        value={expiresInHours}
                        onChange={(e) => setExpiresInHours(e.target.value)}
                        className="w-full bg-slate-900 border border-amber-500/40 rounded px-1.5 py-1 text-[10px] text-white outline-none"
                      >
                        <option value="policy">
                          Policy ({formatRetentionHoursLabel(vaultRetentionHours)})
                        </option>
                        <option value="24">24 Hours</option>
                        <option value="168">1 Week</option>
                        <option value="336">2 Weeks</option>
                        <option value="504">3 Weeks (Default)</option>
                        <option value="720">30 Days</option>
                        <option value="never">Permanent</option>
                      </select>
                    ) : (
                      <div
                        className="w-full bg-slate-900/70 border border-slate-800 rounded px-1.5 py-1 text-[10px] text-slate-300 truncate"
                        title="Set by NovaOS Administrators in Admin Dashboard"
                      >
                        {formatRetentionHoursLabel(vaultRetentionHours)}
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="text-slate-400 block mb-0.5">PIN (Opt.)</label>
                    <input
                      type="password"
                      value={uploadPin}
                      onChange={(e) => setUploadPin(e.target.value)}
                      placeholder="None"
                      className="w-full bg-slate-900 border border-slate-800 rounded px-1.5 py-1 text-[10px] text-white outline-none focus:border-sky-500"
                    />
                  </div>
                </div>
                <p className="text-[9px] text-slate-500 leading-snug">
                  Files are stored anonymously (no creator name) for{' '}
                  {formatRetentionHoursLabel(vaultRetentionHours)} unless changed by an Admin.
                </p>
              </div>
            )}
          </div>

          {/* Active & Failed Transfer Queue */}
          {uploads.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                <span>Transfers</span>
                <span className="font-mono tabular-nums">{uploads.length}</span>
              </div>
              {uploads.map((u) => {
                const pct =
                  u.totalBytes > 0
                    ? Math.min(100, Math.round((u.uploadedBytes / u.totalBytes) * 100))
                    : 100;
                return (
                  <div
                    key={u.localId}
                    className="p-2 rounded-lg bg-slate-950 border border-slate-800 text-[10px] space-y-1"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-medium text-white truncate">{u.fileName}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        {u.status === 'error' && (
                          <button
                            type="button"
                            onClick={() => retryUploadTask(u)}
                            className="text-sky-400 hover:text-sky-300"
                            title="Retry Upload"
                          >
                            <RotateCcw className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => cancelUploadTask(u)}
                          className="text-slate-500 hover:text-rose-400"
                          title="Dismiss / Cancel"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    {u.status === 'error' ? (
                      <div className="text-rose-400 text-[10px] leading-tight break-words">
                        {u.error}
                      </div>
                    ) : (
                      <>
                        <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full transition-[width] duration-150 ${
                              u.status === 'syncing-firebase' ? 'bg-emerald-500' : 'bg-sky-500'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[9px] font-mono tabular-nums text-slate-400">
                          <span>
                            {u.status === 'queued'
                              ? 'Queued'
                              : u.status === 'syncing-firebase'
                                ? 'Writing to Firebase...'
                                : u.status === 'finalizing'
                                  ? 'Storing...'
                                  : `${pct}% · ${formatBytes(u.uploadedBytes)}`}
                          </span>
                          <span>
                            {u.speedBps > 0 ? `${(u.speedBps / (1024 * 1024)).toFixed(1)} MB/s` : ''}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Storage Quota Meter & Category Breakdown */}
          <div className="mt-auto pt-2.5 border-t border-slate-800/80 space-y-2">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] text-slate-400">
                <span className="flex items-center gap-1 font-medium text-slate-300">
                  <HardDrive className="w-3 h-3 text-sky-400" />
                  Vault Storage
                </span>
                <span className="font-mono tabular-nums">{usedPct}%</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-sky-500 transition-[width] duration-300"
                  style={{ width: `${Math.max(totalBytes > 0 ? 1 : 0, usedPct)}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[9px] font-mono tabular-nums text-slate-500">
                <span>{formatBytes(totalBytes)}</span>
                <span>{formatBytes(maxBytes)} max</span>
              </div>
            </div>

            {files.length > 0 && (
              <div className="grid grid-cols-2 gap-1 text-[9px] text-slate-400 pt-1 border-t border-slate-800/60">
                <div className="flex justify-between font-mono tabular-nums">
                  <span className="text-amber-300">ZIP</span>
                  <span>{formatBytes(categoryCounts.bytes.archive)}</span>
                </div>
                <div className="flex justify-between font-mono tabular-nums">
                  <span className="text-sky-300">DOCS</span>
                  <span>{formatBytes(categoryCounts.bytes.document)}</span>
                </div>
                <div className="flex justify-between font-mono tabular-nums">
                  <span className="text-pink-300">IMG</span>
                  <span>{formatBytes(categoryCounts.bytes.image)}</span>
                </div>
                <div className="flex justify-between font-mono tabular-nums">
                  <span className="text-emerald-300">MEDIA</span>
                  <span>{formatBytes(categoryCounts.bytes.media)}</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Vault Browser */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden bg-slate-950">
          {/* Category Filter + Sort + Search + View Toggle */}
          <div className="px-3 py-2 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 shrink-0 bg-slate-900/40">
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'archive', label: 'ZIP / Archives' },
                  { id: 'document', label: 'PDF & Docs' },
                  { id: 'image', label: 'Images' },
                  { id: 'media', label: 'Audio / Video' },
                ] as Array<{ id: 'all' | ShareCategory; label: string }>
              ).map((cat) => {
                const count = categoryCounts.counts[cat.id];
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategory(cat.id)}
                    className={`px-2 py-1 rounded-md text-[10px] font-medium whitespace-nowrap transition-colors flex items-center gap-1 ${
                      category === cat.id
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    <span>{cat.label}</span>
                    <span
                      className={`font-mono tabular-nums text-[9px] ${
                        category === cat.id ? 'text-sky-100' : 'text-slate-500'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              <div className="relative">
                <Search className="w-3 h-3 text-slate-500 absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter name or code..."
                  className="w-36 sm:w-44 bg-slate-900 border border-slate-800 rounded-lg pl-6 pr-2 py-1 text-[10px] text-slate-200 outline-none focus:border-sky-500"
                />
              </div>

              <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-lg px-1.5 py-0.5">
                <ArrowUpDown className="w-3 h-3 text-slate-500" />
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortMode)}
                  className="bg-transparent text-[10px] text-slate-200 outline-none cursor-pointer"
                  aria-label="Sort files"
                >
                  <option value="newest" className="bg-slate-900">Newest</option>
                  <option value="largest" className="bg-slate-900">Largest</option>
                  <option value="downloads" className="bg-slate-900">Most Downloaded</option>
                  <option value="name" className="bg-slate-900">Name A–Z</option>
                </select>
              </div>

              <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  className={`p-1 rounded ${
                    viewMode === 'list' ? 'bg-slate-800 text-white' : 'text-slate-500 hover:text-slate-300'
                  }`}
                  title="List View"
                >
                  <LayoutList className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className={`p-1 rounded ${
                    viewMode === 'grid' ? 'bg-slate-800 text-white' : 'text-slate-500 hover:text-slate-300'
                  }`}
                  title="Grid View"
                >
                  <LayoutGrid className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>

          {/* Inline Error Alert */}
          {statusError && (
            <div className="mx-2.5 mt-2.5 px-3 py-2 rounded-lg bg-rose-950/60 border border-rose-500/40 text-rose-200 text-[11px] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <span className="truncate">{statusError}</span>
              </div>
              <button
                type="button"
                onClick={() => setStatusError(null)}
                className="text-rose-300 hover:text-white shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Shared Files Feed */}
          <div className="flex-1 overflow-y-auto p-2.5">
            {filteredFiles.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-center py-10 text-slate-500 gap-2.5">
                <CloudUpload className="w-10 h-10 opacity-35" />
                <div className="text-xs font-semibold text-slate-300">
                  {files.length === 0 ? 'Vault is ready for cloud files' : 'No matching files'}
                </div>
                <p className="text-[11px] max-w-xs text-slate-500 leading-relaxed">
                  {files.length === 0
                    ? `Drag & drop or click Store & Share Files to upload .zip archives, PDFs, JPEGs, PNGs, or media. Kept ${formatRetentionHoursLabel(vaultRetentionHours)} in Cloud Vault without creator names.`
                    : 'Clear your search or switch categories to view stored files.'}
                </p>
                {files.length === 0 && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-1 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white transition-colors"
                  >
                    Upload First File
                  </button>
                )}
              </div>
            ) : viewMode === 'grid' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {filteredFiles.map((file) => {
                  const badge = getExtensionBadge(file.name);
                  const thumb = canRenderThumb(file);
                  return (
                    <div
                      key={file.id}
                      className="rounded-xl bg-slate-900/80 hover:bg-slate-900 border border-slate-800 hover:border-slate-700 transition-all flex flex-col overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => openPreview(file)}
                        className="h-28 w-full bg-slate-950 border-b border-slate-800 flex items-center justify-center overflow-hidden relative group cursor-pointer"
                      >
                        {thumb ? (
                          <img
                            src={buildFileUrl(file, 'preview')}
                            alt={file.name}
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                          />
                        ) : (
                          <div className="flex flex-col items-center gap-1.5">
                            {getCategoryIcon(file, 'w-7 h-7')}
                            <span className="text-[10px] font-mono font-bold text-slate-400">
                              {badge}
                            </span>
                          </div>
                        )}
                        <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-slate-950/90 border border-slate-700 text-sky-300 font-mono text-[9px] font-bold">
                          {file.shareCode}
                        </span>
                        {file.hasPin && (
                          <span className="absolute top-2 left-2 p-1 rounded bg-slate-950/90 border border-slate-700 text-amber-400">
                            <Lock className="w-3 h-3" />
                          </span>
                        )}
                      </button>

                      <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="text-xs font-semibold text-white truncate">{file.name}</h4>
                          <div className="flex flex-wrap items-center gap-x-1.5 text-[10px] text-slate-400 font-mono tabular-nums mt-0.5">
                            <span className="text-slate-300">{formatBytes(file.sizeBytes)}</span>
                            <span>·</span>
                            <span>{file.downloadCount} dl</span>
                            {file.inFirestore && (
                              <>
                                <span>·</span>
                                <span className="text-emerald-400 font-sans font-medium">Firebase</span>
                              </>
                            )}
                          </div>
                          {file.description && (
                            <p className="text-[10px] text-slate-400 truncate mt-1">{file.description}</p>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-1 pt-1.5 border-t border-slate-800/80">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleCopyShareLink(file)}
                              className="p-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-sky-300"
                              title="Copy Share Link"
                            >
                              {copiedId === file.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Link2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                            {isAudioFile(file) && !file.hasPin && (
                              <button
                                type="button"
                                onClick={() => handlePlayInMusic(file)}
                                className="p-1.5 rounded-lg bg-pink-600/20 hover:bg-pink-600/35 border border-pink-500/40 text-pink-300"
                                title="Play in Nova Music"
                              >
                                <Music className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {(file.isOwner || isAdmin) && (
                              <button
                                type="button"
                                onClick={() => handleDelete(file)}
                                className="p-1.5 rounded-lg hover:bg-rose-950/60 text-slate-500 hover:text-rose-400"
                                title="Delete Shared File"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => triggerDownload(file)}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-semibold"
                          >
                            <Download className="w-3 h-3" />
                            <span>Save</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-2">
                {filteredFiles.map((file) => {
                  const badge = getExtensionBadge(file.name);
                  const thumb = canRenderThumb(file);
                  return (
                    <div
                      key={file.id}
                      className="p-2.5 rounded-xl bg-slate-900/75 hover:bg-slate-900 border border-slate-800/90 hover:border-slate-700 transition-all flex items-center justify-between gap-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => openPreview(file)}
                          className="w-10 h-10 rounded-lg bg-slate-950 border border-slate-800 flex flex-col items-center justify-center shrink-0 overflow-hidden hover:border-sky-500/60 transition-colors cursor-pointer"
                          title="Preview file"
                        >
                          {thumb ? (
                            <img
                              src={buildFileUrl(file, 'preview')}
                              alt={file.name}
                              loading="lazy"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <>
                              {getCategoryIcon(file)}
                              <span className="text-[8px] font-mono font-bold text-slate-400 mt-0.5 leading-none">
                                {badge}
                              </span>
                            </>
                          )}
                        </button>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <h4 className="text-xs font-semibold text-white truncate">{file.name}</h4>
                            {file.hasPin && (
                              <span title="PIN Protected">
                                <Lock className="w-3 h-3 text-amber-400 shrink-0" />
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => handleCopyShareCode(file)}
                              className="px-1.5 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 font-mono text-[9px] font-bold shrink-0 transition-colors"
                              title="Click to copy Share Code"
                            >
                              {copiedId === `code-${file.id}` ? 'COPIED' : file.shareCode}
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-400 mt-0.5">
                            <span className="font-mono tabular-nums text-slate-300">
                              {formatBytes(file.sizeBytes)}
                            </span>
                            <span>·</span>
                            <span>{formatRelativeTime(file.createdAt)}</span>
                            <span>·</span>
                            <span className={file.inFirestore ? 'text-emerald-400 font-medium' : ''}>
                              {formatExpiryLabel(file.expiresAt)}
                              {file.inFirestore ? ' · Firebase' : ''}
                            </span>
                            <span>·</span>
                            <span className="font-mono tabular-nums">{file.downloadCount} dl</span>
                            {typeof file.zipTotalEntries === 'number' && file.zipTotalEntries > 0 && (
                              <>
                                <span>·</span>
                                <span className="text-amber-300 font-mono tabular-nums">
                                  {file.zipTotalEntries} items in ZIP
                                </span>
                              </>
                            )}
                          </div>
                          {file.description && (
                            <p className="text-[10px] text-slate-400 italic truncate mt-0.5">
                              {file.description}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openPreview(file)}
                          className="p-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white transition-colors"
                          title="Preview / Inspect"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>

                        {isAudioFile(file) && !file.hasPin && (
                          <button
                            type="button"
                            onClick={() => handlePlayInMusic(file)}
                            className="p-1.5 rounded-lg bg-pink-600/20 hover:bg-pink-600/35 border border-pink-500/40 text-pink-300 transition-colors"
                            title="Play in Nova Music"
                          >
                            <Music className="w-3.5 h-3.5" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleCopyShareLink(file)}
                          className="p-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-sky-300 transition-colors"
                          title="Copy Share Link"
                        >
                          {copiedId === file.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Link2 className="w-3.5 h-3.5" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => triggerDownload(file)}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-semibold transition-colors"
                          title="Download File"
                        >
                          <Download className="w-3 h-3" />
                          <span className="hidden sm:inline">Download</span>
                        </button>

                        {(file.isOwner || isAdmin) && (
                          <button
                            type="button"
                            onClick={() => handleDelete(file)}
                            className={`p-1.5 rounded-lg hover:bg-rose-950/60 transition-colors ${
                              isAdmin && !file.isOwner
                                ? 'text-amber-400/80 hover:text-rose-400'
                                : 'text-slate-500 hover:text-rose-400'
                            }`}
                            title={isAdmin && !file.isOwner ? 'Admin Delete File' : 'Delete Shared File'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* PIN Prompt Modal */}
      {pinModal && (
        <div className="absolute inset-0 z-40 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handlePinSubmit}
            className="w-full max-w-xs bg-slate-900 border border-slate-700 rounded-xl p-4 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                <KeyRound className="w-4 h-4 text-amber-400" />
                <span>PIN Required</span>
              </div>
              <button
                type="button"
                onClick={() => setPinModal(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11px] text-slate-400 truncate">
              Enter PIN to unlock <strong>{pinModal.file.name}</strong>
            </p>
            <input
              type="password"
              value={pinInput}
              onChange={(e) => {
                setPinInput(e.target.value);
                setPinError('');
              }}
              placeholder="Enter PIN..."
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-sky-500"
            />
            {pinError && <p className="text-[11px] text-rose-400">{pinError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPinModal(null)}
                className="px-3 py-1 rounded-lg bg-slate-800 text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white"
              >
                Unlock
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rich File Preview & ZIP Inspector Modal */}
      {previewFile && (
        <div className="absolute inset-0 z-30 bg-black/80 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="w-full h-full max-w-2xl bg-slate-900 border border-slate-700 rounded-xl flex flex-col overflow-hidden shadow-2xl">
            <div className="px-3 py-2 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                {getCategoryIcon(previewFile)}
                <span className="text-xs font-bold text-white truncate">{previewFile.name}</span>
                <span className="text-[10px] font-mono tabular-nums text-slate-400 shrink-0">
                  {formatBytes(previewFile.sizeBytes)}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleCopyShareLink(previewFile)}
                  className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-mono text-slate-200"
                  title="Copy direct download URL"
                >
                  {copiedId === previewFile.id ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>{previewFile.shareCode}</span>
                </button>
                <button
                  type="button"
                  onClick={() => triggerDownload(previewFile)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-[10px] font-semibold text-white"
                >
                  <Download className="w-3 h-3" />
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewFile(null)}
                  className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-auto p-3 flex flex-col gap-2">
              {isImageFile(previewFile) ? (
                <div className="flex-1 flex items-center justify-center bg-slate-950 rounded-lg border border-slate-800 p-2 overflow-hidden">
                  <img
                    src={previewUrlOverride || buildFileUrl(previewFile, 'preview')}
                    alt={previewFile.name}
                    className="max-w-full max-h-full object-contain rounded"
                  />
                </div>
              ) : isPdfFile(previewFile) ? (
                <iframe
                  src={previewUrlOverride || buildFileUrl(previewFile, 'preview')}
                  title={previewFile.name}
                  className="w-full flex-1 rounded-lg border border-slate-800 bg-white"
                />
              ) : isAudioFile(previewFile) ? (
                <div className="flex-1 flex flex-col items-center justify-center gap-4 bg-slate-950 rounded-lg border border-slate-800 p-6">
                  <FileAudio className="w-12 h-12 text-emerald-400" />
                  <audio
                    controls
                    src={previewUrlOverride || buildFileUrl(previewFile, 'preview')}
                    className="w-full max-w-md"
                  />
                  <button
                    type="button"
                    onClick={() => handlePlayInMusic(previewFile)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-500 text-xs font-semibold text-white"
                  >
                    <Music className="w-3.5 h-3.5" />
                    <span>Open in Nova Music Player</span>
                  </button>
                </div>
              ) : isVideoFile(previewFile) ? (
                <div className="flex-1 flex items-center justify-center bg-black rounded-lg border border-slate-800 overflow-hidden">
                  <video
                    controls
                    src={previewUrlOverride || buildFileUrl(previewFile, 'preview')}
                    className="max-w-full max-h-full"
                  />
                </div>
              ) : isZipFile(previewFile) ? (
                <div className="flex-1 flex flex-col gap-2 min-h-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-slate-950 px-3 py-2 rounded-lg border border-slate-800">
                    <span className="text-amber-300 font-semibold">
                      ZIP Archive ({previewFile.zipTotalEntries ?? previewFile.zipEntries?.length ?? 0} entries)
                    </span>
                    <div className="flex items-center gap-3 font-mono tabular-nums text-[10px] text-slate-400">
                      {typeof previewFile.zipUncompressedBytes === 'number' &&
                        previewFile.zipUncompressedBytes > 0 && (
                          <span>
                            Uncompressed: {formatBytes(previewFile.zipUncompressedBytes)}
                          </span>
                        )}
                      <span>Archive: {formatBytes(previewFile.sizeBytes)}</span>
                    </div>
                  </div>
                  <div className="flex-1 overflow-y-auto bg-slate-950 border border-slate-800 rounded-lg divide-y divide-slate-800/70">
                    {previewFile.zipEntries && previewFile.zipEntries.length > 0 ? (
                      previewFile.zipEntries.map((entry, i) => (
                        <div
                          key={`${entry.name}-${i}`}
                          className="px-3 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                        >
                          <span className="font-mono text-slate-200 truncate">{entry.name}</span>
                          <span className="font-mono tabular-nums text-[10px] text-slate-400 shrink-0">
                            {entry.isDir ? 'DIR' : formatBytes(entry.uncompressedSize)}
                          </span>
                        </div>
                      ))
                    ) : (
                      <div className="p-6 text-center text-xs text-slate-500">
                        Archive manifest unavailable; click Download to save the ZIP file.
                      </div>
                    )}
                  </div>
                </div>
              ) : previewTextLoading ? (
                <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
                  Loading preview...
                </div>
              ) : previewText !== null ? (
                <div className="flex-1 flex flex-col min-h-0 gap-1.5">
                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(previewText);
                          setCopiedPreviewText(true);
                          setTimeout(() => setCopiedPreviewText(false), 1500);
                        } catch {}
                      }}
                      className="flex items-center gap-1 px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[10px] text-slate-300 hover:text-white"
                    >
                      {copiedPreviewText ? (
                        <Check className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{copiedPreviewText ? 'Copied' : 'Copy Text'}</span>
                    </button>
                  </div>
                  <pre className="flex-1 overflow-auto bg-slate-950 border border-slate-800 rounded-lg p-3 text-[11px] font-mono text-slate-200 whitespace-pre-wrap select-text">
                    {previewText}
                  </pre>
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center gap-3 bg-slate-950 border border-slate-800 rounded-lg p-6 text-center">
                  <FileText className="w-10 h-10 text-slate-500" />
                  <div className="text-xs text-slate-300">
                    Binary file stored and verified for download
                  </div>
                </div>
              )}

              {/* Footer Verification Bar */}
              <div className="px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-lg flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400 shrink-0">
                <div className="flex items-center gap-2 font-mono">
                  <span className={previewFile.inFirestore ? 'text-emerald-400' : ''}>
                    {formatExpiryLabel(previewFile.expiresAt)}
                    {previewFile.inFirestore ? ' · Firebase' : ''}
                  </span>
                  <span>·</span>
                  <span>{previewFile.downloadCount} downloads</span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(previewFile.sha256);
                      setCopiedSha(true);
                      setTimeout(() => setCopiedSha(false), 1500);
                    } catch {}
                  }}
                  className="flex items-center gap-1 font-mono text-slate-400 hover:text-slate-200"
                  title="Copy full SHA-256 checksum"
                >
                  {copiedSha ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>SHA-256: {previewFile.sha256.slice(0, 16)}…</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
