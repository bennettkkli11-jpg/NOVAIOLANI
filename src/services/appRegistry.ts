import { AppMetadata } from '../types/os';

const STORE_STORAGE_KEY = 'novaos_apps_catalog_v2';

export const INITIAL_APPS: AppMetadata[] = [
  {
    id: 'writer',
    name: 'Nova Writer',
    tagline: 'Word Processor & Executive Document Studio',
    description: 'Pro-grade document authoring with rich typographic controls, alignment, headings, templates, and instant HTML/text export.',
    category: 'Productivity',
    icon: 'FileText',
    rating: 4.9,
    reviewsCount: 1420,
    version: '2.4.0',
    installed: true,
    system: true,
    size: '18 MB',
  },
  {
    id: 'slides',
    name: 'Nova Slides',
    tagline: 'Presentation Studio & Live Slideshow',
    description: 'Dynamic presentation builder with multi-slide filmstrips, visual presets, presenter timing tools, and full-screen slideshow mode.',
    category: 'Productivity',
    icon: 'Presentation',
    rating: 4.8,
    reviewsCount: 980,
    version: '2.1.2',
    installed: true,
    system: true,
    size: '22 MB',
  },
  {
    id: 'sheets',
    name: 'Nova Sheets',
    tagline: 'Reactive Grid Spreadsheet & Chart Engine',
    description: 'Interactive high-density spreadsheet grid with live formula calculations (=SUM, =AVERAGE, =MIN, =MAX, =PRODUCT), cell formatting, and auto-chart visualization.',
    category: 'Productivity',
    icon: 'Table',
    rating: 4.9,
    reviewsCount: 1850,
    version: '3.0.1',
    installed: true,
    system: true,
    size: '24 MB',
  },
  {
    id: 'browser',
    name: 'Nova Surf',
    tagline: 'Multi-Tab Web Browser & Search Engine',
    description: 'Blazing fast tabbed web browser with smart address bar, bookmarks, curated web destinations (SearchNet, TechChronicle, DevDocs, Wikipedia, Weather), and sandbox support.',
    category: 'Productivity',
    icon: 'Globe',
    rating: 4.7,
    reviewsCount: 2310,
    version: '1.9.5',
    installed: true,
    system: true,
    onlineOnly: true,
    size: '32 MB',
  },
  {
    id: 'messages',
    name: 'Nova Messages',
    tagline: 'Real-Time Channels & Direct Messaging',
    description: 'Persistent team channels, instant direct messages, emoji reactions, threaded replies, typing status, and live multi-client WebSocket synchronization.',
    category: 'Productivity',
    icon: 'MessageSquare',
    rating: 4.9,
    reviewsCount: 1940,
    version: '1.0.0',
    installed: true,
    system: true,
    onlineOnly: true,
    size: '10 MB',
  },
  {
    id: 'code',
    name: 'CodeCraft IDE',
    tagline: 'Multi-File Code Studio & Live Runtime Sandbox',
    description: 'Complete coding environment with syntax highlighting, multi-file workspaces (HTML/CSS/JS), live code execution, real-time preview, and developer console.',
    category: 'Development',
    icon: 'Code2',
    rating: 4.9,
    reviewsCount: 3100,
    version: '3.4.0',
    installed: true,
    system: true,
    size: '45 MB',
  },
  {
    id: 'store',
    name: 'NovaStore',
    tagline: 'OS Application Marketplace',
    description: 'Discover, download, and manage applications and productivity extensions for your NovaOS desktop.',
    category: 'Utilities',
    icon: 'ShoppingBag',
    rating: 4.9,
    reviewsCount: 4200,
    version: '2.0.0',
    installed: true,
    system: true,
    size: '15 MB',
  },
  {
    id: 'files',
    name: 'Files',
    tagline: 'Virtual File System & Storage Browser',
    description: 'Organize, preview, and launch documents, spreadsheets, presentations, and code files across virtual system folders.',
    category: 'Utilities',
    icon: 'Folder',
    rating: 4.8,
    reviewsCount: 890,
    version: '1.4.0',
    installed: true,
    system: true,
    size: '12 MB',
  },
  {
    id: 'terminal',
    name: 'Terminal',
    tagline: 'Command-Line Shell & System Tools',
    description: 'Interactive CLI shell with built-in commands (ls, cat, mkdir, echo, date, neofetch, clear, theme, calc).',
    category: 'Development',
    icon: 'Terminal',
    rating: 4.9,
    reviewsCount: 1640,
    version: '1.8.0',
    installed: true,
    system: true,
    size: '8 MB',
  },
  {
    id: 'settings',
    name: 'Settings',
    tagline: 'System Preferences & Appearance',
    description: 'Customize desktop wallpapers, theme modes, system audio feedback, and display configuration.',
    category: 'Utilities',
    icon: 'Settings',
    rating: 4.7,
    reviewsCount: 650,
    version: '1.2.0',
    installed: true,
    system: true,
    size: '9 MB',
  },
  // Store-installable apps:
  {
    id: 'calc',
    name: 'Calculator Pro',
    tagline: 'Standard & Scientific Precision Calculator',
    description: 'Fast numeric evaluation with memory functions, percentages, scientific operations (sin, cos, log, sqrt), and calculation history trail.',
    category: 'Utilities',
    icon: 'Calculator',
    rating: 4.9,
    reviewsCount: 820,
    version: '1.5.0',
    installed: true, // pre-installed for convenience
    system: false,
    size: '4 MB',
  },
  {
    id: 'paint',
    name: 'Paint Studio',
    tagline: 'Pixel & Vector Canvas Drawing Tool',
    description: 'Interactive drawing board with brush sizes, color palette picker, eraser tool, shape stamps, and PNG export to OS files.',
    category: 'Entertainment',
    icon: 'Palette',
    rating: 4.8,
    reviewsCount: 740,
    version: '2.0.1',
    installed: true,
    system: false,
    size: '11 MB',
  },
  {
    id: 'synth',
    name: 'Nova Synth',
    tagline: 'Virtual Musical Synthesizer & Piano Keys',
    description: 'Playable audio synthesizer with Web Audio API, multiple waveforms (sine, sawtooth, square, triangle), octave shifts, and chord presets.',
    category: 'Entertainment',
    icon: 'Music',
    rating: 4.9,
    reviewsCount: 1120,
    version: '1.3.2',
    installed: false, // can install from store!
    system: false,
    size: '7 MB',
  },
  {
    id: 'minesweeper',
    name: 'Minesweeper Classic',
    tagline: 'Timeless Strategic Logic Game',
    description: 'Classic retro minefield puzzle with flag marking, move counter, stopwatch timer, and three difficulty levels.',
    category: 'Entertainment',
    icon: 'Bomb',
    rating: 4.9,
    reviewsCount: 2200,
    version: '1.1.0',
    installed: false, // can install from store!
    system: false,
    size: '5 MB',
  },
  {
    id: 'markdown',
    name: 'Markdown Studio',
    tagline: 'Distraction-Free Markdown Editor & HTML Preview',
    description: 'Pro-grade markdown authoring environment with live HTML rendering, copy controls, and instant .md file export.',
    category: 'Productivity',
    icon: 'FileText',
    rating: 4.9,
    reviewsCount: 1420,
    version: '1.0.0',
    installed: false,
    system: false,
    size: '5 MB',
  },
  {
    id: 'pomodoro',
    name: 'Nova Focus Timer',
    tagline: 'Pomodoro Productivity & Focus Timer',
    description: 'Boost your focus with customizable work and break intervals, session statistics, and audio alerts.',
    category: 'Productivity',
    icon: 'Timer',
    rating: 4.9,
    reviewsCount: 2100,
    version: '1.2.0',
    installed: false,
    system: false,
    size: '4 MB',
  },
  {
    id: 'palette',
    name: 'Color Palette Studio',
    tagline: 'Designer Color Palettes & Hex Picker',
    description: 'Explore curated color swatches, cyberpunk neon themes, minimalist palettes, and instant hex code copying.',
    category: 'Utilities',
    icon: 'Palette',
    rating: 4.8,
    reviewsCount: 960,
    version: '1.1.0',
    installed: false,
    system: false,
    size: '3 MB',
  },
  {
    id: 'snake',
    name: 'Retro Snake Arcade',
    tagline: 'Classic Arcade Snake Game',
    description: 'Timeless arcade snake puzzle with high score persistence, smooth keyboard/touch controls, and retro action.',
    category: 'Entertainment',
    icon: 'Gamepad2',
    rating: 4.9,
    reviewsCount: 3400,
    version: '2.1.0',
    installed: false,
    system: false,
    size: '6 MB',
  },
  {
    id: 'notes',
    name: 'Sticky Scratchpad',
    tagline: 'Quick Color-Coded Desktop Notes',
    description: 'Lightweight note-taking memo pad with instantaneous autosave, color themes, and quick copy.',
    category: 'Productivity',
    icon: 'StickyNote',
    rating: 4.7,
    reviewsCount: 530,
    version: '1.0.4',
    installed: true,
    system: false,
    size: '3 MB',
  },
  {
    id: 'sysmon',
    name: 'System Monitor',
    tagline: 'Real-Time Resource & Memory Visualizer',
    description: 'Live performance metrics showing CPU frequency, virtual RAM usage, active window threads, and disk capacity.',
    category: 'Development',
    icon: 'Activity',
    rating: 4.8,
    reviewsCount: 910,
    version: '1.2.0',
    installed: false, // can install from store!
    system: false,
    size: '6 MB',
  },
  {
    id: 'tetris',
    name: 'Tetris Classic',
    tagline: 'Timeless Block-Falling Arcade Puzzle',
    description: 'Classic arcade Tetris with smooth controls, tetromino rotations, hold piece, line clear score, and level progression.',
    category: 'Entertainment',
    icon: 'Gamepad2',
    rating: 5.0,
    reviewsCount: 4500,
    version: '2.0.0',
    installed: true,
    system: false,
    size: '8 MB',
  },
  {
    id: 'bitlife',
    name: 'BitLife: Iolani Edition',
    tagline: 'Text-Based Life Simulator & Iolani Journey',
    description: 'Live an entire simulated lifetime in Honolulu, Hawaii from birth through Iolani School, careers, investments, relationships, and legacy.',
    category: 'Entertainment',
    icon: 'Heart',
    rating: 4.9,
    reviewsCount: 5200,
    version: '3.1.0',
    installed: true,
    system: false,
    size: '14 MB',
  },
  {
    id: 'chess',
    name: 'Chess AI',
    tagline: 'Play Chess Online & Against AI',
    description: 'Interactive chess arena powered by chess-ai.figma.site. Play matches, practice tactics, and challenge AI opponents directly in NovaOS.',
    category: 'Entertainment',
    icon: 'Crown',
    rating: 4.9,
    reviewsCount: 3100,
    version: '1.0.0',
    installed: true,
    system: false,
    size: '5 MB',
  },
  {
    id: 'weather',
    name: 'WeatherCast',
    tagline: 'Real-Time Location-Adapted Weather',
    description: 'Live local weather adapting automatically to your GPS and timezone with 7-day meteorological forecasts, hourly timeline, and worldwide city search.',
    category: 'Utilities',
    icon: 'CloudSun',
    rating: 4.9,
    reviewsCount: 3800,
    version: '2.4.0',
    installed: true,
    system: true,
    onlineOnly: true,
    size: '6 MB',
  },
  {
    id: 'music',
    name: 'Nova Music',
    tagline: 'Hi-Fi Audio Player, 3-Band EQ & Vault Stream',
    description: 'Play uploaded MP3/WAV/FLAC tracks saved locally, stream unencrypted audio from Nova Share, sculpt tone with a 3-band EQ, and watch real-time spectrum bars.',
    category: 'Entertainment',
    icon: 'Disc3',
    rating: 4.9,
    reviewsCount: 2740,
    version: '1.0.0',
    installed: true,
    system: false,
    size: '14 MB',
  },
  {
    id: 'fileshare',
    name: 'Nova Share',
    tagline: 'Large File Sharing, ZIP Inspector & Vault Links',
    description: 'Upload and share large ZIP archives, PDFs, high-res images, and media up to 500 MB per file via chunked binary transfers, Share Codes, PIN locks, and instant previews.',
    category: 'Productivity',
    icon: 'Share2',
    rating: 4.9,
    reviewsCount: 3190,
    version: '1.0.0',
    installed: true,
    system: false,
    size: '16 MB',
  },
  {
    id: 'flights',
    name: 'Flight Terminal',
    tagline: 'Amber CRT Flight Schedule Board & ADS-B Scope',
    description: 'Live airport flight schedule terminal (Arrivals, Departures, Ground, Polar Radar PPI, and Callsign/Hex/Reg/Type/Military queries) powered by ADSB.lol.',
    category: 'Utilities',
    icon: 'Plane',
    rating: 4.9,
    reviewsCount: 1680,
    version: '1.0.0',
    installed: true,
    system: false,
    onlineOnly: true,
    size: '9 MB',
  },
  {
    id: 'shop',
    name: 'Shop',
    tagline: 'All Custom Items & Live Admin Restocks',
    description:
      'Storefront styled verbatim after shop.app displaying exclusively custom items across all categories published and restocked from Admin Dashboard with global pricing and Shop Pay checkout.',
    category: 'Utilities',
    icon: 'Store',
    rating: 4.9,
    reviewsCount: 5120,
    version: '1.0.0',
    installed: true,
    system: false,
    size: '11 MB',
  },
  {
    id: 'citations',
    name: 'MLA 9 Citations',
    tagline: 'MLA 9th Edition Citation & Works Cited Generator',
    description:
      'Generate accurate MLA 9th Edition Works Cited entries and parenthetical in-text citations for websites, academic journals, books, chapters, news, videos, podcasts, films, and generative AI with live DOI/URL autofill and Nova Writer export.',
    category: 'Productivity',
    icon: 'BookOpen',
    rating: 5.0,
    reviewsCount: 2840,
    version: '1.0.0',
    installed: true,
    system: false,
    size: '8 MB',
  },
  {
    id: 'suggestions',
    name: 'Global Suggestions',
    tagline: 'Anonymous Global Ideas, Feedback & Upvote Board',
    description:
      'Submit product suggestions, bug reports, and ideas completely anonymously with zero stored user identities or IPs, upvote community ideas, and join anonymous discussions.',
    category: 'Utilities',
    icon: 'Lightbulb',
    rating: 5.0,
    reviewsCount: 1890,
    version: '1.0.0',
    installed: true,
    system: false,
    size: '5 MB',
  },
  {
    id: 'admindash',
    name: 'Admin Dashboard',
    tagline: 'Administrator Operations, Support Queue & Vault Control',
    description: 'Protected administrator console issued by a Bureaucrat in Settings > Admin Settings > Bureaucrat Settings. Manage user blocking, support requests, Nova Share vault files, registered users, and 512-bit tunnel security.',
    category: 'Utilities',
    icon: 'ShieldCheck',
    rating: 5.0,
    reviewsCount: 1,
    version: '1.0.0',
    installed: true,
    system: true,
    adminOnly: true,
    size: '12 MB',
  },
];

class AppRegistryService {
  private apps: AppMetadata[] = [];

  constructor() {
    this.load();
  }

  private load() {
    try {
      const stored = localStorage.getItem(STORE_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as AppMetadata[];
        // Merge with initial apps to ensure all features exist
        this.apps = INITIAL_APPS.map((initApp) => {
          const found = parsed.find((p) => p.id === initApp.id);
          return found ? { ...initApp, installed: found.installed } : initApp;
        });
      } else {
        this.apps = INITIAL_APPS;
        this.save();
      }
    } catch {
      this.apps = INITIAL_APPS;
    }
  }

  private save() {
    try {
      localStorage.setItem(STORE_STORAGE_KEY, JSON.stringify(this.apps));
    } catch {
      // ignore
    }
  }

  public getApps(includeAdmin = false, isGuest = false): AppMetadata[] {
    return this.apps.filter(
      (a) => (!a.adminOnly || (includeAdmin && !isGuest)) && (!isGuest || !a.onlineOnly)
    );
  }

  public getInstalledApps(includeAdmin = false, isGuest = false): AppMetadata[] {
    return this.apps.filter(
      (a) =>
        a.installed &&
        (!a.adminOnly || (includeAdmin && !isGuest)) &&
        (!isGuest || !a.onlineOnly)
    );
  }

  public getApp(id: string): AppMetadata | undefined {
    return this.apps.find((a) => a.id === id);
  }

  public installApp(id: string): boolean {
    const app = this.apps.find((a) => a.id === id);
    if (app && !app.installed) {
      app.installed = true;
      this.save();
      return true;
    }
    return false;
  }

  public uninstallApp(id: string): boolean {
    const app = this.apps.find((a) => a.id === id);
    if (app && app.installed && !app.system) {
      app.installed = false;
      this.save();
      return true;
    }
    return false;
  }
}

export const appRegistry = new AppRegistryService();
