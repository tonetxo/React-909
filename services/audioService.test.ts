import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AudioEngine, computeStepDuration } from './audioService';
import type { MidiService } from './MidiService';
import type { BasslineSynth } from './synthesis';
import { createDefaultPattern } from './projectIO';

const createMockParam = (initial = 0) => ({
  value: initial,
  setTargetAtTime: vi.fn(),
  setValueAtTime: vi.fn(),
  exponentialRampToValueAtTime: vi.fn(),
  linearRampToValueAtTime: vi.fn(),
  cancelScheduledValues: vi.fn(),
});

const createMockAudioContext = () => {
  const gains: Array<{
    gain: ReturnType<typeof createMockParam>;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];
  const compressors: Array<{
    threshold: ReturnType<typeof createMockParam>;
    knee: ReturnType<typeof createMockParam>;
    ratio: ReturnType<typeof createMockParam>;
    attack: ReturnType<typeof createMockParam>;
    release: ReturnType<typeof createMockParam>;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];
  const shapers: Array<{
    curve: Float32Array | null;
    oversample: string;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];

  const analysers: Array<{
    fftSize: number;
    smoothingTimeConstant: number;
    getFloatTimeDomainData: ReturnType<typeof vi.fn>;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];

  const ctx = {
    gains,
    compressors,
    shapers,
    analysers,
    get currentTime() {
      return performance.now() / 1000;
    },
    sampleRate: 44100,
    state: 'running',
    outputLatency: 0,
    destination: {},
    audioWorklet: {
      addModule: vi.fn().mockResolvedValue(undefined),
    },
    createGain: vi.fn(() => {
      const node = {
        gain: createMockParam(1),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      gains.push(node);
      return node;
    }),
    createBiquadFilter: vi.fn(() => ({
      type: 'lowpass',
      frequency: createMockParam(350),
      Q: createMockParam(1),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createDynamicsCompressor: vi.fn(() => {
      const node = {
        threshold: createMockParam(-24),
        knee: createMockParam(30),
        ratio: createMockParam(12),
        attack: createMockParam(0.003),
        release: createMockParam(0.25),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      compressors.push(node);
      return node;
    }),
    createWaveShaper: vi.fn(() => {
      const node = {
        curve: null as Float32Array | null,
        oversample: 'none',
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      shapers.push(node);
      return node;
    }),
    createConvolver: vi.fn(() => ({
      buffer: null,
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createDelay: vi.fn(() => ({
      delayTime: createMockParam(0),
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createOscillator: vi.fn(() => ({
      type: 'sine',
      frequency: createMockParam(440),
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      disconnect: vi.fn(),
    })),
    createBuffer: vi.fn((_ch: number, len: number, sr = 44100) => ({
      duration: len / sr,
      getChannelData: () => new Float32Array(len),
    })),
    createBufferSource: vi.fn(() => ({
      buffer: null,
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      disconnect: vi.fn(),
    })),
    createAnalyser: vi.fn(() => {
      const node = {
        fftSize: 256,
        smoothingTimeConstant: 0.8,
        getFloatTimeDomainData: vi.fn((arr: Float32Array) => arr.fill(0)),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      analysers.push(node);
      return node;
    }),
    resume: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
  };
  return ctx;
};

const createMockMidiService = () => ({
  sendStart: vi.fn(),
  sendStop: vi.fn(),
  sendTimingClock: vi.fn(),
  setMidiOutput: vi.fn(),
  subscribeOutputs: vi.fn(() => () => {}),
  setMidiInput: vi.fn(),
  subscribeInputs: vi.fn(() => () => {}),
  subscribeNotes: vi.fn(() => () => {}),
  destroy: vi.fn(),
});

const createMockBasslineSynth = () => ({
  playNote: vi.fn(),
  stop: vi.fn(),
});

describe('computeStepDuration', () => {
  it('returns exact 16th-note duration when swing is 0', () => {
    expect(computeStepDuration(120, 0, 0)).toBeCloseTo(0.125, 6);
    expect(computeStepDuration(120, 0, 1)).toBeCloseTo(0.125, 6);
    expect(computeStepDuration(60, 0, 0)).toBeCloseTo(0.25, 6);
  });

  it('lengthens even steps and shortens odd steps while preserving pair total', () => {
    const base = computeStepDuration(120, 0, 0);
    const even = computeStepDuration(120, 60, 0);
    const odd = computeStepDuration(120, 60, 1);

    expect(even).toBeGreaterThan(base);
    expect(odd).toBeLessThan(base);
    expect(even + odd).toBeCloseTo(base * 2, 6);
  });
});

describe('AudioEngine', () => {
  let engine: AudioEngine;
  let mockCtx: ReturnType<typeof createMockAudioContext>;
  let mockMidi: ReturnType<typeof createMockMidiService>;
  let mockBass: ReturnType<typeof createMockBasslineSynth>;

  beforeEach(() => {
    vi.useFakeTimers();
    mockCtx = createMockAudioContext();

    class MockAudioContext {
      constructor() {
        return mockCtx;
      }
    }
    class MockAudioWorkletNode {
      parameters = new Map();
      port = { postMessage: vi.fn() };
      connect = vi.fn();
      disconnect = vi.fn();
    }

    vi.stubGlobal('AudioWorkletNode', MockAudioWorkletNode);
    vi.stubGlobal('window', {
      AudioContext: MockAudioContext,
      setTimeout: globalThis.setTimeout.bind(globalThis),
    });

    mockMidi = createMockMidiService();
    mockBass = createMockBasslineSynth();
    engine = new AudioEngine(
      mockMidi as unknown as MidiService,
      mockBass as unknown as BasslineSynth
    );
  });

  afterEach(() => {
    engine.destroy();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('schedules MIDI Start and 6 drift-free clock ticks per 16th-note step', async () => {
    const pattern = createDefaultPattern([4, 4]);
    await engine.start(120, 0, pattern.instruments, pattern.bassline, 4);

    // Start sent 1ms before anchor (startOffset = 0.25s => 250ms - 1ms = 249ms)
    expect(mockMidi.sendStart).toHaveBeenCalledTimes(1);
    expect(mockMidi.sendStart).toHaveBeenCalledWith(249);

    // Advance enough for step 0 and step 1 to enter the lookahead window (0.25s and 0.375s)
    await vi.advanceTimersByTimeAsync(250);

    // At 250ms + 150ms lookahead = 400ms, steps 0 (0.25s) and 1 (0.375s) => 12 clock ticks
    expect(mockMidi.sendTimingClock).toHaveBeenCalledTimes(12);
    const tickTimestamps = mockMidi.sendTimingClock.mock.calls.map(c => c[0] as number);
    expect(tickTimestamps[0]).toBeCloseTo(250, 4);
    expect(tickTimestamps[6]).toBeCloseTo(375, 4);
    for (let i = 1; i < tickTimestamps.length; i++) {
      expect(tickTimestamps[i] - tickTimestamps[i - 1]).toBeCloseTo(125 / 6, 4);
    }
  });

  it('cancels pending step callbacks and sends MIDI Stop on stop()', async () => {
    const pattern = createDefaultPattern([4, 4]);
    const stepCb = vi.fn();
    const stopCb = vi.fn();
    engine.setStepCallback(stepCb);
    engine.setOnStopCallback(stopCb);

    await engine.start(120, 0, pattern.instruments, pattern.bassline, 4);

    // At 150ms, step 0 is scheduled (UI timer pending for t=250ms)
    await vi.advanceTimersByTimeAsync(150);
    expect(stepCb).not.toHaveBeenCalled();

    engine.stop();
    expect(stopCb).toHaveBeenCalledTimes(1);
    expect(mockMidi.sendStop).toHaveBeenCalledTimes(1);

    // Advance past t=250ms: cancelled UI timer must not fire
    await vi.advanceTimersByTimeAsync(200);
    expect(stepCb).not.toHaveBeenCalled();
  });

  it('transitions to queued pattern at end of sequence and stops when stopAtEndOfPattern is set', async () => {
    const p0 = createDefaultPattern([4, 4]);
    const p1 = createDefaultPattern([4, 4]);
    const stepCb = vi.fn();
    const stopCb = vi.fn();
    engine.setStepCallback(stepCb);
    engine.setOnStopCallback(stopCb);

    // 2-step pattern (0.25s and 0.375s), then queue a 1-step pattern, then stop at end
    await engine.start(120, 0, p0.instruments, p0.bassline, 2);
    engine.queuePattern(p1.instruments, p1.bassline, 1);

    // Advance to t=250ms: p0 steps 0 (0.25s) and 1 (0.375s) are scheduled and queued p1 becomes active
    await vi.advanceTimersByTimeAsync(250);
    expect(stepCb.mock.calls.map(c => c[0])).toEqual([0]);

    // Before p1 (at 0.50s) enters the 0.15s lookahead window (at t=350ms), mark stop at end of pattern
    engine.setStopAtEndOfPattern(true);
    await vi.advanceTimersByTimeAsync(500);

    expect(stepCb.mock.calls.map(c => c[0])).toEqual([0, 1, 0]);
    expect(stopCb).toHaveBeenCalledTimes(1);
    expect(mockMidi.sendStop).toHaveBeenCalledTimes(1);
  });

  it('applies and bypasses master compressor, soft clipper, and limiter via updateMasterParams', async () => {
    await engine.ensureAudioInitialized();

    const [compressor, limiter] = mockCtx.compressors;
    const [shaper] = mockCtx.shapers;
    expect(compressor).toBeDefined();
    expect(limiter).toBeDefined();
    expect(shaper.curve).not.toBeNull();

    // Bypass everything
    engine.updateMasterParams({ enabled: false, compression: 0.8, drive: 0.8, limiter: true, sidechain: 0.5, sidechainTarget: 'bass' });
    expect(shaper.curve).toBeNull();
    expect(compressor.ratio.setTargetAtTime).toHaveBeenLastCalledWith(1, expect.any(Number), 0.01);
    expect(limiter.ratio.setTargetAtTime).toHaveBeenLastCalledWith(1, expect.any(Number), 0.01);

    // Enable compression & limiter without drive
    engine.updateMasterParams({ enabled: true, compression: 0.5, drive: 0, limiter: true, sidechain: 0, sidechainTarget: 'bass' });
    expect(shaper.curve).toBeNull();
    expect(compressor.ratio.setTargetAtTime).toHaveBeenLastCalledWith(4.5, expect.any(Number), 0.01);
    expect(limiter.ratio.setTargetAtTime).toHaveBeenLastCalledWith(20, expect.any(Number), 0.01);

    // Enable drive again
    engine.updateMasterParams({ enabled: true, compression: 0.5, drive: 0.4, limiter: false, sidechain: 0, sidechainTarget: 'bass' });
    expect(shaper.curve).not.toBeNull();
    expect(limiter.ratio.setTargetAtTime).toHaveBeenLastCalledWith(1, expect.any(Number), 0.01);
  });

  it('triggers sidechain ducking on the selected bus when kick plays', async () => {
    await engine.ensureAudioInitialized();
    // setupMasterChain creates: 0=masterInput, 1=bassSidechainGain, 2=vocoderSidechainGain
    const bassSidechain = mockCtx.gains[1];
    const vocoderSidechain = mockCtx.gains[2];

    bassSidechain.gain.setTargetAtTime.mockClear();
    vocoderSidechain.gain.setTargetAtTime.mockClear();

    // Target bass only
    engine.updateMasterParams({
      enabled: true,
      compression: 0.35,
      drive: 0.15,
      limiter: true,
      sidechain: 0.8,
      sidechainTarget: 'bass',
    });
    bassSidechain.gain.setTargetAtTime.mockClear();
    vocoderSidechain.gain.setTargetAtTime.mockClear();

    engine.playSound('kick', 5, { pitch: 50, decay: 0.5, punch: 0 }, 1, 1.0);
    expect(bassSidechain.gain.setTargetAtTime).toHaveBeenNthCalledWith(1, expect.closeTo(0.2, 5), 1.0, 0.004);
    expect(bassSidechain.gain.setTargetAtTime).toHaveBeenNthCalledWith(2, 1, 1.025, expect.any(Number));
    expect(vocoderSidechain.gain.setTargetAtTime).not.toHaveBeenCalled();

    // Target both
    bassSidechain.gain.setTargetAtTime.mockClear();
    vocoderSidechain.gain.setTargetAtTime.mockClear();
    engine.updateMasterParams({
      enabled: true,
      compression: 0.35,
      drive: 0.15,
      limiter: true,
      sidechain: 0.5,
      sidechainTarget: 'both',
    });
    bassSidechain.gain.setTargetAtTime.mockClear();
    vocoderSidechain.gain.setTargetAtTime.mockClear();

    engine.playSound('kick', 5, { pitch: 50, decay: 0.5, punch: 0 }, 1, 2.0);
    expect(bassSidechain.gain.setTargetAtTime).toHaveBeenNthCalledWith(1, expect.closeTo(0.5, 5), 2.0, 0.004);
    expect(vocoderSidechain.gain.setTargetAtTime).toHaveBeenNthCalledWith(1, expect.closeTo(0.5, 5), 2.0, 0.004);

    // Non-kick sound does not trigger sidechain
    bassSidechain.gain.setTargetAtTime.mockClear();
    engine.playSound('snare', 5, { pitch: 180, decay: 0.2, snappy: 0.5 }, 0.6, 2.5);
    expect(bassSidechain.gain.setTargetAtTime).not.toHaveBeenCalled();
  });

  it('computes normalized master output level from masterAnalyser', async () => {
    expect(engine.getMasterLevel()).toBe(0);
    await engine.ensureAudioInitialized();

    // Silence -> 0
    expect(engine.getMasterLevel()).toBe(0);

    // ~ -6 dBFS RMS -> ( -6 + 36 ) / 39 ≈ 0.769
    const masterAnalyser = mockCtx.analysers[0];
    masterAnalyser.getFloatTimeDomainData.mockImplementationOnce((arr: Float32Array) => {
      arr.fill(0.5);
    });
    const level = engine.getMasterLevel();
    expect(level).toBeGreaterThan(0.7);
    expect(level).toBeLessThanOrEqual(1);
  });
});
