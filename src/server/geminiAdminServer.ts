import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type express from 'express';
import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Content,
  type FunctionDeclaration,
  type GenerateContentResponse,
} from '@google/genai';
import {
  saveGeminiThreadToFirestore,
  deleteGeminiThreadFromFirestore,
  listGeminiThreadsFromFirestore,
} from './firestoreVaultBridge.ts';


const execFileAsync = promisify(execFile);

export const ADMIN_GEMINI_MODELS = [
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini Flash-Lite',
    description: 'Fast real-time Gemini Flash-Lite AI for general conversation, coding, and workspace tools.',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    description: 'Higher-reasoning Gemini Flash model for complex multi-file coding and deep diagnostics.',
  },
] as const;

export const DEFAULT_ADMIN_GEMINI_MODEL = 'gemini-3.1-flash-lite';

const WORKSPACE_ROOT = path.resolve(process.cwd());
const CHANGES_STORE_FILE = path.resolve(WORKSPACE_ROOT, '.novaos-ai-changes.json');
const THREADS_STORE_FILE = path.resolve(WORKSPACE_ROOT, '.novaos-gemini-threads.json');
const MAX_STORED_CHANGES = 40;
const MAX_SAVED_THREADS = 120;
const MAX_TOOL_STEPS = 14;
const MAX_READ_BYTES = 120 * 1024;
const MAX_WRITE_BYTES = 512 * 1024;
const COMMAND_TIMEOUT_MS = 45000;

const SAVE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const BLOCKED_TOP_DIRS = new Set(['node_modules', '.git', 'dist']);
const BLOCKED_EXACT_NAMES = new Set([
  '.env',
  '.env.local',
  '.env.production',
  '.env.development',
  '.novaos-admin-e2ee.json',
  '.novaos-ai-changes.json',
  '.novaos-gemini-threads.json',
  '.novaos-support-data.json',
  '.novaos-share-meta.json',
  'package-lock.json',
]);
const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.ico',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.mp3',
  '.mp4',
  '.wav',
  '.ogg',
  '.zip',
  '.gz',
  '.pdf',
  '.wasm',
]);

export interface AdminGeminiContextSnapshot {
  uptimeSeconds: number;
  support: {
    open: number;
    answered: number;
    closed: number;
    total: number;
  };
  share: {
    fileCount: number;
    totalBytes: number;
    retentionHours: number;
  };
  messages: {
    totalRooms: number;
    totalMessages: number;
    onlinePeers: number;
    registeredUsers: number;
  };
}

export interface GeminiChatTurn {
  role: 'user' | 'model';
  text: string;
}

export interface SavedGeminiThreadMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  createdAt: number;
  modelUsed?: string;
  tools?: Array<{
    id: string;
    name: string;
    argsSummary: string;
    status: 'running' | 'ok' | 'error';
    summary?: string;
    details?: string;
    filePath?: string;
    changeId?: string;
    diff?: string;
  }>;
}

export interface SavedGeminiThread {
  code: string;
  title: string;
  model: string;
  codeControlEnabled: boolean;
  includeContext: boolean;
  messages: SavedGeminiThreadMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface SavedGeminiThreadSummary {
  code: string;
  title: string;
  model: string;
  messageCount: number;
  preview: string;
  createdAt: number;
  updatedAt: number;
}

export function normalizeThreadSaveCode(raw: string): string | null {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!/^[A-Z0-9]{4}$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

export function generateThreadSaveCode(existingCodes: Set<string>): string {
  for (let attempt = 0; attempt < 250; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += SAVE_CODE_ALPHABET[crypto.randomInt(0, SAVE_CODE_ALPHABET.length)];
    }
    if (!existingCodes.has(code)) {
      return code;
    }
  }
  // Fallback scan over full alphanumeric space if high contention
  const fullAlphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (let i = 0; i < 500; i++) {
    let code = '';
    for (let j = 0; j < 4; j++) {
      code += fullAlphabet[crypto.randomInt(0, fullAlphabet.length)];
    }
    if (!existingCodes.has(code)) {
      return code;
    }
  }
  throw new Error('Unable to allocate a unique 4-character save code.');
}

export interface AiCodeChangeRecord {
  id: string;
  filePath: string;
  action: 'create' | 'edit' | 'delete';
  summary: string;
  addedLines: number;
  removedLines: number;
  diffPreview: string;
  previousContent: string | null;
  newContent: string | null;
  createdAt: number;
  reverted: boolean;
}

export type WorkspaceCheckKind =
  | 'typecheck'
  | 'build'
  | 'suite'
  | 'test_file'
  | 'http_probe';

export interface WorkspaceCheckResult {
  ok: boolean;
  check: WorkspaceCheckKind;
  command: string;
  exitCode: number;
  durationMs: number;
  output: string;
}

export function resolveSafeWorkspacePath(
  rawPath: string,
  options?: { allowBinary?: boolean; allowMissing?: boolean }
): { absPath: string; relPath: string } {
  const cleaned = String(rawPath || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');

  if (!cleaned || cleaned === '.' || cleaned.includes('\0')) {
    throw new Error('Invalid workspace path.');
  }

  const segments = cleaned.split('/').filter(Boolean);
  if (segments.length === 0 || segments.some((s) => s === '.' || s === '..')) {
    throw new Error('Path traversal is not permitted.');
  }

  if (BLOCKED_TOP_DIRS.has(segments[0])) {
    throw new Error(`Access to "${segments[0]}/" is restricted.`);
  }

  const baseName = segments[segments.length - 1];
  if (BLOCKED_EXACT_NAMES.has(baseName) || baseName.startsWith('.env')) {
    throw new Error(`Access to "${baseName}" is restricted.`);
  }

  const ext = path.extname(baseName).toLowerCase();
  if (!options?.allowBinary && BINARY_EXTENSIONS.has(ext)) {
    throw new Error(`Binary file extension "${ext}" cannot be modified as text.`);
  }

  const absPath = path.resolve(WORKSPACE_ROOT, ...segments);
  const relPath = path.relative(WORKSPACE_ROOT, absPath).replace(/\\/g, '/');
  if (!relPath || relPath.startsWith('..') || path.isAbsolute(relPath)) {
    throw new Error('Path escapes workspace root.');
  }

  if (!options?.allowMissing && !fs.existsSync(absPath)) {
    throw new Error(`File not found: ${relPath}`);
  }

  if (fs.existsSync(absPath)) {
    const real = fs.realpathSync(absPath);
    const rootReal = fs.realpathSync(WORKSPACE_ROOT);
    if (real !== rootReal && !real.startsWith(`${rootReal}${path.sep}`)) {
      throw new Error('Symlink escape outside workspace root is blocked.');
    }
  }

  return { absPath, relPath };
}

function buildLineDiffPreview(before: string | null, after: string | null): {
  addedLines: number;
  removedLines: number;
  diffPreview: string;
} {
  const prevLines = before !== null ? before.split('\n') : [];
  const nextLines = after !== null ? after.split('\n') : [];

  if (before === null) {
    const preview = nextLines
      .slice(0, 80)
      .map((l) => `+ ${l}`)
      .join('\n');
    return {
      addedLines: nextLines.length,
      removedLines: 0,
      diffPreview:
        nextLines.length > 80
          ? `${preview}\n... (+${nextLines.length - 80} more lines)`
          : preview,
    };
  }

  if (after === null) {
    const preview = prevLines
      .slice(0, 80)
      .map((l) => `- ${l}`)
      .join('\n');
    return {
      addedLines: 0,
      removedLines: prevLines.length,
      diffPreview:
        prevLines.length > 80
          ? `${preview}\n... (-${prevLines.length - 80} more lines)`
          : preview,
    };
  }

  let prefix = 0;
  while (
    prefix < prevLines.length &&
    prefix < nextLines.length &&
    prevLines[prefix] === nextLines[prefix]
  ) {
    prefix++;
  }

  let prevTail = prevLines.length - 1;
  let nextTail = nextLines.length - 1;
  while (
    prevTail >= prefix &&
    nextTail >= prefix &&
    prevLines[prevTail] === nextLines[nextTail]
  ) {
    prevTail--;
    nextTail--;
  }

  const removedSlice = prevLines.slice(prefix, prevTail + 1);
  const addedSlice = nextLines.slice(prefix, nextTail + 1);
  const ctxBeforeStart = Math.max(0, prefix - 2);
  const ctxAfterEnd = Math.min(nextLines.length, nextTail + 3);

  const lines: string[] = [
    `@@ -${prefix + 1},${removedSlice.length} +${prefix + 1},${addedSlice.length} @@`,
  ];
  for (let i = ctxBeforeStart; i < prefix; i++) {
    lines.push(`  ${prevLines[i]}`);
  }
  for (const l of removedSlice.slice(0, 45)) {
    lines.push(`- ${l}`);
  }
  if (removedSlice.length > 45) {
    lines.push(`- ... (${removedSlice.length - 45} more removed lines)`);
  }
  for (const l of addedSlice.slice(0, 45)) {
    lines.push(`+ ${l}`);
  }
  if (addedSlice.length > 45) {
    lines.push(`+ ... (${addedSlice.length - 45} more added lines)`);
  }
  for (let i = nextTail + 1; i < ctxAfterEnd; i++) {
    lines.push(`  ${nextLines[i]}`);
  }

  return {
    addedLines: addedSlice.length,
    removedLines: removedSlice.length,
    diffPreview: lines.join('\n'),
  };
}

class AiChangeStore {
  private changes: AiCodeChangeRecord[] = [];

  constructor() {
    this.load();
  }

  private load() {
    try {
      if (!fs.existsSync(CHANGES_STORE_FILE)) {
        this.changes = [];
        return;
      }
      const raw = fs.readFileSync(CHANGES_STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.changes = parsed.slice(-MAX_STORED_CHANGES);
      }
    } catch {
      this.changes = [];
    }
  }

  private save() {
    try {
      const payload = JSON.stringify(this.changes.slice(-MAX_STORED_CHANGES), null, 2);
      const tmp = `${CHANGES_STORE_FILE}.tmp`;
      fs.writeFileSync(tmp, payload, 'utf8');
      fs.renameSync(tmp, CHANGES_STORE_FILE);
    } catch (err) {
      console.error('[GeminiAgent] Failed to persist AI change log:', err);
    }
  }

  public listPublic(): Array<Omit<AiCodeChangeRecord, 'previousContent' | 'newContent'> & { canRevert: boolean }> {
    return this.changes
      .slice()
      .reverse()
      .map(({ previousContent: _prev, newContent: _next, ...rest }) => ({
        ...rest,
        canRevert: !rest.reverted,
      }));
  }

  public count(): number {
    return this.changes.length;
  }

  public record(input: {
    filePath: string;
    action: 'create' | 'edit' | 'delete';
    summary: string;
    previousContent: string | null;
    newContent: string | null;
  }): AiCodeChangeRecord {
    const diff = buildLineDiffPreview(input.previousContent, input.newContent);
    const entry: AiCodeChangeRecord = {
      id: `chg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      filePath: input.filePath,
      action: input.action,
      summary: input.summary,
      addedLines: diff.addedLines,
      removedLines: diff.removedLines,
      diffPreview: diff.diffPreview,
      previousContent: input.previousContent,
      newContent: input.newContent,
      createdAt: Date.now(),
      reverted: false,
    };
    this.changes.push(entry);
    if (this.changes.length > MAX_STORED_CHANGES) {
      this.changes = this.changes.slice(-MAX_STORED_CHANGES);
    }
    this.save();
    return entry;
  }

  public revert(changeId: string): AiCodeChangeRecord {
    const entry = this.changes.find((c) => c.id === changeId);
    if (!entry) {
      throw new Error('Change record not found.');
    }
    if (entry.reverted) {
      throw new Error('This change has already been reverted.');
    }

    const { absPath } = resolveSafeWorkspacePath(entry.filePath, { allowMissing: true });
    if (entry.action === 'create') {
      if (fs.existsSync(absPath)) {
        fs.unlinkSync(absPath);
      }
    } else if (entry.previousContent !== null) {
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      fs.writeFileSync(absPath, entry.previousContent, 'utf8');
    }

    entry.reverted = true;
    this.save();
    return entry;
  }

  public clear() {
    this.changes = [];
    this.save();
  }
}

const aiChangeStore = new AiChangeStore();

export class GeminiThreadStore {
  private filePath: string;
  private threads: SavedGeminiThread[] = [];
  private hydratedFromFirestore = false;

  constructor(storeFilePath = THREADS_STORE_FILE) {
    this.filePath = storeFilePath;
    this.load();
    void this.hydrateFromFirestore();
  }

  private load() {
    try {
      if (!fs.existsSync(this.filePath)) {
        this.threads = [];
        return;
      }
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.threads = parsed
          .filter((t) => t && normalizeThreadSaveCode(t.code) && Array.isArray(t.messages))
          .map((t) => ({
            ...t,
            code: normalizeThreadSaveCode(t.code)!,
          }))
          .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0))
          .slice(0, MAX_SAVED_THREADS);
      }
    } catch {
      this.threads = [];
    }
  }

  private save() {
    try {
      const payload = JSON.stringify(this.threads.slice(0, MAX_SAVED_THREADS), null, 2);
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, payload, 'utf8');
      fs.renameSync(tmp, this.filePath);
    } catch (err) {
      console.error('[GeminiThreads] Failed to persist saved threads:', err);
    }
  }

  private async hydrateFromFirestore() {
    if (this.hydratedFromFirestore) return;
    try {
      const remote = await listGeminiThreadsFromFirestore();
      if (Array.isArray(remote) && remote.length > 0) {
        const map = new Map<string, SavedGeminiThread>();
        for (const t of this.threads) {
          map.set(t.code, t);
        }
        for (const rt of remote) {
          const code = normalizeThreadSaveCode(rt.code);
          if (!code) continue;
          const existing = map.get(code);
          const formatted: SavedGeminiThread = {
            code,
            title: rt.title || 'Gemini Thread',
            model: rt.model || DEFAULT_ADMIN_GEMINI_MODEL,
            codeControlEnabled: rt.codeControlEnabled !== false,
            includeContext: Boolean(rt.includeContext),
            messages: rt.messages || [],
            createdAt: rt.createdAt || Date.now(),
            updatedAt: rt.updatedAt || Date.now(),
          };
          if (!existing || formatted.updatedAt >= existing.updatedAt) {
            map.set(code, formatted);
          }
        }
        this.threads = Array.from(map.values()).sort((a, b) => b.updatedAt - a.updatedAt);
        if (this.threads.length > MAX_SAVED_THREADS) {
          this.threads = this.threads.slice(0, MAX_SAVED_THREADS);
        }
        this.save();
      }
      this.hydratedFromFirestore = true;
    } catch (err) {
      console.error('[GeminiThreads] Failed to hydrate threads from Firestore:', err);
    }
  }

  public count(): number {
    return this.threads.length;
  }

  public listSummaries(): SavedGeminiThreadSummary[] {
    return this.threads
      .slice()
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((t) => {
        const lastMsg = t.messages[t.messages.length - 1];
        return {
          code: t.code,
          title: t.title,
          model: t.model,
          messageCount: t.messages.length,
          preview: String(lastMsg?.text || '').replace(/\s+/g, ' ').trim().slice(0, 90),
          createdAt: t.createdAt,
          updatedAt: t.updatedAt,
        };
      });
  }

  public getByCode(rawCode: string): SavedGeminiThread | null {
    const code = normalizeThreadSaveCode(rawCode);
    if (!code) return null;
    const found = this.threads.find((t) => t.code === code);
    return found ? (JSON.parse(JSON.stringify(found)) as SavedGeminiThread) : null;
  }

  public saveThread(input: {
    code?: string;
    title?: string;
    model?: string;
    codeControlEnabled?: boolean;
    includeContext?: boolean;
    messages: SavedGeminiThreadMessage[];
  }): SavedGeminiThread {
    const rawMsgs = Array.isArray(input.messages) ? input.messages : [];
    const cleanedMsgs: SavedGeminiThreadMessage[] = rawMsgs
      .filter((m) => m && (m.role === 'user' || m.role === 'model'))
      .map((m, idx) => ({
        id: String(m.id || `msg_${Date.now()}_${idx}`),
        role: m.role,
        text: String(m.text || ''),
        createdAt: Number(m.createdAt) || Date.now(),
        modelUsed: m.modelUsed ? String(m.modelUsed).slice(0, 60) : undefined,
        tools: Array.isArray(m.tools)
          ? m.tools.slice(0, 20).map((tool) => ({
              id: String(tool.id || ''),
              name: String(tool.name || ''),
              argsSummary: String(tool.argsSummary || '').slice(0, 200),
              status: tool.status === 'error' ? 'error' : tool.status === 'running' ? 'running' : 'ok',
              summary: tool.summary ? String(tool.summary).slice(0, 300) : undefined,
              details: tool.details ? String(tool.details).slice(0, 4000) : undefined,
              filePath: tool.filePath ? String(tool.filePath).slice(0, 200) : undefined,
              changeId: tool.changeId ? String(tool.changeId).slice(0, 80) : undefined,
              diff: tool.diff ? String(tool.diff).slice(0, 4000) : undefined,
            }))
          : undefined,
      }));

    if (cleanedMsgs.length === 0) {
      throw new Error('Cannot save an empty Gemini thread.');
    }

    const firstUser = cleanedMsgs.find((m) => m.role === 'user')?.text || cleanedMsgs[0]?.text || 'Gemini Thread';
    const derivedTitle = String(input.title || firstUser)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 64) || 'Gemini Thread';

    const model =
      ADMIN_GEMINI_MODELS.find((m) => m.id === String(input.model || ''))?.id ||
      DEFAULT_ADMIN_GEMINI_MODEL;

    const existingSet = new Set(this.threads.map((t) => t.code));
    let requestedCode: string | null = null;
    if (input.code !== undefined && String(input.code).trim() !== '') {
      requestedCode = normalizeThreadSaveCode(String(input.code));
      if (!requestedCode) {
        throw new Error('Save code must be exactly 4 alphanumeric characters (A-Z, 0-9).');
      }
    }

    const now = Date.now();
    if (requestedCode) {
      const existing = this.threads.find((t) => t.code === requestedCode);
      if (existing) {
        existing.title = input.title ? derivedTitle : existing.title || derivedTitle;
        existing.model = model;
        existing.codeControlEnabled = input.codeControlEnabled !== false;
        existing.includeContext = Boolean(input.includeContext);
        existing.messages = cleanedMsgs;
        existing.updatedAt = now;
        this.threads = [
          existing,
          ...this.threads.filter((t) => t.code !== existing.code),
        ].sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
        this.save();
        void saveGeminiThreadToFirestore(existing);
        return JSON.parse(JSON.stringify(existing)) as SavedGeminiThread;
      }
    }

    const code = requestedCode || generateThreadSaveCode(existingSet);
    const created: SavedGeminiThread = {
      code,
      title: derivedTitle,
      model,
      codeControlEnabled: input.codeControlEnabled !== false,
      includeContext: Boolean(input.includeContext),
      messages: cleanedMsgs,
      createdAt: now,
      updatedAt: now,
    };

    this.threads.unshift(created);
    if (this.threads.length > MAX_SAVED_THREADS) {
      this.threads = this.threads.slice(0, MAX_SAVED_THREADS);
    }
    this.save();
    void saveGeminiThreadToFirestore(created);
    return JSON.parse(JSON.stringify(created)) as SavedGeminiThread;
  }

  public deleteByCode(rawCode: string): boolean {
    const code = normalizeThreadSaveCode(rawCode);
    if (!code) return false;
    const before = this.threads.length;
    this.threads = this.threads.filter((t) => t.code !== code);
    if (this.threads.length !== before) {
      this.save();
      void deleteGeminiThreadFromFirestore(code);
      return true;
    }
    return false;
  }
}

export const geminiThreadStore = new GeminiThreadStore();

function walkWorkspaceFiles(
  dirAbs: string,
  relPrefix: string,
  extensionFilter: string,
  limit: number,
  out: string[]
) {
  if (out.length >= limit) return;
  const entries = fs.readdirSync(dirAbs, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    if (out.length >= limit) break;
    if (entry.name.startsWith('.') && entry.name !== '.env.example') continue;
    if (BLOCKED_TOP_DIRS.has(entry.name) || BLOCKED_EXACT_NAMES.has(entry.name)) continue;

    const childRel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    const childAbs = path.join(dirAbs, entry.name);
    if (entry.isDirectory()) {
      walkWorkspaceFiles(childAbs, childRel, extensionFilter, limit, out);
    } else if (entry.isFile()) {
      if (extensionFilter && !entry.name.toLowerCase().endsWith(extensionFilter)) {
        continue;
      }
      out.push(childRel);
    }
  }
}

function findTestFiles(): string[] {
  const testsDir = path.resolve(WORKSPACE_ROOT, 'tests');
  if (!fs.existsSync(testsDir)) return [];
  const results: string[] = [];
  walkWorkspaceFiles(testsDir, 'tests', '', 50, results);
  return results.filter((f) => /\.(?:test|spec)\.(?:ts|tsx|js|mjs)$/i.test(f));
}

function trimCommandOutput(raw: string, maxChars = 14000): string {
  const text = raw.trim();
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n... (output truncated at ${maxChars} chars)`;
}

export async function runWorkspaceCheck(params: {
  check: WorkspaceCheckKind;
  target?: string;
  method?: string;
  bodyJson?: string;
  asAdmin?: boolean;
  serverPort?: number;
}): Promise<WorkspaceCheckResult> {
  const startedAt = Date.now();
  const port = params.serverPort || Number(process.env.PORT || 3000);

  if (params.check === 'http_probe') {
    const rawTarget = String(params.target || '/api/admin/gemini/status').trim();
    const pathPart = rawTarget.startsWith('/') ? rawTarget : `/${rawTarget}`;
    if (pathPart.includes('://') || pathPart.startsWith('//')) {
      return {
        ok: false,
        check: 'http_probe',
        command: `HTTP ${params.method || 'GET'} ${pathPart}`,
        exitCode: 1,
        durationMs: Date.now() - startedAt,
        output: 'Only relative local server paths starting with "/" are allowed.',
      };
    }

    const method = ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(
      String(params.method || 'GET').toUpperCase()
    )
      ? String(params.method || 'GET').toUpperCase()
      : 'GET';

    const headers: Record<string, string> = {};
    if (params.asAdmin !== false) {
      headers['x-novaos-admin'] = 'true';
    }
    let body: string | undefined;
    if (params.bodyJson && method !== 'GET' && method !== 'DELETE') {
      headers['Content-Type'] = 'application/json';
      body = params.bodyJson;
    }

    try {
      const response = await fetch(`http://127.0.0.1:${port}${pathPart}`, {
        method,
        headers,
        body,
      });
      const text = await response.text();
      return {
        ok: response.ok,
        check: 'http_probe',
        command: `${method} http://127.0.0.1:${port}${pathPart}`,
        exitCode: response.ok ? 0 : response.status,
        durationMs: Date.now() - startedAt,
        output: trimCommandOutput(`HTTP ${response.status} ${response.statusText}\n${text}`),
      };
    } catch (err: any) {
      return {
        ok: false,
        check: 'http_probe',
        command: `${method} http://127.0.0.1:${port}${pathPart}`,
        exitCode: 1,
        durationMs: Date.now() - startedAt,
        output: err?.message || 'HTTP probe failed.',
      };
    }
  }

  let binPath = '';
  let args: string[] = [];
  let commandLabel = '';

  if (params.check === 'typecheck') {
    binPath = path.resolve(WORKSPACE_ROOT, 'node_modules/.bin/tsc');
    args = ['--noEmit'];
    commandLabel = 'tsc --noEmit';
  } else if (params.check === 'build') {
    binPath = path.resolve(WORKSPACE_ROOT, 'node_modules/.bin/vite');
    args = ['build'];
    commandLabel = 'vite build';
  } else if (params.check === 'suite') {
    const testFiles = findTestFiles();
    if (testFiles.length === 0) {
      return {
        ok: false,
        check: 'suite',
        command: 'tsx --test tests/*.test.ts',
        exitCode: 1,
        durationMs: Date.now() - startedAt,
        output: 'No test files found in tests/. Ask the AI to write a test file first.',
      };
    }
    binPath = path.resolve(WORKSPACE_ROOT, 'node_modules/.bin/tsx');
    args = ['--test', ...testFiles];
    commandLabel = `tsx --test ${testFiles.join(' ')}`;
  } else if (params.check === 'test_file') {
    const targetPath = String(params.target || '').trim();
    const resolved = resolveSafeWorkspacePath(targetPath);
    if (!/\.(?:test|spec)\.(?:ts|tsx|js|mjs)$/i.test(resolved.relPath)) {
      return {
        ok: false,
        check: 'test_file',
        command: `tsx --test ${resolved.relPath}`,
        exitCode: 1,
        durationMs: Date.now() - startedAt,
        output: 'Test target must end with .test.ts, .test.js, .test.mjs, or .spec.ts.',
      };
    }
    binPath = path.resolve(WORKSPACE_ROOT, 'node_modules/.bin/tsx');
    args = ['--test', resolved.relPath];
    commandLabel = `tsx --test ${resolved.relPath}`;
  } else {
    return {
      ok: false,
      check: params.check,
      command: String(params.check),
      exitCode: 1,
      durationMs: Date.now() - startedAt,
      output: 'Unsupported check kind.',
    };
  }

  if (!fs.existsSync(binPath)) {
    return {
      ok: false,
      check: params.check,
      command: commandLabel,
      exitCode: 127,
      durationMs: Date.now() - startedAt,
      output: `Executable not found: ${path.relative(WORKSPACE_ROOT, binPath)}`,
    };
  }

  try {
    const { stdout, stderr } = await execFileAsync(binPath, args, {
      cwd: WORKSPACE_ROOT,
      timeout: COMMAND_TIMEOUT_MS,
      maxBuffer: 2 * 1024 * 1024,
      env: { ...process.env, FORCE_COLOR: '0' },
    });
    const combined = [stdout, stderr].filter(Boolean).join('\n');
    return {
      ok: true,
      check: params.check,
      command: commandLabel,
      exitCode: 0,
      durationMs: Date.now() - startedAt,
      output: trimCommandOutput(combined || 'Passed with zero errors.'),
    };
  } catch (err: any) {
    const combined = [err?.stdout, err?.stderr, err?.message].filter(Boolean).join('\n');
    return {
      ok: false,
      check: params.check,
      command: commandLabel,
      exitCode: typeof err?.code === 'number' ? err.code : 1,
      durationMs: Date.now() - startedAt,
      output: trimCommandOutput(combined || 'Check failed.'),
    };
  }
}

const READ_TOOLS: FunctionDeclaration[] = [
  {
    name: 'list_workspace_files',
    description:
      'List workspace source and test files (excluding node_modules, .git, dist). Use this to locate files before reading or editing.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        directory: {
          type: Type.STRING,
          description: 'Optional relative subdirectory (e.g. "src/components" or "tests"). Empty lists from workspace root.',
        },
        extension: {
          type: Type.STRING,
          description: 'Optional extension filter such as ".ts", ".tsx", or ".css".',
        },
        limit: {
          type: Type.INTEGER,
          description: 'Max files to return (default 120, max 300).',
        },
      },
    },
  },
  {
    name: 'search_code',
    description: 'Search for a text or pattern across workspace code files and return matching file paths and line numbers.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Case-insensitive text substring to search for across workspace files.',
        },
        subdirectory: {
          type: Type.STRING,
          description: 'Optional subdirectory to limit search scope (e.g. "src").',
        },
        maxResults: {
          type: Type.INTEGER,
          description: 'Maximum matching lines to return (default 40, max 100).',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'read_file',
    description: 'Read a text/code file from the workspace with line numbers.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filePath: {
          type: Type.STRING,
          description: 'Relative file path from workspace root (e.g. "src/services/appRegistry.ts").',
        },
        startLine: {
          type: Type.INTEGER,
          description: 'Optional 1-indexed starting line number.',
        },
        endLine: {
          type: Type.INTEGER,
          description: 'Optional 1-indexed ending line number.',
        },
      },
      required: ['filePath'],
    },
  },
  {
    name: 'run_check_or_test',
    description:
      'Execute real verification checks and tests against the codebase or live local server: typecheck (tsc --noEmit), build (vite build), suite (tsx --test tests/*.test.ts), test_file (specific *.test.ts), or http_probe (GET/POST/PATCH/DELETE on local /api/* route).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        check: {
          type: Type.STRING,
          description: 'One of: "typecheck", "build", "suite", "test_file", "http_probe".',
        },
        target: {
          type: Type.STRING,
          description: 'Required for "test_file" (relative test path) or "http_probe" (relative URL starting with /api/...).',
        },
        method: {
          type: Type.STRING,
          description: 'HTTP method for "http_probe" (GET, POST, PATCH, DELETE).',
        },
        bodyJson: {
          type: Type.STRING,
          description: 'Optional JSON body string for POST/PATCH http_probe.',
        },
        asAdmin: {
          type: Type.BOOLEAN,
          description: 'Whether to include x-novaos-admin: true on http_probe (defaults to true).',
        },
      },
      required: ['check'],
    },
  },
  {
    name: 'get_system_overview',
    description: 'Fetch live NovaOS runtime metrics (uptime, support queue counts, Nova Share files/retention, Nova Messages stats).',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
];

const WRITE_TOOLS: FunctionDeclaration[] = [
  {
    name: 'edit_file',
    description:
      'Apply an exact targeted code edit to an existing workspace file. Always read the file first so oldText matches verbatim.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filePath: {
          type: Type.STRING,
          description: 'Relative path of the existing file to modify.',
        },
        oldText: {
          type: Type.STRING,
          description: 'Exact existing block of text to replace (must appear once cleanly).',
        },
        newText: {
          type: Type.STRING,
          description: 'Replacement block of text.',
        },
        summary: {
          type: Type.STRING,
          description: 'Concise 1-sentence description of what this edit changes.',
        },
      },
      required: ['filePath', 'oldText', 'newText'],
    },
  },
  {
    name: 'write_file',
    description:
      'Create a new file or overwrite an entire file in the workspace (e.g. a new component, service, or automated *.test.ts test suite).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filePath: {
          type: Type.STRING,
          description: 'Relative file path from workspace root.',
        },
        content: {
          type: Type.STRING,
          description: 'Complete file contents.',
        },
        summary: {
          type: Type.STRING,
          description: 'Concise 1-sentence description of the file being created or updated.',
        },
      },
      required: ['filePath', 'content'],
    },
  },
  {
    name: 'delete_file',
    description: 'Delete an unneeded file from the workspace (creates a backup in the AI change history).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filePath: {
          type: Type.STRING,
          description: 'Relative path of the file to delete.',
        },
        summary: {
          type: Type.STRING,
          description: 'Reason for deleting this file.',
        },
      },
      required: ['filePath'],
    },
  },
];

const MODEL_COOLDOWN_MS_RATE_LIMIT = 45_000;
const MODEL_COOLDOWN_MS_UNAVAILABLE = 20_000;
const MODEL_COOLDOWN_MS_NOT_FOUND = 300_000;
const MIN_REQUEST_SPACING_MS = 220;

interface ModelCooldownEntry {
  until: number;
  reason: '429' | '503' | '404';
  failures: number;
}

const modelCooldownMap = new Map<string, ModelCooldownEntry>();
let nextAllowedDispatchAt = 0;
let pacingChain: Promise<void> = Promise.resolve();

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function paceGeminiRequest(): Promise<void> {
  const gate = pacingChain.then(async () => {
    const now = Date.now();
    if (now < nextAllowedDispatchAt) {
      await sleepMs(nextAllowedDispatchAt - now);
    }
    nextAllowedDispatchAt = Date.now() + MIN_REQUEST_SPACING_MS;
  });
  pacingChain = gate.catch(() => {});
  await gate;
}

export function clearModelCooldowns(): void {
  modelCooldownMap.clear();
}

export function markModelHealthy(modelId: string): void {
  modelCooldownMap.delete(modelId);
}

export function markModelCooldown(
  modelId: string,
  reason: '429' | '503' | '404',
  customDurationMs?: number,
  now = Date.now()
): void {
  const prev = modelCooldownMap.get(modelId);
  const failures = (prev?.failures || 0) + 1;
  const baseMs =
    customDurationMs ??
    (reason === '429'
      ? MODEL_COOLDOWN_MS_RATE_LIMIT
      : reason === '404'
      ? MODEL_COOLDOWN_MS_NOT_FOUND
      : MODEL_COOLDOWN_MS_UNAVAILABLE);
  const scaled = Math.min(180_000, baseMs * Math.min(3, failures));
  modelCooldownMap.set(modelId, {
    until: now + scaled,
    reason,
    failures,
  });
}

export function getModelCandidateOrder(preferredModel: string, now = Date.now()): string[] {
  const allIds = ADMIN_GEMINI_MODELS.map((m) => m.id as string);
  const normalizedPreferred = allIds.includes(preferredModel)
    ? preferredModel
    : DEFAULT_ADMIN_GEMINI_MODEL;
  const orderedRequested = [
    normalizedPreferred,
    ...allIds.filter((id) => id !== normalizedPreferred),
  ];

  // Purge expired cooldowns first
  for (const [id, entry] of modelCooldownMap.entries()) {
    if (entry.until <= now) {
      modelCooldownMap.delete(id);
    }
  }

  const healthy: string[] = [];
  const cooling: Array<{ id: string; until: number }> = [];

  for (const id of orderedRequested) {
    const entry = modelCooldownMap.get(id);
    if (!entry || entry.until <= now) {
      healthy.push(id);
    } else {
      cooling.push({ id, until: entry.until });
    }
  }

  cooling.sort((a, b) => a.until - b.until);
  return [...healthy, ...cooling.map((c) => c.id)];
}

export function parseRetryDelayMs(rawMessage: string): number | null {
  const secMatch = rawMessage.match(/retry(?:\s+after|\s+in|Delay"?\s*:\s*"?)\s*([0-9]+(?:\.[0-9]+)?)\s*s/i);
  if (secMatch && secMatch[1]) {
    const ms = Math.round(Number(secMatch[1]) * 1000);
    if (Number.isFinite(ms) && ms > 0) {
      return Math.min(6000, Math.max(250, ms));
    }
  }
  return null;
}

export function classifyGeminiApiError(err: unknown): {
  status: number;
  message: string;
  retryable: boolean;
  isRateLimit: boolean;
  isUnavailable: boolean;
  isNotFound: boolean;
  retryDelayMs: number | null;
} {
  const anyErr = err as { status?: number; statusCode?: number; code?: string | number; message?: string };
  const rawMessage = String(anyErr?.message || err || 'Gemini API request failed');
  const lower = rawMessage.toLowerCase();
  let status = Number(anyErr?.statusCode || anyErr?.status || 0);

  const isRateLimit =
    status === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('quota exceeded') ||
    lower.includes('too many requests') ||
    /\b429\b/.test(rawMessage);

  const isUnavailable =
    status === 503 ||
    status === 502 ||
    status === 504 ||
    status === 500 ||
    lower.includes('unavailable') ||
    lower.includes('service unavailable') ||
    lower.includes('overloaded') ||
    lower.includes('high demand') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('fetch failed') ||
    lower.includes('socket hang up') ||
    /\b50[0234]\b/.test(rawMessage);

  const isNotFound =
    status === 404 ||
    lower.includes('not_found') ||
    lower.includes('is not found for api version');

  if (!status) {
    if (lower.includes('api_key_invalid') || lower.includes('api key not valid') || /\b400\b/.test(rawMessage)) {
      status = 400;
    } else if (lower.includes('permission_denied') || /\b403\b/.test(rawMessage)) {
      status = 403;
    } else if (isNotFound) {
      status = 404;
    } else if (isRateLimit) {
      status = 429;
    } else if (isUnavailable) {
      status = 503;
    } else {
      status = 502;
    }
  }

  return {
    status,
    message: rawMessage,
    retryable: isRateLimit || isUnavailable,
    isRateLimit,
    isUnavailable,
    isNotFound,
    retryDelayMs: parseRetryDelayMs(rawMessage),
  };
}

export function compactGeminiTurns(
  turns: GeminiChatTurn[],
  maxTotalChars = 32_000,
  recentKeepCount = 4
): GeminiChatTurn[] {
  const cleaned = turns
    .filter((t) => t && (t.role === 'user' || t.role === 'model') && typeof t.text === 'string' && t.text.trim())
    .map((t) => ({ role: t.role, text: t.text.trim() }));

  if (cleaned.length <= 1) return cleaned;

  const recentStart = Math.max(0, cleaned.length - recentKeepCount);
  const compacted = cleaned.map((turn, idx) => {
    const isLast = idx === cleaned.length - 1;
    const isRecent = idx >= recentStart;
    const charCap = isLast ? 16_000 : isRecent ? 6_000 : 900;
    if (turn.text.length <= charCap) return turn;
    return {
      role: turn.role,
      text: `${turn.text.slice(0, charCap)}\n...[compacted ${turn.text.length - charCap} chars to preserve quota]`,
    };
  });

  // Drop oldest non-final turns if total payload still exceeds maxTotalChars
  let totalChars = compacted.reduce((acc, t) => acc + t.text.length, 0);
  while (compacted.length > 2 && totalChars > maxTotalChars) {
    const removed = compacted.shift();
    if (!removed) break;
    totalChars -= removed.text.length;
  }
  return compacted;
}

function compactLoopContents(contents: Content[], maxTotalChars = 48_000): Content[] {
  const totalLen = (items: Content[]) =>
    items.reduce((sum, item) => sum + JSON.stringify(item).length, 0);

  if (totalLen(contents) <= maxTotalChars || contents.length <= 3) {
    return contents;
  }

  const recentCutoff = Math.max(1, contents.length - 3);
  return contents.map((entry, idx) => {
    if (idx === 0 || idx >= recentCutoff || !Array.isArray(entry.parts)) {
      return entry;
    }
    const shrunkParts = entry.parts.map((part) => {
      if (part.functionResponse && part.functionResponse.response) {
        const serialized = JSON.stringify(part.functionResponse.response);
        if (serialized.length > 1000) {
          return {
            functionResponse: {
              ...part.functionResponse,
              response: {
                ok: (part.functionResponse.response as any).ok ?? true,
                compactedSummary: serialized.slice(0, 800),
              },
            },
          };
        }
      }
      if (typeof part.text === 'string' && part.text.length > 1500) {
        return {
          ...part,
          text: `${part.text.slice(0, 1500)}\n...[compacted]`,
        };
      }
      return part;
    });
    return {
      ...entry,
      parts: shrunkParts,
    };
  });
}

function buildModelConfig(
  modelId: string,
  baseConfig: Record<string, any>
): Record<string, any> {
  if (modelId === 'gemini-4-hydrogen') {
    return {
      ...baseConfig,
      thinkingConfig: baseConfig.thinkingConfig || {
        thinkingLevel: ThinkingLevel.LOW,
      },
    };
  }
  return baseConfig;
}

export async function runGeminiCallWithResilience<T>(options: {
  preferredModel: string;
  onFallback?: (fromModel: string, toModel: string, reason: string) => void;
  attemptCall: (modelId: string) => Promise<T>;
}): Promise<{ modelUsed: string; result: T }> {
  const candidates = getModelCandidateOrder(options.preferredModel);
  let lastError: unknown = null;

  for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
    const modelId = candidates[cIdx];
    const hasAlternate = cIdx < candidates.length - 1;
    const maxAttemptsForModel = hasAlternate ? 2 : 3;

    for (let attempt = 0; attempt < maxAttemptsForModel; attempt++) {
      try {
        await paceGeminiRequest();
        const result = await options.attemptCall(modelId);
        markModelHealthy(modelId);
        return { modelUsed: modelId, result };
      } catch (err) {
        lastError = err;
        if ((err as { partialOutputEmitted?: boolean })?.partialOutputEmitted) {
          throw err;
        }
        const info = classifyGeminiApiError(err);

        if (info.isNotFound) {
          markModelCooldown(modelId, '404');
          if (hasAlternate) {
            options.onFallback?.(modelId, candidates[cIdx + 1], 'model unavailable (switching)');
          }
          break;
        }

        if (!info.retryable) {
          throw err;
        }

        const reasonTag: '429' | '503' = info.isRateLimit ? '429' : '503';
        markModelCooldown(modelId, reasonTag, info.retryDelayMs ?? undefined);

        // If another candidate model exists, fail over immediately on quota exhaustion or overload
        if (hasAlternate && attempt >= 0) {
          const reasonLabel = info.isRateLimit
            ? 'rate limit / quota backoff (routing to fallback model)'
            : 'upstream busy (routing to fallback model)';
          options.onFallback?.(modelId, candidates[cIdx + 1], reasonLabel);
          break;
        }

        if (attempt < maxAttemptsForModel - 1) {
          const backoffBase = info.retryDelayMs ?? 450 * Math.pow(2, attempt);
          const jitter = Math.floor(Math.random() * 220);
          await sleepMs(Math.min(4500, backoffBase + jitter));
        }
      }
    }
  }

  throw lastError;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw Object.assign(
      new Error('GEMINI_API_KEY is not configured on the server. Check Settings > Secrets.'),
      { statusCode: 400 }
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function buildSystemInstruction(options: {
  modelId: string;
  codeControlEnabled: boolean;
  customInstruction?: string;
  snapshot?: AdminGeminiContextSnapshot | null;
}): string {
  const modelLabel =
    options.modelId === 'gemini-3.1-flash-lite'
      ? 'Gemini Flash-Lite (gemini-3.1-flash-lite)'
      : 'Gemini 4 Hydrogen (gemini-4-hydrogen)';

  const lines: string[] = [
    `You are ${modelLabel}, a real, helpful, general-purpose AI assistant chatting with an administrator inside the NovaOS Admin Dashboard.`,
    'Respond naturally, thoughtfully, and conversationally to whatever the user asks—whether it is general conversation, writing, math, research, brainstorming, debugging, or software engineering.',
    'Never pretend to be a scripted bot or recite telemetry stats unless the user asks about them.',
    '',
    options.codeControlEnabled
      ? 'Workspace Capabilities (Code Control ENABLED): You also have live workspace tools (`list_workspace_files`, `search_code`, `read_file`, `edit_file`, `write_file`, `delete_file`, `run_check_or_test`, `get_system_overview`). Use these tools ONLY when the user asks you to inspect, edit, test, or check NovaOS code, files, or live server state. For ordinary questions or general topics, answer directly without invoking tools.'
      : 'Workspace Capabilities (Read-Only Inspect): You have read/test tools (`list_workspace_files`, `search_code`, `read_file`, `run_check_or_test`, `get_system_overview`) if the user asks to inspect code or run checks. File editing is currently locked by the administrator. For general topics, answer directly without calling tools.',
    '',
    'When using workspace tools:',
    '- Inspect existing code before editing.',
    '- Follow existing codebase conventions (React + TypeScript + Tailwind on client; Node v22 native TypeScript ESM on server with .ts relative imports and erasable TypeScript syntax).',
    '- After editing code, run `run_check_or_test(check="typecheck")` and relevant tests (`suite` or `test_file`) to verify.',
    '- Report only real tool outputs; never invent file changes or test results.',
  ];

  if (options.snapshot) {
    const mbUsed = (options.snapshot.share.totalBytes / (1024 * 1024)).toFixed(2);
    lines.push(
      '',
      'Optional NovaOS Live Server Context (use only if relevant to the prompt):',
      `- Uptime: ${options.snapshot.uptimeSeconds}s`,
      `- Support Queue: ${options.snapshot.support.open} open, ${options.snapshot.support.answered} answered, ${options.snapshot.support.closed} closed`,
      `- Nova Share: ${options.snapshot.share.fileCount} files (${mbUsed} MB), retention = ${
        options.snapshot.share.retentionHours === 0
          ? 'Permanent'
          : `${options.snapshot.share.retentionHours} hours`
      }`,
      `- Messages: ${options.snapshot.messages.registeredUsers} registered users, ${options.snapshot.messages.onlinePeers} online peers, ${options.snapshot.messages.totalMessages} messages`
    );
  }

  const trimmedCustom = String(options.customInstruction || '').trim().slice(0, 1200);
  if (trimmedCustom) {
    lines.push('', 'Custom Instructions:', trimmedCustom);
  }

  return lines.join('\n');
}

export function extractApiError(err: unknown): { status: number; message: string } {
  const classified = classifyGeminiApiError(err);
  let status = classified.status;

  if (status === 400 && classified.message.includes('API_KEY')) {
    return {
      status: 400,
      message: 'API_KEY_INVALID: Verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (status === 403) {
    return {
      status: 403,
      message: 'PERMISSION_DENIED: Check your Gemini API key in Settings > Secrets.',
    };
  }
  if (status === 429 || classified.isRateLimit) {
    return {
      status: 429,
      message: 'RESOURCE_EXHAUSTED: Gemini API rate limit or quota reached across fallback models. Please retry shortly or switch to a billing-enabled key in Settings > Secrets.',
    };
  }
  // Never emit raw HTTP 503 on AI routes even if upstream is overloaded after retries
  if (status === 503 || classified.isUnavailable) {
    status = 502;
  }
  return { status, message: classified.message };
}

function summarizeToolArgs(name: string, args: Record<string, any>): string {
  switch (name) {
    case 'list_workspace_files':
      return args.directory ? `${args.directory}${args.extension ? ` (${args.extension})` : ''}` : 'workspace root';
    case 'search_code':
      return `"${String(args.query || '').slice(0, 50)}"${args.subdirectory ? ` in ${args.subdirectory}` : ''}`;
    case 'read_file':
      return `${args.filePath || ''}${args.startLine ? `:${args.startLine}-${args.endLine || ''}` : ''}`;
    case 'edit_file':
    case 'write_file':
    case 'delete_file':
      return String(args.filePath || '');
    case 'run_check_or_test':
      return `${args.check || ''}${args.target ? ` (${args.target})` : ''}`;
    case 'get_system_overview':
      return 'live telemetry';
    default:
      return JSON.stringify(args).slice(0, 80);
  }
}

interface ExecutedToolOutcome {
  ok: boolean;
  summary: string;
  details?: string;
  changeId?: string;
  filePath?: string;
  diff?: string;
  responsePayload: Record<string, unknown>;
}

async function executeAgentTool(
  name: string,
  args: Record<string, any>,
  options: {
    codeControlEnabled: boolean;
    getSnapshot: () => Promise<AdminGeminiContextSnapshot>;
    serverPort: number;
  }
): Promise<ExecutedToolOutcome> {
  try {
    if (name === 'list_workspace_files') {
      const dirArg = String(args.directory || '').trim().replace(/^\/+/, '');
      let startAbs = WORKSPACE_ROOT;
      if (dirArg && dirArg !== '.') {
        const resolved = resolveSafeWorkspacePath(dirArg, { allowBinary: true });
        if (!fs.statSync(resolved.absPath).isDirectory()) {
          throw new Error(`Not a directory: ${resolved.relPath}`);
        }
        startAbs = resolved.absPath;
      }
      const ext = String(args.extension || '').trim().toLowerCase();
      const limit = Math.min(300, Math.max(1, Number(args.limit) || 120));
      const files: string[] = [];
      walkWorkspaceFiles(startAbs, dirArg, ext, limit, files);
      return {
        ok: true,
        summary: `Listed ${files.length} file(s)`,
        details: files.slice(0, 40).join('\n'),
        responsePayload: { ok: true, count: files.length, files },
      };
    }

    if (name === 'search_code') {
      const query = String(args.query || '').trim();
      if (!query) throw new Error('Search query cannot be empty.');
      const subDir = String(args.subdirectory || '').trim().replace(/^\/+/, '');
      let startAbs = WORKSPACE_ROOT;
      if (subDir && subDir !== '.') {
        const resolved = resolveSafeWorkspacePath(subDir, { allowBinary: true });
        startAbs = resolved.absPath;
      }
      const maxResults = Math.min(100, Math.max(1, Number(args.maxResults) || 40));
      const files: string[] = [];
      walkWorkspaceFiles(startAbs, subDir, '', 500, files);
      const qLower = query.toLowerCase();
      const matches: Array<{ file: string; line: number; text: string }> = [];

      for (const rel of files) {
        if (matches.length >= maxResults) break;
        const ext = path.extname(rel).toLowerCase();
        if (BINARY_EXTENSIONS.has(ext)) continue;
        const abs = path.resolve(WORKSPACE_ROOT, rel);
        try {
          const stat = fs.statSync(abs);
          if (stat.size > 300 * 1024) continue;
          const content = fs.readFileSync(abs, 'utf8');
          const lines = content.split('\n');
          for (let i = 0; i < lines.length; i++) {
            if (lines[i].toLowerCase().includes(qLower)) {
              matches.push({
                file: rel,
                line: i + 1,
                text: lines[i].trim().slice(0, 180),
              });
              if (matches.length >= maxResults) break;
            }
          }
        } catch {
          // ignore unreadable files
        }
      }

      return {
        ok: true,
        summary: `Found ${matches.length} match(es)`,
        details: matches.map((m) => `${m.file}:${m.line}: ${m.text}`).join('\n'),
        responsePayload: { ok: true, count: matches.length, matches },
      };
    }

    if (name === 'read_file') {
      const resolved = resolveSafeWorkspacePath(String(args.filePath || ''));
      const stat = fs.statSync(resolved.absPath);
      if (!stat.isFile()) throw new Error(`Not a file: ${resolved.relPath}`);
      if (stat.size > MAX_READ_BYTES && !args.startLine && !args.endLine) {
        const raw = fs.readFileSync(resolved.absPath, 'utf8');
        const allLines = raw.split('\n');
        const slice = allLines.slice(0, 350);
        const numbered = slice.map((l, idx) => `${idx + 1}: ${l}`).join('\n');
        return {
          ok: true,
          summary: `Read lines 1-${slice.length} of ${allLines.length} (${resolved.relPath})`,
          filePath: resolved.relPath,
          responsePayload: {
            ok: true,
            filePath: resolved.relPath,
            totalLines: allLines.length,
            startLine: 1,
            endLine: slice.length,
            truncated: true,
            note: 'Large file truncated to first 350 lines. Call read_file with startLine and endLine to inspect further sections.',
            content: numbered,
          },
        };
      }

      const raw = fs.readFileSync(resolved.absPath, 'utf8');
      const allLines = raw.split('\n');
      const start = Math.max(1, Number(args.startLine) || 1);
      const end = Math.min(allLines.length, Number(args.endLine) || Math.min(allLines.length, start + 799));
      const slice = allLines.slice(start - 1, end);
      const numbered = slice.map((l, idx) => `${start + idx}: ${l}`).join('\n');

      return {
        ok: true,
        summary: `Read lines ${start}-${end} of ${allLines.length}`,
        filePath: resolved.relPath,
        responsePayload: {
          ok: true,
          filePath: resolved.relPath,
          totalLines: allLines.length,
          startLine: start,
          endLine: end,
          content: numbered,
        },
      };
    }

    if (name === 'edit_file') {
      if (!options.codeControlEnabled) {
        throw new Error('Code Control mode is locked (Read-Only Inspect mode).');
      }
      const resolved = resolveSafeWorkspacePath(String(args.filePath || ''));
      const oldText = String(args.oldText ?? '');
      const newText = String(args.newText ?? '');
      if (!oldText) throw new Error('oldText cannot be empty.');
      if (Buffer.byteLength(newText, 'utf8') > MAX_WRITE_BYTES) {
        throw new Error('Replacement exceeds maximum 512 KB write limit.');
      }

      const previousContent = fs.readFileSync(resolved.absPath, 'utf8');
      const firstIdx = previousContent.indexOf(oldText);
      if (firstIdx === -1) {
        throw new Error(
          `oldText was not found verbatim in ${resolved.relPath}. Read the file again and provide exact matching lines.`
        );
      }
      const secondIdx = previousContent.indexOf(oldText, firstIdx + oldText.length);
      if (secondIdx !== -1) {
        throw new Error(
          `oldText matched multiple places in ${resolved.relPath}. Include more surrounding context lines so the match is unique.`
        );
      }

      const nextContent =
        previousContent.slice(0, firstIdx) +
        newText +
        previousContent.slice(firstIdx + oldText.length);

      fs.writeFileSync(resolved.absPath, nextContent, 'utf8');
      const record = aiChangeStore.record({
        filePath: resolved.relPath,
        action: 'edit',
        summary: String(args.summary || `Updated ${resolved.relPath}`).slice(0, 180),
        previousContent,
        newContent: nextContent,
      });

      return {
        ok: true,
        summary: `Edited ${resolved.relPath} (+${record.addedLines} / -${record.removedLines})`,
        changeId: record.id,
        filePath: resolved.relPath,
        diff: record.diffPreview,
        responsePayload: {
          ok: true,
          changeId: record.id,
          filePath: resolved.relPath,
          addedLines: record.addedLines,
          removedLines: record.removedLines,
        },
      };
    }

    if (name === 'write_file') {
      if (!options.codeControlEnabled) {
        throw new Error('Code Control mode is locked (Read-Only Inspect mode).');
      }
      const resolved = resolveSafeWorkspacePath(String(args.filePath || ''), {
        allowMissing: true,
      });
      const content = String(args.content ?? '');
      if (Buffer.byteLength(content, 'utf8') > MAX_WRITE_BYTES) {
        throw new Error('File content exceeds maximum 512 KB write limit.');
      }

      const existed = fs.existsSync(resolved.absPath);
      const previousContent = existed ? fs.readFileSync(resolved.absPath, 'utf8') : null;
      fs.mkdirSync(path.dirname(resolved.absPath), { recursive: true });
      fs.writeFileSync(resolved.absPath, content, 'utf8');

      const action: 'create' | 'edit' = existed ? 'edit' : 'create';
      const record = aiChangeStore.record({
        filePath: resolved.relPath,
        action,
        summary: String(
          args.summary || `${existed ? 'Updated' : 'Created'} ${resolved.relPath}`
        ).slice(0, 180),
        previousContent,
        newContent: content,
      });

      return {
        ok: true,
        summary: `${existed ? 'Updated' : 'Created'} ${resolved.relPath} (+${record.addedLines} / -${record.removedLines})`,
        changeId: record.id,
        filePath: resolved.relPath,
        diff: record.diffPreview,
        responsePayload: {
          ok: true,
          changeId: record.id,
          action,
          filePath: resolved.relPath,
          addedLines: record.addedLines,
          removedLines: record.removedLines,
        },
      };
    }

    if (name === 'delete_file') {
      if (!options.codeControlEnabled) {
        throw new Error('Code Control mode is locked (Read-Only Inspect mode).');
      }
      const resolved = resolveSafeWorkspacePath(String(args.filePath || ''));
      const coreProtected = new Set(['server.ts', 'package.json', 'tsconfig.json', 'index.html', 'vite.config.ts']);
      if (coreProtected.has(resolved.relPath)) {
        throw new Error(`Core project file "${resolved.relPath}" cannot be deleted.`);
      }

      const previousContent = fs.readFileSync(resolved.absPath, 'utf8');
      fs.unlinkSync(resolved.absPath);
      const record = aiChangeStore.record({
        filePath: resolved.relPath,
        action: 'delete',
        summary: String(args.summary || `Deleted ${resolved.relPath}`).slice(0, 180),
        previousContent,
        newContent: null,
      });

      return {
        ok: true,
        summary: `Deleted ${resolved.relPath}`,
        changeId: record.id,
        filePath: resolved.relPath,
        diff: record.diffPreview,
        responsePayload: {
          ok: true,
          changeId: record.id,
          filePath: resolved.relPath,
        },
      };
    }

    if (name === 'run_check_or_test') {
      const checkRaw = String(args.check || 'typecheck') as WorkspaceCheckKind;
      const result = await runWorkspaceCheck({
        check: checkRaw,
        target: args.target ? String(args.target) : undefined,
        method: args.method ? String(args.method) : undefined,
        bodyJson: args.bodyJson ? String(args.bodyJson) : undefined,
        asAdmin: args.asAdmin !== undefined ? Boolean(args.asAdmin) : true,
        serverPort: options.serverPort,
      });

      return {
        ok: result.ok,
        summary: `${result.command} -> ${result.ok ? 'PASS' : 'FAIL'} (${result.durationMs}ms)`,
        details: result.output,
        responsePayload: {
          ok: result.ok,
          check: result.check,
          command: result.command,
          exitCode: result.exitCode,
          durationMs: result.durationMs,
          output: result.output,
        },
      };
    }

    if (name === 'get_system_overview') {
      const snapshot = await options.getSnapshot();
      return {
        ok: true,
        summary: `Snapshot: uptime ${snapshot.uptimeSeconds}s, ${snapshot.support.open} open tickets, ${snapshot.share.fileCount} files`,
        responsePayload: { ok: true, snapshot },
      };
    }

    throw new Error(`Unknown tool "${name}"`);
  } catch (err: any) {
    const message = String(err?.message || err || 'Tool execution error');
    return {
      ok: false,
      summary: `Error: ${message}`,
      details: message,
      responsePayload: { ok: false, error: message },
    };
  }
}

export function registerAdminGeminiRoutes(
  app: express.Application,
  getSnapshot: () => Promise<AdminGeminiContextSnapshot>,
  getServerPort?: () => number
): void {
  const resolvePort = () => (getServerPort ? getServerPort() : Number(process.env.PORT || 3000));

  // AI Threads registered first at the top of the Admin Gemini router (never emits 503)
  app.get('/api/admin/gemini/threads', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    return res.json({ threads: geminiThreadStore.listSummaries() });
  });

  app.post('/api/admin/gemini/threads', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    try {
      const thread = geminiThreadStore.saveThread({
        code: req.body?.code ? String(req.body.code) : undefined,
        title: req.body?.title ? String(req.body.title) : undefined,
        model: req.body?.model ? String(req.body.model) : undefined,
        codeControlEnabled: req.body?.codeControlEnabled !== false,
        includeContext: Boolean(req.body?.includeContext),
        messages: req.body?.messages,
      });
      return res.json({
        ok: true,
        thread,
        threads: geminiThreadStore.listSummaries(),
      });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Unable to save Gemini thread.' });
    }
  });

  app.get('/api/admin/gemini/threads/:code', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    const normalized = normalizeThreadSaveCode(req.params.code);
    if (!normalized) {
      return res.status(400).json({ error: 'Save code must be 4 alphanumeric characters (e.g. A7K2).' });
    }
    const thread = geminiThreadStore.getByCode(normalized);
    if (!thread) {
      return res.status(404).json({ error: `No saved Gemini thread found for code "${normalized}".` });
    }
    return res.json({ ok: true, thread });
  });

  app.delete('/api/admin/gemini/threads/:code', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    const deleted = geminiThreadStore.deleteByCode(req.params.code);
    if (!deleted) {
      return res.status(404).json({ error: 'Saved thread code not found.' });
    }
    return res.json({ ok: true, threads: geminiThreadStore.listSummaries() });
  });

  app.get('/api/admin/gemini/status', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    const defaultEntry =
      ADMIN_GEMINI_MODELS.find((m) => m.id === DEFAULT_ADMIN_GEMINI_MODEL) || ADMIN_GEMINI_MODELS[0];
    return res.json({
      model: defaultEntry.id,
      label: defaultEntry.label,
      models: ADMIN_GEMINI_MODELS,
      configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      codeControlAvailable: true,
      changesCount: aiChangeStore.count(),
      threadsCount: geminiThreadStore.count(),
      testFiles: findTestFiles(),
    });
  });

  app.get('/api/admin/gemini/changes', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    return res.json({ changes: aiChangeStore.listPublic() });
  });

  app.post('/api/admin/gemini/revert/:id', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    try {
      const reverted = aiChangeStore.revert(req.params.id);
      return res.json({
        ok: true,
        filePath: reverted.filePath,
        changes: aiChangeStore.listPublic(),
      });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Unable to revert change' });
    }
  });

  app.delete('/api/admin/gemini/changes', (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    aiChangeStore.clear();
    return res.json({ ok: true, changes: [] });
  });

  app.post('/api/admin/gemini/test', async (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    const check = String(req.body?.check || 'typecheck') as WorkspaceCheckKind;
    const result = await runWorkspaceCheck({
      check,
      target: req.body?.target ? String(req.body.target) : undefined,
      method: req.body?.method ? String(req.body.method) : undefined,
      bodyJson: req.body?.bodyJson ? String(req.body.bodyJson) : undefined,
      asAdmin: req.body?.asAdmin !== undefined ? Boolean(req.body.asAdmin) : true,
      serverPort: resolvePort(),
    });
    return res.json(result);
  });

  app.post('/api/admin/gemini/chat', async (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }

    const requestedModel = String(req.body?.model || DEFAULT_ADMIN_GEMINI_MODEL).trim();
    const validModel =
      ADMIN_GEMINI_MODELS.find((m) => m.id === requestedModel)?.id || DEFAULT_ADMIN_GEMINI_MODEL;

    const codeControlEnabled = req.body?.codeControlEnabled !== false;
    const includeContext = Boolean(req.body?.includeContext);
    const customSystemPrompt =
      typeof req.body?.systemPrompt === 'string' ? req.body.systemPrompt : '';

    const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const cleanedTurns: GeminiChatTurn[] = rawMessages
      .filter(
        (m: any): m is GeminiChatTurn =>
          m &&
          (m.role === 'user' || m.role === 'model') &&
          typeof m.text === 'string' &&
          m.text.trim().length > 0
      )
      .map((m: GeminiChatTurn) => ({
        role: m.role,
        text: m.text.trim(),
      }));

    if (cleanedTurns.length === 0) {
      return res.status(400).json({ error: 'Please provide at least one message.' });
    }
    if (cleanedTurns[cleanedTurns.length - 1].role !== 'user') {
      return res.status(400).json({ error: 'Final turn must be a user message.' });
    }

    let ai: GoogleGenAI;
    try {
      ai = getGeminiClient();
    } catch (err) {
      const info = extractApiError(err);
      return res.status(info.status).json({ error: info.message });
    }

    const snapshot = includeContext ? await getSnapshot().catch(() => null) : null;
    const systemInstruction = buildSystemInstruction({
      modelId: validModel,
      codeControlEnabled,
      customInstruction: customSystemPrompt,
      snapshot,
    });

    const compactedTurns = compactGeminiTurns(cleanedTurns);
    const declarations = codeControlEnabled ? [...READ_TOOLS, ...WRITE_TOOLS] : READ_TOOLS;
    const contents: Content[] = compactedTurns.map((turn) => ({
      role: turn.role,
      parts: [{ text: turn.text }],
    }));

    const wantsStream = req.body?.stream !== false;
    if (!wantsStream) {
      try {
        const { modelUsed, result: resp } = await runGeminiCallWithResilience({
          preferredModel: validModel,
          attemptCall: async (modelId) => {
            const instruction = buildSystemInstruction({
              modelId,
              codeControlEnabled,
              customInstruction: customSystemPrompt,
              snapshot,
            });
            return ai.models.generateContent({
              model: modelId,
              contents,
              config: buildModelConfig(modelId, {
                systemInstruction: instruction,
                tools: [{ functionDeclarations: declarations }],
              }),
            });
          },
        });
        return res.json({
          model: modelUsed,
          text: resp.text ?? '',
        });
      } catch (err) {
        const info = extractApiError(err);
        return res.status(info.status).json({ error: info.message });
      }
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    try {
      let toolsUsedCount = 0;
      const filesModified = new Set<string>();
      let finalAnswerEmitted = false;
      let activeModel: string = validModel;

      for (let step = 0; step < MAX_TOOL_STEPS; step++) {
        const boundedContents = compactLoopContents(contents);

        const { modelUsed, result: stepOutcome } = await runGeminiCallWithResilience({
          preferredModel: activeModel,
          onFallback: (fromModel, toModel, reason) => {
            activeModel = toModel;
            writeEvent({
              type: 'status',
              text: `${fromModel} ${reason} → ${toModel}...`,
            });
          },
          attemptCall: async (modelId) => {
            const instruction = buildSystemInstruction({
              modelId,
              codeControlEnabled,
              customInstruction: customSystemPrompt,
              snapshot,
            });
            const stream = await ai.models.generateContentStream({
              model: modelId,
              contents: boundedContents,
              config: buildModelConfig(modelId, {
                systemInstruction: instruction,
                tools: [{ functionDeclarations: declarations }],
              }),
            });

            const collectedParts: NonNullable<Content['parts']> = [];
            const collectedCalls: Array<{ id?: string; name?: string; args?: Record<string, any> }> = [];
            let turnText = '';

            try {
              for await (const chunk of stream) {
                const parts = chunk.candidates?.[0]?.content?.parts || [];
                for (const part of parts) {
                  collectedParts.push(part);
                  if (typeof part.text === 'string' && !part.thought && part.text.length > 0) {
                    turnText += part.text;
                    writeEvent({ type: 'text', text: part.text });
                  }
                  if (part.functionCall) {
                    collectedCalls.push({
                      id: part.functionCall.id,
                      name: part.functionCall.name,
                      args: (part.functionCall.args && typeof part.functionCall.args === 'object'
                        ? part.functionCall.args
                        : {}) as Record<string, any>,
                    });
                  }
                }
              }
            } catch (streamErr) {
              if (turnText.length > 0 && streamErr && typeof streamErr === 'object') {
                Object.assign(streamErr, { partialOutputEmitted: true });
              }
              throw streamErr;
            }

            return { collectedParts, collectedCalls, turnText };
          },
        });

        activeModel = modelUsed;
        const { collectedParts, collectedCalls, turnText } = stepOutcome;

        if (collectedCalls.length === 0) {
          if (turnText.trim().length > 0) {
            finalAnswerEmitted = true;
          }
          break;
        }

        if (collectedParts.length > 0) {
          contents.push({
            role: 'model',
            parts: collectedParts,
          });
        }

        const responseParts: NonNullable<Content['parts']> = [];
        for (let idx = 0; idx < collectedCalls.length; idx++) {
          const call = collectedCalls[idx];
          const toolName = String(call.name || '');
          const toolArgs = call.args || {};
          const callId = call.id || `tc_${step}_${idx}_${Date.now()}`;

          toolsUsedCount++;
          writeEvent({
            type: 'tool_call',
            id: callId,
            name: toolName,
            argsSummary: summarizeToolArgs(toolName, toolArgs),
          });
          writeEvent({
            type: 'status',
            text: `Executing ${toolName}(${summarizeToolArgs(toolName, toolArgs)})...`,
          });

          const outcome = await executeAgentTool(toolName, toolArgs, {
            codeControlEnabled,
            getSnapshot,
            serverPort: resolvePort(),
          });

          if (outcome.changeId && outcome.filePath) {
            filesModified.add(outcome.filePath);
          }

          writeEvent({
            type: 'tool_result',
            id: callId,
            name: toolName,
            ok: outcome.ok,
            summary: outcome.summary,
            details: outcome.details,
            changeId: outcome.changeId,
            filePath: outcome.filePath,
            diff: outcome.diff,
          });

          responseParts.push({
            functionResponse: {
              id: call.id,
              name: toolName,
              response: outcome.responsePayload,
            },
          });
        }

        contents.push({
          role: 'user',
          parts: responseParts,
        });
      }

      if (!finalAnswerEmitted) {
        const boundedWrapContents = compactLoopContents(contents);
        await runGeminiCallWithResilience({
          preferredModel: activeModel,
          onFallback: (fromModel, toModel, reason) => {
            activeModel = toModel;
            writeEvent({
              type: 'status',
              text: `${fromModel} ${reason} → ${toModel}...`,
            });
          },
          attemptCall: async (modelId) => {
            const instruction = buildSystemInstruction({
              modelId,
              codeControlEnabled,
              customInstruction: customSystemPrompt,
              snapshot,
            });
            const wrapStream = await ai.models.generateContentStream({
              model: modelId,
              contents: [
                ...boundedWrapContents,
                {
                  role: 'user',
                  parts: [{ text: 'Summarize your findings and results concisely.' }],
                },
              ],
              config: buildModelConfig(modelId, { systemInstruction: instruction }),
            });
            for await (const chunk of wrapStream) {
              const parts = chunk.candidates?.[0]?.content?.parts || [];
              for (const part of parts) {
                if (typeof part.text === 'string' && !part.thought && part.text.length > 0) {
                  writeEvent({ type: 'text', text: part.text });
                }
              }
            }
            return true;
          },
        });
      }

      writeEvent({
        type: 'done',
        model: activeModel,
        toolsUsedCount,
        filesModified: Array.from(filesModified),
      });
      res.end();
    } catch (err) {
      const info = extractApiError(err);
      writeEvent({ type: 'error', error: info.message, status: info.status });
      res.end();
    }
  });

  app.post('/api/admin/sudo', async (req, res) => {
    if (req.headers['x-novaos-admin'] !== 'true') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }

    const parsedCmd = parseSudoCommandText(String(req.body?.command || ''));
    if (!parsedCmd.directive) {
      return res.status(400).json({ error: 'Provide a $Sudo command to execute (e.g. $Sudo start nuke).' });
    }

    const requestedModel = String(req.body?.model || DEFAULT_ADMIN_GEMINI_MODEL).trim();
    const validModel =
      ADMIN_GEMINI_MODELS.find((m) => m.id === requestedModel)?.id || DEFAULT_ADMIN_GEMINI_MODEL;

    let ai: GoogleGenAI;
    try {
      ai = getGeminiClient();
    } catch (err) {
      const info = extractApiError(err);
      return res.status(info.status).json({ error: info.message });
    }

    const ctx = req.body?.context && typeof req.body.context === 'object' ? req.body.context : {};
    const contextSummary = JSON.stringify({
      isAdmin: Boolean(ctx.isAdmin),
      openWindowsCount: Number(ctx.openWindowsCount || 0),
      openBrowserUrls: Array.isArray(ctx.openBrowserUrls) ? ctx.openBrowserUrls.slice(0, 8) : [],
    });

    try {
      const { modelUsed, result: response } = await runGeminiCallWithResilience({
        preferredModel: validModel,
        attemptCall: async (modelId) =>
          ai.models.generateContent({
            model: modelId,
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: `Compile and execute this NovaOS Administrator $Sudo command.\nCommand: ${parsedCmd.normalizedCommand}\nClient Context: ${contextSummary}`,
                  },
                ],
              },
            ],
            config: buildModelConfig(modelId, {
              systemInstruction: buildSudoSystemInstruction(),
              responseMimeType: 'application/json',
              responseSchema: SUDO_PLAN_SCHEMA,
            }),
          }),
      });

      const rawText = (response.text || '').trim();
      const planJson = JSON.parse(rawText);
      const actions = Array.isArray(planJson?.actions) ? planJson.actions : [];
      const plan = {
        command: parsedCmd.normalizedCommand,
        intentSummary: String(planJson?.intentSummary || parsedCmd.directive).slice(0, 220),
        terminalLog: Array.isArray(planJson?.terminalLog)
          ? planJson.terminalLog.map((l: unknown) => String(l)).slice(0, 12)
          : [`[root@novaos] Compiled ${parsedCmd.normalizedCommand}`],
        actions,
      };

      const serverResults: string[] = [];
      for (const act of actions) {
        if (act && act.type === 'server_action') {
          if (act.operation === 'clear_ai_changes') {
            aiChangeStore.clear();
            serverResults.push('Cleared AI code change audit log.');
          } else if (act.operation === 'purge_expired_files') {
            await getSnapshot().catch(() => null);
            serverResults.push('Refreshed vault & swept expired share files.');
          }
        }
      }

      return res.json({
        ok: true,
        model: modelUsed,
        plan,
        serverResults,
      });
    } catch (err) {
      const info = extractApiError(err);
      return res.status(info.status).json({ error: info.message });
    }
  });
}

export function parseSudoCommandText(rawInput: string): {
  isSudo: boolean;
  normalizedCommand: string;
  directive: string;
} {
  const trimmed = String(rawInput || '').trim();
  const match = trimmed.match(/^(?:\$?sudo)\b[\s:,-]*(.*)$/i);
  if (match) {
    const directive = (match[1] || '').trim();
    return {
      isSudo: true,
      normalizedCommand: directive ? `$Sudo ${directive}` : '$Sudo',
      directive,
    };
  }
  return {
    isSudo: false,
    normalizedCommand: trimmed ? `$Sudo ${trimmed}` : '$Sudo',
    directive: trimmed,
  };
}

function buildSudoSystemInstruction(): string {
  return [
    'You are the NovaOS Root $Sudo Command Compiler & Execution Engine.',
    'Translate natural-language superuser commands into concrete, dramatic, interactive NovaOS execution actions.',
    'Action types supported by NovaOS sudoRuntime:',
    '1. type="nuke": Triggers a full-screen thermonuclear launch countdown, WebAudio siren/impact, mushroom cloud canvas flash, and desktop shockwave (e.g. "$Sudo start nuke", "$Sudo launch mega nuke"). Fields: targetLabel, countdownSeconds (2..10), intensity ("standard"|"mega").',
    '2. type="desktop_fx": Applies interactive DOM/Canvas overlays. Allowed fx: "matrix_rain", "confetti", "earthquake", "glitch", "rainbow_rgb", "gravity_chaos", "bsod", "neon_overdrive", "clear_all". Fields: fx, durationMs (3000..30000), label, accentText.',
    '3. type="browser_inject": Directly modifies open same-origin Nova Surf iframe DOM / scores / localStorage (e.g. Kahoot points, Gimkit cash, Blooket tokens, score multipliers) and displays an injected HUD banner. Fields: targetHint (e.g. "kahoot"), pointsDelta, pointsSet, label, bannerText, openUrlIfNone (e.g. "https://kahoot.it" only if user asked to open it), injectScript (safe JS executed in target frame).',
    '4. type="app_control": Controls NovaOS desktop/windows. Allowed operation: "open_app" (appId: terminal|browser|writer|sheets|slides|code|notes|paint|calc|synth|music|minesweeper|tetris|bitlife|weather|files|fileshare|messages|settings|monitor|store|flights|shop|citations|admindash), "close_all_windows", "set_theme" (theme: dark|light), "open_url" (url), "create_note" (noteTitle, noteBody), "game_boost" (boostTarget: bitlife|minesweeper|tetris|all, boostAmount).',
    '5. type="shop_control": Controls the Shop storefront app and all item restocks. Allowed operation: "open_shop", "restock_all" (optional delta integer).',
    '6. type="custom_script": Custom vanilla JS visualization executed inside a safe overlay stage (receives stage, api, clearAll). Use only for creative visual effects not covered by desktop_fx/nuke/browser_inject. Always call api.create(tag, styles) and api.setInterval/requestAnimationFrame so Kill All / ESC cleans it up.',
    '7. type="server_action": operation "none" | "clear_ai_changes" | "purge_expired_files".',
    'Examples:',
    '- "$Sudo start nuke" -> action { type: "nuke", targetLabel: "SECTOR-01", countdownSeconds: 4, intensity: "mega" }',
    '- "$Sudo restock items" -> action { type: "shop_control", operation: "restock_all", delta: 20 }',
    '- "$Sudo give 10000 Kahoot points" -> action { type: "browser_inject", targetHint: "kahoot", pointsDelta: 10000, label: "Kahoot Points", bannerText: "+10,000 KAHOOT POINTS INJECTED" }',
    '- "$Sudo reset" / "clear" / "stop" -> action { type: "desktop_fx", fx: "clear_all", label: "Reset All FX" }',
    'Return valid JSON strictly matching the responseSchema. Keep terminalLog realistic, root-styled, and concise (2-5 lines).',
  ].join('\n');
}

const SUDO_PLAN_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    intentSummary: { type: Type.STRING },
    terminalLog: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    actions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          type: {
            type: Type.STRING,
            enum: [
              'nuke',
              'desktop_fx',
              'browser_inject',
              'app_control',
              'shop_control',
              'custom_script',
              'server_action',
            ],
          },
          targetLabel: { type: Type.STRING },
          countdownSeconds: { type: Type.NUMBER },
          intensity: { type: Type.STRING, enum: ['standard', 'mega'] },
          fx: {
            type: Type.STRING,
            enum: [
              'matrix_rain',
              'confetti',
              'earthquake',
              'glitch',
              'rainbow_rgb',
              'gravity_chaos',
              'bsod',
              'neon_overdrive',
              'clear_all',
            ],
          },
          durationMs: { type: Type.NUMBER },
          label: { type: Type.STRING },
          accentText: { type: Type.STRING },
          targetHint: { type: Type.STRING },
          pointsDelta: { type: Type.NUMBER },
          pointsSet: { type: Type.NUMBER },
          bannerText: { type: Type.STRING },
          openUrlIfNone: { type: Type.STRING },
          injectScript: { type: Type.STRING },
          operation: { type: Type.STRING },
          delta: { type: Type.NUMBER },
          appId: { type: Type.STRING },
          theme: { type: Type.STRING, enum: ['dark', 'light'] },
          url: { type: Type.STRING },
          noteTitle: { type: Type.STRING },
          noteBody: { type: Type.STRING },
          boostTarget: { type: Type.STRING },
          boostAmount: { type: Type.NUMBER },
          code: { type: Type.STRING },
        },
        required: ['type'],
      },
    },
  },
  required: ['intentSummary', 'terminalLog', 'actions'],
};

