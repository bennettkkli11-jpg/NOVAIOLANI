import React, { useState } from 'react';
import {
  ShoppingBag,
  Search,
  Star,
  Download,
  Trash2,
  Check,
  ExternalLink,
  Sparkles,
  ShieldCheck,
  FileText,
  Presentation,
  Table,
  Globe,
  Code2,
  Folder,
  Terminal,
  Settings,
  Calculator,
  Palette,
  Music,
  Bomb,
  StickyNote,
  Activity,
  MessageSquare,
  Heart,
  Gamepad2,
  CloudSun,
  Disc3,
  Share2,
  BookOpen,
  Lightbulb,
} from 'lucide-react';
import { appRegistry } from '../../services/appRegistry';
import { AppMetadata, AppId } from '../../types/os';
import { sound } from '../../services/sound';

interface AppStoreProps {
  onOpenApp: (id: AppId) => void;
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
  onRefreshApps?: () => void;
  isGuest?: boolean;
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
  MessageSquare,
  Heart,
  Gamepad2,
  CloudSun,
  Disc3,
  Share2,
  BookOpen,
  Lightbulb,
};

export const AppStore: React.FC<AppStoreProps> = ({
  onOpenApp,
  onNotify,
  onRefreshApps,
  isGuest = false,
}) => {
  const [apps, setApps] = useState<AppMetadata[]>(() => appRegistry.getApps(false, isGuest));
  const [category, setCategory] = useState<string>('All');
  const [search, setSearch] = useState<string>('');
  const [selectedApp, setSelectedApp] = useState<AppMetadata | null>(null);

  const refreshList = () => {
    setApps(appRegistry.getApps(false, isGuest));
    onRefreshApps?.();
  };

  const handleInstall = (app: AppMetadata) => {
    sound.playNotification();
    appRegistry.installApp(app.id);
    refreshList();
    onNotify?.(`Successfully installed ${app.name} to Desktop`, 'success');
  };

  const handleUninstall = (app: AppMetadata) => {
    sound.playClick();
    appRegistry.uninstallApp(app.id);
    refreshList();
    onNotify?.(`Uninstalled ${app.name}`, 'info');
  };

  const handleLaunch = (app: AppMetadata) => {
    sound.playWindowOpen();
    onOpenApp(app.id);
  };

  const filteredApps = apps.filter((a) => {
    const matchCategory = category === 'All' || a.category === category;
    const matchSearch =
      a.name.toLowerCase().includes(search.toLowerCase()) ||
      a.tagline.toLowerCase().includes(search.toLowerCase()) ||
      a.description.toLowerCase().includes(search.toLowerCase());
    return matchCategory && matchSearch;
  });

  return (
    <div className="flex flex-col h-full w-full bg-slate-900 text-slate-100 overflow-hidden select-none">
      {/* Top Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-slate-950 border-b border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-pink-500/20 text-pink-400 flex items-center justify-center font-bold">
            <ShoppingBag className="w-4 h-4" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-white tracking-tight">NovaStore</h1>
            <p className="text-[11px] text-slate-500">
              {isGuest ? 'Guest Local Mode · Local Apps Only' : 'Official OS Software Market'}
            </p>
          </div>
        </div>

        {/* Search */}
        <div className="relative w-64">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search applications..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-slate-900 border border-slate-800 rounded-full pl-9 pr-3 py-1 text-xs text-slate-200 outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {/* Main Body: Category Sidebar + Store Catalog */}
      <div className="flex flex-1 overflow-hidden">
        {/* Categories Sidebar */}
        <div className="w-44 bg-slate-950 border-r border-slate-800 p-3 space-y-1 shrink-0">
          <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider px-2 mb-2">Categories</div>
          {['All', 'Productivity', 'Development', 'Utilities', 'Entertainment'].map((cat) => (
            <button
              key={cat}
              onClick={() => {
                sound.playClick();
                setCategory(cat);
              }}
              className={`w-full text-left px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                category === cat
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
              }`}
            >
              {cat}
            </button>
          ))}

          <div className="pt-6 px-2">
            <div className="p-3 rounded-lg bg-slate-900/80 border border-slate-800 text-[11px] text-slate-400 space-y-1">
              <div className="flex items-center gap-1.5 text-emerald-400 font-medium">
                <ShieldCheck className="w-3.5 h-3.5" /> Verified Store
              </div>
              <p className="text-[10px] text-slate-500 leading-tight">All apps are sandboxed with zero external tracking.</p>
            </div>
          </div>
        </div>

        {/* Catalog Grid */}
        <div className="flex-1 overflow-y-auto p-6 bg-slate-900/50">
          {/* Featured Banner */}
          {category === 'All' && !search && (
            <div className="mb-6 p-6 rounded-xl bg-gradient-to-r from-blue-900/40 via-purple-900/40 to-slate-900 border border-slate-800 flex items-center justify-between">
              <div>
                <span className="text-[11px] font-semibold text-blue-400 uppercase tracking-wider">Featured Release</span>
                <h2 className="text-xl font-bold text-white mt-1 mb-2">Build, Play & Compute Locally</h2>
                <p className="text-xs text-slate-300 max-w-lg leading-relaxed">
                  Expand your workstation with our growing ecosystem of native desktop tools, including Paint Studio, Nova Synth, and Classic Minesweeper.
                </p>
              </div>
              <div className="w-16 h-16 rounded-2xl bg-blue-500/20 border border-blue-500/30 flex items-center justify-center text-blue-400 shadow-xl shrink-0">
                <Sparkles className="w-8 h-8" />
              </div>
            </div>
          )}

          {/* Apps Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredApps.map((app) => {
              const IconComp = ICON_MAP[app.icon] || FileText;
              return (
                <div
                  key={app.id}
                  onClick={() => setSelectedApp(app)}
                  className="bg-slate-950 border border-slate-800/90 hover:border-slate-700 rounded-xl p-4 flex flex-col justify-between transition-all hover:shadow-lg hover:-translate-y-0.5 cursor-pointer group"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3 mb-3">
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center text-blue-400 group-hover:scale-105 transition-transform shadow-md shrink-0">
                          <IconComp className="w-6 h-6" />
                        </div>
                        <div>
                          <h3 className="text-sm font-semibold text-white group-hover:text-blue-400 transition-colors">
                            {app.name}
                          </h3>
                          <div className="flex items-center gap-2 text-[11px] text-slate-500">
                            <span>{app.category}</span>
                            <span>·</span>
                            <span>{app.size}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 bg-amber-500/10 px-1.5 py-0.5 rounded text-[11px] text-amber-400 font-mono font-medium">
                        <Star className="w-3 h-3 fill-current" />
                        <span>{app.rating}</span>
                      </div>
                    </div>

                    <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed mb-4">
                      {app.tagline}
                    </p>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center justify-between pt-3 border-t border-slate-900 mt-auto">
                    <span className="text-[11px] text-slate-500 font-mono">v{app.version}</span>
                    <div className="flex items-center gap-1.5">
                      {app.installed ? (
                        <>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleLaunch(app);
                            }}
                            className="px-3 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium text-xs transition-colors shadow-sm"
                          >
                            Open
                          </button>
                          {!app.system && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleUninstall(app);
                              }}
                              title="Uninstall App"
                              className="p-1 rounded hover:bg-red-950/50 text-slate-500 hover:text-red-400 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </>
                      ) : (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleInstall(app);
                          }}
                          className="flex items-center gap-1 px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-blue-400 hover:text-white font-medium text-xs transition-colors border border-slate-700"
                        >
                          <Download className="w-3 h-3" />
                          <span>Get</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* App Details Modal */}
      {selectedApp && (
        <div className="absolute inset-0 bg-black/60 z-30 flex items-center justify-center p-6">
          <div className="bg-slate-900 border border-slate-700 rounded-xl p-6 w-full max-w-lg shadow-2xl relative">
            <div className="flex items-start gap-4 mb-4">
              <div className="w-14 h-14 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-center text-blue-400 shadow-md shrink-0">
                {React.createElement(ICON_MAP[selectedApp.icon] || FileText, { className: 'w-7 h-7' })}
              </div>
              <div className="flex-1">
                <h2 className="text-lg font-bold text-white">{selectedApp.name}</h2>
                <p className="text-xs text-blue-400">{selectedApp.tagline}</p>
                <div className="flex items-center gap-3 text-xs text-slate-400 mt-2">
                  <span className="flex items-center gap-1 text-amber-400 font-mono">
                    <Star className="w-3.5 h-3.5 fill-current" /> {selectedApp.rating} ({selectedApp.reviewsCount} reviews)
                  </span>
                  <span>·</span>
                  <span>Category: {selectedApp.category}</span>
                  <span>·</span>
                  <span>Size: {selectedApp.size}</span>
                </div>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed mb-6 bg-slate-950/60 p-4 rounded-lg border border-slate-800">
              {selectedApp.description}
            </p>

            <div className="flex items-center justify-between pt-2 border-t border-slate-800">
              <button
                onClick={() => setSelectedApp(null)}
                className="px-4 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
              >
                Close
              </button>
              <div className="flex items-center gap-2">
                {selectedApp.installed ? (
                  <>
                    <button
                      onClick={() => {
                        handleLaunch(selectedApp);
                        setSelectedApp(null);
                      }}
                      className="px-4 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium text-xs shadow-sm"
                    >
                      Launch Application
                    </button>
                    {!selectedApp.system && (
                      <button
                        onClick={() => {
                          handleUninstall(selectedApp);
                          setSelectedApp(null);
                        }}
                        className="px-3 py-1.5 rounded bg-red-950/60 hover:bg-red-900 border border-red-800 text-red-300 text-xs"
                      >
                        Uninstall
                      </button>
                    )}
                  </>
                ) : (
                  <button
                    onClick={() => {
                      handleInstall(selectedApp);
                      setSelectedApp(null);
                    }}
                    className="flex items-center gap-1.5 px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs shadow-sm"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Install Application</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
