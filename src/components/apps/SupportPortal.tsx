import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Inbox,
  LayoutDashboard,
  Lock,
  RefreshCw,
  Scale,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { cookieService } from '../../services/cookieService';
import { sound } from '../../services/sound';
import type { SupportRequestItem, SupportStatus } from './SupportContactSection';

interface SupportPortalProps {
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
}

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const SupportPortal: React.FC<SupportPortalProps> = ({ onNotify }) => {
  const [isAdmin, setIsAdmin] = useState<boolean>(() => {
    try {
      return localStorage.getItem('novaos_messages_admin') === 'true';
    } catch {
      return false;
    }
  });
  const [username, setUsername] = useState<string>(
    () => cookieService.getChosenUsername() || 'Administrator'
  );

  const [requests, setRequests] = useState<SupportRequestItem[]>([]);
  const [counts, setCounts] = useState({ total: 0, open: 0, answered: 0, closed: 0 });
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | SupportStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [sendingReplyId, setSendingReplyId] = useState<string | null>(null);

  const fetchRequests = useCallback(async (adminOverride?: boolean) => {
    const adminFlag = adminOverride !== undefined ? adminOverride : isAdmin;
    if (!adminFlag) {
      setRequests([]);
      setCounts({ total: 0, open: 0, answered: 0, closed: 0 });
      return;
    }
    try {
      setLoading(true);
      const res = await fetch('/api/support/requests', {
        headers: { 'x-support-admin': 'true' },
      });
      if (!res.ok) return;
      const data = await res.json();
      setRequests(Array.isArray(data.requests) ? data.requests : []);
      if (data.counts) setCounts(data.counts);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  useEffect(() => {
    const syncAdmin = () => {
      let enabled = false;
      try {
        enabled = localStorage.getItem('novaos_messages_admin') === 'true';
      } catch {
        enabled = false;
      }
      setIsAdmin(enabled);
      fetchRequests(enabled);
    };
    const onAdminEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ enabled?: boolean }>).detail;
      const next = detail && typeof detail.enabled === 'boolean' ? detail.enabled : true;
      setIsAdmin(next);
      fetchRequests(next);
    };
    const syncUser = () => {
      const u = cookieService.getChosenUsername();
      if (u) setUsername(u);
    };
    window.addEventListener('novaos:admin-granted', syncAdmin);
    window.addEventListener('app:admin-mode', onAdminEvent);
    window.addEventListener('storage', syncAdmin);
    window.addEventListener('novaos:username-changed', syncUser);
    return () => {
      window.removeEventListener('novaos:admin-granted', syncAdmin);
      window.removeEventListener('app:admin-mode', onAdminEvent);
      window.removeEventListener('storage', syncAdmin);
      window.removeEventListener('novaos:username-changed', syncUser);
    };
  }, [fetchRequests]);

  const handleSendAdminAnswer = async (reqItem: SupportRequestItem) => {
    const draft = (replyDrafts[reqItem.id] || '').trim();
    if (!draft || sendingReplyId || !isAdmin) return;

    setSendingReplyId(reqItem.id);
    sound.playClick();
    try {
      const res = await fetch(`/api/support/requests/${encodeURIComponent(reqItem.id)}/reply`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-support-admin': 'true',
        },
        body: JSON.stringify({
          text: draft,
          author: `Admin (${username})`,
        }),
      });
      const data = await res.json();
      if (res.ok && data.request) {
        setReplyDrafts((prev) => ({ ...prev, [reqItem.id]: '' }));
        await fetchRequests(true);
        onNotify?.(`Answered request ${reqItem.id}`, 'success');
      } else {
        onNotify?.(data.error || 'Failed to send reply', 'info');
      }
    } catch {
      onNotify?.('Failed to send reply', 'info');
    } finally {
      setSendingReplyId(null);
    }
  };

  const handleStatusChange = async (id: string, status: SupportStatus) => {
    if (!isAdmin) return;
    sound.playClick();
    try {
      const res = await fetch(`/api/support/requests/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-support-admin': 'true',
        },
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        await fetchRequests(true);
        onNotify?.(`Marked ${id} as ${status}`, 'info');
      }
    } catch {
      // ignore
    }
  };

  const handleDeleteRequest = async (id: string) => {
    if (!isAdmin) return;
    sound.playClick();
    try {
      const res = await fetch(`/api/support/requests/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'x-support-admin': 'true' },
      });
      if (res.ok) {
        await fetchRequests(true);
        onNotify?.(`Removed support request ${id}`, 'info');
      }
    } catch {
      // ignore
    }
  };

  const visibleRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return requests.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (q) {
        const hay = `${r.id} ${r.username} ${r.contactEmail} ${r.category} ${r.subject} ${r.message}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [requests, searchQuery, statusFilter]);

  const statusIndicator = (status: SupportStatus) => {
    if (status === 'answered') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>Answered</span>
        </span>
      );
    }
    if (status === 'closed') {
      return <span className="text-[11px] font-semibold text-slate-400">Closed</span>;
    }
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>Open</span>
      </span>
    );
  };

  // nova://support is strictly reserved for Administrators
  if (!isAdmin) {
    return (
      <div className="flex-1 overflow-y-auto bg-slate-950 text-slate-100 p-6 flex items-center justify-center select-none">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center text-amber-400 shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div className="space-y-1 min-w-0">
              <h2 className="text-base font-bold text-white">Administrator Access Only</h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                <span className="font-mono text-slate-300">nova://support</span> is an internal desk reserved exclusively for authenticated NovaOS Administrators to answer incoming support requests.
              </p>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-800 space-y-3">
            <p className="text-xs text-slate-300 leading-relaxed">
              Need to submit a support question, report a problem, or send a legal notice? Use the Contact Form inside Settings → Legal.
            </p>
            <button
              type="button"
              onClick={() => {
                sound.playClick();
                window.dispatchEvent(new CustomEvent('novaos:open-legal'));
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white transition-colors"
            >
              <Scale className="w-4 h-4 shrink-0" />
              <span>Open Contact Form in Settings → Legal</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto bg-slate-950 text-slate-100 p-5 sm:p-6 select-none">
      <div className="max-w-4xl mx-auto space-y-5">
        {/* Admin Desk Header */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 text-xs text-amber-400 font-semibold">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Administrator Support Desk</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="font-mono text-slate-400">nova://support</span>
            </div>
            <h2 className="text-lg font-bold text-white tracking-tight">
              Incoming Support Requests
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                sound.playClick();
                window.dispatchEvent(
                  new CustomEvent('novaos:open-app', { detail: { appId: 'admindash' } })
                );
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
            >
              <LayoutDashboard className="w-3.5 h-3.5 shrink-0" />
              <span>Open Admin Dashboard</span>
            </button>
            <button
              type="button"
              onClick={() => fetchRequests(true)}
              className="p-2 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-white transition-colors"
              title="Refresh Requests"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
            {(
              [
                { id: 'all', label: `All (${counts.total})` },
                { id: 'open', label: `Open (${counts.open})` },
                { id: 'answered', label: `Answered (${counts.answered})` },
                { id: 'closed', label: `Closed (${counts.closed})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors tabular-nums ${
                  statusFilter === f.id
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
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tickets, user, email..."
              className="w-48 sm:w-64 bg-slate-950 border border-slate-800 focus:border-amber-500 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-200 outline-none"
            />
          </div>
        </div>

        {/* Tickets List */}
        {visibleRequests.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-10 text-center space-y-2 text-slate-400">
            <Inbox className="w-8 h-8 mx-auto opacity-40" />
            <div className="text-xs font-semibold text-slate-300">
              No support requests match the current filter
            </div>
            <p className="text-[11px] text-slate-500">
              Requests submitted from Settings → Legal appear here for administrator review.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {visibleRequests.map((reqItem) => {
              const replyDraft = replyDrafts[reqItem.id] || '';
              return (
                <div
                  key={reqItem.id}
                  className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                        <span className="font-mono font-bold text-sky-300 tabular-nums">
                          {reqItem.id}
                        </span>
                        <span aria-hidden="true">·</span>
                        {statusIndicator(reqItem.status)}
                        <span aria-hidden="true">·</span>
                        <span>{reqItem.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatTime(reqItem.createdAt)}
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-white">{reqItem.subject}</h3>
                      <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2">
                        <span>
                          From <strong className="text-slate-200">{reqItem.username}</strong>
                        </span>
                        {reqItem.contactEmail && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-sky-300">{reqItem.contactEmail}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {reqItem.status !== 'closed' ? (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(reqItem.id, 'closed')}
                          className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-[11px] font-medium text-slate-300 whitespace-nowrap shrink-0"
                        >
                          Close
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(reqItem.id, 'open')}
                          className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-[11px] font-medium text-amber-300 whitespace-nowrap shrink-0"
                        >
                          Reopen
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteRequest(reqItem.id)}
                        className="p-1.5 rounded-lg bg-slate-950 hover:bg-rose-950/60 border border-slate-800 text-slate-400 hover:text-rose-400 transition-colors"
                        title="Delete Request"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 whitespace-pre-wrap select-text leading-relaxed">
                    {reqItem.message}
                  </div>

                  {reqItem.replies.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-slate-800">
                      {reqItem.replies.map((rep) => (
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

                  <div className="flex items-start gap-2 pt-1">
                    <textarea
                      rows={2}
                      value={replyDraft}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({
                          ...prev,
                          [reqItem.id]: e.target.value,
                        }))
                      }
                      placeholder="Write an official administrator answer..."
                      className="flex-1 bg-slate-950 border border-slate-800 focus:border-amber-500 rounded-lg px-3 py-2 text-xs text-white outline-none resize-none"
                    />
                    <button
                      type="button"
                      disabled={!replyDraft.trim() || sendingReplyId === reqItem.id}
                      onClick={() => handleSendAdminAnswer(reqItem)}
                      className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
                    >
                      {sendingReplyId === reqItem.id ? 'Sending...' : 'Answer Request'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
