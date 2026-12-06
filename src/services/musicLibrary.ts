export type TrackSource = 'original' | 'uploaded' | 'shared';

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  sizeLabel: string;
  source: TrackSource;
  favorite: boolean;
  addedAt: number;
  accentFrom: string;
  accentTo: string;
  url?: string; // resolved lazily for originals or shared URLs
  originalId?: string;
}

const DB_NAME = 'novaos_music_db';
const DB_VERSION = 1;
const STORE_NAME = 'tracks';
const FAVORITES_KEY = 'novaos_music_favorites_v1';

interface StoredUploadedTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  sizeBytes: number;
  mimeType: string;
  addedAt: number;
  accentFrom: string;
  accentTo: string;
  blob: Blob;
}

const PALETTES: Array<[string, string]> = [
  ['#ec4899', '#8b5cf6'],
  ['#38bdf8', '#2563eb'],
  ['#10b981', '#0d9488'],
  ['#f59e0b', '#ea580c'],
  ['#a855f7', '#6366f1'],
  ['#fb7185', '#e11d48'],
];

function pickPalette(seed: string): [string, string] {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return PALETTES[hash % PALETTES.length];
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function getSavedFavorites(): Set<string> {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    if (raw) return new Set(JSON.parse(raw) as string[]);
  } catch {
    // ignore
  }
  return new Set();
}

export function toggleFavoriteTrack(trackId: string): boolean {
  const favs = getSavedFavorites();
  const next = !favs.has(trackId);
  if (next) favs.add(trackId);
  else favs.delete(trackId);
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(Array.from(favs)));
  } catch {
    // ignore
  }
  return next;
}

// Pure PCM Stereo WAV Synthesizer for built-in Nova Originals (real playable audio, zero external dead links)
interface OriginalSpec {
  id: string;
  title: string;
  artist: string;
  album: string;
  bpm: number;
  chords: number[][];
  bassNotes: number[];
  leadNotes: number[];
  style: 'lofi' | 'synthwave' | 'strings' | 'acoustic' | 'pulse';
  accentFrom: string;
  accentTo: string;
}

const ORIGINAL_SPECS: OriginalSpec[] = [
  {
    id: 'orig-honolulu-rain',
    title: 'Honolulu Rain (Lo-Fi)',
    artist: 'Nova Originals',
    album: 'Pacific Focus Vol. 1',
    bpm: 80,
    chords: [
      [53, 57, 60, 64], // Fmaj7
      [52, 55, 59, 62], // Em7
      [50, 53, 57, 60], // Dm7
      [48, 52, 55, 59], // Cmaj7
    ],
    bassNotes: [41, 40, 38, 36],
    leadNotes: [69, 72, 76, 74, 72, 67, 69, 71],
    style: 'lofi',
    accentFrom: '#38bdf8',
    accentTo: '#6366f1',
  },
  {
    id: 'orig-midnight-drive',
    title: 'Midnight Synthwave Drive',
    artist: 'Nova Originals',
    album: 'Neon Horizon',
    bpm: 108,
    chords: [
      [45, 52, 57, 60], // Am
      [41, 48, 53, 57], // F
      [48, 55, 60, 64], // C
      [43, 50, 55, 59], // G
    ],
    bassNotes: [33, 29, 36, 31],
    leadNotes: [69, 72, 76, 79, 76, 72, 74, 71],
    style: 'synthwave',
    accentFrom: '#ec4899',
    accentTo: '#8b5cf6',
  },
  {
    id: 'orig-deep-focus',
    title: 'Deep Focus Chamber',
    artist: 'Nova Originals',
    album: 'Symphonic Ambient',
    bpm: 72,
    chords: [
      [48, 55, 60, 64], // C
      [43, 50, 55, 59], // G
      [45, 52, 57, 60], // Am
      [41, 48, 53, 57], // F
    ],
    bassNotes: [36, 31, 33, 29],
    leadNotes: [72, 76, 74, 79, 76, 72, 69, 67],
    style: 'strings',
    accentFrom: '#f59e0b',
    accentTo: '#ea580c',
  },
  {
    id: 'orig-island-breeze',
    title: 'Island Breeze Acoustic',
    artist: 'Nova Originals',
    album: 'Pacific Focus Vol. 1',
    bpm: 92,
    chords: [
      [50, 57, 62, 66], // D
      [45, 52, 57, 61], // A
      [47, 54, 59, 62], // Bm
      [43, 50, 55, 59], // G
    ],
    bassNotes: [38, 33, 35, 31],
    leadNotes: [74, 78, 81, 78, 76, 74, 71, 74],
    style: 'acoustic',
    accentFrom: '#10b981',
    accentTo: '#0d9488',
  },
  {
    id: 'orig-metro-pulse',
    title: '808 Metro Pulse',
    artist: 'Nova Originals',
    album: 'Late Night Beats',
    bpm: 116,
    chords: [
      [48, 51, 55, 58], // Cm7
      [44, 48, 51, 55], // Abmaj7
      [46, 50, 53, 58], // Bb6
      [43, 46, 50, 55], // Gm7
    ],
    bassNotes: [36, 32, 34, 31],
    leadNotes: [72, 75, 79, 77, 75, 74, 70, 72],
    style: 'pulse',
    accentFrom: '#fb7185',
    accentTo: '#e11d48',
  },
];

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const originalUrlCache = new Map<string, { url: string; duration: number; sizeBytes: number }>();

export function buildOriginalTrackAudio(originalId: string): { url: string; duration: number; sizeBytes: number } {
  const cached = originalUrlCache.get(originalId);
  if (cached) return cached;

  const spec = ORIGINAL_SPECS.find((s) => s.id === originalId) || ORIGINAL_SPECS[0];
  const sampleRate = 22050;
  const beatsPerBar = 4;
  const bars = spec.chords.length * 2; // 8 bars loop
  const secPerBeat = 60 / spec.bpm;
  const duration = bars * beatsPerBar * secPerBeat;
  const numSamples = Math.floor(duration * sampleRate);

  const left = new Float32Array(numSamples);
  const right = new Float32Array(numSamples);
  const barSec = beatsPerBar * secPerBeat;

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const barFloat = t / barSec;
    const barIdx = Math.floor(barFloat) % spec.chords.length;
    const barLocal = (t % barSec) / barSec; // 0..1 within bar
    const beatFloat = t / secPerBeat;
    const beatLocal = beatFloat % 1;
    const eighthFloat = t / (secPerBeat * 0.5);
    const eighthIdx = Math.floor(eighthFloat);
    const eighthLocal = eighthFloat % 1;

    const chord = spec.chords[barIdx];
    const bassMidi = spec.bassNotes[barIdx];
    const leadMidi = spec.leadNotes[eighthIdx % spec.leadNotes.length];

    // Smooth chord pad
    let padL = 0;
    let padR = 0;
    const padEnv = Math.min(1, barLocal * 8) * Math.min(1, (1 - barLocal) * 6 + 0.35);
    for (let c = 0; c < chord.length; c++) {
      const f = midiToHz(chord[c]);
      const wave =
        spec.style === 'synthwave'
          ? Math.sin(2 * Math.PI * f * t) * 0.65 + Math.sin(4 * Math.PI * f * t) * 0.18
          : Math.sin(2 * Math.PI * f * t) + 0.22 * Math.sin(2 * Math.PI * f * 2 * t);
      const pan = c % 2 === 0 ? 0.62 : 0.38;
      padL += wave * pan;
      padR += wave * (1 - pan);
    }
    padL = (padL / chord.length) * padEnv * 0.32;
    padR = (padR / chord.length) * padEnv * 0.32;

    // Warm sub/bass groove on beats
    const bassFreq = midiToHz(bassMidi);
    const bassEnv = Math.exp(-beatLocal * (spec.style === 'pulse' ? 4.2 : 2.5));
    const bassSample =
      (Math.sin(2 * Math.PI * bassFreq * t) + 0.25 * Math.sin(4 * Math.PI * bassFreq * t)) *
      bassEnv *
      0.26;

    // Plucked / arpeggio melody
    const leadFreq = midiToHz(leadMidi);
    const leadDecay = spec.style === 'acoustic' ? 5.0 : spec.style === 'lofi' ? 3.8 : 3.2;
    const leadEnv = Math.min(1, eighthLocal * 25) * Math.exp(-eighthLocal * leadDecay);
    const leadWave =
      Math.sin(2 * Math.PI * leadFreq * t) * 0.72 +
      Math.sin(2 * Math.PI * leadFreq * 2 * t) * 0.18 * Math.exp(-eighthLocal * 6);
    const leadSample = leadWave * leadEnv * 0.22;

    // Soft kick + hihat pulse for rhythmic tracks
    let drum = 0;
    if (spec.style !== 'strings') {
      const beatNum = Math.floor(beatFloat) % 4;
      if (beatNum === 0 || beatNum === 2) {
        const kickEnv = Math.exp(-beatLocal * 22);
        const kickFreq = 48 + 90 * Math.exp(-beatLocal * 30);
        drum += Math.sin(2 * Math.PI * kickFreq * beatLocal * secPerBeat) * kickEnv * 0.24;
      }
      if (beatNum === 1 || beatNum === 3) {
        const snareEnv = Math.exp(-beatLocal * 26);
        const pseudoNoise = Math.sin(i * 12.9898) * 43758.5453;
        const n = (pseudoNoise - Math.floor(pseudoNoise)) * 2 - 1;
        drum += n * snareEnv * 0.08;
      }
      const hatEnv = Math.exp(-eighthLocal * 38);
      const hatSeed = Math.sin(i * 78.233) * 19341.2;
      const hatNoise = (hatSeed - Math.floor(hatSeed)) * 2 - 1;
      drum += hatNoise * hatEnv * 0.035;
    }

    // Master loop fade-in / fade-out (0.04s) for seamless looping
    const fadeSamples = Math.floor(sampleRate * 0.04);
    let loopFade = 1;
    if (i < fadeSamples) loopFade = i / fadeSamples;
    else if (i > numSamples - fadeSamples) loopFade = (numSamples - i) / fadeSamples;

    left[i] = Math.max(-0.95, Math.min(0.95, (padL + bassSample + leadSample * 0.85 + drum) * loopFade));
    right[i] = Math.max(-0.95, Math.min(0.95, (padR + bassSample + leadSample * 1.15 + drum) * loopFade));
  }

  // Encode stereo 16-bit WAV
  const dataBytes = numSamples * 4;
  const wavBuf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(wavBuf);

  const writeStr = (offset: number, str: string) => {
    for (let j = 0; j < str.length; j++) {
      view.setUint8(offset + j, str.charCodeAt(j));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM
  view.setUint16(20, 1, true); // Linear PCM
  view.setUint16(22, 2, true); // Stereo
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    view.setInt16(offset, Math.round(left[i] * 32767), true);
    view.setInt16(offset + 2, Math.round(right[i] * 32767), true);
    offset += 4;
  }

  const blob = new Blob([wavBuf], { type: 'audio/wav' });
  const url = URL.createObjectURL(blob);
  const res = { url, duration, sizeBytes: wavBuf.byteLength };
  originalUrlCache.set(originalId, res);
  return res;
}

export function getOriginalTracks(): MusicTrack[] {
  const favs = getSavedFavorites();
  return ORIGINAL_SPECS.map((spec, idx) => {
    const duration = (spec.chords.length * 2 * 4 * 60) / spec.bpm;
    return {
      id: spec.id,
      originalId: spec.id,
      title: spec.title,
      artist: spec.artist,
      album: spec.album,
      duration,
      sizeLabel: 'WAV Loop',
      source: 'original' as const,
      favorite: favs.has(spec.id),
      addedAt: idx + 1,
      accentFrom: spec.accentFrom,
      accentTo: spec.accentTo,
    };
  });
}

// IndexedDB persistence for user-uploaded audio files
function openMusicDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getUploadedTracks(): Promise<MusicTrack[]> {
  try {
    const db = await openMusicDb();
    const favs = getSavedFavorites();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result || []) as StoredUploadedTrack[];
        resolve(
          items
            .sort((a, b) => b.addedAt - a.addedAt)
            .map((item) => ({
              id: item.id,
              title: item.title,
              artist: item.artist,
              album: item.album,
              duration: item.duration,
              sizeLabel: formatBytesCompact(item.sizeBytes),
              source: 'uploaded' as const,
              favorite: favs.has(item.id),
              addedAt: item.addedAt,
              accentFrom: item.accentFrom,
              accentTo: item.accentTo,
              url: URL.createObjectURL(item.blob),
            }))
        );
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

function readAudioDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    const cleanup = () => {
      URL.revokeObjectURL(url);
    };
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      cleanup();
      resolve(dur);
    };
    audio.onerror = () => {
      cleanup();
      resolve(0);
    };
    audio.src = url;
  });
}

function parseTrackFilename(filename: string): { title: string; artist: string } {
  const noExt = filename.replace(/\.[^.]+$/, '').trim();
  const dashIdx = noExt.indexOf(' - ');
  if (dashIdx > 0) {
    return {
      artist: noExt.slice(0, dashIdx).trim() || 'Local Artist',
      title: noExt.slice(dashIdx + 3).trim() || noExt,
    };
  }
  return {
    title: noExt || 'Untitled Track',
    artist: 'Uploaded Audio',
  };
}

export async function saveUploadedAudioFile(file: File): Promise<MusicTrack> {
  const duration = await readAudioDuration(file);
  const { title, artist } = parseTrackFilename(file.name);
  const id = `up-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const [accentFrom, accentTo] = pickPalette(file.name);
  const record: StoredUploadedTrack = {
    id,
    title,
    artist,
    album: 'Local Library',
    duration,
    sizeBytes: file.size,
    mimeType: file.type || 'audio/mpeg',
    addedAt: Date.now(),
    accentFrom,
    accentTo,
    blob: file,
  };

  try {
    const db = await openMusicDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(record);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Still return playable object URL for current session even if IDB fails
  }

  return {
    id: record.id,
    title: record.title,
    artist: record.artist,
    album: record.album,
    duration: record.duration,
    sizeLabel: formatBytesCompact(record.sizeBytes),
    source: 'uploaded',
    favorite: false,
    addedAt: record.addedAt,
    accentFrom,
    accentTo,
    url: URL.createObjectURL(file),
  };
}

export async function deleteUploadedTrack(trackId: string): Promise<void> {
  try {
    const db = await openMusicDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(trackId);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore
  }
}
