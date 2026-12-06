import React, { useState, useEffect, useRef } from 'react';
import {
  Code2,
  Play,
  RotateCw,
  Save,
  Download,
  FolderOpen,
  FileCode,
  Terminal as TerminalIcon,
  Plus,
  Trash2,
  Maximize2,
  Sparkles,
  Layers,
} from 'lucide-react';
import { fileSystem } from '../../services/fileSystem';
import { sound } from '../../services/sound';

interface CodeFile {
  name: string;
  content: string;
}

interface ConsoleMsg {
  type: 'log' | 'error' | 'warn';
  text: string;
  time: string;
}

interface CodeStudioProps {
  initialData?: {
    fileId?: string;
    title?: string;
    files?: Record<string, string>;
  };
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
}

const TEMPLATES: Record<string, Record<string, string>> = {
  particles: {
    'index.html': `<!DOCTYPE html>
<html>
<head>
  <style>
    body { margin: 0; background: #0b0f19; overflow: hidden; display: flex; align-items: center; justify-content: center; height: 100vh; font-family: sans-serif; color: #94a3b8; }
    canvas { display: block; border-radius: 8px; box-shadow: 0 10px 30px rgba(0,0,0,0.6); }
    #badge { position: absolute; top: 12px; left: 16px; font-size: 12px; background: rgba(15,23,42,0.8); padding: 4px 10px; border-radius: 6px; border: 1px solid #334155; }
  </style>
</head>
<body>
  <div id="badge">Click & drag to spawn particle physics fountain</div>
  <canvas id="c" width="520" height="340"></canvas>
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
    this.vy = (Math.random() - 0.7) * 9;
    this.radius = Math.random() * 3 + 2;
    this.hue = Math.random() * 80 + 180; // cyan-to-purple
    this.life = 1;
    this.decay = Math.random() * 0.02 + 0.01;
  }
  update() {
    this.x += this.vx;
    this.y += this.vy;
    this.vy += 0.2; // gravity
    this.life -= this.decay;
  }
  draw() {
    ctx.save();
    ctx.globalAlpha = Math.max(0, this.life);
    ctx.fillStyle = \`hsl(\${this.hue}, 90%, 65%)\`;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function spawn(x, y, count = 12) {
  for (let i = 0; i < count; i++) {
    particles.push(new Particle(x, y));
  }
}

canvas.addEventListener('mousemove', (e) => {
  const rect = canvas.getBoundingClientRect();
  spawn(e.clientX - rect.left, e.clientY - rect.top, 5);
});

canvas.addEventListener('mousedown', (e) => {
  const rect = canvas.getBoundingClientRect();
  spawn(e.clientX - rect.left, e.clientY - rect.top, 30);
  console.log("Spawned burst at", Math.round(e.clientX - rect.left), Math.round(e.clientY - rect.top));
});

// Periodic fountain burst
setInterval(() => {
  spawn(260, 200, 8);
}, 200);

function animate() {
  ctx.fillStyle = 'rgba(11, 15, 25, 0.25)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let i = particles.length - 1; i >= 0; i--) {
    particles[i].update();
    particles[i].draw();
    if (particles[i].life <= 0) particles.splice(i, 1);
  }
  requestAnimationFrame(animate);
}
animate();
console.log("Particle simulator compiled and running!");`,
  },
  snake: {
    'index.html': `<!DOCTYPE html>
<html>
<head>
  <style>
    body { margin: 0; background: #0f172a; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; font-family: monospace; color: #f8fafc; }
    #score { font-size: 16px; margin-bottom: 8px; font-weight: bold; }
    canvas { background: #020617; border: 2px solid #334155; border-radius: 6px; }
    #hint { margin-top: 8px; font-size: 12px; color: #64748b; }
  </style>
</head>
<body>
  <div id="score">SCORE: <span id="val">0</span></div>
  <canvas id="c" width="400" height="300"></canvas>
  <div id="hint">Use Arrow Keys or WASD to control snake</div>
  <script src="script.js"></script>
</body>
</html>`,
    'script.js': `const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const scoreEl = document.getElementById('val');
const gridSize = 20;
let snake = [{x: 8, y: 7}, {x: 7, y: 7}, {x: 6, y: 7}];
let dir = {x: 1, y: 0};
let food = {x: 14, y: 7};
let score = 0;
let gameOver = false;

function spawnFood() {
  food = {
    x: Math.floor(Math.random() * (canvas.width / gridSize)),
    y: Math.floor(Math.random() * (canvas.height / gridSize))
  };
}

window.addEventListener('keydown', (e) => {
  if ((e.key === 'ArrowUp' || e.key === 'w') && dir.y === 0) dir = {x: 0, y: -1};
  if ((e.key === 'ArrowDown' || e.key === 's') && dir.y === 0) dir = {x: 0, y: 1};
  if ((e.key === 'ArrowLeft' || e.key === 'a') && dir.x === 0) dir = {x: -1, y: 0};
  if ((e.key === 'ArrowRight' || e.key === 'd') && dir.x === 0) dir = {x: 1, y: 0};
});

function step() {
  if (gameOver) return;
  const head = {x: snake[0].x + dir.x, y: snake[0].y + dir.y};

  // Wall wrap
  const cols = canvas.width / gridSize;
  const rows = canvas.height / gridSize;
  head.x = (head.x + cols) % cols;
  head.y = (head.y + rows) % rows;

  // Collision with self
  for (let segment of snake) {
    if (segment.x === head.x && segment.y === head.y) {
      gameOver = true;
      console.warn("Game Over! Final Score:", score);
      scoreEl.innerText = score + " (GAME OVER - Press R to Restart)";
      return;
    }
  }

  snake.unshift(head);

  if (head.x === food.x && head.y === food.y) {
    score += 10;
    scoreEl.innerText = score;
    spawnFood();
    console.log("Food eaten! Score:", score);
  } else {
    snake.pop();
  }

  // Draw
  ctx.fillStyle = '#020617';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Draw Food
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(food.x * gridSize + 2, food.y * gridSize + 2, gridSize - 4, gridSize - 4);

  // Draw Snake
  snake.forEach((s, idx) => {
    ctx.fillStyle = idx === 0 ? '#38bdf8' : '#0284c7';
    ctx.fillRect(s.x * gridSize + 1, s.y * gridSize + 1, gridSize - 2, gridSize - 2);
  });
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'r' && gameOver) {
    snake = [{x: 8, y: 7}, {x: 7, y: 7}];
    dir = {x: 1, y: 0};
    score = 0;
    gameOver = false;
    scoreEl.innerText = "0";
    console.log("Game restarted!");
  }
});

setInterval(step, 120);
console.log("Retro Snake Game initialized. Focus canvas to steer!");`,
  },
  visualizer: {
    'index.html': `<!DOCTYPE html>
<html>
<head>
  <style>
    body { margin: 0; background: #030712; display: flex; align-items: center; justify-content: center; height: 100vh; overflow: hidden; font-family: monospace; }
    canvas { border-radius: 12px; }
  </style>
</head>
<body>
  <canvas id="c" width="520" height="340"></canvas>
  <script src="script.js"></script>
</body>
</html>`,
    'script.js': `const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
let time = 0;

function draw() {
  ctx.fillStyle = 'rgba(3, 7, 18, 0.2)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const bars = 36;
  const barWidth = (canvas.width - 60) / bars;

  for (let i = 0; i < bars; i++) {
    const x = 30 + i * barWidth;
    const freq = Math.sin(time * 0.05 + i * 0.2) * 80 + Math.cos(time * 0.03 + i * 0.1) * 40;
    const height = Math.abs(freq) + 20;
    const y = canvas.height / 2 - height / 2;

    const grad = ctx.createLinearGradient(0, y, 0, y + height);
    grad.addColorStop(0, '#38bdf8');
    grad.addColorStop(1, '#a855f7');

    ctx.fillStyle = grad;
    ctx.fillRect(x, y, barWidth - 3, height);
  }

  time++;
  requestAnimationFrame(draw);
}
draw();
console.log("Harmonic Wave Visualizer active!");`,
  },
};

export const CodeStudio: React.FC<CodeStudioProps> = ({ initialData, onNotify }) => {
  const [projectTitle, setProjectTitle] = useState(initialData?.title || 'Interactive Particle System');
  const [fileId, setFileId] = useState<string | undefined>(initialData?.fileId);
  const [files, setFiles] = useState<Record<string, string>>(initialData?.files || TEMPLATES.particles);
  const [activeFile, setActiveFile] = useState<string>('script.js');
  const [consoleMsgs, setConsoleMsgs] = useState<ConsoleMsg[]>([]);
  const [previewKey, setPreviewKey] = useState(0);
  const [activeTab, setActiveTab] = useState<'preview' | 'console'>('preview');
  const [newFileName, setNewFileName] = useState('');
  const [showNewFileInput, setShowNewFileInput] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  // Run the code by generating a combined HTML bundle and injecting console interceptor
  const bundleProject = () => {
    sound.playClick();
    const html = files['index.html'] || '<!DOCTYPE html><html><body></body></html>';
    const js = files['script.js'] || '';
    const css = files['style.css'] || '';

    // Intercept console inside iframe to mirror to OS console
    const interceptScript = `
      <script>
        (function() {
          const send = (type, args) => {
            try {
              const text = Array.from(args).map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
              window.parent.postMessage({ type: 'NOVA_CODE_CONSOLE', level: type, text }, '*');
            } catch(e) {}
          };
          const oldLog = console.log;
          console.log = function(...args) { send('log', args); oldLog.apply(console, args); };
          const oldWarn = console.warn;
          console.warn = function(...args) { send('warn', args); oldWarn.apply(console, args); };
          const oldErr = console.error;
          console.error = function(...args) { send('error', args); oldErr.apply(console, args); };
        })();
      </script>
    `;

    let bundled = html;
    if (css) {
      bundled = bundled.replace('</head>', `<style>${css}</style></head>`);
    }
    bundled = bundled.replace('</body>', `${interceptScript}<script>${js}</script></body>`);

    return bundled;
  };

  const handleRun = () => {
    sound.playNotification();
    setConsoleMsgs([]);
    setPreviewKey((k) => k + 1);
    onNotify?.('Compiled & Executed Code', 'success');
  };

  useEffect(() => {
    const handleMessage = (e: MessageEvent) => {
      if (e.data && e.data.type === 'NOVA_CODE_CONSOLE') {
        const now = new Date();
        const time = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        setConsoleMsgs((prev) => [
          ...prev,
          {
            type: e.data.level,
            text: e.data.text,
            time,
          },
        ]);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  const handleSave = () => {
    sound.playNotification();
    const saved = fileSystem.saveFile({
      id: fileId,
      name: projectTitle.endsWith('.html') ? projectTitle : `${projectTitle}.html`,
      type: 'code',
      folder: 'Code',
      size: `${(Object.values(files).join('').length / 1024).toFixed(1)} KB`,
      content: {
        title: projectTitle,
        files,
      },
    });
    setFileId(saved.id);
    onNotify?.(`Saved project "${saved.name}" to OS Files`, 'success');
  };

  const handleDownload = () => {
    sound.playClick();
    const bundled = bundleProject();
    const blob = new Blob([bundled], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${projectTitle.replace(/\s+/g, '_')}.html`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify?.(`Downloaded ${projectTitle}.html`, 'info');
  };

  const loadTemplate = (key: keyof typeof TEMPLATES) => {
    sound.playClick();
    setFiles(TEMPLATES[key]);
    setActiveFile(Object.keys(TEMPLATES[key])[0]);
    if (key === 'particles') setProjectTitle('Interactive Particle System');
    if (key === 'snake') setProjectTitle('Retro Snake Game');
    if (key === 'visualizer') setProjectTitle('Harmonic Wave Visualizer');
    handleRun();
  };

  const handleAddFile = () => {
    if (!newFileName.trim()) return;
    const name = newFileName.trim();
    setFiles((prev) => ({ ...prev, [name]: '// New module\n' }));
    setActiveFile(name);
    setNewFileName('');
    setShowNewFileInput(false);
  };

  const handleDeleteFile = (fName: string) => {
    if (Object.keys(files).length <= 1) return;
    const copy = { ...files };
    delete copy[fName];
    setFiles(copy);
    setActiveFile(Object.keys(copy)[0]);
  };

  const bundledCode = bundleProject();
  const fileKeys = Object.keys(files);

  return (
    <div className="flex flex-col h-full w-full bg-slate-900 text-slate-100 overflow-hidden select-none">
      {/* Top App Bar */}
      <div className="flex items-center justify-between px-3 py-2 bg-slate-950 border-b border-slate-800 text-xs">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded bg-purple-500/20 text-purple-400 flex items-center justify-center font-bold">
            <Code2 className="w-3.5 h-3.5" />
          </div>
          <input
            type="text"
            value={projectTitle}
            onChange={(e) => setProjectTitle(e.target.value)}
            className="bg-transparent font-medium text-slate-200 hover:bg-slate-800/60 focus:bg-slate-800 px-2 py-0.5 rounded outline-none border border-transparent focus:border-slate-700 transition-colors w-56 text-xs"
          />
        </div>

        {/* Templates */}
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-slate-500">Presets:</span>
          <button
            onClick={() => loadTemplate('particles')}
            className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] transition-colors"
          >
            Particles
          </button>
          <button
            onClick={() => loadTemplate('snake')}
            className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] transition-colors"
          >
            Snake Game
          </button>
          <button
            onClick={() => loadTemplate('visualizer')}
            className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] transition-colors"
          >
            Wave
          </button>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={handleRun}
            className="flex items-center gap-1.5 px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs shadow-sm transition-colors"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Run Code</span>
          </button>
          <button
            onClick={handleSave}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium text-xs transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save</span>
          </button>
          <button
            onClick={handleDownload}
            className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs transition-colors"
            title="Download Standalone HTML"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main Split Body: Multi-file tree + Editor on left | Live Runner on right */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left: Files & Editor */}
        <div className="w-1/2 flex flex-col border-r border-slate-800">
          {/* File Tab Strip */}
          <div className="flex items-center px-2 pt-1.5 bg-slate-950 border-b border-slate-800 gap-1 overflow-x-auto">
            {fileKeys.map((fileName) => (
              <div
                key={fileName}
                onClick={() => {
                  sound.playClick();
                  setActiveFile(fileName);
                }}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-t text-xs cursor-pointer border-t border-x font-mono ${
                  activeFile === fileName
                    ? 'bg-slate-900 border-slate-700 text-blue-400 font-semibold'
                    : 'bg-slate-950 border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <FileCode className="w-3 h-3 text-slate-400" />
                <span>{fileName}</span>
                {fileKeys.length > 1 && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteFile(fileName);
                    }}
                    className="hover:text-red-400 text-slate-600 ml-1"
                  >
                    ×
                  </button>
                )}
              </div>
            ))}

            {showNewFileInput ? (
              <div className="flex items-center gap-1 pl-2">
                <input
                  type="text"
                  placeholder="name.js"
                  value={newFileName}
                  onChange={(e) => setNewFileName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAddFile()}
                  className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-xs text-white outline-none w-24 font-mono"
                  autoFocus
                />
                <button
                  onClick={handleAddFile}
                  className="text-xs text-emerald-400 hover:text-emerald-300 font-bold"
                >
                  ✓
                </button>
                <button
                  onClick={() => setShowNewFileInput(false)}
                  className="text-xs text-slate-500 hover:text-slate-400"
                >
                  ✕
                </button>
              </div>
            ) : (
              <button
                onClick={() => setShowNewFileInput(true)}
                title="Add New File"
                className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white ml-1"
              >
                <Plus className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Text Code Editor with line numbers */}
          <div className="flex-1 flex overflow-hidden bg-slate-900 font-mono text-xs select-text">
            {/* Line Numbers */}
            <div className="w-10 bg-slate-950 text-slate-600 text-right pr-2 pt-3 select-none leading-5 font-mono text-[11px] border-r border-slate-800/80">
              {(files[activeFile] || '').split('\n').map((_, idx) => (
                <div key={idx}>{idx + 1}</div>
              ))}
            </div>

            {/* Code Content Textarea */}
            <textarea
              value={files[activeFile] || ''}
              onChange={(e) => {
                const val = e.target.value;
                setFiles((prev) => ({ ...prev, [activeFile]: val }));
              }}
              onKeyDown={(e) => {
                // Tab indentation support
                if (e.key === 'Tab') {
                  e.preventDefault();
                  const target = e.currentTarget;
                  const start = target.selectionStart;
                  const end = target.selectionEnd;
                  const val = target.value;
                  const updated = val.substring(0, start) + '  ' + val.substring(end);
                  setFiles((prev) => ({ ...prev, [activeFile]: updated }));
                  setTimeout(() => {
                    target.selectionStart = target.selectionEnd = start + 2;
                  }, 0);
                }
              }}
              spellCheck={false}
              className="flex-1 bg-transparent text-slate-200 p-3 pt-3 outline-none resize-none leading-5 font-mono text-xs overflow-auto whitespace-pre"
            />
          </div>
        </div>

        {/* Right: Live Interactive Output Sandbox + Console */}
        <div className="w-1/2 flex flex-col bg-slate-950">
          {/* Header Switcher */}
          <div className="flex items-center justify-between px-3 py-1.5 bg-slate-950 border-b border-slate-800 text-xs">
            <div className="flex items-center gap-1">
              <button
                onClick={() => setActiveTab('preview')}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs transition-colors ${
                  activeTab === 'preview' ? 'bg-slate-800 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Layers className="w-3.5 h-3.5 text-blue-400" />
                <span>Interactive Runtime</span>
              </button>
              <button
                onClick={() => setActiveTab('console')}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs transition-colors ${
                  activeTab === 'console' ? 'bg-slate-800 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <TerminalIcon className="w-3.5 h-3.5 text-emerald-400" />
                <span>Console ({consoleMsgs.length})</span>
              </button>
            </div>
            <button
              onClick={() => {
                sound.playClick();
                setPreviewKey((k) => k + 1);
              }}
              title="Refresh Runtime"
              className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Tab Viewport */}
          {activeTab === 'preview' ? (
            <div className="flex-1 relative bg-black flex items-center justify-center overflow-hidden">
              <iframe
                key={previewKey}
                ref={iframeRef}
                srcDoc={bundledCode}
                title="Code Sandbox Runner"
                sandbox="allow-scripts allow-same-origin"
                className="w-full h-full border-0 bg-transparent"
              />
            </div>
          ) : (
            <div className="flex-1 p-3 overflow-y-auto font-mono text-xs bg-slate-950 text-slate-300 space-y-1.5 select-text">
              {consoleMsgs.length === 0 ? (
                <div className="text-slate-600 py-4 text-center">No console output yet. Click 'Run Code' or trigger console.log()</div>
              ) : (
                consoleMsgs.map((m, idx) => (
                  <div
                    key={idx}
                    className={`flex items-start gap-2 py-0.5 border-b border-slate-900 ${
                      m.type === 'error'
                        ? 'text-red-400'
                        : m.type === 'warn'
                        ? 'text-amber-400'
                        : 'text-emerald-300'
                    }`}
                  >
                    <span className="text-slate-600 text-[10px] shrink-0 font-mono">[{m.time}]</span>
                    <span className="font-semibold text-[11px] shrink-0">{m.type.toUpperCase()}:</span>
                    <span className="break-all">{m.text}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* Status Bar */}
      <div className="flex items-center justify-between px-3 py-1 bg-slate-950 border-t border-slate-800 text-[11px] text-slate-500">
        <div className="flex items-center gap-3">
          <span>Active File: <strong className="text-slate-300 font-mono">{activeFile}</strong></span>
          <span>Runtime: <strong className="text-emerald-400 font-mono">Sandboxed HTML5 / ES6</strong></span>
        </div>
        <div>
          <span>CodeCraft IDE 3.4</span>
        </div>
      </div>
    </div>
  );
};
