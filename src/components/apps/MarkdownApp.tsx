import React, { useState } from 'react';
import { FileText, Download, Copy, Check, Eye, Edit3, Trash2 } from 'lucide-react';
import { sound } from '../../services/sound';

const DEFAULT_MARKDOWN = `# Welcome to Nova Markdown
Distraction-free Markdown editor with live HTML preview.

## Features
- **Bold** and *italic* text formatting
- Bullet and numbered lists
- Code blocks and \`inline code\`
- Instant export and copy

\`\`\
const greeting = "Hello, NovaOS!";
console.log(greeting);
\`\`\

### Get Started
Type your markdown on the left and see the rendered preview on the right!
`;

export const MarkdownApp: React.FC<{ onNotify?: (msg: string, type?: 'info' | 'success' | 'warning') => void }> = ({ onNotify }) => {
  const [content, setContent] = useState<string>(DEFAULT_MARKDOWN);
  const [viewMode, setViewMode] = useState<'split' | 'edit' | 'preview'>('split');
  const [copied, setCopied] = useState<boolean>(false);

  const handleCopy = () => {
    sound.playClick();
    try {
      navigator.clipboard.writeText(content);
      setCopied(true);
      onNotify?.('Markdown copied to clipboard', 'success');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify?.('Copy failed', 'warning');
    }
  };

  const handleDownload = () => {
    sound.playClick();
    try {
      const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'document.md';
      a.click();
      URL.revokeObjectURL(url);
      onNotify?.('Markdown file downloaded', 'success');
    } catch {
      onNotify?.('Download failed', 'warning');
    }
  };

  // Simple safe markdown renderer helper
  const renderMarkdown = (text: string) => {
    const lines = text.split('\n');
    return lines.map((line, idx) => {
      if (line.startsWith('# ')) {
        return <h1 key={idx} className="text-2xl font-bold text-slate-900 mt-4 mb-2">{line.slice(2)}</h1>;
      }
      if (line.startsWith('## ')) {
        return <h2 key={idx} className="text-xl font-bold text-slate-800 mt-3 mb-1.5">{line.slice(3)}</h2>;
      }
      if (line.startsWith('### ')) {
        return <h3 key={idx} className="text-lg font-semibold text-slate-800 mt-2.5 mb-1">{line.slice(4)}</h3>;
      }
      if (line.startsWith('- ')) {
        return <li key={idx} className="list-disc ml-5 text-slate-700 my-0.5">{line.slice(2)}</li>;
      }
      if (line.startsWith('```')) {
        return <div key={idx} className="font-mono bg-slate-900 text-amber-300 p-3 rounded-lg text-xs my-2 overflow-x-auto">{line}</div>;
      }
      if (!line.trim()) {
        return <div key={idx} className="h-2" />;
      }
      return <p key={idx} className="text-slate-700 my-1 leading-relaxed">{line}</p>;
    });
  };

  return (
    <div className="flex flex-col h-full w-full bg-white text-slate-900 select-text overflow-hidden">
      {/* Top Toolbar */}
      <div className="flex items-center justify-between px-4 py-2.5 bg-slate-100 border-b border-slate-200 text-xs shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-md bg-[#5433EB]/10 text-[#5433EB] flex items-center justify-center">
            <FileText className="w-3.5 h-3.5" />
          </div>
          <span className="font-bold text-slate-900">Markdown Studio</span>
          <span className="text-slate-400">·</span>
          <span className="font-mono text-[11px] text-slate-500">{content.length} chars</span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center bg-white rounded-lg p-0.5 border border-slate-200 shadow-sm">
            <button
              type="button"
              onClick={() => { sound.playClick(); setViewMode('edit'); }}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${viewMode === 'edit' ? 'bg-[#5433EB] text-white' : 'text-slate-600 hover:text-slate-900'}`}
            >
              Edit
            </button>
            <button
              type="button"
              onClick={() => { sound.playClick(); setViewMode('split'); }}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${viewMode === 'split' ? 'bg-[#5433EB] text-white' : 'text-slate-600 hover:text-slate-900'}`}
            >
              Split
            </button>
            <button
              type="button"
              onClick={() => { sound.playClick(); setViewMode('preview'); }}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${viewMode === 'preview' ? 'bg-[#5433EB] text-white' : 'text-slate-600 hover:text-slate-900'}`}
            >
              Preview
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-medium shadow-sm transition-colors"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-slate-500" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownload}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#5433EB] hover:bg-[#4323D8] text-white font-medium shadow-sm transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export .md</span>
          </button>
        </div>
      </div>

      {/* Main Area */}
      <div className={`flex-1 grid overflow-hidden ${viewMode === 'split' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'}`}>
        {(viewMode === 'split' || viewMode === 'edit') && (
          <div className="flex flex-col h-full bg-slate-50 border-r border-slate-200">
            <div className="px-4 py-1.5 bg-slate-100/80 border-b border-slate-200 text-[11px] font-mono font-semibold text-slate-500 uppercase tracking-wider">
              Markdown Editor
            </div>
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Type markdown here..."
              className="flex-1 w-full p-4 font-mono text-xs bg-transparent text-slate-900 resize-none outline-none leading-relaxed"
            />
          </div>
        )}

        {(viewMode === 'split' || viewMode === 'preview') && (
          <div className="flex flex-col h-full bg-white overflow-y-auto">
            <div className="px-4 py-1.5 bg-slate-100/80 border-b border-slate-200 text-[11px] font-mono font-semibold text-slate-500 uppercase tracking-wider">
              Live Preview
            </div>
            <div className="flex-1 p-6 space-y-2 text-sm leading-relaxed">
              {renderMarkdown(content)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
