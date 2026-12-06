import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import type { Express, NextFunction, Request, Response } from 'express';

export interface FirestoreProxyTargetConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

const HOP_BY_HOP_REQUEST_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'accept-encoding',
  'host',
  'cookie',
]);

const HOP_BY_HOP_RESPONSE_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'alt-svc',
]);

export function loadFirestoreProxyConfig(): FirestoreProxyTargetConfig {
  try {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as Partial<FirestoreProxyTargetConfig>;
    return {
      projectId: String(parsed.projectId || '').trim(),
      firestoreDatabaseId: String(parsed.firestoreDatabaseId || '(default)').trim(),
    };
  } catch {
    return {
      projectId: '',
      firestoreDatabaseId: '(default)',
    };
  }
}

export function isAllowedFirestoreProxyUrl(
  originalUrl: string,
  config: FirestoreProxyTargetConfig
): boolean {
  if (!config.projectId || !originalUrl) return false;

  const expectedDbPath = `projects/${config.projectId}/databases/${config.firestoreDatabaseId}`;
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(originalUrl, 'http://localhost');
  } catch {
    return false;
  }

  const pathname = parsedUrl.pathname;
  if (pathname.startsWith('/google.firestore.v1.Firestore/')) {
    const dbParam = parsedUrl.searchParams.get('database');
    if (dbParam && dbParam !== expectedDbPath) {
      return false;
    }
    return (
      pathname === '/google.firestore.v1.Firestore/Listen/channel' ||
      pathname === '/google.firestore.v1.Firestore/Write/channel' ||
      pathname.startsWith('/google.firestore.v1.Firestore/')
    );
  }

  const expectedRestPrefix = `/v1/${expectedDbPath}`;
  if (pathname === expectedRestPrefix || pathname.startsWith(`${expectedRestPrefix}/`) || pathname.startsWith(`${expectedRestPrefix}:`)) {
    return true;
  }

  return false;
}

export function registerFirestoreProxyRoutes(
  app: Express,
  configOverride?: FirestoreProxyTargetConfig
): void {
  const config = configOverride ?? loadFirestoreProxyConfig();

  const proxyHandler = (req: Request, res: Response, next: NextFunction) => {
    const urlPath = req.originalUrl || req.url;
    if (!urlPath) return next();

    const isFirestorePath =
      urlPath.startsWith('/google.firestore.v1.Firestore/') || urlPath.startsWith('/v1/projects/');
    if (!isFirestorePath) return next();

    if (!isAllowedFirestoreProxyUrl(urlPath, config)) {
      return res.status(403).json({
        error: {
          code: 403,
          message: 'Firestore proxy target does not match configured database.',
          status: 'PERMISSION_DENIED',
        },
      });
    }

    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Goog-Api-Key, X-Goog-Api-Client, X-Firebase-GMPID, X-Firebase-AppCheck, X-Http-Session-Id, X-Client-Wire-Protocol'
      );
      return res.status(204).end();
    }

    // Keep long-polling backchannels open without Node's default request timeout cutting off frames.
    req.setTimeout(0);
    res.setTimeout(0);

    const fwdHeaders: Record<string, string | string[]> = {};
    for (const [key, val] of Object.entries(req.headers)) {
      if (val === undefined) continue;
      const lower = key.toLowerCase();
      if (HOP_BY_HOP_REQUEST_HEADERS.has(lower)) continue;
      fwdHeaders[key] = val;
    }
    fwdHeaders['host'] = 'firestore.googleapis.com';

    const upstreamReq = https.request(
      {
        hostname: 'firestore.googleapis.com',
        port: 443,
        path: urlPath,
        method: req.method,
        headers: fwdHeaders,
        timeout: 120_000,
      },
      (upstreamRes) => {
        const respHeaders: Record<string, string | string[]> = {};
        for (const [key, val] of Object.entries(upstreamRes.headers)) {
          if (val === undefined) continue;
          const lower = key.toLowerCase();
          if (HOP_BY_HOP_RESPONSE_HEADERS.has(lower)) continue;
          respHeaders[key] = val;
        }
        respHeaders['cache-control'] = 'no-cache, no-transform';
        respHeaders['x-accel-buffering'] = 'no';

        res.writeHead(upstreamRes.statusCode || 502, respHeaders);
        if (typeof res.flushHeaders === 'function') {
          res.flushHeaders();
        }
        upstreamRes.pipe(res);
      }
    );

    upstreamReq.on('timeout', () => {
      upstreamReq.destroy(new Error('Upstream Firestore request timed out'));
    });

    upstreamReq.on('error', (err) => {
      if (!res.headersSent) {
        res.status(502).json({
          error: {
            code: 502,
            message: err?.message || 'Unable to reach Cloud Firestore upstream',
            status: 'UNAVAILABLE',
          },
        });
      } else if (!res.writableEnded) {
        res.end();
      }
    });

    res.on('close', () => {
      if (!res.writableEnded && !upstreamReq.destroyed) {
        upstreamReq.destroy();
      }
    });

    if (req.method === 'GET' || req.method === 'HEAD') {
      upstreamReq.end();
    } else {
      req.pipe(upstreamReq);
    }
  };

  app.use('/google.firestore.v1.Firestore', proxyHandler);
  app.use('/v1/projects', proxyHandler);
}
