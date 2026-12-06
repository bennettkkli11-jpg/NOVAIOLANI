export type InstrumentFamily =
  | 'strings'
  | 'brass'
  | 'woodwinds'
  | 'keys'
  | 'band'
  | 'synth';

export type InstrumentKey = 'C' | 'Bb' | 'Eb' | 'F';

export type HarmonicProfileId =
  | 'piano_grand'
  | 'piano_rhodes'
  | 'harpsichord'
  | 'organ_pipe'
  | 'string_bowed'
  | 'string_warm'
  | 'harp_pluck'
  | 'guitar_nylon'
  | 'guitar_steel'
  | 'guitar_clean'
  | 'guitar_drive'
  | 'bass_finger'
  | 'bass_upright'
  | 'brass_bright'
  | 'brass_warm'
  | 'brass_low'
  | 'clarinet_bore'
  | 'sax_conical'
  | 'double_reed'
  | 'flute_air'
  | 'mallet_wood'
  | 'mallet_metal'
  | 'choir_aah';

export interface AcousticFormant {
  freq: number;
  Q: number;
  gainDb: number;
}

export interface InstrumentPreset {
  id: string;
  name: string;
  family: InstrumentFamily;
  shortDesc: string;
  defaultOctave: number;
  accent: string;
  transpositionKey: InstrumentKey;
  defaultTransposeSemitones: number;
  oscs: Array<{
    type: OscillatorType;
    harmonicProfile?: HarmonicProfileId;
    freqRatio?: number;
    detuneCents?: number;
    octaveOffset?: number;
    gain: number;
  }>;
  attack: number;
  decay: number;
  sustain: number; // 0..1 relative to peak
  release: number;
  maxHoldSeconds?: number;
  filterType?: BiquadFilterType;
  filterAttackStartHz?: number; // starts lower on brass/winds and blooms open on attack
  filterStartHz: number;
  filterEndHz: number;
  filterDecay?: number;
  filterQ?: number;
  keyTracking?: number; // 0..1 scales filter cutoff naturally across registers
  formants?: AcousticFormant[];
  vibratoDelay?: number;
  vibratoRate?: number;
  vibratoDepthCents?: number;
  pitchScoopCents?: number; // natural human wind/string attack settling
  pitchScoopTime?: number;
  noiseBurstGain?: number;
  noiseBurstDuration?: number;
  noiseBurstFreq?: number;
  noiseBurstQ?: number;
  sustainNoiseGain?: number; // subtle continuous breath/rosin texture while held
  sustainNoiseFreq?: number;
  sustainNoiseQ?: number;
  pitchDropRatio?: number;
  pitchDropTime?: number;
  driveAmount?: number;
  tremoloRate?: number;
  tremoloDepth?: number;
  stereoSpread?: number;
}

export const INSTRUMENT_FAMILIES: Array<{
  id: InstrumentFamily;
  label: string;
  colorClass: string;
}> = [
  { id: 'brass', label: 'Brass', colorClass: 'text-yellow-400' },
  { id: 'woodwinds', label: 'Woodwinds', colorClass: 'text-emerald-400' },
  { id: 'strings', label: 'Strings', colorClass: 'text-amber-400' },
  { id: 'keys', label: 'Keys & Mallets', colorClass: 'text-sky-400' },
  { id: 'band', label: 'Band & Guitars', colorClass: 'text-rose-400' },
  { id: 'synth', label: 'Synth Lab', colorClass: 'text-pink-400' },
];

// Measured harmonic amplitude profiles (indices 1..N) for PeriodicWave synthesis
const HARMONIC_SERIES: Record<HarmonicProfileId, number[]> = {
  piano_grand: [1.0, 0.56, 0.38, 0.28, 0.19, 0.13, 0.09, 0.06, 0.04, 0.03, 0.02, 0.014],
  piano_rhodes: [1.0, 0.24, 0.12, 0.06, 0.04, 0.03, 0.09, 0.05, 0.01],
  harpsichord: [0.82, 0.92, 0.84, 0.72, 0.64, 0.52, 0.44, 0.36, 0.28, 0.22, 0.17, 0.13, 0.09],
  organ_pipe: [1.0, 0.58, 0.85, 0.32, 0.62, 0.24, 0.41, 0.16, 0.22, 0.1],
  string_bowed: [1.0, 0.78, 0.64, 0.48, 0.41, 0.33, 0.27, 0.22, 0.18, 0.14, 0.11, 0.08, 0.06, 0.04],
  string_warm: [1.0, 0.72, 0.52, 0.36, 0.26, 0.19, 0.14, 0.1, 0.07, 0.05, 0.03],
  harp_pluck: [1.0, 0.44, 0.24, 0.14, 0.08, 0.045, 0.025, 0.012],
  guitar_nylon: [1.0, 0.62, 0.36, 0.21, 0.12, 0.06, 0.03, 0.015],
  guitar_steel: [1.0, 0.76, 0.58, 0.42, 0.31, 0.22, 0.15, 0.1, 0.07, 0.04],
  guitar_clean: [1.0, 0.68, 0.45, 0.29, 0.2, 0.13, 0.08, 0.05],
  guitar_drive: [1.0, 0.84, 0.75, 0.61, 0.52, 0.43, 0.35, 0.28, 0.22, 0.16],
  bass_finger: [1.0, 0.54, 0.31, 0.16, 0.09, 0.05, 0.025],
  bass_upright: [1.0, 0.66, 0.34, 0.18, 0.09, 0.04, 0.02],
  brass_bright: [0.86, 0.94, 0.84, 0.72, 0.59, 0.47, 0.37, 0.28, 0.21, 0.15, 0.11, 0.08],
  brass_warm: [1.0, 0.78, 0.58, 0.4, 0.27, 0.18, 0.11, 0.07, 0.04, 0.025],
  brass_low: [1.0, 0.82, 0.62, 0.44, 0.29, 0.19, 0.12, 0.07, 0.04],
  // Cylindrical bore woodwind (Clarinet family): strong odd harmonics, suppressed even harmonics
  clarinet_bore: [1.0, 0.07, 0.72, 0.05, 0.46, 0.04, 0.27, 0.03, 0.15, 0.02, 0.08],
  // Conical reed bore (Saxophone family): strong fundamental + warm 2nd/3rd + reedy edge
  sax_conical: [1.0, 0.82, 0.68, 0.49, 0.36, 0.25, 0.17, 0.11, 0.07, 0.045, 0.03],
  // Double-reed (Oboe, English Horn, Bassoon): prominent mid-upper formant harmonic cluster
  double_reed: [0.58, 0.76, 0.96, 1.0, 0.78, 0.52, 0.36, 0.24, 0.16, 0.1, 0.06],
  // Transverse flute: strong fundamental, gentle octave & breathy 3rd
  flute_air: [1.0, 0.34, 0.13, 0.05, 0.025, 0.012],
  mallet_wood: [1.0, 0.18, 0.09, 0.24, 0.04, 0.02],
  mallet_metal: [1.0, 0.16, 0.08, 0.29, 0.05, 0.03, 0.11],
  choir_aah: [1.0, 0.7, 0.55, 0.42, 0.25, 0.18, 0.12, 0.07],
};

export const INSTRUMENTS: InstrumentPreset[] = [
  // =========================================================================
  // BRASS (Bb, Eb, F, Concert C)
  // =========================================================================
  {
    id: 'trumpet',
    name: 'Bb Trumpet',
    family: 'brass',
    shortDesc: 'Bright concert & jazz Bb brass (written C sounds Bb)',
    defaultOctave: 4,
    accent: '#eab308',
    transpositionKey: 'Bb',
    defaultTransposeSemitones: -2,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'brass_bright', detuneCents: -2, gain: 0.72 },
      { type: 'sawtooth', harmonicProfile: 'brass_warm', detuneCents: 2, gain: 0.34 },
    ],
    attack: 0.032,
    decay: 0.18,
    sustain: 0.82,
    release: 0.14,
    filterType: 'lowpass',
    filterAttackStartHz: 950,
    filterStartHz: 4600,
    filterEndHz: 2800,
    filterDecay: 0.22,
    filterQ: 2.1,
    keyTracking: 0.72,
    formants: [
      { freq: 1150, Q: 2.4, gainDb: 4.5 },
      { freq: 2450, Q: 2.8, gainDb: 3.5 },
    ],
    vibratoDelay: 0.2,
    vibratoRate: 5.5,
    vibratoDepthCents: 11,
    pitchScoopCents: -18,
    pitchScoopTime: 0.038,
    noiseBurstGain: 0.055,
    noiseBurstDuration: 0.028,
    noiseBurstFreq: 2400,
    noiseBurstQ: 2.2,
  },
  {
    id: 'bb_cornet',
    name: 'Bb Cornet',
    family: 'brass',
    shortDesc: 'Warm rounded conical Bb brass-band lead',
    defaultOctave: 4,
    accent: '#eab308',
    transpositionKey: 'Bb',
    defaultTransposeSemitones: -2,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'brass_warm', detuneCents: -2.5, gain: 0.68 },
      { type: 'triangle', detuneCents: 2.5, gain: 0.36 },
    ],
    attack: 0.036,
    decay: 0.2,
    sustain: 0.84,
    release: 0.16,
    filterType: 'lowpass',
    filterAttackStartHz: 800,
    filterStartHz: 3400,
    filterEndHz: 2100,
    filterDecay: 0.24,
    filterQ: 1.8,
    keyTracking: 0.68,
    formants: [
      { freq: 920, Q: 2.1, gainDb: 4.0 },
      { freq: 1950, Q: 2.4, gainDb: 2.0 },
    ],
    vibratoDelay: 0.2,
    vibratoRate: 5.2,
    vibratoDepthCents: 10,
    pitchScoopCents: -14,
    pitchScoopTime: 0.036,
    noiseBurstGain: 0.04,
    noiseBurstDuration: 0.024,
    noiseBurstFreq: 1900,
    noiseBurstQ: 2.0,
  },
  {
    id: 'bb_flugelhorn',
    name: 'Bb Flugelhorn',
    family: 'brass',
    shortDesc: 'Velvety dark lyrical Bb jazz & band horn',
    defaultOctave: 4,
    accent: '#eab308',
    transpositionKey: 'Bb',
    defaultTransposeSemitones: -2,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'brass_warm', detuneCents: -2, gain: 0.58 },
      { type: 'sine', detuneCents: 1.5, gain: 0.45 },
    ],
    attack: 0.048,
    decay: 0.22,
    sustain: 0.86,
    release: 0.2,
    filterType: 'lowpass',
    filterAttackStartHz: 620,
    filterStartHz: 2300,
    filterEndHz: 1450,
    filterDecay: 0.28,
    filterQ: 1.5,
    keyTracking: 0.65,
    formants: [
      { freq: 680, Q: 1.9, gainDb: 4.5 },
      { freq: 1450, Q: 2.2, gainDb: -1.5 },
    ],
    vibratoDelay: 0.22,
    vibratoRate: 4.9,
    vibratoDepthCents: 11,
    pitchScoopCents: -15,
    pitchScoopTime: 0.045,
    noiseBurstGain: 0.035,
    noiseBurstDuration: 0.032,
    noiseBurstFreq: 1500,
    noiseBurstQ: 1.8,
  },
  {
    id: 'eb_soprano_cornet',
    name: 'Eb Soprano Cornet',
    family: 'brass',
    shortDesc: 'Brilliant high Eb brass-band soprano voice',
    defaultOctave: 4,
    accent: '#eab308',
    transpositionKey: 'Eb',
    defaultTransposeSemitones: 3,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'brass_bright', detuneCents: -2, gain: 0.72 },
      { type: 'triangle', detuneCents: 2, gain: 0.28 },
    ],
    attack: 0.028,
    decay: 0.16,
    sustain: 0.83,
    release: 0.14,
    filterType: 'lowpass',
    filterAttackStartHz: 1200,
    filterStartHz: 5200,
    filterEndHz: 3200,
    filterDecay: 0.2,
    filterQ: 2.2,
    keyTracking: 0.75,
    formants: [
      { freq: 1350, Q: 2.4, gainDb: 4.0 },
      { freq: 2900, Q: 2.6, gainDb: 3.0 },
    ],
    vibratoDelay: 0.18,
    vibratoRate: 5.7,
    vibratoDepthCents: 11,
    pitchScoopCents: -14,
    pitchScoopTime: 0.03,
    noiseBurstGain: 0.05,
    noiseBurstDuration: 0.024,
    noiseBurstFreq: 2800,
    noiseBurstQ: 2.1,
  },
  {
    id: 'eb_alto_horn',
    name: 'Eb Alto / Tenor Horn',
    family: 'brass',
    shortDesc: 'Classic warm mellow Eb brass-band horn',
    defaultOctave: 4,
    accent: '#eab308',
    transpositionKey: 'Eb',
    defaultTransposeSemitones: -9,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'brass_warm', detuneCents: -3, gain: 0.65 },
      { type: 'triangle', detuneCents: 2.5, gain: 0.4 },
    ],
    attack: 0.052,
    decay: 0.22,
    sustain: 0.85,
    release: 0.2,
    filterType: 'lowpass',
    filterAttackStartHz: 560,
    filterStartHz: 2150,
    filterEndHz: 1280,
    filterDecay: 0.28,
    filterQ: 1.7,
    keyTracking: 0.65,
    formants: [
      { freq: 620, Q: 2.0, gainDb: 4.5 },
      { freq: 1420, Q: 2.2, gainDb: 1.5 },
    ],
    vibratoDelay: 0.22,
    vibratoRate: 4.7,
    vibratoDepthCents: 8,
    pitchScoopCents: -12,
    pitchScoopTime: 0.04,
  },
  {
    id: 'eb_mellophone',
    name: 'Eb Mellophone',
    family: 'brass',
    shortDesc: 'Projecting Eb marching band mid-brass horn',
    defaultOctave: 4,
    accent: '#eab308',
    transpositionKey: 'Eb',
    defaultTransposeSemitones: -9,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'brass_bright', detuneCents: -3, gain: 0.6 },
      { type: 'sawtooth', harmonicProfile: 'brass_warm', detuneCents: 3, gain: 0.42 },
    ],
    attack: 0.036,
    decay: 0.19,
    sustain: 0.84,
    release: 0.17,
    filterType: 'lowpass',
    filterAttackStartHz: 750,
    filterStartHz: 3200,
    filterEndHz: 1950,
    filterDecay: 0.25,
    filterQ: 2.0,
    keyTracking: 0.7,
    formants: [
      { freq: 880, Q: 2.2, gainDb: 4.2 },
      { freq: 2100, Q: 2.4, gainDb: 2.5 },
    ],
    vibratoDelay: 0.22,
    vibratoRate: 5.0,
    vibratoDepthCents: 8,
    noiseBurstGain: 0.045,
    noiseBurstDuration: 0.025,
    noiseBurstFreq: 1950,
    noiseBurstQ: 2.0,
  },
  {
    id: 'french_horn',
    name: 'French Horn (F)',
    family: 'brass',
    shortDesc: 'Noble dark orchestral horn in F',
    defaultOctave: 4,
    accent: '#eab308',
    transpositionKey: 'F',
    defaultTransposeSemitones: -7,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'brass_warm', detuneCents: -4, gain: 0.58 },
      { type: 'triangle', detuneCents: 3, gain: 0.48 },
    ],
    attack: 0.068,
    decay: 0.24,
    sustain: 0.84,
    release: 0.24,
    filterType: 'lowpass',
    filterAttackStartHz: 460,
    filterStartHz: 1950,
    filterEndHz: 1120,
    filterDecay: 0.34,
    filterQ: 1.7,
    keyTracking: 0.62,
    formants: [
      { freq: 480, Q: 2.1, gainDb: 4.5 },
      { freq: 1150, Q: 2.3, gainDb: 2.0 },
    ],
    vibratoDelay: 0.24,
    vibratoRate: 4.5,
    vibratoDepthCents: 7,
    pitchScoopCents: -10,
    pitchScoopTime: 0.048,
  },
  {
    id: 'trombone',
    name: 'Tenor Trombone',
    family: 'brass',
    shortDesc: 'Rich concert & jazz slide trombone',
    defaultOctave: 3,
    accent: '#eab308',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'brass_low', detuneCents: -3, gain: 0.7 },
      { type: 'sawtooth', harmonicProfile: 'brass_bright', detuneCents: 3, gain: 0.32 },
    ],
    attack: 0.044,
    decay: 0.2,
    sustain: 0.85,
    release: 0.18,
    filterType: 'lowpass',
    filterAttackStartHz: 550,
    filterStartHz: 2950,
    filterEndHz: 1620,
    filterDecay: 0.26,
    filterQ: 2.0,
    keyTracking: 0.65,
    formants: [
      { freq: 520, Q: 2.1, gainDb: 4.0 },
      { freq: 1380, Q: 2.2, gainDb: 3.0 },
    ],
    pitchScoopCents: -18,
    pitchScoopTime: 0.042,
    noiseBurstGain: 0.045,
    noiseBurstDuration: 0.03,
    noiseBurstFreq: 1500,
    noiseBurstQ: 1.8,
  },
  {
    id: 'bb_euphonium',
    name: 'Bb Euphonium',
    family: 'brass',
    shortDesc: 'Lyrical warm conical Bb baritone horn',
    defaultOctave: 3,
    accent: '#eab308',
    transpositionKey: 'Bb',
    defaultTransposeSemitones: -2,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'brass_warm', detuneCents: -2.5, gain: 0.62 },
      { type: 'sine', gain: 0.48 },
    ],
    attack: 0.052,
    decay: 0.22,
    sustain: 0.86,
    release: 0.22,
    filterType: 'lowpass',
    filterAttackStartHz: 420,
    filterStartHz: 1850,
    filterEndHz: 1020,
    filterDecay: 0.3,
    filterQ: 1.6,
    keyTracking: 0.6,
    formants: [
      { freq: 390, Q: 2.0, gainDb: 5.0 },
      { freq: 980, Q: 2.2, gainDb: 2.0 },
    ],
    vibratoDelay: 0.22,
    vibratoRate: 4.8,
    vibratoDepthCents: 9,
    pitchScoopCents: -12,
    pitchScoopTime: 0.045,
  },
  {
    id: 'eb_tuba',
    name: 'Eb Bass Tuba',
    family: 'brass',
    shortDesc: 'Agile resonant Eb orchestral & band bass brass',
    defaultOctave: 3,
    accent: '#eab308',
    transpositionKey: 'Eb',
    defaultTransposeSemitones: -9,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'brass_low', detuneCents: -2, gain: 0.64 },
      { type: 'sine', gain: 0.52 },
    ],
    attack: 0.056,
    decay: 0.22,
    sustain: 0.84,
    release: 0.22,
    filterType: 'lowpass',
    filterAttackStartHz: 260,
    filterStartHz: 1120,
    filterEndHz: 560,
    filterDecay: 0.28,
    filterQ: 1.7,
    keyTracking: 0.55,
    formants: [
      { freq: 210, Q: 1.9, gainDb: 5.0 },
      { freq: 560, Q: 2.0, gainDb: 2.0 },
    ],
    noiseBurstGain: 0.04,
    noiseBurstDuration: 0.035,
    noiseBurstFreq: 680,
    noiseBurstQ: 1.5,
  },
  {
    id: 'tuba',
    name: 'BBb Tuba / Sousaphone',
    family: 'brass',
    shortDesc: 'Deep marching & symphony BBb contrabass brass',
    defaultOctave: 2,
    accent: '#eab308',
    transpositionKey: 'Bb',
    defaultTransposeSemitones: -2,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'brass_low', gain: 0.62 },
      { type: 'sine', gain: 0.58 },
    ],
    attack: 0.06,
    decay: 0.24,
    sustain: 0.83,
    release: 0.22,
    filterType: 'lowpass',
    filterAttackStartHz: 210,
    filterStartHz: 940,
    filterEndHz: 440,
    filterDecay: 0.3,
    filterQ: 1.7,
    keyTracking: 0.5,
    formants: [
      { freq: 165, Q: 1.8, gainDb: 5.5 },
      { freq: 440, Q: 2.0, gainDb: 2.0 },
    ],
    noiseBurstGain: 0.045,
    noiseBurstDuration: 0.038,
    noiseBurstFreq: 520,
    noiseBurstQ: 1.4,
  },
  {
    id: 'brass_section',
    name: 'Symphonic Brass Ensemble',
    family: 'brass',
    shortDesc: 'Wide stereo symphony & big-band unison brass',
    defaultOctave: 3,
    accent: '#eab308',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'brass_bright', detuneCents: -10, gain: 0.38 },
      { type: 'sawtooth', harmonicProfile: 'brass_warm', detuneCents: 0, gain: 0.42 },
      { type: 'sawtooth', harmonicProfile: 'brass_bright', detuneCents: 10, gain: 0.38 },
      { type: 'sawtooth', harmonicProfile: 'brass_low', octaveOffset: -1, gain: 0.3 },
    ],
    attack: 0.045,
    decay: 0.24,
    sustain: 0.86,
    release: 0.28,
    filterType: 'lowpass',
    filterAttackStartHz: 900,
    filterStartHz: 4600,
    filterEndHz: 2200,
    filterDecay: 0.3,
    filterQ: 1.8,
    keyTracking: 0.7,
    formants: [
      { freq: 950, Q: 1.8, gainDb: 3.5 },
      { freq: 2200, Q: 2.1, gainDb: 2.5 },
    ],
    stereoSpread: 0.45,
  },

  // =========================================================================
  // WOODWINDS (Eb, Bb, F, Concert C)
  // =========================================================================
  {
    id: 'flute',
    name: 'Concert Flute',
    family: 'woodwinds',
    shortDesc: 'Airy silver orchestral transverse flute',
    defaultOctave: 5,
    accent: '#10b981',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sine', harmonicProfile: 'flute_air', gain: 0.82 },
      { type: 'sine', octaveOffset: 1, gain: 0.14 },
    ],
    attack: 0.065,
    decay: 0.2,
    sustain: 0.82,
    release: 0.2,
    filterType: 'lowpass',
    filterAttackStartHz: 2200,
    filterStartHz: 4800,
    filterEndHz: 3300,
    filterDecay: 0.3,
    filterQ: 0.8,
    keyTracking: 0.75,
    vibratoDelay: 0.16,
    vibratoRate: 5.4,
    vibratoDepthCents: 13,
    pitchScoopCents: -14,
    pitchScoopTime: 0.05,
    noiseBurstGain: 0.095,
    noiseBurstDuration: 0.07,
    noiseBurstFreq: 3400,
    noiseBurstQ: 2.3,
    sustainNoiseGain: 0.022,
    sustainNoiseFreq: 2800,
    sustainNoiseQ: 1.6,
  },
  {
    id: 'piccolo',
    name: 'Concert Piccolo',
    family: 'woodwinds',
    shortDesc: 'Sparkling high marching & symphony piccolo',
    defaultOctave: 5,
    accent: '#10b981',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sine', harmonicProfile: 'flute_air', octaveOffset: 1, gain: 0.78 },
      { type: 'sine', octaveOffset: 2, gain: 0.14 },
    ],
    attack: 0.045,
    decay: 0.16,
    sustain: 0.8,
    release: 0.15,
    filterType: 'lowpass',
    filterStartHz: 7200,
    filterEndHz: 5400,
    filterDecay: 0.22,
    filterQ: 0.8,
    keyTracking: 0.8,
    vibratoDelay: 0.15,
    vibratoRate: 6.0,
    vibratoDepthCents: 13,
    noiseBurstGain: 0.075,
    noiseBurstDuration: 0.05,
    noiseBurstFreq: 5200,
    noiseBurstQ: 2.4,
    sustainNoiseGain: 0.018,
    sustainNoiseFreq: 4600,
    sustainNoiseQ: 1.8,
  },
  {
    id: 'eb_soprano_clarinet',
    name: 'Eb Clarinet',
    family: 'woodwinds',
    shortDesc: 'Crisp high concert-band Eb cylindrical reed',
    defaultOctave: 4,
    accent: '#10b981',
    transpositionKey: 'Eb',
    defaultTransposeSemitones: 3,
    oscs: [
      { type: 'square', harmonicProfile: 'clarinet_bore', gain: 0.78 },
      { type: 'triangle', detuneCents: 2, gain: 0.24 },
    ],
    attack: 0.036,
    decay: 0.16,
    sustain: 0.84,
    release: 0.16,
    filterType: 'lowpass',
    filterAttackStartHz: 1400,
    filterStartHz: 3400,
    filterEndHz: 2400,
    filterDecay: 0.24,
    filterQ: 1.7,
    keyTracking: 0.75,
    formants: [
      { freq: 620, Q: 2.0, gainDb: 3.5 },
      { freq: 1850, Q: 2.4, gainDb: 3.5 },
    ],
    vibratoDelay: 0.22,
    vibratoRate: 5.1,
    vibratoDepthCents: 8,
    noiseBurstGain: 0.04,
    noiseBurstDuration: 0.03,
    noiseBurstFreq: 2600,
    noiseBurstQ: 2.0,
    sustainNoiseGain: 0.014,
    sustainNoiseFreq: 2200,
    sustainNoiseQ: 1.8,
  },
  {
    id: 'clarinet',
    name: 'Bb Clarinet',
    family: 'woodwinds',
    shortDesc: 'Authentic woody odd-harmonic Bb concert clarinet',
    defaultOctave: 4,
    accent: '#10b981',
    transpositionKey: 'Bb',
    defaultTransposeSemitones: -2,
    oscs: [
      { type: 'square', harmonicProfile: 'clarinet_bore', gain: 0.8 },
      { type: 'triangle', detuneCents: 1.5, gain: 0.25 },
    ],
    attack: 0.042,
    decay: 0.18,
    sustain: 0.85,
    release: 0.17,
    filterType: 'lowpass',
    filterAttackStartHz: 1050,
    filterStartHz: 2800,
    filterEndHz: 1950,
    filterDecay: 0.26,
    filterQ: 1.6,
    keyTracking: 0.72,
    formants: [
      { freq: 440, Q: 2.0, gainDb: 4.5 },
      { freq: 1480, Q: 2.3, gainDb: 3.0 },
    ],
    vibratoDelay: 0.24,
    vibratoRate: 4.7,
    vibratoDepthCents: 7,
    pitchScoopCents: -10,
    pitchScoopTime: 0.032,
    noiseBurstGain: 0.04,
    noiseBurstDuration: 0.032,
    noiseBurstFreq: 2100,
    noiseBurstQ: 2.0,
    sustainNoiseGain: 0.015,
    sustainNoiseFreq: 1900,
    sustainNoiseQ: 1.7,
  },
  {
    id: 'eb_alto_clarinet',
    name: 'Eb Alto Clarinet',
    family: 'woodwinds',
    shortDesc: 'Mellow warm hollow Eb woodwind alto reed',
    defaultOctave: 4,
    accent: '#10b981',
    transpositionKey: 'Eb',
    defaultTransposeSemitones: -9,
    oscs: [
      { type: 'square', harmonicProfile: 'clarinet_bore', gain: 0.78 },
      { type: 'sine', gain: 0.3 },
    ],
    attack: 0.048,
    decay: 0.2,
    sustain: 0.85,
    release: 0.18,
    filterType: 'lowpass',
    filterAttackStartHz: 750,
    filterStartHz: 2100,
    filterEndHz: 1380,
    filterDecay: 0.28,
    filterQ: 1.7,
    keyTracking: 0.68,
    formants: [
      { freq: 340, Q: 1.9, gainDb: 4.5 },
      { freq: 1120, Q: 2.2, gainDb: 2.5 },
    ],
    vibratoDelay: 0.24,
    vibratoRate: 4.5,
    vibratoDepthCents: 7,
    noiseBurstGain: 0.038,
    noiseBurstDuration: 0.035,
    noiseBurstFreq: 1650,
    noiseBurstQ: 1.8,
    sustainNoiseGain: 0.015,
    sustainNoiseFreq: 1450,
    sustainNoiseQ: 1.6,
  },
  {
    id: 'bb_bass_clarinet',
    name: 'Bb Bass Clarinet',
    family: 'woodwinds',
    shortDesc: 'Deep woody resonant Bb low-reed foundation',
    defaultOctave: 3,
    accent: '#10b981',
    transpositionKey: 'Bb',
    defaultTransposeSemitones: -2,
    oscs: [
      { type: 'square', harmonicProfile: 'clarinet_bore', gain: 0.76 },
      { type: 'sine', octaveOffset: 0, gain: 0.36 },
    ],
    attack: 0.055,
    decay: 0.22,
    sustain: 0.85,
    release: 0.22,
    filterType: 'lowpass',
    filterAttackStartHz: 460,
    filterStartHz: 1550,
    filterEndHz: 880,
    filterDecay: 0.3,
    filterQ: 1.8,
    keyTracking: 0.62,
    formants: [
      { freq: 220, Q: 2.0, gainDb: 5.5 },
      { freq: 780, Q: 2.2, gainDb: 3.0 },
    ],
    noiseBurstGain: 0.045,
    noiseBurstDuration: 0.04,
    noiseBurstFreq: 1100,
    noiseBurstQ: 1.6,
    sustainNoiseGain: 0.018,
    sustainNoiseFreq: 980,
    sustainNoiseQ: 1.5,
  },
  {
    id: 'bb_soprano_sax',
    name: 'Bb Soprano Saxophone',
    family: 'woodwinds',
    shortDesc: 'Singing focused straight Bb jazz & wind sax',
    defaultOctave: 4,
    accent: '#10b981',
    transpositionKey: 'Bb',
    defaultTransposeSemitones: -2,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'sax_conical', detuneCents: -2, gain: 0.72 },
      { type: 'triangle', detuneCents: 2, gain: 0.3 },
    ],
    attack: 0.036,
    decay: 0.18,
    sustain: 0.84,
    release: 0.16,
    filterType: 'lowpass',
    filterAttackStartHz: 1300,
    filterStartHz: 3900,
    filterEndHz: 2400,
    filterDecay: 0.25,
    filterQ: 1.9,
    keyTracking: 0.74,
    formants: [
      { freq: 880, Q: 2.0, gainDb: 4.5 },
      { freq: 1950, Q: 2.4, gainDb: 3.0 },
    ],
    vibratoDelay: 0.17,
    vibratoRate: 5.6,
    vibratoDepthCents: 14,
    pitchScoopCents: -22,
    pitchScoopTime: 0.045,
    noiseBurstGain: 0.055,
    noiseBurstDuration: 0.038,
    noiseBurstFreq: 2600,
    noiseBurstQ: 2.0,
    sustainNoiseGain: 0.018,
    sustainNoiseFreq: 2300,
    sustainNoiseQ: 1.7,
  },
  {
    id: 'alto_sax',
    name: 'Eb Alto Saxophone',
    family: 'woodwinds',
    shortDesc: 'Golden expressive Eb concert & jazz saxophone',
    defaultOctave: 4,
    accent: '#10b981',
    transpositionKey: 'Eb',
    defaultTransposeSemitones: -9,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'sax_conical', detuneCents: -2, gain: 0.74 },
      { type: 'triangle', detuneCents: 2, gain: 0.32 },
    ],
    attack: 0.038,
    decay: 0.2,
    sustain: 0.84,
    release: 0.17,
    filterType: 'lowpass',
    filterAttackStartHz: 950,
    filterStartHz: 3350,
    filterEndHz: 1920,
    filterDecay: 0.26,
    filterQ: 2.0,
    keyTracking: 0.7,
    formants: [
      { freq: 660, Q: 2.1, gainDb: 5.0 },
      { freq: 1580, Q: 2.3, gainDb: 3.2 },
    ],
    vibratoDelay: 0.18,
    vibratoRate: 5.4,
    vibratoDepthCents: 15,
    pitchScoopCents: -24,
    pitchScoopTime: 0.048,
    noiseBurstGain: 0.06,
    noiseBurstDuration: 0.04,
    noiseBurstFreq: 2300,
    noiseBurstQ: 1.9,
    sustainNoiseGain: 0.02,
    sustainNoiseFreq: 1950,
    sustainNoiseQ: 1.7,
  },
  {
    id: 'bb_tenor_sax',
    name: 'Bb Tenor Saxophone',
    family: 'woodwinds',
    shortDesc: 'Warm smoky Bb jazz & symphonic band tenor sax',
    defaultOctave: 3,
    accent: '#10b981',
    transpositionKey: 'Bb',
    defaultTransposeSemitones: -2,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'sax_conical', detuneCents: -2.5, gain: 0.76 },
      { type: 'sine', detuneCents: 2, gain: 0.32 },
    ],
    attack: 0.044,
    decay: 0.22,
    sustain: 0.85,
    release: 0.19,
    filterType: 'lowpass',
    filterAttackStartHz: 680,
    filterStartHz: 2650,
    filterEndHz: 1480,
    filterDecay: 0.28,
    filterQ: 2.0,
    keyTracking: 0.68,
    formants: [
      { freq: 480, Q: 2.0, gainDb: 5.2 },
      { freq: 1220, Q: 2.2, gainDb: 3.0 },
    ],
    vibratoDelay: 0.2,
    vibratoRate: 5.0,
    vibratoDepthCents: 15,
    pitchScoopCents: -26,
    pitchScoopTime: 0.055,
    noiseBurstGain: 0.065,
    noiseBurstDuration: 0.045,
    noiseBurstFreq: 1900,
    noiseBurstQ: 1.8,
    sustainNoiseGain: 0.024,
    sustainNoiseFreq: 1700,
    sustainNoiseQ: 1.6,
  },
  {
    id: 'eb_bari_sax',
    name: 'Eb Baritone Saxophone',
    family: 'woodwinds',
    shortDesc: 'Punchy deep growling Eb baritone woodwind',
    defaultOctave: 3,
    accent: '#10b981',
    transpositionKey: 'Eb',
    defaultTransposeSemitones: -9,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'sax_conical', detuneCents: -2, gain: 0.76 },
      { type: 'sawtooth', harmonicProfile: 'brass_low', octaveOffset: 0, gain: 0.28 },
    ],
    attack: 0.046,
    decay: 0.24,
    sustain: 0.84,
    release: 0.2,
    filterType: 'lowpass',
    filterAttackStartHz: 420,
    filterStartHz: 1850,
    filterEndHz: 940,
    filterDecay: 0.3,
    filterQ: 2.1,
    keyTracking: 0.62,
    formants: [
      { freq: 290, Q: 1.9, gainDb: 5.5 },
      { freq: 860, Q: 2.2, gainDb: 3.5 },
    ],
    vibratoDelay: 0.24,
    vibratoRate: 4.5,
    vibratoDepthCents: 12,
    pitchScoopCents: -22,
    pitchScoopTime: 0.05,
    noiseBurstGain: 0.065,
    noiseBurstDuration: 0.048,
    noiseBurstFreq: 1200,
    noiseBurstQ: 1.6,
    sustainNoiseGain: 0.024,
    sustainNoiseFreq: 1150,
    sustainNoiseQ: 1.5,
  },
  {
    id: 'oboe',
    name: 'Concert Oboe',
    family: 'woodwinds',
    shortDesc: 'Expressive orchestral double-reed',
    defaultOctave: 4,
    accent: '#10b981',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'double_reed', gain: 0.78 },
      { type: 'triangle', detuneCents: 1.5, gain: 0.22 },
    ],
    attack: 0.048,
    decay: 0.2,
    sustain: 0.83,
    release: 0.17,
    filterType: 'lowpass',
    filterAttackStartHz: 1150,
    filterStartHz: 3200,
    filterEndHz: 2250,
    filterDecay: 0.26,
    filterQ: 1.8,
    keyTracking: 0.7,
    formants: [
      { freq: 1150, Q: 2.6, gainDb: 6.5 },
      { freq: 2450, Q: 2.5, gainDb: 3.0 },
    ],
    vibratoDelay: 0.15,
    vibratoRate: 5.7,
    vibratoDepthCents: 14,
    noiseBurstGain: 0.04,
    noiseBurstDuration: 0.032,
    noiseBurstFreq: 2100,
    noiseBurstQ: 2.6,
    sustainNoiseGain: 0.012,
    sustainNoiseFreq: 2100,
    sustainNoiseQ: 2.0,
  },
  {
    id: 'english_horn',
    name: 'English Horn (F)',
    family: 'woodwinds',
    shortDesc: 'Plaintive alto double-reed cor anglais in F',
    defaultOctave: 4,
    accent: '#10b981',
    transpositionKey: 'F',
    defaultTransposeSemitones: -7,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'double_reed', gain: 0.75 },
      { type: 'sine', gain: 0.28 },
    ],
    attack: 0.055,
    decay: 0.22,
    sustain: 0.84,
    release: 0.2,
    filterType: 'lowpass',
    filterAttackStartHz: 850,
    filterStartHz: 2450,
    filterEndHz: 1650,
    filterDecay: 0.28,
    filterQ: 1.7,
    keyTracking: 0.66,
    formants: [
      { freq: 860, Q: 2.5, gainDb: 6.0 },
      { freq: 1850, Q: 2.3, gainDb: 2.5 },
    ],
    vibratoDelay: 0.17,
    vibratoRate: 5.3,
    vibratoDepthCents: 13,
    sustainNoiseGain: 0.012,
    sustainNoiseFreq: 1650,
    sustainNoiseQ: 1.9,
  },
  {
    id: 'bassoon',
    name: 'Concert Bassoon',
    family: 'woodwinds',
    shortDesc: 'Rich woody bass double-reed',
    defaultOctave: 3,
    accent: '#10b981',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'double_reed', gain: 0.72 },
      { type: 'sine', gain: 0.34 },
    ],
    attack: 0.052,
    decay: 0.22,
    sustain: 0.81,
    release: 0.19,
    filterType: 'lowpass',
    filterAttackStartHz: 480,
    filterStartHz: 1550,
    filterEndHz: 920,
    filterDecay: 0.28,
    filterQ: 2.1,
    keyTracking: 0.62,
    formants: [
      { freq: 440, Q: 2.5, gainDb: 5.5 },
      { freq: 1180, Q: 2.4, gainDb: 2.5 },
    ],
    vibratoDelay: 0.2,
    vibratoRate: 4.7,
    vibratoDepthCents: 9,
  },

  // =========================================================================
  // ORCHESTRAL STRINGS
  // =========================================================================
  {
    id: 'violin',
    name: 'Solo Violin',
    family: 'strings',
    shortDesc: 'Expressive bowed solo acoustic violin',
    defaultOctave: 4,
    accent: '#f59e0b',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'string_bowed', detuneCents: -4, gain: 0.56 },
      { type: 'sawtooth', harmonicProfile: 'string_bowed', detuneCents: 4, gain: 0.44 },
    ],
    attack: 0.085,
    decay: 0.26,
    sustain: 0.84,
    release: 0.26,
    filterType: 'lowpass',
    filterAttackStartHz: 1800,
    filterStartHz: 4800,
    filterEndHz: 2950,
    filterDecay: 0.35,
    filterQ: 1.2,
    keyTracking: 0.72,
    formants: [
      { freq: 285, Q: 2.2, gainDb: 4.0 },
      { freq: 530, Q: 2.4, gainDb: 4.5 },
      { freq: 2450, Q: 2.0, gainDb: 3.5 },
    ],
    vibratoDelay: 0.16,
    vibratoRate: 5.6,
    vibratoDepthCents: 14,
    pitchScoopCents: -10,
    pitchScoopTime: 0.055,
    noiseBurstGain: 0.045,
    noiseBurstDuration: 0.06,
    noiseBurstFreq: 3100,
    noiseBurstQ: 2.0,
    sustainNoiseGain: 0.015,
    sustainNoiseFreq: 3400,
    sustainNoiseQ: 1.5,
  },
  {
    id: 'viola',
    name: 'Orchestral Viola',
    family: 'strings',
    shortDesc: 'Warm dark alto wooden string',
    defaultOctave: 3,
    accent: '#f59e0b',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'string_warm', detuneCents: -4.5, gain: 0.58 },
      { type: 'sawtooth', harmonicProfile: 'string_bowed', detuneCents: 3.5, gain: 0.4 },
    ],
    attack: 0.095,
    decay: 0.3,
    sustain: 0.83,
    release: 0.28,
    filterType: 'lowpass',
    filterAttackStartHz: 1200,
    filterStartHz: 3400,
    filterEndHz: 1950,
    filterDecay: 0.4,
    filterQ: 1.3,
    keyTracking: 0.68,
    formants: [
      { freq: 230, Q: 2.2, gainDb: 4.5 },
      { freq: 440, Q: 2.3, gainDb: 4.2 },
      { freq: 1850, Q: 1.9, gainDb: 2.0 },
    ],
    vibratoDelay: 0.18,
    vibratoRate: 5.2,
    vibratoDepthCents: 12,
    noiseBurstGain: 0.04,
    noiseBurstDuration: 0.055,
    noiseBurstFreq: 2100,
    noiseBurstQ: 1.8,
    sustainNoiseGain: 0.013,
    sustainNoiseFreq: 2500,
    sustainNoiseQ: 1.5,
  },
  {
    id: 'cello',
    name: 'Solo Cello',
    family: 'strings',
    shortDesc: 'Deep singing resonant bowed cello',
    defaultOctave: 3,
    accent: '#f59e0b',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'string_warm', detuneCents: -4, gain: 0.6 },
      { type: 'sawtooth', harmonicProfile: 'string_bowed', detuneCents: 4, gain: 0.38 },
      { type: 'sine', octaveOffset: 0, gain: 0.24 },
    ],
    attack: 0.105,
    decay: 0.32,
    sustain: 0.86,
    release: 0.34,
    filterType: 'lowpass',
    filterAttackStartHz: 850,
    filterStartHz: 2700,
    filterEndHz: 1450,
    filterDecay: 0.45,
    filterQ: 1.4,
    keyTracking: 0.65,
    formants: [
      { freq: 175, Q: 2.2, gainDb: 5.0 },
      { freq: 410, Q: 2.2, gainDb: 4.2 },
      { freq: 1280, Q: 1.8, gainDb: 2.5 },
    ],
    vibratoDelay: 0.18,
    vibratoRate: 4.8,
    vibratoDepthCents: 12,
    noiseBurstGain: 0.04,
    noiseBurstDuration: 0.06,
    noiseBurstFreq: 1400,
    noiseBurstQ: 1.5,
    sustainNoiseGain: 0.012,
    sustainNoiseFreq: 1850,
    sustainNoiseQ: 1.4,
  },
  {
    id: 'contrabass',
    name: 'Double Bass (Arco)',
    family: 'strings',
    shortDesc: 'Foundational bowed orchestral contrabass',
    defaultOctave: 2,
    accent: '#f59e0b',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'string_warm', detuneCents: -3, gain: 0.6 },
      { type: 'sine', gain: 0.54 },
    ],
    attack: 0.115,
    decay: 0.3,
    sustain: 0.84,
    release: 0.36,
    filterType: 'lowpass',
    filterStartHz: 1280,
    filterEndHz: 640,
    filterDecay: 0.4,
    filterQ: 1.2,
    keyTracking: 0.55,
    formants: [
      { freq: 110, Q: 2.0, gainDb: 5.5 },
      { freq: 290, Q: 2.1, gainDb: 3.5 },
    ],
    vibratoDelay: 0.22,
    vibratoRate: 4.2,
    vibratoDepthCents: 8,
  },
  {
    id: 'upright_pizz',
    name: 'Upright Jazz Bass',
    family: 'strings',
    shortDesc: 'Woody acoustic finger-plucked walking bass',
    defaultOctave: 2,
    accent: '#f59e0b',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'triangle', harmonicProfile: 'bass_upright', gain: 0.72 },
      { type: 'sine', gain: 0.48 },
    ],
    attack: 0.006,
    decay: 0.72,
    sustain: 0.05,
    release: 0.25,
    maxHoldSeconds: 0.95,
    filterType: 'lowpass',
    filterStartHz: 1650,
    filterEndHz: 290,
    filterDecay: 0.24,
    filterQ: 1.8,
    keyTracking: 0.5,
    formants: [
      { freq: 115, Q: 1.9, gainDb: 5.0 },
      { freq: 340, Q: 2.0, gainDb: 2.5 },
    ],
    noiseBurstGain: 0.06,
    noiseBurstDuration: 0.015,
    noiseBurstFreq: 950,
    noiseBurstQ: 1.4,
  },
  {
    id: 'string_ensemble',
    name: 'Symphony String Section',
    family: 'strings',
    shortDesc: 'Wide lush orchestral violins, violas & cellos',
    defaultOctave: 4,
    accent: '#f59e0b',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'string_bowed', detuneCents: -11, gain: 0.34 },
      { type: 'sawtooth', harmonicProfile: 'string_warm', detuneCents: -3, gain: 0.36 },
      { type: 'sawtooth', harmonicProfile: 'string_bowed', detuneCents: 5, gain: 0.34 },
      { type: 'sawtooth', harmonicProfile: 'string_warm', detuneCents: 12, gain: 0.34 },
    ],
    attack: 0.19,
    decay: 0.36,
    sustain: 0.88,
    release: 0.58,
    filterType: 'lowpass',
    filterStartHz: 4100,
    filterEndHz: 2350,
    filterDecay: 0.6,
    filterQ: 0.9,
    keyTracking: 0.65,
    formants: [
      { freq: 320, Q: 1.6, gainDb: 3.5 },
      { freq: 1950, Q: 1.6, gainDb: 2.0 },
    ],
    vibratoDelay: 0.22,
    vibratoRate: 5.0,
    vibratoDepthCents: 10,
    stereoSpread: 0.55,
  },
  {
    id: 'pizzicato',
    name: 'Pizzicato Strings',
    family: 'strings',
    shortDesc: 'Crisp plucked orchestral string section',
    defaultOctave: 4,
    accent: '#f59e0b',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'triangle', harmonicProfile: 'string_warm', detuneCents: -4, gain: 0.65 },
      { type: 'triangle', harmonicProfile: 'harp_pluck', detuneCents: 4, gain: 0.42 },
    ],
    attack: 0.005,
    decay: 0.25,
    sustain: 0.02,
    release: 0.18,
    maxHoldSeconds: 0.34,
    filterType: 'lowpass',
    filterStartHz: 3300,
    filterEndHz: 540,
    filterDecay: 0.19,
    filterQ: 2.0,
    keyTracking: 0.65,
    formants: [{ freq: 450, Q: 2.0, gainDb: 3.5 }],
    noiseBurstGain: 0.075,
    noiseBurstDuration: 0.015,
    noiseBurstFreq: 1850,
    noiseBurstQ: 1.5,
  },
  {
    id: 'harp',
    name: 'Concert Harp',
    family: 'strings',
    shortDesc: 'Shimmering plucked orchestral pedal harp',
    defaultOctave: 4,
    accent: '#f59e0b',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'triangle', harmonicProfile: 'harp_pluck', gain: 0.78 },
      { type: 'sine', octaveOffset: 1, gain: 0.22 },
    ],
    attack: 0.005,
    decay: 1.25,
    sustain: 0.04,
    release: 0.48,
    maxHoldSeconds: 1.65,
    filterType: 'lowpass',
    filterStartHz: 4900,
    filterEndHz: 850,
    filterDecay: 0.65,
    filterQ: 0.8,
    keyTracking: 0.7,
    formants: [{ freq: 380, Q: 1.8, gainDb: 2.5 }],
  },

  // =========================================================================
  // KEYS & MALLETS
  // =========================================================================
  {
    id: 'grand_piano',
    name: 'Concert Grand Piano',
    family: 'keys',
    shortDesc: 'Warm resonant Steinway-style acoustic grand',
    defaultOctave: 4,
    accent: '#38bdf8',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'triangle', harmonicProfile: 'piano_grand', detuneCents: -1, gain: 0.64 },
      { type: 'triangle', harmonicProfile: 'piano_grand', detuneCents: 1.4, gain: 0.42 },
      { type: 'sine', freqRatio: 2.002, gain: 0.16 },
    ],
    attack: 0.004,
    decay: 1.45,
    sustain: 0.11,
    release: 0.36,
    maxHoldSeconds: 2.6,
    filterType: 'lowpass',
    filterStartHz: 5600,
    filterEndHz: 820,
    filterDecay: 0.72,
    filterQ: 0.8,
    keyTracking: 0.78,
    formants: [
      { freq: 240, Q: 1.5, gainDb: 2.5 },
      { freq: 950, Q: 1.4, gainDb: 1.8 },
    ],
    noiseBurstGain: 0.055,
    noiseBurstDuration: 0.012,
    noiseBurstFreq: 1350,
    noiseBurstQ: 1.1,
  },
  {
    id: 'electric_piano',
    name: 'Rhodes Mark I E-Piano',
    family: 'keys',
    shortDesc: 'Classic bell-tine electric piano with stereo vibrato',
    defaultOctave: 4,
    accent: '#38bdf8',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sine', harmonicProfile: 'piano_rhodes', gain: 0.78 },
      { type: 'sine', octaveOffset: 2, gain: 0.14 },
      { type: 'triangle', detuneCents: 3.5, gain: 0.2 },
    ],
    attack: 0.005,
    decay: 1.3,
    sustain: 0.18,
    release: 0.38,
    maxHoldSeconds: 2.3,
    filterType: 'lowpass',
    filterStartHz: 4300,
    filterEndHz: 1050,
    filterDecay: 0.52,
    filterQ: 0.9,
    keyTracking: 0.72,
    tremoloRate: 3.6,
    tremoloDepth: 0.18,
  },
  {
    id: 'harpsichord',
    name: 'Baroque Harpsichord',
    family: 'keys',
    shortDesc: 'Crisp quill-plucked baroque concert keyboard',
    defaultOctave: 4,
    accent: '#38bdf8',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'harpsichord', gain: 0.65 },
      { type: 'sawtooth', harmonicProfile: 'harpsichord', octaveOffset: 1, gain: 0.25 },
    ],
    attack: 0.003,
    decay: 0.78,
    sustain: 0.04,
    release: 0.14,
    maxHoldSeconds: 1.1,
    filterType: 'lowpass',
    filterStartHz: 7400,
    filterEndHz: 2400,
    filterDecay: 0.45,
    filterQ: 1.1,
    keyTracking: 0.75,
    noiseBurstGain: 0.05,
    noiseBurstDuration: 0.012,
    noiseBurstFreq: 3800,
    noiseBurstQ: 1.8,
  },
  {
    id: 'pipe_organ',
    name: 'Cathedral Pipe Organ',
    family: 'keys',
    shortDesc: 'Full principal, flute & mixture stops',
    defaultOctave: 4,
    accent: '#38bdf8',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sine', octaveOffset: -1, gain: 0.32 },
      { type: 'triangle', harmonicProfile: 'organ_pipe', gain: 0.58 },
      { type: 'sine', octaveOffset: 1, gain: 0.28 },
      { type: 'sine', octaveOffset: 2, gain: 0.14 },
    ],
    attack: 0.028,
    decay: 0.12,
    sustain: 0.94,
    release: 0.25,
    filterType: 'lowpass',
    filterStartHz: 5400,
    filterEndHz: 4600,
    filterDecay: 0.25,
    filterQ: 0.7,
    sustainNoiseGain: 0.012,
    sustainNoiseFreq: 2400,
    sustainNoiseQ: 1.2,
  },
  {
    id: 'marimba',
    name: 'Concert Marimba',
    family: 'keys',
    shortDesc: 'Warm rosewood acoustic mallet percussion',
    defaultOctave: 4,
    accent: '#38bdf8',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sine', harmonicProfile: 'mallet_wood', gain: 0.85 },
      { type: 'sine', freqRatio: 4, gain: 0.18 },
    ],
    attack: 0.003,
    decay: 0.44,
    sustain: 0.01,
    release: 0.19,
    maxHoldSeconds: 0.54,
    filterType: 'lowpass',
    filterStartHz: 3300,
    filterEndHz: 620,
    filterDecay: 0.16,
    filterQ: 1.2,
    keyTracking: 0.65,
    formants: [{ freq: 380, Q: 1.8, gainDb: 3.5 }],
    noiseBurstGain: 0.09,
    noiseBurstDuration: 0.01,
    noiseBurstFreq: 1550,
    noiseBurstQ: 2.0,
  },
  {
    id: 'xylophone',
    name: 'Orchestral Xylophone',
    family: 'keys',
    shortDesc: 'Crisp bright hardwood mallet bars',
    defaultOctave: 5,
    accent: '#38bdf8',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sine', harmonicProfile: 'mallet_wood', gain: 0.72 },
      { type: 'sine', freqRatio: 3, gain: 0.3 },
    ],
    attack: 0.002,
    decay: 0.22,
    sustain: 0.01,
    release: 0.12,
    maxHoldSeconds: 0.28,
    filterType: 'lowpass',
    filterStartHz: 6900,
    filterEndHz: 1800,
    filterDecay: 0.1,
    filterQ: 1.5,
    noiseBurstGain: 0.12,
    noiseBurstDuration: 0.008,
    noiseBurstFreq: 3500,
    noiseBurstQ: 2.2,
  },
  {
    id: 'vibraphone',
    name: 'Jazz Vibraphone',
    family: 'keys',
    shortDesc: 'Shimmering aluminum bell-bars with motor tremolo',
    defaultOctave: 4,
    accent: '#38bdf8',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sine', harmonicProfile: 'mallet_metal', gain: 0.82 },
      { type: 'sine', freqRatio: 4, gain: 0.2 },
    ],
    attack: 0.004,
    decay: 1.55,
    sustain: 0.08,
    release: 0.58,
    maxHoldSeconds: 2.2,
    filterType: 'lowpass',
    filterStartHz: 5400,
    filterEndHz: 2000,
    filterDecay: 0.5,
    filterQ: 0.8,
    tremoloRate: 5.5,
    tremoloDepth: 0.28,
    noiseBurstGain: 0.04,
    noiseBurstDuration: 0.009,
    noiseBurstFreq: 2600,
    noiseBurstQ: 2.0,
  },
  {
    id: 'glockenspiel',
    name: 'Glockenspiel / Bells',
    family: 'keys',
    shortDesc: 'Sparkling orchestral steel bell bars',
    defaultOctave: 5,
    accent: '#38bdf8',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sine', octaveOffset: 1, gain: 0.78 },
      { type: 'sine', freqRatio: 5.4, gain: 0.18 },
    ],
    attack: 0.002,
    decay: 1.3,
    sustain: 0.04,
    release: 0.45,
    maxHoldSeconds: 1.65,
    filterType: 'lowpass',
    filterStartHz: 9500,
    filterEndHz: 4200,
    filterDecay: 0.5,
    filterQ: 0.8,
    noiseBurstGain: 0.05,
    noiseBurstDuration: 0.006,
    noiseBurstFreq: 5400,
    noiseBurstQ: 2.2,
  },
  {
    id: 'timpani',
    name: 'Concert Timpani',
    family: 'keys',
    shortDesc: 'Resonant tuned orchestral kettledrum',
    defaultOctave: 2,
    accent: '#38bdf8',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sine', gain: 0.84 },
      { type: 'sine', freqRatio: 1.5, gain: 0.34 },
      { type: 'sine', freqRatio: 1.98, gain: 0.18 },
    ],
    attack: 0.004,
    decay: 0.9,
    sustain: 0.02,
    release: 0.32,
    maxHoldSeconds: 1.05,
    filterType: 'lowpass',
    filterStartHz: 1150,
    filterEndHz: 230,
    filterDecay: 0.38,
    filterQ: 1.8,
    pitchDropRatio: 1.18,
    pitchDropTime: 0.09,
    noiseBurstGain: 0.13,
    noiseBurstDuration: 0.022,
    noiseBurstFreq: 520,
    noiseBurstQ: 1.2,
  },

  // =========================================================================
  // BAND, GUITARS & CHOIR
  // =========================================================================
  {
    id: 'nylon_guitar',
    name: 'Classical Nylon Guitar',
    family: 'band',
    shortDesc: 'Warm rounded concert classical nylon strings',
    defaultOctave: 3,
    accent: '#fb7185',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'triangle', harmonicProfile: 'guitar_nylon', gain: 0.78 },
      { type: 'sine', gain: 0.25 },
    ],
    attack: 0.004,
    decay: 1.05,
    sustain: 0.04,
    release: 0.3,
    maxHoldSeconds: 1.45,
    filterType: 'lowpass',
    filterStartHz: 3400,
    filterEndHz: 560,
    filterDecay: 0.42,
    filterQ: 1.3,
    keyTracking: 0.7,
    formants: [
      { freq: 115, Q: 1.8, gainDb: 4.5 },
      { freq: 380, Q: 1.9, gainDb: 2.5 },
    ],
    noiseBurstGain: 0.045,
    noiseBurstDuration: 0.012,
    noiseBurstFreq: 1800,
    noiseBurstQ: 1.4,
  },
  {
    id: 'acoustic_guitar',
    name: 'Steel Acoustic Guitar',
    family: 'band',
    shortDesc: 'Crisp bright dreadnought acoustic guitar',
    defaultOctave: 3,
    accent: '#fb7185',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'guitar_steel', detuneCents: -1.8, gain: 0.68 },
      { type: 'triangle', detuneCents: 1.8, gain: 0.32 },
    ],
    attack: 0.004,
    decay: 1.0,
    sustain: 0.04,
    release: 0.28,
    maxHoldSeconds: 1.4,
    filterType: 'lowpass',
    filterStartHz: 4800,
    filterEndHz: 720,
    filterDecay: 0.42,
    filterQ: 1.4,
    keyTracking: 0.72,
    formants: [
      { freq: 120, Q: 1.8, gainDb: 4.0 },
      { freq: 2400, Q: 1.8, gainDb: 2.5 },
    ],
    noiseBurstGain: 0.065,
    noiseBurstDuration: 0.012,
    noiseBurstFreq: 2500,
    noiseBurstQ: 1.4,
  },
  {
    id: 'clean_guitar',
    name: 'Electric Guitar (Clean)',
    family: 'band',
    shortDesc: 'Crisp jazz & funk clean electric pickup',
    defaultOctave: 3,
    accent: '#fb7185',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'triangle', harmonicProfile: 'guitar_clean', gain: 0.76 },
      { type: 'sine', detuneCents: 3, gain: 0.26 },
    ],
    attack: 0.005,
    decay: 1.15,
    sustain: 0.12,
    release: 0.3,
    maxHoldSeconds: 1.75,
    filterType: 'lowpass',
    filterStartHz: 3900,
    filterEndHz: 1180,
    filterDecay: 0.45,
    filterQ: 1.6,
    keyTracking: 0.68,
    formants: [{ freq: 720, Q: 1.8, gainDb: 3.0 }],
  },
  {
    id: 'rock_guitar',
    name: 'Overdrive Lead Guitar',
    family: 'band',
    shortDesc: 'Sustaining rock band amp-driven guitar',
    defaultOctave: 3,
    accent: '#fb7185',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'guitar_drive', detuneCents: -4, gain: 0.62 },
      { type: 'sawtooth', harmonicProfile: 'guitar_drive', detuneCents: 4, gain: 0.38 },
    ],
    attack: 0.012,
    decay: 0.35,
    sustain: 0.74,
    release: 0.24,
    filterType: 'lowpass',
    filterStartHz: 3400,
    filterEndHz: 2150,
    filterDecay: 0.35,
    filterQ: 2.1,
    formants: [
      { freq: 880, Q: 2.0, gainDb: 4.5 },
      { freq: 2200, Q: 2.0, gainDb: 3.0 },
    ],
    driveAmount: 24,
    vibratoDelay: 0.24,
    vibratoRate: 5.5,
    vibratoDepthCents: 16,
  },
  {
    id: 'electric_bass',
    name: 'Fingerstyle Electric Bass',
    family: 'band',
    shortDesc: 'Punchy warm Jazz/Precision electric bass',
    defaultOctave: 2,
    accent: '#fb7185',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'bass_finger', gain: 0.68 },
      { type: 'sine', gain: 0.44 },
    ],
    attack: 0.006,
    decay: 0.68,
    sustain: 0.28,
    release: 0.2,
    maxHoldSeconds: 1.15,
    filterType: 'lowpass',
    filterStartHz: 1900,
    filterEndHz: 370,
    filterDecay: 0.24,
    filterQ: 2.3,
    keyTracking: 0.55,
    formants: [{ freq: 140, Q: 1.6, gainDb: 4.0 }],
  },
  {
    id: 'choir_aah',
    name: 'Concert Choir (Aah)',
    family: 'band',
    shortDesc: 'Warm resonant mixed vocal ensemble',
    defaultOctave: 4,
    accent: '#fb7185',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sawtooth', harmonicProfile: 'choir_aah', detuneCents: -9, gain: 0.36 },
      { type: 'sawtooth', harmonicProfile: 'choir_aah', detuneCents: 0, gain: 0.42 },
      { type: 'sawtooth', harmonicProfile: 'choir_aah', detuneCents: 9, gain: 0.36 },
    ],
    attack: 0.16,
    decay: 0.32,
    sustain: 0.88,
    release: 0.48,
    filterType: 'lowpass',
    filterStartHz: 3200,
    filterEndHz: 2200,
    filterDecay: 0.4,
    filterQ: 1.0,
    formants: [
      { freq: 720, Q: 3.2, gainDb: 6.5 },
      { freq: 1180, Q: 3.4, gainDb: 5.0 },
      { freq: 2650, Q: 2.8, gainDb: 2.5 },
    ],
    vibratoDelay: 0.22,
    vibratoRate: 5.1,
    vibratoDepthCents: 11,
    stereoSpread: 0.5,
  },

  // =========================================================================
  // SYNTH LAB
  // =========================================================================
  {
    id: 'warm_pad',
    name: 'Poly Analog Pad',
    family: 'synth',
    shortDesc: 'Lush detuned stereo analog pad',
    defaultOctave: 4,
    accent: '#ec4899',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sawtooth', detuneCents: -10, gain: 0.38 },
      { type: 'sawtooth', detuneCents: 10, gain: 0.38 },
      { type: 'triangle', octaveOffset: -1, gain: 0.3 },
    ],
    attack: 0.16,
    decay: 0.35,
    sustain: 0.85,
    release: 0.55,
    filterType: 'lowpass',
    filterStartHz: 3200,
    filterEndHz: 1500,
    filterDecay: 0.6,
    filterQ: 1.5,
    stereoSpread: 0.4,
  },
  {
    id: 'synth_lead',
    name: 'Bright Saw Lead',
    family: 'synth',
    shortDesc: 'Classic modular analog lead',
    defaultOctave: 4,
    accent: '#ec4899',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [
      { type: 'sawtooth', detuneCents: -6, gain: 0.52 },
      { type: 'sawtooth', detuneCents: 6, gain: 0.52 },
    ],
    attack: 0.01,
    decay: 0.2,
    sustain: 0.82,
    release: 0.2,
    filterType: 'lowpass',
    filterStartHz: 6200,
    filterEndHz: 3400,
    filterDecay: 0.25,
    filterQ: 2.0,
    vibratoDelay: 0.2,
    vibratoRate: 5.8,
    vibratoDepthCents: 12,
  },
  {
    id: 'synth_square',
    name: 'Retro Square',
    family: 'synth',
    shortDesc: 'Crisp chiptune & synthwave pulse',
    defaultOctave: 4,
    accent: '#ec4899',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [{ type: 'square', gain: 0.62 }],
    attack: 0.008,
    decay: 0.2,
    sustain: 0.78,
    release: 0.16,
    filterType: 'lowpass',
    filterStartHz: 5200,
    filterEndHz: 2900,
    filterDecay: 0.25,
    filterQ: 1.2,
  },
  {
    id: 'synth_sine',
    name: 'Pure Sine',
    family: 'synth',
    shortDesc: 'Ultra-clean pure sine sub/bell',
    defaultOctave: 4,
    accent: '#ec4899',
    transpositionKey: 'C',
    defaultTransposeSemitones: 0,
    oscs: [{ type: 'sine', gain: 0.85 }],
    attack: 0.01,
    decay: 0.2,
    sustain: 0.85,
    release: 0.22,
    filterType: 'lowpass',
    filterStartHz: 8000,
    filterEndHz: 8000,
    filterQ: 0.7,
  },
];

export type TranspositionOverrideMode = 'auto' | 'C' | 'Bb' | 'Eb_high' | 'Eb_alto';

export function resolveTransposeSemitones(
  preset: InstrumentPreset,
  mode: TranspositionOverrideMode
): number {
  switch (mode) {
    case 'C':
      return 0;
    case 'Bb':
      return -2;
    case 'Eb_high':
      return 3;
    case 'Eb_alto':
      return -9;
    case 'auto':
    default:
      return preset.defaultTransposeSemitones;
  }
}

export function transposeFrequency(freq: number, semitones: number): number {
  if (!semitones) return freq;
  return freq * Math.pow(2, semitones / 12);
}

interface ActiveVoice {
  stop: (immediate?: boolean) => void;
  setSustainedRelease: () => void;
}

class SynthEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private waveCache = new Map<HarmonicProfileId, PeriodicWave>();
  private activeVoices = new Map<string, ActiveVoice>();
  private heldWhileSustain = new Set<string>();
  private volume = 0.75;
  private reverbMix = 0.28;
  private sustainPedal = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.setValueAtTime(-14, this.ctx.currentTime);
      this.compressor.knee.setValueAtTime(18, this.ctx.currentTime);
      this.compressor.ratio.setValueAtTime(3.8, this.ctx.currentTime);
      this.compressor.attack.setValueAtTime(0.004, this.ctx.currentTime);
      this.compressor.release.setValueAtTime(0.16, this.ctx.currentTime);

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(this.volume, this.ctx.currentTime);

      this.dryGain = this.ctx.createGain();
      this.wetGain = this.ctx.createGain();
      this.applyReverbMix();

      this.convolver = this.ctx.createConvolver();
      this.convolver.buffer = this.createConcertHallImpulse(this.ctx, 2.0, 2.8);

      this.dryGain.connect(this.compressor);
      this.convolver.connect(this.wetGain);
      this.wetGain.connect(this.compressor);
      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this.createWhiteNoiseBuffer(this.ctx);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private getHarmonicWave(ctx: AudioContext, id: HarmonicProfileId): PeriodicWave {
    const cached = this.waveCache.get(id);
    if (cached) return cached;

    const partials = HARMONIC_SERIES[id];
    const real = new Float32Array(partials.length + 1);
    const imag = new Float32Array(partials.length + 1);
    // Cosine/sine harmonic synthesis normalized safely by PeriodicWave
    for (let i = 0; i < partials.length; i++) {
      imag[i + 1] = partials[i];
    }
    const wave = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
    this.waveCache.set(id, wave);
    return wave;
  }

  private createConcertHallImpulse(
    ctx: AudioContext,
    seconds: number,
    decay: number
  ): AudioBuffer {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * seconds);
    const impulse = ctx.createBuffer(2, length, rate);

    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      const damp = 0.22; // warms reverb tail like wooden walls & hall air absorption
      for (let i = 0; i < length; i++) {
        const progress = i / length;
        const earlyBoost = i < rate * 0.045 ? (i % 180 === 0 ? 1.55 : 0.75) : 1.0;
        const env = Math.pow(1 - progress, decay) * earlyBoost;
        const sample = (Math.random() * 2 - 1) * env;
        lp = lp + damp * (sample - lp);
        data[i] = lp;
      }
    }
    return impulse;
  }

  private createWhiteNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 1.5;
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  private makeDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
    const k = amount;
    const nSamples = 44100;
    const buffer = new ArrayBuffer(nSamples * 4);
    const curve = new Float32Array(buffer);
    const deg = Math.PI / 180;
    for (let i = 0; i < nSamples; i++) {
      const x = (i * 2) / nSamples - 1;
      curve[i] = ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
    }
    return curve;
  }

  private applyReverbMix() {
    if (!this.ctx || !this.dryGain || !this.wetGain) return;
    const now = this.ctx.currentTime;
    this.dryGain.gain.setTargetAtTime(1 - this.reverbMix * 0.3, now, 0.02);
    this.wetGain.gain.setTargetAtTime(this.reverbMix * 0.72, now, 0.02);
  }

  public setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  public setReverbMix(mix: number) {
    this.reverbMix = Math.max(0, Math.min(1, mix));
    this.applyReverbMix();
  }

  public setSustainPedal(down: boolean) {
    this.sustainPedal = down;
    if (!down) {
      for (const noteId of Array.from(this.heldWhileSustain)) {
        this.heldWhileSustain.delete(noteId);
        const voice = this.activeVoices.get(noteId);
        if (voice) {
          voice.stop(false);
          this.activeVoices.delete(noteId);
        }
      }
    }
  }

  public stopAll() {
    this.heldWhileSustain.clear();
    for (const voice of this.activeVoices.values()) {
      voice.stop(true);
    }
    this.activeVoices.clear();
  }

  public noteOn(noteId: string, freq: number, preset: InstrumentPreset, velocity = 0.85) {
    const ctx = this.ensureContext();
    if (!ctx || !this.dryGain || !this.convolver) return;

    const prev = this.activeVoices.get(noteId);
    if (prev) {
      prev.stop(true);
      this.activeVoices.delete(noteId);
    }
    this.heldWhileSustain.delete(noteId);

    const now = ctx.currentTime;
    const peakGain = Math.max(0.05, Math.min(0.45, 0.33 * velocity));
    const sustainGain = Math.max(0.0001, peakGain * preset.sustain);
    const attackDur = Math.max(0.002, preset.attack);
    const decayDur = Math.max(0.02, preset.decay);

    const ampEnv = ctx.createGain();
    ampEnv.gain.setValueAtTime(0.0001, now);
    ampEnv.gain.linearRampToValueAtTime(peakGain, now + attackDur);
    ampEnv.gain.exponentialRampToValueAtTime(sustainGain, now + attackDur + decayDur);

    // Key tracking scales filter cutoffs smoothly across registers
    const kt = preset.keyTracking ?? 0.55;
    const ratioFromC4 = Math.pow(Math.max(40, freq) / 261.63, kt * 0.65);
    const trackScale = Math.max(0.55, Math.min(2.35, ratioFromC4));

    const filter = ctx.createBiquadFilter();
    filter.type = preset.filterType || 'lowpass';
    filter.Q.setValueAtTime(preset.filterQ ?? 1.0, now);

    const peakHz = Math.min(18000, Math.max(120, preset.filterStartHz * trackScale));
    const endHz = Math.min(18000, Math.max(85, preset.filterEndHz * trackScale));

    if (preset.filterAttackStartHz) {
      const startAttHz = Math.min(peakHz, Math.max(80, preset.filterAttackStartHz * trackScale));
      filter.frequency.setValueAtTime(startAttHz, now);
      filter.frequency.exponentialRampToValueAtTime(peakHz, now + attackDur * 1.35);
      filter.frequency.exponentialRampToValueAtTime(
        endHz,
        now + attackDur * 1.35 + Math.max(0.04, preset.filterDecay ?? 0.35)
      );
    } else {
      filter.frequency.setValueAtTime(peakHz, now);
      filter.frequency.exponentialRampToValueAtTime(
        endHz,
        now + Math.max(0.02, preset.filterDecay ?? 0.35)
      );
    }

    let postFilterNode: AudioNode = filter;

    // Acoustic body formant resonators (wooden soundbox, brass bell, or reed bore)
    if (preset.formants && preset.formants.length > 0) {
      for (const fmt of preset.formants) {
        const peaking = ctx.createBiquadFilter();
        peaking.type = 'peaking';
        peaking.frequency.setValueAtTime(Math.min(16000, Math.max(50, fmt.freq)), now);
        peaking.Q.setValueAtTime(fmt.Q, now);
        peaking.gain.setValueAtTime(fmt.gainDb, now);
        postFilterNode.connect(peaking);
        postFilterNode = peaking;
      }
    }

    if (preset.driveAmount && preset.driveAmount > 0) {
      const shaper = ctx.createWaveShaper();
      shaper.curve = this.makeDistortionCurve(preset.driveAmount);
      shaper.oversample = '2x';
      postFilterNode.connect(shaper);
      postFilterNode = shaper;
    }

    let tremoloLfo: OscillatorNode | null = null;
    if (preset.tremoloRate && preset.tremoloDepth) {
      const tremoloNode = ctx.createGain();
      tremoloNode.gain.setValueAtTime(1 - preset.tremoloDepth * 0.5, now);
      const tGain = ctx.createGain();
      tGain.gain.setValueAtTime(preset.tremoloDepth * 0.5, now);
      tremoloLfo = ctx.createOscillator();
      tremoloLfo.frequency.setValueAtTime(preset.tremoloRate, now);
      tremoloLfo.connect(tGain);
      tGain.connect(tremoloNode.gain);
      tremoloLfo.start(now);

      postFilterNode.connect(tremoloNode);
      tremoloNode.connect(ampEnv);
    } else {
      postFilterNode.connect(ampEnv);
    }

    // Optional stereo width spread
    if (preset.stereoSpread && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      const spreadOffset = (((freq * 13) % 1) * 2 - 1) * preset.stereoSpread;
      panner.pan.setValueAtTime(spreadOffset, now);
      ampEnv.connect(panner);
      panner.connect(this.dryGain);
      panner.connect(this.convolver);
    } else {
      ampEnv.connect(this.dryGain);
      ampEnv.connect(this.convolver);
    }

    // Expressive Vibrato LFO
    let vibOsc: OscillatorNode | null = null;
    let vibDepth: GainNode | null = null;
    if (preset.vibratoRate && preset.vibratoDepthCents) {
      vibOsc = ctx.createOscillator();
      vibDepth = ctx.createGain();
      const delay = preset.vibratoDelay ?? 0.16;
      vibOsc.frequency.setValueAtTime(preset.vibratoRate, now);
      vibDepth.gain.setValueAtTime(0, now);
      vibDepth.gain.setValueAtTime(0, now + delay);
      vibDepth.gain.linearRampToValueAtTime(preset.vibratoDepthCents, now + delay + 0.25);
      vibOsc.connect(vibDepth);
      vibOsc.start(now);
    }

    const oscNodes: OscillatorNode[] = [];
    for (const layer of preset.oscs) {
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      const layerFreq =
        freq * Math.pow(2, layer.octaveOffset ?? 0) * (layer.freqRatio ?? 1);

      if (layer.harmonicProfile) {
        osc.setPeriodicWave(this.getHarmonicWave(ctx, layer.harmonicProfile));
      } else {
        osc.type = layer.type;
      }

      if (preset.pitchDropRatio && preset.pitchDropTime) {
        osc.frequency.setValueAtTime(layerFreq * preset.pitchDropRatio, now);
        osc.frequency.exponentialRampToValueAtTime(layerFreq, now + preset.pitchDropTime);
      } else {
        osc.frequency.setValueAtTime(layerFreq, now);
      }

      const baseDetune = layer.detuneCents ?? 0;
      if (preset.pitchScoopCents && preset.pitchScoopTime) {
        osc.detune.setValueAtTime(baseDetune + preset.pitchScoopCents, now);
        osc.detune.linearRampToValueAtTime(baseDetune, now + preset.pitchScoopTime);
      } else if (baseDetune !== 0) {
        osc.detune.setValueAtTime(baseDetune, now);
      }

      if (vibDepth) {
        vibDepth.connect(osc.detune);
      }

      oscGain.gain.setValueAtTime(layer.gain, now);
      osc.connect(oscGain);
      oscGain.connect(filter);
      osc.start(now);
      oscNodes.push(osc);
    }

    // Attack breath / bow rosin / mallet impact burst
    if (preset.noiseBurstGain && preset.noiseBurstDuration && this.noiseBuffer) {
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = this.noiseBuffer;
      const noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = 'bandpass';
      noiseFilter.frequency.setValueAtTime(preset.noiseBurstFreq ?? 2400, now);
      noiseFilter.Q.setValueAtTime(preset.noiseBurstQ ?? 2.0, now);
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(preset.noiseBurstGain * velocity, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + preset.noiseBurstDuration);
      noiseSrc.connect(noiseFilter);
      noiseFilter.connect(noiseGain);
      noiseGain.connect(ampEnv);
      noiseSrc.start(now);
      noiseSrc.stop(now + preset.noiseBurstDuration + 0.02);
    }

    // Subtle continuous air stream (winds) or bow hair friction (strings) while held
    let sustainNoiseSrc: AudioBufferSourceNode | null = null;
    if (preset.sustainNoiseGain && this.noiseBuffer) {
      sustainNoiseSrc = ctx.createBufferSource();
      sustainNoiseSrc.buffer = this.noiseBuffer;
      sustainNoiseSrc.loop = true;
      const snFilter = ctx.createBiquadFilter();
      snFilter.type = 'bandpass';
      snFilter.frequency.setValueAtTime(preset.sustainNoiseFreq ?? 2400, now);
      snFilter.Q.setValueAtTime(preset.sustainNoiseQ ?? 1.8, now);
      const snGain = ctx.createGain();
      snGain.gain.setValueAtTime(preset.sustainNoiseGain, now);
      sustainNoiseSrc.connect(snFilter);
      snFilter.connect(snGain);
      snGain.connect(ampEnv);
      sustainNoiseSrc.start(now);
    }

    let stopped = false;
    let naturalDecayTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanupOscs = (stopAt: number) => {
      for (const osc of oscNodes) {
        try {
          osc.stop(stopAt);
        } catch {
          // ignore
        }
      }
      if (vibOsc) {
        try {
          vibOsc.stop(stopAt);
        } catch {
          // ignore
        }
      }
      if (tremoloLfo) {
        try {
          tremoloLfo.stop(stopAt);
        } catch {
          // ignore
        }
      }
      if (sustainNoiseSrc) {
        try {
          sustainNoiseSrc.stop(stopAt);
        } catch {
          // ignore
        }
      }
    };

    const stop = (immediate = false) => {
      if (stopped) return;
      stopped = true;
      if (naturalDecayTimer) {
        clearTimeout(naturalDecayTimer);
        naturalDecayTimer = null;
      }
      const t = ctx.currentTime;
      const rel = immediate ? 0.035 : Math.max(0.05, preset.release);
      ampEnv.gain.cancelScheduledValues(t);
      ampEnv.gain.setValueAtTime(Math.max(0.0001, ampEnv.gain.value), t);
      ampEnv.gain.exponentialRampToValueAtTime(0.0001, t + rel);
      cleanupOscs(t + rel + 0.03);
    };

    if (preset.maxHoldSeconds) {
      naturalDecayTimer = setTimeout(() => {
        stop(false);
        this.activeVoices.delete(noteId);
      }, preset.maxHoldSeconds * 1000);
    }

    this.activeVoices.set(noteId, {
      stop,
      setSustainedRelease: () => {
        if (!stopped && !preset.maxHoldSeconds) {
          this.heldWhileSustain.add(noteId);
        }
      },
    });
  }

  public noteOff(noteId: string) {
    const voice = this.activeVoices.get(noteId);
    if (!voice) return;
    if (this.sustainPedal) {
      this.heldWhileSustain.add(noteId);
      return;
    }
    voice.stop(false);
    this.activeVoices.delete(noteId);
  }

  public triggerOneShot(
    noteId: string,
    freq: number,
    preset: InstrumentPreset,
    durationMs = 420
  ) {
    this.noteOn(noteId, freq, preset, 0.85);
    setTimeout(() => {
      const voice = this.activeVoices.get(noteId);
      if (voice) {
        voice.stop(false);
        this.activeVoices.delete(noteId);
      }
    }, durationMs);
  }

  public playDrum(drum: 'kick' | 'snare' | 'hihat' | 'crash' | 'cymbal_bell') {
    const ctx = this.ensureContext();
    if (!ctx || !this.dryGain || !this.convolver || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    if (drum === 'kick') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
      gain.gain.setValueAtTime(0.65, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
      osc.connect(gain);
      gain.connect(this.dryGain);
      osc.start(now);
      osc.stop(now + 0.34);
      return;
    }

    if (drum === 'snare') {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(950, now);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.45, now);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);
      noise.connect(hp);
      hp.connect(nGain);
      nGain.connect(this.dryGain);
      nGain.connect(this.convolver);
      noise.start(now);
      noise.stop(now + 0.2);

      const body = ctx.createOscillator();
      const bGain = ctx.createGain();
      body.type = 'triangle';
      body.frequency.setValueAtTime(210, now);
      body.frequency.exponentialRampToValueAtTime(115, now + 0.08);
      bGain.gain.setValueAtTime(0.35, now);
      bGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
      body.connect(bGain);
      bGain.connect(this.dryGain);
      body.start(now);
      body.stop(now + 0.14);
      return;
    }

    if (drum === 'hihat') {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(6500, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.28, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
      noise.connect(hp);
      hp.connect(gain);
      gain.connect(this.dryGain);
      noise.start(now);
      noise.stop(now + 0.085);
      return;
    }

    if (drum === 'crash') {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'highpass';
      bp.frequency.setValueAtTime(3400, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.34, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);
      noise.connect(bp);
      bp.connect(gain);
      gain.connect(this.dryGain);
      gain.connect(this.convolver);
      noise.start(now);
      noise.stop(now + 1.0);
      return;
    }

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    osc1.type = 'sine';
    osc2.type = 'sine';
    osc1.frequency.setValueAtTime(2150, now);
    osc2.frequency.setValueAtTime(4320, now);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);
    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(this.dryGain);
    gain.connect(this.convolver);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.68);
    osc2.stop(now + 0.68);
  }
}

export const synthEngine = new SynthEngine();
