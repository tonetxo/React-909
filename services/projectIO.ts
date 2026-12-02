// services/projectIO.ts
// Pure helpers to build, migrate and validate project data (localStorage + JSON import/export).
import { Instrument, InstrumentParams, Pattern, ProjectData, TimeSignature, BasslineStep, BasslineParams, Velocity } from '../types';
import { getInitialInstruments, getInitialBasslinePattern, INITIAL_TEMPO, INITIAL_SWING, BASSLINE_PARAM_DEFINITIONS, WAVEFORMS } from '../constants';

export const NUM_PATTERNS = 4;
export const SONG_STEPS = 16;
export const TEMPO_MIN = 40;
export const TEMPO_MAX = 240;
export const SWING_MIN = 0;
export const SWING_MAX = 100;

const DEFAULT_TIME_SIGNATURE: TimeSignature = [4, 4];

export const stepsFromTimeSig = (ts: TimeSignature): number =>
  ts[1] === 8 ? ts[0] * 2 : ts[0] * 4;

const isObject = (value: unknown): value is Record<string, any> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const clampNumber = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

const toVelocity = (value: unknown): Velocity =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 5
    ? Math.round(value * 100) / 100
    : 0;

export const sanitizeTimeSignature = (value: unknown): TimeSignature => {
  if (Array.isArray(value) && value.length === 2) {
    const [beats, beatType] = value;
    if (Number.isInteger(beats) && beats >= 1 && beats <= 16 && (beatType === 4 || beatType === 8)) {
      return [beats, beatType];
    }
  }
  return [...DEFAULT_TIME_SIGNATURE];
};

/** Truncates or pads a sequence to `length`, filling new slots with `makeEmpty()`. */
export const resizeSequence = <T>(sequence: T[], length: number, makeEmpty: () => T): T[] => {
  if (sequence.length === length) return sequence;
  if (sequence.length > length) return sequence.slice(0, length);
  return [...sequence, ...Array.from({ length: length - sequence.length }, makeEmpty)];
};

export const emptyBasslineStep = (): BasslineStep => ({ note: null, velocity: 0, slide: false, tie: false });

const sanitizeBasslineStep = (step: unknown): BasslineStep => {
  if (!isObject(step)) return emptyBasslineStep();
  const note = typeof step.note === 'number' && Number.isInteger(step.note) && step.note >= 0 && step.note <= 127 ? step.note : null;
  // Older projects stored `accent: boolean` instead of a velocity
  const velocity = step.velocity !== undefined ? toVelocity(step.velocity) : (step.accent ? 3 : 0) as Velocity;
  return { note, velocity, slide: step.slide === true, tie: step.tie === true };
};

const sanitizeInstrumentParams = (loadedParams: unknown, instrument: Instrument): InstrumentParams => {
  if (!isObject(loadedParams)) return { ...instrument.params };
  const sanitized: InstrumentParams = {};
  for (const key of Object.keys(instrument.paramDefinitions) as Array<keyof InstrumentParams>) {
    const def = instrument.paramDefinitions[key];
    const fallback = instrument.params[key];
    if (def && fallback !== undefined) {
      sanitized[key] = clampNumber(loadedParams[key], def.min, def.max, fallback);
    }
  }
  return sanitized;
};

const sanitizeBasslineParams = (loadedParams: unknown, defaults: BasslineParams): BasslineParams => {
  if (!isObject(loadedParams)) return { ...defaults };
  const numericKeys = Object.keys(BASSLINE_PARAM_DEFINITIONS) as Array<keyof typeof BASSLINE_PARAM_DEFINITIONS>;
  const sanitized: BasslineParams = {
    ...defaults,
    enabled: typeof loadedParams.enabled === 'boolean' ? loadedParams.enabled : defaults.enabled,
    waveform: WAVEFORMS.includes(loadedParams.waveform as BasslineParams['waveform'])
      ? (loadedParams.waveform as BasslineParams['waveform'])
      : defaults.waveform,
  };
  for (const key of numericKeys) {
    const def = BASSLINE_PARAM_DEFINITIONS[key];
    sanitized[key] = clampNumber(loadedParams[key], def.min, def.max, defaults[key]);
  }
  return sanitized;
};

export const mergeInstrumentData = (loadedInstruments: unknown, steps: number): Instrument[] => {
  const newInstruments = getInitialInstruments(steps);
  if (!Array.isArray(loadedInstruments)) return newInstruments;

  const loadedById = new Map<string, Record<string, any>>();
  loadedInstruments.forEach(inst => {
    if (isObject(inst) && typeof inst.id === 'string') loadedById.set(inst.id, inst);
  });

  return newInstruments.map(instrument => {
    const loaded = loadedById.get(instrument.id);
    if (!loaded) return instrument;
    return {
      ...instrument,
      volume: clampNumber(loaded.volume, 0, 1, instrument.volume),
      isMuted: typeof loaded.isMuted === 'boolean' ? loaded.isMuted : instrument.isMuted,
      isSolo: typeof loaded.isSolo === 'boolean' ? loaded.isSolo : instrument.isSolo,
      params: sanitizeInstrumentParams(loaded.params, instrument),
      sequence: Array.isArray(loaded.sequence)
        ? resizeSequence(loaded.sequence.map(toVelocity), steps, () => 0 as Velocity)
        : instrument.sequence,
    };
  });
};

export const createDefaultPattern = (timeSignature: TimeSignature = DEFAULT_TIME_SIGNATURE): Pattern => {
  const steps = stepsFromTimeSig(timeSignature);
  return {
    tempo: INITIAL_TEMPO,
    swing: INITIAL_SWING,
    timeSignature: [...timeSignature] as TimeSignature,
    instruments: getInitialInstruments(steps),
    bassline: getInitialBasslinePattern(steps),
  };
};

/** Builds a complete, valid pattern from possibly partial/legacy data. */
export const mergePatternData = (loadedPattern: unknown): Pattern => {
  if (!isObject(loadedPattern)) return createDefaultPattern();

  const timeSignature = sanitizeTimeSignature(loadedPattern.timeSignature);
  const steps = stepsFromTimeSig(timeSignature);
  const defaultBassline = getInitialBasslinePattern(steps);
  const loadedBassline = isObject(loadedPattern.bassline) ? loadedPattern.bassline : null;

  return {
    tempo: clampNumber(loadedPattern.tempo, TEMPO_MIN, TEMPO_MAX, INITIAL_TEMPO),
    swing: clampNumber(loadedPattern.swing, SWING_MIN, SWING_MAX, INITIAL_SWING),
    timeSignature,
    instruments: mergeInstrumentData(loadedPattern.instruments, steps),
    bassline: loadedBassline
      ? {
        sequence: Array.isArray(loadedBassline.sequence)
          ? resizeSequence(loadedBassline.sequence.map(sanitizeBasslineStep), steps, emptyBasslineStep)
          : defaultBassline.sequence,
        params: sanitizeBasslineParams(loadedBassline.params, defaultBassline.params),
      }
      : defaultBassline,
  };
};

const sanitizeSongSequence = (value: unknown): (number | null)[] => {
  const sequence = Array.isArray(value) ? value : [];
  return Array.from({ length: SONG_STEPS }, (_, i) => {
    const entry = sequence[i];
    return Number.isInteger(entry) && entry >= 0 && entry < NUM_PATTERNS ? entry : null;
  });
};

export const createDefaultProject = (): ProjectData => ({
  patterns: Array.from({ length: NUM_PATTERNS }, () => createDefaultPattern()),
  song: { sequence: Array(SONG_STEPS).fill(null), isLooping: false },
});

/**
 * Validates and migrates untrusted project data (localStorage or an imported file).
 * Accepts the legacy format (a bare array of patterns). Throws if the data is unusable.
 */
export const parseProjectData = (data: unknown): ProjectData => {
  const raw = Array.isArray(data) ? { patterns: data, song: null } : data;
  if (!isObject(raw) || !Array.isArray(raw.patterns)) {
    throw new Error('Ficheiro de proxecto non válido: faltan os patróns');
  }

  const song = isObject(raw.song) ? raw.song : {};
  return {
    patterns: Array.from({ length: NUM_PATTERNS }, (_, i) => mergePatternData(raw.patterns[i])),
    song: {
      sequence: sanitizeSongSequence(song.sequence),
      isLooping: song.isLooping === true,
    },
  };
};

export const serializeProject = (project: ProjectData, pretty = false): string =>
  JSON.stringify(project, null, pretty ? 2 : undefined);
