import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SequencerEngine } from './SequencerEngine';
import type { AudioEngine } from '../services/audioService';
import { createDefaultPattern } from '../services/projectIO';

interface MockAudioEngine {
  engine: AudioEngine;
  emitStep: (step: number) => void;
  emitStop: () => void;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  queuePattern: ReturnType<typeof vi.fn>;
  setStopAtEndOfPattern: ReturnType<typeof vi.fn>;
  setPattern: ReturnType<typeof vi.fn>;
  updateTempo: ReturnType<typeof vi.fn>;
  updateSwing: ReturnType<typeof vi.fn>;
  setMidiOutput: ReturnType<typeof vi.fn>;
}

const createMockAudioEngine = (): MockAudioEngine => {
  let stepCb: ((step: number) => void) | null = null;
  let stopCb: (() => void) | null = null;

  const start = vi.fn(async () => {});
  const stop = vi.fn(() => {
    stopCb?.();
  });
  const queuePattern = vi.fn();
  const setStopAtEndOfPattern = vi.fn();
  const setPattern = vi.fn();
  const updateTempo = vi.fn();
  const updateSwing = vi.fn();
  const setMidiOutput = vi.fn();

  const engine = {
    setStepCallback: (cb: (step: number) => void) => {
      stepCb = cb;
    },
    setOnStopCallback: (cb: () => void) => {
      stopCb = cb;
    },
    start,
    stop,
    queuePattern,
    setStopAtEndOfPattern,
    setPattern,
    updateTempo,
    updateSwing,
    setMidiOutput,
  } as unknown as AudioEngine;

  return {
    engine,
    emitStep: (step: number) => stepCb?.(step),
    emitStop: () => stopCb?.(),
    start,
    stop,
    queuePattern,
    setStopAtEndOfPattern,
    setPattern,
    updateTempo,
    updateSwing,
    setMidiOutput,
  };
};

const createMockCallbacks = () => ({
  onStepChange: vi.fn<(step: number | null) => void>(),
  onSongStepChange: vi.fn<(step: number | null) => void>(),
  onPatternChange: vi.fn<(patternIndex: number) => void>(),
  onPlaybackEnd: vi.fn<() => void>(),
  onTimeSignatureChange: vi.fn<(timeSignature: [number, number]) => void>(),
});

describe('SequencerEngine', () => {
  let mockAudio: MockAudioEngine;
  let sequencer: SequencerEngine;
  let callbacks: ReturnType<typeof createMockCallbacks>;

  beforeEach(() => {
    mockAudio = createMockAudioEngine();
    sequencer = new SequencerEngine(mockAudio.engine);
    callbacks = createMockCallbacks();
    sequencer.setCallbacks(callbacks);
  });

  it('starts and stops pattern mode playback and forwards step callbacks', async () => {
    const p0 = createDefaultPattern([4, 4]);
    sequencer.setPatterns([p0, null, null, null]);

    await sequencer.start(125, 20);
    expect(sequencer.isPlayingState()).toBe(true);
    expect(mockAudio.start).toHaveBeenCalledWith(125, 20, p0.instruments, p0.bassline, 16);
    expect(callbacks.onPatternChange).toHaveBeenCalledWith(0);

    mockAudio.emitStep(0);
    mockAudio.emitStep(3);
    expect(callbacks.onStepChange).toHaveBeenNthCalledWith(1, 0);
    expect(callbacks.onStepChange).toHaveBeenNthCalledWith(2, 3);

    sequencer.stop();
    expect(sequencer.isPlayingState()).toBe(false);
    expect(mockAudio.stop).toHaveBeenCalledTimes(1);
    expect(callbacks.onPlaybackEnd).toHaveBeenCalledTimes(1);
    expect(callbacks.onStepChange).toHaveBeenLastCalledWith(null);
    expect(callbacks.onSongStepChange).toHaveBeenLastCalledWith(null);
  });

  it('transitions across song steps with different time signatures', async () => {
    const p0 = createDefaultPattern([4, 4]); // 16 steps
    const p1 = createDefaultPattern([3, 4]); // 12 steps
    sequencer.setPatterns([p0, p1, null, null]);
    sequencer.setSongSequence([0, 1, null]);
    sequencer.setSongMode(true);

    await sequencer.start(120, 0);
    expect(callbacks.onPatternChange).toHaveBeenCalledWith(0);
    expect(callbacks.onSongStepChange).toHaveBeenCalledWith(0);
    // Pattern 1 (length 12) is queued immediately after start
    expect(mockAudio.queuePattern).toHaveBeenCalledWith(p1.instruments, p1.bassline, 12);

    // First step 0 of pattern 0 clears ignoreFirstStepZero without switching pattern
    mockAudio.emitStep(0);
    expect(callbacks.onPatternChange).toHaveBeenCalledTimes(1);

    // Next step 0 starts pattern 1 (song step 1) and detects end of song
    mockAudio.emitStep(0);
    expect(callbacks.onPatternChange).toHaveBeenLastCalledWith(1);
    expect(callbacks.onSongStepChange).toHaveBeenLastCalledWith(1);
    expect(mockAudio.setStopAtEndOfPattern).toHaveBeenCalledWith(true);
  });

  it('loops song sequence back to the first populated step when looping is enabled', async () => {
    const p0 = createDefaultPattern([4, 4]);
    const p1 = createDefaultPattern([5, 4]); // 20 steps
    sequencer.setPatterns([p0, p1, null, null]);
    sequencer.setSongSequence([null, 0, 1]);
    sequencer.setSongMode(true);
    sequencer.setSongLooping(true);

    await sequencer.start(120, 0);
    expect(callbacks.onSongStepChange).toHaveBeenCalledWith(1);
    expect(mockAudio.queuePattern).toHaveBeenLastCalledWith(p1.instruments, p1.bassline, 20);

    // Step 0 of first pattern
    mockAudio.emitStep(0);
    // Step 0 of second pattern -> should queue pattern 0 at song step 1 again
    mockAudio.emitStep(0);
    expect(callbacks.onPatternChange).toHaveBeenLastCalledWith(1);
    expect(callbacks.onSongStepChange).toHaveBeenLastCalledWith(2);
    expect(mockAudio.setStopAtEndOfPattern).not.toHaveBeenCalled();
    expect(mockAudio.queuePattern).toHaveBeenLastCalledWith(p0.instruments, p0.bassline, 16);
  });

  it('clears queued song state on stop so subsequent pattern mode does not switch patterns', async () => {
    const p0 = createDefaultPattern([4, 4]);
    const p1 = createDefaultPattern([3, 4]);
    sequencer.setPatterns([p0, p1, null, null]);
    sequencer.setSongSequence([0, 1]);
    sequencer.setSongMode(true);

    await sequencer.start(120, 0);
    sequencer.stop();

    callbacks.onPatternChange.mockClear();
    sequencer.setSongMode(false);
    await sequencer.loadPattern(0);
    await sequencer.start(120, 0);

    // Emit step 0 in pattern mode: must stay on pattern 0 and never jump to p1
    mockAudio.emitStep(0);
    mockAudio.emitStep(0);
    expect(callbacks.onPatternChange).toHaveBeenCalledTimes(1);
    expect(callbacks.onPatternChange).toHaveBeenCalledWith(0);
  });

  it('resets isPlaying to false if audioEngine.start rejects', async () => {
    const p0 = createDefaultPattern([4, 4]);
    sequencer.setPatterns([p0, null, null, null]);
    mockAudio.start.mockRejectedValueOnce(new Error('Audio init failed'));

    await expect(sequencer.start(120, 0)).rejects.toThrow('Audio init failed');
    expect(sequencer.isPlayingState()).toBe(false);
  });
});
