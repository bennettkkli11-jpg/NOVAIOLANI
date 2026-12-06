import React, { useState } from 'react';
import {
  Search,
  Power,
  RotateCcw,
  Sparkles,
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
  CloudSun,
  MessageSquare,
  Disc3,
  Share2,
  Scale,
  ShieldCheck,
  Plane,
  Store,
  BookOpen,
  Lightbulb,
  LogOut,
  Lock,
  Crown,
} from 'lucide-react';
import { AppMetadata, AppId } from '../../types/os';
import { fileSystem } from '../../services/fileSystem';
import { cookieService } from '../../services/cookieService';
import { sound } from '../../services/sound';

interface StartMenuProps {
  apps: AppMetadata[];
  blockedApps?: string[];
  onOpenApp: (id: AppId) => void;
  onCloseMenu: () => void;
  onRestartOS: () => void;
  onLogOut?: () => void;
  isGuest?: boolean;
  onOpenAccountSetup?: () => void;
}

const ICON_MAP: Record<string, React.FC<{ className?: string }>> = {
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
};

export const StartMenu: React.FC<StartMenuProps> = ({
  apps,
  blockedApps = [],
  onOpenApp,
  onCloseMenu,
  onRestartOS,
  onLogOut,
  isGuest = false,
  onOpenAccountSetup,
}) => {
  const [search, setSearch] = useState('');
  const [username, setUsername] = useState<string>(
    () => (isGuest ? 'Guest' : cookieService.getChosenUsername() || 'Nova User')
  );
  const recentFiles = fileSystem.getFiles().slice(0, 4);

  React.useEffect(() => {
    const sync = () => setUsername(cookieService.getChosenUsername() || 'Nova User');
    window.addEventListener('novaos:username-changed', sync);
    return () => window.removeEventListener('novaos:username-changed', sync);
  }, []);

  const filteredApps = apps.filter((a) =>
    a.name.toLowerCase().includes(search.toLowerCase()) ||
    a.category.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="absolute bottom-14 left-3 w-96 bg-white/95 dark:bg-slate-950/95 backdrop-blur-xl border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-4 text-slate-900 dark:text-slate-100 flex flex-col z-50 animate-in fade-in slide-in-from-bottom-2 duration-150"
    >
      {/* Search Input */}
      <div className="relative mb-4">
        <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          placeholder="Search apps, tools, and files..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 focus:border-blue-500 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-slate-200 outline-none transition-colors"
          autoFocus
        />
      </div>

      {/* Pinned Applications Grid */}
      <div className="mb-4">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2.5 px-1">
          Pinned Applications
        </div>
        <div className="grid grid-cols-4 gap-2 max-h-56 overflow-y-auto pr-1">
          {filteredApps.map((app) => {
            const IconComp = ICON_MAP[app.icon] || FileText;
            const isBlocked = blockedApps.includes(app.id);
            return (
              <button
                key={app.id}
                onClick={() => {
                  sound.playWindowOpen();
                  onOpenApp(app.id);
                  onCloseMenu();
                }}
                title={isBlocked ? `${app.name} (Restricted by Administrator)` : app.name}
                className={`flex flex-col items-center justify-center p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-900/80 transition-colors group text-center ${
                  isBlocked ? 'opacity-55' : ''
                }`}
              >
                <div className="relative w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-900 group-hover:bg-slate-200 dark:group-hover:bg-slate-800 border border-slate-200 dark:border-slate-800 flex items-center justify-center text-blue-500 dark:text-blue-400 group-hover:scale-105 transition-transform mb-1.5 shadow-sm">
                  <IconComp className="w-5 h-5" />
                  {isBlocked && (
                    <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-rose-600 border border-white dark:border-slate-950 flex items-center justify-center text-white">
                      <Lock className="w-2 h-2" />
                    </span>
                  )}
                </div>
                <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300 truncate w-full">{app.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Recent Files Section */}
      {!search && recentFiles.length > 0 && (
        <div className="pt-3 border-t border-slate-200 dark:border-slate-900 mb-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2 px-1">
            Recent Work
          </div>
          <div className="space-y-1">
            {recentFiles.map((rf) => (
              <div
                key={rf.id}
                onClick={() => {
                  sound.playWindowOpen();
                  // open matching app
                  const targetApp: AppId =
                    rf.type === 'doc'
                      ? 'writer'
                      : rf.type === 'slide'
                      ? 'slides'
                      : rf.type === 'sheet'
                      ? 'sheets'
                      : 'code';
                  onOpenApp(targetApp);
                  onCloseMenu();
                }}
                className="flex items-center justify-between p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-900 cursor-pointer text-xs transition-colors"
              >
                <span className="text-slate-700 dark:text-slate-300 font-medium truncate max-w-[200px]">{rf.name}</span>
                <span className="text-[10px] text-slate-500 font-mono">{rf.updatedAt}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Bottom User Bar */}
      <div className="pt-3 border-t border-slate-200 dark:border-slate-900 flex items-center justify-between px-1">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs shrink-0 border ${
              isGuest
                ? 'bg-amber-500/20 border-amber-500/40 text-amber-600 dark:text-amber-300'
                : 'bg-blue-600/20 dark:bg-blue-600/30 border-blue-500/50 text-blue-600 dark:text-blue-300'
            }`}
          >
            {isGuest ? 'G' : username.slice(0, 1).toUpperCase()}
          </div>
          <div className="text-left min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
              {isGuest ? 'Guest (Local Only)' : username}
            </div>
            <div className="text-[10px] text-slate-500 truncate">
              {isGuest ? 'Online features disabled' : `${username.toLowerCase()}@novaos-workstation`}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isGuest && onOpenAccountSetup && (
            <button
              type="button"
              onClick={() => {
                sound.playClick();
                onOpenAccountSetup();
                onCloseMenu();
              }}
              className="px-2 py-1 rounded-lg bg-sky-600/15 dark:bg-sky-600/20 hover:bg-sky-600/25 dark:hover:bg-sky-600/30 border border-sky-500/40 text-[10px] font-semibold text-sky-700 dark:text-sky-300 whitespace-nowrap"
              title="Lock a permanent username to unlock online features"
            >
              Register
            </button>
          )}
          <button
            onClick={() => {
              sound.playClick();
              window.dispatchEvent(new CustomEvent('novaos:open-legal'));
              onCloseMenu();
            }}
            title="Legal Policies & Contact (Settings)"
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-900 text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-300 transition-colors"
          >
            <Scale className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              sound.playClick();
              onRestartOS();
              onCloseMenu();
            }}
            title="Reboot NovaOS"
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-900 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              sound.playClick();
              if (onLogOut) onLogOut();
              else cookieService.logout();
              onCloseMenu();
            }}
            title="Log Out of NovaOS Session"
            className="p-2 rounded-lg hover:bg-rose-500/15 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
