import React, { useEffect, useState } from 'react';
import { ShieldAlert, RefreshCw, Terminal, Lock, AlertTriangle } from 'lucide-react';
import {
  ADMIN_REENTRY_PASSCODE,
  TARPIT_PROFILES,
  TarpitProfileId,
  TarpitState,
  advanceTarpitState,
  createInitialTarpitState,
  formatQueueWaitLabel,
} from '../../services/itHellHole';

const ENDLESS_CHECK_POOL = [
  'Attest workstation TLS inspection trust root is managed by district IT',
  'Confirm StudentKeeper / ContentKeeper classroom daemon heartbeat',
  'Verify zero local split-tunnel proxy or extension overrides active',
  'Acknowledge acceptable use session digest audit logging',
  'Verify upstream RADIUS / SAML directory token expiration lease',
  'Confirm MDM SCEP hardware attestation certificate chain valid',
];

interface ItHellHoleOverlayProps {
  profileId: TarpitProfileId;
  onExit: () => void;
  adminPasscode?: string;
}

export const ItHellHoleOverlay: React.FC<ItHellHoleOverlayProps> = ({
  profileId,
  onExit,
  adminPasscode = ADMIN_REENTRY_PASSCODE,
}) => {
  const profile = TARPIT_PROFILES[profileId] || TARPIT_PROFILES.mdm_quarantine;
  const [trapState, setTrapState] = useState<TarpitState>(() => createInitialTarpitState(profile.id));
  const [checks, setChecks] = useState<Array<{ id: number; label: string; checked: boolean }>>([
    { id: 1, label: ENDLESS_CHECK_POOL[0], checked: false },
    { id: 2, label: ENDLESS_CHECK_POOL[1], checked: false },
  ]);
  const [showOverridePrompt, setShowOverridePrompt] = useState(false);
  const [overrideInput, setOverrideInput] = useState('');
  const [overrideError, setOverrideError] = useState(false);

  // Endless automatic background compliance loop ticks
  useEffect(() => {
    const timer = window.setInterval(() => {
      setTrapState((prev) => advanceTarpitState(prev, 'tick'));
    }, 3200);
    return () => window.clearInterval(timer);
  }, []);

  // Safe admin hotkey escape: Ctrl + Shift + Backspace
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key === 'Backspace') {
        e.preventDefault();
        e.stopPropagation();
        onExit();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onExit]);

  const handleToggleChecklist = (id: number) => {
    setChecks((prev) => {
      const updated = prev.map((c) => (c.id === id ? { ...c, checked: !c.checked } : c));
      if (updated.length < 7 && updated.filter((c) => c.checked).length === updated.length) {
        const nextLabel = ENDLESS_CHECK_POOL[updated.length % ENDLESS_CHECK_POOL.length];
        return [...updated, { id: updated.length + 1, label: nextLabel, checked: false }];
      }
      return updated;
    });
    setTrapState((prev) => advanceTarpitState(prev, 'diagnostics'));
  };

  const handleAdminOverrideSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (overrideInput.trim() === adminPasscode) {
      onExit();
    } else {
      setOverrideError(true);
      setOverrideInput('');
      setTrapState((prev) => advanceTarpitState(prev, 'skip'));
    }
  };

  return (
    <div
      className="fixed inset-0 z-[10000] bg-[#eef2f6] text-[#1e293b] flex flex-col font-sans select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Endpoint Compliance Verification"
    >
      {/* Corporate IT Top Bar */}
      <header className="bg-[#0f172a] text-white px-6 py-3 flex items-center justify-between border-b border-slate-800">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0">
            <ShieldAlert className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold tracking-wide uppercase truncate">{profile.agency}</div>
            <div className="text-[11px] text-slate-400 font-mono truncate">
              Session Hold · Queue #{trapState.queueRank.toLocaleString()} · Est. Wait {formatQueueWaitLabel(trapState.estimatedWaitMinutes)}
            </div>
          </div>
        </div>
        <div className="text-xs font-mono text-amber-300 bg-amber-950/60 border border-amber-800/70 px-2.5 py-1 rounded shrink-0">
          {profile.ticketCode}
        </div>
      </header>

      {/* Main Quarantine Card */}
      <main className="flex-1 overflow-y-auto flex items-center justify-center p-6">
        <div className="w-full max-w-2xl bg-white border border-slate-300 rounded-lg shadow-sm overflow-hidden">
          <div className="p-6 border-b border-slate-200 space-y-2">
            <div className="flex items-center gap-2 text-amber-700 text-xs font-bold uppercase tracking-wider">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Mandatory Endpoint Policy Check</span>
            </div>
            <h1 className="text-lg font-bold text-slate-900">{profile.headline}</h1>
            <p className="text-xs text-slate-600 leading-relaxed">{profile.subline}</p>
          </div>

          <div className="p-6 space-y-4">
            {/* Endless Sisyphus Progress Bar */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-medium text-slate-700">
                <span>
                  Verification Step {trapState.currentStep} of {trapState.totalSteps}
                  {trapState.loopCount > 0 ? ` · Re-Queued Batch #${trapState.loopCount}` : ''}
                </span>
                <span className="font-mono tabular-nums text-slate-900 font-semibold">
                  {trapState.progressPct}%
                </span>
              </div>
              <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#1d4ed8] transition-all duration-500"
                  style={{ width: `${trapState.progressPct}%` }}
                />
              </div>
            </div>

            {/* Endless Compliance Checkboxes */}
            <div className="rounded border border-slate-200 bg-slate-50 p-3 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Mandatory Attestation Checklist
              </div>
              {checks.map((item) => (
                <label
                  key={item.id}
                  className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={item.checked}
                    onChange={() => handleToggleChecklist(item.id)}
                    className="rounded border-slate-400"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>

            {/* Live Bureaucratic Verification Console */}
            <div className="rounded border border-slate-200 bg-slate-950 text-slate-200 p-3.5 font-mono text-[11px] space-y-1.5 h-44 overflow-y-auto">
              <div className="flex items-center gap-1.5 text-slate-400 pb-1 border-b border-slate-800">
                <Terminal className="w-3.5 h-3.5 shrink-0" />
                <span>compliance-agent.log</span>
              </div>
              {trapState.logs.map((line, i) => (
                <div key={`${i}-${line.slice(0, 14)}`} className="leading-relaxed text-slate-300">
                  {line}
                </div>
              ))}
            </div>

            {/* Decoy Interactive Actions — every click loops deeper */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTrapState((prev) => advanceTarpitState(prev, 'retry'))}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                  <span>Retry Verification</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTrapState((prev) => advanceTarpitState(prev, 'diagnostics'))}
                  className="px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors"
                >
                  Run Diagnostics
                </button>
                <button
                  type="button"
                  onClick={() => setTrapState((prev) => advanceTarpitState(prev, 'skip'))}
                  className="px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors"
                >
                  Bypass Check
                </button>
              </div>
              <button
                type="button"
                onClick={() => setTrapState((prev) => advanceTarpitState(prev, 'escalate'))}
                className="px-3 py-1.5 rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-medium transition-colors"
              >
                Escalate to Helpdesk
              </button>
            </div>

            {/* Hidden Admin Passcode Unlock Form (revealed only by double-clicking footer ticket code) */}
            {showOverridePrompt && (
              <form
                onSubmit={handleAdminOverrideSubmit}
                className="p-3 rounded border border-slate-300 bg-slate-50 flex flex-wrap items-center gap-2"
              >
                <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <input
                  type="password"
                  value={overrideInput}
                  onChange={(e) => {
                    setOverrideInput(e.target.value);
                    if (overrideError) setOverrideError(false);
                  }}
                  placeholder="Administrator re-entry password"
                  autoFocus
                  className={`flex-1 min-w-[180px] px-2.5 py-1 text-xs rounded border bg-white text-slate-900 font-mono outline-none ${
                    overrideError ? 'border-red-500' : 'border-slate-300 focus:border-slate-500'
                  }`}
                />
                <button
                  type="submit"
                  className="px-3 py-1 rounded bg-slate-900 text-white text-xs font-medium"
                >
                  Authorize
                </button>
                <button
                  type="button"
                  onClick={() => setShowOverridePrompt(false)}
                  className="px-2 py-1 text-xs text-slate-500 hover:text-slate-700"
                >
                  Cancel
                </button>
              </form>
            )}
          </div>

          <footer className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
            <span>Managed Policy Enforcement · Do not power off endpoint</span>
            <button
              type="button"
              onDoubleClick={() => setShowOverridePrompt((v) => !v)}
              className="font-mono text-slate-500 hover:text-slate-700 cursor-default"
              title="Reference code"
            >
              {profile.ticketCode}
            </button>
          </footer>
        </div>
      </main>
    </div>
  );
};
