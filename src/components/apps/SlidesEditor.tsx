import React, { useState, useEffect, useRef } from 'react';
import {
  Presentation,
  Plus,
  Trash2,
  Copy,
  Play,
  Save,
  Download,
  FolderOpen,
  Layout,
  Palette,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  X,
  Clock,
  Sparkles,
  Star,
  Folder,
  Cloud,
  Lock,
  Undo2,
  Redo2,
  Printer,
  Search,
  Type,
  Image as ImageIcon,
  Square,
  Minus,
  MessageSquare,
  PaintBucket,
  Pencil,
  Bold,
  Italic,
  Underline,
  Link,
  AlignLeft,
  AlignCenter,
  AlignRight,
  List,
  ListOrdered,
  ChevronDown,
  Check,
  MousePointer,
  Film,
  SlidersHorizontal,
  Layers,
  HelpCircle,
  Tv,
} from 'lucide-react';
import { fileSystem } from '../../services/fileSystem';
import { sound } from '../../services/sound';

export interface SlideData {
  id: string;
  layout: 'title' | 'split' | 'metrics' | 'bullets' | 'statement' | 'image_feature';
  title: string;
  subtitle?: string;
  leftHeading?: string;
  leftBody?: string;
  rightHeading?: string;
  rightBody?: string;
  metric1Value?: string;
  metric1Label?: string;
  metric2Value?: string;
  metric2Label?: string;
  metric3Value?: string;
  metric3Label?: string;
  bullets?: string[];
  imageUrl?: string;
  imageCaption?: string;
  notes?: string;
  bgColor?: string;
}

interface SlidesEditorProps {
  initialData?: {
    fileId?: string;
    title?: string;
    slides?: SlideData[];
    theme?: string;
  };
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
}

const DEFAULT_SLIDES: SlideData[] = [
  {
    id: 's-1',
    layout: 'title',
    title: 'NovaOS: Sovereign Browser Desktop',
    subtitle: 'High performance productivity suite engineered directly for browser environments.',
    notes: 'Welcome audience and frame the paradigm shift of browser-native OS capabilities.',
  },
  {
    id: 's-2',
    layout: 'split',
    title: 'Context Fragmentation vs Unified Workspace',
    leftHeading: 'The Problem: Tab Fatigue',
    leftBody: 'Knowledge workers switch between dozens of disconnected browser tabs, leading to lost work and context switching fatigue.',
    rightHeading: 'The Nova Solution',
    rightBody: 'Integrated window manager with shared virtual filesystem, allowing instantaneous data flow between Docs, Sheets, Slides, and Code.',
    notes: 'Highlight immediate user productivity benefits and smooth window dragging.',
  },
  {
    id: 's-3',
    layout: 'metrics',
    title: 'Engineered for Zero Latency Performance',
    metric1Value: '0ms',
    metric1Label: 'Cloud Network Lag',
    metric2Value: '60 FPS',
    metric2Label: 'Window Compositor',
    metric3Value: '100%',
    metric3Label: 'Local Autonomy',
    notes: 'Review the high technical benchmark numbers.',
  },
  {
    id: 's-4',
    layout: 'bullets',
    title: 'Comprehensive Built-In Suite',
    bullets: [
      'Google Docs authentic document editor',
      'Google Sheets authentic spreadsheet editor with live charts',
      'Google Slides authentic presentation studio with presenter view',
      'Tabbed web browser with curated web apps & store',
      'BitLife & classic retro arcade games built-in',
      'Local sovereign filesystem & session persistence',
    ],
    notes: 'Demonstrate the variety of native apps included.',
  },
];

export const SlidesEditor: React.FC<SlidesEditorProps> = ({ initialData, onNotify }) => {
  const [deckTitle, setDeckTitle] = useState(initialData?.title || 'Untitled presentation');
  const [fileId, setFileId] = useState<string | undefined>(initialData?.fileId);
  const [slides, setSlides] = useState<SlideData[]>(initialData?.slides || DEFAULT_SLIDES);
  const [currentSlideIndex, setCurrentSlideIndex] = useState(0);
  const [theme, setTheme] = useState(initialData?.theme || 'default');
  const [isStarred, setIsStarred] = useState(false);
  const [isSaved, setIsSaved] = useState(true);

  // Presenter mode state
  const [isPresenting, setIsPresenting] = useState(false);
  const [presenterModeType, setPresenterModeType] = useState<'normal' | 'presenter_view'>('normal');
  const [presenterTimer, setPresenterTimer] = useState(0);
  const [showLaserPointer, setShowLaserPointer] = useState(false);
  const [laserPos, setLaserPos] = useState({ x: 500, y: 300 });

  // Dialogs & Menus state
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const [openFileDialog, setOpenFileDialog] = useState(false);
  const [showLayoutMenu, setShowLayoutMenu] = useState(false);
  const [showThemeMenu, setShowThemeMenu] = useState(false);
  const [showSpeakerNotes, setShowSpeakerNotes] = useState(true);
  const [zoomLevel, setZoomLevel] = useState<'Fit' | '50%' | '100%' | '150%'>('Fit');

  // Formatting state for active text field element
  const [fontFamily, setFontFamily] = useState('Arial');
  const [fontSize, setFontSize] = useState('24');
  const [isBold, setIsBold] = useState(false);
  const [isItalic, setIsItalic] = useState(false);
  const [isUnderline, setIsUnderline] = useState(false);
  const [textAlign, setTextAlign] = useState<'left' | 'center' | 'right'>('left');
  const [fillColor, setFillColor] = useState('#ffffff');

  const menuRef = useRef<HTMLDivElement>(null);

  // Presenter mode timer
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isPresenting) {
      interval = setInterval(() => {
        setPresenterTimer((t) => t + 1);
      }, 1000);
    } else {
      setPresenterTimer(0);
    }
    return () => clearInterval(interval);
  }, [isPresenting]);

  // Global click outside for menus
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setActiveMenu(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Keyboard navigation for presentation mode
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isPresenting) return;
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault();
        nextSlide();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        prevSlide();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setIsPresenting(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPresenting, currentSlideIndex, slides.length]);

  const activeSlide = slides[currentSlideIndex] || slides[0];

  const updateActiveSlide = (fields: Partial<SlideData>) => {
    setIsSaved(false);
    setSlides((prev) => {
      const copy = [...prev];
      copy[currentSlideIndex] = { ...copy[currentSlideIndex], ...fields };
      return copy;
    });
  };

  const addSlide = (layout: SlideData['layout'] = 'split') => {
    sound.playClick();
    setIsSaved(false);
    const newSlide: SlideData = {
      id: `s-${Date.now()}`,
      layout,
      title: 'New Slide Title',
      subtitle: 'Click to add subtitle or description',
      leftHeading: 'Key Focus A',
      leftBody: 'Elaborate on important metrics, objectives, or strategies.',
      rightHeading: 'Key Focus B',
      rightBody: 'Support with complementary data, visual context, or findings.',
      bullets: ['First key point', 'Second operational goal', 'Expected outcome'],
      metric1Value: '99%',
      metric1Label: 'Uptime',
      metric2Value: '4.8x',
      metric2Label: 'Efficiency',
      metric3Value: '<1s',
      metric3Label: 'Latency',
      notes: '',
    };
    const nextIndex = currentSlideIndex + 1;
    const newSlides = [...slides.slice(0, nextIndex), newSlide, ...slides.slice(nextIndex)];
    setSlides(newSlides);
    setCurrentSlideIndex(nextIndex);
    setShowLayoutMenu(false);
  };

  const duplicateSlide = () => {
    sound.playClick();
    setIsSaved(false);
    const dup = { ...activeSlide, id: `s-${Date.now()}` };
    const nextIndex = currentSlideIndex + 1;
    const newSlides = [...slides.slice(0, nextIndex), dup, ...slides.slice(nextIndex)];
    setSlides(newSlides);
    setCurrentSlideIndex(nextIndex);
  };

  const deleteSlide = (index: number) => {
    sound.playClick();
    if (slides.length <= 1) return;
    setIsSaved(false);
    const newSlides = slides.filter((_, i) => i !== index);
    setSlides(newSlides);
    setCurrentSlideIndex(Math.max(0, index - 1));
  };

  const nextSlide = () => {
    sound.playClick();
    if (currentSlideIndex < slides.length - 1) {
      setCurrentSlideIndex(currentSlideIndex + 1);
    }
  };

  const prevSlide = () => {
    sound.playClick();
    if (currentSlideIndex > 0) {
      setCurrentSlideIndex(currentSlideIndex - 1);
    }
  };

  const handleSave = () => {
    sound.playNotification();
    const saved = fileSystem.saveFile({
      id: fileId,
      name: deckTitle.endsWith('.slide') ? deckTitle : `${deckTitle}.slide`,
      type: 'slide',
      folder: 'Presentations',
      size: `${(slides.length * 1.5).toFixed(1)} KB`,
      content: {
        title: deckTitle,
        theme,
        slides,
      },
    });
    setFileId(saved.id);
    setIsSaved(true);
    onNotify?.(`Saved presentation "${saved.name}" to Google Drive`, 'success');
  };

  const handleDownload = () => {
    sound.playClick();
    const jsonStr = JSON.stringify({ title: deckTitle, theme, slides }, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${deckTitle.replace(/\s+/g, '_')}.slide.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify?.(`Downloaded ${deckTitle}.json`, 'info');
  };

  // Google Slides Themes Mapping
  const themeStyles: Record<
    string,
    { name: string; bg: string; text: string; titleAccent: string; cardBg: string; border: string }
  > = {
    default: {
      name: 'Simple Light',
      bg: 'bg-white',
      text: 'text-gray-900',
      titleAccent: 'text-gray-900',
      cardBg: 'bg-gray-50',
      border: 'border-gray-200',
    },
    dark_slate: {
      name: 'Modern Dark',
      bg: 'bg-slate-900',
      text: 'text-slate-100',
      titleAccent: 'text-amber-400',
      cardBg: 'bg-slate-800/80',
      border: 'border-slate-700',
    },
    coral: {
      name: 'Coral Warm',
      bg: 'bg-rose-50/70',
      text: 'text-gray-900',
      titleAccent: 'text-rose-700',
      cardBg: 'bg-white/90',
      border: 'border-rose-200',
    },
    emerald: {
      name: 'Emerald Corporate',
      bg: 'bg-emerald-950',
      text: 'text-emerald-50',
      titleAccent: 'text-emerald-400',
      cardBg: 'bg-emerald-900/60',
      border: 'border-emerald-800',
    },
    indigo: {
      name: 'Tech Indigo',
      bg: 'bg-indigo-950',
      text: 'text-indigo-50',
      titleAccent: 'text-cyan-400',
      cardBg: 'bg-indigo-900/60',
      border: 'border-indigo-800',
    },
  };

  const currentThemeStyle = themeStyles[theme] || themeStyles.default;
  const existingSlides = fileSystem.getFiles().filter((f) => f.type === 'slide');

  const formatTimer = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const s = secs % 60;
    return `${mins.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="flex flex-col h-full w-full bg-[#f8f9fa] text-gray-800 select-none font-sans overflow-hidden">
      {/* 1. AUTHENTIC GOOGLE SLIDES TOP HEADER BAR */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-white border-b border-gray-200 shrink-0">
        <div className="flex items-center gap-3">
          {/* Authentic Google Slides Yellow Icon */}
          <div className="flex items-center justify-center w-9 h-9 rounded hover:bg-gray-100 cursor-pointer transition-colors shrink-0">
            <div className="w-7 h-7 rounded bg-[#fbbc04] flex items-center justify-center text-white shadow-sm">
              <Presentation className="w-4 h-4 fill-white text-[#fbbc04]" />
            </div>
          </div>

          <div className="flex flex-col">
            {/* Title Row + Star & Move Icons */}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={deckTitle}
                onChange={(e) => {
                  setDeckTitle(e.target.value);
                  setIsSaved(false);
                }}
                onBlur={handleSave}
                className="font-medium text-gray-800 hover:bg-gray-100 focus:bg-white focus:ring-2 focus:ring-blue-500/40 px-1.5 py-0.5 rounded outline-none border border-transparent text-sm max-w-[280px] truncate"
              />
              <button
                onClick={() => setIsStarred(!isStarred)}
                className="text-gray-400 hover:text-amber-400 p-0.5 rounded transition-colors"
                title={isStarred ? 'Starred' : 'Star presentation'}
              >
                <Star className={`w-4 h-4 ${isStarred ? 'fill-amber-400 text-amber-400' : ''}`} />
              </button>
              <button
                onClick={() => setOpenFileDialog(true)}
                className="text-gray-400 hover:text-gray-600 p-0.5 rounded transition-colors"
                title="Move to folder"
              >
                <Folder className="w-4 h-4" />
              </button>
              <span className="flex items-center gap-1 text-xs text-gray-500 ml-1">
                <Cloud className="w-3.5 h-3.5 text-gray-400" />
                <span className="hidden sm:inline">{isSaved ? 'Saved to Drive' : 'Saving...'}</span>
              </span>
            </div>

            {/* Menu Bar Items */}
            <div className="flex items-center gap-0.5 -ml-1 mt-0.5 text-xs text-gray-700" ref={menuRef}>
              {(['File', 'Edit', 'View', 'Insert', 'Format', 'Slide', 'Arrange', 'Tools', 'Extensions', 'Help'] as const).map(
                (menu) => (
                  <div key={menu} className="relative">
                    <button
                      onClick={() => setActiveMenu(activeMenu === menu ? null : menu)}
                      className={`px-2 py-0.5 rounded hover:bg-gray-100 transition-colors ${
                        activeMenu === menu ? 'bg-gray-200 text-gray-900 font-medium' : ''
                      }`}
                    >
                      {menu}
                    </button>

                    {/* Active Menu Dropdown */}
                    {activeMenu === menu && (
                      <div className="absolute top-full left-0 mt-1 w-52 bg-white rounded-md shadow-lg border border-gray-200 py-1 z-50 text-xs text-gray-700">
                        {menu === 'File' && (
                          <>
                            <button
                              onClick={() => {
                                addSlide('title');
                                setActiveMenu(null);
                              }}
                              className="w-full text-left px-3 py-1.5 hover:bg-gray-100 flex items-center justify-between"
                            >
                              <span>New presentation</span>
                            </button>
                            <button
                              onClick={() => {
                                setOpenFileDialog(true);
                                setActiveMenu(null);
                              }}
                              className="w-full text-left px-3 py-1.5 hover:bg-gray-100 flex items-center gap-2"
                            >
                              <FolderOpen className="w-3.5 h-3.5 text-gray-500" />
                              <span>Open...</span>
                            </button>
                            <button
                              onClick={() => {
                                handleSave();
                                setActiveMenu(null);
                              }}
                              className="w-full text-left px-3 py-1.5 hover:bg-gray-100 flex items-center gap-2"
                            >
                              <Save className="w-3.5 h-3.5 text-gray-500" />
                              <span>Save to Drive</span>
                            </button>
                            <button
                              onClick={() => {
                                handleDownload();
                                setActiveMenu(null);
                              }}
                              className="w-full text-left px-3 py-1.5 hover:bg-gray-100 flex items-center gap-2"
                            >
                              <Download className="w-3.5 h-3.5 text-gray-500" />
                              <span>Download (.json)</span>
                            </button>
                          </>
                        )}

                        {menu === 'Edit' && (
                          <>
                            <button
                              onClick={() => {
                                duplicateSlide();
                                setActiveMenu(null);
                              }}
                              className="w-full text-left px-3 py-1.5 hover:bg-gray-100 flex items-center gap-2"
                            >
                              <Copy className="w-3.5 h-3.5 text-gray-500" />
                              <span>Duplicate slide</span>
                            </button>
                            <button
                              onClick={() => {
                                deleteSlide(currentSlideIndex);
                                setActiveMenu(null);
                              }}
                              className="w-full text-left px-3 py-1.5 hover:bg-gray-100 flex items-center gap-2 text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete slide</span>
                            </button>
                          </>
                        )}

                        {menu === 'View' && (
                          <>
                            <button
                              onClick={() => {
                                setIsPresenting(true);
                                setPresenterModeType('normal');
                                setActiveMenu(null);
                              }}
                              className="w-full text-left px-3 py-1.5 hover:bg-gray-100 flex items-center gap-2"
                            >
                              <Play className="w-3.5 h-3.5 text-amber-500 fill-current" />
                              <span>Slideshow (F5)</span>
                            </button>
                            <button
                              onClick={() => {
                                setIsPresenting(true);
                                setPresenterModeType('presenter_view');
                                setActiveMenu(null);
                              }}
                              className="w-full text-left px-3 py-1.5 hover:bg-gray-100 flex items-center gap-2"
                            >
                              <Tv className="w-3.5 h-3.5 text-gray-500" />
                              <span>Presenter view</span>
                            </button>
                            <button
                              onClick={() => {
                                setShowSpeakerNotes(!showSpeakerNotes);
                                setActiveMenu(null);
                              }}
                              className="w-full text-left px-3 py-1.5 hover:bg-gray-100 flex items-center justify-between"
                            >
                              <span>Show speaker notes</span>
                              {showSpeakerNotes && <Check className="w-3.5 h-3.5 text-blue-600" />}
                            </button>
                          </>
                        )}

                        {menu === 'Slide' && (
                          <>
                            <button
                              onClick={() => {
                                addSlide('split');
                                setActiveMenu(null);
                              }}
                              className="w-full text-left px-3 py-1.5 hover:bg-gray-100 flex items-center gap-2"
                            >
                              <Plus className="w-3.5 h-3.5 text-gray-500" />
                              <span>New slide</span>
                            </button>
                            <button
                              onClick={() => {
                                setShowLayoutMenu(true);
                                setActiveMenu(null);
                              }}
                              className="w-full text-left px-3 py-1.5 hover:bg-gray-100 flex items-center gap-2"
                            >
                              <Layout className="w-3.5 h-3.5 text-gray-500" />
                              <span>Apply layout</span>
                            </button>
                            <button
                              onClick={() => {
                                setShowThemeMenu(true);
                                setActiveMenu(null);
                              }}
                              className="w-full text-left px-3 py-1.5 hover:bg-gray-100 flex items-center gap-2"
                            >
                              <Palette className="w-3.5 h-3.5 text-gray-500" />
                              <span>Change theme</span>
                            </button>
                          </>
                        )}

                        {menu !== 'File' && menu !== 'Edit' && menu !== 'View' && menu !== 'Slide' && (
                          <div className="px-3 py-2 text-gray-400 italic text-[11px]">
                            {menu} actions ready in editor
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              )}
            </div>
          </div>
        </div>

        {/* Right Header Actions: Present Button + Share Button */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center rounded-l-full rounded-r-full bg-[#fbbc04] hover:bg-[#f4b400] text-gray-900 shadow-sm transition-all overflow-hidden">
            <button
              onClick={() => {
                sound.playWindowOpen();
                setIsPresenting(true);
                setPresenterModeType('normal');
              }}
              className="flex items-center gap-1.5 px-3.5 py-1.5 font-semibold text-xs transition-colors"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Slideshow</span>
            </button>
            <button
              onClick={() => {
                setIsPresenting(true);
                setPresenterModeType('presenter_view');
              }}
              className="px-2 py-1.5 border-l border-amber-600/30 hover:bg-amber-500/30 text-gray-900 transition-colors"
              title="Presenter view"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            onClick={() => onNotify?.('Presentation link copied to clipboard!', 'info')}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#1a73e8] hover:bg-blue-700 text-white font-medium text-xs shadow-sm transition-colors"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Share</span>
          </button>
        </div>
      </div>

      {/* 2. AUTHENTIC SECONDARY FORMATTING RIBBON TOOLBAR */}
      <div className="flex items-center gap-1 px-3 py-1 bg-[#f1f3f4] border-b border-gray-300 text-xs text-gray-700 overflow-x-auto shrink-0">
        {/* New Slide Button with Layout dropdown */}
        <div className="relative flex items-center">
          <button
            onClick={() => addSlide('split')}
            className="p-1 rounded hover:bg-gray-200 transition-colors"
            title="New slide (Ctrl+M)"
          >
            <Plus className="w-4 h-4 text-gray-700" />
          </button>
          <button
            onClick={() => setShowLayoutMenu(!showLayoutMenu)}
            className="p-1 rounded hover:bg-gray-200 transition-colors"
            title="Slide layout"
          >
            <ChevronDown className="w-3 h-3 text-gray-600" />
          </button>

          {/* Slide Layout Selector Modal */}
          {showLayoutMenu && (
            <div className="absolute top-full left-0 mt-1 w-56 bg-white rounded-md shadow-lg border border-gray-200 p-2 z-50 grid grid-cols-2 gap-2">
              {[
                { key: 'title', label: 'Title Slide' },
                { key: 'statement', label: 'Section Header' },
                { key: 'split', label: 'Two Columns' },
                { key: 'metrics', label: 'Key Metrics' },
                { key: 'bullets', label: 'Bulleted List' },
                { key: 'image_feature', label: 'Image Spotlight' },
              ].map((item) => (
                <button
                  key={item.key}
                  onClick={() => addSlide(item.key as SlideData['layout'])}
                  className="flex flex-col items-center justify-center p-2 rounded hover:bg-gray-100 border border-gray-200 text-center transition-colors"
                >
                  <div className="w-12 h-7 bg-gray-100 border border-gray-300 rounded mb-1 flex items-center justify-center text-[9px] text-gray-500 font-mono">
                    {item.key}
                  </div>
                  <span className="text-[10px] text-gray-700 font-medium">{item.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="h-4 w-px bg-gray-300 mx-0.5" />

        {/* Undo / Redo / Print */}
        <button
          onClick={() => onNotify?.('Undo action', 'info')}
          className="p-1 rounded hover:bg-gray-200 text-gray-700 transition-colors"
          title="Undo"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => onNotify?.('Redo action', 'info')}
          className="p-1 rounded hover:bg-gray-200 text-gray-700 transition-colors"
          title="Redo"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => window.print()}
          className="p-1 rounded hover:bg-gray-200 text-gray-700 transition-colors"
          title="Print"
        >
          <Printer className="w-3.5 h-3.5" />
        </button>

        <div className="h-4 w-px bg-gray-300 mx-0.5" />

        {/* Zoom Selector */}
        <select
          value={zoomLevel}
          onChange={(e) => setZoomLevel(e.target.value as any)}
          className="bg-transparent hover:bg-gray-200 px-1 py-0.5 rounded outline-none border border-transparent text-xs text-gray-700"
        >
          <option value="Fit">Fit</option>
          <option value="50%">50%</option>
          <option value="100%">100%</option>
          <option value="150%">150%</option>
        </select>

        <div className="h-4 w-px bg-gray-300 mx-0.5" />

        {/* Tools: Pointer, Text box, Image, Shape, Line, Comment */}
        <button className="p-1 rounded bg-gray-300 text-blue-700 font-medium transition-colors" title="Select tool">
          <MousePointer className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => addSlide('title')}
          className="p-1 rounded hover:bg-gray-200 text-gray-700 transition-colors"
          title="Text box"
        >
          <Type className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => updateActiveSlide({ layout: 'image_feature' })}
          className="p-1 rounded hover:bg-gray-200 text-gray-700 transition-colors"
          title="Insert image"
        >
          <ImageIcon className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => onNotify?.('Shape tool selected', 'info')}
          className="p-1 rounded hover:bg-gray-200 text-gray-700 transition-colors"
          title="Shapes"
        >
          <Square className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => onNotify?.('Line tool selected', 'info')}
          className="p-1 rounded hover:bg-gray-200 text-gray-700 transition-colors"
          title="Line tool"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => onNotify?.('Comment added', 'info')}
          className="p-1 rounded hover:bg-gray-200 text-gray-700 transition-colors"
          title="Add comment"
        >
          <MessageSquare className="w-3.5 h-3.5" />
        </button>

        <div className="h-4 w-px bg-gray-300 mx-0.5" />

        {/* Text Styling: Font Family, Font Size, Bold, Italic, Underline */}
        <select
          value={fontFamily}
          onChange={(e) => setFontFamily(e.target.value)}
          className="bg-transparent hover:bg-gray-200 px-1 py-0.5 rounded outline-none border border-transparent text-xs text-gray-700 max-w-[90px]"
        >
          <option value="Arial">Arial</option>
          <option value="Roboto">Roboto</option>
          <option value="Georgia">Georgia</option>
          <option value="Courier New">Courier</option>
        </select>

        <select
          value={fontSize}
          onChange={(e) => setFontSize(e.target.value)}
          className="bg-transparent hover:bg-gray-200 px-1 py-0.5 rounded outline-none border border-transparent text-xs text-gray-700 w-12"
        >
          <option value="14">14</option>
          <option value="18">18</option>
          <option value="24">24</option>
          <option value="32">32</option>
          <option value="48">48</option>
        </select>

        <button
          onClick={() => setIsBold(!isBold)}
          className={`p-1 rounded transition-colors ${isBold ? 'bg-gray-300 font-bold' : 'hover:bg-gray-200'}`}
          title="Bold"
        >
          <Bold className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => setIsItalic(!isItalic)}
          className={`p-1 rounded transition-colors ${isItalic ? 'bg-gray-300 italic' : 'hover:bg-gray-200'}`}
          title="Italic"
        >
          <Italic className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => setIsUnderline(!isUnderline)}
          className={`p-1 rounded transition-colors ${isUnderline ? 'bg-gray-300 underline' : 'hover:bg-gray-200'}`}
          title="Underline"
        >
          <Underline className="w-3.5 h-3.5" />
        </button>

        <div className="h-4 w-px bg-gray-300 mx-0.5" />

        {/* Alignments */}
        <button
          onClick={() => setTextAlign('left')}
          className={`p-1 rounded ${textAlign === 'left' ? 'bg-gray-300' : 'hover:bg-gray-200'}`}
        >
          <AlignLeft className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => setTextAlign('center')}
          className={`p-1 rounded ${textAlign === 'center' ? 'bg-gray-300' : 'hover:bg-gray-200'}`}
        >
          <AlignCenter className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => setTextAlign('right')}
          className={`p-1 rounded ${textAlign === 'right' ? 'bg-gray-300' : 'hover:bg-gray-200'}`}
        >
          <AlignRight className="w-3.5 h-3.5" />
        </button>

        {/* Right Ribbon Slide Actions: Background, Layout, Theme, Transition */}
        <div className="ml-auto flex items-center gap-1">
          <button
            onClick={() => setShowThemeMenu(!showThemeMenu)}
            className="px-2 py-0.5 rounded hover:bg-gray-200 font-medium text-xs text-gray-700 transition-colors flex items-center gap-1"
          >
            <Palette className="w-3.5 h-3.5 text-amber-500" />
            <span>Theme</span>
          </button>

          <button
            onClick={() => setShowLayoutMenu(!showLayoutMenu)}
            className="px-2 py-0.5 rounded hover:bg-gray-200 font-medium text-xs text-gray-700 transition-colors flex items-center gap-1"
          >
            <Layout className="w-3.5 h-3.5 text-gray-600" />
            <span>Layout</span>
          </button>
        </div>
      </div>

      {/* Theme Drawer Panel */}
      {showThemeMenu && (
        <div className="bg-white border-b border-gray-300 p-3 flex items-center gap-4 overflow-x-auto text-xs shrink-0 shadow-inner">
          <span className="font-semibold text-gray-700 shrink-0">Select Google Theme:</span>
          {Object.entries(themeStyles).map(([key, style]) => (
            <button
              key={key}
              onClick={() => {
                setTheme(key);
                setShowThemeMenu(false);
                onNotify?.(`Applied ${style.name} theme`, 'info');
              }}
              className={`flex flex-col items-center p-2 rounded border transition-all ${
                theme === key ? 'border-amber-500 ring-2 ring-amber-400/40 bg-amber-50' : 'border-gray-200 hover:border-gray-300 bg-white'
              }`}
            >
              <div className={`w-16 h-10 rounded shadow-sm border p-1 ${style.bg} ${style.border} flex flex-col justify-between`}>
                <div className={`h-1.5 w-8 rounded ${style.titleAccent.includes('amber') ? 'bg-amber-400' : 'bg-blue-600'}`} />
                <div className="h-1 w-12 rounded bg-gray-300" />
              </div>
              <span className="mt-1 text-[11px] font-medium text-gray-800">{style.name}</span>
            </button>
          ))}
          <button
            onClick={() => setShowThemeMenu(false)}
            className="ml-auto p-1 text-gray-400 hover:text-gray-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 3. MAIN WORKSPACE: LEFT FILMSTRIP THUMBNAILS + CENTER CANVAS */}
      <div className="flex flex-1 overflow-hidden relative">
        {/* Left Thumbnails Strip */}
        <div className="w-52 bg-[#f1f3f4] border-r border-gray-300 flex flex-col p-2 gap-2 overflow-y-auto shrink-0 select-none">
          <div className="flex items-center justify-between px-1 mb-0.5">
            <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
              Slides ({slides.length})
            </span>
            <button
              onClick={() => addSlide('split')}
              className="p-1 rounded hover:bg-gray-200 text-gray-700 transition-colors"
              title="Add slide"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {slides.map((s, idx) => (
            <div
              key={s.id}
              onClick={() => {
                sound.playClick();
                setCurrentSlideIndex(idx);
              }}
              className={`relative flex gap-2 items-start p-1.5 rounded-lg cursor-pointer transition-all ${
                idx === currentSlideIndex ? 'bg-[#fef7e0]' : 'hover:bg-gray-200/70'
              }`}
            >
              {/* Slide Number */}
              <span
                className={`text-[11px] font-medium w-4 text-right pt-2 ${
                  idx === currentSlideIndex ? 'text-[#f4b400] font-bold' : 'text-gray-500'
                }`}
              >
                {idx + 1}
              </span>

              {/* Thumbnail Container (16:9) */}
              <div
                className={`flex-1 aspect-[16/9] ${currentThemeStyle.bg} rounded shadow-sm border p-2 flex flex-col justify-between overflow-hidden relative transition-all ${
                  idx === currentSlideIndex
                    ? 'border-[#f4b400] ring-2 ring-[#f4b400]/50'
                    : 'border-gray-300'
                }`}
              >
                <div className={`text-[9px] font-bold truncate ${currentThemeStyle.titleAccent}`}>
                  {s.title || 'Untitled Slide'}
                </div>
                <div className="text-[7px] text-gray-400 line-clamp-2 leading-tight">
                  {s.subtitle || s.leftBody || s.notes || 'Slide content preview'}
                </div>

                {/* Thumbnail Action Overlay */}
                {idx === currentSlideIndex && (
                  <div className="absolute top-1 right-1 flex items-center gap-0.5 bg-white/90 rounded p-0.5 shadow-sm">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        duplicateSlide();
                      }}
                      title="Duplicate"
                      className="p-0.5 hover:bg-gray-200 text-gray-600 rounded"
                    >
                      <Copy className="w-2.5 h-2.5" />
                    </button>
                    {slides.length > 1 && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteSlide(idx);
                        }}
                        title="Delete"
                        className="p-0.5 hover:bg-red-100 text-red-600 rounded"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}

          <button
            onClick={() => addSlide('split')}
            className="w-full py-2 border border-dashed border-gray-300 hover:border-gray-400 hover:bg-white rounded-lg text-xs text-gray-600 font-medium flex items-center justify-center gap-1.5 transition-colors mt-auto"
          >
            <Plus className="w-3.5 h-3.5 text-gray-500" />
            <span>New slide</span>
          </button>
        </div>

        {/* Center Canvas Workspace */}
        <div className="flex-1 flex flex-col bg-[#e8eaed] overflow-hidden relative">
          {/* Top Quick Status / Nav Strip */}
          <div className="flex items-center justify-between px-4 py-1.5 bg-white border-b border-gray-200 text-xs">
            <div className="flex items-center gap-2 text-gray-600">
              <span className="font-semibold text-gray-800">Slide {currentSlideIndex + 1}</span>
              <span className="text-gray-400">·</span>
              <span className="capitalize">{activeSlide.layout} Layout</span>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={prevSlide}
                disabled={currentSlideIndex === 0}
                className="p-1 rounded hover:bg-gray-100 disabled:opacity-30 text-gray-600"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs text-gray-600 font-mono">
                {currentSlideIndex + 1} of {slides.length}
              </span>
              <button
                onClick={nextSlide}
                disabled={currentSlideIndex === slides.length - 1}
                className="p-1 rounded hover:bg-gray-100 disabled:opacity-30 text-gray-600"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Slide Stage Presentation Canvas */}
          <div className="flex-1 flex items-center justify-center p-6 overflow-y-auto relative">
            <div
              className={`w-full max-w-[920px] aspect-[16/9] ${currentThemeStyle.bg} ${currentThemeStyle.text} rounded-lg shadow-xl border ${currentThemeStyle.border} p-10 flex flex-col justify-between transition-all relative overflow-hidden`}
              style={{
                fontFamily,
              }}
            >
              {/* Slide Content based on Layout */}
              {activeSlide.layout === 'title' && (
                <div className="flex-1 flex flex-col justify-center items-center text-center px-8 border border-dashed border-transparent hover:border-blue-400 rounded transition-colors group">
                  <input
                    type="text"
                    value={activeSlide.title}
                    onChange={(e) => updateActiveSlide({ title: e.target.value })}
                    placeholder="Click to add title"
                    className={`w-full bg-transparent text-center font-bold text-3xl md:text-5xl outline-none focus:ring-1 focus:ring-blue-500 rounded px-2 py-1 mb-4 ${currentThemeStyle.titleAccent}`}
                    style={{
                      fontWeight: isBold ? 'bold' : 'normal',
                      fontStyle: isItalic ? 'italic' : 'normal',
                      textDecoration: isUnderline ? 'underline' : 'none',
                      textAlign,
                    }}
                  />
                  <textarea
                    rows={2}
                    value={activeSlide.subtitle || ''}
                    onChange={(e) => updateActiveSlide({ subtitle: e.target.value })}
                    placeholder="Click to add subtitle"
                    className="w-full bg-transparent text-center text-gray-500 text-lg outline-none resize-none focus:ring-1 focus:ring-blue-500 rounded px-2 py-1"
                  />
                </div>
              )}

              {activeSlide.layout === 'split' && (
                <div className="flex-1 flex flex-col justify-between">
                  <div className="border border-dashed border-transparent hover:border-blue-400 rounded">
                    <input
                      type="text"
                      value={activeSlide.title}
                      onChange={(e) => updateActiveSlide({ title: e.target.value })}
                      placeholder="Click to add title"
                      className={`w-full bg-transparent font-bold text-2xl md:text-3xl outline-none focus:ring-1 focus:ring-blue-500 rounded px-2 py-1 ${currentThemeStyle.titleAccent}`}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-6 my-auto">
                    <div className={`p-5 rounded-lg border ${currentThemeStyle.cardBg} ${currentThemeStyle.border}`}>
                      <input
                        type="text"
                        value={activeSlide.leftHeading || ''}
                        onChange={(e) => updateActiveSlide({ leftHeading: e.target.value })}
                        placeholder="Column 1 Title"
                        className="w-full bg-transparent font-semibold text-base outline-none mb-2 text-blue-600"
                      />
                      <textarea
                        rows={5}
                        value={activeSlide.leftBody || ''}
                        onChange={(e) => updateActiveSlide({ leftBody: e.target.value })}
                        placeholder="Click to add text..."
                        className="w-full bg-transparent text-xs opacity-90 outline-none resize-none leading-relaxed"
                      />
                    </div>
                    <div className={`p-5 rounded-lg border ${currentThemeStyle.cardBg} ${currentThemeStyle.border}`}>
                      <input
                        type="text"
                        value={activeSlide.rightHeading || ''}
                        onChange={(e) => updateActiveSlide({ rightHeading: e.target.value })}
                        placeholder="Column 2 Title"
                        className="w-full bg-transparent font-semibold text-base outline-none mb-2 text-emerald-600"
                      />
                      <textarea
                        rows={5}
                        value={activeSlide.rightBody || ''}
                        onChange={(e) => updateActiveSlide({ rightBody: e.target.value })}
                        placeholder="Click to add text..."
                        className="w-full bg-transparent text-xs opacity-90 outline-none resize-none leading-relaxed"
                      />
                    </div>
                  </div>
                </div>
              )}

              {activeSlide.layout === 'metrics' && (
                <div className="flex-1 flex flex-col justify-between">
                  <input
                    type="text"
                    value={activeSlide.title}
                    onChange={(e) => updateActiveSlide({ title: e.target.value })}
                    placeholder="Click to add metrics title"
                    className={`w-full bg-transparent font-bold text-2xl md:text-3xl outline-none focus:ring-1 focus:ring-blue-500 rounded px-2 py-1 ${currentThemeStyle.titleAccent}`}
                  />
                  <div className="grid grid-cols-3 gap-5 my-auto">
                    {[1, 2, 3].map((num) => {
                      const valKey = `metric${num}Value` as keyof SlideData;
                      const lblKey = `metric${num}Label` as keyof SlideData;
                      return (
                        <div
                          key={num}
                          className={`p-6 rounded-lg border text-center ${currentThemeStyle.cardBg} ${currentThemeStyle.border}`}
                        >
                          <input
                            type="text"
                            value={(activeSlide[valKey] as string) || ''}
                            onChange={(e) => updateActiveSlide({ [valKey]: e.target.value })}
                            placeholder="Value"
                            className="w-full bg-transparent text-center font-extrabold text-3xl font-mono outline-none text-blue-600 mb-1"
                          />
                          <input
                            type="text"
                            value={(activeSlide[lblKey] as string) || ''}
                            onChange={(e) => updateActiveSlide({ [lblKey]: e.target.value })}
                            placeholder="Label"
                            className="w-full bg-transparent text-center text-xs opacity-75 outline-none font-medium"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {activeSlide.layout === 'bullets' && (
                <div className="flex-1 flex flex-col justify-between">
                  <input
                    type="text"
                    value={activeSlide.title}
                    onChange={(e) => updateActiveSlide({ title: e.target.value })}
                    placeholder="Click to add title"
                    className={`w-full bg-transparent font-bold text-2xl md:text-3xl outline-none focus:ring-1 focus:ring-blue-500 rounded px-2 py-1 mb-3 ${currentThemeStyle.titleAccent}`}
                  />
                  <div className="space-y-3 my-auto px-4">
                    {(activeSlide.bullets || []).map((bullet, bIdx) => (
                      <div key={bIdx} className="flex items-center gap-3">
                        <span className="w-2.5 h-2.5 rounded-full bg-blue-600 shrink-0" />
                        <input
                          type="text"
                          value={bullet}
                          onChange={(e) => {
                            const newB = [...(activeSlide.bullets || [])];
                            newB[bIdx] = e.target.value;
                            updateActiveSlide({ bullets: newB });
                          }}
                          className="flex-1 bg-transparent text-sm outline-none border-b border-transparent focus:border-gray-400 py-1"
                        />
                        <button
                          onClick={() => {
                            const newB = (activeSlide.bullets || []).filter((_, i) => i !== bIdx);
                            updateActiveSlide({ bullets: newB });
                          }}
                          className="text-gray-400 hover:text-red-500 text-xs px-1"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                    <button
                      onClick={() => {
                        updateActiveSlide({ bullets: [...(activeSlide.bullets || []), 'New key point'] });
                      }}
                      className="text-xs text-blue-600 hover:text-blue-700 font-medium flex items-center gap-1 pt-2"
                    >
                      <Plus className="w-3 h-3" /> Add bullet point
                    </button>
                  </div>
                </div>
              )}

              {activeSlide.layout === 'statement' && (
                <div className="flex-1 flex flex-col justify-center items-center text-center px-10">
                  <textarea
                    rows={3}
                    value={activeSlide.title}
                    onChange={(e) => updateActiveSlide({ title: e.target.value })}
                    placeholder="Click to add statement"
                    className={`w-full bg-transparent text-center font-bold text-3xl md:text-4xl outline-none resize-none leading-snug ${currentThemeStyle.titleAccent}`}
                  />
                  <textarea
                    rows={2}
                    value={activeSlide.subtitle || ''}
                    onChange={(e) => updateActiveSlide({ subtitle: e.target.value })}
                    placeholder="Citation or context"
                    className="w-full bg-transparent text-center text-gray-500 text-base outline-none resize-none mt-4"
                  />
                </div>
              )}

              {activeSlide.layout === 'image_feature' && (
                <div className="flex-1 flex items-center gap-6">
                  <div className="flex-1 flex flex-col justify-center">
                    <input
                      type="text"
                      value={activeSlide.title}
                      onChange={(e) => updateActiveSlide({ title: e.target.value })}
                      placeholder="Spotlight Title"
                      className={`w-full bg-transparent font-bold text-3xl outline-none mb-3 ${currentThemeStyle.titleAccent}`}
                    />
                    <textarea
                      rows={4}
                      value={activeSlide.subtitle || ''}
                      onChange={(e) => updateActiveSlide({ subtitle: e.target.value })}
                      placeholder="Add detailed description..."
                      className="w-full bg-transparent text-sm opacity-90 outline-none resize-none leading-relaxed"
                    />
                  </div>
                  <div className="w-1/2 aspect-video bg-gray-100 rounded-lg border border-gray-300 flex items-center justify-center flex-col text-gray-400">
                    <ImageIcon className="w-8 h-8 mb-2" />
                    <span className="text-xs">Slide Media Asset</span>
                  </div>
                </div>
              )}

              {/* Slide Canvas Footer */}
              <div className="flex items-center justify-between text-[11px] opacity-60 pt-4 border-t border-gray-200 mt-auto">
                <span>{deckTitle}</span>
                <span className="font-mono">Slide {currentSlideIndex + 1}</span>
              </div>
            </div>
          </div>

          {/* Expandable Speaker Notes Panel */}
          {showSpeakerNotes && (
            <div className="bg-white border-t border-gray-300 p-2 text-xs flex flex-col gap-1 shrink-0">
              <div className="flex items-center justify-between px-1">
                <span className="font-semibold text-gray-600 text-[11px] uppercase tracking-wider">
                  Speaker Notes
                </span>
                <button
                  onClick={() => setShowSpeakerNotes(false)}
                  className="text-gray-400 hover:text-gray-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <textarea
                rows={2}
                value={activeSlide.notes || ''}
                onChange={(e) => updateActiveSlide({ notes: e.target.value })}
                placeholder="Click to add speaker notes..."
                className="w-full bg-gray-50 border border-gray-200 rounded p-2 text-gray-800 outline-none focus:bg-white focus:border-blue-500 text-xs resize-none"
              />
            </div>
          )}
        </div>
      </div>

      {/* 4. FULLSCREEN GOOGLE SLIDES PRESENTATION MODE */}
      {isPresenting && (
        <div
          className="absolute inset-0 z-50 bg-black flex flex-col justify-between p-6 select-none overflow-hidden"
          onMouseMove={(e) => {
            if (showLaserPointer) {
              setLaserPos({ x: e.clientX, y: e.clientY });
            }
          }}
        >
          {/* Laser Pointer Render */}
          {showLaserPointer && (
            <div
              className="pointer-events-none fixed w-4 h-4 rounded-full bg-red-500 shadow-[0_0_12px_rgba(239,68,68,1)] z-50 transition-all duration-75 transform -translate-x-1/2 -translate-y-1/2"
              style={{ left: laserPos.x, top: laserPos.y }}
            />
          )}

          {/* Top Presentation Bar */}
          <div className="flex items-center justify-between text-gray-300 text-xs px-2 z-10">
            <div className="flex items-center gap-4">
              <span className="flex items-center gap-1.5 font-mono text-emerald-400 bg-emerald-950/80 border border-emerald-800 px-3 py-1 rounded">
                <Clock className="w-3.5 h-3.5 text-emerald-400" /> {formatTimer(presenterTimer)}
              </span>
              <span className="text-white font-medium text-sm">{deckTitle}</span>
              {presenterModeType === 'presenter_view' && (
                <span className="bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded text-[11px]">
                  Presenter HUD Active
                </span>
              )}
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={() => setShowLaserPointer(!showLaserPointer)}
                className={`flex items-center gap-1 px-2.5 py-1 rounded transition-colors ${
                  showLaserPointer ? 'bg-red-600 text-white' : 'bg-gray-800 text-gray-300 hover:bg-gray-700'
                }`}
              >
                <Sparkles className="w-3 h-3" /> Laser Pointer
              </button>
              <span className="font-mono text-gray-400">
                {currentSlideIndex + 1} / {slides.length}
              </span>
              <button
                onClick={() => setIsPresenting(false)}
                className="p-1.5 rounded-full bg-gray-800 hover:bg-gray-700 text-white transition-colors"
                title="Exit Slideshow (Esc)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Presentation Projection Area */}
          <div className="flex-1 flex items-center justify-center py-4">
            <div
              className={`w-full max-w-[1100px] aspect-[16/9] ${currentThemeStyle.bg} ${currentThemeStyle.text} rounded-xl shadow-2xl p-12 flex flex-col justify-between transition-all`}
            >
              {activeSlide.layout === 'title' && (
                <div className="flex-1 flex flex-col justify-center items-center text-center px-12">
                  <h1 className={`text-4xl md:text-6xl font-extrabold mb-6 tracking-tight ${currentThemeStyle.titleAccent}`}>
                    {activeSlide.title}
                  </h1>
                  {activeSlide.subtitle && (
                    <p className="text-xl md:text-2xl text-gray-500 max-w-3xl leading-relaxed">{activeSlide.subtitle}</p>
                  )}
                </div>
              )}

              {activeSlide.layout === 'split' && (
                <div className="flex-1 flex flex-col justify-between">
                  <h2 className={`text-3xl md:text-4xl font-bold ${currentThemeStyle.titleAccent}`}>{activeSlide.title}</h2>
                  <div className="grid grid-cols-2 gap-8 my-auto">
                    <div className={`p-6 rounded-xl border ${currentThemeStyle.cardBg} ${currentThemeStyle.border}`}>
                      <h3 className="text-xl font-semibold text-blue-600 mb-3">{activeSlide.leftHeading}</h3>
                      <p className="text-base leading-relaxed opacity-90">{activeSlide.leftBody}</p>
                    </div>
                    <div className={`p-6 rounded-xl border ${currentThemeStyle.cardBg} ${currentThemeStyle.border}`}>
                      <h3 className="text-xl font-semibold text-emerald-600 mb-3">{activeSlide.rightHeading}</h3>
                      <p className="text-base leading-relaxed opacity-90">{activeSlide.rightBody}</p>
                    </div>
                  </div>
                </div>
              )}

              {activeSlide.layout === 'metrics' && (
                <div className="flex-1 flex flex-col justify-between">
                  <h2 className={`text-3xl md:text-4xl font-bold ${currentThemeStyle.titleAccent}`}>{activeSlide.title}</h2>
                  <div className="grid grid-cols-3 gap-6 my-auto">
                    {[1, 2, 3].map((num) => {
                      const valKey = `metric${num}Value` as keyof SlideData;
                      const lblKey = `metric${num}Label` as keyof SlideData;
                      return (
                        <div key={num} className={`p-8 rounded-xl border text-center ${currentThemeStyle.cardBg} ${currentThemeStyle.border}`}>
                          <div className="text-5xl font-extrabold font-mono text-blue-600 mb-2">
                            {activeSlide[valKey] as string}
                          </div>
                          <div className="text-base opacity-80 font-medium">
                            {activeSlide[lblKey] as string}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {activeSlide.layout === 'bullets' && (
                <div className="flex-1 flex flex-col justify-between">
                  <h2 className={`text-3xl md:text-4xl font-bold mb-6 ${currentThemeStyle.titleAccent}`}>{activeSlide.title}</h2>
                  <div className="space-y-4 my-auto px-6">
                    {(activeSlide.bullets || []).map((b, idx) => (
                      <div key={idx} className="flex items-center gap-4 text-xl">
                        <span className="w-3 h-3 rounded-full bg-blue-600 shrink-0" />
                        <span>{b}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeSlide.layout === 'statement' && (
                <div className="flex-1 flex flex-col justify-center items-center text-center px-12">
                  <blockquote className={`text-4xl md:text-5xl font-extrabold leading-snug ${currentThemeStyle.titleAccent}`}>
                    "{activeSlide.title}"
                  </blockquote>
                  {activeSlide.subtitle && (
                    <p className="text-xl text-gray-500 mt-6">{activeSlide.subtitle}</p>
                  )}
                </div>
              )}

              {activeSlide.layout === 'image_feature' && (
                <div className="flex-1 flex items-center gap-8">
                  <div className="flex-1">
                    <h2 className={`text-4xl font-bold mb-4 ${currentThemeStyle.titleAccent}`}>{activeSlide.title}</h2>
                    <p className="text-lg leading-relaxed opacity-90">{activeSlide.subtitle}</p>
                  </div>
                  <div className="w-1/2 aspect-video bg-gray-200 rounded-xl border border-gray-300 flex items-center justify-center flex-col text-gray-500">
                    <ImageIcon className="w-12 h-12 mb-2" />
                    <span className="text-sm">High-Resolution Slide Graphic</span>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between text-xs opacity-60 pt-6 border-t border-gray-300">
                <span>{deckTitle}</span>
                <span className="font-mono">Slide {currentSlideIndex + 1} of {slides.length}</span>
              </div>
            </div>
          </div>

          {/* Bottom Controls Bar */}
          <div className="flex items-center justify-between px-8 text-xs text-gray-400">
            <div>
              Press <kbd className="px-1.5 py-0.5 rounded bg-gray-800 text-white font-mono">Space</kbd> or{' '}
              <kbd className="px-1.5 py-0.5 rounded bg-gray-800 text-white font-mono">→</kbd> to advance slide,{' '}
              <kbd className="px-1.5 py-0.5 rounded bg-gray-800 text-white font-mono">Esc</kbd> to exit.
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={prevSlide}
                disabled={currentSlideIndex === 0}
                className="px-4 py-1.5 rounded bg-gray-800 disabled:opacity-30 text-white font-medium hover:bg-gray-700"
              >
                Previous
              </button>
              <button
                onClick={nextSlide}
                disabled={currentSlideIndex === slides.length - 1}
                className="px-5 py-1.5 rounded bg-[#1a73e8] disabled:opacity-30 text-white font-medium hover:bg-blue-600"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {/* OPEN FILE DIALOG MODAL */}
      {openFileDialog && (
        <div className="absolute inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg p-5 w-96 shadow-2xl border border-gray-200">
            <h3 className="text-sm font-semibold text-gray-800 mb-3 flex items-center gap-2">
              <FolderOpen className="w-4 h-4 text-amber-500" />
              <span>Open Presentation from Google Drive</span>
            </h3>
            <div className="max-h-60 overflow-y-auto space-y-1 mb-4 border border-gray-100 rounded p-1">
              {existingSlides.length === 0 ? (
                <div className="text-xs text-gray-400 py-6 text-center">No saved presentations found</div>
              ) : (
                existingSlides.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => {
                      setFileId(item.id);
                      setDeckTitle(item.name.replace(/\.slide$/, ''));
                      if (item.content?.slides) {
                        setSlides(item.content.slides);
                        setCurrentSlideIndex(0);
                      }
                      if (item.content?.theme) {
                        setTheme(item.content.theme);
                      }
                      setOpenFileDialog(false);
                      setIsSaved(true);
                      onNotify?.(`Loaded presentation "${item.name}"`, 'info');
                    }}
                    className="w-full text-left px-3 py-2 rounded hover:bg-gray-100 text-xs flex items-center justify-between transition-colors"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <Presentation className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      <span className="text-gray-800 font-medium truncate">{item.name}</span>
                    </div>
                    <span className="text-gray-400 text-[10px] font-mono shrink-0">{item.updatedAt}</span>
                  </button>
                ))
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setOpenFileDialog(false)}
                className="px-3.5 py-1.5 rounded bg-gray-100 hover:bg-gray-200 text-xs font-medium text-gray-700 transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
