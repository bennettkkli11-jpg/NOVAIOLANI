import dns from 'node:dns/promises';
import net from 'node:net';
import type express from 'express';
import type { MlaContributor, MlaSourceType } from '../services/mla9CitationEngine.ts';

export interface ExtractedCitationMetadata {
  ok: boolean;
  sourceType: MlaSourceType;
  finalUrl: string;
  title: string;
  containerTitle: string;
  publisher: string;
  publicationDate: string;
  authors: MlaContributor[];
  volume: string;
  issue: string;
  pages: string;
  doi: string;
  accessedDate: string;
  extractedFrom: string[];
  warning?: string;
}

const MAX_HTML_BYTES = 1.5 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 9000;
const MAX_REDIRECTS = 4;

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, '').split('%')[0].trim().toLowerCase();
  const version = net.isIP(clean);
  if (!version) return true;

  if (version === 4) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 127) return true; // Loopback 127.0.0.0/8
    if (a === 169 && b === 254) return true; // Link-local / metadata 169.254.0.0/16
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  // IPv6
  if (clean === '::' || clean === '::1') return true;
  if (clean.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(clean.slice(7));
  }
  if (clean.startsWith('fe80:') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) {
    return true; // Link-local fe80::/10
  }
  if (clean.startsWith('fc') || clean.startsWith('fd')) {
    return true; // ULA fc00::/7
  }
  if (clean.startsWith('ff')) {
    return true; // Multicast
  }
  return false;
}

export async function validatePublicHttpUrl(rawUrl: string): Promise<URL> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new Error('Provide a valid URL (max 2048 chars).');
  }
  const hasExplicitScheme =
    /^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(trimmed) ||
    /^(javascript|data|vbscript|file|about|blob|mailto):/i.test(trimmed);
  const normalized = hasExplicitScheme ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error('Invalid website URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in URL are not permitted.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Local and internal hostnames are not permitted.');
  }

  const bareHost = host.replace(/^\[|\]$/g, '');
  if (net.isIP(bareHost)) {
    if (isPrivateOrReservedIp(bareHost)) {
      throw new Error('Private or reserved IP addresses are not permitted.');
    }
    return parsed;
  }

  const resolved = await dns.lookup(bareHost, { all: true });
  if (!resolved || resolved.length === 0) {
    throw new Error(`Could not resolve hostname: ${host}`);
  }
  for (const entry of resolved) {
    if (isPrivateOrReservedIp(entry.address)) {
      throw new Error('Target host resolves to a restricted network address.');
    }
  }

  return parsed;
}

export function decodeHtmlEntities(raw: string): string {
  if (!raw) return '';
  const named: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    ndash: '–',
    mdash: '—',
    lsquo: '‘',
    rsquo: '’',
    ldquo: '“',
    rdquo: '”',
    hellip: '…',
    copy: '©',
    reg: '®',
  };
  return raw
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&([a-zA-Z]+);/g, (full, name) => named[name.toLowerCase()] ?? full)
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([a-zA-Z_:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(tag)) !== null) {
    const key = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[key] = decodeHtmlEntities(val);
  }
  return attrs;
}

export function parseAuthorString(
  rawName: string,
  idx = 0,
  options?: { forceOrganization?: boolean }
): MlaContributor | null {
  let clean = decodeHtmlEntities(rawName)
    .replace(/^by\s+/i, '')
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .trim();
  if (!clean || clean.length > 140) return null;

  // Organization heuristic
  const orgKeywords = /\b(inc\.?|corp\.?|llc|ltd\.?|university|institute|association|organization|foundation|press|department|ministry|committee|editorial|staff|news|magazine|times|post|bbc|reuters|ap|wikimedia|wikipedia|contributors|editors|group|team|studio|labs?)\b/i;
  if (options?.forceOrganization || (orgKeywords.test(clean) && !clean.includes(','))) {
    return {
      id: `auth_ext_${Date.now()}_${idx}`,
      firstName: '',
      middleName: '',
      lastName: clean,
      isOrganization: true,
    };
  }

  // "Last, First Middle" format (common in citation_author meta tags)
  if (clean.includes(',')) {
    const [lastPart, restPart] = clean.split(',').map((s) => s.trim());
    if (lastPart && restPart) {
      const givenTokens = restPart.split(/\s+/).filter(Boolean);
      const firstName = givenTokens[0] || '';
      const middleName = givenTokens.slice(1).join(' ');
      return {
        id: `auth_ext_${Date.now()}_${idx}`,
        firstName,
        middleName,
        lastName: lastPart,
        isOrganization: false,
      };
    }
  }

  const tokens = clean.split(/\s+/).filter(Boolean);
  if (tokens.length === 1) {
    return {
      id: `auth_ext_${Date.now()}_${idx}`,
      firstName: '',
      middleName: '',
      lastName: tokens[0],
      isOrganization: false,
    };
  }

  const suffixes = new Set(['jr', 'jr.', 'sr', 'sr.', 'ii', 'iii', 'iv', 'phd', 'md']);
  let lastName = tokens[tokens.length - 1];
  let givenEnd = tokens.length - 1;
  if (tokens.length >= 3 && suffixes.has(lastName.toLowerCase())) {
    lastName = `${tokens[tokens.length - 2]} ${lastName}`;
    givenEnd = tokens.length - 2;
  }

  const firstName = tokens[0] || '';
  const middleName = tokens.slice(1, givenEnd).join(' ');
  return {
    id: `auth_ext_${Date.now()}_${idx}`,
    firstName,
    middleName,
    lastName,
    isOrganization: false,
  };
}

function splitMultiAuthorString(raw: string): string[] {
  const cleaned = decodeHtmlEntities(raw).replace(/^by\s+/i, '').trim();
  if (!cleaned) return [];
  // Do not split "Last, First" on a single comma
  if (cleaned.includes(';')) {
    return cleaned.split(';').map((s) => s.trim()).filter(Boolean);
  }
  if (/\s+and\s+/i.test(cleaned)) {
    return cleaned.split(/\s*,\s*and\s+|\s+and\s+/i).map((s) => s.trim()).filter(Boolean);
  }
  return [cleaned];
}

function normalizeIsoDateString(raw: string): string {
  const val = decodeHtmlEntities(raw).trim();
  if (!val) return '';
  const iso = val.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const ym = val.match(/^(\d{4})[/-](\d{1,2})$/);
  if (ym) return `${ym[1]}-${ym[2].padStart(2, '0')}`;
  const slash = val.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})/);
  if (slash) return `${slash[1]}-${slash[2].padStart(2, '0')}-${slash[3].padStart(2, '0')}`;
  const parsed = Date.parse(val);
  if (Number.isFinite(parsed)) {
    const d = new Date(parsed);
    return d.toISOString().slice(0, 10);
  }
  return val.slice(0, 40);
}

function extractJsonLdObjects(html: string): any[] {
  const results: any[] = [];
  const regex = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const rawJson = match[1].trim();
    if (!rawJson || rawJson.length > 250000) continue;
    try {
      const parsed = JSON.parse(rawJson);
      const stack = Array.isArray(parsed) ? [...parsed] : [parsed];
      while (stack.length > 0) {
        const node = stack.shift();
        if (!node || typeof node !== 'object') continue;
        if (Array.isArray(node['@graph'])) {
          stack.push(...node['@graph']);
        }
        results.push(node);
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  return results;
}

function stripSiteSuffix(title: string, siteName: string): string {
  let out = title.trim();
  if (!out) return '';
  if (siteName) {
    const escapedSite = siteName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out
      .replace(new RegExp(`\\s*[|\\-–—·•:]\\s*${escapedSite}$`, 'i'), '')
      .replace(new RegExp(`^${escapedSite}\\s*[|\\-–—:]\\s*`, 'i'), '')
      .trim();
  }
  return out;
}

export function extractMetadataFromHtml(html: string, pageUrl: string): ExtractedCitationMetadata {
  const parsedUrl = new URL(pageUrl);
  const hostBare = parsedUrl.hostname.replace(/^www\./i, '');

  const metaSingle = new Map<string, string>();
  const metaMulti = new Map<string, string[]>();

  const metaRegex = /<meta\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = metaRegex.exec(html)) !== null) {
    const attrs = parseAttributes(m[0]);
    const key = (attrs.name || attrs.property || attrs.itemprop || '').toLowerCase().trim();
    const content = (attrs.content || attrs.value || '').trim();
    if (!key || !content) continue;
    if (!metaSingle.has(key)) metaSingle.set(key, content);
    const list = metaMulti.get(key) || [];
    list.push(content);
    metaMulti.set(key, list);
  }

  // Extract <title>
  const titleTagMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const rawHtmlTitle = titleTagMatch ? decodeHtmlEntities(titleTagMatch[1]) : '';

  // Extract JSON-LD structured data
  const jsonLdNodes = extractJsonLdObjects(html);
  const primaryLd =
    jsonLdNodes.find((n) => {
      const t = String(Array.isArray(n['@type']) ? n['@type'][0] : n['@type'] || '').toLowerCase();
      return /article|posting|scholarly|report|book|video|podcast|webpage/.test(t);
    }) || jsonLdNodes[0];

  const ldType = primaryLd
    ? String(Array.isArray(primaryLd['@type']) ? primaryLd['@type'][0] : primaryLd['@type'] || '').toLowerCase()
    : '';

  // Extract <time datetime="..."> fallback
  const timeMatch = html.match(/<time\b[^>]*datetime=["']([^"']+)["'][^>]*>/i);
  const timeTagDate = timeMatch ? timeMatch[1].trim() : '';

  // Determine source type
  const ogType = (metaSingle.get('og:type') || '').toLowerCase();
  const hasCitationJournal = Boolean(metaSingle.get('citation_journal_title') || metaSingle.get('citation_doi'));
  let sourceType: MlaSourceType = 'website';

  if (hasCitationJournal || ldType.includes('scholarlyarticle')) {
    sourceType = 'journal';
  } else if (
    hostBare.includes('youtube.com') ||
    hostBare === 'youtu.be' ||
    hostBare.includes('vimeo.com') ||
    ldType.includes('videoobject') ||
    ogType.startsWith('video')
  ) {
    sourceType = 'video';
  } else if (ldType.includes('podcast') || hostBare.includes('open.spotify.com')) {
    sourceType = 'podcast';
  } else if (ldType === 'book' || ogType === 'book' || Boolean(metaSingle.get('citation_book_title'))) {
    sourceType = 'book';
  } else if (
    ldType.includes('newsarticle') ||
    ldType.includes('reportage') ||
    /nytimes\.com|washingtonpost\.com|wsj\.com|bbc\.|reuters\.com|apnews\.com|theguardian\.com|npr\.org|cnn\.com|forbes\.com|bloomberg\.com|theatlantic\.com|newyorker\.com/.test(
      hostBare
    )
  ) {
    sourceType = 'news';
  }

  const extractedFrom: string[] = [];

  const isWikipedia = hostBare.includes('wikipedia.org');

  // Container / Website Name
  const rawSiteName =
    metaSingle.get('citation_journal_title') ||
    metaSingle.get('citation_book_title') ||
    metaSingle.get('og:site_name') ||
    (primaryLd?.isPartOf && typeof primaryLd.isPartOf === 'object' ? primaryLd.isPartOf.name : '') ||
    metaSingle.get('application-name') ||
    '';

  const fallbackHostContainer = (() => {
    if (hostBare.includes('youtube.com') || hostBare === 'youtu.be') return 'YouTube';
    if (hostBare.includes('vimeo.com')) return 'Vimeo';
    if (isWikipedia) return 'Wikipedia';
    const root = hostBare.split('.')[0] || hostBare;
    return root.charAt(0).toUpperCase() + root.slice(1);
  })();

  const containerTitle = decodeHtmlEntities(String(rawSiteName || fallbackHostContainer));
  if (rawSiteName || isWikipedia) extractedFrom.push('site/container');

  // Title
  const ldName = typeof primaryLd?.name === 'string' ? primaryLd.name : '';
  const ldHeadline = typeof primaryLd?.headline === 'string' ? primaryLd.headline : '';
  const rawTitleCandidate = isWikipedia
    ? ldName || metaSingle.get('og:title') || rawHtmlTitle || ldHeadline
    : metaSingle.get('citation_title') ||
      ldHeadline ||
      ldName ||
      metaSingle.get('og:title') ||
      metaSingle.get('twitter:title') ||
      metaSingle.get('dc.title') ||
      rawHtmlTitle;

  const title = stripSiteSuffix(decodeHtmlEntities(String(rawTitleCandidate || '')), containerTitle);
  if (title) extractedFrom.push('title');

  // Authors
  const rawAuthorCandidates: Array<{ name: string; forceOrganization?: boolean }> = [];
  const citationAuthors = metaMulti.get('citation_author');
  if (citationAuthors && citationAuthors.length > 0) {
    citationAuthors.forEach((name) => rawAuthorCandidates.push({ name }));
  } else if (!isWikipedia && primaryLd?.author) {
    const ldAuths = Array.isArray(primaryLd.author) ? primaryLd.author : [primaryLd.author];
    for (const a of ldAuths) {
      if (typeof a === 'string') {
        splitMultiAuthorString(a).forEach((name) => rawAuthorCandidates.push({ name }));
      } else if (a && typeof a === 'object') {
        const isOrgType = String(a['@type'] || '').toLowerCase().includes('organization');
        if (!isOrgType && (a.givenName || a.familyName)) {
          rawAuthorCandidates.push({
            name: [a.givenName, a.familyName].filter(Boolean).join(' '),
          });
        } else if (a.name) {
          if (isOrgType) {
            rawAuthorCandidates.push({ name: String(a.name), forceOrganization: true });
          } else {
            splitMultiAuthorString(String(a.name)).forEach((name) => rawAuthorCandidates.push({ name }));
          }
        }
      }
    }
  }

  if (!isWikipedia && rawAuthorCandidates.length === 0) {
    const metaAuth =
      metaSingle.get('author') ||
      metaSingle.get('article:author') ||
      metaSingle.get('byl') ||
      metaSingle.get('dc.creator') ||
      metaSingle.get('parsely-author') ||
      '';
    if (metaAuth && !/^https?:\/\//i.test(metaAuth)) {
      splitMultiAuthorString(metaAuth).forEach((name) => rawAuthorCandidates.push({ name }));
    }
  }

  const authors: MlaContributor[] = [];
  const seenAuthors = new Set<string>();
  rawAuthorCandidates.slice(0, 8).forEach((cand, idx) => {
    const parsedAuth = parseAuthorString(cand.name, idx, {
      forceOrganization: cand.forceOrganization,
    });
    if (parsedAuth) {
      const sig = `${parsedAuth.firstName}|${parsedAuth.lastName}`.toLowerCase();
      if (!seenAuthors.has(sig)) {
        seenAuthors.add(sig);
        authors.push(parsedAuth);
      }
    }
  });
  if (authors.length > 0) extractedFrom.push(`${authors.length} author${authors.length === 1 ? '' : 's'}`);

  // Publisher
  const publisher = decodeHtmlEntities(
    String(
      metaSingle.get('citation_publisher') ||
        (primaryLd?.publisher && typeof primaryLd.publisher === 'object' ? primaryLd.publisher.name : '') ||
        metaSingle.get('dc.publisher') ||
        metaSingle.get('publisher') ||
        ''
    )
  );
  if (publisher) extractedFrom.push('publisher');

  // Publication Date (for Wikipedia use dateModified as current revision date)
  const rawDate =
    metaSingle.get('citation_publication_date') ||
    metaSingle.get('citation_date') ||
    metaSingle.get('citation_online_date') ||
    (isWikipedia && typeof primaryLd?.dateModified === 'string' ? primaryLd.dateModified : '') ||
    (typeof primaryLd?.datePublished === 'string' ? primaryLd.datePublished : '') ||
    metaSingle.get('article:published_time') ||
    metaSingle.get('og:published_time') ||
    metaSingle.get('publish-date') ||
    metaSingle.get('pubdate') ||
    metaSingle.get('date') ||
    metaSingle.get('dc.date') ||
    timeTagDate ||
    '';

  const publicationDate = rawDate ? normalizeIsoDateString(rawDate) : '';
  if (publicationDate) extractedFrom.push('publication date');

  // Volume, Issue, Pages, DOI
  const volume = decodeHtmlEntities(metaSingle.get('citation_volume') || '');
  const issue = decodeHtmlEntities(metaSingle.get('citation_issue') || '');
  const firstPage = decodeHtmlEntities(metaSingle.get('citation_firstpage') || '');
  const lastPage = decodeHtmlEntities(metaSingle.get('citation_lastpage') || '');
  const pages = firstPage && lastPage && firstPage !== lastPage ? `${firstPage}-${lastPage}` : firstPage;
  const doi = decodeHtmlEntities(
    metaSingle.get('citation_doi') ||
      (metaSingle.get('dc.identifier')?.startsWith('10.') ? metaSingle.get('dc.identifier')! : '')
  );
  if (doi) extractedFrom.push('DOI');

  const todayIso = new Date().toISOString().slice(0, 10);

  return {
    ok: true,
    sourceType,
    finalUrl: pageUrl,
    title,
    containerTitle,
    publisher,
    publicationDate,
    authors,
    volume,
    issue,
    pages,
    doi,
    accessedDate: todayIso,
    extractedFrom,
  };
}

async function fetchWebsiteHtmlSafely(rawUrl: string): Promise<{ finalUrl: string; html: string }> {
  let currentUrl = (await validatePublicHttpUrl(rawUrl)).href;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetch(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) {
        throw new Error(`Redirect (${res.status}) missing location header.`);
      }
      const nextParsed = new URL(loc, currentUrl);
      const validated = await validatePublicHttpUrl(nextParsed.href);
      currentUrl = validated.href;
      continue;
    }

    if (!res.ok) {
      throw new Error(`Website responded with HTTP ${res.status} (${res.statusText || 'Error'})`);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (
      contentType &&
      !contentType.includes('text/html') &&
      !contentType.includes('application/xhtml') &&
      !contentType.includes('text/plain')
    ) {
      throw new Error(`Unsupported document type (${contentType.split(';')[0]}) for HTML metadata extraction.`);
    }

    if (!res.body) {
      const text = await res.text();
      return { finalUrl: currentUrl, html: text.slice(0, MAX_HTML_BYTES) };
    }

    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          const remaining = MAX_HTML_BYTES - totalBytes;
          if (remaining <= 0) break;
          const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value;
          chunks.push(slice);
          totalBytes += slice.byteLength;
          if (totalBytes >= MAX_HTML_BYTES) break;
        }
      }
    } finally {
      try {
        await reader.cancel();
      } catch {
        // ignore cancel errors
      }
    }

    const html = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
    return { finalUrl: currentUrl, html };
  }

  throw new Error('Too many HTTP redirects while fetching website.');
}

export function registerCitationMetadataRoutes(app: express.Application): void {
  app.post('/api/citations/extract-metadata', async (req, res) => {
    const rawUrl = String(req.body?.url || '').trim();
    if (!rawUrl) {
      return res.status(400).json({ error: 'Provide a website URL to extract metadata.' });
    }

    try {
      const { finalUrl, html } = await fetchWebsiteHtmlSafely(rawUrl);
      const metadata = extractMetadataFromHtml(html, finalUrl);
      return res.json(metadata);
    } catch (err: any) {
      const message = String(err?.message || 'Unable to extract metadata from website.');
      const isClientErr =
        /valid|format|http:\/\/|not permitted|resolve hostname/i.test(message);
      return res.status(isClientErr ? 400 : 502).json({ error: message });
    }
  });
}
