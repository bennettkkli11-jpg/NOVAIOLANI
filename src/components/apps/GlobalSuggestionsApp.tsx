import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronUp,
  Lightbulb,
  MessageSquare,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Send,
  Shield,
  Trash2,
  X,
  ArrowLeft,
} from 'lucide-react';
import { sound } from '../../services/sound';
import { cookieService } from '../../services/cookieService';

export type SuggestionCategory =
  | 'Features'
  | 'Bugs'
  | 'UI & Design'
  | 'Performance'
  | 'Privacy & Security'
  | 'Community'
  | 'Other';

export type SuggestionStatus =
  | 'open'
  | 'under_review'
  | 'planned'
  | 'implemented'
  | 'declined';

interface SuggestionComment {
  id: string;
  authorLabel: string;
  isAdmin: boolean;
  text: string;
  createdAt: number;
}

interface PublicSuggestion {
  id: string;
  title: string;
  body: string;
  category: SuggestionCategory;
  status: SuggestionStatus;
  pinned: boolean;
  adminNote: string;
  votes: number;
  hasVoted: boolean;
  commentCount: number;
  comments: SuggestionComment[];
  createdAt: number;
  updatedAt: number;
}

interface SuggestionsResponse {
  suggestions: PublicSuggestion[];
  counts: {
    total: number;
    open: number;
    under_review: number;
    planned: number;
    implemented: number;
    declined: number;
    totalVotes: number;
  };
}

interface GlobalSuggestionsAppProps {
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
}

const CATEGORIES: readonly SuggestionCategory[] = [
  'Features',
  'Bugs',
  'UI & Design',
  'Performance',
  'Privacy & Security',
  'Community',
  'Other',
];

const STATUS_LABELS: Record<SuggestionStatus, { label: string; textClass: string }> = {
  open: { label: 'Open', textClass: 'text-slate-300' },
  under_review: { label: 'Under Review', textClass: 'text-amber-300' },
  planned: { label: 'Planned', textClass: 'text-sky-300' },
  implemented: { label: 'Implemented', textClass: 'text-emerald-300' },
  declined: { label: 'Declined', textClass: 'text-rose-300' },
};

const ANON_VOTER_KEY_STORAGE = 'novaos_anon_voter_key';

function getOrCreateAnonVoterKey(): string {
  try {
    const existing = localStorage.getItem(ANON_VOTER_KEY_STORAGE);
    if (existing && existing.length >= 16) return existing;
    const bytes = new Uint8Array(16);
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(ANON_VOTER_KEY_STORAGE, token);
    return token;
  } catch {
    return `anon_${Math.random().toString(36).slice(2)}_${Date.now()}`;
  }
}

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 14) return `${days}d ago`;
  try {
    return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

export const GlobalSuggestionsApp: React.FC<GlobalSuggestionsAppProps> = ({ onNotify }) => {
  const voterKey = useMemo(() => getOrCreateAnonVoterKey(), []);
  const [isAdmin, setIsAdmin] = useState<boolean>(() => {
    try {
      return localStorage.getItem('novaos_messages_admin') === 'true';
    } catch {
      return false;
    }
  });

  const [data, setData] = useState<SuggestionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'top' | 'newest' | 'discussed'>('top');
  const [search, setSearch] = useState('');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showNewModal, setShowNewModal] = useState(false);

  // Create suggestion form state
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<SuggestionCategory>('Features');
  const [newBody, setNewBody] = useState('');
  const [submittingNew, setSubmittingNew] = useState(false);
  const [newFormError, setNewFormError] = useState<string | null>(null);

  // Comment & Admin moderation state
  const [commentDraft, setCommentDraft] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [adminNoteDraft, setAdminNoteDraft] = useState('');
  const [savingAdminEdit, setSavingAdminEdit] = useState(false);

  const loadSuggestions = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const params = new URLSearchParams();
        if (sortBy) params.set('sort', sortBy);
        const res = await fetch(`/api/global-suggestions?${params.toString()}`, {
          headers: { 'x-anon-voter-key': voterKey },
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const json = (await res.json()) as SuggestionsResponse;
        setData(json);
        setErrorMsg(null);
      } catch {
        setErrorMsg('Unable to load global suggestions.');
      } finally {
        setLoading(false);
      }
    },
    [sortBy, voterKey]
  );

  useEffect(() => {
    void loadSuggestions();
    const timer = window.setInterval(() => {
      void loadSuggestions(true);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [loadSuggestions]);

  useEffect(() => {
    const syncAdmin = () => {
      try {
        setIsAdmin(localStorage.getItem('novaos_messages_admin') === 'true');
      } catch {
        setIsAdmin(false);
      }
    };
    window.addEventListener('novaos:admin-granted', syncAdmin);
    window.addEventListener('app:admin-mode', syncAdmin);
    window.addEventListener('storage', syncAdmin);
    return () => {
      window.removeEventListener('novaos:admin-granted', syncAdmin);
      window.removeEventListener('app:admin-mode', syncAdmin);
      window.removeEventListener('storage', syncAdmin);
    };
  }, []);

  const filteredSuggestions = useMemo(() => {
    const list = data?.suggestions || [];
    const q = search.trim().toLowerCase();
    return list.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && s.category !== categoryFilter) return false;
      if (q) {
        const hay = `${s.id} ${s.title} ${s.body} ${s.category} ${s.adminNote}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, statusFilter, categoryFilter, search]);

  const selectedSuggestion = useMemo(
    () => (data?.suggestions || []).find((s) => s.id === selectedId) || null,
    [data, selectedId]
  );

  useEffect(() => {
    if (selectedSuggestion) {
      setAdminNoteDraft(selectedSuggestion.adminNote || '');
    }
  }, [selectedSuggestion?.id, selectedSuggestion?.adminNote]);

  const handleToggleVote = async (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    sound.playClick();
    try {
      const res = await fetch(`/api/global-suggestions/${encodeURIComponent(id)}/vote`, {
        method: 'POST',
        headers: {
          'x-anon-voter-key': voterKey,
          'x-novaos-client-id': cookieService.getClientId() || '',
          ...(isAdmin ? { 'x-novaos-admin': 'true' } : {}),
        },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify?.(json.error || 'Could not record vote', 'info');
        return;
      }
      if (json.suggestion) {
        setData((prev) => {
          if (!prev) return prev;
          const nextList = prev.suggestions.map((item) =>
            item.id === id ? (json.suggestion as PublicSuggestion) : item
          );
          return { ...prev, suggestions: nextList };
        });
      } else {
        await loadSuggestions(true);
      }
    } catch {
      onNotify?.('Network error updating vote', 'info');
    }
  };

  const handleCreateSuggestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingNew) return;
    setNewFormError(null);
    setSubmittingNew(true);
    sound.playClick();

    try {
      const res = await fetch('/api/global-suggestions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-anon-voter-key': voterKey,
          'x-novaos-client-id': cookieService.getClientId() || '',
          ...(isAdmin ? { 'x-novaos-admin': 'true' } : {}),
        },
        body: JSON.stringify({
          title: newTitle.trim(),
          category: newCategory,
          body: newBody.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNewFormError(json.error || 'Failed to submit suggestion.');
        return;
      }
      sound.playNotification();
      setNewTitle('');
      setNewBody('');
      setShowNewModal(false);
      await loadSuggestions(true);
      if (json.suggestion?.id) {
        setSelectedId(json.suggestion.id);
      }
      onNotify?.('Anonymous suggestion published globally', 'success');
    } catch {
      setNewFormError('Network error submitting suggestion.');
    } finally {
      setSubmittingNew(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSuggestion || !commentDraft.trim() || submittingComment) return;
    setSubmittingComment(true);
    sound.playClick();

    try {
      const res = await fetch(
        `/api/global-suggestions/${encodeURIComponent(selectedSuggestion.id)}/comments`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-anon-voter-key': voterKey,
            'x-novaos-client-id': cookieService.getClientId() || '',
            ...(isAdmin ? { 'x-novaos-admin': 'true' } : {}),
          },
          body: JSON.stringify({ text: commentDraft.trim() }),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        onNotify?.(json.error || 'Failed to post comment', 'info');
        return;
      }
      setCommentDraft('');
      await loadSuggestions(true);
      onNotify?.(isAdmin ? 'Administrator reply posted' : 'Anonymous comment posted', 'success');
    } catch {
      onNotify?.('Network error posting comment', 'info');
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleAdminUpdate = async (patch: {
    status?: SuggestionStatus;
    pinned?: boolean;
    adminNote?: string;
  }) => {
    if (!selectedSuggestion || !isAdmin || savingAdminEdit) return;
    setSavingAdminEdit(true);
    sound.playClick();
    try {
      const res = await fetch(
        `/api/global-suggestions/${encodeURIComponent(selectedSuggestion.id)}/status`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-novaos-admin': 'true',
            'x-anon-voter-key': voterKey,
          },
          body: JSON.stringify(patch),
        }
      );
      if (res.ok) {
        await loadSuggestions(true);
        onNotify?.('Updated suggestion moderation status', 'success');
      }
    } finally {
      setSavingAdminEdit(false);
    }
  };

  const handleAdminDelete = async (id: string) => {
    if (!isAdmin) return;
    sound.playClick();
    try {
      const res = await fetch(`/api/global-suggestions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'x-novaos-admin': 'true' },
      });
      if (res.ok) {
        if (selectedId === id) setSelectedId(null);
        await loadSuggestions(true);
        onNotify?.('Suggestion removed by administrator', 'info');
      }
    } catch {
      // ignore
    }
  };

  return (
    <div className="flex flex-col h-full w-full bg-slate-950 text-slate-100 overflow-hidden select-text">
      {/* Top Bar Contract: Brand wordmark on left, primary CTA on right */}
      <header className="h-14 px-5 border-b border-slate-800 bg-slate-950 flex items-center justify-between gap-8 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <Lightbulb className="w-4 h-4 text-sky-400 shrink-0" />
          <h1 className="text-sm font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            Global Suggestions
          </h1>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              sound.playClick();
              setNewFormError(null);
              setShowNewModal(true);
            }}
            className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>Submit Suggestion</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Filter Sidebar */}
        <aside className="hidden md:flex w-60 shrink-0 border-r border-slate-800 bg-slate-950 flex-col justify-between p-4 overflow-y-auto">
          <div className="space-y-6">
            <div className="space-y-1.5">
              <div className="px-2 text-xs font-semibold text-slate-400">Status</div>
              <div className="space-y-0.5">
                {[
                  { id: 'all', label: 'All Ideas', count: data?.counts.total ?? 0 },
                  { id: 'open', label: 'Open', count: data?.counts.open ?? 0 },
                  { id: 'under_review', label: 'Under Review', count: data?.counts.under_review ?? 0 },
                  { id: 'planned', label: 'Planned', count: data?.counts.planned ?? 0 },
                  { id: 'implemented', label: 'Implemented', count: data?.counts.implemented ?? 0 },
                  { id: 'declined', label: 'Declined', count: data?.counts.declined ?? 0 },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      sound.playClick();
                      setStatusFilter(item.id);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                      statusFilter === item.id
                        ? 'bg-slate-900 text-white border border-slate-800'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/50 border border-transparent'
                    }`}
                  >
                    <span>{item.label}</span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500">
                      {item.count}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="px-2 text-xs font-semibold text-slate-400">Topics</div>
              <div className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    sound.playClick();
                    setCategoryFilter('all');
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                    categoryFilter === 'all'
                      ? 'bg-slate-900 text-white border border-slate-800'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/50 border border-transparent'
                  }`}
                >
                  All Topics
                </button>
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      sound.playClick();
                      setCategoryFilter(cat);
                    }}
                    className={`w-full text-left px-2.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                      categoryFilter === cat
                        ? 'bg-slate-900 text-white border border-slate-800'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/50 border border-transparent'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-800 space-y-1.5 text-[11px] text-slate-400 leading-relaxed">
            <div className="flex items-center gap-1.5 font-semibold text-slate-300">
              <Shield className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Anonymous by Design</span>
            </div>
            <p>
              Suggestions and comments store zero usernames, client IDs, or IP addresses. Upvotes use unlinkable local digests.
            </p>
          </div>
        </aside>

        {/* Main Board / Detail Area */}
        <main className="flex-1 flex flex-col min-w-0 overflow-hidden bg-slate-950">
          {selectedSuggestion ? (
            /* Detail View */
            <div className="flex-1 flex flex-col min-h-0 overflow-y-auto p-5 space-y-5">
              <div className="flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={() => {
                    sound.playClick();
                    setSelectedId(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Board</span>
                </button>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => void handleAdminDelete(selectedSuggestion.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-rose-950/70 border border-slate-800 hover:border-rose-800 text-xs font-medium text-rose-300 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Post</span>
                  </button>
                )}
              </div>

              <div className="p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-4">
                <div className="flex items-start gap-4">
                  <button
                    type="button"
                    onClick={(e) => void handleToggleVote(selectedSuggestion.id, e)}
                    className={`min-w-[54px] py-2 px-2.5 rounded-lg border flex flex-col items-center justify-center transition-colors shrink-0 ${
                      selectedSuggestion.hasVoted
                        ? 'bg-sky-500/15 border-sky-500/60 text-sky-300'
                        : 'bg-slate-950 border-slate-800 hover:border-slate-700 text-slate-300'
                    }`}
                    aria-label="Upvote suggestion"
                  >
                    <ChevronUp className="w-4 h-4" />
                    <span className="text-sm font-bold font-mono tabular-nums">
                      {selectedSuggestion.votes}
                    </span>
                  </button>

                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span className="font-mono text-slate-500">{selectedSuggestion.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>{selectedSuggestion.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-semibold ${STATUS_LABELS[selectedSuggestion.status].textClass}`}>
                        {STATUS_LABELS[selectedSuggestion.status].label}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Anonymous</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatRelativeTime(selectedSuggestion.createdAt)}
                      </span>
                      {selectedSuggestion.pinned && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-300 font-medium">Pinned</span>
                        </>
                      )}
                    </div>

                    <h2 className="text-lg font-bold text-white leading-snug">
                      {selectedSuggestion.title}
                    </h2>

                    <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-wrap break-words">
                      {selectedSuggestion.body}
                    </p>
                  </div>
                </div>

                {selectedSuggestion.adminNote && (
                  <div className="pt-4 border-t border-slate-800 space-y-1">
                    <div className="text-xs font-semibold text-amber-300">
                      Administrator Response
                    </div>
                    <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-wrap">
                      {selectedSuggestion.adminNote}
                    </p>
                  </div>
                )}

                {isAdmin && (
                  <div className="pt-4 border-t border-slate-800 space-y-3">
                    <div className="text-xs font-semibold text-slate-300">
                      Administrator Moderation
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={selectedSuggestion.status}
                        onChange={(e) =>
                          void handleAdminUpdate({
                            status: e.target.value as SuggestionStatus,
                          })
                        }
                        disabled={savingAdminEdit}
                        className="bg-slate-950 border border-slate-800 focus:border-sky-500 rounded-lg px-3 py-1.5 text-xs text-white outline-none"
                      >
                        <option value="open">Status: Open</option>
                        <option value="under_review">Status: Under Review</option>
                        <option value="planned">Status: Planned</option>
                        <option value="implemented">Status: Implemented</option>
                        <option value="declined">Status: Declined</option>
                      </select>

                      <button
                        type="button"
                        onClick={() =>
                          void handleAdminUpdate({ pinned: !selectedSuggestion.pinned })
                        }
                        disabled={savingAdminEdit}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                          selectedSuggestion.pinned
                            ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                            : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white'
                        }`}
                      >
                        <Pin className="w-3.5 h-3.5" />
                        <span>{selectedSuggestion.pinned ? 'Unpin' : 'Pin Top'}</span>
                      </button>
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={adminNoteDraft}
                        onChange={(e) => setAdminNoteDraft(e.target.value)}
                        placeholder="Official status note shown on this suggestion..."
                        maxLength={500}
                        className="flex-1 bg-slate-950 border border-slate-800 focus:border-sky-500 rounded-lg px-3 py-1.5 text-xs text-white outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleAdminUpdate({ adminNote: adminNoteDraft })}
                        disabled={savingAdminEdit}
                        className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white whitespace-nowrap transition-colors"
                      >
                        Save Note
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Anonymous Discussion */}
              <section className="space-y-3">
                <h3 className="text-xs font-semibold text-slate-300">
                  Discussion ({selectedSuggestion.comments.length})
                </h3>

                {selectedSuggestion.comments.length === 0 ? (
                  <div className="p-5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-400">
                    No comments yet. Share an anonymous thought below.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-800 rounded-xl bg-slate-900 border border-slate-800">
                    {selectedSuggestion.comments.map((c) => (
                      <div key={c.id} className="p-4 space-y-1.5">
                        <div className="flex items-center gap-2 text-xs text-slate-400">
                          <span
                            className={`font-semibold ${
                              c.isAdmin ? 'text-amber-300' : 'text-slate-200'
                            }`}
                          >
                            {c.authorLabel}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-[11px] text-slate-500">
                            {formatRelativeTime(c.createdAt)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap break-words">
                          {c.text}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                <form onSubmit={handleAddComment} className="flex gap-2">
                  <input
                    type="text"
                    value={commentDraft}
                    onChange={(e) => setCommentDraft(e.target.value)}
                    placeholder={
                      isAdmin
                        ? 'Post an official Administrator comment...'
                        : 'Add an anonymous comment...'
                    }
                    maxLength={800}
                    className="flex-1 bg-slate-900 border border-slate-800 focus:border-sky-500 rounded-lg px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!commentDraft.trim() || submittingComment}
                    className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Post</span>
                  </button>
                </form>
              </section>
            </div>
          ) : (
            /* Global Suggestions Board View */
            <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
              {/* Filter & Search Toolbar */}
              <div className="px-5 py-3.5 border-b border-slate-800 bg-slate-950 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search global suggestions..."
                    className="w-full bg-slate-900 border border-slate-800 focus:border-sky-500 rounded-lg pl-8 pr-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none"
                  />
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg">
                    {(
                      [
                        { id: 'top', label: 'Top Voted' },
                        { id: 'newest', label: 'Newest' },
                        { id: 'discussed', label: 'Most Discussed' },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          sound.playClick();
                          setSortBy(s.id);
                        }}
                        className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                          sortBy === s.id
                            ? 'bg-slate-800 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => void loadSuggestions()}
                    className="p-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white transition-colors"
                    title="Refresh board"
                    aria-label="Refresh suggestions"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              {/* Mobile Topic / Status Bar */}
              <div className="md:hidden px-5 py-2 border-b border-slate-800 flex items-center gap-2 overflow-x-auto shrink-0">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                >
                  <option value="all">All Statuses</option>
                  <option value="open">Open</option>
                  <option value="under_review">Under Review</option>
                  <option value="planned">Planned</option>
                  <option value="implemented">Implemented</option>
                  <option value="declined">Declined</option>
                </select>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                >
                  <option value="all">All Topics</option>
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              {/* Scrollable Feed */}
              <div className="flex-1 overflow-y-auto p-5 space-y-3">
                {errorMsg && (
                  <div className="p-3 rounded-lg bg-rose-950/50 border border-rose-800 text-xs text-rose-200">
                    {errorMsg}
                  </div>
                )}

                {loading && !data ? (
                  <div className="space-y-3">
                    {[1, 2, 3].map((idx) => (
                      <div
                        key={idx}
                        className="h-24 rounded-xl bg-slate-900 border border-slate-800 animate-pulse"
                      />
                    ))}
                  </div>
                ) : filteredSuggestions.length === 0 ? (
                  <div className="p-10 rounded-xl bg-slate-900 border border-slate-800 text-center space-y-3 max-w-lg mx-auto my-8">
                    <Lightbulb className="w-7 h-7 text-sky-400 mx-auto" />
                    <div className="space-y-1">
                      <h2 className="text-sm font-bold text-white">
                        {data?.suggestions.length
                          ? 'No matching suggestions'
                          : 'No global suggestions yet'}
                      </h2>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        {data?.suggestions.length
                          ? 'Try clearing your search query or switching status and topic filters.'
                          : 'Share a feature idea, bug report, or improvement completely anonymously with everyone on NovaOS.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        sound.playClick();
                        if (data?.suggestions.length) {
                          setSearch('');
                          setStatusFilter('all');
                          setCategoryFilter('all');
                        } else {
                          setShowNewModal(true);
                        }
                      }}
                      className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors"
                    >
                      {data?.suggestions.length ? (
                        <span>Reset Filters</span>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5" />
                          <span>Submit First Suggestion</span>
                        </>
                      )}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredSuggestions.map((s) => (
                      <div
                        key={s.id}
                        onClick={() => {
                          sound.playClick();
                          setSelectedId(s.id);
                        }}
                        className="p-4 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 transition-colors cursor-pointer flex items-start gap-4"
                      >
                        <button
                          type="button"
                          onClick={(e) => void handleToggleVote(s.id, e)}
                          className={`min-w-[48px] py-2 px-2 rounded-lg border flex flex-col items-center justify-center transition-colors shrink-0 ${
                            s.hasVoted
                              ? 'bg-sky-500/15 border-sky-500/60 text-sky-300'
                              : 'bg-slate-950 border-slate-800 hover:border-slate-700 text-slate-300'
                          }`}
                          aria-label={`Upvote ${s.title}`}
                        >
                          <ChevronUp className="w-4 h-4" />
                          <span className="text-xs font-bold font-mono tabular-nums">
                            {s.votes}
                          </span>
                        </button>

                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                            <span className="font-mono text-[11px] text-slate-500">{s.id}</span>
                            <span aria-hidden="true">·</span>
                            <span>{s.category}</span>
                            <span aria-hidden="true">·</span>
                            <span className={`font-semibold ${STATUS_LABELS[s.status].textClass}`}>
                              {STATUS_LABELS[s.status].label}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatRelativeTime(s.createdAt)}
                            </span>
                            {s.pinned && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-amber-300 font-medium">Pinned</span>
                              </>
                            )}
                          </div>

                          <h3 className="text-sm font-semibold text-white leading-snug">
                            {s.title}
                          </h3>

                          <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed">
                            {s.body}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 text-xs text-slate-400 font-mono tabular-nums shrink-0 pt-1">
                          <MessageSquare className="w-3.5 h-3.5 text-slate-500" />
                          <span>{s.commentCount}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* New Anonymous Suggestion Modal */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h2 className="text-sm font-bold text-white">Submit Anonymous Suggestion</h2>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSuggestion} className="space-y-4">
              {newFormError && (
                <div className="p-3 rounded-lg bg-rose-950/60 border border-rose-800 text-xs text-rose-200">
                  {newFormError}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">Title</label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  maxLength={140}
                  autoFocus
                  placeholder="Short summary of your idea or feedback"
                  className="w-full bg-slate-950 border border-slate-800 focus:border-sky-500 rounded-lg px-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">Topic</label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as SuggestionCategory)}
                  className="w-full bg-slate-950 border border-slate-800 focus:border-sky-500 rounded-lg px-3 py-2 text-xs text-white outline-none"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-300">Details</label>
                <textarea
                  value={newBody}
                  onChange={(e) => setNewBody(e.target.value)}
                  maxLength={2000}
                  rows={5}
                  placeholder="Describe your suggestion, improvement, or issue clearly..."
                  className="w-full bg-slate-950 border border-slate-800 focus:border-sky-500 rounded-lg px-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none resize-none leading-relaxed"
                />
              </div>

              <div className="flex items-center gap-2 text-[11px] text-slate-400">
                <Shield className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>
                  Posted anonymously — your username, client ID, and IP address are never stored.
                </span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="px-4 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-white hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingNew}
                  className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-xs font-semibold text-white transition-colors"
                >
                  {submittingNew ? 'Submitting...' : 'Publish Anonymously'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
