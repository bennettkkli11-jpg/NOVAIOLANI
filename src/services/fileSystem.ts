import { FileItem } from '../types/os';

const STORAGE_KEY = 'novaos_filesystem_v1';

const INITIAL_FILES: FileItem[] = [
  {
    id: 'doc-welcome',
    name: 'Welcome to NovaOS.doc',
    type: 'doc',
    folder: 'Documents',
    size: '4.2 KB',
    updatedAt: 'Today, 09:30 AM',
    content: {
      title: 'Welcome to NovaOS Workspace',
      body: `<h1>Welcome to NovaOS</h1><p>NovaOS is an advanced, integrated web desktop operating system engineered for high-performance productivity and creative workflows.</p><h2>Core Included Applications:</h2><ul><li><strong>Nova Writer:</strong> Full-featured document editor with rich typographic styling, export capabilities, and document templates.</li><li><strong>Nova Slides:</strong> Presentation studio with live slideshow presenter mode and visual templates.</li><li><strong>Nova Sheets:</strong> Spreadsheet engine with real calculation formulas (=SUM, =AVERAGE, =MIN, =MAX) and instant chart generator.</li><li><strong>Nova Surf:</strong> Built-in web browser featuring tabbed browsing, smart search, and curated web destinations.</li><li><strong>CodeCraft Studio:</strong> Live code editor with multi-file workspaces and live interactive runtime sandbox.</li><li><strong>NovaStore:</strong> Application marketplace where you can discover and install additional OS utilities.</li></ul><p>Use the dock at the bottom to switch windows, minimize or snap applications, and customize your experience in Settings.</p>`,
    },
  },
  {
    id: 'doc-strategy',
    name: 'Q3 Product Strategy.doc',
    type: 'doc',
    folder: 'Documents',
    size: '3.1 KB',
    updatedAt: 'Yesterday, 04:15 PM',
    content: {
      title: 'Q3 Product Roadmap & Strategy',
      body: `<h1>Executive Product Overview</h1><p>Our focus for Q3 centers on unified multi-window productivity, real-time calculation responsiveness, and zero-latency desktop workflows.</p><h3>Key Objectives</h3><ol><li>Complete local workspace filesystem virtualization.</li><li>Achieve sub-5ms reactive cell evaluation in Nova Sheets.</li><li>Deliver instant sandbox isolation for CodeCraft IDE runtime.</li></ol><blockquote>"Great operating systems become invisible by letting the user's work take center stage."</blockquote>`,
    },
  },
  {
    id: 'sheet-budget',
    name: 'Financial Model 2026.sheet',
    type: 'sheet',
    folder: 'Sheets',
    size: '8.4 KB',
    updatedAt: 'Today, 11:20 AM',
    content: {
      title: 'Financial Model 2026',
      cells: {
        'A1': { value: 'Quarterly Financial Projections', bold: true, fontSize: '16' },
        'A3': { value: 'Category', bold: true, bg: '#1e293b', color: '#ffffff' },
        'B3': { value: 'Q1', bold: true, align: 'right', bg: '#1e293b', color: '#ffffff' },
        'C3': { value: 'Q2', bold: true, align: 'right', bg: '#1e293b', color: '#ffffff' },
        'D3': { value: 'Q3', bold: true, align: 'right', bg: '#1e293b', color: '#ffffff' },
        'E3': { value: 'Q4', bold: true, align: 'right', bg: '#1e293b', color: '#ffffff' },
        'F3': { value: 'Annual Total', bold: true, align: 'right', bg: '#0284c7', color: '#ffffff' },
        
        'A4': { value: 'Cloud Infrastructure' },
        'B4': { value: '12500', format: 'currency' },
        'C4': { value: '14200', format: 'currency' },
        'D4': { value: '16800', format: 'currency' },
        'E4': { value: '19500', format: 'currency' },
        'F4': { value: '=SUM(B4:E4)', format: 'currency', bold: true },

        'A5': { value: 'Product Engineering' },
        'B5': { value: '45000', format: 'currency' },
        'C5': { value: '48000', format: 'currency' },
        'D5': { value: '52000', format: 'currency' },
        'E5': { value: '55000', format: 'currency' },
        'F5': { value: '=SUM(B5:E5)', format: 'currency', bold: true },

        'A6': { value: 'Marketing & Growth' },
        'B6': { value: '18000', format: 'currency' },
        'C6': { value: '22000', format: 'currency' },
        'D6': { value: '26000', format: 'currency' },
        'E6': { value: '30000', format: 'currency' },
        'F6': { value: '=SUM(B6:E6)', format: 'currency', bold: true },

        'A7': { value: 'Operations & Legal' },
        'B7': { value: '8500', format: 'currency' },
        'C7': { value: '9000', format: 'currency' },
        'D7': { value: '9500', format: 'currency' },
        'E7': { value: '10000', format: 'currency' },
        'F7': { value: '=SUM(B7:E7)', format: 'currency', bold: true },

        'A9': { value: 'Total Expenses', bold: true },
        'B9': { value: '=SUM(B4:B7)', format: 'currency', bold: true },
        'C9': { value: '=SUM(C4:C7)', format: 'currency', bold: true },
        'D9': { value: '=SUM(D4:D7)', format: 'currency', bold: true },
        'E9': { value: '=SUM(E4:E7)', format: 'currency', bold: true },
        'F9': { value: '=SUM(F4:F7)', format: 'currency', bold: true, bg: '#0369a1', color: '#ffffff' },

        'A11': { value: 'Gross Revenue' },
        'B11': { value: '110000', format: 'currency' },
        'C11': { value: '135000', format: 'currency' },
        'D11': { value: '168000', format: 'currency' },
        'E11': { value: '210000', format: 'currency' },
        'F11': { value: '=SUM(B11:E11)', format: 'currency', bold: true },

        'A12': { value: 'Net Operating Margin', bold: true },
        'B12': { value: '=B11-B9', format: 'currency', bold: true },
        'C12': { value: '=C11-C9', format: 'currency', bold: true },
        'D12': { value: '=D11-D9', format: 'currency', bold: true },
        'E12': { value: '=E11-E9', format: 'currency', bold: true },
        'F12': { value: '=F11-F9', format: 'currency', bold: true },
      },
    },
  },
  {
    id: 'slide-pitch',
    name: 'Investor Pitch 2026.slide',
    type: 'slide',
    folder: 'Presentations',
    size: '6.7 KB',
    updatedAt: 'Today, 02:45 PM',
    content: {
      title: 'NovaOS Product Vision',
      theme: 'slate',
      slides: [
        {
          id: 'slide-1',
          layout: 'title',
          title: 'NovaOS: The Sovereign Web Desktop',
          subtitle: 'A zero-install, complete productivity ecosystem built directly for the modern browser.',
          notes: 'Open with high conviction. Highlight that zero installation is needed for full suite productivity.',
        },
        {
          id: 'slide-2',
          layout: 'split',
          title: 'The Challenge vs Our Solution',
          leftHeading: 'Fragmented Web Tabs',
          leftBody: 'Users lose 2.5 hours every day switching across 40 disparate browser tabs, losing state, context, and focus.',
          rightHeading: 'Unified Sovereign OS',
          rightBody: 'All applications run in an integrated desktop window manager with shared virtual file system and unified design language.',
          notes: 'Emphasize cognitive load reduction and unified window management.',
        },
        {
          id: 'slide-3',
          layout: 'metrics',
          title: 'Key Architecture Metrics',
          metric1Value: '< 16ms',
          metric1Label: 'Frame Render Budget',
          metric2Value: '100%',
          metric2Label: 'Client-Authoritative Security',
          metric3Value: '6 Core',
          metric3Label: 'First-Class Apps Built In',
          notes: 'Speak to technical architecture and responsive interaction speed.',
        },
        {
          id: 'slide-4',
          layout: 'statement',
          title: 'Experience the Operating System Today',
          subtitle: 'Try Word Processor, Slides, Sheets, Web Browser, CodeCraft IDE, and the NovaStore.',
          notes: 'Transition into live demonstration.',
        },
      ],
    },
  },
  {
    id: 'code-particles',
    name: 'particle_gravity.html',
    type: 'code',
    folder: 'Code',
    size: '2.8 KB',
    updatedAt: 'Yesterday, 08:12 PM',
    content: {
      files: {
        'index.html': `<!DOCTYPE html>
<html>
<head>
  <style>
    body { margin: 0; background: #090d16; overflow: hidden; display: flex; align-items: center; justify-content: center; height: 100vh; font-family: sans-serif; }
    canvas { display: block; border-radius: 8px; box-shadow: 0 10px 30px rgba(0,0,0,0.5); }
    #info { position: absolute; top: 12px; left: 16px; color: #94a3b8; font-size: 13px; pointer-events: none; }
  </style>
</head>
<body>
  <div id="info">Click & Drag to spawn physics particles</div>
  <canvas id="c" width="600" height="400"></canvas>
  <script src="script.js"></script>
</body>
</html>`,
        'script.js': `const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
let particles = [];

class Particle {
  constructor(x, y) {
    this.x = x;
    this.y = y;
    this.vx = (Math.random() - 0.5) * 8;
    this.vy = (Math.random() - 0.5) * 8;
    this.radius = Math.random() * 4 + 2;
    this.color = \`hsl(\${Math.random() * 60 + 190}, 90%, 65%)\`;
    this.life = 1;
    this.decay = Math.random() * 0.015 + 0.005;
  }
  update() {
    this.x += this.vx;
    this.y += this.vy;
    this.vy += 0.15; // gravity
    this.life -= this.decay;
  }
  draw() {
    ctx.save();
    ctx.globalAlpha = Math.max(0, this.life);
    ctx.fillStyle = this.color;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function spawn(x, y) {
  for (let i = 0; i < 15; i++) {
    particles.push(new Particle(x, y));
  }
}

canvas.addEventListener('mousemove', (e) => {
  const rect = canvas.getBoundingClientRect();
  spawn(e.clientX - rect.left, e.clientY - rect.top);
});

// Initial burst
spawn(300, 200);

function loop() {
  ctx.fillStyle = 'rgba(9, 13, 22, 0.25)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  
  for (let i = particles.length - 1; i >= 0; i--) {
    particles[i].update();
    particles[i].draw();
    if (particles[i].life <= 0) {
      particles.splice(i, 1);
    }
  }
  requestAnimationFrame(loop);
}
loop();
console.log("Particle simulator initialized successfully!");`,
      },
    },
  },
];

class FileSystemService {
  private files: FileItem[] = [];

  constructor() {
    this.load();
  }

  private load() {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        this.files = JSON.parse(stored);
      } else {
        this.files = INITIAL_FILES;
        this.saveToStorage();
      }
    } catch {
      this.files = INITIAL_FILES;
    }
  }

  private saveToStorage() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.files));
    } catch {
      // storage full or blocked
    }
  }

  public getFiles(): FileItem[] {
    return [...this.files];
  }

  public getFileById(id: string): FileItem | undefined {
    return this.files.find((f) => f.id === id);
  }

  public saveFile(file: Omit<FileItem, 'id' | 'updatedAt'> & { id?: string }): FileItem {
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const dateStr = now.toLocaleDateString([], { month: 'short', day: 'numeric' });
    const updatedAt = `${dateStr}, ${timeStr}`;

    if (file.id) {
      const index = this.files.findIndex((f) => f.id === file.id);
      if (index >= 0) {
        this.files[index] = {
          ...this.files[index],
          ...file,
          updatedAt,
        };
        this.saveToStorage();
        return this.files[index];
      }
    }

    const newFile: FileItem = {
      id: `file-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      name: file.name,
      type: file.type,
      folder: file.folder,
      size: file.size || '2.4 KB',
      updatedAt,
      content: file.content,
    };

    this.files.unshift(newFile);
    this.saveToStorage();
    return newFile;
  }

  public deleteFile(id: string): boolean {
    const lenBefore = this.files.length;
    this.files = this.files.filter((f) => f.id !== id);
    if (this.files.length !== lenBefore) {
      this.saveToStorage();
      return true;
    }
    return false;
  }
}

export const fileSystem = new FileSystemService();
