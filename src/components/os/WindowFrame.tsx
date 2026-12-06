import React, { useState, useRef, useEffect } from 'react';
import { Minus, Square, Copy, X } from 'lucide-react';
import { WindowInstance } from '../../types/os';
import { sound } from '../../services/sound';

interface WindowFrameProps {
  window: WindowInstance;
  isActive: boolean;
  onFocus: (id: string) => void;
  onClose: (id: string) => void;
  onMinimize: (id: string) => void;
  onToggleMaximize: (id: string) => void;
  onUpdatePosition: (id: string, x: number, y: number) => void;
  onUpdateSize: (id: string, width: number, height: number) => void;
  children: React.ReactNode;
}

export const WindowFrame: React.FC<WindowFrameProps> = ({
  window: win,
  isActive,
  onFocus,
  onClose,
  onMinimize,
  onToggleMaximize,
  onUpdatePosition: _onUpdatePosition,
  onUpdateSize,
  children,
}) => {
  const [isResizing, setIsResizing] = useState(false);
  const [resizeStart, setResizeStart] = useState({ x: 0, y: 0, w: 0, h: 0 });

  // Focus only (window moving disabled)
  const handleMouseDownHeader = () => {
    onFocus(win.id);
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isResizing) {
        const deltaW = e.clientX - resizeStart.x;
        const deltaH = e.clientY - resizeStart.y;
        const newW = Math.max(300, Math.min(window.innerWidth - win.x, resizeStart.w + deltaW));
        const newH = Math.max(260, Math.min(window.innerHeight - win.y - 50, resizeStart.h + deltaH));
        onUpdateSize(win.id, newW, newH);
      }
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    if (isResizing) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
    }

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing, resizeStart, win.id, win.x, win.y, onUpdateSize]);

  const handleStartResize = (e: React.MouseEvent) => {
    e.stopPropagation();
    onFocus(win.id);
    setIsResizing(true);
    setResizeStart({
      x: e.clientX,
      y: e.clientY,
      w: win.width,
      h: win.height,
    });
  };

  if (win.minimized) {
    return null;
  }

  const style: React.CSSProperties = win.maximized
    ? {
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: 'calc(100% - 48px)', // taskbar height
        zIndex: win.zIndex,
      }
    : {
        position: 'absolute',
        top: `${win.y}px`,
        left: `${win.x}px`,
        width: `${win.width}px`,
        height: `${win.height}px`,
        zIndex: win.zIndex,
      };

  return (
    <div
      style={style}
      data-window-id={win.id}
      data-app-id={win.appId}
      onMouseDown={() => onFocus(win.id)}
      className={`pointer-events-auto flex flex-col overflow-hidden shadow-2xl transition-[shadow,border-color] duration-150 ${
        win.maximized ? 'rounded-none border-0' : 'rounded-xl border'
      } ${
        isActive
          ? 'border-slate-300 dark:border-slate-700/80 shadow-[0_20px_50px_rgba(0,0,0,0.28)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.65)] ring-1 ring-blue-500/20'
          : 'border-slate-200 dark:border-slate-800/60 shadow-[0_10px_30px_rgba(0,0,0,0.16)] dark:shadow-[0_10px_30px_rgba(0,0,0,0.4)] opacity-95'
      }`}
    >
      {/* Window Title Bar */}
      <div
        onMouseDown={handleMouseDownHeader}
        onDoubleClick={() => onToggleMaximize(win.id)}
        className={`flex items-center justify-between px-3.5 py-2 select-none cursor-default transition-colors ${
          isActive
            ? 'bg-white/95 dark:bg-slate-900/95 text-slate-900 dark:text-slate-100 backdrop-blur-md border-b border-slate-200 dark:border-slate-800'
            : 'bg-slate-100/90 dark:bg-slate-950/90 text-slate-500 dark:text-slate-400 backdrop-blur-md border-b border-slate-200 dark:border-slate-900'
        }`}
      >
        <div className="flex items-center gap-2 truncate">
          <span className="text-xs font-semibold tracking-tight truncate">{win.title}</span>
        </div>

        {/* Window Control Buttons */}
        <div className="flex items-center gap-1.5" onMouseDown={(e) => e.stopPropagation()}>
          <button
            onClick={() => onMinimize(win.id)}
            className="w-3.5 h-3.5 rounded-full bg-amber-500/80 hover:bg-amber-400 flex items-center justify-center text-slate-950 group transition-colors"
            title="Minimize"
          >
            <Minus className="w-2.5 h-2.5 opacity-0 group-hover:opacity-100 transition-opacity" />
          </button>
          <button
            onClick={() => onToggleMaximize(win.id)}
            className="w-3.5 h-3.5 rounded-full bg-emerald-500/80 hover:bg-emerald-400 flex items-center justify-center text-slate-950 group transition-colors"
            title={win.maximized ? 'Restore' : 'Maximize'}
          >
            {win.maximized ? (
              <Copy className="w-2 h-2 opacity-0 group-hover:opacity-100 transition-opacity" />
            ) : (
              <Square className="w-2 h-2 opacity-0 group-hover:opacity-100 transition-opacity" />
            )}
          </button>
          <button
            onClick={() => onClose(win.id)}
            className="w-3.5 h-3.5 rounded-full bg-red-500/80 hover:bg-red-400 flex items-center justify-center text-slate-950 group transition-colors"
            title="Close"
          >
            <X className="w-2.5 h-2.5 opacity-0 group-hover:opacity-100 transition-opacity stroke-[3]" />
          </button>
        </div>
      </div>

      {/* Window Body Container */}
      <div className="flex-1 overflow-hidden relative bg-slate-950 flex flex-col">
        {children}
      </div>

      {/* Resize Handle (Bottom Right Corner) */}
      {!win.maximized && (
        <div
          onMouseDown={handleStartResize}
          className="absolute bottom-0 right-0 w-4 h-4 cursor-se-resize z-20 flex items-center justify-center"
        >
          <div className="w-1.5 h-1.5 bg-slate-600/60 rounded-br-sm" />
        </div>
      )}
    </div>
  );
};
