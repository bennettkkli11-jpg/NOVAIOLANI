import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Cloud,
  Disc3,
  Heart,
  ListMusic,
  Music2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Repeat1,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  buildOriginalTrackAudio,
  deleteUploadedTrack,
  formatBytesCompact,
  formatDuration,
  getOriginalTracks,
  getSavedFavorites,
  getUploadedTracks,
  MusicTrack,
  saveUploadedAudioFile,
  toggleFavoriteTrack,
  TrackSource,
} from '../../services/musicLibrary';
import { sound } from '../../services/sound';

interface MusicAppProps {
  initialData?: {
    trackUrl?: string;
    title?: string;
    artist?: string;
    id?: string;
    sizeLabel?: string;
  };
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
  isGuest?: boolean;
}

type LibraryFilter = 'all' | 'favorites' | 'uploaded' | 'shared' | 'original';

interface EqState {
  bass: number;
  mid: number;
  treble: number;
}

const EQ_PRESETS: Array<{ name: string; eq: EqState }> = [
  { name: 'Flat', eq: { bass: 0, mid: 0, treble: 0 } },
  { name: 'Bass Boost', eq: { bass: 6, mid: -1, treble: 2 } },
  { name: 'Vocal', eq: { bass: -2, mid: 5, treble: 3 } },
  { name: 'Club', eq: { bass: 5, mid: 1, treble: 5 } },
  { name: 'Warm', eq: { bass: 4, mid: 2, treble: -2 } },
];

export const MusicApp: React.FC<MusicAppProps> = ({ initialData, onNotify, isGuest = false }) => {
  const [tracks, setTracks] = useState<MusicTrack[]>(() => getOriginalTracks());
  const [activeTrackId, setActiveTrackId] = useState<string>(() => getOriginalTracks()[0]?.id || '');
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [search, setSearch] = useState('');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.82);
  const [muted, setMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<'off' | 'all' | 'one'>('all');
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [showEq, setShowEq] = useState(false);
  const [eq, setEq] = useState<EqState>({ bass: 0, mid: 0, treble: 0 });
  const [isDragOver, setIsDragOver] = useState(false);
  const [syncingShared, setSyncingShared] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  // Web Audio graph refs (created once per <audio> element)
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const bassFilterRef = useRef<BiquadFilterNode | null>(null);
  const midFilterRef = useRef<BiquadFilterNode | null>(null);
  const trebleFilterRef = useRef<BiquadFilterNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);

  const fetchSharedAudioTracks = useCallback(async (): Promise<MusicTrack[]> => {
    if (isGuest) return [];
    try {
      setSyncingShared(true);
      const res = await fetch('/api/share/list?category=media');
      if (!res.ok) return [];
      const data = await res.json();
      const favs = getSavedFavorites();
      const files = Array.isArray(data.files) ? data.files : [];
      return files
        .filter((f: any) => !f.hasPin && String(f.mimeType || '').startsWith('audio/'))
        .map((f: any) => ({
          id: `shared-${f.id}`,
          title: String(f.name || 'Shared Audio').replace(/\.[^.]+$/, ''),
          artist: 'Nova Share Vault',
          album: `Code ${f.shareCode}`,
          duration: 0,
          sizeLabel: formatBytesCompact(f.sizeBytes || 0),
          source: 'shared' as TrackSource,
          favorite: favs.has(`shared-${f.id}`),
          addedAt: f.createdAt || Date.now(),
          accentFrom: '#10b981',
          accentTo: '#38bdf8',
          url: `/api/share/files/${encodeURIComponent(f.id)}/preview`,
        }));
    } catch {
      return [];
    } finally {
      setSyncingShared(false);
    }
  }, [isGuest]);

  const refreshLibrary = useCallback(async () => {
    const [uploaded, shared] = await Promise.all([getUploadedTracks(), fetchSharedAudioTracks()]);
    const originals = getOriginalTracks();
    const merged: MusicTrack[] = [...uploaded, ...shared, ...originals];

    if (initialData?.trackUrl) {
      const extId = initialData.id || `ext-${initialData.trackUrl}`;
      if (!merged.some((t) => t.id === extId)) {
        merged.unshift({
          id: extId,
          title: initialData.title || 'Shared Audio',
          artist: initialData.artist || 'Nova Share',
          album: 'Shared Stream',
          duration: 0,
          sizeLabel: initialData.sizeLabel || 'Stream',
          source: 'shared',
          favorite: getSavedFavorites().has(extId),
          addedAt: Date.now(),
          accentFrom: '#38bdf8',
          accentTo: '#10b981',
          url: initialData.trackUrl,
        });
      }
      setActiveTrackId(extId);
    }

    setTracks(merged);
  }, [fetchSharedAudioTracks, initialData]);

  useEffect(() => {
    refreshLibrary();
  }, [refreshLibrary]);

  // Listen for tracks dispatched from Nova Share
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ id: string; title: string; artist: string; url: string; sizeLabel?: string }>).detail;
      if (!detail?.url) return;
      const trackId = detail.id || `shared-${Date.now()}`;
      setTracks((prev) => {
        if (prev.some((t) => t.id === trackId)) return prev;
        const next: MusicTrack = {
          id: trackId,
          title: detail.title,
          artist: detail.artist || 'Nova Share',
          album: 'Shared Stream',
          duration: 0,
          sizeLabel: detail.sizeLabel || 'Stream',
          source: 'shared',
          favorite: false,
          addedAt: Date.now(),
          accentFrom: '#10b981',
          accentTo: '#38bdf8',
          url: detail.url,
        };
        return [next, ...prev];
      });
      setActiveTrackId(trackId);
      setTimeout(() => {
        playTrackById(trackId);
      }, 60);
    };
    window.addEventListener('novaos:music-play-track', handler);
    return () => window.removeEventListener('novaos:music-play-track', handler);
  });

  const activeTrack = useMemo(() => {
    return tracks.find((t) => t.id === activeTrackId) || tracks[0] || null;
  }, [tracks, activeTrackId]);

  const filteredTracks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tracks.filter((t) => {
      if (filter === 'favorites' && !t.favorite) return false;
      if (filter === 'uploaded' && t.source !== 'uploaded') return false;
      if (filter === 'shared' && t.source !== 'shared') return false;
      if (filter === 'original' && t.source !== 'original') return false;
      if (q) {
        const hay = `${t.title} ${t.artist} ${t.album}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tracks, filter, search]);

  const ensureAudioGraph = useCallback(() => {
    const audioEl = audioRef.current;
    if (!audioEl || typeof window === 'undefined') return;
    if (!audioCtxRef.current) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(audioEl);

      const bass = ctx.createBiquadFilter();
      bass.type = 'lowshelf';
      bass.frequency.value = 120;
      bass.gain.value = eq.bass;

      const mid = ctx.createBiquadFilter();
      mid.type = 'peaking';
      mid.frequency.value = 1000;
      mid.Q.value = 1.0;
      mid.gain.value = eq.mid;

      const treble = ctx.createBiquadFilter();
      treble.type = 'highshelf';
      treble.frequency.value = 6000;
      treble.gain.value = eq.treble;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.78;

      const gain = ctx.createGain();
      gain.gain.value = muted ? 0 : volume;

      source.connect(bass);
      bass.connect(mid);
      mid.connect(treble);
      treble.connect(analyser);
      analyser.connect(gain);
      gain.connect(ctx.destination);

      audioCtxRef.current = ctx;
      sourceNodeRef.current = source;
      bassFilterRef.current = bass;
      midFilterRef.current = mid;
      trebleFilterRef.current = treble;
      analyserRef.current = analyser;
      gainNodeRef.current = gain;
    }

    if (audioCtxRef.current?.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
  }, [eq.bass, eq.mid, eq.treble, muted, volume]);

  // Apply EQ changes live
  useEffect(() => {
    const ctx = audioCtxRef.current;
    if (!ctx) return;
    const t = ctx.currentTime;
    bassFilterRef.current?.gain.setTargetAtTime(eq.bass, t, 0.03);
    midFilterRef.current?.gain.setTargetAtTime(eq.mid, t, 0.03);
    trebleFilterRef.current?.gain.setTargetAtTime(eq.treble, t, 0.03);
  }, [eq]);

  // Apply volume & mute live
  useEffect(() => {
    const audioEl = audioRef.current;
    const effective = muted ? 0 : volume;
    if (gainNodeRef.current && audioCtxRef.current) {
      gainNodeRef.current.gain.setTargetAtTime(effective, audioCtxRef.current.currentTime, 0.02);
    } else if (audioEl) {
      audioEl.volume = effective;
    }
  }, [volume, muted]);

  // Apply playback rate live
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  const resolveTrackUrl = useCallback((track: MusicTrack): string => {
    if (track.url) return track.url;
    if (track.source === 'original' && track.originalId) {
      const built = buildOriginalTrackAudio(track.originalId);
      return built.url;
    }
    return '';
  }, []);

  const playTrackById = useCallback(
    async (trackId: string) => {
      const track = tracks.find((t) => t.id === trackId);
      const audioEl = audioRef.current;
      if (!track || !audioEl) return;

      const srcUrl = resolveTrackUrl(track);
      if (!srcUrl) return;

      setActiveTrackId(track.id);
      if (audioEl.src !== srcUrl) {
        audioEl.src = srcUrl;
        audioEl.load();
      }
      audioEl.playbackRate = playbackRate;
      ensureAudioGraph();

      try {
        await audioEl.play();
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
      }
    },
    [ensureAudioGraph, playbackRate, resolveTrackUrl, tracks]
  );

  const togglePlayPause = useCallback(async () => {
    const audioEl = audioRef.current;
    if (!audioEl || !activeTrack) return;
    if (isPlaying) {
      audioEl.pause();
      setIsPlaying(false);
      return;
    }
    const srcUrl = resolveTrackUrl(activeTrack);
    if (!srcUrl) return;
    if (!audioEl.src || audioEl.src === window.location.href) {
      audioEl.src = srcUrl;
      audioEl.load();
    }
    audioEl.playbackRate = playbackRate;
    ensureAudioGraph();
    try {
      await audioEl.play();
      setIsPlaying(true);
    } catch {
      setIsPlaying(false);
    }
  }, [activeTrack, ensureAudioGraph, isPlaying, playbackRate, resolveTrackUrl]);

  const playNext = useCallback(() => {
    const list = filteredTracks.length > 0 ? filteredTracks : tracks;
    if (list.length === 0) return;
    if (shuffle && list.length > 1) {
      const pool = list.filter((t) => t.id !== activeTrack?.id);
      const pick = pool[Math.floor(Math.random() * pool.length)];
      if (pick) playTrackById(pick.id);
      return;
    }
    const idx = list.findIndex((t) => t.id === activeTrack?.id);
    const nextIdx = idx >= 0 ? (idx + 1) % list.length : 0;
    playTrackById(list[nextIdx].id);
  }, [activeTrack?.id, filteredTracks, playTrackById, shuffle, tracks]);

  const playPrev = useCallback(() => {
    const audioEl = audioRef.current;
    if (audioEl && audioEl.currentTime > 3) {
      audioEl.currentTime = 0;
      return;
    }
    const list = filteredTracks.length > 0 ? filteredTracks : tracks;
    if (list.length === 0) return;
    const idx = list.findIndex((t) => t.id === activeTrack?.id);
    const prevIdx = idx > 0 ? idx - 1 : list.length - 1;
    playTrackById(list[prevIdx].id);
  }, [activeTrack?.id, filteredTracks, playTrackById, tracks]);

  // Handle track end
  const handleTrackEnded = useCallback(() => {
    const audioEl = audioRef.current;
    if (repeatMode === 'one' && audioEl) {
      audioEl.currentTime = 0;
      audioEl.play().catch(() => {});
      return;
    }
    const list = filteredTracks.length > 0 ? filteredTracks : tracks;
    if (repeatMode === 'off') {
      const idx = list.findIndex((t) => t.id === activeTrack?.id);
      if (idx === list.length - 1 && !shuffle) {
        setIsPlaying(false);
        return;
      }
    }
    playNext();
  }, [activeTrack?.id, filteredTracks, playNext, repeatMode, shuffle, tracks]);

  // Real-time 60fps spectrum canvas visualizer
  useEffect(() => {
    let rafId = 0;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) return;

    const dataArray = new Uint8Array(32);

    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      ctx2d.clearRect(0, 0, w, h);

      const analyser = analyserRef.current;
      if (analyser && isPlaying) {
        analyser.getByteFrequencyData(dataArray);
      } else {
        for (let i = 0; i < dataArray.length; i++) {
          dataArray[i] = Math.max(0, dataArray[i] * 0.86);
        }
      }

      const barCount = 24;
      const gap = 2;
      const barW = (w - gap * (barCount - 1)) / barCount;
      const grad = ctx2d.createLinearGradient(0, h, 0, 0);
      grad.addColorStop(0, activeTrack?.accentTo || '#6366f1');
      grad.addColorStop(1, activeTrack?.accentFrom || '#ec4899');
      ctx2d.fillStyle = grad;

      for (let i = 0; i < barCount; i++) {
        const val = dataArray[i] || (isPlaying ? 18 : 6);
        const barH = Math.max(3, (val / 255) * (h - 4));
        const x = i * (barW + gap);
        const y = h - barH;
        ctx2d.beginPath();
        ctx2d.roundRect(x, y, barW, barH, 2);
        ctx2d.fill();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [activeTrack?.accentFrom, activeTrack?.accentTo, isPlaying]);

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const audioFiles = Array.from(fileList).filter(
      (f) => f.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac|opus|webm)$/i.test(f.name)
    );
    if (audioFiles.length === 0) {
      onNotify?.('Please select valid audio files (.mp3, .wav, .ogg, .m4a, .flac)', 'info');
      return;
    }

    const added: MusicTrack[] = [];
    for (const file of audioFiles) {
      const saved = await saveUploadedAudioFile(file);
      added.push(saved);
    }

    setTracks((prev) => [...added, ...prev]);
    if (added[0]) {
      setActiveTrackId(added[0].id);
      setFilter('all');
      const audioEl = audioRef.current;
      if (audioEl && added[0].url) {
        audioEl.src = added[0].url;
        audioEl.load();
        ensureAudioGraph();
        audioEl.play().then(() => setIsPlaying(true)).catch(() => {});
      }
    }
    onNotify?.(`Added ${added.length} track${added.length > 1 ? 's' : ''} to Nova Music`, 'success');
  };

  const handleToggleFavorite = (e: React.MouseEvent, trackId: string) => {
    e.stopPropagation();
    sound.playClick();
    const fav = toggleFavoriteTrack(trackId);
    setTracks((prev) => prev.map((t) => (t.id === trackId ? { ...t, favorite: fav } : t)));
  };

  const handleDeleteTrack = async (e: React.MouseEvent, track: MusicTrack) => {
    e.stopPropagation();
    if (track.source !== 'uploaded') return;
    sound.playClick();
    await deleteUploadedTrack(track.id);
    if (track.url?.startsWith('blob:')) {
      URL.revokeObjectURL(track.url);
    }
    setTracks((prev) => prev.filter((t) => t.id !== track.id));
    if (activeTrack?.id === track.id) {
      audioRef.current?.pause();
      setIsPlaying(false);
    }
    onNotify?.(`Removed "${track.title}"`, 'info');
  };

  // Keyboard shortcuts when Music App is focused
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const root = rootRef.current;
      if (!root || !root.contains(document.activeElement)) return;
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key === 'ArrowRight' && audioRef.current) {
        e.preventDefault();
        audioRef.current.currentTime = Math.min(
          audioRef.current.duration || 0,
          audioRef.current.currentTime + 5
        );
      } else if (e.key === 'ArrowLeft' && audioRef.current) {
        e.preventDefault();
        audioRef.current.currentTime = Math.max(0, audioRef.current.currentTime - 5);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePlayPause]);

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div
      ref={rootRef}
      tabIndex={0}
      onPointerDown={() => rootRef.current?.focus({ preventScroll: true })}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
        handleUploadFiles(e.dataTransfer.files);
      }}
      className="flex flex-col h-full w-full bg-slate-950 text-slate-100 select-none outline-none overflow-hidden relative"
    >
      <audio
        ref={audioRef}
        crossOrigin="anonymous"
        onTimeUpdate={() => setCurrentTime(audioRef.current?.currentTime || 0)}
        onLoadedMetadata={() => {
          const d = audioRef.current?.duration || 0;
          setDuration(Number.isFinite(d) ? d : 0);
          if (activeTrack && Number.isFinite(d) && d > 0 && activeTrack.duration === 0) {
            setTracks((prev) =>
              prev.map((t) => (t.id === activeTrack.id ? { ...t, duration: d } : t))
            );
          }
        }}
        onEnded={handleTrackEnded}
        onPause={() => setIsPlaying(false)}
        onPlay={() => setIsPlaying(true)}
      />

      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac,.aac"
        multiple
        className="hidden"
        onChange={(e) => {
          handleUploadFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {isDragOver && (
        <div className="absolute inset-0 z-30 bg-slate-950/85 backdrop-blur-sm border-2 border-dashed border-pink-400 m-2 rounded-xl flex flex-col items-center justify-center gap-2 pointer-events-none">
          <Upload className="w-8 h-8 text-pink-400" />
          <p className="text-sm font-semibold text-white">Drop audio files to add to Nova Music</p>
          <p className="text-[11px] text-slate-400">Supports MP3, WAV, OGG, M4A, FLAC</p>
        </div>
      )}

      {/* Top Toolbar */}
      <div className="px-3 py-2 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-pink-500/30 to-violet-500/30 border border-pink-500/30 flex items-center justify-center text-pink-300">
            <Disc3 className={`w-4 h-4 ${isPlaying ? 'animate-spin' : ''}`} style={{ animationDuration: '5s' }} />
          </div>
          <div>
            <h1 className="text-xs font-bold text-white leading-tight">Nova Music</h1>
            <p className="text-[10px] text-slate-400 leading-tight">{tracks.length} tracks in library</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="relative">
            <Search className="w-3 h-3 text-slate-500 absolute left-2 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tracks..."
              className="w-32 sm:w-40 bg-slate-950 border border-slate-800 rounded-lg pl-6 pr-2 py-1 text-[11px] text-slate-200 outline-none focus:border-pink-500"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowEq((v) => !v)}
            className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-medium border transition-colors ${
              showEq
                ? 'bg-pink-600/25 border-pink-500/60 text-pink-200'
                : 'bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800'
            }`}
            title="3-Band Equalizer"
          >
            <Sliders className="w-3 h-3" />
            <span>EQ</span>
          </button>

          {!isGuest && (
            <button
              type="button"
              onClick={() => refreshLibrary()}
              disabled={syncingShared}
              className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-400 hover:text-white transition-colors"
              title="Sync audio from Nova Share Vault"
            >
              <RefreshCw className={`w-3 h-3 ${syncingShared ? 'animate-spin' : ''}`} />
            </button>
          )}

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-pink-600 hover:bg-pink-500 text-white text-[10px] font-semibold transition-colors shadow-sm"
          >
            <Plus className="w-3 h-3" />
            <span>Add Audio</span>
          </button>
        </div>
      </div>

      {/* Main Split: Track List + Right EQ/Info */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Track Library */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          {/* Filter Tabs */}
          <div className="px-3 py-1.5 border-b border-slate-800/80 flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0 bg-slate-950/60">
            {(
              [
                { id: 'all', label: 'All Tracks' },
                { id: 'favorites', label: 'Favorites' },
                { id: 'uploaded', label: 'Uploaded' },
                ...(isGuest ? [] : [{ id: 'shared', label: 'Shared Vault' }]),
                { id: 'original', label: 'Originals' },
              ] as Array<{ id: LibraryFilter; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-2 py-0.5 rounded-md text-[10px] font-medium whitespace-nowrap transition-colors ${
                  filter === tab.id
                    ? 'bg-slate-800 text-white border border-slate-700'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Tracks Scrollable List */}
          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {filteredTracks.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-center text-slate-500 text-xs gap-2">
                <ListMusic className="w-7 h-7 opacity-40" />
                <p>No matching tracks found.</p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px]"
                >
                  Upload MP3 / WAV / FLAC
                </button>
              </div>
            ) : (
              filteredTracks.map((track, idx) => {
                const isCurrent = activeTrack?.id === track.id;
                return (
                  <div
                    key={track.id}
                    onClick={() => playTrackById(track.id)}
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg cursor-pointer transition-colors group border ${
                      isCurrent
                        ? 'bg-slate-900 border-pink-500/40 shadow-sm'
                        : 'border-transparent hover:bg-slate-900/70'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div
                        className="w-7 h-7 rounded-md flex items-center justify-center shrink-0 text-white font-bold text-[10px] shadow-sm"
                        style={{
                          background: `linear-gradient(135deg, ${track.accentFrom}, ${track.accentTo})`,
                        }}
                      >
                        {isCurrent && isPlaying ? (
                          <Pause className="w-3.5 h-3.5" />
                        ) : isCurrent ? (
                          <Play className="w-3.5 h-3.5 ml-0.5" />
                        ) : (
                          <span>{idx + 1}</span>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`text-xs font-semibold truncate ${
                              isCurrent ? 'text-pink-300' : 'text-slate-100'
                            }`}
                          >
                            {track.title}
                          </span>
                          {track.source === 'shared' && (
                            <span title="Streamed from Nova Share">
                              <Cloud className="w-3 h-3 text-emerald-400 shrink-0" />
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-[10px] text-slate-400 truncate">
                          <span className="truncate">{track.artist}</span>
                          <span>·</span>
                          <span className="font-mono text-slate-500">{track.sizeLabel}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[10px] font-mono text-slate-500">
                        {track.duration > 0 ? formatDuration(track.duration) : '--:--'}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => handleToggleFavorite(e, track.id)}
                        className={`p-1 rounded hover:bg-slate-800 transition-colors ${
                          track.favorite ? 'text-rose-400' : 'text-slate-600 group-hover:text-slate-400'
                        }`}
                        title="Favorite"
                      >
                        <Heart className={`w-3 h-3 ${track.favorite ? 'fill-current' : ''}`} />
                      </button>
                      {track.source === 'uploaded' && (
                        <button
                          type="button"
                          onClick={(e) => handleDeleteTrack(e, track)}
                          className="p-1 rounded hover:bg-rose-950/60 text-slate-600 hover:text-rose-400 transition-colors"
                          title="Remove Track"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Optional Collapsible Equalizer Panel */}
        {showEq && (
          <div className="w-48 bg-slate-900/95 border-l border-slate-800 p-2.5 flex flex-col justify-between shrink-0 overflow-y-auto">
            <div className="space-y-2.5">
              <div className="text-[11px] font-bold text-white flex items-center justify-between">
                <span>3-Band Equalizer</span>
                <button
                  type="button"
                  onClick={() => setEq({ bass: 0, mid: 0, treble: 0 })}
                  className="text-[10px] text-pink-400 hover:underline font-normal"
                >
                  Reset
                </button>
              </div>

              {(
                [
                  { key: 'bass', label: 'Bass (120Hz)', val: eq.bass },
                  { key: 'mid', label: 'Mid (1kHz)', val: eq.mid },
                  { key: 'treble', label: 'Treble (6kHz)', val: eq.treble },
                ] as Array<{ key: keyof EqState; label: string; val: number }>
              ).map((band) => (
                <div key={band.key} className="space-y-1">
                  <div className="flex justify-between text-[10px] text-slate-400">
                    <span>{band.label}</span>
                    <span className="font-mono text-slate-200">
                      {band.val > 0 ? `+${band.val}` : band.val} dB
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={1}
                    value={band.val}
                    onChange={(e) =>
                      setEq((prev) => ({ ...prev, [band.key]: parseInt(e.target.value, 10) }))
                    }
                    className="w-full h-1 accent-pink-500 cursor-pointer"
                  />
                </div>
              ))}

              <div className="pt-1 space-y-1">
                <div className="text-[10px] text-slate-500 font-semibold uppercase tracking-wider">
                  Presets
                </div>
                <div className="flex flex-wrap gap-1">
                  {EQ_PRESETS.map((p) => (
                    <button
                      key={p.name}
                      type="button"
                      onClick={() => setEq(p.eq)}
                      className="px-1.5 py-0.5 rounded bg-slate-950 hover:bg-slate-800 border border-slate-800 text-[10px] text-slate-300"
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[10px] text-slate-400">
              <span>Speed</span>
              <div className="flex items-center gap-0.5">
                {[0.75, 1, 1.25, 1.5].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setPlaybackRate(r)}
                    className={`px-1.5 py-0.5 rounded font-mono ${
                      playbackRate === r ? 'bg-pink-600 text-white' : 'bg-slate-950 text-slate-400'
                    }`}
                  >
                    {r}x
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Now Playing + Visualizer + Transport Dock */}
      <div className="bg-slate-900 border-t border-slate-800 px-3 py-2 flex flex-col gap-1.5 shrink-0">
        {/* Progress Scrubber */}
        <div className="flex items-center gap-2 text-[10px] font-mono text-slate-400">
          <span className="w-8 text-right">{formatDuration(currentTime)}</span>
          <div className="relative flex-1 flex items-center">
            <input
              type="range"
              min={0}
              max={duration > 0 ? duration : 100}
              step={0.1}
              value={duration > 0 ? currentTime : 0}
              onChange={(e) => {
                const nextT = parseFloat(e.target.value);
                setCurrentTime(nextT);
                if (audioRef.current) audioRef.current.currentTime = nextT;
              }}
              className="w-full h-1.5 bg-slate-800 rounded-lg accent-pink-500 cursor-pointer"
              style={{
                background: `linear-gradient(to right, #ec4899 ${progressPct}%, #1e293b ${progressPct}%)`,
              }}
              aria-label="Seek timeline"
            />
          </div>
          <span className="w-8">{formatDuration(duration || activeTrack?.duration || 0)}</span>
        </div>

        {/* Controls Row */}
        <div className="flex items-center justify-between gap-2">
          {/* Active Track Badge + Mini Spectrum */}
          <div className="flex items-center gap-2 min-w-0 w-48">
            <div
              className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 text-white shadow-md"
              style={{
                background: activeTrack
                  ? `linear-gradient(135deg, ${activeTrack.accentFrom}, ${activeTrack.accentTo})`
                  : '#334155',
              }}
            >
              <Music2 className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1 leading-tight">
              <div className="text-xs font-semibold text-white truncate">
                {activeTrack?.title || 'No Track Selected'}
              </div>
              <div className="text-[10px] text-slate-400 truncate">
                {activeTrack?.artist || 'Upload or pick a track'}
              </div>
            </div>
          </div>

          {/* Center Transport */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShuffle((s) => !s)}
              className={`p-1.5 rounded-lg transition-colors ${
                shuffle ? 'text-pink-400 bg-pink-500/15' : 'text-slate-400 hover:text-white'
              }`}
              title="Shuffle"
            >
              <Shuffle className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={playPrev}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
              title="Previous"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={togglePlayPause}
              className="w-9 h-9 rounded-full bg-pink-600 hover:bg-pink-500 text-white flex items-center justify-center shadow-lg shadow-pink-500/25 transition-transform active:scale-95"
              title="Play / Pause (Space)"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>
            <button
              type="button"
              onClick={playNext}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
              title="Next"
            >
              <SkipForward className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                setRepeatMode((m) => (m === 'all' ? 'one' : m === 'one' ? 'off' : 'all'))
              }
              className={`p-1.5 rounded-lg transition-colors ${
                repeatMode !== 'off' ? 'text-pink-400 bg-pink-500/15' : 'text-slate-400 hover:text-white'
              }`}
              title={`Repeat: ${repeatMode}`}
            >
              {repeatMode === 'one' ? (
                <Repeat1 className="w-3.5 h-3.5" />
              ) : (
                <Repeat className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {/* Right: Live Visualizer & Volume */}
          <div className="flex items-center gap-2 shrink-0">
            <canvas
              ref={canvasRef}
              width={96}
              height={28}
              className="hidden sm:block rounded bg-slate-950/80 border border-slate-800/80 px-1"
            />
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              className="p-1 rounded text-slate-400 hover:text-white"
              title={muted ? 'Unmute' : 'Mute'}
            >
              {muted || volume === 0 ? (
                <VolumeX className="w-3.5 h-3.5 text-rose-400" />
              ) : (
                <Volume2 className="w-3.5 h-3.5" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={muted ? 0 : volume}
              onChange={(e) => {
                setMuted(false);
                setVolume(parseFloat(e.target.value));
              }}
              className="w-16 h-1 accent-pink-500 cursor-pointer"
              aria-label="Music Volume"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
