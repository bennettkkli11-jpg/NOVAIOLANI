import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import type http from 'node:http';
import type { Duplex } from 'node:stream';
import type express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { isPrivateOrReservedIp, validatePublicHttpUrl } from './citationMetadataServer.ts';
import {
  DEFAULT_CONTENT_BLOCKER_CONFIG,
  normalizeBlockerConfig,
  evaluateContentBlock,
  stripTrackingQueryParams,
  generateSinkholeResponse,
  findBlockedDomainCategory,
  getAntiFingerprintAndBlockerScript,
  getCosmeticHidingCss,
  extractHostnameSafe,
  type ContentBlockerConfig,
  type BlockedRequestRecord,
} from '../shared/contentBlocker.ts';

export const CHROMIUM_TRACKER_PATTERNS = [
  '*doubleclick.net*',
  '*googlesyndication.com*',
  '*google-analytics.com*',
  '*googletagmanager.com*',
  '*googletagservices.com*',
  '*adservice.google.*',
  '*connect.facebook.net*',
  '*facebook.com/tr*',
  '*hotjar.com*',
  '*mixpanel.com*',
  '*segment.io*',
  '*segment.com*',
  '*scorecardresearch.com*',
  '*quantserve.com*',
  '*criteo.com*',
  '*taboola.com*',
  '*outbrain.com*',
  '*amplitude.com*',
  '*clarity.ms*',
];

const TRACKER_HOST_SUFFIXES = [
  'doubleclick.net',
  'googlesyndication.com',
  'google-analytics.com',
  'googletagmanager.com',
  'googletagservices.com',
  'adservice.google.com',
  'connect.facebook.net',
  'hotjar.com',
  'mixpanel.com',
  'segment.io',
  'segment.com',
  'scorecardresearch.com',
  'quantserve.com',
  'criteo.com',
  'taboola.com',
  'outbrain.com',
  'amplitude.com',
  'clarity.ms',
];

const DEFAULT_WIDTH = 1280;
const DEFAULT_HEIGHT = 800;
const MAX_ACTIVE_TABS = 6;
const IDLE_TIMEOUT_MS = 5 * 60 * 1000;
const SESSION_TTL_MS = 6 * 60 * 60 * 1000;

export function findChromiumExecutable(): string | null {
  const candidates = [
    process.env.CHROME_EXECUTABLE_PATH,
    '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
    '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter((p): p is string => Boolean(p && p.trim()));

  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      // ignore
    }
  }
  return null;
}

export function isTrackerHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.$/, '');
  if (findBlockedDomainCategory(lower) !== null) return true;
  return TRACKER_HOST_SUFFIXES.some(
    (suffix) => lower === suffix || lower.endsWith(`.${suffix}`)
  );
}

export function clampViewportDimension(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export async function normalizeAndValidateChromiumUrl(
  rawUrl: string,
  strictHttps = true
): Promise<string> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed === 'about:blank') {
    return 'about:blank';
  }
  let target = trimmed;
  if (strictHttps && target.toLowerCase().startsWith('http://')) {
    target = `https://${target.slice('http://'.length)}`;
  }
  const validated = await validatePublicHttpUrl(target);
  return validated.href;
}

interface PendingCdpCall {
  resolve: (value: any) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export type ChromiumTrafficRecorder = (event: {
  url: string;
  method?: string;
  kind?: 'page' | 'search' | 'youtube' | 'form' | 'api' | 'asset' | 'websocket';
  statusCode?: number;
  blocked?: boolean;
  title?: string;
  clientId?: string;
  username?: string;
  ipAddress?: string;
}) => void;

interface ChromiumClientTab {
  tabId: string;
  sessionTokenId: string;
  browserContextId: string;
  targetId: string;
  cdpSessionId: string;
  clientWs: WebSocket;
  width: number;
  height: number;
  mobileMode: boolean;
  strictHttps: boolean;
  stripTrackers: boolean;
  blockerConfig: ContentBlockerConfig;
  blockedTrackers: number;
  lastActivityAt: number;
  currentUrl: string;
  currentTitle: string;
  clientId: string;
  username: string;
  ipAddress: string;
  closed: boolean;
}

interface IssuedChromiumSession {
  id: string;
  createdAt: number;
  lastUsedAt: number;
}

export class ChromiumEngineManager {
  private readonly hmacSecret = crypto.randomBytes(32);
  private readonly wss = new WebSocketServer({ noServer: true });
  private readonly issuedSessions = new Map<string, IssuedChromiumSession>();
  private readonly activeTabs = new Map<string, ChromiumClientTab>();
  private readonly tabsByCdpSession = new Map<string, ChromiumClientTab>();
  private readonly dnsAllowCache = new Map<string, { allowed: boolean; checkedAt: number }>();

  private chromeProc: ChildProcessWithoutNullStreams | null = null;
  private cdpWs: WebSocket | null = null;
  private cdpLaunchPromise: Promise<void> | null = null;
  private nextCmdId = 1;
  private pendingCalls = new Map<number, PendingCdpCall>();
  private detectedVersion = 'Chromium 155 (Headless Incognito)';
  private sweepTimer: ReturnType<typeof setInterval> | null = null;
  private trafficRecorder: ChromiumTrafficRecorder | null = null;

  constructor() {
    this.sweepTimer = setInterval(() => {
      this.sweepIdleResources();
    }, 30_000);
    this.sweepTimer.unref?.();
  }

  public setTrafficRecorder(recorder: ChromiumTrafficRecorder): void {
    this.trafficRecorder = recorder;
  }

  private emitTraffic(
    tab: ChromiumClientTab,
    event: {
      url: string;
      method?: string;
      kind?: 'page' | 'search' | 'youtube' | 'form' | 'api' | 'asset' | 'websocket';
      statusCode?: number;
      blocked?: boolean;
      title?: string;
    }
  ): void {
    if (!this.trafficRecorder) return;
    try {
      this.trafficRecorder({
        ...event,
        clientId: tab.clientId,
        username: tab.username,
        ipAddress: tab.ipAddress,
      });
    } catch {
      // Never fail CDP pipeline on audit hook
    }
  }

  isAvailable(): boolean {
    return findChromiumExecutable() !== null;
  }

  getStatus() {
    return {
      available: this.isAvailable(),
      running: Boolean(this.cdpWs && this.cdpWs.readyState === WebSocket.OPEN),
      version: this.detectedVersion,
      activeContexts: this.activeTabs.size,
      maxContexts: MAX_ACTIVE_TABS,
      incognito: true,
    };
  }

  issueSession(): { sessionId: string; token: string; status: ReturnType<ChromiumEngineManager['getStatus']> } {
    this.sweepIdleResources();
    const sessionId = `chr_${crypto.randomBytes(12).toString('base64url')}`;
    const now = Date.now();
    this.issuedSessions.set(sessionId, { id: sessionId, createdAt: now, lastUsedAt: now });
    const sig = crypto
      .createHmac('sha256', this.hmacSecret)
      .update(sessionId)
      .digest('base64url');
    return {
      sessionId,
      token: `${sessionId}.${sig}`,
      status: this.getStatus(),
    };
  }

  verifySessionToken(token: string): string | null {
    if (!token || typeof token !== 'string') return null;
    const dot = token.indexOf('.');
    if (dot <= 0) return null;
    const sessionId = token.slice(0, dot);
    const providedSig = token.slice(dot + 1);
    const issued = this.issuedSessions.get(sessionId);
    if (!issued) return null;
    if (Date.now() - issued.lastUsedAt > SESSION_TTL_MS) {
      this.issuedSessions.delete(sessionId);
      return null;
    }
    const expectedSig = crypto
      .createHmac('sha256', this.hmacSecret)
      .update(sessionId)
      .digest('base64url');
    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    issued.lastUsedAt = Date.now();
    return sessionId;
  }

  private async ensureBrowserConnected(): Promise<void> {
    if (this.cdpWs && this.cdpWs.readyState === WebSocket.OPEN) {
      return;
    }
    if (this.cdpLaunchPromise) {
      return this.cdpLaunchPromise;
    }

    this.cdpLaunchPromise = (async () => {
      const exe = findChromiumExecutable();
      if (!exe) {
        throw new Error('Chromium executable is not installed on this server.');
      }

      this.cleanupBrowserProcess();

      const cdpUrl = await new Promise<string>((resolve, reject) => {
        const proc = spawn(
          exe,
          [
            '--headless',
            '--no-sandbox',
            '--disable-gpu',
            '--disable-dev-shm-usage',
            '--incognito',
            '--disable-background-networking',
            '--disable-default-apps',
            '--disable-extensions',
            '--disable-sync',
            '--disable-translate',
            '--metrics-recording-only',
            '--no-first-run',
            '--mute-audio',
            '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
            `--window-size=${DEFAULT_WIDTH},${DEFAULT_HEIGHT}`,
            '--remote-debugging-port=0',
            'about:blank',
          ],
          { stdio: ['pipe', 'pipe', 'pipe'] }
        );
        this.chromeProc = proc;

        let stderrBuf = '';
        let settled = false;
        const timeout = setTimeout(() => {
          if (settled) return;
          settled = true;
          this.cleanupBrowserProcess();
          reject(new Error('Chromium startup timed out.'));
        }, 15_000);

        const onStderr = (chunk: Buffer) => {
          stderrBuf += chunk.toString('utf8');
          if (stderrBuf.length > 16384) {
            stderrBuf = stderrBuf.slice(-8192);
          }
          const match = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
          if (match && !settled) {
            settled = true;
            clearTimeout(timeout);
            proc.stderr.off('data', onStderr);
            resolve(match[1]);
          }
        };

        proc.stderr.on('data', onStderr);
        proc.once('exit', (code) => {
          if (!settled) {
            settled = true;
            clearTimeout(timeout);
            reject(new Error(`Chromium exited early (code ${code ?? 'null'}).`));
          } else {
            this.cleanupBrowserProcess();
          }
        });
        proc.once('error', (err) => {
          if (!settled) {
            settled = true;
            clearTimeout(timeout);
            reject(err);
          }
        });
      });

      const ws = new WebSocket(cdpUrl, { maxPayload: 32 * 1024 * 1024 });
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('CDP WebSocket connection timed out.')), 8000);
        ws.once('open', () => {
          clearTimeout(timer);
          resolve();
        });
        ws.once('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
      });

      this.cdpWs = ws;
      ws.on('message', (raw) => {
        this.handleCdpMessage(raw.toString('utf8'));
      });
      ws.on('close', () => {
        this.handleBrowserDisconnected();
      });
      ws.on('error', () => {
        this.handleBrowserDisconnected();
      });

      try {
        const ver = await this.sendCdp('Browser.getVersion', {});
        if (ver?.product) {
          this.detectedVersion = String(ver.product);
        }
      } catch {
        // ignore version probe failure
      }
    })().finally(() => {
      this.cdpLaunchPromise = null;
    });

    return this.cdpLaunchPromise;
  }

  private cleanupBrowserProcess(): void {
    for (const [id, call] of this.pendingCalls.entries()) {
      clearTimeout(call.timer);
      call.reject(new Error('Chromium connection closed'));
      this.pendingCalls.delete(id);
    }
    if (this.cdpWs) {
      try {
        this.cdpWs.close();
      } catch {
        // ignore
      }
      this.cdpWs = null;
    }
    if (this.chromeProc) {
      try {
        this.chromeProc.kill('SIGKILL');
      } catch {
        // ignore
      }
      this.chromeProc = null;
    }
  }

  private handleBrowserDisconnected(): void {
    const tabs = Array.from(this.activeTabs.values());
    this.activeTabs.clear();
    this.tabsByCdpSession.clear();
    this.cleanupBrowserProcess();
    for (const tab of tabs) {
      tab.closed = true;
      this.sendClient(tab, { type: 'error', message: 'Chromium engine restarted cleanly.' });
      try {
        tab.clientWs.close(1011, 'Chromium disconnected');
      } catch {
        // ignore
      }
    }
  }

  private sendCdp(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<any> {
    return new Promise((resolve, reject) => {
      const ws = this.cdpWs;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        return reject(new Error('Chromium CDP socket not connected'));
      }
      const id = this.nextCmdId++;
      const payload: Record<string, unknown> = { id, method, params };
      if (sessionId) payload.sessionId = sessionId;

      const timer = setTimeout(() => {
        this.pendingCalls.delete(id);
        reject(new Error(`CDP timeout on ${method}`));
      }, 15_000);

      this.pendingCalls.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify(payload), (err) => {
        if (err) {
          clearTimeout(timer);
          this.pendingCalls.delete(id);
          reject(err);
        }
      });
    });
  }

  private handleCdpMessage(rawJson: string): void {
    let msg: any;
    try {
      msg = JSON.parse(rawJson);
    } catch {
      return;
    }

    if (typeof msg.id === 'number') {
      const pending = this.pendingCalls.get(msg.id);
      if (pending) {
        this.pendingCalls.delete(msg.id);
        clearTimeout(pending.timer);
        if (msg.error) {
          pending.reject(new Error(msg.error.message || 'CDP command error'));
        } else {
          pending.resolve(msg.result);
        }
      }
      return;
    }

    if (!msg.method || !msg.sessionId) return;
    const tab = this.tabsByCdpSession.get(msg.sessionId);
    if (!tab || tab.closed) return;

    void this.handleTabCdpEvent(tab, msg.method, msg.params || {});
  }

  private async isUrlSafeForFetch(rawUrl: string): Promise<{ safe: boolean; reason?: string; upgradeToHttps?: string }> {
    if (
      rawUrl.startsWith('data:') ||
      rawUrl.startsWith('blob:') ||
      rawUrl === 'about:blank'
    ) {
      return { safe: true };
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return { safe: false, reason: 'Invalid URL' };
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { safe: false, reason: `Blocked protocol ${parsed.protocol}` };
    }

    const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal'
    ) {
      return { safe: false, reason: 'Blocked internal host' };
    }

    const bareHost = host.replace(/^\[|\]$/g, '');
    if (net.isIP(bareHost)) {
      if (isPrivateOrReservedIp(bareHost)) {
        return { safe: false, reason: 'Blocked private IP' };
      }
      return { safe: true };
    }

    const cached = this.dnsAllowCache.get(bareHost);
    const now = Date.now();
    if (cached && now - cached.checkedAt < 120_000) {
      if (!cached.allowed) return { safe: false, reason: 'Resolved to private network' };
    } else {
      try {
        const resolved = await dns.lookup(bareHost, { all: true });
        const allowed =
          resolved.length > 0 && resolved.every((entry) => !isPrivateOrReservedIp(entry.address));
        this.dnsAllowCache.set(bareHost, { allowed, checkedAt: now });
        if (this.dnsAllowCache.size > 600) {
          const firstKey = this.dnsAllowCache.keys().next().value;
          if (firstKey) this.dnsAllowCache.delete(firstKey);
        }
        if (!allowed) {
          return { safe: false, reason: 'Resolved to restricted address' };
        }
      } catch {
        return { safe: false, reason: 'DNS resolution failed' };
      }
    }

    return { safe: true };
  }

  private async handleTabCdpEvent(tab: ChromiumClientTab, method: string, params: any): Promise<void> {
    if (method === 'Fetch.requestPaused') {
      const requestId = params.requestId;
      const reqUrl = String(params.request?.url || '');
      const resourceType = String(params.resourceType || '');
      let blocked = false;
      let sinkholePayload:
        | { status: number; contentType: string; bodyBase64: string; rule: string }
        | null = null;
      let nextUrl: string | undefined;

      try {
        const safety = await this.isUrlSafeForFetch(reqUrl);
        if (!safety.safe) {
          blocked = true;
        } else if (reqUrl.startsWith('http:') || reqUrl.startsWith('https:')) {
          let workingUrl = reqUrl;
          if (tab.blockerConfig.mode !== 'off') {
            const stripped = stripTrackingQueryParams(workingUrl, true);
            if (stripped.strippedParams.length > 0) {
              workingUrl = stripped.cleanUrl;
              nextUrl = stripped.cleanUrl;
            }
          }

          const parsed = new URL(workingUrl);
          const decision = evaluateContentBlock(workingUrl, tab.currentUrl, resourceType, tab.blockerConfig);
          if (decision.blocked && decision.category && decision.rule) {
            blocked = true;
            tab.blockedTrackers += 1;
            const item: BlockedRequestRecord = {
              url: reqUrl.slice(0, 260),
              hostname: extractHostnameSafe(reqUrl),
              category: decision.category,
              rule: decision.rule,
              action: decision.action || 'sinkhole',
              resourceType,
              time: new Date().toLocaleTimeString(),
            };
            if (tab.blockerConfig.mode === 'hellhole' && resourceType !== 'Document') {
              const sink = generateSinkholeResponse(resourceType, reqUrl, decision.rule, decision.category);
              sinkholePayload = {
                status: sink.status,
                contentType: sink.contentType,
                bodyBase64: sink.bodyBase64,
                rule: decision.rule,
              };
            }
            this.sendClient(tab, {
              type: 'tracker_blocked',
              count: tab.blockedTrackers,
              url: reqUrl,
              item,
            });
            this.sendClient(tab, {
              type: 'network',
              method: params.request?.method || 'GET',
              url: reqUrl,
              status: sinkholePayload ? sinkholePayload.status : 0,
              resourceType,
              blocked: true,
              category: decision.category,
              rule: decision.rule,
            });
            this.emitTraffic(tab, {
              url: reqUrl,
              method: params.request?.method || 'GET',
              kind: resourceType === 'Document' ? 'page' : 'asset',
              statusCode: sinkholePayload ? sinkholePayload.status : 403,
              blocked: true,
              title: decision.rule ? `Blocked (${decision.rule})` : tab.currentTitle,
            });
          } else if (tab.strictHttps && parsed.protocol === 'http:' && resourceType === 'Document') {
            parsed.protocol = 'https:';
            nextUrl = parsed.href;
          }
        }
      } catch {
        blocked = true;
      }

      if (tab.closed) return;
      try {
        if (blocked && sinkholePayload) {
          try {
            await this.sendCdp(
              'Fetch.fulfillRequest',
              {
                requestId,
                responseCode: sinkholePayload.status,
                responseHeaders: [
                  { name: 'Content-Type', value: sinkholePayload.contentType },
                  { name: 'X-Nova-Blocked', value: '1' },
                  { name: 'X-Nova-Block-Rule', value: sinkholePayload.rule },
                ],
                body: sinkholePayload.bodyBase64,
              },
              tab.cdpSessionId
            );
            return;
          } catch {
            // Fall back to hard failRequest if Chromium rejects fulfill on this request type
          }
        }
        if (blocked) {
          await this.sendCdp(
            'Fetch.failRequest',
            { requestId, errorReason: 'BlockedByClient' },
            tab.cdpSessionId
          );
        } else {
          await this.sendCdp(
            'Fetch.continueRequest',
            nextUrl ? { requestId, url: nextUrl } : { requestId },
            tab.cdpSessionId
          );
        }
      } catch {
        // request may have timed out/canceled already
      }
      return;
    }

    if (method === 'Page.screencastFrame') {
      const ackId = params.sessionId;
      try {
        await this.sendCdp(
          'Page.screencastFrameAck',
          { sessionId: ackId },
          tab.cdpSessionId
        );
      } catch {
        // ignore ack failure on closing
      }
      this.sendClient(tab, {
        type: 'frame',
        data: params.data,
        width: params.metadata?.deviceWidth || tab.width,
        height: params.metadata?.deviceHeight || tab.height,
      });
      return;
    }

    if (method === 'Page.frameNavigated') {
      if (!params.frame?.parentId && params.frame?.url) {
        const nextUrl = String(params.frame.url);
        if (nextUrl !== 'about:blank') {
          tab.currentUrl = nextUrl;
          this.emitTraffic(tab, {
            url: nextUrl,
            method: 'GET',
            kind: 'page',
            statusCode: 200,
            blocked: false,
            title: tab.currentTitle,
          });
        }
        this.sendClient(tab, {
          type: 'meta',
          url: tab.currentUrl,
          title: tab.currentTitle,
        });
      }
      return;
    }

    if (method === 'Page.navigatedWithinDocument') {
      if (params.url) {
        tab.currentUrl = String(params.url);
        this.emitTraffic(tab, {
          url: tab.currentUrl,
          method: 'GET',
          kind: 'page',
          statusCode: 200,
          blocked: false,
          title: tab.currentTitle,
        });
        this.sendClient(tab, {
          type: 'meta',
          url: tab.currentUrl,
          title: tab.currentTitle,
        });
      }
      return;
    }

    if (method === 'Page.loadEventFired') {
      this.sendClient(tab, { type: 'loading', loading: false });
      try {
        const res = await this.sendCdp(
          'Runtime.evaluate',
          { expression: 'document.title', returnByValue: true },
          tab.cdpSessionId
        );
        const title = String(res?.result?.value || '').trim();
        if (title) {
          tab.currentTitle = title;
          this.emitTraffic(tab, {
            url: tab.currentUrl,
            method: 'GET',
            kind: 'page',
            statusCode: 200,
            blocked: false,
            title,
          });
          this.sendClient(tab, {
            type: 'meta',
            url: tab.currentUrl,
            title: tab.currentTitle,
          });
        }
      } catch {
        // ignore
      }
      return;
    }

    if (method === 'Page.frameStartedLoading') {
      this.sendClient(tab, { type: 'loading', loading: true });
      return;
    }

    if (method === 'Runtime.consoleAPICalled') {
      const level = String(params.type || 'log');
      const parts = Array.isArray(params.args)
        ? params.args.slice(0, 6).map((a: any) => {
            if (a?.value !== undefined) return String(a.value);
            if (a?.description) return String(a.description);
            return `[${a?.type || 'object'}]`;
          })
        : [];
      const text = parts.join(' ').slice(0, 400);
      if (text) {
        this.sendClient(tab, { type: 'console', level, text });
      }
      return;
    }

    if (method === 'Network.responseReceived') {
      const resp = params.response || {};
      const rUrl = String(resp.url || '');
      const rStatus = Number(resp.status || 0);
      const rType = String(params.type || '');
      this.sendClient(tab, {
        type: 'network',
        method: 'GET',
        url: rUrl.slice(0, 260),
        status: rStatus,
        mimeType: String(resp.mimeType || ''),
        resourceType: rType,
        blocked: false,
      });
      if (rUrl && !rUrl.startsWith('data:') && !rUrl.startsWith('blob:')) {
        const kind =
          rType === 'Document'
            ? 'page'
            : rType === 'XHR' || rType === 'Fetch'
              ? 'api'
              : 'asset';
        this.emitTraffic(tab, {
          url: rUrl,
          method: 'GET',
          kind,
          statusCode: rStatus,
          blocked: false,
          title: kind === 'page' ? tab.currentTitle : undefined,
        });
      }
    }
  }

  private sendClient(tab: ChromiumClientTab, msg: Record<string, unknown>): void {
    if (tab.closed || tab.clientWs.readyState !== WebSocket.OPEN) return;
    try {
      tab.clientWs.send(JSON.stringify(msg));
    } catch {
      // ignore send errors
    }
  }

  private async openTabSession(
    clientWs: WebSocket,
    sessionTokenId: string,
    opts: {
      tabId: string;
      url?: string;
      width?: number;
      height?: number;
      mobileMode?: boolean;
      strictHttps?: boolean;
      stripTrackers?: boolean;
      blockerConfig?: ContentBlockerConfig;
      clientId?: string;
      username?: string;
      ipAddress?: string;
    }
  ): Promise<ChromiumClientTab> {
    if (this.activeTabs.size >= MAX_ACTIVE_TABS) {
      let oldest: ChromiumClientTab | null = null;
      for (const t of this.activeTabs.values()) {
        if (!oldest || t.lastActivityAt < oldest.lastActivityAt) {
          oldest = t;
        }
      }
      if (oldest) {
        await this.closeTabSession(oldest);
      }
    }

    await this.ensureBrowserConnected();

    const width = clampViewportDimension(opts.width, 320, 1920, DEFAULT_WIDTH);
    const height = clampViewportDimension(opts.height, 240, 1200, DEFAULT_HEIGHT);
    const mobileMode = Boolean(opts.mobileMode);
    const strictHttps = opts.strictHttps !== false;
    const stripTrackers = opts.stripTrackers !== false;
    const blockerConfig = opts.blockerConfig || normalizeBlockerConfig(undefined, stripTrackers);

    const { browserContextId } = await this.sendCdp('Target.createBrowserContext', {
      disposeOnDetach: true,
    });
    const { targetId } = await this.sendCdp('Target.createTarget', {
      url: 'about:blank',
      browserContextId,
      width,
      height,
    });
    const { sessionId: cdpSessionId } = await this.sendCdp('Target.attachToTarget', {
      targetId,
      flatten: true,
    });

    const tabKey = `${sessionTokenId}:${opts.tabId}:${crypto.randomBytes(4).toString('hex')}`;
    const tab: ChromiumClientTab = {
      tabId: tabKey,
      sessionTokenId,
      browserContextId,
      targetId,
      cdpSessionId,
      clientWs,
      width,
      height,
      mobileMode,
      strictHttps,
      stripTrackers: blockerConfig.mode !== 'off',
      blockerConfig,
      blockedTrackers: 0,
      lastActivityAt: Date.now(),
      currentUrl: opts.url || 'about:blank',
      currentTitle: 'Chromium Private Tab',
      clientId: opts.clientId || 'anonymous',
      username: opts.username || 'Guest',
      ipAddress: opts.ipAddress || 'unknown',
      closed: false,
    };

    this.activeTabs.set(tabKey, tab);
    this.tabsByCdpSession.set(cdpSessionId, tab);

    await Promise.all([
      this.sendCdp('Page.enable', {}, cdpSessionId),
      this.sendCdp('DOM.enable', {}, cdpSessionId),
      this.sendCdp('Runtime.enable', {}, cdpSessionId),
      this.sendCdp('Network.enable', {}, cdpSessionId),
      this.sendCdp(
        'Fetch.enable',
        { patterns: [{ urlPattern: '*', requestStage: 'Request' }] },
        cdpSessionId
      ),
    ]);

    await this.applyPrivacyHardening(tab);

    await this.sendCdp(
      'Emulation.setDeviceMetricsOverride',
      {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: mobileMode,
      },
      cdpSessionId
    );

    await this.sendCdp(
      'Page.startScreencast',
      {
        format: 'jpeg',
        quality: 80,
        maxWidth: width,
        maxHeight: height,
        everyNthFrame: 1,
      },
      cdpSessionId
    );

    this.sendClient(tab, {
      type: 'ready',
      version: this.detectedVersion,
      incognito: true,
      width,
      height,
    });

    if (opts.url && opts.url !== 'about:blank') {
      await this.navigateTab(tab, opts.url);
    }

    return tab;
  }

  private async applyPrivacyHardening(tab: ChromiumClientTab): Promise<void> {
    if (tab.closed) return;
    await this.sendCdp(
      'Network.setExtraHTTPHeaders',
      {
        headers: {
          DNT: '1',
          'Sec-GPC': '1',
        },
      },
      tab.cdpSessionId
    );

    const shieldScript = getAntiFingerprintAndBlockerScript(tab.blockerConfig, tab.currentUrl);
    await this.sendCdp(
      'Page.addScriptToEvaluateOnNewDocument',
      {
        source: `
          (() => {
            try {
              Object.defineProperty(navigator, 'webdriver', { get: () => false, configurable: true });
              Object.defineProperty(navigator, 'globalPrivacyControl', { get: () => true, configurable: true });
              Object.defineProperty(navigator, 'doNotTrack', { get: () => '1', configurable: true });
              if (${tab.blockerConfig.mode !== 'off' ? 'true' : 'false'}) {
                const blocked = function() { throw new DOMException('Blocked by Nova Private Shield', 'SecurityError'); };
                window.RTCPeerConnection = blocked;
                window.webkitRTCPeerConnection = blocked;
                if (navigator.sendBeacon) navigator.sendBeacon = () => false;
              }
            } catch {}
          })();
          ${shieldScript}
        `,
      },
      tab.cdpSessionId
    );
  }

  private async navigateTab(tab: ChromiumClientTab, rawUrl: string): Promise<void> {
    if (tab.closed) return;
    tab.lastActivityAt = Date.now();
    this.sendClient(tab, { type: 'loading', loading: true });

    try {
      const safeUrl = await normalizeAndValidateChromiumUrl(rawUrl, tab.strictHttps);
      tab.currentUrl = safeUrl;
      this.emitTraffic(tab, {
        url: safeUrl,
        method: 'GET',
        kind: 'page',
        statusCode: 200,
        blocked: false,
        title: tab.currentTitle,
      });
      await this.sendCdp('Page.navigate', { url: safeUrl }, tab.cdpSessionId);
      this.sendClient(tab, { type: 'meta', url: safeUrl, title: tab.currentTitle });
    } catch (err: any) {
      this.emitTraffic(tab, {
        url: rawUrl,
        method: 'GET',
        kind: 'page',
        statusCode: 403,
        blocked: true,
        title: err?.message || 'Blocked destination URL',
      });
      this.sendClient(tab, { type: 'loading', loading: false });
      this.sendClient(tab, {
        type: 'error',
        message: err?.message || 'Blocked or invalid destination URL',
      });
    }
  }

  async closeTabSession(tab: ChromiumClientTab): Promise<void> {
    if (tab.closed) return;
    tab.closed = true;
    this.activeTabs.delete(tab.tabId);
    this.tabsByCdpSession.delete(tab.cdpSessionId);

    try {
      await this.sendCdp('Page.stopScreencast', {}, tab.cdpSessionId);
    } catch {
      // ignore
    }
    try {
      await this.sendCdp('Target.disposeBrowserContext', {
        browserContextId: tab.browserContextId,
      });
    } catch {
      // ignore
    }
    try {
      if (tab.clientWs.readyState === WebSocket.OPEN || tab.clientWs.readyState === WebSocket.CONNECTING) {
        tab.clientWs.close(1000, 'Session disposed');
      }
    } catch {
      // ignore
    }
  }

  async purgeAllSessions(): Promise<number> {
    const count = this.activeTabs.size;
    const tabs = Array.from(this.activeTabs.values());
    await Promise.all(tabs.map((t) => this.closeTabSession(t)));
    this.issuedSessions.clear();
    return count;
  }

  private sweepIdleResources(): void {
    const now = Date.now();
    for (const [sid, s] of this.issuedSessions.entries()) {
      if (now - s.lastUsedAt > SESSION_TTL_MS) {
        this.issuedSessions.delete(sid);
      }
    }
    for (const tab of Array.from(this.activeTabs.values())) {
      if (now - tab.lastActivityAt > IDLE_TIMEOUT_MS) {
        void this.closeTabSession(tab);
      }
    }
  }

  handleUpgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer): void {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const token = reqUrl.searchParams.get('token') || '';
    const sessionTokenId = this.verifySessionToken(token);
    if (!sessionTokenId) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    const tabId = (reqUrl.searchParams.get('tabId') || 'tab').slice(0, 48);
    const initialUrl = reqUrl.searchParams.get('url') || undefined;
    const width = clampViewportDimension(reqUrl.searchParams.get('width'), 320, 1920, DEFAULT_WIDTH);
    const height = clampViewportDimension(reqUrl.searchParams.get('height'), 240, 1200, DEFAULT_HEIGHT);
    const mobileMode = reqUrl.searchParams.get('mobile') === '1';
    const strictHttps = reqUrl.searchParams.get('strictHttps') !== '0';
    const stripTrackers = reqUrl.searchParams.get('stripTrackers') !== '0';
    const clientId = (reqUrl.searchParams.get('clientId') || '').slice(0, 128) || 'anonymous';
    const username = (reqUrl.searchParams.get('username') || '').slice(0, 64) || 'Guest';
    const xff = req.headers['x-forwarded-for'];
    const ipAddress =
      (typeof xff === 'string' && xff.split(',')[0].trim()) ||
      String(req.socket?.remoteAddress || 'unknown').replace(/^::ffff:/, '');
    let blockerConfig = { ...DEFAULT_CONTENT_BLOCKER_CONFIG };
    const rawBlocker = reqUrl.searchParams.get('blocker');
    if (rawBlocker) {
      try {
        blockerConfig = normalizeBlockerConfig(JSON.parse(rawBlocker), stripTrackers);
      } catch {
        blockerConfig = normalizeBlockerConfig(undefined, stripTrackers);
      }
    } else if (!stripTrackers) {
      blockerConfig = { ...DEFAULT_CONTENT_BLOCKER_CONFIG, mode: 'off' };
    }

    this.wss.handleUpgrade(req, socket, head, (clientWs) => {
      let tabRef: ChromiumClientTab | null = null;
      const pendingMsgs: any[] = [];

      const processClientMsg = async (msg: any) => {
        if (!tabRef || tabRef.closed) return;
        tabRef.lastActivityAt = Date.now();

        switch (msg?.type) {
          case 'navigate':
            await this.navigateTab(tabRef, String(msg.url || ''));
            break;
          case 'back': {
            try {
              const hist = await this.sendCdp('Page.getNavigationHistory', {}, tabRef.cdpSessionId);
              if (hist && hist.currentIndex > 0 && Array.isArray(hist.entries)) {
                const entry = hist.entries[hist.currentIndex - 1];
                if (entry?.id !== undefined) {
                  await this.sendCdp(
                    'Page.navigateToHistoryEntry',
                    { entryId: entry.id },
                    tabRef.cdpSessionId
                  );
                }
              }
            } catch {
              // ignore
            }
            break;
          }
          case 'forward': {
            try {
              const hist = await this.sendCdp('Page.getNavigationHistory', {}, tabRef.cdpSessionId);
              if (
                hist &&
                Array.isArray(hist.entries) &&
                hist.currentIndex < hist.entries.length - 1
              ) {
                const entry = hist.entries[hist.currentIndex + 1];
                if (entry?.id !== undefined) {
                  await this.sendCdp(
                    'Page.navigateToHistoryEntry',
                    { entryId: entry.id },
                    tabRef.cdpSessionId
                  );
                }
              }
            } catch {
              // ignore
            }
            break;
          }
          case 'reload':
            try {
              await this.sendCdp('Page.reload', { ignoreCache: true }, tabRef.cdpSessionId);
            } catch {
              // ignore
            }
            break;
          case 'resize': {
            const nextW = clampViewportDimension(msg.width, 320, 1920, tabRef.width);
            const nextH = clampViewportDimension(msg.height, 240, 1200, tabRef.height);
            const nextMobile = typeof msg.mobile === 'boolean' ? msg.mobile : tabRef.mobileMode;
            if (nextW !== tabRef.width || nextH !== tabRef.height || nextMobile !== tabRef.mobileMode) {
              tabRef.width = nextW;
              tabRef.height = nextH;
              tabRef.mobileMode = nextMobile;
              try {
                await this.sendCdp(
                  'Emulation.setDeviceMetricsOverride',
                  {
                    width: nextW,
                    height: nextH,
                    deviceScaleFactor: 1,
                    mobile: nextMobile,
                  },
                  tabRef.cdpSessionId
                );
                await this.sendCdp('Page.stopScreencast', {}, tabRef.cdpSessionId);
                await this.sendCdp(
                  'Page.startScreencast',
                  {
                    format: 'jpeg',
                    quality: 80,
                    maxWidth: nextW,
                    maxHeight: nextH,
                    everyNthFrame: 1,
                  },
                  tabRef.cdpSessionId
                );
              } catch {
                // ignore
              }
            }
            break;
          }
          case 'mouse': {
            const x = clampViewportDimension(msg.x, 0, tabRef.width, 0);
            const y = clampViewportDimension(msg.y, 0, tabRef.height, 0);
            const action = msg.action;
            const button =
              msg.button === 'right' || msg.button === 'middle' ? msg.button : 'left';
            const cdpType =
              action === 'down'
                ? 'mousePressed'
                : action === 'up'
                  ? 'mouseReleased'
                  : action === 'wheel'
                    ? 'mouseWheel'
                    : 'mouseMoved';
            try {
              await this.sendCdp(
                'Input.dispatchMouseEvent',
                {
                  type: cdpType,
                  x,
                  y,
                  button: cdpType === 'mouseMoved' || cdpType === 'mouseWheel' ? 'none' : button,
                  clickCount: Number(msg.clickCount) || (cdpType === 'mousePressed' || cdpType === 'mouseReleased' ? 1 : 0),
                  deltaX: cdpType === 'mouseWheel' ? Number(msg.deltaX) || 0 : undefined,
                  deltaY: cdpType === 'mouseWheel' ? Number(msg.deltaY) || 0 : undefined,
                },
                tabRef.cdpSessionId
              );
            } catch {
              // ignore
            }
            break;
          }
          case 'key': {
            const action = msg.action;
            const cdpType =
              action === 'up' ? 'keyUp' : action === 'char' ? 'char' : 'keyDown';
            try {
              await this.sendCdp(
                'Input.dispatchKeyEvent',
                {
                  type: cdpType,
                  key: typeof msg.key === 'string' ? msg.key.slice(0, 32) : undefined,
                  code: typeof msg.code === 'string' ? msg.code.slice(0, 32) : undefined,
                  text: typeof msg.text === 'string' ? msg.text.slice(0, 8) : undefined,
                  unmodifiedText: typeof msg.text === 'string' ? msg.text.slice(0, 8) : undefined,
                  windowsVirtualKeyCode: Number.isFinite(Number(msg.keyCode))
                    ? Number(msg.keyCode)
                    : undefined,
                  modifiers: Number.isFinite(Number(msg.modifiers)) ? Number(msg.modifiers) : 0,
                },
                tabRef.cdpSessionId
              );
            } catch {
              // ignore
            }
            break;
          }
          case 'paste': {
            const text = typeof msg.text === 'string' ? msg.text.slice(0, 8000) : '';
            if (text) {
              try {
                await this.sendCdp('Input.insertText', { text }, tabRef.cdpSessionId);
              } catch {
                // ignore
              }
            }
            break;
          }
          case 'screenshot': {
            try {
              const snap = await this.sendCdp(
                'Page.captureScreenshot',
                { format: 'png' },
                tabRef.cdpSessionId
              );
              if (snap?.data) {
                this.sendClient(tabRef, {
                  type: 'screenshot',
                  data: snap.data,
                  title: tabRef.currentTitle,
                  url: tabRef.currentUrl,
                });
              }
            } catch {
              // ignore
            }
            break;
          }
          case 'settings': {
            if (typeof msg.strictHttps === 'boolean') tabRef.strictHttps = msg.strictHttps;
            if (typeof msg.stripTrackers === 'boolean') tabRef.stripTrackers = msg.stripTrackers;
            if (msg.blockerConfig && typeof msg.blockerConfig === 'object') {
              tabRef.blockerConfig = normalizeBlockerConfig(
                msg.blockerConfig as Partial<ContentBlockerConfig>,
                tabRef.stripTrackers
              );
              tabRef.stripTrackers = tabRef.blockerConfig.mode !== 'off';
            } else if (typeof msg.stripTrackers === 'boolean') {
              tabRef.blockerConfig = {
                ...tabRef.blockerConfig,
                mode: msg.stripTrackers
                  ? tabRef.blockerConfig.mode === 'off'
                    ? 'hellhole'
                    : tabRef.blockerConfig.mode
                  : 'off',
              };
            }
            // Live-update cosmetic CSS style inside active page
            try {
              const css = getCosmeticHidingCss(tabRef.blockerConfig);
              await this.sendCdp(
                'Runtime.evaluate',
                {
                  expression: `(() => {
                    var el = document.getElementById('__nova_cosmetic_css');
                    if (!el && document.head) {
                      el = document.createElement('style');
                      el.id = '__nova_cosmetic_css';
                      document.head.appendChild(el);
                    }
                    if (el) el.textContent = ${JSON.stringify(css)};
                  })()`,
                },
                tabRef.cdpSessionId
              );
              await this.applyPrivacyHardening(tabRef);
            } catch {
              // ignore live inject errors
            }
            break;
          }
          case 'purge': {
            await this.closeTabSession(tabRef);
            break;
          }
        }
      };

      clientWs.on('message', (raw) => {
        let msg: any;
        try {
          msg = JSON.parse(raw.toString('utf8'));
        } catch {
          return;
        }
        if (!tabRef) {
          pendingMsgs.push(msg);
          return;
        }
        void processClientMsg(msg);
      });

      clientWs.on('close', () => {
        if (tabRef) {
          void this.closeTabSession(tabRef);
        }
      });

      clientWs.on('error', () => {
        if (tabRef) {
          void this.closeTabSession(tabRef);
        }
      });

      this.openTabSession(clientWs, sessionTokenId, {
        tabId,
        url: initialUrl,
        width,
        height,
        mobileMode,
        strictHttps,
        stripTrackers,
        blockerConfig,
        clientId,
        username,
        ipAddress,
      })
        .then(async (tab) => {
          tabRef = tab;
          for (const queued of pendingMsgs) {
            await processClientMsg(queued);
          }
          pendingMsgs.length = 0;
        })
        .catch((err) => {
          try {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({
                  type: 'error',
                  message: err?.message || 'Unable to start Chromium Private context',
                })
              );
              clientWs.close(1011, 'Chromium launch error');
            }
          } catch {
            // ignore
          }
        });
    });
  }
}

export const chromiumEngine = new ChromiumEngineManager();

export function registerChromiumRoutes(app: express.Application): void {
  app.get('/api/chromium/status', (_req, res) => {
    return res.json(chromiumEngine.getStatus());
  });

  app.post('/api/chromium/session', (req, res) => {
    const xrw = String(req.headers['x-requested-with'] || '');
    if (xrw !== 'NovaOS-Chromium') {
      return res.status(403).json({ error: 'Missing required browser handshake header.' });
    }
    const issued = chromiumEngine.issueSession();
    return res.json(issued);
  });

  app.post('/api/chromium/purge', async (req, res) => {
    const xrw = String(req.headers['x-requested-with'] || '');
    if (xrw !== 'NovaOS-Chromium') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const disposed = await chromiumEngine.purgeAllSessions();
    return res.json({ ok: true, disposed });
  });
}
