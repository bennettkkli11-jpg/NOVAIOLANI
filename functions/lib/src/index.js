"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.corsProxy = void 0;
const https_1 = require("firebase-functions/v2/https");
const node_crypto_1 = __importDefault(require("node:crypto"));
const dns = __importStar(require("node:dns/promises"));
const net = __importStar(require("node:net"));
const MAX_REDIRECTS = 5;
const MAX_BODY_BYTES = 20 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 20_000;
const STRIP_HEADERS = new Set([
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
// 5-minute DNS cache
const dnsCache = new Map();
function isPrivateOrReservedIp(ip) {
    const clean = ip.replace(/^\[|\]$/g, '').split('%')[0].trim().toLowerCase();
    const version = net.isIP(clean);
    if (!version)
        return true;
    if (version === 4) {
        const parts = clean.split('.').map(Number);
        if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
            return true;
        }
        const [a, b] = parts;
        if (a === 0 || a === 10 || a === 127 || a >= 224)
            return true;
        if (a === 100 && b >= 64 && b <= 127)
            return true;
        if (a === 169 && b === 254)
            return true;
        if (a === 172 && b >= 16 && b <= 31)
            return true;
        if (a === 192 && b === 168)
            return true;
        if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2))
            return true;
        return false;
    }
    if (clean === '::' || clean === '::1')
        return true;
    if (clean.startsWith('::ffff:'))
        return isPrivateOrReservedIp(clean.slice(7));
    if (clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('ff')) {
        return true;
    }
    return false;
}
async function validatePublicUrl(rawUrl) {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed || trimmed.length > 2048) {
        throw new Error('Provide a valid URL (max 2048 chars).');
    }
    const normalized = /^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(normalized);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Only http:// and https:// URLs are allowed.');
    }
    if (parsed.username || parsed.password) {
        throw new Error('Embedded credentials are not permitted.');
    }
    const host = parsed.hostname.toLowerCase();
    if (!host ||
        host === 'localhost' ||
        host.endsWith('.localhost') ||
        host.endsWith('.local') ||
        host.endsWith('.internal')) {
        throw new Error('Local or internal hostnames are not permitted.');
    }
    const bare = host.replace(/^\[|\]$/g, '');
    if (net.isIP(bare)) {
        if (isPrivateOrReservedIp(bare)) {
            throw new Error('Private or reserved IP addresses are not permitted.');
        }
        return parsed;
    }
    const cached = dnsCache.get(bare);
    if (cached && cached > Date.now()) {
        return parsed;
    }
    const resolved = await dns.lookup(bare, { all: true });
    if (!resolved.length || resolved.some((r) => isPrivateOrReservedIp(r.address))) {
        throw new Error('Target resolves to a restricted network address.');
    }
    dnsCache.set(bare, Date.now() + 300_000);
    return parsed;
}
function escapeAttr(val) {
    return val
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}
function extractYouTubeVideoId(url) {
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
        return url.pathname.replace(/^\/+/, '').split('/')[0] || null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
        if (url.pathname === '/watch') {
            return url.searchParams.get('v');
        }
        if (url.pathname.startsWith('/shorts/') || url.pathname.startsWith('/embed/')) {
            return url.pathname.split('/')[2] || null;
        }
    }
    return null;
}
function buildYouTubeEmbedHtml(videoId, targetUrl) {
    const safeId = encodeURIComponent(videoId);
    const embedSrc = `https://www.youtube-nocookie.com/embed/${safeId}?autoplay=1&playsinline=1&rel=0`;
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>YouTube Video (${safeId}) - NovaOS Proxy</title>
  <style>
    html, body { margin:0; padding:0; width:100%; height:100%; background:#000; overflow:hidden; }
    iframe { width:100%; height:100%; border:0; display:block; }
  </style>
  <script>
    try { window.parent&&window.parent.postMessage({type:'novaos-proxy-nav',url:${JSON.stringify(targetUrl)},title:'YouTube'},'*'); } catch(e){}
  </script>
</head>
<body>
  <iframe src="${embedSrc}" allow="autoplay; fullscreen; picture-in-picture; encrypted-media; accelerometer; gyroscope" allowfullscreen></iframe>
</body>
</html>`;
}
function rewriteHtmlForProxy(html, finalUrl) {
    const cleaned = html
        .replace(/<meta[^>]+http-equiv\s*=\s*["']?\s*Content-Security-Policy\s*["']?[^>]*>/gi, '')
        .replace(/<meta[^>]+http-equiv\s*=\s*["']?\s*X-Frame-Options\s*["']?[^>]*>/gi, '');
    const injection = `<base href="${escapeAttr(finalUrl)}" target="_self">` +
        `<script>(function(){` +
        `var ENDPOINT=window.location.pathname;` +
        `var BASE_URL=${JSON.stringify(finalUrl)};` +
        `function wrap(u){try{if(!u||typeof u!=='string')return null;var t=u.trim();if(t.startsWith('data:')||t.startsWith('blob:')||t.startsWith('javascript:')||t.startsWith('#'))return null;var n=new URL(t,BASE_URL);if(n.protocol!=='http:'&&n.protocol!=='https:')return null;return ENDPOINT+'?url='+encodeURIComponent(n.href);}catch(e){return null;}}` +
        `function notify(u,t){try{window.parent&&window.parent.postMessage({type:'novaos-proxy-nav',url:u||BASE_URL,title:t||document.title||''},'*');}catch(e){}}` +
        `notify(BASE_URL);` +
        `document.addEventListener('DOMContentLoaded',function(){notify(BASE_URL);});` +
        `document.addEventListener('click',function(ev){var el=ev.target;while(el&&el.tagName!=='A')el=el.parentElement;if(!el)return;var h=el.getAttribute('href');if(!h||h.startsWith('#')||h.startsWith('javascript:'))return;var p=wrap(h);if(p){ev.preventDefault();window.location.href=p;}},true);` +
        `document.addEventListener('submit',function(ev){var f=ev.target;if(!f||f.tagName!=='FORM')return;if((f.getAttribute('method')||'GET').toUpperCase()==='GET'){try{var u=new URL(f.getAttribute('action')||BASE_URL,BASE_URL);new FormData(f).forEach(function(v,k){if(typeof v==='string')u.searchParams.set(k,v);});var p=wrap(u.href);if(p){ev.preventDefault();window.location.href=p;}}catch(e){}}},true);` +
        `try{` +
        `var origFetch=window.fetch;` +
        `if(typeof origFetch==='function'){window.fetch=function(res,opt){try{var u=typeof res==='string'?res:(res&&res.url)||'';var p=wrap(u);if(p){if(typeof res==='string')return origFetch.call(this,p,opt);return origFetch.call(this,new Request(p,res),opt);}}catch(e){}return origFetch.apply(this,arguments);};}` +
        `var origXhr=window.XMLHttpRequest&&XMLHttpRequest.prototype.open;` +
        `if(typeof origXhr==='function'){XMLHttpRequest.prototype.open=function(method,url,async,user,pass){try{var p=wrap(url);if(p)url=p;}catch(e){}return origXhr.call(this,method,url,async!==false,user,pass);};}` +
        `var origPush=history.pushState;history.pushState=function(s,t,url){var ret=origPush.apply(this,arguments);if(url){try{var res=new URL(url,BASE_URL);BASE_URL=res.href;notify(res.href,t);}catch(e){}}return ret;};` +
        `var origReplace=history.replaceState;history.replaceState=function(s,t,url){var ret=origReplace.apply(this,arguments);if(url){try{var res=new URL(url,BASE_URL);BASE_URL=res.href;notify(res.href,t);}catch(e){}}return ret;};` +
        `var origOpen=window.open;window.open=function(url){try{var p=wrap(url);if(p){window.location.href=p;return window;}}catch(e){}return origOpen.apply(this,arguments);};` +
        `}catch(e){}` +
        `})();</script>`;
    if (/<head(\s[^>]*)?>/i.test(cleaned)) {
        return cleaned.replace(/<head(\s[^>]*)?>/i, (m) => `${m}${injection}`);
    }
    return `<!DOCTYPE html><html><head>${injection}</head><body>${cleaned}</body></html>`;
}
const cfMemoryCache = new Map();
exports.corsProxy = (0, https_1.onRequest)({
    region: 'us-central1',
    cors: true,
    invoker: 'public',
    timeoutSeconds: 60,
    memory: '256MiB',
}, async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Expose-Headers', '*');
    res.setHeader('Access-Control-Max-Age', '86400');
    if (req.method === 'OPTIONS') {
        res.status(204).send('');
        return;
    }
    if (req.query.health === '1') {
        res.status(200).json({ ok: true, service: 'firebase-cloud-functions-cors-proxy', cached: cfMemoryCache.size });
        return;
    }
    const rawTarget = typeof req.query.url === 'string'
        ? req.query.url
        : typeof req.headers['x-target-url'] === 'string'
            ? req.headers['x-target-url']
            : '';
    if (!rawTarget.trim()) {
        res.status(400).json({ ok: false, error: 'Missing ?url= query parameter.' });
        return;
    }
    let parsedTarget;
    try {
        parsedTarget = await validatePublicUrl(rawTarget);
    }
    catch (err) {
        res.status(400).json({
            ok: false,
            error: err instanceof Error ? err.message : 'Invalid target URL.',
        });
        return;
    }
    // Direct YouTube video embed fast-path
    const ytVid = extractYouTubeVideoId(parsedTarget);
    if (ytVid) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('X-NovaOS-Proxy-Mode', 'cf-cors-proxy');
        res.setHeader('X-NovaOS-Final-Url', parsedTarget.href);
        res.status(200).send(buildYouTubeEmbedHtml(ytVid, parsedTarget.href));
        return;
    }
    const cacheKey = `${req.method}:${parsedTarget.href}`;
    if (req.method === 'GET') {
        const cached = cfMemoryCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
            if (req.headers['if-none-match'] === cached.etag) {
                res.status(304).end();
                return;
            }
            for (const [k, v] of Object.entries(cached.headers)) {
                res.setHeader(k, v);
            }
            res.setHeader('X-NovaOS-Proxy-Cache', 'HIT');
            res.setHeader('ETag', cached.etag);
            res.status(200).send(cached.body);
            return;
        }
    }
    try {
        let currentMethod = req.method.toUpperCase();
        let currentUrl = parsedTarget.href;
        let response = null;
        for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
            try {
                const r = await fetch(currentUrl, {
                    method: currentMethod,
                    headers: {
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
                        Accept: typeof req.headers.accept === 'string'
                            ? req.headers.accept
                            : 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
                        'Accept-Language': 'en-US,en;q=0.9',
                    },
                    body: currentMethod !== 'GET' && currentMethod !== 'HEAD' && req.rawBody
                        ? new Uint8Array(req.rawBody)
                        : undefined,
                    redirect: 'manual',
                    signal: controller.signal,
                });
                const loc = r.headers.get('location');
                if (r.status >= 300 && r.status < 400 && loc) {
                    currentUrl = (await validatePublicUrl(new URL(loc, currentUrl).href)).href;
                    if (r.status === 301 || r.status === 302 || r.status === 303) {
                        currentMethod = 'GET';
                    }
                    continue;
                }
                response = r;
                break;
            }
            finally {
                clearTimeout(timer);
            }
        }
        if (!response) {
            res.status(502).json({ ok: false, error: 'Too many upstream redirects.' });
            return;
        }
        const contentType = response.headers.get('content-type') || 'application/octet-stream';
        const isHtml = contentType.toLowerCase().includes('text/html');
        const buf = Buffer.from(await response.arrayBuffer());
        if (buf.byteLength > MAX_BODY_BYTES) {
            res.status(413).json({ ok: false, error: 'Response exceeds 20 MiB limit.' });
            return;
        }
        const savedHeaders = {};
        response.headers.forEach((value, key) => {
            if (!STRIP_HEADERS.has(key.toLowerCase())) {
                savedHeaders[key] = value;
                res.setHeader(key, value);
            }
        });
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('X-NovaOS-Final-Url', currentUrl);
        res.setHeader('X-NovaOS-Proxy-Cache', 'MISS');
        let bodyToSend;
        if (isHtml && req.query.raw !== '1') {
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            savedHeaders['content-type'] = 'text/html; charset=utf-8';
            bodyToSend = Buffer.from(rewriteHtmlForProxy(buf.toString('utf8'), currentUrl), 'utf8');
        }
        else {
            bodyToSend = buf;
        }
        const etag = `W/"${bodyToSend.byteLength.toString(16)}-${node_crypto_1.default.createHash('md5').update(bodyToSend).digest('hex').slice(0, 16)}"`;
        res.setHeader('ETag', etag);
        if (req.method === 'GET' && response.status === 200 && bodyToSend.byteLength <= 6 * 1024 * 1024) {
            cfMemoryCache.set(cacheKey, {
                headers: savedHeaders,
                body: bodyToSend,
                etag,
                expiresAt: Date.now() + (isHtml ? 30_000 : 600_000),
            });
            if (cfMemoryCache.size > 200) {
                const firstKey = cfMemoryCache.keys().next().value;
                if (firstKey)
                    cfMemoryCache.delete(firstKey);
            }
        }
        res.status(response.status).send(bodyToSend);
    }
    catch (err) {
        res.status(502).json({
            ok: false,
            error: err instanceof Error ? err.message : 'CORS proxy request failed.',
        });
    }
});
//# sourceMappingURL=index.js.map