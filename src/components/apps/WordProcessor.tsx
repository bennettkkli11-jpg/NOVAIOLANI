import React, { useState, useRef, useEffect } from 'react';
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  List,
  ListOrdered,
  Save,
  FolderOpen,
  Download,
  Printer,
  Search,
  Undo2,
  Redo2,
  Check,
  Star,
  Folder,
  Cloud,
  Lock,
  MessageSquare,
  ChevronDown,
  Plus,
  Minus,
  Link,
  Sparkles,
  FileCheck,
  HelpCircle,
  Eye,
  Type,
  Maximize2,
  ListChecks,
} from 'lucide-react';
import { fileSystem } from '../../services/fileSystem';
import { sound } from '../../services/sound';

interface WordProcessorProps {
  initialData?: {
    fileId?: string;
    title?: string;
    body?: string;
  };
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
}

export const WordProcessor: React.FC<WordProcessorProps> = ({ initialData, onNotify }) => {
  const [docTitle, setDocTitle] = useState(initialData?.title || 'Untitled document');
  const [fileId, setFileId] = useState<string | undefined>(initialData?.fileId);
  const editorRef = useRef<HTMLDivElement>(null);

  const [wordCount, setWordCount] = useState(0);
  const [charCount, setCharCount] = useState(0);
  const [fontSize, setFontSize] = useState('11');
  const [fontFamily, setFontFamily] = useState('Arial');
  const [textStyle, setTextStyle] = useState('p');
  const [isSaved, setIsSaved] = useState(true);
  const [isStarred, setIsStarred] = useState(false);
  const [zoom, setZoom] = useState('100%');
  const [editingMode, setEditingMode] = useState<'editing' | 'suggesting' | 'viewing'>('editing');

  // Menus Dropdowns State
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [openFileDialog, setOpenFileDialog] = useState(false);

  useEffect(() => {
    if (editorRef.current) {
      if (initialData?.body) {
        editorRef.current.innerHTML = initialData.body;
      } else if (!fileId) {
        editorRef.current.innerHTML = `<h1>Untitled document</h1><p>Start typing or paste your content here. Format typography with the Google Docs toolbar above or choose a preset template.</p>`;
      }
      updateCounts();
    }
  }, [initialData]);

  const updateCounts = () => {
    if (!editorRef.current) return;
    const text = editorRef.current.innerText || '';
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    setWordCount(words);
    setCharCount(text.length);
    setIsSaved(false);
  };

  const execCmd = (cmd: string, val: string | undefined = undefined) => {
    sound.playClick();
    document.execCommand(cmd, false, val);
    if (editorRef.current) {
      editorRef.current.focus();
      updateCounts();
    }
  };

  const handleSave = () => {
    sound.playNotification();
    const contentHtml = editorRef.current?.innerHTML || '';
    const saved = fileSystem.saveFile({
      id: fileId,
      name: docTitle.endsWith('.doc') || docTitle.endsWith('.docx') ? docTitle : `${docTitle}.doc`,
      type: 'doc',
      folder: 'Documents',
      size: `${Math.round((contentHtml.length / 1024) * 10) / 10 || 1.2} KB`,
      content: {
        title: docTitle,
        body: contentHtml,
      },
    });
    setFileId(saved.id);
    setIsSaved(true);
    onNotify?.(`Saved "${saved.name}" to Google Drive / OS Documents`, 'success');
  };

  const handleDownload = () => {
    sound.playClick();
    const content = editorRef.current?.innerHTML || '';
    const blob = new Blob([
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${docTitle}</title><style>body{font-family:Arial,sans-serif;max-width:800px;margin:40px auto;line-height:1.6;padding:40px;color:#202124;}</style></head><body>${content}</body></html>`
    ], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${docTitle.replace(/\s+/g, '_')}.html`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify?.(`Downloaded ${docTitle}.html`, 'info');
  };

  const applyTemplate = (name: string) => {
    sound.playClick();
    if (!editorRef.current) return;
    if (name === 'agenda') {
      setDocTitle('Meeting Agenda');
      editorRef.current.innerHTML = `<h1>Meeting Agenda</h1><p><strong>Date:</strong> November 7, 2026 | <strong>Time:</strong> 10:00 AM PST</p><h2>1. Key Metrics & Goals</h2><ul><li>Quarterly recurring revenue (+18% QoQ)</li><li>Infrastructure cloud compute optimization</li></ul><h2>2. Engineering Updates</h2><ul><li>NovaOS Web Desktop release milestones</li><li>Google Docs, Sheets & Slides authenticity polish</li></ul><h2>3. Action Items</h2><ul><li>Finalize developer submission guidelines</li><li>Schedule architecture review</li></ul>`;
    } else if (name === 'proposal') {
      setDocTitle('Project Proposal');
      editorRef.current.innerHTML = `<h1>Project Proposal</h1><p><strong>Author:</strong> Lead Architect | <strong>Status:</strong> Under Review</p><h2>Executive Summary</h2><p>This proposal outlines the high-performance browser desktop application suite.</p><h2>Core Objectives</h2><ol><li><strong>Zero Latency Local Editing:</strong> Client-authoritative filesystem storage.</li><li><strong>Declarative Window Management:</strong> Dynamic z-index layering and smooth composite transitions.</li><li><strong>Extensible Store Framework:</strong> Modular application packages.</li></ol><blockquote>"Fast tools amplify human intellect."</blockquote>`;
    } else {
      setDocTitle('Untitled document');
      editorRef.current.innerHTML = `<h1>Untitled document</h1><p>Begin typing here...</p>`;
    }
    updateCounts();
  };

  const handleSearchReplace = () => {
    if (!searchQuery || !editorRef.current) return;
    const html = editorRef.current.innerHTML;
    const regex = new RegExp(searchQuery, 'gi');
    editorRef.current.innerHTML = html.replace(regex, replaceQuery);
    updateCounts();
    setShowSearch(false);
    onNotify?.(`Replaced occurrences of "${searchQuery}" with "${replaceQuery}"`, 'info');
  };

  const existingDocs = fileSystem.getFiles().filter((f) => f.type === 'doc');

  return (
    <div
      onClick={() => setActiveMenu(null)}
      className="flex flex-col h-full w-full bg-[#f8f9fa] dark:bg-slate-950 text-[#202124] dark:text-slate-100 select-text overflow-hidden font-sans"
    >
      {/* GOOGLE DOCS TOP NAVIGATION BRAND BAR */}
      <div className="flex items-center justify-between px-4 py-2 bg-white dark:bg-slate-900 border-b border-[#dadce0] dark:border-slate-800 text-xs shrink-0 z-30">
        <div className="flex items-center gap-3">
          {/* Docs Authentic Blue Icon */}
          <div className="w-9 h-9 rounded-lg bg-[#2684fc] flex items-center justify-center text-white shadow-sm shrink-0">
            <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
              <path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z" />
            </svg>
          </div>

          <div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={docTitle}
                onChange={(e) => {
                  setDocTitle(e.target.value);
                  setIsSaved(false);
                }}
                className="font-medium text-sm text-[#202124] dark:text-slate-100 bg-transparent hover:bg-[#f1f3f4] dark:hover:bg-slate-800 focus:bg-white dark:focus:bg-slate-800 px-2 py-0.5 rounded outline-none border border-transparent focus:border-[#1a73e8] transition-colors w-64"
              />
              <button
                onClick={() => setIsStarred(!isStarred)}
                className={`p-1 rounded hover:bg-[#f1f3f4] dark:hover:bg-slate-800 ${isStarred ? 'text-amber-400' : 'text-slate-400'}`}
                title="Star"
              >
                <Star className={`w-4 h-4 ${isStarred ? 'fill-current' : ''}`} />
              </button>
              <button
                onClick={() => setOpenFileDialog(true)}
                className="p-1 rounded hover:bg-[#f1f3f4] dark:hover:bg-slate-800 text-slate-500"
                title="Move"
              >
                <Folder className="w-4 h-4" />
              </button>
              <span className="text-[11px] text-slate-500 flex items-center gap-1 pl-1">
                <Cloud className="w-3.5 h-3.5 text-slate-400" />
                {isSaved ? 'Saved to Drive' : 'Saving...'}
              </span>
            </div>

            {/* Google Docs Authentic Dropdown Menus */}
            <div className="flex items-center gap-1 text-[12px] text-[#3c4043] dark:text-slate-300 font-normal relative mt-0.5">
              {[
                'File',
                'Edit',
                'View',
                'Insert',
                'Format',
                'Tools',
                'Extensions',
                'Help',
              ].map((menu) => (
                <div key={menu} className="relative">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveMenu(activeMenu === menu ? null : menu);
                    }}
                    className={`px-2 py-0.5 rounded hover:bg-[#f1f3f4] dark:hover:bg-slate-800 transition-colors ${
                      activeMenu === menu ? 'bg-[#e8f0fe] text-[#1a73e8] font-medium' : ''
                    }`}
                  >
                    {menu}
                  </button>

                  {/* Dropdown Popup */}
                  {activeMenu === menu && (
                    <div className="absolute top-full left-0 mt-1 w-56 bg-white dark:bg-slate-900 border border-[#dadce0] dark:border-slate-800 rounded-lg shadow-xl py-1 z-50 text-xs text-[#202124] dark:text-slate-200">
                      {menu === 'File' && (
                        <>
                          <button
                            onClick={() => {
                              applyTemplate('blank');
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800 flex items-center justify-between"
                          >
                            <span>New document</span>
                            <span className="text-[10px] text-slate-400">Ctrl+N</span>
                          </button>
                          <button
                            onClick={() => {
                              setOpenFileDialog(true);
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800"
                          >
                            Open...
                          </button>
                          <button
                            onClick={() => {
                              handleSave();
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800 flex items-center justify-between font-semibold text-[#1a73e8]"
                          >
                            <span>Save to Drive</span>
                            <span className="text-[10px]">Ctrl+S</span>
                          </button>
                          <button
                            onClick={() => {
                              handleDownload();
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800"
                          >
                            Download (.html)
                          </button>
                          <div className="my-1 border-t border-[#dadce0] dark:border-slate-800" />
                          <button
                            onClick={() => {
                              window.print();
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800 flex items-center justify-between"
                          >
                            <span>Print</span>
                            <span className="text-[10px] text-slate-400">Ctrl+P</span>
                          </button>
                        </>
                      )}

                      {menu === 'Edit' && (
                        <>
                          <button
                            onClick={() => {
                              execCmd('undo');
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800"
                          >
                            Undo
                          </button>
                          <button
                            onClick={() => {
                              execCmd('redo');
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800"
                          >
                            Redo
                          </button>
                          <div className="my-1 border-t border-[#dadce0] dark:border-slate-800" />
                          <button
                            onClick={() => {
                              setShowSearch(true);
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800"
                          >
                            Find and replace
                          </button>
                        </>
                      )}

                      {menu === 'Insert' && (
                        <>
                          <button
                            onClick={() => {
                              execCmd('insertHorizontalRule');
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800"
                          >
                            Horizontal line
                          </button>
                          <button
                            onClick={() => {
                              const link = prompt('Enter URL:');
                              if (link) execCmd('createLink', link);
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800"
                          >
                            Link...
                          </button>
                        </>
                      )}

                      {menu === 'Format' && (
                        <>
                          <button
                            onClick={() => {
                              execCmd('bold');
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800 font-bold"
                          >
                            Bold
                          </button>
                          <button
                            onClick={() => {
                              execCmd('italic');
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800 italic"
                          >
                            Italic
                          </button>
                          <button
                            onClick={() => {
                              execCmd('underline');
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800 underline"
                          >
                            Underline
                          </button>
                        </>
                      )}

                      {(menu === 'View' || menu === 'Tools' || menu === 'Extensions' || menu === 'Help') && (
                        <div className="px-4 py-2 text-slate-400 text-[11px]">
                          Google Docs {menu} tools active.
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Header Actions */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => onNotify?.('Comment history: 0 unresolved comments', 'info')}
            className="p-2 rounded-full hover:bg-[#f1f3f4] dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
            title="Comment history"
          >
            <MessageSquare className="w-4 h-4" />
          </button>

          {/* Authentic Google Blue Share Button */}
          <button
            onClick={() => {
              sound.playNotification();
              onNotify?.('Share permissions: Link copied to clipboard', 'success');
            }}
            className="flex items-center gap-2 px-4 py-2 rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white font-medium text-xs shadow-sm transition-colors"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Share</span>
          </button>
        </div>
      </div>

      {/* GOOGLE DOCS SECONDARY FORMATTING TOOLBAR */}
      <div className="flex flex-wrap items-center gap-1 px-4 py-1 bg-[#edf2fa] dark:bg-slate-900 border-b border-[#dadce0] dark:border-slate-800 text-xs shrink-0 z-20">
        {/* Undo / Redo / Print */}
        <button
          onClick={() => execCmd('undo')}
          title="Undo (Ctrl+Z)"
          className="p-1.5 rounded hover:bg-[#e2e7f0] dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
        >
          <Undo2 className="w-4 h-4" />
        </button>
        <button
          onClick={() => execCmd('redo')}
          title="Redo (Ctrl+Y)"
          className="p-1.5 rounded hover:bg-[#e2e7f0] dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
        >
          <Redo2 className="w-4 h-4" />
        </button>
        <button
          onClick={() => window.print()}
          title="Print"
          className="p-1.5 rounded hover:bg-[#e2e7f0] dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
        >
          <Printer className="w-4 h-4" />
        </button>

        <div className="h-4 w-[1px] bg-[#dadce0] dark:bg-slate-800 mx-1" />

        {/* Zoom */}
        <select
          value={zoom}
          onChange={(e) => setZoom(e.target.value)}
          className="bg-transparent text-[#3c4043] dark:text-slate-200 hover:bg-[#e2e7f0] dark:hover:bg-slate-800 px-1.5 py-1 rounded text-xs outline-none cursor-pointer"
        >
          <option value="50%">50%</option>
          <option value="75%">75%</option>
          <option value="100%">100%</option>
          <option value="125%">125%</option>
          <option value="150%">150%</option>
        </select>

        <div className="h-4 w-[1px] bg-[#dadce0] dark:bg-slate-800 mx-1" />

        {/* Text Styles (Normal text, Title, Subtitle, Heading 1, Heading 2) */}
        <select
          value={textStyle}
          onChange={(e) => {
            setTextStyle(e.target.value);
            if (e.target.value === 'p') execCmd('formatBlock', '<p>');
            if (e.target.value === 'h1') execCmd('formatBlock', '<h1>');
            if (e.target.value === 'h2') execCmd('formatBlock', '<h2>');
            if (e.target.value === 'h3') execCmd('formatBlock', '<h3>');
          }}
          className="bg-transparent text-[#3c4043] dark:text-slate-200 hover:bg-[#e2e7f0] dark:hover:bg-slate-800 px-2 py-1 rounded text-xs outline-none cursor-pointer font-medium"
        >
          <option value="p">Normal text</option>
          <option value="h1">Heading 1</option>
          <option value="h2">Heading 2</option>
          <option value="h3">Heading 3</option>
        </select>

        <div className="h-4 w-[1px] bg-[#dadce0] dark:bg-slate-800 mx-1" />

        {/* Font Family */}
        <select
          value={fontFamily}
          onChange={(e) => {
            setFontFamily(e.target.value);
            execCmd('fontName', e.target.value);
          }}
          className="bg-transparent text-[#3c4043] dark:text-slate-200 hover:bg-[#e2e7f0] dark:hover:bg-slate-800 px-2 py-1 rounded text-xs outline-none cursor-pointer w-28 truncate"
        >
          <option value="Arial">Arial</option>
          <option value="Roboto">Roboto</option>
          <option value="Georgia">Georgia</option>
          <option value="Garamond">Garamond</option>
          <option value="Times New Roman">Times New Roman</option>
          <option value="Plus Jakarta Sans">Plus Jakarta Sans</option>
          <option value="JetBrains Mono">JetBrains Mono</option>
        </select>

        <div className="h-4 w-[1px] bg-[#dadce0] dark:bg-slate-800 mx-1" />

        {/* Font Size decrease / input / increase */}
        <div className="flex items-center bg-white/60 dark:bg-slate-800/60 rounded border border-[#dadce0] dark:border-slate-700 px-1">
          <button
            onClick={() => {
              const next = Math.max(8, parseInt(fontSize, 10) - 1);
              setFontSize(String(next));
              execCmd('fontSize', next <= 10 ? '2' : next <= 14 ? '3' : '4');
            }}
            className="p-1 hover:bg-[#e2e7f0] dark:hover:bg-slate-700 rounded text-slate-600 dark:text-slate-300"
          >
            <Minus className="w-3 h-3" />
          </button>
          <span className="px-2 font-mono text-xs w-6 text-center">{fontSize}</span>
          <button
            onClick={() => {
              const next = Math.min(72, parseInt(fontSize, 10) + 1);
              setFontSize(String(next));
              execCmd('fontSize', next <= 10 ? '2' : next <= 14 ? '3' : '4');
            }}
            className="p-1 hover:bg-[#e2e7f0] dark:hover:bg-slate-700 rounded text-slate-600 dark:text-slate-300"
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>

        <div className="h-4 w-[1px] bg-[#dadce0] dark:bg-slate-800 mx-1" />

        {/* Inline Formatting (B I U S Color) */}
        <button
          onClick={() => execCmd('bold')}
          className="p-1.5 rounded hover:bg-[#e2e7f0] dark:hover:bg-slate-800 text-[#3c4043] dark:text-slate-200 font-bold"
          title="Bold (Ctrl+B)"
        >
          <Bold className="w-4 h-4" />
        </button>
        <button
          onClick={() => execCmd('italic')}
          className="p-1.5 rounded hover:bg-[#e2e7f0] dark:hover:bg-slate-800 text-[#3c4043] dark:text-slate-200 italic"
          title="Italic (Ctrl+I)"
        >
          <Italic className="w-4 h-4" />
        </button>
        <button
          onClick={() => execCmd('underline')}
          className="p-1.5 rounded hover:bg-[#e2e7f0] dark:hover:bg-slate-800 text-[#3c4043] dark:text-slate-200 underline"
          title="Underline (Ctrl+U)"
        >
          <Underline className="w-4 h-4" />
        </button>
        <button
          onClick={() => execCmd('strikeThrough')}
          className="p-1.5 rounded hover:bg-[#e2e7f0] dark:hover:bg-slate-800 text-[#3c4043] dark:text-slate-200"
          title="Strikethrough"
        >
          <Strikethrough className="w-4 h-4" />
        </button>

        <div className="h-4 w-[1px] bg-[#dadce0] dark:bg-slate-800 mx-1" />

        {/* Alignments */}
        <button
          onClick={() => execCmd('justifyLeft')}
          className="p-1.5 rounded hover:bg-[#e2e7f0] dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Align Left"
        >
          <AlignLeft className="w-4 h-4" />
        </button>
        <button
          onClick={() => execCmd('justifyCenter')}
          className="p-1.5 rounded hover:bg-[#e2e7f0] dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Align Center"
        >
          <AlignCenter className="w-4 h-4" />
        </button>
        <button
          onClick={() => execCmd('justifyRight')}
          className="p-1.5 rounded hover:bg-[#e2e7f0] dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Align Right"
        >
          <AlignRight className="w-4 h-4" />
        </button>

        <div className="h-4 w-[1px] bg-[#dadce0] dark:bg-slate-800 mx-1" />

        {/* Bulleted & Numbered Lists */}
        <button
          onClick={() => execCmd('insertUnorderedList')}
          className="p-1.5 rounded hover:bg-[#e2e7f0] dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Bulleted list"
        >
          <List className="w-4 h-4" />
        </button>
        <button
          onClick={() => execCmd('insertOrderedList')}
          className="p-1.5 rounded hover:bg-[#e2e7f0] dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          title="Numbered list"
        >
          <ListOrdered className="w-4 h-4" />
        </button>

        {/* Search & Templates Right Bar */}
        <div className="flex items-center gap-1.5 ml-auto">
          <button
            onClick={() => setShowSearch(!showSearch)}
            className={`p-1.5 rounded transition-colors ${
              showSearch ? 'bg-[#1a73e8] text-white' : 'hover:bg-[#e2e7f0] dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400'
            }`}
            title="Find & Replace"
          >
            <Search className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Find and Replace Drawer */}
      {showSearch && (
        <div className="flex items-center gap-2 px-4 py-2 bg-white dark:bg-slate-900 border-b border-[#dadce0] dark:border-slate-800 text-xs">
          <input
            type="text"
            placeholder="Find"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="px-3 py-1 rounded bg-[#f1f3f4] dark:bg-slate-800 border border-[#dadce0] dark:border-slate-700 text-[#202124] dark:text-slate-100 outline-none w-48 text-xs"
          />
          <input
            type="text"
            placeholder="Replace with"
            value={replaceQuery}
            onChange={(e) => setReplaceQuery(e.target.value)}
            className="px-3 py-1 rounded bg-[#f1f3f4] dark:bg-slate-800 border border-[#dadce0] dark:border-slate-700 text-[#202124] dark:text-slate-100 outline-none w-48 text-xs"
          />
          <button
            onClick={handleSearchReplace}
            className="px-3 py-1 bg-[#1a73e8] hover:bg-[#1557b0] text-white rounded font-medium text-xs transition-colors"
          >
            Replace all
          </button>
          <button
            onClick={() => setShowSearch(false)}
            className="text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 text-xs ml-auto"
          >
            Close
          </button>
        </div>
      )}

      {/* HORIZONTAL RULER BAR */}
      <div className="bg-white dark:bg-slate-900 border-b border-[#dadce0] dark:border-slate-800 h-6 flex items-center justify-center shrink-0 overflow-hidden select-none">
        <div className="w-[816px] h-full bg-[#f8f9fa] dark:bg-slate-800/40 border-x border-[#dadce0] dark:border-slate-700 flex items-center justify-between px-8 text-[9px] font-mono text-slate-400">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((inch) => (
            <div key={inch} className="flex flex-col items-center">
              <span>{inch}</span>
              <div className="w-[1px] h-1.5 bg-slate-300 dark:bg-slate-600 mt-0.5" />
            </div>
          ))}
        </div>
      </div>

      {/* DOCUMENT CANVAS WORKSPACE */}
      <div className="flex-1 overflow-y-auto p-8 flex justify-center bg-[#f8f9fa] dark:bg-slate-950">
        <div
          ref={editorRef}
          contentEditable
          onInput={updateCounts}
          style={{ fontFamily }}
          className="w-[816px] min-h-[1056px] bg-white text-[#202124] p-16 rounded-sm shadow-[0_1px_3px_1px_rgba(60,64,67,0.15)] border border-[#dadce0] outline-none leading-relaxed prose prose-slate max-w-none focus:ring-1 focus:ring-[#1a73e8]"
          spellCheck={false}
        />
      </div>

      {/* GOOGLE DOCS STATUS BAR */}
      <div className="flex items-center justify-between px-4 py-1.5 bg-white dark:bg-slate-900 border-t border-[#dadce0] dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
        <div className="flex items-center gap-4">
          <span>Page 1 of 1</span>
          <span>Words: <strong className="text-slate-700 dark:text-slate-200 font-mono">{wordCount}</strong></span>
          <span>Characters: <strong className="text-slate-700 dark:text-slate-200 font-mono">{charCount}</strong></span>
        </div>
        <div className="flex items-center gap-2">
          <span>Google Docs Canvas</span>
        </div>
      </div>

      {/* Open File Modal */}
      {openFileDialog && (
        <div className="absolute inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl p-5 w-96 shadow-2xl">
            <h3 className="text-sm font-semibold text-[#202124] dark:text-slate-100 mb-3">Open Google Doc</h3>
            <div className="max-h-60 overflow-y-auto space-y-1 mb-4">
              {existingDocs.length === 0 ? (
                <div className="text-xs text-slate-500 py-4 text-center">No saved Google Docs found</div>
              ) : (
                existingDocs.map((doc) => (
                  <button
                    key={doc.id}
                    onClick={() => {
                      setFileId(doc.id);
                      setDocTitle(doc.name);
                      if (editorRef.current && doc.content?.body) {
                        editorRef.current.innerHTML = doc.content.body;
                        updateCounts();
                      }
                      setOpenFileDialog(false);
                      setIsSaved(true);
                      onNotify?.(`Loaded "${doc.name}"`, 'info');
                    }}
                    className="w-full text-left px-3 py-2 rounded hover:bg-[#f1f3f4] dark:hover:bg-slate-800 text-xs flex items-center justify-between transition-colors"
                  >
                    <span className="text-[#202124] dark:text-slate-200 font-medium truncate">{doc.name}</span>
                    <span className="text-slate-400 text-[11px] font-mono">{doc.updatedAt}</span>
                  </button>
                ))
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setOpenFileDialog(false)}
                className="px-4 py-1.5 rounded bg-[#f1f3f4] dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300"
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
