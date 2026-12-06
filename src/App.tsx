/**
 * Copyright © 2026 NovaOS. All Rights Reserved.
 * Unauthorized copying, reproduction, or use is strictly prohibited and subject to legal penalties.
 */

import React, { useState, useEffect } from 'react';
import { Desktop } from './components/os/Desktop';
import { Taskbar } from './components/os/Taskbar';
import { StartMenu } from './components/os/StartMenu';
import { WindowFrame } from './components/os/WindowFrame';

// Core Apps
import { WordProcessor } from './components/apps/WordProcessor';
import { SlidesEditor } from './components/apps/SlidesEditor';
import { SpreadsheetEditor } from './components/apps/SpreadsheetEditor';
import { WebBrowser } from './components/apps/WebBrowser';
import { MessagesApp } from './components/apps/MessagesApp';
import { CodeStudio } from './components/apps/CodeStudio';
import { AppStore } from './components/apps/AppStore';

// Utilities & Games
import { FileExplorer } from './components/apps/FileExplorer';
import { TerminalApp } from './components/apps/TerminalApp';
import { SettingsApp, WALLPAPERS, ADMIN_REENTRY_PASSCODE } from './components/apps/SettingsApp';
import { ItHellHoleOverlay } from './components/apps/ItHellHoleOverlay';
import { TarpitProfileId } from './services/itHellHole';
import { CalculatorApp } from './components/apps/CalculatorApp';
import { PaintApp } from './components/apps/PaintApp';
import { SynthApp } from './components/apps/SynthApp';
import { MinesweeperApp } from './components/apps/MinesweeperApp';
import { NotesApp } from './components/apps/NotesApp';
import { SystemMonitorApp } from './components/apps/SystemMonitorApp';
import { TetrisApp } from './components/apps/TetrisApp';
import { BitLifeApp } from './components/apps/BitLifeApp';
import { ChessApp } from './components/apps/ChessApp';
import { WeatherApp } from './components/apps/WeatherApp';
import { MusicApp } from './components/apps/MusicApp';
import { FileShareApp } from './components/apps/FileShareApp';
import { FirestoreErrorBoundary } from './components/FirestoreErrorBoundary';
import { AdminDashboardApp } from './components/apps/AdminDashboardApp';
import { FlightScheduleApp } from './components/apps/FlightScheduleApp';
import { ShopApp } from './components/apps/ShopApp';
import { CitationsApp } from './components/apps/CitationsApp';
import { GlobalSuggestionsApp } from './components/apps/GlobalSuggestionsApp';
import { MarkdownApp } from './components/apps/MarkdownApp';
import { PomodoroApp } from './components/apps/PomodoroApp';
import { PaletteApp } from './components/apps/PaletteApp';
import { SnakeApp } from './components/apps/SnakeApp';

import { AppId, WindowInstance, SystemNotification, FileItem } from './types/os';
import { appRegistry } from './services/appRegistry';
import { fileSystem } from './services/fileSystem';
import { sound } from './services/sound';
import {
  cookieService,
  TAB_DISGUISES,
  TabDisguiseId,
  BrowserSecuritySettings,
  validateUsernameCandidate,
  LEGAL_REDIRECT_EMAIL,
  CookiesConsentDecision,
  LocationConsentDecision,
} from './services/cookieService';
import { weatherService } from './services/weatherService';
import { encryptedTunnel } from './services/encryptedTunnel';
import {
  signOutFirebaseVault,
  verifyFirestoreConnection,
  onFirebaseAuthChange,
  syncGlobalUserToFirestoreClient,
} from './services/firebaseService';
import {
  syncPersonalTelemetry,
  fetchAccessStatus,
  subscribeToModerationStream,
  formatBlockRemaining,
  ModerationAccessStatus,
  PARTIAL_CAPABILITY_META,
  type PartialCapability,
  type RemoteControlCommand,
} from './services/userTelemetryClient';
import { PermissionPrompts } from './components/os/PermissionPrompts';
import { BlockedLockoutOverlay } from './components/os/BlockedLockoutOverlay';
import { UserCheck, Lock, Scale, Mail, ShieldAlert, Clock, X, ShieldOff } from 'lucide-react';
import {
  ThemeMode,
  applyRootThemeClasses,
  getStoredTheme,
} from './services/themeService';

function applyDocumentCloak(disguiseId: TabDisguiseId) {
  if (typeof document === 'undefined') return;
  const preset = TAB_DISGUISES[disguiseId] || TAB_DISGUISES.docs;
  document.title = preset.title;
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.appendChild(link);
  }
  link.type = 'image/svg+xml';
  link.href = preset.faviconUri;
}

export default function App() {
  const [isAdmin, setIsAdmin] = useState<boolean>(() => {
    try {
      return localStorage.getItem('novaos_messages_admin') === 'true';
    } catch {
      return false;
    }
  });
  const [isGuest, setIsGuest] = useState<boolean>(() => cookieService.isGuestMode());
  const [showAccountSetup, setShowAccountSetup] = useState<boolean>(false);
  const [apps, setApps] = useState(() => {
    try {
      const adminFlag = localStorage.getItem('novaos_messages_admin') === 'true';
      const guestFlag = cookieService.isGuestMode();
      return appRegistry.getInstalledApps(adminFlag && !guestFlag, guestFlag);
    } catch {
      return appRegistry.getInstalledApps(false, false);
    }
  });
  const [windows, setWindows] = useState<WindowInstance[]>([]);
  const [activeWindowId, setActiveWindowId] = useState<string | null>(null);
  const [highestZIndex, setHighestZIndex] = useState(10);
  const [isStartMenuOpen, setIsStartMenuOpen] = useState(false);
  const [wallpaper, setWallpaper] = useState(WALLPAPERS[0].url);
  const [theme, setTheme] = useState<ThemeMode>(() => getStoredTheme());
  const appRootRef = React.useRef<HTMLDivElement>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [notifications, setNotifications] = useState<SystemNotification[]>([]);
  const [toast, setToast] = useState<{
    id: string;
    message: string;
    type?: 'info' | 'success' | 'warning';
  } | null>(null);
  const [showPanicCover, setShowPanicCover] = useState(false);
  const [itHellHoleTrapProfile, setItHellHoleTrapProfile] = useState<TarpitProfileId | null>(null);
  const [stealthMode, setStealthMode] = useState<boolean>(
    () => cookieService.getBrowserSecuritySettings().stealthMode
  );
  const [tabDisguise, setTabDisguise] = useState<TabDisguiseId>(
    () => cookieService.getBrowserSecuritySettings().tabDisguise
  );

  // Sync global dark/light CSS context classes on documentElement and app root
  useEffect(() => {
    applyRootThemeClasses(theme, appRootRef.current ? [appRootRef.current] : []);
  }, [theme]);

  // Sync Tab Title & Favicon Cloak ONLY when Stealth Browsing is enabled (or Panic Cover is open)
  useEffect(() => {
    applyDocumentCloak(showPanicCover ? 'docs' : stealthMode ? tabDisguise : 'off');
  }, [stealthMode, tabDisguise, showPanicCover]);

  useEffect(() => {
    const activatePanicCover = (forceOpen?: boolean) => {
      if (isSiteLockedOutRef.current) {
        setShowPanicCover(false);
        return;
      }
      const currentSettings = cookieService.getBrowserSecuritySettings();
      setShowPanicCover((prev) => {
        const next = typeof forceOpen === 'boolean' ? forceOpen : !prev;
        if (next && !currentSettings.stealthMode) {
          return prev;
        }
        if (next && currentSettings.wipeOnPanic) {
          encryptedTunnel.purgeAndResetSession().catch(() => {});
          window.dispatchEvent(new CustomEvent('app:panic-wipe'));
        }
        return next;
      });
    };

    const onCloakChange = (e: Event) => {
      const settings = (e as CustomEvent<BrowserSecuritySettings>).detail;
      if (settings) {
        setStealthMode(Boolean(settings.stealthMode));
        if (settings.tabDisguise) {
          setTabDisguise(settings.tabDisguise);
        }
        if (!settings.stealthMode) {
          setShowPanicCover(false);
        }
      }
    };

    const onPanicEvent = () => activatePanicCover(true);

    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'ws_panic') {
        activatePanicCover(true);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isSiteLockedOutRef.current) {
        return;
      }
      if ((e.shiftKey && e.key === 'Escape') || e.key === 'F9') {
        const currentSettings = cookieService.getBrowserSecuritySettings();
        if (!currentSettings.stealthMode) {
          setShowPanicCover(false);
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        activatePanicCover();
      }
    };

    const onLaunchHellHoleTrap = (e: Event) => {
      if (isSiteLockedOutRef.current) return;
      const profileId = (e as CustomEvent<{ profileId?: TarpitProfileId }>).detail?.profileId;
      setItHellHoleTrapProfile(profileId || 'mdm_quarantine');
    };

    window.addEventListener('app:cloak-updated', onCloakChange);
    window.addEventListener('app:panic-cover', onPanicEvent);
    window.addEventListener('novaos:it-hellhole-launch', onLaunchHellHoleTrap);
    window.addEventListener('message', onMessage);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('app:cloak-updated', onCloakChange);
      window.removeEventListener('app:panic-cover', onPanicEvent);
      window.removeEventListener('novaos:it-hellhole-launch', onLaunchHellHoleTrap);
      window.removeEventListener('message', onMessage);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, []);

  const [chosenUsername, setChosenUsername] = useState<string | null>(() =>
    cookieService.getChosenUsername()
  );
  const [usernameChecked, setUsernameChecked] = useState<boolean>(() =>
    cookieService.hasChosenUsername()
  );
  const [usernameInput, setUsernameInput] = useState('');
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [isSavingUsername, setIsSavingUsername] = useState(false);
  const [moderationStatus, setModerationStatus] = useState<ModerationAccessStatus | null>(null);
  const [moderationNowTs, setModerationNowTs] = useState<number>(() => Date.now());
  const [dismissedTimedRenameId, setDismissedTimedRenameId] = useState<string | null>(null);
  const [showSoftAppealModal, setShowSoftAppealModal] = useState(false);
  const [showPartialAppealModal, setShowPartialAppealModal] = useState(false);
  const [adminNoticeModal, setAdminNoticeModal] = useState<RemoteControlCommand | null>(null);
  const isAdminRef = React.useRef(isAdmin);
  const dismissedTimedRenameIdRef = React.useRef(dismissedTimedRenameId);
  const isSiteLockedOutRef = React.useRef(false);
  const isAppUsageBlockedRef = React.useRef(false);
  const notifyRef = React.useRef<
    (message: string, type?: 'info' | 'success' | 'warning') => void
  >(() => {});
  const processedControlIdsRef = React.useRef<Set<string> | null>(null);

  if (processedControlIdsRef.current === null) {
    const seeded = new Set<string>();
    try {
      const raw = sessionStorage.getItem('novaos_processed_control_ids_v1');
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          for (const item of arr) {
            if (typeof item === 'string') seeded.add(item);
          }
        }
      }
    } catch {
      // ignore
    }
    processedControlIdsRef.current = seeded;
  }

  const isHardLockedOut = Boolean(
    moderationStatus?.hardBlocked &&
      (!isAdmin || moderationStatus?.explicitHardBlocked)
  );
  const isSoftBlockedVisible = Boolean(
    moderationStatus?.softBlocked &&
      (!isAdmin || moderationStatus?.explicitSoftBlocked)
  );
  const isPartialBlockedVisible = Boolean(
    moderationStatus?.partialBlocked &&
      (!isAdmin || moderationStatus?.explicitPartialBlocked)
  );
  const isUsernameLockedOut = Boolean(
    moderationStatus?.requiresRename &&
      (!isAdmin ||
        moderationStatus?.explicitUsernameViolation ||
        Boolean(moderationStatus?.usernameRuleViolation))
  );
  const isAppUsageBlocked = Boolean(
    isHardLockedOut || isSoftBlockedVisible || isUsernameLockedOut
  );

  const effectiveBlockedApps = React.useMemo<string[]>(() => {
    if (!isPartialBlockedVisible) return [];
    const list = Array.isArray(moderationStatus?.blockedApps)
      ? [...moderationStatus.blockedApps]
      : [];
    const caps = Array.isArray(moderationStatus?.blockedCapabilities)
      ? moderationStatus.blockedCapabilities
      : [];
    if (caps.includes('admin_tools') && !list.includes('admindash')) {
      list.push('admindash');
    }
    return list;
  }, [isPartialBlockedVisible, moderationStatus]);

  const effectiveBlockedCapabilities = React.useMemo<PartialCapability[]>(() => {
    if (!isPartialBlockedVisible) return [];
    return Array.isArray(moderationStatus?.blockedCapabilities)
      ? moderationStatus.blockedCapabilities
      : [];
  }, [isPartialBlockedVisible, moderationStatus]);

  isSiteLockedOutRef.current = isHardLockedOut || isSoftBlockedVisible;
  isAppUsageBlockedRef.current = isAppUsageBlocked;

  useEffect(() => {
    isAdminRef.current = isAdmin;
  }, [isAdmin]);

  useEffect(() => {
    dismissedTimedRenameIdRef.current = dismissedTimedRenameId;
  }, [dismissedTimedRenameId]);

  useEffect(() => {
    if (isAppUsageBlocked) {
      setWindows([]);
      setActiveWindowId(null);
      setIsStartMenuOpen(false);
      setShowPanicCover(false);
      setItHellHoleTrapProfile(null);
    }
    if (isHardLockedOut) {
      setShowSoftAppealModal(false);
      setShowPartialAppealModal(false);
    } else if (isSoftBlockedVisible) {
      setShowSoftAppealModal(true);
      setShowPartialAppealModal(false);
    }
  }, [isHardLockedOut, isSoftBlockedVisible, isAppUsageBlocked]);

  useEffect(() => {
    if (effectiveBlockedApps.length === 0) {
      setShowPartialAppealModal(false);
      return;
    }
    setWindows((prev) => {
      const remaining = prev.filter((w) => !effectiveBlockedApps.includes(w.appId));
      if (remaining.length !== prev.length) {
        setActiveWindowId((curActive) => {
          if (curActive && remaining.some((w) => w.id === curActive)) return curActive;
          return remaining.length > 0 ? remaining[remaining.length - 1].id : null;
        });
      }
      return remaining;
    });
  }, [effectiveBlockedApps]);

  const applyModerationSnapshot = React.useCallback((next: ModerationAccessStatus | null | undefined) => {
    if (!next) return;
    if (next.accountDeleted) {
      cookieService.wipeDeletedAccountSession();
      return;
    }
    setModerationStatus(next);

    if (next.adminGrantStatus === 'active') {
      let alreadyAdmin = false;
      try {
        alreadyAdmin = localStorage.getItem('novaos_messages_admin') === 'true';
        if (!alreadyAdmin) {
          localStorage.setItem('novaos_messages_admin', 'true');
        }
      } catch {}
      if (!alreadyAdmin || !isAdminRef.current) {
        window.dispatchEvent(new CustomEvent('novaos:admin-granted'));
        window.dispatchEvent(new CustomEvent('app:admin-mode', { detail: { enabled: true } }));
      }
    } else if (next.adminGrantStatus === 'revoked') {
      let wasAdmin = isAdminRef.current;
      try {
        wasAdmin = wasAdmin || localStorage.getItem('novaos_messages_admin') === 'true';
        localStorage.removeItem('novaos_messages_admin');
      } catch {}
      if (wasAdmin) {
        window.dispatchEvent(new CustomEvent('app:admin-mode', { detail: { enabled: false } }));
      }
    }

    const shouldEnforceRename = Boolean(
      next.requiresRename &&
        (!isAdminRef.current ||
          next.explicitUsernameViolation ||
          Boolean(next.usernameRuleViolation))
    );

    if (shouldEnforceRename) {
      const isTimed = next.usernameViolation?.durationMode === 'timed';
      const violationId = next.usernameViolation?.id || null;
      if (!isTimed || (violationId && dismissedTimedRenameIdRef.current !== violationId)) {
        cookieService.clearUsernameForViolation(next.forcedHandle);
        setChosenUsername(null);
        cookieService.setGuestMode(false);
        setIsGuest(false);
        setUsernameInput('');
        setApps(appRegistry.getInstalledApps(false, false));
      }
    }
  }, []);

  const [cookiesConsent, setCookiesConsent] = useState<CookiesConsentDecision | null>(() =>
    cookieService.getCookiesConsent()
  );
  const [locationConsent, setLocationConsent] = useState<LocationConsentDecision | null>(() =>
    cookieService.getLocationConsent()
  );

  const handleRespondCookies = (decision: CookiesConsentDecision) => {
    sound.playClick();
    cookieService.setCookiesConsent(decision);
    setCookiesConsent(decision);
    void syncPersonalTelemetry({ cookiesConsent: decision });
    notify(
      decision === 'allowed'
        ? 'Cookie preferences saved (Allowed)'
        : 'Saved essential-only cookie preference',
      decision === 'allowed' ? 'success' : 'info'
    );
  };

  const handleRespondLocation = (decision: LocationConsentDecision) => {
    sound.playClick();
    cookieService.setLocationConsent(decision);
    setLocationConsent(decision);
    void syncPersonalTelemetry({ locationConsent: decision });
    if (decision === 'allowed') {
      weatherService.requestBrowserLocationAndCache().then((loc) => {
        if (loc) {
          notify(`Location enabled (${loc.city})`, 'success');
        } else {
          notify('Location enabled — using regional forecast', 'info');
        }
      });
    } else {
      notify('Location access declined — using timezone forecast', 'info');
    }
  };

  const openWelcomeIfNeeded = (modSnapshot?: ModerationAccessStatus | null) => {
    const effectiveMod = modSnapshot ?? moderationStatus;
    const blockedOnBoot = Boolean(
      (effectiveMod?.hardBlocked && (!isAdminRef.current || effectiveMod?.explicitHardBlocked)) ||
        (effectiveMod?.softBlocked && (!isAdminRef.current || effectiveMod?.explicitSoftBlocked)) ||
        (effectiveMod?.requiresRename &&
          (!isAdminRef.current ||
            effectiveMod?.explicitUsernameViolation ||
            Boolean(effectiveMod?.usernameRuleViolation)))
    );
    if (blockedOnBoot || isAppUsageBlockedRef.current) {
      return;
    }
    const hasSeenWelcome = cookieService.hasSeenWelcomeDoc();
    if (!hasSeenWelcome) {
      const welcomeDoc = fileSystem.getFileById('doc-welcome');
      openApp('writer', {
        title: welcomeDoc?.name || 'Welcome to NovaOS.doc',
        body: welcomeDoc?.content?.body,
        fileId: welcomeDoc?.id,
      });
      cookieService.markWelcomeDocSeen();
      notify('Welcome to NovaOS 2.4 - Setup complete', 'success');
    } else {
      notify('Welcome back to NovaOS 2.4', 'info');
    }
  };

  // Initial OS boot: verify whether user already chose a one-time username before allowing setup
  useEffect(() => {
    let cancelled = false;
    cookieService.getOrCreateClientId();

    const initIdentity = async () => {
      if (cookieService.hasCrossedMidnight()) {
        cookieService.performMidnightReset();
        if (!cancelled) {
          setChosenUsername(null);
          setIsGuest(false);
          setIsAdmin(false);
          setShowAccountSetup(true);
          setUsernameChecked(true);
          setWindows([]);
          setActiveWindowId(null);
          setApps(appRegistry.getInstalledApps(false, false));
          notifyRef.current(
            'Midnight reset: guest accounts deleted and session logged out.',
            'info'
          );
          const status = await fetchAccessStatus();
          if (!cancelled && status) applyModerationSnapshot(status);
        }
        return;
      }

      const localExisting = cookieService.getChosenUsername();
      if (localExisting) {
        cookieService.setGuestMode(false);
        cookieService.markSessionActiveToday();
        setIsGuest(false);
        setChosenUsername(localExisting);
        setUsernameChecked(true);
        const mod = await syncPersonalTelemetry({ incrementVisit: true, username: localExisting });
        if (!cancelled) {
          let resolvedMod = mod;
          if (mod) applyModerationSnapshot(mod);
          else {
            const status = await fetchAccessStatus();
            if (!cancelled && status) {
              resolvedMod = status;
              applyModerationSnapshot(status);
            }
          }
          openWelcomeIfNeeded(resolvedMod);
        }
        return;
      }

      if (cookieService.isGuestMode()) {
        cookieService.markSessionActiveToday();
        setIsGuest(true);
        setUsernameChecked(true);
        setApps(appRegistry.getInstalledApps(false, true));
        const mod = await syncPersonalTelemetry({ incrementVisit: true });
        if (!cancelled) {
          let resolvedMod = mod;
          if (mod) applyModerationSnapshot(mod);
          else {
            const status = await fetchAccessStatus();
            if (!cancelled && status) {
              resolvedMod = status;
              applyModerationSnapshot(status);
            }
          }
          openWelcomeIfNeeded(resolvedMod);
        }
        return;
      }

      try {
        const clientId = cookieService.getClientId() || '';
        const res = await fetch(
          `/api/identity/username${clientId ? `?clientId=${encodeURIComponent(clientId)}` : ''}`
        );
        if (!cancelled && res.ok) {
          const data = await res.json();
          if (data?.deleted) {
            cookieService.wipeDeletedAccountSession();
            return;
          }
          if (data?.moderation) {
            applyModerationSnapshot(data.moderation);
          }
          if (data?.chosen && data?.username && !data?.moderation?.requiresRename) {
            const synced = cookieService.syncChosenUsernameFromServer(String(data.username));
            cookieService.setGuestMode(false);
            setIsGuest(false);
            setChosenUsername(synced);
            setUsernameChecked(true);
            void syncPersonalTelemetry({ incrementVisit: true, username: synced });
            openWelcomeIfNeeded(data?.moderation || null);
            return;
          }
        }
      } catch {
        // Fallback to local cookie check only
      }

      if (!cancelled) {
        setUsernameChecked(true);
        const mod = await syncPersonalTelemetry({ incrementVisit: true });
        if (!cancelled) {
          if (mod) applyModerationSnapshot(mod);
          else {
            const status = await fetchAccessStatus();
            if (!cancelled && status) applyModerationSnapshot(status);
          }
        }
      }
    };

    initIdentity();
    return () => {
      cancelled = true;
    };
  }, [applyModerationSnapshot]);

  const handleRemoteControl = React.useCallback((cmd: RemoteControlCommand | null | undefined) => {
    if (!cmd || !cmd.id) return;
    const seen = processedControlIdsRef.current!;
    if (seen.has(cmd.id)) return;
    seen.add(cmd.id);
    try {
      const latestIds = Array.from(seen).slice(-100);
      sessionStorage.setItem('novaos_processed_control_ids_v1', JSON.stringify(latestIds));
    } catch {
      // ignore
    }

    switch (cmd.action) {
      case 'close_all_windows': {
        setWindows([]);
        setActiveWindowId(null);
        setIsStartMenuOpen(false);
        notifyRef.current('All windows closed by Administrator.', 'info');
        break;
      }
      case 'close_app': {
        if (cmd.appId) {
          setWindows((prev) => prev.filter((w) => w.appId !== cmd.appId));
          notifyRef.current(`Closed ${cmd.appId} by Administrator.`, 'info');
        }
        break;
      }
      case 'open_app': {
        if (cmd.appId) {
          openAppRef.current(cmd.appId as AppId);
        }
        break;
      }
      case 'force_logout': {
        cookieService.logout();
        break;
      }
      case 'send_notice': {
        if (cmd.message) {
          sound.playNotification();
          setAdminNoticeModal({ ...cmd, issuedBy: 'Administrator' });
          notifyRef.current(`Administrator Notice: ${cmd.message}`, 'info');
        }
        break;
      }
      case 'set_theme': {
        if (cmd.theme === 'dark' || cmd.theme === 'light') {
          setTheme(cmd.theme);
          notifyRef.current(`Theme updated to ${cmd.theme} by Administrator.`, 'info');
        }
        break;
      }
      default:
        break;
    }
  }, []);

  // Listen for real-time SSE + BroadcastChannel moderation & remote control updates, poll periodically, and tick countdowns
  useEffect(() => {
    const onModUpdated = (e: Event) => {
      const detail = (e as CustomEvent<ModerationAccessStatus>).detail;
      if (detail) applyModerationSnapshot(detail);
    };
    const onRemoteControlEvt = (e: Event) => {
      const cmd = (e as CustomEvent<RemoteControlCommand>).detail;
      if (cmd) handleRemoteControl(cmd);
    };
    const onFocusRefresh = () => {
      void fetchAccessStatus();
    };
    const unsubStream = subscribeToModerationStream(
      (status) => {
        applyModerationSnapshot(status);
      },
      (cmd) => {
        handleRemoteControl(cmd);
      }
    );
    window.addEventListener('novaos:moderation-updated', onModUpdated);
    window.addEventListener('novaos:remote-control', onRemoteControlEvt);
    window.addEventListener('focus', onFocusRefresh);
    const pollTimer = window.setInterval(() => {
      void fetchAccessStatus();
    }, 10000);
    return () => {
      unsubStream();
      window.removeEventListener('novaos:moderation-updated', onModUpdated);
      window.removeEventListener('novaos:remote-control', onRemoteControlEvt);
      window.removeEventListener('focus', onFocusRefresh);
      window.clearInterval(pollTimer);
    };
  }, [applyModerationSnapshot, handleRemoteControl, chosenUsername, isGuest]);

  useEffect(() => {
    const timedBlocks = [
      moderationStatus?.hardBlocked,
      moderationStatus?.softBlocked,
      moderationStatus?.partialBlocked,
      moderationStatus?.usernameViolation,
      moderationStatus?.messagingBlocked,
    ].filter((b): b is NonNullable<typeof b> => Boolean(b && b.durationMode === 'timed' && b.expiresAt));
    if (timedBlocks.length === 0) return;

    const timer = window.setInterval(() => {
      const now = Date.now();
      setModerationNowTs(now);
      if (timedBlocks.some((b) => b.expiresAt !== null && now >= b.expiresAt)) {
        void fetchAccessStatus();
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [moderationStatus]);

  const handleContinueAsGuest = () => {
    sound.playClick();
    cookieService.setGuestMode(true);
    setIsGuest(true);
    setShowAccountSetup(false);
    setUsernameError(null);
    setWindows((prev) =>
      prev.filter(
        (w) =>
          w.appId !== 'browser' &&
          w.appId !== 'messages' &&
          w.appId !== 'weather' &&
          w.appId !== 'admindash'
      )
    );
    setApps(appRegistry.getInstalledApps(false, true));
    void syncPersonalTelemetry({ incrementVisit: true, username: 'Guest' });
    openWelcomeIfNeeded();
    notify('Entered Guest Mode (Local features only — resets at midnight)', 'info');
  };

  const handleConfirmOneTimeUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingUsername) return;

    // Ensure user had not previously chosen a username locally
    const existingLocal = cookieService.getChosenUsername();
    if (existingLocal) {
      setChosenUsername(existingLocal);
      setUsernameError(null);
      return;
    }

    const validation = validateUsernameCandidate(usernameInput);
    if (!validation.ok) {
      setUsernameError(validation.error);
      return;
    }

    setIsSavingUsername(true);
    setUsernameError(null);
    try {
      const clientId = cookieService.getClientId() || '';
      const res = await fetch('/api/identity/username', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: validation.username, clientId }),
      });
      const data = await res.json().catch(() => ({}));

      if (res.status === 409 && data?.existing) {
        // Server confirmed user previously chose a username — restore it instead of setting a second one
        const restored = cookieService.syncChosenUsernameFromServer(String(data.existing));
        setChosenUsername(restored);
        notify(`Restored your previously chosen username: ${restored}`, 'info');
        openWelcomeIfNeeded();
        return;
      }

      if (!res.ok) {
        setUsernameError(data?.error || 'Could not save username. Please try again.');
        return;
      }

      const saved = cookieService.setChosenUsernameOnce(validation.username);
      if (!saved.ok) {
        if (saved.existing) {
          setChosenUsername(saved.existing);
          openWelcomeIfNeeded();
          return;
        }
        setUsernameError(saved.error);
        return;
      }

      sound.playNotification();
      cookieService.setGuestMode(false);
      setIsGuest(false);
      setShowAccountSetup(false);
      setChosenUsername(saved.username);
      setApps(appRegistry.getInstalledApps(isAdmin, false));
      if (data?.moderation) {
        applyModerationSnapshot(data.moderation);
      } else {
        void fetchAccessStatus();
      }
      void syncPersonalTelemetry({ incrementVisit: true, username: saved.username });
      void syncGlobalUserToFirestoreClient({
        clientId: cookieService.getOrCreateClientId(),
        username: saved.username,
        isGuest: false,
        isAdmin,
        platform: navigator.platform || '',
        language: navigator.language || '',
        visitCount: 1,
      }).catch(() => {});
      notify(`Username "${saved.username}" locked permanently in cookie`, 'success');
      openWelcomeIfNeeded(data?.moderation || null);
    } catch {
      const saved = cookieService.setChosenUsernameOnce(validation.username);
      if (saved.ok) {
        sound.playNotification();
        cookieService.setGuestMode(false);
        setIsGuest(false);
        setShowAccountSetup(false);
        setChosenUsername(saved.username);
        setApps(appRegistry.getInstalledApps(isAdmin, false));
        openWelcomeIfNeeded();
      } else {
        setUsernameError(saved.error);
      }
    } finally {
      setIsSavingUsername(false);
    }
  };

  const notify = React.useCallback((message: string, type: 'info' | 'success' | 'warning' = 'info') => {
    const id = `notif-${Date.now()}`;
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const newNotif: SystemNotification = {
      id,
      title: 'NovaOS System',
      message,
      timestamp: timeStr,
      type,
    };
    setNotifications((prev) => [newNotif, ...prev.slice(0, 15)]);
    setToast({ id, message, type });
    setTimeout(() => {
      setToast((cur) => (cur?.id === id ? null : cur));
    }, 3500);
  }, []);
  notifyRef.current = notify;

  useEffect(() => {
    void verifyFirestoreConnection();
    const unsubFbAuth = onFirebaseAuthChange((fbUser) => {
      if (!fbUser || !fbUser.emailVerified) return;
      const uname = cookieService.getChosenUsername() || (cookieService.isGuestMode() ? 'Guest' : '');
      if (!uname) return;
      void syncGlobalUserToFirestoreClient({
        clientId: cookieService.getOrCreateClientId(),
        username: uname,
        isGuest: cookieService.isGuestMode(),
        isAdmin: localStorage.getItem('novaos_messages_admin') === 'true',
        platform: navigator.platform || '',
        language: navigator.language || '',
      }).catch(() => {});
    });
    return () => unsubFbAuth();
  }, []);

  useEffect(() => {
    if (!chosenUsername) return;
    void syncGlobalUserToFirestoreClient({
      clientId: cookieService.getOrCreateClientId(),
      username: chosenUsername,
      isGuest: false,
      isAdmin,
      platform: navigator.platform || '',
      language: navigator.language || '',
    }).catch(() => {});
  }, [chosenUsername, isAdmin]);

  const bringToFront = (id: string) => {
    const newZ = highestZIndex + 1;
    setHighestZIndex(newZ);
    setActiveWindowId(id);
    setWindows((prev) =>
      prev.map((w) => (w.id === id ? { ...w, zIndex: newZ, minimized: false } : w))
    );
  };

  const openAppRef = React.useRef<(appId: AppId, initialData?: any) => void>(() => {});

  const openApp = (appId: AppId, initialData?: any) => {
    if (isHardLockedOut) {
      notify('BLOCKED. Website and app access are locked.', 'info');
      return;
    }
    if (isSoftBlockedVisible) {
      setIsStartMenuOpen(false);
      setShowSoftAppealModal(true);
      notify('BLOCKED. App usage is disabled while your account is blocked.', 'info');
      return;
    }
    if (isUsernameLockedOut) {
      setIsStartMenuOpen(false);
      notify('BLOCKED. Choose a compliant username before using apps.', 'info');
      return;
    }
    if (effectiveBlockedApps.includes(appId)) {
      setIsStartMenuOpen(false);
      setShowPartialAppealModal(true);
      const blockedMeta = appRegistry.getApp(appId);
      notify(
        `BLOCKED. ${blockedMeta?.name || appId} has been restricted by an Administrator.`,
        'info'
      );
      return;
    }
    if (
      isGuest &&
      (appId === 'browser' ||
        appId === 'messages' ||
        appId === 'weather' ||
        appId === 'flights' ||
        appId === 'admindash')
    ) {
      notify('Guest Mode: Only local features are allowed. Register a username for online apps.', 'info');
      return;
    }
    if (appId === 'admindash') {
      let currentAdmin = isAdmin;
      try {
        currentAdmin = currentAdmin || localStorage.getItem('novaos_messages_admin') === 'true';
      } catch {}
      if (!currentAdmin) {
        notify('Administrator rights required (unlock via Settings > Admin Settings > Bureaucrat Settings)', 'info');
        return;
      }
    }
    sound.playWindowOpen();
    setIsStartMenuOpen(false);

    // If already open, bring to front
    const existing = windows.find((w) => w.appId === appId);
    if (existing && !initialData) {
      bringToFront(existing.id);
      return;
    }
    if (existing && appId === 'settings' && initialData?.tab) {
      bringToFront(existing.id);
      window.dispatchEvent(
        new CustomEvent('novaos:settings-tab', { detail: { tab: initialData.tab } })
      );
      return;
    }
    if (existing && appId === 'admindash' && initialData?.section) {
      bringToFront(existing.id);
      window.dispatchEvent(
        new CustomEvent('novaos:admindash-section', { detail: { section: initialData.section } })
      );
      return;
    }

    const appMeta = appRegistry.getApp(appId);
    const winId = `win-${appId}-${Date.now()}`;
    const newZ = highestZIndex + 1;
    setHighestZIndex(newZ);

    const defaultWidth =
      appId === 'calc'
        ? 320
        : appId === 'minesweeper'
        ? 360
        : appId === 'notes'
        ? 380
        : appId === 'tetris'
        ? 480
        : appId === 'sysmon'
        ? 560
        : appId === 'synth'
        ? 640
        : appId === 'bitlife'
        ? 580
        : appId === 'chess'
        ? 780
        : appId === 'weather'
        ? 580
        : appId === 'terminal'
        ? 560
        : appId === 'files' || appId === 'settings'
        ? 620
        : appId === 'music'
        ? 660
        : appId === 'fileshare'
        ? 680
        : appId === 'flights'
        ? 960
        : appId === 'shop'
        ? 1060
        : appId === 'citations'
        ? 1020
        : appId === 'suggestions'
        ? 980
        : appId === 'admindash'
        ? 880
        : 660;

    const defaultHeight =
      appId === 'calc'
        ? 440
        : appId === 'minesweeper'
        ? 420
        : appId === 'notes'
        ? 380
        : appId === 'tetris'
        ? 540
        : appId === 'sysmon'
        ? 400
        : appId === 'synth'
        ? 420
        : appId === 'bitlife'
        ? 460
        : appId === 'chess'
        ? 560
        : appId === 'weather'
        ? 420
        : appId === 'terminal'
        ? 380
        : appId === 'files' || appId === 'settings'
        ? 420
        : appId === 'music'
        ? 440
        : appId === 'fileshare'
        ? 450
        : appId === 'flights'
        ? 600
        : appId === 'shop'
        ? 660
        : appId === 'citations'
        ? 640
        : appId === 'suggestions'
        ? 620
        : appId === 'admindash'
        ? 580
        : 460;

    const screenW = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const screenH = typeof window !== 'undefined' ? window.innerHeight : 800;
    const availH = Math.max(240, screenH - 48);

    const w = Math.min(defaultWidth, Math.max(300, screenW - 48));
    const h = Math.min(defaultHeight, Math.max(220, availH - 36));

    const newWindow: WindowInstance = {
      id: winId,
      appId,
      title: initialData?.title || appMeta?.name || 'Application',
      iconName: appMeta?.icon || 'FileText',
      x: Math.max(16, Math.round((screenW - w) / 2)),
      y: Math.max(18, Math.round((availH - h) / 2)),
      width: w,
      height: h,
      minimized: false,
      maximized: false,
      zIndex: newZ,
      initialData,
    };

    setWindows((prev) => [...prev, newWindow]);
    setActiveWindowId(winId);
    notify(`Opened ${appMeta?.name || appId}`, 'info');
  };

  openAppRef.current = openApp;

  useEffect(() => {
    const onOpenLegal = () => {
      openAppRef.current('settings', { tab: 'legal' });
    };
    const onOpenAppEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ appId?: AppId; initialData?: any }>).detail;
      if (detail?.appId) {
        openAppRef.current(detail.appId, detail.initialData);
      }
    };
    const syncAdminState = (nextAdmin: boolean) => {
      setIsAdmin(nextAdmin);
      const guestActive = cookieService.isGuestMode();
      setApps(appRegistry.getInstalledApps(nextAdmin && !guestActive, guestActive));
      if (!nextAdmin) {
        setWindows((prev) => prev.filter((w) => w.appId !== 'admindash'));
      }
    };
    const onAdminGranted = () => syncAdminState(true);
    const onAdminMode = (e: Event) => {
      const detail = (e as CustomEvent<{ enabled?: boolean }>).detail;
      const enabled = detail && typeof detail.enabled === 'boolean' ? detail.enabled : true;
      syncAdminState(enabled);
    };
    const onStorageSync = () => {
      try {
        syncAdminState(localStorage.getItem('novaos_messages_admin') === 'true');
      } catch {
        syncAdminState(false);
      }
    };
    const onSudoCloseAll = () => {
      setWindows([]);
      setActiveWindowId(null);
    };
    const onSudoSetTheme = (e: Event) => {
      const detail = (e as CustomEvent<{ theme?: 'dark' | 'light' }>).detail;
      if (detail?.theme === 'dark' || detail?.theme === 'light') {
        setTheme(detail.theme);
      }
    };
    const onLogout = (e: Event) => {
      sound.playClick();
      const midnight = Boolean((e as CustomEvent<{ midnight?: boolean }>)?.detail?.midnight);
      setChosenUsername(null);
      setIsGuest(false);
      setShowAccountSetup(true);
      setWindows([]);
      setActiveWindowId(null);
      setIsStartMenuOpen(false);
      setApps(appRegistry.getInstalledApps(false, false));
      notify(
        midnight
          ? 'Midnight reset: guest accounts deleted and session logged out.'
          : 'Logged out of NovaOS session.',
        'info'
      );
      signOutFirebaseVault().catch(() => {});
    };

    const runMidnightCheck = () => {
      if (cookieService.hasCrossedMidnight()) {
        cookieService.performMidnightReset();
      }
    };

    const onMidnightRollover = () => {
      cookieService.performMidnightReset();
    };

    const msUntilMidnight = () => {
      const now = new Date();
      const next = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1,
        0,
        0,
        0,
        150
      );
      return Math.max(1000, next.getTime() - now.getTime());
    };

    let midnightTimer: number | null = null;
    const scheduleMidnight = () => {
      if (midnightTimer !== null) window.clearTimeout(midnightTimer);
      midnightTimer = window.setTimeout(() => {
        cookieService.performMidnightReset();
        scheduleMidnight();
      }, msUntilMidnight());
    };
    scheduleMidnight();
    const midnightInterval = window.setInterval(runMidnightCheck, 30_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') runMidnightCheck();
    };
    const onUsernameChanged = (e: Event) => {
      const newName = (e as CustomEvent<string>).detail;
      if (newName) {
        setChosenUsername(newName);
        setApps(appRegistry.getInstalledApps(isAdmin, false));
        notify(`Username updated: ${newName}`, 'info');
      }
    };
    const onUsernameRevoked = () => {
      setChosenUsername(null);
      setShowAccountSetup(true);
      setWindows([]);
      setActiveWindowId(null);
    };

    const onAccountDeleted = () => {
      setChosenUsername(null);
      setIsGuest(false);
      setIsAdmin(false);
      setShowAccountSetup(true);
      setWindows([]);
      setActiveWindowId(null);
      setIsStartMenuOpen(false);
      setModerationStatus(null);
      setApps(appRegistry.getInstalledApps(false, false));
      notifyRef.current('Your account was deleted by an Administrator.', 'info');
      signOutFirebaseVault().catch(() => {});
    };

    window.addEventListener('novaos:open-legal', onOpenLegal);
    window.addEventListener('novaos:open-app', onOpenAppEvent);
    window.addEventListener('novaos:admin-granted', onAdminGranted);
    window.addEventListener('app:admin-mode', onAdminMode);
    window.addEventListener('storage', onStorageSync);
    window.addEventListener('novaos:sudo-close-all', onSudoCloseAll);
    window.addEventListener('novaos:sudo-set-theme', onSudoSetTheme);
    window.addEventListener('novaos:logout', onLogout);
    window.addEventListener('novaos:midnight-rollover', onMidnightRollover);
    window.addEventListener('focus', runMidnightCheck);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('novaos:username-changed', onUsernameChanged);
    window.addEventListener('novaos:username-revoked', onUsernameRevoked);
    window.addEventListener('novaos:account-deleted', onAccountDeleted);
    return () => {
      if (midnightTimer !== null) window.clearTimeout(midnightTimer);
      window.clearInterval(midnightInterval);
      window.removeEventListener('novaos:open-legal', onOpenLegal);
      window.removeEventListener('novaos:open-app', onOpenAppEvent);
      window.removeEventListener('novaos:admin-granted', onAdminGranted);
      window.removeEventListener('app:admin-mode', onAdminMode);
      window.removeEventListener('storage', onStorageSync);
      window.removeEventListener('novaos:sudo-close-all', onSudoCloseAll);
      window.removeEventListener('novaos:sudo-set-theme', onSudoSetTheme);
      window.removeEventListener('novaos:logout', onLogout);
      window.removeEventListener('novaos:midnight-rollover', onMidnightRollover);
      window.removeEventListener('focus', runMidnightCheck);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('novaos:username-changed', onUsernameChanged);
      window.removeEventListener('novaos:username-revoked', onUsernameRevoked);
      window.removeEventListener('novaos:account-deleted', onAccountDeleted);
    };
  }, []);

  const closeWindow = (id: string) => {
    sound.playClick();
    setWindows((prev) => prev.filter((w) => w.id !== id));
    if (activeWindowId === id) {
      const remaining = windows.filter((w) => w.id !== id);
      if (remaining.length > 0) {
        setActiveWindowId(remaining[remaining.length - 1].id);
      } else {
        setActiveWindowId(null);
      }
    }
  };

  const toggleMinimize = (id: string) => {
    sound.playMinimize();
    setWindows((prev) =>
      prev.map((w) => {
        if (w.id === id) {
          const isMin = !w.minimized;
          if (isMin && activeWindowId === id) {
            setActiveWindowId(null);
          }
          return { ...w, minimized: isMin };
        }
        return w;
      })
    );
  };

  const toggleMaximize = (id: string) => {
    sound.playClick();
    setWindows((prev) =>
      prev.map((w) => (w.id === id ? { ...w, maximized: !w.maximized } : w))
    );
  };

  const updateWindowPosition = (id: string, x: number, y: number) => {
    setWindows((prev) => prev.map((w) => (w.id === id ? { ...w, x, y } : w)));
  };

  const updateWindowSize = (id: string, width: number, height: number) => {
    setWindows((prev) => prev.map((w) => (w.id === id ? { ...w, width, height } : w)));
  };

  const handleOpenFile = (file: FileItem) => {
    if (isAppUsageBlocked) {
      if (isSoftBlockedVisible) setShowSoftAppealModal(true);
      notify('BLOCKED. App usage is disabled while your account is blocked.', 'info');
      return;
    }
    if (file.type === 'doc') {
      openApp('writer', { fileId: file.id, title: file.name, body: file.content?.body });
    } else if (file.type === 'slide') {
      openApp('slides', {
        fileId: file.id,
        title: file.name,
        slides: file.content?.slides,
        theme: file.content?.theme,
      });
    } else if (file.type === 'sheet') {
      openApp('sheets', { fileId: file.id, title: file.name, cells: file.content?.cells });
    } else if (file.type === 'code') {
      openApp('code', { fileId: file.id, title: file.name, files: file.content?.files });
    }
  };

  const handleNewDocument = (type: 'doc' | 'sheet' | 'slide' | 'code') => {
    if (isAppUsageBlocked) {
      if (isSoftBlockedVisible) setShowSoftAppealModal(true);
      notify('BLOCKED. App usage is disabled while your account is blocked.', 'info');
      return;
    }
    sound.playClick();
    if (type === 'doc') openApp('writer', { title: 'Untitled Document.doc', body: '<h1>New Document</h1><p>Start writing here...</p>' });
    if (type === 'sheet') openApp('sheets', { title: 'Untitled Spreadsheet.sheet', cells: {} });
    if (type === 'slide') openApp('slides', { title: 'New Presentation.slide' });
    if (type === 'code') openApp('code', { title: 'untitled_project.html' });
  };

  const handleRestartOS = () => {
    sound.playNotification();
    setWindows([]);
    setActiveWindowId(null);
    notify('Rebooted NovaOS desktop', 'info');
  };

  const renderAppContent = (win: WindowInstance) => {
    switch (win.appId) {
      case 'writer':
        return <WordProcessor initialData={win.initialData} onNotify={notify} />;
      case 'slides':
        return <SlidesEditor initialData={win.initialData} onNotify={notify} />;
      case 'sheets':
        return <SpreadsheetEditor initialData={win.initialData} onNotify={notify} />;
      case 'browser':
        return <WebBrowser onNotify={notify} />;
      case 'messages':
        return <MessagesApp onNotify={notify} />;
      case 'code':
        return <CodeStudio initialData={win.initialData} onNotify={notify} />;
      case 'store':
        return (
          <AppStore
            onOpenApp={(id) => openApp(id)}
            onNotify={notify}
            onRefreshApps={() => setApps(appRegistry.getInstalledApps(isAdmin && !isGuest, isGuest))}
            isGuest={isGuest}
          />
        );
      case 'files':
        return <FileExplorer onOpenFile={handleOpenFile} onNotify={notify} />;
      case 'terminal':
        return <TerminalApp onNotify={notify} onSetTheme={(t) => setTheme(t)} isGuest={isGuest} />;
      case 'settings':
        return (
          <SettingsApp
            initialTab={win.initialData?.tab}
            currentWallpaper={wallpaper}
            onSelectWallpaper={(wp) => setWallpaper(wp)}
            theme={theme}
            onToggleTheme={(t) => setTheme(t)}
            soundEnabled={soundEnabled}
            onToggleSound={(en) => {
              setSoundEnabled(en);
              sound.setEnabled(en);
            }}
            onNotify={notify}
            isGuest={isGuest}
            onOpenAccountSetup={() => setShowAccountSetup(true)}
          />
        );
      case 'calc':
        return <CalculatorApp />;
      case 'paint':
        return <PaintApp />;
      case 'synth':
        return <SynthApp />;
      case 'minesweeper':
        return <MinesweeperApp />;
      case 'notes':
        return <NotesApp />;
      case 'sysmon':
        return <SystemMonitorApp />;
      case 'tetris':
        return <TetrisApp />;
      case 'bitlife':
        return <BitLifeApp />;
      case 'chess':
        return <ChessApp />;
      case 'weather':
        return <WeatherApp onNotify={notify} />;
      case 'music':
        return <MusicApp initialData={win.initialData} onNotify={notify} isGuest={isGuest} />;
      case 'fileshare':
        return (
          <FirestoreErrorBoundary>
            <FileShareApp
              onNotify={notify}
              onOpenMusicTrack={(track) => {
                openApp('music', {
                  id: track.id,
                  title: track.title,
                  artist: track.artist,
                  trackUrl: track.url,
                  sizeLabel: track.sizeLabel,
                });
                window.dispatchEvent(new CustomEvent('novaos:music-play-track', { detail: track }));
              }}
            />
          </FirestoreErrorBoundary>
        );
      case 'flights':
        return <FlightScheduleApp onNotify={notify} />;
      case 'shop':
        return (
          <ShopApp
            onNotify={notify}
            onOpenAdminShop={() => openApp('admindash', { section: 'shop' })}
          />
        );
      case 'citations':
        return (
          <CitationsApp
            onNotify={notify}
            onOpenInWriter={(title, body) => openApp('writer', { title, body })}
          />
        );
      case 'markdown':
        return <MarkdownApp onNotify={notify} />;
      case 'pomodoro':
        return <PomodoroApp onNotify={notify} />;
      case 'palette':
        return <PaletteApp onNotify={notify} />;
      case 'snake':
        return <SnakeApp onNotify={notify} />;
      case 'suggestions':
        return <GlobalSuggestionsApp onNotify={notify} />;
      case 'admindash':
        return (
          <AdminDashboardApp
            onNotify={notify}
            initialSection={win.initialData?.section}
          />
        );
      default:
        return <div className="p-4 text-xs text-slate-400">Application not loaded</div>;
    }
  };

  const handleAdminBlockRecovery = async (blockId: string | undefined, passcode: string): Promise<boolean> => {
    if (!blockId) return false;
    try {
      const res = await fetch('/api/moderation/admin-recover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-novaos-admin': 'true',
        },
        body: JSON.stringify({
          blockId,
          passcode,
          revokedBy: chosenUsername || 'Administrator',
        }),
      });
      if (!res.ok) return false;
      const st = await fetchAccessStatus();
      if (st) applyModerationSnapshot(st);
      return true;
    } catch {
      return false;
    }
  };

  if (isHardLockedOut && moderationStatus?.hardBlocked) {
    const hardBlockId = moderationStatus.hardBlocked.id;
    return (
      <div
        ref={appRootRef}
        id="novaos-root"
        data-theme={theme}
        className={`fixed inset-0 w-full h-full overflow-hidden overscroll-none bg-slate-950 ${theme}`}
      >
        <BlockedLockoutOverlay
          block={moderationStatus.hardBlocked}
          nowTs={moderationNowTs}
          mode="full-lockout"
          isAdminSession={isAdmin}
          onRefreshStatus={async () => {
            const st = await fetchAccessStatus();
            if (st) applyModerationSnapshot(st);
          }}
          onAdminRecovery={
            isAdmin
              ? (passcode) => handleAdminBlockRecovery(hardBlockId, passcode)
              : undefined
          }
        />
      </div>
    );
  }

  return (
    <div
      ref={appRootRef}
      id="novaos-root"
      data-theme={theme}
      className={`fixed inset-0 w-full h-full overflow-hidden overscroll-none ${theme}`}
    >
      <Desktop
        wallpaper={wallpaper}
        apps={apps}
        onOpenApp={openApp}
        onNewDocument={handleNewDocument}
        blockedApps={effectiveBlockedApps}
      >
        {/* Render Floating Windows (strictly unmounted when app usage is blocked) */}
        {!isAppUsageBlocked &&
          windows.map((win) => (
            <WindowFrame
              key={win.id}
              window={win}
              isActive={activeWindowId === win.id}
              onFocus={bringToFront}
              onClose={closeWindow}
              onMinimize={toggleMinimize}
              onToggleMaximize={toggleMaximize}
              onUpdatePosition={updateWindowPosition}
              onUpdateSize={updateWindowSize}
            >
              {renderAppContent(win)}
            </WindowFrame>
          ))}
      </Desktop>

      {/* Start Menu (disabled when app usage is blocked) */}
      {isStartMenuOpen && !isAppUsageBlocked && (
        <StartMenu
          apps={apps}
          onOpenApp={openApp}
          onCloseMenu={() => setIsStartMenuOpen(false)}
          onRestartOS={handleRestartOS}
          onLogOut={() => cookieService.logout()}
          isGuest={isGuest}
          onOpenAccountSetup={() => setShowAccountSetup(true)}
          blockedApps={effectiveBlockedApps}
        />
      )}

      {/* Fixed OS Taskbar */}
      <Taskbar
        windows={isAppUsageBlocked ? [] : windows}
        activeWindowId={isAppUsageBlocked ? null : activeWindowId}
        onFocusWindow={bringToFront}
        onToggleMinimize={toggleMinimize}
        onOpenApp={openApp}
        isStartMenuOpen={isAppUsageBlocked ? false : isStartMenuOpen}
        onToggleStartMenu={() => {
          if (isAppUsageBlocked) {
            if (isSoftBlockedVisible) setShowSoftAppealModal(true);
            notify('BLOCKED. App usage is disabled while your account is blocked.', 'info');
            return;
          }
          setIsStartMenuOpen(!isStartMenuOpen);
        }}
        theme={theme}
        onToggleTheme={(t) => setTheme(t)}
        soundEnabled={soundEnabled}
        onToggleSound={(en) => {
          setSoundEnabled(en);
          sound.setEnabled(en);
        }}
        notifications={notifications}
        onClearNotifications={() => setNotifications([])}
        isAdmin={isAdmin && !isGuest}
        isGuest={isGuest}
        onOpenAccountSetup={() => setShowAccountSetup(true)}
        blockedApps={effectiveBlockedApps}
      />

      {/* System Toast Notification */}
      {toast && !showPanicCover && (
        <div className="fixed top-5 right-5 z-50 animate-in slide-in-from-top-4 duration-200">
          <div className="bg-slate-900/95 backdrop-blur-xl border border-slate-700/80 rounded-xl shadow-2xl p-3 px-4 flex items-center gap-3 text-xs text-white max-w-sm">
            <div
              className={`w-2 h-2 rounded-full shrink-0 ${
                toast.type === 'success'
                  ? 'bg-emerald-400 ring-4 ring-emerald-500/20'
                  : toast.type === 'warning'
                  ? 'bg-amber-400 ring-4 ring-amber-500/20'
                  : 'bg-blue-400 ring-4 ring-blue-500/20'
              }`}
            />
            <span className="font-medium">{toast.message}</span>
          </div>
        </div>
      )}

      {/* Global Panic Cover Screen (Shift+Esc / F9 / Cover Button — disabled when blocked) */}
      {showPanicCover && !isAppUsageBlocked && (
        <div className="fixed inset-0 z-[9999] bg-[#f8f9fa] text-[#202124] flex flex-col select-text font-sans">
          {/* Authentic Google Docs Header */}
          <div className="bg-white border-b border-[#e0e0e0] px-4 py-2 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded flex items-center justify-center bg-[#4285F4]/10">
                <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6z" />
                  <path fill="#A1C2FA" d="M14 2v6h6z" />
                  <path fill="#fff" d="M8 12h8v1.5H8zm0 3h8v1.5H8zm0 3h5v1.5H8z" />
                </svg>
              </div>
              <div>
                <div className="flex items-center gap-3">
                  <span className="text-[17px] font-normal text-[#202124] leading-tight">
                    HIST-214 Research Paper — Literature Review Draft
                  </span>
                  <span className="text-[11px] text-[#5f6368]">Saved to Drive</span>
                </div>
                <div className="flex items-center gap-3.5 text-[13px] text-[#3c4043] mt-0.5">
                  <span>File</span>
                  <span>Edit</span>
                  <span>View</span>
                  <span>Insert</span>
                  <span>Format</span>
                  <span>Tools</span>
                  <span>Extensions</span>
                  <span>Help</span>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowPanicCover(false)}
              className="px-4 py-1.5 rounded-full bg-[#c2e7ff] text-[#001d35] text-[13px] font-medium whitespace-nowrap"
              title="Share settings (Shift+Esc to restore workspace)"
            >
              Share
            </button>
          </div>

          {/* Formatting Bar */}
          <div className="mx-4 my-2 px-4 py-1.5 rounded-full bg-[#edf2fa] flex items-center gap-4 text-[12px] text-[#444746]">
            <span>100%</span>
            <span className="text-[#c4c7c5]">|</span>
            <span>Normal text</span>
            <span className="text-[#c4c7c5]">|</span>
            <span>Times New Roman</span>
            <span className="text-[#c4c7c5]">|</span>
            <span>12</span>
            <span className="text-[#c4c7c5]">|</span>
            <span className="font-bold">B</span>
            <span className="italic">I</span>
            <span className="underline">U</span>
          </div>

          {/* Main Document Body */}
          <div className="flex-1 overflow-y-auto flex justify-center py-6 px-4">
            <div className="w-60 hidden lg:block pr-6 pt-2 text-[12px] text-[#5f6368] space-y-2.5 shrink-0">
              <div className="font-semibold text-[#1f1f1f] text-[13px] pb-1 border-b border-[#e0e0e0]">
                Document tabs
              </div>
              <div className="font-medium text-[#0b57d0] bg-[#e8f0fe] px-2.5 py-1.5 rounded-full">
                I. Historiographical Scope
              </div>
              <div className="px-2.5 py-1">II. Maritime Trade Networks</div>
              <div className="px-2.5 py-1">III. Primary Archival Records</div>
              <div className="px-2.5 py-1">IV. Synthesis & Citations</div>
            </div>

            <div className="w-full max-w-[780px] bg-white border border-[#e0e0e0] shadow-sm min-h-[780px] p-14 md:p-20 font-serif text-[#202124] leading-7 space-y-5">
              <div className="text-[13px] text-[#444746] space-y-0.5 mb-6">
                <div>HIST-214 · Seminar in Modern Economic History</div>
                <div>Working Draft · Updated November 2026</div>
              </div>
              <h1 className="text-xl font-bold text-center pb-2">
                Trans-Pacific Shipping Infrastructure and Early Twentieth-Century Commodity Flows
              </h1>
              <p className="text-[15px] indent-8 text-justify">
                Previous scholarship examining Pacific port modernization during the interwar period has focused primarily on aggregate tonnage statistics rather than scheduling coordination across regional clearinghouses. By comparing harbor authority ledgers with consular dispatch summaries, a clearer picture emerges of how telegraph rate adjustments compressed voyage turnaround windows between Honolulu, Yokohama, and San Francisco.
              </p>
              <p className="text-[15px] indent-8 text-justify">
                Notably, municipal bond issues between 1919 and 1928 funded mechanized cold-storage berths prior to major steamship hull expansions, suggesting that port-side logistics anticipated rather than merely reacted to agricultural export volume. Primary manifest sample Series B indicates a 14.2% reduction in anchorage dwell time once standardized customs pre-clearance forms were adopted across principal treaty ports.
              </p>
              <textarea
                defaultValue="Section 2 outline note: Contrast Pier 8 cold-storage capacity figures with 1924 Chamber of Commerce annual report tables (pp. 41-48) before finalizing footnote 12."
                className="w-full min-h-[160px] resize-none border-0 outline-none text-[15px] font-serif leading-7 text-[#202124] bg-transparent"
              />
            </div>
          </div>

          {/* Subtle discrete restore trigger */}
          <button
            type="button"
            onClick={() => setShowPanicCover(false)}
            className="fixed bottom-3 right-4 px-2.5 py-1 rounded text-[11px] text-[#5f6368] hover:text-[#202124] hover:bg-black/5 transition-colors"
            title="Restore workspace (Shift+Esc)"
          >
            Draft saved
          </button>
        </div>
      )}

      {/* IT Quarantine Tarpit Lockscreen (Armed exclusively from unlocked Admin Settings) */}
      {itHellHoleTrapProfile && (
        <ItHellHoleOverlay
          profileId={itHellHoleTrapProfile}
          adminPasscode={ADMIN_REENTRY_PASSCODE}
          onExit={() => setItHellHoleTrapProfile(null)}
        />
      )}

      {/* Soft Block Persistent Warning Banner */}
      {isSoftBlockedVisible && moderationStatus?.softBlocked && !isHardLockedOut && (
        <div className="fixed top-2 left-1/2 -translate-x-1/2 z-[45] max-w-3xl w-[calc(100%-2rem)] bg-amber-950/95 border border-amber-500/60 backdrop-blur-md rounded-xl px-4 py-2 shadow-2xl flex flex-wrap items-center justify-between gap-3 text-xs text-amber-100">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
            <div className="min-w-0 truncate">
              <strong className="text-amber-300 uppercase tracking-wide text-[10px] mr-1.5">
                BLOCKED (Apps Disabled):
              </strong>
              <span>{moderationStatus.softBlocked.reason}</span>
            </div>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-amber-300">
              <Clock className="w-3.5 h-3.5" />
              <span>
                {moderationStatus.softBlocked.durationMode === 'indefinite'
                  ? 'Indefinite'
                  : formatBlockRemaining(moderationStatus.softBlocked.expiresAt, moderationNowTs)}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setShowSoftAppealModal(true)}
              className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/50 text-[11px] font-semibold text-amber-100 whitespace-nowrap transition-colors"
            >
              Submit an Unblock Request
            </button>
          </div>
        </div>
      )}

      {/* Partial Block Persistent Restriction Banner */}
      {isPartialBlockedVisible &&
        moderationStatus?.partialBlocked &&
        !isHardLockedOut &&
        !isSoftBlockedVisible && (
          <div className="fixed top-2 left-1/2 -translate-x-1/2 z-[45] max-w-3xl w-[calc(100%-2rem)] bg-cyan-950/95 border border-cyan-500/60 backdrop-blur-md rounded-xl px-4 py-2 shadow-2xl flex flex-wrap items-center justify-between gap-3 text-xs text-cyan-100">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <ShieldOff className="w-4 h-4 text-cyan-400 shrink-0" />
              <div className="min-w-0 truncate">
                <strong className="text-cyan-300 uppercase tracking-wide text-[10px] mr-1.5">
                  PARTIAL BLOCK:
                </strong>
                <span>{moderationStatus.partialBlocked.reason}</span>
                {(effectiveBlockedApps.length > 0 || effectiveBlockedCapabilities.length > 0) && (
                  <span className="ml-2 text-[11px] text-cyan-300/90 font-mono">
                    (
                    {[
                      effectiveBlockedApps.length > 0
                        ? `${effectiveBlockedApps.length} app${effectiveBlockedApps.length === 1 ? '' : 's'}`
                        : null,
                      effectiveBlockedCapabilities.length > 0
                        ? effectiveBlockedCapabilities
                            .map((c) => PARTIAL_CAPABILITY_META[c]?.label || c)
                            .join(', ')
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    )
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-amber-300">
                <Clock className="w-3.5 h-3.5" />
                <span>
                  {moderationStatus.partialBlocked.durationMode === 'indefinite'
                    ? 'Indefinite'
                    : formatBlockRemaining(moderationStatus.partialBlocked.expiresAt, moderationNowTs)}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setShowPartialAppealModal(true)}
                className="px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/50 text-[11px] font-semibold text-cyan-100 whitespace-nowrap transition-colors"
              >
                View / Appeal
              </button>
            </div>
          </div>
        )}

      {/* Partial Block Appeal Modal */}
      {isPartialBlockedVisible &&
        showPartialAppealModal &&
        moderationStatus?.partialBlocked &&
        !isHardLockedOut &&
        !isSoftBlockedVisible && (
          <BlockedLockoutOverlay
            block={moderationStatus.partialBlocked}
            nowTs={moderationNowTs}
            mode="appeal-modal"
            isAdminSession={isAdmin}
            onCloseModal={() => setShowPartialAppealModal(false)}
            onAdminRecovery={
              isAdmin
                ? async (passcode) => {
                    const ok = await handleAdminBlockRecovery(
                      moderationStatus.partialBlocked?.id,
                      passcode
                    );
                    if (ok) setShowPartialAppealModal(false);
                    return ok;
                  }
                : undefined
            }
            onRefreshStatus={async () => {
              const st = await fetchAccessStatus();
              if (st) {
                applyModerationSnapshot(st);
                if (!st.partialBlocked) setShowPartialAppealModal(false);
              }
            }}
          />
        )}

      {/* Soft Block Unblock Request Modal */}
      {isSoftBlockedVisible &&
        showSoftAppealModal &&
        moderationStatus?.softBlocked &&
        !isHardLockedOut && (
          <BlockedLockoutOverlay
            block={moderationStatus.softBlocked}
            nowTs={moderationNowTs}
            mode="appeal-modal"
            isAdminSession={isAdmin}
            onCloseModal={() => setShowSoftAppealModal(false)}
            onAdminRecovery={
              isAdmin
                ? async (passcode) => {
                    const ok = await handleAdminBlockRecovery(
                      moderationStatus.softBlocked?.id,
                      passcode
                    );
                    if (ok) setShowSoftAppealModal(false);
                    return ok;
                  }
                : undefined
            }
            onRefreshStatus={async () => {
              const st = await fetchAccessStatus();
              if (st) {
                applyModerationSnapshot(st);
                if (!st.softBlocked) setShowSoftAppealModal(false);
              }
            }}
          />
        )}

      {/* Live Administrator Notice Modal */}
      {adminNoticeModal && !showPanicCover && (
        <div
          className="fixed inset-0 z-[260] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-slate-900 border border-sky-500/60 rounded-2xl shadow-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/40 flex items-center justify-center text-sky-400 shrink-0">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-sky-400">
                    System Broadcast
                  </div>
                  <h3 className="text-sm font-bold text-white">Message from Administrator</h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAdminNoticeModal(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
                aria-label="Close administrator notice"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 text-xs text-slate-100 leading-relaxed whitespace-pre-wrap">
              {adminNoticeModal.message}
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Sent by Administrator</span>
              <button
                type="button"
                onClick={() => setAdminNoticeModal(null)}
                className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white transition-colors"
              >
                Acknowledge
              </button>
            </div>
          </div>
        </div>
      )}

      {/* One-Time Username Selection Modal (Allows continuing as Local-Only Guest OR locking a permanent username) */}
      {cookiesConsent !== null &&
        usernameChecked &&
        !chosenUsername &&
        (!isGuest || showAccountSetup) &&
        !isHardLockedOut &&
        !showPanicCover && (
          <div className="fixed inset-0 z-[120] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl p-6 space-y-5">
              <div className="flex items-start gap-3.5">
                <div
                  className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border ${
                    isUsernameLockedOut
                      ? 'bg-rose-500/15 border-rose-500/30 text-rose-400'
                      : 'bg-sky-500/15 border-sky-500/30 text-sky-400'
                  }`}
                >
                  {isUsernameLockedOut ? (
                    <ShieldAlert className="w-6 h-6" />
                  ) : (
                    <UserCheck className="w-6 h-6" />
                  )}
                </div>
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-white">
                      {isUsernameLockedOut
                        ? 'Username Policy Violation'
                        : 'Enter NovaOS'}
                    </h2>
                    <span
                      className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${
                        isUsernameLockedOut
                          ? 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                          : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                      }`}
                    >
                      {isUsernameLockedOut
                        ? 'RENAME REQUIRED'
                        : 'ACCOUNT OR GUEST'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {isUsernameLockedOut
                      ? 'Your previous username was flagged by an administrator. Choose a compliant replacement username or wait for any timed penalty to expire.'
                      : 'Lock a permanent one-time username for full features, or enter as a Guest with offline local apps only.'}
                  </p>
                </div>
              </div>

              {isUsernameLockedOut && moderationStatus && (
                <div className="rounded-xl bg-rose-950/60 border border-rose-500/40 p-3.5 text-xs text-rose-100 space-y-1.5">
                  <div className="font-semibold text-rose-300 flex items-center justify-between gap-2">
                    <span>Violation Reason</span>
                    {moderationStatus.usernameViolation && (
                      <span className="font-mono text-[11px] text-amber-300">
                        {moderationStatus.usernameViolation.durationMode === 'indefinite'
                          ? 'Rename Required'
                          : `Locked · ${formatBlockRemaining(moderationStatus.usernameViolation.expiresAt, moderationNowTs)}`}
                      </span>
                    )}
                  </div>
                  <p className="text-rose-200 leading-relaxed">
                    {moderationStatus.usernameViolation?.reason ||
                      moderationStatus.usernameRuleViolation?.reason ||
                      'Username violates NovaOS naming guidelines.'}
                  </p>
                </div>
              )}

              {isUsernameLockedOut &&
              moderationStatus?.usernameViolation?.durationMode === 'timed' &&
              moderationStatus.usernameViolation.expiresAt ? (
                <div className="space-y-3">
                  <div className="rounded-xl bg-slate-950 border border-slate-800 p-3.5 text-xs text-slate-300 space-y-1">
                    <div className="font-semibold text-white">
                      Custom Username Selection Suspended
                    </div>
                    <div className="text-slate-400">
                      Time remaining:{' '}
                      <span className="font-mono font-bold text-amber-300">
                        {formatBlockRemaining(
                          moderationStatus.usernameViolation.expiresAt,
                          moderationNowTs
                        )}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      sound.playClick();
                      setDismissedTimedRenameId(moderationStatus.usernameViolation?.id || null);
                      handleContinueAsGuest();
                    }}
                    className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-semibold transition-colors"
                  >
                    Continue with Temporary Local Session Until Expiry
                  </button>
                </div>
              ) : (
                <form onSubmit={handleConfirmOneTimeUsername} className="space-y-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="novaos-onetime-username"
                      className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
                    >
                      {isUsernameLockedOut
                        ? 'New Compliant Username'
                        : 'Permanent Username (Full Access)'}
                    </label>
                    <div className="relative">
                      <input
                        id="novaos-onetime-username"
                        type="text"
                        value={usernameInput}
                        onChange={(e) => {
                          setUsernameInput(e.target.value);
                          if (usernameError) setUsernameError(null);
                        }}
                        maxLength={24}
                        autoFocus
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="e.g. Alex Chen"
                        className={`w-full pl-3.5 pr-9 py-2.5 bg-slate-950 border rounded-xl text-sm text-white outline-none transition-colors font-mono ${
                          usernameError
                            ? 'border-rose-500 focus:border-rose-500'
                            : 'border-slate-700 focus:border-sky-500'
                        }`}
                      />
                      <Lock className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2" />
                    </div>
                    {usernameError ? (
                      <p className="text-xs text-rose-400 font-medium" role="alert">
                        {usernameError}
                      </p>
                    ) : (
                      <p className="text-[11px] text-slate-500">
                        3–24 characters · Letters, numbers, spaces, dots (.), underscores (_), or hyphens (-).
                      </p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <button
                      type="submit"
                      disabled={isSavingUsername}
                      className="w-full py-2.5 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-bold transition-colors shadow-lg shadow-sky-950/40"
                    >
                      {isSavingUsername
                        ? 'Locking Username Cookie...'
                        : isUsernameLockedOut
                          ? 'Apply New Username & Unlock'
                          : 'Lock Username & Enter NovaOS'}
                    </button>

                    {!isUsernameLockedOut && (
                      <>
                        <button
                          type="button"
                          onClick={handleContinueAsGuest}
                          className="w-full py-2 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold transition-colors"
                        >
                          {showAccountSetup
                            ? 'Stay in Guest Mode (Local Features Only)'
                            : 'Continue as Guest (Local Features Only)'}
                        </button>
                        <p className="text-[10px] text-slate-400 text-center">
                          Guest Mode runs offline local apps only — online browser, chat, weather, and cloud sharing are disabled.
                        </p>
                      </>
                    )}
                  </div>
                </form>
              )}

              <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
                <span className="flex items-center gap-1">
                  <Scale className="w-3 h-3 text-sky-400 shrink-0" />
                  <span>© 2026 NovaOS · All Rights Reserved · Settings → Legal</span>
                </span>
                <a
                  href={`mailto:${LEGAL_REDIRECT_EMAIL}?subject=${encodeURIComponent('[NovaOS Legal] Inquiry')}`}
                  className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 underline font-mono"
                >
                  <Mail className="w-3 h-3" />
                  <span>{LEGAL_REDIRECT_EMAIL}</span>
                </a>
              </div>
            </div>
          </div>
        )}

      {/* Strictly One-Time Cookies & Location Prompts (Location skipped for offline Guest sessions) */}
      {!showPanicCover && !isHardLockedOut && (
        <PermissionPrompts
          showCookiesPrompt={cookiesConsent === null}
          showLocationPrompt={
            cookiesConsent !== null &&
            usernameChecked &&
            !isGuest &&
            Boolean(chosenUsername) &&
            locationConsent === null
          }
          isBlockingOverlay={usernameChecked && !chosenUsername && !isGuest}
          onRespondCookies={handleRespondCookies}
          onRespondLocation={handleRespondLocation}
          onOpenPrivacyPolicy={() => openApp('settings', { tab: 'legal' })}
        />
      )}
    </div>
  );
}
