import React, { useState } from 'react';
import { Palette, Copy, Check, RefreshCw, Sparkles } from 'lucide-react';
import { sound } from '../../services/sound';

interface ColorSwatch {
  hex: string;
  name: string;
}

const PRESET_PALETTES: Array<{ name: string; colors: ColorSwatch[] }> = [
  {
    name: 'Neon Cyberpunk',
    colors: [
      { hex: '#0F172A', name: 'Slate Deep' },
      { hex: '#5433EB', name: 'Nova Indigo' },
      { hex: '#7C3AED', name: 'Electric Violet' },
      { hex: '#EC4899', name: 'Neon Pink' },
      { hex: '#38BDF8', name: 'Sky Cyan' },
    ],
  },
  {
    name: 'Sunset Horizon',
    colors: [
      { hex: '#1E1B4B', name: 'Midnight' },
      { hex: '#7C2D12', name: 'Burnt Sienna' },
      { hex: '#EA580C', name: 'Vivid Orange' },
      { hex: '#FACC15', name: 'Solar Gold' },
      { hex: '#FB7185', name: 'Rose Coral' },
    ],
  },
  {
    name: 'Emerald Forest',
    colors: [
      { hex: '#022C22', name: 'Deep Pine' },
      { hex: '#065F46', name: 'Forest Moss' },
      { hex: '#10B981', name: 'Emerald' },
      { hex: '#34D399', name: 'Mint Leaf' },
      { hex: '#A7F3D0', name: 'Pale Sage' },
    ],
  },
  {
    name: 'Minimalist Monolith',
    colors: [
      { hex: '#000000', name: 'Pure Black' },
      { hex: '#27272A', name: 'Zinc Charcoal' },
      { hex: '#71717A', name: 'Neutral Gray' },
      { hex: '#D4D4D8', name: 'Silver Mist' },
      { hex: '#FFFFFF', name: 'Pure White' },
    ],
  },
];

export const PaletteApp: React.FC<{ onNotify?: (msg: string, type?: 'info' | 'success' | 'warning') => void }> = ({ onNotify }) => {
  const [selectedPalette, setSelectedPalette] = useState(PRESET_PALETTES[0]);
  const [copiedHex, setCopiedHex] = useState<string | null>(null);

  const handleCopyHex = (hex: string) => {
    sound.playClick();
    try {
      navigator.clipboard.writeText(hex);
      setCopiedHex(hex);
      onNotify?.(`Copied ${hex} to clipboard`, 'success');
      setTimeout(() => setCopiedHex(null), 2000);
    } catch {
      onNotify?.('Copy failed', 'warning');
    }
  };

  const handleRandomize = () => {
    sound.playClick();
    const rand = PRESET_PALETTES[Math.floor(Math.random() * PRESET_PALETTES.length)];
    setSelectedPalette(rand);
  };

  return (
    <div className="flex flex-col h-full w-full bg-slate-950 text-slate-100 p-6 overflow-y-auto select-none">
      <div className="max-w-3xl mx-auto w-full space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 rounded-xl bg-pink-500/10 text-pink-400">
              <Palette className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-white">Color Palette Studio</h1>
              <p className="text-xs text-slate-400">Curated palettes for UI design, themes, and branding</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleRandomize}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-200 shadow transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5 text-pink-400" />
            <span>Random Palette</span>
          </button>
        </div>

        {/* Selected Palette Display */}
        <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-4 shadow-xl">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400" /> {selectedPalette.name}
            </h2>
            <span className="text-xs font-mono text-slate-400">5 Swatches</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            {selectedPalette.colors.map((c) => (
              <div
                key={c.hex}
                onClick={() => handleCopyHex(c.hex)}
                className="group relative flex flex-col h-40 rounded-2xl p-4 justify-between cursor-pointer border border-white/10 shadow-lg transition-transform hover:-translate-y-1"
                style={{ backgroundColor: c.hex }}
              >
                <div className="flex justify-between items-start">
                  <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-black/30 backdrop-blur-sm ${c.hex === '#FFFFFF' ? 'text-slate-900 bg-white/80' : 'text-white'}`}>
                    {c.name}
                  </span>
                  <div className={`w-7 h-7 rounded-full bg-black/40 backdrop-blur-sm flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity ${c.hex === '#FFFFFF' ? 'bg-black/10 text-slate-900' : 'text-white'}`}>
                    {copiedHex === c.hex ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </div>
                </div>
                <div className={`font-mono text-xs font-bold tracking-wider ${c.hex === '#FFFFFF' ? 'text-slate-900' : 'text-white'}`}>
                  {c.hex}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Preset Palettes Grid */}
        <div className="space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono">All Presets</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {PRESET_PALETTES.map((pal) => (
              <div
                key={pal.name}
                onClick={() => { sound.playClick(); setSelectedPalette(pal); }}
                className={`p-4 rounded-2xl bg-slate-900 border cursor-pointer transition-all ${selectedPalette.name === pal.name ? 'border-[#5433EB] ring-1 ring-[#5433EB]' : 'border-slate-800 hover:border-slate-700'}`}
              >
                <div className="flex items-center justify-between mb-2.5">
                  <span className="text-xs font-bold text-white">{pal.name}</span>
                  <span className="text-[10px] font-mono text-slate-500">Preset</span>
                </div>
                <div className="flex h-8 rounded-xl overflow-hidden border border-white/10">
                  {pal.colors.map((col) => (
                    <div key={col.hex} className="flex-1 h-full" style={{ backgroundColor: col.hex }} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
