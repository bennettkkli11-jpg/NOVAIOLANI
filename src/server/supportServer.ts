import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import { userDirectoryService, extractClientIp } from './userDirectoryServer.ts';
import { moderationService } from './moderationServer.ts';

export type SupportStatus = 'open' | 'answered' | 'closed';

export interface SupportReply {
  id: string;
  author: string;
  isAdmin: boolean;
  text: string;
  createdAt: number;
}

export interface SupportRequestRecord {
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

interface PersistedSupportStore {
  version: 1;
  requests: SupportRequestRecord[];
}

const SUPPORT_DATA_FILE = path.resolve(process.cwd(), '.novaos-support.json');
const MAX_REQUESTS = 500;

function generateTicketId(existing: Set<string>): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 25; attempt++) {
    let code = 'SUP-';
    for (let i = 0; i < 4; i++) {
      code += chars[crypto.randomInt(chars.length)];
    }
    if (!existing.has(code)) return code;
  }
  return `SUP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

class SupportService {
  private requests: SupportRequestRecord[] = [];

  constructor() {
    this.load();
  }

  private load() {
    try {
      if (!fs.existsSync(SUPPORT_DATA_FILE)) {
        this.requests = [];
        return;
      }
      const raw = fs.readFileSync(SUPPORT_DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw) as PersistedSupportStore;
      if (Array.isArray(parsed.requests)) {
        this.requests = parsed.requests;
      }
    } catch {
      this.requests = [];
    }
  }

  private save() {
    try {
      const payload: PersistedSupportStore = {
        version: 1,
        requests: this.requests.slice(0, MAX_REQUESTS),
      };
      const tmp = `${SUPPORT_DATA_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tmp, SUPPORT_DATA_FILE);
    } catch (err) {
      console.error('[Support] Failed to persist support requests:', err);
    }
  }

  public createRequest(input: {
    clientId?: string;
    username?: string;
    contactEmail?: string;
    category?: string;
    subject?: string;
    message?: string;
  }): SupportRequestRecord {
    const subject = String(input.subject || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 140);
    const message = String(input.message || '').replace(/\r\n/g, '\n').trim().slice(0, 3000);
    if (!subject) throw new Error('Please enter a subject.');
    if (!message) throw new Error('Please enter your request message.');

    const username = String(input.username || 'Nova User').trim().slice(0, 32) || 'Nova User';
    const clientId = String(input.clientId || '').trim().slice(0, 64);
    const contactEmail = String(input.contactEmail || '').trim().slice(0, 120);
    const category = String(input.category || 'General').trim().slice(0, 48) || 'General';

    const existingIds = new Set(this.requests.map((r) => r.id));
    const now = Date.now();
    const record: SupportRequestRecord = {
      id: generateTicketId(existingIds),
      clientId,
      username,
      contactEmail,
      category,
      subject,
      message,
      status: 'open',
      createdAt: now,
      updatedAt: now,
      replies: [],
    };

    this.requests.unshift(record);
    if (this.requests.length > MAX_REQUESTS) {
      this.requests = this.requests.slice(0, MAX_REQUESTS);
    }
    this.save();
    return record;
  }

  public listRequests(options: {
    isAdmin: boolean;
    clientId?: string;
    username?: string;
  }): {
    requests: SupportRequestRecord[];
    counts: { total: number; open: number; answered: number; closed: number };
  } {
    const list = options.isAdmin
      ? [...this.requests]
      : this.requests.filter((r) => {
          if (options.clientId && r.clientId && r.clientId === options.clientId) return true;
          if (
            options.username &&
            r.username &&
            r.username.toLowerCase() === options.username.toLowerCase()
          ) {
            return true;
          }
          return false;
        });

    const rank: Record<SupportStatus, number> = { open: 0, answered: 1, closed: 2 };
    list.sort((a, b) => {
      if (options.isAdmin && rank[a.status] !== rank[b.status]) {
        return rank[a.status] - rank[b.status];
      }
      return b.updatedAt - a.updatedAt;
    });

    const counts = {
      total: list.length,
      open: list.filter((r) => r.status === 'open').length,
      answered: list.filter((r) => r.status === 'answered').length,
      closed: list.filter((r) => r.status === 'closed').length,
    };

    return { requests: list, counts };
  }

  public addReply(params: {
    id: string;
    text: string;
    author: string;
    isAdmin: boolean;
    clientId?: string;
  }): { ok: true; request: SupportRequestRecord } | { ok: false; status: number; error: string } {
    const rec = this.requests.find((r) => r.id === params.id);
    if (!rec) {
      return { ok: false, status: 404, error: 'Support request not found' };
    }

    const isOwner = Boolean(params.clientId && rec.clientId && rec.clientId === params.clientId);
    if (!params.isAdmin && !isOwner) {
      return { ok: false, status: 403, error: 'Admin rights required to answer this request' };
    }

    const cleanText = String(params.text || '').replace(/\r\n/g, '\n').trim().slice(0, 3000);
    if (!cleanText) {
      return { ok: false, status: 400, error: 'Reply cannot be empty' };
    }

    const now = Date.now();
    rec.replies.push({
      id: `rep_${crypto.randomBytes(6).toString('hex')}`,
      author: params.isAdmin
        ? String(params.author || 'NovaOS Admin').trim().slice(0, 32)
        : rec.username,
      isAdmin: params.isAdmin,
      text: cleanText,
      createdAt: now,
    });
    rec.status = params.isAdmin ? 'answered' : 'open';
    rec.updatedAt = now;
    this.save();
    return { ok: true, request: rec };
  }

  public updateStatus(
    id: string,
    status: SupportStatus,
    isAdmin: boolean
  ): { ok: true; request: SupportRequestRecord } | { ok: false; status: number; error: string } {
    if (!isAdmin) {
      return { ok: false, status: 403, error: 'Admin rights required' };
    }
    const rec = this.requests.find((r) => r.id === id);
    if (!rec) {
      return { ok: false, status: 404, error: 'Support request not found' };
    }
    if (status !== 'open' && status !== 'answered' && status !== 'closed') {
      return { ok: false, status: 400, error: 'Invalid status' };
    }
    rec.status = status;
    rec.updatedAt = Date.now();
    this.save();
    return { ok: true, request: rec };
  }

  public deleteRequest(
    id: string,
    isAdmin: boolean
  ): { ok: true } | { ok: false; status: number; error: string } {
    if (!isAdmin) {
      return { ok: false, status: 403, error: 'Admin rights required' };
    }
    const idx = this.requests.findIndex((r) => r.id === id);
    if (idx < 0) {
      return { ok: false, status: 404, error: 'Support request not found' };
    }
    this.requests.splice(idx, 1);
    this.save();
    return { ok: true };
  }

  public deleteRequestsForTarget(clientId?: string | null, username?: string | null): number {
    const cleanCid = clientId ? String(clientId).trim() : '';
    const cleanUname = username ? String(username).trim().toLowerCase() : '';
    const isGenericName =
      !cleanUname ||
      cleanUname === 'anonymous' ||
      cleanUname === 'guest' ||
      cleanUname === 'nova user' ||
      cleanUname === 'support user';
    const derivedNameFromSynthetic =
      cleanCid.startsWith('name:') ? cleanCid.slice(5).trim().toLowerCase() : '';

    const before = this.requests.length;
    this.requests = this.requests.filter((r) => {
      if (cleanCid && r.clientId && r.clientId === cleanCid) return false;
      const rUserLower = String(r.username || '').trim().toLowerCase();
      if (!isGenericName && rUserLower === cleanUname) return false;
      if (derivedNameFromSynthetic && rUserLower === derivedNameFromSynthetic) return false;
      return true;
    });
    const removed = before - this.requests.length;
    if (removed > 0) {
      this.save();
    }
    return removed;
  }
}

export const supportService = new SupportService();

export function registerSupportRoutes(app: express.Express) {
  app.get('/api/support/requests', (req, res) => {
    const isAdmin = req.headers['x-support-admin'] === 'true';
    const clientId = typeof req.query.clientId === 'string' ? req.query.clientId.trim() : '';
    const username = typeof req.query.username === 'string' ? req.query.username.trim() : '';
    return res.json(supportService.listRequests({ isAdmin, clientId, username }));
  });

  app.post('/api/support/requests', (req, res) => {
    try {
      const isAdmin = req.headers['x-support-admin'] === 'true' || req.headers['x-novaos-admin'] === 'true';
      const access = moderationService.evaluateAccess({
        clientId: req.body?.clientId ? String(req.body.clientId) : null,
        username: req.body?.username ? String(req.body.username) : null,
        ipAddress: extractClientIp(req),
      });
      if (access.hardBlocked && (!isAdmin || access.explicitHardBlocked)) {
        return res.status(403).json({ error: access.hardBlocked.reason, block: access.hardBlocked });
      }
      if (access.softBlocked && (!isAdmin || access.explicitSoftBlocked)) {
        return res.status(403).json({ error: `Soft Block active: ${access.softBlocked.reason}`, block: access.softBlocked });
      }
      if (
        access.partialBlocked &&
        (!isAdmin || access.explicitPartialBlocked) &&
        (access.blockedApps.includes('support') ||
          access.blockedCapabilities.includes('support_tickets'))
      ) {
        return res.status(403).json({ error: access.partialBlocked.reason, block: access.partialBlocked });
      }
      const request = supportService.createRequest({
        clientId: req.body?.clientId,
        username: req.body?.username,
        contactEmail: req.body?.contactEmail,
        category: req.body?.category,
        subject: req.body?.subject,
        message: req.body?.message,
      });
      userDirectoryService.recordTelemetry({
        clientId: request.clientId || undefined,
        username: request.username,
        email: request.contactEmail || undefined,
        ipAddress: extractClientIp(req),
        userAgent: String(req.headers['user-agent'] || ''),
      });
      return res.status(201).json({ request });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Failed to submit support request' });
    }
  });

  app.post('/api/support/requests/:id/reply', (req, res) => {
    const isAdmin = req.headers['x-support-admin'] === 'true' || req.headers['x-novaos-admin'] === 'true';
    const access = moderationService.evaluateAccess({
      clientId: req.body?.clientId ? String(req.body.clientId) : null,
      username: req.body?.author ? String(req.body.author) : null,
      ipAddress: extractClientIp(req),
    });
    if (access.hardBlocked && (!isAdmin || access.explicitHardBlocked)) {
      return res.status(403).json({ error: access.hardBlocked.reason, block: access.hardBlocked });
    }
    if (access.softBlocked && (!isAdmin || access.explicitSoftBlocked)) {
      return res.status(403).json({ error: access.softBlocked.reason, block: access.softBlocked });
    }
    if (
      access.partialBlocked &&
      (!isAdmin || access.explicitPartialBlocked) &&
      (access.blockedApps.includes('support') ||
        access.blockedCapabilities.includes('support_tickets'))
    ) {
      return res.status(403).json({ error: access.partialBlocked.reason, block: access.partialBlocked });
    }
    const result = supportService.addReply({
      id: req.params.id,
      text: req.body?.text,
      author: req.body?.author,
      isAdmin,
      clientId: req.body?.clientId,
    });
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({ request: result.request });
  });

  app.patch('/api/support/requests/:id/status', (req, res) => {
    const isAdmin = req.headers['x-support-admin'] === 'true';
    const result = supportService.updateStatus(req.params.id, req.body?.status, isAdmin);
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({ request: result.request });
  });

  app.delete('/api/support/requests/:id', (req, res) => {
    const isAdmin = req.headers['x-support-admin'] === 'true';
    const result = supportService.deleteRequest(req.params.id, isAdmin);
    if (!result.ok) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json({ ok: true });
  });
}
