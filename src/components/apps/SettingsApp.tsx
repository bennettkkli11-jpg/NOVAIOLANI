import React, { useState, useEffect } from 'react';
import {
  Settings,
  Image,
  Sun,
  Moon,
  Volume2,
  Shield,
  ShieldCheck,
  Info,
  Check,
  RotateCcw,
  Search,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  Trash2,
  Scale,
  Mail,
  Copy,
  UserCheck,
  Flame,
  Users,
  LogOut,
  Zap,
} from 'lucide-react';
import { ItHellHolePanel } from './ItHellHolePanel';
import {
  ADMIN_REENTRY_PASSCODE,
  BUREAUCRAT_PASSCODE,
  canAccessBureaucratSettings,
  canAccessItHellHole,
} from '../../services/itHellHole';
import { sound } from '../../services/sound';
import { SupportContactSection } from './SupportContactSection';
import { FullPrivacyPolicy } from './FullPrivacyPolicy';
import {
  cookieService,
  SearchEngineId,
  BrowserSecuritySettings,
  TAB_DISGUISES,
  TabDisguiseId,
  ViewportProfileMode,
  LEGAL_REDIRECT_EMAIL,
  CookiesConsentDecision,
  LocationConsentDecision,
} from '../../services/cookieService';
import { encryptedTunnel, TunnelMetrics } from '../../services/encryptedTunnel';
import {
  BureaucratUserRow,
  fetchBureaucratDirectory,
  issueUserAdminship,
  lockBureaucratSession,
  revokeUserAdminship,
  unlockBureaucratSession,
  setStoredBureaucratToken,
  getStoredBureaucratToken,
} from '../../services/userTelemetryClient';
import alpineWallpaperUrl from '../../assets/images/wallpaper_alpine_minimal_1794014669720.jpg';
import cosmicWallpaperUrl from '../../assets/images/wallpaper_cosmic_aurora_1794014669345.jpg';

export const WALLPAPERS = [
  {
    id: 'alpine',
    name: 'Alpine Twilight',
    url: alpineWallpaperUrl,
    type: 'image',
  },
  {
    id: 'cosmic',
    name: 'Cosmic Aurora',
    url: cosmicWallpaperUrl,
    type: 'image',
  },
  {
    id: 'midnight',
    name: 'Deep Slate Gradient',
    url: 'linear-gradient(135deg, #090d16 0%, #111827 50%, #1e1b4b 100%)',
    type: 'gradient',
  },
  {
    id: 'emerald',
    name: 'Emerald Horizon',
    url: 'linear-gradient(135deg, #022c22 0%, #064e3b 50%, #0f172a 100%)',
    type: 'gradient',
  },
];

const SEARCH_ENGINE_OPTIONS: { id: SearchEngineId; name: string; domain: string }[] = [
  { id: 'google', name: 'Google', domain: 'google.com' },
  { id: 'bing', name: 'Microsoft Bing', domain: 'bing.com' },
  { id: 'duckduckgo', name: 'DuckDuckGo', domain: 'duckduckgo.com' },
];

const TAB_DISGUISE_ORDER: TabDisguiseId[] = ['docs', 'canvas', 'desmos', 'drive', 'classroom', 'off'];
export const ADMIN_PASSCODE = 'iolani';
export { ADMIN_REENTRY_PASSCODE, BUREAUCRAT_PASSCODE };

interface SettingsAppProps {
  initialTab?: 'general' | 'legal' | 'admin';
  currentWallpaper: string;
  onSelectWallpaper: (wp: string) => void;
  theme: 'dark' | 'light';
  onToggleTheme: (t: 'dark' | 'light') => void;
  soundEnabled: boolean;
  onToggleSound: (enabled: boolean) => void;
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
  isGuest?: boolean;
  onOpenAccountSetup?: () => void;
}

const LEGAL_EMAIL_TOPICS = [
  { id: 'general', label: 'General Legal Inquiry', alias: 'legal@novaos' },
  { id: 'privacy', label: 'Privacy & Cookie Request', alias: 'privacy@novaos' },
  { id: 'dmca', label: 'DMCA / Copyright Takedown', alias: 'dmca@novaos' },
  { id: 'abuse', label: 'Terms & Abuse Report', alias: 'abuse@novaos' },
  { id: 'compliance', label: 'Compliance & Licensing', alias: 'compliance@novaos' },
] as const;

export const SettingsApp: React.FC<SettingsAppProps> = ({
  initialTab,
  currentWallpaper,
  onSelectWallpaper,
  theme,
  onToggleTheme,
  soundEnabled,
  onToggleSound,
  onNotify,
  isGuest = false,
  onOpenAccountSetup,
}) => {
  const [activeTab, setActiveTab] = useState<'general' | 'legal' | 'admin'>(
    initialTab && (!isGuest || initialTab !== 'admin') ? initialTab : 'general'
  );
  const [defaultEngine, setDefaultEngine] = useState<SearchEngineId>(() => cookieService.getSearchEngine());
  const [welcomeSeen, setWelcomeSeen] = useState<boolean>(() => cookieService.hasSeenWelcomeDoc());
  const [chosenUsername, setChosenUsername] = useState<string | null>(() => cookieService.getChosenUsername());
  const [cookiesConsent, setCookiesConsent] = useState<CookiesConsentDecision | null>(() =>
    cookieService.getCookiesConsent()
  );
  const [locationConsent, setLocationConsent] = useState<LocationConsentDecision | null>(() =>
    cookieService.getLocationConsent()
  );

  // Legal contact copy feedback state (mailto redirect to nova.unnamable201@dralias.com)
  const [copiedEmail, setCopiedEmail] = useState(false);

  // Admin gate (resets automatically whenever Settings window unmounts or Admin is locked)
  const [isAdminUnlocked, setIsAdminUnlocked] = useState(false);
  const [adminSection, setAdminSection] = useState<'stealth' | 'hellhole' | 'bureaucrat'>('stealth');
  const [passcodeInput, setPasscodeInput] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Bureaucrat sub-gate inside Admin Settings (password: Wikipedia)
  const [isBureaucratUnlocked, setIsBureaucratUnlocked] = useState(false);
  const [bureaucratToken, setBureaucratToken] = useState<string>('');
  const [isBureaucratUnlocking, setIsBureaucratUnlocking] = useState(false);
  const [bureaucratPasswordInput, setBureaucratPasswordInput] = useState('');
  const [showBureaucratPassword, setShowBureaucratPassword] = useState(false);
  const [bureaucratAuthError, setBureaucratAuthError] = useState<string | null>(null);
  const [bureaucratUsers, setBureaucratUsers] = useState<BureaucratUserRow[]>([]);
  const [bureaucratUsersLoading, setBureaucratUsersLoading] = useState(false);
  const [bureaucratUsersError, setBureaucratUsersError] = useState<string | null>(null);
  const [bureaucratSearch, setBureaucratSearch] = useState('');
  const [bureaucratTargetInput, setBureaucratTargetInput] = useState('');
  const [bureaucratBusyId, setBureaucratBusyId] = useState<string | null>(null);
  const [isSuperAdminActive, setIsSuperAdminActive] = useState<boolean>(() => {
    try {
      return localStorage.getItem('novaos_messages_admin') === 'true';
    } catch {
      return false;
    }
  });

  // Synced security & WebCrypto tunnel state
  const [security, setSecurity] = useState<BrowserSecuritySettings>(() =>
    cookieService.getBrowserSecuritySettings()
  );
  const [tunnelMetrics, setTunnelMetrics] = useState<TunnelMetrics>(() =>
    encryptedTunnel.getMetrics()
  );
  const [isRotatingKeys, setIsRotatingKeys] = useState(false);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  useEffect(() => {
    const syncEngine = (e: Event) => {
      const next = (e as CustomEvent<SearchEngineId>).detail;
      if (next) setDefaultEngine(next);
    };
    const syncSecurity = (e: Event) => {
      const next = (e as CustomEvent<BrowserSecuritySettings>).detail;
      if (next) setSecurity(next);
    };
    const syncUsername = () => {
      setChosenUsername(cookieService.getChosenUsername());
    };
    const syncCookiesConsent = () => {
      setCookiesConsent(cookieService.getCookiesConsent());
    };
    const syncLocationConsent = () => {
      setLocationConsent(cookieService.getLocationConsent());
    };
    const syncSuperAdmin = () => {
      try {
        setIsSuperAdminActive(localStorage.getItem('novaos_messages_admin') === 'true');
      } catch {
        setIsSuperAdminActive(false);
      }
    };
    const onAdminMode = (e: Event) => {
      const detail = (e as CustomEvent<{ enabled?: boolean }>).detail;
      setIsSuperAdminActive(detail && typeof detail.enabled === 'boolean' ? detail.enabled : true);
    };
    const onSwitchTab = (e: Event) => {
      const target = (e as CustomEvent<{ tab?: 'general' | 'legal' | 'admin' }>).detail?.tab;
      if (target) setActiveTab(target);
    };
    const unsubscribeTunnel = encryptedTunnel.subscribe(() => {
      setTunnelMetrics(encryptedTunnel.getMetrics());
    });

    window.addEventListener('novaos:search-engine-changed', syncEngine);
    window.addEventListener('app:cloak-updated', syncSecurity);
    window.addEventListener('novaos:username-changed', syncUsername);
    window.addEventListener('novaos:cookies-consent-changed', syncCookiesConsent);
    window.addEventListener('novaos:location-consent-changed', syncLocationConsent);
    window.addEventListener('novaos:admin-granted', syncSuperAdmin);
    window.addEventListener('app:admin-mode', onAdminMode);
    window.addEventListener('storage', syncSuperAdmin);
    window.addEventListener('novaos:settings-tab', onSwitchTab);
    return () => {
      unsubscribeTunnel();
      window.removeEventListener('novaos:search-engine-changed', syncEngine);
      window.removeEventListener('app:cloak-updated', syncSecurity);
      window.removeEventListener('novaos:username-changed', syncUsername);
      window.removeEventListener('novaos:cookies-consent-changed', syncCookiesConsent);
      window.removeEventListener('novaos:location-consent-changed', syncLocationConsent);
      window.removeEventListener('novaos:admin-granted', syncSuperAdmin);
      window.removeEventListener('app:admin-mode', onAdminMode);
      window.removeEventListener('storage', syncSuperAdmin);
      window.removeEventListener('novaos:settings-tab', onSwitchTab);
    };
  }, []);

  const activateSuperAdmin = (silent = false) => {
    try {
      localStorage.setItem('novaos_messages_admin', 'true');
    } catch {}
    setIsSuperAdminActive(true);
    window.dispatchEvent(new CustomEvent('novaos:admin-granted'));
    window.dispatchEvent(new CustomEvent('app:admin-mode', { detail: { enabled: true } }));
    if (!silent) {
      onNotify?.('Super Admin activated — Admin Dashboard unlocked on Desktop & Taskbar!', 'success');
    }
  };

  const deactivateSuperAdmin = () => {
    sound.playClick();
    try {
      localStorage.removeItem('novaos_messages_admin');
    } catch {}
    setIsSuperAdminActive(false);
    window.dispatchEvent(new CustomEvent('app:admin-mode', { detail: { enabled: false } }));
    onNotify?.('Super Admin Mode revoked for this session', 'info');
  };

  const handleUnlockAdmin = (e: React.FormEvent) => {
    e.preventDefault();
    if (passcodeInput.trim() === ADMIN_PASSCODE) {
      sound.playNotification();
      setIsAdminUnlocked(true);
      setPasscodeInput('');
      setAuthError(null);
      setSecurity(cookieService.getBrowserSecuritySettings());
      onNotify?.('Admin settings unlocked', 'success');
    } else {
      sound.playClick();
      setAuthError('Incorrect administrator passcode.');
    }
  };

  const loadBureaucratUsers = async (tokenOverride?: string) => {
    const activeToken = tokenOverride || bureaucratToken;
    if (!activeToken) return;
    setBureaucratUsersLoading(true);
    setBureaucratUsersError(null);
    const res = await fetchBureaucratDirectory(activeToken);
    if (res.ok === true) {
      setBureaucratUsers(res.users);
    } else {
      setBureaucratUsersError(res.error);
    }
    setBureaucratUsersLoading(false);
  };

  const handleLockAdmin = () => {
    sound.playClick();
    if (bureaucratToken) {
      void lockBureaucratSession(bureaucratToken);
    }
    setStoredBureaucratToken(null);
    setIsAdminUnlocked(false);
    setAdminSection('stealth');
    setPasscodeInput('');
    setShowPasscode(false);
    setAuthError(null);
    setIsBureaucratUnlocked(false);
    setBureaucratToken('');
    setBureaucratPasswordInput('');
    setShowBureaucratPassword(false);
    setBureaucratAuthError(null);
    setBureaucratUsers([]);
    onNotify?.('Admin settings locked', 'info');
  };

  const handleUnlockBureaucrat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBureaucratUnlocking) return;
    const candidate = bureaucratPasswordInput.trim();
    if (!candidate) {
      setBureaucratAuthError('Enter the bureaucrat password.');
      return;
    }
    setIsBureaucratUnlocking(true);
    setBureaucratAuthError(null);
    const result = await unlockBureaucratSession(candidate);
    if (result.ok === false) {
      sound.playClick();
      setBureaucratAuthError(result.error);
      setIsBureaucratUnlocking(false);
      return;
    }

    sound.playNotification();
    setStoredBureaucratToken(result.token);
    setBureaucratToken(result.token);
    setIsBureaucratUnlocked(true);
    setBureaucratPasswordInput('');
    setIsBureaucratUnlocking(false);

    // Automatically issue Adminship to this Bureaucrat session as well
    const myCid = cookieService.getOrCreateClientId();
    const myName = cookieService.getChosenUsername() || undefined;
    await issueUserAdminship(result.token, {
      targetClientId: myCid,
      targetUsername: myName,
      grantedBy: myName ? `Bureaucrat (${myName})` : 'Bureaucrat',
    });
    activateSuperAdmin(true);
    void loadBureaucratUsers(result.token);
    onNotify?.('Bureaucrat Settings unlocked — Super Admin Mode active!', 'success');
  };

  const handleLockBureaucrat = () => {
    sound.playClick();
    if (bureaucratToken) {
      void lockBureaucratSession(bureaucratToken);
    }
    setStoredBureaucratToken(null);
    setIsBureaucratUnlocked(false);
    setBureaucratToken('');
    setBureaucratPasswordInput('');
    setShowBureaucratPassword(false);
    setBureaucratAuthError(null);
    setBureaucratUsers([]);
    onNotify?.('Bureaucrat Settings locked', 'info');
  };

  const handleBureaucratGrant = async (target: {
    clientId?: string;
    username?: string;
    label: string;
  }) => {
    if (!bureaucratToken || bureaucratBusyId) return;
    const key = target.clientId || target.username || 'manual';
    setBureaucratBusyId(key);
    sound.playClick();
    const myName = cookieService.getChosenUsername() || 'Bureaucrat';
    const res = await issueUserAdminship(bureaucratToken, {
      targetClientId: target.clientId,
      targetUsername: target.username,
      grantedBy: `Bureaucrat (${myName})`,
    });
    setBureaucratBusyId(null);
    if (res.ok === true) {
      const myCid = cookieService.getOrCreateClientId();
      if (target.clientId === myCid) {
        activateSuperAdmin(true);
      }
      onNotify?.(`Issued adminship to ${target.label}`, 'success');
      void loadBureaucratUsers();
    } else {
      onNotify?.(res.error, 'info');
    }
  };

  const handleBureaucratRevoke = async (target: {
    clientId?: string;
    username?: string;
    label: string;
  }) => {
    if (!bureaucratToken || bureaucratBusyId) return;
    const key = target.clientId || target.username || 'manual';
    setBureaucratBusyId(key);
    sound.playClick();
    const myName = cookieService.getChosenUsername() || 'Bureaucrat';
    const res = await revokeUserAdminship(bureaucratToken, {
      targetClientId: target.clientId,
      targetUsername: target.username,
      revokedBy: `Bureaucrat (${myName})`,
    });
    setBureaucratBusyId(null);
    if (res.ok === true) {
      const myCid = cookieService.getOrCreateClientId();
      if (target.clientId === myCid) {
        deactivateSuperAdmin();
      }
      onNotify?.(`Revoked adminship for ${target.label}`, 'info');
      void loadBureaucratUsers();
    } else {
      onNotify?.(res.error, 'info');
    }
  };

  const handleToggleStealthMode = () => {
    sound.playNotification();
    const nextEnabled = !security.stealthMode;
    const updated = cookieService.setStealthMode(nextEnabled);
    setSecurity(updated);
    onNotify?.(
      nextEnabled
        ? 'Stealth Browsing enabled across browser and workspace'
        : 'Stealth Browsing turned off',
      nextEnabled ? 'success' : 'info'
    );
  };

  const updateSecurityField = <K extends keyof BrowserSecuritySettings>(
    key: K,
    value: BrowserSecuritySettings[K]
  ) => {
    sound.playClick();
    const next = { ...security, [key]: value };
    setSecurity(next);
    cookieService.setBrowserSecuritySettings(next);
    if (key === 'tabDisguise') {
      const preset = TAB_DISGUISES[value as TabDisguiseId];
      if (preset) {
        onNotify?.(
          next.stealthMode
            ? `Tab cloak set to ${preset.label}`
            : `Saved ${preset.label} preset (active when Stealth Browsing is ON)`,
          'info'
        );
      }
    }
  };

  const handleRotateKeys = async () => {
    if (isRotatingKeys) return;
    sound.playClick();
    setIsRotatingKeys(true);
    try {
      const updated = await encryptedTunnel.rotateKeys();
      setTunnelMetrics(updated);
      onNotify?.(`Rotated 512-Bit ECDH P-521 session keys (${updated.fingerprint.length}-char key)`, 'success');
    } catch {
      onNotify?.('Unable to rotate session keys', 'info');
    } finally {
      setIsRotatingKeys(false);
    }
  };

  const handlePurgeSession = async () => {
    if (isRotatingKeys) return;
    sound.playNotification();
    setIsRotatingKeys(true);
    try {
      await encryptedTunnel.purgeAndResetSession();
      window.dispatchEvent(new CustomEvent('app:panic-wipe'));
      setTunnelMetrics(encryptedTunnel.getMetrics());
      onNotify?.('Purged ephemeral keys, frame blobs, and open tabs', 'success');
    } finally {
      setIsRotatingKeys(false);
    }
  };

  return (
    <div className="flex flex-col h-full w-full bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-6 overflow-y-auto select-none space-y-6 transition-colors">
      {/* Top Header & Section Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-300 shrink-0">
            <Settings className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">System Settings</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              Personalize wallpaper, appearance, search defaults, legal policies, and admin controls
            </p>
          </div>
        </div>

        <div
          className="inline-flex items-center p-1 rounded-lg bg-slate-200/70 dark:bg-slate-900 border border-slate-300/80 dark:border-slate-800 shrink-0"
          role="tablist"
          aria-label="Settings sections"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'general'}
            onClick={() => {
              sound.playClick();
              setActiveTab('general');
            }}
            className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'general'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
            }`}
          >
            General
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'legal'}
            onClick={() => {
              sound.playClick();
              setActiveTab('legal');
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'legal'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
            }`}
          >
            <Scale className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400 shrink-0" />
            <span>Legal</span>
          </button>
          {!isGuest && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'admin'}
              onClick={() => {
                sound.playClick();
                setActiveTab('admin');
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                activeTab === 'admin'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
              }`}
            >
              {isAdminUnlocked ? (
                <Unlock className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400 shrink-0" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
              )}
              <span>Admin Settings</span>
            </button>
          )}
        </div>
      </div>

      {activeTab === 'general' ? (
        <>
          {/* Desktop Wallpaper Section */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-300 flex items-center gap-1.5 uppercase tracking-wider">
              <Image className="w-4 h-4 text-blue-400" /> Desktop Wallpaper
            </h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {WALLPAPERS.map((wp) => {
                const isSelected = currentWallpaper === wp.url;
                return (
                  <div
                    key={wp.id}
                    onClick={() => {
                      sound.playClick();
                      onSelectWallpaper(wp.url);
                      onNotify?.(`Wallpaper set to ${wp.name}`, 'info');
                    }}
                    className={`relative aspect-[16/10] rounded-xl overflow-hidden cursor-pointer border-2 transition-all hover:scale-[1.02] ${
                      isSelected ? 'border-blue-500 ring-2 ring-blue-500/50' : 'border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {wp.type === 'image' ? (
                      <img src={wp.url} alt={wp.name} className="w-full h-full object-cover" />
                    ) : (
                      <div style={{ background: wp.url }} className="w-full h-full" />
                    )}
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-2 text-xs font-medium text-white flex items-center justify-between">
                      <span className="truncate text-[11px]">{wp.name}</span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-blue-400" />}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Appearance & Theme Section */}
          <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-900">
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5 uppercase tracking-wider">
              <Sun className="w-4 h-4 text-amber-500 dark:text-amber-400" /> Appearance
            </h3>
            <div className="grid grid-cols-2 gap-3 max-w-md">
              <button
                onClick={() => {
                  sound.playClick();
                  onToggleTheme('dark');
                }}
                className={`p-4 rounded-xl border flex items-center gap-3 transition-colors ${
                  theme === 'dark'
                    ? 'bg-slate-900 border-blue-500 text-white'
                    : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                <Moon className="w-5 h-5 text-blue-500 dark:text-blue-400 shrink-0" />
                <div className="text-left">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">Dark Mode</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">Deep slate high contrast</div>
                </div>
              </button>

              <button
                onClick={() => {
                  sound.playClick();
                  onToggleTheme('light');
                }}
                className={`p-4 rounded-xl border flex items-center gap-3 transition-colors ${
                  theme === 'light'
                    ? 'bg-white dark:bg-slate-900 border-blue-500 shadow-sm'
                    : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                <Sun className="w-5 h-5 text-amber-500 dark:text-amber-400 shrink-0" />
                <div className="text-left">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">Light Mode</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">Soft editorial balance</div>
                </div>
              </button>
            </div>
          </div>

          {/* Browser Search Engine Section (Online only) */}
          {!isGuest && (
            <div className="space-y-3 pt-4 border-t border-slate-900">
              <h3 className="text-xs font-semibold text-slate-300 flex items-center gap-1.5 uppercase tracking-wider">
                <Search className="w-4 h-4 text-blue-400" /> Default Web Search Engine
              </h3>
              <div className="grid grid-cols-3 gap-3 max-w-lg">
                {SEARCH_ENGINE_OPTIONS.map((eng) => {
                  const isSelected = defaultEngine === eng.id;
                  return (
                    <button
                      key={eng.id}
                      onClick={() => {
                        sound.playClick();
                        setDefaultEngine(eng.id);
                        cookieService.setSearchEngine(eng.id);
                        onNotify?.(`Default search engine set to ${eng.name}`, 'success');
                      }}
                      className={`p-3 rounded-xl border text-left transition-colors flex items-center justify-between ${
                        isSelected
                          ? 'bg-slate-900 border-blue-500 text-white'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">{eng.name}</div>
                        <div className="text-[10px] text-slate-400 truncate">{eng.domain}</div>
                      </div>
                      {isSelected && <Check className="w-3.5 h-3.5 text-blue-400 shrink-0 ml-1" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Audio Feedback */}
          <div className="space-y-3 pt-4 border-t border-slate-900">
            <h3 className="text-xs font-semibold text-slate-300 flex items-center gap-1.5 uppercase tracking-wider">
              <Volume2 className="w-4 h-4 text-emerald-400" /> Audio Effects
            </h3>
            <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 flex items-center justify-between max-w-md">
              <div>
                <div className="text-xs font-bold text-white">System Sound Effects</div>
                <div className="text-[10px] text-slate-400">Subtle Web Audio chimes on open & minimize</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={soundEnabled}
                onClick={() => {
                  sound.playClick();
                  onToggleSound(!soundEnabled);
                }}
                className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
                  soundEnabled ? 'bg-blue-600' : 'bg-slate-800'
                }`}
              >
                <div
                  className={`w-5 h-5 rounded-full bg-white transition-transform ${
                    soundEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Account & One-Time Username Cookie / Guest Local Mode */}
          <div className="space-y-3 pt-4 border-t border-slate-900">
            <h3 className="text-xs font-semibold text-slate-300 flex items-center gap-1.5 uppercase tracking-wider">
              <UserCheck className="w-4 h-4 text-sky-400" /> Account Identity
            </h3>
            {isGuest ? (
              <div className="p-4 rounded-xl bg-slate-900/60 border border-amber-500/35 flex flex-wrap items-center justify-between gap-4 max-w-lg">
                <div className="min-w-0 space-y-0.5">
                  <div className="text-xs font-bold text-amber-300">
                    Guest Mode · Local Apps, Nova Share &amp; Suggestions
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Nova Surf, Messages, WeatherCast, and Admin Dashboard require a registered username; Nova Share and Global Suggestions remain open to all users.
                  </div>
                </div>
                {onOpenAccountSetup && (
                  <button
                    type="button"
                    onClick={() => {
                      sound.playClick();
                      onOpenAccountSetup();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white whitespace-nowrap shrink-0"
                  >
                    Register Username
                  </button>
                )}
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 flex flex-wrap items-center justify-between gap-4 max-w-lg">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white flex items-center gap-2">
                    <span>{chosenUsername || 'Not Selected'}</span>
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[9px] font-semibold">
                      ONE-TIME COOKIE LOCKED
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    Permanent username stored in browser cookie (<span className="font-mono">novaos_username_v1</span>).
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      sound.playClick();
                      cookieService.logout();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-950/80 hover:bg-rose-600 border border-rose-700/80 text-xs font-semibold text-rose-200 hover:text-white inline-flex items-center gap-1.5 transition-colors"
                    title="Log out of this session and clear saved username"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Log Out</span>
                  </button>
                  <Lock className="w-4 h-4 text-slate-500 shrink-0" />
                </div>
              </div>
            )}
          </div>

          {/* Startup & One-Time Permission Preferences */}
          <div className="space-y-3 pt-4 border-t border-slate-900">
            <h3 className="text-xs font-semibold text-slate-300 flex items-center gap-1.5 uppercase tracking-wider">
              <Shield className="w-4 h-4 text-cyan-400" /> Startup, Cookie &amp; Location Status
            </h3>
            <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 flex items-center justify-between gap-4 max-w-md">
              <div className="min-w-0">
                <div className="text-xs font-bold text-white">Welcome Document on Startup</div>
                <div className="text-[10px] text-slate-400">
                  {welcomeSeen
                    ? 'Cookie stored: Welcome document is hidden on boot.'
                    : 'First-time mode: Welcome document opens on boot.'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  sound.playClick();
                  if (welcomeSeen) {
                    cookieService.resetWelcomeDocSeen();
                    setWelcomeSeen(false);
                    onNotify?.('Reset welcome cookie. Welcome doc will open on next reload.', 'info');
                  } else {
                    cookieService.markWelcomeDocSeen();
                    setWelcomeSeen(true);
                    onNotify?.('Stored welcome cookie. Welcome doc will be hidden on next reload.', 'success');
                  }
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 whitespace-nowrap shrink-0 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>{welcomeSeen ? 'Re-enable' : 'Mark Seen'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-md">
              <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1">
                <div className="text-[11px] font-semibold text-white">Cookies Notice (Once)</div>
                <div className="text-[10px] font-mono text-slate-400">
                  {cookiesConsent === 'allowed'
                    ? 'Allowed · Will not prompt again'
                    : cookiesConsent === 'declined'
                    ? 'Essential Only · Will not prompt again'
                    : 'Pending first response'}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1">
                <div className="text-[11px] font-semibold text-white">Location Prompt (Once)</div>
                <div className="text-[10px] font-mono text-slate-400">
                  {locationConsent === 'allowed'
                    ? 'Allowed · Will not prompt again'
                    : locationConsent === 'denied'
                    ? 'Declined · Will not prompt again'
                    : 'Pending first response'}
                </div>
              </div>
            </div>
          </div>

          {/* About OS & Legal Link */}
          <div className="space-y-2 pt-4 border-t border-slate-900">
            <h3 className="text-xs font-semibold text-slate-300 flex items-center gap-1.5 uppercase tracking-wider">
              <Info className="w-4 h-4 text-slate-400" /> About NovaOS
            </h3>
            <div className="p-4 rounded-xl bg-slate-900/40 border border-slate-800/80 text-xs text-slate-400 space-y-2 leading-relaxed">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong className="text-white">NovaOS Web Workstation</strong> · Version 2.4.0 (Build 2026.11)
                </span>
                <span className="px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/35 text-rose-300 text-[10px] font-bold tracking-wide">
                  ALL RIGHTS RESERVED
                </span>
              </div>
              <div>
                © 2026 NovaOS · All Rights Reserved. Unauthorized copying, cloning, redistribution, scraping, or unpermitted use is strictly prohibited and subject to legal penalties.
              </div>
              <div className="text-[11px] text-slate-500">
                Includes Word Processor, Slides, Sheets, Browser, CodeCraft IDE, Nova Music, Nova Share, Tetris, BitLife, and NovaStore.
              </div>
              <div className="pt-1 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    sound.playClick();
                    setActiveTab('legal');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-sky-300 transition-colors"
                >
                  <Scale className="w-3.5 h-3.5" />
                  <span>Open Legal, Terms &amp; Privacy</span>
                </button>
                <a
                  href={`mailto:${LEGAL_REDIRECT_EMAIL}?subject=${encodeURIComponent('[NovaOS Legal] Inquiry')}`}
                  className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 hover:text-sky-300 underline underline-offset-2"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Legal Email: {LEGAL_REDIRECT_EMAIL}</span>
                </a>
              </div>
            </div>
          </div>
        </>
      ) : activeTab === 'legal' ? (
        /* Complete Legal Center (All Legal Policies & Email Redirect to nova.unnamable201@dralias.com) */
        <div className="space-y-5 max-w-3xl">
          {/* Primary Legal Email Redirect Banner */}
          <div className="p-5 rounded-xl bg-gradient-to-br from-sky-950/60 via-slate-900 to-slate-900 border border-sky-500/35 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
                  <Mail className="w-5 h-5" />
                </div>
                <div className="space-y-1 min-w-0">
                  <h3 className="text-sm font-bold text-white">Legal Contact &amp; Email Redirection</h3>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    All legal inquiries, privacy &amp; cookie requests, DMCA/copyright takedowns, abuse reports, and terms notices for NovaOS are redirected directly to{' '}
                    <a
                      href={`mailto:${LEGAL_REDIRECT_EMAIL}?subject=${encodeURIComponent('[NovaOS Legal] Inquiry')}`}
                      className="font-mono font-bold text-sky-300 hover:text-sky-200 underline underline-offset-2"
                    >
                      {LEGAL_REDIRECT_EMAIL}
                    </a>
                    .
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(LEGAL_REDIRECT_EMAIL);
                    setCopiedEmail(true);
                    setTimeout(() => setCopiedEmail(false), 1800);
                    onNotify?.(`Copied ${LEGAL_REDIRECT_EMAIL}`, 'success');
                  } catch {
                    onNotify?.(LEGAL_REDIRECT_EMAIL, 'info');
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-100 shrink-0 transition-colors"
              >
                {copiedEmail ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedEmail ? 'Copied Email' : `Copy ${LEGAL_REDIRECT_EMAIL}`}</span>
              </button>
            </div>

            {/* Routed Legal Aliases -> all mailto:nova.unnamable201@dralias.com */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
              {LEGAL_EMAIL_TOPICS.map((item) => (
                <a
                  key={item.id}
                  href={`mailto:${LEGAL_REDIRECT_EMAIL}?subject=${encodeURIComponent(`[NovaOS Legal - ${item.label}]`)}`}
                  className="p-2.5 rounded-lg bg-slate-950/80 hover:bg-slate-950 border border-slate-800 hover:border-sky-500/60 transition-colors flex flex-col gap-0.5 group"
                >
                  <span className="text-[11px] font-semibold text-white group-hover:text-sky-300">
                    {item.label}
                  </span>
                  <span className="text-[10px] font-mono text-slate-400 truncate">
                    {item.alias} → {LEGAL_REDIRECT_EMAIL}
                  </span>
                </a>
              ))}
            </div>
          </div>

          {/* Embedded Contact & Support Form (Users submit & track requests here) */}
          <SupportContactSection onNotify={onNotify} isGuest={isGuest} />

          {/* 1. Terms of Service & Acceptable Use */}
          <div className="p-4 rounded-xl bg-slate-900/50 border border-slate-800 space-y-2 text-xs text-slate-300 leading-relaxed">
            <h4 className="text-xs font-bold text-white uppercase tracking-wider">
              1. Terms of Service &amp; Acceptable Use
            </h4>
            <p>
              By accessing or using NovaOS, you agree to comply with these Terms of Service and all applicable local, national, and international laws. NovaOS is provided &ldquo;as is&rdquo; without warranties of uninterrupted availability or fitness for a particular purpose.
            </p>
            <ul className="list-disc pl-5 space-y-1 text-[11px] text-slate-400">
              <li>
                <strong className="text-slate-200">One-Time Username Policy:</strong> Each user selects a permanent username once on initial setup, stored in a persistent cookie (<span className="font-mono">novaos_username_v1</span>) and locked against re-selection or impersonation.
              </li>
              <li>
                <strong className="text-slate-200">Acceptable Conduct:</strong> Users may not upload malware, distribute illegal material, harass other participants, or attempt to bypass authentication or transport controls in Nova Messages, Nova Share, or Nova Surf.
              </li>
              <li>
                <strong className="text-slate-200">Moderation &amp; Removal:</strong> System administrators reserve the right to purge messages or shared files that violate policy or applicable law without prior notice.
              </li>
            </ul>
          </div>

          {/* 2. Full Privacy Policy */}
          <FullPrivacyPolicy />

          {/* 3. Copyright, Proprietary Ownership & DMCA Notice */}
          <div className="p-4 rounded-xl bg-slate-900/50 border border-slate-800 space-y-2 text-xs text-slate-300 leading-relaxed">
            <h4 className="text-xs font-bold text-white uppercase tracking-wider">
              3. Copyright, Proprietary Ownership &amp; DMCA Notice
            </h4>
            <p className="text-[11px] text-slate-300">
              <strong className="text-white">© 2026 NovaOS. ALL RIGHTS RESERVED.</strong> All website source code, interface designs, visual assets, branding, documentation, and system architecture of NovaOS are the exclusive proprietary intellectual property of NovaOS and its operators. No license or grant of rights is conveyed by accessing or using this website.
            </p>
            <p className="text-[11px] text-slate-400">
              If you believe any file in Nova Share Vault (identify by filename or Share Code <span className="font-mono">NV-XXXX</span>) infringes copyright, send a formal takedown notice directly to{' '}
              <a
                href={`mailto:${LEGAL_REDIRECT_EMAIL}?subject=${encodeURIComponent('[NovaOS DMCA Takedown Notice]')}`}
                className="text-sky-300 underline font-mono"
              >
                {LEGAL_REDIRECT_EMAIL}
              </a>{' '}
              including the Share Code, description of the work, and your contact information.
            </p>
          </div>

          {/* 4. All Rights Reserved — Penalties for Unauthorized Copy or Use */}
          <div className="p-4 rounded-xl bg-rose-950/20 border border-rose-500/35 space-y-2 text-[11px] text-slate-300 leading-relaxed">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-rose-200 uppercase tracking-wider">
                4. All Rights Reserved — Strict Penalties for Unauthorized Copy or Use
              </h4>
              <span className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[10px] font-bold">
                © 2026 ALL RIGHTS RESERVED
              </span>
            </div>
            <p>
              NovaOS is a proprietary, <strong className="text-white">ALL RIGHTS RESERVED</strong> platform. Copying, cloning, duplicating, scraping, mirroring, decompiling, reverse-engineering, redistributing, modifying, selling, or otherwise using any portion of NovaOS (in whole or in part) without prior express written authorization from NovaOS is <strong className="text-rose-200">strictly prohibited</strong>.
            </p>
            <ul className="list-disc pl-5 space-y-1 text-slate-400">
              <li>
                <strong className="text-slate-200">Civil &amp; Statutory Damages:</strong> Violators are liable for maximum statutory copyright and trademark damages, disgorgement of profits, actual damages, and full attorney fees and court costs.
              </li>
              <li>
                <strong className="text-slate-200">Injunctive Relief &amp; Account Termination:</strong> Unauthorized copying or abusive extraction triggers immediate permanent access termination, asset takedown notices to hosting providers, and emergency injunctive enforcement.
              </li>
              <li>
                <strong className="text-slate-200">Criminal &amp; Regulatory Referral:</strong> Willful infringement for commercial gain or unauthorized system circumvention may be referred for criminal prosecution under applicable intellectual property and computer fraud statutes.
              </li>
            </ul>
            <p className="text-slate-400">
              To the maximum extent permitted by law, NovaOS operators shall not be liable for indirect or consequential damages arising from local storage loss or user-shared files. All legal and licensing inquiries must be directed to{' '}
              <a
                href={`mailto:${LEGAL_REDIRECT_EMAIL}?subject=${encodeURIComponent('[NovaOS Legal / Licensing Notice]')}`}
                className="text-sky-300 underline font-mono"
              >
                {LEGAL_REDIRECT_EMAIL}
              </a>
              .
            </p>
          </div>

          {/* 5. IP Addresses & Network Privacy Clause */}
          <div className="p-4 rounded-xl bg-slate-900/50 border border-amber-500/30 space-y-2 text-[11px] text-slate-300 leading-relaxed">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-amber-200 uppercase tracking-wider">
                5. IP Addresses &amp; Network Privacy Clause
              </h4>
              <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[10px] font-bold">
                SECURITY &amp; TRANSPORT NOTICE
              </span>
            </div>
            <p className="text-slate-300">
              To keep NovaOS secure, enforce abuse blocks, and route web requests reliably, NovaOS temporarily or operationally processes network IP addresses (<span className="font-mono text-slate-200">X-Forwarded-For</span>, <span className="font-mono text-slate-200">X-Real-IP</span>, <span className="font-mono text-slate-200">CF-Connecting-IP</span>, and transport socket addresses) solely under the following safeguards:
            </p>
            <ul className="list-disc pl-5 space-y-1 text-slate-400">
              <li>
                <strong className="text-slate-200">Moderation, Rate-Limiting &amp; Security:</strong> Client IPs may be checked and logged to prevent spam, automated abuse, unauthorized scraping, and circumvention of moderator suspensions across Messages, Suggestions, Support Tickets, and Nova Share.
              </li>
              <li>
                <strong className="text-slate-200">Day-Sorted Admin Web Traffic Audits:</strong> Proxy and navigation requests in Nova Surf are logged by calendar day for verified Administrator security review and are never exposed to standard users or attached to anonymous Nova Share files.
              </li>
              <li>
                <strong className="text-slate-200">Proxy vs. Direct Browsing:</strong> Server-backed browser transports (<span className="text-slate-200">512-Bit E2EE</span>, <span className="text-slate-200">CF CORS Proxy</span>, and <span className="text-slate-200">Chromium</span>) terminate connections on our relay so destination sites do not directly receive your IP; choosing <span className="text-slate-200">Direct Iframe</span> connects your browser straight to the destination host.
              </li>
              <li>
                <strong className="text-slate-200">No Sale &amp; Erasure Requests:</strong> IP addresses are never sold or shared for advertising. Requests regarding IP log deletion or unblock appeals can be submitted via the Support Form above or by emailing{' '}
                <a
                  href={`mailto:${LEGAL_REDIRECT_EMAIL}?subject=${encodeURIComponent('[NovaOS IP Privacy Inquiry]')}`}
                  className="text-sky-300 underline font-mono"
                >
                  {LEGAL_REDIRECT_EMAIL}
                </a>
                .
              </li>
            </ul>
          </div>
        </div>
      ) : !isAdminUnlocked ? (
        /* Admin Passcode Authentication Gate */
        <div className="flex-1 flex items-center justify-center py-6">
          <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-5">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center text-slate-300 shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <h3 className="text-sm font-bold text-white">Administrator Access Required</h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Enter the administrator passcode to manage Stealth Browsing, tab cloaking, and transport isolation policies.
                </p>
              </div>
            </div>

            <form onSubmit={handleUnlockAdmin} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="admin-passcode-input"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
                >
                  Admin Passcode
                </label>
                <div className="relative">
                  <input
                    id="admin-passcode-input"
                    type={showPasscode ? 'text' : 'password'}
                    value={passcodeInput}
                    onChange={(e) => {
                      setPasscodeInput(e.target.value);
                      if (authError) setAuthError(null);
                    }}
                    placeholder="Enter passcode"
                    autoComplete="off"
                    spellCheck={false}
                    autoFocus
                    className={`w-full pl-3.5 pr-10 py-2.5 bg-slate-950 border rounded-lg text-sm text-white outline-none transition-colors font-mono ${
                      authError
                        ? 'border-red-500/80 focus:border-red-500'
                        : 'border-slate-800 focus:border-blue-500'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode(!showPasscode)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 transition-colors"
                    aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                  >
                    {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {authError && (
                  <p className="text-xs text-red-400 font-medium" role="alert">
                    {authError}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                >
                  Unlock Admin Settings
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : (
        /* Unlocked Admin Stealth & IT Hell Hole Controls (Strictly inside Admin Settings) */
        <div className="space-y-5 max-w-3xl">
          {/* Admin Session Header & Sub-Section Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-900">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2 text-xs">
                <Unlock className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="font-semibold text-white">Administrator Console</span>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span className="text-emerald-400 font-medium">Unlocked</span>
              </div>

              {canAccessItHellHole({ isGuest, activeTab, isAdminUnlocked }) && (
                <div
                  className="inline-flex flex-wrap items-center p-0.5 rounded-lg bg-slate-900 border border-slate-800 gap-0.5"
                  role="tablist"
                  aria-label="Admin console sections"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={adminSection === 'stealth'}
                    onClick={() => {
                      sound.playClick();
                      setAdminSection('stealth');
                    }}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                      adminSection === 'stealth'
                        ? 'bg-slate-800 text-white border border-slate-700'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>Stealth &amp; Tunnel</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={adminSection === 'hellhole'}
                    onClick={() => {
                      sound.playClick();
                      setAdminSection('hellhole');
                    }}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                      adminSection === 'hellhole'
                        ? 'bg-rose-950/80 text-rose-200 border border-rose-800/70'
                        : 'text-slate-400 hover:text-rose-200 border border-transparent'
                    }`}
                  >
                    <Flame className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    <span>The Hell Hole (IT Only)</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={adminSection === 'bureaucrat'}
                    onClick={() => {
                      sound.playClick();
                      setAdminSection('bureaucrat');
                    }}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                      adminSection === 'bureaucrat'
                        ? 'bg-amber-950/80 text-amber-200 border border-amber-700/70'
                        : 'text-slate-400 hover:text-amber-200 border border-transparent'
                    }`}
                  >
                    {isBureaucratUnlocked ? (
                      <Unlock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    ) : (
                      <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    )}
                    <span>Bureaucrat Settings</span>
                  </button>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={handleLockAdmin}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 hover:bg-slate-800 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 transition-colors"
            >
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Lock Admin</span>
            </button>
          </div>

          {adminSection === 'bureaucrat' && canAccessItHellHole({ isGuest, activeTab, isAdminUnlocked }) ? (
            !canAccessBureaucratSettings({
              isGuest,
              activeTab,
              isAdminUnlocked,
              isBureaucratUnlocked,
            }) ? (
              <div className="flex items-center justify-center py-6">
                <div className="w-full max-w-md bg-slate-900 border border-amber-500/30 rounded-xl p-6 space-y-5">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-lg bg-amber-500/10 border border-amber-500/25 flex items-center justify-center text-amber-400 shrink-0">
                      <KeyRound className="w-5 h-5" />
                    </div>
                    <div className="space-y-1 min-w-0">
                      <h3 className="text-sm font-bold text-white">Bureaucrat Settings</h3>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Enter the bureaucrat password to access Super Admin controls, Admin Dashboard elevation, and operator tools.
                      </p>
                    </div>
                  </div>

                  <form onSubmit={handleUnlockBureaucrat} className="space-y-4">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="bureaucrat-password-input"
                        className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
                      >
                        Bureaucrat Password
                      </label>
                      <div className="relative">
                        <input
                          id="bureaucrat-password-input"
                          type={showBureaucratPassword ? 'text' : 'password'}
                          value={bureaucratPasswordInput}
                          onChange={(e) => {
                            setBureaucratPasswordInput(e.target.value);
                            if (bureaucratAuthError) setBureaucratAuthError(null);
                          }}
                          placeholder="Enter bureaucrat password"
                          autoComplete="off"
                          spellCheck={false}
                          autoFocus
                          className={`w-full pl-3.5 pr-10 py-2.5 bg-slate-950 border rounded-lg text-sm text-white outline-none transition-colors font-mono ${
                            bureaucratAuthError
                              ? 'border-red-500/80 focus:border-red-500'
                              : 'border-slate-800 focus:border-amber-500'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowBureaucratPassword(!showBureaucratPassword)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 transition-colors"
                          aria-label={showBureaucratPassword ? 'Hide password' : 'Show password'}
                        >
                          {showBureaucratPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                      {bureaucratAuthError && (
                        <p className="text-xs text-red-400 font-medium" role="alert">
                          {bureaucratAuthError}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="submit"
                        disabled={isBureaucratUnlocking}
                        className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                      >
                        {isBureaucratUnlocking ? 'Verifying…' : 'Unlock Bureaucrat Settings'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="bg-slate-900 border border-amber-500/35 rounded-xl p-6 space-y-5 shadow-xl">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-400 shrink-0">
                        <ShieldCheck className="w-6 h-6" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-base font-bold text-white tracking-tight">
                          NovaOS Bureaucrat Console
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Exclusive Adminship Authority · Regular admins can block, only Bureaucrats can issue adminship
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border ${
                          isSuperAdminActive
                            ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                            : 'bg-slate-800 border-slate-700 text-slate-300'
                        }`}
                      >
                        {isSuperAdminActive ? 'Super Admin Active' : 'Super Admin Inactive'}
                      </span>
                      <button
                        type="button"
                        onClick={handleLockBureaucrat}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 hover:bg-slate-800 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 transition-colors"
                      >
                        <Lock className="w-3.5 h-3.5 shrink-0" />
                        <span>Lock Bureaucrat</span>
                      </button>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 text-xs leading-relaxed text-slate-300">
                    <div className="font-semibold text-amber-300 mb-1 flex items-center gap-1.5">
                      <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>Bureaucrat Credentials Authenticated</span>
                    </div>
                    {isSuperAdminActive
                      ? 'This session holds Adminship across Admin Dashboard (including blocking & appeals), Messages, Terminal ($Sudo), Global Suggestions, and Nova Share.'
                      : 'This session does not currently have Adminship enabled. Activate it below or grant Adminship to any user in the directory.'}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        sound.playClick();
                        if (!isSuperAdminActive) activateSuperAdmin(true);
                        window.dispatchEvent(
                          new CustomEvent('novaos:open-app', { detail: { appId: 'admindash' } })
                        );
                      }}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs whitespace-nowrap transition-colors"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>Open Admin Dashboard</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        sound.playClick();
                        if (!isSuperAdminActive) activateSuperAdmin(true);
                        window.dispatchEvent(
                          new CustomEvent('novaos:open-app', {
                            detail: { appId: 'admindash', initialData: { section: 'random' } },
                          })
                        );
                      }}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-700 hover:bg-cyan-600 text-white font-semibold text-xs whitespace-nowrap transition-colors"
                    >
                      <Zap className="w-3.5 h-3.5 shrink-0" />
                      <span>True Admin Random Access</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        sound.playClick();
                        if (!isSuperAdminActive) activateSuperAdmin(true);
                        window.dispatchEvent(
                          new CustomEvent('novaos:open-app', {
                            detail: { appId: 'admindash', initialData: { section: 'users' } },
                          })
                        );
                      }}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium text-xs whitespace-nowrap transition-colors"
                    >
                      <Users className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      <span>Users &amp; Moderation</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        sound.playClick();
                        if (!isSuperAdminActive) activateSuperAdmin(true);
                        window.dispatchEvent(
                          new CustomEvent('novaos:open-app', {
                            detail: { appId: 'admindash', initialData: { section: 'support' } },
                          })
                        );
                      }}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium text-xs whitespace-nowrap transition-colors"
                    >
                      <Mail className="w-3.5 h-3.5 shrink-0" />
                      <span>Answer Support Requests</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        void handleBureaucratGrant({
                          clientId: cookieService.getOrCreateClientId(),
                          username: cookieService.getChosenUsername() || undefined,
                          label: cookieService.getChosenUsername() || 'This Session',
                        });
                      }}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-950/70 border border-emerald-700/60 hover:bg-emerald-900/60 text-emerald-200 font-medium text-xs whitespace-nowrap transition-colors"
                    >
                      <KeyRound className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {isSuperAdminActive
                          ? 'Re-Issue Self Adminship'
                          : 'Issue Self Adminship'}
                      </span>
                    </button>

                    {isSuperAdminActive && (
                      <button
                        type="button"
                        onClick={() => {
                          void handleBureaucratRevoke({
                            clientId: cookieService.getOrCreateClientId(),
                            username: cookieService.getChosenUsername() || undefined,
                            label: cookieService.getChosenUsername() || 'This Session',
                          });
                        }}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-950/70 border border-rose-800/60 hover:bg-rose-900/60 text-rose-200 font-medium text-xs whitespace-nowrap transition-colors"
                      >
                        <Lock className="w-3.5 h-3.5 shrink-0" />
                        <span>Revoke Self Adminship</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Bureaucrat-Only Global User Adminship Manager */}
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                        <UserCheck className="w-4 h-4 shrink-0" />
                        <span>Issue &amp; Revoke User Adminship</span>
                      </h4>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Only Bureaucrats can grant or revoke Adminship. Regular Admins receive Admin Dashboard blocking &amp; moderation powers without Bureaucrat access.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        sound.playClick();
                        void loadBureaucratUsers();
                      }}
                      disabled={bureaucratUsersLoading}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 transition-colors"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 shrink-0 ${
                          bureaucratUsersLoading ? 'animate-spin' : ''
                        }`}
                      />
                      <span>Refresh Users</span>
                    </button>
                  </div>

                  {/* Manual Username / Client ID Grant */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const val = bureaucratTargetInput.trim();
                      if (!val) return;
                      const isCid = val.startsWith('usr_');
                      void handleBureaucratGrant({
                        clientId: isCid ? val : undefined,
                        username: isCid ? undefined : val,
                        label: val,
                      }).then(() => setBureaucratTargetInput(''));
                    }}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <input
                      type="text"
                      value={bureaucratTargetInput}
                      onChange={(e) => setBureaucratTargetInput(e.target.value)}
                      placeholder="Issue adminship by username or clientId (usr_...)"
                      className="flex-1 min-w-[200px] px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 focus:border-amber-500 text-xs text-white outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!bureaucratTargetInput.trim() || bureaucratBusyId !== null}
                      className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                    >
                      Issue Adminship
                    </button>
                  </form>

                  {/* Filter Global Users */}
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={bureaucratSearch}
                      onChange={(e) => setBureaucratSearch(e.target.value)}
                      placeholder="Filter known users by username, clientId, or IP..."
                      className="w-full pl-8 pr-3 py-2 rounded-lg bg-slate-950 border border-slate-800 focus:border-slate-700 text-xs text-white outline-none"
                    />
                  </div>

                  {bureaucratUsersError && (
                    <div className="p-2.5 rounded-lg bg-red-950/60 border border-red-800/70 text-xs text-red-300">
                      {bureaucratUsersError}
                    </div>
                  )}

                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {bureaucratUsers
                      .filter((u) => {
                        const q = bureaucratSearch.trim().toLowerCase();
                        if (!q) return true;
                        return `${u.username} ${u.clientId} ${u.ipAddress}`
                          .toLowerCase()
                          .includes(q);
                      })
                      .map((u) => {
                        const myCid = cookieService.getOrCreateClientId();
                        const isSelf = u.clientId === myCid;
                        const busy = bureaucratBusyId === (u.clientId || u.username);
                        return (
                          <div
                            key={u.clientId}
                            className="p-3 rounded-lg bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span
                                  className={`w-2 h-2 rounded-full shrink-0 ${
                                    u.isOnline ? 'bg-emerald-400' : 'bg-slate-600'
                                  }`}
                                />
                                <span className="text-xs font-semibold text-white truncate">
                                  {u.username || 'Anonymous'}
                                </span>
                                {isSelf && (
                                  <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-sky-300 text-[9px] font-bold">
                                    YOU
                                  </span>
                                )}
                                {u.isGuest && (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-400 text-[9px] font-semibold">
                                    GUEST
                                  </span>
                                )}
                                {u.isAdmin && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[9px] font-bold">
                                    ADMIN
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] font-mono text-slate-500 truncate">
                                {u.clientId} · {u.ipAddress}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {u.isAdmin ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleBureaucratRevoke({
                                      clientId: u.clientId,
                                      username: u.username,
                                      label: u.username || u.clientId,
                                    })
                                  }
                                  className="px-3 py-1.5 rounded-lg bg-rose-950/80 border border-rose-800/70 hover:bg-rose-900/70 disabled:opacity-50 text-rose-200 text-[11px] font-semibold whitespace-nowrap transition-colors"
                                >
                                  Revoke Adminship
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleBureaucratGrant({
                                      clientId: u.clientId,
                                      username: u.username,
                                      label: u.username || u.clientId,
                                    })
                                  }
                                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-[11px] font-semibold whitespace-nowrap transition-colors"
                                >
                                  Issue Adminship
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}

                    {!bureaucratUsersLoading && bureaucratUsers.length === 0 && (
                      <div className="p-4 text-center text-xs text-slate-500">
                        No global users recorded yet. Click Refresh Users or enter a username above.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )
          ) : adminSection === 'hellhole' && canAccessItHellHole({ isGuest, activeTab, isAdminUnlocked }) ? (
            <ItHellHolePanel
              security={security}
              onUpdateSecurity={(next) => setSecurity(next)}
              onNotify={onNotify}
            />
          ) : (
          <>

          {/* Primary Stealth Browsing Toggle */}
          <div className="p-5 rounded-xl bg-slate-900 border border-slate-800 flex items-start justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <div
                className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${
                  security.stealthMode
                    ? 'bg-emerald-950/60 border-emerald-800/70 text-emerald-400'
                    : 'bg-slate-950 border-slate-800 text-slate-400'
                }`}
              >
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-white">Stealth Browsing</h3>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span
                    className={`text-xs font-mono font-semibold ${
                      security.stealthMode ? 'text-emerald-400' : 'text-slate-400'
                    }`}
                  >
                    {security.stealthMode ? 'ON' : 'OFF'}
                  </span>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Routes browser destinations through 512-Bit Encryption (ECDH P-521, AES-256-GCM + HMAC-SHA-512, 100-char session key), compact binary framing, or proxy relay while preserving cookie-aware logins, blocking WebRTC/WS leaks, and activating Tab Cloak &amp; Panic Cover (Shift+Esc).
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={security.stealthMode}
              aria-label="Toggle Stealth Browsing"
              onClick={handleToggleStealthMode}
              className={`w-12 h-6 rounded-full transition-colors p-0.5 shrink-0 mt-1 ${
                security.stealthMode ? 'bg-emerald-600' : 'bg-slate-800'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full bg-white transition-transform ${
                  security.stealthMode ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Outer Browser Tab Cloak Preset Selector */}
          <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-semibold text-white">Browser Tab Cloak Preset</h4>
                <p className="text-[11px] text-slate-400">
                  {security.stealthMode
                    ? `Active outer tab title: ${TAB_DISGUISES[security.tabDisguise].title}`
                    : 'Enable Stealth Browsing above to apply the selected disguise to the browser tab.'}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {TAB_DISGUISE_ORDER.map((id) => {
                const preset = TAB_DISGUISES[id];
                const isSelected = security.tabDisguise === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => updateSecurityField('tabDisguise', id)}
                    className={`flex items-center justify-between px-3 py-2 rounded-lg border text-left transition-colors ${
                      isSelected
                        ? 'bg-slate-800 border-cyan-500/70 text-white'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <img src={preset.faviconUri} alt="" className="w-4 h-4 shrink-0" />
                      <span className="text-xs font-medium truncate">{preset.label}</span>
                    </span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-cyan-400 shrink-0 ml-1" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Viewport & Device Profile Selector */}
          <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-3">
            <div>
              <h4 className="text-xs font-semibold text-white">Viewport &amp; User-Agent Profile</h4>
              <p className="text-[11px] text-slate-400">
                Choose mobile touch emulation or full desktop headers for sites like jamango.io, Roblox, and YouTube.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {([
                { id: 'auto', label: 'Auto Detect', sub: 'Follow window width' },
                { id: 'desktop', label: 'Desktop UA', sub: 'Windows Chrome 131' },
                { id: 'mobile', label: 'Mobile Touch', sub: 'Android Pixel 8 Pro' },
              ] as { id: ViewportProfileMode; label: string; sub: string }[]).map((opt) => {
                const isSelected = security.viewportMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateSecurityField('viewportMode', opt.id)}
                    className={`px-3 py-2 rounded-lg border text-left transition-colors ${
                      isSelected
                        ? 'bg-slate-800 border-blue-500/70 text-white'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <div className="text-xs font-semibold truncate">{opt.label}</div>
                    <div className="text-[10px] text-slate-500 truncate">{opt.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Granular Isolation Policies */}
          <div className="rounded-xl bg-slate-900/60 border border-slate-800 divide-y divide-slate-800">
            {[
              {
                key: 'zeroDirectConnections' as const,
                title: 'Zero-Direct-Origin Isolation',
                desc: 'Prevent direct iframe connections to external hosts; mount pages via encrypted blob URLs.',
                value: security.zeroDirectConnections,
              },
              {
                key: 'e2eeEnabled' as const,
                title: '512-Bit Encryption Tunnel (Protocol v4)',
                desc: 'Ephemeral ECDH P-521 + ECDSA P-521 exchange, AES-256-GCM + HMAC-SHA-512, and 100-char alphanumeric keys.',
                value: security.e2eeEnabled,
              },
              {
                key: 'packetPadding' as const,
                title: 'Compact Binary Packet Padding',
                desc: 'Align encrypted binary packets into compact buckets with ChaCha20-masked wire headers (zero login bloat).',
                value: security.packetPadding,
              },
              {
                key: 'chaffNoise' as const,
                title: 'Encrypted Cover Chaff Traffic',
                desc: 'Emit randomized encrypted decoy batches while Stealth Mode is active to defeat timing correlation.',
                value: security.chaffNoise,
              },
              {
                key: 'stripTrackers' as const,
                title: 'WebRTC, Fingerprinting & Tracker Block',
                desc: 'Disable RTCPeerConnection, Battery/Device probes, EventSource, ServiceWorkers, and relay WebSockets securely.',
                value: security.stripTrackers,
              },
              {
                key: 'strictHttps' as const,
                title: 'Strict HTTPS Upgrade',
                desc: 'Automatically upgrade plain HTTP URLs to HTTPS before dispatching tunnel requests.',
                value: security.strictHttps,
              },
              {
                key: 'zeroTraceHistory' as const,
                title: 'Zero-Trace Browsing History',
                desc: 'Suppress all browser history logging in RAM while browsing sessions run.',
                value: security.zeroTraceHistory,
              },
              {
                key: 'wipeOnPanic' as const,
                title: 'Auto-Wipe Session on Panic Cover',
                desc: 'Destroy active Keybook, ECDH keys, blobs, and open tabs whenever Shift+Esc or Cover is triggered.',
                value: security.wipeOnPanic,
              },
            ].map((item) => (
              <div key={item.key} className="px-4 py-3 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white">{item.title}</div>
                  <div className="text-[11px] text-slate-400">{item.desc}</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={item.value}
                  aria-label={item.title}
                  onClick={() => updateSecurityField(item.key, !item.value)}
                  className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 ${
                    item.value ? 'bg-blue-600' : 'bg-slate-800'
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded-full bg-white transition-transform ${
                      item.value ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            ))}
          </div>

          {/* Live WebCrypto Tunnel & Panic Actions */}
          <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <KeyRound className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="truncate">{tunnelMetrics.algorithm}</span>
                </div>
                <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {tunnelMetrics.ratchetCount} ratchets · {tunnelMetrics.hmacVerifications} HMAC-512 verified · {tunnelMetrics.chaffPackets} chaff packets
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap shrink-0">
                {security.stealthMode && (
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent('app:panic-cover'))}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-950/70 border border-cyan-800/70 hover:bg-cyan-900/60 text-cyan-200 text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
                  >
                    <EyeOff className="w-3.5 h-3.5 shrink-0" />
                    <span>Panic Cover</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRotateKeys}
                  disabled={isRotatingKeys}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-100 text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isRotatingKeys ? 'animate-spin' : ''}`} />
                  <span>Rotate Keys</span>
                </button>
                <button
                  type="button"
                  onClick={handlePurgeSession}
                  disabled={isRotatingKeys}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-950/80 border border-red-900/70 hover:bg-red-900/70 disabled:opacity-50 text-red-200 text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Purge Session</span>
                </button>
              </div>
            </div>

            <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800/90 space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                100-Character Alphanumeric Session Key ({tunnelMetrics.connected ? tunnelMetrics.fingerprint.length : 0} chars)
              </div>
              <div className="text-[11px] font-mono text-emerald-300 break-all select-all leading-relaxed tabular-nums">
                {tunnelMetrics.fingerprint}
              </div>
            </div>
          </div>
          </>
          )}
        </div>
      )}
    </div>
  );
};

