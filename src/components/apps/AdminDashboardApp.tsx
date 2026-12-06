import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FlaskConical,
  FolderArchive,
  History,
  Inbox,
  KeyRound,
  LayoutDashboard,
  Lock,
  LockKeyhole,
  MessageSquare,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Terminal,
  Trash2,
  Unlock,
  Users,
  Wrench,
  XCircle,
  Zap,
  MapPin,
  Mail,
  AlertTriangle,
  Sparkles,
  Store,
  Globe,
  Filter,
  Calendar,
} from 'lucide-react';
import {
  cookieService,
  BrowserSecuritySettings,
} from '../../services/cookieService';
import { encryptedTunnel, TunnelMetrics } from '../../services/encryptedTunnel';
import {
  AdminEncryptedPacket,
  DecryptedPacketResult,
  computeKeyFingerprint,
  decryptAdminMessage,
  encryptAdminMessage,
} from '../../services/adminEncryptedCrypto';
import {
  executeSudoPlan,
  clearAllSudoEffects,
  collectSudoContextSnapshot,
  getActiveSudoFxCount,
  type SudoExecutionPlan,
} from '../../services/sudoRuntime';
import { sound } from '../../services/sound';
import type { SupportRequestItem, SupportStatus } from './SupportContactSection';
import { AdminShopPanel } from './AdminShopPanel';
import { AdminGlobalUsersPanel } from './AdminGlobalUsersPanel';
import {
  saveGeminiThreadToFirestoreClient,
  loadGeminiThreadsFromFirestoreClient,
  deleteGeminiThreadFromFirestoreClient,
} from '../../services/firebaseService';

interface AdminDashboardAppProps {
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
  initialSection?: AdminSection;
}

type AdminSection =
  | 'overview'
  | 'users'
  | 'traffic'
  | 'shop'
  | 'sudo'
  | 'personal'
  | 'gemini'
  | 'encrypted'
  | 'support'
  | 'vault'
  | 'messages'
  | 'security';

interface WebTrafficEntryItem {
  id: string;
  timestampMs: number;
  dayKey: string;
  url: string;
  hostname: string;
  path: string;
  method: string;
  mode: 'e2ee' | 'chromium' | 'cf-proxy' | 'iframe' | 'proxy' | 'youtube' | 'internal';
  kind: 'page' | 'search' | 'youtube' | 'form' | 'api' | 'asset' | 'websocket';
  statusCode: number;
  blocked: boolean;
  title: string;
  clientId: string;
  username: string;
  ipAddress: string;
}

interface WebTrafficDayGroup {
  dayKey: string;
  label: string;
  totalRequests: number;
  pageVisits: number;
  blockedCount: number;
  uniqueUsers: number;
  uniqueDomains: number;
  topDomains: Array<{ hostname: string; count: number }>;
  entries: WebTrafficEntryItem[];
}

interface WebTrafficApiResponse {
  stats: {
    totalRequests: number;
    todayRequests: number;
    todayDayKey: string;
    totalDays: number;
    uniqueHosts: number;
    activeUsers: number;
    blockedCount: number;
    pageVisitCount: number;
  };
  availableDays: Array<{ dayKey: string; label: string; count: number; pageVisits: number }>;
  availableUsers: Array<{ clientId: string; username: string; count: number }>;
  days: WebTrafficDayGroup[];
}

interface SudoHistoryEntry {
  id: string;
  command: string;
  model: string;
  ranAt: number;
  plan: SudoExecutionPlan;
  executionDetails: string[];
  serverResults: string[];
  ok: boolean;
  error?: string;
}

interface PersonalDataUserRecord {
  clientId: string;
  username: string;
  emails: string[];
  location: {
    city: string;
    region: string;
    country: string;
    lat: number | null;
    lon: number | null;
    accuracyMeters: number | null;
    timezone: string;
    source: string;
    updatedAt: number;
  } | null;
  locationHistory: Array<{
    city: string;
    region: string;
    country: string;
    lat: number | null;
    lon: number | null;
    source: string;
    recordedAt: number;
  }>;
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
  online?: boolean;
  chatStatus?: string;
}

interface PersonalDataResponse {
  stats: {
    totalUsers: number;
    onlineNow: number;
    totalEmails: number;
    usersWithLocations: number;
    gpsVerifiedCount: number;
  };
  users: PersonalDataUserRecord[];
  emails: Array<{
    email: string;
    username: string;
    clientId: string;
    source: string;
    subject?: string;
    recordedAt: number;
  }>;
  locations: Array<{
    clientId: string;
    username: string;
    ipAddress: string;
    online: boolean;
    location: NonNullable<PersonalDataUserRecord['location']>;
    historyCount: number;
  }>;
}

interface AdminToolExecutionStep {
  id: string;
  name: string;
  argsSummary: string;
  status: 'running' | 'ok' | 'error';
  summary?: string;
  details?: string;
  filePath?: string;
  changeId?: string;
  diff?: string;
}

interface AdminChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  createdAt: number;
  tools?: AdminToolExecutionStep[];
  modelUsed?: string;
}

interface AiCodeChangeSummary {
  id: string;
  filePath: string;
  action: 'create' | 'edit' | 'delete';
  summary: string;
  addedLines: number;
  removedLines: number;
  diffPreview: string;
  createdAt: number;
  reverted: boolean;
  canRevert: boolean;
}

interface SavedGeminiThreadSummary {
  code: string;
  title: string;
  model: string;
  messageCount: number;
  preview: string;
  createdAt: number;
  updatedAt: number;
}

interface WorkspaceTestRunResult {
  id: string;
  ok: boolean;
  check: string;
  command: string;
  exitCode: number;
  durationMs: number;
  output: string;
  ranAt: number;
}

interface DecryptedAdminPacketView {
  packet: AdminEncryptedPacket;
  result: DecryptedPacketResult;
}

interface SharedFileSummary {
  id: string;
  shareCode: string;
  name: string;
  mimeType: string;
  category: string;
  sizeBytes: number;
  createdAt: number;
  expiresAt: number | null;
  downloadCount: number;
}

interface AdminRoomSummary {
  id: string;
  kind: 'channel' | 'dm';
  name: string;
  topic: string;
  participants: string[];
  participantHandles: Record<string, string>;
  messageCount: number;
  lastMessageAt: number;
}

interface AdminUserSummary {
  clientId: string;
  handle: string;
  statusText: string;
  handleLocked: boolean;
  online: boolean;
}

interface AdminOverviewResponse {
  uptimeSeconds: number;
  messages: {
    stats: {
      totalRooms: number;
      channelCount: number;
      dmCount: number;
      totalMessages: number;
      onlinePeers: number;
      registeredUsers: number;
      activeSockets: number;
      lastPurgedHstDay: string;
    };
    rooms: AdminRoomSummary[];
    registeredUsers: AdminUserSummary[];
  };
  share: {
    files: SharedFileSummary[];
    totalBytes: number;
    maxBytes: number;
    retentionHours?: number;
  };
  support: {
    requests: SupportRequestItem[];
    counts: { total: number; open: number; answered: number; closed: number };
  };
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes < 1024 * 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  return `${(bytes / (1024 * 1024 * 1024 * 1024)).toFixed(2)} TB`;
}

function formatTime(ts: number): string {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

function formatUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function formatExpiryLabel(expiresAt: number | null): string {
  if (!expiresAt) return 'Permanent';
  const remaining = expiresAt - Date.now();
  if (remaining <= 0) return 'Expired';
  const hrs = Math.ceil(remaining / 3600000);
  if (hrs < 24) return `${hrs}h left`;
  const days = Math.ceil(hrs / 24);
  return `${days}d left`;
}

function formatRetentionPolicyLabel(hours: number): string {
  if (!hours || hours <= 0) return 'Permanent (Never Delete)';
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'}`;
  if (hours % 168 === 0) {
    const weeks = hours / 168;
    return `${weeks} week${weeks === 1 ? '' : 's'} (${hours}h)`;
  }
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} (${hours}h)`;
}

function sortSavedThreadsTopFirst(
  list: SavedGeminiThreadSummary[],
  activeCode?: string | null
): SavedGeminiThreadSummary[] {
  return [...list].sort((a, b) => {
    if (activeCode) {
      if (a.code === activeCode && b.code !== activeCode) return -1;
      if (b.code === activeCode && a.code !== activeCode) return 1;
    }
    return Number(b.updatedAt || 0) - Number(a.updatedAt || 0);
  });
}

export const AdminDashboardApp: React.FC<AdminDashboardAppProps> = ({
  onNotify,
  initialSection,
}) => {
  const [isAdmin, setIsAdmin] = useState<boolean>(() => {
    try {
      return localStorage.getItem('novaos_messages_admin') === 'true';
    } catch {
      return false;
    }
  });
  const [adminUsername] = useState<string>(
    () => cookieService.getChosenUsername() || 'Administrator'
  );
  const [section, setSection] = useState<AdminSection>(initialSection || 'overview');

  useEffect(() => {
    if (initialSection) {
      setSection(initialSection);
    }
    const onSectionChange = (e: Event) => {
      const detail = (e as CustomEvent<{ section?: AdminSection }>).detail;
      if (detail?.section) {
        setSection(detail.section);
      }
    };
    window.addEventListener('novaos:admindash-section', onSectionChange);
    return () => window.removeEventListener('novaos:admindash-section', onSectionChange);
  }, [initialSection]);
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Support Queue controls
  const [supportFilter, setSupportFilter] = useState<'all' | SupportStatus>('all');
  const [supportSearch, setSupportSearch] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [busyTicketId, setBusyTicketId] = useState<string | null>(null);

  // Vault controls
  const [vaultSearch, setVaultSearch] = useState('');
  const [confirmPurgeVault, setConfirmPurgeVault] = useState(false);
  const [confirmPurgeMessages, setConfirmPurgeMessages] = useState(false);
  const [retentionHoursInput, setRetentionHoursInput] = useState<string>('504');
  const [applyRetentionExisting, setApplyRetentionExisting] = useState<boolean>(true);
  const [savingRetention, setSavingRetention] = useState<boolean>(false);

  // Security controls
  const [security, setSecurity] = useState<BrowserSecuritySettings>(() =>
    cookieService.getBrowserSecuritySettings()
  );
  const [tunnelMetrics, setTunnelMetrics] = useState<TunnelMetrics>(() =>
    encryptedTunnel.getMetrics()
  );
  const [rotatingKeys, setRotatingKeys] = useState(false);

  // Gemini Flash-Lite & Code/Test Agent
  const [geminiStatus, setGeminiStatus] = useState<{
    model: string;
    label: string;
    configured: boolean;
    models: Array<{ id: string; label: string; description: string }>;
    testFiles: string[];
  }>({
    model: 'gemini-3.1-flash-lite',
    label: 'Gemini Flash-Lite',
    configured: true,
    models: [
      {
        id: 'gemini-3.1-flash-lite',
        label: 'Gemini Flash-Lite',
        description: 'Fast real-time Gemini Flash-Lite AI for general conversation, coding, and workspace tools.',
      },
      {
        id: 'gemini-4-hydrogen',
        label: 'Gemini 4 Hydrogen',
        description: 'Higher-reasoning Gemini Flash model for complex multi-file coding and deep diagnostics.',
      },
    ],
    testFiles: ['tests/novaos.core.test.ts'],
  });
  const [geminiSelectedModel, setGeminiSelectedModel] = useState<string>('gemini-3.1-flash-lite');
  const [geminiCodeControl, setGeminiCodeControl] = useState<boolean>(true);
  const [geminiMessages, setGeminiMessages] = useState<AdminChatMessage[]>([]);
  const [geminiInput, setGeminiInput] = useState('');
  const [geminiIncludeContext, setGeminiIncludeContext] = useState(false);
  const [geminiStreaming, setGeminiStreaming] = useState(false);
  const [geminiLiveStatus, setGeminiLiveStatus] = useState<string>('');
  const [geminiError, setGeminiError] = useState<string | null>(null);
  const [copiedChatId, setCopiedChatId] = useState<string | null>(null);
  const [expandedToolIds, setExpandedToolIds] = useState<Record<string, boolean>>({});
  const [showAgentInspector, setShowAgentInspector] = useState<boolean>(true);
  const [inspectorTab, setInspectorTab] = useState<'threads' | 'testing' | 'changes'>('threads');
  const [aiChanges, setAiChanges] = useState<AiCodeChangeSummary[]>([]);
  const [savedThreads, setSavedThreads] = useState<SavedGeminiThreadSummary[]>([]);
  const [activeThreadCode, setActiveThreadCode] = useState<string | null>(null);
  const [threadCodeInput, setThreadCodeInput] = useState('');
  const [savingThread, setSavingThread] = useState(false);
  const [loadingThread, setLoadingThread] = useState(false);
  const [copiedThreadCode, setCopiedThreadCode] = useState<string | null>(null);
  const [expandedChangeIds, setExpandedChangeIds] = useState<Record<string, boolean>>({});
  const [revertingChangeId, setRevertingChangeId] = useState<string | null>(null);
  const [testRuns, setTestRuns] = useState<WorkspaceTestRunResult[]>([]);
  const [runningTestKind, setRunningTestKind] = useState<string | null>(null);
  const [probePathInput, setProbePathInput] = useState<string>('/api/admin/gemini/status');
  const [customTestFileInput, setCustomTestFileInput] = useState<string>('tests/novaos.core.test.ts');
  const geminiScrollRef = useRef<HTMLDivElement>(null);

  // Admin E2EE Encrypted Messaging
  const [e2eeChannels, setE2eeChannels] = useState<string[]>([
    'ops-command',
    'security-alerts',
    'vault-audit',
  ]);
  const [e2eeChannel, setE2eeChannel] = useState<string>('ops-command');
  const [e2eePassphrase, setE2eePassphrase] = useState<string>('');
  const [e2eePassphraseDraft, setE2eePassphraseDraft] = useState<string>('');
  const [e2eeFingerprint, setE2eeFingerprint] = useState<string>('');
  const [e2eeShowPassphrase, setE2eeShowPassphrase] = useState(false);
  const [e2eeShowRawCiphertext, setE2eeShowRawCiphertext] = useState(false);
  const [e2eePackets, setE2eePackets] = useState<AdminEncryptedPacket[]>([]);
  const [e2eeDecoded, setE2eeDecoded] = useState<DecryptedAdminPacketView[]>([]);
  const [e2eeDraft, setE2eeDraft] = useState('');
  const [e2eeBusy, setE2eeBusy] = useState(false);
  const [e2eeError, setE2eeError] = useState<string | null>(null);
  const [e2eeConfirmPurge, setE2eeConfirmPurge] = useState(false);
  const e2eeScrollRef = useRef<HTMLDivElement>(null);

  // $Sudo AI State
  const [sudoCommand, setSudoCommand] = useState('');
  const [sudoModel, setSudoModel] = useState('gemini-3.1-flash-lite');
  const [sudoRunning, setSudoRunning] = useState(false);
  const [sudoError, setSudoError] = useState<string | null>(null);
  const [sudoHistory, setSudoHistory] = useState<SudoHistoryEntry[]>([]);
  const [sudoActiveFxCount, setSudoActiveFxCount] = useState<number>(() => getActiveSudoFxCount());
  const [expandedSudoIds, setExpandedSudoIds] = useState<Record<string, boolean>>({});

  // Personal Data, Emails & Locations Directory State
  const [personalData, setPersonalData] = useState<PersonalDataResponse | null>(null);
  const [personalLoading, setPersonalLoading] = useState(false);
  const [personalError, setPersonalError] = useState<string | null>(null);
  const [personalSubTab, setPersonalSubTab] = useState<'users' | 'emails' | 'locations'>('users');
  const [personalSearch, setPersonalSearch] = useState('');
  const [globalUserCountBadge, setGlobalUserCountBadge] = useState<number>(0);

  // Admin Web Traffic State (Sorted by Day)
  const [trafficData, setTrafficData] = useState<WebTrafficApiResponse | null>(null);
  const [trafficLoading, setTrafficLoading] = useState(false);
  const [trafficError, setTrafficError] = useState<string | null>(null);
  const [trafficDayFilter, setTrafficDayFilter] = useState<string>('all');
  const [trafficModeFilter, setTrafficModeFilter] = useState<string>('all');
  const [trafficScopeFilter, setTrafficScopeFilter] = useState<'all' | 'pages' | 'blocked'>('all');
  const [trafficUserFilter, setTrafficUserFilter] = useState<string>('all');
  const [trafficSearch, setTrafficSearch] = useState<string>('');
  const [collapsedTrafficDays, setCollapsedTrafficDays] = useState<Record<string, boolean>>({});

  const loadOverview = useCallback(async (adminFlagOverride?: boolean) => {
    const active = adminFlagOverride !== undefined ? adminFlagOverride : isAdmin;
    if (!active) {
      setOverview(null);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      setErrorMsg(null);
      const res = await fetch('/api/admin/overview', {
        headers: { 'x-novaos-admin': 'true' },
      });
      if (!res.ok) {
        setErrorMsg('Unable to load administrator telemetry.');
        return;
      }
      const data = (await res.json()) as AdminOverviewResponse;
      setOverview(data);
      if (typeof data.share?.retentionHours === 'number') {
        setRetentionHoursInput(String(data.share.retentionHours));
      }
    } catch {
      setErrorMsg('Network error loading administrator dashboard.');
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    const syncAdmin = () => {
      let enabled = false;
      try {
        enabled = localStorage.getItem('novaos_messages_admin') === 'true';
      } catch {
        enabled = false;
      }
      setIsAdmin(enabled);
      loadOverview(enabled);
    };
    const onAdminEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ enabled?: boolean }>).detail;
      const next = detail && typeof detail.enabled === 'boolean' ? detail.enabled : true;
      setIsAdmin(next);
      loadOverview(next);
    };
    const onCloak = (e: Event) => {
      const next = (e as CustomEvent<BrowserSecuritySettings>).detail;
      if (next) setSecurity(next);
    };
    const unsubTunnel = encryptedTunnel.subscribe(() => {
      setTunnelMetrics(encryptedTunnel.getMetrics());
    });
    window.addEventListener('novaos:admin-granted', syncAdmin);
    window.addEventListener('app:admin-mode', onAdminEvent);
    window.addEventListener('storage', syncAdmin);
    window.addEventListener('app:cloak-updated', onCloak);
    return () => {
      unsubTunnel();
      window.removeEventListener('novaos:admin-granted', syncAdmin);
      window.removeEventListener('app:admin-mode', onAdminEvent);
      window.removeEventListener('storage', syncAdmin);
      window.removeEventListener('app:cloak-updated', onCloak);
    };
  }, [loadOverview]);

  const loadGeminiWorkspaceState = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const [statusRes, changesRes, threadsRes] = await Promise.all([
        fetch('/api/admin/gemini/status', { headers: { 'x-novaos-admin': 'true' } }),
        fetch('/api/admin/gemini/changes', { headers: { 'x-novaos-admin': 'true' } }),
        fetch('/api/admin/gemini/threads', { headers: { 'x-novaos-admin': 'true' } }),
      ]);
      if (statusRes.ok) {
        const data = await statusRes.json();
        setGeminiStatus((prev) => ({
          model: String(data.model || prev.model),
          label: String(data.label || prev.label),
          configured: Boolean(data.configured),
          models: Array.isArray(data.models) && data.models.length > 0 ? data.models : prev.models,
          testFiles: Array.isArray(data.testFiles) ? data.testFiles : prev.testFiles,
        }));
      }
      if (changesRes.ok) {
        const cData = await changesRes.json();
        if (Array.isArray(cData.changes)) {
          setAiChanges(cData.changes);
        }
      }
      if (threadsRes.ok) {
        const tData = await threadsRes.json();
        if (Array.isArray(tData.threads)) {
          setSavedThreads(sortSavedThreadsTopFirst(tData.threads, activeThreadCode));
        }
      }
      try {
        const firestoreThreads = await loadGeminiThreadsFromFirestoreClient();
        if (Array.isArray(firestoreThreads) && firestoreThreads.length > 0) {
          setSavedThreads((prev) => {
            const map = new Map<string, SavedGeminiThreadSummary>();
            for (const st of prev) map.set(st.code, st);
            for (const ft of firestoreThreads) {
              const lastMsg = ft.messages[ft.messages.length - 1];
              const existing = map.get(ft.code);
              if (!existing || ft.updatedAt >= existing.updatedAt) {
                map.set(ft.code, {
                  code: ft.code,
                  title: ft.title,
                  model: ft.model,
                  messageCount: ft.messages.length,
                  preview: String(lastMsg?.text || '').replace(/\s+/g, ' ').trim().slice(0, 90),
                  createdAt: ft.createdAt,
                  updatedAt: ft.updatedAt,
                });
              }
            }
            return sortSavedThreadsTopFirst(Array.from(map.values()), activeThreadCode);
          });
        }
      } catch {}
    } catch {
      // ignore offline load error
    }
  }, [isAdmin, activeThreadCode]);

  // Pre-load AI threads & Gemini readiness on mount and when visiting AI tab
  useEffect(() => {
    if (!isAdmin) return;
    loadGeminiWorkspaceState();
  }, [isAdmin, section, loadGeminiWorkspaceState]);

  useEffect(() => {
    if (geminiScrollRef.current) {
      geminiScrollRef.current.scrollTop = geminiScrollRef.current.scrollHeight;
    }
  }, [geminiMessages, geminiStreaming, geminiLiveStatus]);

  const loadEncryptedPackets = useCallback(async () => {
    if (!isAdmin) return;
    try {
      setE2eeError(null);
      const res = await fetch(
        `/api/admin/encrypted-messages?channel=${encodeURIComponent(e2eeChannel)}`,
        { headers: { 'x-novaos-admin': 'true' } }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setE2eeError(err.error || 'Failed to load encrypted channel packets.');
        return;
      }
      const data = await res.json();
      if (Array.isArray(data.channels) && data.channels.length > 0) {
        setE2eeChannels(data.channels);
      }
      setE2eePackets(Array.isArray(data.packets) ? data.packets : []);
    } catch {
      setE2eeError('Network error loading encrypted messages.');
    }
  }, [isAdmin, e2eeChannel]);

  useEffect(() => {
    if (!isAdmin || section !== 'encrypted') return;
    loadEncryptedPackets();
    const timer = window.setInterval(() => {
      loadEncryptedPackets();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [isAdmin, section, loadEncryptedPackets]);

  useEffect(() => {
    let cancelled = false;
    const decodeAll = async () => {
      if (!e2eePassphrase) {
        setE2eeFingerprint('');
        setE2eeDecoded(
          e2eePackets.map((packet) => ({
            packet,
            result: { ok: false, reason: 'locked' },
          }))
        );
        return;
      }
      const fp = await computeKeyFingerprint(e2eePassphrase);
      if (cancelled) return;
      setE2eeFingerprint(fp);
      const decodedList: DecryptedAdminPacketView[] = [];
      for (const packet of e2eePackets) {
        const result = await decryptAdminMessage(e2eePassphrase, packet, fp);
        if (cancelled) return;
        decodedList.push({ packet, result });
      }
      setE2eeDecoded(decodedList);
    };
    decodeAll();
    return () => {
      cancelled = true;
    };
  }, [e2eePassphrase, e2eePackets]);

  useEffect(() => {
    if (e2eeScrollRef.current) {
      e2eeScrollRef.current.scrollTop = e2eeScrollRef.current.scrollHeight;
    }
  }, [e2eeDecoded.length, e2eeChannel]);

  const loadPersonalData = useCallback(async () => {
    if (!isAdmin) return;
    setPersonalLoading(true);
    setPersonalError(null);
    try {
      const res = await fetch('/api/admin/personal-data', {
        headers: { 'x-novaos-admin': 'true' },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setPersonalError(err.error || 'Failed to load user personal data.');
        return;
      }
      const data = (await res.json()) as PersonalDataResponse;
      setPersonalData(data);
    } catch {
      setPersonalError('Network error loading personal data directory.');
    } finally {
      setPersonalLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin || section !== 'personal') return;
    loadPersonalData();
  }, [isAdmin, section, loadPersonalData]);

  const loadWebTraffic = useCallback(
    async (syncFirestore = false) => {
      if (!isAdmin) return;
      setTrafficLoading(true);
      setTrafficError(null);
      try {
        const qs = new URLSearchParams();
        if (trafficDayFilter !== 'all') qs.set('day', trafficDayFilter);
        if (trafficModeFilter !== 'all') qs.set('mode', trafficModeFilter);
        if (trafficScopeFilter !== 'all') qs.set('scope', trafficScopeFilter);
        if (trafficUserFilter !== 'all') qs.set('user', trafficUserFilter);
        if (trafficSearch.trim()) qs.set('search', trafficSearch.trim());
        if (syncFirestore) qs.set('sync', '1');
        qs.set('limitPerDay', '600');

        const res = await fetch(`/api/admin/web-traffic?${qs.toString()}`, {
          headers: { 'x-novaos-admin': 'true' },
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          setTrafficError(err.error || 'Failed to load web traffic logs.');
          return;
        }
        const data = (await res.json()) as WebTrafficApiResponse;
        setTrafficData(data);
      } catch {
        setTrafficError('Network error loading admin web traffic logs.');
      } finally {
        setTrafficLoading(false);
      }
    },
    [isAdmin, trafficDayFilter, trafficModeFilter, trafficScopeFilter, trafficUserFilter, trafficSearch]
  );

  useEffect(() => {
    if (!isAdmin) return;
    void loadWebTraffic(false);
  }, [isAdmin, loadWebTraffic]);

  useEffect(() => {
    if (!isAdmin || section !== 'traffic') return;
    void loadWebTraffic(false);
  }, [isAdmin, section, loadWebTraffic]);

  const handleDeleteTrafficDay = async (dayKey: string) => {
    sound.playClick();
    try {
      const res = await fetch(`/api/admin/web-traffic?day=${encodeURIComponent(dayKey)}`, {
        method: 'DELETE',
        headers: { 'x-novaos-admin': 'true' },
      });
      if (res.ok) {
        onNotify?.(`Cleared web traffic logs for ${dayKey}`, 'info');
        await loadWebTraffic(false);
      }
    } catch {
      // ignore
    }
  };

  const handleClearAllTraffic = async () => {
    sound.playNotification();
    try {
      const res = await fetch('/api/admin/web-traffic', {
        method: 'DELETE',
        headers: { 'x-novaos-admin': 'true' },
      });
      if (res.ok) {
        onNotify?.('Cleared all web traffic logs', 'info');
        await loadWebTraffic(false);
      }
    } catch {
      // ignore
    }
  };

  const handleExportTrafficJson = () => {
    if (!trafficData) return;
    sound.playClick();
    const blob = new Blob([JSON.stringify(trafficData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `novaos-web-traffic-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  useEffect(() => {
    if (!isAdmin || section !== 'sudo') return;
    setSudoActiveFxCount(getActiveSudoFxCount());
    const timer = window.setInterval(() => {
      setSudoActiveFxCount(getActiveSudoFxCount());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isAdmin, section]);

  const handleExecuteSudo = async (overrideCmd?: string) => {
    const raw = (overrideCmd !== undefined ? overrideCmd : sudoCommand).trim();
    if (!raw || sudoRunning) return;
    const normalizedInput = /^(\$?sudo)\b/i.test(raw) ? raw : `$Sudo ${raw}`;
    if (overrideCmd === undefined) {
      setSudoCommand('');
    }
    setSudoRunning(true);
    setSudoError(null);
    sound.playClick();

    try {
      const contextSnapshot = collectSudoContextSnapshot();
      const res = await fetch('/api/admin/sudo', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-novaos-admin': 'true',
        },
        body: JSON.stringify({
          command: normalizedInput,
          model: sudoModel,
          context: contextSnapshot,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.plan) {
        const message = data.error || `Failed to compile $Sudo command (HTTP ${res.status})`;
        setSudoError(message);
        return;
      }

      const plan = data.plan as SudoExecutionPlan;
      const report = await executeSudoPlan(plan, onNotify);
      setSudoActiveFxCount(report.activeFxCount);

      const entry: SudoHistoryEntry = {
        id: `sudo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        command: plan.command || normalizedInput,
        model: String(data.model || sudoModel),
        ranAt: Date.now(),
        plan,
        executionDetails: report.details,
        serverResults: Array.isArray(data.serverResults) ? data.serverResults : [],
        ok: true,
      };
      setSudoHistory((prev) => [entry, ...prev.slice(0, 29)]);
      sound.playNotification();
      onNotify?.(`Executed: ${plan.intentSummary || entry.command}`, 'success');
    } catch (err: any) {
      setSudoError(err?.message || 'Network error executing $Sudo command.');
    } finally {
      setSudoRunning(false);
    }
  };

  const handleKillAllSudoFx = () => {
    sound.playClick();
    clearAllSudoEffects();
    setSudoActiveFxCount(getActiveSudoFxCount());
    onNotify?.('Cleared all active $Sudo effects and overlays', 'info');
  };

  const handleDeletePersonalRecord = async (clientId: string, username: string) => {
    sound.playClick();
    try {
      const res = await fetch(`/api/admin/personal-data/${encodeURIComponent(clientId)}`, {
        method: 'DELETE',
        headers: { 'x-novaos-admin': 'true' },
      });
      if (res.ok) {
        onNotify?.(`Removed telemetry record for ${username}`, 'info');
        await loadPersonalData();
      }
    } catch {
      // ignore
    }
  };

  const handleExportPersonalData = () => {
    if (!personalData) return;
    sound.playClick();
    const blob = new Blob([JSON.stringify(personalData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `novaos-personal-data-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleRevokeAdmin = () => {
    sound.playClick();
    try {
      localStorage.removeItem('novaos_messages_admin');
    } catch {}
    setIsAdmin(false);
    window.dispatchEvent(new CustomEvent('app:admin-mode', { detail: { enabled: false } }));
    onNotify?.('Administrator session locked. Admin Dashboard hidden.', 'info');
  };

  const handleAnswerTicket = async (ticket: SupportRequestItem) => {
    const text = (replyDrafts[ticket.id] || '').trim();
    if (!text || busyTicketId) return;
    setBusyTicketId(ticket.id);
    sound.playClick();
    try {
      const res = await fetch(`/api/support/requests/${encodeURIComponent(ticket.id)}/reply`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-support-admin': 'true',
        },
        body: JSON.stringify({ text, author: `Admin (${adminUsername})` }),
      });
      if (res.ok) {
        setReplyDrafts((prev) => ({ ...prev, [ticket.id]: '' }));
        await loadOverview(true);
        onNotify?.(`Answered support request ${ticket.id}`, 'success');
      }
    } finally {
      setBusyTicketId(null);
    }
  };

  const handleTicketStatus = async (id: string, status: SupportStatus) => {
    sound.playClick();
    const res = await fetch(`/api/support/requests/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-support-admin': 'true',
      },
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      await loadOverview(true);
      onNotify?.(`Ticket ${id} marked ${status}`, 'info');
    }
  };

  const handleDeleteTicket = async (id: string) => {
    sound.playClick();
    const res = await fetch(`/api/support/requests/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'x-support-admin': 'true' },
    });
    if (res.ok) {
      await loadOverview(true);
      onNotify?.(`Deleted ticket ${id}`, 'info');
    }
  };

  const handleDeleteFile = async (id: string, name: string) => {
    sound.playClick();
    const res = await fetch(`/api/share/files/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'x-share-admin': 'true' },
    });
    if (res.ok) {
      await loadOverview(true);
      onNotify?.(`Deleted "${name}" from Nova Share`, 'info');
    }
  };

  const handleSaveRetentionPolicy = async (hoursOverride?: number) => {
    if (savingRetention) return;
    const rawHours = hoursOverride !== undefined ? hoursOverride : Number(retentionHoursInput);
    if (!Number.isFinite(rawHours) || rawHours < 0 || rawHours > 87600) {
      onNotify?.('Retention must be between 0 (permanent) and 87600 hours', 'info');
      return;
    }
    const clamped = Math.floor(rawHours);
    setSavingRetention(true);
    sound.playClick();
    try {
      const res = await fetch('/api/admin/share/retention', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-novaos-admin': 'true',
          'x-share-admin': 'true',
        },
        body: JSON.stringify({
          retentionHours: clamped,
          applyToExisting: applyRetentionExisting,
          updatedBy: adminUsername,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify?.(data.error || 'Failed to update retention policy', 'info');
        return;
      }
      setRetentionHoursInput(String(data.retentionHours));
      window.dispatchEvent(
        new CustomEvent('novaos:share-retention-updated', {
          detail: { retentionHours: data.retentionHours },
        })
      );
      await loadOverview(true);
      onNotify?.(
        `Vault retention set to ${formatRetentionPolicyLabel(data.retentionHours)}${
          data.updatedFiles ? ` (${data.updatedFiles} existing files updated)` : ''
        }`,
        'success'
      );
    } finally {
      setSavingRetention(false);
    }
  };

  const handleUpdateFileRetention = async (fileId: string, retentionHours: number) => {
    sound.playClick();
    const res = await fetch(`/api/share/files/${encodeURIComponent(fileId)}/retention`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-share-admin': 'true',
      },
      body: JSON.stringify({ retentionHours }),
    });
    if (res.ok) {
      window.dispatchEvent(new CustomEvent('novaos:share-retention-updated'));
      await loadOverview(true);
      onNotify?.(
        retentionHours === 0
          ? 'File marked Permanent'
          : `Updated file retention to ${formatRetentionPolicyLabel(retentionHours)}`,
        'success'
      );
    }
  };

  const handlePurgeAllFiles = async () => {
    if (!confirmPurgeVault) {
      setConfirmPurgeVault(true);
      return;
    }
    sound.playNotification();
    setConfirmPurgeVault(false);
    const res = await fetch('/api/share/files', {
      method: 'DELETE',
      headers: { 'x-share-admin': 'true' },
    });
    if (res.ok) {
      const data = await res.json();
      await loadOverview(true);
      onNotify?.(`Purged ${data.deletedCount ?? 0} file(s) from Nova Share Vault`, 'success');
    }
  };

  const handlePurgeAllMessages = async () => {
    if (!confirmPurgeMessages) {
      setConfirmPurgeMessages(true);
      return;
    }
    sound.playNotification();
    setConfirmPurgeMessages(false);
    const res = await fetch('/api/admin/messages/purge', {
      method: 'POST',
      headers: { 'x-novaos-admin': 'true' },
    });
    if (res.ok) {
      await loadOverview(true);
      onNotify?.('Purged all messages while keeping DM threads intact', 'success');
    }
  };

  const handleToggleStealth = () => {
    sound.playNotification();
    const updated = cookieService.setStealthMode(!security.stealthMode);
    setSecurity(updated);
    onNotify?.(
      updated.stealthMode ? 'Stealth Browsing enabled' : 'Stealth Browsing disabled',
      'info'
    );
  };

  const handleRotateKeys = async () => {
    if (rotatingKeys) return;
    sound.playClick();
    setRotatingKeys(true);
    try {
      const next = await encryptedTunnel.rotateKeys();
      setTunnelMetrics(next);
      onNotify?.('Rotated 512-bit ECDH P-521 session keys', 'success');
    } finally {
      setRotatingKeys(false);
    }
  };

  const handleRunWorkspaceTest = async (
    check: 'typecheck' | 'build' | 'suite' | 'test_file' | 'http_probe',
    target?: string
  ) => {
    if (runningTestKind) return;
    setRunningTestKind(check);
    setShowAgentInspector(true);
    setInspectorTab('testing');
    sound.playClick();
    try {
      const res = await fetch('/api/admin/gemini/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-novaos-admin': 'true',
        },
        body: JSON.stringify({ check, target }),
      });
      const data = await res.json();
      const entry: WorkspaceTestRunResult = {
        id: `tst_${Date.now().toString(36)}`,
        ok: Boolean(data.ok),
        check: String(data.check || check),
        command: String(data.command || check),
        exitCode: typeof data.exitCode === 'number' ? data.exitCode : res.ok ? 0 : res.status,
        durationMs: typeof data.durationMs === 'number' ? data.durationMs : 0,
        output: String(data.output || data.error || 'Completed.'),
        ranAt: Date.now(),
      };
      setTestRuns((prev) => [entry, ...prev].slice(0, 15));
      onNotify?.(
        `${entry.command} ${entry.ok ? 'passed' : 'failed'} (${entry.durationMs}ms)`,
        entry.ok ? 'success' : 'info'
      );
    } catch {
      onNotify?.('Failed to run workspace test command.', 'info');
    } finally {
      setRunningTestKind(null);
    }
  };

  const handleRevertAiChange = async (changeId: string) => {
    if (revertingChangeId) return;
    setRevertingChangeId(changeId);
    sound.playClick();
    try {
      const res = await fetch(`/api/admin/gemini/revert/${encodeURIComponent(changeId)}`, {
        method: 'POST',
        headers: { 'x-novaos-admin': 'true' },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify?.(data.error || 'Failed to revert AI change.', 'info');
        return;
      }
      if (Array.isArray(data.changes)) {
        setAiChanges(data.changes);
      }
      onNotify?.(`Reverted changes to ${data.filePath || 'file'}`, 'success');
    } finally {
      setRevertingChangeId(null);
    }
  };

  const handleClearAiChangeHistory = async () => {
    sound.playClick();
    const res = await fetch('/api/admin/gemini/changes', {
      method: 'DELETE',
      headers: { 'x-novaos-admin': 'true' },
    });
    if (res.ok) {
      setAiChanges([]);
      onNotify?.('Cleared AI code change log', 'info');
    }
  };

  const handleSaveGeminiThread = async (saveAsNew = false) => {
    if (geminiMessages.length === 0 || geminiStreaming || savingThread) return;
    sound.playClick();
    setSavingThread(true);
    setGeminiError(null);
    try {
      const res = await fetch('/api/admin/gemini/threads', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-novaos-admin': 'true',
        },
        body: JSON.stringify({
          code: !saveAsNew && activeThreadCode ? activeThreadCode : undefined,
          model: geminiSelectedModel,
          codeControlEnabled: geminiCodeControl,
          includeContext: geminiIncludeContext,
          messages: geminiMessages,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.thread) {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        let fallbackCode = !saveAsNew && activeThreadCode ? activeThreadCode : '';
        if (!fallbackCode || fallbackCode.length !== 4) {
          fallbackCode = '';
          for (let i = 0; i < 4; i++) fallbackCode += chars[Math.floor(Math.random() * chars.length)];
        }
        const firstUser = geminiMessages.find((m) => m.role === 'user')?.text || 'Gemini Thread';
        const fallbackTitle = String(firstUser).replace(/\s+/g, ' ').trim().slice(0, 64);
        const now = Date.now();
        const threadPayload = {
          code: fallbackCode,
          title: fallbackTitle,
          model: geminiSelectedModel,
          codeControlEnabled: geminiCodeControl,
          includeContext: geminiIncludeContext,
          messages: geminiMessages,
          createdAt: now,
          updatedAt: now,
        };
        await saveGeminiThreadToFirestoreClient(threadPayload);
        setActiveThreadCode(fallbackCode);
        const updatedList = await loadGeminiThreadsFromFirestoreClient().catch(() => []);
        setSavedThreads(
          sortSavedThreadsTopFirst(
            updatedList.map((t) => {
              const lastMsg = t.messages[t.messages.length - 1];
              return {
                code: t.code,
                title: t.title,
                model: t.model,
                messageCount: t.messages.length,
                preview: String(lastMsg?.text || '').replace(/\s+/g, ' ').trim().slice(0, 90),
                createdAt: t.createdAt,
                updatedAt: t.updatedAt,
              };
            }),
            fallbackCode
          )
        );
        setShowAgentInspector(true);
        setInspectorTab('threads');
        try {
          await navigator.clipboard.writeText(fallbackCode);
        } catch {}
        onNotify?.(
          !saveAsNew && activeThreadCode
            ? `Updated saved thread [${fallbackCode}] in Firestore`
            : `Thread saved to Firestore — 4-char code: ${fallbackCode} (copied)`,
          'success'
        );
        return;
      }
      setActiveThreadCode(data.thread.code);
      if (Array.isArray(data.threads)) {
        setSavedThreads(sortSavedThreadsTopFirst(data.threads, data.thread.code));
      }
      void saveGeminiThreadToFirestoreClient({
        code: data.thread.code,
        title: data.thread.title,
        model: geminiSelectedModel,
        codeControlEnabled: geminiCodeControl,
        includeContext: geminiIncludeContext,
        messages: geminiMessages,
      });
      setShowAgentInspector(true);
      setInspectorTab('threads');
      try {
        await navigator.clipboard.writeText(data.thread.code);
      } catch {}
      onNotify?.(
        !saveAsNew && activeThreadCode
          ? `Updated saved thread [${data.thread.code}]`
          : `Thread saved — 4-char code: ${data.thread.code} (copied)`,
        'success'
      );
    } catch {
      onNotify?.('Network error saving Gemini thread.', 'info');
    } finally {
      setSavingThread(false);
    }
  };

  const handleLoadGeminiThread = async (codeOverride?: string) => {
    const cleaned = String(codeOverride !== undefined ? codeOverride : threadCodeInput)
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    if (!/^[A-Z0-9]{4}$/.test(cleaned)) {
      setGeminiError('Enter a valid 4-character alphanumeric save code (e.g. A7K2).');
      return;
    }
    if (geminiStreaming || loadingThread) return;
    sound.playClick();
    setLoadingThread(true);
    setGeminiError(null);
    try {
      const res = await fetch(`/api/admin/gemini/threads/${encodeURIComponent(cleaned)}`, {
        headers: { 'x-novaos-admin': 'true' },
      });
      const data = await res.json().catch(() => ({}));
      let loaded: any = data?.thread;
      if (!res.ok || !loaded) {
        const firestoreThreads = await loadGeminiThreadsFromFirestoreClient().catch(() => []);
        const found = firestoreThreads.find((t) => t.code === cleaned);
        if (found) {
          loaded = found;
        }
      }
      if (!loaded) {
        const msg = `Thread code "${cleaned}" not found.`;
        setGeminiError(msg);
        onNotify?.(msg, 'info');
        return;
      }
      setGeminiMessages(Array.isArray(loaded.messages) ? loaded.messages : []);
      if (loaded.model) setGeminiSelectedModel(loaded.model);
      setGeminiCodeControl(loaded.codeControlEnabled !== false);
      setGeminiIncludeContext(Boolean(loaded.includeContext));
      setActiveThreadCode(loaded.code);
      setSavedThreads((prev) => sortSavedThreadsTopFirst(prev, loaded.code));
      if (codeOverride === undefined) {
        setThreadCodeInput('');
      }
      onNotify?.(`Loaded Gemini thread [${loaded.code}]`, 'success');
    } catch {
      onNotify?.('Network error loading Gemini thread.', 'info');
    } finally {
      setLoadingThread(false);
    }
  };

  const handleDeleteSavedThread = async (code: string) => {
    sound.playClick();
    try {
      await deleteGeminiThreadFromFirestoreClient(code);
      const res = await fetch(`/api/admin/gemini/threads/${encodeURIComponent(code)}`, {
        method: 'DELETE',
        headers: { 'x-novaos-admin': 'true' },
      });
      const data = await res.json().catch(() => ({}));
      const nextActive = activeThreadCode === code ? null : activeThreadCode;
      if (res.ok && Array.isArray(data.threads)) {
        setSavedThreads(sortSavedThreadsTopFirst(data.threads, nextActive));
      } else {
        const updatedList = await loadGeminiThreadsFromFirestoreClient().catch(() => []);
        setSavedThreads(
          sortSavedThreadsTopFirst(
            updatedList.map((t) => {
              const lastMsg = t.messages[t.messages.length - 1];
              return {
                code: t.code,
                title: t.title,
                model: t.model,
                messageCount: t.messages.length,
                preview: String(lastMsg?.text || '').replace(/\s+/g, ' ').trim().slice(0, 90),
                createdAt: t.createdAt,
                updatedAt: t.updatedAt,
              };
            }),
            nextActive
          )
        );
      }
      if (activeThreadCode === code) {
        setActiveThreadCode(null);
      }
      onNotify?.(`Deleted saved thread [${code}]`, 'info');
    } catch {}
  };

  const handleSendGeminiPrompt = async (promptOverride?: string) => {
    const text = (promptOverride !== undefined ? promptOverride : geminiInput).trim();
    if (!text || geminiStreaming) return;

    sound.playClick();
    setGeminiError(null);
    setGeminiLiveStatus('');
    if (promptOverride === undefined) {
      setGeminiInput('');
    }

    const userMsg: AdminChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text,
      createdAt: Date.now(),
    };
    const modelMsgId = `m_${Date.now() + 1}`;
    const placeholderModelMsg: AdminChatMessage = {
      id: modelMsgId,
      role: 'model',
      text: '',
      tools: [],
      modelUsed: geminiSelectedModel,
      createdAt: Date.now(),
    };

    const nextHistory = [...geminiMessages, userMsg];
    setGeminiMessages([...nextHistory, placeholderModelMsg]);
    setGeminiStreaming(true);

    try {
      const res = await fetch('/api/admin/gemini/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-novaos-admin': 'true',
        },
        body: JSON.stringify({
          model: geminiSelectedModel,
          codeControlEnabled: geminiCodeControl,
          messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
          includeContext: geminiIncludeContext,
          stream: true,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        const msg = errData.error || `Gemini request failed (${res.status})`;
        setGeminiError(msg);
        setGeminiMessages(nextHistory);
        return;
      }

      const reader = res.body?.getReader();
      if (!reader) {
        setGeminiError('Streaming response unavailable.');
        setGeminiMessages(nextHistory);
        return;
      }

      const decoder = new TextDecoder();
      let buffer = '';
      let accumulatedText = '';
      let touchedFiles = false;
      const collectedToolSteps: AdminToolExecutionStep[] = [];

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let splitIdx = buffer.indexOf('\n\n');
        while (splitIdx !== -1) {
          const frame = buffer.slice(0, splitIdx).trim();
          buffer = buffer.slice(splitIdx + 2);
          if (frame.startsWith('data:')) {
            const rawJson = frame.slice(5).trim();
            try {
              const parsed = JSON.parse(rawJson) as {
                type?: string;
                text?: string;
                error?: string;
                id?: string;
                name?: string;
                model?: string;
                argsSummary?: string;
                ok?: boolean;
                summary?: string;
                details?: string;
                filePath?: string;
                changeId?: string;
                diff?: string;
                filesModified?: string[];
              };

              if (parsed.type === 'error' || parsed.error) {
                setGeminiError(parsed.error || 'Gemini tool loop error.');
              } else if (parsed.type === 'status' && parsed.text) {
                setGeminiLiveStatus(parsed.text);
              } else if (parsed.type === 'tool_call' && parsed.id && parsed.name) {
                const newStep: AdminToolExecutionStep = {
                  id: parsed.id,
                  name: parsed.name,
                  argsSummary: parsed.argsSummary || '',
                  status: 'running',
                };
                collectedToolSteps.push(newStep);
                setGeminiMessages((prev) =>
                  prev.map((m) =>
                    m.id === modelMsgId
                      ? { ...m, tools: [...(m.tools || []), newStep] }
                      : m
                  )
                );
              } else if (parsed.type === 'tool_result' && parsed.id) {
                if (parsed.changeId) touchedFiles = true;
                for (let i = 0; i < collectedToolSteps.length; i++) {
                  if (collectedToolSteps[i].id === parsed.id) {
                    collectedToolSteps[i] = {
                      ...collectedToolSteps[i],
                      status: parsed.ok ? 'ok' : 'error',
                      summary: parsed.summary,
                      details: parsed.details,
                      filePath: parsed.filePath,
                      changeId: parsed.changeId,
                      diff: parsed.diff,
                    };
                  }
                }
                setGeminiMessages((prev) =>
                  prev.map((m) => {
                    if (m.id !== modelMsgId) return m;
                    const updatedTools = (m.tools || []).map((t) =>
                      t.id === parsed.id
                        ? {
                            ...t,
                            status: (parsed.ok ? 'ok' : 'error') as 'ok' | 'error',
                            summary: parsed.summary,
                            details: parsed.details,
                            filePath: parsed.filePath,
                            changeId: parsed.changeId,
                            diff: parsed.diff,
                          }
                        : t
                    );
                    return { ...m, tools: updatedTools };
                  })
                );
              } else if (
                (parsed.type === 'text' || !parsed.type) &&
                typeof parsed.text === 'string' &&
                parsed.text.length > 0
              ) {
                accumulatedText += parsed.text;
                setGeminiMessages((prev) =>
                  prev.map((m) => (m.id === modelMsgId ? { ...m, text: accumulatedText } : m))
                );
              } else if (parsed.type === 'done') {
                if (parsed.model) {
                  setGeminiMessages((prev) =>
                    prev.map((m) => (m.id === modelMsgId ? { ...m, modelUsed: parsed.model } : m))
                  );
                }
                if (Array.isArray(parsed.filesModified) && parsed.filesModified.length > 0) {
                  touchedFiles = true;
                }
              }
            } catch {
              // ignore malformed SSE chunk
            }
          }
          splitIdx = buffer.indexOf('\n\n');
        }
      }

      if (touchedFiles) {
        await loadGeminiWorkspaceState();
        setInspectorTab('changes');
      } else {
        await loadGeminiWorkspaceState();
      }

      if (!accumulatedText.trim() && collectedToolSteps.length === 0) {
        setGeminiMessages((prev) =>
          prev.filter((m) => m.id !== modelMsgId || m.text.length > 0 || (m.tools && m.tools.length > 0))
        );
      } else if (activeThreadCode) {
        // Keep active saved thread synchronized under its 4-character save code at top of list
        const finalMessages: AdminChatMessage[] = [
          ...nextHistory,
          {
            ...placeholderModelMsg,
            text: accumulatedText,
            tools: collectedToolSteps,
          },
        ];
        fetch('/api/admin/gemini/threads', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-novaos-admin': 'true',
          },
          body: JSON.stringify({
            code: activeThreadCode,
            model: geminiSelectedModel,
            codeControlEnabled: geminiCodeControl,
            includeContext: geminiIncludeContext,
            messages: finalMessages,
          }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((tData) => {
            if (tData?.threads) {
              setSavedThreads(sortSavedThreadsTopFirst(tData.threads, activeThreadCode));
            }
          })
          .catch(() => {});
      }
    } catch {
      setGeminiError('Network error communicating with Gemini coding agent.');
      setGeminiMessages(nextHistory);
    } finally {
      setGeminiStreaming(false);
      setGeminiLiveStatus('');
    }
  };

  const handleUnlockE2eeChannel = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = e2eePassphraseDraft.trim();
    if (cleaned.length < 4) {
      setE2eeError('Enter a shared secret passphrase of at least 4 characters.');
      return;
    }
    sound.playNotification();
    setE2eeError(null);
    setE2eePassphrase(cleaned);
    setE2eePassphraseDraft('');
    onNotify?.(`Unlocked E2EE channel #${e2eeChannel}`, 'success');
  };

  const handleLockE2eeChannel = () => {
    sound.playClick();
    setE2eePassphrase('');
    setE2eeFingerprint('');
    setE2eeError(null);
    onNotify?.('Locked Admin E2EE channel key in memory', 'info');
  };

  const handleSendEncryptedMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = e2eeDraft.trim();
    if (!text || e2eeBusy) return;
    if (!e2eePassphrase) {
      setE2eeError('Unlock the channel with a shared E2EE passphrase before sending.');
      return;
    }
    setE2eeBusy(true);
    setE2eeError(null);
    sound.playClick();
    try {
      const envelope = await encryptAdminMessage(e2eePassphrase, e2eeChannel, {
        author: adminUsername,
        text,
        sentAt: Date.now(),
      });
      const res = await fetch('/api/admin/encrypted-messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-novaos-admin': 'true',
        },
        body: JSON.stringify(envelope),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setE2eeError(err.error || 'Failed to store encrypted packet.');
        return;
      }
      setE2eeDraft('');
      await loadEncryptedPackets();
    } catch (err: any) {
      setE2eeError(err?.message || 'Failed to encrypt message.');
    } finally {
      setE2eeBusy(false);
    }
  };

  const handleDeleteEncryptedPacket = async (id: string) => {
    sound.playClick();
    const res = await fetch(`/api/admin/encrypted-messages/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'x-novaos-admin': 'true' },
    });
    if (res.ok) {
      await loadEncryptedPackets();
    }
  };

  const handlePurgeEncryptedChannel = async () => {
    if (!e2eeConfirmPurge) {
      setE2eeConfirmPurge(true);
      return;
    }
    sound.playNotification();
    setE2eeConfirmPurge(false);
    const res = await fetch(
      `/api/admin/encrypted-messages?channel=${encodeURIComponent(e2eeChannel)}`,
      {
        method: 'DELETE',
        headers: { 'x-novaos-admin': 'true' },
      }
    );
    if (res.ok) {
      await loadEncryptedPackets();
      onNotify?.(`Purged encrypted packets in #${e2eeChannel}`, 'info');
    }
  };

  const filteredTickets = useMemo(() => {
    const list = overview?.support.requests || [];
    const q = supportSearch.trim().toLowerCase();
    return list.filter((r) => {
      if (supportFilter !== 'all' && r.status !== supportFilter) return false;
      if (q) {
        const hay = `${r.id} ${r.username} ${r.contactEmail} ${r.category} ${r.subject} ${r.message}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [overview, supportFilter, supportSearch]);

  const filteredFiles = useMemo(() => {
    const list = overview?.share.files || [];
    const q = vaultSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((f) =>
      `${f.name} ${f.shareCode} ${f.category}`.toLowerCase().includes(q)
    );
  }, [overview, vaultSearch]);

  if (!isAdmin) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-slate-950 p-6 text-slate-200 select-none">
        <div className="max-w-sm w-full bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-3 text-center">
          <Lock className="w-8 h-8 text-amber-400 mx-auto" />
          <h2 className="text-sm font-bold text-white">Administrator Rights Required</h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            This dashboard is restricted to authenticated administrators authorized via <span className="font-mono text-slate-200">Settings → Admin Settings → Bureaucrat Settings</span>.
          </p>
        </div>
      </div>
    );
  }

  const filteredPersonalUsers = useMemo(() => {
    const list = personalData?.users || [];
    const q = personalSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((u) => {
      const hay = [
        u.username,
        u.clientId,
        u.ipAddress,
        u.emails.join(' '),
        u.location?.city,
        u.location?.region,
        u.location?.country,
        u.location?.timezone,
        u.platform,
        u.language,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [personalData, personalSearch]);

  const filteredPersonalEmails = useMemo(() => {
    const list = personalData?.emails || [];
    const q = personalSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((e) =>
      `${e.email} ${e.username} ${e.clientId} ${e.source} ${e.subject || ''}`.toLowerCase().includes(q)
    );
  }, [personalData, personalSearch]);

  const filteredPersonalLocations = useMemo(() => {
    const list = personalData?.locations || [];
    const q = personalSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((l) =>
      `${l.username} ${l.clientId} ${l.ipAddress} ${l.location.city} ${l.location.region} ${l.location.country} ${l.location.timezone}`
        .toLowerCase()
        .includes(q)
    );
  }, [personalData, personalSearch]);

  const navItems: { id: AdminSection; label: string; icon: React.FC<{ className?: string }>; badge?: number }[] = [
    {
      id: 'gemini',
      label: 'AI Threads & Gemini',
      icon: Bot,
      badge: savedThreads.length,
    },
    { id: 'sudo', label: '$Sudo AI', icon: Zap },
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    {
      id: 'users',
      label: 'Global Users',
      icon: Users,
      badge: globalUserCountBadge || personalData?.stats.totalUsers || 0,
    },
    {
      id: 'traffic',
      label: 'Web Traffic',
      icon: Globe,
      badge: trafficData?.stats.todayRequests || 0,
    },
    { id: 'shop', label: 'Shop & Restocks', icon: Store },
    {
      id: 'personal',
      label: 'Personal Data',
      icon: Users,
      badge: personalData?.stats.totalUsers || 0,
    },
    { id: 'encrypted', label: 'Encrypted Comms', icon: LockKeyhole },
    {
      id: 'support',
      label: 'Support Requests',
      icon: Inbox,
      badge: overview?.support.counts.open || 0,
    },
    { id: 'vault', label: 'Nova Share Vault', icon: FolderArchive },
    { id: 'messages', label: 'Messages & Users', icon: MessageSquare },
    { id: 'security', label: 'Security & Session', icon: Shield },
  ];

  const sectionTitle =
    navItems.find((n) => n.id === section)?.label || 'Overview';

  const usedPct =
    overview && overview.share.maxBytes > 0
      ? Math.min(100, (overview.share.totalBytes / overview.share.maxBytes) * 100)
      : 0;

  return (
    <div className="flex h-full w-full bg-slate-950 text-slate-100 overflow-hidden select-none">
      {/* Left Sidebar Navigation */}
      <aside className="w-52 shrink-0 bg-slate-950 border-r border-slate-800 flex flex-col justify-between">
        <div className="p-3 space-y-4">
          <div className="px-2.5 py-2 flex items-center gap-2.5 border-b border-slate-800 pb-3">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate">Admin Console</div>
              <div className="text-[11px] text-slate-400 truncate">{adminUsername}</div>
            </div>
          </div>

          <nav className="space-y-1" aria-label="Admin Dashboard Navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    sound.playClick();
                    setSection(item.id);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-slate-900 text-white border border-slate-800'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/50 border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-amber-400' : 'text-slate-500'}`} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span className="font-mono tabular-nums text-[11px] font-semibold text-amber-400 shrink-0">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-3 border-t border-slate-800 text-[11px] text-slate-400 space-y-1">
          <div className="flex items-center justify-between">
            <span>Server Uptime</span>
            <span className="font-mono tabular-nums text-slate-200">
              {overview ? formatUptime(overview.uptimeSeconds) : '—'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>Role</span>
            <span className="text-amber-400 font-semibold">Super Admin</span>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Bar Contract: Breadcrumb on left + at most 2 actions on right */}
        <header className="h-12 px-5 border-b border-slate-800 bg-slate-950 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2 text-xs min-w-0">
            <span className="text-slate-400 whitespace-nowrap">Admin Dashboard</span>
            <span className="text-slate-600" aria-hidden="true">/</span>
            <span className="font-semibold text-white truncate">{sectionTitle}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => loadOverview(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleRevokeAdmin}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-rose-950/60 border border-slate-800 hover:border-rose-900 text-xs font-medium text-rose-300 whitespace-nowrap shrink-0 transition-colors"
            >
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Lock Admin</span>
            </button>
          </div>
        </header>

        {/* Scrollable Workspace Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-950/50 border border-rose-900 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          {section === 'overview' && (
            <div className="space-y-5">
              {/* 4-Column Metric Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400">Open Support Requests</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-white">
                    {overview?.support.counts.open ?? 0}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {overview?.support.counts.total ?? 0} total tickets
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400">Nova Share Vault</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-white">
                    {overview ? formatBytes(overview.share.totalBytes) : '0 B'}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {overview?.share.files.length ?? 0} files · 2.00 TB quota
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400">Registered Usernames</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-white">
                    {overview?.messages.stats.registeredUsers ?? 0}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {overview?.messages.stats.onlinePeers ?? 0} online now
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400">Channels &amp; DM Threads</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-white">
                    {overview?.messages.stats.totalRooms ?? 0}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {overview?.messages.stats.totalMessages ?? 0} messages stored
                  </div>
                </div>
              </div>

              {/* Quick Admin Controls */}
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-bold text-white">Administrator Actions</h3>
                  <p className="text-[11px] text-slate-400">
                    Direct moderation controls across Support, Nova Share, and Nova Messages.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSection('gemini');
                      setShowAgentInspector(true);
                      setInspectorTab('threads');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                  >
                    AI Threads &amp; Gemini ({savedThreads.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('sudo')}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                  >
                    $Sudo AI Console
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('users')}
                    className="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-600 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                  >
                    Global Users &amp; Blocks
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('traffic')}
                    className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                  >
                    Web Traffic (Sorted by Day)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('shop')}
                    className="px-3 py-1.5 rounded-lg bg-[#5433EB] hover:bg-[#4323D8] text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                  >
                    Shop Restocks &amp; Modes
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('personal')}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                  >
                    Personal Data &amp; Locations
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('encrypted')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                  >
                    Encrypted Comms
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('support')}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                  >
                    Answer Support Requests
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('vault')}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 whitespace-nowrap shrink-0 transition-colors"
                  >
                    Manage Vault Files
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('messages')}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 whitespace-nowrap shrink-0 transition-colors"
                  >
                    Inspect Users &amp; DMs
                  </button>
                </div>
              </div>

              {/* Recent Support Requests Table */}
              <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
                  <h3 className="text-xs font-bold text-white">Recent Support Requests</h3>
                  <button
                    type="button"
                    onClick={() => setSection('support')}
                    className="text-xs text-sky-400 hover:underline whitespace-nowrap"
                  >
                    Open Full Queue →
                  </button>
                </div>
                {!overview || overview.support.requests.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    No support requests have been submitted yet.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-800">
                    {overview.support.requests.slice(0, 5).map((r) => (
                      <div
                        key={r.id}
                        className="px-4 py-2.5 flex items-center justify-between gap-4 hover:bg-slate-950/60 transition-colors text-xs"
                      >
                        <div className="min-w-0 flex items-center gap-3">
                          <span className="font-mono text-sky-300 tabular-nums shrink-0">{r.id}</span>
                          <span className="font-medium text-white truncate">{r.subject}</span>
                          <span className="text-slate-500 truncate hidden sm:inline">
                            {r.username} · {r.category}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span
                            className={`text-[11px] font-semibold capitalize ${
                              r.status === 'answered'
                                ? 'text-emerald-400'
                                : r.status === 'closed'
                                ? 'text-slate-400'
                                : 'text-amber-400'
                            }`}
                          >
                            {r.status}
                          </span>
                          <button
                            type="button"
                            onClick={() => setSection('support')}
                            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 whitespace-nowrap"
                          >
                            Review
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {section === 'gemini' && (
            <div className="flex flex-col h-[calc(100vh-140px)] min-h-[440px] max-h-[760px] rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
              {/* Top Control Strip */}
              <div className="px-4 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2.5 bg-slate-950">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
                    <Bot className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-bold text-white flex-wrap">
                      <span>Gemini AI</span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <select
                        value={geminiSelectedModel}
                        disabled={geminiStreaming}
                        onChange={(e) => setGeminiSelectedModel(e.target.value)}
                        aria-label="Gemini Model"
                        className="bg-slate-900 border border-slate-800 rounded px-2 py-0.5 font-mono text-[11px] font-medium text-sky-300 outline-none"
                      >
                        {geminiStatus.models.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                      {activeThreadCode && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(activeThreadCode);
                              setCopiedThreadCode(activeThreadCode);
                              setTimeout(() => setCopiedThreadCode(null), 1500);
                            } catch {}
                          }}
                          title="Copy active 4-char thread save code"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-violet-950/80 border border-violet-700/70 text-[10px] font-mono font-bold text-violet-200 hover:bg-violet-900/70 transition-colors"
                        >
                          <span>CODE: {activeThreadCode}</span>
                          {copiedThreadCode === activeThreadCode ? (
                            <Check className="w-2.5 h-2.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-2.5 h-2.5 text-violet-300" />
                          )}
                        </button>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {geminiStatus.configured
                        ? `${geminiStatus.models.find((m) => m.id === geminiSelectedModel)?.label || 'Gemini Flash-Lite'} · ${
                            geminiCodeControl
                              ? 'Workspace code control & testing active'
                              : 'Read-only workspace inspection'
                          }`
                        : 'Configure GEMINI_API_KEY in Settings > Secrets to enable replies'}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={geminiStreaming}
                    onClick={() => {
                      sound.playClick();
                      setGeminiCodeControl((v) => !v);
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      geminiCodeControl
                        ? 'bg-emerald-950/70 border-emerald-700 text-emerald-200 hover:bg-emerald-900/70'
                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
                    }`}
                  >
                    {geminiCodeControl ? (
                      <FileCode2 className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Lock className="w-3.5 h-3.5 text-slate-400" />
                    )}
                    <span>{geminiCodeControl ? 'Code Control: ON' : 'Code Control: OFF'}</span>
                  </button>

                  <label className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-[11px] text-slate-300 cursor-pointer whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={geminiIncludeContext}
                      onChange={(e) => setGeminiIncludeContext(e.target.checked)}
                      className="rounded border-slate-700 bg-slate-950 text-sky-500"
                    />
                    <span>Telemetry</span>
                  </label>

                  {geminiMessages.length > 0 && (
                    <button
                      type="button"
                      disabled={geminiStreaming || savingThread}
                      onClick={() => handleSaveGeminiThread(false)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-600 disabled:opacity-40 text-[11px] font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Bookmark className="w-3.5 h-3.5" />
                      <span>
                        {savingThread
                          ? 'Saving...'
                          : activeThreadCode
                          ? `Update ${activeThreadCode}`
                          : 'Save Code'}
                      </span>
                    </button>
                  )}

                  {activeThreadCode && geminiMessages.length > 0 && (
                    <button
                      type="button"
                      disabled={geminiStreaming || savingThread}
                      onClick={() => handleSaveGeminiThread(true)}
                      title="Save a separate copy with a brand-new 4-character code"
                      className="px-2 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 disabled:opacity-40 text-[11px] text-slate-200 whitespace-nowrap"
                    >
                      New Code
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      sound.playClick();
                      setShowAgentInspector((v) => !v);
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                      showAgentInspector
                        ? 'bg-sky-950/60 border-sky-700 text-sky-200'
                        : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white'
                    }`}
                  >
                    <FlaskConical className="w-3.5 h-3.5" />
                    <span>Inspector ({savedThreads.length} saved)</span>
                  </button>

                  {geminiMessages.length > 0 && (
                    <button
                      type="button"
                      disabled={geminiStreaming}
                      onClick={() => {
                        sound.playClick();
                        setGeminiMessages([]);
                        setActiveThreadCode(null);
                        setGeminiError(null);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 disabled:opacity-40 text-[11px] text-slate-300 whitespace-nowrap"
                    >
                      Clear Chat
                    </button>
                  )}
                </div>
              </div>

              {/* Quick 4-Char Save Code Load Bar */}
              <div className="px-4 py-2 border-b border-slate-800 bg-slate-900/75 flex flex-wrap items-center justify-between gap-2">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleLoadGeminiThread();
                  }}
                  className="flex items-center gap-2"
                >
                  <KeyRound className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                  <span className="text-[11px] font-medium text-slate-400 whitespace-nowrap">
                    Thread Code:
                  </span>
                  <input
                    type="text"
                    maxLength={4}
                    value={threadCodeInput}
                    onChange={(e) =>
                      setThreadCodeInput(
                        e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4)
                      )
                    }
                    placeholder="A7K2"
                    aria-label="4-character thread save code"
                    className="w-20 px-2 py-1 rounded-md bg-slate-950 border border-slate-800 focus:border-violet-500 text-center font-mono text-xs font-bold tracking-widest text-white uppercase outline-none"
                  />
                  <button
                    type="submit"
                    disabled={loadingThread || geminiStreaming || threadCodeInput.trim().length !== 4}
                    className="px-2.5 py-1 rounded-md bg-violet-700 hover:bg-violet-600 disabled:opacity-40 text-[11px] font-semibold text-white whitespace-nowrap transition-colors"
                  >
                    {loadingThread ? 'Loading...' : 'Load'}
                  </button>
                </form>

                {savedThreads.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                    <span className="text-slate-500 font-medium">Saved:</span>
                    {savedThreads.slice(0, 4).map((t) => (
                      <button
                        key={t.code}
                        type="button"
                        disabled={geminiStreaming || loadingThread}
                        onClick={() => void handleLoadGeminiThread(t.code)}
                        title={`${t.title} (${t.messageCount} msgs)`}
                        className={`px-2 py-0.5 rounded font-mono text-[11px] font-bold border transition-colors ${
                          activeThreadCode === t.code
                            ? 'bg-violet-700 border-violet-500 text-white'
                            : 'bg-slate-950 border-slate-800 text-violet-300 hover:border-violet-600'
                        }`}
                      >
                        {t.code}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setShowAgentInspector(true);
                        setInspectorTab('threads');
                      }}
                      className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-medium whitespace-nowrap"
                    >
                      All ({savedThreads.length})
                    </button>
                  </div>
                )}
              </div>

              {geminiError && (
                <div className="mx-4 mt-3 px-3 py-2 rounded-lg bg-rose-950/60 border border-rose-800 text-xs text-rose-200">
                  {geminiError}
                </div>
              )}

              {/* Split Workspace: Main Chat + Right Testing & Changes Inspector */}
              <div className="flex-1 flex min-h-0 overflow-hidden">
                {/* Left / Main Chat Column */}
                <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
                  <div ref={geminiScrollRef} className="flex-1 overflow-y-auto p-4 space-y-3 select-text">
                    {geminiMessages.length === 0 ? (
                      <div className="h-full flex flex-col items-center justify-center text-center max-w-xl mx-auto space-y-4 py-4">
                        <div className="space-y-1">
                          <h3 className="text-sm font-bold text-white">
                            Gemini Flash-Lite Live AI
                          </h3>
                          <p className="text-xs text-slate-400 leading-relaxed">
                            Ask anything—general questions, writing, brainstorming, debugging, or instruct Gemini to inspect NovaOS files, build features, and run real tests.
                          </p>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full">
                          {[
                            'Help me brainstorm 3 creative mini-apps or tools we could build next.',
                            'Explain how public-key cryptography and ECDH P-521 key exchange work.',
                            'Run typecheck and the automated test suite, then report the results.',
                            'Inspect TerminalApp.tsx and add a new "uptime" command, then verify with typecheck.',
                          ].map((starter) => (
                            <button
                              key={starter}
                              type="button"
                              onClick={() => handleSendGeminiPrompt(starter)}
                              className="p-3 rounded-lg bg-slate-950 hover:bg-slate-800/80 border border-slate-800 text-left text-xs text-slate-300 hover:text-white transition-colors"
                            >
                              {starter}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      geminiMessages.map((msg) => (
                        <div
                          key={msg.id}
                          className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-xs space-y-2 border ${
                              msg.role === 'user'
                                ? 'bg-sky-600/20 border-sky-500/40 text-slate-100'
                                : 'bg-slate-950 border-slate-800 text-slate-200'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-4 text-[10px] text-slate-400">
                              <span className="font-semibold">
                                {msg.role === 'user'
                                  ? `Admin (${adminUsername})`
                                  : msg.modelUsed || geminiSelectedModel}
                              </span>
                              <div className="flex items-center gap-2">
                                <span className="font-mono tabular-nums">{formatTime(msg.createdAt)}</span>
                                {msg.role === 'model' && msg.text && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        await navigator.clipboard.writeText(msg.text);
                                        setCopiedChatId(msg.id);
                                        setTimeout(() => setCopiedChatId(null), 1500);
                                      } catch {}
                                    }}
                                    className="text-slate-400 hover:text-white"
                                    title="Copy response"
                                  >
                                    {copiedChatId === msg.id ? (
                                      <Check className="w-3 h-3 text-emerald-400" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Tool Execution Steps */}
                            {msg.role === 'model' && msg.tools && msg.tools.length > 0 && (
                              <div className="space-y-1.5 border-y border-slate-800 py-2">
                                <div className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
                                  <Wrench className="w-3 h-3 text-sky-400" />
                                  <span className="tabular-nums">
                                    Executed {msg.tools.length} tool step{msg.tools.length === 1 ? '' : 's'}
                                  </span>
                                </div>
                                {msg.tools.map((step) => {
                                  const isExpanded = Boolean(expandedToolIds[step.id]);
                                  const hasExpandable = Boolean(step.diff || step.details);
                                  return (
                                    <div
                                      key={step.id}
                                      className="rounded-lg bg-slate-900 border border-slate-800 overflow-hidden"
                                    >
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (!hasExpandable) return;
                                          setExpandedToolIds((prev) => ({
                                            ...prev,
                                            [step.id]: !prev[step.id],
                                          }));
                                        }}
                                        className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left text-[11px] hover:bg-slate-800/60 transition-colors"
                                      >
                                        <div className="flex items-center gap-1.5 min-w-0">
                                          {hasExpandable ? (
                                            isExpanded ? (
                                              <ChevronDown className="w-3 h-3 text-slate-500 shrink-0" />
                                            ) : (
                                              <ChevronRight className="w-3 h-3 text-slate-500 shrink-0" />
                                            )
                                          ) : null}
                                          <span className="font-mono font-semibold text-sky-300 shrink-0">
                                            {step.name}
                                          </span>
                                          <span className="font-mono text-slate-400 truncate">
                                            {step.argsSummary}
                                          </span>
                                        </div>
                                        <span
                                          className={`font-mono text-[10px] font-semibold shrink-0 ${
                                            step.status === 'ok'
                                              ? 'text-emerald-400'
                                              : step.status === 'error'
                                              ? 'text-rose-400'
                                              : 'text-amber-400'
                                          }`}
                                        >
                                          {step.status === 'running'
                                            ? 'RUNNING'
                                            : step.status === 'ok'
                                            ? 'OK'
                                            : 'FAILED'}
                                        </span>
                                      </button>
                                      {step.summary && (
                                        <div className="px-2.5 pb-1.5 text-[11px] text-slate-300 font-mono">
                                          {step.summary}
                                        </div>
                                      )}
                                      {isExpanded && (step.diff || step.details) && (
                                        <pre className="px-2.5 py-2 border-t border-slate-800 bg-slate-950 font-mono text-[10px] text-slate-300 overflow-x-auto max-h-48 whitespace-pre-wrap">
                                          {step.diff || step.details}
                                        </pre>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            <div className="whitespace-pre-wrap leading-relaxed">
                              {msg.text ||
                                (geminiStreaming
                                  ? geminiLiveStatus || 'Working...'
                                  : '')}
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Live Activity Strip + Prompt Form */}
                  {geminiStreaming && geminiLiveStatus && (
                    <div className="px-4 py-1.5 border-t border-slate-800 bg-slate-900/90 text-[11px] font-mono text-sky-300 flex items-center gap-2">
                      <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
                      <span className="truncate">{geminiLiveStatus}</span>
                    </div>
                  )}

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleSendGeminiPrompt();
                    }}
                    className="p-3 border-t border-slate-800 bg-slate-950 flex items-end gap-2"
                  >
                    <textarea
                      rows={2}
                      value={geminiInput}
                      onChange={(e) => setGeminiInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          handleSendGeminiPrompt();
                        }
                      }}
                      placeholder={
                        geminiCodeControl
                          ? 'Ask Gemini anything — general AI chat, coding help, or build & test NovaOS features...'
                          : 'Ask Gemini anything (read-only workspace mode)...'
                      }
                      className="flex-1 bg-slate-900 border border-slate-800 focus:border-sky-500 rounded-lg px-3 py-2 text-xs text-white outline-none resize-none"
                    />
                    <button
                      type="submit"
                      disabled={!geminiInput.trim() || geminiStreaming}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{geminiStreaming ? 'Running...' : 'Send'}</span>
                    </button>
                  </form>
                </div>

                {/* Right Collapsible Saved Threads, Testing & Code Changes Inspector */}
                {showAgentInspector && (
                  <aside className="w-80 lg:w-96 shrink-0 border-l border-slate-800 bg-slate-950 flex flex-col overflow-hidden">
                    <div className="p-2 border-b border-slate-800 flex items-center gap-1 bg-slate-900/60">
                      <button
                        type="button"
                        onClick={() => setInspectorTab('threads')}
                        className={`flex-1 flex items-center justify-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium whitespace-nowrap tabular-nums transition-colors ${
                          inspectorTab === 'threads'
                            ? 'bg-slate-800 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Bookmark className="w-3.5 h-3.5 text-violet-400" />
                        <span>Threads ({savedThreads.length})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setInspectorTab('testing')}
                        className={`flex-1 flex items-center justify-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                          inspectorTab === 'testing'
                            ? 'bg-slate-800 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <FlaskConical className="w-3.5 h-3.5" />
                        <span>Testing</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setInspectorTab('changes')}
                        className={`flex-1 flex items-center justify-center gap-1 px-2 py-1.5 rounded-md text-xs font-medium whitespace-nowrap tabular-nums transition-colors ${
                          inspectorTab === 'changes'
                            ? 'bg-slate-800 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <History className="w-3.5 h-3.5" />
                        <span>Changes ({aiChanges.length})</span>
                      </button>
                    </div>

                    {inspectorTab === 'threads' ? (
                      <div className="flex-1 overflow-y-auto p-3 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-slate-400">
                            4-Char Alphanumeric Save Codes
                          </span>
                          <button
                            type="button"
                            disabled={geminiMessages.length === 0 || geminiStreaming || savingThread}
                            onClick={() => handleSaveGeminiThread(false)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-violet-700 hover:bg-violet-600 disabled:opacity-40 text-[11px] font-semibold text-white whitespace-nowrap"
                          >
                            <Bookmark className="w-3 h-3" />
                            <span>
                              {activeThreadCode ? `Update ${activeThreadCode}` : 'Generate Code'}
                            </span>
                          </button>
                        </div>

                        {savedThreads.length === 0 ? (
                          <div className="p-4 rounded-lg bg-slate-900 border border-slate-800 text-center space-y-1.5">
                            <div className="text-xs font-medium text-slate-300">
                              No saved Gemini threads yet
                            </div>
                            <p className="text-[11px] text-slate-500 leading-relaxed">
                              Start a conversation and click <span className="text-slate-300 font-semibold">Save Code</span> to generate a 4-character alphanumeric resume code.
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {savedThreads.map((t) => {
                              const isActive = activeThreadCode === t.code;
                              return (
                                <div
                                  key={t.code}
                                  className={`p-2.5 rounded-lg border text-[11px] space-y-2 transition-colors ${
                                    isActive
                                      ? 'bg-violet-950/35 border-violet-700/70'
                                      : 'bg-slate-900 border-slate-800'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        try {
                                          await navigator.clipboard.writeText(t.code);
                                          setCopiedThreadCode(t.code);
                                          setTimeout(() => setCopiedThreadCode(null), 1500);
                                        } catch {}
                                      }}
                                      title="Copy 4-char code"
                                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-slate-950 border border-slate-700 font-mono text-xs font-bold tracking-widest text-violet-300 hover:border-violet-500"
                                    >
                                      <span>{t.code}</span>
                                      {copiedThreadCode === t.code ? (
                                        <Check className="w-3 h-3 text-emerald-400" />
                                      ) : (
                                        <Copy className="w-3 h-3 text-slate-400" />
                                      )}
                                    </button>
                                    <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                                      {t.messageCount} msg{t.messageCount === 1 ? '' : 's'} · {formatTime(t.updatedAt)}
                                    </span>
                                  </div>

                                  <div className="font-semibold text-slate-200 line-clamp-1">
                                    {t.title}
                                  </div>
                                  {t.preview && (
                                    <div className="text-slate-400 line-clamp-2 text-[10px] leading-snug">
                                      {t.preview}
                                    </div>
                                  )}

                                  <div className="flex items-center justify-between gap-2 pt-0.5">
                                    <span className="font-mono text-[10px] text-sky-400/90 truncate">
                                      {t.model}
                                    </span>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        disabled={geminiStreaming || loadingThread}
                                        onClick={() => void handleLoadGeminiThread(t.code)}
                                        className="px-2.5 py-1 rounded bg-violet-700 hover:bg-violet-600 disabled:opacity-40 text-[10px] font-semibold text-white whitespace-nowrap"
                                      >
                                        {isActive ? 'Reload' : 'Load'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleDeleteSavedThread(t.code)}
                                        className="p-1 rounded bg-slate-800 hover:bg-rose-950/70 text-slate-400 hover:text-rose-300"
                                        title={`Delete ${t.code}`}
                                      >
                                        <Trash2 className="w-3 h-3" />
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ) : inspectorTab === 'testing' ? (
                      <div className="flex-1 overflow-y-auto p-3 space-y-3">
                        {/* Quick Verification Buttons */}
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-semibold text-slate-400">
                            Verification Suite
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            <button
                              type="button"
                              disabled={Boolean(runningTestKind)}
                              onClick={() => handleRunWorkspaceTest('typecheck')}
                              className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 disabled:opacity-40 text-[11px] font-medium text-slate-200 whitespace-nowrap"
                            >
                              <Play className="w-3 h-3 text-sky-400" />
                              <span>Typecheck</span>
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(runningTestKind)}
                              onClick={() => handleRunWorkspaceTest('suite')}
                              className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 disabled:opacity-40 text-[11px] font-medium text-slate-200 whitespace-nowrap"
                            >
                              <FlaskConical className="w-3 h-3 text-emerald-400" />
                              <span>Test Suite</span>
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(runningTestKind)}
                              onClick={() => handleRunWorkspaceTest('build')}
                              className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 disabled:opacity-40 text-[11px] font-medium text-slate-200 whitespace-nowrap"
                            >
                              <Terminal className="w-3 h-3 text-amber-400" />
                              <span>Vite Build</span>
                            </button>
                          </div>
                        </div>

                        {/* Specific Test File & HTTP Probe */}
                        <div className="space-y-2 pt-2 border-t border-slate-800">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={customTestFileInput}
                              onChange={(e) => setCustomTestFileInput(e.target.value)}
                              placeholder="tests/novaos.core.test.ts"
                              className="flex-1 min-w-0 bg-slate-900 border border-slate-800 focus:border-emerald-500 rounded-md px-2 py-1 text-[11px] font-mono text-white outline-none"
                            />
                            <button
                              type="button"
                              disabled={Boolean(runningTestKind) || !customTestFileInput.trim()}
                              onClick={() =>
                                handleRunWorkspaceTest('test_file', customTestFileInput.trim())
                              }
                              className="px-2.5 py-1 rounded-md bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-[11px] font-semibold text-white whitespace-nowrap shrink-0"
                            >
                              Run File
                            </button>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={probePathInput}
                              onChange={(e) => setProbePathInput(e.target.value)}
                              placeholder="/api/admin/overview"
                              className="flex-1 min-w-0 bg-slate-900 border border-slate-800 focus:border-sky-500 rounded-md px-2 py-1 text-[11px] font-mono text-white outline-none"
                            />
                            <button
                              type="button"
                              disabled={Boolean(runningTestKind) || !probePathInput.trim()}
                              onClick={() =>
                                handleRunWorkspaceTest('http_probe', probePathInput.trim())
                              }
                              className="px-2.5 py-1 rounded-md bg-sky-700 hover:bg-sky-600 disabled:opacity-40 text-[11px] font-semibold text-white whitespace-nowrap shrink-0"
                            >
                              Probe API
                            </button>
                          </div>
                        </div>

                        {/* Test Output Feed */}
                        <div className="space-y-2 pt-2 border-t border-slate-800">
                          <div className="flex items-center justify-between text-[11px] text-slate-400">
                            <span className="font-semibold">Recent Test Runs</span>
                            {runningTestKind && (
                              <span className="font-mono text-sky-400">Running {runningTestKind}...</span>
                            )}
                          </div>

                          {testRuns.length === 0 ? (
                            <div className="p-4 rounded-lg bg-slate-900 border border-slate-800 text-center space-y-2">
                              <div className="text-xs text-slate-400">
                                No test runs recorded yet.
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRunWorkspaceTest('suite')}
                                className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-[11px] font-semibold text-white whitespace-nowrap"
                              >
                                Run Initial Suite
                              </button>
                            </div>
                          ) : (
                            testRuns.map((run) => (
                              <div
                                key={run.id}
                                className="rounded-lg bg-slate-900 border border-slate-800 overflow-hidden text-[11px]"
                              >
                                <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 border-b border-slate-800">
                                  <span className="inline-flex items-center gap-1.5 font-semibold min-w-0">
                                    {run.ok ? (
                                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                    ) : (
                                      <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                                    )}
                                    <span className={run.ok ? 'text-emerald-300' : 'text-rose-300'}>
                                      {run.ok ? 'PASS' : 'FAIL'}
                                    </span>
                                    <span className="font-mono text-slate-300 truncate">
                                      {run.command}
                                    </span>
                                  </span>
                                  <span className="font-mono text-slate-400 tabular-nums shrink-0">
                                    {run.durationMs}ms
                                  </span>
                                </div>
                                <pre className="p-2 bg-slate-950 font-mono text-[10px] text-slate-300 overflow-x-auto max-h-40 whitespace-pre-wrap select-text">
                                  {run.output}
                                </pre>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span className="font-semibold">AI Code Change Audit</span>
                          {aiChanges.length > 0 && (
                            <button
                              type="button"
                              onClick={handleClearAiChangeHistory}
                              className="text-slate-400 hover:text-rose-300 transition-colors"
                            >
                              Clear Log
                            </button>
                          )}
                        </div>

                        {aiChanges.length === 0 ? (
                          <div className="p-4 rounded-lg bg-slate-900 border border-slate-800 text-center space-y-1.5">
                            <div className="text-xs font-medium text-slate-300">
                              No AI file modifications yet
                            </div>
                            <p className="text-[11px] text-slate-500">
                              Every file created, edited, or deleted by the chatbot appears here with diffs and one-click Revert.
                            </p>
                          </div>
                        ) : (
                          aiChanges.map((chg) => {
                            const openDiff = Boolean(expandedChangeIds[chg.id]);
                            return (
                              <div
                                key={chg.id}
                                className="rounded-lg bg-slate-900 border border-slate-800 overflow-hidden text-[11px]"
                              >
                                <div className="p-2.5 space-y-1.5">
                                  <div className="flex items-start justify-between gap-2">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedChangeIds((prev) => ({
                                          ...prev,
                                          [chg.id]: !prev[chg.id],
                                        }))
                                      }
                                      className="flex items-center gap-1.5 min-w-0 text-left hover:text-white"
                                    >
                                      {openDiff ? (
                                        <ChevronDown className="w-3 h-3 text-slate-500 shrink-0" />
                                      ) : (
                                        <ChevronRight className="w-3 h-3 text-slate-500 shrink-0" />
                                      )}
                                      <span className="font-mono font-semibold text-sky-300 truncate">
                                        {chg.filePath}
                                      </span>
                                    </button>
                                    <span className="font-mono tabular-nums shrink-0 text-[10px]">
                                      <span className="text-emerald-400">+{chg.addedLines}</span>
                                      {' / '}
                                      <span className="text-rose-400">-{chg.removedLines}</span>
                                    </span>
                                  </div>

                                  <div className="text-slate-300 leading-snug">{chg.summary}</div>

                                  <div className="flex items-center justify-between gap-2 pt-1">
                                    <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                                      {chg.action.toUpperCase()} · {formatTime(chg.createdAt)}
                                    </span>
                                    {chg.reverted ? (
                                      <span className="text-[10px] font-semibold text-amber-300">
                                        Reverted
                                      </span>
                                    ) : (
                                      <button
                                        type="button"
                                        disabled={revertingChangeId === chg.id}
                                        onClick={() => handleRevertAiChange(chg.id)}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-rose-950/70 border border-slate-700 hover:border-rose-800 text-[10px] font-medium text-slate-200 whitespace-nowrap"
                                      >
                                        <RotateCcw className="w-3 h-3" />
                                        <span>
                                          {revertingChangeId === chg.id ? 'Reverting...' : 'Revert'}
                                        </span>
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {openDiff && chg.diffPreview && (
                                  <pre className="p-2 border-t border-slate-800 bg-slate-950 font-mono text-[10px] text-slate-300 overflow-x-auto max-h-48 whitespace-pre-wrap select-text">
                                    {chg.diffPreview}
                                  </pre>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}
                  </aside>
                )}
              </div>
            </div>
          )}

          {section === 'encrypted' && (
            <div className="space-y-4">
              {/* Key Control & Channel Header */}
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                      <LockKeyhole className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-xs font-bold text-white">
                        End-to-End Encrypted Admin Messaging
                      </h3>
                      <p className="text-[11px] text-slate-400">
                        Browser WebCrypto AES-256-GCM + PBKDF2-SHA-512 (310k) + HMAC-SHA-512 · Server stores ciphertext only
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setE2eeShowRawCiphertext((prev) => !prev)}
                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium whitespace-nowrap transition-colors ${
                        e2eeShowRawCiphertext
                          ? 'bg-sky-950/70 border-sky-600 text-sky-200'
                          : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white'
                      }`}
                    >
                      {e2eeShowRawCiphertext ? 'Viewing Raw Ciphertext' : 'Inspect Wire Ciphertext'}
                    </button>
                    {e2eeConfirmPurge && (
                      <button
                        type="button"
                        onClick={() => setE2eeConfirmPurge(false)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-[11px] text-slate-300"
                      >
                        Cancel
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={e2eePackets.length === 0}
                      onClick={handlePurgeEncryptedChannel}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-950/80 hover:bg-rose-900 border border-rose-800 disabled:opacity-40 text-[11px] font-semibold text-rose-200 whitespace-nowrap"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{e2eeConfirmPurge ? 'Confirm Purge' : 'Purge Channel'}</span>
                    </button>
                  </div>
                </div>

                {/* Channels & Shared Key Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {e2eeChannels.map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => {
                          sound.playClick();
                          setE2eeChannel(ch);
                          setE2eeConfirmPurge(false);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-xs font-mono border transition-colors ${
                          e2eeChannel === ch
                            ? 'bg-emerald-600/20 border-emerald-500 text-emerald-200 font-semibold'
                            : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        #{ch}
                      </button>
                    ))}
                  </div>

                  {e2eePassphrase ? (
                    <div className="flex items-center gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-950/60 border border-emerald-700/60 font-mono text-[11px] text-emerald-300 tabular-nums">
                        <Unlock className="w-3.5 h-3.5" />
                        <span>Key FP: {e2eeFingerprint || '...'}</span>
                      </span>
                      <button
                        type="button"
                        onClick={handleLockE2eeChannel}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-[11px] text-slate-300"
                      >
                        <Lock className="w-3 h-3" />
                        <span>Lock Key</span>
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleUnlockE2eeChannel} className="flex items-center gap-2">
                      <div className="relative">
                        <input
                          type={e2eeShowPassphrase ? 'text' : 'password'}
                          value={e2eePassphraseDraft}
                          onChange={(e) => setE2eePassphraseDraft(e.target.value)}
                          placeholder="Enter shared E2EE key..."
                          autoComplete="off"
                          spellCheck={false}
                          className="w-52 bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-lg pl-3 pr-8 py-1.5 text-xs text-white font-mono outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setE2eeShowPassphrase((v) => !v)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200"
                          aria-label={e2eeShowPassphrase ? 'Hide passphrase' : 'Show passphrase'}
                        >
                          {e2eeShowPassphrase ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white whitespace-nowrap"
                      >
                        Unlock Channel
                      </button>
                    </form>
                  )}
                </div>

                {e2eeError && (
                  <div className="px-3 py-2 rounded-lg bg-rose-950/60 border border-rose-800 text-xs text-rose-200">
                    {e2eeError}
                  </div>
                )}
              </div>

              {/* Message Feed */}
              <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden flex flex-col h-[360px]">
                <div
                  ref={e2eeScrollRef}
                  className="flex-1 overflow-y-auto p-4 space-y-2.5 select-text"
                >
                  {e2eeDecoded.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-500 space-y-1.5">
                      <LockKeyhole className="w-6 h-6 opacity-40" />
                      <div className="font-semibold text-slate-300">
                        No encrypted messages in #{e2eeChannel}
                      </div>
                      <p className="text-[11px] max-w-sm">
                        {e2eePassphrase
                          ? 'Messages sent below are encrypted locally in your browser before transmission.'
                          : 'Enter a shared secret passphrase above to encrypt and decrypt messages in this channel.'}
                      </p>
                    </div>
                  ) : (
                    e2eeDecoded.map(({ packet, result }) => (
                      <div
                        key={packet.id}
                        className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-3 text-[11px]">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-semibold text-emerald-300">
                              {result.ok ? result.payload.author : 'Encrypted Envelope'}
                            </span>
                            <span className="text-slate-600" aria-hidden="true">·</span>
                            <span className="font-mono text-slate-400 tabular-nums">
                              FP: {packet.keyFingerprint}
                            </span>
                            <span className="text-slate-600" aria-hidden="true">·</span>
                            <span className="font-mono text-slate-500 tabular-nums">
                              {formatTime(packet.createdAt)}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteEncryptedPacket(packet.id)}
                            className="p-1 rounded text-slate-500 hover:text-rose-400 transition-colors"
                            title="Delete packet"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {result.ok && !e2eeShowRawCiphertext ? (
                          <div className="text-slate-100 whitespace-pre-wrap leading-relaxed">
                            {result.payload.text}
                          </div>
                        ) : (
                          <div className="space-y-1">
                            {!result.ok && (
                              <div className="text-[11px] text-amber-300 font-medium">
                                {result.reason === 'locked'
                                  ? 'Locked — unlock with the matching shared key to decrypt.'
                                  : result.reason === 'tampered'
                                  ? 'HMAC-SHA-512 verification failed — envelope integrity mismatch.'
                                  : 'Encrypted with a different secret key (cannot decrypt with active key).'}
                              </div>
                            )}
                            <div className="p-2 rounded bg-slate-900 border border-slate-800 font-mono text-[10px] text-slate-400 break-all space-y-0.5 tabular-nums">
                              <div>IV: {packet.ivB64}</div>
                              <div>SALT: {packet.saltB64}</div>
                              <div>HMAC-512: {packet.hmacB64.slice(0, 48)}…</div>
                              <div>CIPHERTEXT: {packet.ciphertextB64}</div>
                            </div>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>

                {/* Encrypted Compose Form */}
                <form
                  onSubmit={handleSendEncryptedMessage}
                  className="p-3 border-t border-slate-800 bg-slate-950 flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={e2eeDraft}
                    onChange={(e) => setE2eeDraft(e.target.value)}
                    disabled={!e2eePassphrase || e2eeBusy}
                    placeholder={
                      e2eePassphrase
                        ? `Write encrypted message to #${e2eeChannel}...`
                        : 'Unlock channel key above to compose encrypted messages...'
                    }
                    className="flex-1 bg-slate-900 border border-slate-800 focus:border-emerald-500 disabled:opacity-50 rounded-lg px-3 py-2 text-xs text-white outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!e2eePassphrase || !e2eeDraft.trim() || e2eeBusy}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                  >
                    <LockKeyhole className="w-3.5 h-3.5" />
                    <span>{e2eeBusy ? 'Encrypting...' : 'Encrypt & Send'}</span>
                  </button>
                </form>
              </div>
            </div>
          )}

          {section === 'support' && (
            <div className="space-y-4">
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
                  {(
                    [
                      { id: 'all', label: `All (${overview?.support.counts.total ?? 0})` },
                      { id: 'open', label: `Open (${overview?.support.counts.open ?? 0})` },
                      { id: 'answered', label: `Answered (${overview?.support.counts.answered ?? 0})` },
                      { id: 'closed', label: `Closed (${overview?.support.counts.closed ?? 0})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setSupportFilter(f.id)}
                      className={`px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 tabular-nums transition-colors ${
                        supportFilter === f.id
                          ? 'bg-slate-800 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={supportSearch}
                    onChange={(e) => setSupportSearch(e.target.value)}
                    placeholder="Search requests..."
                    className="w-52 bg-slate-950 border border-slate-800 focus:border-amber-500 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-200 outline-none"
                  />
                </div>
              </div>

              {filteredTickets.length === 0 ? (
                <div className="p-10 rounded-xl bg-slate-900 border border-slate-800 text-center space-y-2 text-slate-400">
                  <Inbox className="w-7 h-7 mx-auto opacity-40" />
                  <div className="text-xs font-semibold text-slate-300">No support requests found</div>
                  <p className="text-[11px] text-slate-500">
                    Submissions from Settings → Legal will appear here for answering.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredTickets.map((ticket) => {
                    const draft = replyDrafts[ticket.id] || '';
                    return (
                      <div
                        key={ticket.id}
                        className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                              <span className="font-mono font-bold text-sky-300 tabular-nums">
                                {ticket.id}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={`inline-flex items-center gap-1 font-semibold ${
                                  ticket.status === 'answered'
                                    ? 'text-emerald-400'
                                    : ticket.status === 'closed'
                                    ? 'text-slate-400'
                                    : 'text-amber-400'
                                }`}
                              >
                                {ticket.status === 'answered' ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                ) : ticket.status === 'open' ? (
                                  <Clock className="w-3.5 h-3.5 shrink-0" />
                                ) : null}
                                <span className="capitalize">{ticket.status}</span>
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{ticket.category}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {formatTime(ticket.createdAt)}
                              </span>
                            </div>
                            <h4 className="text-sm font-bold text-white">{ticket.subject}</h4>
                            <div className="text-[11px] text-slate-400">
                              From <strong className="text-slate-200">{ticket.username}</strong>
                              {ticket.contactEmail ? ` · ${ticket.contactEmail}` : ''}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {ticket.status !== 'closed' ? (
                              <button
                                type="button"
                                onClick={() => handleTicketStatus(ticket.id, 'closed')}
                                className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-[11px] text-slate-300 whitespace-nowrap"
                              >
                                Close
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleTicketStatus(ticket.id, 'open')}
                                className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-[11px] text-amber-300 whitespace-nowrap"
                              >
                                Reopen
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteTicket(ticket.id)}
                              className="p-1.5 rounded-lg bg-slate-950 hover:bg-rose-950/60 border border-slate-800 text-slate-400 hover:text-rose-400 transition-colors"
                              title="Delete Request"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 whitespace-pre-wrap select-text leading-relaxed">
                          {ticket.message}
                        </div>

                        {ticket.replies.length > 0 && (
                          <div className="space-y-2 pt-2 border-t border-slate-800">
                            {ticket.replies.map((rep) => (
                              <div
                                key={rep.id}
                                className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2 text-[11px]">
                                  <span
                                    className={`font-semibold inline-flex items-center gap-1 ${
                                      rep.isAdmin ? 'text-amber-300' : 'text-sky-300'
                                    }`}
                                  >
                                    {rep.isAdmin && <ShieldCheck className="w-3.5 h-3.5 shrink-0" />}
                                    <span>{rep.author}</span>
                                  </span>
                                  <span className="text-slate-500 font-mono tabular-nums">
                                    {formatTime(rep.createdAt)}
                                  </span>
                                </div>
                                <p className="text-slate-200 whitespace-pre-wrap select-text">
                                  {rep.text}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="flex items-start gap-2">
                          <textarea
                            rows={2}
                            value={draft}
                            onChange={(e) =>
                              setReplyDrafts((prev) => ({
                                ...prev,
                                [ticket.id]: e.target.value,
                              }))
                            }
                            placeholder="Write official administrator answer..."
                            className="flex-1 bg-slate-950 border border-slate-800 focus:border-amber-500 rounded-lg px-3 py-2 text-xs text-white outline-none resize-none"
                          />
                          <button
                            type="button"
                            disabled={!draft.trim() || busyTicketId === ticket.id}
                            onClick={() => handleAnswerTicket(ticket)}
                            className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-xs font-semibold text-white whitespace-nowrap shrink-0"
                          >
                            {busyTicketId === ticket.id ? 'Sending...' : 'Answer Request'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {section === 'vault' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-bold text-white">Nova Share Storage Quota</h3>
                    <p className="text-[11px] font-mono tabular-nums text-slate-400">
                      {overview ? formatBytes(overview.share.totalBytes) : '0 B'} used of{' '}
                      {overview ? formatBytes(overview.share.maxBytes) : '2.00 TB'} (
                      {overview?.share.files.length ?? 0} files)
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {confirmPurgeVault && (
                      <button
                        type="button"
                        onClick={() => setConfirmPurgeVault(false)}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-300 whitespace-nowrap"
                      >
                        Cancel
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={(overview?.share.files.length ?? 0) === 0}
                      onClick={handlePurgeAllFiles}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-950/80 hover:bg-rose-900 border border-rose-800 disabled:opacity-40 text-xs font-semibold text-rose-200 whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{confirmPurgeVault ? 'Confirm Delete All Files' : 'Delete All Files'}</span>
                    </button>
                  </div>
                </div>

                <div className="w-full h-2 rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-amber-500 transition-[width] duration-300"
                    style={{ width: `${Math.max(usedPct > 0 ? 1 : 0, usedPct)}%` }}
                  />
                </div>
              </div>

              {/* Admin File Retention Policy Controller (Default: 3 Weeks / 504h) */}
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-amber-400" />
                      <span>Auto-Deletion Retention Policy (Admin Only)</span>
                    </h3>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Active policy:{' '}
                      <span className="font-mono font-semibold text-amber-300">
                        {formatRetentionPolicyLabel(overview?.share.retentionHours ?? 504)}
                      </span>{' '}
                      · Files are cloud-persisted in Firestore and deleted automatically only after retention expires.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {[
                    { label: '24 Hours', hours: 24 },
                    { label: '1 Week', hours: 168 },
                    { label: '2 Weeks', hours: 336 },
                    { label: '3 Weeks (Default)', hours: 504 },
                    { label: '30 Days', hours: 720 },
                    { label: '90 Days', hours: 2160 },
                    { label: 'Permanent (Never)', hours: 0 },
                  ].map((preset) => {
                    const isSelected = Number(retentionHoursInput) === preset.hours;
                    return (
                      <button
                        key={preset.hours}
                        type="button"
                        onClick={() => setRetentionHoursInput(String(preset.hours))}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                          isSelected
                            ? 'bg-amber-600/25 border-amber-500 text-amber-200'
                            : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-2 text-[11px] text-slate-300">
                      <span>Custom hours (0 = Never):</span>
                      <input
                        type="number"
                        min={0}
                        max={87600}
                        value={retentionHoursInput}
                        onChange={(e) => setRetentionHoursInput(e.target.value)}
                        className="w-24 bg-slate-950 border border-slate-800 focus:border-amber-500 rounded-lg px-2.5 py-1 text-xs font-mono text-white outline-none"
                      />
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={applyRetentionExisting}
                        onChange={(e) => setApplyRetentionExisting(e.target.checked)}
                        className="rounded border-slate-700 bg-slate-950 text-amber-500"
                      />
                      <span>Apply to existing files</span>
                    </label>
                  </div>

                  <button
                    type="button"
                    disabled={savingRetention}
                    onClick={() => handleSaveRetentionPolicy()}
                    className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-xs font-semibold text-white whitespace-nowrap transition-colors"
                  >
                    {savingRetention ? 'Saving Policy...' : 'Save Retention Policy'}
                  </button>
                </div>
              </div>

              <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-white">Shared Vault Files</h3>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={vaultSearch}
                      onChange={(e) => setVaultSearch(e.target.value)}
                      placeholder="Filter files or share codes..."
                      className="w-52 bg-slate-950 border border-slate-800 focus:border-amber-500 rounded-lg pl-8 pr-3 py-1 text-xs text-slate-200 outline-none"
                    />
                  </div>
                </div>

                {filteredFiles.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    No files currently stored in Nova Share Vault.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-950 border-b border-slate-800 text-[11px] text-slate-400">
                        <tr>
                          <th className="px-4 py-2 font-semibold">Code</th>
                          <th className="px-4 py-2 font-semibold">File Name</th>
                          <th className="px-4 py-2 font-semibold">Type</th>
                          <th className="px-4 py-2 font-semibold">Expires</th>
                          <th className="px-4 py-2 font-semibold text-right">Size</th>
                          <th className="px-4 py-2 font-semibold text-right">Downloads</th>
                          <th className="px-4 py-2 font-semibold text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800">
                        {filteredFiles.map((file) => (
                          <tr key={file.id} className="hover:bg-slate-950/60 transition-colors">
                            <td className="px-4 py-2.5 font-mono text-sky-300 tabular-nums whitespace-nowrap">
                              {file.shareCode}
                            </td>
                            <td className="px-4 py-2.5 text-white font-medium max-w-[200px] truncate">
                              {file.name}
                            </td>
                            <td className="px-4 py-2.5 text-slate-400 uppercase font-mono text-[10px] whitespace-nowrap">
                              {file.category}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-[11px] text-amber-300 whitespace-nowrap">
                              {formatExpiryLabel(file.expiresAt)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                              {formatBytes(file.sizeBytes)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                              {file.downloadCount}
                            </td>
                            <td className="px-4 py-2.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUpdateFileRetention(file.id, file.expiresAt ? 0 : 504)
                                  }
                                  className="px-2 py-1 rounded bg-slate-950 hover:bg-slate-800 border border-slate-800 text-[10px] font-mono text-amber-300"
                                  title={
                                    file.expiresAt
                                      ? 'Make file Permanent'
                                      : 'Switch to 3-week retention'
                                  }
                                >
                                  {file.expiresAt ? 'Keep Perm' : 'Set 3w'}
                                </button>
                                <a
                                  href={`/api/share/files/${encodeURIComponent(file.id)}/download?admin=true`}
                                  className="p-1.5 rounded bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white"
                                  title="Download File"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </a>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteFile(file.id, file.name)}
                                  className="p-1.5 rounded bg-slate-950 hover:bg-rose-950/70 border border-slate-800 text-slate-400 hover:text-rose-400"
                                  title="Delete File"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {section === 'messages' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-bold text-white">Message Thread Maintenance</h3>
                  <p className="text-[11px] text-slate-400">
                    Daily automatic purge runs at 12:00 AM HST while preserving all DM threads and channels.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {confirmPurgeMessages && (
                    <button
                      type="button"
                      onClick={() => setConfirmPurgeMessages(false)}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-300 whitespace-nowrap"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handlePurgeAllMessages}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-950/80 hover:bg-rose-900 border border-rose-800 text-xs font-semibold text-rose-200 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {confirmPurgeMessages ? 'Confirm Purge Messages' : 'Purge All Messages (Keep DMs)'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Registered Usernames */}
                <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
                    <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-sky-400" />
                      <span>Registered Usernames</span>
                    </h3>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400">
                      {overview?.messages.registeredUsers.length ?? 0} total
                    </span>
                  </div>
                  {!overview || overview.messages.registeredUsers.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      No registered usernames recorded yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-800 max-h-72 overflow-y-auto">
                      {overview.messages.registeredUsers.map((u) => (
                        <div
                          key={u.clientId}
                          className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-white truncate">{u.handle}</div>
                            <div className="text-[11px] text-slate-500 truncate">{u.statusText}</div>
                          </div>
                          <div className="text-right shrink-0 space-y-0.5">
                            <div
                              className={`text-[11px] font-semibold ${
                                u.online ? 'text-emerald-400' : 'text-slate-500'
                              }`}
                            >
                              {u.online ? 'Online' : 'Offline'}
                            </div>
                            <div className="text-[10px] font-mono text-slate-500">
                              {u.handleLocked ? 'Cookie Locked' : 'Guest'}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Channels & DMs */}
                <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
                    <h3 className="text-xs font-bold text-white">Channels &amp; DM Threads</h3>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400">
                      {overview?.messages.rooms.length ?? 0} threads
                    </span>
                  </div>
                  {!overview || overview.messages.rooms.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">No rooms available.</div>
                  ) : (
                    <div className="divide-y divide-slate-800 max-h-72 overflow-y-auto">
                      {overview.messages.rooms.map((room) => (
                        <div
                          key={room.id}
                          className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-white truncate">
                              {room.kind === 'channel' ? `#${room.name}` : `DM: ${Object.values(room.participantHandles || {}).join(', ') || room.name}`}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">{room.topic}</div>
                          </div>
                          <div className="text-right font-mono tabular-nums shrink-0">
                            <div className="text-slate-200">{room.messageCount} msgs</div>
                            <div className="text-[10px] text-slate-500">{formatTime(room.lastMessageAt)}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {section === 'sudo' && (
            <div className="space-y-4">
              {/* Top Command Bar & Controls */}
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
                      <Zap className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-white flex items-center gap-2">
                        <span>AI-Powered Root $Sudo Engine</span>
                        {sudoActiveFxCount > 0 && (
                          <span className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-[10px] font-mono tabular-nums text-rose-300">
                            {sudoActiveFxCount} active FX
                          </span>
                        )}
                      </h3>
                      <p className="text-[11px] text-slate-400">
                        Compile any natural-language superuser command into live NovaOS effects, browser DOM/point injections, and window automation.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      value={sudoModel}
                      onChange={(e) => setSudoModel(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 outline-none focus:border-rose-500"
                    >
                      {geminiStatus.models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleKillAllSudoFx}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-950 hover:bg-rose-950/70 border border-slate-800 hover:border-rose-800 text-xs font-medium text-rose-300 whitespace-nowrap shrink-0 transition-colors"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>Kill All FX (ESC)</span>
                    </button>
                  </div>
                </div>

                {/* Preset Quick-Fire Triggers */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    '$Sudo start nuke',
                    '$Sudo give 10000 Kahoot points',
                    '$Sudo matrix rain',
                    '$Sudo party confetti',
                    '$Sudo glitch screen',
                    '$Sudo gravity off',
                    '$Sudo neon overdrive',
                    '$Sudo reset',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={sudoRunning}
                      onClick={() => handleExecuteSudo(preset)}
                      className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 hover:border-rose-500/40 text-[11px] font-mono text-slate-300 hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                {/* Root Shell Input */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleExecuteSudo();
                  }}
                  className="flex items-center gap-2 bg-slate-950 border border-slate-800 focus-within:border-rose-500 rounded-xl px-3 py-2"
                >
                  <span className="font-mono text-xs font-bold text-rose-400 whitespace-nowrap shrink-0">
                    root@novaos:~#
                  </span>
                  <input
                    type="text"
                    value={sudoCommand}
                    onChange={(e) => setSudoCommand(e.target.value)}
                    placeholder='$Sudo start nuke, $Sudo give 10000 Kahoot points, $Sudo open synth and rainbow mode...'
                    className="flex-1 min-w-0 bg-transparent text-xs font-mono text-slate-100 placeholder-slate-500 outline-none"
                  />
                  <button
                    type="submit"
                    disabled={sudoRunning || !sudoCommand.trim()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Sparkles className={`w-3.5 h-3.5 shrink-0 ${sudoRunning ? 'animate-spin' : ''}`} />
                    <span>{sudoRunning ? 'Compiling...' : 'Execute $Sudo'}</span>
                  </button>
                </form>

                {sudoError && (
                  <div className="p-2.5 rounded-lg bg-rose-950/60 border border-rose-900 text-xs text-rose-200">
                    {sudoError}
                  </div>
                )}
              </div>

              {/* Execution History & Inspectable Action Plans */}
              <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Terminal className="w-4 h-4 text-rose-400" />
                    <h3 className="text-xs font-bold text-white">Execution Transcript</h3>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    {sudoHistory.length} command{sudoHistory.length === 1 ? '' : 's'}
                  </span>
                </div>

                {sudoHistory.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 space-y-1">
                    <div>No $Sudo commands executed in this session yet.</div>
                    <div className="text-[11px] text-slate-600">
                      Try a quick preset above or enter any command in Nova Terminal starting with <span className="font-mono text-slate-400">$sudo</span>.
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-800">
                    {sudoHistory.map((item) => {
                      const expanded = Boolean(expandedSudoIds[item.id]);
                      return (
                        <div key={item.id} className="p-4 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono text-xs font-bold text-rose-300 truncate">
                                {item.command}
                              </span>
                              <span className="text-[10px] font-mono text-slate-500 whitespace-nowrap">
                                {item.model}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                                {formatTime(item.ranAt)}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleExecuteSudo(item.command)}
                                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 whitespace-nowrap shrink-0 transition-colors"
                              >
                                Re-Run
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedSudoIds((prev) => ({
                                    ...prev,
                                    [item.id]: !prev[item.id],
                                  }))
                                }
                                className="px-2 py-1 rounded bg-slate-950 border border-slate-800 text-[11px] text-slate-400 hover:text-white whitespace-nowrap shrink-0 transition-colors"
                              >
                                {expanded ? 'Hide JSON' : 'Inspect Plan'}
                              </button>
                            </div>
                          </div>

                          <div className="text-xs text-slate-200">{item.plan.intentSummary}</div>

                          <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 font-mono text-[11px] text-emerald-300 space-y-0.5">
                            {item.plan.terminalLog.map((line, i) => (
                              <div key={i}>{line}</div>
                            ))}
                            {item.executionDetails.map((line, i) => (
                              <div key={`ex-${i}`} className="text-cyan-300">
                                → {line}
                              </div>
                            ))}
                            {item.serverResults.map((line, i) => (
                              <div key={`srv-${i}`} className="text-amber-300">
                                [server] {line}
                              </div>
                            ))}
                          </div>

                          {expanded && (
                            <pre className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-mono text-slate-300 overflow-x-auto max-h-60">
                              {JSON.stringify(item.plan.actions, null, 2)}
                            </pre>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {section === 'personal' && (
            <div className="space-y-4">
              {/* 4-Card KPI Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400">Tracked Users</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-white">
                    {personalData?.stats.totalUsers ?? 0}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {personalData?.stats.onlineNow ?? 0} online now
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400">Captured Emails</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-white">
                    {personalData?.stats.totalEmails ?? 0}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {personalData?.emails.length ?? 0} total entries
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400">Known Locations</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-white">
                    {personalData?.stats.usersWithLocations ?? 0}
                  </div>
                  <div className="text-[11px] text-slate-500">City · Region · TZ</div>
                </div>

                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400">GPS Verified</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400">
                    {personalData?.stats.gpsVerifiedCount ?? 0}
                  </div>
                  <div className="text-[11px] text-slate-500">Exact Lat / Lon</div>
                </div>
              </div>

              {/* Filter & Sub-Tab Toolbar */}
              <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5">
                  {[
                    { id: 'users', label: 'User Profiles', icon: Users },
                    { id: 'emails', label: 'Emails Directory', icon: Mail },
                    { id: 'locations', label: 'Locations & Coords', icon: MapPin },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const active = personalSubTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setPersonalSubTab(tab.id as 'users' | 'emails' | 'locations')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                          active
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2 flex-1 min-w-[220px] justify-end">
                  <div className="relative flex-1 max-w-xs">
                    <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={personalSearch}
                      onChange={(e) => setPersonalSearch(e.target.value)}
                      placeholder="Filter username, email, city, IP..."
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 placeholder-slate-500 outline-none focus:border-indigo-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={loadPersonalData}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${personalLoading ? 'animate-spin' : ''}`} />
                    <span>Sync</span>
                  </button>
                  <button
                    type="button"
                    disabled={!personalData}
                    onClick={handleExportPersonalData}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" />
                    <span>Export JSON</span>
                  </button>
                </div>
              </div>

              {personalError && (
                <div className="p-3 rounded-lg bg-rose-950/50 border border-rose-900 text-xs text-rose-200">
                  {personalError}
                </div>
              )}

              {/* Sub-tab 1: Full User Profiles */}
              {personalSubTab === 'users' && (
                <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
                  {filteredPersonalUsers.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      No user telemetry records match the current filter.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-800">
                      {filteredPersonalUsers.map((u) => (
                        <div key={u.clientId} className="p-4 space-y-2.5 text-xs">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`w-2 h-2 rounded-full shrink-0 ${
                                    u.online ? 'bg-emerald-400' : 'bg-slate-600'
                                  }`}
                                />
                                <span className="font-bold text-white text-sm">{u.username}</span>
                                {u.isAdmin && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] font-semibold text-amber-300">
                                    ADMIN
                                  </span>
                                )}
                                <span className="font-mono text-[11px] text-slate-500 truncate">
                                  {u.clientId}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400 font-mono tabular-nums">
                                <span>IP: <strong className="text-slate-200">{u.ipAddress || 'unknown'}</strong></span>
                                <span>Visits: <strong className="text-slate-200">{u.visitCount}</strong></span>
                                <span>Last Seen: <strong className="text-slate-200">{formatTime(u.lastSeenAt)}</strong></span>
                                {u.language && <span>Lang: <strong className="text-slate-200">{u.language}</strong></span>}
                                {u.platform && <span>Platform: <strong className="text-slate-200">{u.platform}</strong></span>}
                                {u.screenResolution && <span>Screen: <strong className="text-slate-200">{u.screenResolution}</strong></span>}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                                  u.cookiesConsent === 'allowed'
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : u.cookiesConsent === 'declined'
                                      ? 'bg-rose-500/15 text-rose-300'
                                      : 'bg-slate-800 text-slate-400'
                                }`}
                              >
                                Cookies: {u.cookiesConsent}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                                  u.locationConsent === 'allowed'
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : u.locationConsent === 'denied'
                                      ? 'bg-rose-500/15 text-rose-300'
                                      : 'bg-slate-800 text-slate-400'
                                }`}
                              >
                                Location: {u.locationConsent}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleDeletePersonalRecord(u.clientId, u.username)}
                                className="p-1.5 rounded bg-slate-950 hover:bg-rose-950/60 border border-slate-800 hover:border-rose-900 text-slate-400 hover:text-rose-300 transition-colors"
                                title="Delete telemetry record"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
                            <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
                              <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold flex items-center gap-1.5">
                                <Mail className="w-3 h-3 text-sky-400" />
                                <span>Known Emails ({u.emails.length})</span>
                              </div>
                              {u.emails.length === 0 ? (
                                <div className="text-[11px] text-slate-500">No email addresses captured yet</div>
                              ) : (
                                <div className="flex flex-wrap gap-1.5">
                                  {u.emails.map((em) => (
                                    <span
                                      key={em}
                                      className="px-2 py-0.5 rounded bg-sky-500/10 border border-sky-500/25 text-sky-200 font-mono text-[11px] select-all"
                                    >
                                      {em}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>

                            <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
                              <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold flex items-center justify-between gap-2">
                                <span className="flex items-center gap-1.5">
                                  <MapPin className="w-3 h-3 text-emerald-400" />
                                  <span>Location &amp; Coordinates</span>
                                </span>
                                {u.location && (
                                  <span className="font-mono text-[10px] text-emerald-300">
                                    {u.location.source}
                                  </span>
                                )}
                              </div>
                              {!u.location ? (
                                <div className="text-[11px] text-slate-500">No location reported yet</div>
                              ) : (
                                <div className="space-y-0.5 text-[11px] text-slate-300">
                                  <div>
                                    {[u.location.city, u.location.region, u.location.country].filter(Boolean).join(', ') || 'Unknown Locality'}
                                    {u.location.timezone ? ` · ${u.location.timezone}` : ''}
                                  </div>
                                  {u.location.lat !== null && u.location.lon !== null && (
                                    <div className="font-mono tabular-nums text-emerald-300">
                                      {u.location.lat.toFixed(5)}, {u.location.lon.toFixed(5)}
                                      {u.location.accuracyMeters ? ` (±${u.location.accuracyMeters}m)` : ''}
                                    </div>
                                  )}
                                  {u.locationHistory.length > 1 && (
                                    <div className="text-[10px] text-slate-500 tabular-nums">
                                      {u.locationHistory.length} recorded location pings
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>

                          {u.userAgent && (
                            <div className="text-[10px] font-mono text-slate-500 truncate" title={u.userAgent}>
                              UA: {u.userAgent}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Sub-tab 2: Emails Directory */}
              {personalSubTab === 'emails' && (
                <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
                  {filteredPersonalEmails.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      No email addresses captured yet.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-950 border-b border-slate-800 text-[11px] text-slate-400">
                          <tr>
                            <th className="px-4 py-2.5 font-semibold">Email Address</th>
                            <th className="px-4 py-2.5 font-semibold">User</th>
                            <th className="px-4 py-2.5 font-semibold">Source</th>
                            <th className="px-4 py-2.5 font-semibold">Context</th>
                            <th className="px-4 py-2.5 font-semibold text-right">Recorded</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800">
                          {filteredPersonalEmails.map((em, idx) => (
                            <tr key={`${em.email}-${em.clientId}-${idx}`} className="hover:bg-slate-950/60">
                              <td className="px-4 py-2.5 font-mono text-sky-300 select-all">{em.email}</td>
                              <td className="px-4 py-2.5 text-white font-medium">{em.username}</td>
                              <td className="px-4 py-2.5 text-slate-300">{em.source}</td>
                              <td className="px-4 py-2.5 text-slate-400 truncate max-w-xs">{em.subject || '—'}</td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500">
                                {formatTime(em.recordedAt)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* Sub-tab 3: Locations & Coords */}
              {personalSubTab === 'locations' && (
                <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
                  {filteredPersonalLocations.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      No location coordinates captured yet.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-950 border-b border-slate-800 text-[11px] text-slate-400">
                          <tr>
                            <th className="px-4 py-2.5 font-semibold">User</th>
                            <th className="px-4 py-2.5 font-semibold">City / Region / Country</th>
                            <th className="px-4 py-2.5 font-semibold">Coordinates (Lat, Lon)</th>
                            <th className="px-4 py-2.5 font-semibold">Timezone &amp; IP</th>
                            <th className="px-4 py-2.5 font-semibold">Source</th>
                            <th className="px-4 py-2.5 font-semibold text-right">Updated</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800">
                          {filteredPersonalLocations.map((loc) => (
                            <tr key={loc.clientId} className="hover:bg-slate-950/60">
                              <td className="px-4 py-2.5">
                                <div className="font-semibold text-white">{loc.username}</div>
                                <div className="font-mono text-[10px] text-slate-500">{loc.clientId}</div>
                              </td>
                              <td className="px-4 py-2.5 text-slate-200">
                                {[loc.location.city, loc.location.region, loc.location.country]
                                  .filter(Boolean)
                                  .join(', ') || 'Unknown'}
                              </td>
                              <td className="px-4 py-2.5 font-mono tabular-nums text-emerald-300">
                                {loc.location.lat !== null && loc.location.lon !== null
                                  ? `${loc.location.lat.toFixed(5)}, ${loc.location.lon.toFixed(5)}`
                                  : '—'}
                              </td>
                              <td className="px-4 py-2.5 font-mono text-[11px] text-slate-300">
                                <div>{loc.location.timezone || '—'}</div>
                                <div className="text-slate-500">{loc.ipAddress || 'unknown'}</div>
                              </td>
                              <td className="px-4 py-2.5">
                                <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 font-mono text-[10px] text-slate-300">
                                  {loc.location.source} ({loc.historyCount})
                                </span>
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500">
                                {formatTime(loc.location.updatedAt)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {section === 'users' && (
            <AdminGlobalUsersPanel
              adminUsername={adminUsername}
              onNotify={onNotify}
              onStatsChange={(st) => setGlobalUserCountBadge(st.totalUsers)}
            />
          )}

          {section === 'shop' && <AdminShopPanel onNotify={onNotify} />}

          {section === 'traffic' && (
            <div className="space-y-4">
              {/* 4-Column Web Traffic KPI Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400">Total Requests</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-white">
                    {trafficData?.stats.totalRequests ?? 0}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {trafficData?.stats.pageVisitCount ?? 0} page &amp; search visits
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400">Today&apos;s Traffic</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-cyan-400">
                    {trafficData?.stats.todayRequests ?? 0}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {trafficData?.stats.todayDayKey || 'Local date'}
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400">Days Tracked</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400">
                    {trafficData?.stats.totalDays ?? 0}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {trafficData?.stats.activeUsers ?? 0} attributed users
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400">Unique Domains</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-amber-400">
                    {trafficData?.stats.uniqueHosts ?? 0}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {trafficData?.stats.blockedCount ?? 0} blocked / filtered
                  </div>
                </div>
              </div>

              {/* Filters & Controls */}
              <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 flex flex-wrap items-center gap-2.5 text-xs">
                <div className="flex items-center gap-1.5 text-slate-400 font-medium mr-1">
                  <Filter className="w-3.5 h-3.5" />
                  <span>Filters</span>
                </div>

                <select
                  value={trafficDayFilter}
                  onChange={(e) => setTrafficDayFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-200 outline-none"
                  aria-label="Filter by day"
                >
                  <option value="all">All Days ({trafficData?.availableDays.length ?? 0})</option>
                  {(trafficData?.availableDays || []).map((d) => (
                    <option key={d.dayKey} value={d.dayKey}>
                      {d.label} ({d.count})
                    </option>
                  ))}
                </select>

                <select
                  value={trafficModeFilter}
                  onChange={(e) => setTrafficModeFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-200 outline-none"
                  aria-label="Filter by browsing mode"
                >
                  <option value="all">All Engines</option>
                  <option value="e2ee">512-Bit E2EE</option>
                  <option value="chromium">Chromium 155</option>
                  <option value="cf-proxy">CF CORS Proxy</option>
                  <option value="iframe">Direct Iframe</option>
                  <option value="youtube">YouTube</option>
                  <option value="proxy">Seamless Relay</option>
                  <option value="internal">Internal (nova://)</option>
                </select>

                <select
                  value={trafficUserFilter}
                  onChange={(e) => setTrafficUserFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-200 outline-none"
                  aria-label="Filter by user"
                >
                  <option value="all">All Users ({trafficData?.availableUsers.length ?? 0})</option>
                  {(trafficData?.availableUsers || []).map((u) => (
                    <option key={`${u.clientId}-${u.username}`} value={u.clientId}>
                      {u.username} ({u.count})
                    </option>
                  ))}
                </select>

                <div className="flex items-center rounded-lg bg-slate-950 border border-slate-800 p-0.5">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'pages', label: 'Pages & Search' },
                      { id: 'blocked', label: 'Blocked' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setTrafficScopeFilter(tab.id)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                        trafficScopeFilter === tab.id
                          ? 'bg-cyan-600 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex-1 min-w-[180px] relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={trafficSearch}
                    onChange={(e) => setTrafficSearch(e.target.value)}
                    placeholder="Filter domain, URL, title, IP, user..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 focus:border-cyan-500 text-slate-200 outline-none"
                  />
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => loadWebTraffic(true)}
                    disabled={trafficLoading}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium"
                    title="Sync historical logs from Firestore and refresh"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${trafficLoading ? 'animate-spin' : ''}`} />
                    <span>Sync</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportTrafficJson}
                    disabled={!trafficData}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleClearAllTraffic}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-950/70 hover:bg-rose-900/70 border border-rose-900/60 text-rose-200 font-medium"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear All</span>
                  </button>
                </div>
              </div>

              {trafficError && (
                <div className="p-3 rounded-lg bg-rose-950/50 border border-rose-900 text-xs text-rose-200">
                  {trafficError}
                </div>
              )}

              {/* Day-Grouped Traffic Timeline (Sorted Newest Day First) */}
              {!trafficData || trafficData.days.length === 0 ? (
                <div className="p-8 rounded-xl bg-slate-900 border border-slate-800 text-center space-y-2">
                  <Globe className="w-8 h-8 text-slate-600 mx-auto" />
                  <div className="text-sm font-semibold text-slate-200">
                    No web traffic captured for this filter
                  </div>
                  <p className="text-xs text-slate-400">
                    Browsing activity across 512-Bit E2EE, Chromium 155, CF CORS Proxy, Direct Iframe, YouTube, and NovaOS internal pages appears here sorted by day.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {trafficData.days.map((day) => {
                    const collapsed = Boolean(collapsedTrafficDays[day.dayKey]);
                    return (
                      <div
                        key={day.dayKey}
                        className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden"
                      >
                        {/* Day Header */}
                        <div className="px-4 py-3 bg-slate-950/80 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
                          <button
                            type="button"
                            onClick={() =>
                              setCollapsedTrafficDays((prev) => ({
                                ...prev,
                                [day.dayKey]: !prev[day.dayKey],
                              }))
                            }
                            className="flex items-center gap-2.5 text-left min-w-0"
                          >
                            {collapsed ? (
                              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                            )}
                            <Calendar className="w-4 h-4 text-cyan-400 shrink-0" />
                            <span className="text-sm font-bold text-white truncate">
                              {day.label}
                            </span>
                            <span className="text-[11px] font-mono text-slate-500">
                              {day.dayKey}
                            </span>
                          </button>

                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums">
                            <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-200">
                              {day.totalRequests} req
                            </span>
                            <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-emerald-300">
                              {day.pageVisits} pages
                            </span>
                            <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-cyan-300">
                              {day.uniqueDomains} hosts
                            </span>
                            <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300">
                              {day.uniqueUsers} users
                            </span>
                            {day.blockedCount > 0 && (
                              <span className="px-2 py-0.5 rounded bg-rose-950/70 border border-rose-900 text-rose-300">
                                {day.blockedCount} blocked
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteTrafficDay(day.dayKey)}
                              className="p-1 rounded hover:bg-rose-950/70 text-slate-400 hover:text-rose-300 transition-colors"
                              title={`Delete traffic logs for ${day.dayKey}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {!collapsed && day.topDomains.length > 0 && (
                          <div className="px-4 py-2 bg-slate-950/40 border-b border-slate-800/80 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                            <span className="font-semibold text-slate-500">Top hosts:</span>
                            {day.topDomains.map((td) => (
                              <span
                                key={td.hostname}
                                className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 font-mono text-slate-300"
                              >
                                {td.hostname} ({td.count})
                              </span>
                            ))}
                          </div>
                        )}

                        {!collapsed && (
                          <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
                            <table className="w-full text-left text-xs">
                              <thead className="bg-slate-950 sticky top-0 border-b border-slate-800 text-[11px] text-slate-400">
                                <tr>
                                  <th className="px-3 py-2 font-semibold">Time</th>
                                  <th className="px-3 py-2 font-semibold">User &amp; IP</th>
                                  <th className="px-3 py-2 font-semibold">Engine</th>
                                  <th className="px-3 py-2 font-semibold">Type / Status</th>
                                  <th className="px-3 py-2 font-semibold">Destination &amp; Title</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-800/70">
                                {day.entries.map((entry) => {
                                  const modeClass =
                                    entry.mode === 'e2ee'
                                      ? 'text-emerald-300 border-emerald-800/70 bg-emerald-950/50'
                                      : entry.mode === 'chromium'
                                        ? 'text-cyan-300 border-cyan-800/70 bg-cyan-950/50'
                                        : entry.mode === 'cf-proxy'
                                          ? 'text-indigo-300 border-indigo-800/70 bg-indigo-950/50'
                                          : entry.mode === 'iframe'
                                            ? 'text-amber-300 border-amber-800/70 bg-amber-950/50'
                                            : entry.mode === 'youtube'
                                              ? 'text-rose-300 border-rose-800/70 bg-rose-950/50'
                                              : 'text-slate-300 border-slate-700 bg-slate-950';
                                  return (
                                    <tr key={entry.id} className="hover:bg-slate-950/50">
                                      <td className="px-3 py-2 font-mono tabular-nums text-[11px] text-slate-400 whitespace-nowrap">
                                        {new Date(entry.timestampMs).toLocaleTimeString()}
                                      </td>
                                      <td className="px-3 py-2 whitespace-nowrap">
                                        <div className="font-medium text-slate-200">{entry.username}</div>
                                        <div className="font-mono text-[10px] text-slate-500">
                                          {entry.ipAddress}
                                        </div>
                                      </td>
                                      <td className="px-3 py-2 whitespace-nowrap">
                                        <span
                                          className={`px-2 py-0.5 rounded border font-mono text-[10px] uppercase ${modeClass}`}
                                        >
                                          {entry.mode}
                                        </span>
                                      </td>
                                      <td className="px-3 py-2 whitespace-nowrap font-mono text-[11px]">
                                        <div className="flex items-center gap-1.5">
                                          <span className="text-slate-300">{entry.method}</span>
                                          <span className="text-slate-500">{entry.kind}</span>
                                          {entry.statusCode > 0 && (
                                            <span
                                              className={
                                                entry.blocked || entry.statusCode >= 400
                                                  ? 'text-rose-400'
                                                  : 'text-emerald-400'
                                              }
                                            >
                                              {entry.statusCode}
                                            </span>
                                          )}
                                          {entry.blocked && (
                                            <span className="text-rose-400 font-semibold">BLOCKED</span>
                                          )}
                                        </div>
                                      </td>
                                      <td className="px-3 py-2 max-w-md">
                                        <div className="font-medium text-slate-200 truncate">
                                          {entry.title || entry.hostname}
                                        </div>
                                        <div
                                          className="font-mono text-[10.5px] text-slate-400 truncate select-all"
                                          title={entry.url}
                                        >
                                          {entry.url}
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {section === 'security' && (
            <div className="space-y-4 max-w-3xl">
              <div className="p-5 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-4">
                <div className="min-w-0 space-y-1">
                  <h3 className="text-sm font-bold text-white">Stealth Browsing Mode</h3>
                  <p className="text-xs text-slate-400">
                    Routes browser traffic through the 512-bit encrypted tunnel and applies the configured outer tab disguise.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleToggleStealth}
                  className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    security.stealthMode
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                  }`}
                >
                  {security.stealthMode ? 'Stealth Enabled' : 'Enable Stealth'}
                </button>
              </div>

              <div className="p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-white">
                    <KeyRound className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{tunnelMetrics.algorithm}</span>
                  </div>
                  <button
                    type="button"
                    disabled={rotatingKeys}
                    onClick={handleRotateKeys}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${rotatingKeys ? 'animate-spin' : ''}`} />
                    <span>Rotate 512-Bit Keys</span>
                  </button>
                </div>

                <div className="text-[11px] font-mono tabular-nums text-slate-400">
                  {tunnelMetrics.ratchetCount} ratchets · {tunnelMetrics.hmacVerifications} HMAC-SHA-512 verified · {tunnelMetrics.chaffPackets} chaff packets
                </div>

                <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
                  <div className="text-[11px] font-medium text-slate-400">
                    100-Character Session Key
                  </div>
                  <div className="text-xs font-mono text-emerald-300 break-all select-all tabular-nums leading-relaxed">
                    {tunnelMetrics.fingerprint || 'Initializing tunnel key...'}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
