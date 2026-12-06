import React, { useState, useEffect } from 'react';
import {
  FileText,
  Presentation,
  Table,
  Globe,
  Code2,
  ShoppingBag,
  Folder,
  Terminal,
  Settings,
  Calculator,
  Palette,
  Music,
  Bomb,
  StickyNote,
  Activity,
  Heart,
  Gamepad2,
  Wifi,
  Volume2,
  VolumeX,
  Battery,
  Bell,
  Sun,
  Moon,
  Calendar as CalendarIcon,
  CloudSun,
  MessageSquare,
  Disc3,
  Share2,
  ShieldCheck,
  Plane,
  Store,
  BookOpen,
  Lightbulb,
  Crown,
  Lock,
} from 'lucide-react';
import { WindowInstance, AppId, SystemNotification } from '../../types/os';
import { sound } from '../../services/sound';
import { weatherService, WeatherData } from '../../services/weatherService';
import { toggleThemeMode } from '../../services/themeService';

interface TaskbarProps {
  windows: WindowInstance[];
  activeWindowId: string | null;
  onFocusWindow: (id: string) => void;
  onToggleMinimize: (id: string) => void;
  onOpenApp: (id: AppId) => void;
  blockedApps?: string[];
  isStartMenuOpen: boolean;
  onToggleStartMenu: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: (t: 'dark' | 'light') => void;
  soundEnabled: boolean;
  onToggleSound: (enabled: boolean) => void;
  notifications: SystemNotification[];
  onClearNotifications: () => void;
  isAdmin?: boolean;
  isGuest?: boolean;
  onOpenAccountSetup?: () => void;
}

const ICON_MAP: Record<string, React.FC<{ className?: string }>> = {
  writer: FileText,
  slides: Presentation,
  sheets: Table,
  browser: Globe,
  code: Code2,
  store: ShoppingBag,
  files: Folder,
  terminal: Terminal,
  settings: Settings,
  calc: Calculator,
  paint: Palette,
  synth: Music,
  minesweeper: Bomb,
  notes: StickyNote,
  sysmon: Activity,
  bitlife: Heart,
  chess: Crown,
  tetris: Gamepad2,
  weather: CloudSun,
  messages: MessageSquare,
  music: Disc3,
  fileshare: Share2,
  flights: Plane,
  shop: Store,
  citations: BookOpen,
  suggestions: Lightbulb,
  admindash: ShieldCheck,
};

export const Taskbar: React.FC<TaskbarProps> = ({
  windows,
  activeWindowId,
  onFocusWindow,
  onToggleMinimize,
  onOpenApp,
  blockedApps = [],
  isStartMenuOpen,
  onToggleStartMenu,
  theme,
  onToggleTheme,
  soundEnabled,
  onToggleSound,
  notifications,
  onClearNotifications,
  isAdmin = false,
  isGuest = false,
  onOpenAccountSetup,
}) => {
  const [currentTime, setCurrentTime] = useState('');
  const [currentDate, setCurrentDate] = useState('');
  const [isTrayOpen, setIsTrayOpen] = useState(false);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [volume, setVolume] = useState(70);
  const [taskbarWeather, setTaskbarWeather] = useState<WeatherData | null>(null);

  useEffect(() => {
    if (isGuest) {
      setTaskbarWeather(null);
      return;
    }
    weatherService.getWeather().then((data) => setTaskbarWeather(data)).catch(() => {});
  }, [isGuest]);

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTime(
        now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      );
      setCurrentDate(
        now.toLocaleDateString([], { month: 'short', day: 'numeric', weekday: 'short' })
      );
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  const handleTaskbarTabClick = (win: WindowInstance) => {
    sound.playClick();
    if (activeWindowId === win.id && !win.minimized) {
      onToggleMinimize(win.id);
    } else {
      onFocusWindow(win.id);
    }
  };

  return (
    <>
      {/* Bottom Fixed Taskbar Bar */}
      <div
        onClick={() => {
          setIsTrayOpen(false);
          setIsCalendarOpen(false);
          setIsNotificationsOpen(false);
        }}
        className="fixed bottom-0 inset-x-0 h-12 bg-white/85 dark:bg-slate-950/85 backdrop-blur-xl border-t border-slate-200/90 dark:border-slate-800/80 px-3 flex items-center justify-between z-40 select-none shadow-2xl transition-colors"
      >
        {/* Left: Start Button + Pinned Quick Launch Apps */}
        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
          <button
            onClick={() => {
              sound.playClick();
              onToggleStartMenu();
            }}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-xl font-bold text-xs transition-all ${
              isStartMenuOpen
                ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/25 scale-102'
                : 'hover:bg-slate-200/80 dark:hover:bg-slate-900 text-slate-800 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white'
            }`}
          >
            {/* Custom Nova Logo */}
            <div className="w-5 h-5 rounded-lg bg-gradient-to-tr from-blue-600 to-cyan-400 flex items-center justify-center shadow-sm">
              <div className="w-2 h-2 rounded-full bg-white" />
            </div>
            <span className="font-semibold tracking-tight">NovaOS</span>
          </button>

          <div className="h-5 w-[1px] bg-slate-300 dark:bg-slate-800 mx-1 hidden sm:block" />

          {/* Quick Launch Icons */}
          <div className="flex items-center gap-1">
            {[
              { id: 'writer', title: 'Nova Writer', icon: FileText, color: 'text-blue-400', onlineOnly: false },
              { id: 'slides', title: 'Nova Slides', icon: Presentation, color: 'text-amber-400', onlineOnly: false },
              { id: 'sheets', title: 'Nova Sheets', icon: Table, color: 'text-emerald-400', onlineOnly: false },
              { id: 'browser', title: 'Nova Surf', icon: Globe, color: 'text-cyan-400', onlineOnly: true },
              { id: 'messages', title: 'Nova Messages', icon: MessageSquare, color: 'text-sky-400', onlineOnly: true },
              { id: 'code', title: 'CodeCraft IDE', icon: Code2, color: 'text-purple-400', onlineOnly: false },
              { id: 'music', title: 'Nova Music', icon: Disc3, color: 'text-emerald-400', onlineOnly: false },
              { id: 'fileshare', title: 'Nova Share', icon: Share2, color: 'text-indigo-400', onlineOnly: false },
              { id: 'flights', title: 'Flight Terminal', icon: Plane, color: 'text-amber-400', onlineOnly: true },
              { id: 'shop', title: 'Shop', icon: Store, color: 'text-[#A78BFA]', onlineOnly: false },
              { id: 'citations', title: 'MLA 9 Citations', icon: BookOpen, color: 'text-indigo-400', onlineOnly: false },
              { id: 'suggestions', title: 'Global Suggestions', icon: Lightbulb, color: 'text-sky-400', onlineOnly: false },
              { id: 'tetris', title: 'Tetris Classic', icon: Gamepad2, color: 'text-red-400', onlineOnly: false },
              { id: 'bitlife', title: 'BitLife Iolani', icon: Heart, color: 'text-pink-400', onlineOnly: false },
              { id: 'chess', title: 'Chess AI', icon: Crown, color: 'text-amber-400', onlineOnly: false },
              { id: 'store', title: 'NovaStore', icon: ShoppingBag, color: 'text-pink-400', onlineOnly: false },
              ...(isAdmin && !isGuest
                ? [{ id: 'admindash', title: 'Admin Dashboard', icon: ShieldCheck, color: 'text-amber-400', onlineOnly: false }]
                : []),
            ]
              .filter((app) => !isGuest || !app.onlineOnly)
              .map((app) => {
              const Icon = app.icon;
              const isBlocked = blockedApps.includes(app.id);
              return (
                <button
                  key={app.id}
                  onClick={() => {
                    sound.playWindowOpen();
                    onOpenApp(app.id as AppId);
                  }}
                  title={isBlocked ? `${app.title} (Restricted by Administrator)` : app.title}
                  className={`relative p-1.5 rounded-xl hover:bg-slate-200/80 dark:hover:bg-slate-900/90 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white transition-all hover:scale-110 active:scale-95 ${
                    isBlocked ? 'opacity-45' : ''
                  }`}
                >
                  <Icon className={`w-4 h-4 ${app.color}`} />
                  {isBlocked && (
                    <Lock className="w-2.5 h-2.5 text-rose-400 absolute -top-0.5 -right-0.5" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Center: Open Window Tabs */}
        <div className="flex-1 flex items-center justify-center gap-1.5 px-4 overflow-x-auto max-w-2xl mx-auto">
          {windows.map((win) => {
            const IconComp = ICON_MAP[win.appId] || FileText;
            const isActive = activeWindowId === win.id && !win.minimized;

            return (
              <button
                key={win.id}
                onClick={(e) => {
                  e.stopPropagation();
                  handleTaskbarTabClick(win);
                }}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs max-w-[180px] transition-all relative ${
                  isActive
                    ? 'bg-slate-200/90 dark:bg-slate-800/90 text-slate-950 dark:text-white border border-slate-300 dark:border-slate-700/80 shadow-md font-medium'
                    : win.minimized
                    ? 'bg-slate-100/60 dark:bg-slate-950/50 text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-900/60 hover:text-slate-800 dark:hover:text-slate-300'
                    : 'bg-slate-100/80 dark:bg-slate-900/60 text-slate-700 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-800/60 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                <IconComp className="w-4 h-4 text-blue-500 dark:text-blue-400 shrink-0" />
                <span className="truncate">{win.title}</span>
                {/* Active Indicator dot */}
                <div
                  className={`absolute bottom-0 left-1/2 -translate-x-1/2 w-4 h-0.5 rounded-full transition-all ${
                    isActive ? 'bg-blue-500' : 'bg-slate-400/50 dark:bg-slate-600/40'
                  }`}
                />
              </button>
            );
          })}
        </div>

        {/* Right: System Tray & Clock */}
        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          {/* Global Theme Toggle (Dark / Light root CSS context) */}
          <button
            type="button"
            data-testid="taskbar-theme-toggle"
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-pressed={theme === 'light'}
            onClick={() => {
              sound.playClick();
              onToggleTheme(toggleThemeMode(theme));
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100/80 hover:bg-slate-200/90 dark:bg-slate-900/80 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 transition-colors shrink-0"
            title={theme === 'dark' ? 'Dark Mode active — click for Light Mode' : 'Light Mode active — click for Dark Mode'}
          >
            {theme === 'dark' ? (
              <Moon className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            ) : (
              <Sun className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            )}
            <span className="hidden lg:inline text-[11px] font-medium capitalize">{theme}</span>
          </button>

          {/* Notifications Trigger */}
          <button
            onClick={() => {
              sound.playClick();
              setIsNotificationsOpen(!isNotificationsOpen);
              setIsTrayOpen(false);
              setIsCalendarOpen(false);
            }}
            className="p-2 rounded-lg hover:bg-slate-200/80 dark:hover:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-slate-100 relative transition-colors"
            title="Notifications"
          >
            <Bell className="w-3.5 h-3.5" />
            {notifications.length > 0 && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-blue-500 ring-2 ring-white dark:ring-slate-950" />
            )}
          </button>

          {/* Quick Settings Control Center Trigger */}
          <button
            onClick={() => {
              sound.playClick();
              setIsTrayOpen(!isTrayOpen);
              setIsCalendarOpen(false);
              setIsNotificationsOpen(false);
            }}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl hover:bg-slate-200/80 dark:hover:bg-slate-900 text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white transition-colors"
          >
            <Wifi className="w-3.5 h-3.5" />
            {soundEnabled ? (
              <Volume2 className="w-3.5 h-3.5" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-slate-500" />
            )}
            <Battery className="w-3.5 h-3.5" />
          </button>

          {/* Live Location Weather Badge (hidden in Guest Local Mode) */}
          {isGuest ? (
            <button
              type="button"
              onClick={() => {
                sound.playClick();
                onOpenAccountSetup?.();
              }}
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-xl hover:bg-slate-200/80 dark:hover:bg-slate-900 text-amber-600 dark:text-amber-300 hover:text-amber-700 dark:hover:text-amber-200 transition-colors text-[11px] font-mono"
              title="Guest Mode (Local features only) — Click to register a username and unlock online features"
            >
              <span>Local Guest</span>
            </button>
          ) : (
            <button
              onClick={() => {
                sound.playWindowOpen();
                onOpenApp('weather');
              }}
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-xl hover:bg-slate-200/80 dark:hover:bg-slate-900 text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white transition-colors text-xs font-mono group"
              title={taskbarWeather ? `${taskbarWeather.city}: ${taskbarWeather.condition}` : 'Local Weather'}
            >
              <CloudSun className="w-4 h-4 text-cyan-500 dark:text-cyan-400 group-hover:scale-110 transition-transform" />
              <span className="font-semibold text-slate-900 dark:text-slate-200">{taskbarWeather ? `${taskbarWeather.tempF}°` : '--°'}</span>
              <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[80px] hidden md:inline">
                {taskbarWeather ? taskbarWeather.city : 'Weather'}
              </span>
            </button>
          )}

          {/* Clock & Date */}
          <button
            onClick={() => {
              sound.playClick();
              setIsCalendarOpen(!isCalendarOpen);
              setIsTrayOpen(false);
              setIsNotificationsOpen(false);
            }}
            className="flex flex-col items-end px-2.5 py-1 rounded-xl hover:bg-slate-200/80 dark:hover:bg-slate-900 text-slate-800 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white transition-colors font-mono"
          >
            <span className="text-xs font-semibold leading-tight">{currentTime}</span>
            <span className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">{currentDate}</span>
          </button>
        </div>
      </div>

      {/* QUICK SETTINGS CONTROL CENTER FLYOUT */}
      {isTrayOpen && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed bottom-14 right-3 w-80 bg-white/95 dark:bg-slate-950/95 backdrop-blur-xl border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-4 text-slate-900 dark:text-slate-100 z-50 animate-in fade-in slide-in-from-bottom-2 duration-150 space-y-4"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Control Center</span>
            <span className={`text-[11px] font-mono ${isGuest ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
              {isGuest ? 'Local Only (Guest)' : 'Connected'}
            </span>
          </div>

          {/* Quick Toggles Grid */}
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => {
                sound.playClick();
                onToggleSound(!soundEnabled);
              }}
              className={`p-3 rounded-xl border flex items-center gap-2.5 transition-colors ${
                soundEnabled
                  ? 'bg-blue-500/15 dark:bg-blue-600/30 border-blue-500 text-blue-900 dark:text-white'
                  : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4 text-blue-500 dark:text-blue-400" /> : <VolumeX className="w-4 h-4 text-slate-500" />}
              <span className="text-xs font-medium">{soundEnabled ? 'Sound On' : 'Muted'}</span>
            </button>

            <button
              onClick={() => {
                sound.playClick();
                onToggleTheme(toggleThemeMode(theme));
              }}
              className="p-3 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 flex items-center gap-2.5 text-slate-800 dark:text-slate-200 transition-colors"
            >
              {theme === 'dark' ? <Moon className="w-4 h-4 text-blue-400" /> : <Sun className="w-4 h-4 text-amber-500" />}
              <span className="text-xs font-medium capitalize">{theme} Mode</span>
            </button>
          </div>

          {/* Volume Slider */}
          <div className="space-y-1.5 bg-slate-100/90 dark:bg-slate-900/80 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
              <span className="flex items-center gap-1.5">
                <Volume2 className="w-3.5 h-3.5" /> Output Volume
              </span>
              <span className="font-mono text-slate-800 dark:text-slate-300">{volume}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              value={volume}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10);
                setVolume(val);
                sound.setVolume(val / 100);
              }}
              className="w-full h-1.5 bg-slate-300 dark:bg-slate-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
            />
          </div>

          <div className="text-[11px] text-slate-500 flex items-center justify-between pt-1">
            <span>Battery: 100% · AC Power</span>
            <button
              onClick={() => {
                onOpenApp('settings');
                setIsTrayOpen(false);
              }}
              className="text-blue-600 dark:text-blue-400 hover:underline"
            >
              All Settings →
            </button>
          </div>
        </div>
      )}

      {/* CALENDAR FLYOUT */}
      {isCalendarOpen && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed bottom-14 right-3 w-72 bg-white/95 dark:bg-slate-950/95 backdrop-blur-xl border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-4 text-slate-900 dark:text-slate-100 z-50 animate-in fade-in slide-in-from-bottom-2 duration-150"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-slate-900 dark:text-white">November 2026</span>
            <span className="text-[11px] text-blue-600 dark:text-blue-400 font-mono">{currentTime}</span>
          </div>

          {/* Mini Calendar Grid */}
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-slate-500 mb-2">
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
              <div key={i} className="font-semibold">{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-xs">
            {Array.from({ length: 30 }, (_, i) => {
              const day = i + 1;
              const isToday = day === 6; // current mock date
              return (
                <div
                  key={day}
                  className={`py-1.5 rounded-lg font-mono text-[11px] ${
                    isToday
                      ? 'bg-blue-600 text-white font-bold'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900'
                  }`}
                >
                  {day}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* NOTIFICATIONS FLYOUT */}
      {isNotificationsOpen && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed bottom-14 right-3 w-80 bg-white/95 dark:bg-slate-950/95 backdrop-blur-xl border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-4 text-slate-900 dark:text-slate-100 z-50 animate-in fade-in slide-in-from-bottom-2 duration-150 space-y-3"
        >
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-900">
            <span className="text-xs font-semibold text-slate-900 dark:text-white">Notification Center</span>
            {notifications.length > 0 && (
              <button
                onClick={onClearNotifications}
                className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                Clear All
              </button>
            )}
          </div>

          {notifications.length === 0 ? (
            <div className="text-center py-6 text-slate-500 text-xs">No new notifications</div>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {notifications.map((n) => (
                <div key={n.id} className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
                  <div className="flex items-center justify-between text-[10px] text-slate-500 mb-0.5">
                    <span className="font-semibold text-blue-600 dark:text-blue-400">{n.title}</span>
                    <span className="font-mono">{n.timestamp}</span>
                  </div>
                  <div className="text-slate-700 dark:text-slate-300 leading-snug">{n.message}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
};
