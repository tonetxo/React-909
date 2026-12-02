import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  extractJsonFromText,
  parseGeneratedMaster,
  parseGeneratedPattern,
  parseGeneratedSong,
  fetchAvailableModels,
  generateWithAI,
  getDefaultAiSettings,
} from './aiGenerator';

describe('extractJsonFromText', () => {
  it('parses plain JSON, markdown code fences, and <think> reasoning blocks', () => {
    expect(extractJsonFromText('{"tempo":128}')).toEqual({ tempo: 128 });
    expect(extractJsonFromText('<think>razonando...</think>\n```json\n{"tempo":132}\n```')).toEqual({ tempo: 132 });
    expect(extractJsonFromText('Aquí tes o patrón:\n{"tempo":110}\nGrazas!')).toEqual({ tempo: 110 });
  });

  it('throws on missing or malformed JSON', () => {
    expect(() => extractJsonFromText('sen json')).toThrow();
    expect(() => extractJsonFromText('{tempo: bad}')).toThrow();
  });
});

describe('parseGeneratedPattern & parseGeneratedSong', () => {
  it('sanitizes generated patterns and preserves fallback time signature when omitted', () => {
    const raw = JSON.stringify({
      tempo: 999,
      swing: 25,
      instruments: [{ id: 'kick', sequence: [5, 0, 0, 0, 4.5, 0] }],
      bassline: {
        params: { waveform: 'sawtooth', cutoff: 99999 },
        sequence: [{ note: 36, velocity: 4.2, slide: false, tie: false }],
      },
    });
    const pattern = parseGeneratedPattern(raw, [3, 4]);
    expect(pattern.timeSignature).toEqual([3, 4]);
    expect(pattern.tempo).toBe(240);
    expect(pattern.swing).toBe(25);
    const kick = pattern.instruments.find(i => i.id === 'kick')!;
    expect(kick.sequence).toHaveLength(12);
    expect(kick.sequence.slice(0, 5)).toEqual([5, 0, 0, 0, 4.5]);
    expect(pattern.bassline!.params.cutoff).toBe(5000);
    expect(pattern.bassline!.sequence).toHaveLength(12);
    expect(pattern.bassline!.sequence[0].velocity).toBe(4.2);
  });

  it('truncates song sequence to durationBars and falls back if sequence is empty', () => {
    const rawWithSteps = JSON.stringify({
      patterns: [{ tempo: 125 }, { tempo: 130 }],
      song: { sequence: [0, 1, 0, 1, 0, 1], isLooping: true },
    });
    const song = parseGeneratedSong(rawWithSteps, [4, 4], 4);
    expect(song.song.sequence.slice(0, 4)).toEqual([0, 1, 0, 1]);
    expect(song.song.sequence.slice(4)).toEqual(Array(12).fill(null));
    expect(song.song.isLooping).toBe(true);

    const rawEmptySeq = JSON.stringify({
      patterns: [{ tempo: 120 }],
      song: { sequence: [], isLooping: false },
    });
    const fallbackSong = parseGeneratedSong(rawEmptySeq, [6, 8], 3);
    expect(fallbackSong.patterns[0]!.timeSignature).toEqual([6, 8]);
    expect(fallbackSong.song.sequence.slice(0, 3)).toEqual([0, 1, 2]);
    expect(fallbackSong.song.sequence.slice(3)).toEqual(Array(13).fill(null));
  });

  it('parses optional master and sidechain params and returns undefined when omitted', () => {
    expect(parseGeneratedMaster(JSON.stringify({ tempo: 120 }))).toBeUndefined();

    const parsed = parseGeneratedMaster(
      JSON.stringify({
        tempo: 130,
        master: {
          enabled: true,
          compression: 0.7,
          drive: 2.5,
          limiter: true,
          sidechain: 0.65,
          sidechainTarget: 'both',
        },
      })
    );
    expect(parsed).toEqual({
      enabled: true,
      compression: 0.7,
      drive: 1,
      limiter: true,
      sidechain: 0.65,
      sidechainTarget: 'both',
    });
  });
});

describe('fetchAvailableModels & generateWithAI', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('fetches models for Ollama and llama.cpp', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ models: [{ name: 'qwen2.5:7b' }, { name: 'llama3.2:latest' }] }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: [{ id: 'mistral-7b-q4' }] }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const ollamaModels = await fetchAvailableModels('ollama-local', 'http://localhost:11434/');
    expect(ollamaModels).toEqual(['qwen2.5:7b', 'llama3.2:latest']);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'http://localhost:11434/api/tags',
      expect.objectContaining({ method: 'GET' })
    );

    const llamaModels = await fetchAvailableModels('llamacpp', 'http://localhost:8080', 'secret');
    expect(llamaModels).toEqual(['mistral-7b-q4']);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'http://localhost:8080/v1/models',
      expect.objectContaining({
        method: 'GET',
        headers: { Authorization: 'Bearer secret' },
      })
    );
  });

  it('calls Ollama Cloud /api/chat with Bearer token and parses pattern response', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        message: {
          content: JSON.stringify({
            tempo: 134,
            swing: 10,
            instruments: [{ id: 'kick', sequence: [5, 0, 0, 0, 5, 0, 0, 0, 5, 0, 0, 0, 5, 0, 0, 0] }],
          }),
        },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const settings = getDefaultAiSettings('ollama-cloud');
    const result = await generateWithAI({
      settings,
      apiKey: 'cloud-key-123',
      prompt: 'Techno 909 escuro',
      mode: 'pattern',
      timeSignature: [4, 4],
      durationBars: 1,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://ollama.com/api/chat',
      expect.objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer cloud-key-123',
        },
      })
    );
    expect(result.mode).toBe('pattern');
    if (result.mode === 'pattern') {
      expect(result.pattern.tempo).toBe(134);
      expect(result.pattern.instruments.find(i => i.id === 'kick')!.sequence[0]).toBe(5);
    }
  });

  it('calls llama.cpp /v1/chat/completions and parses song response', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                patterns: [{ tempo: 140 }, { tempo: 140 }],
                song: { sequence: [0, 1, 0, 1], isLooping: true },
              }),
            },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const settings = { ...getDefaultAiSettings('llamacpp'), temperature: 0.9 };
    const result = await generateWithAI({
      settings,
      apiKey: '',
      prompt: 'Acid rápido',
      mode: 'song',
      timeSignature: [4, 4],
      durationBars: 4,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:8080/v1/chat/completions',
      expect.objectContaining({ method: 'POST' })
    );
    expect(result.mode).toBe('song');
    if (result.mode === 'song') {
      expect(result.project.song.sequence.slice(0, 4)).toEqual([0, 1, 0, 1]);
      expect(result.project.patterns[0]!.tempo).toBe(140);
      expect(result.master).toBeUndefined();
    }
  });

  it('returns parsed master params from generateWithAI when provided by model', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        message: {
          content: JSON.stringify({
            tempo: 132,
            instruments: [{ id: 'kick', sequence: [5, 0, 0, 0] }],
            master: {
              enabled: true,
              compression: 0.55,
              drive: 0.3,
              limiter: true,
              sidechain: 0.75,
              sidechainTarget: 'bass',
            },
          }),
        },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await generateWithAI({
      settings: getDefaultAiSettings('ollama-local'),
      apiKey: '',
      prompt: 'Techno con sidechain',
      mode: 'pattern',
      timeSignature: [4, 4],
      durationBars: 1,
    });

    expect(result.master).toEqual({
      enabled: true,
      compression: 0.55,
      drive: 0.3,
      limiter: true,
      sidechain: 0.75,
      sidechainTarget: 'bass',
    });
  });

  it('requires API key for Ollama Cloud', async () => {
    await expect(
      generateWithAI({
        settings: getDefaultAiSettings('ollama-cloud'),
        apiKey: '',
        prompt: 'Electro',
        mode: 'pattern',
        timeSignature: [4, 4],
        durationBars: 1,
      })
    ).rejects.toThrow(/Ollama Cloud/i);
  });
});
