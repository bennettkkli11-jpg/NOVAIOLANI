import { sanitizeAndUnblockHtml } from '../server/commonSenseBypass.ts';
import { INLINE_RELAY_MASK_JS } from './relayMask.ts';

export type ContentBlockerMode = 'off' | 'standard' | 'strict' | 'hellhole';

export type ContentBlockCategory =
  | 'ads'
  | 'trackers'
  | 'telemetry'
  | 'malware_cryptominer'
  | 'social_widgets'
  | 'cookie_nag'
  | 'popups'
  | 'fingerprinting'
  | 'school_filters'
  | 'custom';

export type ContentBlockAction = 'sinkhole' | 'blocked' | 'sanitized' | 'param_stripped';

export interface ContentBlockerConfig {
  mode: ContentBlockerMode;
  cosmeticFiltering: boolean;
  antiFingerprinting: boolean;
  annoyanceBlocking: boolean;
  schoolFilterBypass: boolean;
  blockThirdPartyTelemetry: boolean;
  allowlistedSites: string[];
  customBlockRules: string[];
}

export interface BlockedRequestRecord {
  url: string;
  hostname: string;
  category: ContentBlockCategory;
  rule: string;
  action: ContentBlockAction;
  resourceType?: string;
  time: string;
}

export interface ContentBlockDecision {
  blocked: boolean;
  category?: ContentBlockCategory;
  rule?: string;
  action?: 'sinkhole' | 'blocked';
  sinkholeKind?: 'js_ad_stub' | 'js_noop' | 'gif_1x1' | 'empty_css' | 'empty_json' | 'empty_204';
}

export const DEFAULT_CONTENT_BLOCKER_CONFIG: ContentBlockerConfig = {
  mode: 'hellhole',
  cosmeticFiltering: true,
  antiFingerprinting: true,
  annoyanceBlocking: true,
  schoolFilterBypass: true,
  blockThirdPartyTelemetry: true,
  allowlistedSites: [],
  customBlockRules: [],
};

/**
 * High-precision domain suffix rules grouped by threat/nuisance category.
 * Every rule matches exact hostname or any subdomain (`host === d || host.endsWith('.' + d)`).
 */
export const BLOCKED_DOMAIN_CATEGORIES: Record<
  Exclude<ContentBlockCategory, 'custom'>,
  readonly string[]
> = {
  ads: [
    'doubleclick.net',
    'googlesyndication.com',
    'googleadservices.com',
    'adservice.google.com',
    'adsafeprotected.com',
    'moatads.com',
    'doubleverify.com',
    'amazon-adsystem.com',
    'assoc-amazon.com',
    'criteo.com',
    'criteo.net',
    'pubmatic.com',
    'rubiconproject.com',
    'openx.net',
    'appnexus.com',
    'adnxs.com',
    'casalemedia.com',
    'indexww.com',
    'adsrvr.org',
    'bidswitch.net',
    'mediavine.com',
    'adthrive.com',
    'raptive.com',
    'ezoic.net',
    'taboola.com',
    'outbrain.com',
    'revcontent.com',
    'mgid.com',
    'sharethrough.com',
    'triplelift.com',
    '33across.com',
    'yieldmo.com',
    'teads.tv',
    'gumgum.com',
    'media.net',
    'lijit.com',
    'sovrn.com',
    'smartadserver.com',
    'advertising.com',
    'adroll.com',
    'adform.net',
    'rlcdn.com',
    'tapad.com',
    'dotomi.com',
    'conversantmedia.com',
    'buysellads.com',
    'carbonads.com',
    'carbonads.net',
    'ads.yahoo.com',
    'gemini.yahoo.com',
    'adcolony.com',
    'applovin.com',
    'unityads.unity3d.com',
    'vungle.com',
    'chartboost.com',
    'inmobi.com',
    'ironsrc.com',
    'fyber.com',
    'smaato.net',
    'spotxchange.com',
    'springserve.com',
    'vidazoo.com',
    'connatix.com',
    'primis.tech',
    'jwpltx.com',
    'kargo.com',
    'nativo.com',
    'undertone.com',
    'zemanta.com',
    'sonobi.com',
    'contextweb.com',
    '1rx.io',
    'unrulymedia.com',
    'admixer.net',
    'adtechus.com',
    'serving-sys.com',
    'flashtalking.com',
    'innovid.com',
    'extreme-reach.io',
    'admanmedia.com',
    'richaudience.com',
    'improvedigital.com',
    'seedtag.com',
    'justpremium.com',
  ],
  trackers: [
    'google-analytics.com',
    'googletagmanager.com',
    'googletagservices.com',
    'analytics.google.com',
    'app-measurement.com',
    'scorecardresearch.com',
    'quantserve.com',
    'quantcount.com',
    'comscore.com',
    'omtrdc.net',
    '2o7.net',
    'demdex.net',
    'everesttech.net',
    'krxd.net',
    'bluekai.com',
    'bkrtx.com',
    'exelator.com',
    'agkn.com',
    'crwdcntrl.net',
    'lotame.com',
    'eyeota.net',
    'liveramp.com',
    'narrative.io',
    'mathtag.com',
    'rfihub.com',
    'turn.com',
    'adobedtm.com',
    'assets.adobedtm.com',
    'tiqcdn.com',
    'tealiumiq.com',
    'ensighten.com',
    'chartbeat.com',
    'chartbeat.net',
    'parsely.com',
    'stats.wp.com',
    'pixel.wp.com',
    'bat.bing.com',
    'c.bing.com',
    'appsflyer.com',
    'adjust.com',
    'branch.io',
    'kochava.com',
    'singular.net',
    'tenjin.com',
    'liadm.com',
    'intentiq.com',
    'id5-sync.com',
    'sharedid.org',
    'crsspxl.com',
    'tribalfusion.com',
    'exponential.com',
    'viglink.com',
    'skimresources.com',
    'narrativ.com',
    'trackcmp.net',
    'pardot.com',
    'hs-analytics.net',
    'hs-scripts.com',
    'hsadspixel.net',
    'track.hubspot.com',
    'api.hubspot.com',
    'forms.hsforms.com',
    'mktoresp.com',
    'munchkin.marketo.net',
  ],
  telemetry: [
    'static.hotjar.com',
    'script.hotjar.com',
    'vars.hotjar.com',
    'insights.hotjar.com',
    'hotjar.io',
    'fullstory.com',
    'clarity.ms',
    'mouseflow.com',
    'luckyorange.com',
    'inspectlet.com',
    'crazyegg.com',
    'logrocket.com',
    'logrocket.io',
    'smartlook.com',
    'contentsquare.net',
    'api.mixpanel.com',
    'cdn.mxpnl.com',
    'api.segment.io',
    'cdn.segment.com',
    'api.amplitude.com',
    'api2.amplitude.com',
    'cdn.amplitude.com',
    'heap.io',
    'heapanalytics.com',
    'us.i.posthog.com',
    'eu.i.posthog.com',
    'pendo.io',
    'kissmetrics.com',
    'woopra.com',
    'ingest.sentry.io',
    'browser-intake-datadoghq.com',
    'datadoghq-browser-agent.com',
    'notify.bugsnag.com',
    'nr-data.net',
    'js-agent.newrelic.com',
    'raygun.io',
    'firebaselogging-pa.googleapis.com',
    'firebaseinstallations.googleapis.com',
    'vortex.data.microsoft.com',
    'telemetry.microsoft.com',
    'browser.events.data.microsoft.com',
    'clientmetrics-augment.googleapis.com',
    'sprig.com',
    'quantummetric.com',
    'glassboxdigital.io',
    'sessioncam.com',
    'decibelinsight.net',
    'clicktale.net',
  ],
  malware_cryptominer: [
    'coinhive.com',
    'coin-hive.com',
    'authedmine.com',
    'crypto-loot.com',
    'cryptoloot.pro',
    'jsecoin.com',
    'minero.cc',
    'webminepool.com',
    'ppoi.org',
    'monerominer.rocks',
    'browsermine.com',
    'miner.pr0gramm.com',
  ],
  social_widgets: [
    'connect.facebook.net',
    'ads-twitter.com',
    'analytics.twitter.com',
    'ads.linkedin.com',
    'px.ads.linkedin.com',
    'snap.licdn.com',
    'analytics.tiktok.com',
    'business-api.tiktok.com',
    'ct.pinterest.com',
    'log.pinterest.com',
    'tr.snapchat.com',
    'sc-static.net',
    'alb.reddit.com',
    'events.redditmedia.com',
    'pixel.reddit.com',
    'addthis.com',
    'sharethis.com',
    'addtoany.com',
  ],
  cookie_nag: [
    'onetrust.com',
    'cookielaw.org',
    'cookiebot.com',
    'didomi.io',
    'trustarc.com',
    'consensu.org',
    'sp-prod.net',
    'sourcepoint.com',
    'usercentrics.eu',
    'termly.io',
    'iubenda.com',
    'osano.com',
    'cookieyes.com',
    'cookieinformation.com',
    'tinypass.com',
    'piano.io',
    'zephr.com',
    'pelcro.com',
    'fundingchoicesmessages.google.com',
  ],
  popups: [
    'popads.net',
    'popcash.net',
    'propellerads.com',
    'adsterra.com',
    'hilltopads.net',
    'exoclick.com',
    'exosrv.com',
    'juicyads.com',
    'trafficjunky.com',
    'traffichunt.com',
    'clickadu.com',
    'monetag.com',
    'pushnami.com',
    'onesignal.com',
    'izooto.com',
    'gravitec.net',
    'pushengage.com',
    'onclkds.com',
    'acscdn.com',
    'onclickperformance.com',
    'realsrv.com',
    'betteradsystem.com',
  ],
  fingerprinting: [
    'fpjs.io',
    'fingerprintjs.com',
    'fpcdn.io',
    'openfpcdn.io',
    'threatmetrix.com',
    'online-metrix.net',
    'perimeterx.net',
    'px-cdn.net',
    'px-cloud.net',
    'datadome.co',
    'iovation.com',
    'kount.net',
    'siftscience.com',
    'forter.com',
    'signifyd.com',
  ],
  school_filters: [
    'securly.com',
    'goguardian.com',
    'lightspeedsystems.com',
    'contentkeeper.com',
    'ckportal.com',
    'barracudanetworks.com',
    'hapara.com',
    'gaggle.net',
    'bark.us',
    'linewize.net',
    'familyzone.com',
    'lanschool.com',
    'imperosoftware.com',
    'blocksi.net',
    'relay.school',
    'aristotleinsight.com',
    'dyknow.com',
    'studentkeeper.com',
    'iboss.com',
    'websense.com',
    'paloaltonetworks.com',
    'jamf.com',
    'jamfcloud.com',
    'kandji.io',
    'mosyle.com',
    'manage.microsoft.com',
    'zscaler.com',
    'zscalerone.net',
    'zscalertwo.net',
    'opendns.com',
    'umbrella.com',
    'netskope.com',
    'smoothwall.com',
    'sophos.com',
    'schoology.com',
  ],
};

// Build fast lookup Map<domainSuffix, category>
const SUFFIX_TO_CATEGORY = new Map<string, Exclude<ContentBlockCategory, 'custom'>>();
for (const [cat, domains] of Object.entries(BLOCKED_DOMAIN_CATEGORIES) as Array<
  [Exclude<ContentBlockCategory, 'custom'>, readonly string[]]
>) {
  for (const d of domains) {
    SUFFIX_TO_CATEGORY.set(d.toLowerCase(), cat);
  }
}

export const EXPANDED_TRACKING_QUERY_PARAMS = new Set<string>([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'utm_source_platform',
  'utm_creative_format',
  'utm_marketing_tactic',
  'fbclid',
  'fb_action_ids',
  'fb_action_types',
  'fb_source',
  'gclid',
  'dclid',
  'gbraid',
  'wbraid',
  'gclsrc',
  'msclkid',
  'mc_cid',
  'mc_eid',
  '_hsenc',
  '_hsmi',
  'hsctatracking',
  'igshid',
  'igsh',
  'yclid',
  'ymclid',
  'ttclid',
  'twclid',
  'li_fat_id',
  's_cid',
  'rb_clickid',
  'vero_id',
  'wickedid',
  'oly_enc_id',
  'oly_anon_id',
  '_openstat',
  'mkt_tok',
  'irclickid',
  'ref_src',
  'ref_url',
  'si',
  'spm',
  'scm',
  'yadclid',
  'scid',
  'trk',
  'trkcampaign',
  'trk_contact',
  'trk_msg',
  'trk_module',
  'trk_sid',
  'guce_referrer',
  'guce_referrer_sig',
  '__twitter_impression',
  '_ga',
  '_gl',
  'icid',
  'ncid',
  'cmpid',
  'pk_campaign',
  'pk_kwd',
  'piwik_campaign',
  'piwik_kwd',
]);

// Hosts/paths that must remain allowed even when strict/hellhole rules inspect path keywords
const SAFE_HOST_EXCEPTIONS = [
  'googlevideo.com',
  'ytimg.com',
  'ggpht.com',
  'wikipedia.org',
  'wikimedia.org',
  'github.com',
  'githubusercontent.com',
  'githubassets.com',
];

interface PathBlockRule {
  pattern: RegExp;
  rule: string;
  category: ContentBlockCategory;
  minMode: Exclude<ContentBlockerMode, 'off'>;
}

const PATH_BLOCK_RULES: PathBlockRule[] = [
  {
    pattern: /\/(?:pagead|gampad)\//i,
    rule: '/pagead|gampad/*',
    category: 'ads',
    minMode: 'standard',
  },
  {
    pattern: /\/adsense\/|\/adsbygoogle\.js/i,
    rule: '*adsbygoogle*',
    category: 'ads',
    minMode: 'standard',
  },
  {
    pattern: /\/(?:prebid|pbjs)(?:[.-][^/]*)?\.js/i,
    rule: '*prebid.js',
    category: 'ads',
    minMode: 'standard',
  },
  {
    pattern: /\/(?:gtag\/js|gtm\.js|analytics\.js)/i,
    rule: '*gtag/gtm/analytics.js',
    category: 'trackers',
    minMode: 'standard',
  },
  {
    pattern: /\/(?:fbevents|uwt|bat)\.js/i,
    rule: '*social-pixel.js',
    category: 'trackers',
    minMode: 'standard',
  },
  {
    pattern: /\/(?:g\/collect|j\/collect|collect\?(?:[^#]*&)?(?:tid|v)=)/i,
    rule: '*/collect?tid|v=*',
    category: 'telemetry',
    minMode: 'standard',
  },
  {
    pattern: /\/(?:youtubei\/v1\/(?:log_event|player\/ad_break)|api\/stats\/(?:ads|atr|watchtime|playback|qoe)|pagead\/interaction)/i,
    rule: 'youtube-ad-telemetry',
    category: 'ads',
    minMode: 'standard',
  },
  {
    pattern: /\/(?:pixel|beacon|1x1)\.(?:gif|png|webp|svg|php|aspx?)(?:$|\?)/i,
    rule: '*/pixel|beacon|1x1.*',
    category: 'trackers',
    minMode: 'standard',
  },
  {
    pattern: /\/(?:cdn-cgi\/rum|_vercel\/(?:insights|speed-insights)|telemetry\/(?:events|ingest)|api\/v\d+\/track\b)/i,
    rule: '*first-party-rum-telemetry*',
    category: 'telemetry',
    minMode: 'strict',
  },
  {
    pattern: /\/(?:adserver|adunit|adframe|bannerad|popunder|sponsored-ads)\//i,
    rule: '*adserver|popunder*',
    category: 'ads',
    minMode: 'strict',
  },
  {
    pattern: /\/(?:fingerprint(?:js|2)?|fp\.min|botd)\.js/i,
    rule: '*fingerprint.js',
    category: 'fingerprinting',
    minMode: 'strict',
  },
  {
    pattern: /\/(?:cookie[-_]?consent|cookie[-_]?banner|cmp[-_]?stub|gdpr[-_]?banner).*\.(?:js|css)/i,
    rule: '*cookie-consent-cmp*',
    category: 'cookie_nag',
    minMode: 'strict',
  },
  {
    pattern: /\/(?:ping|metrics|analytics|beacon|impression|clicktrack)\b(?:\?|$|\.)/i,
    rule: '*hellhole-telemetry-path*',
    category: 'telemetry',
    minMode: 'hellhole',
  },
  {
    pattern: /^\/log(?:\?|$)/i,
    rule: '*play.google.com/log*',
    category: 'telemetry',
    minMode: 'standard',
  },
  {
    pattern: /\/(?:mdm|contentkeeper|studentkeeper|blockpage|agent-telemetry|filter-check)\//i,
    rule: '*mdm-contentkeeper-agent*',
    category: 'school_filters',
    minMode: 'standard',
  },
];

function modeRank(mode: ContentBlockerMode): number {
  switch (mode) {
    case 'off':
      return 0;
    case 'standard':
      return 1;
    case 'strict':
      return 2;
    case 'hellhole':
      return 3;
  }
}

export function normalizeHostname(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
    .replace(/^www\./, '');
}

export function extractHostnameSafe(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return '';
  }
}

function isHostMatch(hostname: string, domain: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  const d = domain.toLowerCase().replace(/^\*\./, '').replace(/\.$/, '');
  return h === d || h.endsWith(`.${d}`);
}

export function isSiteAllowlisted(
  siteOrPageUrl: string | undefined,
  allowlistedSites: string[] | undefined
): boolean {
  if (!siteOrPageUrl || !allowlistedSites || allowlistedSites.length === 0) return false;
  let host = siteOrPageUrl;
  if (siteOrPageUrl.includes('://')) {
    host = extractHostnameSafe(siteOrPageUrl);
  }
  const cleanHost = normalizeHostname(host);
  if (!cleanHost) return false;
  return allowlistedSites.some((entry) => {
    const cleanEntry = normalizeHostname(entry);
    return Boolean(cleanEntry) && isHostMatch(cleanHost, cleanEntry);
  });
}

function matchesCustomRule(urlLower: string, hostname: string, rawRule: string): boolean {
  const trimmed = rawRule.trim().toLowerCase();
  if (!trimmed || trimmed.startsWith('!') || trimmed.startsWith('#')) return false;
  // Adblock-style ||domain.com^
  if (trimmed.startsWith('||')) {
    const domain = trimmed.slice(2).replace(/[\^/*].*$/, '');
    return Boolean(domain) && isHostMatch(hostname, domain);
  }
  if (trimmed.startsWith('*.')) {
    const domain = trimmed.slice(2).replace(/[/*].*$/, '');
    return Boolean(domain) && isHostMatch(hostname, domain);
  }
  if (!trimmed.includes('/') && !trimmed.includes('*') && trimmed.includes('.')) {
    return isHostMatch(hostname, trimmed);
  }
  if (trimmed.includes('*')) {
    const escaped = trimmed.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    try {
      return new RegExp(escaped, 'i').test(urlLower);
    } catch {
      return false;
    }
  }
  return urlLower.includes(trimmed);
}

function pickSinkholeKind(
  resourceType: string | undefined,
  urlLower: string
): ContentBlockDecision['sinkholeKind'] {
  const rt = (resourceType || '').toLowerCase();
  if (rt === 'script' || /\.m?js(?:\?|$)/i.test(urlLower)) {
    if (
      urlLower.includes('gtag') ||
      urlLower.includes('googletagmanager') ||
      urlLower.includes('google-analytics') ||
      urlLower.includes('adsbygoogle') ||
      urlLower.includes('fbevents') ||
      urlLower.includes('hotjar') ||
      urlLower.includes('clarity')
    ) {
      return 'js_ad_stub';
    }
    return 'js_noop';
  }
  if (rt === 'image' || /\.(?:gif|png|jpg|jpeg|webp|ico)(?:\?|$)/i.test(urlLower)) {
    return 'gif_1x1';
  }
  if (rt === 'stylesheet' || /\.css(?:\?|$)/i.test(urlLower)) {
    return 'empty_css';
  }
  if (rt === 'xhr' || rt === 'fetch') {
    return 'empty_json';
  }
  return 'empty_204';
}

export function findBlockedDomainCategory(
  hostname: string
): { domain: string; category: Exclude<ContentBlockCategory, 'custom'> } | null {
  const clean = hostname.toLowerCase().replace(/\.$/, '');
  if (!clean) return null;
  const labels = clean.split('.');
  for (let i = 0; i < labels.length; i++) {
    const candidate = labels.slice(i).join('.');
    const cat = SUFFIX_TO_CATEGORY.get(candidate);
    if (cat) {
      return { domain: candidate, category: cat };
    }
  }
  return null;
}

export function evaluateContentBlock(
  targetUrl: string,
  pageUrl: string | undefined,
  resourceType: string | undefined,
  config: Partial<ContentBlockerConfig> = DEFAULT_CONTENT_BLOCKER_CONFIG
): ContentBlockDecision {
  const merged: ContentBlockerConfig = {
    ...DEFAULT_CONTENT_BLOCKER_CONFIG,
    ...config,
  };
  if (merged.mode === 'off') {
    return { blocked: false };
  }
  if (!targetUrl || targetUrl.startsWith('data:') || targetUrl.startsWith('blob:') || targetUrl === 'about:blank') {
    return { blocked: false };
  }
  if (isSiteAllowlisted(pageUrl, merged.allowlistedSites) || isSiteAllowlisted(targetUrl, merged.allowlistedSites)) {
    return { blocked: false };
  }

  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return { blocked: false };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:' && parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
    return { blocked: false };
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  const fullPathAndQuery = `${parsed.pathname}${parsed.search}`.toLowerCase();
  const urlLower = parsed.href.toLowerCase();
  const rt = (resourceType || '').toLowerCase();

  // Check user custom rules first (applies in all active modes)
  for (const rule of merged.customBlockRules) {
    if (matchesCustomRule(urlLower, host, rule)) {
      return {
        blocked: true,
        category: 'custom',
        rule: rule.trim(),
        action: 'blocked',
        sinkholeKind: pickSinkholeKind(resourceType, urlLower),
      };
    }
  }

  // Domain suffix check
  const domainMatch = findBlockedDomainCategory(host);
  if (domainMatch) {
    const { domain, category } = domainMatch;
    if (category === 'school_filters' && !merged.schoolFilterBypass) {
      return { blocked: false };
    }
    if (category === 'cookie_nag' && !merged.annoyanceBlocking && merged.mode === 'standard') {
      return { blocked: false };
    }
    if (category === 'social_widgets' && merged.mode === 'standard') {
      return { blocked: false };
    }
    if (category === 'fingerprinting' && !merged.antiFingerprinting && merged.mode === 'standard') {
      return { blocked: false };
    }
    // Special guard: allow top-level navigation to facebook.com/reddit.com etc. only when user clicks them directly,
    // while subresources matching ad/pixel domains remain blocked!
    if (category === 'social_widgets' && rt === 'document' && domain === 'facebook.net') {
      return { blocked: false };
    }
    if (host === 'play.google.com' && rt === 'document') {
      return { blocked: false };
    }
    return {
      blocked: true,
      category,
      rule: `||${domain}^`,
      action: merged.mode === 'hellhole' ? 'sinkhole' : 'blocked',
      sinkholeKind: pickSinkholeKind(resourceType, urlLower),
    };
  }

  // Never let generic path heuristics break essential video CDN / encyclopedia / repo assets
  const isProtectedCdn = SAFE_HOST_EXCEPTIONS.some((safe) => isHostMatch(host, safe));
  if (isProtectedCdn) {
    return { blocked: false };
  }

  // Never block primary top-level Document navigations just because of path keywords (e.g. a blog post about /analytics)
  if (rt === 'document') {
    return { blocked: false };
  }

  // Path/pattern rules filtered by aggression mode
  const curRank = modeRank(merged.mode);
  for (const pRule of PATH_BLOCK_RULES) {
    if (modeRank(pRule.minMode) > curRank) continue;
    if (pRule.pattern.test(fullPathAndQuery)) {
      return {
        blocked: true,
        category: pRule.category,
        rule: pRule.rule,
        action: merged.mode === 'hellhole' ? 'sinkhole' : 'blocked',
        sinkholeKind: pickSinkholeKind(resourceType, urlLower),
      };
    }
  }

  // In Hellhole mode: block any non-essential third-party Ping / CSP-report / Beacon requests
  if (merged.mode === 'hellhole' && (rt === 'ping' || rt === 'cspviolationreport' || rt === 'csp_report')) {
    return {
      blocked: true,
      category: 'telemetry',
      rule: `type:${rt}`,
      action: 'sinkhole',
      sinkholeKind: 'empty_204',
    };
  }

  return { blocked: false };
}

export function stripTrackingQueryParams(
  rawUrl: string,
  enabled = true
): { cleanUrl: string; strippedParams: string[] } {
  if (!enabled) return { cleanUrl: rawUrl, strippedParams: [] };
  try {
    const parsed = new URL(rawUrl);
    const toDelete: string[] = [];
    parsed.searchParams.forEach((_v, k) => {
      if (EXPANDED_TRACKING_QUERY_PARAMS.has(k.toLowerCase())) {
        toDelete.push(k);
      }
    });
    for (const k of toDelete) {
      parsed.searchParams.delete(k);
    }
    return { cleanUrl: parsed.href, strippedParams: toDelete };
  } catch {
    return { cleanUrl: rawUrl, strippedParams: [] };
  }
}

// 1x1 transparent GIF (35 bytes)
const TRANSPARENT_GIF_BASE64 = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const TRANSPARENT_GIF_BYTES = Uint8Array.from([
  71, 73, 70, 56, 57, 97, 1, 0, 1, 0, 128, 0, 0, 0, 0, 0, 255, 255, 255, 33, 249, 4, 1, 0, 0, 0, 0,
  44, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 68, 1, 0, 59,
]);

function utf8ToBytes(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

function uint8ToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  if (typeof btoa === 'function') {
    return btoa(bin);
  }
  // Node fallback via globalThis to keep client TypeScript cleanly isolated from @types/node
  const B = (globalThis as unknown as { Buffer?: { from: (u: Uint8Array) => { toString: (enc: string) => string } } }).Buffer;
  return B ? B.from(bytes).toString('base64') : '';
}

export function normalizeBlockerConfig(
  raw: Partial<ContentBlockerConfig> | undefined,
  stripTrackersFallback = true
): ContentBlockerConfig {
  const modeVal = raw?.mode;
  const validMode: ContentBlockerMode =
    modeVal === 'off' || modeVal === 'standard' || modeVal === 'strict' || modeVal === 'hellhole'
      ? modeVal
      : stripTrackersFallback
        ? 'hellhole'
        : 'off';
  return {
    mode: validMode,
    cosmeticFiltering: typeof raw?.cosmeticFiltering === 'boolean' ? raw.cosmeticFiltering : validMode !== 'off',
    antiFingerprinting: typeof raw?.antiFingerprinting === 'boolean' ? raw.antiFingerprinting : validMode !== 'off',
    annoyanceBlocking: typeof raw?.annoyanceBlocking === 'boolean' ? raw.annoyanceBlocking : validMode !== 'off',
    schoolFilterBypass: typeof raw?.schoolFilterBypass === 'boolean' ? raw.schoolFilterBypass : true,
    blockThirdPartyTelemetry:
      typeof raw?.blockThirdPartyTelemetry === 'boolean' ? raw.blockThirdPartyTelemetry : validMode !== 'off',
    allowlistedSites: Array.isArray(raw?.allowlistedSites)
      ? raw.allowlistedSites.map((s) => normalizeHostname(String(s))).filter(Boolean).slice(0, 200)
      : [],
    customBlockRules: Array.isArray(raw?.customBlockRules)
      ? raw.customBlockRules.map((s) => String(s).trim()).filter(Boolean).slice(0, 300)
      : [],
  };
}

export function generateSinkholeResponse(
  resourceType: string | undefined,
  url: string,
  rule: string,
  category: ContentBlockCategory
): {
  status: number;
  contentType: string;
  bodyBytes: Uint8Array;
  bodyBase64: string;
  bodyText: string;
} {
  const kind = pickSinkholeKind(resourceType, url.toLowerCase());
  if (kind === 'gif_1x1') {
    return {
      status: 200,
      contentType: 'image/gif',
      bodyBytes: TRANSPARENT_GIF_BYTES,
      bodyBase64: TRANSPARENT_GIF_BASE64,
      bodyText: '',
    };
  }
  if (kind === 'js_ad_stub') {
    const js = [
      `/* Nova Blocker Sinkhole (${category}: ${rule}) */`,
      `(function(){`,
      `  try {`,
      `    window.dataLayer = window.dataLayer || [];`,
      `    window.gtag = window.gtag || function(){};`,
      `    window.ga = window.ga || function(){};`,
      `    window.fbq = window.fbq || function(){};`,
      `    window.hj = window.hj || function(){};`,
      `    window.clarity = window.clarity || function(){};`,
      `    window.adsbygoogle = window.adsbygoogle || { loaded: true, push: function(){} };`,
      `    window.__tcfapi = window.__tcfapi || function(c,v,cb){ if(typeof cb==='function') cb({gdprApplies:false,cmpStatus:'loaded'},true); };`,
      `  } catch(e) {}`,
      `})();`,
    ].join('\n');
    const bytes = utf8ToBytes(js);
    return {
      status: 200,
      contentType: 'application/javascript; charset=utf-8',
      bodyBytes: bytes,
      bodyBase64: uint8ToBase64(bytes),
      bodyText: js,
    };
  }
  if (kind === 'js_noop') {
    const js = `/* Nova Blocker Sinkhole (${category}: ${rule}) */\n`;
    const bytes = utf8ToBytes(js);
    return {
      status: 200,
      contentType: 'application/javascript; charset=utf-8',
      bodyBytes: bytes,
      bodyBase64: uint8ToBase64(bytes),
      bodyText: js,
    };
  }
  if (kind === 'empty_css') {
    const css = `/* Nova Blocker Sinkhole (${category}: ${rule}) */\n`;
    const bytes = utf8ToBytes(css);
    return {
      status: 200,
      contentType: 'text/css; charset=utf-8',
      bodyBytes: bytes,
      bodyBase64: uint8ToBase64(bytes),
      bodyText: css,
    };
  }
  if (kind === 'empty_json') {
    const json = '{"ok":true,"sinkholed":true}';
    const bytes = utf8ToBytes(json);
    return {
      status: 200,
      contentType: 'application/json; charset=utf-8',
      bodyBytes: bytes,
      bodyBase64: uint8ToBase64(bytes),
      bodyText: json,
    };
  }
  return {
    status: 204,
    contentType: 'text/plain; charset=utf-8',
    bodyBytes: new Uint8Array(0),
    bodyBase64: '',
    bodyText: '',
  };
}

export function sanitizeHtmlWithContentBlocker(
  rawHtml: string,
  pageUrl: string,
  config: Partial<ContentBlockerConfig> = DEFAULT_CONTENT_BLOCKER_CONFIG
): { html: string; blockedEvents: BlockedRequestRecord[] } {
  const merged: ContentBlockerConfig = {
    ...DEFAULT_CONTENT_BLOCKER_CONFIG,
    ...config,
  };
  const blockedEvents: BlockedRequestRecord[] = [];
  if (merged.mode === 'off' || isSiteAllowlisted(pageUrl, merged.allowlistedSites)) {
    return { html: rawHtml, blockedEvents };
  }

  let working = merged.schoolFilterBypass ? sanitizeAndUnblockHtml(rawHtml, pageUrl) : rawHtml;
  const nowStr = new Date().toLocaleTimeString();

  const recordBlock = (
    url: string,
    category: ContentBlockCategory,
    rule: string,
    resourceType: string
  ) => {
    blockedEvents.push({
      url: url.slice(0, 260),
      hostname: extractHostnameSafe(url) || pageUrl,
      category,
      rule,
      action: 'sanitized',
      resourceType,
      time: nowStr,
    });
  };

  // 1. Strip external <script src="..."> matching content blocker rules
  working = working.replace(
    /<script\b([^>]*)\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')([^>]*)>[\s\S]*?<\/script>/gi,
    (full, _a1: string, dq?: string, sq?: string) => {
      const src = (dq ?? sq ?? '').trim();
      if (!src) return full;
      let abs = src;
      try {
        abs = new URL(src, pageUrl).href;
      } catch {
        return full;
      }
      const decision = evaluateContentBlock(abs, pageUrl, 'script', merged);
      if (decision.blocked && decision.category && decision.rule) {
        recordBlock(abs, decision.category, decision.rule, 'script');
        return `<!-- [NovaBlocked:${decision.category}] -->`;
      }
      return full;
    }
  );

  // 2. Strip inline tracker snippets (Google Analytics / GTM / FB Pixel / Hotjar / Clarity)
  if (modeRank(merged.mode) >= 1) {
    working = working.replace(/<script\b(?![^>]*\bsrc\s*=)([^>]*)>([\s\S]*?)<\/script>/gi, (full, _attrs, body: string) => {
      const lower = body.toLowerCase();
      if (
        (lower.includes('googletagmanager.com/gtm.js') && lower.includes('gtm-')) ||
        lower.includes('connect.facebook.net/en_us/fbevents.js') ||
        lower.includes('static.hotjar.com/c/hotjar-') ||
        lower.includes('www.clarity.ms/tag/')
      ) {
        recordBlock(pageUrl, 'trackers', 'inline-tracker-bootstrap', 'script');
        return '<!-- [NovaBlocked:inline-tracker] -->';
      }
      return full;
    });
  }

  // 3. Strip blocked <iframe> tags & AdSense <ins class="adsbygoogle"> containers
  working = working.replace(
    /<iframe\b([^>]*)\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')([^>]*)>(?:[\s\S]*?<\/iframe>)?/gi,
    (full, _a1: string, dq?: string, sq?: string) => {
      const src = (dq ?? sq ?? '').trim();
      if (!src) return full;
      let abs = src;
      try {
        abs = new URL(src, pageUrl).href;
      } catch {
        return full;
      }
      const decision = evaluateContentBlock(abs, pageUrl, 'sub_frame', merged);
      if (decision.blocked && decision.category && decision.rule) {
        recordBlock(abs, decision.category, decision.rule, 'sub_frame');
        return `<!-- [NovaBlockedFrame:${decision.category}] -->`;
      }
      return full;
    }
  );

  if (merged.cosmeticFiltering) {
    working = working.replace(
      /<ins\b[^>]*class\s*=\s*["'][^"']*\badsbygoogle\b[^"']*["'][^>]*>[\s\S]*?<\/ins>/gi,
      () => {
        recordBlock(pageUrl, 'ads', 'ins.adsbygoogle', 'element');
        return '<!-- [NovaBlockedAdSlot] -->';
      }
    );
  }

  // 4. Strip 1x1 tracking pixels & blocked tracker <img> beacons
  working = working.replace(/<img\b([^>]*)>/gi, (full, attrs: string) => {
    const srcMatch = attrs.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const src = (srcMatch?.[1] ?? srcMatch?.[2] ?? '').trim();
    const isOneByOne =
      /\bwidth\s*=\s*["']?[01](?:px)?["']?/i.test(attrs) &&
      /\bheight\s*=\s*["']?[01](?:px)?["']?/i.test(attrs);
    if (src) {
      let abs = src;
      try {
        abs = new URL(src, pageUrl).href;
      } catch {
        abs = src;
      }
      const decision = evaluateContentBlock(abs, pageUrl, 'image', merged);
      if (decision.blocked && decision.category && decision.rule) {
        recordBlock(abs, decision.category, decision.rule, 'image');
        return '';
      }
      if (modeRank(merged.mode) >= 2 && isOneByOne && !src.startsWith('data:')) {
        recordBlock(abs, 'trackers', '1x1-tracking-pixel', 'image');
        return '';
      }
    }
    return full;
  });

  // 5. Remove <link rel="pingback|preconnect|dns-prefetch|prefetch"> telemetry hints in strict/hellhole
  if (modeRank(merged.mode) >= 2) {
    working = working.replace(
      /<link\b[^>]*\brel\s*=\s*["'][^"']*\b(pingback|preconnect|dns-prefetch|prerender)\b[^"']*["'][^>]*>/gi,
      ''
    );
  }

  // 6. Strip <a ping="..."> tracking attribute everywhere
  working = working.replace(/(<a\b[^>]*)\s+ping\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '$1');

  return { html: working, blockedEvents };
}

export function getCosmeticHidingCss(config: Partial<ContentBlockerConfig> = DEFAULT_CONTENT_BLOCKER_CONFIG): string {
  const merged = { ...DEFAULT_CONTENT_BLOCKER_CONFIG, ...config };
  if (merged.mode === 'off' || !merged.cosmeticFiltering) return '';

  const adSelectors = [
    'ins.adsbygoogle',
    '[id^="google_ads_iframe"]',
    '[id^="div-gpt-ad"]',
    '[data-google-query-id]',
    '[data-ad-slot]',
    '[data-ad-unit]',
    '.OUTBRAIN',
    '[data-widget-id*="taboola"]',
    '#taboola-below-article-thumbnails',
    '.trc_rbox_outer',
    '.ob-widget',
    '.mgbox',
    '.rc-wc',
    '.carbon-wrap',
    '#carbonads',
    'iframe[src*="doubleclick.net"]',
    'iframe[src*="googlesyndication"]',
    'iframe[src*="amazon-adsystem"]',
    'iframe[src*="taboola"]',
    'iframe[src*="outbrain"]',
    'ytd-ad-slot-renderer',
    'ytd-promoted-sparkles-web-renderer',
    'ytd-banner-promo-renderer',
    '.ytp-ad-module',
    '.video-ads',
  ];

  const annoyanceSelectors = merged.annoyanceBlocking
    ? [
        '#onetrust-consent-sdk',
        '#onetrust-banner-sdk',
        '.onetrust-pc-dark-filter',
        '#CybotCookiebotDialog',
        '#CybotCookiebotDialogBodyUnderlay',
        '[id^="sp_message_container"]',
        '#didomi-host',
        '.didomi-popup-container',
        '#truste-consent-track',
        '#qc-cmp2-container',
        '[class*="cookie-banner"]:not(html):not(body)',
        '[class*="cookie-consent"]:not(html):not(body)',
        '[id*="cookie-banner"]',
        '[id*="cookieConsent"]',
        '.fc-consent-root',
        '.fc-dialog-overlay',
      ]
    : [];

  const allHidden = [...adSelectors, ...annoyanceSelectors].join(',\n');
  const scrollUnlock = merged.annoyanceBlocking
    ? '\nhtml, body { overflow: auto !important; position: static !important; }'
    : '';

  return `
${allHidden} {
  display: none !important;
  visibility: hidden !important;
  opacity: 0 !important;
  pointer-events: none !important;
  height: 0 !important;
  max-height: 0 !important;
  overflow: hidden !important;
}${scrollUnlock}
`.trim();
}

export function getAntiFingerprintAndBlockerScript(
  config: Partial<ContentBlockerConfig> = DEFAULT_CONTENT_BLOCKER_CONFIG,
  pageOrigin = ''
): string {
  const merged = { ...DEFAULT_CONTENT_BLOCKER_CONFIG, ...config };
  if (merged.mode === 'off') return '';

  const cosmeticCss = getCosmeticHidingCss(merged);
  const blockedSuffixes = Object.values(BLOCKED_DOMAIN_CATEGORIES).flat();
  const payloadJson = JSON.stringify({
    mode: merged.mode,
    antiFingerprinting: merged.antiFingerprinting,
    annoyanceBlocking: merged.annoyanceBlocking,
    cosmeticFiltering: merged.cosmeticFiltering,
    blockedSuffixes,
    customBlockRules: merged.customBlockRules || [],
    cosmeticCss,
    pageOrigin,
  });

  return `(function(){
  if (window.__NOVA_HELLHOLE_SHIELD__) return;
  window.__NOVA_HELLHOLE_SHIELD__ = true;
  var cfg = ${payloadJson};
  ${INLINE_RELAY_MASK_JS}

  function emitBlocked(url, category, rule, resourceType) {
    try {
      var host = '';
      try { host = new URL(String(url || ''), location.href).hostname; } catch(e) {}
      var targetWin = window;
      try {
        var p = window.parent;
        for (var i = 0; i < 8 && p; i++) {
          if (p.__WS_HOST__) { targetWin = p; break; }
          if (p === p.parent) break;
          p = p.parent;
        }
      } catch(e) {}
      if (targetWin && targetWin !== window && targetWin.postMessage) {
        targetWin.postMessage({
          type: 'ws_blocked',
          item: {
            url: String(url || '').slice(0, 260),
            hostname: host || cfg.pageOrigin || location.hostname,
            category: category || 'trackers',
            rule: rule || 'scriptlet',
            action: cfg.mode === 'hellhole' ? 'sinkhole' : 'blocked',
            resourceType: resourceType || 'script',
            time: new Date().toLocaleTimeString()
          }
        }, '*');
      }
    } catch(e) {}
  }

  function unwrapUrl(rawUrl) {
    var str = String(rawUrl || '');
    var xm = str.match(/^\\/api\\/v1\\/cdn\\/x\\/([^/?#]+)(\\/[^?#]*)?(\\?[^#]*)?(#.*)?$/i);
    if (xm) {
      var decoded = __wsUnmaskToken(xm[1]);
      if (decoded) {
        var tail = (xm[2] || '') + (xm[3] || '') + (xm[4] || '');
        if (!tail || tail === '/') return decoded;
        try {
          if (tail.charAt(0) === '?') {
            var u = new URL(decoded);
            return u.href;
          }
          return new URL(tail.replace(/^\\/+/, ''), decoded.endsWith('/') ? decoded : decoded + '/').href;
        } catch(e) { return decoded; }
      }
    }
    var m = str.match(/^\\/api\\/v1\\/cdn\\/u\\/(https?)\\/([^/]+)(\\/.*)?$/i);
    if (m) return m[1] + '://' + m[2] + (m[3] || '/');
    return str;
  }

  function isBlockedUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    var effective = unwrapUrl(rawUrl);
    if (effective.indexOf('/api/v1/cdn/') === 0 || effective.indexOf('data:') === 0 || effective.indexOf('blob:') === 0) return null;
    try {
      var u = new URL(effective, location.href);
      var h = u.hostname.toLowerCase();
      for (var i = 0; i < cfg.blockedSuffixes.length; i++) {
        var s = cfg.blockedSuffixes[i];
        if (h === s || h.endsWith('.' + s)) return { rule: '||' + s + '^', category: 'trackers', targetUrl: effective };
      }
      var lower = u.href.toLowerCase();
      if (/\\/(pagead|gampad|gtag\\/js|gtm\\.js|fbevents\\.js|g\\/collect|j\\/collect|prebid)/i.test(lower)) {
        return { rule: 'scriptlet-path', category: 'trackers', targetUrl: effective };
      }
      for (var j = 0; j < cfg.customBlockRules.length; j++) {
        var r = String(cfg.customBlockRules[j] || '').trim().toLowerCase();
        if (r && (h === r || h.endsWith('.' + r) || lower.indexOf(r) !== -1)) {
          return { rule: r, category: 'custom', targetUrl: effective };
        }
      }
    } catch(e) {}
    return null;
  }

  // 1. Neutralize sendBeacon & ping telemetry
  try {
    if (navigator && typeof navigator.sendBeacon === 'function') {
      navigator.sendBeacon = function(url) {
        emitBlocked(url, 'telemetry', 'navigator.sendBeacon', 'beacon');
        return true;
      };
    }
  } catch(e) {}

  // 2. Neutralize ad/tracker globals cleanly so pages don't throw ReferenceError
  try {
    window.dataLayer = window.dataLayer || [];
    if (typeof window.gtag !== 'function') window.gtag = function() {};
    if (typeof window.ga !== 'function') window.ga = function() {};
    if (typeof window.fbq !== 'function') window.fbq = function() {};
    if (typeof window.hj !== 'function') window.hj = function() {};
    if (typeof window.clarity !== 'function') window.clarity = function() {};
    window.canRunAds = true;
    window.isAdBlockActive = false;
    window.adBlockDetected = false;
  } catch(e) {}

  // 3. Block popups / popunders unless direct benign navigation
  if (cfg.annoyanceBlocking) {
    try {
      var origOpen = window.open;
      window.open = function(url, target, features) {
        var hit = url ? isBlockedUrl(String(url)) : null;
        if (hit || cfg.mode === 'hellhole' && !url) {
          emitBlocked(url || location.href, 'popups', hit ? hit.rule : 'popup-trap', 'popup');
          return null;
        }
        return origOpen ? origOpen.apply(window, arguments) : null;
      };
    } catch(e) {}
  }

  // 4. Anti-Fingerprinting Countermeasures (Canvas, Audio, WebGL, Hardware, Battery)
  if (cfg.antiFingerprinting) {
    try {
      Object.defineProperty(navigator, 'webdriver', { get: function() { return false; }, configurable: true });
      Object.defineProperty(navigator, 'doNotTrack', { get: function() { return '1'; }, configurable: true });
      Object.defineProperty(navigator, 'globalPrivacyControl', { get: function() { return true; }, configurable: true });
      if (cfg.mode === 'hellhole') {
        Object.defineProperty(navigator, 'hardwareConcurrency', { get: function() { return 4; }, configurable: true });
        if ('deviceMemory' in navigator) {
          Object.defineProperty(navigator, 'deviceMemory', { get: function() { return 8; }, configurable: true });
        }
      }
      if (typeof navigator.getBattery === 'function') {
        navigator.getBattery = function() {
          return Promise.reject(new DOMException('Disabled by privacy policy', 'NotAllowedError'));
        };
      }
      // Subtle deterministic-free micro-jitter on canvas readout to foil fingerprint hashes
      if (typeof CanvasRenderingContext2D !== 'undefined' && CanvasRenderingContext2D.prototype.getImageData) {
        var origGetImageData = CanvasRenderingContext2D.prototype.getImageData;
        CanvasRenderingContext2D.prototype.getImageData = function(sx, sy, sw, sh) {
          var res = origGetImageData.apply(this, arguments);
          try {
            if (res && res.data && res.data.length > 8 && sw * sh >= 16) {
              res.data[0] = res.data[0] ^ 1;
            }
          } catch(e) {}
          return res;
        };
      }
      if (typeof HTMLCanvasElement !== 'undefined' && HTMLCanvasElement.prototype.toDataURL) {
        var origToDataUrl = HTMLCanvasElement.prototype.toDataURL;
        HTMLCanvasElement.prototype.toDataURL = function() {
          try {
            var ctx = this.getContext && this.getContext('2d');
            if (ctx && this.width > 16 && this.height > 16) {
              var px = ctx.getImageData(0, 0, 1, 1);
              px.data[3] = px.data[3] > 0 ? px.data[3] - 1 : 1;
              ctx.putImageData(px, 0, 0);
            }
          } catch(e) {}
          return origToDataUrl.apply(this, arguments);
        };
      }
      if (typeof WebGLRenderingContext !== 'undefined' && WebGLRenderingContext.prototype.getParameter) {
        var origGetParam = WebGLRenderingContext.prototype.getParameter;
        WebGLRenderingContext.prototype.getParameter = function(p) {
          if (p === 37445) return 'Google Inc. (Generic)';
          if (p === 37446) return 'ANGLE (Generic GPU Direct3D11)';
          return origGetParam.apply(this, arguments);
        };
      }
    } catch(e) {}
  }

  // 5. Inject Cosmetic CSS + MutationObserver DOM Purger
  function applyCosmeticShield() {
    if (!cfg.cosmeticCss) return;
    try {
      var head = document.head || document.documentElement;
      if (!head) return;
      if (!document.getElementById('__nova_cosmetic_css')) {
        var st = document.createElement('style');
        st.id = '__nova_cosmetic_css';
        st.textContent = cfg.cosmeticCss;
        head.appendChild(st);
      }
    } catch(e) {}
  }

  function scrubNode(node) {
    if (!node || node.nodeType !== 1) return;
    try {
      var tag = node.tagName ? node.tagName.toLowerCase() : '';
      if (tag === 'script' || tag === 'iframe' || tag === 'img') {
        var src = node.getAttribute('src') || '';
        var hit = src ? isBlockedUrl(src) : null;
        if (hit) {
          emitBlocked(hit.targetUrl || src, hit.category, hit.rule, tag);
          node.remove();
          return;
        }
      }
      if (cfg.cosmeticFiltering && tag === 'ins' && node.classList && node.classList.contains('adsbygoogle')) {
        emitBlocked(location.href, 'ads', 'ins.adsbygoogle', 'element');
        node.remove();
      }
    } catch(e) {}
  }

  applyCosmeticShield();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', applyCosmeticShield);
  }

  if (typeof MutationObserver !== 'undefined') {
    try {
      var obs = new MutationObserver(function(mutations) {
        for (var i = 0; i < mutations.length; i++) {
          var added = mutations[i].addedNodes;
          for (var j = 0; j < added.length; j++) {
            scrubNode(added[j]);
          }
        }
      });
      obs.observe(document.documentElement || document, { childList: true, subtree: true });
    } catch(e) {}
  }
})();`;
}
