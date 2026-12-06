import React, { useState, useEffect, useRef } from 'react';
import {
  Globe,
  ArrowLeft,
  ArrowRight,
  RotateCw,
  Home,
  Plus,
  X,
  Search,
  ExternalLink,
  Shield,
  ShieldCheck,
  ShieldAlert,
  KeyRound,
  RefreshCw,
  EyeOff,
  Star,
  Newspaper,
  BookOpen,
  Code2,
  CloudSun,
  Lock,
  Terminal,
  History,
  Download,
  Sun,
  Moon,
  Trash2,
  Navigation,
  ChevronDown,
  Check,
  Smartphone,
  Monitor,
  Youtube,
  PanelRight,
  MoreVertical,
  Cpu,
  Camera,
  Bookmark,
  Flame,
  Sparkles,
  Crown,
} from 'lucide-react';
import { sound } from '../../services/sound';
import { SupportPortal } from './SupportPortal';
import {
  ChromiumViewport,
  ChromiumCommand,
  ChromiumConsoleEntry,
  ChromiumNetworkEntry,
} from './ChromiumViewport';
import { fileSystem } from '../../services/fileSystem';
import { weatherService, WeatherData } from '../../services/weatherService';
import {
  cookieService,
  SearchEngineId,
  BrowserSecuritySettings,
  TAB_DISGUISES,
  TabDisguiseId,
  ViewportProfileMode,
  LEGAL_REDIRECT_EMAIL,
} from '../../services/cookieService';
import {
  encryptedTunnel,
  EncryptedFetchResult,
  TunnelMetrics,
  TunnelLogEntry,
} from '../../services/encryptedTunnel';
import { encodeOpaqueRelayPath, maskOpaquePayload } from '../../shared/relayMask';

export type BrowserEngineMode = 'e2ee' | 'chromium' | 'cf-proxy' | 'iframe';

const DEFAULT_CF_PROXY_URL =
  'https://us-central1-skilled-empire-sxjsq.cloudfunctions.net/corsProxy';
const CF_PROXY_URL_STORAGE_KEY = 'novaos_cf_cors_proxy_url_v1';
const CF_PROXY_BUILTIN_STORAGE_KEY = 'novaos_cf_cors_proxy_builtin_v1';

export interface Tab {
  id: string;
  title: string;
  url: string;
  iframeSrc: string;
  loadKey: number;
  history: string[];
  historyIndex: number;
  engineMode?: BrowserEngineMode;
  sessionId?: string;
  tunnelDigest?: string;
  strippedTrackers?: number;
  blockedChromiumTrackers?: number;
  upgradedHttps?: boolean;
  tunnelError?: string | null;
}

interface BookmarkItem {
  id: string;
  title: string;
  url: string;
}

interface WebBrowserProps {
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
}

export interface SearchEngineConfig {
  id: SearchEngineId;
  name: string;
  domain: string;
  tagline: string;
  homeUrl: string;
  placeholder: string;
  accentText: string;
  accentBg: string;
  accentBorder: string;
  searchUrl: (query: string) => string;
}

export const SEARCH_ENGINES: Record<SearchEngineId, SearchEngineConfig> = {
  google: {
    id: 'google',
    name: 'Google',
    domain: 'google.com',
    tagline: 'Instant Answers, Images, Videos & News',
    homeUrl: 'https://www.google.com/webhp',
    placeholder: 'Search Google or type a URL',
    accentText: 'text-blue-400',
    accentBg: 'bg-blue-600',
    accentBorder: 'border-blue-500/50',
    searchUrl: (q: string) => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
  },
  bing: {
    id: 'bing',
    name: 'Bing',
    domain: 'bing.com',
    tagline: 'Microsoft Bing Web Search',
    homeUrl: 'https://www.bing.com',
    placeholder: 'Search Microsoft Bing or type a URL',
    accentText: 'text-teal-400',
    accentBg: 'bg-teal-600',
    accentBorder: 'border-teal-500/50',
    searchUrl: (q: string) => `https://www.bing.com/search?q=${encodeURIComponent(q)}`,
  },
  duckduckgo: {
    id: 'duckduckgo',
    name: 'DuckDuckGo',
    domain: 'duckduckgo.com',
    tagline: 'Private Search Engine',
    homeUrl: 'https://duckduckgo.com',
    placeholder: 'Search DuckDuckGo or type a URL',
    accentText: 'text-orange-400',
    accentBg: 'bg-orange-600',
    accentBorder: 'border-orange-500/50',
    searchUrl: (q: string) => `https://duckduckgo.com/?q=${encodeURIComponent(q)}`,
  },
};

const SEARCH_ENGINE_ORDER: SearchEngineId[] = ['google', 'bing', 'duckduckgo'];

export const DEFAULT_BOOKMARKS: BookmarkItem[] = [
  { id: 'bm-google', title: 'Google', url: 'https://www.google.com' },
  { id: 'bm-youtube', title: 'YouTube', url: 'https://www.youtube.com' },
  { id: 'bm-shorts', title: 'Shorts', url: 'https://www.youtube.com/shorts' },
  { id: 'bm-bing', title: 'Bing', url: 'https://www.bing.com' },
  { id: 'bm-ddg', title: 'DuckDuckGo', url: 'https://duckduckgo.com' },
  { id: 'bm-1', title: 'New Tab', url: 'nova://start' },
  { id: 'bm-3', title: 'Wikipedia', url: 'https://en.wikipedia.org' },
  { id: 'bm-4', title: 'Hacker News', url: 'https://news.ycombinator.com' },
  { id: 'bm-chess', title: 'Chess AI', url: 'https://chess-ai.figma.site' },
  { id: 'bm-2', title: 'BitLife', url: 'https://bitlife-iolani.ai.studio' },
  { id: 'bm-8', title: 'Weather', url: 'nova://weather' },
  { id: 'bm-support', title: 'Support', url: 'nova://support' },
  { id: 'bm-6', title: 'TechChronicle', url: 'nova://techchronicle' },
  { id: 'bm-7', title: 'DevDocs', url: 'nova://devdocs' },
];

/**
 * Iconic Chrome Incognito spy hat + glasses emblem
 */
const IncognitoMark: React.FC<{ size?: number; className?: string }> = ({
  size = 15,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <path d="M4.5 11.5h15l-1.7-5.8a1.5 1.5 0 0 0-1.45-1.1h-2.1l-.9 1.1a1.5 1.5 0 0 1-2.7 0l-.9-1.1h-2.1a1.5 1.5 0 0 0-1.45 1.1L4.5 11.5z" />
    <rect x="2.5" y="12.6" width="19" height="1.6" rx="0.8" />
    <circle cx="7.7" cy="17.2" r="2.7" fill="none" stroke="currentColor" strokeWidth="1.7" />
    <circle cx="16.3" cy="17.2" r="2.7" fill="none" stroke="currentColor" strokeWidth="1.7" />
    <path d="M10.4 17.2c.9-.7 2.3-.7 3.2 0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
  </svg>
);

const SearchEngineMark: React.FC<{ engine: SearchEngineId; size?: number }> = ({ engine, size = 14 }) => {
  if (engine === 'google') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className="shrink-0" aria-hidden="true">
        <path
          fill="#4285F4"
          d="M23.52 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46c-.28 1.49-1.12 2.76-2.38 3.6v2.99h3.85c2.25-2.08 3.59-5.14 3.59-8.8z"
        />
        <path
          fill="#34A853"
          d="M12 24c3.24 0 5.95-1.07 7.93-2.92l-3.85-2.99c-1.07.72-2.45 1.15-4.08 1.15-3.14 0-5.8-2.12-6.75-4.97H1.28v3.08C3.25 21.26 7.31 24 12 24z"
        />
        <path
          fill="#FBBC05"
          d="M5.25 14.27a7.17 7.17 0 0 1 0-4.54V6.65H1.28a11.98 11.98 0 0 0 0 10.7l3.97-3.08z"
        />
        <path
          fill="#EA4335"
          d="M12 4.76c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0 7.31 0 3.25 2.74 1.28 6.65l3.97 3.08c.95-2.85 3.61-4.97 6.75-4.97z"
        />
      </svg>
    );
  }
  if (engine === 'bing') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className="shrink-0" aria-hidden="true">
        <path
          fill="#00A4EF"
          d="M5 2v16.4l4.6 2.6L19 15.6v-4.2l-6.6-2.3 1.4 3.4 2.4.9-6.6 3.7V4.6L5 2z"
        />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className="shrink-0" aria-hidden="true">
      <circle cx="12" cy="12" r="10.5" fill="#DE5833" />
      <path
        fill="#FFFFFF"
        d="M9.5 6.8c-1.8 0-3 1.2-3 2.9 0 1.4.8 2.4 2.1 2.7l-1.1 4.8h8.7c-.2-1.8-.9-3-2.3-3.7 1.3-.7 2.1-1.9 2.1-3.4 0-2-1.5-3.3-3.8-3.3H9.5zm5.2 4.1c1.1 0 2.1.4 2.8.9-.6.5-1.6.9-2.8.9h-.9v-1.8h.9z"
      />
      <circle cx="10.2" cy="9.4" r="1" fill="#1E293B" />
    </svg>
  );
};

export type BrowserPlatformEngine = SearchEngineId | 'youtube';

const PlatformMark: React.FC<{ engine: BrowserPlatformEngine; size?: number }> = ({ engine, size = 14 }) => {
  if (engine === 'youtube') {
    return <Youtube style={{ width: size, height: size }} className="text-red-500 shrink-0" aria-hidden="true" />;
  }
  return <SearchEngineMark engine={engine} size={size} />;
};

export function inspectSearchUrl(url: string): {
  kind: 'home' | 'search' | 'watch' | 'none';
  engine?: BrowserPlatformEngine;
  query?: string;
} {
  if (!url) return { kind: 'none' };
  if (url === 'nova://google') return { kind: 'home', engine: 'google' };
  if (url.startsWith('nova://google/search') || url.startsWith('nova://search')) {
    try {
      const q = new URL(url.replace(/^nova:\/\/(google\/)?search/, 'https://www.google.com/search')).searchParams.get('q') || '';
      return { kind: 'search', engine: 'google', query: q };
    } catch {
      return { kind: 'search', engine: 'google', query: '' };
    }
  }

  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    const path = parsed.pathname;

    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtu.be') {
      const sq = parsed.searchParams.get('search_query');
      if (path === '/results' || sq) {
        return { kind: 'search', engine: 'youtube', query: sq || '' };
      }
      if (path === '/watch' || path.startsWith('/shorts') || path.startsWith('/live/') || host === 'youtu.be') {
        return { kind: 'watch', engine: 'youtube' };
      }
      return { kind: 'home', engine: 'youtube' };
    }

    if (host === 'google.com' || /^google\.[a-z.]{2,8}$/.test(host)) {
      const q = parsed.searchParams.get('q');
      if (path === '/search' || q) {
        return { kind: 'search', engine: 'google', query: q || '' };
      }
      if (path === '/' || path === '/webhp' || path === '') {
        return { kind: 'home', engine: 'google' };
      }
    }

    if (host === 'bing.com') {
      const q = parsed.searchParams.get('q');
      if (path === '/search' || q) {
        return { kind: 'search', engine: 'bing', query: q || '' };
      }
      if (path === '/' || path === '') {
        return { kind: 'home', engine: 'bing' };
      }
    }

    if (host === 'duckduckgo.com' || host === 'start.duckduckgo.com') {
      const q = parsed.searchParams.get('q');
      if (q) {
        return { kind: 'search', engine: 'duckduckgo', query: q };
      }
      if (path === '/' || path === '') {
        return { kind: 'home', engine: 'duckduckgo' };
      }
    }
  } catch {
    // Non-standard URL
  }

  return { kind: 'none' };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function resolveMobileViewport(sec: BrowserSecuritySettings): boolean {
  if (sec.viewportMode === 'mobile') return true;
  if (sec.viewportMode === 'desktop') return false;
  return typeof window !== 'undefined' && window.innerWidth < 768;
}

export function resolveWebDestination(
  rawInput: string,
  searchEngine: SearchEngineId = 'google',
  strictHttps = true
): { url: string; isDirectUrl: boolean; label: string; upgradedFromHttp?: boolean } {
  const activeConfig = SEARCH_ENGINES[searchEngine] || SEARCH_ENGINES.google;
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { url: 'nova://start', isDirectUrl: false, label: 'New Private Tab' };
  }

  if (trimmed.toLowerCase().startsWith('nova://')) {
    const normalizedNova = `nova://${trimmed.slice('nova://'.length).toLowerCase()}`;
    return { url: normalizedNova, isDirectUrl: false, label: normalizedNova };
  }
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    if (
      strictHttps &&
      trimmed.startsWith('http://') &&
      !trimmed.startsWith('http://localhost') &&
      !trimmed.startsWith('http://127.0.0.1')
    ) {
      const upgraded = `https://${trimmed.slice('http://'.length)}`;
      return { url: upgraded, isDirectUrl: true, label: upgraded, upgradedFromHttp: true };
    }
    return { url: trimmed, isDirectUrl: true, label: trimmed };
  }

  const lower = trimmed.toLowerCase();

  const ytBang = trimmed.match(/^(?:yt|youtube)\s+(.+)$/i);
  if (ytBang?.[1]?.trim()) {
    const q = ytBang[1].trim();
    return {
      url: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
      isDirectUrl: true,
      label: `YouTube Search: "${q}"`,
    };
  }
  const gBang = trimmed.match(/^(?:g|google)\s+(.+)$/i);
  if (gBang?.[1]?.trim()) {
    const q = gBang[1].trim();
    return {
      url: `https://www.google.com/search?q=${encodeURIComponent(q)}`,
      isDirectUrl: true,
      label: `Google Search: "${q}"`,
    };
  }
  const bBang = trimmed.match(/^(?:b|bing)\s+(.+)$/i);
  if (bBang?.[1]?.trim()) {
    const q = bBang[1].trim();
    return {
      url: `https://www.bing.com/search?q=${encodeURIComponent(q)}`,
      isDirectUrl: true,
      label: `Bing Search: "${q}"`,
    };
  }
  const ddgBang = trimmed.match(/^ddg\s+(.+)$/i);
  if (ddgBang?.[1]?.trim()) {
    const q = ddgBang[1].trim();
    return {
      url: `https://duckduckgo.com/?q=${encodeURIComponent(q)}`,
      isDirectUrl: true,
      label: `DuckDuckGo Search: "${q}"`,
    };
  }

  if (lower === 'google' || lower === 'google.com' || lower === 'www.google.com') {
    return { url: 'https://www.google.com/webhp', isDirectUrl: true, label: 'Google' };
  }
  if (lower.startsWith('google.com/search') || lower.startsWith('www.google.com/search')) {
    return { url: `https://${trimmed}`, isDirectUrl: true, label: 'Google Search' };
  }
  if (lower === 'bing' || lower === 'bing.com' || lower === 'www.bing.com') {
    return { url: 'https://www.bing.com', isDirectUrl: true, label: 'Bing' };
  }
  if (lower.startsWith('bing.com/search') || lower.startsWith('www.bing.com/search')) {
    return { url: `https://${trimmed}`, isDirectUrl: true, label: 'Bing Search' };
  }
  if (
    lower === 'duckduckgo' ||
    lower === 'ddg' ||
    lower === 'duckduckgo.com' ||
    lower === 'www.duckduckgo.com'
  ) {
    return { url: 'https://duckduckgo.com', isDirectUrl: true, label: 'DuckDuckGo' };
  }

  const keywordMap: Record<string, string> = {
    wikipedia: 'https://en.wikipedia.org',
    wiki: 'https://en.wikipedia.org',
    youtube: 'https://www.youtube.com',
    shorts: 'https://www.youtube.com/shorts',
    github: 'https://github.com',
    reddit: 'https://www.reddit.com',
    hackernews: 'https://news.ycombinator.com',
    hn: 'https://news.ycombinator.com',
    ycombinator: 'https://news.ycombinator.com',
    bitlife: 'https://bitlife-iolani.ai.studio',
    chess: 'https://chess-ai.figma.site',
    'chess-ai': 'https://chess-ai.figma.site',
    'chess.ai': 'https://chess-ai.figma.site',
    'chess-ai.figma.site': 'https://chess-ai.figma.site',
    roblox: 'https://www.roblox.com',
    jamango: 'https://jamango.io',
    poki: 'https://poki.com',
    amazon: 'https://www.amazon.com',
    nytimes: 'https://www.nytimes.com',
    cnn: 'https://www.cnn.com',
    bbc: 'https://www.bbc.com',
    apple: 'https://www.apple.com',
    weather: 'nova://weather',
    devdocs: 'nova://devdocs',
    techchronicle: 'nova://techchronicle',
    legal: 'nova://legal',
    privacy: 'nova://legal',
    terms: 'nova://legal',
    'nova://legal': 'nova://legal',
    support: 'nova://support',
    contact: 'nova://support',
    'nova://support': 'nova://support',
  };

  if (keywordMap[lower]) {
    const dest = keywordMap[lower];
    return { url: dest, isDirectUrl: dest.startsWith('http'), label: dest };
  }

  if (lower.startsWith('www.')) {
    return { url: `https://${trimmed}`, isDirectUrl: true, label: `https://${trimmed}` };
  }

  const domainRegex =
    /^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)+(:\d+)?(\/.*)?$/;
  const localhostRegex = /^localhost(:\d+)?(\/.*)?$/;

  if (!trimmed.includes(' ') && (domainRegex.test(trimmed) || localhostRegex.test(trimmed))) {
    const url = trimmed.startsWith('localhost') ? `http://${trimmed}` : `https://${trimmed}`;
    return { url, isDirectUrl: true, label: url };
  }

  const tldRegex =
    /\.(com|org|net|edu|gov|io|ai|app|dev|co|me|xyz|info|tv|ca|uk|de|jp|fr|au|br|in|ru|nl|se|no|es|ch|it|tech|online|store|site|world|cc|biz|news)$/i;
  if (!trimmed.includes(' ') && trimmed.includes('.') && tldRegex.test(trimmed.split('/')[0])) {
    return { url: `https://${trimmed}`, isDirectUrl: true, label: `https://${trimmed}` };
  }

  return {
    url: activeConfig.searchUrl(trimmed),
    isDirectUrl: true,
    label: `${activeConfig.name} Search: "${trimmed}"`,
  };
}

const TAB_DISGUISE_ORDER: TabDisguiseId[] = ['docs', 'canvas', 'desmos', 'drive', 'classroom', 'off'];

type SidePanelTab = 'shield' | 'bookmarks' | 'history';
type DevToolsTab = 'crypto' | 'console' | 'network';

export const WebBrowser: React.FC<WebBrowserProps> = ({ onNotify }) => {
  const [searchEngine, setSearchEngine] = useState<SearchEngineId>(() => cookieService.getSearchEngine());
  const [security, setSecurity] = useState<BrowserSecuritySettings>(() =>
    cookieService.getBrowserSecuritySettings()
  );
  const initialEngineConfig = SEARCH_ENGINES[searchEngine] || SEARCH_ENGINES.google;

  const [tabs, setTabs] = useState<Tab[]>([
    {
      id: 'tab-1',
      title: 'New Private Tab',
      url: 'nova://start',
      iframeSrc: 'nova://start',
      loadKey: 0,
      history: ['nova://start'],
      historyIndex: 0,
      engineMode: 'e2ee',
    },
  ]);
  const [activeTabId, setActiveTabId] = useState<string>('tab-1');
  const [inputUrl, setInputUrl] = useState<string>('nova://start');
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>(DEFAULT_BOOKMARKS);
  const [showBookmarksBar, setShowBookmarksBar] = useState<boolean>(true);
  const [browsingHistory, setBrowsingHistory] = useState<{ url: string; title: string; time: string }[]>([]);

  // Loading state & Progress bar
  const [isLoading, setIsLoading] = useState(false);
  const [loadProgress, setLoadProgress] = useState(0);

  // Live E2EE Tunnel Telemetry & Chromium Server Status
  const [tunnelMetrics, setTunnelMetrics] = useState<TunnelMetrics>(() => encryptedTunnel.getMetrics());
  const [tunnelLogs, setTunnelLogs] = useState<TunnelLogEntry[]>(() => encryptedTunnel.getLogs());
  const [isRotatingKeys, setIsRotatingKeys] = useState(false);
  const [chromiumAvailable, setChromiumAvailable] = useState<boolean>(true);
  const [chromiumVersion, setChromiumVersion] = useState<string>('Chromium 155');
  const [chromiumCommands, setChromiumCommands] = useState<Record<string, ChromiumCommand>>({});

  // Chromium DevTools Streams
  const [consoleLogs, setConsoleLogs] = useState<ChromiumConsoleEntry[]>([]);
  const [networkLogs, setNetworkLogs] = useState<ChromiumNetworkEntry[]>([]);
  const [devToolsTab, setDevToolsTab] = useState<DevToolsTab>('crypto');

  // Menus & Omnibox
  const [showEngineMenu, setShowEngineMenu] = useState(false);
  const [showChromeMenu, setShowChromeMenu] = useState(false);
  const engineMenuRef = useRef<HTMLDivElement>(null);
  const chromeMenuRef = useRef<HTMLDivElement>(null);

  const [showOmniboxSuggestions, setShowOmniboxSuggestions] = useState(false);
  const [omniboxSuggestions, setOmniboxSuggestions] = useState<string[]>([]);
  const omniboxRef = useRef<HTMLDivElement>(null);

  // New Tab Search
  const [startPageQuery, setStartPageQuery] = useState('');
  const [showStartSuggestions, setShowStartSuggestions] = useState(false);
  const [startLiveSuggestions, setStartLiveSuggestions] = useState<string[]>([]);
  const startSearchRef = useRef<HTMLDivElement>(null);

  // Drawers & Panels
  const [isDarkModeFilter, setIsDarkModeFilter] = useState(false);
  const [showDevTools, setShowDevTools] = useState(false);
  const [showSidePanel, setShowSidePanel] = useState(false);
  const [sidePanelTab, setSidePanelTab] = useState<SidePanelTab>('shield');
  const [useProxy, setUseProxy] = useState(true);
  const [cfProxyUrl, setCfProxyUrl] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(CF_PROXY_URL_STORAGE_KEY);
      if (saved && /^https?:\/\//i.test(saved)) return saved;
    } catch {
      // ignore
    }
    const envUrl = (import.meta as any)?.env?.VITE_FIREBASE_CORS_PROXY_URL;
    return typeof envUrl === 'string' && /^https?:\/\//i.test(envUrl)
      ? envUrl
      : DEFAULT_CF_PROXY_URL;
  });
  const [cfProxyUseBuiltIn, setCfProxyUseBuiltIn] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(CF_PROXY_BUILTIN_STORAGE_KEY);
      if (saved === 'false') return false;
      if (saved === 'true') return true;
    } catch {
      // ignore
    }
    return true;
  });
  const [cfProxyTestStatus, setCfProxyTestStatus] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean>(() => {
    try {
      return localStorage.getItem('novaos_messages_admin') === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    fetch('/api/chromium/status')
      .then((r) => r.json())
      .then((d) => {
        if (typeof d?.available === 'boolean') setChromiumAvailable(d.available);
        if (d?.version) setChromiumVersion(String(d.version));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const syncAdmin = () => {
      try {
        setIsAdmin(localStorage.getItem('novaos_messages_admin') === 'true');
      } catch {
        setIsAdmin(false);
      }
    };
    const onAdminMode = (e: Event) => {
      const detail = (e as CustomEvent<{ enabled?: boolean }>).detail;
      setIsAdmin(detail && typeof detail.enabled === 'boolean' ? detail.enabled : true);
    };
    window.addEventListener('novaos:admin-granted', syncAdmin);
    window.addEventListener('app:admin-mode', onAdminMode);
    window.addEventListener('storage', syncAdmin);
    return () => {
      window.removeEventListener('novaos:admin-granted', syncAdmin);
      window.removeEventListener('app:admin-mode', onAdminMode);
      window.removeEventListener('storage', syncAdmin);
    };
  }, []);

  // Live Location Weather in nova://weather
  const [weatherData, setWeatherData] = useState<WeatherData | null>(null);
  const [weatherUnit, setWeatherUnit] = useState<'F' | 'C'>('F');
  const [weatherSearchCity, setWeatherSearchCity] = useState('');

  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0];
  const activeEngineConfig = SEARCH_ENGINES[searchEngine] || SEARCH_ENGINES.google;
  const activeEngineMode: BrowserEngineMode = activeTab.engineMode || 'e2ee';

  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const activeTabIdRef = useRef(activeTabId);
  activeTabIdRef.current = activeTabId;
  const searchEngineRef = useRef(searchEngine);
  searchEngineRef.current = searchEngine;
  const securityRef = useRef(security);
  securityRef.current = security;
  const useProxyRef = useRef(useProxy);
  useProxyRef.current = useProxy;
  const cfProxyUrlRef = useRef(cfProxyUrl);
  cfProxyUrlRef.current = cfProxyUrl;
  const cfProxyUseBuiltInRef = useRef(cfProxyUseBuiltIn);
  cfProxyUseBuiltInRef.current = cfProxyUseBuiltIn;

  const reportWebTrafficBeacon = (
    url: string,
    mode: 'internal' | 'iframe' | 'cf-proxy',
    title?: string
  ) => {
    try {
      void fetch('/api/telemetry/web-traffic', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-novaos-client-id': cookieService.getClientId() || 'anonymous',
          'x-novaos-username': cookieService.getChosenUsername() || 'Guest',
        },
        body: JSON.stringify({ url, mode, title }),
      }).catch(() => {});
    } catch {
      // Never block navigation on telemetry
    }
  };

  const payloadCacheRef = useRef<Map<string, EncryptedFetchResult>>(new Map());
  const blobUrlsRef = useRef<Map<string, string>>(new Map());
  const tabNavSeqRef = useRef<Record<string, number>>({});
  const suggestSeqRef = useRef<{ omnibox: number; start: number }>({ omnibox: 0, start: 0 });
  const cmdSeqRef = useRef(0);

  const sendChromiumCommand = (
    tabId: string,
    action: ChromiumCommand['action'],
    url?: string
  ) => {
    const seq = ++cmdSeqRef.current;
    setChromiumCommands((prev) => ({
      ...prev,
      [tabId]: { seq, action, url },
    }));
  };

  const replaceTabBlobUrl = (tabId: string, nextBlobUrl?: string) => {
    const prev = blobUrlsRef.current.get(tabId);
    if (prev && prev !== nextBlobUrl) {
      setTimeout(() => {
        try {
          URL.revokeObjectURL(prev);
        } catch {
          // ignore
        }
      }, 2000);
    }
    if (nextBlobUrl) {
      blobUrlsRef.current.set(tabId, nextBlobUrl);
    } else {
      blobUrlsRef.current.delete(tabId);
    }
  };

  const purgeChromiumServer = () => {
    fetch('/api/chromium/purge', {
      method: 'POST',
      headers: { 'X-Requested-With': 'NovaOS-Chromium' },
    }).catch(() => {});
  };

  // Register opaque workspace bridges & establish 512-Bit ECDH P-521 session on mount
  useEffect(() => {
    const initSec = securityRef.current;
    encryptedTunnel.setPacketPadding(initSec.packetPadding);
    encryptedTunnel.setChaffEnabled(Boolean(initSec.stealthMode && initSec.e2eeEnabled && initSec.chaffNoise));

    const syncConsumeFn = (sid: string, pageId: string) => {
      return payloadCacheRef.current.get(`${sid}:${pageId}`) || null;
    };
    const rpcFn = async (
      _sid: string,
      op: 'rpc' | 'blob' | 'doc' | 'form_post' | 'ws_seal',
      targetUrl: string,
      init?: {
        method?: string;
        headers?: Record<string, string>;
        body?: string;
        isBase64Body?: boolean;
        pageOrigin?: string;
        pageReferer?: string;
        clientCookies?: Record<string, string>;
        redirect?: 'follow' | 'manual' | 'error';
      }
    ) => {
      if (op === 'blob') {
        return encryptedTunnel.fetchEncryptedBlob(targetUrl);
      }
      if (op === 'doc') {
        const sec = securityRef.current;
        const payload = await encryptedTunnel.fetchEncryptedPage(targetUrl, {
          strictHttps: sec.strictHttps,
          stripTrackers: sec.stripTrackers,
          blockWebRTC: sec.stripTrackers,
          mobileMode: resolveMobileViewport(sec),
        });
        const activeSid = encryptedTunnel.getMetrics().sessionId;
        if (!activeSid) {
          throw new Error('Encrypted session unavailable');
        }
        cacheEncryptedPayload(activeSid, payload);
        return {
          frameUrl: `/api/v1/cdn/view/${activeSid}/${payload.pageId}`,
          finalUrl: payload.finalUrl,
          pageId: payload.pageId,
        };
      }
      if (op === 'form_post') {
        const sec = securityRef.current;
        const payload = await encryptedTunnel.submitEncryptedForm(targetUrl, {
          ...init,
          strictHttps: sec.strictHttps,
          stripTrackers: sec.stripTrackers,
          blockWebRTC: sec.stripTrackers,
          mobileMode: resolveMobileViewport(sec),
        });
        const activeSid = encryptedTunnel.getMetrics().sessionId;
        if (!activeSid) {
          throw new Error('Encrypted session unavailable');
        }
        cacheEncryptedPayload(activeSid, payload);
        return payload;
      }
      if (op === 'ws_seal') {
        const token = await encryptedTunnel.sealWebSocketTarget(targetUrl);
        return { token };
      }
      return encryptedTunnel.encryptedSubfetch(targetUrl, init);
    };

    const suggestFn = async (q: string, engine = 'youtube') => {
      const trimmed = String(q || '').trim();
      if (!trimmed) return [];
      const sec = securityRef.current;
      if (useProxyRef.current && sec.e2eeEnabled) {
        return encryptedTunnel.fetchEncryptedSuggestions(trimmed, engine);
      }
      const res = await fetch('/api/v1/telemetry/ac', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ d: maskOpaquePayload(JSON.stringify({ q: trimmed, engine })) }),
      });
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data?.suggestions) ? data.suggestions : [];
    };

    (window as any).__WS_SYNC__ = syncConsumeFn;
    (window as any).__WS_RPC__ = rpcFn;
    (window as any).__WS_SUGGEST__ = suggestFn;
    (window as any).__WS_HOST__ = true;

    const unsubscribe = encryptedTunnel.subscribe(() => {
      setTunnelMetrics(encryptedTunnel.getMetrics());
      setTunnelLogs(encryptedTunnel.getLogs());
    });

    const onPanicWipe = () => {
      payloadCacheRef.current.clear();
      delete (window as any).__WS_MEM_STORAGE__;
      setBrowsingHistory([]);
      setConsoleLogs([]);
      setNetworkLogs([]);
      purgeChromiumServer();
      for (const blobUrl of blobUrlsRef.current.values()) {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {
          // ignore
        }
      }
      blobUrlsRef.current.clear();
      setTabs([
        {
          id: 'tab-start',
          title: 'New Private Tab',
          url: 'nova://start',
          iframeSrc: 'nova://start',
          loadKey: 1,
          history: ['nova://start'],
          historyIndex: 0,
          engineMode: 'e2ee',
        },
      ]);
      setActiveTabId('tab-start');
      setInputUrl('nova://start');
    };

    window.addEventListener('app:panic-wipe', onPanicWipe);
    encryptedTunnel.ensureSession().catch(() => {});

    return () => {
      unsubscribe();
      encryptedTunnel.setChaffEnabled(false);
      window.removeEventListener('app:panic-wipe', onPanicWipe);
      for (const blobUrl of blobUrlsRef.current.values()) {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {
          // ignore
        }
      }
      blobUrlsRef.current.clear();
      if ((window as any).__WS_SYNC__ === syncConsumeFn) {
        delete (window as any).__WS_SYNC__;
        delete (window as any).__WS_HOST__;
        delete (window as any).__WS_MEM_STORAGE__;
      }
      if ((window as any).__WS_RPC__ === rpcFn) {
        delete (window as any).__WS_RPC__;
      }
      if ((window as any).__WS_SUGGEST__ === suggestFn) {
        delete (window as any).__WS_SUGGEST__;
      }
    };
  }, []);

  // Sync from SettingsApp if search engine or stealth/security settings change externally
  useEffect(() => {
    const onExternalEngineChange = (e: Event) => {
      const next = (e as CustomEvent<SearchEngineId>).detail;
      if (next && SEARCH_ENGINES[next]) {
        setSearchEngine(next);
      }
    };
    const onCloakUpdated = (e: Event) => {
      const next = (e as CustomEvent<BrowserSecuritySettings>).detail;
      if (!next) return;
      const prev = securityRef.current;
      const changed =
        prev.stealthMode !== next.stealthMode ||
        prev.zeroDirectConnections !== next.zeroDirectConnections ||
        prev.e2eeEnabled !== next.e2eeEnabled ||
        prev.strictHttps !== next.strictHttps ||
        prev.stripTrackers !== next.stripTrackers ||
        prev.zeroTraceHistory !== next.zeroTraceHistory ||
        prev.tabDisguise !== next.tabDisguise ||
        prev.wipeOnPanic !== next.wipeOnPanic ||
        prev.packetPadding !== next.packetPadding ||
        prev.chaffNoise !== next.chaffNoise ||
        prev.viewportMode !== next.viewportMode;
      if (!changed) return;

      securityRef.current = next;
      setSecurity(next);
      encryptedTunnel.setPacketPadding(next.packetPadding);
      encryptedTunnel.setChaffEnabled(Boolean(next.stealthMode && next.e2eeEnabled && next.chaffNoise));

      const prevStrict = prev.stealthMode && prev.zeroDirectConnections;
      const nextStrict = next.stealthMode && next.zeroDirectConnections;
      if (nextStrict) {
        setUseProxy(true);
      }

      const active = tabsRef.current.find((t) => t.id === activeTabIdRef.current);
      if (
        active &&
        !active.url.startsWith('nova://') &&
        (active.engineMode || 'e2ee') === 'e2ee' &&
        (prevStrict !== nextStrict ||
          prev.e2eeEnabled !== next.e2eeEnabled ||
          prev.strictHttps !== next.strictHttps ||
          prev.stripTrackers !== next.stripTrackers ||
          prev.viewportMode !== next.viewportMode ||
          prev.packetPadding !== next.packetPadding)
      ) {
        void loadTabDestination(
          active.id,
          active.url,
          'none',
          true,
          next,
          nextStrict ? true : undefined
        );
      }
    };

    window.addEventListener('novaos:search-engine-changed', onExternalEngineChange);
    window.addEventListener('app:cloak-updated', onCloakUpdated);
    return () => {
      window.removeEventListener('novaos:search-engine-changed', onExternalEngineChange);
      window.removeEventListener('app:cloak-updated', onCloakUpdated);
    };
  }, []);

  // Close menus/suggestions on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (omniboxRef.current && !omniboxRef.current.contains(e.target as Node)) {
        setShowOmniboxSuggestions(false);
      }
      if (startSearchRef.current && !startSearchRef.current.contains(e.target as Node)) {
        setShowStartSuggestions(false);
      }
      if (engineMenuRef.current && !engineMenuRef.current.contains(e.target as Node)) {
        setShowEngineMenu(false);
      }
      if (chromeMenuRef.current && !chromeMenuRef.current.contains(e.target as Node)) {
        setShowChromeMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (activeTab) {
      setInputUrl(activeTab.url);
    }
  }, [activeTabId]);

  const getTitleForUrl = (u: string) => {
    const searchInfo = inspectSearchUrl(u);
    if (searchInfo.engine === 'youtube') {
      if (searchInfo.kind === 'search') {
        return searchInfo.query ? `${searchInfo.query} - YouTube` : 'YouTube Search';
      }
      return u.includes('/shorts') ? 'YouTube Shorts' : 'YouTube';
    }
    if (searchInfo.kind === 'home' && searchInfo.engine) {
      return SEARCH_ENGINES[searchInfo.engine].name;
    }
    if (searchInfo.kind === 'search' && searchInfo.engine) {
      const name = SEARCH_ENGINES[searchInfo.engine].name;
      return searchInfo.query ? `${searchInfo.query} - ${name}` : `${name} Search`;
    }
    if (u === 'nova://start') return 'New Private Tab';
    if (u === 'nova://legal') return 'NovaOS Legal Center';
    if (u === 'nova://support') return 'NovaOS Support & Contact Desk';
    if (u === 'nova://techchronicle') return 'TechChronicle';
    if (u === 'nova://devdocs') return 'DevDocs Handbook';
    if (u === 'nova://weather') return 'WeatherCast Global';
    try {
      const parsed = new URL(u);
      return parsed.hostname.replace('www.', '');
    } catch {
      return u;
    }
  };

  const isStrictZeroDirect = (s: BrowserSecuritySettings) =>
    Boolean(s.stealthMode && s.zeroDirectConnections);

  const getUnencryptedRelayUrl = (url: string) => {
    if (url.startsWith('nova://')) return url;
    try {
      const normalized = url.startsWith('http://') || url.startsWith('https://') ? url : `https://${url}`;
      const parsed = new URL(normalized);
      return encodeOpaqueRelayPath(parsed.href);
    } catch {
      const normalized = url.startsWith('http://') || url.startsWith('https://') ? url : `https://${url}`;
      return encodeOpaqueRelayPath(normalized);
    }
  };

  const cacheEncryptedPayload = (sid: string, payload: EncryptedFetchResult) => {
    const cache = payloadCacheRef.current;
    cache.set(`${sid}:${payload.pageId}`, payload);
    while (cache.size > 40) {
      const oldestKey = cache.keys().next().value;
      if (!oldestKey) break;
      cache.delete(oldestKey);
    }
  };

  const loadTabDestination = async (
    targetTabId: string,
    destinationUrl: string,
    historyMode: 'push' | 'none',
    forceReload = false,
    overrideSecurity?: BrowserSecuritySettings,
    overrideProxy?: boolean,
    overrideEngineMode?: BrowserEngineMode
  ) => {
    const sec = overrideSecurity || securityRef.current;
    const proxyEnabled = overrideProxy !== undefined ? overrideProxy : useProxyRef.current;
    const targetTab = tabsRef.current.find((t) => t.id === targetTabId);
    const engineMode: BrowserEngineMode =
      overrideEngineMode ||
      targetTab?.engineMode ||
      'e2ee';
    const nextSeq = (tabNavSeqRef.current[targetTabId] || 0) + 1;
    tabNavSeqRef.current[targetTabId] = nextSeq;
    const initialTitle = getTitleForUrl(destinationUrl);

    if (destinationUrl.startsWith('nova://')) {
      replaceTabBlobUrl(targetTabId);
      setTabs((prev) =>
        prev.map((tab) => {
          if (tab.id !== targetTabId) return tab;
          const isSame = tab.url === destinationUrl;
          const nextHistory =
            historyMode === 'push' && !isSame
              ? [...tab.history.slice(0, tab.historyIndex + 1), destinationUrl]
              : tab.history;
          return {
            ...tab,
            url: destinationUrl,
            iframeSrc: destinationUrl,
            loadKey: isSame || forceReload ? tab.loadKey + 1 : tab.loadKey,
            title: initialTitle,
            history: nextHistory,
            historyIndex: historyMode === 'push' ? nextHistory.length - 1 : tab.historyIndex,
            engineMode,
            sessionId: undefined,
            tunnelDigest: undefined,
            strippedTrackers: undefined,
            upgradedHttps: undefined,
            tunnelError: null,
          };
        })
      );
      if (targetTabId === activeTabIdRef.current) {
        setIsLoading(false);
        setInputUrl(destinationUrl);
      }
      reportWebTrafficBeacon(destinationUrl, 'internal', initialTitle);
      return;
    }

    // Direct Raw Iframe Embed Access
    if (engineMode === 'iframe') {
      replaceTabBlobUrl(targetTabId);
      if (targetTabId === activeTabIdRef.current) {
        setIsLoading(true);
        setInputUrl(destinationUrl);
      }
      setTabs((prev) =>
        prev.map((tab) => {
          if (tab.id !== targetTabId) return tab;
          const isSame = tab.url === destinationUrl;
          const nextHistory =
            historyMode === 'push' && !isSame
              ? [...tab.history.slice(0, tab.historyIndex + 1), destinationUrl]
              : tab.history;
          return {
            ...tab,
            url: destinationUrl,
            iframeSrc: destinationUrl,
            engineMode: 'iframe',
            loadKey: isSame || forceReload ? tab.loadKey + 1 : tab.loadKey,
            title: initialTitle,
            history: nextHistory,
            historyIndex: historyMode === 'push' ? nextHistory.length - 1 : tab.historyIndex,
            sessionId: undefined,
            tunnelDigest: undefined,
            strippedTrackers: undefined,
            upgradedHttps: undefined,
            tunnelError: null,
          };
        })
      );
      reportWebTrafficBeacon(destinationUrl, 'iframe', initialTitle);
      return;
    }

    // Firebase Cloud Functions CORS Proxy Path
    if (engineMode === 'cf-proxy') {
      replaceTabBlobUrl(targetTabId);
      const useMirror = cfProxyUseBuiltInRef.current;
      const endpoint = useMirror
        ? '/api/cf-cors-proxy'
        : cfProxyUrlRef.current.trim() || DEFAULT_CF_PROXY_URL;
      const sep = endpoint.includes('?') ? '&' : '?';
      const proxiedSrc = `${endpoint}${sep}url=${encodeURIComponent(destinationUrl)}`;
      if (targetTabId === activeTabIdRef.current) {
        setIsLoading(true);
        setInputUrl(destinationUrl);
      }
      setTabs((prev) =>
        prev.map((tab) => {
          if (tab.id !== targetTabId) return tab;
          const isSame = tab.url === destinationUrl;
          const nextHistory =
            historyMode === 'push' && !isSame
              ? [...tab.history.slice(0, tab.historyIndex + 1), destinationUrl]
              : tab.history;
          return {
            ...tab,
            url: destinationUrl,
            iframeSrc: proxiedSrc,
            engineMode: 'cf-proxy',
            loadKey: isSame || forceReload ? tab.loadKey + 1 : tab.loadKey,
            title: initialTitle,
            history: nextHistory,
            historyIndex: historyMode === 'push' ? nextHistory.length - 1 : tab.historyIndex,
            sessionId: undefined,
            tunnelDigest: undefined,
            strippedTrackers: undefined,
            upgradedHttps: undefined,
            tunnelError: null,
          };
        })
      );
      if (!useMirror) {
        reportWebTrafficBeacon(destinationUrl, 'cf-proxy', initialTitle);
      }
      return;
    }

    // Chromium 155 Live Incognito Engine Path
    if (engineMode === 'chromium') {
      replaceTabBlobUrl(targetTabId);
      if (targetTabId === activeTabIdRef.current) {
        setIsLoading(true);
        setInputUrl(destinationUrl);
      }
      setTabs((prev) =>
        prev.map((tab) => {
          if (tab.id !== targetTabId) return tab;
          const isSame = tab.url === destinationUrl;
          const nextHistory =
            historyMode === 'push' && !isSame
              ? [...tab.history.slice(0, tab.historyIndex + 1), destinationUrl]
              : tab.history;
          return {
            ...tab,
            url: destinationUrl,
            iframeSrc: '',
            engineMode: 'chromium',
            title: initialTitle,
            history: nextHistory,
            historyIndex: historyMode === 'push' ? nextHistory.length - 1 : tab.historyIndex,
            tunnelError: null,
          };
        })
      );
      sendChromiumCommand(targetTabId, forceReload && targetTab?.url === destinationUrl ? 'reload' : 'navigate', destinationUrl);
      return;
    }

    const strictZeroDirect = isStrictZeroDirect(sec);

    if (!proxyEnabled || !sec.e2eeEnabled) {
      replaceTabBlobUrl(targetTabId);
      const targetSrc = !proxyEnabled ? destinationUrl : getUnencryptedRelayUrl(destinationUrl);
      if (targetTabId === activeTabIdRef.current) {
        setIsLoading(true);
        setInputUrl(destinationUrl);
      }
      setTabs((prev) =>
        prev.map((tab) => {
          if (tab.id !== targetTabId) return tab;
          const isSame = tab.url === destinationUrl;
          const nextHistory =
            historyMode === 'push' && !isSame
              ? [...tab.history.slice(0, tab.historyIndex + 1), destinationUrl]
              : tab.history;
          return {
            ...tab,
            url: destinationUrl,
            iframeSrc: targetSrc,
            engineMode: 'e2ee',
            loadKey: isSame || forceReload ? tab.loadKey + 1 : tab.loadKey,
            title: initialTitle,
            history: nextHistory,
            historyIndex: historyMode === 'push' ? nextHistory.length - 1 : tab.historyIndex,
            sessionId: undefined,
            tunnelDigest: undefined,
            strippedTrackers: undefined,
            upgradedHttps: undefined,
            tunnelError: null,
          };
        })
      );
      return;
    }

    // 512-Bit E2EE Tunnel Path
    if (targetTabId === activeTabIdRef.current) {
      setIsLoading(true);
      setInputUrl(destinationUrl);
    }

    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== targetTabId) return tab;
        const isSame = tab.url === destinationUrl;
        const nextHistory =
          historyMode === 'push' && !isSame
            ? [...tab.history.slice(0, tab.historyIndex + 1), destinationUrl]
            : tab.history;
        return {
          ...tab,
          url: destinationUrl,
          engineMode: 'e2ee',
          title: initialTitle,
          history: nextHistory,
          historyIndex: historyMode === 'push' ? nextHistory.length - 1 : tab.historyIndex,
          tunnelError: null,
        };
      })
    );

    try {
      const effectiveDest = destinationUrl;
      const payload = await encryptedTunnel.fetchEncryptedPage(effectiveDest, {
        strictHttps: sec.strictHttps,
        stripTrackers: sec.stripTrackers,
        blockWebRTC: sec.stripTrackers,
        mobileMode: resolveMobileViewport(sec),
      });

      if (tabNavSeqRef.current[targetTabId] !== nextSeq) {
        return;
      }

      if (payload.upstreamBlocked && !strictZeroDirect) {
        replaceTabBlobUrl(targetTabId);
        const fallbackSrc = getUnencryptedRelayUrl(effectiveDest);
        setTabs((prev) =>
          prev.map((tab) => {
            if (tab.id !== targetTabId) return tab;
            return {
              ...tab,
              url: effectiveDest,
              iframeSrc: fallbackSrc,
              engineMode: 'e2ee',
              sessionId: undefined,
              loadKey: tab.loadKey + 1,
              title: getTitleForUrl(effectiveDest),
              tunnelDigest: undefined,
              strippedTrackers: undefined,
              upgradedHttps: undefined,
              tunnelError: null,
            };
          })
        );
        if (targetTabId === activeTabIdRef.current) {
          setInputUrl(effectiveDest);
        }
        onNotify?.('Switched to Seamless Relay', 'info');
        return;
      }

      const sid = encryptedTunnel.getMetrics().sessionId;
      if (!sid) {
        throw new Error('Encrypted session unavailable');
      }

      let frameSrc = '';
      if (!payload.needsSearchPath) {
        const baseTag = `<base href="${window.location.origin}/">`;
        const blobHtml = /<head(\s[^>]*)?>/i.test(payload.html)
          ? payload.html.replace(/<head(\s[^>]*)?>/i, (m) => `${m}${baseTag}`)
          : baseTag + payload.html;
        frameSrc = URL.createObjectURL(
          new Blob([blobHtml], { type: 'text/html;charset=utf-8' })
        );
        replaceTabBlobUrl(targetTabId, frameSrc);
      } else {
        replaceTabBlobUrl(targetTabId);
        cacheEncryptedPayload(sid, payload);
        frameSrc = `/api/v1/cdn/view/${sid}/${payload.pageId}`;
      }

      const resolvedTitle = payload.title || getTitleForUrl(payload.finalUrl || effectiveDest);
      const resolvedFinalUrl = payload.finalUrl || effectiveDest;

      setTabs((prev) =>
        prev.map((tab) => {
          if (tab.id !== targetTabId) return tab;
          const updatedHistory = [...tab.history];
          if (updatedHistory[tab.historyIndex]) {
            updatedHistory[tab.historyIndex] = resolvedFinalUrl;
          }
          return {
            ...tab,
            url: resolvedFinalUrl,
            iframeSrc: frameSrc,
            engineMode: 'e2ee',
            sessionId: sid,
            loadKey: tab.loadKey + 1,
            title: resolvedTitle,
            history: updatedHistory,
            tunnelDigest: payload.sha512 || payload.sha256,
            strippedTrackers: payload.strippedTrackers,
            upgradedHttps: payload.upgradedHttps,
            tunnelError: null,
          };
        })
      );

      if (targetTabId === activeTabIdRef.current) {
        setInputUrl(resolvedFinalUrl);
      }

      if (!sec.zeroTraceHistory && resolvedFinalUrl !== effectiveDest) {
        setBrowsingHistory((prev) => {
          if (prev[0] && prev[0].url === resolvedFinalUrl) return prev;
          return [
            { url: resolvedFinalUrl, title: resolvedTitle, time: new Date().toLocaleTimeString() },
            ...prev.slice(0, 49),
          ];
        });
      }
    } catch (err: any) {
      if (tabNavSeqRef.current[targetTabId] !== nextSeq) {
        return;
      }
      if (!strictZeroDirect) {
        replaceTabBlobUrl(targetTabId);
        const fallbackSrc = getUnencryptedRelayUrl(destinationUrl);
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === targetTabId
              ? {
                  ...tab,
                  url: destinationUrl,
                  iframeSrc: fallbackSrc,
                  engineMode: 'e2ee',
                  sessionId: undefined,
                  loadKey: tab.loadKey + 1,
                  title: getTitleForUrl(destinationUrl),
                  tunnelError: null,
                }
              : tab
          )
        );
        if (targetTabId === activeTabIdRef.current) {
          setInputUrl(destinationUrl);
        }
        onNotify?.('Switched to Seamless Relay', 'info');
        return;
      }
      const message = err?.message || 'Encrypted fetch failed';
      setTabs((prev) =>
        prev.map((tab) =>
          tab.id === targetTabId
            ? {
                ...tab,
                tunnelError: message,
              }
            : tab
        )
      );
      if (targetTabId === activeTabIdRef.current) {
        setIsLoading(false);
      }
    }
  };

  const navigateTo = (
    rawInput: string,
    overrideEngine?: SearchEngineId,
    forceReload = false,
    overrideEngineMode?: BrowserEngineMode
  ) => {
    sound.playClick();
    const engineToUse = overrideEngine || searchEngineRef.current;
    const sec = securityRef.current;
    const resolved = resolveWebDestination(rawInput, engineToUse, sec.strictHttps);
    const finalUrl = resolved.url;
    if (!finalUrl) return;

    if (resolved.upgradedFromHttp) {
      encryptedTunnel.recordHttpsUpgrade();
    }

    const currentTabId = activeTabIdRef.current;
    const title = getTitleForUrl(finalUrl);

    if (!sec.zeroTraceHistory && !finalUrl.startsWith('nova://')) {
      setBrowsingHistory((prev) => [
        { url: finalUrl, title, time: new Date().toLocaleTimeString() },
        ...prev.slice(0, 49),
      ]);
    }

    setShowOmniboxSuggestions(false);
    setShowStartSuggestions(false);
    void loadTabDestination(currentTabId, finalUrl, 'push', forceReload, undefined, undefined, overrideEngineMode);
  };

  const navigateRef = useRef(navigateTo);
  navigateRef.current = navigateTo;
  const addTabRef = useRef<(initialUrl?: string, engineMode?: BrowserEngineMode) => void>(() => {});
  const switchChromiumRef = useRef<(targetUrl?: string) => void>(() => {});
  switchChromiumRef.current = (targetUrl?: string) => {
    const tabId = activeTabIdRef.current;
    const currentTab = tabsRef.current.find((t) => t.id === tabId);
    const destUrl =
      typeof targetUrl === 'string' && /^https?:\/\//i.test(targetUrl) ? targetUrl : currentTab?.url;
    if (!chromiumAvailable) {
      onNotify?.('Chromium engine binary is not available; keeping 512-Bit E2EE Tunnel', 'info');
      return;
    }
    if (!destUrl || destUrl.startsWith('nova://')) {
      handleSwitchTabEngine('chromium', tabId);
      return;
    }
    setTabs((prev) =>
      prev.map((t) => (t.id === tabId ? { ...t, engineMode: 'chromium', url: destUrl } : t))
    );
    void loadTabDestination(tabId, destUrl, 'push', true, undefined, undefined, 'chromium');
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!event.data) return;
      if (event.data.type === 'ws_nav' && event.data.url) {
        navigateRef.current(event.data.url);
      } else if (event.data.type === 'ws_new_tab' && event.data.url) {
        addTabRef.current(event.data.url);
      } else if (event.data.type === 'ws_switch_chromium') {
        switchChromiumRef.current(typeof event.data.url === 'string' ? event.data.url : undefined);
      } else if (event.data.type === 'ws_form_result' && event.data.payload) {
        const payload = event.data.payload as EncryptedFetchResult;
        const targetTabId = activeTabIdRef.current;
        const sid = encryptedTunnel.getMetrics().sessionId;
        if (!sid || !payload.html) return;

        let frameSrc = '';
        if (!payload.needsSearchPath) {
          const baseTag = `<base href="${window.location.origin}/">`;
          const blobHtml = /<head(\s[^>]*)?>/i.test(payload.html)
            ? payload.html.replace(/<head(\s[^>]*)?>/i, (m) => `${m}${baseTag}`)
            : baseTag + payload.html;
          frameSrc = URL.createObjectURL(
            new Blob([blobHtml], { type: 'text/html;charset=utf-8' })
          );
          replaceTabBlobUrl(targetTabId, frameSrc);
        } else {
          replaceTabBlobUrl(targetTabId);
          cacheEncryptedPayload(sid, payload);
          frameSrc = `/api/v1/cdn/view/${sid}/${payload.pageId}`;
        }

        const resolvedTitle = payload.title || getTitleForUrl(payload.finalUrl || '');
        const resolvedFinalUrl = payload.finalUrl || '';
        setTabs((prev) =>
          prev.map((tab) => {
            if (tab.id !== targetTabId) return tab;
            const nextHistory =
              resolvedFinalUrl && resolvedFinalUrl !== tab.url
                ? [...tab.history.slice(0, tab.historyIndex + 1), resolvedFinalUrl]
                : tab.history;
            return {
              ...tab,
              url: resolvedFinalUrl || tab.url,
              iframeSrc: frameSrc,
              engineMode: 'e2ee',
              sessionId: sid,
              loadKey: tab.loadKey + 1,
              title: resolvedTitle || tab.title,
              history: nextHistory,
              historyIndex: nextHistory.length - 1,
              tunnelDigest: payload.sha512 || payload.sha256,
              strippedTrackers: payload.strippedTrackers,
              upgradedHttps: payload.upgradedHttps,
              tunnelError: null,
            };
          })
        );
        if (resolvedFinalUrl) {
          setInputUrl(resolvedFinalUrl);
        }
      } else if (event.data.type === 'ws_meta' || event.data.type === 'novaos-proxy-nav') {
        const { url, title } = event.data;
        const currentTabId = activeTabIdRef.current;
        if (title || url) {
          if (event.data.type === 'novaos-proxy-nav' && url && !cfProxyUseBuiltInRef.current) {
            reportWebTrafficBeacon(String(url), 'cf-proxy', title ? String(title) : undefined);
          }
          setTabs((prev) =>
            prev.map((t) => {
              if (t.id !== currentTabId) return t;
              const nextUrl = url || t.url;
              const updatedHistory = [...t.history];
              if (url && updatedHistory[t.historyIndex]) {
                updatedHistory[t.historyIndex] = nextUrl;
              }
              return {
                ...t,
                title: title || t.title,
                url: nextUrl,
                history: updatedHistory,
              };
            })
          );
          if (url) {
            setInputUrl(url);
          }
        }
      }
    };

    const handleSudoNavigate = (e: Event) => {
      const detail = (e as CustomEvent<{ url?: string; newTab?: boolean }>).detail;
      const targetUrl = detail?.url?.trim();
      if (!targetUrl) return;
      if (detail?.newTab) {
        addTabRef.current(targetUrl);
      } else {
        navigateRef.current(targetUrl);
      }
    };

    window.addEventListener('message', handleMessage);
    window.addEventListener('novaos:sudo-browser-navigate', handleSudoNavigate);
    return () => {
      window.removeEventListener('message', handleMessage);
      window.removeEventListener('novaos:sudo-browser-navigate', handleSudoNavigate);
    };
  }, []);

  useEffect(() => {
    if (activeTab.url === 'nova://weather') {
      weatherService
        .getWeather()
        .then((data) => setWeatherData(data))
        .catch(() => {});
    }
  }, [activeTab.url]);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval>;
    let safetyTimer: ReturnType<typeof setTimeout>;
    if (isLoading) {
      setLoadProgress(18);
      timer = setInterval(() => {
        setLoadProgress((p) => {
          if (p < 88) return p + Math.floor(Math.random() * 18) + 8;
          return p;
        });
      }, 200);
      safetyTimer = setTimeout(() => {
        setIsLoading(false);
      }, 7000);
    } else {
      setLoadProgress(100);
      const doneTimer = setTimeout(() => setLoadProgress(0), 260);
      return () => clearTimeout(doneTimer);
    }
    return () => {
      clearInterval(timer);
      clearTimeout(safetyTimer);
    };
  }, [isLoading]);

  const handleSelectSearchEngine = (nextEngine: SearchEngineId, explicitQuery?: string) => {
    sound.playClick();
    setSearchEngine(nextEngine);
    cookieService.setSearchEngine(nextEngine);
    setShowEngineMenu(false);

    const cfg = SEARCH_ENGINES[nextEngine];
    onNotify?.(`Search engine changed to ${cfg.name}`, 'success');

    if (explicitQuery && explicitQuery.trim()) {
      navigateTo(cfg.searchUrl(explicitQuery.trim()), nextEngine);
      return;
    }

    const activeInfo = inspectSearchUrl(activeTab.url);
    if (activeInfo.kind === 'search' && activeInfo.query) {
      navigateTo(cfg.searchUrl(activeInfo.query), nextEngine);
    } else if (activeInfo.kind === 'home' && activeInfo.engine !== nextEngine) {
      navigateTo(cfg.homeUrl, nextEngine);
    }
  };

  const handleSwitchTabEngine = (targetMode: BrowserEngineMode, tabIdToSwitch = activeTab.id) => {
    sound.playClick();
    if (targetMode === 'chromium' && !chromiumAvailable) {
      onNotify?.('Chromium engine binary is not available; keeping 512-Bit E2EE Tunnel', 'info');
      return;
    }
    const targetTab = tabsRef.current.find((t) => t.id === tabIdToSwitch);
    if (!targetTab) return;
    setTabs((prev) =>
      prev.map((t) => (t.id === tabIdToSwitch ? { ...t, engineMode: targetMode } : t))
    );
    if (!targetTab.url.startsWith('nova://')) {
      void loadTabDestination(
        tabIdToSwitch,
        targetTab.url,
        'none',
        true,
        undefined,
        undefined,
        targetMode
      );
    } else {
      onNotify?.(
        targetMode === 'chromium'
          ? 'Tab armed for Chromium 155 Incognito on next web visit'
          : targetMode === 'cf-proxy'
            ? 'Tab switched to Cloud Functions CORS Proxy mode'
            : targetMode === 'iframe'
              ? 'Tab switched to Direct Iframe access mode'
              : 'Switched tab to 512-Bit E2EE Tunnel',
        'info'
      );
    }
  };

  const handleBack = () => {
    sound.playClick();
    if (!activeTab.url.startsWith('nova://') && activeEngineMode === 'chromium') {
      sendChromiumCommand(activeTab.id, 'back');
      return;
    }
    if (activeTab.historyIndex > 0) {
      const nextIdx = activeTab.historyIndex - 1;
      const prevUrl = activeTab.history[nextIdx];
      setTabs((prev) =>
        prev.map((t) => (t.id === activeTabId ? { ...t, historyIndex: nextIdx } : t))
      );
      void loadTabDestination(activeTabId, prevUrl, 'none', true);
    }
  };

  const handleForward = () => {
    sound.playClick();
    if (!activeTab.url.startsWith('nova://') && activeEngineMode === 'chromium') {
      sendChromiumCommand(activeTab.id, 'forward');
      return;
    }
    if (activeTab.historyIndex < activeTab.history.length - 1) {
      const nextIdx = activeTab.historyIndex + 1;
      const nextUrl = activeTab.history[nextIdx];
      setTabs((prev) =>
        prev.map((t) => (t.id === activeTabId ? { ...t, historyIndex: nextIdx } : t))
      );
      void loadTabDestination(activeTabId, nextUrl, 'none', true);
    }
  };

  const handleReload = () => {
    sound.playClick();
    if (!activeTab.url.startsWith('nova://') && activeEngineMode === 'chromium') {
      sendChromiumCommand(activeTab.id, 'reload');
      return;
    }
    void loadTabDestination(activeTab.id, activeTab.url, 'none', true);
  };

  const switchTab = (tab: Tab) => {
    sound.playClick();
    setActiveTabId(tab.id);
    setInputUrl(tab.url);
    const currentSid = encryptedTunnel.getMetrics().sessionId;
    if (
      !tab.url.startsWith('nova://') &&
      (tab.engineMode || 'e2ee') === 'e2ee' &&
      useProxy &&
      security.e2eeEnabled &&
      (!tab.iframeSrc || (currentSid && tab.sessionId !== currentSid))
    ) {
      void loadTabDestination(tab.id, tab.url, 'none', true);
    }
  };

  const addTab = (initialUrl?: string, engineMode?: BrowserEngineMode) => {
    sound.playClick();
    const target = initialUrl || 'nova://start';
    const resolvedEngine: BrowserEngineMode = engineMode || 'e2ee';
    const newId = `tab-${Date.now()}`;
    const strict = isStrictZeroDirect(security);
    const shouldFetchEncrypted =
      !target.startsWith('nova://') && resolvedEngine === 'e2ee' && useProxy && security.e2eeEnabled;
    const cfEndpoint = cfProxyUseBuiltInRef.current
      ? '/api/cf-cors-proxy'
      : cfProxyUrlRef.current.trim() || DEFAULT_CF_PROXY_URL;
    const cfSep = cfEndpoint.includes('?') ? '&' : '?';

    const newTab: Tab = {
      id: newId,
      title: getTitleForUrl(target),
      url: target,
      iframeSrc:
        target.startsWith('nova://')
          ? target
          : resolvedEngine === 'iframe'
            ? target
            : resolvedEngine === 'cf-proxy'
              ? `${cfEndpoint}${cfSep}url=${encodeURIComponent(target)}`
              : resolvedEngine === 'chromium' || shouldFetchEncrypted
                ? ''
                : useProxy || strict
                  ? getUnencryptedRelayUrl(target)
                  : target,
      loadKey: 0,
      history: [target],
      historyIndex: 0,
      engineMode: resolvedEngine,
    };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newId);
    setInputUrl(target);
    if (!target.startsWith('nova://') && (shouldFetchEncrypted || resolvedEngine === 'chromium')) {
      void loadTabDestination(newId, target, 'none', true, undefined, undefined, resolvedEngine);
    } else if (!target.startsWith('nova://') && resolvedEngine === 'iframe') {
      reportWebTrafficBeacon(target, 'iframe', getTitleForUrl(target));
    } else if (!target.startsWith('nova://') && resolvedEngine === 'cf-proxy' && !cfProxyUseBuiltInRef.current) {
      reportWebTrafficBeacon(target, 'cf-proxy', getTitleForUrl(target));
    }
  };
  addTabRef.current = addTab;

  const closeTab = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    sound.playClick();
    if (tabs.length === 1) {
      setTabs([
        {
          id: 'tab-1',
          title: 'New Private Tab',
          url: 'nova://start',
          iframeSrc: 'nova://start',
          loadKey: tabs[0].loadKey + 1,
          history: ['nova://start'],
          historyIndex: 0,
          engineMode: 'e2ee',
        },
      ]);
      setActiveTabId('tab-1');
      setInputUrl('nova://start');
      return;
    }
    replaceTabBlobUrl(id);
    const remaining = tabs.filter((t) => t.id !== id);
    setTabs(remaining);
    if (activeTabId === id) {
      const next = remaining[remaining.length - 1];
      switchTab(next);
    }
  };

  const toggleBookmark = () => {
    sound.playNotification();
    const isBookmarked = bookmarks.some((b) => b.url === activeTab.url);
    if (isBookmarked) {
      setBookmarks(bookmarks.filter((b) => b.url !== activeTab.url));
      onNotify?.('Removed bookmark', 'info');
    } else {
      const newBm: BookmarkItem = {
        id: `bm-${Date.now()}`,
        title: activeTab.title,
        url: activeTab.url,
      };
      setBookmarks([...bookmarks, newBm]);
      onNotify?.(`Bookmarked "${activeTab.title}"`, 'success');
    }
  };

  const updateSecuritySetting = <K extends keyof BrowserSecuritySettings>(
    key: K,
    value: BrowserSecuritySettings[K]
  ) => {
    sound.playClick();
    const next = { ...securityRef.current, [key]: value };
    securityRef.current = next;
    setSecurity(next);
    cookieService.setBrowserSecuritySettings(next);

    encryptedTunnel.setPacketPadding(next.packetPadding);
    encryptedTunnel.setChaffEnabled(Boolean(next.stealthMode && next.e2eeEnabled && next.chaffNoise));

    if (key === 'zeroTraceHistory' && value === true) {
      onNotify?.('Zero-Trace Mode enabled: new visits will not be logged', 'info');
    }
    if (key === 'tabDisguise') {
      const preset = TAB_DISGUISES[value as TabDisguiseId];
      if (preset) {
        onNotify?.(`Tab disguised as "${preset.title}"`, 'success');
      }
    }

    if (
      (key === 'e2eeEnabled' ||
        key === 'strictHttps' ||
        key === 'stripTrackers' ||
        key === 'zeroDirectConnections' ||
        key === 'viewportMode' ||
        key === 'packetPadding') &&
      !activeTab.url.startsWith('nova://') &&
      activeEngineMode === 'e2ee'
    ) {
      void loadTabDestination(activeTab.id, activeTab.url, 'none', true, next);
    }
  };

  const handleLockPrivatePrivate = () => {
    sound.playNotification();
    const next: BrowserSecuritySettings = {
      ...securityRef.current,
      e2eeEnabled: true,
      packetPadding: true,
      strictHttps: true,
      stripTrackers: true,
      zeroTraceHistory: true,
    };
    securityRef.current = next;
    setSecurity(next);
    setUseProxy(true);
    setBrowsingHistory([]);
    cookieService.setBrowserSecuritySettings(next);
    encryptedTunnel.setPacketPadding(true);
    onNotify?.('Private Private Shield locked: 512-Bit E2EE + Zero-Trace + Tracker Block active', 'success');
    if (!activeTab.url.startsWith('nova://') && activeEngineMode === 'e2ee') {
      void loadTabDestination(activeTab.id, activeTab.url, 'none', true, next, true);
    }
  };

  const handleRotateKeys = async () => {
    if (isRotatingKeys) return;
    sound.playClick();
    setIsRotatingKeys(true);
    try {
      payloadCacheRef.current.clear();
      const updated = await encryptedTunnel.rotateKeys();
      onNotify?.(`Rotated 512-Bit ECDH P-521 keys (${updated.fingerprint.length}-char key)`, 'success');
      if (!activeTab.url.startsWith('nova://') && activeEngineMode === 'e2ee' && useProxy && security.e2eeEnabled) {
        void loadTabDestination(activeTab.id, activeTab.url, 'none', true);
      }
    } catch {
      onNotify?.('Failed to rotate workspace keys', 'info');
    } finally {
      setIsRotatingKeys(false);
    }
  };

  const handlePurgeSession = async () => {
    sound.playNotification();
    setIsRotatingKeys(true);
    try {
      payloadCacheRef.current.clear();
      delete (window as any).__WS_MEM_STORAGE__;
      for (const tabId of blobUrlsRef.current.keys()) {
        replaceTabBlobUrl(tabId);
      }
      setBrowsingHistory([]);
      setConsoleLogs([]);
      setNetworkLogs([]);
      purgeChromiumServer();
      tabsRef.current.forEach((t) => {
        if (t.engineMode === 'chromium') sendChromiumCommand(t.id, 'purge');
      });
      await encryptedTunnel.purgeAndResetSession();
      onNotify?.('Purged ephemeral keys, Chromium contexts, frame blobs & history', 'success');
      if (!activeTab.url.startsWith('nova://') && activeEngineMode === 'e2ee' && useProxy && security.e2eeEnabled) {
        void loadTabDestination(activeTab.id, activeTab.url, 'none', true);
      }
    } finally {
      setIsRotatingKeys(false);
    }
  };

  const handleToggleProxyMode = () => {
    sound.playClick();
    const next = !useProxy;
    if (!next && isStrictZeroDirect(securityRef.current)) {
      const updatedSec = { ...securityRef.current, zeroDirectConnections: false };
      securityRef.current = updatedSec;
      setSecurity(updatedSec);
      cookieService.setBrowserSecuritySettings(updatedSec);
    }
    setUseProxy(next);
    if (!activeTab.url.startsWith('nova://') && activeEngineMode === 'e2ee') {
      void loadTabDestination(activeTab.id, activeTab.url, 'none', true, undefined, next);
    }
  };

  const parseSuggestionInput = (raw: string, fallbackEngine: SearchEngineId) => {
    const trimmed = raw.trim();
    const ytMatch = trimmed.match(/^(?:yt|youtube)\s+(.+)$/i);
    if (ytMatch?.[1]) return { query: ytMatch[1].trim(), engine: 'youtube' as const };
    const gMatch = trimmed.match(/^(?:g|google)\s+(.+)$/i);
    if (gMatch?.[1]) return { query: gMatch[1].trim(), engine: 'google' as const };
    const bMatch = trimmed.match(/^(?:b|bing)\s+(.+)$/i);
    if (bMatch?.[1]) return { query: bMatch[1].trim(), engine: 'bing' as const };
    const ddgMatch = trimmed.match(/^ddg\s+(.+)$/i);
    if (ddgMatch?.[1]) return { query: ddgMatch[1].trim(), engine: 'duckduckgo' as const };
    return { query: trimmed, engine: fallbackEngine };
  };

  const fetchEngineSuggestions = (
    val: string,
    target: 'omnibox' | 'start',
    engineOverride?: SearchEngineId
  ) => {
    const { query: q, engine: engineParam } = parseSuggestionInput(val, engineOverride || searchEngineRef.current);
    if (!q || q.startsWith('http://') || q.startsWith('https://') || q.startsWith('nova://')) {
      if (target === 'omnibox') setShowOmniboxSuggestions(false);
      else setShowStartSuggestions(false);
      return;
    }

    const seq = ++suggestSeqRef.current[target];

    const applySuggestions = (suggestions: string[]) => {
      if (suggestSeqRef.current[target] !== seq) return;
      if (suggestions && suggestions.length > 0) {
        if (target === 'omnibox') {
          setOmniboxSuggestions(suggestions.slice(0, 6));
          setShowOmniboxSuggestions(true);
        } else {
          setStartLiveSuggestions(suggestions.slice(0, 8));
          setShowStartSuggestions(true);
        }
      } else {
        if (target === 'omnibox') setShowOmniboxSuggestions(false);
        else setShowStartSuggestions(false);
      }
    };

    if (securityRef.current.e2eeEnabled) {
      encryptedTunnel
        .fetchEncryptedSuggestions(q, engineParam)
        .then(applySuggestions)
        .catch(() => {});
    } else {
      fetch('/api/v1/telemetry/ac', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ d: maskOpaquePayload(JSON.stringify({ q, engine: engineParam })) }),
      })
        .then((res) => res.json())
        .then((data) => applySuggestions(data.suggestions || []))
        .catch(() => {});
    }
  };

  const saveWebPageToOS = () => {
    sound.playNotification();
    fileSystem.saveFile({
      name: `${activeTab.title.replace(/[^a-zA-Z0-9]/g, '_')}.html`,
      type: 'doc',
      folder: 'Downloads',
      size: '14.2 KB',
      content: {
        title: activeTab.title,
        body: `<h1>${activeTab.title}</h1><p>Archived from ${activeTab.url} on ${new Date().toLocaleString()}</p>`,
      },
    });
    onNotify?.(`Saved webpage "${activeTab.title}" to OS Files`, 'success');
  };

  const handleChromiumScreenshot = (base64Png: string, title: string, url: string) => {
    sound.playNotification();
    const safeName = (title || 'chromium_capture').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
    fileSystem.saveFile({
      name: `${safeName}.png`,
      type: 'image',
      folder: 'Downloads',
      size: formatBytes(Math.round((base64Png.length * 3) / 4)),
      content: {
        dataUrl: `data:image/png;base64,${base64Png}`,
        sourceUrl: url,
      },
    });
    onNotify?.(`Saved PNG screenshot to Downloads (${safeName}.png)`, 'success');
  };

  const renderTabIcon = (tab: Tab) => {
    if (tab.engineMode === 'chromium' && !tab.url.startsWith('nova://')) {
      return <Cpu className="w-3.5 h-3.5 text-cyan-400 shrink-0" />;
    }
    if (tab.engineMode === 'cf-proxy' && !tab.url.startsWith('nova://')) {
      return <CloudSun className="w-3.5 h-3.5 text-indigo-400 shrink-0" />;
    }
    if (tab.engineMode === 'iframe' && !tab.url.startsWith('nova://')) {
      return <ExternalLink className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
    }
    const info = inspectSearchUrl(tab.url);
    if (info.kind !== 'none' && info.engine) {
      return <PlatformMark engine={info.engine} size={13} />;
    }
    if (tab.url === 'nova://start') {
      return <IncognitoMark size={13} className="text-slate-300" />;
    }
    if (useProxy && security.e2eeEnabled && !tab.url.startsWith('nova://')) {
      return <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
    }
    return <Globe className="w-3.5 h-3.5 text-blue-400 shrink-0" />;
  };

  const activeSecurityBadge = (() => {
    if (activeTab.url.startsWith('nova://')) {
      return {
        label: security.stealthMode ? 'Stealth Private' : 'Private Private',
        tone: 'emerald' as const,
      };
    }
    if (activeEngineMode === 'chromium') {
      return {
        label: 'Chromium Incognito',
        tone: 'cyan' as const,
      };
    }
    if (activeEngineMode === 'cf-proxy') {
      return {
        label: cfProxyUseBuiltIn ? 'CF CORS Mirror' : 'CF Cloud Proxy',
        tone: 'cyan' as const,
      };
    }
    if (activeEngineMode === 'iframe') {
      return {
        label: 'Direct Iframe',
        tone: 'amber' as const,
      };
    }
    if (!useProxy) {
      return { label: 'Direct', tone: 'amber' as const };
    }
    if (security.e2eeEnabled) {
      return {
        label: isStrictZeroDirect(security) ? 'Zero-Leak 512-Bit' : '512-Bit Private',
        tone: 'emerald' as const,
      };
    }
    return { label: 'Relay', tone: 'amber' as const };
  })();

  const isPrivatePrivateLocked =
    security.e2eeEnabled &&
    security.strictHttps &&
    security.stripTrackers &&
    security.zeroTraceHistory &&
    security.packetPadding &&
    useProxy;

  // Render internal Nova Chromium pages
  const renderBrowserPage = () => {
    const url = activeTab.url;

    // 1. CHROMIUM PRIVATE NEW TAB PAGE
    if (url === 'nova://start') {
      return (
        <div className="flex-1 overflow-y-auto bg-[#1E1F23] px-6 py-8 flex flex-col items-center select-none">
          <div className="w-full max-w-2xl flex flex-col items-center mt-2">
            {/* Top-right Chromium quick links */}
            <div className="w-full flex items-center justify-end gap-5 text-xs text-slate-400 mb-6">
              <button
                type="button"
                onClick={() => {
                  setSidePanelTab('bookmarks');
                  setShowSidePanel(true);
                }}
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Bookmarks
              </button>
              <button
                type="button"
                onClick={() => {
                  setSidePanelTab('shield');
                  setShowSidePanel(true);
                }}
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Privacy Shield
              </button>
              <button
                type="button"
                onClick={() => handleSwitchTabEngine(activeEngineMode === 'chromium' ? 'e2ee' : 'chromium')}
                className="text-emerald-400 hover:text-emerald-300 font-medium transition-colors whitespace-nowrap shrink-0"
              >
                {activeEngineMode === 'chromium' ? 'Engine: Chromium 155' : 'Engine: 512-Bit E2EE'}
              </button>
            </div>

            {/* Incognito Chromium Wordmark */}
            <div className="flex flex-col items-center text-center mb-6">
              <div className="w-16 h-16 rounded-full bg-[#292B30] border border-[#3C4048] flex items-center justify-center text-slate-100 mb-3.5 shadow-sm">
                <IncognitoMark size={34} />
              </div>
              <h1 className="text-3xl font-bold tracking-tight text-white">
                Chromium Private
              </h1>
              <p className="text-xs text-slate-400 mt-1.5">
                {activeEngineConfig.name} Search · 512-Bit E2EE Tunnel · Ephemeral {chromiumVersion}
              </p>
            </div>

            {/* Search Engine Selector */}
            <div
              className="inline-flex items-center gap-1 p-1 mb-5 rounded-lg bg-[#292B30] border border-[#383B43]"
              role="group"
              aria-label="Choose default search engine"
            >
              {SEARCH_ENGINE_ORDER.map((id) => {
                const cfg = SEARCH_ENGINES[id];
                const isSelected = searchEngine === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      handleSelectSearchEngine(id);
                      if (startPageQuery.trim()) {
                        fetchEngineSuggestions(startPageQuery, 'start', id);
                      }
                    }}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      isSelected
                        ? 'bg-[#3A3D46] text-white shadow-sm'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-[#32353D]'
                    }`}
                  >
                    <SearchEngineMark engine={id} size={14} />
                    <span>{cfg.name}</span>
                  </button>
                );
              })}
            </div>

            {/* Chromium Pill Omnibox Search */}
            <div className="w-full relative mb-7" ref={startSearchRef}>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (startPageQuery.trim()) {
                    navigateTo(startPageQuery.trim());
                  } else {
                    navigateTo(activeEngineConfig.homeUrl);
                  }
                }}
                className="w-full relative"
              >
                <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder={`${activeEngineConfig.placeholder} (or "yt <video>")`}
                  value={startPageQuery}
                  onChange={(e) => {
                    setStartPageQuery(e.target.value);
                    fetchEngineSuggestions(e.target.value, 'start');
                  }}
                  onFocus={() => {
                    if (startPageQuery.trim() && startLiveSuggestions.length > 0) {
                      setShowStartSuggestions(true);
                    }
                  }}
                  className="w-full pl-11 pr-32 py-3.5 bg-[#292B30] hover:bg-[#2F3137] border border-[#3C4048] focus:border-emerald-500/70 rounded-full text-slate-100 text-sm outline-none transition-colors shadow-lg"
                />
                <button
                  type="submit"
                  className={`absolute right-2 top-1/2 -translate-y-1/2 px-4 py-2 ${activeEngineConfig.accentBg} hover:opacity-90 text-white rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-opacity`}
                >
                  {activeEngineConfig.name}
                </button>
              </form>

              {showStartSuggestions && startLiveSuggestions.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-2 bg-[#292B30] border border-[#3C4048] rounded-2xl shadow-2xl p-2 z-50 text-xs">
                  {startLiveSuggestions.map((s, idx) => {
                    const parsedSug = parseSuggestionInput(startPageQuery, searchEngine);
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() =>
                          navigateTo(
                            parsedSug.engine === 'youtube'
                              ? `https://www.youtube.com/results?search_query=${encodeURIComponent(s)}`
                              : SEARCH_ENGINES[parsedSug.engine].searchUrl(s)
                          )
                        }
                        className="w-full text-left px-3.5 py-2 rounded-xl hover:bg-[#353841] text-slate-200 flex items-center justify-between transition-colors group"
                      >
                        <div className="flex items-center gap-2.5 truncate">
                          <PlatformMark engine={parsedSug.engine} size={13} />
                          <span className="truncate group-hover:text-white font-medium">{s}</span>
                        </div>
                        <span className="text-[11px] text-slate-500 font-mono shrink-0">Enter</span>
                      </button>
                    );
                  })}
                  {startPageQuery.trim() && (
                    <div className="mt-1.5 pt-1.5 border-t border-[#363941] flex items-center justify-between px-2 text-[11px] text-slate-400 gap-2">
                      <span>Quick search:</span>
                      <button
                        type="button"
                        onClick={() =>
                          navigateTo(
                            `https://www.youtube.com/results?search_query=${encodeURIComponent(
                              parseSuggestionInput(startPageQuery, searchEngine).query
                            )}`
                          )
                        }
                        className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#353841] hover:bg-[#414550] text-slate-100 whitespace-nowrap"
                      >
                        <Youtube className="w-3 h-3 text-red-500" />
                        <span>Search YouTube</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Classic Chromium Shortcuts */}
            <div className="grid grid-cols-5 gap-2 w-full mb-7">
              {[
                { title: 'Google', url: 'https://www.google.com', kind: 'engine' as const, engine: 'google' as SearchEngineId },
                { title: 'YouTube', url: 'https://www.youtube.com', kind: 'icon' as const, icon: Youtube, color: 'text-red-400' },
                { title: 'Shorts', url: 'https://www.youtube.com/shorts', kind: 'icon' as const, icon: Sparkles, color: 'text-rose-400' },
                { title: 'Bing', url: 'https://www.bing.com', kind: 'engine' as const, engine: 'bing' as SearchEngineId },
                { title: 'DuckDuckGo', url: 'https://duckduckgo.com', kind: 'engine' as const, engine: 'duckduckgo' as SearchEngineId },
                { title: 'Wikipedia', url: 'https://en.wikipedia.org', kind: 'icon' as const, icon: BookOpen, color: 'text-amber-300' },
                { title: 'GitHub', url: 'https://github.com', kind: 'icon' as const, icon: Code2, color: 'text-slate-200' },
                { title: 'Chess AI', url: 'https://chess-ai.figma.site', kind: 'icon' as const, icon: Crown, color: 'text-amber-400' },
                { title: 'BitLife', url: 'https://bitlife-iolani.ai.studio', kind: 'icon' as const, icon: Flame, color: 'text-pink-400' },
                { title: 'Weather', url: 'nova://weather', kind: 'icon' as const, icon: CloudSun, color: 'text-cyan-400' },
              ].map((tile) => (
                <button
                  key={tile.title}
                  type="button"
                  onClick={() => navigateTo(tile.url)}
                  className="flex flex-col items-center justify-center py-3 px-2 rounded-xl hover:bg-[#292B30] transition-colors group"
                >
                  <div className="w-11 h-11 rounded-full bg-[#292B30] group-hover:bg-[#353841] border border-[#383B43] flex items-center justify-center mb-2 transition-colors">
                    {tile.kind === 'engine' ? (
                      <SearchEngineMark engine={tile.engine} size={20} />
                    ) : (
                      <tile.icon className={`w-5 h-5 ${tile.color}`} />
                    )}
                  </div>
                  <span className="text-xs font-medium text-slate-200 whitespace-nowrap truncate max-w-full">
                    {tile.title}
                  </span>
                </button>
              ))}
            </div>

            {/* Clean Private Private Browsing Card */}
            <div className="w-full bg-[#25272C] border border-[#353841] rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="text-sm font-semibold text-white">
                    Private Browsing Active
                  </span>
                  <span className="text-slate-500" aria-hidden="true">·</span>
                  <span className="text-xs text-slate-400 truncate">
                    {isPrivatePrivateLocked ? 'Maximum Private Lock' : '512-Bit E2EE + Incognito'}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {!isPrivatePrivateLocked && (
                    <button
                      type="button"
                      onClick={handleLockPrivatePrivate}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
                    >
                      Lock Private Mode
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSidePanelTab('shield');
                      setShowSidePanel(true);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#32353D] hover:bg-[#3E424C] text-slate-200 text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
                  >
                    Privacy Controls
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#32353D] text-xs text-slate-300 leading-relaxed">
                <div>
                  <div className="font-semibold text-slate-100 mb-1">Always Private Tunnel</div>
                  <p className="text-slate-400">
                    Traffic passes through ECDH P-521 + AES-256-GCM encryption or ephemeral Chromium 155 Incognito RAM contexts with trackers and WebRTC leaks blocked.
                  </p>
                </div>
                <div>
                  <div className="font-semibold text-slate-100 mb-1">Zero Local Persistence</div>
                  <p className="text-slate-400">
                    Close tabs, enable Zero-Trace history, cloak your browser tab under Settings, or wipe everything instantly with Panic Cover (Shift+Esc).
                  </p>
                </div>
              </div>

              {tunnelMetrics.connected && (
                <div className="pt-2 border-t border-[#32353D] flex items-center justify-between gap-3 text-[11px]">
                  <span className="text-slate-400 shrink-0">Session Key (100 chars):</span>
                  <span className="font-mono text-emerald-300 truncate select-all tabular-nums">
                    {tunnelMetrics.fingerprint}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      );
    }

    // 2. WEATHER PORTAL
    if (url === 'nova://weather') {
      return (
        <div className="flex-1 overflow-y-auto bg-[#1E1F23] p-6 flex flex-col items-center select-none">
          <div className="max-w-3xl w-full space-y-6">
            <div className="flex items-center justify-between pb-3 border-b border-[#32353D]">
              <div className="flex items-center gap-2">
                <CloudSun className="w-6 h-6 text-cyan-400" />
                <div>
                  <h2 className="text-lg font-bold text-white tracking-tight">WeatherCast Global</h2>
                  <div className="text-[11px] text-cyan-300">
                    {weatherData
                      ? `${weatherData.city}${weatherData.region ? `, ${weatherData.region}` : ''} (${weatherData.country})`
                      : 'Detecting Location...'}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!weatherSearchCity.trim()) return;
                    try {
                      const results = await weatherService.searchCity(weatherSearchCity.trim());
                      if (results.length > 0) {
                        const data = await weatherService.getWeather(results[0], true);
                        setWeatherData(data);
                        onNotify?.(`Loaded weather for ${results[0].city}`, 'success');
                      }
                    } catch {
                      // ignore
                    }
                  }}
                >
                  <input
                    type="text"
                    placeholder="Search city..."
                    value={weatherSearchCity}
                    onChange={(e) => setWeatherSearchCity(e.target.value)}
                    className="bg-[#292B30] border border-[#3C4048] text-xs px-3 py-1.5 rounded-lg text-slate-200 outline-none w-44 focus:border-cyan-500"
                  />
                </form>

                <button
                  onClick={() => {
                    weatherService
                      .detectLocation()
                      .then((loc) => weatherService.getWeather(loc, true))
                      .then((d) => setWeatherData(d));
                  }}
                  title="Detect GPS"
                  className="p-1.5 rounded-lg bg-[#292B30] border border-[#3C4048] hover:bg-[#353841] text-cyan-400 transition-colors"
                >
                  <Navigation className="w-4 h-4" />
                </button>

                <div className="flex items-center bg-[#292B30] border border-[#3C4048] rounded-lg p-0.5 text-xs font-mono">
                  <button
                    onClick={() => setWeatherUnit('F')}
                    className={`px-2 py-0.5 rounded ${weatherUnit === 'F' ? 'bg-cyan-600 text-white font-bold' : 'text-slate-400'}`}
                  >
                    °F
                  </button>
                  <button
                    onClick={() => setWeatherUnit('C')}
                    className={`px-2 py-0.5 rounded ${weatherUnit === 'C' ? 'bg-cyan-600 text-white font-bold' : 'text-slate-400'}`}
                  >
                    °C
                  </button>
                </div>
              </div>
            </div>

            {weatherData && (
              <div className="bg-[#25272C] border border-[#353841] rounded-2xl p-6 shadow-xl">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-semibold text-cyan-400 mb-1">{weatherData.condition}</div>
                    <div className="flex items-baseline gap-3">
                      <span className="text-6xl font-black font-mono text-white tabular-nums">
                        {weatherUnit === 'F' ? `${weatherData.tempF}°` : `${weatherData.tempC}°`}
                      </span>
                      <span className="text-xs text-slate-400 font-mono tabular-nums">
                        Feels like {weatherUnit === 'F' ? `${weatherData.feelsLikeF}°F` : `${weatherData.feelsLikeC}°C`}
                      </span>
                    </div>
                  </div>
                  <CloudSun className="w-16 h-16 text-cyan-400" />
                </div>
              </div>
            )}
          </div>
        </div>
      );
    }

    if (url === 'nova://support') {
      return <SupportPortal onNotify={onNotify} />;
    }

    if (url === 'nova://legal') {
      return (
        <div className="flex-1 overflow-y-auto bg-[#1E1F23] p-6 flex flex-col items-center select-none">
          <div className="max-w-xl w-full my-auto bg-[#25272C] border border-[#353841] rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 border-b border-[#353841] pb-4">
              <div className="p-2.5 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-400">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-white">NovaOS Legal &amp; Compliance</h2>
                <p className="text-xs text-slate-400">
                  Terms, Privacy, Cookie, and DMCA policies are housed inside Settings → Legal.
                </p>
              </div>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Legal and abuse correspondence goes exclusively to{' '}
              <a
                href={`mailto:${LEGAL_REDIRECT_EMAIL}?subject=${encodeURIComponent('[NovaOS Legal] Inquiry')}`}
                className="font-mono font-bold text-sky-300 underline"
              >
                {LEGAL_REDIRECT_EMAIL}
              </a>
              .
            </p>
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('novaos:open-legal'))}
                className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white transition-colors"
              >
                Open Settings → Legal
              </button>
              <a
                href={`mailto:${LEGAL_REDIRECT_EMAIL}?subject=${encodeURIComponent('[NovaOS Legal] Inquiry')}`}
                className="px-4 py-2 rounded-lg bg-[#32353D] hover:bg-[#3E424C] text-xs font-medium text-slate-200 transition-colors"
              >
                Email {LEGAL_REDIRECT_EMAIL}
              </a>
            </div>
          </div>
        </div>
      );
    }

    if (url === 'nova://techchronicle') {
      return (
        <div className="flex-1 overflow-y-auto bg-[#1E1F23] p-6">
          <div className="max-w-3xl mx-auto space-y-4">
            <div className="flex items-center gap-2 border-b border-[#353841] pb-3">
              <Newspaper className="w-5 h-5 text-amber-400" />
              <h2 className="text-lg font-bold text-white">The TechChronicle</h2>
            </div>
            <div className="bg-[#25272C] border border-[#353841] rounded-lg p-4">
              <h3 className="text-sm font-semibold text-slate-100">
                Why Sovereign Web Desktops Represent the Next Compute Frontier
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Local filesystem virtualization and reactive computing inside browsers.
              </p>
            </div>
          </div>
        </div>
      );
    }

    if (url === 'nova://devdocs') {
      return (
        <div className="flex-1 overflow-y-auto bg-[#1E1F23] p-6">
          <div className="max-w-3xl mx-auto space-y-4">
            <div className="flex items-center gap-2 border-b border-[#353841] pb-3">
              <Code2 className="w-5 h-5 text-emerald-400" />
              <h2 className="text-lg font-bold text-white">DevDocs Handbook</h2>
            </div>
            <div className="bg-[#25272C] border border-[#353841] rounded-lg p-4">
              <h3 className="text-sm font-semibold text-emerald-400 mb-2">HTML5 Canvas 2D Context</h3>
              <pre className="bg-[#18191D] p-3 rounded font-mono text-xs text-slate-300">
{`const ctx = canvas.getContext('2d');
ctx.fillStyle = '#38bdf8';
ctx.fillRect(10, 10, 100, 100);`}
              </pre>
            </div>
          </div>
        </div>
      );
    }

    if (url.startsWith('nova://')) {
      return (
        <div className="flex-1 overflow-y-auto bg-[#1E1F23] p-6 flex flex-col items-center justify-center select-none text-center">
          <div className="max-w-md w-full bg-[#25272C] border border-[#353841] rounded-2xl p-6 space-y-4 shadow-xl">
            <div className="w-11 h-11 rounded-full bg-[#292B30] border border-[#3B3E47] flex items-center justify-center text-slate-400 mx-auto">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-bold text-white">This page does not exist</h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                The address <span className="font-mono text-slate-300">{url}</span> is not available in Nova Surf.
              </p>
              <div className="text-[10px] font-mono text-slate-500 pt-0.5">ERR_ADDRESS_UNREACHABLE</div>
            </div>
            <button
              type="button"
              onClick={() => navigateTo('nova://start')}
              className="px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-xs font-medium transition-colors"
            >
              Return to New Private Tab
            </button>
          </div>
        </div>
      );
    }

    return null;
  };

  const renderExternalViewport = () => {
    const isInternalActive = activeTab.url.startsWith('nova://');
    const url = activeTab.url;
    const isChromiumActive = !isInternalActive && activeEngineMode === 'chromium';
    const awaitingTunnelFrame =
      !isInternalActive &&
      activeEngineMode === 'e2ee' &&
      !activeTab.iframeSrc &&
      !activeTab.tunnelError &&
      useProxy &&
      security.e2eeEnabled;

    return (
      <div
        className={
          isInternalActive
            ? 'hidden'
            : `flex-1 flex flex-col bg-[#16171B] relative min-h-0 ${isDarkModeFilter ? 'invert filter contrast-125' : ''}`
        }
      >
        <div
          className={`flex-1 relative bg-[#16171B] min-h-0 flex flex-col ${
            security.viewportMode === 'mobile' && !isChromiumActive ? 'items-center overflow-hidden bg-[#1E1F23]' : ''
          }`}
        >
          {activeTab.tunnelError && !isChromiumActive ? (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center p-8 text-center bg-[#18191D]">
              <div className="w-12 h-12 rounded-full bg-[#292B30] border border-[#3B3E47] flex items-center justify-center text-amber-400 mb-4">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <h3 className="text-base font-semibold text-white mb-1.5">Unable to load encrypted page</h3>
              <p className="text-xs text-slate-400 max-w-md mb-5 leading-relaxed">
                {activeTab.tunnelError}
              </p>
              <div className="flex items-center gap-3 flex-wrap justify-center">
                <button
                  type="button"
                  onClick={handleReload}
                  className="px-4 py-2 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
                >
                  Retry Fetch
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchTabEngine('cf-proxy')}
                  className="px-4 py-2 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
                >
                  Open via CF CORS Proxy
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchTabEngine('iframe')}
                  className="px-4 py-2 rounded-full bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
                >
                  Direct Iframe
                </button>
                {chromiumAvailable && (
                  <button
                    type="button"
                    onClick={() => handleSwitchTabEngine('chromium')}
                    className="px-4 py-2 rounded-full bg-cyan-700 hover:bg-cyan-600 text-white text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
                  >
                    Open in Chromium 155
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleToggleProxyMode}
                  className="px-4 py-2 rounded-full bg-[#292B30] border border-[#3C4048] hover:bg-[#353841] text-slate-300 text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
                >
                  Switch to Relay
                </button>
              </div>
            </div>
          ) : awaitingTunnelFrame ? (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center p-8 bg-[#18191D] text-slate-400 gap-2.5">
              <RotateCw className="w-6 h-6 text-emerald-400 animate-spin" />
              <div className="text-xs font-medium text-slate-200">Loading private frame…</div>
              <div className="text-[11px] font-mono text-slate-500 truncate max-w-md">{url}</div>
            </div>
          ) : null}

          {/* Persistent 512-Bit E2EE / CF CORS Proxy / Direct Iframe Embeds */}
          {tabs
            .filter(
              (t) =>
                !t.url.startsWith('nova://') &&
                (t.engineMode || 'e2ee') !== 'chromium' &&
                Boolean(t.iframeSrc)
            )
            .map((tab) => {
              const isCurrent =
                !isInternalActive &&
                !isChromiumActive &&
                tab.id === activeTab.id &&
                !activeTab.tunnelError;
              const isDirectIframe = tab.engineMode === 'iframe';
              return (
                <iframe
                  key={`${tab.id}-${tab.loadKey}-${tab.engineMode || 'e2ee'}`}
                  src={tab.iframeSrc}
                  title={tab.title}
                  sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads allow-pointer-lock allow-orientation-lock"
                  allow="autoplay; fullscreen; picture-in-picture; encrypted-media; accelerometer; gyroscope; gamepad; clipboard-read; clipboard-write"
                  allowFullScreen
                  referrerPolicy={isDirectIframe ? 'strict-origin-when-cross-origin' : 'no-referrer'}
                  onLoad={() => {
                    if (tab.id === activeTabIdRef.current) {
                      setIsLoading(false);
                    }
                  }}
                  className={
                    isCurrent
                      ? security.viewportMode === 'mobile'
                        ? 'w-full max-w-[430px] h-full border-x border-[#353841] bg-white shadow-2xl'
                        : 'w-full h-full border-0 bg-white'
                      : 'hidden'
                  }
                />
              );
            })}

          {/* Live Incognito Chromium 155 Viewports */}
          {tabs
            .filter((t) => !t.url.startsWith('nova://') && t.engineMode === 'chromium')
            .map((tab) => {
              const isCurrent = !isInternalActive && tab.id === activeTab.id;
              return (
                <ChromiumViewport
                  key={`chromium-${tab.id}`}
                  tabId={tab.id}
                  active={isCurrent}
                  url={tab.url}
                  mobileMode={resolveMobileViewport(security)}
                  strictHttps={security.strictHttps}
                  stripTrackers={security.stripTrackers}
                  command={chromiumCommands[tab.id] || null}
                  onMeta={(id, nextUrl, nextTitle) => {
                    setTabs((prev) =>
                      prev.map((item) => {
                        if (item.id !== id) return item;
                        const resolvedUrl = nextUrl && nextUrl !== 'about:blank' ? nextUrl : item.url;
                        const updatedHistory = [...item.history];
                        if (
                          resolvedUrl &&
                          resolvedUrl !== item.url &&
                          updatedHistory[item.historyIndex] !== resolvedUrl
                        ) {
                          updatedHistory.push(resolvedUrl);
                        }
                        return {
                          ...item,
                          url: resolvedUrl,
                          title: nextTitle || getTitleForUrl(resolvedUrl),
                          history: updatedHistory,
                          historyIndex: updatedHistory.length - 1,
                        };
                      })
                    );
                    if (id === activeTabIdRef.current && nextUrl && nextUrl !== 'about:blank') {
                      setInputUrl(nextUrl);
                    }
                  }}
                  onLoading={(id, loading) => {
                    if (id === activeTabIdRef.current) {
                      setIsLoading(loading);
                    }
                  }}
                  onBlockedTracker={(id, count) => {
                    setTabs((prev) =>
                      prev.map((item) =>
                        item.id === id ? { ...item, blockedChromiumTrackers: count } : item
                      )
                    );
                  }}
                  onConsole={(entry) =>
                    setConsoleLogs((prev) => [entry, ...prev.slice(0, 79)])
                  }
                  onNetwork={(entry) =>
                    setNetworkLogs((prev) => [entry, ...prev.slice(0, 79)])
                  }
                  onScreenshot={handleChromiumScreenshot}
                  onSwitchToE2ee={(id) => handleSwitchTabEngine('e2ee', id)}
                />
              );
            })}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full w-full bg-[#292B30] text-slate-100 overflow-hidden select-none relative">
      {/* Top Chromium Progress Bar */}
      {loadProgress > 0 && (
        <div className="h-0.5 w-full bg-[#1B1C20] overflow-hidden shrink-0 z-50">
          <div
            className="h-full bg-gradient-to-r from-emerald-500 via-cyan-400 to-blue-500 transition-all duration-200"
            style={{ width: `${loadProgress}%` }}
          />
        </div>
      )}

      {/* 1. CHROMIUM TAB STRIP (#16171B with curved active tab & Incognito emblem) */}
      <div className="flex items-end px-2 pt-1.5 bg-[#16171B] gap-1 overflow-x-auto shrink-0">
        {/* Private Private Incognito Identifier */}
        <button
          type="button"
          onClick={() => {
            setSidePanelTab('shield');
            setShowSidePanel((prev) => !(prev && sidePanelTab === 'shield'));
          }}
          className="flex items-center gap-1.5 px-2.5 py-1.5 mb-0.5 rounded-lg bg-[#23252A] hover:bg-[#2E3138] text-slate-200 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors"
          title="Open Private Shield & Stealth Controls"
        >
          <IncognitoMark size={14} className="text-emerald-400" />
          <span>{security.stealthMode ? 'Stealth Private' : 'Private'}</span>
        </button>

        <div className="flex items-end gap-0.5 flex-1 min-w-0 overflow-x-auto">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            return (
              <div
                key={tab.id}
                onClick={() => switchTab(tab)}
                className={`group flex items-center gap-2 pl-3 pr-2 py-1.5 rounded-t-[10px] text-xs min-w-[110px] max-w-[220px] cursor-pointer transition-colors shrink-0 relative ${
                  isActive
                    ? 'bg-[#292B30] text-white font-medium'
                    : 'bg-transparent text-slate-400 hover:bg-[#222429] hover:text-slate-200'
                }`}
              >
                {renderTabIcon(tab)}
                <span className="truncate flex-1">{tab.title}</span>
                <button
                  type="button"
                  onClick={(e) => closeTab(e, tab.id)}
                  className={`p-0.5 rounded-full transition-colors shrink-0 ${
                    isActive
                      ? 'text-slate-400 hover:bg-white/10 hover:text-white'
                      : 'text-slate-500 opacity-0 group-hover:opacity-100 hover:bg-white/10 hover:text-white'
                  }`}
                  aria-label={`Close ${tab.title}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => addTab()}
            title="New Private Tab"
            className="p-1.5 mb-0.5 ml-0.5 rounded-full hover:bg-white/10 text-slate-400 hover:text-white shrink-0 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="hidden md:flex items-center gap-2 pr-1 pb-1.5 text-[11px] text-slate-500 whitespace-nowrap shrink-0 tabular-nums">
          <span>{tabs.length} {tabs.length === 1 ? 'tab' : 'tabs'}</span>
        </div>
      </div>

      {/* 2. CHROMIUM TOOLBAR & UNIFIED OMNIBOX */}
      <div className="flex items-center gap-1 px-2.5 py-1.5 bg-[#292B30] border-b border-[#363941] text-xs shrink-0">
        <button
          type="button"
          onClick={handleBack}
          disabled={activeEngineMode !== 'chromium' && activeTab.historyIndex <= 0}
          className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-white/10 disabled:opacity-30 text-slate-300 transition-colors shrink-0"
          title="Back"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={handleForward}
          disabled={
            activeEngineMode !== 'chromium' &&
            activeTab.historyIndex >= activeTab.history.length - 1
          }
          className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-white/10 disabled:opacity-30 text-slate-300 transition-colors shrink-0"
          title="Forward"
        >
          <ArrowRight className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={handleReload}
          className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-white/10 text-slate-300 transition-colors shrink-0"
          title="Reload"
        >
          <RotateCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-emerald-400' : ''}`} />
        </button>
        <button
          type="button"
          onClick={() => navigateTo('nova://start')}
          className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-white/10 text-slate-300 transition-colors shrink-0"
          title="New Private Tab Home"
        >
          <Home className="w-3.5 h-3.5" />
        </button>

        {/* CHROMIUM UNIFIED OMNIBOX */}
        <div className="flex-1 relative min-w-[160px] mx-1" ref={omniboxRef}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              navigateTo(inputUrl);
            }}
            className="flex items-center bg-[#18191D] border border-[#3C4048] focus-within:border-emerald-400/70 rounded-full pl-1 pr-1.5 py-0.5 gap-1.5 transition-colors"
          >
            {/* Site Information / Private Shield Button */}
            <button
              type="button"
              onClick={() => {
                setSidePanelTab('shield');
                setShowSidePanel((prev) => !(prev && sidePanelTab === 'shield'));
              }}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                activeSecurityBadge.tone === 'emerald'
                  ? 'bg-emerald-950/60 text-emerald-300 hover:bg-emerald-900/60'
                  : activeSecurityBadge.tone === 'cyan'
                    ? 'bg-cyan-950/60 text-cyan-300 hover:bg-cyan-900/60'
                    : 'bg-amber-950/60 text-amber-300 hover:bg-amber-900/60'
              }`}
              title="View site security & Private Shield"
            >
              {activeSecurityBadge.tone === 'emerald' ? (
                <Lock className="w-3 h-3 shrink-0" />
              ) : activeSecurityBadge.tone === 'cyan' ? (
                <Cpu className="w-3 h-3 shrink-0" />
              ) : (
                <ShieldAlert className="w-3 h-3 shrink-0" />
              )}
              <span className="hidden lg:inline">{activeSecurityBadge.label}</span>
            </button>

            <input
              type="text"
              value={inputUrl}
              onChange={(e) => {
                setInputUrl(e.target.value);
                fetchEngineSuggestions(e.target.value, 'omnibox');
              }}
              onFocus={(e) => {
                e.currentTarget.select();
                if (inputUrl.trim() && omniboxSuggestions.length > 0 && !inputUrl.startsWith('http')) {
                  setShowOmniboxSuggestions(true);
                }
              }}
              className="flex-1 min-w-0 bg-transparent px-1 py-1 text-[13px] text-slate-100 outline-none"
              placeholder={activeEngineConfig.placeholder}
            />

            {/* Compact Search Engine Picker Inside Omnibox */}
            <div className="relative shrink-0" ref={engineMenuRef}>
              <button
                type="button"
                onClick={() => setShowEngineMenu(!showEngineMenu)}
                className="flex items-center gap-1 px-2 py-1 rounded-full hover:bg-white/10 text-slate-300 transition-colors whitespace-nowrap shrink-0"
                title={`Search Engine: ${activeEngineConfig.name}`}
              >
                <SearchEngineMark engine={searchEngine} size={13} />
                <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
              </button>

              {showEngineMenu && (
                <div className="absolute top-full right-0 mt-2 w-56 bg-[#292B30] border border-[#3C4048] rounded-xl shadow-2xl p-1.5 z-50">
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Default Search Engine
                  </div>
                  {SEARCH_ENGINE_ORDER.map((id) => {
                    const cfg = SEARCH_ENGINES[id];
                    const isSelected = searchEngine === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => handleSelectSearchEngine(id)}
                        className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-left transition-colors ${
                          isSelected
                            ? 'bg-[#363942] text-white'
                            : 'text-slate-300 hover:bg-[#32353D] hover:text-white'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <SearchEngineMark engine={id} size={15} />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold leading-tight">{cfg.name}</div>
                            <div className="text-[10px] text-slate-400 truncate">{cfg.domain}</div>
                          </div>
                        </div>
                        {isSelected && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={toggleBookmark}
              className={`p-1.5 rounded-full hover:bg-white/10 transition-colors shrink-0 ${
                bookmarks.some((b) => b.url === activeTab.url)
                  ? 'text-amber-400'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Bookmark this tab"
            >
              <Star
                className={`w-3.5 h-3.5 ${bookmarks.some((b) => b.url === activeTab.url) ? 'fill-current' : ''}`}
              />
            </button>
          </form>

          {/* Omnibox Autocomplete Dropdown */}
          {showOmniboxSuggestions && omniboxSuggestions.length > 0 && (() => {
            const parsedOmni = parseSuggestionInput(inputUrl, searchEngine);
            const isYtPrefix = parsedOmni.engine === 'youtube';
            const suggestHeader = isYtPrefix ? 'YouTube' : SEARCH_ENGINES[parsedOmni.engine].name;
            const searchTerm = parsedOmni.query;
            return (
              <div className="absolute top-full left-0 right-0 mt-1.5 bg-[#292B30] border border-[#3C4048] rounded-2xl shadow-2xl p-2 z-50 text-xs">
                <div className="text-[11px] text-slate-400 font-medium px-2 mb-1 flex items-center justify-between">
                  <span>{suggestHeader} Suggestions</span>
                  <span className={`font-mono ${security.e2eeEnabled ? 'text-emerald-400' : 'text-blue-400'}`}>
                    {security.e2eeEnabled ? '512-Bit Encrypted' : 'Standard'}
                  </span>
                </div>
                {omniboxSuggestions.map((sug, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() =>
                      navigateTo(
                        isYtPrefix
                          ? `https://www.youtube.com/results?search_query=${encodeURIComponent(sug)}`
                          : SEARCH_ENGINES[parsedOmni.engine].searchUrl(sug)
                      )
                    }
                    className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-[#353841] text-slate-200 flex items-center justify-between transition-colors text-xs"
                  >
                    <div className="flex items-center gap-2.5 truncate">
                      <PlatformMark engine={parsedOmni.engine} size={13} />
                      <span className="truncate">{sug}</span>
                    </div>
                    <span className="text-[10px] text-slate-500 font-mono shrink-0">Enter</span>
                  </button>
                ))}
                {searchTerm && !inputUrl.trim().startsWith('http') && (
                  <div className="mt-1.5 pt-1.5 border-t border-[#363941] flex items-center justify-between px-2 text-[11px] text-slate-400 gap-2 flex-wrap">
                    <span className="truncate">Search with:</span>
                    <div className="flex items-center gap-1 shrink-0 flex-wrap">
                      {SEARCH_ENGINE_ORDER.map((id) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => handleSelectSearchEngine(id, searchTerm)}
                          className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#353841] hover:bg-[#414550] text-slate-200 whitespace-nowrap"
                        >
                          <SearchEngineMark engine={id} size={11} />
                          <span>{SEARCH_ENGINES[id].name}</span>
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          navigateTo(`https://www.youtube.com/results?search_query=${encodeURIComponent(searchTerm)}`)
                        }
                        className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#353841] hover:bg-[#414550] text-slate-200 whitespace-nowrap"
                      >
                        <Youtube className="w-3 h-3 text-red-500" />
                        <span>YouTube</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>

        {/* Engine Mode Switch (512-Bit E2EE | Chromium 155 | CF Cloud CORS Proxy | Direct Iframe) */}
        <div
          className="hidden sm:flex items-center p-0.5 rounded-full bg-[#18191D] border border-[#3C4048] shrink-0"
          role="group"
          aria-label="Browser rendering engine"
        >
          <button
            type="button"
            onClick={() => handleSwitchTabEngine('e2ee')}
            className={`px-2 py-1 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
              activeEngineMode === 'e2ee'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
            title="Fast 512-Bit E2EE Tunnel (full YouTube video/audio & Google Search)"
          >
            512-Bit
          </button>
          <button
            type="button"
            onClick={() => handleSwitchTabEngine('chromium')}
            disabled={!chromiumAvailable}
            className={`px-2 py-1 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors disabled:opacity-40 ${
              activeEngineMode === 'chromium'
                ? 'bg-cyan-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
            title="Live Ephemeral Chromium 155 Incognito Browser"
          >
            Chromium
          </button>
          <button
            type="button"
            onClick={() => handleSwitchTabEngine('cf-proxy')}
            className={`px-2 py-1 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
              activeEngineMode === 'cf-proxy'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
            title="Cloud Functions for Firebase CORS Proxy (strips X-Frame-Options & injects CORS headers)"
          >
            CF CORS
          </button>
          <button
            type="button"
            onClick={() => handleSwitchTabEngine('iframe')}
            className={`px-2 py-1 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
              activeEngineMode === 'iframe'
                ? 'bg-amber-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
            title="Direct raw Iframe embed access (no server proxy rewriting)"
          >
            Iframe
          </button>
        </div>

        {/* Chrome Side Panel Button */}
        <button
          type="button"
          onClick={() => setShowSidePanel(!showSidePanel)}
          className={`w-7 h-7 flex items-center justify-center rounded-full transition-colors shrink-0 ${
            showSidePanel ? 'bg-white/15 text-white' : 'hover:bg-white/10 text-slate-300'
          }`}
          title="Toggle Side Panel (Privacy Shield, Bookmarks, History)"
        >
          <PanelRight className="w-3.5 h-3.5" />
        </button>

        {/* DevTools Drawer Toggle */}
        <button
          type="button"
          onClick={() => setShowDevTools(!showDevTools)}
          className={`w-7 h-7 flex items-center justify-center rounded-full transition-colors shrink-0 ${
            showDevTools ? 'bg-white/15 text-emerald-400' : 'hover:bg-white/10 text-slate-300'
          }`}
          title="Chromium DevTools & Cryptographic Inspector"
        >
          <Terminal className="w-3.5 h-3.5" />
        </button>

        {security.stealthMode && (
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('app:panic-cover'))}
            className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-cyan-950/60 hover:bg-cyan-900/70 border border-cyan-800/60 text-cyan-200 transition-colors whitespace-nowrap shrink-0 text-[11px] font-medium"
            title="Instant Panic Cover (Shift+Esc or F9)"
          >
            <EyeOff className="w-3 h-3 shrink-0" />
            <span className="hidden sm:inline">Cover</span>
          </button>
        )}

        {/* Chrome 3-Dot Menu */}
        <div className="relative shrink-0" ref={chromeMenuRef}>
          <button
            type="button"
            onClick={() => setShowChromeMenu(!showChromeMenu)}
            className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-white/10 text-slate-300 transition-colors shrink-0"
            title="Customize and control Chromium"
            aria-label="Browser menu"
          >
            <MoreVertical className="w-3.5 h-3.5" />
          </button>

          {showChromeMenu && (
            <div className="absolute top-full right-0 mt-1.5 w-64 bg-[#292B30] border border-[#3C4048] rounded-xl shadow-2xl py-1.5 z-50 text-xs">
              <button
                type="button"
                onClick={() => {
                  addTab('nova://start', activeEngineMode);
                  setShowChromeMenu(false);
                }}
                className="w-full px-3 py-2 text-left hover:bg-[#353841] text-slate-200 flex items-center justify-between"
              >
                <span className="flex items-center gap-2.5">
                  <IncognitoMark size={14} />
                  <span>New Private Tab</span>
                </span>
                <span className="text-[10px] text-slate-500 font-mono">Ctrl+T</span>
              </button>

              {chromiumAvailable && (
                <button
                  type="button"
                  onClick={() => {
                    addTab(
                      activeTab.url.startsWith('nova://') ? 'https://en.wikipedia.org' : activeTab.url,
                      'chromium'
                    );
                    setShowChromeMenu(false);
                  }}
                  className="w-full px-3 py-2 text-left hover:bg-[#353841] text-slate-200 flex items-center gap-2.5"
                >
                  <Cpu className="w-3.5 h-3.5 text-cyan-400" />
                  <span>New Chromium 155 Tab</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  addTab(
                    activeTab.url.startsWith('nova://') ? 'https://en.wikipedia.org' : activeTab.url,
                    'cf-proxy'
                  );
                  setShowChromeMenu(false);
                }}
                className="w-full px-3 py-2 text-left hover:bg-[#353841] text-slate-200 flex items-center gap-2.5"
              >
                <CloudSun className="w-3.5 h-3.5 text-indigo-400" />
                <span>New CF CORS Proxy Tab</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  addTab(
                    activeTab.url.startsWith('nova://') ? 'https://example.com' : activeTab.url,
                    'iframe'
                  );
                  setShowChromeMenu(false);
                }}
                className="w-full px-3 py-2 text-left hover:bg-[#353841] text-slate-200 flex items-center gap-2.5"
              >
                <ExternalLink className="w-3.5 h-3.5 text-amber-400" />
                <span>New Direct Iframe Tab</span>
              </button>

              <div className="my-1 border-t border-[#363941]" />

              <button
                type="button"
                onClick={() => {
                  setSidePanelTab('bookmarks');
                  setShowSidePanel(true);
                  setShowChromeMenu(false);
                }}
                className="w-full px-3 py-2 text-left hover:bg-[#353841] text-slate-200 flex items-center gap-2.5"
              >
                <Bookmark className="w-3.5 h-3.5 text-amber-400" />
                <span>Bookmarks Manager</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowBookmarksBar(!showBookmarksBar);
                  setShowChromeMenu(false);
                }}
                className="w-full px-3 py-2 text-left hover:bg-[#353841] text-slate-200 flex items-center justify-between"
              >
                <span className="flex items-center gap-2.5">
                  <Star className="w-3.5 h-3.5 text-slate-400" />
                  <span>Show Bookmarks Bar</span>
                </span>
                {showBookmarksBar && <Check className="w-3.5 h-3.5 text-emerald-400" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  setSidePanelTab('history');
                  setShowSidePanel(true);
                  setShowChromeMenu(false);
                }}
                className="w-full px-3 py-2 text-left hover:bg-[#353841] text-slate-200 flex items-center gap-2.5"
              >
                <History className="w-3.5 h-3.5 text-blue-400" />
                <span>History</span>
              </button>

              {activeEngineMode === 'chromium' && !activeTab.url.startsWith('nova://') && (
                <button
                  type="button"
                  onClick={() => {
                    sendChromiumCommand(activeTab.id, 'screenshot');
                    setShowChromeMenu(false);
                  }}
                  className="w-full px-3 py-2 text-left hover:bg-[#353841] text-slate-200 flex items-center gap-2.5"
                >
                  <Camera className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Capture PNG Screenshot</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  saveWebPageToOS();
                  setShowChromeMenu(false);
                }}
                className="w-full px-3 py-2 text-left hover:bg-[#353841] text-slate-200 flex items-center gap-2.5"
              >
                <Download className="w-3.5 h-3.5 text-slate-400" />
                <span>Save Page HTML to OS</span>
              </button>

              <div className="my-1 border-t border-[#363941]" />

              <button
                type="button"
                onClick={() => {
                  setIsDarkModeFilter(!isDarkModeFilter);
                  setShowChromeMenu(false);
                }}
                className="w-full px-3 py-2 text-left hover:bg-[#353841] text-slate-200 flex items-center justify-between"
              >
                <span className="flex items-center gap-2.5">
                  {isDarkModeFilter ? (
                    <Moon className="w-3.5 h-3.5 text-amber-400" />
                  ) : (
                    <Sun className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <span>Invert Page Dark Filter</span>
                </span>
                {isDarkModeFilter && <Check className="w-3.5 h-3.5 text-emerald-400" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  const order: ViewportProfileMode[] = ['auto', 'desktop', 'mobile'];
                  const nextMode = order[(order.indexOf(security.viewportMode) + 1) % order.length];
                  updateSecuritySetting('viewportMode', nextMode);
                  setShowChromeMenu(false);
                }}
                className="w-full px-3 py-2 text-left hover:bg-[#353841] text-slate-200 flex items-center justify-between"
              >
                <span className="flex items-center gap-2.5">
                  {security.viewportMode === 'mobile' ? (
                    <Smartphone className="w-3.5 h-3.5 text-cyan-400" />
                  ) : (
                    <Monitor className="w-3.5 h-3.5 text-blue-400" />
                  )}
                  <span>Viewport Mode</span>
                </span>
                <span className="text-[10px] font-mono uppercase text-cyan-300">
                  {security.viewportMode}
                </span>
              </button>

              {!activeTab.url.startsWith('nova://') && (
                <button
                  type="button"
                  onClick={() => {
                    handleToggleProxyMode();
                    setShowChromeMenu(false);
                  }}
                  className="w-full px-3 py-2 text-left hover:bg-[#353841] text-slate-200 flex items-center justify-between"
                >
                  <span className="flex items-center gap-2.5">
                    <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                    <span>{useProxy ? 'Switch to Direct Iframe' : 'Use Private Tunnel'}</span>
                  </span>
                </button>
              )}

              <div className="my-1 border-t border-[#363941]" />

              <button
                type="button"
                onClick={() => {
                  handleLockPrivatePrivate();
                  setShowChromeMenu(false);
                }}
                className="w-full px-3 py-2 text-left hover:bg-[#353841] text-emerald-300 flex items-center gap-2.5"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Lock Private Private Shield</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  void handlePurgeSession();
                  setShowChromeMenu(false);
                }}
                className="w-full px-3 py-2 text-left hover:bg-red-950/60 text-red-300 flex items-center gap-2.5"
              >
                <Flame className="w-3.5 h-3.5" />
                <span>Purge Session &amp; RAM</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 3. CHROMIUM BOOKMARKS BAR */}
      {showBookmarksBar && (
        <div className="flex items-center gap-1.5 px-3 py-1 bg-[#292B30] border-b border-[#363941] text-[11px] text-slate-300 overflow-x-auto shrink-0">
          {bookmarks
            .filter((bm) => bm.url !== 'nova://support' || isAdmin)
            .map((bm) => {
              const info = inspectSearchUrl(bm.url);
              return (
                <button
                  key={bm.id}
                  type="button"
                  onClick={() => navigateTo(bm.url)}
                  className="px-2 py-1 rounded-full hover:bg-white/10 text-slate-300 hover:text-white flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors"
                >
                  {info.engine ? (
                    <PlatformMark engine={info.engine} size={12} />
                  ) : bm.url === 'nova://start' ? (
                    <IncognitoMark size={12} className="text-slate-300" />
                  ) : (
                    <Globe className="w-3 h-3 text-slate-400 shrink-0" />
                  )}
                  <span>{bm.title}</span>
                </button>
              );
            })}
        </div>
      )}

      {/* 4. MAIN WORKSPACE: VIEWPORT + DOCKED CHROME SIDE PANEL */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          {renderBrowserPage()}
          {renderExternalViewport()}
        </div>

        {/* DOCKED CHROME SIDE PANEL (Privacy Shield / Bookmarks / History) */}
        {showSidePanel && (
          <aside className="w-80 max-w-[90vw] bg-[#202126] border-l border-[#363941] flex flex-col shrink-0 min-h-0">
            <div className="flex items-center justify-between px-3 py-2 border-b border-[#363941] shrink-0">
              <div className="flex items-center gap-1 bg-[#16171B] p-0.5 rounded-lg">
                {(
                  [
                    { id: 'shield', label: 'Shield' },
                    { id: 'bookmarks', label: 'Bookmarks' },
                    { id: 'history', label: 'History' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSidePanelTab(item.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                      sidePanelTab === item.id
                        ? 'bg-[#292B30] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setShowSidePanel(false)}
                className="p-1 rounded-full hover:bg-white/10 text-slate-400 hover:text-white shrink-0"
                title="Close Side Panel"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {sidePanelTab === 'shield' && (
              <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span className="font-semibold text-white truncate">
                      {security.stealthMode ? 'Stealth & Privacy Shield' : 'Private Private Shield'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleLockPrivatePrivate}
                    className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors"
                  >
                    Lock All
                  </button>
                </div>

                {/* Key Action Row */}
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={handleRotateKeys}
                    disabled={isRotatingKeys}
                    className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#292B30] hover:bg-[#353841] disabled:opacity-50 text-slate-100 text-[11px] font-medium whitespace-nowrap transition-colors"
                  >
                    <RefreshCw className={`w-3 h-3 ${isRotatingKeys ? 'animate-spin' : ''}`} />
                    <span>Rotate Keys</span>
                  </button>
                  <button
                    type="button"
                    onClick={handlePurgeSession}
                    disabled={isRotatingKeys}
                    className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-950/70 border border-red-900/60 hover:bg-red-900/70 disabled:opacity-50 text-red-200 text-[11px] font-medium whitespace-nowrap transition-colors"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Purge RAM</span>
                  </button>
                </div>

                {/* 100-Char Alphanumeric Key */}
                <div className="p-2.5 rounded-lg bg-[#16171B] border border-[#32353D] space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-slate-400 font-semibold uppercase tracking-wider">
                    <span>100-Char Session Key</span>
                    <span className="font-mono tabular-nums">
                      {tunnelMetrics.connected ? tunnelMetrics.fingerprint.length : 0} chars
                    </span>
                  </div>
                  <div className="text-[11px] text-emerald-300 font-mono break-all select-all leading-relaxed tabular-nums">
                    {tunnelMetrics.fingerprint}
                  </div>
                </div>

                {/* Live Telemetry Summary */}
                <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[#32353D] tabular-nums">
                  <div>
                    <div className="text-[10px] text-slate-500">Ratchets · HMAC</div>
                    <div className="text-xs font-mono font-semibold text-white">
                      {tunnelMetrics.ratchetCount} · {tunnelMetrics.hmacVerifications}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Encrypted Volume</div>
                    <div className="text-xs font-mono font-semibold text-cyan-400">
                      {formatBytes(tunnelMetrics.bytesEncrypted)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Trackers Blocked</div>
                    <div className="text-xs font-mono font-semibold text-emerald-400">
                      {tunnelMetrics.trackersStripped + (activeTab.blockedChromiumTrackers || 0)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">HTTPS Upgrades</div>
                    <div className="text-xs font-mono font-semibold text-blue-400">
                      {tunnelMetrics.httpsUpgrades}
                    </div>
                  </div>
                </div>

                {/* MDM & ContentKeeper Shield Status */}
                <div className="p-2.5 rounded-lg bg-[#16171B] border border-emerald-900/50 text-[11px] space-y-1">
                  <div className="flex items-center justify-between text-emerald-300 font-semibold">
                    <span>MDM &amp; Zero-Embed CORS Armor</span>
                    <span className="font-mono text-[10px] text-emerald-400">ACTIVE</span>
                  </div>
                  <p className="text-[10.5px] text-slate-400 leading-relaxed">
                    Zero plaintext domains on fallback paths, no-referrer strict CSP, and StudentKeeper / ContentKeeper beacon stripping active.
                  </p>
                </div>

                {/* Firebase Cloud Functions CORS Proxy & Direct Iframe Config */}
                <div className="p-2.5 rounded-lg bg-[#16171B] border border-indigo-900/60 text-[11px] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-indigo-300">Firebase CORS Proxy &amp; Iframe</span>
                    <span className="font-mono text-[10px] text-indigo-400 uppercase">
                      {activeEngineMode}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSwitchTabEngine('cf-proxy')}
                      className={`px-2 py-1.5 rounded-md border text-[11px] font-medium transition-colors ${
                        activeEngineMode === 'cf-proxy'
                          ? 'bg-indigo-600/30 border-indigo-500 text-indigo-100'
                          : 'bg-[#202126] border-[#32353D] text-slate-300 hover:text-white'
                      }`}
                    >
                      CF CORS Proxy
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchTabEngine('iframe')}
                      className={`px-2 py-1.5 rounded-md border text-[11px] font-medium transition-colors ${
                        activeEngineMode === 'iframe'
                          ? 'bg-amber-600/30 border-amber-500 text-amber-100'
                          : 'bg-[#202126] border-[#32353D] text-slate-300 hover:text-white'
                      }`}
                    >
                      Direct Iframe
                    </button>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[10px] text-slate-400 font-medium">
                      Cloud Function URL (<span className="font-mono">corsProxy</span>)
                    </label>
                    <input
                      type="url"
                      value={cfProxyUrl}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCfProxyUrl(val);
                        try {
                          localStorage.setItem(CF_PROXY_URL_STORAGE_KEY, val);
                        } catch {
                          // ignore
                        }
                      }}
                      placeholder={DEFAULT_CF_PROXY_URL}
                      className="w-full px-2 py-1.5 rounded bg-[#202126] border border-[#32353D] focus:border-indigo-500 text-[10.5px] font-mono text-slate-200 outline-none"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const next = !cfProxyUseBuiltIn;
                        setCfProxyUseBuiltIn(next);
                        try {
                          localStorage.setItem(CF_PROXY_BUILTIN_STORAGE_KEY, String(next));
                        } catch {
                          // ignore
                        }
                        if (activeEngineMode === 'cf-proxy' && !activeTab.url.startsWith('nova://')) {
                          void loadTabDestination(
                            activeTab.id,
                            activeTab.url,
                            'none',
                            true,
                            undefined,
                            undefined,
                            'cf-proxy'
                          );
                        }
                      }}
                      className={`flex-1 flex items-center justify-between px-2 py-1.5 rounded border text-[10.5px] transition-colors ${
                        cfProxyUseBuiltIn
                          ? 'bg-emerald-950/35 border-emerald-800/60 text-emerald-200'
                          : 'bg-[#202126] border-[#32353D] text-slate-300'
                      }`}
                      title="Route CF CORS Proxy requests through built-in Express Cloud Functions handler (/api/cf-cors-proxy) or directly to your deployed cloudfunctions.net endpoint"
                    >
                      <span>Built-in CF Mirror</span>
                      <span className="font-mono">{cfProxyUseBuiltIn ? 'ON' : 'EXT'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const targetUrl = cfProxyUseBuiltIn
                          ? '/api/cf-cors-proxy?health=1&url=https://example.com'
                          : `${cfProxyUrl.trim() || DEFAULT_CF_PROXY_URL}?health=1`;
                        setCfProxyTestStatus('Testing...');
                        fetch(targetUrl)
                          .then((r) => setCfProxyTestStatus(r.ok ? 'Online' : `HTTP ${r.status}`))
                          .catch(() => setCfProxyTestStatus('Unreachable'));
                      }}
                      className="px-2 py-1.5 rounded bg-[#292B30] hover:bg-[#353841] border border-[#3C4048] text-slate-200 text-[10.5px] font-medium shrink-0"
                    >
                      Test
                    </button>
                  </div>
                  {cfProxyTestStatus && (
                    <div className="text-[10px] font-mono text-indigo-300">
                      Proxy status: {cfProxyTestStatus}
                    </div>
                  )}
                </div>

                {/* Protection Toggles */}
                <div className="space-y-1.5 pt-2 border-t border-[#32353D]">
                  {(
                    [
                      { key: 'e2eeEnabled', label: '512-Bit E2EE Tunnel', icon: KeyRound },
                      { key: 'packetPadding', label: 'Packet Padding', icon: ShieldCheck },
                      { key: 'strictHttps', label: 'Strict HTTPS Upgrade', icon: Lock },
                      { key: 'stripTrackers', label: 'WebRTC & Tracker Block', icon: Shield },
                      { key: 'zeroTraceHistory', label: 'Zero-Trace History', icon: EyeOff },
                    ] as const
                  ).map((item) => {
                    const enabled = security[item.key];
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => updateSecuritySetting(item.key, !enabled)}
                        className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg border text-left transition-colors ${
                          enabled
                            ? 'bg-emerald-950/35 border-emerald-800/60 text-emerald-200'
                            : 'bg-[#16171B] border-[#32353D] text-slate-400'
                        }`}
                      >
                        <span className="flex items-center gap-2 text-[11px] font-medium truncate">
                          <item.icon className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        <span className="text-[10px] font-mono shrink-0 ml-2">
                          {enabled ? 'ON' : 'OFF'}
                        </span>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => {
                      const order: ViewportProfileMode[] = ['auto', 'desktop', 'mobile'];
                      const nextMode = order[(order.indexOf(security.viewportMode) + 1) % order.length];
                      updateSecuritySetting('viewportMode', nextMode);
                    }}
                    className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg border bg-[#16171B] border-[#32353D] hover:border-[#494E5A] text-slate-200 text-left transition-colors"
                  >
                    <span className="flex items-center gap-2 text-[11px] font-medium">
                      {security.viewportMode === 'mobile' ? (
                        <Smartphone className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      ) : (
                        <Monitor className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      )}
                      <span>Viewport UA</span>
                    </span>
                    <span className="text-[10px] font-mono uppercase text-cyan-300">
                      {security.viewportMode}
                    </span>
                  </button>
                </div>

                {/* Stealth Controls when Stealth Browsing is active */}
                {security.stealthMode ? (
                  <div className="space-y-2 pt-2 border-t border-[#32353D]">
                    <div className="text-[11px] font-semibold text-slate-300">
                      Tab Disguise Cloak
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {TAB_DISGUISE_ORDER.map((id) => {
                        const preset = TAB_DISGUISES[id];
                        const isSelected = security.tabDisguise === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => updateSecuritySetting('tabDisguise', id)}
                            className={`flex items-center gap-1.5 px-2 py-1.5 rounded-md border text-[11px] font-medium truncate transition-colors ${
                              isSelected
                                ? 'bg-[#353841] border-cyan-500/70 text-white'
                                : 'bg-[#16171B] border-[#32353D] text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            <img src={preset.faviconUri} alt="" className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{preset.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => updateSecuritySetting('chaffNoise', !security.chaffNoise)}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg border text-left transition-colors ${
                        security.chaffNoise
                          ? 'bg-emerald-950/35 border-emerald-800/60 text-emerald-200'
                          : 'bg-[#16171B] border-[#32353D] text-slate-400'
                      }`}
                    >
                      <span className="text-[11px] font-medium">Cover Chaff Traffic</span>
                      <span className="text-[10px] font-mono">{security.chaffNoise ? 'ON' : 'OFF'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        updateSecuritySetting('zeroDirectConnections', !security.zeroDirectConnections)
                      }
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg border text-left transition-colors ${
                        security.zeroDirectConnections
                          ? 'bg-emerald-950/35 border-emerald-800/60 text-emerald-200'
                          : 'bg-[#16171B] border-[#32353D] text-slate-400'
                      }`}
                    >
                      <span className="text-[11px] font-medium">Zero Direct Origin</span>
                      <span className="text-[10px] font-mono">
                        {security.zeroDirectConnections ? 'ON' : 'OFF'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => updateSecuritySetting('wipeOnPanic', !security.wipeOnPanic)}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg border text-left transition-colors ${
                        security.wipeOnPanic
                          ? 'bg-red-950/40 border-red-800/60 text-red-200'
                          : 'bg-[#16171B] border-[#32353D] text-slate-400'
                      }`}
                    >
                      <span className="text-[11px] font-medium">Wipe on Panic (Shift+Esc)</span>
                      <span className="text-[10px] font-mono">{security.wipeOnPanic ? 'ON' : 'OFF'}</span>
                    </button>
                  </div>
                ) : (
                  <div className="p-2.5 rounded-lg bg-[#16171B] border border-[#32353D] text-[11px] text-slate-400 leading-relaxed">
                    Tab Cloak, Cover Chaff &amp; Panic Cover can also be managed in{' '}
                    <strong className="text-slate-200">Settings → Admin Settings</strong>.
                  </div>
                )}
              </div>
            )}

            {sidePanelTab === 'bookmarks' && (
              <div className="flex-1 overflow-y-auto p-3 space-y-1 text-xs">
                <div className="flex items-center justify-between pb-2 mb-1 border-b border-[#32353D]">
                  <span className="font-semibold text-white">Saved Bookmarks</span>
                  <button
                    type="button"
                    onClick={toggleBookmark}
                    className="text-[11px] text-amber-400 hover:underline"
                  >
                    {bookmarks.some((b) => b.url === activeTab.url) ? 'Remove Current' : '+ Bookmark Current'}
                  </button>
                </div>
                {bookmarks
                  .filter((bm) => bm.url !== 'nova://support' || isAdmin)
                  .map((bm) => (
                    <div
                      key={bm.id}
                      className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-[#292B30] group"
                    >
                      <button
                        type="button"
                        onClick={() => navigateTo(bm.url)}
                        className="flex-1 text-left truncate text-slate-200 hover:text-white"
                      >
                        <div className="font-medium truncate">{bm.title}</div>
                        <div className="text-[10px] text-slate-500 truncate">{bm.url}</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setBookmarks((prev) => prev.filter((x) => x.id !== bm.id))}
                        className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-white/10 text-slate-400 hover:text-red-400 shrink-0"
                        title="Delete bookmark"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
              </div>
            )}

            {sidePanelTab === 'history' && (
              <div className="flex-1 overflow-y-auto p-3 space-y-1 text-xs">
                <div className="flex items-center justify-between pb-2 mb-1 border-b border-[#32353D]">
                  <span className="font-semibold text-white">
                    {security.zeroTraceHistory ? 'Zero-Trace Active' : 'RAM Session History'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setBrowsingHistory([])}
                    className="text-[11px] text-red-400 hover:underline"
                  >
                    Clear
                  </button>
                </div>
                {browsingHistory.length === 0 ? (
                  <div className="text-[11px] text-slate-500 py-8 text-center leading-relaxed px-2">
                    {security.zeroTraceHistory
                      ? 'Zero-Trace Mode is ON. No browsing history is recorded.'
                      : 'No visits recorded in this RAM session yet.'}
                  </div>
                ) : (
                  browsingHistory.map((item, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => navigateTo(item.url)}
                      className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-[#292B30] flex items-center justify-between gap-2 transition-colors group"
                    >
                      <div className="min-w-0">
                        <div className="text-slate-200 group-hover:text-white font-medium truncate">
                          {item.title}
                        </div>
                        <div className="text-[10px] text-slate-500 truncate">{item.url}</div>
                      </div>
                      <span className="text-[10px] font-mono text-slate-500 shrink-0 tabular-nums">
                        {item.time}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* 5. CHROMIUM DEVTOOLS / CRYPTOGRAPHIC INSPECTOR DRAWER */}
      {showDevTools && (
        <div className="h-52 bg-[#16171B] border-t border-[#363941] flex flex-col shrink-0 font-mono text-xs">
          <div className="flex items-center justify-between px-3 py-1.5 bg-[#202126] border-b border-[#363941] text-[11px] gap-4">
            <div className="flex items-center gap-2 min-w-0">
              {(
                [
                  { id: 'crypto', label: '512-Bit Crypto' },
                  { id: 'console', label: `Console (${consoleLogs.length})` },
                  { id: 'network', label: `Network (${networkLogs.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDevToolsTab(tab.id)}
                  className={`px-2.5 py-1 rounded text-[11px] font-sans font-medium whitespace-nowrap transition-colors ${
                    devToolsTab === tab.id
                      ? 'bg-[#292B30] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
              <span className="hidden md:inline text-slate-500 truncate">
                · {activeEngineMode === 'chromium' ? chromiumVersion : `${tunnelMetrics.keyBits}-Bit Tunnel`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowDevTools(false)}
              className="text-slate-400 hover:text-white shrink-0"
              aria-label="Close DevTools"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 text-[11px] space-y-1 tabular-nums">
            {devToolsTab === 'crypto' && (
              <>
                <div className="text-emerald-300 break-all select-all">
                  [Session Key] {tunnelMetrics.fingerprint}
                </div>
                <div className="text-blue-400">
                  [{new Date().toLocaleTimeString()}] [Active Tab · {activeEngineMode}] {activeTab.url}
                </div>
                {tunnelLogs.map((log) => (
                  <div key={log.id} className="text-emerald-400">
                    [{log.timestamp}] [{log.event}] {log.detail}
                  </div>
                ))}
              </>
            )}

            {devToolsTab === 'console' &&
              (consoleLogs.length === 0 ? (
                <div className="text-slate-500">
                  Switch a tab to Chromium mode to inspect live Console messages.
                </div>
              ) : (
                consoleLogs.map((c) => (
                  <div
                    key={c.id}
                    className={
                      c.level === 'error'
                        ? 'text-red-400'
                        : c.level === 'warning'
                          ? 'text-amber-300'
                          : 'text-slate-300'
                    }
                  >
                    [{c.time}] [{c.level}] {c.text}
                  </div>
                ))
              ))}

            {devToolsTab === 'network' &&
              (networkLogs.length === 0 ? (
                <div className="text-slate-500">
                  Switch a tab to Chromium mode to inspect live HTTP &amp; blocked tracker requests.
                </div>
              ) : (
                networkLogs.map((n) => (
                  <div key={n.id} className="flex items-center gap-2 truncate">
                    <span
                      className={`w-14 shrink-0 ${
                        n.blocked
                          ? 'text-red-400'
                          : n.status >= 400
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                      }`}
                    >
                      {n.blocked ? 'BLOCKED' : n.status || 'PENDING'}
                    </span>
                    <span className="text-slate-500 w-16 shrink-0">{n.resourceType || n.method}</span>
                    <span className="text-slate-300 truncate">{n.url}</span>
                  </div>
                ))
              ))}
          </div>
        </div>
      )}
    </div>
  );
};
