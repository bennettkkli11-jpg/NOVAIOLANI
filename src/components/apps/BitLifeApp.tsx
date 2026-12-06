import React, { useState, useRef } from 'react';
import { RotateCw, ExternalLink, ShieldCheck, ArrowLeft, ArrowRight, Maximize2 } from 'lucide-react';
import { sound } from '../../services/sound';

export const BitLifeApp: React.FC = () => {
  const [reloadKey, setReloadKey] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const bitlifeUrl = 'https://bitlife-iolani.ai.studio';

  const handleReload = () => {
    sound.playClick();
    setIsLoading(true);
    setReloadKey((k) => k + 1);
  };

  return (
    <div className="flex flex-col h-full w-full bg-slate-950 text-slate-100 overflow-hidden select-none">
      {/* Top Application Bar */}
      <div className="flex items-center justify-between px-3 py-2 bg-slate-900 border-b border-slate-800 text-xs">
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 rounded-md bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold text-xs">
            B
          </div>
          <span className="font-semibold text-white tracking-tight">BitLife</span>
          <span className="text-slate-500">·</span>
          <span className="text-emerald-400 font-mono text-[11px] truncate max-w-[240px]">
            {bitlifeUrl}
          </span>
          <span className="flex items-center gap-1 text-[10px] text-slate-400 bg-slate-950 px-2 py-0.5 rounded-full border border-slate-800">
            <ShieldCheck className="w-3 h-3 text-emerald-400" /> Verbatim
          </span>
        </div>

        {/* Toolbar Controls */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={handleReload}
            title="Reload BitLife"
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-colors"
          >
            <RotateCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-emerald-400' : ''}`} />
          </button>
          <a
            href={bitlifeUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="Open in new browser tab"
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors"
          >
            <span>Open Tab</span>
            <ExternalLink className="w-3 h-3 text-blue-400" />
          </a>
        </div>
      </div>

      {/* Main Verbatim Applet Frame */}
      <div className="flex-1 relative bg-black">
        {isLoading && (
          <div className="absolute inset-0 bg-slate-950 flex flex-col items-center justify-center gap-3 z-10 text-slate-400">
            <div className="w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
            <div className="text-xs font-mono text-slate-300">Loading bitlife-iolani.ai.studio...</div>
          </div>
        )}

        <iframe
          key={reloadKey}
          ref={iframeRef}
          src={bitlifeUrl}
          title="BitLife Iolani Studio"
          onLoad={() => setIsLoading(false)}
          className="w-full h-full border-0 bg-white"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
        />
      </div>
    </div>
  );
};
