/**
 * NovaOS Clean Multi-Source Google Search Engine
 * Delivers Google-grade search results, live autocomplete, instant answers
 * (math, unit/currency converter, dictionary, knowledge panel), inline YouTube video shelf,
 * image lightbox search, time filters, pagination, and light/dark theme support.
 */

const UA_CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function escHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function decodeXmlEntities(str: string): string {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function unwrapTrackingRedirectUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl, 'https://www.google.com');
    if (
      (parsed.hostname.endsWith('google.com') || parsed.hostname.includes('google.')) &&
      parsed.pathname === '/url'
    ) {
      const q = parsed.searchParams.get('q') || parsed.searchParams.get('url');
      if (q && (q.startsWith('http://') || q.startsWith('https://'))) {
        return q;
      }
    }
    if (
      (parsed.hostname.endsWith('youtube.com') || parsed.hostname === 'youtu.be') &&
      parsed.pathname === '/redirect'
    ) {
      const q = parsed.searchParams.get('q');
      if (q && (q.startsWith('http://') || q.startsWith('https://'))) {
        return q;
      }
    }
    if (parsed.hostname.endsWith('bing.com') && parsed.pathname === '/ck/a') {
      const u = parsed.searchParams.get('u');
      if (u && u.startsWith('a1') && u.length > 2) {
        let b64 = u.slice(2).replace(/-/g, '+').replace(/_/g, '/');
        while (b64.length % 4 !== 0) b64 += '=';
        const decoded = Buffer.from(b64, 'base64').toString('utf8');
        if (
          decoded &&
          (decoded.startsWith('http://') ||
            decoded.startsWith('https://') ||
            decoded.startsWith('/'))
        ) {
          return new URL(decoded, 'https://www.bing.com').href;
        }
      }
    }
    if (parsed.hostname.endsWith('duckduckgo.com') && parsed.pathname === '/l/') {
      const uddg = parsed.searchParams.get('uddg');
      if (uddg && (uddg.startsWith('http://') || uddg.startsWith('https://'))) {
        return uddg;
      }
    }
  } catch {
    // Fallback to rawUrl
  }
  return rawUrl;
}

export function isCleanGooglePageRequest(parsed: URL): boolean {
  const bareHost = parsed.hostname.replace(/^www\./, '').toLowerCase();
  if (bareHost !== 'google.com' && !/^google\.[a-z.]{2,8}$/.test(bareHost)) {
    return false;
  }
  const p = parsed.pathname.toLowerCase();
  return p === '/' || p === '' || p === '/webhp' || p === '/search';
}

export async function fetchEngineSuggestionsList(query: string, engine: string): Promise<string[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];
  const normEngine = engine.toLowerCase();
  try {
    let suggestUrl = `https://suggestqueries.google.com/complete/search?client=firefox&q=${encodeURIComponent(cleanQuery)}`;
    if (normEngine === 'youtube' || normEngine === 'yt') {
      suggestUrl = `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=${encodeURIComponent(cleanQuery)}`;
    } else if (normEngine === 'bing') {
      suggestUrl = `https://api.bing.com/osjson.aspx?query=${encodeURIComponent(cleanQuery)}`;
    } else if (normEngine === 'duckduckgo' || normEngine === 'ddg') {
      suggestUrl = `https://duckduckgo.com/ac/?q=${encodeURIComponent(cleanQuery)}&type=list`;
    }
    const response = await fetch(suggestUrl, {
      signal: AbortSignal.timeout(2500),
      headers: {
        'User-Agent': UA_CHROME,
        Accept: 'application/json',
        DNT: '1',
        'Sec-GPC': '1',
      },
    });
    const data = await response.json();
    return data && Array.isArray(data[1]) ? data[1].map((s: unknown) => String(s)) : [];
  } catch {
    return [];
  }
}

async function withRaceTimeout<T>(promise: Promise<T>, ms = 3000): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ms);
      }),
    ]);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Pure recursive-descent safe arithmetic evaluator (no dynamic eval/Function).
 */
export function tryEvaluateSafeMath(rawQuery: string): string | null {
  const trimmed = rawQuery.replace(/^=\s*/, '').trim();
  if (!trimmed || trimmed.length > 80) return null;

  // Handle "X% of Y" and "X% off Y"
  const pctOf = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*%\s*(of|off)\s*(-?\d+(?:\.\d+)?)$/i);
  if (pctOf) {
    const pct = Number(pctOf[1]);
    const base = Number(pctOf[3]);
    if (Number.isFinite(pct) && Number.isFinite(base)) {
      const part = (pct / 100) * base;
      const result = pctOf[2].toLowerCase() === 'off' ? base - part : part;
      return `${trimmed} = ${Number(result.toPrecision(12))}`;
    }
  }

  // Must look like an actual math expression (not a single bare number or IP/date)
  if (!/[+\-*/%^()]|\b(sqrt|sin|cos|tan|log|ln|abs|round|floor|ceil)\b/i.test(trimmed)) {
    return null;
  }
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(trimmed) || /^\d+\.\d+\.\d+/.test(trimmed)) {
    return null;
  }

  type Tok =
    | { kind: 'num'; val: number }
    | { kind: 'op'; val: string }
    | { kind: 'fn'; val: string }
    | { kind: 'paren'; val: '(' | ')' };

  const tokens: Tok[] = [];
  let i = 0;
  const s = trimmed;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      const num = Number(s.slice(i, j));
      if (!Number.isFinite(num)) return null;
      tokens.push({ kind: 'num', val: num });
      i = j;
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      let j = i;
      while (j < s.length && /[a-zA-Z]/.test(s[j])) j++;
      const word = s.slice(i, j).toLowerCase();
      if (word === 'pi') tokens.push({ kind: 'num', val: Math.PI });
      else if (word === 'e') tokens.push({ kind: 'num', val: Math.E });
      else if (['sqrt', 'sin', 'cos', 'tan', 'log', 'ln', 'abs', 'round', 'floor', 'ceil'].includes(word)) {
        tokens.push({ kind: 'fn', val: word });
      } else {
        return null;
      }
      i = j;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ kind: 'paren', val: ch });
      i++;
      continue;
    }
    if ('+-*/%^'.includes(ch)) {
      tokens.push({ kind: 'op', val: ch });
      i++;
      continue;
    }
    return null;
  }

  if (!tokens.some((t) => t.kind === 'op' || t.kind === 'fn')) return null;

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseExpr = (): number => {
    let val = parseTerm();
    while (peek()?.kind === 'op' && (peek()!.val === '+' || peek()!.val === '-')) {
      const op = consume().val;
      const rhs = parseTerm();
      val = op === '+' ? val + rhs : val - rhs;
    }
    return val;
  };

  const parseTerm = (): number => {
    let val = parsePower();
    while (peek()?.kind === 'op' && (peek()!.val === '*' || peek()!.val === '/' || peek()!.val === '%')) {
      const op = consume().val;
      const rhs = parsePower();
      if (op === '*') val *= rhs;
      else if (op === '/') val = rhs === 0 ? NaN : val / rhs;
      else val = val % rhs;
    }
    return val;
  };

  const parsePower = (): number => {
    const base = parseUnary();
    if (peek()?.kind === 'op' && peek()!.val === '^') {
      consume();
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  };

  const parseUnary = (): number => {
    if (peek()?.kind === 'op' && (peek()!.val === '-' || peek()!.val === '+')) {
      const op = consume().val;
      const v = parseUnary();
      return op === '-' ? -v : v;
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    const tok = peek();
    if (!tok) return NaN;
    if (tok.kind === 'num') {
      consume();
      return tok.val;
    }
    if (tok.kind === 'fn') {
      const fnName = consume().val;
      const arg = parsePrimary();
      switch (fnName) {
        case 'sqrt': return Math.sqrt(arg);
        case 'sin': return Math.sin(arg);
        case 'cos': return Math.cos(arg);
        case 'tan': return Math.tan(arg);
        case 'log': return Math.log10(arg);
        case 'ln': return Math.log(arg);
        case 'abs': return Math.abs(arg);
        case 'round': return Math.round(arg);
        case 'floor': return Math.floor(arg);
        case 'ceil': return Math.ceil(arg);
        default: return NaN;
      }
    }
    if (tok.kind === 'paren' && tok.val === '(') {
      consume();
      const inner = parseExpr();
      if (peek()?.kind === 'paren' && peek()!.val === ')') {
        consume();
        return inner;
      }
      return NaN;
    }
    return NaN;
  };

  const result = parseExpr();
  if (pos !== tokens.length || !Number.isFinite(result)) return null;
  return `${trimmed} = ${Number(result.toPrecision(12))}`;
}

export async function tryEvaluateUnitOrCurrency(
  rawQuery: string
): Promise<{ title: string; value: string; subtitle: string } | null> {
  const m = rawQuery
    .trim()
    .match(/^(-?\d+(?:\.\d+)?)\s*([a-zA-Z°]+)\s+(?:to|in|into|as)\s+([a-zA-Z°]+)$/i);
  if (!m) return null;

  const amount = Number(m[1]);
  if (!Number.isFinite(amount)) return null;
  const fromRaw = m[2].toLowerCase().replace(/^°/, '');
  const toRaw = m[3].toLowerCase().replace(/^°/, '');

  const normTemp = (u: string) => {
    if (['c', 'celsius', 'centigrade'].includes(u)) return 'C';
    if (['f', 'fahrenheit'].includes(u)) return 'F';
    if (['k', 'kelvin'].includes(u)) return 'K';
    return null;
  };
  const ft = normTemp(fromRaw);
  const tt = normTemp(toRaw);
  if (ft && tt) {
    let celsius = amount;
    if (ft === 'F') celsius = ((amount - 32) * 5) / 9;
    else if (ft === 'K') celsius = amount - 273.15;

    let out = celsius;
    if (tt === 'F') out = (celsius * 9) / 5 + 32;
    else if (tt === 'K') out = celsius + 273.15;
    return {
      title: 'Temperature Converter',
      value: `${amount} °${ft} = ${Number(out.toFixed(2))} °${tt}`,
      subtitle: 'Exact thermal conversion',
    };
  }

  const lengthToMeters: Record<string, { label: string; factor: number }> = {
    m: { label: 'meters', factor: 1 },
    meter: { label: 'meters', factor: 1 },
    meters: { label: 'meters', factor: 1 },
    km: { label: 'kilometers', factor: 1000 },
    kilometer: { label: 'kilometers', factor: 1000 },
    kilometers: { label: 'kilometers', factor: 1000 },
    cm: { label: 'centimeters', factor: 0.01 },
    mm: { label: 'millimeters', factor: 0.001 },
    mi: { label: 'miles', factor: 1609.344 },
    mile: { label: 'miles', factor: 1609.344 },
    miles: { label: 'miles', factor: 1609.344 },
    ft: { label: 'feet', factor: 0.3048 },
    foot: { label: 'feet', factor: 0.3048 },
    feet: { label: 'feet', factor: 0.3048 },
    in: { label: 'inches', factor: 0.0254 },
    inch: { label: 'inches', factor: 0.0254 },
    inches: { label: 'inches', factor: 0.0254 },
    yd: { label: 'yards', factor: 0.9144 },
    yard: { label: 'yards', factor: 0.9144 },
    yards: { label: 'yards', factor: 0.9144 },
  };
  if (lengthToMeters[fromRaw] && lengthToMeters[toRaw]) {
    const resVal = (amount * lengthToMeters[fromRaw].factor) / lengthToMeters[toRaw].factor;
    return {
      title: 'Unit Converter · Length',
      value: `${amount} ${lengthToMeters[fromRaw].label} = ${Number(resVal.toPrecision(6))} ${lengthToMeters[toRaw].label}`,
      subtitle: 'Standard metric & imperial scale',
    };
  }

  const weightToGrams: Record<string, { label: string; factor: number }> = {
    g: { label: 'grams', factor: 1 },
    gram: { label: 'grams', factor: 1 },
    grams: { label: 'grams', factor: 1 },
    kg: { label: 'kilograms', factor: 1000 },
    kilogram: { label: 'kilograms', factor: 1000 },
    kilograms: { label: 'kilograms', factor: 1000 },
    lb: { label: 'pounds', factor: 453.59237 },
    lbs: { label: 'pounds', factor: 453.59237 },
    pound: { label: 'pounds', factor: 453.59237 },
    pounds: { label: 'pounds', factor: 453.59237 },
    oz: { label: 'ounces', factor: 28.349523125 },
    ounce: { label: 'ounces', factor: 28.349523125 },
    ounces: { label: 'ounces', factor: 28.349523125 },
  };
  if (weightToGrams[fromRaw] && weightToGrams[toRaw]) {
    const resVal = (amount * weightToGrams[fromRaw].factor) / weightToGrams[toRaw].factor;
    return {
      title: 'Unit Converter · Mass',
      value: `${amount} ${weightToGrams[fromRaw].label} = ${Number(resVal.toPrecision(6))} ${weightToGrams[toRaw].label}`,
      subtitle: 'Standard mass conversion',
    };
  }

  const dataToBytes: Record<string, { label: string; factor: number }> = {
    b: { label: 'B', factor: 1 },
    kb: { label: 'KB', factor: 1024 },
    mb: { label: 'MB', factor: 1024 ** 2 },
    gb: { label: 'GB', factor: 1024 ** 3 },
    tb: { label: 'TB', factor: 1024 ** 4 },
  };
  if (dataToBytes[fromRaw] && dataToBytes[toRaw]) {
    const resVal = (amount * dataToBytes[fromRaw].factor) / dataToBytes[toRaw].factor;
    return {
      title: 'Digital Storage Converter',
      value: `${amount} ${dataToBytes[fromRaw].label} = ${Number(resVal.toPrecision(6))} ${dataToBytes[toRaw].label}`,
      subtitle: 'Binary IEC base (1024)',
    };
  }

  // Live currency conversion when both tokens look like 3-letter ISO currency codes
  const curFrom = fromRaw.toUpperCase();
  const curTo = toRaw.toUpperCase();
  if (/^[A-Z]{3}$/.test(curFrom) && /^[A-Z]{3}$/.test(curTo) && curFrom !== curTo) {
    try {
      const fx = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(curFrom)}`, {
        signal: AbortSignal.timeout(2200),
      }).then((r) => (r.ok ? r.json() : null));
      const rate = fx?.rates?.[curTo];
      if (typeof rate === 'number' && Number.isFinite(rate)) {
        const converted = amount * rate;
        return {
          title: 'Currency Converter',
          value: `${amount.toLocaleString('en-US')} ${curFrom} = ${converted.toLocaleString('en-US', {
            maximumFractionDigits: 2,
            minimumFractionDigits: 2,
          })} ${curTo}`,
          subtitle: `1 ${curFrom} = ${rate.toFixed(4)} ${curTo} · Live market rate`,
        };
      }
    } catch {
      // ignore FX failures
    }
  }

  return null;
}

interface DictionaryCardData {
  word: string;
  phonetic: string;
  partOfSpeech: string;
  definitions: Array<{ text: string; example?: string }>;
}

async function fetchDictionaryEntry(rawQuery: string): Promise<DictionaryCardData | null> {
  const clean = rawQuery.trim();
  const m =
    clean.match(/^define\s+([a-zA-Z-]{2,36})$/i) ||
    clean.match(/^([a-zA-Z-]{2,36})\s+definition$/i) ||
    clean.match(/^meaning\s+of\s+([a-zA-Z-]{2,36})$/i);
  if (!m?.[1]) return null;
  const word = m[1].toLowerCase();
  try {
    const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`, {
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return null;
    const arr = await res.json();
    const entry = Array.isArray(arr) ? arr[0] : null;
    const meaning = entry?.meanings?.[0];
    if (!entry || !meaning || !Array.isArray(meaning.definitions)) return null;
    return {
      word: entry.word || word,
      phonetic: entry.phonetic || entry.phonetics?.find((p: any) => p?.text)?.text || '',
      partOfSpeech: meaning.partOfSpeech || '',
      definitions: meaning.definitions.slice(0, 3).map((d: any) => ({
        text: String(d.definition || ''),
        example: d.example ? String(d.example) : undefined,
      })),
    };
  } catch {
    return null;
  }
}

export interface WebHit {
  title: string;
  url: string;
  snippet: string;
  host: string;
  displayPath: string;
}

export interface BingImageHit {
  murl: string;
  turl: string;
  purl: string;
  title: string;
  domain: string;
}

export interface YouTubeSearchHit {
  id: string;
  title: string;
  url: string;
  channel: string;
  duration: string;
  views: string;
  published: string;
  thumb: string;
}

export function parseBingHtmlResults(
  html: string,
  addWebHit: (title: string, url: string, snippet: string) => void
): void {
  const blocks = html.split(/<li\b[^>]*class="[^"]*\bb_algo\b[^"]*"[^>]*>/i).slice(1);
  for (const rawBlock of blocks) {
    const block = rawBlock.split(/<\/li>/i)[0] || rawBlock;
    const h2Match = block.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    if (!h2Match) continue;
    const linkMatch = h2Match[1].match(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!linkMatch?.[1]) continue;
    const href = linkMatch[1].replace(/&amp;/g, '&');
    const title = decodeXmlEntities(linkMatch[2]);

    const snipMatch =
      block.match(/<div[^>]*class="[^"]*\bb_caption\b[^"]*"[^>]*>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i) ||
      block.match(/<p[^>]*class="[^"]*\bb_lineclamp\d*\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i) ||
      block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    const snippet = snipMatch?.[1] ? decodeXmlEntities(snipMatch[1]) : '';
    addWebHit(title, href, snippet);
  }
}

export function parseBingImageMeta(html: string, limit = 30): BingImageHit[] {
  const hits: BingImageHit[] = [];
  const seen = new Set<string>();
  for (const m of html.matchAll(/class="iusc"[^>]*\bm="([^"]+)"/gi)) {
    try {
      const jsonStr = m[1]
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&#39;/g, "'");
      const meta = JSON.parse(jsonStr);
      const murl = String(meta?.murl || '').trim();
      const turl = String(meta?.turl || murl).trim();
      const purl = String(meta?.purl || murl).trim();
      if (!murl || (!murl.startsWith('http://') && !murl.startsWith('https://'))) continue;
      if (seen.has(murl)) continue;
      seen.add(murl);
      let domain = '';
      try {
        domain = new URL(purl).hostname.replace(/^www\./, '');
      } catch {
        // ignore
      }
      hits.push({
        murl,
        turl,
        purl,
        title: String(meta?.t || domain || 'Image').trim(),
        domain,
      });
      if (hits.length >= limit) break;
    } catch {
      // skip malformed metadata
    }
  }
  return hits;
}

export function parseYouTubeResultsFromHtml(html: string, limit = 16): YouTubeSearchHit[] {
  const hits: YouTubeSearchHit[] = [];
  const marker = 'var ytInitialData =';
  const idx = html.indexOf(marker);
  if (idx === -1) return hits;
  const start = html.indexOf('{', idx);
  if (start === -1) return hits;
  let depth = 0;
  let inStr = false;
  let esc = false;
  let end = -1;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (esc) { esc = false; continue; }
    if (ch === '\\' && inStr) { esc = true; continue; }
    if (ch === '"') { inStr = !inStr; continue; }
    if (!inStr) {
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) { end = i + 1; break; }
      }
    }
  }
  if (end === -1) return hits;

  let data: any;
  try {
    data = JSON.parse(html.slice(start, end));
  } catch {
    return hits;
  }

  const sections =
    data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
  for (const sec of sections) {
    const items = sec?.itemSectionRenderer?.contents || [];
    for (const item of items) {
      const vr = item?.videoRenderer;
      if (!vr?.videoId) continue;
      const title = vr.title?.runs?.map((r: any) => r.text).join('') || 'YouTube Video';
      const channel = vr.ownerText?.runs?.[0]?.text || 'YouTube';
      const duration = vr.lengthText?.simpleText || '';
      const views = vr.shortViewCountText?.simpleText || vr.viewCountText?.simpleText || '';
      const published = vr.publishedTimeText?.simpleText || '';
      const thumb =
        vr.thumbnail?.thumbnails?.slice(-1)?.[0]?.url ||
        `https://i.ytimg.com/vi/${vr.videoId}/hqdefault.jpg`;
      hits.push({
        id: String(vr.videoId),
        title,
        url: `https://www.youtube.com/watch?v=${vr.videoId}`,
        channel,
        duration,
        views,
        published,
        thumb,
      });
      if (hits.length >= limit) return hits;
    }
  }
  return hits;
}

const SHARED_THEME_AND_SUGGEST_SCRIPT = `
(function() {
  try {
    var savedTheme = localStorage.getItem('nova_google_theme');
    if (savedTheme === 'dark') document.documentElement.classList.add('dark');
  } catch (e) {}

  var toggleBtn = document.getElementById('gThemeToggle');
  if (toggleBtn) {
    var syncThemeLabel = function() {
      var isDark = document.documentElement.classList.contains('dark');
      toggleBtn.textContent = isDark ? 'Light theme' : 'Dark theme';
    };
    syncThemeLabel();
    toggleBtn.addEventListener('click', function() {
      var isDark = document.documentElement.classList.toggle('dark');
      try { localStorage.setItem('nova_google_theme', isDark ? 'dark' : 'light'); } catch (e) {}
      syncThemeLabel();
    });
  }

  var input = document.getElementById('gQueryInput');
  var box = document.getElementById('gSuggestBox');
  var form = document.getElementById('gSearchForm');
  if (!input || !box || !form) return;

  var timer = null;
  var activeIdx = -1;
  var items = [];

  function renderSuggestions() {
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
        btn.className = 'gs-item' + (idx === activeIdx ? ' active' : '');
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
      renderSuggestions();
      return;
    }
    timer = setTimeout(function() {
      fetch('/api/suggestions?engine=google&q=' + encodeURIComponent(q))
        .then(function(r) { return r.json(); })
        .then(function(d) {
          if (input.value.trim() !== q) return;
          items = Array.isArray(d && d.suggestions) ? d.suggestions.slice(0, 8) : [];
          renderSuggestions();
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
      renderSuggestions();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      activeIdx = activeIdx <= 0 ? items.length - 1 : activeIdx - 1;
      input.value = items[activeIdx];
      renderSuggestions();
    } else if (e.key === 'Escape') {
      box.style.display = 'none';
    }
  });

  document.addEventListener('click', function(e) {
    if (!form.contains(e.target)) {
      box.style.display = 'none';
    }
  });
})();
`;

export function buildCleanGoogleHomeHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Google</title>
  <style>
    :root {
      --bg: #ffffff;
      --surface: #ffffff;
      --surface-alt: #f8f9fa;
      --surface-hover: #f1f3f4;
      --border: #dfe1e5;
      --text: #202124;
      --muted: #5f6368;
      --link: #1a73e8;
      --shadow: 0 2px 10px rgba(32,33,36,0.12);
    }
    html.dark {
      --bg: #202124;
      --surface: #303134;
      --surface-alt: #303134;
      --surface-hover: #3c4043;
      --border: #5f6368;
      --text: #e8eaed;
      --muted: #9aa0a6;
      --link: #8ab4f8;
      --shadow: 0 4px 16px rgba(0,0,0,0.45);
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Arial, Helvetica, sans-serif; background: var(--bg); color: var(--text); display: flex; flex-direction: column; min-height: 100vh; }
    .topbar { display: flex; align-items: center; justify-content: flex-end; gap: 18px; padding: 14px 22px; font-size: 13px; }
    .topbar a { color: var(--text); text-decoration: none; }
    .topbar a:hover { text-decoration: underline; }
    .theme-btn { background: transparent; border: 1px solid var(--border); color: var(--muted); border-radius: 6px; padding: 5px 10px; font-size: 12px; cursor: pointer; }
    .theme-btn:hover { background: var(--surface-hover); color: var(--text); }
    main { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 24px 16px 96px; }
    .logo { font-size: 76px; font-weight: 700; letter-spacing: -2.5px; margin-bottom: 24px; user-select: none; }
    html.dark .logo span { filter: brightness(1.1); }
    .logo span:nth-child(1) { color: #4285F4; }
    .logo span:nth-child(2) { color: #EA4335; }
    .logo span:nth-child(3) { color: #FBBC05; }
    .logo span:nth-child(4) { color: #4285F4; }
    .logo span:nth-child(5) { color: #34A853; }
    .logo span:nth-child(6) { color: #EA4335; }
    form { width: 100%; max-width: 584px; position: relative; }
    .bar { display: flex; align-items: center; gap: 10px; border: 1px solid var(--border); border-radius: 24px; padding: 10px 18px; background: var(--surface); box-shadow: 0 1px 6px rgba(32,33,36,.08); transition: box-shadow .15s, border-color .15s; }
    .bar:hover, .bar:focus-within { box-shadow: var(--shadow); }
    .search-ic { width: 18px; height: 18px; color: var(--muted); flex-shrink: 0; }
    input[name="q"] { flex: 1; min-width: 0; border: none; outline: none; font-size: 16px; color: var(--text); background: transparent; }
    .suggest-box { display: none; position: absolute; top: 48px; left: 0; right: 0; background: var(--surface); border: 1px solid var(--border); border-radius: 16px; box-shadow: var(--shadow); padding: 8px 0; z-index: 40; overflow: hidden; }
    .gs-item { display: block; width: 100%; text-align: left; background: transparent; border: none; color: var(--text); font-size: 14px; padding: 8px 18px; cursor: pointer; }
    .gs-item:hover, .gs-item.active { background: var(--surface-hover); }
    .btns { display: flex; justify-content: center; gap: 12px; margin-top: 24px; }
    .btns button { background: var(--surface-alt); border: 1px solid var(--surface-alt); border-radius: 4px; color: var(--text); font-size: 14px; padding: 9px 18px; cursor: pointer; font-weight: 500; }
    .btns button:hover { border-color: var(--border); box-shadow: 0 1px 2px rgba(0,0,0,.08); }
    .quick { display: flex; flex-wrap: wrap; justify-content: center; gap: 18px; margin-top: 26px; font-size: 13px; }
    .quick a { text-decoration: none; color: var(--link); }
    .quick a:hover { text-decoration: underline; }
  </style>
</head>
<body>
  <div class="topbar">
    <a href="https://www.google.com/search?q=world+news+today&tbm=nws">News</a>
    <a href="https://www.youtube.com">YouTube</a>
    <button type="button" id="gThemeToggle" class="theme-btn">Dark theme</button>
  </div>
  <main>
    <div class="logo" aria-label="Google"><span>G</span><span>o</span><span>o</span><span>g</span><span>l</span><span>e</span></div>
    <form id="gSearchForm" action="https://www.google.com/search" method="GET">
      <div class="bar">
        <svg class="search-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        <input id="gQueryInput" type="text" name="q" autofocus autocomplete="off" placeholder="Search Google or enter a question, math, or definition..." />
      </div>
      <div id="gSuggestBox" class="suggest-box" role="listbox"></div>
      <div class="btns">
        <button type="submit">Google Search</button>
        <button type="submit" name="btnI" value="1">I&rsquo;m Feeling Lucky</button>
      </div>
    </form>
    <div class="quick">
      <a href="https://www.youtube.com">YouTube</a>
      <a href="https://en.wikipedia.org">Wikipedia</a>
      <a href="https://github.com">GitHub</a>
      <a href="https://news.ycombinator.com">Hacker News</a>
    </div>
  </main>
  <script>${SHARED_THEME_AND_SUGGEST_SCRIPT}</script>
</body>
</html>`;
}

export async function buildCleanGoogleSearchHtml(targetUrl: URL): Promise<string> {
  const query = (targetUrl.searchParams.get('q') || '').trim();
  const tbm = (targetUrl.searchParams.get('tbm') || '').trim();
  const tbs = (targetUrl.searchParams.get('tbs') || '').trim();
  const btnI = targetUrl.searchParams.get('btnI') === '1';
  const rawStart = parseInt(targetUrl.searchParams.get('start') || '0', 10);
  const start = Number.isFinite(rawStart) && rawStart >= 0 ? Math.min(rawStart, 100) : 0;

  if (!query) {
    return buildCleanGoogleHomeHtml();
  }

  const encodedQ = encodeURIComponent(query);
  const webResults: WebHit[] = [];
  const seenUrls = new Set<string>();
  const newsResults: Array<{ title: string; url: string; source: string; pubDate: string }> = [];
  let youtubeVideoHits: YouTubeSearchHit[] = [];
  let imageHits: BingImageHit[] = [];
  let relatedQueries: string[] = [];
  let wikiPanel: { title: string; extract: string; url: string; thumbnail?: string } | null = null;

  const mathAnswer = tryEvaluateSafeMath(query);
  let converterAnswer: { title: string; value: string; subtitle: string } | null = null;
  let dictCard: DictionaryCardData | null = null;

  const addWebHit = (titleRaw: string, urlRaw: string, snippetRaw: string) => {
    try {
      const cleanHref = unwrapTrackingRedirectUrl(urlRaw.trim());
      const u = new URL(cleanHref);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
      const normKey = `${u.hostname.replace(/^www\./, '').toLowerCase()}${u.pathname.replace(/\/+$/, '')}`;
      if (!normKey || seenUrls.has(normKey)) return;
      if (u.hostname.endsWith('bing.com') && u.pathname.startsWith('/aclick')) return;
      if (u.hostname.endsWith('duckduckgo.com') && u.pathname.startsWith('/y.js')) return;
      seenUrls.add(normKey);
      const cleanPath = u.pathname !== '/' ? u.pathname.replace(/\/$/, '').slice(0, 48) : '';
      webResults.push({
        title: decodeXmlEntities(titleRaw) || u.hostname,
        url: u.href,
        snippet: decodeXmlEntities(snippetRaw),
        host: u.hostname.replace(/^www\./, ''),
        displayPath: cleanPath ? `${u.hostname.replace(/^www\./, '')}${cleanPath}` : u.hostname.replace(/^www\./, ''),
      });
    } catch {
      // ignore invalid URLs
    }
  };

  // Map Google tbs=qdr:* time filters to Bing's freshness filters
  const bingFilterParam = (() => {
    if (tbs === 'qdr:d') return '&filters=ex1%3a%22ez1%22';
    if (tbs === 'qdr:w') return '&filters=ex1%3a%22ez2%22';
    if (tbs === 'qdr:m') return '&filters=ex1%3a%22ez3%22';
    if (tbs === 'qdr:y') return '&filters=ex1%3a%22ez5%22';
    return '';
  })();

  const jobs: Promise<unknown>[] = [];

  if (tbm === 'isch') {
    jobs.push(
      withRaceTimeout(
        fetch(`https://www.bing.com/images/search?q=${encodedQ}`, {
          headers: { 'User-Agent': UA_CHROME, 'Accept-Language': 'en-US,en;q=0.9' },
        })
          .then((r) => r.text())
          .then((html) => {
            imageHits = parseBingImageMeta(html, 32);
          }),
        3200
      )
    );
  } else if (tbm === 'vid') {
    jobs.push(
      withRaceTimeout(
        fetch(`https://www.youtube.com/results?search_query=${encodedQ}`, {
          headers: { 'User-Agent': UA_CHROME, 'Accept-Language': 'en-US,en;q=0.9', Cookie: 'SOCS=CAI; CONSENT=YES+cb;' },
        })
          .then((r) => r.text())
          .then((html) => {
            youtubeVideoHits = parseYouTubeResultsFromHtml(html, 20);
          }),
        3200
      )
    );
  } else {
    // Rich Bing HTML organic results with real pagination (`first=start+1`) and time filtering
    jobs.push(
      withRaceTimeout(
        fetch(`https://www.bing.com/search?q=${encodedQ}&first=${start + 1}&count=15${bingFilterParam}`, {
          headers: { 'User-Agent': UA_CHROME, 'Accept-Language': 'en-US,en;q=0.9' },
        })
          .then((r) => r.text())
          .then((html) => {
            parseBingHtmlResults(html, addWebHit);
          }),
        3000
      )
    );

    // Supplemental Bing RSS for first page if HTML fails or needs backfill
    if (start === 0) {
      jobs.push(
        withRaceTimeout(
          fetch(`https://www.bing.com/search?q=${encodedQ}&format=rss`, {
            headers: { 'User-Agent': UA_CHROME, 'Accept-Language': 'en-US,en;q=0.9' },
          })
            .then((r) => r.text())
            .then((rss) => {
              for (const m of rss.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
                const title = m[1].match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '';
                const link = m[1].match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '';
                const desc = m[1].match(/<description>([\s\S]*?)<\/description>/i)?.[1] || '';
                if (title && link) addWebHit(title, link, desc);
              }
            }),
          2500
        )
      );

      // Inline YouTube carousel on page 1 of "All" results
      jobs.push(
        withRaceTimeout(
          fetch(`https://www.youtube.com/results?search_query=${encodedQ}`, {
            headers: { 'User-Agent': UA_CHROME, 'Accept-Language': 'en-US,en;q=0.9', Cookie: 'SOCS=CAI; CONSENT=YES+cb;' },
          })
            .then((r) => r.text())
            .then((html) => {
              youtubeVideoHits = parseYouTubeResultsFromHtml(html, 4);
            }),
          2400
        )
      );

      jobs.push(
        withRaceTimeout(
          tryEvaluateUnitOrCurrency(query).then((ans) => {
            converterAnswer = ans;
          }),
          2300
        )
      );

      jobs.push(
        withRaceTimeout(
          fetchDictionaryEntry(query).then((d) => {
            dictCard = d;
          }),
          2100
        )
      );
    }
  }

  jobs.push(
    withRaceTimeout(
      fetchEngineSuggestionsList(query, 'google').then((s) => {
        relatedQueries = s.filter((x) => x.toLowerCase() !== query.toLowerCase()).slice(0, 8);
      }),
      2000
    )
  );

  jobs.push(
    withRaceTimeout(
      fetch(`https://news.google.com/rss/search?q=${encodedQ}&hl=en-US&gl=US&ceid=US:en`, {
        headers: { 'User-Agent': UA_CHROME },
      })
        .then((r) => r.text())
        .then((xml) => {
          for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
            const title = decodeXmlEntities(m[1].match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '');
            const link = (m[1].match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '').trim();
            const source = decodeXmlEntities(m[1].match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1] || 'Google News');
            const pubDate = decodeXmlEntities(m[1].match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '');
            if (title && link) {
              newsResults.push({ title, url: link, source, pubDate: pubDate.slice(0, 16) });
            }
            if (newsResults.length >= (tbm === 'nws' ? 16 : 3)) break;
          }
        }),
      2500
    )
  );

  if (start === 0 && !tbm) {
    const wikiSlug = encodeURIComponent(query.replace(/\s+/g, '_'));
    jobs.push(
      withRaceTimeout(
        fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${wikiSlug}`, {
          headers: { 'User-Agent': 'NovaOS/2.4 (Web Research)' },
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data: any) => {
            if (data && data.type === 'standard' && data.extract && data.content_urls?.desktop?.page) {
              wikiPanel = {
                title: data.title || query,
                extract: data.extract,
                url: data.content_urls.desktop.page,
                thumbnail: data.thumbnail?.source,
              };
            }
          }),
        2200
      )
    );
  }

  await Promise.allSettled(jobs);

  // Handle "I'm Feeling Lucky" redirect cleanly if top hit exists
  if (btnI && webResults[0]?.url) {
    const luckyUrl = webResults[0].url;
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Redirecting to ${escHtml(webResults[0].title)}</title></head><body style="font-family:Arial,sans-serif;padding:40px;text-align:center;"><p>Opening top result: <a id="luckyLink" href="${escHtml(luckyUrl)}">${escHtml(webResults[0].title)}</a></p><script>setTimeout(function(){var l=document.getElementById('luckyLink');if(l)l.click();},20);</script></body></html>`;
  }

  const timeParamsSuffix = tbs ? `&tbs=${encodeURIComponent(tbs)}` : '';
  const buildSearchHref = (overrides: { tbm?: string; tbs?: string; start?: number }) => {
    const u = new URL('https://www.google.com/search');
    u.searchParams.set('q', query);
    const nextTbm = overrides.tbm !== undefined ? overrides.tbm : tbm;
    const nextTbs = overrides.tbs !== undefined ? overrides.tbs : tbs;
    const nextStart = overrides.start !== undefined ? overrides.start : 0;
    if (nextTbm) u.searchParams.set('tbm', nextTbm);
    if (nextTbs) u.searchParams.set('tbs', nextTbs);
    if (nextStart > 0) u.searchParams.set('start', String(nextStart));
    return u.href;
  };

  const tabsHtml = `
    <div class="subbar">
      <nav class="tabs">
        <a class="${!tbm ? 'active' : ''}" href="${escHtml(buildSearchHref({ tbm: '', start: 0 }))}">All</a>
        <a class="${tbm === 'isch' ? 'active' : ''}" href="${escHtml(buildSearchHref({ tbm: 'isch', start: 0 }))}">Images</a>
        <a class="${tbm === 'vid' ? 'active' : ''}" href="${escHtml(buildSearchHref({ tbm: 'vid', start: 0 }))}">Videos</a>
        <a class="${tbm === 'nws' ? 'active' : ''}" href="${escHtml(buildSearchHref({ tbm: 'nws', start: 0 }))}">News</a>
      </nav>
      ${!tbm ? `
      <div class="time-filters" aria-label="Time filter">
        ${[
          { id: '', label: 'Any time' },
          { id: 'qdr:d', label: 'Past 24h' },
          { id: 'qdr:w', label: 'Past week' },
          { id: 'qdr:m', label: 'Past month' },
          { id: 'qdr:y', label: 'Past year' },
        ]
          .map(
            (tf) =>
              `<a class="${tbs === tf.id ? 'active' : ''}" href="${escHtml(buildSearchHref({ tbs: tf.id, start: 0 }))}">${escHtml(tf.label)}</a>`
          )
          .join('')}
      </div>` : ''}
    </div>`;

  let mainBody = '';
  let extraBodyScript = '';

  if (tbm === 'isch') {
    mainBody =
      imageHits.length > 0
        ? `<div class="img-grid">${imageHits
            .map(
              (img, idx) =>
                `<button type="button" class="img-card" data-idx="${idx}" data-murl="${escHtml(img.murl)}" data-purl="${escHtml(img.purl)}" data-title="${escHtml(img.title)}" data-domain="${escHtml(img.domain)}">
                  <div class="img-frame"><img src="${escHtml(img.turl)}" alt="${escHtml(img.title)}" loading="lazy" /></div>
                  <div class="img-meta"><div class="img-t">${escHtml(img.title)}</div>${img.domain ? `<div class="img-d">${escHtml(img.domain)}</div>` : ''}</div>
                </button>`
            )
            .join('')}</div>
            <div id="gLightbox" class="lightbox" aria-hidden="true">
              <div class="lb-card">
                <img id="lbImg" src="" alt="" />
                <div class="lb-info">
                  <div>
                    <div id="lbTitle" class="lb-title"></div>
                    <div id="lbDomain" class="lb-domain"></div>
                  </div>
                  <div class="lb-actions">
                    <a id="lbPageLink" href="#" class="lb-btn">Visit Page</a>
                    <a id="lbImgLink" href="#" class="lb-btn primary">Full Image</a>
                    <button type="button" id="lbClose" class="lb-btn">Close</button>
                  </div>
                </div>
              </div>
            </div>`
        : `<div class="empty">No images returned for &ldquo;${escHtml(query)}&rdquo;.</div>`;

    extraBodyScript = `
      (function() {
        var lb = document.getElementById('gLightbox');
        if (!lb) return;
        var lbImg = document.getElementById('lbImg');
        var lbTitle = document.getElementById('lbTitle');
        var lbDomain = document.getElementById('lbDomain');
        var lbPage = document.getElementById('lbPageLink');
        var lbFull = document.getElementById('lbImgLink');
        var lbClose = document.getElementById('lbClose');
        document.querySelectorAll('.img-card').forEach(function(card) {
          card.addEventListener('click', function() {
            lbImg.src = card.getAttribute('data-murl') || '';
            lbTitle.textContent = card.getAttribute('data-title') || '';
            lbDomain.textContent = card.getAttribute('data-domain') || '';
            lbPage.href = card.getAttribute('data-purl') || '#';
            lbFull.href = card.getAttribute('data-murl') || '#';
            lb.classList.add('open');
          });
        });
        if (lbClose) lbClose.addEventListener('click', function() { lb.classList.remove('open'); });
        lb.addEventListener('click', function(e) { if (e.target === lb) lb.classList.remove('open'); });
      })();
    `;
  } else if (tbm === 'vid') {
    mainBody =
      youtubeVideoHits.length > 0
        ? `<div class="vid-grid">${youtubeVideoHits
            .map(
              (v) => `
              <a class="vid-card" href="${escHtml(v.url)}">
                <div class="vid-thumb-box">
                  <img src="${escHtml(v.thumb)}" alt="${escHtml(v.title)}" loading="lazy" />
                  ${v.duration ? `<span class="vid-dur">${escHtml(v.duration)}</span>` : ''}
                </div>
                <div class="vid-meta">
                  <div class="vid-title">${escHtml(v.title)}</div>
                  <div class="vid-ch">${escHtml(v.channel)}${v.views ? ` · ${escHtml(v.views)}` : ''}</div>
                  ${v.published ? `<div class="vid-ch">${escHtml(v.published)}</div>` : ''}
                </div>
              </a>`
            )
            .join('')}</div>`
        : `<div class="empty">No videos returned for &ldquo;${escHtml(query)}&rdquo;.</div>`;
  } else if (tbm === 'nws') {
    mainBody =
      newsResults.length > 0
        ? `<div class="col-main">${newsResults
            .map(
              (n) => `
              <article class="result">
                <div class="site"><span>${escHtml(n.source)}${n.pubDate ? ` · ${escHtml(n.pubDate)}` : ''}</span></div>
                <a class="title" href="${escHtml(n.url)}">${escHtml(n.title)}</a>
              </article>`
            )
            .join('')}</div>`
        : `<div class="empty">No recent news stories found for &ldquo;${escHtml(query)}&rdquo;.</div>`;
  } else {
    const calcBox = mathAnswer
      ? `<div class="onebox"><div class="onebox-label">Calculator</div><div class="onebox-val">${escHtml(mathAnswer)}</div></div>`
      : '';

    const convBox = converterAnswer
      ? `<div class="onebox"><div class="onebox-label">${escHtml((converterAnswer as any).title)}</div><div class="onebox-val">${escHtml((converterAnswer as any).value)}</div><div class="onebox-sub">${escHtml((converterAnswer as any).subtitle)}</div></div>`
      : '';

    const dictBox = dictCard
      ? `<div class="onebox">
          <div class="onebox-label">Dictionary</div>
          <div class="dict-head"><strong>${escHtml((dictCard as DictionaryCardData).word)}</strong>${(dictCard as DictionaryCardData).phonetic ? ` <span class="dict-ph">${escHtml((dictCard as DictionaryCardData).phonetic)}</span>` : ''}${(dictCard as DictionaryCardData).partOfSpeech ? ` · <em>${escHtml((dictCard as DictionaryCardData).partOfSpeech)}</em>` : ''}</div>
          <ol class="dict-list">${(dictCard as DictionaryCardData).definitions
            .map(
              (d) =>
                `<li><div>${escHtml(d.text)}</div>${d.example ? `<div class="dict-ex">&ldquo;${escHtml(d.example)}&rdquo;</div>` : ''}</li>`
            )
            .join('')}</ol>
        </div>`
      : '';

    const resultsBlock =
      webResults.length > 0
        ? webResults
            .slice(0, 14)
            .map((r) => {
              const faviconUrl = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(r.host)}&sz=32`;
              return `
              <article class="result">
                <div class="site"><img class="fav" src="${escHtml(faviconUrl)}" alt="" width="16" height="16" /><span>${escHtml(r.displayPath)}</span></div>
                <a class="title" href="${escHtml(r.url)}">${escHtml(r.title)}</a>
                ${r.snippet ? `<p class="snip">${escHtml(r.snippet)}</p>` : ''}
              </article>`;
            })
            .join('')
        : `<div class="empty">No organic web results found for &ldquo;${escHtml(query)}&rdquo;. Try refining your search keywords.</div>`;

    const videoShelf =
      start === 0 && youtubeVideoHits.length > 0
        ? `<section class="shelf">
            <div class="shelf-head">
              <h2>Videos</h2>
              <a href="${escHtml(buildSearchHref({ tbm: 'vid', start: 0 }))}">View all videos →</a>
            </div>
            <div class="vid-row">${youtubeVideoHits
              .slice(0, 4)
              .map(
                (v) => `<a class="vid-mini" href="${escHtml(v.url)}">
                  <div class="vid-thumb-box">
                    <img src="${escHtml(v.thumb)}" alt="${escHtml(v.title)}" loading="lazy" />
                    ${v.duration ? `<span class="vid-dur">${escHtml(v.duration)}</span>` : ''}
                  </div>
                  <div class="vid-meta">
                    <div class="vid-title">${escHtml(v.title)}</div>
                    <div class="vid-ch">${escHtml(v.channel)}${v.views ? ` · ${escHtml(v.views)}` : ''}</div>
                  </div>
                </a>`
              )
              .join('')}</div>
          </section>`
        : '';

    const newsBlock =
      start === 0 && newsResults.length > 0
        ? `<section class="news-box">
            <h2>Top Stories</h2>
            <div class="news-list">${newsResults
              .map(
                (n) => `<a class="news-item" href="${escHtml(n.url)}">
                  <span class="news-src">${escHtml(n.source)}${n.pubDate ? ` · ${escHtml(n.pubDate)}` : ''}</span>
                  <span class="news-t">${escHtml(n.title)}</span>
                </a>`
              )
              .join('')}</div>
          </section>`
        : '';

    const relatedBlock =
      relatedQueries.length > 0
        ? `<section class="related">
            <h2>Related searches</h2>
            <div class="rel-grid">${relatedQueries
              .map((rq) => `<a href="https://www.google.com/search?q=${encodeURIComponent(rq)}${timeParamsSuffix}">${escHtml(rq)}</a>`)
              .join('')}</div>
          </section>`
        : '';

    const currentPage = Math.floor(start / 10) + 1;
    const paginationBlock = `
      <nav class="pager" aria-label="Search results pagination">
        ${start > 0 ? `<a href="${escHtml(buildSearchHref({ start: Math.max(0, start - 10) }))}">← Previous</a>` : ''}
        ${[1, 2, 3, 4, 5]
          .map((p) => {
            const pStart = (p - 1) * 10;
            return `<a class="${p === currentPage ? 'active' : ''}" href="${escHtml(buildSearchHref({ start: pStart }))}">${p}</a>`;
          })
          .join('')}
        <a href="${escHtml(buildSearchHref({ start: start + 10 }))}">Next →</a>
      </nav>`;

    const kpBlock = wikiPanel
      ? `<aside class="kp">
          ${(wikiPanel as any).thumbnail ? `<img class="kp-img" src="${escHtml((wikiPanel as any).thumbnail)}" alt="${escHtml((wikiPanel as any).title)}" />` : ''}
          <div class="kp-kicker">Reference Summary</div>
          <h3>${escHtml((wikiPanel as any).title)}</h3>
          <p>${escHtml((wikiPanel as any).extract)}</p>
          <a href="${escHtml((wikiPanel as any).url)}">Read full Wikipedia article →</a>
        </aside>`
      : '';

    mainBody = `<div class="cols"><div class="col-main">${calcBox}${convBox}${dictBox}${resultsBlock}${videoShelf}${newsBlock}${relatedBlock}${paginationBlock}</div>${kpBlock ? `<div class="col-side">${kpBlock}</div>` : ''}</div>`;
  }

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escHtml(query)} - Google Search</title>
  <style>
    :root {
      --bg: #ffffff;
      --surface: #ffffff;
      --surface-alt: #f8f9fa;
      --surface-hover: #f1f3f4;
      --border: #dadce0;
      --hairline: #ebebeb;
      --text: #202124;
      --muted: #5f6368;
      --link: #1a0dab;
      --accent: #1a73e8;
    }
    html.dark {
      --bg: #202124;
      --surface: #303134;
      --surface-alt: #28292c;
      --surface-hover: #3c4043;
      --border: #5f6368;
      --hairline: #3c4043;
      --text: #e8eaed;
      --muted: #9aa0a6;
      --link: #8ab4f8;
      --accent: #8ab4f8;
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Arial, Helvetica, sans-serif; background: var(--bg); color: var(--text); line-height: 1.5; }
    header { position: sticky; top: 0; background: var(--bg); border-bottom: 1px solid var(--hairline); padding: 14px 24px 0; z-index: 20; }
    .top { display: flex; align-items: center; gap: 20px; max-width: 1120px; }
    .brand { font-size: 25px; font-weight: 700; text-decoration: none; letter-spacing: -0.5px; white-space: nowrap; }
    .brand span:nth-child(1) { color: #4285F4; }
    .brand span:nth-child(2) { color: #EA4335; }
    .brand span:nth-child(3) { color: #FBBC05; }
    .brand span:nth-child(4) { color: #4285F4; }
    .brand span:nth-child(5) { color: #34A853; }
    .brand span:nth-child(6) { color: #EA4335; }
    .search-wrap { flex: 1; max-width: 640px; position: relative; }
    form { display: flex; align-items: center; border: 1px solid var(--border); background: var(--surface); border-radius: 24px; padding: 6px 14px; box-shadow: 0 1px 4px rgba(32,33,36,.08); }
    input[name="q"] { flex: 1; min-width: 0; border: none; outline: none; font-size: 15px; color: var(--text); background: transparent; }
    button[type="submit"] { background: #1a73e8; color: #fff; border: none; border-radius: 16px; padding: 6px 14px; font-size: 13px; cursor: pointer; font-weight: 600; white-space: nowrap; }
    .theme-btn { margin-left: auto; background: transparent; border: 1px solid var(--border); color: var(--muted); border-radius: 6px; padding: 6px 10px; font-size: 12px; cursor: pointer; white-space: nowrap; }
    .theme-btn:hover { background: var(--surface-hover); color: var(--text); }
    .suggest-box { display: none; position: absolute; top: 44px; left: 0; right: 0; background: var(--surface); border: 1px solid var(--border); border-radius: 14px; box-shadow: 0 6px 18px rgba(0,0,0,.18); padding: 6px 0; z-index: 40; }
    .gs-item { display: block; width: 100%; text-align: left; background: transparent; border: none; color: var(--text); font-size: 13.5px; padding: 7px 16px; cursor: pointer; }
    .gs-item:hover, .gs-item.active { background: var(--surface-hover); }
    .subbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-top: 8px; max-width: 1120px; padding-left: 104px; }
    .tabs { display: flex; gap: 22px; }
    .tabs a { text-decoration: none; color: var(--muted); font-size: 13px; padding: 8px 2px; border-bottom: 3px solid transparent; white-space: nowrap; }
    .tabs a.active { color: var(--accent); border-bottom-color: var(--accent); font-weight: 600; }
    .time-filters { display: flex; gap: 12px; align-items: center; padding-bottom: 6px; font-size: 12px; flex-wrap: wrap; }
    .time-filters a { text-decoration: none; color: var(--muted); }
    .time-filters a:hover, .time-filters a.active { color: var(--accent); font-weight: 600; }
    .wrap { max-width: 1120px; margin: 0 auto; padding: 18px 24px 48px; }
    .cols { display: flex; gap: 36px; align-items: flex-start; }
    .col-main { flex: 1; min-width: 0; max-width: 670px; }
    .col-side { width: 320px; flex-shrink: 0; }
    @media (max-width: 920px) { .cols { flex-direction: column-reverse; } .col-side { width: 100%; } .subbar { padding-left: 0; } .theme-btn { display: none; } }
    .onebox { border: 1px solid var(--border); border-radius: 12px; padding: 14px 18px; margin-bottom: 22px; background: var(--surface-alt); }
    .onebox-label { font-size: 11px; color: var(--muted); font-weight: 600; }
    .onebox-val { font-size: 21px; font-weight: 700; color: var(--text); margin-top: 4px; font-variant-numeric: tabular-nums; }
    .onebox-sub { font-size: 12px; color: var(--muted); margin-top: 4px; }
    .dict-head { font-size: 18px; margin-top: 4px; color: var(--text); }
    .dict-ph { color: var(--muted); font-size: 14px; font-family: monospace; }
    .dict-list { margin: 8px 0 0; padding-left: 18px; font-size: 13.5px; }
    .dict-list li { margin-bottom: 6px; }
    .dict-ex { color: var(--muted); font-size: 12.5px; margin-top: 2px; }
    .result { margin-bottom: 22px; }
    .site { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); margin-bottom: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .fav { border-radius: 4px; flex-shrink: 0; }
    .title { font-size: 19px; color: var(--link); text-decoration: none; display: inline-block; margin-bottom: 4px; line-height: 1.3; }
    .title:hover { text-decoration: underline; }
    .snip { margin: 0; font-size: 14px; color: var(--muted); line-height: 1.52; }
    .shelf { margin: 26px 0; padding: 16px 0; border-top: 1px solid var(--hairline); border-bottom: 1px solid var(--hairline); }
    .shelf-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
    .shelf-head h2 { margin: 0; font-size: 17px; }
    .shelf-head a { font-size: 13px; color: var(--accent); text-decoration: none; }
    .vid-row { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px; }
    .vid-mini { text-decoration: none; color: var(--text); border: 1px solid var(--border); border-radius: 10px; overflow: hidden; background: var(--surface); display: flex; flex-direction: column; }
    .vid-thumb-box { position: relative; aspect-ratio: 16/9; background: #111; }
    .vid-thumb-box img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .vid-dur { position: absolute; right: 6px; bottom: 6px; background: rgba(0,0,0,0.82); color: #fff; font-size: 11px; font-weight: 700; padding: 1px 5px; border-radius: 4px; font-variant-numeric: tabular-nums; }
    .news-box { border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; margin-bottom: 24px; background: var(--surface-alt); }
    .news-box h2, .related h2 { font-size: 15px; font-weight: 600; color: var(--text); margin: 0 0 10px; }
    .news-list { display: flex; flex-direction: column; gap: 8px; }
    .news-item { display: flex; flex-direction: column; text-decoration: none; padding-top: 6px; border-top: 1px solid var(--hairline); }
    .news-item:first-child { border-top: none; padding-top: 0; }
    .news-src { font-size: 11px; color: var(--muted); }
    .news-t { font-size: 14px; color: var(--link); }
    .news-item:hover .news-t { text-decoration: underline; }
    .kp { border: 1px solid var(--border); border-radius: 12px; padding: 16px; background: var(--surface); }
    .kp-img { width: 100%; max-height: 180px; object-fit: cover; border-radius: 8px; margin-bottom: 12px; }
    .kp-kicker { font-size: 11px; color: var(--muted); margin-bottom: 4px; }
    .kp h3 { margin: 0 0 8px; font-size: 20px; color: var(--text); }
    .kp p { margin: 0 0 12px; font-size: 13.5px; color: var(--muted); line-height: 1.5; }
    .kp a { font-size: 13px; color: var(--link); text-decoration: none; font-weight: 500; }
    .related { margin-top: 24px; padding-top: 16px; border-top: 1px solid var(--hairline); }
    .rel-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; }
    .rel-grid a { background: var(--surface-alt); border: 1px solid var(--hairline); color: var(--text); text-decoration: none; padding: 9px 14px; border-radius: 20px; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .rel-grid a:hover { background: var(--surface-hover); }
    .pager { display: flex; align-items: center; gap: 10px; margin-top: 28px; padding-top: 16px; border-top: 1px solid var(--hairline); flex-wrap: wrap; }
    .pager a { text-decoration: none; color: var(--accent); padding: 6px 11px; border-radius: 6px; font-size: 13px; font-variant-numeric: tabular-nums; }
    .pager a:hover { background: var(--surface-hover); }
    .pager a.active { background: #1a73e8; color: #fff; font-weight: 700; }
    .img-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(185px, 1fr)); gap: 14px; }
    .img-card { display: flex; flex-direction: column; text-align: left; border-radius: 10px; overflow: hidden; border: 1px solid var(--border); background: var(--surface); padding: 0; cursor: pointer; color: var(--text); }
    .img-frame { aspect-ratio: 4/3; width: 100%; background: var(--surface-alt); overflow: hidden; }
    .img-frame img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .img-meta { padding: 8px 10px; }
    .img-t { font-size: 12px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .img-d { font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .lightbox { display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.8); z-index: 80; align-items: center; justify-content: center; padding: 24px; }
    .lightbox.open { display: flex; }
    .lb-card { max-width: 780px; width: 100%; background: var(--surface); border-radius: 14px; overflow: hidden; border: 1px solid var(--border); }
    .lb-card img { width: 100%; max-height: 62vh; object-fit: contain; background: #111; display: block; }
    .lb-info { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 18px; }
    .lb-title { font-size: 14px; font-weight: 600; color: var(--text); }
    .lb-domain { font-size: 12px; color: var(--muted); }
    .lb-actions { display: flex; gap: 8px; flex-wrap: wrap; }
    .lb-btn { text-decoration: none; border: 1px solid var(--border); background: var(--surface-alt); color: var(--text); padding: 7px 12px; border-radius: 8px; font-size: 12px; font-weight: 600; cursor: pointer; }
    .lb-btn.primary { background: #1a73e8; color: #fff; border-color: #1a73e8; }
    .vid-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 14px; }
    .vid-card { display: block; text-decoration: none; border-radius: 10px; overflow: hidden; border: 1px solid var(--border); background: var(--surface); color: var(--text); }
    .vid-meta { padding: 10px 12px; }
    .vid-title { font-size: 13.5px; font-weight: 600; color: var(--link); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.3; }
    .vid-ch { font-size: 12px; color: var(--muted); margin-top: 4px; }
    .empty { padding: 32px; border: 1px solid var(--border); border-radius: 12px; color: var(--muted); font-size: 14px; }
  </style>
</head>
<body>
  <header>
    <div class="top">
      <a class="brand" href="https://www.google.com/webhp"><span>G</span><span>o</span><span>o</span><span>g</span><span>l</span><span>e</span></a>
      <div class="search-wrap">
        <form id="gSearchForm" action="https://www.google.com/search" method="GET">
          <input id="gQueryInput" type="text" name="q" value="${escHtml(query)}" autocomplete="off" />
          ${tbm ? `<input type="hidden" name="tbm" value="${escHtml(tbm)}" />` : ''}
          ${tbs ? `<input type="hidden" name="tbs" value="${escHtml(tbs)}" />` : ''}
          <button type="submit">Search</button>
        </form>
        <div id="gSuggestBox" class="suggest-box" role="listbox"></div>
      </div>
      <button type="button" id="gThemeToggle" class="theme-btn">Dark theme</button>
    </div>
    ${tabsHtml}
  </header>
  <div class="wrap">
    ${mainBody}
  </div>
  <script>${SHARED_THEME_AND_SUGGEST_SCRIPT}${extraBodyScript}</script>
</body>
</html>`;
}
