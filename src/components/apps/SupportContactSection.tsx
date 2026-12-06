import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Mail,
  MessageSquareReply,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { cookieService, LEGAL_REDIRECT_EMAIL } from '../../services/cookieService';
import { sound } from '../../services/sound';

export type SupportStatus = 'open' | 'answered' | 'closed';

export interface SupportReply {
  id: string;
  author: string;
  isAdmin: boolean;
  text: string;
  createdAt: number;
}

export interface SupportRequestItem {
  id: string;
  clientId: string;
  username: string;
  contactEmail: string;
  category: string;
  subject: string;
  message: string;
  status: SupportStatus;
  createdAt: number;
  updatedAt: number;
  replies: SupportReply[];
}

interface SupportContactSectionProps {
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
  isGuest?: boolean;
}

const CONTACT_CATEGORIES = [
  'General Inquiry',
  'Technical Support',
  'Account & Username',
  'Nova Share / Files',
  'Legal & Privacy Notice',
  'DMCA / Copyright Takedown',
  'Bug Report',
] as const;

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

export const SupportContactSection: React.FC<SupportContactSectionProps> = ({
  onNotify,
  isGuest = false,
}) => {
  const [username, setUsername] = useState<string>(
    () => cookieService.getChosenUsername() || 'Nova User'
  );
  const [clientId] = useState<string>(() => cookieService.getClientId() || '');

  const [subTab, setSubTab] = useState<'form' | 'history'>('form');
  const [contactName, setContactName] = useState<string>(
    () => cookieService.getChosenUsername() || ''
  );
  const [contactEmail, setContactEmail] = useState('');
  const [category, setCategory] = useState<string>(CONTACT_CATEGORIES[0]);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitSuccessId, setSubmitSuccessId] = useState<string | null>(null);

  const [myRequests, setMyRequests] = useState<SupportRequestItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [sendingReplyId, setSendingReplyId] = useState<string | null>(null);

  const fetchMyRequests = useCallback(async () => {
    if (isGuest) return;
    try {
      setLoadingHistory(true);
      const params = new URLSearchParams();
      if (clientId) params.set('clientId', clientId);
      if (username) params.set('username', username);
      const res = await fetch(`/api/support/requests?${params.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      setMyRequests(Array.isArray(data.requests) ? data.requests : []);
    } catch {
      // ignore
    } finally {
      setLoadingHistory(false);
    }
  }, [clientId, username, isGuest]);

  useEffect(() => {
    if (!isGuest) {
      fetchMyRequests();
    }
  }, [fetchMyRequests, isGuest]);

  useEffect(() => {
    const syncUser = () => {
      const next = cookieService.getChosenUsername();
      if (next) {
        setUsername(next);
        setContactName((prev) => prev || next);
      }
    };
    window.addEventListener('novaos:username-changed', syncUser);
    return () => window.removeEventListener('novaos:username-changed', syncUser);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);
    setSubmitSuccessId(null);

    const cleanSubject = subject.trim();
    const cleanMessage = message.trim();
    if (!cleanSubject) {
      setFormError('Please enter a subject for your request.');
      return;
    }
    if (!cleanMessage) {
      setFormError('Please enter your message.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/support/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId,
          username: contactName.trim() || username,
          contactEmail: contactEmail.trim(),
          category,
          subject: cleanSubject,
          message: cleanMessage,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || 'Failed to submit contact request.');
        return;
      }
      sound.playNotification();
      setSubject('');
      setMessage('');
      setSubmitSuccessId(data.request?.id || 'Submitted');
      await fetchMyRequests();
      onNotify?.(`Contact request ${data.request?.id || ''} sent to administrators`, 'success');
    } catch {
      setFormError('Network error submitting request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleFollowUp = async (reqItem: SupportRequestItem) => {
    const draft = (replyDrafts[reqItem.id] || '').trim();
    if (!draft || sendingReplyId) return;
    setSendingReplyId(reqItem.id);
    sound.playClick();
    try {
      const res = await fetch(`/api/support/requests/${encodeURIComponent(reqItem.id)}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: draft,
          author: username,
          clientId,
        }),
      });
      if (res.ok) {
        setReplyDrafts((prev) => ({ ...prev, [reqItem.id]: '' }));
        await fetchMyRequests();
        onNotify?.(`Added follow-up to ${reqItem.id}`, 'success');
      } else {
        const errData = await res.json().catch(() => ({}));
        onNotify?.(errData?.error || 'Failed to send follow-up', 'info');
      }
    } catch {
      onNotify?.('Failed to send follow-up', 'info');
    } finally {
      setSendingReplyId(null);
    }
  };

  const renderStatusText = (status: SupportStatus) => {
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

  if (isGuest) {
    return (
      <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1.5">
        <h4 className="text-xs font-bold text-white">Online Support Form Disabled in Guest Mode</h4>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          Guest sessions run strictly locally with no online requests or support ticket sync. Register a permanent username if you want to submit online support tickets.
        </p>
      </div>
    );
  }

  return (
    <div className="p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div>
          <h4 className="text-sm font-bold text-white">Contact &amp; Support Form</h4>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Send a message to NovaOS administrators or track responses to your submitted requests.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex items-center p-1 rounded-lg bg-slate-950 border border-slate-800">
            <button
              type="button"
              onClick={() => {
                sound.playClick();
                setSubTab('form');
              }}
              className={`px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                subTab === 'form'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Contact Form
            </button>
            <button
              type="button"
              onClick={() => {
                sound.playClick();
                setSubTab('history');
                fetchMyRequests();
              }}
              className={`px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors tabular-nums ${
                subTab === 'history'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              My Requests ({myRequests.length})
            </button>
          </div>
        </div>
      </div>

      {subTab === 'form' ? (
        <form onSubmit={handleSubmit} className="space-y-3.5">
          {submitSuccessId && (
            <div className="p-3 rounded-lg bg-emerald-950/60 border border-emerald-500/40 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-200">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  Request received. Ticket ID:{' '}
                  <strong className="font-mono text-white tabular-nums">{submitSuccessId}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSubTab('history')}
                className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold whitespace-nowrap shrink-0"
              >
                Track Request
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">
                Username / Name
              </label>
              <input
                type="text"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Your NovaOS username"
                maxLength={32}
                className="w-full bg-slate-950 border border-slate-800 focus:border-sky-500 rounded-lg px-3 py-2 text-xs text-white outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">
                Reply Email (Optional)
              </label>
              <input
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="you@example.com"
                maxLength={120}
                className="w-full bg-slate-950 border border-slate-800 focus:border-sky-500 rounded-lg px-3 py-2 text-xs text-white outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-300 mb-1">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 focus:border-sky-500 rounded-lg px-3 py-2 text-xs text-white outline-none"
              >
                {CONTACT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-slate-300 mb-1">
                Subject
              </label>
              <input
                type="text"
                value={subject}
                onChange={(e) => {
                  setSubject(e.target.value);
                  if (formError) setFormError(null);
                }}
                placeholder="Brief summary of your question or request..."
                maxLength={140}
                className="w-full bg-slate-950 border border-slate-800 focus:border-sky-500 rounded-lg px-3 py-2 text-xs text-white outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-300 mb-1">
              Message
            </label>
            <textarea
              rows={4}
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="Write your support request, account question, or notice..."
              maxLength={3000}
              className="w-full bg-slate-950 border border-slate-800 focus:border-sky-500 rounded-lg px-3 py-2 text-xs text-white outline-none resize-y select-text"
            />
          </div>

          {formError && (
            <p className="text-xs text-rose-400 font-medium" role="alert">
              {formError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-[11px] text-slate-400 flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>
                Legal mail also routes to{' '}
                <a
                  href={`mailto:${LEGAL_REDIRECT_EMAIL}?subject=${encodeURIComponent(
                    `[NovaOS Legal: ${category}]`
                  )}`}
                  className="text-sky-300 underline font-mono"
                >
                  {LEGAL_REDIRECT_EMAIL}
                </a>
              </span>
            </span>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
            >
              <Send className="w-3.5 h-3.5 shrink-0" />
              <span>{submitting ? 'Submitting...' : 'Submit Request'}</span>
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400">
              Showing contact requests submitted from this account ({username})
            </span>
            <button
              type="button"
              onClick={() => fetchMyRequests()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-950 hover:bg-slate-800 border border-slate-800 text-[11px] text-slate-300 transition-colors"
            >
              <RefreshCw className={`w-3 h-3 ${loadingHistory ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          {myRequests.length === 0 ? (
            <div className="p-8 rounded-lg bg-slate-950 border border-slate-800 text-center space-y-2">
              <MessageSquareReply className="w-6 h-6 text-slate-500 mx-auto" />
              <div className="text-xs font-semibold text-slate-300">No requests submitted yet</div>
              <p className="text-[11px] text-slate-500">
                Submit your first message using the Contact Form tab to get a ticket ID and track admin answers.
              </p>
              <button
                type="button"
                onClick={() => setSubTab('form')}
                className="mt-1 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white"
              >
                Open Contact Form
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {myRequests.map((reqItem) => {
                const draft = replyDrafts[reqItem.id] || '';
                return (
                  <div
                    key={reqItem.id}
                    className="p-4 rounded-lg bg-slate-950 border border-slate-800 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <h5 className="text-xs font-bold text-white truncate">{reqItem.subject}</h5>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400 font-mono tabular-nums">
                          <span className="text-sky-300">{reqItem.id}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans">{reqItem.category}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans">{formatTime(reqItem.createdAt)}</span>
                        </div>
                      </div>
                      {renderStatusText(reqItem.status)}
                    </div>

                    <p className="text-xs text-slate-300 whitespace-pre-wrap select-text leading-relaxed">
                      {reqItem.message}
                    </p>

                    {reqItem.replies.length > 0 && (
                      <div className="space-y-2 pt-2 border-t border-slate-800">
                        {reqItem.replies.map((rep) => (
                          <div
                            key={rep.id}
                            className="p-2.5 rounded-md bg-slate-900 border border-slate-800 space-y-1 text-xs"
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

                    {reqItem.status !== 'closed' && (
                      <div className="flex items-start gap-2 pt-1">
                        <input
                          type="text"
                          value={draft}
                          onChange={(e) =>
                            setReplyDrafts((prev) => ({
                              ...prev,
                              [reqItem.id]: e.target.value,
                            }))
                          }
                          placeholder="Add a follow-up message..."
                          className="flex-1 bg-slate-900 border border-slate-800 focus:border-sky-500 rounded-lg px-3 py-1.5 text-xs text-white outline-none"
                        />
                        <button
                          type="button"
                          disabled={!draft.trim() || sendingReplyId === reqItem.id}
                          onClick={() => handleFollowUp(reqItem)}
                          className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-xs font-semibold text-white whitespace-nowrap shrink-0"
                        >
                          {sendingReplyId === reqItem.id ? 'Sending...' : 'Reply'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
