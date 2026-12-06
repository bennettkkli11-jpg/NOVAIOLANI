import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  BookOpen,
  Copy,
  Check,
  Plus,
  Trash2,
  RotateCcw,
  FileText,
  Download,
  Sparkles,
  Search,
  Wand2,
  Building2,
  User,
  Link2,
  Eye,
  List,
  Edit3,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import {
  MLA_SOURCE_TYPES,
  MlaCitationInput,
  MlaContributor,
  MlaSourceType,
  buildWorksCitedHtmlDocument,
  createEmptyCitation,
  formatMla9Citation,
  parseUrlOrDoiHint,
  sortMlaCitations,
  toMlaTitleCase,
} from '../../services/mla9CitationEngine';
import { sound } from '../../services/sound';

const STORAGE_KEY = 'novaos_mla9_citations_v1';

interface CitationsAppProps {
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
  onOpenInWriter?: (title: string, bodyHtml: string) => void;
}

const SAMPLE_CITATIONS: MlaCitationInput[] = [
  {
    ...createEmptyCitation('book'),
    id: 'sample_norman_2013',
    authors: [{ id: 'a_norman', firstName: 'Donald', middleName: 'A.', lastName: 'Norman', isOrganization: false }],
    title: 'The Design of Everyday Things',
    version: 'Revised and expanded ed.',
    publisher: 'Basic Books',
    publicationDate: '2013',
    createdAt: 1700000001000,
    updatedAt: 1700000001000,
  },
  {
    ...createEmptyCitation('journal'),
    id: 'sample_obermeyer_2019',
    authors: [
      { id: 'a_ob1', firstName: 'Ziad', middleName: '', lastName: 'Obermeyer', isOrganization: false },
      { id: 'a_ob2', firstName: 'Brian', middleName: '', lastName: 'Powers', isOrganization: false },
      { id: 'a_ob3', firstName: 'Christine', middleName: '', lastName: 'Vogeli', isOrganization: false },
    ],
    title: 'Dissecting Racial Bias in an Algorithm Used to Manage the Health of Populations',
    containerTitle: 'Science',
    volume: '366',
    issue: '6464',
    publicationDate: '2019-10-25',
    pages: '447-453',
    doi: '10.1126/science.aax2342',
    createdAt: 1700000002000,
    updatedAt: 1700000002000,
  },
];

async function copyRichAndPlain(html: string, plain: string): Promise<boolean> {
  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      const htmlBlob = new Blob([html], { type: 'text/html' });
      const textBlob = new Blob([plain], { type: 'text/plain' });
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': htmlBlob,
          'text/plain': textBlob,
        }),
      ]);
      return true;
    }
  } catch {
    // Fall back to plain clipboard write
  }
  try {
    await navigator.clipboard.writeText(plain);
    return true;
  } catch {
    return false;
  }
}

export const CitationsApp: React.FC<CitationsAppProps> = ({ onNotify, onOpenInWriter }) => {
  const [savedList, setSavedList] = useState<MlaCitationInput[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return SAMPLE_CITATIONS;
  });

  const [draft, setDraft] = useState<MlaCitationInput>(() => createEmptyCitation('website'));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [smartInput, setSmartInput] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupStatus, setLookupStatus] = useState<string | null>(null);
  const [inTextPage, setInTextPage] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [worksCitedView, setWorksCitedView] = useState<'list' | 'paper'>('list');
  const [useRepeatedDash, setUseRepeatedDash] = useState(true);
  const [copiedFlag, setCopiedFlag] = useState<string | null>(null);
  const lookupAbortRef = useRef<AbortController | null>(null);
  const lastAutoExtractedRef = useRef<string>('');

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(savedList));
    } catch {
      // ignore storage quota errors
    }
  }, [savedList]);

  const activeMeta = useMemo(
    () => MLA_SOURCE_TYPES.find((m) => m.id === draft.sourceType) || MLA_SOURCE_TYPES[0],
    [draft.sourceType]
  );

  const liveFormatted = useMemo(
    () => formatMla9Citation(draft, { inTextPage }),
    [draft, inTextPage]
  );

  const sortedWorksCited = useMemo(() => {
    const allSorted = sortMlaCitations(savedList);
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allSorted;
    return allSorted.filter(
      ({ item, formatted }) =>
        formatted.plainText.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.containerTitle.toLowerCase().includes(q) ||
        item.sourceType.toLowerCase().includes(q)
    );
  }, [savedList, searchQuery]);

  const markCopied = (key: string, label: string) => {
    setCopiedFlag(key);
    onNotify?.(label, 'success');
    setTimeout(() => {
      setCopiedFlag((curr) => (curr === key ? null : curr));
    }, 1800);
  };

  const handleSourceTypeChange = (nextType: MlaSourceType) => {
    sound.playClick();
    const meta = MLA_SOURCE_TYPES.find((m) => m.id === nextType) || MLA_SOURCE_TYPES[0];
    setDraft((prev) => ({
      ...prev,
      sourceType: nextType,
      contributorRole: meta.defaultContributorRole || prev.contributorRole || 'edited by',
    }));
  };

  const updateAuthor = (idx: number, patch: Partial<MlaContributor>) => {
    setDraft((prev) => ({
      ...prev,
      authors: prev.authors.map((a, i) => (i === idx ? { ...a, ...patch } : a)),
    }));
  };

  const addAuthor = () => {
    sound.playClick();
    setDraft((prev) => ({
      ...prev,
      authors: [
        ...prev.authors,
        {
          id: `auth_${Date.now()}_${prev.authors.length}`,
          firstName: '',
          middleName: '',
          lastName: '',
          isOrganization: false,
        },
      ],
    }));
  };

  const removeAuthor = (idx: number) => {
    sound.playClick();
    setDraft((prev) => {
      const next = prev.authors.filter((_, i) => i !== idx);
      return {
        ...prev,
        authors:
          next.length > 0
            ? next
            : [{ id: `auth_${Date.now()}_0`, firstName: '', middleName: '', lastName: '', isOrganization: false }],
      };
    });
  };

  const handleSmartFill = useCallback(
    async (explicitTarget?: string, options?: { silent?: boolean }) => {
      const raw = (explicitTarget ?? smartInput).trim();
      if (!raw) return;

      if (!options?.silent) {
        sound.playClick();
      }
      setLookupError(null);
      setLookupStatus(null);

      if (lookupAbortRef.current) {
        lookupAbortRef.current.abort();
      }
      const controller = new AbortController();
      lookupAbortRef.current = controller;

      const hint = parseUrlOrDoiHint(raw);
      if (hint.doi) {
        setLookupBusy(true);
        try {
          const res = await fetch(`https://api.crossref.org/works/${encodeURIComponent(hint.doi)}`, {
            signal: controller.signal,
          });
          if (!res.ok) {
            throw new Error(`DOI lookup returned HTTP ${res.status}`);
          }
          const json = (await res.json()) as { message?: Record<string, any> };
          const msg = json.message || {};
          const crAuthors: MlaContributor[] = Array.isArray(msg.author)
            ? msg.author.slice(0, 6).map((a: any, i: number) => ({
                id: `auth_doi_${Date.now()}_${i}`,
                firstName: String(a.given || '').trim(),
                middleName: '',
                lastName: String(a.family || a.name || '').trim(),
                isOrganization: !a.family && Boolean(a.name),
              }))
            : [];
          const rawCrTitle = Array.isArray(msg.title) ? String(msg.title[0] || '') : '';
          const rawCrContainer = Array.isArray(msg['container-title'])
            ? String(msg['container-title'][0] || '')
            : '';
          const dateParts =
            msg.published?.['date-parts']?.[0] ||
            msg['published-print']?.['date-parts']?.[0] ||
            msg['published-online']?.['date-parts']?.[0];
          let pubDate = '';
          if (Array.isArray(dateParts) && dateParts.length > 0) {
            const [y, m, d] = dateParts;
            pubDate = [y, m ? String(m).padStart(2, '0') : '', d ? String(d).padStart(2, '0') : '']
              .filter(Boolean)
              .join('-');
          }
          const crType = String(msg.type || '');
          const nextType: MlaSourceType =
            crType === 'book' || crType === 'monograph'
              ? 'book'
              : crType === 'book-chapter'
              ? 'book_chapter'
              : 'journal';

          setDraft((prev) => ({
            ...prev,
            sourceType: nextType,
            authors: crAuthors.length > 0 ? crAuthors : prev.authors,
            title: rawCrTitle ? toMlaTitleCase(rawCrTitle) : prev.title,
            containerTitle: rawCrContainer || prev.containerTitle,
            volume: msg.volume ? String(msg.volume) : '',
            issue: msg.issue ? String(msg.issue) : '',
            publisher: msg.publisher ? String(msg.publisher) : '',
            publicationDate: pubDate || prev.publicationDate,
            pages: msg.page ? String(msg.page) : '',
            doi: hint.doi || '',
          }));
          setLookupStatus(`Extracted DOI metadata (${hint.doi})`);
          if (!options?.silent) {
            onNotify?.('Autofilled citation fields from Crossref DOI metadata', 'success');
          }
        } catch (err: any) {
          if (err?.name === 'AbortError') return;
          setDraft((prev) => ({
            ...prev,
            sourceType: 'journal',
            doi: hint.doi || '',
          }));
          setLookupError(err?.message || 'Could not fetch DOI metadata; DOI field filled.');
        } finally {
          if (lookupAbortRef.current === controller) {
            setLookupBusy(false);
          }
        }
        return;
      }

      if (!hint.url) {
        if (!options?.silent) {
          setLookupError('Enter a valid website URL (https://...) or DOI (e.g. 10.1145/...).');
        }
        return;
      }

      // Live real-time HTML metadata fetch from /api/citations/extract-metadata
      setLookupBusy(true);
      try {
        const res = await fetch('/api/citations/extract-metadata', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: hint.url }),
          signal: controller.signal,
        });
        const rawBody = await res.text();
        let data: any = {};
        try {
          data = rawBody ? JSON.parse(rawBody) : {};
        } catch {
          data = {};
        }
        if (!res.ok) {
          throw new Error(data?.error || `Metadata fetch failed (HTTP ${res.status})`);
        }

        const extractedAuthors: MlaContributor[] = Array.isArray(data.authors) ? data.authors : [];
        setDraft((prev) => ({
          ...prev,
          sourceType: (data.sourceType as MlaSourceType) || hint.sourceType || prev.sourceType,
          authors:
            extractedAuthors.length > 0
              ? extractedAuthors
              : prev.authors,
          title: data.title || prev.title || hint.title || '',
          containerTitle: data.containerTitle || hint.containerTitle || prev.containerTitle,
          publisher: data.publisher || '',
          publicationDate: data.publicationDate || hint.publicationDate || prev.publicationDate,
          volume: data.volume || prev.volume,
          issue: data.issue || prev.issue,
          pages: data.pages || prev.pages,
          doi: data.doi || prev.doi,
          url: data.finalUrl || hint.url || prev.url,
          accessedDate: data.accessedDate || prev.accessedDate || new Date().toISOString().slice(0, 10),
        }));

        const fieldsSummary =
          Array.isArray(data.extractedFrom) && data.extractedFrom.length > 0
            ? data.extractedFrom.join(', ')
            : 'page URL';
        setLookupStatus(`Live metadata extracted (${fieldsSummary})`);
        if (!options?.silent) {
          onNotify?.('Extracted live website metadata into MLA 9 form', 'success');
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        // Fallback cleanly to synchronous URL hint extraction
        setDraft((prev) => ({
          ...prev,
          sourceType: hint.sourceType || prev.sourceType,
          url: hint.url || prev.url,
          containerTitle: hint.containerTitle || prev.containerTitle,
          publicationDate: hint.publicationDate || prev.publicationDate,
          title: prev.title || hint.title || '',
          accessedDate: prev.accessedDate || new Date().toISOString().slice(0, 10),
        }));
        setLookupError(
          `${err?.message || 'Live website metadata unavailable'} — filled domain and URL hints.`
        );
      } finally {
        if (lookupAbortRef.current === controller) {
          setLookupBusy(false);
        }
      }
    },
    [smartInput, onNotify]
  );

  // Real-time debounced auto-extraction when typing or pasting a valid full URL or DOI
  useEffect(() => {
    const raw = smartInput.trim();
    if (!raw || raw === lastAutoExtractedRef.current) return;

    const looksLikeFullUrl =
      /^https?:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+/i.test(raw) ||
      /^[a-z0-9-]+(\.[a-z]{2,})+(?:\/.*)?$/i.test(raw);
    const looksLikeDoi = /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?10\.\d{4,9}\/\S{2,}$/i.test(raw);

    if (!looksLikeFullUrl && !looksLikeDoi) return;

    const timer = setTimeout(() => {
      lastAutoExtractedRef.current = raw;
      void handleSmartFill(raw, { silent: true });
    }, 500);

    return () => clearTimeout(timer);
  }, [smartInput, handleSmartFill]);

  const handleSaveToWorksCited = () => {
    if (!liveFormatted.plainText) {
      onNotify?.('Enter at least a title or source details before saving', 'info');
      return;
    }
    sound.playNotification();
    const now = Date.now();

    if (editingId) {
      setSavedList((prev) =>
        prev.map((item) => (item.id === editingId ? { ...draft, id: editingId, updatedAt: now } : item))
      );
      setEditingId(null);
      setDraft(createEmptyCitation(draft.sourceType));
      onNotify?.('Updated citation in Works Cited', 'success');
    } else {
      const entry: MlaCitationInput = {
        ...draft,
        id: `cit_${now}_${Math.random().toString(36).slice(2, 6)}`,
        createdAt: now,
        updatedAt: now,
      };
      setSavedList((prev) => [entry, ...prev]);
      setDraft(createEmptyCitation(draft.sourceType));
      onNotify?.('Added citation to Works Cited', 'success');
    }
  };

  const handleEditSaved = (item: MlaCitationInput) => {
    sound.playClick();
    setDraft(JSON.parse(JSON.stringify(item)) as MlaCitationInput);
    setEditingId(item.id);
    setLookupError(null);
    setLookupStatus(null);
  };

  const handleDeleteSaved = (id: string) => {
    sound.playClick();
    setSavedList((prev) => prev.filter((item) => item.id !== id));
    if (editingId === id) {
      setEditingId(null);
      setDraft(createEmptyCitation('website'));
    }
    onNotify?.('Removed citation from Works Cited', 'info');
  };

  const handleResetForm = () => {
    sound.playClick();
    setEditingId(null);
    setLookupError(null);
    setLookupStatus(null);
    lastAutoExtractedRef.current = '';
    setDraft(createEmptyCitation(draft.sourceType));
  };

  const handleCopyAllWorksCited = async () => {
    if (savedList.length === 0) return;
    sound.playClick();
    const sorted = sortMlaCitations(savedList);
    const html = buildWorksCitedHtmlDocument(savedList, { useRepeatedAuthorDash: useRepeatedDash });
    const plainLines = sorted.map(({ item, repeatedAuthor }) =>
      formatMla9Citation(item, {
        useRepeatedAuthorDash: useRepeatedDash && repeatedAuthor,
      }).plainText
    );
    const plain = `Works Cited\n\n${plainLines.join('\n\n')}`;
    const ok = await copyRichAndPlain(html, plain);
    if (ok) {
      markCopied('all', 'Copied formatted Works Cited page (with hanging indents & italics)');
    }
  };

  const handleExportHtml = () => {
    if (savedList.length === 0) return;
    sound.playClick();
    const body = buildWorksCitedHtmlDocument(savedList, { useRepeatedAuthorDash: useRepeatedDash });
    const fullDoc = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Works Cited (MLA 9th Edition)</title>
  <style>
    body { max-width: 8.5in; margin: 1in auto; padding: 0 0.5in; background: #ffffff; color: #111111; }
  </style>
</head>
<body>
${body}
</body>
</html>`;
    const blob = new Blob([fullDoc], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'works-cited-mla9.html';
    a.click();
    URL.revokeObjectURL(url);
    onNotify?.('Downloaded works-cited-mla9.html', 'success');
  };

  const handleOpenWorksCitedInWriter = () => {
    if (savedList.length === 0) return;
    sound.playWindowOpen();
    const bodyHtml = buildWorksCitedHtmlDocument(savedList, { useRepeatedAuthorDash: useRepeatedDash });
    if (onOpenInWriter) {
      onOpenInWriter('Works Cited (MLA 9).doc', bodyHtml);
    } else {
      window.dispatchEvent(
        new CustomEvent('novaos:open-app', {
          detail: {
            appId: 'writer',
            initialData: { title: 'Works Cited (MLA 9).doc', body: bodyHtml },
          },
        })
      );
    }
  };

  return (
    <div className="h-full flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden select-text">
      {/* Top Bar */}
      <header className="flex items-center justify-between gap-4 px-5 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <BookOpen className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-white truncate">
              MLA 9th Edition Citation Studio
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Core elements formatter · Parenthetical in-text citations · Alphabetized Works Cited
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopyAllWorksCited}
            disabled={savedList.length === 0}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 disabled:opacity-40 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            {copiedFlag === 'all' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            <span>Copy Works Cited ({savedList.length})</span>
          </button>

          <button
            type="button"
            onClick={handleOpenWorksCitedInWriter}
            disabled={savedList.length === 0}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Open in Writer</span>
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* LEFT PANE: Source Builder Form */}
        <section className="lg:col-span-7 h-full overflow-y-auto p-5 space-y-5 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800">
          {/* Source Type Segmented Tabs */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Source Type
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {activeMeta.description}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5 p-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              {MLA_SOURCE_TYPES.map((st) => {
                const active = draft.sourceType === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => handleSourceTypeChange(st.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-300 shadow-sm border border-slate-200 dark:border-slate-700'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {st.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quick DOI / URL Autofill */}
          <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-indigo-500" />
                <span>Real-Time Website &amp; DOI Metadata Extractor</span>
              </label>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Auto-extracts live HTML tags, authors, dates &amp; DOIs
              </span>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={smartInput}
                onChange={(e) => setSmartInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    lastAutoExtractedRef.current = smartInput.trim();
                    void handleSmartFill();
                  }
                }}
                placeholder="Paste any website URL (https://...) or DOI (10.1126/...) to extract live metadata"
                className="flex-1 min-w-0 px-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
              <button
                type="button"
                onClick={() => {
                  lastAutoExtractedRef.current = smartInput.trim();
                  void handleSmartFill();
                }}
                disabled={!smartInput.trim() || lookupBusy}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {lookupBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>{lookupBusy ? 'Extracting...' : 'Extract'}</span>
              </button>
            </div>
            {lookupStatus && !lookupError && (
              <p className="text-[11px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>{lookupStatus}</span>
              </p>
            )}
            {lookupError && (
              <p className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{lookupError}</span>
              </p>
            )}
          </div>

          {/* Core Element 1: Authors / Contributors */}
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  01. {activeMeta.authorLabel || 'Author(s)'}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  3+ authors automatically format as &ldquo;First, et al.&rdquo; per MLA 9th Edition.
                </p>
              </div>
              {draft.sourceType !== 'ai' && (
                <button
                  type="button"
                  onClick={addAuthor}
                  className="px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Author</span>
                </button>
              )}
            </div>

            {draft.sourceType === 'ai' ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 italic">
                MLA 9th Edition cites generative AI tools starting directly with the prompt description rather than an author.
              </p>
            ) : (
              <div className="space-y-2.5">
                {draft.authors.map((author, idx) => (
                  <div
                    key={author.id}
                    className="grid grid-cols-12 gap-2 items-center"
                  >
                    {author.isOrganization ? (
                      <div className="col-span-9">
                        <input
                          type="text"
                          value={author.lastName}
                          onChange={(e) => updateAuthor(idx, { lastName: e.target.value, firstName: '', middleName: '' })}
                          placeholder="Organization or corporate author (e.g. World Health Organization)"
                          className="w-full px-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                        />
                      </div>
                    ) : (
                      <>
                        <div className="col-span-4">
                          <input
                            type="text"
                            value={author.firstName}
                            onChange={(e) => updateAuthor(idx, { firstName: e.target.value })}
                            placeholder="First name"
                            className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                          />
                        </div>
                        <div className="col-span-2">
                          <input
                            type="text"
                            value={author.middleName}
                            onChange={(e) => updateAuthor(idx, { middleName: e.target.value })}
                            placeholder="Middle"
                            className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                          />
                        </div>
                        <div className="col-span-3">
                          <input
                            type="text"
                            value={author.lastName}
                            onChange={(e) => updateAuthor(idx, { lastName: e.target.value })}
                            placeholder="Last name"
                            className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                          />
                        </div>
                      </>
                    )}

                    <div className="col-span-3 flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => updateAuthor(idx, { isOrganization: !author.isOrganization })}
                        title={author.isOrganization ? 'Switch to Person name' : 'Switch to Organization author'}
                        className={`px-2 py-1.5 rounded-lg text-[11px] font-medium border transition-colors flex items-center gap-1 whitespace-nowrap ${
                          author.isOrganization
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {author.isOrganization ? <Building2 className="w-3 h-3" /> : <User className="w-3 h-3" />}
                        <span>{author.isOrganization ? 'Org' : 'Person'}</span>
                      </button>

                      {draft.authors.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeAuthor(idx)}
                          title="Remove author"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Core Elements 2–9 */}
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3.5">
            <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              02. Source &amp; Container Details
            </h2>

            {/* Source Title */}
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  {activeMeta.titleLabel}
                </label>
                {draft.sourceType !== 'ai' && (
                  <button
                    type="button"
                    onClick={() => {
                      sound.playClick();
                      setDraft((prev) => ({ ...prev, title: toMlaTitleCase(prev.title) }));
                    }}
                    disabled={!draft.title.trim()}
                    className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline disabled:opacity-40 flex items-center gap-1"
                  >
                    <Wand2 className="w-3 h-3" />
                    <span>Apply MLA Title Case</span>
                  </button>
                )}
              </div>
              <input
                type="text"
                value={draft.title}
                onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
                placeholder={activeMeta.titlePlaceholder}
                className="w-full px-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
            </div>

            {/* Container Title & Optional Secondary Container */}
            <div className={`grid grid-cols-1 ${activeMeta.showsSecondaryContainer ? 'sm:grid-cols-2' : ''} gap-3`}>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  {activeMeta.containerLabel}
                </label>
                <input
                  type="text"
                  value={draft.containerTitle}
                  onChange={(e) => setDraft((prev) => ({ ...prev, containerTitle: e.target.value }))}
                  placeholder={activeMeta.containerPlaceholder}
                  className="w-full px-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
              </div>

              {activeMeta.showsSecondaryContainer && (
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    {activeMeta.secondaryContainerLabel}
                  </label>
                  <input
                    type="text"
                    value={draft.secondaryContainer}
                    onChange={(e) => setDraft((prev) => ({ ...prev, secondaryContainer: e.target.value }))}
                    placeholder={activeMeta.secondaryContainerPlaceholder}
                    className="w-full px-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>
              )}
            </div>

            {/* Other Contributors (Editor, Director, Translator, Uploader) */}
            {activeMeta.showsContributor && (
              <div className="grid grid-cols-12 gap-2.5">
                <div className="col-span-4 space-y-1">
                  <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Contributor Role
                  </label>
                  <select
                    value={draft.contributorRole}
                    onChange={(e) => setDraft((prev) => ({ ...prev, contributorRole: e.target.value }))}
                    className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  >
                    <option value="edited by">edited by</option>
                    <option value="translated by">translated by</option>
                    <option value="directed by">directed by</option>
                    <option value="created by">created by</option>
                    <option value="uploaded by">uploaded by</option>
                    <option value="hosted by">hosted by</option>
                    <option value="narrated by">narrated by</option>
                  </select>
                </div>
                <div className="col-span-8 space-y-1">
                  <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Contributor Name(s)
                  </label>
                  <input
                    type="text"
                    value={draft.contributorName}
                    onChange={(e) => setDraft((prev) => ({ ...prev, contributorName: e.target.value }))}
                    placeholder={activeMeta.contributorPlaceholder}
                    className="w-full px-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>
              </div>
            )}

            {/* Version / Volume / Issue / Publisher */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {activeMeta.showsVersion && (
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    {activeMeta.versionLabel || 'Version / Edition'}
                  </label>
                  <input
                    type="text"
                    value={draft.version}
                    onChange={(e) => setDraft((prev) => ({ ...prev, version: e.target.value }))}
                    placeholder={activeMeta.versionPlaceholder}
                    className="w-full px-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>
              )}

              {activeMeta.showsPublisher && (
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    {activeMeta.publisherLabel || 'Publisher'}
                  </label>
                  <input
                    type="text"
                    value={draft.publisher}
                    onChange={(e) => setDraft((prev) => ({ ...prev, publisher: e.target.value }))}
                    placeholder={activeMeta.publisherPlaceholder}
                    className="w-full px-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>
              )}

              {activeMeta.showsVolumeIssue && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      {activeMeta.volumeLabel || 'Volume'}
                    </label>
                    <input
                      type="text"
                      value={draft.volume}
                      onChange={(e) => setDraft((prev) => ({ ...prev, volume: e.target.value }))}
                      placeholder="e.g. 14"
                      className="w-full px-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      {activeMeta.issueLabel || 'Issue'}
                    </label>
                    <input
                      type="text"
                      value={draft.issue}
                      onChange={(e) => setDraft((prev) => ({ ...prev, issue: e.target.value }))}
                      placeholder="e.g. 2"
                      className="w-full px-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                    />
                  </div>
                </div>
              )}

              {/* Publication Date */}
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Publication Date (auto-formats to MLA)
                </label>
                <input
                  type="text"
                  value={draft.publicationDate}
                  onChange={(e) => setDraft((prev) => ({ ...prev, publicationDate: e.target.value }))}
                  placeholder="e.g. 2026-11-24, March 2026, or 2025"
                  className="w-full px-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
              </div>

              {activeMeta.showsPages && (
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Page Number(s)
                  </label>
                  <input
                    type="text"
                    value={draft.pages}
                    onChange={(e) => setDraft((prev) => ({ ...prev, pages: e.target.value }))}
                    placeholder="e.g. 42 or 447-453"
                    className="w-full px-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>
              )}
            </div>

            {/* Location: DOI / URL / Accessed Date */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              {activeMeta.showsDoi && (
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    DOI (preferred over URL in MLA 9)
                  </label>
                  <input
                    type="text"
                    value={draft.doi}
                    onChange={(e) => setDraft((prev) => ({ ...prev, doi: e.target.value }))}
                    placeholder="e.g. 10.1126/science.aax2342"
                    className="w-full px-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>
              )}

              {activeMeta.showsUrl && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      URL
                    </label>
                    <div className="flex items-center gap-3">
                      {draft.url.trim() && (
                        <button
                          type="button"
                          onClick={() => void handleSmartFill(draft.url)}
                          disabled={lookupBusy}
                          className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline disabled:opacity-40"
                        >
                          {lookupBusy ? 'Extracting...' : 'Extract from URL'}
                        </button>
                      )}
                      <label className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.stripUrlProtocol !== false}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, stripUrlProtocol: e.target.checked }))
                          }
                          className="rounded accent-indigo-600"
                        />
                        <span>Omit https:// (MLA 9)</span>
                      </label>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={draft.url}
                    onChange={(e) => setDraft((prev) => ({ ...prev, url: e.target.value }))}
                    placeholder="https://example.com/article"
                    className="w-full px-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>
              )}

              {activeMeta.showsAccessedDate && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Date Accessed (optional)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const today = new Date().toISOString().slice(0, 10);
                        setDraft((prev) => ({ ...prev, accessedDate: today }));
                      }}
                      className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      Use Today
                    </button>
                  </div>
                  <input
                    type="text"
                    value={draft.accessedDate}
                    onChange={(e) => setDraft((prev) => ({ ...prev, accessedDate: e.target.value }))}
                    placeholder="e.g. 2026-11-24"
                    className="w-full px-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>
              )}
            </div>

            {/* Form Actions */}
            <div className="pt-2 flex items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={handleResetForm}
                className="px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{editingId ? 'Cancel Edit' : 'Clear Fields'}</span>
              </button>

              <button
                type="button"
                onClick={handleSaveToWorksCited}
                disabled={!liveFormatted.plainText}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40 transition-colors flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{editingId ? 'Save Changes' : 'Add to Works Cited'}</span>
              </button>
            </div>
          </div>
        </section>

        {/* RIGHT PANE: Live Preview, In-Text Citations & Works Cited List */}
        <section className="lg:col-span-5 h-full overflow-y-auto p-5 space-y-5 bg-slate-50/70 dark:bg-slate-950">
          {/* Live Works Cited Entry Preview */}
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                Live MLA 9th Entry Preview
              </h2>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    if (!liveFormatted.plainText) return;
                    sound.playClick();
                    const ok = await copyRichAndPlain(liveFormatted.html, liveFormatted.plainText);
                    if (ok) markCopied('single', 'Copied formatted MLA 9 citation');
                  }}
                  disabled={!liveFormatted.plainText}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-40 transition-colors flex items-center gap-1 whitespace-nowrap"
                >
                  {copiedFlag === 'single' ? (
                    <Check className="w-3 h-3 text-emerald-500" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>Copy Citation</span>
                </button>
              </div>
            </div>

            {/* Paper preview box with hanging indent */}
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 min-h-[76px]">
              {liveFormatted.plainText ? (
                <p
                  className="text-sm leading-relaxed text-slate-900 dark:text-slate-100 break-words"
                  style={{
                    fontFamily: 'Georgia, "Times New Roman", Times, serif',
                    paddingLeft: '1.75rem',
                    textIndent: '-1.75rem',
                  }}
                >
                  {liveFormatted.segments.map((seg, i) =>
                    seg.italic ? <em key={i}>{seg.text}</em> : <React.Fragment key={i}>{seg.text}</React.Fragment>
                  )}
                </p>
              ) : (
                <p className="text-xs text-slate-400 dark:text-slate-500">
                  Start typing source details on the left to preview a live MLA 9th Edition citation.
                </p>
              )}
            </div>

            {liveFormatted.missingCoreHints.length > 0 && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Recommended MLA elements: {liveFormatted.missingCoreHints.join(' · ')}
              </p>
            )}
          </div>

          {/* In-Text Citations */}
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                In-Text Citations
              </h2>
              <input
                type="text"
                value={inTextPage}
                onChange={(e) => setInTextPage(e.target.value)}
                placeholder="Page or timestamp (e.g. 42)"
                className="w-40 px-2.5 py-1 rounded-lg text-[11px] font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={async () => {
                  sound.playClick();
                  const ok = await copyRichAndPlain(liveFormatted.inTextParenthetical, liveFormatted.inTextParenthetical);
                  if (ok) markCopied('intext-p', `Copied ${liveFormatted.inTextParenthetical}`);
                }}
                className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 text-left transition-colors group"
              >
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  <span>Parenthetical</span>
                  {copiedFlag === 'intext-p' ? (
                    <Check className="w-3 h-3 text-emerald-500" />
                  ) : (
                    <Copy className="w-3 h-3 opacity-60 group-hover:opacity-100" />
                  )}
                </div>
                <div
                  className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate"
                  style={{ fontFamily: 'Georgia, "Times New Roman", Times, serif' }}
                >
                  {liveFormatted.inTextParenthetical}
                </div>
              </button>

              <button
                type="button"
                onClick={async () => {
                  sound.playClick();
                  const ok = await copyRichAndPlain(liveFormatted.inTextNarrative, liveFormatted.inTextNarrative);
                  if (ok) markCopied('intext-n', `Copied ${liveFormatted.inTextNarrative}`);
                }}
                className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 text-left transition-colors group"
              >
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  <span>Narrative</span>
                  {copiedFlag === 'intext-n' ? (
                    <Check className="w-3 h-3 text-emerald-500" />
                  ) : (
                    <Copy className="w-3 h-3 opacity-60 group-hover:opacity-100" />
                  )}
                </div>
                <div
                  className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate"
                  style={{ fontFamily: 'Georgia, "Times New Roman", Times, serif' }}
                >
                  {liveFormatted.inTextNarrative}
                </div>
              </button>
            </div>
          </div>

          {/* Saved Works Cited Bibliography */}
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  Works Cited List ({savedList.length})
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Alphabetized automatically by MLA 9th Edition filing rules
                </p>
              </div>

              <div className="flex items-center gap-1.5">
                <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setWorksCitedView('list')}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 transition-colors ${
                      worksCitedView === 'list'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <List className="w-3 h-3" />
                    <span>List</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setWorksCitedView('paper')}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 transition-colors ${
                      worksCitedView === 'paper'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Eye className="w-3 h-3" />
                    <span>MLA Paper</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleExportHtml}
                  disabled={savedList.length === 0}
                  title="Download formatted HTML page"
                  className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-40 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Search & Repeated-Author Option */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="relative flex-1 min-w-[160px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter saved citations..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
              </div>
              <label className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={useRepeatedDash}
                  onChange={(e) => setUseRepeatedDash(e.target.checked)}
                  className="rounded accent-indigo-600"
                />
                <span>Use ---. for repeated author</span>
              </label>
            </div>

            {sortedWorksCited.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400 dark:text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
                {savedList.length === 0
                  ? 'No citations saved yet. Fill out a source and click Add to Works Cited.'
                  : 'No citations match your search filter.'}
              </div>
            ) : worksCitedView === 'paper' ? (
              <div
                className="p-6 rounded-lg bg-white text-slate-900 border border-slate-200 shadow-sm space-y-0"
                style={{ fontFamily: '"Times New Roman", Times, Georgia, serif', fontSize: '13px', lineHeight: 2 }}
              >
                <div className="text-center font-normal mb-2">Works Cited</div>
                {sortedWorksCited.map(({ item, repeatedAuthor }) => {
                  const f = formatMla9Citation(item, {
                    useRepeatedAuthorDash: useRepeatedDash && repeatedAuthor,
                  });
                  return (
                    <p
                      key={item.id}
                      className="break-words m-0"
                      style={{ paddingLeft: '0.45in', textIndent: '-0.45in' }}
                    >
                      {f.segments.map((seg, i) =>
                        seg.italic ? <em key={i}>{seg.text}</em> : <React.Fragment key={i}>{seg.text}</React.Fragment>
                      )}
                    </p>
                  );
                })}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                {sortedWorksCited.map(({ item, repeatedAuthor }) => {
                  const f = formatMla9Citation(item, {
                    useRepeatedAuthorDash: useRepeatedDash && repeatedAuthor,
                  });
                  const typeLabel = MLA_SOURCE_TYPES.find((m) => m.id === item.sourceType)?.shortLabel || item.sourceType;
                  return (
                    <div
                      key={item.id}
                      className={`p-3 transition-colors ${
                        editingId === item.id
                          ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                          : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 min-w-0">
                          <span className="font-medium text-slate-700 dark:text-slate-300">{typeLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{f.inTextParenthetical}</span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={async () => {
                              sound.playClick();
                              const ok = await copyRichAndPlain(f.html, f.plainText);
                              if (ok) markCopied(item.id, 'Copied citation');
                            }}
                            title="Copy citation"
                            className="p-1 rounded text-slate-400 hover:text-indigo-500 transition-colors"
                          >
                            {copiedFlag === item.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEditSaved(item)}
                            title="Edit citation"
                            className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSaved(item.id)}
                            title="Delete citation"
                            className="p-1 rounded text-slate-400 hover:text-rose-500 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <p
                        className="text-xs leading-relaxed text-slate-800 dark:text-slate-200 break-words"
                        style={{
                          fontFamily: 'Georgia, "Times New Roman", Times, serif',
                          paddingLeft: '1.25rem',
                          textIndent: '-1.25rem',
                        }}
                      >
                        {f.segments.map((seg, i) =>
                          seg.italic ? <em key={i}>{seg.text}</em> : <React.Fragment key={i}>{seg.text}</React.Fragment>
                        )}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
