import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import { moderationService } from './moderationServer.ts';
import { extractClientIp } from './userDirectoryServer.ts';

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

export const SUGGESTION_CATEGORIES: readonly SuggestionCategory[] = [
  'Features',
  'Bugs',
  'UI & Design',
  'Performance',
  'Privacy & Security',
  'Community',
  'Other',
];

export const SUGGESTION_STATUSES: readonly SuggestionStatus[] = [
  'open',
  'under_review',
  'planned',
  'implemented',
  'declined',
];

export interface SuggestionComment {
  id: string;
  authorLabel: string;
  isAdmin: boolean;
  text: string;
  createdAt: number;
}

export interface StoredSuggestionRecord {
  id: string;
  title: string;
  body: string;
  category: SuggestionCategory;
  status: SuggestionStatus;
  pinned: boolean;
  adminNote: string;
  itemSalt: string;
  voteDigests: string[];
  comments: SuggestionComment[];
  createdAt: number;
  updatedAt: number;
}

export interface PublicSuggestionView {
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

interface PersistedSuggestionsStore {
  version: 1;
  suggestions: StoredSuggestionRecord[];
}

const SUGGESTIONS_DATA_FILE = path.resolve(process.cwd(), '.novaos-global-suggestions.json');
const MAX_SUGGESTIONS = 1000;

function generateSuggestionId(existing: Set<string>): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 25; attempt++) {
    let code = 'SUG-';
    for (let i = 0; i < 4; i++) {
      code += chars[crypto.randomInt(chars.length)];
    }
    if (!existing.has(code)) return code;
  }
  return `SUG-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function normalizeCategory(raw: unknown): SuggestionCategory {
  const str = String(raw || '').trim();
  const match = SUGGESTION_CATEGORIES.find((c) => c.toLowerCase() === str.toLowerCase());
  return match || 'Features';
}

function isValidStatus(val: unknown): val is SuggestionStatus {
  return (
    val === 'open' ||
    val === 'under_review' ||
    val === 'planned' ||
    val === 'implemented' ||
    val === 'declined'
  );
}

function computeUnlinkableVoteDigest(itemSalt: string, voterKey: string): string {
  return crypto.createHmac('sha256', itemSalt).update(voterKey).digest('hex');
}

export class GlobalSuggestionsService {
  private suggestions: StoredSuggestionRecord[] = [];
  private dataFile: string;

  constructor(dataFile: string = SUGGESTIONS_DATA_FILE) {
    this.dataFile = dataFile;
    this.load();
  }

  private load() {
    try {
      if (!fs.existsSync(this.dataFile)) {
        this.suggestions = [];
        return;
      }
      const raw = fs.readFileSync(this.dataFile, 'utf8');
      const parsed = JSON.parse(raw) as PersistedSuggestionsStore;
      if (Array.isArray(parsed.suggestions)) {
        this.suggestions = parsed.suggestions.filter(
          (s) => s && typeof s.id === 'string' && typeof s.title === 'string'
        );
      }
    } catch {
      this.suggestions = [];
    }
  }

  private save() {
    try {
      const payload: PersistedSuggestionsStore = {
        version: 1,
        suggestions: this.suggestions.slice(0, MAX_SUGGESTIONS),
      };
      const tmp = `${this.dataFile}.tmp.${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tmp, this.dataFile);
    } catch (err) {
      console.error('[GlobalSuggestions] Failed to persist suggestions:', err);
    }
  }

  private toPublicView(record: StoredSuggestionRecord, voterKey?: string): PublicSuggestionView {
    const cleanVoter = voterKey ? voterKey.trim().slice(0, 128) : '';
    const hasVoted = cleanVoter
      ? record.voteDigests.includes(computeUnlinkableVoteDigest(record.itemSalt, cleanVoter))
      : false;
    return {
      id: record.id,
      title: record.title,
      body: record.body,
      category: record.category,
      status: record.status,
      pinned: record.pinned,
      adminNote: record.adminNote,
      votes: record.voteDigests.length,
      hasVoted,
      commentCount: record.comments.length,
      comments: record.comments.map((c) => ({ ...c })),
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  public listSuggestions(options?: {
    category?: string;
    status?: string;
    search?: string;
    sort?: 'top' | 'newest' | 'discussed';
    voterKey?: string;
  }): {
    suggestions: PublicSuggestionView[];
    counts: {
      total: number;
      open: number;
      under_review: number;
      planned: number;
      implemented: number;
      declined: number;
      totalVotes: number;
    };
  } {
    const counts = {
      total: this.suggestions.length,
      open: 0,
      under_review: 0,
      planned: 0,
      implemented: 0,
      declined: 0,
      totalVotes: 0,
    };

    for (const s of this.suggestions) {
      counts[s.status] += 1;
      counts.totalVotes += s.voteDigests.length;
    }

    const catFilter = (options?.category || '').trim().toLowerCase();
    const statusFilter = (options?.status || '').trim().toLowerCase();
    const q = (options?.search || '').trim().toLowerCase();
    const sort = options?.sort || 'top';

    let filtered = this.suggestions.filter((s) => {
      if (catFilter && catFilter !== 'all' && s.category.toLowerCase() !== catFilter) {
        return false;
      }
      if (statusFilter && statusFilter !== 'all' && s.status !== statusFilter) {
        return false;
      }
      if (q) {
        const hay = `${s.id} ${s.title} ${s.body} ${s.category} ${s.adminNote}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filtered = [...filtered].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (sort === 'newest') return b.createdAt - a.createdAt;
      if (sort === 'discussed') {
        if (b.comments.length !== a.comments.length) {
          return b.comments.length - a.comments.length;
        }
        return b.createdAt - a.createdAt;
      }
      if (b.voteDigests.length !== a.voteDigests.length) {
        return b.voteDigests.length - a.voteDigests.length;
      }
      return b.createdAt - a.createdAt;
    });

    return {
      suggestions: filtered.map((s) => this.toPublicView(s, options?.voterKey)),
      counts,
    };
  }

  public createSuggestion(input: {
    title?: string;
    body?: string;
    category?: string;
    voterKey?: string;
  }): PublicSuggestionView {
    const title = String(input.title || '')
      .replace(/[\r\n\t]+/g, ' ')
      .trim()
      .slice(0, 140);
    const body = String(input.body || '')
      .replace(/\r\n/g, '\n')
      .trim()
      .slice(0, 2000);

    if (title.length < 3) {
      throw new Error('Suggestion title must be at least 3 characters.');
    }
    if (body.length < 5) {
      throw new Error('Please add a brief description (at least 5 characters).');
    }

    const category = normalizeCategory(input.category);
    const existingIds = new Set(this.suggestions.map((s) => s.id));
    const now = Date.now();
    const itemSalt = crypto.randomBytes(16).toString('hex');
    const cleanVoter = input.voterKey ? String(input.voterKey).trim().slice(0, 128) : '';
    const voteDigests = cleanVoter ? [computeUnlinkableVoteDigest(itemSalt, cleanVoter)] : [];

    // Zero identity fields (no username, no clientId, no email, no IP) are stored
    const record: StoredSuggestionRecord = {
      id: generateSuggestionId(existingIds),
      title,
      body,
      category,
      status: 'open',
      pinned: false,
      adminNote: '',
      itemSalt,
      voteDigests,
      comments: [],
      createdAt: now,
      updatedAt: now,
    };

    this.suggestions.unshift(record);
    this.suggestions = this.suggestions.slice(0, MAX_SUGGESTIONS);
    this.save();
    return this.toPublicView(record, cleanVoter);
  }

  public toggleVote(id: string, voterKey: string): PublicSuggestionView | null {
    const found = this.suggestions.find((s) => s.id === id);
    if (!found) return null;
    const cleanVoter = String(voterKey || '').trim().slice(0, 128);
    if (!cleanVoter) {
      throw new Error('Anonymous voter token missing.');
    }
    const digest = computeUnlinkableVoteDigest(found.itemSalt, cleanVoter);
    const idx = found.voteDigests.indexOf(digest);
    if (idx === -1) {
      found.voteDigests.push(digest);
    } else {
      found.voteDigests.splice(idx, 1);
    }
    found.updatedAt = Date.now();
    this.save();
    return this.toPublicView(found, cleanVoter);
  }

  public addComment(
    id: string,
    input: { text?: string; isAdmin?: boolean; voterKey?: string }
  ): PublicSuggestionView | null {
    const found = this.suggestions.find((s) => s.id === id);
    if (!found) return null;

    const text = String(input.text || '')
      .replace(/\r\n/g, '\n')
      .trim()
      .slice(0, 800);
    if (!text) {
      throw new Error('Comment text cannot be empty.');
    }

    const isAdmin = Boolean(input.isAdmin);
    found.comments.push({
      id: `cmt_${crypto.randomBytes(5).toString('hex')}`,
      authorLabel: isAdmin ? 'Administrator' : 'Anonymous',
      isAdmin,
      text,
      createdAt: Date.now(),
    });
    found.updatedAt = Date.now();
    this.save();
    return this.toPublicView(found, input.voterKey);
  }

  public updateModeration(
    id: string,
    input: { status?: SuggestionStatus; pinned?: boolean; adminNote?: string },
    voterKey?: string
  ): PublicSuggestionView | null {
    const found = this.suggestions.find((s) => s.id === id);
    if (!found) return null;

    if (input.status !== undefined) {
      if (!isValidStatus(input.status)) {
        throw new Error('Invalid status value.');
      }
      found.status = input.status;
    }
    if (typeof input.pinned === 'boolean') {
      found.pinned = input.pinned;
    }
    if (input.adminNote !== undefined) {
      found.adminNote = String(input.adminNote || '').trim().slice(0, 500);
    }
    found.updatedAt = Date.now();
    this.save();
    return this.toPublicView(found, voterKey);
  }

  public deleteSuggestion(id: string): boolean {
    const before = this.suggestions.length;
    this.suggestions = this.suggestions.filter((s) => s.id !== id);
    const changed = this.suggestions.length !== before;
    if (changed) this.save();
    return changed;
  }
}

export const globalSuggestionsService = new GlobalSuggestionsService();

export function registerGlobalSuggestionsRoutes(app: express.Application): void {
  const getVoterKey = (req: express.Request): string => {
    const headerKey = req.headers['x-anon-voter-key'];
    if (typeof headerKey === 'string' && headerKey.trim()) {
      return headerKey.trim().slice(0, 128);
    }
    return '';
  };

  app.get('/api/global-suggestions', (req, res) => {
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const rawSort = typeof req.query.sort === 'string' ? req.query.sort : 'top';
    const sort: 'top' | 'newest' | 'discussed' =
      rawSort === 'newest' || rawSort === 'discussed' ? rawSort : 'top';

    return res.json(
      globalSuggestionsService.listSuggestions({
        category,
        status,
        search,
        sort,
        voterKey: getVoterKey(req),
      })
    );
  });

  app.post('/api/global-suggestions', (req, res) => {
    const isAdmin = req.headers['x-novaos-admin'] === 'true';
    const clientId = String(req.headers['x-novaos-client-id'] || '').trim() || null;
    const access = moderationService.evaluateAccess({
      clientId,
      ipAddress: extractClientIp(req),
    });
    if (access.hardBlocked && (!isAdmin || access.explicitHardBlocked)) {
      return res.status(403).json({ ok: false, error: access.hardBlocked.reason });
    }
    if (access.softBlocked && (!isAdmin || access.explicitSoftBlocked)) {
      return res.status(403).json({ ok: false, error: access.softBlocked.reason });
    }
    if (
      access.partialBlocked &&
      (!isAdmin || access.explicitPartialBlocked) &&
      (access.blockedApps.includes('suggestions') ||
        access.blockedCapabilities.includes('suggestions_post'))
    ) {
      return res.status(403).json({ ok: false, error: access.partialBlocked.reason });
    }

    try {
      const suggestion = globalSuggestionsService.createSuggestion({
        title: req.body?.title,
        body: req.body?.body,
        category: req.body?.category,
        voterKey: getVoterKey(req),
      });
      return res.json({ ok: true, suggestion });
    } catch (err: any) {
      return res.status(400).json({ ok: false, error: err?.message || 'Invalid suggestion' });
    }
  });

  app.post('/api/global-suggestions/:id/vote', (req, res) => {
    const isAdmin = req.headers['x-novaos-admin'] === 'true';
    const clientId = String(req.headers['x-novaos-client-id'] || '').trim() || null;
    const access = moderationService.evaluateAccess({
      clientId,
      ipAddress: extractClientIp(req),
    });
    if (access.hardBlocked && (!isAdmin || access.explicitHardBlocked)) {
      return res.status(403).json({ ok: false, error: access.hardBlocked.reason });
    }
    if (
      access.partialBlocked &&
      (!isAdmin || access.explicitPartialBlocked) &&
      (access.blockedApps.includes('suggestions') ||
        access.blockedCapabilities.includes('suggestions_post'))
    ) {
      return res.status(403).json({ ok: false, error: access.partialBlocked.reason });
    }

    const voterKey = getVoterKey(req);
    if (!voterKey) {
      return res.status(400).json({ ok: false, error: 'Voter token required' });
    }
    try {
      const updated = globalSuggestionsService.toggleVote(req.params.id, voterKey);
      if (!updated) {
        return res.status(404).json({ ok: false, error: 'Suggestion not found' });
      }
      return res.json({ ok: true, suggestion: updated });
    } catch (err: any) {
      return res.status(400).json({ ok: false, error: err?.message || 'Vote failed' });
    }
  });

  app.post('/api/global-suggestions/:id/comments', (req, res) => {
    const isAdmin = req.headers['x-novaos-admin'] === 'true';
    const clientId = String(req.headers['x-novaos-client-id'] || '').trim() || null;
    const access = moderationService.evaluateAccess({
      clientId,
      ipAddress: extractClientIp(req),
    });
    if (access.hardBlocked && (!isAdmin || access.explicitHardBlocked)) {
      return res.status(403).json({ ok: false, error: access.hardBlocked.reason });
    }
    if (access.softBlocked && (!isAdmin || access.explicitSoftBlocked)) {
      return res.status(403).json({ ok: false, error: access.softBlocked.reason });
    }
    if (
      access.partialBlocked &&
      (!isAdmin || access.explicitPartialBlocked) &&
      (access.blockedApps.includes('suggestions') ||
        access.blockedCapabilities.includes('suggestions_post'))
    ) {
      return res.status(403).json({ ok: false, error: access.partialBlocked.reason });
    }

    try {
      const updated = globalSuggestionsService.addComment(req.params.id, {
        text: req.body?.text,
        isAdmin,
        voterKey: getVoterKey(req),
      });
      if (!updated) {
        return res.status(404).json({ ok: false, error: 'Suggestion not found' });
      }
      return res.json({ ok: true, suggestion: updated });
    } catch (err: any) {
      return res.status(400).json({ ok: false, error: err?.message || 'Comment failed' });
    }
  });

  app.post('/api/global-suggestions/:id/status', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ ok: false, error: 'Administrator privileges required' });
    }
    try {
      const updated = globalSuggestionsService.updateModeration(
        req.params.id,
        {
          status: req.body?.status,
          pinned: typeof req.body?.pinned === 'boolean' ? req.body.pinned : undefined,
          adminNote: req.body?.adminNote,
        },
        getVoterKey(req)
      );
      if (!updated) {
        return res.status(404).json({ ok: false, error: 'Suggestion not found' });
      }
      return res.json({ ok: true, suggestion: updated });
    } catch (err: any) {
      return res.status(400).json({ ok: false, error: err?.message || 'Failed to update status' });
    }
  });

  app.delete('/api/global-suggestions/:id', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ ok: false, error: 'Administrator privileges required' });
    }
    const ok = globalSuggestionsService.deleteSuggestion(req.params.id);
    if (!ok) {
      return res.status(404).json({ ok: false, error: 'Suggestion not found' });
    }
    return res.json({ ok: true });
  });
}
