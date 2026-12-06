import { spawn, type ChildProcess } from 'node:child_process';
import { WebSocket } from 'ws';
import { findChromiumExecutable } from './chromiumEngine.ts';
import { decodeXmlEntities, parseBingHtmlResults, unwrapTrackingRedirectUrl, type WebHit } from './googleSearchEngine.ts';

const UA_DESKTOP =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36';
const UA_MOBILE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1';

export type SocialPlatform = 'tiktok' | 'instagram' | 'facebook';

export interface SocialFetcherInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface SocialFetcherResponse {
  response: Response;
  finalUrl: string;
  text: () => Promise<string>;
  json: () => Promise<any>;
  status: number;
}

export type SocialUpstreamFetcher = (
  url: string,
  init?: SocialFetcherInit
) => Promise<SocialFetcherResponse>;

export interface SocialMediaCard {
  id: string;
  platform: SocialPlatform;
  title: string;
  author: string;
  authorHandle: string;
  authorUrl: string;
  url: string;
  thumbnail: string;
  videoUrl?: string;
  images?: string[];
  stats?: string;
  published?: string;
  isVideo?: boolean;
}

export interface InstagramEmbedMedia {
  shortcode: string;
  authorHandle: string;
  authorName: string;
  avatarUrl: string;
  caption: string;
  videoUrl: string;
  imageUrls: string[];
  likesText: string;
}

export interface FacebookPluginMedia {
  title: string;
  author: string;
  caption: string;
  hdUrl: string;
  sdUrl: string;
  thumbnailUrl: string;
  images: string[];
  sourceUrl: string;
}

function escHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function unescapeJsonString(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\\u002F/gi, '/')
    .replace(/\\u0026/gi, '&')
    .replace(/\\u003C/gi, '<')
    .replace(/\\u003E/gi, '>')
    .replace(/\\u003D/gi, '=')
    .replace(/\\\//g, '/')
    .replace(/\\"/g, '"')
    .replace(/\\n/g, '\n')
    .replace(/&amp;/g, '&');
}

async function defaultSocialFetch(url: string, init?: SocialFetcherInit): Promise<SocialFetcherResponse> {
  const res = await fetch(url, {
    method: init?.method || 'GET',
    redirect: 'follow',
    signal: AbortSignal.timeout(init?.timeoutMs ?? 12000),
    headers: {
      'User-Agent': UA_DESKTOP,
      'Accept-Language': 'en-US,en;q=0.9',
      DNT: '1',
      'Sec-GPC': '1',
      ...(init?.headers || {}),
    },
    body: init?.body,
  });
  return {
    response: res,
    finalUrl: res.url || url,
    text: () => res.text(),
    json: () => res.json(),
    status: res.status,
  };
}

export function detectSocialPlatform(parsed: URL): SocialPlatform | null {
  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
  const path = parsed.pathname.toLowerCase();

  if (/\.(?:js|mjs|css|map|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|eot|mp4|webm|m3u8|ts|mpd|json|xml)$/i.test(path)) {
    return null;
  }

  if (
    host === 'tiktok.com' ||
    host === 'm.tiktok.com' ||
    host === 'vm.tiktok.com' ||
    host === 'vt.tiktok.com'
  ) {
    if (
      path.startsWith('/api/') ||
      path.startsWith('/node/') ||
      path.startsWith('/passport/') ||
      path.startsWith('/static/')
    ) {
      return null;
    }
    return 'tiktok';
  }

  if (
    host === 'instagram.com' ||
    host === 'm.instagram.com' ||
    host === 'instagr.am'
  ) {
    if (
      path.startsWith('/api/') ||
      path.startsWith('/graphql/') ||
      path.startsWith('/static/') ||
      path.startsWith('/ajax/')
    ) {
      return null;
    }
    return 'instagram';
  }

  if (
    host === 'facebook.com' ||
    host === 'm.facebook.com' ||
    host === 'mbasic.facebook.com' ||
    host === 'web.facebook.com' ||
    host === 'fb.watch' ||
    host === 'fb.com'
  ) {
    if (
      path.startsWith('/api/') ||
      path.startsWith('/ajax/') ||
      path.startsWith('/tr/') ||
      path.startsWith('/plugins/') ||
      path.startsWith('/rsrc.php')
    ) {
      return null;
    }
    return 'facebook';
  }

  return null;
}

export function isSocialProxyPageUrl(parsed: URL): boolean {
  return detectSocialPlatform(parsed) !== null;
}

// =========================================================================
// TIKTOK EXTRACTION (SSR JSON + Headless Chrome fallback)
// =========================================================================

export function extractTikTokJsonData(html: string): any | null {
  const markers = [
    /<script[^>]*id=["']__UNIVERSAL_DATA_FOR_REHYDRATION__["'][^>]*>([\s\S]*?)<\/script>/i,
    /<script[^>]*id=["']SIGI_STATE["'][^>]*>([\s\S]*?)<\/script>/i,
  ];
  for (const rx of markers) {
    const m = html.match(rx);
    if (m?.[1]) {
      try {
        return JSON.parse(m[1]);
      } catch {
        // try next
      }
    }
  }
  return null;
}

function formatCompactCount(num: unknown): string {
  const n = Number(num);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(n));
}

function collectTikTokItemStructs(root: any, out: any[] = [], depth = 0): any[] {
  if (!root || typeof root !== 'object' || depth > 14 || out.length > 60) return out;
  if (Array.isArray(root)) {
    for (const item of root) collectTikTokItemStructs(item, out, depth + 1);
    return out;
  }
  if (
    typeof root.id === 'string' &&
    root.video &&
    typeof root.video === 'object' &&
    (root.video.playAddr || root.video.downloadAddr || Array.isArray(root.video.bitrateInfo) || root.video.cover)
  ) {
    out.push(root);
    return out;
  }
  for (const key of Object.keys(root)) {
    collectTikTokItemStructs(root[key], out, depth + 1);
  }
  return out;
}

function pickTikTokVideoUrl(videoObj: any): string {
  if (!videoObj || typeof videoObj !== 'object') return '';
  if (typeof videoObj.playAddr === 'string' && videoObj.playAddr.startsWith('http')) {
    return videoObj.playAddr;
  }
  if (typeof videoObj.downloadAddr === 'string' && videoObj.downloadAddr.startsWith('http')) {
    return videoObj.downloadAddr;
  }
  if (Array.isArray(videoObj.bitrateInfo)) {
    for (const b of videoObj.bitrateInfo) {
      const list = b?.PlayAddr?.UrlList;
      if (Array.isArray(list)) {
        const hit = list.find((u: any) => typeof u === 'string' && u.startsWith('http'));
        if (hit) return hit;
      }
    }
  }
  if (Array.isArray(videoObj.PlayAddrStruct?.UrlList)) {
    const hit = videoObj.PlayAddrStruct.UrlList.find((u: any) => typeof u === 'string' && u.startsWith('http'));
    if (hit) return hit;
  }
  return '';
}

export function extractTikTokCardsFromJson(jsonData: any, limit = 30): SocialMediaCard[] {
  if (!jsonData) return [];
  const structs = collectTikTokItemStructs(jsonData);
  const seen = new Set<string>();
  const cards: SocialMediaCard[] = [];

  for (const item of structs) {
    const id = String(item.id || item.aweme_id || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const handle = String(
      item.author?.uniqueId || item.authorInfo?.uniqueId || item.authorName || 'creator'
    ).trim();
    const authorName = String(
      item.author?.nickname || item.authorInfo?.nickname || handle
    ).trim();
    const videoUrl = pickTikTokVideoUrl(item.video);
    const thumb = String(
      item.video?.cover || item.video?.originCover || item.video?.dynamicCover || ''
    ).trim();
    const caption = String(item.desc || item.title || '').trim() || `TikTok video by @${handle}`;
    const likes = formatCompactCount(item.stats?.diggCount ?? item.statsV2?.diggCount);
    const plays = formatCompactCount(item.stats?.playCount ?? item.statsV2?.playCount);
    const stats = [plays ? `${plays} views` : '', likes ? `♥ ${likes}` : ''].filter(Boolean).join(' · ');

    cards.push({
      id,
      platform: 'tiktok',
      title: caption,
      author: authorName,
      authorHandle: handle,
      authorUrl: `https://www.tiktok.com/@${encodeURIComponent(handle)}`,
      url: `https://www.tiktok.com/@${encodeURIComponent(handle)}/video/${encodeURIComponent(id)}`,
      thumbnail: thumb,
      videoUrl: videoUrl || undefined,
      stats: stats || undefined,
      isVideo: true,
    });

    if (cards.length >= limit) break;
  }
  return cards;
}

// Lightweight Headless Chromium cache & singleflight runner for JS-heavy social feeds
interface HeadlessCaptureResult {
  cards: SocialMediaCard[];
  videoSrc: string;
  pageTitle: string;
  capturedAt: number;
}

const HEADLESS_SOCIAL_CACHE = new Map<string, HeadlessCaptureResult>();
const HEADLESS_INFLIGHT = new Map<string, Promise<HeadlessCaptureResult | null>>();

export async function extractTikTokViaHeadless(targetUrl: string): Promise<HeadlessCaptureResult | null> {
  const cached = HEADLESS_SOCIAL_CACHE.get(targetUrl);
  if (cached && Date.now() - cached.capturedAt < 5 * 60 * 1000) {
    return cached;
  }
  const existing = HEADLESS_INFLIGHT.get(targetUrl);
  if (existing) return existing;

  const job = (async (): Promise<HeadlessCaptureResult | null> => {
    const exe = findChromiumExecutable();
    if (!exe) return null;

    let proc: ChildProcess | null = null;
    let ws: WebSocket | null = null;
    try {
      proc = spawn(
        exe,
        [
          '--headless=new',
          '--no-sandbox',
          '--disable-gpu',
          '--disable-dev-shm-usage',
          '--incognito',
          '--remote-debugging-port=0',
          '--disable-blink-features=AutomationControlled',
          'about:blank',
        ],
        { stdio: ['ignore', 'ignore', 'pipe'] }
      );
      const childProc = proc;
      const wsEndpoint = await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Chrome launch timeout')), 7000);
        let stderr = '';
        childProc.stderr?.on('data', (chunk: Buffer) => {
          stderr += chunk.toString('utf8');
          const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/i);
          if (m?.[1]) {
            clearTimeout(timer);
            resolve(m[1]);
          }
        });
        childProc.once('exit', () => {
          clearTimeout(timer);
          reject(new Error('Chrome exited early'));
        });
      });

      const listUrl = wsEndpoint.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '/json/list');
      const targets: any[] = await fetch(listUrl, { signal: AbortSignal.timeout(3000) }).then((r) => r.json());
      const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl) || targets[0];
      if (!pageTarget?.webSocketDebuggerUrl) return null;

      ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('CDP WS timeout')), 4000);
        ws!.once('open', () => {
          clearTimeout(t);
          resolve();
        });
        ws!.once('error', reject);
      });

      let cmdId = 1;
      const sendCdp = (method: string, params: Record<string, unknown> = {}) =>
        new Promise<any>((resolve, reject) => {
          const id = cmdId++;
          const timer = setTimeout(() => {
            ws?.off('message', onMsg);
            reject(new Error(`CDP timeout: ${method}`));
          }, 8000);
          const onMsg = (buf: Buffer) => {
            try {
              const msg = JSON.parse(buf.toString('utf8'));
              if (msg.id === id) {
                clearTimeout(timer);
                ws?.off('message', onMsg);
                if (msg.error) reject(new Error(msg.error.message || method));
                else resolve(msg.result);
              }
            } catch {
              // ignore
            }
          };
          ws!.on('message', onMsg);
          ws!.send(JSON.stringify({ id, method, params }));
        });

      await sendCdp('Network.enable');
      await sendCdp('Page.enable');
      await sendCdp('Network.setUserAgentOverride', { userAgent: UA_DESKTOP });
      await sendCdp('Page.navigate', { url: targetUrl });

      // Wait briefly for hydration JSON & <video> element to populate
      let evalRes: any = null;
      for (let attempt = 0; attempt < 6; attempt++) {
        await new Promise((r) => setTimeout(r, attempt === 0 ? 1800 : 750));
        evalRes = await sendCdp('Runtime.evaluate', {
          returnByValue: true,
          expression: `(() => {
            const vid = document.querySelector('video');
            const vSrc = (vid && (vid.currentSrc || vid.src)) || '';
            const rehyd = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__')?.textContent || '';
            const cards = [];
            document.querySelectorAll('a[href*="/video/"]').forEach((a) => {
              const href = a.href || '';
              if (!href || cards.length >= 24) return;
              const img = a.querySelector('img');
              const txt = (a.innerText || (img && img.alt) || '').trim().slice(0, 140);
              cards.push({ url: href, thumb: img ? img.src : '', title: txt });
            });
            return { vSrc, rehyd, cards, title: document.title || '' };
          })()`,
        });
        const val = evalRes?.result?.value;
        if (val && (val.vSrc || (val.cards && val.cards.length >= 4) || val.rehyd.length > 5000)) {
          break;
        }
      }

      const data = evalRes?.result?.value || {};
      let parsedCards: SocialMediaCard[] = [];
      if (typeof data.rehyd === 'string' && data.rehyd) {
        try {
          parsedCards = extractTikTokCardsFromJson(JSON.parse(data.rehyd), 24);
        } catch {
          // ignore
        }
      }
      if (parsedCards.length === 0 && Array.isArray(data.cards)) {
        const seenUrls = new Set<string>();
        for (const c of data.cards) {
          if (!c.url || seenUrls.has(c.url)) continue;
          seenUrls.add(c.url);
          const vm = String(c.url).match(/\/@([^/]+)\/video\/(\d+)/);
          const handle = vm?.[1] || 'creator';
          const id = vm?.[2] || String(seenUrls.size);
          parsedCards.push({
            id,
            platform: 'tiktok',
            title: c.title || `TikTok @${handle}`,
            author: `@${handle}`,
            authorHandle: handle,
            authorUrl: `https://www.tiktok.com/@${encodeURIComponent(handle)}`,
            url: c.url,
            thumbnail: c.thumb || '',
            isVideo: true,
          });
        }
      }

      const result: HeadlessCaptureResult = {
        cards: parsedCards,
        videoSrc: typeof data.vSrc === 'string' && data.vSrc.startsWith('http') ? data.vSrc : '',
        pageTitle: String(data.title || 'TikTok'),
        capturedAt: Date.now(),
      };
      if (HEADLESS_SOCIAL_CACHE.size > 40) {
        const oldest = HEADLESS_SOCIAL_CACHE.keys().next().value;
        if (oldest) HEADLESS_SOCIAL_CACHE.delete(oldest);
      }
      HEADLESS_SOCIAL_CACHE.set(targetUrl, result);
      return result;
    } catch {
      return null;
    } finally {
      try { ws?.close(); } catch {}
      try { proc?.kill('SIGKILL'); } catch {}
      HEADLESS_INFLIGHT.delete(targetUrl);
    }
  })();

  HEADLESS_INFLIGHT.set(targetUrl, job);
  return job;
}

// =========================================================================
// INSTAGRAM /embed/captioned/ & PUBLIC DISCOVERY EXTRACTOR
// =========================================================================

export function extractInstagramEmbedMedia(html: string, fallbackShortcode = ''): InstagramEmbedMedia {
  let authorHandle = '';
  let authorName = '';
  let avatarUrl = '';
  let caption = '';
  let videoUrl = '';
  const imageSet = new Set<string>();
  let likesText = '';

  const userMatch = html.match(/"owner":\{"id":"[^"]+","username":"([^"]+)"/);
  if (userMatch?.[1]) authorHandle = unescapeJsonString(userMatch[1]);
  if (!authorHandle) {
    const hMatch =
      html.match(/class="UsernameText"[^>]*>([^<]+)</i) ||
      html.match(/class="HeaderText"[\s\S]*?<a[^>]*href=["']https?:\/\/(?:www\.)?instagram\.com\/([a-zA-Z0-9._]{2,30})\/?["']/i) ||
      html.match(/@([a-zA-Z0-9._]{2,30})/);
    if (hMatch?.[1]) authorHandle = hMatch[1].trim();
  }

  const nameMatch = html.match(/"full_name":"([^"]*)"/);
  if (nameMatch?.[1]) authorName = unescapeJsonString(nameMatch[1]);

  const vidMatches = [
    ...html.matchAll(/"video_url"\s*:\s*"([^"]+)"/g),
    ...html.matchAll(/<video\b[^>]*\bsrc=["']([^"']+)["']/gi),
    ...html.matchAll(/<source\b[^>]*\bsrc=["']([^"']+\.mp4[^"']*)["']/gi),
  ];
  for (const vm of vidMatches) {
    const clean = unescapeJsonString(vm[1] || '');
    if (clean.startsWith('http')) {
      videoUrl = clean;
      break;
    }
  }

  const dispMatches = [
    ...html.matchAll(/"display_url"\s*:\s*"([^"]+)"/g),
    ...html.matchAll(/class="EmbeddedMediaImage"[^>]*\bsrc=["']([^"']+)["']/gi),
    ...html.matchAll(/<img\b[^>]*\bclass=["'][^"']*EmbeddedMediaImage[^"']*["'][^>]*\bsrc=["']([^"']+)["']/gi),
  ];
  for (const dm of dispMatches) {
    const clean = unescapeJsonString(dm[1] || '');
    if (clean.startsWith('http')) imageSet.add(clean);
  }

  // Grab high-res cdninstagram / fbcdn images inside embed HTML if display_url missed
  if (imageSet.size === 0) {
    for (const im of html.matchAll(/<img\b[^>]*\bsrc=["'](https?:\/\/[^"']*(?:cdninstagram|fbcdn)[^"']+)["']/gi)) {
      const u = unescapeJsonString(im[1] || '');
      if (u && !/s150x150|profile_pic/i.test(u)) imageSet.add(u);
    }
  }

  const avatarMatch =
    html.match(/"profile_pic_url"\s*:\s*"([^"]+)"/) ||
    html.match(/class="Avatar"[^>]*>[\s\S]*?<img[^>]*src=["']([^"']+)["']/i);
  if (avatarMatch?.[1]) {
    avatarUrl = unescapeJsonString(avatarMatch[1]);
  }

  const capMatch =
    html.match(/"edge_media_to_caption":\{"edges":\[\{"node":\{"text":"([^"]*)"/) ||
    html.match(/class="Caption"[^>]*>([\s\S]*?)<\/div>/i);
  if (capMatch?.[1]) {
    caption = capMatch[0].includes('Caption')
      ? decodeXmlEntities(capMatch[1]).replace(new RegExp(`^${authorHandle}\\s*`, 'i'), '').trim()
      : unescapeJsonString(capMatch[1]);
  }

  const likeMatch = html.match(/(\d[\d,.]*[KMB]?)\s+likes/i);
  if (likeMatch?.[1]) likesText = `${likeMatch[1]} likes`;

  return {
    shortcode: fallbackShortcode,
    authorHandle: authorHandle || 'instagram',
    authorName: authorName || authorHandle || 'Instagram',
    avatarUrl,
    caption: caption.slice(0, 600),
    videoUrl,
    imageUrls: Array.from(imageSet),
    likesText,
  };
}

// =========================================================================
// FACEBOOK /plugins/video.php & /plugins/post.php EXTRACTOR
// =========================================================================

export function extractFacebookPluginMedia(html: string, sourceUrl = ''): FacebookPluginMedia {
  let hdUrl = '';
  let sdUrl = '';
  let thumbnailUrl = '';
  let author = '';
  let caption = '';
  let title = '';
  const images = new Set<string>();

  const pickJsonField = (keys: string[]): string => {
    for (const key of keys) {
      const rx = new RegExp(`"${key}"\\s*:\\s*"([^"]+)"`, 'i');
      const m = html.match(rx);
      if (m?.[1]) {
        const cleaned = unescapeJsonString(m[1]);
        if (cleaned.startsWith('http')) return cleaned;
      }
    }
    return '';
  };

  hdUrl = pickJsonField([
    'playable_url_quality_hd',
    'browser_native_hd_url',
    'hd_src_no_ratelimit',
    'hd_src',
  ]);
  sdUrl = pickJsonField([
    'playable_url',
    'browser_native_sd_url',
    'sd_src_no_ratelimit',
    'sd_src',
  ]);

  if (!sdUrl && !hdUrl) {
    const videoTagMatch =
      html.match(/<video\b[^>]*\bsrc=["']([^"']+)["']/i) ||
      html.match(/<source\b[^>]*\bsrc=["']([^"']+)["']/i);
    if (videoTagMatch?.[1]) {
      const candidate = unescapeJsonString(videoTagMatch[1]);
      if (candidate.startsWith('http')) sdUrl = candidate;
    }
  }

  thumbnailUrl = pickJsonField(['preferred_thumbnail_image', 'thumbnailImage', 'uri', 'poster']);
  if (!thumbnailUrl) {
    const thumbImg = html.match(/<img\b[^>]*\bsrc=["'](https?:\/\/[^"']*(?:fbcdn|fbsbx)[^"']+)["']/i);
    if (thumbImg?.[1]) thumbnailUrl = unescapeJsonString(thumbImg[1]);
  }

  for (const im of html.matchAll(/<img\b[^>]*\bsrc=["'](https?:\/\/[^"']*fbcdn[^"']+)["']/gi)) {
    const src = unescapeJsonString(im[1] || '');
    if (src && !/emoji\.php|rsrc\.php|safe_image\.php/i.test(src)) {
      images.add(src);
    }
  }

  const authorMatch =
    html.match(/<a\b[^>]*class="[^"]*_58cn[^"]*"[^>]*>([\s\S]*?)<\/a>/i) ||
    html.match(/<span[^>]*class="[^"]*fwb[^"]*"[^>]*>([\s\S]*?)<\/span>/i) ||
    html.match(/"owner_name"\s*:\s*"([^"]+)"/i);
  if (authorMatch?.[1]) {
    author = decodeXmlEntities(unescapeJsonString(authorMatch[1]));
  }

  const msgMatch =
    html.match(/data-testid="post_message"[^>]*>([\s\S]*?)<\/div>/i) ||
    html.match(/<div[^>]*class="[^"]*userContent[^"]*"[^>]*>([\s\S]*?)<\/div>/i) ||
    html.match(/<meta[^>]*property="og:description"[^>]*content="([^"]+)"/i);
  if (msgMatch?.[1]) {
    caption = decodeXmlEntities(msgMatch[1]).slice(0, 600);
  }

  const titleMatch =
    html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) ||
    html.match(/<meta[^>]*property="og:title"[^>]*content="([^"]+)"/i);
  if (titleMatch?.[1]) {
    title = decodeXmlEntities(titleMatch[1]).replace(/\s*\|\s*Facebook$/i, '').trim();
  }

  return {
    title: title || caption.slice(0, 80) || 'Facebook Video',
    author: author || 'Facebook',
    caption,
    hdUrl,
    sdUrl,
    thumbnailUrl: thumbnailUrl || Array.from(images)[0] || '',
    images: Array.from(images),
    sourceUrl,
  };
}

// =========================================================================
// LIVE SEARCH INDEX DISCOVERY (bypassing login walls cleanly)
// =========================================================================

async function fetchBingSearchHits(query: string, fetcher: SocialUpstreamFetcher): Promise<WebHit[]> {
  try {
    const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&cc=US&setlang=en-US`;
    const res = await fetcher(url, {
      timeoutMs: 7000,
      headers: {
        'User-Agent': UA_DESKTOP,
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      },
    });
    const html = await res.text();
    const hits: WebHit[] = [];
    const seen = new Set<string>();
    parseBingHtmlResults(html, (rawTitle, rawUrl, snippet) => {
      const cleanUrl = unwrapTrackingRedirectUrl(rawUrl);
      if (!cleanUrl || seen.has(cleanUrl)) return;
      seen.add(cleanUrl);
      try {
        const u = new URL(cleanUrl);
        hits.push({
          title: rawTitle,
          url: u.href,
          snippet,
          host: u.hostname,
          displayPath: u.pathname,
        });
      } catch {
        // ignore invalid URLs
      }
    });
    return hits;
  } catch {
    return [];
  }
}

// =========================================================================
// SHARED DARK UI SHELL RENDERER
// =========================================================================

function renderSocialShell(opts: {
  platform: SocialPlatform;
  pageTitle: string;
  query?: string;
  bodyHtml: string;
}): string {
  const palette: Record<SocialPlatform, { badge: string; accent: string; actionBase: string; placeholder: string }> = {
    tiktok: {
      badge: 'TikTok · Proxied',
      accent: '#fe2c55',
      actionBase: 'https://www.tiktok.com/search',
      placeholder: 'Search TikTok @users, tags, or videos...',
    },
    instagram: {
      badge: 'Instagram · Proxied',
      accent: '#e1306c',
      actionBase: 'https://www.instagram.com/explore/',
      placeholder: 'Search Instagram @username or keyword...',
    },
    facebook: {
      badge: 'Facebook · Proxied',
      accent: '#1877f2',
      actionBase: 'https://www.facebook.com/watch/',
      placeholder: 'Search Facebook videos, Reels, or pages...',
    },
  };
  const cfg = palette[opts.platform];
  const navChips: Record<SocialPlatform, Array<{ label: string; href: string }>> = {
    tiktok: [
      { label: 'Explore', href: 'https://www.tiktok.com/explore' },
      { label: 'Trending', href: 'https://www.tiktok.com/search?q=trending' },
      { label: 'Gaming', href: 'https://www.tiktok.com/search?q=gaming' },
      { label: 'Comedy', href: 'https://www.tiktok.com/search?q=comedy' },
      { label: 'Music', href: 'https://www.tiktok.com/search?q=music' },
      { label: 'Sports', href: 'https://www.tiktok.com/search?q=sports' },
    ],
    instagram: [
      { label: 'Explore', href: 'https://www.instagram.com/explore/' },
      { label: 'Reels', href: 'https://www.instagram.com/explore/?q=trending+reels' },
      { label: 'Photography', href: 'https://www.instagram.com/explore/?q=photography' },
      { label: 'Sports', href: 'https://www.instagram.com/explore/?q=sports+highlights' },
      { label: 'Music', href: 'https://www.instagram.com/explore/?q=music' },
    ],
    facebook: [
      { label: 'Watch Home', href: 'https://www.facebook.com/watch/' },
      { label: 'Reels', href: 'https://www.facebook.com/watch/?q=trending+reels' },
      { label: 'Gaming', href: 'https://www.facebook.com/watch/?q=gaming+clips' },
      { label: 'Sports', href: 'https://www.facebook.com/watch/?q=sports+highlights' },
      { label: 'News', href: 'https://www.facebook.com/watch/?q=world+news' },
    ],
  };

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escHtml(opts.pageTitle)}</title>
  <style>
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #0b0e14; color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    a { color: inherit; text-decoration: none; }
    .sc-head { position: sticky; top: 0; z-index: 50; background: rgba(11,14,20,0.96); backdrop-filter: blur(12px); border-bottom: 1px solid #1e2638; padding: 10px 18px; }
    .sc-head-row { max-width: 1360px; margin: 0 auto; display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
    .sc-logo { display: inline-flex; align-items: center; gap: 8px; font-weight: 800; font-size: 16px; color: #fff; white-space: nowrap; }
    .sc-dot { width: 10px; height: 10px; border-radius: 999px; background: ${cfg.accent}; box-shadow: 0 0 12px ${cfg.accent}; }
    .sc-form { flex: 1; min-width: 220px; max-width: 560px; display: flex; }
    .sc-input { flex: 1; min-width: 0; background: #141925; border: 1px solid #2b3448; border-right: 0; color: #f8fafc; padding: 8px 14px; border-radius: 999px 0 0 999px; font-size: 13.5px; outline: none; }
    .sc-input:focus { border-color: ${cfg.accent}; }
    .sc-btn { background: #1e2638; border: 1px solid #2b3448; color: #e2e8f0; padding: 8px 16px; border-radius: 0 999px 999px 0; cursor: pointer; font-weight: 600; font-size: 13px; }
    .sc-btn:hover { background: #29334b; }
    .sc-badge { margin-left: auto; font-size: 11px; color: #34d399; background: rgba(16,185,129,0.12); border: 1px solid rgba(16,185,129,0.28); padding: 4px 10px; border-radius: 999px; white-space: nowrap; }
    .sc-chips { max-width: 1360px; margin: 10px auto 0; display: flex; gap: 8px; overflow-x: auto; padding-bottom: 2px; }
    .sc-chip { background: #181e2c; border: 1px solid #262f44; color: #cbd5e1; padding: 5px 12px; border-radius: 999px; font-size: 12.5px; white-space: nowrap; font-weight: 500; }
    .sc-chip:hover { background: #242d40; color: #fff; }
    .sc-main { max-width: 1360px; margin: 0 auto; padding: 18px; }
    .sc-stage { display: grid; grid-template-columns: minmax(0, 440px) minmax(0, 1fr); gap: 22px; margin-bottom: 26px; align-items: start; }
    .sc-stage.wide { grid-template-columns: minmax(0, 1fr) 360px; }
    @media (max-width: 920px) { .sc-stage, .sc-stage.wide { grid-template-columns: 1fr; } }
    .sc-player { background: #000; border: 1px solid #232c3f; border-radius: 16px; overflow: hidden; aspect-ratio: 9 / 16; max-height: 78vh; width: 100%; display: flex; align-items: center; justify-content: center; position: relative; }
    .sc-player.landscape { aspect-ratio: 16 / 9; max-height: 74vh; }
    .sc-player video, .sc-player img.main-img { width: 100%; height: 100%; object-fit: contain; display: block; background: #000; }
    .sc-meta { background: #131823; border: 1px solid #232c3f; border-radius: 14px; padding: 18px; }
    .sc-title { font-size: 18px; font-weight: 700; margin: 0 0 10px; line-height: 1.35; }
    .sc-author { display: inline-flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 600; color: #e2e8f0; margin-bottom: 10px; }
    .sc-author img { width: 28px; height: 28px; border-radius: 999px; object-fit: cover; }
    .sc-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
    .sc-action-btn { background: #1e2638; border: 1px solid #334155; color: #f8fafc; padding: 7px 14px; border-radius: 8px; font-size: 12.5px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
    .sc-action-btn.primary { background: ${cfg.accent}; border-color: ${cfg.accent}; }
    .sc-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 16px; }
    .sc-card { background: #131823; border: 1px solid #232c3f; border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; transition: transform .15s, border-color .15s; }
    .sc-card:hover { transform: translateY(-2px); border-color: #3b4b6b; }
    .sc-thumb { position: relative; aspect-ratio: 9 / 12; background: #192132; overflow: hidden; display: flex; align-items: center; justify-content: center; }
    .sc-thumb.wide { aspect-ratio: 16 / 9; }
    .sc-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .sc-pill { position: absolute; bottom: 8px; right: 8px; background: rgba(0,0,0,0.78); color: #fff; font-size: 11px; font-weight: 600; padding: 2px 7px; border-radius: 6px; }
    .sc-cbody { padding: 11px 12px; display: flex; flex-direction: column; gap: 5px; }
    .sc-ctitle { font-size: 13.5px; font-weight: 600; color: #f8fafc; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.35; }
    .sc-csub { font-size: 12px; color: #94a3b8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sc-carousel-nav { position: absolute; inset: auto 12px 14px 12px; display: flex; justify-content: space-between; pointer-events: none; z-index: 4; }
    .sc-carousel-nav button { pointer-events: auto; background: rgba(15,23,42,0.85); color: #fff; border: 1px solid #334155; border-radius: 999px; padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer; }
  </style>
</head>
<body>
  <header class="sc-head">
    <div class="sc-head-row">
      <a class="sc-logo" href="${escHtml(navChips[opts.platform][0].href)}">
        <span class="sc-dot"></span>
        <span>${escHtml(opts.platform.charAt(0).toUpperCase() + opts.platform.slice(1))}</span>
      </a>
      <form class="sc-form" method="GET" action="${escHtml(cfg.actionBase)}">
        <input class="sc-input" type="text" name="q" value="${escHtml(opts.query || '')}" placeholder="${escHtml(cfg.placeholder)}" autocomplete="off" />
        <button class="sc-btn" type="submit">Go</button>
      </form>
      <span class="sc-badge">CORS Proxy · Zero Direct Connections</span>
    </div>
    <nav class="sc-chips">
      ${navChips[opts.platform].map((c) => `<a class="sc-chip" href="${escHtml(c.href)}">${escHtml(c.label)}</a>`).join('')}
    </nav>
  </header>
  <main class="sc-main">
    ${opts.bodyHtml}
  </main>
  <script>
    (function(){
      var chrBtns = document.querySelectorAll('.sc-chr-btn');
      for (var ci = 0; ci < chrBtns.length; ci++) {
        (function(btn){
          btn.addEventListener('click', function(){
            var target = btn.getAttribute('data-url') || location.href;
            try {
              if (window.parent && window.parent !== window) {
                window.parent.postMessage({ type: 'ws_switch_chromium', url: target }, '*');
              }
            } catch (e) {}
          });
        })(chrBtns[ci]);
      }
      var imgsJson = document.getElementById('scCarouselData');
      var mainImg = document.getElementById('scCarouselImg');
      var counter = document.getElementById('scCarouselCounter');
      if (imgsJson && mainImg) {
        try {
          var list = JSON.parse(imgsJson.textContent || '[]');
          var idx = 0;
          var syncImg = function() {
            if (!list.length) return;
            mainImg.src = list[idx];
            if (counter) counter.textContent = (idx + 1) + ' / ' + list.length;
          };
          var prevB = document.getElementById('scPrevImg');
          var nextB = document.getElementById('scNextImg');
          if (prevB) prevB.addEventListener('click', function(){ idx = (idx - 1 + list.length) % list.length; syncImg(); });
          if (nextB) nextB.addEventListener('click', function(){ idx = (idx + 1) % list.length; syncImg(); });
        } catch (e) {}
      }
    })();
  </script>
</body>
</html>`;
}

function renderMediaCardsGrid(cards: SocialMediaCard[], wide = false): string {
  if (!cards.length) {
    return '<div style="padding:28px;text-align:center;color:#94a3b8;background:#131823;border:1px solid #232c3f;border-radius:12px;">No public posts loaded for this query yet. Try searching another @handle or keyword above.</div>';
  }
  return `<div class="sc-grid">${cards
    .map(
      (c) => `<a class="sc-card" href="${escHtml(c.url)}">
        <div class="sc-thumb${wide ? ' wide' : ''}">
          ${
            c.thumbnail
              ? `<img src="${escHtml(c.thumbnail)}" alt="${escHtml(c.title)}" loading="lazy" />`
              : `<div style="padding:14px;text-align:center;font-size:12px;color:#94a3b8;font-weight:600;">${escHtml(c.platform.toUpperCase())} Media</div>`
          }
          ${c.isVideo ? `<span class="sc-pill">▶ Video</span>` : ''}
        </div>
        <div class="sc-cbody">
          <div class="sc-ctitle">${escHtml(c.title)}</div>
          <div class="sc-csub">${escHtml(c.author || c.authorHandle)}</div>
          ${c.stats ? `<div class="sc-csub">${escHtml(c.stats)}</div>` : ''}
        </div>
      </a>`
    )
    .join('')}</div>`;
}

// =========================================================================
// MAIN PLATFORM HANDLERS
// =========================================================================

async function buildTikTokProxyHtml(
  targetUrl: URL,
  fetcher: SocialUpstreamFetcher,
  useHeadlessFallback: boolean
): Promise<{ html: string; finalUrl: string; status: number }> {
  let activeUrl = targetUrl.href;
  const host = targetUrl.hostname.replace(/^www\./, '').toLowerCase();
  let ssrHtml = '';
  let status = 200;

  try {
    const res = await fetcher(activeUrl, {
      timeoutMs: 11000,
      headers: {
        'User-Agent': UA_DESKTOP,
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
        Referer: 'https://www.tiktok.com/',
      },
    });
    activeUrl = res.finalUrl || activeUrl;
    status = res.status;
    ssrHtml = await res.text();
  } catch {
    ssrHtml = '';
  }

  const parsedActive = new URL(activeUrl);
  if (host === 'vm.tiktok.com' || host === 'vt.tiktok.com') {
    activeUrl = parsedActive.href;
  }

  const query = (parsedActive.searchParams.get('q') || '').trim();
  if (query.startsWith('@')) {
    const profileHandle = query.slice(1).split(/\s+/)[0];
    if (profileHandle) {
      return buildTikTokProxyHtml(
        new URL(`https://www.tiktok.com/@${encodeURIComponent(profileHandle)}`),
        fetcher,
        useHeadlessFallback
      );
    }
  }

  const rehydJson = ssrHtml ? extractTikTokJsonData(ssrHtml) : null;
  let cards = extractTikTokCardsFromJson(rehydJson, 28);
  const videoMatch = parsedActive.pathname.match(/\/video\/(\d+)/);
  const targetVideoId = videoMatch?.[1] || '';

  let featured = targetVideoId
    ? cards.find((c) => c.id === targetVideoId) || cards[0] || null
    : null;

  // If SSR JSON lacked playable MP4 or returned empty, run headless capture when allowed
  if (
    useHeadlessFallback &&
    ((targetVideoId && (!featured || !featured.videoUrl)) || (!targetVideoId && cards.length === 0))
  ) {
    const capture = await extractTikTokViaHeadless(activeUrl);
    if (capture) {
      if (capture.videoSrc && featured) {
        featured.videoUrl = capture.videoSrc;
      } else if (capture.videoSrc && targetVideoId) {
        featured = {
          id: targetVideoId,
          platform: 'tiktok',
          title: capture.pageTitle || 'TikTok Video',
          author: 'TikTok Creator',
          authorHandle: 'tiktok',
          authorUrl: 'https://www.tiktok.com/explore',
          url: activeUrl,
          thumbnail: '',
          videoUrl: capture.videoSrc,
          isVideo: true,
        };
      }
      if (capture.cards.length > 0) {
        const seenIds = new Set(cards.map((c) => c.id));
        cards = [...cards, ...capture.cards.filter((c) => !seenIds.has(c.id))].slice(0, 28);
      }
    }
  }

  // Always populate clean TikTok search/discover hits via Bing when sparse so zero blank pages
  if (cards.length < 4) {
    const bingQuery = query
      ? `site:tiktok.com "${query}"`
      : parsedActive.pathname.startsWith('/@')
        ? `site:tiktok.com/${parsedActive.pathname.split('/').filter(Boolean)[0]}`
        : 'site:tiktok.com/video trending';
    const hits = await fetchBingSearchHits(bingQuery, fetcher);
    const seen = new Set(cards.map((c) => c.url));
    for (const h of hits) {
      const m = h.url.match(/tiktok\.com\/@([^/]+)\/video\/(\d+)/);
      const handle = m?.[1] || h.url.match(/tiktok\.com\/@([^/?#]+)/)?.[1] || 'tiktok';
      const id = m?.[2] || h.url;
      if (seen.has(h.url)) continue;
      seen.add(h.url);
      cards.push({
        id,
        platform: 'tiktok',
        title: h.title || h.snippet || `TikTok @${handle}`,
        author: `@${handle}`,
        authorHandle: handle,
        authorUrl: `https://www.tiktok.com/@${encodeURIComponent(handle)}`,
        url: h.url,
        thumbnail: '',
        stats: h.snippet.slice(0, 80),
        isVideo: Boolean(m?.[2]),
      });
    }
  }

  let bodyHtml = '';
  if (targetVideoId || featured?.videoUrl) {
    const main = featured || {
      id: targetVideoId,
      platform: 'tiktok' as const,
      title: 'TikTok Video',
      author: 'TikTok Creator',
      authorHandle: 'tiktok',
      authorUrl: 'https://www.tiktok.com/explore',
      url: activeUrl,
      thumbnail: '',
      videoUrl: '',
      isVideo: true,
    };
    const otherCards = cards.filter((c) => c.id !== main.id).slice(0, 12);
    bodyHtml = `
      <section class="sc-stage">
        <div class="sc-player">
          ${
            main.videoUrl
              ? `<video id="socialMainVideo" controls autoplay playsinline loop preload="metadata"${main.thumbnail ? ` poster="${escHtml(main.thumbnail)}"` : ''} src="${escHtml(main.videoUrl)}"></video>`
              : `<div style="padding:24px;text-align:center;">
                   ${main.thumbnail ? `<img src="${escHtml(main.thumbnail)}" alt="" style="max-height:280px;border-radius:10px;margin-bottom:14px;" />` : ''}
                   <div style="font-size:14px;font-weight:700;margin-bottom:6px;">${escHtml(main.title)}</div>
                   <div style="font-size:12px;color:#94a3b8;margin-bottom:14px;">Video loaded in metadata preview mode.</div>
                   <button type="button" class="sc-action-btn primary sc-chr-btn" data-url="${escHtml(activeUrl)}">Open Live in Chromium 155</button>
                 </div>`
          }
        </div>
        <div class="sc-meta">
          <h1 class="sc-title">${escHtml(main.title)}</h1>
          <a class="sc-author" href="${escHtml(main.authorUrl)}">@${escHtml(main.authorHandle)} · ${escHtml(main.author)}</a>
          ${main.stats ? `<div style="font-size:13px;color:#94a3b8;margin-bottom:10px;">${escHtml(main.stats)}</div>` : ''}
          <div class="sc-actions">
            <a class="sc-action-btn" href="${escHtml(main.authorUrl)}">View Creator →</a>
            <button type="button" class="sc-action-btn sc-chr-btn" data-url="${escHtml(activeUrl)}">Open in Chromium 155</button>
          </div>
          ${otherCards.length ? `<h3 style="margin:20px 0 12px;font-size:14px;color:#cbd5e1;">More TikToks</h3>${renderMediaCardsGrid(otherCards.slice(0, 6))}` : ''}
        </div>
      </section>`;
  } else {
    const heading = query
      ? `TikTok search: ${query}`
      : parsedActive.pathname.startsWith('/@')
        ? `Creator ${parsedActive.pathname.split('/').filter(Boolean)[0]}`
        : 'TikTok Explore & Trending';
    bodyHtml = `<h2 style="margin:0 0 14px;font-size:18px;">${escHtml(heading)}</h2>${renderMediaCardsGrid(cards)}`;
  }

  return {
    html: renderSocialShell({
      platform: 'tiktok',
      pageTitle: featured ? `${featured.title.slice(0, 50)} - TikTok` : 'TikTok - Proxied',
      query,
      bodyHtml,
    }),
    finalUrl: activeUrl,
    status: status >= 400 ? 200 : status,
  };
}

async function buildInstagramProxyHtml(
  targetUrl: URL,
  fetcher: SocialUpstreamFetcher
): Promise<{ html: string; finalUrl: string; status: number }> {
  let effectiveUrl = targetUrl.href;
  const pathname = targetUrl.pathname;

  // Never land on /accounts/login/: redirect cleanly to target `next` path or /explore/
  if (pathname.startsWith('/accounts/login')) {
    const nextPath = targetUrl.searchParams.get('next');
    effectiveUrl =
      nextPath && nextPath.startsWith('/')
        ? `https://www.instagram.com${nextPath}`
        : 'https://www.instagram.com/explore/';
  }

  const active = new URL(effectiveUrl);
  const query = (active.searchParams.get('q') || '').trim();
  const postMatch = active.pathname.match(/^\/(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i);

  // 1. Direct Post / Reel viewer via /embed/captioned/ (returns 200 OK without login wall!)
  if (postMatch?.[2]) {
    const kind = postMatch[1].toLowerCase() === 'p' ? 'p' : 'reel';
    const shortcode = postMatch[2];
    const embedUrl = `https://www.instagram.com/${kind}/${encodeURIComponent(shortcode)}/embed/captioned/`;
    const embedRes = await fetcher(embedUrl, {
      timeoutMs: 10000,
      headers: { 'User-Agent': UA_DESKTOP, Referer: 'https://www.instagram.com/' },
    });
    const embedHtml = await embedRes.text();
    const media = extractInstagramEmbedMedia(embedHtml, shortcode);

    const relatedHits = await fetchBingSearchHits(
      media.authorHandle !== 'instagram'
        ? `site:instagram.com "${media.authorHandle}" (reel OR /p/)`
        : 'site:instagram.com/reel trending',
      fetcher
    );
    const relatedCards: SocialMediaCard[] = relatedHits
      .filter((h) => !h.url.includes(shortcode))
      .slice(0, 8)
      .map((h, i) => ({
        id: `${i}`,
        platform: 'instagram',
        title: h.title || 'Instagram Post',
        author: h.host,
        authorHandle: media.authorHandle,
        authorUrl: `https://www.instagram.com/${encodeURIComponent(media.authorHandle)}/`,
        url: h.url,
        thumbnail: '',
        stats: h.snippet.slice(0, 70),
        isVideo: /\/reel\//i.test(h.url),
      }));

    const hasCarousel = media.imageUrls.length > 1;
    const stageHtml = media.videoUrl
      ? `<video id="socialMainVideo" controls autoplay playsinline loop preload="metadata"${media.imageUrls[0] ? ` poster="${escHtml(media.imageUrls[0])}"` : ''} src="${escHtml(media.videoUrl)}"></video>`
      : media.imageUrls.length > 0
        ? `<img id="scCarouselImg" class="main-img" src="${escHtml(media.imageUrls[0])}" alt="${escHtml(media.caption)}" />
           ${
             hasCarousel
               ? `<script id="scCarouselData" type="application/json">${JSON.stringify(media.imageUrls)}</script>
                  <div class="sc-carousel-nav">
                    <button type="button" id="scPrevImg">← Prev</button>
                    <span id="scCarouselCounter" style="background:rgba(15,23,42,0.85);padding:5px 10px;border-radius:999px;font-size:12px;">1 / ${media.imageUrls.length}</span>
                    <button type="button" id="scNextImg">Next →</button>
                  </div>`
               : ''
           }`
        : `<div style="padding:24px;text-align:center;">
             <div style="font-size:14px;font-weight:700;margin-bottom:8px;">Instagram ${kind === 'reel' ? 'Reel' : 'Post'} (${escHtml(shortcode)})</div>
             <button type="button" class="sc-action-btn primary sc-chr-btn" data-url="${escHtml(active.href)}">Open Live in Chromium 155</button>
           </div>`;

    const bodyHtml = `
      <section class="sc-stage">
        <div class="sc-player">${stageHtml}</div>
        <div class="sc-meta">
          <a class="sc-author" href="https://www.instagram.com/${encodeURIComponent(media.authorHandle)}/">
            ${media.avatarUrl ? `<img src="${escHtml(media.avatarUrl)}" alt="" />` : ''}
            <span>@${escHtml(media.authorHandle)}${media.authorName && media.authorName !== media.authorHandle ? ` · ${escHtml(media.authorName)}` : ''}</span>
          </a>
          <p style="font-size:14px;line-height:1.5;color:#cbd5e1;white-space:pre-wrap;margin:6px 0 12px;">${escHtml(media.caption || 'Instagram media proxied privately through CORS tunnel.')}</p>
          ${media.likesText ? `<div style="font-size:12.5px;color:#f472b6;font-weight:600;">♥ ${escHtml(media.likesText)}</div>` : ''}
          <div class="sc-actions">
            <a class="sc-action-btn" href="https://www.instagram.com/${encodeURIComponent(media.authorHandle)}/">View Profile →</a>
            <button type="button" class="sc-action-btn sc-chr-btn" data-url="${escHtml(active.href)}">Open in Chromium 155</button>
          </div>
          ${relatedCards.length ? `<h3 style="margin:20px 0 10px;font-size:14px;color:#cbd5e1;">More Instagram Posts</h3>${renderMediaCardsGrid(relatedCards.slice(0, 6))}` : ''}
        </div>
      </section>`;

    return {
      html: renderSocialShell({
        platform: 'instagram',
        pageTitle: `@${media.authorHandle} on Instagram`,
        bodyHtml,
      }),
      finalUrl: active.href,
      status: 200,
    };
  }

  // 2. Profile / Explore / Search: discover public /p/ and /reel/ shortcodes via search & hydrate top 8 embeds!
  const profileMatch = active.pathname.match(/^\/([a-zA-Z0-9._]{2,30})\/?$/);
  const profileUser =
    profileMatch && !['explore', 'reels', 'accounts', 'direct', 'stories'].includes(profileMatch[1].toLowerCase())
      ? profileMatch[1]
      : '';

  const searchTerms = query
    ? `site:instagram.com "${query}" (reel OR /p/)`
    : profileUser
      ? `site:instagram.com/${profileUser}/ OR site:instagram.com/reel "${profileUser}"`
      : 'site:instagram.com/reel OR site:instagram.com/p';

  const hits = await fetchBingSearchHits(searchTerms, fetcher);
  const shortcodeEntries: Array<{ code: string; kind: 'p' | 'reel'; url: string; fallbackTitle: string }> = [];
  const seenCodes = new Set<string>();
  const linkCards: SocialMediaCard[] = [];

  for (const h of hits) {
    const cm = h.url.match(/instagram\.com\/(?:[^/]+\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i);
    if (cm?.[2] && !seenCodes.has(cm[2])) {
      seenCodes.add(cm[2]);
      shortcodeEntries.push({
        code: cm[2],
        kind: cm[1].toLowerCase() === 'p' ? 'p' : 'reel',
        url: `https://www.instagram.com/${cm[1].toLowerCase() === 'p' ? 'p' : 'reel'}/${cm[2]}/`,
        fallbackTitle: h.title,
      });
    } else {
      const um = h.url.match(/instagram\.com\/([a-zA-Z0-9._]{2,30})\/?$/);
      const uHandle = um?.[1] || profileUser || 'instagram';
      linkCards.push({
        id: h.url,
        platform: 'instagram',
        title: h.title || `@${uHandle}`,
        author: `@${uHandle}`,
        authorHandle: uHandle,
        authorUrl: `https://www.instagram.com/${encodeURIComponent(uHandle)}/`,
        url: h.url,
        thumbnail: '',
        stats: h.snippet.slice(0, 80),
      });
    }
  }

  const hydratedResults = await Promise.allSettled(
    shortcodeEntries.slice(0, 8).map(async (entry) => {
      const eRes = await fetcher(
        `https://www.instagram.com/${entry.kind}/${encodeURIComponent(entry.code)}/embed/captioned/`,
        { timeoutMs: 7000, headers: { 'User-Agent': UA_DESKTOP, Referer: 'https://www.instagram.com/' } }
      );
      const eHtml = await eRes.text();
      const parsed = extractInstagramEmbedMedia(eHtml, entry.code);
      return {
        id: entry.code,
        platform: 'instagram' as const,
        title: parsed.caption || entry.fallbackTitle || `Instagram ${entry.kind}`,
        author: `@${parsed.authorHandle}`,
        authorHandle: parsed.authorHandle,
        authorUrl: `https://www.instagram.com/${encodeURIComponent(parsed.authorHandle)}/`,
        url: entry.url,
        thumbnail: parsed.imageUrls[0] || '',
        videoUrl: parsed.videoUrl || undefined,
        stats: parsed.likesText || (parsed.videoUrl ? 'Reel Video' : 'Photo'),
        isVideo: Boolean(parsed.videoUrl || entry.kind === 'reel'),
      };
    })
  );

  const mediaCards: SocialMediaCard[] = [];
  for (const r of hydratedResults) {
    if (r.status === 'fulfilled') mediaCards.push(r.value);
  }
  const allCards = [...mediaCards, ...linkCards].slice(0, 24);
  const heading = query
    ? `Instagram search: ${query}`
    : profileUser
      ? `@${profileUser} on Instagram`
      : 'Instagram Explore (Proxied · No Login Wall)';

  return {
    html: renderSocialShell({
      platform: 'instagram',
      pageTitle: `${heading} - Instagram`,
      query,
      bodyHtml: `<h2 style="margin:0 0 14px;font-size:18px;">${escHtml(heading)}</h2>${renderMediaCardsGrid(allCards)}`,
    }),
    finalUrl: active.href,
    status: 200,
  };
}

async function buildFacebookProxyHtml(
  targetUrl: URL,
  fetcher: SocialUpstreamFetcher
): Promise<{ html: string; finalUrl: string; status: number }> {
  let effectiveUrl = targetUrl.href;
  const host = targetUrl.hostname.replace(/^www\./, '').toLowerCase();

  // Resolve fb.watch shortlinks first
  if (host === 'fb.watch' || host === 'fb.com') {
    try {
      const r = await fetcher(effectiveUrl, { timeoutMs: 8000, headers: { 'User-Agent': UA_DESKTOP } });
      if (r.finalUrl) effectiveUrl = r.finalUrl;
    } catch {
      // keep raw
    }
  }

  const active = new URL(effectiveUrl);
  if (active.pathname.startsWith('/login')) {
    const nextParam = active.searchParams.get('next');
    if (nextParam && nextParam.startsWith('http')) {
      effectiveUrl = nextParam;
    } else {
      effectiveUrl = 'https://www.facebook.com/watch/';
    }
  }

  const resolved = new URL(effectiveUrl);
  const query = (resolved.searchParams.get('q') || '').trim();
  const isVideoTarget =
    (resolved.pathname.startsWith('/watch') && resolved.searchParams.has('v')) ||
    resolved.pathname.includes('/videos/') ||
    resolved.pathname.startsWith('/reel/');
  const isPostTarget =
    resolved.pathname.includes('/posts/') ||
    resolved.pathname.includes('/photos/') ||
    resolved.pathname.includes('permalink.php') ||
    resolved.pathname.includes('story.php');

  // 1. Direct Video / Reel plugin proxy extraction
  if (isVideoTarget) {
    const pluginUrl = `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(resolved.href)}&show_text=true`;
    const pRes = await fetcher(pluginUrl, {
      timeoutMs: 10000,
      headers: { 'User-Agent': UA_DESKTOP, Referer: 'https://www.facebook.com/' },
    });
    const pHtml = await pRes.text();
    const media = extractFacebookPluginMedia(pHtml, resolved.href);
    const streamSrc = media.hdUrl || media.sdUrl;

    const relatedHits = await fetchBingSearchHits(
      media.author !== 'Facebook'
        ? `site:facebook.com "${media.author}" (watch OR reel OR videos)`
        : 'site:facebook.com/reel OR site:facebook.com/watch',
      fetcher
    );
    const relatedCards: SocialMediaCard[] = relatedHits
      .filter((h) => h.url !== resolved.href)
      .slice(0, 8)
      .map((h, i) => ({
        id: `${i}`,
        platform: 'facebook',
        title: h.title || 'Facebook Video',
        author: 'Facebook Watch',
        authorHandle: 'facebook',
        authorUrl: 'https://www.facebook.com/watch/',
        url: h.url,
        thumbnail: '',
        stats: h.snippet.slice(0, 70),
        isVideo: true,
      }));

    const bodyHtml = `
      <section class="sc-stage wide">
        <div>
          <div class="sc-player landscape">
            ${
              streamSrc
                ? `<video id="socialMainVideo" controls autoplay playsinline preload="metadata"${media.thumbnailUrl ? ` poster="${escHtml(media.thumbnailUrl)}"` : ''} src="${escHtml(streamSrc)}"></video>`
                : `<div style="padding:24px;text-align:center;">
                     ${media.thumbnailUrl ? `<img src="${escHtml(media.thumbnailUrl)}" alt="" style="max-height:260px;border-radius:10px;margin-bottom:14px;" />` : ''}
                     <div style="font-size:15px;font-weight:700;margin-bottom:8px;">${escHtml(media.title)}</div>
                     <button type="button" class="sc-action-btn primary sc-chr-btn" data-url="${escHtml(resolved.href)}">Open Live in Chromium 155</button>
                   </div>`
            }
          </div>
          <div class="sc-meta" style="margin-top:14px;">
            <h1 class="sc-title">${escHtml(media.title)}</h1>
            <div class="sc-author">${escHtml(media.author)}</div>
            ${media.caption ? `<p style="font-size:13.5px;color:#cbd5e1;line-height:1.5;margin:6px 0 0;">${escHtml(media.caption)}</p>` : ''}
            <div class="sc-actions">
              <button type="button" class="sc-action-btn sc-chr-btn" data-url="${escHtml(resolved.href)}">Open in Chromium 155</button>
            </div>
          </div>
        </div>
        <aside>
          <h3 style="margin:0 0 12px;font-size:14px;color:#cbd5e1;">More Facebook Videos</h3>
          ${renderMediaCardsGrid(relatedCards, true)}
        </aside>
      </section>`;

    return {
      html: renderSocialShell({
        platform: 'facebook',
        pageTitle: `${media.title} - Facebook Watch`,
        bodyHtml,
      }),
      finalUrl: resolved.href,
      status: 200,
    };
  }

  // 2. Direct Post plugin extraction
  if (isPostTarget) {
    const postUrl = `https://www.facebook.com/plugins/post.php?href=${encodeURIComponent(resolved.href)}&show_text=true`;
    const pRes = await fetcher(postUrl, {
      timeoutMs: 10000,
      headers: { 'User-Agent': UA_DESKTOP, Referer: 'https://www.facebook.com/' },
    });
    const pHtml = await pRes.text();
    const media = extractFacebookPluginMedia(pHtml, resolved.href);
    const bodyHtml = `
      <div class="sc-meta" style="max-width:760px;margin:0 auto;">
        <div class="sc-author">${escHtml(media.author)}</div>
        <h1 class="sc-title">${escHtml(media.title)}</h1>
        ${media.caption ? `<p style="font-size:14px;color:#cbd5e1;line-height:1.55;">${escHtml(media.caption)}</p>` : ''}
        ${media.images[0] ? `<img src="${escHtml(media.images[0])}" alt="" style="max-width:100%;border-radius:10px;margin-top:10px;" />` : ''}
        <div class="sc-actions">
          <button type="button" class="sc-action-btn sc-chr-btn" data-url="${escHtml(resolved.href)}">Open Live in Chromium 155</button>
        </div>
      </div>`;
    return {
      html: renderSocialShell({
        platform: 'facebook',
        pageTitle: `${media.title} - Facebook`,
        bodyHtml,
      }),
      finalUrl: resolved.href,
      status: 200,
    };
  }

  // 3. Home / Watch / Search / Page discovery with video hydration
  const slug = resolved.pathname.split('/').filter(Boolean)[0] || '';
  const searchTerms = query
    ? `site:facebook.com "${query}" (watch OR reel OR videos)`
    : slug && !['watch', 'reel', 'marketplace', 'gaming', 'groups'].includes(slug.toLowerCase())
      ? `site:facebook.com/${slug}/ OR site:facebook.com "${slug}"`
      : 'site:facebook.com/watch OR site:facebook.com/reel';

  const hits = await fetchBingSearchHits(searchTerms, fetcher);
  const videoUrls: Array<{ url: string; title: string; snippet: string }> = [];
  const postCards: SocialMediaCard[] = [];

  for (const h of hits) {
    if (/facebook\.com\/(?:watch|reel|[^/]+\/videos)/i.test(h.url)) {
      videoUrls.push({ url: h.url, title: h.title, snippet: h.snippet });
    } else {
      postCards.push({
        id: h.url,
        platform: 'facebook',
        title: h.title || 'Facebook Page',
        author: 'Facebook',
        authorHandle: slug || 'facebook',
        authorUrl: 'https://www.facebook.com/watch/',
        url: h.url,
        thumbnail: '',
        stats: h.snippet.slice(0, 80),
      });
    }
  }

  const hydratedVideos = await Promise.allSettled(
    videoUrls.slice(0, 6).map(async (v) => {
      const pRes = await fetcher(
        `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(v.url)}&show_text=false`,
        { timeoutMs: 7000, headers: { 'User-Agent': UA_DESKTOP, Referer: 'https://www.facebook.com/' } }
      );
      const pHtml = await pRes.text();
      const parsed = extractFacebookPluginMedia(pHtml, v.url);
      return {
        id: v.url,
        platform: 'facebook' as const,
        title: parsed.title !== 'Facebook Video' ? parsed.title : v.title || 'Facebook Video',
        author: parsed.author,
        authorHandle: parsed.author,
        authorUrl: 'https://www.facebook.com/watch/',
        url: v.url,
        thumbnail: parsed.thumbnailUrl || '',
        videoUrl: parsed.hdUrl || parsed.sdUrl || undefined,
        stats: v.snippet.slice(0, 75),
        isVideo: true,
      };
    })
  );

  const cards: SocialMediaCard[] = [];
  for (const r of hydratedVideos) {
    if (r.status === 'fulfilled') cards.push(r.value);
  }
  const combined = [...cards, ...postCards].slice(0, 24);
  const heading = query
    ? `Facebook search: ${query}`
    : slug && !['watch', 'reel'].includes(slug.toLowerCase())
      ? `Facebook · ${slug}`
      : 'Facebook Watch & Reels (Proxied · No Login Wall)';

  return {
    html: renderSocialShell({
      platform: 'facebook',
      pageTitle: `${heading} - Facebook`,
      query,
      bodyHtml: `<h2 style="margin:0 0 14px;font-size:18px;">${escHtml(heading)}</h2>${renderMediaCardsGrid(combined, true)}`,
    }),
    finalUrl: resolved.href,
    status: 200,
  };
}

export async function buildStealthSocialHtml(
  targetUrl: URL,
  _mobileMode = false,
  upstreamFetcher?: SocialUpstreamFetcher,
  options?: { enableHeadlessFallback?: boolean }
): Promise<{ html: string; finalUrl: string; status: number } | null> {
  const platform = detectSocialPlatform(targetUrl);
  if (!platform) return null;

  const fetcher = upstreamFetcher || defaultSocialFetch;
  const allowHeadless =
    options?.enableHeadlessFallback !== undefined
      ? options.enableHeadlessFallback
      : !upstreamFetcher;

  try {
    if (platform === 'tiktok') {
      return await buildTikTokProxyHtml(targetUrl, fetcher, allowHeadless);
    }
    if (platform === 'instagram') {
      return await buildInstagramProxyHtml(targetUrl, fetcher);
    }
    if (platform === 'facebook') {
      return await buildFacebookProxyHtml(targetUrl, fetcher);
    }
    return null;
  } catch {
    return null;
  }
}
