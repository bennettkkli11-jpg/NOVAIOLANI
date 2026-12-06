import React, { useState, useEffect } from 'react';
import { StickyNote, Plus, Trash2, Check } from 'lucide-react';
import { sound } from '../../services/sound';

interface Note {
  id: string;
  text: string;
  color: string;
  updatedAt: string;
}

const STORAGE_KEY = 'novaos_sticky_notes';

export const NotesApp: React.FC = () => {
  const [notes, setNotes] = useState<Note[]>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) return JSON.parse(stored);
    } catch {}
    return [
      {
        id: 'n-1',
        text: 'NovaOS Launch Checklist:\n• Review spreadsheet calculation formulas\n• Test slide transitions and presenter mode\n• Publish BitLife Iolani edition & Tetris',
        color: 'amber',
        updatedAt: 'Today',
      },
      {
        id: 'n-2',
        text: 'Keyboard shortcuts:\n• Space in Tetris = Hard drop\n• F5 / Present in Slides = Fullscreen deck\n• Tab key in CodeCraft = Indent code',
        color: 'blue',
        updatedAt: 'Today',
      },
    ];
  });

  const [activeNoteId, setActiveNoteId] = useState<string>(notes[0]?.id || '');

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
    } catch {}
  }, [notes]);

  const activeNote = notes.find((n) => n.id === activeNoteId) || notes[0];

  const updateText = (text: string) => {
    setNotes((prev) =>
      prev.map((n) => (n.id === activeNoteId ? { ...n, text, updatedAt: 'Just now' } : n))
    );
  };

  const addNote = () => {
    sound.playClick();
    const newNote: Note = {
      id: `n-${Date.now()}`,
      text: 'New memo...',
      color: ['amber', 'emerald', 'blue', 'pink'][Math.floor(Math.random() * 4)],
      updatedAt: 'Just now',
    };
    setNotes((prev) => [newNote, ...prev]);
    setActiveNoteId(newNote.id);
  };

  const deleteNote = (id: string) => {
    sound.playClick();
    if (notes.length <= 1) return;
    const remaining = notes.filter((n) => n.id !== id);
    setNotes(remaining);
    setActiveNoteId(remaining[0].id);
  };

  const colorStyles: Record<string, { bg: string; border: string; text: string }> = {
    amber: { bg: 'bg-amber-950/40', border: 'border-amber-700/60', text: 'text-amber-100' },
    emerald: { bg: 'bg-emerald-950/40', border: 'border-emerald-700/60', text: 'text-emerald-100' },
    blue: { bg: 'bg-blue-950/40', border: 'border-blue-700/60', text: 'text-blue-100' },
    pink: { bg: 'bg-pink-950/40', border: 'border-pink-700/60', text: 'text-pink-100' },
  };

  const activeStyle = colorStyles[activeNote?.color || 'amber'];

  return (
    <div className="flex h-full w-full bg-slate-950 text-slate-100 overflow-hidden select-none">
      {/* Sidebar note list */}
      <div className="w-48 bg-slate-900 border-r border-slate-800 p-2 flex flex-col gap-1.5 shrink-0">
        <div className="flex items-center justify-between px-2 py-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Notes</span>
          <button
            onClick={addNote}
            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
            title="New Note"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-1">
          {notes.map((n) => (
            <div
              key={n.id}
              onClick={() => {
                sound.playClick();
                setActiveNoteId(n.id);
              }}
              className={`p-2 rounded-lg cursor-pointer text-xs border transition-colors ${
                n.id === activeNoteId
                  ? 'bg-slate-800 border-slate-700 text-white font-medium'
                  : 'bg-slate-950/40 border-transparent text-slate-400 hover:bg-slate-800/40'
              }`}
            >
              <div className="truncate text-slate-200">{n.text.split('\n')[0] || 'Empty note'}</div>
              <div className="text-[10px] text-slate-500 mt-1">{n.updatedAt}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Editor note paper */}
      <div className={`flex-1 flex flex-col p-4 ${activeStyle.bg}`}>
        <div className="flex items-center justify-between pb-2 border-b border-white/10 mb-2">
          <div className="flex items-center gap-1.5">
            {['amber', 'emerald', 'blue', 'pink'].map((c) => (
              <button
                key={c}
                onClick={() => {
                  sound.playClick();
                  setNotes((prev) =>
                    prev.map((n) => (n.id === activeNoteId ? { ...n, color: c } : n))
                  );
                }}
                className={`w-3.5 h-3.5 rounded-full transition-transform ${
                  activeNote?.color === c ? 'scale-125 ring-2 ring-white' : 'opacity-60'
                } ${
                  c === 'amber'
                    ? 'bg-amber-400'
                    : c === 'emerald'
                    ? 'bg-emerald-400'
                    : c === 'blue'
                    ? 'bg-blue-400'
                    : 'bg-pink-400'
                }`}
              />
            ))}
          </div>

          {notes.length > 1 && (
            <button
              onClick={() => deleteNote(activeNoteId)}
              className="text-slate-400 hover:text-red-400 p-1"
              title="Delete Note"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <textarea
          value={activeNote?.text || ''}
          onChange={(e) => updateText(e.target.value)}
          placeholder="Jot down notes, links, or ideas..."
          className={`flex-1 w-full bg-transparent outline-none resize-none text-xs leading-relaxed font-sans ${activeStyle.text}`}
          autoFocus
        />
      </div>
    </div>
  );
};
