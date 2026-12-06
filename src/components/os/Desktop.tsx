import React, { useState, useRef } from 'react';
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
  Plus,
  RefreshCw,
  Image,
  CloudSun,
  MessageSquare,
  Disc3,
  Share2,
  ShieldCheck,
  Plane,
  Store,
  BookOpen,
  Lightbulb,
  Lock,
  Crown,
} from 'lucide-react';
import { AppMetadata, AppId } from '../../types/os';
import { sound } from '../../services/sound';

interface DesktopProps {
  wallpaper: string;
  apps: AppMetadata[];
  blockedApps?: string[];
  onOpenApp: (id: AppId, initialData?: any) => void;
  onNewDocument: (type: 'doc' | 'sheet' | 'slide' | 'code') => void;
  children?: React.ReactNode;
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

export const Desktop: React.FC<DesktopProps> = ({
  wallpaper,
  apps,
  blockedApps = [],
  onOpenApp,
  onNewDocument,
  children,
}) => {
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);

  // Selection box dragging
  const [selectionBox, setSelectionBox] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const isSelectingRef = useRef(false);

  const handleMouseDown = (e: React.MouseEvent) => {
    // Only left click on desktop background
    if (e.button === 0 && e.target === e.currentTarget) {
      setSelectedAppId(null);
      setContextMenu(null);
      isSelectingRef.current = true;
      setSelectionBox({
        x1: e.clientX,
        y1: e.clientY,
        x2: e.clientX,
        y2: e.clientY,
      });
    } else {
      setContextMenu(null);
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isSelectingRef.current && selectionBox) {
      setSelectionBox({
        ...selectionBox,
        x2: e.clientX,
        y2: e.clientY,
      });
    }
  };

  const handleMouseUp = () => {
    isSelectingRef.current = false;
    setSelectionBox(null);
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    sound.playClick();
    setContextMenu({
      x: Math.min(window.innerWidth - 220, e.clientX),
      y: Math.min(window.innerHeight - 260, e.clientY),
    });
  };

  const isGradient = wallpaper.startsWith('linear-gradient');

  return (
    <div
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onContextMenu={handleContextMenu}
      style={isGradient ? { background: wallpaper } : { backgroundImage: `url(${wallpaper})` }}
      className="relative w-full h-full overflow-hidden select-none bg-cover bg-center transition-[background-image] duration-300"
    >
      {/* Desktop App Icons Grid */}
      <div className="absolute top-4 left-4 grid grid-flow-col grid-rows-6 gap-y-3 gap-x-3 z-20 p-2">
        {apps.map((app) => {
          const IconComp = ICON_MAP[app.icon] || FileText;
          const isSelected = selectedAppId === app.id;
          const isBlocked = blockedApps.includes(app.id);

          return (
            <button
              key={app.id}
              onClick={(e) => {
                e.stopPropagation();
                sound.playWindowOpen();
                setSelectedAppId(app.id);
                onOpenApp(app.id);
              }}
              title={isBlocked ? `${app.name} (Restricted by Administrator)` : app.name}
              className={`flex flex-col items-center justify-center p-2 rounded-xl cursor-pointer w-22 text-center transition-all group ${
                isBlocked ? 'opacity-55' : ''
              } ${
                isSelected
                  ? 'bg-blue-600/35 border border-blue-400/60 backdrop-blur-xs shadow-lg'
                  : 'hover:bg-slate-900/60 border border-transparent hover:border-white/20'
              }`}
            >
              <div className="relative w-12 h-12 rounded-2xl bg-slate-950/80 backdrop-blur-md border border-white/20 flex items-center justify-center text-blue-400 group-hover:scale-105 group-hover:shadow-lg transition-all shadow-md group-active:scale-95">
                <IconComp className="w-6 h-6 drop-shadow-sm" />
                {isBlocked && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-600 border border-slate-950 flex items-center justify-center text-white shadow">
                    <Lock className="w-2.5 h-2.5" />
                  </span>
                )}
              </div>
              <span className="text-[11px] font-medium text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] mt-1.5 truncate w-full px-1">
                {app.name}
              </span>
            </button>
          );
        })}
      </div>

      {/* Marquee Selection Box */}
      {selectionBox && (
        <div
          style={{
            left: `${Math.min(selectionBox.x1, selectionBox.x2)}px`,
            top: `${Math.min(selectionBox.y1, selectionBox.y2)}px`,
            width: `${Math.abs(selectionBox.x2 - selectionBox.x1)}px`,
            height: `${Math.abs(selectionBox.y2 - selectionBox.y1)}px`,
          }}
          className="absolute border border-blue-400/80 bg-blue-500/20 rounded pointer-events-none z-20"
        />
      )}

      {/* Windows and Modal Overlays Container - Non-blocking pointer events */}
      <div className="absolute inset-0 pointer-events-none z-30 overflow-hidden">
        {children}
      </div>

      {/* Right Click Desktop Context Menu */}
      {contextMenu && (
        <div
          style={{ top: `${contextMenu.y}px`, left: `${contextMenu.x}px` }}
          onClick={(e) => e.stopPropagation()}
          className="fixed w-52 bg-slate-950/95 backdrop-blur-xl border border-slate-800 rounded-xl shadow-2xl p-1.5 text-xs text-slate-200 z-50 animate-in fade-in duration-100 space-y-0.5"
        >
          <div className="px-2 py-1 text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
            Quick Actions
          </div>
          <button
            onClick={() => {
              onNewDocument('doc');
              setContextMenu(null);
            }}
            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-900 flex items-center gap-2 transition-colors"
          >
            <FileText className="w-3.5 h-3.5 text-blue-400" />
            <span>New Word Document</span>
          </button>
          <button
            onClick={() => {
              onNewDocument('sheet');
              setContextMenu(null);
            }}
            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-900 flex items-center gap-2 transition-colors"
          >
            <Table className="w-3.5 h-3.5 text-emerald-400" />
            <span>New Spreadsheet</span>
          </button>
          <button
            onClick={() => {
              onNewDocument('slide');
              setContextMenu(null);
            }}
            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-900 flex items-center gap-2 transition-colors"
          >
            <Presentation className="w-3.5 h-3.5 text-amber-400" />
            <span>New Presentation</span>
          </button>
          <button
            onClick={() => {
              onNewDocument('code');
              setContextMenu(null);
            }}
            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-900 flex items-center gap-2 transition-colors"
          >
            <Code2 className="w-3.5 h-3.5 text-purple-400" />
            <span>New Code Script</span>
          </button>

          <div className="my-1 border-t border-slate-900" />

          <button
            onClick={() => {
              onOpenApp('terminal');
              setContextMenu(null);
            }}
            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-900 flex items-center gap-2 transition-colors"
          >
            <Terminal className="w-3.5 h-3.5 text-slate-400" />
            <span>Open Terminal Here</span>
          </button>

          <button
            onClick={() => {
              onOpenApp('settings');
              setContextMenu(null);
            }}
            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-900 flex items-center gap-2 transition-colors"
          >
            <Image className="w-3.5 h-3.5 text-slate-400" />
            <span>Change Wallpaper...</span>
          </button>
        </div>
      )}
    </div>
  );
};
