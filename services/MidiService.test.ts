import { describe, it, expect, vi, afterEach } from 'vitest';
import { MidiService, ALL_MIDI_INPUTS } from './MidiService';

interface MockOutput {
  id: string;
  name?: string;
  manufacturer?: string;
  state: string;
  connection: string;
  type: string;
  onstatechange: null;
  send: ReturnType<typeof vi.fn>;
  clear: ReturnType<typeof vi.fn>;
}

interface MockInput {
  id: string;
  name?: string;
  state: string;
  connection: string;
  type: string;
  onstatechange: null;
  onmidimessage: ((ev: { data: Uint8Array; receivedTime: number }) => void) | null;
}

const createMockOutput = (id: string, name?: string): MockOutput => ({
  id,
  name,
  manufacturer: 'Mock',
  state: 'connected',
  connection: 'open',
  type: 'output',
  onstatechange: null,
  send: vi.fn(),
  clear: vi.fn(),
});

const createMockInput = (id: string, name?: string): MockInput => ({
  id,
  name,
  state: 'connected',
  connection: 'open',
  type: 'input',
  onstatechange: null,
  onmidimessage: null,
});

const createMockMidiAccess = (
  initialOutputs: MockOutput[] = [],
  initialInputs: MockInput[] = []
) => {
  const outputs = new Map<string, MockOutput>(initialOutputs.map(o => [o.id, o]));
  const inputs = new Map<string, MockInput>(initialInputs.map(i => [i.id, i]));
  const access: {
    outputs: Map<string, MockOutput>;
    inputs: Map<string, MockInput>;
    onstatechange: (() => void) | null;
    triggerStateChange: () => void;
  } = {
    outputs,
    inputs,
    onstatechange: null,
    triggerStateChange: () => {
      access.onstatechange?.();
    },
  };
  return access;
};

const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

describe('MidiService', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('filters input-named outputs and falls back to output id when name is missing', async () => {
    const out1 = createMockOutput('out-1', 'Synth Out');
    const outInput = createMockOutput('out-2', 'Midi Through Input');
    const outNameless = createMockOutput('out-3', undefined);
    const access = createMockMidiAccess([out1, outInput, outNameless]);

    vi.stubGlobal('navigator', {
      requestMIDIAccess: vi.fn().mockResolvedValue(access),
    });

    const service = new MidiService();
    await flushMicrotasks();

    expect(service.getAvailableOutputs()).toEqual(['Synth Out', 'out-3']);
    service.destroy();
  });

  it('applies deferred output selection once requestMIDIAccess resolves', async () => {
    const out1 = createMockOutput('out-1', 'Synth Out');
    const access = createMockMidiAccess([out1]);

    let resolveAccess!: (value: unknown) => void;
    const accessPromise = new Promise(resolve => {
      resolveAccess = resolve;
    });

    vi.stubGlobal('navigator', {
      requestMIDIAccess: vi.fn().mockReturnValue(accessPromise),
    });

    const service = new MidiService();
    // Selected before MIDI access resolves
    service.setMidiOutput('Synth Out');

    resolveAccess(access);
    await flushMicrotasks();

    service.sendStart(0);
    expect(out1.send).toHaveBeenCalledWith([0xFA], 0);
    service.destroy();
  });

  it('handles hot-plug disconnect and reconnect of the selected output', async () => {
    const out1 = createMockOutput('out-1', 'Synth Out');
    const access = createMockMidiAccess([out1]);
    vi.stubGlobal('navigator', {
      requestMIDIAccess: vi.fn().mockResolvedValue(access),
    });

    const service = new MidiService();
    await flushMicrotasks();

    const outputsListener = vi.fn();
    service.subscribeOutputs(outputsListener);
    service.setMidiOutput('Synth Out');

    // Unplug device
    access.outputs.delete('out-1');
    access.triggerStateChange();
    expect(outputsListener).toHaveBeenLastCalledWith([]);

    out1.send.mockClear();
    service.sendTimingClock(100);
    expect(out1.send).not.toHaveBeenCalled();

    // Replug device
    access.outputs.set('out-1', out1);
    access.triggerStateChange();
    expect(outputsListener).toHaveBeenLastCalledWith(['Synth Out']);

    service.sendTimingClock(125);
    expect(out1.send).toHaveBeenCalledWith([0xF8], 125);
    service.destroy();
  });

  it('sends MIDI Start (including timestamp 0), Clock, and Stop messages', async () => {
    const out1 = createMockOutput('out-1', 'Synth Out');
    const access = createMockMidiAccess([out1]);
    vi.stubGlobal('navigator', {
      requestMIDIAccess: vi.fn().mockResolvedValue(access),
    });

    const service = new MidiService();
    await flushMicrotasks();
    service.setMidiOutput('Synth Out');

    service.sendStart(0);
    expect(out1.send).toHaveBeenCalledWith([0xFA], 0);

    service.sendTimingClock(42.5);
    expect(out1.send).toHaveBeenCalledWith([0xF8], 42.5);

    out1.send.mockClear();
    service.sendStop(200);
    expect(out1.send).toHaveBeenCalledTimes(1);
    expect(out1.send).toHaveBeenCalledWith([0xFC], 200);
    service.destroy();
  });

  it('filters MIDI inputs and forwards parsed notes while ignoring channel 10 drums', async () => {
    const in1 = createMockInput('in-1', 'Keystep');
    const in2 = createMockInput('in-2', 'MPK Mini');
    const access = createMockMidiAccess([], [in1, in2]);
    vi.stubGlobal('navigator', {
      requestMIDIAccess: vi.fn().mockResolvedValue(access),
    });

    const service = new MidiService();
    await flushMicrotasks();

    const noteListener = vi.fn();
    service.subscribeNotes(noteListener);

    // Default ALL_MIDI_INPUTS attaches to both
    in1.onmidimessage?.({ data: new Uint8Array([0x90, 60, 100]), receivedTime: 0 });
    in2.onmidimessage?.({ data: new Uint8Array([0x80, 60, 0]), receivedTime: 10 });
    expect(noteListener).toHaveBeenNthCalledWith(1, { note: 60, on: true, velocity: 100 });
    expect(noteListener).toHaveBeenNthCalledWith(2, { note: 60, on: false, velocity: 0 });

    // Channel 10 (0x99) is ignored
    in1.onmidimessage?.({ data: new Uint8Array([0x99, 36, 127]), receivedTime: 20 });
    expect(noteListener).toHaveBeenCalledTimes(2);

    // Select specific input
    service.setMidiInput('MPK Mini');
    expect(in1.onmidimessage).toBeNull();
    expect(in2.onmidimessage).not.toBeNull();

    // Disable inputs
    service.setMidiInput('');
    expect(in2.onmidimessage).toBeNull();

    // Restore all inputs then destroy
    service.setMidiInput(ALL_MIDI_INPUTS);
    expect(in1.onmidimessage).not.toBeNull();
    service.destroy();
    expect(access.onstatechange).toBeNull();
    expect(in1.onmidimessage).toBeNull();
    expect(in2.onmidimessage).toBeNull();
  });
});
