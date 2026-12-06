import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Drum,
  Music,
  PauseCircle,
  Sliders,
  Sparkles,
  Volume2,
} from 'lucide-react';
import {
  INSTRUMENT_FAMILIES,
  INSTRUMENTS,
  InstrumentFamily,
  InstrumentPreset,
  TranspositionOverrideMode,
  resolveTransposeSemitones,
  synthEngine,
  transposeFrequency,
} from '../../services/synthEngine';
import { sound } from '../../services/sound';

interface PianoKey {
  id: string;
  midi: number;
  noteName: string;
  octave: number;
  label: string;
  isBlack: boolean;
  freq: number;
  whiteIndex: number;
  keyHint?: string;
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_DISPLAY_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const BLACK_SET = new Set([1, 3, 6, 8, 10]);

const KEYBOARD_MAP: Record<string, number> = {
  a: 0,
  w: 1,
  s: 2,
  e: 3,
  d: 4,
  f: 5,
  t: 6,
  g: 7,
  y: 8,
  h: 9,
  u: 10,
  j: 11,
  k: 12,
  o: 13,
  l: 14,
  p: 15,
  ';': 16,
  "'": 17,
};

const SEMITONE_TO_KEY_HINT: Record<number, string> = Object.entries(KEYBOARD_MAP).reduce(
  (acc, [key, semi]) => {
    acc[semi] = key.toUpperCase();
    return acc;
  },
  {} as Record<number, string>
);

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function formatConcertMidi(midi: number): string {
  const clamped = Math.max(12, Math.min(120, midi));
  const oct = Math.floor(clamped / 12) - 1;
  const note = FLAT_DISPLAY_NAMES[((clamped % 12) + 12) % 12];
  return `${note}${oct}`;
}

const CHORDS: Array<{ label: string; intervals: number[] }> = [
  { label: 'Maj', intervals: [0, 4, 7] },
  { label: 'Min', intervals: [0, 3, 7] },
  { label: '7th', intervals: [0, 4, 7, 10] },
  { label: 'Maj7', intervals: [0, 4, 7, 11] },
];

const CHORD_ROOT_OPTIONS: Array<{ id: 'C' | 'Bb' | 'Eb' | 'F' | 'G'; label: string; offset: number }> = [
  { id: 'C', label: 'C', offset: 0 },
  { id: 'Bb', label: 'Bb', offset: -2 },
  { id: 'Eb', label: 'Eb', offset: 3 },
  { id: 'F', label: 'F', offset: 5 },
  { id: 'G', label: 'G', offset: 7 },
];

const TRANSPOSITION_OPTIONS: Array<{
  id: TranspositionOverrideMode;
  label: string;
  title: string;
}> = [
  { id: 'auto', label: 'Auto Key', title: 'Automatically follow the selected instrument key (C, Bb, Eb, F)' },
  { id: 'C', label: 'Concert C', title: 'Concert Pitch (0 semitones)' },
  { id: 'Bb', label: 'Bb (-2)', title: 'Transpose to Bb (-2 semitones: written C sounds Bb)' },
  { id: 'Eb_high', label: 'Eb (+3)', title: 'Transpose to High Eb (+3 semitones: written C sounds Eb4)' },
  { id: 'Eb_alto', label: 'Eb (-9)', title: 'Transpose to Alto/Bari Eb (-9 semitones: written C4 sounds Eb3)' },
];

type KeyFilter = 'all' | 'Bb' | 'Eb' | 'CF';

const DRUM_PADS: Array<{
  id: 'kick' | 'snare' | 'hihat' | 'crash' | 'cymbal_bell';
  label: string;
}> = [
  { id: 'kick', label: 'Kick' },
  { id: 'snare', label: 'Snare' },
  { id: 'hihat', label: 'Hat' },
  { id: 'crash', label: 'Crash' },
  { id: 'cymbal_bell', label: 'Chime' },
];

export const SynthApp: React.FC = () => {
  const [selectedFamily, setSelectedFamily] = useState<InstrumentFamily>('brass');
  const [keyFilter, setKeyFilter] = useState<KeyFilter>('all');
  const [selectedPresetId, setSelectedPresetId] = useState<string>('trumpet');
  const [transpositionMode, setTranspositionMode] = useState<TranspositionOverrideMode>('auto');
  const [chordRootId, setChordRootId] = useState<'C' | 'Bb' | 'Eb' | 'F' | 'G'>('Bb');
  const [baseOctave, setBaseOctave] = useState<number>(4);
  const [visibleOctaves, setVisibleOctaves] = useState<1 | 2 | 3>(2);
  const [autoOctave, setAutoOctave] = useState<boolean>(true);
  const [volume, setVolume] = useState<number>(0.75);
  const [reverb, setReverb] = useState<number>(0.28);
  const [sustainPedal, setSustainPedal] = useState<boolean>(false);
  const [activeNotes, setActiveNotes] = useState<Set<string>>(new Set());
  const [lastSoundedNote, setLastSoundedNote] = useState<string | null>(null);
  const [activeDrum, setActiveDrum] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const activePointerKeysRef = useRef<Map<number, string>>(new Map());
  const activeKeyboardKeysRef = useRef<Map<string, string>>(new Map());

  const selectedPreset: InstrumentPreset = useMemo(() => {
    return INSTRUMENTS.find((inst) => inst.id === selectedPresetId) || INSTRUMENTS[0];
  }, [selectedPresetId]);

  const activeTransposeSemitones = useMemo(
    () => resolveTransposeSemitones(selectedPreset, transpositionMode),
    [selectedPreset, transpositionMode]
  );

  const displayedInstruments = useMemo(() => {
    if (keyFilter === 'Bb') {
      return INSTRUMENTS.filter((inst) => inst.transpositionKey === 'Bb');
    }
    if (keyFilter === 'Eb') {
      return INSTRUMENTS.filter((inst) => inst.transpositionKey === 'Eb');
    }
    if (keyFilter === 'CF') {
      return INSTRUMENTS.filter(
        (inst) => inst.transpositionKey === 'C' || inst.transpositionKey === 'F'
      );
    }
    return INSTRUMENTS.filter((inst) => inst.family === selectedFamily);
  }, [keyFilter, selectedFamily]);

  // Build visible chromatic keys across Octaves 1..7 (up to C8 = MIDI 108)
  const pianoKeys = useMemo<PianoKey[]>(() => {
    const startMidi = (baseOctave + 1) * 12; // C of baseOctave (C4 = 60)
    const maxMidi = 108; // C8
    const count = visibleOctaves * 12 + 1;
    const keys: PianoKey[] = [];
    let whiteCount = 0;

    for (let offset = 0; offset < count; offset++) {
      const midi = startMidi + offset;
      if (midi > maxMidi) break;
      const semitoneInOct = midi % 12;
      const octave = Math.floor(midi / 12) - 1;
      const noteName = NOTE_NAMES[semitoneInOct];
      const isBlack = BLACK_SET.has(semitoneInOct);
      const label = `${noteName}${octave}`;
      const whiteIndex = isBlack ? whiteCount - 1 : whiteCount;
      if (!isBlack) {
        whiteCount++;
      }
      keys.push({
        id: `midi-${midi}`,
        midi,
        noteName,
        octave,
        label,
        isBlack,
        freq: midiToFreq(midi),
        whiteIndex,
        keyHint: SEMITONE_TO_KEY_HINT[offset],
      });
    }
    return keys;
  }, [baseOctave, visibleOctaves]);

  const whiteKeys = useMemo(() => pianoKeys.filter((k) => !k.isBlack), [pianoKeys]);
  const blackKeys = useMemo(() => pianoKeys.filter((k) => k.isBlack), [pianoKeys]);

  const refreshActiveVisuals = useCallback(() => {
    const next = new Set<string>();
    for (const id of activePointerKeysRef.current.values()) next.add(id);
    for (const id of activeKeyboardKeysRef.current.values()) next.add(id);
    setActiveNotes(next);
  }, []);

  const triggerNoteOn = useCallback(
    (noteId: string, writtenMidi: number, writtenFreq: number) => {
      const soundedFreq = transposeFrequency(writtenFreq, activeTransposeSemitones);
      const soundedMidi = writtenMidi + activeTransposeSemitones;
      setLastSoundedNote(
        activeTransposeSemitones === 0
          ? formatConcertMidi(writtenMidi)
          : `${formatConcertMidi(writtenMidi)} -> ${formatConcertMidi(soundedMidi)}`
      );
      synthEngine.noteOn(noteId, soundedFreq, selectedPreset, 0.88);
    },
    [activeTransposeSemitones, selectedPreset]
  );

  const triggerNoteOff = useCallback((noteId: string) => {
    synthEngine.noteOff(noteId);
  }, []);

  const syncChordRootForInstrument = (inst: InstrumentPreset, mode: TranspositionOverrideMode) => {
    if (mode === 'Bb') {
      setChordRootId('Bb');
      return;
    }
    if (mode === 'Eb_high' || mode === 'Eb_alto') {
      setChordRootId('Eb');
      return;
    }
    if (mode === 'C') {
      setChordRootId('C');
      return;
    }
    if (inst.transpositionKey === 'Bb') setChordRootId('Bb');
    else if (inst.transpositionKey === 'Eb') setChordRootId('Eb');
    else if (inst.transpositionKey === 'F') setChordRootId('F');
    else setChordRootId('C');
  };

  const handleSelectFamily = (family: InstrumentFamily) => {
    sound.playClick();
    setKeyFilter('all');
    setSelectedFamily(family);
    const first = INSTRUMENTS.find((i) => i.family === family);
    if (first) {
      synthEngine.stopAll();
      activePointerKeysRef.current.clear();
      activeKeyboardKeysRef.current.clear();
      refreshActiveVisuals();
      setSelectedPresetId(first.id);
      syncChordRootForInstrument(first, transpositionMode);
      if (autoOctave) {
        setBaseOctave(Math.max(1, Math.min(7, first.defaultOctave)));
      }
    }
  };

  const handleSelectKeyFilter = (filter: KeyFilter) => {
    sound.playClick();
    setKeyFilter(filter);
    const candidates =
      filter === 'Bb'
        ? INSTRUMENTS.filter((i) => i.transpositionKey === 'Bb')
        : filter === 'Eb'
        ? INSTRUMENTS.filter((i) => i.transpositionKey === 'Eb')
        : filter === 'CF'
        ? INSTRUMENTS.filter((i) => i.transpositionKey === 'C' || i.transpositionKey === 'F')
        : INSTRUMENTS.filter((i) => i.family === selectedFamily);

    if (candidates.length > 0 && !candidates.some((c) => c.id === selectedPresetId)) {
      const next = candidates[0];
      synthEngine.stopAll();
      activePointerKeysRef.current.clear();
      activeKeyboardKeysRef.current.clear();
      refreshActiveVisuals();
      setSelectedPresetId(next.id);
      setSelectedFamily(next.family);
      syncChordRootForInstrument(next, transpositionMode);
      if (autoOctave) {
        setBaseOctave(Math.max(1, Math.min(7, next.defaultOctave)));
      }
    }
  };

  const handleSelectPreset = (inst: InstrumentPreset) => {
    sound.playClick();
    synthEngine.stopAll();
    activePointerKeysRef.current.clear();
    activeKeyboardKeysRef.current.clear();
    refreshActiveVisuals();
    setSelectedPresetId(inst.id);
    setSelectedFamily(inst.family);
    syncChordRootForInstrument(inst, transpositionMode);
    if (autoOctave) {
      setBaseOctave(Math.max(1, Math.min(7, inst.defaultOctave)));
    }
  };

  const handleSelectTransposition = (mode: TranspositionOverrideMode) => {
    sound.playClick();
    synthEngine.stopAll();
    activePointerKeysRef.current.clear();
    activeKeyboardKeysRef.current.clear();
    refreshActiveVisuals();
    setTranspositionMode(mode);
    syncChordRootForInstrument(selectedPreset, mode);
  };

  const handleOctaveChange = useCallback(
    (nextOctave: number) => {
      const clamped = Math.max(1, Math.min(7, nextOctave));
      if (clamped === baseOctave) return;
      synthEngine.stopAll();
      activePointerKeysRef.current.clear();
      activeKeyboardKeysRef.current.clear();
      refreshActiveVisuals();
      setBaseOctave(clamped);
    },
    [baseOctave, refreshActiveVisuals]
  );

  const handleVolumeChange = (v: number) => {
    setVolume(v);
    synthEngine.setVolume(v);
  };

  const handleReverbChange = (r: number) => {
    setReverb(r);
    synthEngine.setReverbMix(r);
  };

  const toggleSustain = useCallback((forceState?: boolean) => {
    setSustainPedal((prev) => {
      const next = typeof forceState === 'boolean' ? forceState : !prev;
      synthEngine.setSustainPedal(next);
      return next;
    });
  }, []);

  const handlePanic = useCallback(() => {
    synthEngine.stopAll();
    activePointerKeysRef.current.clear();
    activeKeyboardKeysRef.current.clear();
    setActiveNotes(new Set());
  }, []);

  // Release pointer notes cleanly even if pointer leaves the key or window
  useEffect(() => {
    const releasePointer = (e: PointerEvent) => {
      const heldId = activePointerKeysRef.current.get(e.pointerId);
      if (heldId) {
        activePointerKeysRef.current.delete(e.pointerId);
        triggerNoteOff(heldId);
        refreshActiveVisuals();
      }
    };
    window.addEventListener('pointerup', releasePointer);
    window.addEventListener('pointercancel', releasePointer);
    return () => {
      window.removeEventListener('pointerup', releasePointer);
      window.removeEventListener('pointercancel', releasePointer);
    };
  }, [refreshActiveVisuals, triggerNoteOff]);

  // Cleanup all voices on unmount or window blur
  useEffect(() => {
    const handleBlur = () => {
      handlePanic();
    };
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('blur', handleBlur);
      synthEngine.stopAll();
    };
  }, [handlePanic]);

  // Computer keyboard playback only when Synth container has focus
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const root = rootRef.current;
      if (!root || !root.contains(document.activeElement)) return;
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const lower = e.key.toLowerCase();
      if (lower === 'z') {
        e.preventDefault();
        handleOctaveChange(baseOctave - 1);
        return;
      }
      if (lower === 'x') {
        e.preventDefault();
        handleOctaveChange(baseOctave + 1);
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        toggleSustain(true);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        handlePanic();
        return;
      }

      const semitoneOffset = KEYBOARD_MAP[lower];
      if (semitoneOffset === undefined) return;
      const targetKey = pianoKeys[semitoneOffset];
      if (!targetKey) return;

      e.preventDefault();
      if (!activeKeyboardKeysRef.current.has(lower)) {
        activeKeyboardKeysRef.current.set(lower, targetKey.id);
        triggerNoteOn(targetKey.id, targetKey.midi, targetKey.freq);
        refreshActiveVisuals();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const lower = e.key.toLowerCase();
      if (e.code === 'Space') {
        const root = rootRef.current;
        if (root && root.contains(document.activeElement)) {
          e.preventDefault();
          toggleSustain(false);
        }
        return;
      }
      const heldId = activeKeyboardKeysRef.current.get(lower);
      if (heldId) {
        activeKeyboardKeysRef.current.delete(lower);
        triggerNoteOff(heldId);
        refreshActiveVisuals();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    baseOctave,
    handleOctaveChange,
    handlePanic,
    pianoKeys,
    refreshActiveVisuals,
    toggleSustain,
    triggerNoteOn,
    triggerNoteOff,
  ]);

  const handleKeyPointerDown = (e: React.PointerEvent, key: PianoKey) => {
    e.preventDefault();
    e.stopPropagation();
    rootRef.current?.focus({ preventScroll: true });
    const prevId = activePointerKeysRef.current.get(e.pointerId);
    if (prevId && prevId !== key.id) {
      triggerNoteOff(prevId);
    }
    activePointerKeysRef.current.set(e.pointerId, key.id);
    triggerNoteOn(key.id, key.midi, key.freq);
    refreshActiveVisuals();
  };

  const handleKeyPointerEnter = (e: React.PointerEvent, key: PianoKey) => {
    if (e.buttons !== 1 && !activePointerKeysRef.current.has(e.pointerId)) return;
    if (!activePointerKeysRef.current.has(e.pointerId)) return;
    const prevId = activePointerKeysRef.current.get(e.pointerId);
    if (prevId === key.id) return;
    if (prevId) triggerNoteOff(prevId);
    activePointerKeysRef.current.set(e.pointerId, key.id);
    triggerNoteOn(key.id, key.midi, key.freq);
    refreshActiveVisuals();
  };

  const activeChordRootMeta =
    CHORD_ROOT_OPTIONS.find((r) => r.id === chordRootId) || CHORD_ROOT_OPTIONS[0];

  const playQuickChord = (intervals: number[]) => {
    rootRef.current?.focus({ preventScroll: true });
    const concertRootMidi = (baseOctave + 1) * 12 + activeChordRootMeta.offset;
    const visualBaseMidi = concertRootMidi - activeTransposeSemitones;
    setLastSoundedNote(formatConcertMidi(concertRootMidi));
    intervals.forEach((interval, idx) => {
      const concertMidi = Math.max(24, Math.min(108, concertRootMidi + interval));
      const id = `chord-${concertMidi}-${Date.now()}-${idx}`;
      setTimeout(() => {
        synthEngine.triggerOneShot(id, midiToFreq(concertMidi), selectedPreset, 750);
      }, idx * 28);
    });
    const highlightSet = new Set(
      intervals.map((i) => `midi-${Math.max(24, Math.min(108, visualBaseMidi + i))}`)
    );
    setActiveNotes(highlightSet);
    setTimeout(() => {
      refreshActiveVisuals();
    }, 320);
  };

  const handlePlayDrum = (drumId: 'kick' | 'snare' | 'hihat' | 'crash' | 'cymbal_bell') => {
    rootRef.current?.focus({ preventScroll: true });
    synthEngine.playDrum(drumId);
    setActiveDrum(drumId);
    setTimeout(() => setActiveDrum((cur) => (cur === drumId ? null : cur)), 140);
  };

  const whiteCount = whiteKeys.length || 1;
  const activeFamilyMeta = INSTRUMENT_FAMILIES.find((f) => f.id === selectedPreset.family);

  return (
    <div
      ref={rootRef}
      tabIndex={0}
      onPointerDown={() => rootRef.current?.focus({ preventScroll: true })}
      className="flex flex-col h-full w-full bg-slate-950 text-slate-100 p-2.5 gap-2 select-none outline-none overflow-hidden"
    >
      {/* Top Studio Header */}
      <div className="bg-slate-900/95 border border-slate-800 rounded-xl px-2.5 py-1.5 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border border-white/10"
            style={{ backgroundColor: `${selectedPreset.accent}22`, color: selectedPreset.accent }}
          >
            <Music className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0 leading-tight">
            <div className="flex items-center gap-1.5 text-xs">
              <h3 className="font-bold text-white truncate">{selectedPreset.name}</h3>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className={`text-[10px] font-medium whitespace-nowrap ${activeFamilyMeta?.colorClass || 'text-slate-400'}`}>
                {activeFamilyMeta?.label}
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-[10px] font-mono text-sky-300 tabular-nums whitespace-nowrap">
                {activeTransposeSemitones === 0
                  ? 'Concert C'
                  : `Transpose ${activeTransposeSemitones > 0 ? `+${activeTransposeSemitones}` : activeTransposeSemitones} st`}
              </span>
            </div>
            <p className="text-[10px] text-slate-400 truncate">{selectedPreset.shortDesc}</p>
          </div>
        </div>

        {/* Audio Controls */}
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-1" title="Master Volume">
            <Volume2 className="w-3 h-3 text-slate-400" />
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={volume}
              onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
              className="w-14 accent-pink-500 h-1 cursor-pointer"
              aria-label="Master Volume"
            />
          </div>

          <div className="hidden sm:flex items-center gap-1" title="Concert Hall Reverb">
            <Sparkles className="w-3 h-3 text-sky-400" />
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={reverb}
              onChange={(e) => handleReverbChange(parseFloat(e.target.value))}
              className="w-12 accent-sky-500 h-1 cursor-pointer"
              aria-label="Hall Reverb"
            />
          </div>

          <button
            type="button"
            onClick={() => toggleSustain()}
            className={`px-2 py-1 rounded-md text-[10px] font-semibold border whitespace-nowrap transition-colors ${
              sustainPedal
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
            }`}
            title="Sustain Pedal (Hold Space)"
          >
            Sustain
          </button>

          <button
            type="button"
            onClick={handlePanic}
            className="p-1 rounded-md bg-slate-950 border border-slate-800 text-slate-400 hover:text-rose-400 hover:border-rose-500/40 transition-colors"
            title="Stop All Notes (Esc)"
          >
            <PauseCircle className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Instrument Families + Key Filter + Presets */}
      <div className="bg-slate-900/75 border border-slate-800/90 rounded-xl p-1.5 flex flex-col gap-1.5 shrink-0">
        <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-1">
            {INSTRUMENT_FAMILIES.map((fam) => {
              const active = keyFilter === 'all' && fam.id === selectedFamily;
              return (
                <button
                  key={fam.id}
                  type="button"
                  onClick={() => handleSelectFamily(fam.id)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-semibold whitespace-nowrap shrink-0 transition-all ${
                    active
                      ? 'bg-slate-800 text-white border border-slate-700 shadow-sm'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40 border border-transparent'
                  }`}
                >
                  <span className={active ? fam.colorClass : ''}>{fam.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="flex items-center bg-slate-950 rounded-md border border-slate-800 p-0.5">
              {(
                [
                  { id: 'all', label: 'By Family' },
                  { id: 'Bb', label: 'Bb Inst' },
                  { id: 'Eb', label: 'Eb Inst' },
                  { id: 'CF', label: 'C / F' },
                ] as const
              ).map((kf) => (
                <button
                  key={kf.id}
                  type="button"
                  onClick={() => handleSelectKeyFilter(kf.id)}
                  className={`px-1.5 py-0.5 rounded text-[9px] font-semibold whitespace-nowrap transition-colors ${
                    keyFilter === kf.id
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {kf.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setAutoOctave((v) => !v)}
              className={`px-1.5 py-0.5 rounded text-[9px] font-mono border shrink-0 whitespace-nowrap transition-colors ${
                autoOctave
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                  : 'bg-slate-950 text-slate-500 border-slate-800'
              }`}
              title="Automatically switch to each instrument's natural octave"
            >
              Auto-Oct {autoOctave ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
          {displayedInstruments.map((inst) => {
            const active = inst.id === selectedPreset.id;
            return (
              <button
                key={inst.id}
                type="button"
                onClick={() => handleSelectPreset(inst)}
                style={
                  active
                    ? {
                        backgroundColor: `${inst.accent}25`,
                        borderColor: `${inst.accent}88`,
                        color: '#ffffff',
                      }
                    : undefined
                }
                className={`px-2 py-1 rounded-lg text-[10px] font-medium whitespace-nowrap border transition-all shrink-0 flex items-center gap-1 ${
                  active
                    ? 'shadow-sm font-semibold'
                    : 'bg-slate-950/80 border-slate-800 text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <span>{inst.name}</span>
                <span className="text-[9px] font-mono opacity-70">{inst.transpositionKey}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Transposition + Octave Range + Quick Chords + Percussion */}
      <div className="bg-slate-900/60 border border-slate-800/80 rounded-xl px-2 py-1 flex flex-wrap items-center justify-between gap-1.5 shrink-0">
        {/* Global Eb / Bb / C Transposition + Octave Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center bg-slate-950 rounded-md border border-slate-800 p-0.5">
            {TRANSPOSITION_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSelectTransposition(opt.id)}
                title={opt.title}
                className={`px-1.5 py-0.5 rounded text-[9px] font-semibold whitespace-nowrap transition-colors ${
                  transpositionMode === opt.id
                    ? 'bg-amber-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <Sliders className="w-3 h-3 text-slate-500 hidden sm:block" />
            <div className="flex items-center bg-slate-950 rounded-md border border-slate-800 p-0.5">
              <button
                type="button"
                onClick={() => handleOctaveChange(baseOctave - 1)}
                disabled={baseOctave <= 1}
                className="px-1.5 py-0.5 text-[10px] font-bold text-slate-300 hover:text-white disabled:opacity-30"
                title="Octave Down (Z)"
              >
                -
              </button>
              <span className="px-1.5 text-[10px] font-mono text-sky-300 font-semibold tabular-nums whitespace-nowrap">
                Oct {baseOctave}
              </span>
              <button
                type="button"
                onClick={() => handleOctaveChange(baseOctave + 1)}
                disabled={baseOctave >= 7}
                className="px-1.5 py-0.5 text-[10px] font-bold text-slate-300 hover:text-white disabled:opacity-30"
                title="Octave Up (X)"
              >
                +
              </button>
            </div>

            <div className="flex items-center bg-slate-950 rounded-md border border-slate-800 p-0.5">
              {([1, 2, 3] as const).map((span) => (
                <button
                  key={span}
                  type="button"
                  onClick={() => setVisibleOctaves(span)}
                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono transition-colors ${
                    visibleOctaves === span
                      ? 'bg-pink-600 text-white font-bold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                  title={`Show ${span} octave${span > 1 ? 's' : ''}`}
                >
                  {span}x
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Chords (Concert C / Bb / Eb / F / G) & Percussion */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-0.5">
            <select
              value={chordRootId}
              onChange={(e) => setChordRootId(e.target.value as 'C' | 'Bb' | 'Eb' | 'F' | 'G')}
              aria-label="Quick Chord Key"
              className="bg-slate-950 border border-slate-800 rounded px-1 py-0.5 text-[9px] font-mono text-sky-300 outline-none mr-0.5"
            >
              {CHORD_ROOT_OPTIONS.map((r) => (
                <option key={r.id} value={r.id}>
                  Key: {r.label}
                </option>
              ))}
            </select>
            {CHORDS.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => playQuickChord(c.intervals)}
                className="px-1.5 py-0.5 rounded bg-slate-800/90 hover:bg-slate-700 text-[9px] font-medium text-slate-200 border border-slate-700/70 whitespace-nowrap transition-colors"
                title={`Play Concert ${activeChordRootMeta.label}${baseOctave} ${c.label}`}
              >
                {activeChordRootMeta.label} {c.label}
              </button>
            ))}
          </div>

          <div className="h-3.5 w-px bg-slate-800 hidden sm:block" />

          <div className="flex items-center gap-0.5">
            <Drum className="w-3 h-3 text-slate-500 mr-0.5 hidden sm:block" />
            {DRUM_PADS.map((pad) => (
              <button
                key={pad.id}
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  handlePlayDrum(pad.id);
                }}
                className={`px-1.5 py-0.5 rounded text-[9px] font-medium border whitespace-nowrap transition-all ${
                  activeDrum === pad.id
                    ? 'bg-rose-500/30 text-rose-200 border-rose-400 scale-95'
                    : 'bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800'
                }`}
              >
                {pad.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Full Chromatic Multi-Octave Keyboard */}
      <div className="flex-1 min-h-[120px] bg-slate-900 border border-slate-800 rounded-xl p-2 flex flex-col justify-between shadow-inner">
        <div className="relative flex-1 w-full select-none touch-none overflow-hidden rounded-lg">
          {/* White Keys */}
          <div className="flex h-full w-full gap-[2px]">
            {whiteKeys.map((key) => {
              const isPlaying = activeNotes.has(key.id);
              return (
                <button
                  key={key.id}
                  type="button"
                  onPointerDown={(e) => handleKeyPointerDown(e, key)}
                  onPointerEnter={(e) => handleKeyPointerEnter(e, key)}
                  className={`relative flex-1 h-full rounded-b-md border transition-colors flex flex-col justify-end items-center pb-1.5 shadow-sm ${
                    isPlaying
                      ? 'bg-sky-200 border-sky-400 text-slate-950 shadow-inner translate-y-[1px]'
                      : 'bg-gradient-to-b from-slate-100 to-white hover:from-slate-50 hover:to-slate-100 border-slate-300 text-slate-700'
                  }`}
                >
                  {key.keyHint && visibleOctaves <= 2 && (
                    <span className="text-[8px] font-mono text-slate-400 leading-none mb-0.5">
                      {key.keyHint}
                    </span>
                  )}
                  <span
                    className={`font-bold leading-none ${
                      visibleOctaves === 3 ? 'text-[8px]' : 'text-[10px]'
                    } ${key.noteName === 'C' ? 'text-pink-600' : ''}`}
                  >
                    {visibleOctaves === 3 && key.noteName !== 'C' ? key.noteName : key.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Black Sharp / Flat Keys Overlaid */}
          {blackKeys.map((key) => {
            const isPlaying = activeNotes.has(key.id);
            const widthPct = (0.64 / whiteCount) * 100;
            const leftPct = ((key.whiteIndex + 1 - 0.32) / whiteCount) * 100;
            const labelText =
              key.noteName === 'D#'
                ? 'Eb'
                : key.noteName === 'A#'
                ? 'Bb'
                : key.noteName;
            return (
              <button
                key={key.id}
                type="button"
                onPointerDown={(e) => handleKeyPointerDown(e, key)}
                onPointerEnter={(e) => handleKeyPointerEnter(e, key)}
                style={{
                  left: `${leftPct}%`,
                  width: `${widthPct}%`,
                }}
                className={`absolute top-0 h-[58%] z-10 rounded-b-md border transition-all flex flex-col justify-end items-center pb-1 shadow-md ${
                  isPlaying
                    ? 'bg-pink-500 border-pink-300 text-white translate-y-[1px]'
                    : 'bg-gradient-to-b from-slate-800 to-slate-950 hover:from-slate-700 hover:to-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                {key.keyHint && visibleOctaves <= 2 && (
                  <span className="text-[7px] font-mono opacity-80 leading-none mb-0.5">
                    {key.keyHint}
                  </span>
                )}
                {visibleOctaves <= 2 && (
                  <span className="text-[8px] font-semibold leading-none">{labelText}</span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between pt-1.5 px-1 text-[9px] text-slate-500 shrink-0 tabular-nums">
          <span>
            Range:{' '}
            <strong className="text-slate-300">
              {pianoKeys[0]?.label} – {pianoKeys[pianoKeys.length - 1]?.label}
            </strong>{' '}
            ({pianoKeys.length} keys)
            {lastSoundedNote && (
              <>
                {' · '}Concert Pitch:{' '}
                <strong className="text-sky-300 font-mono">{lastSoundedNote}</strong>
              </>
            )}
          </span>
          <span className="hidden sm:inline">
            Keys: A–&apos; play · Z/X octave · Space sustain · Drag to glide
          </span>
        </div>
      </div>
    </div>
  );
};
