import React, { useEffect, useState } from 'react';
import {
  Flame,
  ShieldAlert,
  Play,
  Activity,
  Trash2,
  Lock,
  Copy,
  Check,
  RefreshCw,
  FileText,
  EyeOff,
} from 'lucide-react';
import { sound } from '../../services/sound';
import { BrowserSecuritySettings, cookieService } from '../../services/cookieService';
import { encryptedTunnel } from '../../services/encryptedTunnel';
import {
  BrowserLeakAuditReport,
  TARPIT_PROFILES,
  TarpitProfileId,
  buildFullLockdownSettings,
  generateDecoyAuditTranscript,
  generateOfficialItComplianceBadge,
  runBrowserLeakAudit,
} from '../../services/itHellHole';

interface ItHellHolePanelProps {
  security: BrowserSecuritySettings;
  onUpdateSecurity: (next: BrowserSecuritySettings) => void;
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
}

const PROFILE_ORDER: TarpitProfileId[] = [
  'studentkeeper_mdm',
  'contentkeeper_audit',
  'securly_classroom_trap',
  'goguardian_smart_quarantine',
  'lightspeed_relay_stall',
  'iboss_cloud_trap',
  'mdm_quarantine',
  'ssl_inspection',
  'captive_compliance',
];

export const ItHellHolePanel: React.FC<ItHellHolePanelProps> = ({
  security,
  onUpdateSecurity,
  onNotify,
}) => {
  const [selectedProfile, setSelectedProfile] = useState<TarpitProfileId>('studentkeeper_mdm');
  const [audit, setAudit] = useState<BrowserLeakAuditReport | null>(null);
  const [isAuditing, setIsAuditing] = useState(false);
  const [isPurgingChromium, setIsPurgingChromium] = useState(false);
  const [copiedTranscript, setCopiedTranscript] = useState(false);

  const refreshAudit = async () => {
    setIsAuditing(true);
    try {
      const report = await runBrowserLeakAudit();
      setAudit(report);
    } finally {
      setIsAuditing(false);
    }
  };

  useEffect(() => {
    void refreshAudit();
  }, []);

  const handleLaunchTarpit = () => {
    sound.playNotification();
    window.dispatchEvent(
      new CustomEvent('novaos:it-hellhole-launch', {
        detail: { profileId: selectedProfile },
      })
    );
  };

  const handlePurgeChromium = async () => {
    if (isPurgingChromium) return;
    sound.playClick();
    setIsPurgingChromium(true);
    try {
      const res = await fetch('/api/chromium/purge', { method: 'POST' });
      if (res.ok) {
        onNotify?.('Purged all live Chromium Incognito contexts', 'success');
      } else {
        onNotify?.('Chromium purge endpoint returned non-OK status', 'info');
      }
      await refreshAudit();
    } catch {
      onNotify?.('Unable to reach Chromium engine purge route', 'info');
    } finally {
      setIsPurgingChromium(false);
    }
  };

  const handleEngageMaxLockdown = () => {
    sound.playNotification();
    const next = buildFullLockdownSettings(security);
    cookieService.setBrowserSecuritySettings(next);
    onUpdateSecurity(next);
    onNotify?.('Maximum Lockdown engaged across all 9 isolation policies', 'success');
    void refreshAudit();
  };

  const handleScorchedEarthWipe = async () => {
    sound.playNotification();
    const locked = buildFullLockdownSettings(security);
    cookieService.setBrowserSecuritySettings(locked);
    onUpdateSecurity(locked);
    await Promise.allSettled([
      encryptedTunnel.purgeAndResetSession(),
      fetch('/api/chromium/purge', { method: 'POST' }),
    ]);
    window.dispatchEvent(new CustomEvent('app:panic-wipe'));
    window.dispatchEvent(new CustomEvent('app:panic-cover'));
  };

  const transcript = generateDecoyAuditTranscript(selectedProfile);

  const handleCopyTranscript = async () => {
    sound.playClick();
    try {
      await navigator.clipboard.writeText(transcript);
      setCopiedTranscript(true);
      window.setTimeout(() => setCopiedTranscript(false), 1800);
      onNotify?.('Copied compliance decoy transcript', 'success');
    } catch {
      onNotify?.('Clipboard unavailable in this frame', 'info');
    }
  };

  const activeProfile = TARPIT_PROFILES[selectedProfile];

  return (
    <div className="space-y-5">
      {/* Banner — Explicitly scoped to Admin Settings Only */}
      <div className="p-5 rounded-xl bg-slate-900 border border-rose-900/60 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-lg bg-rose-950/70 border border-rose-800/70 flex items-center justify-center text-rose-400 shrink-0">
            <Flame className="w-5 h-5" />
          </div>
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-white">The Hell Hole</h3>
              <span className="px-2 py-0.5 rounded bg-rose-950/80 border border-rose-800/60 text-rose-300 text-[10px] font-bold uppercase tracking-wider">
                IT Only · Admin Settings
              </span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Isolated endpoint countermeasures, endless IT quarantine tarpit loops, live Chromium/WebRTC leak probes, and instant session scorch controls. Strictly kept inside Admin Settings and separate from the Admin app.
            </p>
          </div>
        </div>
      </div>

      {/* 1. Endless IT Quarantine Tarpit */}
      <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <h4 className="text-xs font-semibold text-white flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
              <span>IT Quarantine Tarpit Trap</span>
            </h4>
            <p className="text-[11px] text-slate-400">
              Covers the screen in an authentic endlessly looping IT policy verification screen. Clicking Retry, Bypass, or Escalate traps inspectors in deeper queues.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                handleEngageMaxLockdown();
                handleLaunchTarpit();
              }}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold whitespace-nowrap transition-colors"
            >
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Lockdown + Trap</span>
            </button>
            <button
              type="button"
              onClick={handleLaunchTarpit}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-700 hover:bg-rose-600 text-white text-xs font-semibold whitespace-nowrap transition-colors"
            >
              <Play className="w-3.5 h-3.5 shrink-0" />
              <span>Launch Tarpit Trap</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {PROFILE_ORDER.map((id) => {
            const prof = TARPIT_PROFILES[id];
            const isSelected = selectedProfile === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  sound.playClick();
                  setSelectedProfile(id);
                }}
                className={`p-3 rounded-lg border text-left transition-colors ${
                  isSelected
                    ? 'bg-slate-800 border-amber-500/70 text-white'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="text-xs font-semibold truncate">{prof.label}</div>
                <div className="text-[10px] font-mono text-slate-500 mt-0.5 truncate">
                  {prof.ticketCode}
                </div>
              </button>
            );
          })}
        </div>

        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800/90 text-[11px] text-slate-400 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong className="text-slate-200">Safe Admin Exit:</strong> Press{' '}
            <kbd className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-[10px] text-slate-200">
              Ctrl+Shift+Backspace
            </kbd>{' '}
            or double-click footer code{' '}
            <span className="font-mono text-amber-300">{activeProfile.ticketCode}</span> and enter your admin re-entry password.
          </span>
        </div>
      </div>

      {/* 2. Live Leak & Chromium Sandbox Probe */}
      <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h4 className="text-xs font-semibold text-white flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>Endpoint &amp; Chromium Sandbox Audit</span>
            </h4>
            <p className="text-[11px] text-slate-400">
              Real-time browser telemetry check and headless Chromium 155 Incognito pool inspection.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void refreshAudit()}
              disabled={isAuditing}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-100 text-xs font-medium transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isAuditing ? 'animate-spin' : ''}`} />
              <span>Re-Run Audit</span>
            </button>
            <button
              type="button"
              onClick={() => void handlePurgeChromium()}
              disabled={isPurgingChromium}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-950/80 border border-red-900/70 hover:bg-red-900/70 disabled:opacity-50 text-red-200 text-xs font-medium transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>Purge Chromium Pool</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 space-y-0.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">WebRTC API</div>
            <div
              className={`text-xs font-mono font-semibold ${
                audit?.webrtcExposed ? 'text-amber-300' : 'text-emerald-400'
              }`}
            >
              {audit ? (audit.webrtcExposed ? 'Exposed (Relay)' : 'Blocked') : '...'}
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 space-y-0.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">WebCrypto</div>
            <div className="text-xs font-mono font-semibold text-emerald-400">
              {audit ? (audit.webCryptoAvailable ? 'P-521 Ready' : 'Unavailable') : '...'}
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 space-y-0.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Chromium Pool</div>
            <div className="text-xs font-mono font-semibold text-cyan-300 tabular-nums">
              {audit?.chromiumStatus
                ? `${audit.chromiumStatus.activeSessions}/${audit.chromiumStatus.maxSessions} Incognito`
                : 'Offline'}
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 space-y-0.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-500">Local Footprint</div>
            <div className="text-xs font-mono font-semibold text-slate-200 tabular-nums">
              {audit ? `${audit.localStorageKeys} LS · ${audit.cookiePairs} CK` : '...'}
            </div>
          </div>
        </div>

        {audit && (
          <div className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800/80 text-[11px] font-mono text-slate-400 flex flex-wrap items-center justify-between gap-2">
            <span className="truncate">Outer Tab Title: {audit.documentTitle}</span>
            <span className="shrink-0">Audited {audit.checkedAt}</span>
          </div>
        )}
      </div>

      {/* 3. Instant Lockdown, Scorched-Earth Wipe & Decoy Transcript */}
      <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h4 className="text-xs font-semibold text-white flex items-center gap-1.5">
              <Lock className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Hardened Lockdown &amp; Decoy Transcript</span>
            </h4>
            <p className="text-[11px] text-slate-400">
              Lock every privacy layer in one click or wipe keys, Chromium contexts, and open tabs straight into Panic Cover.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleEngageMaxLockdown}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold transition-colors"
            >
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Max Lockdown</span>
            </button>
            <button
              type="button"
              onClick={() => void handleScorchedEarthWipe()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-950 border border-rose-800 hover:bg-rose-900 text-rose-200 text-xs font-semibold transition-colors"
            >
              <EyeOff className="w-3.5 h-3.5 shrink-0" />
              <span>Scorched-Earth Wipe</span>
            </button>
          </div>
        </div>

        <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
              <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>Synthetic Academic Compliance Log</span>
            </span>
            <button
              type="button"
              onClick={() => void handleCopyTranscript()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-200 transition-colors"
            >
              {copiedTranscript ? (
                <Check className="w-3 h-3 text-emerald-400" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              <span>{copiedTranscript ? 'Copied' : 'Copy Log'}</span>
            </button>
          </div>
          <pre className="text-[11px] font-mono text-slate-400 whitespace-pre-wrap leading-relaxed select-all">
            {transcript}
          </pre>
          <div className="pt-2 border-t border-slate-800/80 text-[10px] font-mono text-emerald-400 truncate">
            {generateOfficialItComplianceBadge(selectedProfile)}
          </div>
        </div>
      </div>
    </div>
  );
};
