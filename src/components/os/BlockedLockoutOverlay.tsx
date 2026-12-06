import React, { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Clock,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  ModerationBlockClientRecord,
  PARTIAL_CAPABILITY_META,
  UnblockRequestClientRecord,
  fetchAccessStatus,
  fetchMyUnblockRequests,
  formatBlockRemaining,
  submitUnblockRequest,
} from '../../services/userTelemetryClient';
import { ADMIN_REENTRY_PASSCODE } from '../apps/SettingsApp';
import { sound } from '../../services/sound';

interface BlockedLockoutOverlayProps {
  block: ModerationBlockClientRecord;
  nowTs: number;
  mode?: 'full-lockout' | 'appeal-modal';
  isAdminSession?: boolean;
  onRefreshStatus: () => Promise<void> | void;
  onCloseModal?: () => void;
  onAdminRecovery?: (passcode: string) => Promise<boolean | void> | boolean | void;
}

const BLOCK_LABELS: Record<ModerationBlockClientRecord['type'], string> = {
  hard_block: 'Hard Block · Full OS Lockout',
  soft_block: 'Soft Block · Restricted Mode',
  partial_block: 'Partial Block · App & Feature Restrictions',
  username_violation: 'Username Policy Lock',
  messaging_block: 'Nova Messaging Block',
};

export const BlockedLockoutOverlay: React.FC<BlockedLockoutOverlayProps> = ({
  block,
  nowTs,
  mode = 'full-lockout',
  isAdminSession = false,
  onRefreshStatus,
  onCloseModal,
  onAdminRecovery,
}) => {
  const [appealMessage, setAppealMessage] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [myRequests, setMyRequests] = useState<UnblockRequestClientRecord[]>([]);
  const [showNewAppealForm, setShowNewAppealForm] = useState(false);

  // Admin self-test recovery gate (only rendered if browser already holds active admin session)
  const [showRecoveryPrompt, setShowRecoveryPrompt] = useState(false);
  const [recoveryPasscode, setRecoveryPasscode] = useState('');
  const [recoveryError, setRecoveryError] = useState<string | null>(null);

  const loadMine = useCallback(async () => {
    const res = await fetchMyUnblockRequests();
    if (res) {
      setMyRequests(res.requests);
    }
  }, []);

  useEffect(() => {
    void loadMine();
    const timer = window.setInterval(() => {
      void loadMine();
    }, 8000);
    return () => window.clearInterval(timer);
  }, [loadMine, block.id]);

  const latestForBlock =
    myRequests.find((r) => r.blockId === block.id) ||
    myRequests.find((r) => r.status === 'pending') ||
    myRequests[0] ||
    null;

  const hasPending = latestForBlock?.status === 'pending';

  const handleSubmitAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (appealMessage.trim().length < 3) {
      setErrorMsg('Please explain why your block should be lifted (at least 3 characters).');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setSuccessNotice(null);
    sound.playClick();

    const result = await submitUnblockRequest({
      appealMessage: appealMessage.trim(),
      requesterEmail: contactEmail.trim(),
    });

    setSubmitting(false);

    if (!result.ok) {
      setErrorMsg(result.error);
      return;
    }

    sound.playNotification();
    setAppealMessage('');
    setShowNewAppealForm(false);
    setSuccessNotice(
      result.updated
        ? `Updated unblock request ${result.request.id}. An administrator will review it.`
        : `Unblock request ${result.request.id} submitted for administrator review.`
    );
    await loadMine();
  };

  const handleRecheck = async () => {
    setChecking(true);
    sound.playClick();
    try {
      await Promise.all([fetchAccessStatus(), loadMine(), Promise.resolve(onRefreshStatus())]);
    } finally {
      setChecking(false);
    }
  };

  const handleVerifyAdminRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = recoveryPasscode.trim();
    if (clean !== ADMIN_REENTRY_PASSCODE) {
      setRecoveryError('Incorrect admin re-entry password.');
      return;
    }
    setRecoveryError(null);
    const result = await onAdminRecovery?.(clean);
    if (result === false) {
      setRecoveryError('Unable to verify admin re-entry password.');
      return;
    }
    sound.playNotification();
  };

  return (
    <div
      className={`fixed inset-0 ${
        mode === 'full-lockout' ? 'z-[300] bg-slate-950/98' : 'z-[240] bg-slate-950/85'
      } backdrop-blur-xl flex items-center justify-center p-4 overflow-y-auto`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="novaos-blocked-heading"
    >
      <div className="w-full max-w-lg my-auto bg-slate-900 border border-rose-500/50 rounded-2xl shadow-2xl p-6 space-y-5">
        {/* Top Header */}
        <div className="relative flex flex-col items-center text-center space-y-2.5">
          {mode === 'appeal-modal' && onCloseModal && (
            <button
              type="button"
              onClick={onCloseModal}
              className="absolute right-0 top-0 p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              aria-label="Close unblock request dialog"
            >
              <X className="w-4 h-4" />
            </button>
          )}

          <div className="w-14 h-14 rounded-2xl bg-rose-500/15 border border-rose-500/40 flex items-center justify-center text-rose-400">
            <Ban className="w-7 h-7" />
          </div>

          <div className="space-y-1">
            <h1
              id="novaos-blocked-heading"
              className="text-3xl font-black tracking-tight text-rose-400"
            >
              BLOCKED.
            </h1>
            <p className="text-xs font-medium text-slate-300">
              {mode === 'full-lockout'
                ? 'Your access to NovaOS has been locked by an administrator.'
                : 'Your account is currently restricted under an active moderation block.'}
            </p>
          </div>
        </div>

        {/* Block Metadata Details */}
        <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-2.5 text-xs">
          <div className="flex items-start justify-between gap-3">
            <span className="text-slate-400 shrink-0">Reason</span>
            <span className="text-slate-100 font-medium text-right">{block.reason}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-slate-400">Block Type</span>
            <span className="text-rose-300 font-semibold">{BLOCK_LABELS[block.type]}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-slate-400">Time Frame</span>
            <span className="inline-flex items-center gap-1.5 font-mono tabular-nums font-semibold text-amber-300">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>
                {block.durationMode === 'indefinite'
                  ? 'Indefinite'
                  : formatBlockRemaining(block.expiresAt, nowTs)}
              </span>
            </span>
          </div>
          {block.expiresAt && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-400">Expires At</span>
              <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                {new Date(block.expiresAt).toLocaleString()}
              </span>
            </div>
          )}
          {((block.blockedApps && block.blockedApps.length > 0) ||
            (block.blockedCapabilities && block.blockedCapabilities.length > 0)) && (
            <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
              {block.blockedApps && block.blockedApps.length > 0 && (
                <div className="flex items-start justify-between gap-3">
                  <span className="text-slate-400 shrink-0">Blocked Apps</span>
                  <div className="flex flex-wrap justify-end gap-1">
                    {block.blockedApps.map((appId) => (
                      <span
                        key={appId}
                        className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-[10px] font-mono text-rose-200"
                      >
                        {appId}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {block.blockedCapabilities && block.blockedCapabilities.length > 0 && (
                <div className="flex items-start justify-between gap-3">
                  <span className="text-slate-400 shrink-0">Restricted Features</span>
                  <div className="flex flex-wrap justify-end gap-1">
                    {block.blockedCapabilities.map((cap) => (
                      <span
                        key={cap}
                        className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] text-amber-200"
                      >
                        {PARTIAL_CAPABILITY_META[cap]?.label || cap}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Existing Appeal Status Card (if submitted) */}
        {latestForBlock && !showNewAppealForm && (
          <div
            className={`rounded-xl border p-4 space-y-2 text-xs ${
              latestForBlock.status === 'pending'
                ? 'bg-amber-950/30 border-amber-500/40 text-amber-100'
                : latestForBlock.status === 'approved'
                  ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-100'
                  : 'bg-rose-950/30 border-rose-500/40 text-rose-100'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold">
                {latestForBlock.status === 'pending' ? (
                  <>
                    <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="text-amber-300">Unblock Request Pending</span>
                  </>
                ) : latestForBlock.status === 'approved' ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span className="text-emerald-300">Unblock Request Approved</span>
                  </>
                ) : (
                  <>
                    <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span className="text-rose-300">Unblock Request Denied</span>
                  </>
                )}
              </div>
              <span className="font-mono text-[11px] opacity-80">{latestForBlock.id}</span>
            </div>

            <p className="text-slate-200 leading-relaxed whitespace-pre-wrap">
              {latestForBlock.appealMessage}
            </p>

            {latestForBlock.adminNote && (
              <div className="pt-2 border-t border-white/10 text-[11px] text-slate-300">
                <strong className="text-white">Administrator Note:</strong> {latestForBlock.adminNote}
              </div>
            )}

            <div className="pt-1 flex items-center justify-between gap-2 text-[11px] text-slate-400">
              <span>Submitted {new Date(latestForBlock.createdAt).toLocaleString()}</span>
              <button
                type="button"
                onClick={() => {
                  setShowNewAppealForm(true);
                  setAppealMessage(hasPending ? latestForBlock.appealMessage : '');
                  setContactEmail(latestForBlock.requesterEmail || '');
                }}
                className="text-sky-300 hover:text-sky-200 font-semibold underline underline-offset-2"
              >
                {hasPending ? 'Update Request' : 'Submit a New Request'}
              </button>
            </div>
          </div>
        )}

        {/* Submit an Unblock Request Form */}
        {(!latestForBlock || showNewAppealForm) && (
          <form
            onSubmit={handleSubmitAppeal}
            className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                <ShieldAlert className="w-4 h-4 text-sky-400 shrink-0" />
                <span>Submit an Unblock Request</span>
              </div>
              {latestForBlock && showNewAppealForm && (
                <button
                  type="button"
                  onClick={() => setShowNewAppealForm(false)}
                  className="text-[11px] text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="novaos-unblock-msg" className="block text-[11px] text-slate-400">
                Explain why this block should be removed
              </label>
              <textarea
                id="novaos-unblock-msg"
                rows={3}
                value={appealMessage}
                onChange={(e) => {
                  setAppealMessage(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                maxLength={1500}
                placeholder="Write your unblock request for the administrator..."
                className="w-full bg-slate-900 border border-slate-700 focus:border-sky-500 rounded-lg px-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none resize-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="novaos-unblock-email" className="block text-[11px] text-slate-400">
                Contact Email (optional)
              </label>
              <input
                id="novaos-unblock-email"
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                maxLength={140}
                placeholder="you@example.com"
                className="w-full bg-slate-900 border border-slate-700 focus:border-sky-500 rounded-lg px-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none"
              />
            </div>

            {errorMsg && (
              <div className="text-xs text-rose-400 font-medium" role="alert">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-xs font-bold text-white inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submitting ? 'Submitting Request...' : 'Submit an Unblock Request'}</span>
            </button>
          </form>
        )}

        {successNotice && (
          <div className="rounded-lg bg-emerald-950/40 border border-emerald-500/40 px-3 py-2 text-xs text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{successNotice}</span>
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleRecheck()}
            disabled={checking}
            className="flex-1 py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white inline-flex items-center justify-center gap-2 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
            <span>{checking ? 'Checking...' : 'Re-Check Access Status'}</span>
          </button>
          {mode === 'appeal-modal' && onCloseModal && (
            <button
              type="button"
              onClick={onCloseModal}
              className="py-2.5 px-4 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-300 transition-colors"
            >
              Close
            </button>
          )}
        </div>

        {/* Admin Self-Test Recovery (only rendered if browser already holds active Admin session) */}
        {isAdminSession && onAdminRecovery && (
          <div className="pt-3 border-t border-slate-800/80 space-y-2">
            {!showRecoveryPrompt ? (
              <button
                type="button"
                onClick={() => setShowRecoveryPrompt(true)}
                className="w-full text-[11px] text-slate-400 hover:text-amber-300 inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Administrator Session Active · Lift Block &amp; Re-Enter</span>
              </button>
            ) : (
              <form onSubmit={(e) => void handleVerifyAdminRecovery(e)} className="flex items-center gap-2">
                <input
                  type="password"
                  value={recoveryPasscode}
                  onChange={(e) => {
                    setRecoveryPasscode(e.target.value);
                    setRecoveryError(null);
                  }}
                  placeholder="Enter admin re-entry password"
                  className="flex-1 bg-slate-950 border border-slate-700 focus:border-amber-500 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-xs font-semibold text-white shrink-0"
                >
                  Unlock
                </button>
              </form>
            )}
            {recoveryError && (
              <p className="text-[11px] text-rose-400 text-center">{recoveryError}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
