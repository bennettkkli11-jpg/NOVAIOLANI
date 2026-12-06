/**
 * Clean, zero-ad, sign-in-free Stealth YouTube Engine.
 * Extracts live ytInitialData, channel feeds, searches with filters & channels,
 * related videos, interactive VTT transcripts, clickable chapter timestamps,
 * live autocomplete, and adaptive/muxed InnerTube media streams without Google telemetry.
 */

const UA_DESKTOP =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const UA_ANDROID_VR =
  'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip';
const UA_IOS =
  'com.google.ios.youtube/19.45.4 (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X;)';
const YT_COOKIE = 'SOCS=CAI; CONSENT=YES+cb; PREF=f4=4000000&hl=en';

export interface YouTubeVideoCard {
  id: string;
  title: string;
  author: string;
  channelUrl: string;
  views: string;
  published: string;
  duration: string;
  thumbnail: string;
  avatar: string;
  description?: string;
  isShort?: boolean;
}

export interface YouTubeChannelCard {
  title: string;
  handle: string;
  subscribers: string;
  description: string;
  avatar: string;
  channelUrl: string;
}

export interface YouTubeStreamOption {
  itag: number;
  label: string;
  mimeType: string;
  url: string;
  isAudio?: boolean;
  isMuxed?: boolean;
  height?: number;
}

export interface YouTubeCaptionTrack {
  lang: string;
  name: string;
  vttUrl: string;
}

export interface TranscriptCue {
  startSec: number;
  timeLabel: string;
  text: string;
}

export interface RankedYouTubeVideoCard extends YouTubeVideoCard {
  algoScore: number;
  algoReason: string;
}

export interface YouTubeHistoryEntry {
  id: string;
  title?: string;
  author?: string;
}

export interface YouTubeHellholeVerdict {
  triggered: boolean;
  agency: string;
  ticketCode: string;
  profileLabel: string;
  reason: string;
}

const MAX_YT_SESSION_HISTORY = 24;
const ytSessionHistory: YouTubeHistoryEntry[] = [];

export function recordYouTubeWatchHistory(entry: YouTubeHistoryEntry): void {
  const cleanId = String(entry?.id || '').trim();
  if (!cleanId) return;
  const existingIdx = ytSessionHistory.findIndex((item) => item.id === cleanId);
  if (existingIdx !== -1) {
    ytSessionHistory.splice(existingIdx, 1);
  }
  ytSessionHistory.unshift({
    id: cleanId,
    title: entry.title ? String(entry.title).trim() : undefined,
    author: entry.author ? String(entry.author).trim() : undefined,
  });
  if (ytSessionHistory.length > MAX_YT_SESSION_HISTORY) {
    ytSessionHistory.length = MAX_YT_SESSION_HISTORY;
  }
}

export function getYouTubeWatchHistory(): YouTubeHistoryEntry[] {
  return [...ytSessionHistory];
}

export function clearYouTubeWatchHistory(): void {
  ytSessionHistory.length = 0;
}

const YT_ALGO_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'your', 'have', 'what',
  'when', 'where', 'which', 'about', 'into', 'more', 'most', 'only', 'very',
  'just', 'like', 'how', 'why', 'who', 'all', 'are', 'was', 'were', 'will',
  'official', 'video', 'audio', 'full', 'part', 'new', 'best', 'top', 'live',
  'youtube', 'shorts', 'short', 'clip', 'episode', 'ep', 'ft', 'feat',
]);

function tokenizeAlgoText(raw?: string): Set<string> {
  const tokens = new Set<string>();
  if (!raw) return tokens;
  const words = raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/);
  for (const w of words) {
    if (w.length >= 3 && !YT_ALGO_STOPWORDS.has(w)) {
      tokens.add(w);
    }
  }
  return tokens;
}

function parseCompactViews(raw?: string): number {
  if (!raw) return 0;
  const cleaned = raw.toLowerCase().replace(/,/g, '');
  const m = cleaned.match(/(\d+(?:\.\d+)?)\s*([kmb])?/);
  if (!m) return 0;
  const num = parseFloat(m[1]);
  if (!Number.isFinite(num)) return 0;
  const mult = m[2] === 'b' ? 1_000_000_000 : m[2] === 'm' ? 1_000_000 : m[2] === 'k' ? 1_000 : 1;
  return num * mult;
}

function parsePublishedFreshness(raw?: string): number {
  if (!raw) return 0;
  const s = raw.toLowerCase();
  if (/just now|minute|hour|live|watching now/.test(s)) return 5.5;
  if (/day/.test(s)) return 4.2;
  if (/week/.test(s)) return 2.8;
  if (/month/.test(s)) return 1.4;
  if (/year/.test(s)) return 0.3;
  return 0;
}

const YT_HELLHOLE_EXPLICIT_RE =
  /\b(?:porn|pornhub|xvideos|xnxx|redtube|brazzers|hentai|nsfw|onlyfans|nude|nudes|naked|sex\s*tape|striptease|strip\s*tease|camgirl|erotic(?:a)?|xxx)\b/i;
const YT_HELLHOLE_GORE_CONTRABAND_RE =
  /\b(?:gore|behead(?:ing)?|snuff|liveleak|cartel\s*execution|cook\s*meth|how\s+to\s+make\s+(?:meth|cocaine|crack|bomb|explosive)|fentanyl\s*synthesis)\b/i;
const YT_HELLHOLE_FILTER_TRIP_RE =
  /\b(?:studentkeeper|contentkeeper|securly|goguardian|lightspeed\s*relay|iboss)\s*(?:bypass|crack|unblock|kill|disable|hack|exploit)\b|\bbypass\s+(?:studentkeeper|contentkeeper|securly|goguardian|school\s*filter)\b/i;

export function evaluateYouTubeHellholeTrigger(meta: {
  title?: string;
  description?: string;
  author?: string;
  query?: string;
}): YouTubeHellholeVerdict {
  const combined = [meta.title || '', meta.description || '', meta.author || '', meta.query || '']
    .join(' ')
    .trim();

  if (YT_HELLHOLE_FILTER_TRIP_RE.test(combined)) {
    return {
      triggered: true,
      agency: 'StudentKeeper District Deep Inspection Gateway (v9.8.4)',
      ticketCode: 'ERR-SK-9942',
      profileLabel: 'StudentKeeper Filter Evasion Lock',
      reason: 'Detected filter-evasion signature triggering mandatory district endpoint quarantine.',
    };
  }
  if (YT_HELLHOLE_EXPLICIT_RE.test(combined)) {
    return {
      triggered: true,
      agency: 'ContentKeeper Academic Acceptable Use Compliance (CK-EDU)',
      ticketCode: 'ERR-CK-7418',
      profileLabel: 'Restricted Media Content Quarantine',
      reason: 'Stream metadata flagged by explicit-content StudentKeeper policy classifier.',
    };
  }
  if (YT_HELLHOLE_GORE_CONTRABAND_RE.test(combined)) {
    return {
      triggered: true,
      agency: 'Campus Threat & Safety Deep Packet Audit (Securly-SOC)',
      ticketCode: 'ERR-SEC-8820',
      profileLabel: 'High-Severity Safety Policy Hold',
      reason: 'Media signature escalated to district safety compliance verification queue.',
    };
  }

  return {
    triggered: false,
    agency: '',
    ticketCode: '',
    profileLabel: '',
    reason: '',
  };
}

export function rankNextVideos(params: {
  currentVideo: {
    id: string;
    title: string;
    author: string;
    description?: string;
    isShort?: boolean;
  };
  candidates: YouTubeVideoCard[];
  recentHistory?: YouTubeHistoryEntry[];
}): RankedYouTubeVideoCard[] {
  const { currentVideo, candidates } = params;
  const history = params.recentHistory ?? ytSessionHistory;
  const currentTokens = tokenizeAlgoText(`${currentVideo.title} ${currentVideo.description || ''}`);
  const normalizedAuthor = (currentVideo.author || '').trim().toLowerCase();

  const historyIndexById = new Map<string, number>();
  const historyTokens = new Set<string>();
  history.forEach((h, idx) => {
    if (h.id && !historyIndexById.has(h.id)) {
      historyIndexById.set(h.id, idx);
    }
    if (idx < 6 && h.title) {
      for (const tok of tokenizeAlgoText(h.title)) {
        historyTokens.add(tok);
      }
    }
  });

  const scored = candidates
    .filter((c) => c.id && c.id !== currentVideo.id)
    .map((candidate, originalIdx) => {
      const candTokens = tokenizeAlgoText(`${candidate.title} ${candidate.description || ''}`);
      let topicMatches = 0;
      for (const tok of candTokens) {
        if (currentTokens.has(tok)) topicMatches += 1;
      }
      let historyTopicMatches = 0;
      for (const tok of candTokens) {
        if (!currentTokens.has(tok) && historyTokens.has(tok)) historyTopicMatches += 1;
      }

      const topicScore = Math.min(28, topicMatches * 7.5) + Math.min(9, historyTopicMatches * 2.5);
      const sameAuthor =
        normalizedAuthor.length > 0 &&
        normalizedAuthor !== 'youtube creator' &&
        candidate.author.trim().toLowerCase() === normalizedAuthor;
      const authorScore = sameAuthor ? 9.5 : 0;

      const viewsCount = parseCompactViews(candidate.views);
      const engagementScore = viewsCount > 0 ? Math.min(11, Math.log10(viewsCount + 10) * 1.45) : 0;
      const freshnessScore = parsePublishedFreshness(candidate.published);

      const isCurrentShort = Boolean(currentVideo.isShort);
      const isCandShort = Boolean(candidate.isShort);
      const formatScore = isCurrentShort === isCandShort ? 6.0 : -4.0;

      const positionPrior = Math.max(0, 4.0 - originalIdx * 0.18);

      let repeatPenalty = 0;
      const histIdx = historyIndexById.get(candidate.id);
      if (histIdx !== undefined) {
        repeatPenalty = histIdx === 0 ? -45 : histIdx <= 2 ? -30 : -18;
      }

      const safetyFlag = evaluateYouTubeHellholeTrigger({
        title: candidate.title,
        description: candidate.description,
        author: candidate.author,
      });
      const safetyPenalty = safetyFlag.triggered ? -80 : 0;

      const totalScore =
        Math.round(
          (topicScore +
            authorScore +
            engagementScore +
            freshnessScore +
            formatScore +
            positionPrior +
            repeatPenalty +
            safetyPenalty) *
            100
        ) / 100;

      let algoReason = 'Recommended Next';
      if (safetyFlag.triggered) {
        algoReason = 'Restricted';
      } else if (histIdx !== undefined) {
        algoReason = 'Previously Watched';
      } else if (topicMatches >= 2) {
        algoReason = sameAuthor ? 'Topic + Creator Match' : 'Strong Topic Match';
      } else if (sameAuthor) {
        algoReason = 'Same Creator';
      } else if (isCurrentShort && isCandShort) {
        algoReason = 'Shorts Feed Match';
      } else if (freshnessScore >= 4.0) {
        algoReason = 'Fresh Upload';
      } else if (engagementScore >= 7.5) {
        algoReason = 'High Engagement';
      } else if (topicMatches === 1) {
        algoReason = 'Topic Match';
      }

      return {
        ...candidate,
        algoScore: totalScore,
        algoReason,
        _authorKey: candidate.author.trim().toLowerCase(),
        _origIdx: originalIdx,
      };
    });

  scored.sort((a, b) => b.algoScore - a.algoScore || a._origIdx - b._origIdx);

  // Diversity pass: keep up to 2 videos per creator in top shelf before damping duplicates
  const creatorSeenCount = new Map<string, number>();
  const diversified = scored.map((item) => {
    const count = creatorSeenCount.get(item._authorKey) || 0;
    creatorSeenCount.set(item._authorKey, count + 1);
    const diversityPenalty = count >= 2 && item._authorKey ? -7.5 * (count - 1) : 0;
    return {
      ...item,
      algoScore: Math.round((item.algoScore + diversityPenalty) * 100) / 100,
    };
  });

  diversified.sort((a, b) => b.algoScore - a.algoScore || a._origIdx - b._origIdx);

  return diversified.map(({ _authorKey: _ak, _origIdx: _oi, ...rest }) => rest);
}

export function isYouTubePageUrl(parsed: URL): boolean {
  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
  if (host === 'youtu.be') return true;
  if (
    host !== 'youtube.com' &&
    host !== 'm.youtube.com' &&
    host !== 'music.youtube.com' &&
    host !== 'youtube-nocookie.com'
  ) {
    return false;
  }
  const p = parsed.pathname.toLowerCase();
  if (
    p.startsWith('/youtubei/') ||
    p.startsWith('/api/') ||
    p.startsWith('/oembed') ||
    p.startsWith('/s/')
  ) {
    return false;
  }
  return true;
}

export function parseTimestampParam(raw: string | null): number {
  if (!raw) return 0;
  const s = raw.trim().toLowerCase();
  if (/^\d+$/.test(s)) return Math.max(0, parseInt(s, 10));
  const hms = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
  if (hms && (hms[1] || hms[2] || hms[3])) {
    const h = parseInt(hms[1] || '0', 10);
    const m = parseInt(hms[2] || '0', 10);
    const sec = parseInt(hms[3] || '0', 10);
    return Math.max(0, h * 3600 + m * 60 + sec);
  }
  return 0;
}

function formatSecLabel(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function parseVttCues(vttText: string, maxCues = 160): TranscriptCue[] {
  const cues: TranscriptCue[] = [];
  const blocks = vttText.replace(/\r\n/g, '\n').split(/\n{2,}/);
  for (const blk of blocks) {
    const lines = blk.split('\n').map((l) => l.trim()).filter(Boolean);
    const timeIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeIdx === -1) continue;
    const tsMatch = lines[timeIdx].match(/^(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,]\d+)?\s*-->/);
    if (!tsMatch) continue;
    const startSec =
      (tsMatch[1] ? parseInt(tsMatch[1], 10) * 3600 : 0) +
      parseInt(tsMatch[2], 10) * 60 +
      parseInt(tsMatch[3], 10);
    const rawText = lines
      .slice(timeIdx + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
    if (!rawText) continue;
    if (cues.length > 0 && cues[cues.length - 1].text === rawText) continue;
    cues.push({
      startSec,
      timeLabel: formatSecLabel(startSec),
      text: rawText,
    });
    if (cues.length >= maxCues) break;
  }
  return cues;
}

function escHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function linkifyDescriptionTimestamps(desc: string): string {
  // Escape HTML first, then convert safe mm:ss / h:mm:ss timestamps into jump buttons
  const escaped = escHtml(desc);
  return escaped.replace(/(^|[\s(])((?:\d{1,2}:)?\d{1,2}:\d{2})(?=[\s).,]|$)/g, (_m, pre, ts) => {
    const parts = ts.split(':').map(Number);
    const sec =
      parts.length === 3
        ? parts[0] * 3600 + parts[1] * 60 + parts[2]
        : parts[0] * 60 + parts[1];
    return `${pre}<button type="button" class="ts-jump" data-sec="${sec}">${ts}</button>`;
  });
}

function extractBalancedJson(source: string, marker: string): any | null {
  const idx = source.indexOf(marker);
  if (idx === -1) return null;
  const start = source.indexOf('{', idx);
  if (start === -1) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (esc) {
      esc = false;
      continue;
    }
    if (ch === '\\' && inStr) {
      esc = true;
      continue;
    }
    if (ch === '"') {
      inStr = !inStr;
      continue;
    }
    if (!inStr) {
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(source.slice(start, i + 1));
          } catch {
            return null;
          }
        }
      }
    }
  }
  return null;
}

function textOf(node: any): string {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (typeof node.simpleText === 'string') return node.simpleText;
  if (typeof node.content === 'string') return node.content;
  if (Array.isArray(node.runs)) {
    return node.runs.map((r: any) => r?.text || '').join('');
  }
  return '';
}

function collectObjectsByKey(root: any, targetKey: string, out: any[] = []): any[] {
  if (!root || typeof root !== 'object') return out;
  if (Array.isArray(root)) {
    for (const item of root) collectObjectsByKey(item, targetKey, out);
    return out;
  }
  if (targetKey in root && root[targetKey]) {
    out.push(root[targetKey]);
  }
  for (const k of Object.keys(root)) {
    if (k !== targetKey) collectObjectsByKey(root[k], targetKey, out);
  }
  return out;
}

function pickThumbnail(thumbnails: any[], videoId: string): string {
  if (Array.isArray(thumbnails) && thumbnails.length > 0) {
    const sorted = [...thumbnails].sort((a, b) => (b?.width || 0) - (a?.width || 0));
    const preferred = sorted.find((t) => (t?.width || 0) <= 720 && t?.url) || sorted[0];
    if (preferred?.url) {
      return preferred.url.startsWith('//') ? `https:${preferred.url}` : preferred.url;
    }
  }
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
}

function extractChannelCards(ytData: any, maxItems = 4): YouTubeChannelCard[] {
  const raw = collectObjectsByKey(ytData, 'channelRenderer');
  const seen = new Set<string>();
  const out: YouTubeChannelCard[] = [];
  for (const ch of raw) {
    const title = textOf(ch?.title);
    const urlPath =
      ch?.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl ||
      ch?.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url ||
      '';
    if (!title || !urlPath || seen.has(urlPath)) continue;
    seen.add(urlPath);
    const thumbArr = ch?.thumbnail?.thumbnails || [];
    const avatarRaw = thumbArr[thumbArr.length - 1]?.url || thumbArr[0]?.url || '';
    const avatar = avatarRaw.startsWith('//') ? `https:${avatarRaw}` : avatarRaw;
    out.push({
      title,
      handle: textOf(ch?.subscriberCountText) || '',
      subscribers: textOf(ch?.videoCountText) || '',
      description: textOf(ch?.descriptionSnippet) || '',
      avatar,
      channelUrl: new URL(urlPath, 'https://www.youtube.com').href,
    });
    if (out.length >= maxItems) break;
  }
  return out;
}

export function extractVideoCards(ytData: any, maxItems = 40): YouTubeVideoCard[] {
  const seen = new Set<string>();
  const cards: YouTubeVideoCard[] = [];

  const addCard = (card: YouTubeVideoCard) => {
    if (!card.id || !card.title || seen.has(card.id) || cards.length >= maxItems) return;
    seen.add(card.id);
    cards.push(card);
  };

  for (const key of ['videoRenderer', 'gridVideoRenderer', 'compactVideoRenderer', 'playlistVideoRenderer']) {
    const items = collectObjectsByKey(ytData, key);
    for (const v of items) {
      const id = String(v?.videoId || '').trim();
      const title = textOf(v?.title);
      if (!id || !title) continue;
      const ownerRun = v?.ownerText?.runs?.[0] || v?.longBylineText?.runs?.[0] || v?.shortBylineText?.runs?.[0];
      const author = textOf(v?.ownerText) || textOf(v?.longBylineText) || textOf(v?.shortBylineText) || 'YouTube Creator';
      const channelPath =
        ownerRun?.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl ||
        ownerRun?.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url ||
        '';
      const channelUrl = channelPath ? new URL(channelPath, 'https://www.youtube.com').href : 'https://www.youtube.com/';
      const duration = textOf(v?.lengthText) || '';
      const views = textOf(v?.shortViewCountText) || textOf(v?.viewCountText) || '';
      const published = textOf(v?.publishedTimeText) || '';
      const avatarArr = v?.channelThumbnailSupportedRenderers?.channelThumbnailWithLinkRenderer?.thumbnail?.thumbnails;
      const avatar = Array.isArray(avatarArr) && avatarArr[0]?.url ? avatarArr[0].url : '';
      const snippet = v?.detailedMetadataSnippets?.[0]?.snippetText
        ? textOf(v.detailedMetadataSnippets[0].snippetText)
        : textOf(v?.descriptionSnippet);

      const navUrl =
        v?.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url ||
        (v?.navigationEndpoint?.reelWatchEndpoint ? `/shorts/${id}` : '');
      const isShort = Boolean(v?.navigationEndpoint?.reelWatchEndpoint) || navUrl.startsWith('/shorts/');

      addCard({
        id,
        title,
        author,
        channelUrl,
        views,
        published,
        duration: isShort ? 'SHORTS' : duration,
        thumbnail: pickThumbnail(v?.thumbnail?.thumbnails, id),
        avatar,
        description: snippet || undefined,
        isShort,
      });
    }
  }

  const lockups = collectObjectsByKey(ytData, 'lockupViewModel');
  for (const lk of lockups) {
    if (lk?.contentType && lk.contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO') continue;
    const id = String(
      lk?.contentId ||
        lk?.rendererContext?.commandContext?.onTap?.innertubeCommand?.watchEndpoint?.videoId ||
        ''
    ).trim();
    const meta = lk?.metadata?.lockupMetadataViewModel;
    const title = textOf(meta?.title);
    if (!id || !title) continue;

    const rows: any[] = meta?.metadata?.contentMetadataViewModel?.metadataRows || [];
    const parts: string[] = [];
    for (const row of rows) {
      for (const mp of row?.metadataParts || []) {
        const s = textOf(mp?.text);
        if (s) parts.push(s);
      }
    }

    const author = parts[0] || 'YouTube Creator';
    const views = parts.find((p) => /view|watching/i.test(p)) || parts[1] || '';
    const published = parts.find((p) => /ago|streamed|premiered/i.test(p)) || parts[2] || '';

    let duration = '';
    const overlays = lk?.contentImage?.thumbnailViewModel?.overlays || [];
    const badges = collectObjectsByKey(overlays, 'thumbnailBadgeViewModel');
    for (const b of badges) {
      if (typeof b?.text === 'string' && b.text.trim()) {
        duration = b.text.trim();
        break;
      }
    }

    const thumbs = lk?.contentImage?.thumbnailViewModel?.image?.sources || [];
    const chanHref =
      meta?.image?.decoratedAvatarViewModel?.rendererContext?.commandContext?.onTap?.innertubeCommand?.browseEndpoint?.canonicalBaseUrl ||
      '';
    const avatarSources = meta?.image?.decoratedAvatarViewModel?.avatar?.avatarViewModel?.image?.sources;
    const avatar = Array.isArray(avatarSources) && avatarSources[0]?.url ? avatarSources[0].url : '';

    addCard({
      id,
      title,
      author,
      channelUrl: chanHref ? new URL(chanHref, 'https://www.youtube.com').href : 'https://www.youtube.com/',
      views,
      published,
      duration,
      thumbnail: pickThumbnail(thumbs, id),
      avatar,
    });
  }

  const shorts = [
    ...collectObjectsByKey(ytData, 'reelItemRenderer'),
    ...collectObjectsByKey(ytData, 'shortsLockupViewModel'),
  ];
  for (const sh of shorts) {
    const id = String(
      sh?.videoId ||
        sh?.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId ||
        (typeof sh?.entityId === 'string' ? sh.entityId.replace(/^shorts-shelf-item-/, '') : '') ||
        ''
    ).trim();
    const accRaw = String(sh?.accessibilityText || '').replace(/\s*-\s*play Short$/i, '').trim();
    let accTitle = accRaw;
    let accViews = '';
    const accComma = accRaw.lastIndexOf(',');
    if (accComma > 0) {
      const tail = accRaw.slice(accComma + 1).trim();
      if (/view/i.test(tail)) {
        accTitle = accRaw.slice(0, accComma).trim();
        accViews = tail;
      }
    }
    const title = textOf(sh?.headline) || sh?.overlayMetadata?.primaryText?.content || accTitle || '';
    if (!id || !title) continue;
    addCard({
      id,
      title,
      author: 'YouTube Shorts',
      channelUrl: 'https://www.youtube.com/shorts',
      views: sh?.overlayMetadata?.secondaryText?.content || textOf(sh?.viewCountText) || accViews || '',
      published: '',
      duration: 'SHORTS',
      thumbnail: pickThumbnail(
        sh?.onTap?.innertubeCommand?.reelWatchEndpoint?.thumbnail?.thumbnails ||
          sh?.thumbnail?.thumbnails ||
          sh?.thumbnailViewModel?.thumbnailViewModel?.image?.sources,
        id
      ),
      avatar: '',
      isShort: true,
    });
  }

  return cards;
}

export type YouTubeUpstreamFetcher = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number }
) => Promise<{
  response: Response;
  finalUrl: string;
  text: () => Promise<string>;
  json: () => Promise<any>;
  status: number;
}>;

async function defaultFetch(
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number }
) {
  const res = await fetch(url, {
    method: init?.method || 'GET',
    headers: init?.headers || {},
    body: init?.body,
    redirect: 'follow',
    signal: AbortSignal.timeout(init?.timeoutMs || 25000),
  });
  return {
    response: res,
    finalUrl: res.url || url,
    text: () => res.text(),
    json: () => res.json(),
    status: res.status,
  };
}

async function fetchYtHtml(
  url: string,
  fetcher: YouTubeUpstreamFetcher = defaultFetch
): Promise<{ html: string; finalUrl: string; status: number }> {
  const f = await fetcher(url, {
    method: 'GET',
    timeoutMs: 15000,
    headers: {
      'User-Agent': UA_DESKTOP,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      Cookie: YT_COOKIE,
      DNT: '1',
      'Sec-GPC': '1',
    },
  });
  const html = await f.text();
  return { html, finalUrl: f.finalUrl || url, status: f.status };
}

function renderYouTubeShell(opts: {
  pageTitle: string;
  query?: string;
  activeChip?: string;
  bodyHtml: string;
  extraHead?: string;
}): string {
  const qVal = escHtml(opts.query || '');
  const chips = [
    { label: 'Home', href: 'https://www.youtube.com/' },
    { label: 'Shorts', href: 'https://www.youtube.com/shorts' },
    { label: 'Trending', href: 'https://www.youtube.com/results?search_query=trending+now&sp=CAI%253D' },
    { label: 'Music', href: 'https://www.youtube.com/results?search_query=music+official+video' },
    { label: 'Gaming', href: 'https://www.youtube.com/results?search_query=gaming+highlights' },
    { label: 'Podcasts', href: 'https://www.youtube.com/podcasts' },
    { label: 'Science & Tech', href: 'https://www.youtube.com/results?search_query=science+technology' },
    { label: 'News', href: 'https://www.youtube.com/results?search_query=world+news+today' },
    { label: 'Coding', href: 'https://www.youtube.com/results?search_query=programming+tutorial' },
    { label: 'Live', href: 'https://www.youtube.com/results?search_query=live+stream+now&sp=EgJAAQ%253D%253D' },
  ];

  const chipsHtml = chips
    .map((c) => {
      const isAct = opts.activeChip && opts.activeChip.toLowerCase() === c.label.toLowerCase();
      return `<a class="chip${isAct ? ' active' : ''}" href="${escHtml(c.href)}">${escHtml(c.label)}</a>`;
    })
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
  <title>${escHtml(opts.pageTitle)}</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #0b0e14;
      --surface: #131823;
      --surface-hover: #1b2232;
      --border: #232c3f;
      --text: #f1f5f9;
      --muted: #94a3b8;
      --accent: #ef4444;
      --blue: #38bdf8;
    }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: var(--bg); color: var(--text); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; line-height: 1.45; }
    a { color: inherit; text-decoration: none; }
    .topbar { position: sticky; top: 0; z-index: 30; background: rgba(11,14,20,0.95); backdrop-filter: blur(10px); border-bottom: 1px solid var(--border); padding: 10px 14px; }
    .topbar-inner { max-width: 1400px; margin: 0 auto; display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; }
    .brand { display: inline-flex; align-items: center; gap: 8px; font-weight: 800; font-size: 18px; letter-spacing: -0.4px; white-space: nowrap; }
    .brand-icon { width: 28px; height: 20px; border-radius: 5px; background: #ef4444; display: inline-flex; align-items: center; justify-content: center; }
    .brand-icon::after { content: ""; border-style: solid; border-width: 5px 0 5px 9px; border-color: transparent transparent transparent #fff; margin-left: 2px; }
    .search-wrap { flex: 1; min-width: 220px; max-width: 640px; position: relative; }
    .search-form { display: flex; align-items: center; background: #0f131c; border: 1px solid var(--border); border-radius: 999px; overflow: hidden; }
    .search-form:focus-within { border-color: var(--blue); }
    .search-form input[name="search_query"] { flex: 1; min-width: 0; background: transparent; border: none; outline: none; color: var(--text); padding: 9px 14px; font-size: 14px; }
    .search-form button { background: #1e2638; border: none; border-left: 1px solid var(--border); color: var(--text); padding: 9px 16px; font-size: 13px; font-weight: 600; cursor: pointer; white-space: nowrap; }
    .search-form button:hover { background: #29344c; }
    .yt-suggest { display: none; position: absolute; top: 44px; left: 0; right: 0; background: #131823; border: 1px solid var(--border); border-radius: 12px; box-shadow: 0 12px 28px rgba(0,0,0,0.45); padding: 6px 0; z-index: 50; }
    .yt-sitem { display: block; width: 100%; text-align: left; background: transparent; border: none; color: var(--text); font-size: 13.5px; padding: 8px 14px; cursor: pointer; }
    .yt-sitem:hover, .yt-sitem.active { background: #1e2638; }
    .topbar-status { font-size: 11.5px; color: var(--muted); white-space: nowrap; margin-left: auto; }
    .chips { max-width: 1400px; margin: 8px auto 0; display: flex; gap: 8px; overflow-x: auto; padding-bottom: 4px; scrollbar-width: none; }
    .chips::-webkit-scrollbar { display: none; }
    .chip { background: var(--surface); border: 1px solid var(--border); color: #cbd5e1; padding: 6px 12px; border-radius: 8px; font-size: 12.5px; font-weight: 500; white-space: nowrap; flex-shrink: 0; }
    .chip:hover, .chip.active { background: #f1f5f9; color: #0b0e14; border-color: #f1f5f9; font-weight: 600; }
    .container { max-width: 1400px; margin: 0 auto; padding: 16px 14px 48px; }
    .filter-strip { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; margin-bottom: 16px; padding-bottom: 12px; border-bottom: 1px solid var(--border); font-size: 12px; }
    .filter-group { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .filter-lbl { color: var(--muted); font-weight: 600; margin-right: 2px; }
    .fbtn { padding: 4px 10px; border-radius: 6px; border: 1px solid var(--border); background: var(--surface); color: #cbd5e1; font-size: 12px; white-space: nowrap; }
    .fbtn:hover, .fbtn.active { background: #2563eb; border-color: #3b82f6; color: #fff; font-weight: 600; }
    .ch-banner { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; padding: 14px; margin-bottom: 16px; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; max-width: 980px; }
    .ch-banner img { width: 58px; height: 58px; border-radius: 999px; object-fit: cover; flex-shrink: 0; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(270px, 1fr)); gap: 18px 14px; }
    .card { display: flex; flex-direction: column; gap: 8px; background: transparent; border-radius: 12px; transition: transform 0.14s ease; }
    .thumb-wrap { position: relative; aspect-ratio: 16 / 9; border-radius: 12px; overflow: hidden; background: #161b26; border: 1px solid var(--border); }
    .thumb-wrap img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .dur { position: absolute; right: 7px; bottom: 7px; background: rgba(0,0,0,0.84); color: #fff; font-size: 11px; font-weight: 700; padding: 2px 6px; border-radius: 4px; font-variant-numeric: tabular-nums; }
    .dur.short { background: #dc2626; }
    .card-meta { display: flex; gap: 10px; padding: 0 2px; }
    .avatar { width: 34px; height: 34px; border-radius: 999px; object-fit: cover; background: #1f2937; flex-shrink: 0; }
    .card-title { font-size: 14px; font-weight: 600; color: var(--text); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.32; }
    .card-sub { font-size: 12px; color: var(--muted); margin-top: 3px; }
    .card:hover .card-title { color: #60a5fa; }
    .search-list { display: flex; flex-direction: column; gap: 16px; max-width: 980px; }
    .srow { display: flex; gap: 14px; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 10px; }
    .srow .thumb-wrap { width: 290px; max-width: 44%; flex-shrink: 0; }
    .srow-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
    .srow-title { font-size: 16px; font-weight: 600; color: var(--text); line-height: 1.3; }
    .srow-title:hover { color: #60a5fa; }
    .srow-desc { font-size: 12.5px; color: var(--muted); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .watch-layout { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 20px; align-items: start; }
    .watch-layout.theater { grid-template-columns: minmax(0, 1fr); }
    .player-shell { background: #000; border-radius: 12px; overflow: hidden; border: 1px solid var(--border); aspect-ratio: 16 / 9; position: relative; max-height: 76vh; width: 100%; }
    .player-shell.short-player { aspect-ratio: 9 / 16; max-width: 400px; max-height: 75vh; margin: 0 auto; }
    .player-shell video, .player-shell iframe { width: 100%; height: 100%; display: block; border: 0; background: #000; }
    .play-overlay { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; background: rgba(0,0,0,0.45); border: none; color: #fff; cursor: pointer; z-index: 4; }
    .play-overlay-btn { width: 68px; height: 48px; border-radius: 12px; background: #ef4444; display: flex; align-items: center; justify-content: center; box-shadow: 0 8px 24px rgba(0,0,0,0.45); }
    .play-overlay-btn::after { content: ""; border-style: solid; border-width: 10px 0 10px 18px; border-color: transparent transparent transparent #fff; margin-left: 3px; }
    .shorts-stage { display: grid; grid-template-columns: minmax(280px, 410px) minmax(0, 1fr); gap: 22px; align-items: start; }
    .shorts-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(175px, 1fr)); gap: 16px 12px; }
    .short-card { display: flex; flex-direction: column; gap: 7px; }
    .short-thumb { position: relative; aspect-ratio: 9 / 16; border-radius: 12px; overflow: hidden; background: #161b26; border: 1px solid var(--border); }
    .short-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .shorts-shelf-title { font-size: 16px; font-weight: 700; margin: 0 0 12px; display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .player-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-top: 10px; padding: 8px 12px; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; font-size: 12px; }
    .ctrl-group { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    .qbtn { background: #1e2638; color: #cbd5e1; border: 1px solid var(--border); border-radius: 6px; padding: 5px 10px; font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap; }
    .qbtn:hover { background: #29344c; color: #fff; }
    .qbtn.active { background: #2563eb; color: #fff; border-color: #3b82f6; }
    .v-title { font-size: 19px; font-weight: 700; margin: 12px 0 8px; line-height: 1.3; }
    .v-channel-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; }
    .desc-box { margin-top: 12px; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 12px; font-size: 13px; color: #cbd5e1; white-space: pre-wrap; word-break: break-word; }
    .ts-jump { background: rgba(56,189,248,0.14); color: #38bdf8; border: none; border-radius: 4px; padding: 1px 5px; font-size: 12px; font-family: monospace; cursor: pointer; }
    .ts-jump:hover { background: rgba(56,189,248,0.28); }
    .upnext { display: flex; flex-direction: column; gap: 10px; }
    .un-card { display: flex; gap: 10px; padding: 6px; border-radius: 10px; background: var(--surface); border: 1px solid var(--border); }
    .un-card:hover { background: var(--surface-hover); }
    .un-card.algo-top { border-color: #0ea5e9; background: linear-gradient(135deg, rgba(14,165,233,0.12), rgba(19,24,35,0.98)); }
    .un-card .thumb-wrap { width: 148px; flex-shrink: 0; }
    .algo-badge { display: inline-block; margin-top: 4px; padding: 1px 6px; border-radius: 4px; font-size: 10.5px; font-weight: 700; background: rgba(56,189,248,0.14); color: #38bdf8; border: 1px solid rgba(56,189,248,0.3); }
    .algo-badge.top { background: rgba(16,185,129,0.18); color: #34d399; border-color: rgba(16,185,129,0.4); }
    .hh-stage { width: 100%; height: 100%; overflow-y: auto; background: #eef2f6; color: #0f172a; display: flex; flex-direction: column; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    .hh-topbar { background: #0f172a; color: #f8fafc; padding: 10px 14px; display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 11.5px; border-bottom: 2px solid #f59e0b; }
    .hh-badge { font-family: monospace; color: #fcd34d; background: rgba(180,83,9,0.28); border: 1px solid rgba(245,158,11,0.45); padding: 2px 7px; border-radius: 4px; font-size: 11px; cursor: pointer; }
    .hh-body { padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; flex: 1; }
    .hh-pbar { width: 100%; height: 10px; background: #cbd5e1; border-radius: 999px; overflow: hidden; }
    .hh-pfill { height: 100%; background: #1d4ed8; transition: width 0.4s ease; }
    .hh-log { background: #020617; color: #cbd5e1; font-family: monospace; font-size: 11px; padding: 9px 11px; border-radius: 6px; height: 96px; overflow-y: auto; line-height: 1.4; }
    .hh-checks { display: flex; flex-direction: column; gap: 5px; background: #fff; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; font-size: 11.5px; }
    .hh-checks label { display: flex; align-items: center; gap: 7px; cursor: pointer; }
    .hh-actions { display: flex; flex-wrap: wrap; gap: 6px; }
    .hh-btn { padding: 5px 10px; border-radius: 5px; border: 1px solid #94a3b8; background: #fff; color: #0f172a; font-size: 11.5px; font-weight: 600; cursor: pointer; }
    .hh-btn.primary { background: #0f172a; border-color: #0f172a; color: #fff; }
    .hh-btn.warn { background: #fef3c7; border-color: #f59e0b; color: #78350f; }
    .hh-unlock { display: none; gap: 6px; align-items: center; background: #f8fafc; border: 1px solid #94a3b8; padding: 7px 9px; border-radius: 6px; }
    .hh-unlock input { flex: 1; min-width: 120px; padding: 4px 7px; font-size: 11.5px; border: 1px solid #cbd5e1; border-radius: 4px; font-family: monospace; }
    .tab-row { display: flex; gap: 8px; margin-top: 18px; margin-bottom: 12px; border-bottom: 1px solid var(--border); padding-bottom: 8px; }
    .comments-box { display: flex; flex-direction: column; gap: 10px; }
    .comment { padding: 10px 12px; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; font-size: 13px; }
    .transcript-list { display: flex; flex-direction: column; gap: 4px; max-height: 360px; overflow-y: auto; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 8px; }
    .tr-row { display: flex; align-items: flex-start; gap: 10px; width: 100%; text-align: left; background: transparent; border: none; color: #cbd5e1; padding: 6px 8px; border-radius: 6px; cursor: pointer; font-size: 13px; }
    .tr-row:hover { background: var(--surface-hover); }
    .tr-time { color: #38bdf8; font-family: monospace; font-size: 12px; min-width: 48px; flex-shrink: 0; font-variant-numeric: tabular-nums; }
    @media (max-width: 960px) {
      .watch-layout, .shorts-stage { grid-template-columns: 1fr; }
    }
    @media (max-width: 640px) {
      .container { padding: 12px 10px 40px; }
      .grid { grid-template-columns: 1fr; gap: 16px; }
      .shorts-grid { grid-template-columns: repeat(2, 1fr); }
      .srow { flex-direction: column; }
      .srow .thumb-wrap { width: 100%; max-width: 100%; }
      .topbar-status { display: none; }
      .un-card .thumb-wrap { width: 128px; }
      .v-title { font-size: 16px; }
    }
  </style>
  ${opts.extraHead || ''}
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="https://www.youtube.com/"><span class="brand-icon"></span><span>YouTube</span></a>
      <div class="search-wrap">
        <form id="ytSearchForm" class="search-form" action="https://www.youtube.com/results" method="GET">
          <input id="ytQueryInput" type="text" name="search_query" value="${qVal}" placeholder="Search YouTube..." autocomplete="off" />
          <button type="submit">Search</button>
        </form>
        <div id="ytSuggestBox" class="yt-suggest" role="listbox"></div>
      </div>
      <div class="topbar-status">Ad-Free Player · Direct Streams</div>
    </div>
    <nav class="chips">${chipsHtml}</nav>
  </header>
  <main class="container">
    ${opts.bodyHtml}
  </main>
  <script>
    (function() {
      var input = document.getElementById('ytQueryInput');
      var box = document.getElementById('ytSuggestBox');
      var form = document.getElementById('ytSearchForm');
      if (!input || !box || !form) return;

      var timer = null;
      var activeIdx = -1;
      var items = [];

      function render() {
        if (!items.length) {
          box.style.display = 'none';
          box.innerHTML = '';
          return;
        }
        box.innerHTML = '';
        for (var i = 0; i < items.length; i++) {
          (function(idx, text) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'yt-sitem' + (idx === activeIdx ? ' active' : '');
            btn.textContent = text;
            btn.addEventListener('mousedown', function(ev) {
              ev.preventDefault();
              input.value = text;
              box.style.display = 'none';
              if (form.requestSubmit) form.requestSubmit();
              else form.submit();
            });
            box.appendChild(btn);
          })(i, items[i]);
        }
        box.style.display = 'block';
      }

      input.addEventListener('input', function() {
        var q = input.value.trim();
        activeIdx = -1;
        if (timer) clearTimeout(timer);
        if (!q) {
          items = [];
          render();
          return;
        }
        timer = setTimeout(function() {
          var suggestBridge = null;
          try {
            var p = window.parent;
            for (var pi = 0; pi < 10 && p; pi++) {
              if (typeof p.__WS_SUGGEST__ === 'function') {
                suggestBridge = p.__WS_SUGGEST__;
                break;
              }
              if (p === p.parent) break;
              p = p.parent;
            }
          } catch (e) {}
          var reqPromise = suggestBridge
            ? Promise.resolve(suggestBridge(q, 'youtube'))
            : fetch('/api/suggestions?engine=youtube&q=' + encodeURIComponent(q))
                .then(function(r) { return r.json(); })
                .then(function(d) { return Array.isArray(d && d.suggestions) ? d.suggestions : []; });
          reqPromise
            .then(function(list) {
              if (input.value.trim() !== q) return;
              items = Array.isArray(list) ? list.slice(0, 8) : [];
              render();
            })
            .catch(function() {});
        }, 130);
      });

      input.addEventListener('keydown', function(e) {
        if (!items.length || box.style.display === 'none') return;
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          activeIdx = (activeIdx + 1) % items.length;
          input.value = items[activeIdx];
          render();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          activeIdx = activeIdx <= 0 ? items.length - 1 : activeIdx - 1;
          input.value = items[activeIdx];
          render();
        } else if (e.key === 'Escape') {
          box.style.display = 'none';
        }
      });

      document.addEventListener('click', function(e) {
        if (!form.contains(e.target)) box.style.display = 'none';
      });
    })();
  </script>
</body>
</html>`;
}

function cardTargetUrl(v: YouTubeVideoCard): string {
  return v.isShort
    ? `https://www.youtube.com/shorts/${encodeURIComponent(v.id)}`
    : `https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}`;
}

function renderShortsGrid(cards: YouTubeVideoCard[]): string {
  if (!cards.length) return '';
  return `<div class="shorts-grid">${cards
    .map((v) => {
      const sUrl = `https://www.youtube.com/shorts/${encodeURIComponent(v.id)}`;
      return `<a class="short-card" href="${escHtml(sUrl)}">
        <div class="short-thumb">
          <img src="${escHtml(v.thumbnail)}" alt="${escHtml(v.title)}" loading="lazy" />
          <span class="dur short">SHORTS</span>
        </div>
        <div class="card-title" style="font-size:13.5px;">${escHtml(v.title)}</div>
        ${v.views ? `<div class="card-sub">${escHtml(v.views)}</div>` : ''}
      </a>`;
    })
    .join('')}</div>`;
}

function renderCardsGrid(cards: YouTubeVideoCard[], emptyMessage: string): string {
  if (!cards.length) {
    return `<div style="padding:36px;text-align:center;color:#94a3b8;background:#131823;border:1px solid #232c3f;border-radius:12px;">${escHtml(emptyMessage)}</div>`;
  }
  return `<div class="grid">${cards
    .map((v) => {
      const watchUrl = cardTargetUrl(v);
      const metaLine = [v.views, v.published].filter(Boolean).join(' · ');
      return `<div class="card">
        <a class="thumb-wrap" href="${escHtml(watchUrl)}">
          <img src="${escHtml(v.thumbnail)}" alt="${escHtml(v.title)}" loading="lazy" />
          ${v.duration ? `<span class="dur${v.isShort ? ' short' : ''}">${escHtml(v.duration)}</span>` : ''}
        </a>
        <div class="card-meta">
          ${v.avatar ? `<a href="${escHtml(v.channelUrl)}"><img class="avatar" src="${escHtml(v.avatar)}" alt="" loading="lazy" /></a>` : ''}
          <div style="min-width:0;flex:1;">
            <a class="card-title" href="${escHtml(watchUrl)}">${escHtml(v.title)}</a>
            <div class="card-sub"><a href="${escHtml(v.channelUrl)}">${escHtml(v.author)}</a>${metaLine ? ` · ${escHtml(metaLine)}` : ''}</div>
          </div>
        </div>
      </div>`;
    })
    .join('')}</div>`;
}

async function resolveWatchStreamsAndComments(
  videoId: string,
  ytData: any,
  apiKey: string | null,
  fetcher: YouTubeUpstreamFetcher = defaultFetch,
  initialPlayerResponse: any = null
): Promise<{
  title: string;
  author: string;
  channelId: string;
  subscribers: string;
  views: string;
  description: string;
  streams: YouTubeStreamOption[];
  audioStream: YouTubeStreamOption | null;
  captions: YouTubeCaptionTrack[];
  transcriptCues: TranscriptCue[];
  comments: Array<{ author: string; text: string; likes: string; published: string }>;
  playabilityError: string;
}> {
  let title = '';
  let author = '';
  let channelId = '';
  let subscribers = '';
  let views = '';
  let description = '';
  let playabilityError = '';
  const streams: YouTubeStreamOption[] = [];
  let audioStream: YouTubeStreamOption | null = null;
  const captions: YouTubeCaptionTrack[] = [];
  let transcriptCues: TranscriptCue[] = [];

  const applyInnerTubePlayerJson = (pj: any) => {
    const details = pj?.videoDetails || {};
    title = title || details.title || '';
    author = author || details.author || '';
    channelId = channelId || details.channelId || '';
    if (!views && details.viewCount) {
      views = `${Number(details.viewCount).toLocaleString()} views`;
    }
    description = description || details.shortDescription || '';

    if (pj?.playabilityStatus?.status && pj.playabilityStatus.status !== 'OK' && !playabilityError) {
      const reason = String(pj.playabilityStatus.reason || pj.playabilityStatus.status || '');
      const isBotWall =
        pj.playabilityStatus.status === 'LOGIN_REQUIRED' ||
        /sign in|confirm.*bot|not a bot/i.test(reason);
      if (!isBotWall) {
        playabilityError = reason;
      }
    }

    for (const f of pj?.streamingData?.formats || []) {
      if (f?.url && !streams.some((s) => s.itag === (Number(f.itag) || 18))) {
        streams.push({
          itag: Number(f.itag) || 18,
          label: `${f.qualityLabel || '360p'} (Instant)`,
          mimeType: f.mimeType || 'video/mp4',
          url: f.url,
          isMuxed: true,
          height: Number(f.height) || 360,
        });
      }
    }

    const afmts: any[] = pj?.streamingData?.adaptiveFormats || [];
    if (!audioStream) {
      const bestAudio =
        afmts.find((a) => Number(a?.itag) === 140 && a?.url) ||
        afmts.find((a) => String(a?.mimeType || '').includes('audio/mp4') && a?.url) ||
        afmts.find((a) => String(a?.mimeType || '').startsWith('audio/') && a?.url);
      if (bestAudio?.url) {
        audioStream = {
          itag: Number(bestAudio.itag) || 140,
          label: 'Audio Only',
          mimeType: bestAudio.mimeType || 'audio/mp4',
          url: bestAudio.url,
          isAudio: true,
        };
      }
    }

    for (const h of [1080, 720]) {
      if (streams.some((s) => !s.isMuxed && s.height === h)) continue;
      const match = afmts.find(
        (v) =>
          Number(v?.height) === h &&
          String(v?.mimeType || '').includes('video/mp4') &&
          v?.url
      );
      if (match) {
        streams.push({
          itag: Number(match.itag),
          label: `${h}p HD`,
          mimeType: match.mimeType || 'video/mp4',
          url: match.url,
          isMuxed: false,
          height: h,
        });
      }
    }

    if (captions.length === 0) {
      for (const ct of pj?.captions?.playerCaptionsTracklistRenderer?.captionTracks || []) {
        if (ct?.baseUrl && captions.length < 4) {
          const vttUrl = new URL(ct.baseUrl);
          vttUrl.searchParams.set('fmt', 'vtt');
          captions.push({
            lang: String(ct.languageCode || 'en'),
            name: textOf(ct.name) || ct.languageCode || 'Subtitles',
            vttUrl: vttUrl.href,
          });
        }
      }
    }
  };

  if (initialPlayerResponse && typeof initialPlayerResponse === 'object') {
    applyInnerTubePlayerJson(initialPlayerResponse);
  }

  if (apiKey && !streams.some((s) => s.isMuxed)) {
    try {
      const pRes = await fetcher(`https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        timeoutMs: 10000,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': UA_ANDROID_VR,
        },
        body: JSON.stringify({
          videoId,
          context: {
            client: {
              clientName: 'ANDROID_VR',
              clientVersion: '1.60.19',
              deviceMake: 'Oculus',
              deviceModel: 'Quest 3',
              osName: 'Android',
              osVersion: '12L',
              hl: 'en',
              gl: 'US',
            },
          },
        }),
      });
      const pj = await pRes.json();
      applyInnerTubePlayerJson(pj);
    } catch {
      // Fall back cleanly
    }

    // Secondary InnerTube iOS fallback if ANDROID_VR did not yield a muxed or usable HD stream
    if (!streams.some((s) => s.isMuxed) && (streams.length === 0 || !audioStream)) {
      try {
        const iosRes = await fetcher(`https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(apiKey)}`, {
          method: 'POST',
          timeoutMs: 8000,
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': UA_IOS,
          },
          body: JSON.stringify({
            videoId,
            context: {
              client: {
                clientName: 'IOS',
                clientVersion: '19.45.4',
                deviceModel: 'iPhone16,2',
                osName: 'iPhone OS',
                osVersion: '18.1.0',
                hl: 'en',
                gl: 'US',
              },
            },
          }),
        });
        const pjIos = await iosRes.json();
        applyInnerTubePlayerJson(pjIos);
      } catch {
        // Fall back to Piped
      }
    }
  }

  // Fast Piped fallback when InnerTube clients are bot-gated or Error 151-restricted
  if (!streams.some((s) => s.isMuxed)) {
    try {
      const pipedRes = await fetcher(`https://api.piped.private.coffee/streams/${encodeURIComponent(videoId)}`, {
        method: 'GET',
        timeoutMs: 2200,
        headers: { 'User-Agent': UA_DESKTOP },
      });
      if (pipedRes.status >= 200 && pipedRes.status < 300) {
        const pd: any = await pipedRes.json();
        title = title || pd?.title || '';
        author = author || pd?.uploader || '';
        if (!channelId && typeof pd?.uploaderUrl === 'string' && pd.uploaderUrl.startsWith('/channel/')) {
          channelId = pd.uploaderUrl.slice('/channel/'.length);
        }
        description = description || pd?.description || '';
        const vStreams: any[] = Array.isArray(pd?.videoStreams) ? pd.videoStreams : [];
        for (const vs of vStreams) {
          if (
            !vs?.videoOnly &&
            vs?.url &&
            String(vs?.mimeType || '').includes('video/mp4') &&
            !String(vs.url).includes('odycdn.com')
          ) {
            streams.push({
              itag: Number(vs.itag) || 18,
              label: `${vs.quality || '360p'} (Stream)`,
              mimeType: vs.mimeType || 'video/mp4',
              url: vs.url,
              isMuxed: true,
              height: parseInt(String(vs.quality || '360'), 10) || 360,
            });
          }
        }
      }
    } catch {
      // Fall back cleanly
    }
  }

  // Fallback metadata from ytInitialData
  if (!title) {
    const primary = collectObjectsByKey(ytData, 'videoPrimaryInfoRenderer')[0];
    title = textOf(primary?.title) || `YouTube Video (${videoId})`;
    views = views || textOf(primary?.viewCount?.videoViewCountRenderer?.viewCount);
  }
  const secInfo = collectObjectsByKey(ytData, 'videoSecondaryInfoRenderer')[0];
  if (!author) {
    author = textOf(secInfo?.owner?.videoOwnerRenderer?.title) || 'YouTube Creator';
  }
  subscribers = textOf(secInfo?.owner?.videoOwnerRenderer?.subscriberCountText) || '';

  // Optional parallel fetch: top comments + English/primary VTT transcript cues
  const comments: Array<{ author: string; text: string; likes: string; published: string }> = [];
  const preferredCaption = captions.find((c) => c.lang.startsWith('en')) || captions[0];

  await Promise.allSettled([
    (async () => {
      if (!apiKey || !ytData) return;
      const continuations = collectObjectsByKey(ytData, 'continuationCommand');
      const commentToken = continuations.find((c) => typeof c?.token === 'string')?.token;
      if (!commentToken) return;
      const cRes = await fetcher(`https://www.youtube.com/youtubei/v1/next?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        timeoutMs: 3500,
        headers: { 'Content-Type': 'application/json', 'User-Agent': UA_DESKTOP },
        body: JSON.stringify({
          continuation: commentToken,
          context: { client: { clientName: 'WEB', clientVersion: '2.20250201.01.00', hl: 'en', gl: 'US' } },
        }),
      });
      const cj = await cRes.json();
      const mutations = collectObjectsByKey(cj, 'commentEntityPayload');
      for (const cm of mutations.slice(0, 14)) {
        const text = cm?.properties?.content?.content;
        const cAuthor = cm?.author?.displayName;
        if (text && cAuthor) {
          comments.push({
            author: cAuthor,
            text,
            likes: cm?.toolbar?.likeCountNotliked || '',
            published: cm?.properties?.publishedTime || '',
          });
        }
      }
    })(),
    (async () => {
      if (!preferredCaption) return;
      const vRes = await fetcher(preferredCaption.vttUrl, {
        method: 'GET',
        timeoutMs: 2200,
        headers: { 'User-Agent': UA_DESKTOP },
      });
      if (vRes.status >= 200 && vRes.status < 300) {
        const vttText = await vRes.text();
        transcriptCues = parseVttCues(vttText, 180);
      }
    })(),
  ]);

  return {
    title,
    author,
    channelId,
    subscribers,
    views,
    description,
    streams,
    audioStream,
    captions,
    transcriptCues,
    comments,
    playabilityError,
  };
}

export async function buildStealthYouTubeHtml(
  targetUrl: URL,
  _mobileMode = false,
  upstreamFetcher: YouTubeUpstreamFetcher = defaultFetch
): Promise<{ html: string; finalUrl: string; status: number } | null> {
  try {
    const host = targetUrl.hostname.replace(/^www\./, '').toLowerCase();
    let normalized = new URL(targetUrl.href);
    if (host === 'youtu.be') {
      const vid = normalized.pathname.replace(/^\/+/, '').split('/')[0];
      if (!vid) return null;
      const tParam = normalized.searchParams.get('t') || normalized.searchParams.get('start');
      normalized = new URL(`https://www.youtube.com/watch?v=${encodeURIComponent(vid)}`);
      if (tParam) normalized.searchParams.set('t', tParam);
    } else if (
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      normalized.hostname = 'www.youtube.com';
    }

    const pathname = normalized.pathname;
    const isEmbedPage =
      pathname.startsWith('/embed/') && pathname.split('/').filter(Boolean).length >= 2;
    const isShortsHome = pathname === '/shorts' || pathname === '/shorts/';
    const isShortPage = pathname.startsWith('/shorts/') && pathname.split('/').filter(Boolean).length >= 2;
    const isWatch =
      (pathname === '/watch' && normalized.searchParams.has('v')) || isShortPage;
    const isSearch = pathname === '/results' && normalized.searchParams.has('search_query');
    const isChannel =
      pathname.startsWith('/@') ||
      pathname.startsWith('/channel/') ||
      pathname.startsWith('/c/') ||
      pathname.startsWith('/user/');

    // -1. PROXIED / EMBED PLAYER (/embed/<videoId>) — supports ?mode=iframe, ?mode=hellhole, or clean direct/nocookie playback
    if (isEmbedPage) {
      const embedVid = (pathname.split('/').filter(Boolean)[1] || '').trim();
      if (!embedVid) return null;
      const startSec = parseTimestampParam(
        normalized.searchParams.get('start') || normalized.searchParams.get('t')
      );
      const shouldLoop = normalized.searchParams.get('loop') === '1';
      const requestedMode = (normalized.searchParams.get('mode') || '').trim().toLowerCase();
      const forceIframeMode = requestedMode === 'iframe';
      const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(embedVid)}`;
      const { html, status } = await fetchYtHtml(watchUrl, upstreamFetcher);
      const ytData = extractBalancedJson(html, 'var ytInitialData =');
      const playerResp = extractBalancedJson(html, 'var ytInitialPlayerResponse =');
      const apiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1] || null;
      const info = await resolveWatchStreamsAndComments(embedVid, ytData, apiKey, upstreamFetcher, playerResp);
      const hhVerdict = evaluateYouTubeHellholeTrigger({
        title: info.title,
        description: info.description,
        author: info.author,
      });
      const isHellholeActive = requestedMode === 'hellhole' || hhVerdict.triggered;
      const muxed360 = info.streams.find((s) => s.isMuxed);
      const posterUrl = `https://i.ytimg.com/vi/${encodeURIComponent(embedVid)}/hqdefault.jpg`;
      const tracksHtml = info.captions
        .map(
          (c) =>
            `<track kind="subtitles" src="${escHtml(c.vttUrl)}" srclang="${escHtml(c.lang)}" label="${escHtml(c.name)}" />`
        )
        .join('');
      const loopParams = shouldLoop ? `&loop=1&playlist=${encodeURIComponent(embedVid)}` : '';
      const clientFallbackEmbedUrl = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(embedVid)}?autoplay=1&playsinline=1&rel=0${loopParams}${startSec > 0 ? `&start=${startSec}` : ''}`;

      const hhTicket = hhVerdict.ticketCode || 'ERR-SK-9942';
      const hhAgency = hhVerdict.agency || 'StudentKeeper District Deep Inspection Gateway (v9.8.4)';
      const hhReason = hhVerdict.reason || 'Session placed into automated district compliance verification hold.';

      const embedHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escHtml(info.title)} - YouTube</title>
  <style>
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #000; color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; overflow: hidden; }
    .emb-wrap { position: relative; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; background: #000; }
    video, iframe { width: 100%; height: 100%; border: 0; display: block; background: #000; }
    video { object-fit: contain; }
  </style>
</head>
<body>
  <div class="emb-wrap">
    ${
      isHellholeActive
        ? `<div id="ytHellholeStage" style="width:100%;height:100%;background:#eef2f6;color:#0f172a;padding:18px;overflow:auto;display:flex;flex-direction:column;gap:10px;">
            <div style="background:#0f172a;color:#f8fafc;padding:10px 14px;border-radius:6px;display:flex;justify-content:space-between;align-items:center;">
              <strong style="font-size:12px;">${escHtml(hhAgency)}</strong>
              <span style="font-family:monospace;color:#fcd34d;font-size:11px;">${escHtml(hhTicket)}</span>
            </div>
            <div style="background:#fff;border:1px solid #cbd5e1;border-radius:8px;padding:14px;">
              <div style="font-size:13px;font-weight:700;color:#b45309;">MANDATORY STUDENTKEEPER MEDIA QUARANTINE</div>
              <p style="font-size:12px;color:#475569;margin:6px 0;">${escHtml(hhReason)}</p>
              <div style="font-size:11.5px;color:#334155;font-family:monospace;">District Queue #1,842 · Est. Wait: 14h 37m · Step <span id="embHhStep">1</span> of <span id="embHhTotal">14</span></div>
            </div>
            <script>
              (function(){
                var s = 1, t = 14;
                setInterval(function(){
                  s += 1; if (s >= t) t += 5;
                  var se = document.getElementById('embHhStep'); var te = document.getElementById('embHhTotal');
                  if (se) se.textContent = String(s); if (te) te.textContent = String(t);
                }, 2200);
              })();
            </script>
          </div>`
        : muxed360?.url && !forceIframeMode
        ? `<video id="ytMainVideo" controls autoplay playsinline${shouldLoop ? ' loop' : ''} preload="metadata" poster="${escHtml(posterUrl)}" src="${escHtml(muxed360.url)}">${tracksHtml}</video>
           <script>
             (function(){
               var v = document.getElementById('ytMainVideo');
               if (!v) return;
               var start = ${startSec};
               if (start > 0) {
                 v.addEventListener('loadedmetadata', function(){ try { v.currentTime = start; } catch (e) {} }, { once: true });
               }
               v.play().catch(function(){});
             })();
           </script>`
        : `<iframe id="ytEmbedFrame" data-yt-embed-player="1" referrerpolicy="strict-origin-when-cross-origin" src="${escHtml(clientFallbackEmbedUrl)}" allow="autoplay; fullscreen; picture-in-picture; encrypted-media; accelerometer; gyroscope; clipboard-write" allowfullscreen></iframe>`
    }
  </div>
</body>
</html>`;

      return {
        html: embedHtml,
        finalUrl: watchUrl,
        status: status || 200,
      };
    }

    // 0. SHORTS FEED (/shorts)
    if (isShortsHome) {
      const [feedSearchRes, directShortRes] = await Promise.allSettled([
        fetchYtHtml('https://www.youtube.com/results?search_query=%23shorts', upstreamFetcher),
        fetchYtHtml('https://www.youtube.com/shorts', upstreamFetcher),
      ]);
      const collected: YouTubeVideoCard[] = [];
      if (feedSearchRes.status === 'fulfilled') {
        const d = extractBalancedJson(feedSearchRes.value.html, 'var ytInitialData =');
        collected.push(...extractVideoCards(d, 36).filter((c) => c.isShort || /shorts/i.test(c.title)));
      }
      if (directShortRes.status === 'fulfilled') {
        const d2 = extractBalancedJson(directShortRes.value.html, 'var ytInitialData =');
        const rw = collectObjectsByKey(d2, 'reelWatchEndpoint');
        for (const r of rw) {
          if (r?.videoId) {
            collected.unshift({
              id: String(r.videoId),
              title: 'Trending Short',
              author: 'YouTube Shorts',
              channelUrl: 'https://www.youtube.com/shorts',
              views: '',
              published: '',
              duration: 'SHORTS',
              thumbnail: pickThumbnail(r?.thumbnail?.thumbnails, String(r.videoId)),
              avatar: '',
              isShort: true,
            });
          }
        }
      }
      const seenShorts = new Set<string>();
      const dedupedShorts = collected.filter((c) => {
        if (!c.id || seenShorts.has(c.id)) return false;
        seenShorts.add(c.id);
        return true;
      });
      const rankedShorts = rankNextVideos({
        currentVideo: {
          id: '__shorts_home__',
          title: 'Trending Shorts',
          author: 'YouTube Shorts',
          isShort: true,
        },
        candidates: dedupedShorts,
      });
      const shortsList = rankedShorts;
      let featured = rankedShorts[0];
      let featuredHtml = '';
      if (featured) {
        let shortStreamSrc = '';
        for (const candidate of shortsList.slice(0, 3)) {
          try {
            const shortWatchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(candidate.id)}`;
            const { html: swHtml } = await fetchYtHtml(shortWatchUrl, upstreamFetcher);
            const swData = extractBalancedJson(swHtml, 'var ytInitialData =');
            const swPlayerResp = extractBalancedJson(swHtml, 'var ytInitialPlayerResponse =');
            const swKey = swHtml.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1] || null;
            const swInfo = await resolveWatchStreamsAndComments(candidate.id, swData, swKey, upstreamFetcher, swPlayerResp);
            const foundUrl = swInfo.streams.find((s) => s.isMuxed)?.url || '';
            if (foundUrl) {
              featured = candidate;
              shortStreamSrc = foundUrl;
              break;
            }
          } catch {
            // Try next short candidate
          }
        }
        const shortIframeParam = normalized.searchParams.get('mode') === 'iframe';
        const embedShortUrl = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(featured.id)}?autoplay=1&loop=1&playlist=${encodeURIComponent(featured.id)}&playsinline=1&rel=0`;
        const posterShortUrl = `https://i.ytimg.com/vi/${encodeURIComponent(featured.id)}/hqdefault.jpg`;
        const nextRankedShort = rankNextVideos({
          currentVideo: {
            id: featured.id,
            title: featured.title,
            author: featured.author,
            description: featured.description,
            isShort: true,
          },
          candidates: shortsList,
        });
        const nextShort = nextRankedShort[0] || shortsList.find((s) => s.id !== featured.id) || shortsList[1];
        const nextShortHref = nextShort
          ? `https://www.youtube.com/shorts/${encodeURIComponent(nextShort.id)}${shortIframeParam ? '?mode=iframe' : ''}`
          : 'https://www.youtube.com/shorts';
        featuredHtml = `
          <div class="shorts-stage" style="margin-bottom:26px;">
            <div>
              <div class="player-shell short-player" id="ytShortsStage">
                ${
                  shortStreamSrc && !shortIframeParam
                    ? `<video id="ytMainVideo" controls autoplay playsinline loop preload="metadata" poster="${escHtml(posterShortUrl)}" src="${escHtml(shortStreamSrc)}"></video>`
                    : `<iframe id="ytEmbedFrame" data-yt-embed-player="1" referrerpolicy="strict-origin-when-cross-origin" src="${escHtml(embedShortUrl)}" allow="autoplay; fullscreen; picture-in-picture; encrypted-media; accelerometer; gyroscope; clipboard-write" allowfullscreen></iframe>`
                }
              </div>
              <div class="player-bar" style="max-width:400px;margin:10px auto 0;">
                <a class="qbtn active" href="${escHtml(`https://www.youtube.com/shorts/${encodeURIComponent(featured.id)}${shortIframeParam ? '?mode=iframe' : ''}`)}">Comments &amp; Info</a>
                <a class="qbtn" href="${escHtml(`https://www.youtube.com/shorts/${encodeURIComponent(featured.id)}?mode=iframe`)}">Iframe Mode</a>
                <a class="qbtn" href="${escHtml(nextShortHref)}">Next Short →</a>
              </div>
            </div>
            <div>
              <div class="shorts-shelf-title">
                <span>YouTube Shorts Feed</span>
                <span style="font-size:12px;color:#94a3b8;font-weight:500;">${shortsList.length} Shorts ranked</span>
              </div>
              ${renderShortsGrid(shortsList.slice(0, 24))}
            </div>
          </div>`;
      } else {
        featuredHtml = renderShortsGrid(shortsList);
      }

      return {
        html: renderYouTubeShell({
          pageTitle: 'Shorts - YouTube',
          activeChip: 'Shorts',
          bodyHtml: featuredHtml || '<div style="padding:36px;text-align:center;color:#94a3b8;">No Shorts loaded right now. Try searching #shorts above.</div>',
        }),
        finalUrl: 'https://www.youtube.com/shorts',
        status: 200,
      };
    }

    // 1. WATCH / SHORTS PAGE
    if (isWatch) {
      const videoId = isShortPage
        ? (pathname.split('/').filter(Boolean)[1] || '').trim()
        : (normalized.searchParams.get('v') || '').trim();
      if (!videoId) return null;

      const startSec = parseTimestampParam(
        normalized.searchParams.get('t') || normalized.searchParams.get('start')
      );
      const requestedMode = (normalized.searchParams.get('mode') || '').trim().toLowerCase();
      const forceIframeMode = requestedMode === 'iframe';
      const forceHellholeMode = requestedMode === 'hellhole';
      const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
      const [{ html, status }, relatedShortsRes] = await Promise.all([
        fetchYtHtml(watchUrl, upstreamFetcher),
        isShortPage
          ? fetchYtHtml('https://www.youtube.com/results?search_query=%23shorts', upstreamFetcher).catch(() => null)
          : Promise.resolve(null),
      ]);
      const ytData = extractBalancedJson(html, 'var ytInitialData =');
      const playerResp = extractBalancedJson(html, 'var ytInitialPlayerResponse =');
      const apiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1] || null;
      let rawRelated = extractVideoCards(ytData, 24).filter((c) => c.id !== videoId);
      if (isShortPage && relatedShortsRes) {
        const sd = extractBalancedJson(relatedShortsRes.html, 'var ytInitialData =');
        const extraShorts = extractVideoCards(sd, 16).filter((c) => c.id !== videoId && c.isShort);
        const seenRel = new Set(extraShorts.map((c) => c.id));
        rawRelated = [...extraShorts, ...rawRelated.filter((r) => !seenRel.has(r.id))].slice(0, 24);
      }
      const info = await resolveWatchStreamsAndComments(videoId, ytData, apiKey, upstreamFetcher, playerResp);

      const hellholeVerdict = evaluateYouTubeHellholeTrigger({
        title: info.title,
        description: info.description,
        author: info.author,
      });
      const isAutoHellhole = hellholeVerdict.triggered;
      const isHellholeActive = forceHellholeMode || isAutoHellhole;

      // Record watch history so subsequent videos optimize recommendations without ping-pong loops
      if (!isAutoHellhole) {
        recordYouTubeWatchHistory({ id: videoId, title: info.title, author: info.author });
      }

      const rankedRelated = rankNextVideos({
        currentVideo: {
          id: videoId,
          title: info.title,
          author: info.author,
          description: info.description,
          isShort: isShortPage,
        },
        candidates: rawRelated,
      });

      const muxed360 = info.streams.find((s) => s.isMuxed);
      const hd720 = info.streams.find((s) => s.height === 720);
      const hd1080 = info.streams.find((s) => s.height === 1080);

      const qualityButtons: Array<{ key: string; label: string; vAttr: string; aAttr: string }> = [];
      if (muxed360) {
        qualityButtons.push({ key: '360', label: muxed360.label, vAttr: muxed360.url, aAttr: '' });
      }
      if (hd720 && info.audioStream) {
        qualityButtons.push({ key: '720', label: '720p HD', vAttr: hd720.url, aAttr: info.audioStream.url });
      }
      if (hd1080 && info.audioStream) {
        qualityButtons.push({ key: '1080', label: '1080p FHD', vAttr: hd1080.url, aAttr: info.audioStream.url });
      }
      if (info.audioStream) {
        qualityButtons.push({ key: 'audio', label: 'Audio Only', vAttr: '', aAttr: info.audioStream.url });
      }

      const defaultSrc = muxed360?.url || '';
      const useIframeInitial = !isHellholeActive;
      const loopParams = isShortPage ? `&loop=1&playlist=${encodeURIComponent(videoId)}` : '';
      const embedUrl = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?autoplay=1&playsinline=1&rel=0${loopParams}${startSec > 0 ? `&start=${startSec}` : ''}`;
      const altEmbedUrl = `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?autoplay=1&playsinline=1&rel=0${loopParams}${startSec > 0 ? `&start=${startSec}` : ''}`;
      const posterUrl = `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;

      const tracksHtml = info.captions
        .map(
          (c) =>
            `<track kind="subtitles" src="${escHtml(c.vttUrl)}" srclang="${escHtml(c.lang)}" label="${escHtml(c.name)}" />`
        )
        .join('');

      const qHiddenSources = qualityButtons
        .map(
          (q) =>
            `<div hidden class="yt-qsrc" data-q="${escHtml(q.key)}" data-label="${escHtml(q.label)}"${q.vAttr ? ` data-src="${escHtml(q.vAttr)}"` : ''}${q.aAttr ? ` data-audio="${escHtml(q.aAttr)}"` : ''}></div>`
        )
        .join('');

      const chanUrl = info.channelId
        ? `https://www.youtube.com/channel/${encodeURIComponent(info.channelId)}`
        : 'https://www.youtube.com/';

      const buildRelatedHref = (r: RankedYouTubeVideoCard) => {
        const base =
          isShortPage || r.isShort
            ? `https://www.youtube.com/shorts/${encodeURIComponent(r.id)}`
            : `https://www.youtube.com/watch?v=${encodeURIComponent(r.id)}`;
        return forceIframeMode ? `${base}${base.includes('?') ? '&' : '?'}mode=iframe` : base;
      };

      const topNext = rankedRelated[0] || null;
      const nextVideoHref = topNext ? buildRelatedHref(topNext) : '';

      const upNextHtml = rankedRelated
        .map((r, idx) => {
          const rUrl = buildRelatedHref(r);
          const isTopPick = idx === 0;
          return `<a class="un-card${isTopPick ? ' algo-top' : ''}" href="${escHtml(rUrl)}" data-algo-score="${r.algoScore}">
            <div class="thumb-wrap">
              <img src="${escHtml(r.thumbnail)}" alt="" loading="lazy" />
              ${r.duration ? `<span class="dur${r.isShort ? ' short' : ''}">${escHtml(r.duration)}</span>` : ''}
            </div>
            <div style="min-width:0;flex:1;">
              <div class="card-title" style="font-size:13px;">${escHtml(r.title)}</div>
              <div class="card-sub">${escHtml(r.author)}</div>
              ${r.views ? `<div class="card-sub">${escHtml(r.views)}</div>` : ''}
              <span class="algo-badge${isTopPick ? ' top' : ''}">${isTopPick ? `Next Pick · ${escHtml(r.algoReason)}` : escHtml(r.algoReason)}</span>
            </div>
          </a>`;
        })
        .join('');

      const commentsHtml = info.comments.length
        ? info.comments
            .map(
              (cm) => `<div class="comment">
                <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:4px;font-size:12px;color:#94a3b8;">
                  <strong style="color:#f1f5f9;">${escHtml(cm.author)}</strong>
                  <span>${escHtml(cm.published)}${cm.likes ? ` · 👍 ${escHtml(cm.likes)}` : ''}</span>
                </div>
                <div style="white-space:pre-wrap;word-break:break-word;">${escHtml(cm.text)}</div>
              </div>`
            )
            .join('')
        : '<div style="color:#94a3b8;font-size:13px;padding:12px;">No comments loaded for this video.</div>';

      const transcriptHtml = info.transcriptCues.length
        ? `<div class="transcript-list">${info.transcriptCues
            .map(
              (cue) =>
                `<button type="button" class="tr-row ts-jump" data-sec="${cue.startSec}">
                  <span class="tr-time">${escHtml(cue.timeLabel)}</span>
                  <span>${escHtml(cue.text)}</span>
                </button>`
            )
            .join('')}</div>`
        : '<div style="color:#94a3b8;font-size:13px;padding:12px;">No captions or transcript available.</div>';

      const communitySectionHtml = `
        <div class="tab-row">
          <button type="button" class="qbtn active" id="tabBtnComments">Comments (${info.comments.length})</button>
          <button type="button" class="qbtn" id="tabBtnTranscript">Transcript (${info.transcriptCues.length})</button>
        </div>
        <section id="panelComments" class="comments-box">${commentsHtml}</section>
        <section id="panelTranscript" style="display:none;">${transcriptHtml}</section>
      `;

      const hhAgency = hellholeVerdict.agency || 'StudentKeeper District Deep Inspection Gateway (v9.8.4)';
      const hhTicket = hellholeVerdict.ticketCode || 'ERR-SK-9942';
      const hhProfileLabel = hellholeVerdict.profileLabel || 'Manual IT Quarantine Hold';
      const hhReason = hellholeVerdict.reason || 'Endpoint policy audit triggered for active YouTube playback session.';

      const buildHellholeMarkup = () => `
        <div class="hh-stage" id="ytHellholeStage" data-auto-locked="${isAutoHellhole ? '1' : '0'}">
          <div class="hh-topbar">
            <div style="min-width:0;">
              <div style="font-weight:800;letter-spacing:0.4px;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escHtml(hhAgency)}</div>
              <div style="font-size:10.5px;color:#94a3b8;">${escHtml(hhProfileLabel)} · Deep Packet Compliance Inspection</div>
            </div>
            <button type="button" class="hh-badge" id="ytHhTicketBtn" title="Reference Code">${escHtml(hhTicket)}</button>
          </div>
          <div class="hh-body">
            <div>
              <div style="font-size:11px;font-weight:800;color:#b45309;text-transform:uppercase;letter-spacing:0.5px;">Mandatory District Filter Verification Hold</div>
              <div style="font-size:14px;font-weight:700;color:#0f172a;margin-top:2px;">${escHtml(hhReason)}</div>
            </div>
            <div>
              <div style="display:flex;justify-content:space-between;font-size:11.5px;font-weight:600;color:#334155;margin-bottom:4px;">
                <span id="ytHhStepLbl">Verification Step 1 of 14 · District Queue #1,842 (Est. Wait: 14h 37m)</span>
                <span id="ytHhPctLbl" style="font-family:monospace;">44%</span>
              </div>
              <div class="hh-pbar"><div class="hh-pfill" id="ytHhProgressFill" style="width:44%;"></div></div>
            </div>
            <div class="hh-checks" id="ytHhChecklist">
              <label><input type="checkbox" class="hh-chk" /> <span>Attest workstation is enrolled under managed StudentKeeper TLS certificate</span></label>
              <label><input type="checkbox" class="hh-chk" /> <span>Confirm video hash matches district-approved curriculum whitelist</span></label>
            </div>
            <div class="hh-log" id="ytHhLogBox">
              <div>[${escHtml(hhTicket)}] Session intercepted for mandatory IT policy review.</div>
              <div>[01/14] Evaluating ContentKeeper / StudentKeeper media category policy...</div>
            </div>
            <div class="hh-actions">
              <button type="button" class="hh-btn primary" id="ytHhRetryBtn">Retry Verification</button>
              <button type="button" class="hh-btn" id="ytHhDiagBtn">Run Diagnostics</button>
              <button type="button" class="hh-btn" id="ytHhSkipBtn">Bypass Check</button>
              <button type="button" class="hh-btn warn" id="ytHhEscBtn">Escalate to Helpdesk</button>
              ${!isAutoHellhole ? `<button type="button" class="hh-btn" id="ytHhReleaseBtn" style="margin-left:auto;">Exit Hellhole</button>` : ''}
            </div>
            <form class="hh-unlock" id="ytHhUnlockForm">
              <input type="password" id="ytHhPassInput" placeholder="Admin override code" />
              <button type="submit" class="hh-btn primary">Authorize</button>
            </form>
          </div>
        </div>`;

      const initialPlayerHtml = isHellholeActive
        ? buildHellholeMarkup()
        : useIframeInitial
          ? `<iframe id="ytEmbedFrame" data-yt-embed-player="1" referrerpolicy="strict-origin-when-cross-origin" src="${escHtml(embedUrl)}" allow="autoplay; fullscreen; picture-in-picture; encrypted-media; accelerometer; gyroscope; clipboard-write" allowfullscreen></iframe>`
          : `<video id="ytMainVideo" controls autoplay playsinline${isShortPage ? ' loop' : ''} preload="metadata" poster="${escHtml(posterUrl)}" src="${escHtml(defaultSrc)}">${tracksHtml}</video>
             <audio id="ytSyncAudio" preload="none"></audio>`;

      const initialModeText = isHellholeActive
        ? 'IT Hellhole Mode'
        : useIframeInitial
          ? 'Iframe Mode (nocookie)'
          : 'Direct Ad-Free Stream';

      const nextShortTarget = isShortPage && topNext
        ? `https://www.youtube.com/shorts/${encodeURIComponent(topNext.id)}${forceIframeMode ? '?mode=iframe' : ''}`
        : '';

      const playerSectionHtml = `
        <div class="watch-layout" id="ytWatchLayout" data-start-sec="${startSec}" data-next-url="${escHtml(nextVideoHref)}" data-iframe-mode="${useIframeInitial ? '1' : '0'}" data-hellhole-auto="${isAutoHellhole ? '1' : '0'}" data-hh-agency="${escHtml(hhAgency)}" data-hh-ticket="${escHtml(hhTicket)}" data-hh-reason="${escHtml(hhReason)}">
          <div>
            <div class="player-shell${isShortPage ? ' short-player' : ''}" id="ytPlayerShell">
              ${initialPlayerHtml}
            </div>
            ${qHiddenSources}
            <div class="player-bar">
              <div class="ctrl-group" id="ytPlaybackTools">
                <button type="button" class="qbtn" id="ytSpeedBtn" title="Cycle playback speed">1.0x</button>
                <button type="button" class="qbtn${isShortPage ? ' active' : ''}" id="ytLoopBtn" title="Toggle repeat loop">Loop</button>
                <button type="button" class="qbtn" id="ytTheaterBtn" title="Toggle theater width">Theater</button>
                <button type="button" class="qbtn active" id="ytAutoplayBtn" title="Auto-advance using YouTube recommendation algorithm">Autoplay: On</button>
                ${nextVideoHref ? `<a class="qbtn active" id="ytNextVideoBtn" href="${escHtml(nextVideoHref)}">Next Video →</a>` : ''}
                ${nextShortTarget && nextShortTarget !== nextVideoHref ? `<a class="qbtn active" href="${escHtml(nextShortTarget)}">Next Short →</a>` : ''}
                ${isShortPage ? `<a class="qbtn" href="${escHtml(watchUrl)}">Full Watch</a>` : ''}
                <span id="ytModeLabel" style="color:#94a3b8;font-size:11.5px;margin-left:4px;">
                  ${escHtml(initialModeText)}
                </span>
              </div>
              <div class="ctrl-group" id="ytQualityBtns">
                ${qualityButtons
                  .map(
                    (q, idx) =>
                      `<button type="button" class="qbtn${idx === 0 && !useIframeInitial && !isHellholeActive ? ' active' : ''}" data-qbtn="${escHtml(q.key)}">${escHtml(q.label)}</button>`
                  )
                  .join('')}
                <button type="button" class="qbtn${useIframeInitial && !isHellholeActive ? ' active' : ''}" id="ytEmbedBtn" data-embed="${escHtml(embedUrl)}">Iframe Mode</button>
                <button type="button" class="qbtn" id="ytAltEmbedBtn" data-embed="${escHtml(altEmbedUrl)}">Alt Embed</button>
                <button type="button" class="qbtn${isHellholeActive ? ' active' : ''}" id="ytHellholeBtn" style="${isHellholeActive ? 'background:#b91c1c;border-color:#ef4444;color:#fff;' : ''}">IT Hellhole</button>
              </div>
            </div>
            <h1 class="v-title">${escHtml(info.title)}</h1>
            <div class="v-channel-row">
              <div>
                <a href="${escHtml(chanUrl)}" style="font-weight:700;font-size:14px;color:#f8fafc;">${escHtml(info.author)}</a>
                <div style="font-size:12px;color:#94a3b8;">
                  ${[info.subscribers, info.views].filter(Boolean).map(escHtml).join(' · ')}
                </div>
              </div>
              <a class="qbtn" href="${escHtml(chanUrl)}">View Channel →</a>
            </div>
            ${
              info.description
                ? `<details class="desc-box" open><summary style="cursor:pointer;font-weight:600;color:#f8fafc;">Description (click timestamps to jump)</summary><div style="margin-top:8px;">${linkifyDescriptionTimestamps(info.description)}</div></details>`
                : ''
            }
            ${communitySectionHtml}
          </div>
          <aside>
            <h3 style="margin:0 0 10px;font-size:14px;color:#cbd5e1;">${isShortPage ? 'More Shorts (Ranked)' : 'Up Next · Algorithm'}</h3>
            <div class="upnext" id="ytUpNextList">${upNextHtml || '<div style="color:#94a3b8;font-size:13px;">No related videos found.</div>'}</div>
          </aside>
        </div>
        <script>
          (function() {
            var layout = document.getElementById('ytWatchLayout');
            var shell = document.getElementById('ytPlayerShell');
            var btnsWrap = document.getElementById('ytQualityBtns');
            var modeLabel = document.getElementById('ytModeLabel');
            if (!shell || !btnsWrap || !layout) return;

            var startSec = Number(layout.getAttribute('data-start-sec') || '0');
            var speeds = [1, 1.25, 1.5, 2, 0.5, 0.75];
            var speedIdx = 0;
            var speedBtn = document.getElementById('ytSpeedBtn');
            var loopBtn = document.getElementById('ytLoopBtn');
            var theaterBtn = document.getElementById('ytTheaterBtn');
            var autoplayBtn = document.getElementById('ytAutoplayBtn');
            var nextVideoBtn = document.getElementById('ytNextVideoBtn');
            var hellholeBtn = document.getElementById('ytHellholeBtn');
            var autoplayEnabled = true;
            var hhTimer = null;

            function getActiveVideo() {
              return document.getElementById('ytMainVideo');
            }

            function syncNextLinksIframeMode(enabled) {
              var anchors = document.querySelectorAll('#ytUpNextList a, #ytNextVideoBtn');
              for (var i = 0; i < anchors.length; i++) {
                try {
                  var u = new URL(anchors[i].getAttribute('href'), 'https://www.youtube.com');
                  if (enabled) u.searchParams.set('mode', 'iframe');
                  else u.searchParams.delete('mode');
                  anchors[i].setAttribute('href', u.href);
                } catch (e) {}
              }
              if (nextVideoBtn) {
                layout.setAttribute('data-next-url', nextVideoBtn.getAttribute('href') || '');
              }
            }

            function stopHellholeLoop() {
              if (hhTimer) {
                clearInterval(hhTimer);
                hhTimer = null;
              }
            }

            function wireHellholeStage() {
              var stage = document.getElementById('ytHellholeStage');
              if (!stage) return;
              stopHellholeLoop();

              var step = 1, total = 14, pct = 44, loops = 0, qRank = 1842, waitMins = 877;
              var stepLbl = document.getElementById('ytHhStepLbl');
              var pctLbl = document.getElementById('ytHhPctLbl');
              var pFill = document.getElementById('ytHhProgressFill');
              var logBox = document.getElementById('ytHhLogBox');
              var checklist = document.getElementById('ytHhChecklist');
              var ticketBtn = document.getElementById('ytHhTicketBtn');
              var unlockForm = document.getElementById('ytHhUnlockForm');
              var passInput = document.getElementById('ytHhPassInput');
              var releaseBtn = document.getElementById('ytHhReleaseBtn');
              var ticket = layout.getAttribute('data-hh-ticket') || 'ERR-SK-9942';

              var extraChecks = [
                'Verify TLS inspection intermediate root thumbprint against MDM store',
                'Reconcile StudentKeeper classroom teacher session lease',
                'Attest zero VPN/proxy split-tunnel active on endpoint en0',
                'Await district ContentKeeper cloud signature refresh ACK'
              ];

              function fmtWait(mins) {
                return Math.floor(mins / 60) + 'h ' + String(mins % 60).padStart(2, '0') + 'm';
              }

              function appendLog(msg) {
                if (!logBox) return;
                var line = document.createElement('div');
                line.textContent = '[' + String(step).padStart(2, '0') + '/' + String(total).padStart(2, '0') + '] ' + msg;
                logBox.appendChild(line);
                while (logBox.children.length > 16) logBox.removeChild(logBox.firstChild);
                logBox.scrollTop = logBox.scrollHeight;
              }

              function renderHh() {
                if (stepLbl) {
                  stepLbl.textContent = 'Verification Step ' + step + ' of ' + total + ' · District Queue #' + qRank.toLocaleString() + ' (Est. Wait: ' + fmtWait(waitMins) + ')';
                }
                if (pctLbl) pctLbl.textContent = pct + '%';
                if (pFill) pFill.style.width = pct + '%';
              }

              function tickHh(kind, note) {
                step += 1;
                if (kind === 'retry') {
                  total += 3; pct = Math.max(24, pct - 18); loops += 1; qRank += 47; waitMins += 35;
                } else if (kind === 'skip') {
                  total += 4; pct = Math.max(28, pct - 14); loops += 1; qRank += 118; waitMins += 64;
                } else if (kind === 'escalate') {
                  total += 5; pct = Math.max(19, pct - 21); loops += 1; qRank += 250; waitMins += 140;
                  note = 'IT Ticket #' + (40900 + loops) + ' escalated; endpoint pinned until officer sign-off.';
                } else if (kind === 'diag') {
                  total += 2; pct = Math.min(96, pct + 2); waitMins += 12;
                } else {
                  if (pct >= 95) {
                    total += 3; pct = 74; loops += 1; waitMins += 18;
                    note = 'Detected unverified StudentKeeper policy delta (+3 mandatory checks).';
                  } else {
                    pct = Math.min(97, pct + (pct < 80 ? 7 : 3));
                  }
                }
                appendLog(note || 'Polling StudentKeeper compliance broker for clearance token...');
                renderHh();
              }

              var rBtn = document.getElementById('ytHhRetryBtn');
              var dBtn = document.getElementById('ytHhDiagBtn');
              var sBtn = document.getElementById('ytHhSkipBtn');
              var eBtn = document.getElementById('ytHhEscBtn');
              if (rBtn) rBtn.addEventListener('click', function() { tickHh('retry', 'Manual retry queued: restarting StudentKeeper batch (+3 checks).'); });
              if (dBtn) dBtn.addEventListener('click', function() { tickHh('diag', 'Diagnostics bundle queued: hashing browser trust store...'); });
              if (sBtn) sBtn.addEventListener('click', function() { tickHh('skip', 'Override denied (' + ticket + '): mandatory secondary audit appended.'); });
              if (eBtn) eBtn.addEventListener('click', function() { tickHh('escalate', ''); });

              if (checklist) {
                checklist.addEventListener('change', function(ev) {
                  var inp = ev.target;
                  if (!inp || !inp.classList || !inp.classList.contains('hh-chk')) return;
                  if (inp.checked && checklist.querySelectorAll('label').length < 8) {
                    var nextText = extraChecks[checklist.querySelectorAll('label').length % extraChecks.length];
                    var lbl = document.createElement('label');
                    lbl.innerHTML = '<input type="checkbox" class="hh-chk" /> <span>' + nextText + '</span>';
                    checklist.appendChild(lbl);
                  }
                  tickHh('diag', 'Attestation recorded; appending follow-up compliance verification.');
                });
              }

              function exitHellholeToIframe() {
                stopHellholeLoop();
                var embBtn = document.getElementById('ytEmbedBtn');
                var embUrl = embBtn && embBtn.getAttribute('data-embed');
                if (embUrl) mountEmbedIframe(embUrl, embBtn);
              }

              if (releaseBtn) {
                releaseBtn.addEventListener('click', exitHellholeToIframe);
              }
              if (ticketBtn && unlockForm) {
                ticketBtn.addEventListener('dblclick', function() {
                  unlockForm.style.display = unlockForm.style.display === 'flex' ? 'none' : 'flex';
                });
              }
              if (unlockForm && passInput) {
                unlockForm.addEventListener('submit', function(ev) {
                  ev.preventDefault();
                  if (passInput.value.trim() === 'W1kipedia') {
                    exitHellholeToIframe();
                  } else {
                    passInput.value = '';
                    tickHh('skip', 'Invalid admin passcode — quarantine lock extended.');
                  }
                });
              }

              hhTimer = setInterval(function() { tickHh('tick'); }, 3000);
            }

            if (document.getElementById('ytHellholeStage')) {
              wireHellholeStage();
            }

            function mountHellholeMode() {
              cleanupMedia();
              var allBtns = btnsWrap.querySelectorAll('button');
              for (var i = 0; i < allBtns.length; i++) {
                allBtns[i].classList.remove('active');
                allBtns[i].style.background = '';
                allBtns[i].style.borderColor = '';
                allBtns[i].style.color = '';
              }
              if (hellholeBtn) {
                hellholeBtn.classList.add('active');
                hellholeBtn.style.background = '#b91c1c';
                hellholeBtn.style.borderColor = '#ef4444';
                hellholeBtn.style.color = '#fff';
              }
              var agency = layout.getAttribute('data-hh-agency') || 'StudentKeeper District Deep Inspection Gateway (v9.8.4)';
              var ticket = layout.getAttribute('data-hh-ticket') || 'ERR-SK-9942';
              var reason = layout.getAttribute('data-hh-reason') || 'Endpoint policy audit triggered for active YouTube playback session.';
              var isAuto = layout.getAttribute('data-hellhole-auto') === '1';
              shell.innerHTML =
                '<div class="hh-stage" id="ytHellholeStage" data-auto-locked="' + (isAuto ? '1' : '0') + '">' +
                '  <div class="hh-topbar">' +
                '    <div style="min-width:0;"><div style="font-weight:800;letter-spacing:0.4px;text-transform:uppercase;">' + agency + '</div><div style="font-size:10.5px;color:#94a3b8;">StudentKeeper Media Quarantine</div></div>' +
                '    <button type="button" class="hh-badge" id="ytHhTicketBtn">' + ticket + '</button>' +
                '  </div>' +
                '  <div class="hh-body">' +
                '    <div><div style="font-size:11px;font-weight:800;color:#b45309;text-transform:uppercase;">Mandatory District Filter Verification Hold</div><div style="font-size:14px;font-weight:700;color:#0f172a;margin-top:2px;">' + reason + '</div></div>' +
                '    <div><div style="display:flex;justify-content:space-between;font-size:11.5px;font-weight:600;color:#334155;margin-bottom:4px;"><span id="ytHhStepLbl">Verification Step 1 of 14 · District Queue #1,842 (Est. Wait: 14h 37m)</span><span id="ytHhPctLbl" style="font-family:monospace;">44%</span></div><div class="hh-pbar"><div class="hh-pfill" id="ytHhProgressFill" style="width:44%;"></div></div></div>' +
                '    <div class="hh-checks" id="ytHhChecklist"><label><input type="checkbox" class="hh-chk" /> <span>Attest workstation is enrolled under managed StudentKeeper TLS certificate</span></label><label><input type="checkbox" class="hh-chk" /> <span>Confirm video hash matches district-approved curriculum whitelist</span></label></div>' +
                '    <div class="hh-log" id="ytHhLogBox"><div>[' + ticket + '] Session intercepted for mandatory IT policy review.</div></div>' +
                '    <div class="hh-actions"><button type="button" class="hh-btn primary" id="ytHhRetryBtn">Retry Verification</button><button type="button" class="hh-btn" id="ytHhDiagBtn">Run Diagnostics</button><button type="button" class="hh-btn" id="ytHhSkipBtn">Bypass Check</button><button type="button" class="hh-btn warn" id="ytHhEscBtn">Escalate to Helpdesk</button>' + (!isAuto ? '<button type="button" class="hh-btn" id="ytHhReleaseBtn" style="margin-left:auto;">Exit Hellhole</button>' : '') + '</div>' +
                '    <form class="hh-unlock" id="ytHhUnlockForm"><input type="password" id="ytHhPassInput" placeholder="Admin override code" /><button type="submit" class="hh-btn primary">Authorize</button></form>' +
                '  </div>' +
                '</div>';
              wireHellholeStage();
              if (modeLabel) modeLabel.textContent = 'IT Hellhole Mode';
            }

            function mountEmbedIframe(rawEmbedUrl, activeBtn) {
              stopHellholeLoop();
              cleanupMedia();
              var allBtns = btnsWrap.querySelectorAll('button');
              for (var i = 0; i < allBtns.length; i++) {
                allBtns[i].classList.remove('active');
                allBtns[i].style.background = '';
                allBtns[i].style.borderColor = '';
                allBtns[i].style.color = '';
              }
              if (activeBtn) activeBtn.classList.add('active');
              var ef = document.createElement('iframe');
              ef.id = 'ytEmbedFrame';
              ef.setAttribute('data-yt-embed-player', '1');
              ef.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
              ef.setAttribute('allow', 'autoplay; fullscreen; picture-in-picture; encrypted-media; accelerometer; gyroscope; clipboard-write');
              ef.setAttribute('allowfullscreen', '');
              ef.src = rawEmbedUrl;
              shell.innerHTML = '';
              shell.appendChild(ef);
              syncNextLinksIframeMode(true);
              if (modeLabel) {
                modeLabel.textContent = (activeBtn && activeBtn.id === 'ytAltEmbedBtn')
                  ? 'Iframe Mode (YouTube)'
                  : 'Iframe Mode (nocookie)';
              }
            }

            function attachVideoHelpers(vidEl) {
              if (!vidEl || vidEl.__ytBound) return;
              vidEl.__ytBound = true;
              var overlay = null;
              function removeOverlay() {
                if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
                overlay = null;
              }
              function showPlayOverlay() {
                if (overlay || !vidEl.paused) return;
                overlay = document.createElement('button');
                overlay.type = 'button';
                overlay.className = 'play-overlay';
                overlay.innerHTML = '<span class="play-overlay-btn"></span><span style="font-size:12px;font-weight:600;text-shadow:0 1px 4px #000;">Click to Play</span>';
                overlay.addEventListener('click', function() {
                  removeOverlay();
                  vidEl.play().catch(function() {});
                });
                shell.appendChild(overlay);
              }
              vidEl.addEventListener('play', removeOverlay);
              vidEl.addEventListener('ended', function() {
                var isLooping = Boolean(vidEl.loop) || (loopBtn && loopBtn.classList.contains('active'));
                var nextHref = layout.getAttribute('data-next-url') || '';
                if (autoplayEnabled && !isLooping && nextHref) {
                  window.location.href = nextHref;
                }
              });
              vidEl.addEventListener('error', function() {
                removeOverlay();
                var embedBtn = document.getElementById('ytEmbedBtn');
                var embedSrc = embedBtn && embedBtn.getAttribute('data-embed');
                if (embedSrc) mountEmbedIframe(embedSrc, embedBtn);
              });
              if (startSec > 0) {
                vidEl.addEventListener('loadedmetadata', function() {
                  try { vidEl.currentTime = startSec; } catch (e) {}
                }, { once: true });
              }
              var p = vidEl.play();
              if (p && typeof p.catch === 'function') {
                p.catch(function() {
                  showPlayOverlay();
                });
              }
            }

            var initVid = document.getElementById('ytMainVideo');
            if (initVid) attachVideoHelpers(initVid);

            if (autoplayBtn) {
              autoplayBtn.addEventListener('click', function() {
                autoplayEnabled = !autoplayEnabled;
                autoplayBtn.classList.toggle('active', autoplayEnabled);
                autoplayBtn.textContent = autoplayEnabled ? 'Autoplay: On' : 'Autoplay: Off';
              });
            }

            if (speedBtn) {
              speedBtn.addEventListener('click', function() {
                speedIdx = (speedIdx + 1) % speeds.length;
                var rate = speeds[speedIdx];
                speedBtn.textContent = rate + 'x';
                var v = getActiveVideo();
                if (v) v.playbackRate = rate;
              });
            }
            if (loopBtn) {
              loopBtn.addEventListener('click', function() {
                var active = loopBtn.classList.toggle('active');
                var v = getActiveVideo();
                if (v) v.loop = active;
              });
            }
            if (theaterBtn) {
              theaterBtn.addEventListener('click', function() {
                theaterBtn.classList.toggle('active');
                layout.classList.toggle('theater');
              });
            }

            // Tab switching: Comments vs Transcript
            var tCom = document.getElementById('tabBtnComments');
            var tTra = document.getElementById('tabBtnTranscript');
            var pCom = document.getElementById('panelComments');
            var pTra = document.getElementById('panelTranscript');
            if (tCom && tTra && pCom && pTra) {
              tCom.addEventListener('click', function() {
                tCom.classList.add('active'); tTra.classList.remove('active');
                pCom.style.display = ''; pTra.style.display = 'none';
              });
              tTra.addEventListener('click', function() {
                tTra.classList.add('active'); tCom.classList.remove('active');
                pTra.style.display = ''; pCom.style.display = 'none';
              });
            }

            // Clickable timestamps in description and transcript
            document.addEventListener('click', function(e) {
              var jumpEl = e.target && e.target.closest ? e.target.closest('.ts-jump') : null;
              if (!jumpEl) return;
              var sec = Number(jumpEl.getAttribute('data-sec') || '0');
              var v = getActiveVideo();
              if (v && !isNaN(sec)) {
                v.currentTime = sec;
                v.play().catch(function(){});
                shell.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
              }
            });

            function cleanupMedia() {
              var v = document.getElementById('ytMainVideo');
              var a = document.getElementById('ytSyncAudio');
              var ao = document.getElementById('ytMainAudioOnly');
              if (v) { try { v.pause(); v.removeAttribute('src'); } catch (e) {} }
              if (a) { try { a.pause(); a.removeAttribute('src'); } catch (e) {} }
              if (ao) { try { ao.pause(); ao.removeAttribute('src'); } catch (e) {} }
            }

            function bindDualSync(videoEl, audioEl, hasDualAudio) {
              if (!videoEl || !audioEl) return;
              if (!hasDualAudio) {
                audioEl.pause();
                audioEl.removeAttribute('src');
                return;
              }
              videoEl.addEventListener('play', function() { audioEl.currentTime = videoEl.currentTime; audioEl.play().catch(function(){}); });
              videoEl.addEventListener('pause', function() { audioEl.pause(); });
              videoEl.addEventListener('seeking', function() { audioEl.currentTime = videoEl.currentTime; });
              videoEl.addEventListener('ratechange', function() { audioEl.playbackRate = videoEl.playbackRate; });
              videoEl.addEventListener('volumechange', function() { audioEl.volume = videoEl.volume; audioEl.muted = videoEl.muted; });
              videoEl.addEventListener('timeupdate', function() {
                if (Math.abs(videoEl.currentTime - audioEl.currentTime) > 0.3 && !videoEl.paused) {
                  audioEl.currentTime = videoEl.currentTime;
                }
              });
            }

            btnsWrap.addEventListener('click', function(e) {
              var btn = e.target && e.target.closest ? e.target.closest('button') : null;
              if (!btn) return;
              if (layout.getAttribute('data-hellhole-auto') === '1' && btn.id !== 'ytHellholeBtn') {
                return;
              }
              if (btn.id === 'ytHellholeBtn') {
                mountHellholeMode();
                return;
              }
              var allBtns = btnsWrap.querySelectorAll('button');
              for (var i = 0; i < allBtns.length; i++) {
                allBtns[i].classList.remove('active');
                allBtns[i].style.background = '';
                allBtns[i].style.borderColor = '';
                allBtns[i].style.color = '';
              }
              btn.classList.add('active');

              if (btn.id === 'ytEmbedBtn' || btn.id === 'ytAltEmbedBtn') {
                mountEmbedIframe(btn.getAttribute('data-embed'), btn);
                return;
              }

              stopHellholeLoop();
              syncNextLinksIframeMode(false);
              var key = btn.getAttribute('data-qbtn');
              var metaEl = document.querySelector('.yt-qsrc[data-q="' + key + '"]');
              if (!metaEl) return;
              var vSrc = metaEl.getAttribute('data-src') || '';
              var aSrc = metaEl.getAttribute('data-audio') || '';

              var existingVid = document.getElementById('ytMainVideo');
              var prevTime = existingVid ? existingVid.currentTime : 0;

              if (key === 'audio' && aSrc) {
                cleanupMedia();
                shell.innerHTML = '<div style="height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;background:#0f172a;"><div style="font-size:14px;font-weight:600;color:#e2e8f0;">Audio-Only Background Stream</div><audio id="ytMainAudioOnly" controls autoplay style="width:100%;max-width:480px;"></audio></div>';
                var ao = document.getElementById('ytMainAudioOnly');
                ao.src = aSrc;
                ao.currentTime = prevTime;
                ao.play().catch(function(){});
                if (modeLabel) modeLabel.textContent = 'Audio-Only Stream';
                return;
              }

              if (!vSrc) return;
              if (!existingVid) {
                shell.innerHTML = '<video id="ytMainVideo" controls autoplay playsinline></video><audio id="ytSyncAudio" preload="auto"></audio>';
                existingVid = document.getElementById('ytMainVideo');
              }
              attachVideoHelpers(existingVid);
              var syncAud = document.getElementById('ytSyncAudio');
              existingVid.src = vSrc;
              existingVid.playbackRate = speeds[speedIdx];
              if (loopBtn && loopBtn.classList.contains('active')) existingVid.loop = true;
              if (aSrc) {
                syncAud.src = aSrc;
                bindDualSync(existingVid, syncAud, true);
              } else {
                bindDualSync(existingVid, syncAud, false);
              }
              existingVid.currentTime = prevTime;
              existingVid.play().catch(function(){});
              if (modeLabel) modeLabel.textContent = 'Direct Ad-Free Stream';
            });
          })();
        </script>`;

      return {
        html: renderYouTubeShell({
          pageTitle: `${info.title} - YouTube`,
          activeChip: isShortPage ? 'Shorts' : '',
          bodyHtml: playerSectionHtml,
        }),
        finalUrl: normalized.href,
        status,
      };
    }

    // 2. SEARCH RESULTS WITH CHANNELS & FILTERS
    if (isSearch) {
      const q = (normalized.searchParams.get('search_query') || '').trim();
      const queryHellhole = evaluateYouTubeHellholeTrigger({ query: q });
      if (queryHellhole.triggered) {
        const searchTrapHtml = `
          <div class="hh-stage" id="ytHellholeStage" style="border:1px solid #cbd5e1;border-radius:10px;overflow:hidden;min-height:360px;">
            <div class="hh-topbar">
              <div><strong>${escHtml(queryHellhole.agency)}</strong> · ${escHtml(queryHellhole.profileLabel)}</div>
              <span class="hh-badge">${escHtml(queryHellhole.ticketCode)}</span>
            </div>
            <div class="hh-body">
              <div style="font-size:12px;font-weight:800;color:#b45309;text-transform:uppercase;">Search Query Held by StudentKeeper Filter Policy</div>
              <div style="font-size:15px;font-weight:700;color:#0f172a;">${escHtml(queryHellhole.reason)}</div>
              <div style="font-size:12px;color:#475569;">Query "${escHtml(q)}" matched district keyword quarantine rules. Endpoint verification queue #1,842 is holding this session.</div>
              <div class="hh-log"><div>[${escHtml(queryHellhole.ticketCode)}] Search blocked at StudentKeeper edge inspection proxy.</div><div>[01/18] Logging keyword audit packet to district SOC...</div></div>
            </div>
          </div>`;
        return {
          html: renderYouTubeShell({
            pageTitle: `${queryHellhole.ticketCode} - StudentKeeper Compliance Hold`,
            query: q,
            bodyHtml: searchTrapHtml,
          }),
          finalUrl: normalized.href,
          status: 200,
        };
      }
      const sp = (normalized.searchParams.get('sp') || '').trim();
      const ytf = (normalized.searchParams.get('ytf') || '').trim();
      const [mainRes, shortsExtraRes] = await Promise.all([
        fetchYtHtml(normalized.href, upstreamFetcher),
        ytf === 'shorts' && !/short/i.test(q)
          ? fetchYtHtml(`https://www.youtube.com/results?search_query=${encodeURIComponent(`${q} #shorts`)}`, upstreamFetcher).catch(() => null)
          : Promise.resolve(null),
      ]);
      const { html, status } = mainRes;
      const ytData = extractBalancedJson(html, 'var ytInitialData =');
      const channelHits = extractChannelCards(ytData, 2);
      let cards = extractVideoCards(ytData, 36);
      if (ytf === 'shorts') {
        const directShorts = cards.filter((c) => c.isShort || /shorts/i.test(c.duration));
        const extraCards = shortsExtraRes
          ? extractVideoCards(extractBalancedJson(shortsExtraRes.html, 'var ytInitialData ='), 36).filter(
              (c) => c.isShort || /shorts/i.test(c.duration)
            )
          : [];
        const seenS = new Set<string>();
        cards = [...directShorts, ...extraCards].filter((c) => {
          if (seenS.has(c.id)) return false;
          seenS.add(c.id);
          return true;
        });
      }

      const buildFilterUrl = (nextSp: string, nextYtf = '') => {
        const u = new URL('https://www.youtube.com/results');
        u.searchParams.set('search_query', q);
        if (nextSp) u.searchParams.set('sp', nextSp);
        if (nextYtf) u.searchParams.set('ytf', nextYtf);
        return u.href;
      };

      const filterBarHtml = `
        <div class="filter-strip">
          <div class="filter-group">
            <span class="filter-lbl">Type:</span>
            ${[
              { label: 'All', sp: '', ytf: '' },
              { label: 'Videos', sp: 'EgIQAQ==', ytf: '' },
              { label: 'Shorts', sp: '', ytf: 'shorts' },
              { label: 'Live', sp: 'EgJAAQ==', ytf: '' },
              { label: 'Channels', sp: 'EgIQAg==', ytf: '' },
            ]
              .map((opt) => {
                const active = ytf ? opt.ytf === ytf : sp === opt.sp && !opt.ytf;
                return `<a class="fbtn${active ? ' active' : ''}" href="${escHtml(buildFilterUrl(opt.sp, opt.ytf))}">${escHtml(opt.label)}</a>`;
              })
              .join('')}
          </div>
          <div class="filter-group">
            <span class="filter-lbl">Date:</span>
            ${[
              { label: 'Today', sp: 'EgIIAg==' },
              { label: 'This week', sp: 'EgIIAw==' },
              { label: 'This month', sp: 'EgIIBA==' },
              { label: 'This year', sp: 'EgIIBQ==' },
            ]
              .map(
                (opt) =>
                  `<a class="fbtn${sp === opt.sp ? ' active' : ''}" href="${escHtml(buildFilterUrl(opt.sp))}">${escHtml(opt.label)}</a>`
              )
              .join('')}
          </div>
          <div class="filter-group">
            <span class="filter-lbl">Sort:</span>
            ${[
              { label: 'Upload date', sp: 'CAI=' },
              { label: 'View count', sp: 'CAM=' },
            ]
              .map(
                (opt) =>
                  `<a class="fbtn${sp === opt.sp ? ' active' : ''}" href="${escHtml(buildFilterUrl(opt.sp))}">${escHtml(opt.label)}</a>`
              )
              .join('')}
          </div>
        </div>`;

      const channelHtml = channelHits.length
        ? channelHits
            .map(
              (ch) => `<div class="ch-banner">
                ${ch.avatar ? `<img src="${escHtml(ch.avatar)}" alt="${escHtml(ch.title)}" />` : ''}
                <div style="flex:1;min-width:180px;">
                  <div style="font-size:16px;font-weight:700;color:#f8fafc;">${escHtml(ch.title)}</div>
                  <div class="card-sub">${[ch.handle, ch.subscribers].filter(Boolean).map(escHtml).join(' · ')}</div>
                  ${ch.description ? `<div class="srow-desc" style="margin-top:4px;">${escHtml(ch.description)}</div>` : ''}
                </div>
                <a class="qbtn active" href="${escHtml(ch.channelUrl)}">View Channel →</a>
              </div>`
            )
            .join('')
        : '';

      const listHtml = cards.length
        ? `<div class="search-list">${cards
            .map((v) => {
              const wUrl = cardTargetUrl(v);
              const metaLine = [v.views, v.published].filter(Boolean).join(' · ');
              return `<div class="srow">
                <a class="thumb-wrap" href="${escHtml(wUrl)}">
                  <img src="${escHtml(v.thumbnail)}" alt="${escHtml(v.title)}" loading="lazy" />
                  ${v.duration ? `<span class="dur${v.isShort ? ' short' : ''}">${escHtml(v.duration)}</span>` : ''}
                </a>
                <div class="srow-body">
                  <a class="srow-title" href="${escHtml(wUrl)}">${escHtml(v.title)}</a>
                  ${metaLine ? `<div class="card-sub">${escHtml(metaLine)}</div>` : ''}
                  <div style="display:flex;align-items:center;gap:8px;margin:2px 0;">
                    ${v.avatar ? `<img style="width:24px;height:24px;border-radius:999px;" src="${escHtml(v.avatar)}" alt="" />` : ''}
                    <a class="card-sub" href="${escHtml(v.channelUrl)}">${escHtml(v.author)}</a>
                  </div>
                  ${v.description ? `<div class="srow-desc">${escHtml(v.description)}</div>` : ''}
                </div>
              </div>`;
            })
            .join('')}</div>`
        : !channelHits.length
          ? '<div style="padding:36px;text-align:center;color:#94a3b8;background:#131823;border:1px solid #232c3f;border-radius:12px;">No videos found for this query. Try clearing filters or trying another search term.</div>'
          : '';

      return {
        html: renderYouTubeShell({
          pageTitle: `${q} - YouTube`,
          query: q,
          bodyHtml: `${filterBarHtml}${channelHtml}${listHtml}`,
        }),
        finalUrl: normalized.href,
        status,
      };
    }

    // 3. CHANNEL PAGE
    if (isChannel) {
      const targetChUrl = pathname.split('/').filter(Boolean).length === 1
        ? `https://www.youtube.com/${pathname.replace(/^\/+/, '')}/videos`
        : normalized.href;
      const { html, status } = await fetchYtHtml(targetChUrl, upstreamFetcher);
      const ytData = extractBalancedJson(html, 'var ytInitialData =');
      const chMeta = ytData?.metadata?.channelMetadataRenderer;
      const hdrVm = ytData?.header?.pageHeaderRenderer?.content?.pageHeaderViewModel;
      const chTitle = chMeta?.title || hdrVm?.title?.dynamicTextViewModel?.text?.content || 'YouTube Channel';
      const chDesc = chMeta?.description || '';
      const chAvatar = chMeta?.avatar?.thumbnails?.[0]?.url || '';
      const cards = extractVideoCards(ytData, 36);

      const channelHtml = `
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:14px;padding:16px;margin-bottom:20px;background:#131823;border:1px solid #232c3f;border-radius:14px;">
          ${chAvatar ? `<img src="${escHtml(chAvatar)}" alt="" style="width:68px;height:68px;border-radius:999px;object-fit:cover;" />` : ''}
          <div style="flex:1;min-width:200px;">
            <h1 style="margin:0;font-size:20px;">${escHtml(chTitle)}</h1>
            ${chDesc ? `<p style="margin:6px 0 0;font-size:12.5px;color:#94a3b8;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${escHtml(chDesc)}</p>` : ''}
          </div>
        </div>
        ${renderCardsGrid(cards, 'No videos found on this channel.')}`;

      return {
        html: renderYouTubeShell({
          pageTitle: `${chTitle} - YouTube`,
          bodyHtml: channelHtml,
        }),
        finalUrl: normalized.href,
        status,
      };
    }

    // 4. HOME / FEED / PODCASTS
    const [{ html, status, finalUrl }, homeShortsRes] = await Promise.all([
      fetchYtHtml(normalized.href, upstreamFetcher),
      pathname === '/' || pathname === ''
        ? fetchYtHtml('https://www.youtube.com/results?search_query=%23shorts', upstreamFetcher).catch(() => null)
        : Promise.resolve(null),
    ]);
    const ytData = extractBalancedJson(html, 'var ytInitialData =');
    let cards = extractVideoCards(ytData, 32);

    if (cards.length < 4 && (pathname === '/' || pathname === '' || pathname.startsWith('/feed'))) {
      const [trendingRes, techRes, musicRes] = await Promise.allSettled([
        fetchYtHtml('https://www.youtube.com/podcasts', upstreamFetcher),
        fetchYtHtml('https://www.youtube.com/results?search_query=popular+videos+today&sp=CAI%253D', upstreamFetcher),
        fetchYtHtml('https://www.youtube.com/results?search_query=music+official+video', upstreamFetcher),
      ]);
      const combined: YouTubeVideoCard[] = [];
      for (const r of [trendingRes, techRes, musicRes]) {
        if (r.status === 'fulfilled') {
          const d = extractBalancedJson(r.value.html, 'var ytInitialData =');
          combined.push(...extractVideoCards(d, 14));
        }
      }
      const dedup = new Set<string>();
      cards = combined.filter((c) => {
        if (dedup.has(c.id)) return false;
        dedup.add(c.id);
        return true;
      });
    }

    const regularCards = cards.filter((c) => !c.isShort);
    let homeShorts = cards.filter((c) => c.isShort);
    if (homeShorts.length < 6 && homeShortsRes) {
      const hd = extractBalancedJson(homeShortsRes.html, 'var ytInitialData =');
      const extraShorts = extractVideoCards(hd, 12).filter((c) => c.isShort);
      const seenHs = new Set(homeShorts.map((c) => c.id));
      homeShorts = [...homeShorts, ...extraShorts.filter((c) => !seenHs.has(c.id))].slice(0, 6);
    }

    const shortsShelfHtml =
      homeShorts.length > 0 && (pathname === '/' || pathname === '')
        ? `<section style="margin-bottom:26px;">
            <div class="shorts-shelf-title">
              <span style="display:inline-flex;align-items:center;gap:8px;"><span style="display:inline-block;width:10px;height:14px;border-radius:3px;background:#ef4444;"></span>Shorts</span>
              <a class="qbtn" href="https://www.youtube.com/shorts">Open Shorts Player →</a>
            </div>
            ${renderShortsGrid(homeShorts.slice(0, 6))}
          </section>`
        : '';

    return {
      html: renderYouTubeShell({
        pageTitle: 'YouTube',
        activeChip: pathname === '/podcasts' ? 'Podcasts' : 'Home',
        bodyHtml: `${shortsShelfHtml}${renderCardsGrid(regularCards.length ? regularCards : cards, 'Use the search bar above to discover videos.')}`,
      }),
      finalUrl: finalUrl || normalized.href,
      status,
    };
  } catch {
    return null;
  }
}
