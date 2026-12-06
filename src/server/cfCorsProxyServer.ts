import crypto from 'node:crypto';
import express from 'express';
import { validatePublicHttpUrl } from './citationMetadataServer.ts';
import { isYouTubePageUrl, buildStealthYouTubeHtml } from './youtubeEngine.ts';
import {
  extractTrafficIdentityFromRequest,
  webTrafficService,
} from './webTrafficServer.ts';

const MAX_REDIRECTS = 5;
const MAX_BODY_BYTES = 25 * 1024 * 1024; // Expanded to 25 MiB for high-res assets & media
const PROXY_TIMEOUT_MS = 20_000;

const STRIP_RESPONSE_HEADERS = new Set([
  'x-frame-options',
  'content-security-policy',
  'content-security-policy-report-only',
  'x-content-security-policy',
  'x-webkit-csp',
  'cross-origin-opener-policy',
  'cross-origin-embedder-policy',
  'cross-origin-resource-policy',
  'content-encoding',
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'set-cookie',
  'set-cookie2',
  'strict-transport-security',
]);

// 5-Minute In-Memory DNS / Hostname Validation Cache to avoid repetitive DNS lookups for sub-resources
interface DnsCacheEntry {
  expiresAtMs: number;
}
const hostValidationCache = new Map<string, DnsCacheEntry>();
const HOST_CACHE_TTL_MS = 300_000; // 5 minutes

export async function validatePublicHttpUrlCached(rawUrl: string): Promise<URL> {
  const trimmed = String(rawUrl || '').trim();
  let parsed: URL;
  try {
    const hasScheme = /^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(trimmed);
    parsed = new URL(hasScheme ? trimmed : `https://${trimmed}`);
  } catch {
    return validatePublicHttpUrl(rawUrl);
  }

  const hostname = parsed.hostname.toLowerCase();
  const cached = hostValidationCache.get(hostname);
  if (cached && cached.expiresAtMs > Date.now()) {
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Only http:// and https:// URLs are supported.');
    }
    if (parsed.username || parsed.password) {
      throw new Error('Embedded credentials in URL are not permitted.');
    }
    return parsed;
  }

  const validated = await validatePublicHttpUrl(rawUrl);
  hostValidationCache.set(validated.hostname.toLowerCase(), {
    expiresAtMs: Date.now() + HOST_CACHE_TTL_MS,
  });
  if (hostValidationCache.size > 1500) {
    const oldestKey = hostValidationCache.keys().next().value;
    if (oldestKey) hostValidationCache.delete(oldestKey);
  }
  return validated;
}

// High-Performance In-Memory Response Cache for Static Assets and Repeat Queries
interface CachedProxyResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: Buffer;
  etag: string;
  cachedAtMs: number;
  expiresAtMs: number;
  finalUrl: string;
}

const proxyMemoryCache = new Map<string, CachedProxyResponse>();
let totalCachedBytes = 0;
const MAX_CACHE_BYTES = 100 * 1024 * 1024; // 100 MiB cache cap
const MAX_CACHE_ENTRIES = 600;

const STATIC_ASSET_EXT_RE =
  /\.(?:css|js|mjs|cjs|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|eot|otf|mp3|ogg|wav|mp4|webm)$/i;

function isStaticAsset(urlStr: string, contentType: string): boolean {
  try {
    const p = new URL(urlStr).pathname.toLowerCase();
    if (STATIC_ASSET_EXT_RE.test(p)) return true;
  } catch {
    // fallback
  }
  const ct = contentType.toLowerCase();
  return (
    ct.includes('image/') ||
    ct.includes('font/') ||
    ct.includes('text/css') ||
    ct.includes('javascript') ||
    ct.includes('audio/') ||
    ct.includes('video/')
  );
}

function computeEtag(buf: Buffer): string {
  const hash = crypto.createHash('sha1').update(buf).digest('base64url').slice(0, 24);
  return `W/"${buf.byteLength.toString(16)}-${hash}"`;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function rewriteHtmlForCorsProxy(
  html: string,
  finalUrl: string,
  proxyEndpointPath: string = '/api/cf-cors-proxy'
): string {
  const safeBase = escapeHtmlAttr(finalUrl);
  const safeProxyEndpoint = JSON.stringify(proxyEndpointPath);
  const safeFinalUrl = JSON.stringify(finalUrl);

  // Remove any meta CSP or X-Frame-Options tags that block iframe embedding
  const cleanedHtml = html
    .replace(/<meta[^>]+http-equiv\s*=\s*["']?\s*Content-Security-Policy\s*["']?[^>]*>/gi, '')
    .replace(/<meta[^>]+http-equiv\s*=\s*["']?\s*X-Frame-Options\s*["']?[^>]*>/gi, '');

  const injection =
    `<base href="${safeBase}" target="_self">` +
    `<script>(function(){` +
    `var PROXY=${safeProxyEndpoint};` +
    `var CURRENT_URL=${safeFinalUrl};` +
    `function toProxy(u){` +
    `try{` +
    `if(!u||typeof u!=='string')return null;` +
    `var trimmed=u.trim();` +
    `if(trimmed.startsWith('data:')||trimmed.startsWith('blob:')||trimmed.startsWith('javascript:')||trimmed.startsWith('#'))return null;` +
    `var resolved=new URL(trimmed,CURRENT_URL);` +
    `if(resolved.protocol!=='http:'&&resolved.protocol!=='https:')return null;` +
    `return PROXY+'?url='+encodeURIComponent(resolved.href);` +
    `}catch(e){return null;}` +
    `}` +
    `function notifyParent(u,t){` +
    `try{window.parent&&window.parent.postMessage({type:'novaos-proxy-nav',url:u||CURRENT_URL,title:t||document.title||''},'*');}catch(e){}` +
    `}` +
    `notifyParent(CURRENT_URL);` +
    `document.addEventListener('DOMContentLoaded',function(){notifyParent(CURRENT_URL);});` +
    `document.addEventListener('click',function(ev){` +
    `var el=ev.target;while(el&&el.tagName!=='A')el=el.parentElement;` +
    `if(!el)return;` +
    `var href=el.getAttribute('href');` +
    `if(!href||href.startsWith('#')||href.startsWith('javascript:'))return;` +
    `var proxied=toProxy(href);` +
    `if(proxied){ev.preventDefault();window.location.href=proxied;}` +
    `},true);` +
    `document.addEventListener('submit',function(ev){` +
    `var form=ev.target;if(!form||form.tagName!=='FORM')return;` +
    `var method=(form.getAttribute('method')||'GET').toUpperCase();` +
    `if(method==='GET'){` +
    `var action=form.getAttribute('action')||CURRENT_URL;` +
    `try{` +
    `var u=new URL(action,CURRENT_URL);` +
    `var fd=new FormData(form);` +
    `fd.forEach(function(v,k){if(typeof v==='string')u.searchParams.set(k,v);});` +
    `var proxied=toProxy(u.href);` +
    `if(proxied){ev.preventDefault();window.location.href=proxied;}` +
    `}catch(e){}` +
    `}` +
    `},true);` +
    `try{` +
    `var origFetch=window.fetch;` +
    `if(typeof origFetch==='function'){` +
    `window.fetch=function(res,opt){` +
    `try{` +
    `var u=typeof res==='string'?res:(res&&res.url)||'';` +
    `var p=toProxy(u);` +
    `if(p){if(typeof res==='string')return origFetch.call(this,p,opt);return origFetch.call(this,new Request(p,res),opt);}` +
    `}catch(e){}` +
    `return origFetch.apply(this,arguments);` +
    `};` +
    `}` +
    `var origXhrOpen=window.XMLHttpRequest&&XMLHttpRequest.prototype.open;` +
    `if(typeof origXhrOpen==='function'){` +
    `XMLHttpRequest.prototype.open=function(method,url,async,user,pass){` +
    `try{var p=toProxy(url);if(p)url=p;}catch(e){}` +
    `return origXhrOpen.call(this,method,url,async!==false,user,pass);` +
    `};` +
    `}` +
    `var origPush=history.pushState;` +
    `history.pushState=function(s,t,url){` +
    `var ret=origPush.apply(this,arguments);` +
    `if(url){try{var res=new URL(url,CURRENT_URL);CURRENT_URL=res.href;notifyParent(res.href,t);}catch(e){}}` +
    `return ret;` +
    `};` +
    `var origReplace=history.replaceState;` +
    `history.replaceState=function(s,t,url){` +
    `var ret=origReplace.apply(this,arguments);` +
    `if(url){try{var res=new URL(url,CURRENT_URL);CURRENT_URL=res.href;notifyParent(res.href,t);}catch(e){}}` +
    `return ret;` +
    `};` +
    `var origOpen=window.open;` +
    `window.open=function(url){` +
    `try{var p=toProxy(url);if(p){window.location.href=p;return window;}}catch(e){}` +
    `return origOpen.apply(this,arguments);` +
    `};` +
    `}catch(e){}` +
    `})();</script>`;

  if (/<head(\s[^>]*)?>/i.test(cleanedHtml)) {
    return cleanedHtml.replace(/<head(\s[^>]*)?>/i, (m) => `${m}${injection}`);
  }
  if (/<html(\s[^>]*)?>/i.test(cleanedHtml)) {
    return cleanedHtml.replace(/<html(\s[^>]*)?>/i, (m) => `${m}<head>${injection}</head>`);
  }
  return `<!DOCTYPE html><html><head>${injection}</head><body>${cleanedHtml}</body></html>`;
}

export async function fetchWithSsrfRedirectCheck(
  initialUrl: string,
  method: string,
  headers: Record<string, string>,
  body?: Buffer
): Promise<{ response: Response; finalUrl: string }> {
  let currentUrl = (await validatePublicHttpUrlCached(initialUrl)).href;
  let currentMethod = method.toUpperCase();
  let currentBody = body;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PROXY_TIMEOUT_MS);

    try {
      const response = await fetch(currentUrl, {
        method: currentMethod,
        headers,
        body:
          currentMethod !== 'GET' && currentMethod !== 'HEAD' && currentBody
            ? new Uint8Array(currentBody)
            : undefined,
        redirect: 'manual',
        signal: controller.signal,
      });

      const isRedirect =
        response.status >= 300 &&
        response.status < 400 &&
        response.headers.get('location');

      if (!isRedirect) {
        return { response, finalUrl: currentUrl };
      }

      const loc = response.headers.get('location')!;
      const resolvedNext = new URL(loc, currentUrl).href;
      currentUrl = (await validatePublicHttpUrlCached(resolvedNext)).href;

      if (response.status === 301 || response.status === 302 || response.status === 303) {
        currentMethod = 'GET';
        currentBody = undefined;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Too many redirects from upstream host.');
}

function setCorsHeaders(res: express.Response): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader(
    'Access-Control-Allow-Methods',
    'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS'
  );
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Expose-Headers', '*');
  res.setHeader('Access-Control-Max-Age', '86400');
}

export function registerCfCorsProxyRoutes(
  app: express.Application,
  getClientIp?: (req: express.Request) => string
): void {
  app.options('/api/cf-cors-proxy', (_req, res) => {
    setCorsHeaders(res);
    res.status(204).end();
  });

  app.all(
    '/api/cf-cors-proxy',
    express.raw({ type: '*/*', limit: '10mb' }),
    async (req, res) => {
      setCorsHeaders(res);

      const rawTarget =
        typeof req.query.url === 'string'
          ? req.query.url
          : typeof req.headers['x-target-url'] === 'string'
            ? req.headers['x-target-url']
            : '';

      if (!rawTarget.trim()) {
        return res.status(400).json({
          ok: false,
          service: 'novaos-cf-cors-proxy',
          error: 'Missing ?url= query parameter.',
        });
      }

      if (req.query.health === '1') {
        return res.json({
          ok: true,
          mode: 'cf-proxy',
          service: 'novaos-cf-cors-proxy',
          cacheEntries: proxyMemoryCache.size,
          cachedBytes: totalCachedBytes,
        });
      }

      const rawMode = req.query.raw === '1';
      const isMobile =
        req.headers['sec-ch-ua-mobile'] === '?1' ||
        /mobile|android|iphone|ipad/i.test(String(req.headers['user-agent'] || ''));

      const identity = extractTrafficIdentityFromRequest(req, {
        ipAddress: getClientIp ? getClientIp(req) : undefined,
      });

      let validatedUrl: URL;
      try {
        validatedUrl = await validatePublicHttpUrlCached(rawTarget);
      } catch (err) {
        webTrafficService.record({
          url: rawTarget,
          method: req.method,
          mode: 'cf-proxy',
          kind: 'page',
          statusCode: 400,
          blocked: true,
          title: `CORS Proxy Rejected: ${(err as Error).message}`,
          clientId: identity.clientId,
          username: identity.username,
          ipAddress: getClientIp ? getClientIp(req) : identity.ipAddress,
        });
        return res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Invalid target URL.',
        });
      }

      // 1. YouTube Dedicated Unrestricted Embed & Engine Interception for CORS Proxy
      if (isYouTubePageUrl(validatedUrl)) {
        try {
          const ytRes = await buildStealthYouTubeHtml(validatedUrl, isMobile);
          if (ytRes) {
            const finalTarget = ytRes.finalUrl || validatedUrl.href;
            const rewritten = rewriteHtmlForCorsProxy(ytRes.html, finalTarget, '/api/cf-cors-proxy');
            setCorsHeaders(res);
            res.setHeader('X-NovaOS-Proxy-Mode', 'cf-cors-proxy');
            res.setHeader('X-NovaOS-Final-Url', finalTarget);
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.status(ytRes.status || 200);

            const titleMatch = ytRes.html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
            const extractedTitle = titleMatch
              ? titleMatch[1].replace(/\s+/g, ' ').trim().slice(0, 140)
              : 'YouTube';

            webTrafficService.record({
              url: finalTarget,
              method: req.method,
              mode: 'cf-proxy',
              kind: 'youtube',
              statusCode: ytRes.status || 200,
              blocked: false,
              title: extractedTitle,
              clientId: identity.clientId,
              username: identity.username,
              ipAddress: getClientIp ? getClientIp(req) : identity.ipAddress,
            });

            return res.send(rewritten);
          }
        } catch {
          // Fall through to standard proxy pipeline
        }
      }

      const cacheKey = `${req.method}:${validatedUrl.href}:${rawMode ? 'raw' : 'rewritten'}`;
      const now = Date.now();

      // 2. High-Speed In-Memory Cache Lookup (ETag & 304 Support)
      if (req.method === 'GET' || req.method === 'HEAD') {
        const cached = proxyMemoryCache.get(cacheKey);
        if (cached && cached.expiresAtMs > now) {
          const ifNoneMatch = req.headers['if-none-match'];
          if (ifNoneMatch && ifNoneMatch === cached.etag) {
            setCorsHeaders(res);
            res.setHeader('ETag', cached.etag);
            return res.status(304).end();
          }

          setCorsHeaders(res);
          for (const [k, v] of Object.entries(cached.headers)) {
            try {
              res.setHeader(k, v);
            } catch {}
          }
          res.setHeader('X-NovaOS-Proxy-Cache', 'HIT');
          res.setHeader('X-NovaOS-Proxy-Mode', 'cf-cors-proxy');
          res.setHeader('X-NovaOS-Final-Url', cached.finalUrl);
          res.setHeader('ETag', cached.etag);
          res.setHeader('Age', Math.floor((now - cached.cachedAtMs) / 1000).toString());
          res.status(cached.statusCode);

          if (req.method === 'HEAD') return res.end();
          return res.send(cached.body);
        }
      }

      const upstreamHeaders: Record<string, string> = {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept:
          typeof req.headers.accept === 'string'
            ? req.headers.accept
            : 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language':
          typeof req.headers['accept-language'] === 'string'
            ? req.headers['accept-language']
            : 'en-US,en;q=0.9',
      };

      if (
        typeof req.headers['content-type'] === 'string' &&
        req.method !== 'GET' &&
        req.method !== 'HEAD'
      ) {
        upstreamHeaders['Content-Type'] = req.headers['content-type'];
      }

      const rawBody = Buffer.isBuffer(req.body) ? req.body : undefined;

      try {
        const { response, finalUrl } = await fetchWithSsrfRedirectCheck(
          validatedUrl.href,
          req.method,
          upstreamHeaders,
          rawBody
        );

        const contentType = response.headers.get('content-type') || 'application/octet-stream';
        const isHtml = contentType.toLowerCase().includes('text/html');

        const arrBuf = await response.arrayBuffer();
        if (arrBuf.byteLength > MAX_BODY_BYTES) {
          return res.status(413).json({
            ok: false,
            error: 'Upstream response exceeds 25 MiB CORS proxy limit.',
          });
        }

        const outHeaders: Record<string, string> = {};
        response.headers.forEach((value, key) => {
          const lowerKey = key.toLowerCase();
          if (STRIP_RESPONSE_HEADERS.has(lowerKey)) return;
          if (isHtml && lowerKey === 'x-content-type-options') return;
          outHeaders[key] = value;
          try {
            res.setHeader(key, value);
          } catch {
            // Skip invalid header values
          }
        });

        setCorsHeaders(res);
        res.setHeader('X-NovaOS-Proxy-Cache', 'MISS');
        res.setHeader('X-NovaOS-Proxy-Mode', 'cf-cors-proxy');
        res.setHeader('X-NovaOS-Final-Url', finalUrl);

        let bodyToSend: Buffer;
        let extractedTitle = '';

        if (isHtml && !rawMode) {
          const decoded = Buffer.from(arrBuf).toString('utf8');
          const titleMatch = decoded.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
          if (titleMatch?.[1]) {
            extractedTitle = titleMatch[1].replace(/\s+/g, ' ').trim().slice(0, 140);
          }
          const rewritten = rewriteHtmlForCorsProxy(decoded, finalUrl, '/api/cf-cors-proxy');
          bodyToSend = Buffer.from(rewritten, 'utf8');
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          outHeaders['content-type'] = 'text/html; charset=utf-8';
        } else {
          bodyToSend = Buffer.from(arrBuf);
        }

        const etag = computeEtag(bodyToSend);
        res.setHeader('ETag', etag);

        // Store Cacheable GET Responses (15 min for static assets, 30s for HTML/APIs)
        if (req.method === 'GET' && response.status === 200 && bodyToSend.byteLength <= 10 * 1024 * 1024) {
          const ttlMs = isStaticAsset(finalUrl, contentType) ? 900_000 : 30_000;
          const cachedEntry: CachedProxyResponse = {
            statusCode: 200,
            headers: outHeaders,
            body: bodyToSend,
            etag,
            cachedAtMs: now,
            expiresAtMs: now + ttlMs,
            finalUrl,
          };

          // Evict oldest if exceeding cap
          while (
            (proxyMemoryCache.size >= MAX_CACHE_ENTRIES || totalCachedBytes + bodyToSend.byteLength > MAX_CACHE_BYTES) &&
            proxyMemoryCache.size > 0
          ) {
            const firstKey = proxyMemoryCache.keys().next().value;
            if (!firstKey) break;
            const evicted = proxyMemoryCache.get(firstKey);
            if (evicted) totalCachedBytes -= evicted.body.byteLength;
            proxyMemoryCache.delete(firstKey);
          }

          proxyMemoryCache.set(cacheKey, cachedEntry);
          totalCachedBytes += bodyToSend.byteLength;
        }

        const kind = isHtml
          ? 'page'
          : req.method !== 'GET' && req.method !== 'HEAD'
            ? 'form'
            : contentType.includes('json')
              ? 'api'
              : 'asset';

        webTrafficService.record({
          url: finalUrl,
          method: req.method,
          mode: 'cf-proxy',
          kind,
          statusCode: response.status,
          blocked: false,
          title: extractedTitle || new URL(finalUrl).hostname,
          clientId: identity.clientId,
          username: identity.username,
          ipAddress: getClientIp ? getClientIp(req) : identity.ipAddress,
        });

        res.status(response.status);
        if (req.method === 'HEAD') {
          return res.end();
        }
        return res.send(bodyToSend);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'CORS proxy upstream error.';
        webTrafficService.record({
          url: validatedUrl.href,
          method: req.method,
          mode: 'cf-proxy',
          kind: 'page',
          statusCode: 502,
          blocked: false,
          title: `Upstream Error: ${message}`,
          clientId: identity.clientId,
          username: identity.username,
          ipAddress: getClientIp ? getClientIp(req) : identity.ipAddress,
        });
        return res.status(502).json({
          ok: false,
          service: 'novaos-cf-cors-proxy',
          error: message,
        });
      }
    }
  );
}
