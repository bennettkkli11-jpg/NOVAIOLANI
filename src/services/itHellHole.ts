import { BrowserSecuritySettings } from './cookieService';

export type TarpitProfileId =
  | 'mdm_quarantine'
  | 'ssl_inspection'
  | 'captive_compliance'
  | 'studentkeeper_mdm'
  | 'contentkeeper_audit'
  | 'securly_classroom_trap'
  | 'goguardian_smart_quarantine'
  | 'lightspeed_relay_stall'
  | 'iboss_cloud_trap';

export interface TarpitProfile {
  id: TarpitProfileId;
  label: string;
  agency: string;
  headline: string;
  subline: string;
  ticketCode: string;
  steps: string[];
}

export const TARPIT_PROFILES: Record<TarpitProfileId, TarpitProfile> = {
  mdm_quarantine: {
    id: 'mdm_quarantine',
    label: 'MDM Policy Sync Loop',
    agency: 'Endpoint Compliance & Device Management (v9.4.2)',
    headline: 'Device Policy Re-Synchronization Required',
    subline:
      'Your workstation configuration is undergoing mandatory directory re-validation. Do not close this window while configuration profiles reconcile.',
    ticketCode: 'ERR-MDM-4091',
    steps: [
      'Contacting primary MDM enrollment broker...',
      'Verifying SCEP device identity certificate chain...',
      'Reconciling group policy objects (GPO-EDU-771)...',
      'Auditing local browser extension manifest hashes...',
      'Waiting for upstream directory replication ACK...',
      'Re-validating Kerberos ticket renewal window...',
      'Inspecting DNS resolver split-horizon policy...',
      'Pending compliance attestation sign-off from gateway...',
    ],
  },
  ssl_inspection: {
    id: 'ssl_inspection',
    label: 'TLS Root Audit Stall',
    agency: 'Network Security Gateway · Packet Inspection Unit',
    headline: 'TLS Trust Store Verification in Progress',
    subline:
      'Automated inspection detected a transient certificate revocation check mismatch. Re-evaluating trusted root authorities.',
    ticketCode: 'ERR-PKI-8824',
    steps: [
      'Fetching OCSP stapling response from root responder...',
      'Downloading updated Certificate Revocation List (CRLDP)...',
      'Cross-checking SHA-256 leaf fingerprint against policy...',
      'Holding outbound TLS 1.3 handshake queue for verification...',
      'Re-indexing intermediate CA bundle integrity...',
      'Retrying proxy PAC script evaluation on interface en0...',
      'Waiting for firewall policy daemon heartbeat...',
    ],
  },
  captive_compliance: {
    id: 'captive_compliance',
    label: 'Captive Filter Quarantine',
    agency: 'Campus Acceptable Use · Session Audit Portal',
    headline: 'Network Session Held for Compliance Review',
    subline:
      'Bandwidth telemetry triggered an automatic captive quarantine hold. Automated clearance probes are running.',
    ticketCode: 'ERR-NET-3107',
    steps: [
      'Probing captive portal authentication lease...',
      'Checking VLAN quarantine isolation table...',
      'Evaluating egress packet timing histogram...',
      'Querying Radius accounting server for session token...',
      'Awaiting automated clean-bill clearance packet...',
      'Re-testing upstream gateway reachability...',
      'Scheduling secondary compliance re-check...',
    ],
  },
  studentkeeper_mdm: {
    id: 'studentkeeper_mdm',
    label: 'StudentKeeper Deep Trap',
    agency: 'StudentKeeper District Cloud Inspection (v9.8.4)',
    headline: 'StudentKeeper Mandatory Endpoint Hold',
    subline:
      'District policy enforcement intercepted outbound media telemetry for deep categorization verification.',
    ticketCode: 'ERR-SK-9942',
    steps: [
      'Handshaking with StudentKeeper regional telemetry cluster...',
      'Verifying enrolled Chromebook / managed workstation serial...',
      'Auditing local proxy PAC bypass exceptions...',
      'Cross-checking district Acceptable Use signature policy...',
      'Re-queuing endpoint inspection lease in SOC queue...',
      'Pending counselor & IT administrator dual attestation...',
    ],
  },
  contentkeeper_audit: {
    id: 'contentkeeper_audit',
    label: 'ContentKeeper SSL Loop',
    agency: 'ContentKeeper Academic Web Filter Gateway',
    headline: 'ContentKeeper Decrypt & Categorize Queue',
    subline:
      'Active TLS stream requires mandatory deep content inspection before educational clearance.',
    ticketCode: 'ERR-CK-7418',
    steps: [
      'Mounting ContentKeeper intermediate trust certificate...',
      'Scanning payload headers against academic allow-list...',
      'Checking Student-Safety severity classifier heuristics...',
      'Awaiting upstream category cache invalidation...',
      'Extending temporary quarantine lease (+180 seconds)...',
    ],
  },
  securly_classroom_trap: {
    id: 'securly_classroom_trap',
    label: 'Securly Classroom Lock',
    agency: 'Securly Filter & Classroom Compliance Portal',
    headline: 'Securly Session Held for Faculty Verification',
    subline:
      'Automated classroom policy detected an uncategorized navigation event requiring verification.',
    ticketCode: 'ERR-SEC-8820',
    steps: [
      'Polling active teacher classroom roster state...',
      'Auditing extension heartbeat and OAuth token claims...',
      'Inspecting WebSocket frame compliance headers...',
      'Re-validating campus bell-schedule policy window...',
    ],
  },
  goguardian_smart_quarantine: {
    id: 'goguardian_smart_quarantine',
    label: 'GoGuardian Admin Quarantine',
    agency: 'GoGuardian Fleet & Smart Alerts Gateway',
    headline: 'GoGuardian Scene Compliance Re-Check',
    subline:
      'Smart Alert classifier placed the current tab session under temporary review lock.',
    ticketCode: 'ERR-GG-5519',
    steps: [
      'Syncing GoGuardian Teacher Scene allowlist rules...',
      'Hashing active tab DOM signature for audit log...',
      'Re-checking DNS-over-HTTPS policy enforcement...',
      'Waiting for district fleet console release ACK...',
    ],
  },
  lightspeed_relay_stall: {
    id: 'lightspeed_relay_stall',
    label: 'Lightspeed Relay Stall',
    agency: 'Lightspeed Filter & Relay Agent (LSR-11)',
    headline: 'Lightspeed Relay Agent Synchronization Loop',
    subline:
      'Local filtering daemon is re-downloading district policy manifests before permitting navigation.',
    ticketCode: 'ERR-LS-6204',
    steps: [
      'Querying Lightspeed Smart Agent daemon port...',
      'Refreshing category ruleset (Academic v2026.12)...',
      'Testing fallback PAC resolver consistency...',
      'Holding socket queue pending agent heartbeat...',
    ],
  },
  iboss_cloud_trap: {
    id: 'iboss_cloud_trap',
    label: 'iBoss Zero-Trust Tarpit',
    agency: 'iBoss Cloud SWG · District Zero-Trust Node',
    headline: 'iBoss Cloud Gateway Policy Attestation',
    subline:
      'Cloud connector detected encrypted traffic requiring Zero-Trust container validation.',
    ticketCode: 'ERR-IBS-3381',
    steps: [
      'Authenticating iBoss cloud node routing token...',
      'Verifying SAML district identity assertion TTL...',
      'Scanning outbound SNI policy compliance rules...',
      'Awaiting secondary SWG node quorum ACK...',
    ],
  },
};

export interface TarpitState {
  profileId: TarpitProfileId;
  currentStep: number;
  totalSteps: number;
  progressPct: number;
  loopCount: number;
  queueRank: number;
  estimatedWaitMinutes: number;
  logs: string[];
}

export type TarpitAction = 'tick' | 'retry' | 'skip' | 'escalate' | 'diagnostics';

export function formatQueueWaitLabel(estimatedWaitMinutes: number): string {
  const safe = Math.max(1, Math.round(estimatedWaitMinutes));
  const hrs = Math.floor(safe / 60);
  const mins = safe % 60;
  return `${hrs}h ${String(mins).padStart(2, '0')}m`;
}

export function createInitialTarpitState(profileId: TarpitProfileId): TarpitState {
  const profile = TARPIT_PROFILES[profileId] || TARPIT_PROFILES.mdm_quarantine;
  return {
    profileId: profile.id,
    currentStep: 1,
    totalSteps: 12,
    progressPct: 42,
    loopCount: 0,
    queueRank: 1842,
    estimatedWaitMinutes: 877,
    logs: [
      `[${profile.ticketCode}] Session placed into automated IT quarantine verification.`,
      `[01/12] ${profile.steps[0]}`,
    ],
  };
}

export function advanceTarpitState(prev: TarpitState, action: TarpitAction): TarpitState {
  const profile = TARPIT_PROFILES[prev.profileId] || TARPIT_PROFILES.mdm_quarantine;
  const nextStep = prev.currentStep + 1;
  let totalSteps = prev.totalSteps;
  let progressPct = prev.progressPct;
  let loopCount = prev.loopCount;
  let queueRank = prev.queueRank || 1842;
  let estimatedWaitMinutes = prev.estimatedWaitMinutes || 877;
  let note = profile.steps[nextStep % profile.steps.length];

  if (action === 'retry') {
    totalSteps += 3;
    progressPct = Math.max(24, prev.progressPct - 18);
    loopCount += 1;
    queueRank += 47;
    estimatedWaitMinutes += 35;
    note = `Manual retry queued: restarting verification batch (+3 compliance checks).`;
  } else if (action === 'skip') {
    totalSteps += 4;
    progressPct = Math.max(31, prev.progressPct - 12);
    loopCount += 1;
    queueRank += 118;
    estimatedWaitMinutes += 64;
    note = `Policy override denied (${profile.ticketCode}): mandatory secondary audit appended.`;
  } else if (action === 'escalate') {
    totalSteps += 5;
    progressPct = Math.max(19, prev.progressPct - 21);
    loopCount += 1;
    queueRank += 250;
    estimatedWaitMinutes += 140;
    note = `IT Ticket #${40900 + loopCount} logged; holding endpoint until helpdesk acknowledgment.`;
  } else if (action === 'diagnostics') {
    totalSteps += 2;
    progressPct = Math.min(96, prev.progressPct + 1);
    estimatedWaitMinutes += 12;
    note = `Diagnostics archive queued: hashing policy manifests before release...`;
  } else {
    // Sisyphus progress bar: climbs toward 97%, then detects an extra check and drops back to ~78%
    if (prev.progressPct >= 95) {
      totalSteps += 3;
      progressPct = 78;
      loopCount += 1;
      estimatedWaitMinutes += 18;
      note = `Detected unverified policy delta — extending verification (+3 steps).`;
    } else {
      progressPct = Math.min(97, prev.progressPct + (prev.progressPct < 80 ? 7 : 3));
    }
  }

  const labelStep = String(nextStep).padStart(2, '0');
  const labelTotal = String(totalSteps).padStart(2, '0');
  const nextLogs = [...prev.logs, `[${labelStep}/${labelTotal}] ${note}`].slice(-14);

  return {
    profileId: profile.id,
    currentStep: nextStep,
    totalSteps,
    progressPct,
    loopCount,
    queueRank,
    estimatedWaitMinutes,
    logs: nextLogs,
  };
}

export const BUREAUCRAT_PASSCODE = 'Wikipedia';
export const ADMIN_REENTRY_PASSCODE = 'W1kipedia';

export function canAccessItHellHole(params: {
  isGuest: boolean;
  activeTab: string;
  isAdminUnlocked: boolean;
}): boolean {
  return !params.isGuest && params.activeTab === 'admin' && params.isAdminUnlocked;
}

export function canAccessBureaucratSettings(params: {
  isGuest: boolean;
  activeTab: string;
  isAdminUnlocked: boolean;
  isBureaucratUnlocked: boolean;
}): boolean {
  return (
    canAccessItHellHole(params) &&
    params.isBureaucratUnlocked
  );
}

export function buildFullLockdownSettings(current: BrowserSecuritySettings): BrowserSecuritySettings {
  return {
    ...current,
    stealthMode: true,
    e2eeEnabled: true,
    strictHttps: true,
    stripTrackers: true,
    zeroTraceHistory: true,
    zeroDirectConnections: true,
    wipeOnPanic: true,
    packetPadding: true,
    chaffNoise: true,
    tabDisguise: current.tabDisguise === 'off' ? 'docs' : current.tabDisguise,
  };
}

export function generateDecoyAuditTranscript(profileId: TarpitProfileId): string {
  const profile = TARPIT_PROFILES[profileId] || TARPIT_PROFILES.mdm_quarantine;
  const iso = new Date().toISOString();
  return [
    `=== WORKSTATION COMPLIANCE TRANSCRIPT (${profile.ticketCode}) ===`,
    `Timestamp (UTC): ${iso}`,
    `Policy Profile : ${profile.label}`,
    `Active Cloak   : Academic Document / LMS Session`,
    `Network State  : TLS-Only · WebRTC Disabled · Tracker Strip Active`,
    `Session Trace  : Zero-Trace Ephemeral RAM (0 persisted URLs)`,
    `Action Status  : Cleared for academic coursework only`,
  ].join('\n');
}

export function generateOfficialItComplianceBadge(profileId: TarpitProfileId): string {
  const profile = TARPIT_PROFILES[profileId] || TARPIT_PROFILES.studentkeeper_mdm;
  return `${profile.agency} · REF:${profile.ticketCode} · POLICY:ENFORCED · AUP-VERIFIED`;
}

export interface BrowserLeakAuditReport {
  checkedAt: string;
  webCryptoAvailable: boolean;
  webrtcExposed: boolean;
  webdriverFlag: boolean;
  documentTitle: string;
  hardwareThreads: number | null;
  localStorageKeys: number;
  cookiePairs: number;
  chromiumStatus: {
    online: boolean;
    activeSessions: number;
    maxSessions: number;
    chromiumBinary: string | null;
  } | null;
}

export async function runBrowserLeakAudit(): Promise<BrowserLeakAuditReport> {
  let chromiumStatus: BrowserLeakAuditReport['chromiumStatus'] = null;
  try {
    const res = await fetch('/api/chromium/status');
    if (res.ok) {
      const data = await res.json();
      chromiumStatus = {
        online: Boolean(data.available),
        activeSessions: Number(data.activeSessions || 0),
        maxSessions: Number(data.maxSessions || 4),
        chromiumBinary: typeof data.executable === 'string' ? data.executable : null,
      };
    }
  } catch {
    chromiumStatus = null;
  }

  const webrtcExposed =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as Record<string, unknown>).RTCPeerConnection ||
        (window as unknown as Record<string, unknown>).webkitRTCPeerConnection
    );

  let localStorageKeys = 0;
  try {
    localStorageKeys = typeof localStorage !== 'undefined' ? localStorage.length : 0;
  } catch {
    localStorageKeys = 0;
  }

  let cookiePairs = 0;
  try {
    cookiePairs =
      typeof document !== 'undefined' && document.cookie
        ? document.cookie.split(';').filter((c) => c.trim().length > 0).length
        : 0;
  } catch {
    cookiePairs = 0;
  }

  return {
    checkedAt: new Date().toLocaleTimeString(),
    webCryptoAvailable:
      typeof window !== 'undefined' && Boolean(window.crypto && window.crypto.subtle),
    webrtcExposed,
    webdriverFlag: typeof navigator !== 'undefined' && Boolean(navigator.webdriver),
    documentTitle: typeof document !== 'undefined' ? document.title : 'Unknown',
    hardwareThreads:
      typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
        ? navigator.hardwareConcurrency
        : null,
    localStorageKeys,
    cookiePairs,
    chromiumStatus,
  };
}
