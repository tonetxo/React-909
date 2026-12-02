import { Pattern, ProjectData, TimeSignature, MasterEffectsParams } from '../types';
import {
  NUM_PATTERNS,
  SONG_STEPS,
  stepsFromTimeSig,
  sanitizeTimeSignature,
  mergePatternData,
  parseProjectData,
} from './projectIO';
import { parseMasterSettings } from './masterSettings';

export type AiProvider = 'ollama-local' | 'ollama-cloud' | 'llamacpp';
export type AiGenerationMode = 'pattern' | 'song';

export interface AiSettings {
  provider: AiProvider;
  baseUrl: string;
  model: string;
  temperature: number;
}

export interface AiGenerateRequest {
  settings: AiSettings;
  apiKey: string;
  prompt: string;
  mode: AiGenerationMode;
  timeSignature: TimeSignature;
  durationBars: number;
  signal?: AbortSignal;
}

export type AiGenerateResult =
  | { mode: 'pattern'; pattern: Pattern; master?: MasterEffectsParams }
  | { mode: 'song'; project: ProjectData; master?: MasterEffectsParams };

export const AI_PROVIDER_DEFAULTS: Record<
  AiProvider,
  { label: string; baseUrl: string; defaultModel: string; needsApiKey: boolean }
> = {
  'ollama-local': {
    label: 'Ollama Local',
    baseUrl: 'http://localhost:11434',
    defaultModel: 'qwen2.5:7b',
    needsApiKey: false,
  },
  'ollama-cloud': {
    label: 'Ollama Cloud',
    baseUrl: 'https://ollama.com',
    defaultModel: 'gpt-oss:120b',
    needsApiKey: true,
  },
  llamacpp: {
    label: 'llama.cpp',
    baseUrl: 'http://localhost:8080',
    defaultModel: 'local-model',
    needsApiKey: false,
  },
};

export const AI_SETTINGS_STORAGE_KEY = 'o-grove-son-ai-settings';
export const AI_API_KEY_SESSION_KEY = 'o-grove-son-ai-api-key';

const isAiProvider = (value: unknown): value is AiProvider =>
  value === 'ollama-local' || value === 'ollama-cloud' || value === 'llamacpp';

export const getDefaultAiSettings = (provider: AiProvider = 'ollama-local'): AiSettings => ({
  provider,
  baseUrl: AI_PROVIDER_DEFAULTS[provider].baseUrl,
  model: AI_PROVIDER_DEFAULTS[provider].defaultModel,
  temperature: 0.7,
});

export const loadAiSettings = (): AiSettings => {
  const defaults = getDefaultAiSettings('ollama-local');
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(AI_SETTINGS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const provider = isAiProvider(parsed.provider) ? parsed.provider : defaults.provider;
    const providerDefaults = AI_PROVIDER_DEFAULTS[provider];
    return {
      provider,
      baseUrl: typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim() ? parsed.baseUrl : providerDefaults.baseUrl,
      model: typeof parsed.model === 'string' && parsed.model.trim() ? parsed.model : providerDefaults.defaultModel,
      temperature: typeof parsed.temperature === 'number' && Number.isFinite(parsed.temperature)
        ? Math.min(1.5, Math.max(0, Math.round(parsed.temperature * 100) / 100))
        : defaults.temperature,
    };
  } catch {
    return defaults;
  }
};

export const saveAiSettings = (settings: AiSettings): void => {
  if (typeof localStorage === 'undefined') return;
  try {
    const safeSettings: AiSettings = {
      provider: settings.provider,
      baseUrl: settings.baseUrl,
      model: settings.model,
      temperature: settings.temperature,
    };
    localStorage.setItem(AI_SETTINGS_STORAGE_KEY, JSON.stringify(safeSettings));
  } catch {
    // Ignore storage quota errors for optional AI preferences
  }
};

export const loadAiApiKey = (): string => {
  if (typeof sessionStorage === 'undefined') return '';
  try {
    return sessionStorage.getItem(AI_API_KEY_SESSION_KEY) ?? '';
  } catch {
    return '';
  }
};

export const saveAiApiKey = (apiKey: string): void => {
  if (typeof sessionStorage === 'undefined') return;
  try {
    if (apiKey) {
      sessionStorage.setItem(AI_API_KEY_SESSION_KEY, apiKey);
    } else {
      sessionStorage.removeItem(AI_API_KEY_SESSION_KEY);
    }
  } catch {
    // Ignore storage errors
  }
};

export const extractJsonFromText = (text: string): unknown => {
  const cleaned = text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```(?:json)?\s*([\s\S]*?)```/gi, '$1')
    .trim();

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('A resposta do modelo non contén un obxecto JSON válido.');
  }

  const candidate = cleaned.slice(firstBrace, lastBrace + 1);
  try {
    return JSON.parse(candidate);
  } catch {
    throw new Error('Non se puido analizar o JSON xerado polo modelo.');
  }
};

export interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

export const buildPromptMessages = ({
  prompt,
  mode,
  timeSignature,
  durationBars,
}: Pick<AiGenerateRequest, 'prompt' | 'mode' | 'timeSignature' | 'durationBars'>): ChatMessage[] => {
  const steps = stepsFromTimeSig(timeSignature);
  const clampedBars = Math.min(SONG_STEPS, Math.max(1, Math.round(durationBars)));

  const commonSchema = [
    'Es un compositor e programador experto en caixas de ritmos TR-909 e liñas de baixo TB-303.',
    'Responde EXCLUSIVAMENTE cun obxecto JSON válido (sen texto adicional, sen markdown).',
    `Compás obxectivo: [${timeSignature[0]}, ${timeSignature[1]}] (${steps} pasos por patrón).`,
    'Instrumentos de batería válidos (usa estes IDs exactos): "kick", "snare", "clap", "low_tom", "mid_tom", "hi_tom", "hihat", "openhat".',
    `Cada instrumento leva { "id": string, "volume"?: 0..1, "params"?: { "pitch"?, "decay"?, "punch"?, "snappy"?, "metal"?, "spread"?, "reverbSend"?: 0..1, "delaySend"?: 0..1, "flangerSend"?: 0..1 }, "sequence": number[] } con exactamente ${steps} valores entre 0 (silencio) e 5 (máximo; permite decimais como 2.5 ou 4.2 para dinámicas).`,
    `Cada patrón ten "tempo" (40-240), "swing" (0-100), "timeSignature": [${timeSignature[0]}, ${timeSignature[1]}], "instruments": [...], e "bassline": { "params": { "enabled": boolean, "waveform": "sawtooth"|"square"|"sine"|"triangle", "cutoff": 100-5000, "resonance": 0-20, "envelopeAmount": 0-4000, "decay": 0.1-2, "accent": 0-1 }, "sequence": [...] }.`,
    'Para que o baixo soe natural, cálido e con corpo real por defecto usa cutoff moderado (250-700), resonance baixa (1-4), envelopeAmount suave (300-900) e accent moderado (0.2-0.45); reserva resonance alta (8-16) e envelopeAmount alto (1500-3000) só se o prompt pide explicitamente son ácido/303/sweep.',
    `A secuencia de "bassline" ten exactamente ${steps} obxectos: { "note": number|null (MIDI 24..47, por exemplo 36=C2), "velocity": number (0..5; >3 activa acento), "slide": boolean, "tie": boolean }.`,
    'Opcionalmente inclúe no obxecto raíz "master": { "enabled": boolean, "compression": 0..1, "drive": 0..1, "limiter": boolean, "sidechain": 0..1, "sidechainTarget": "bass"|"vocoder"|"both" } para adaptar a pegada, saturación e bombeo (sidechain do bombo) ao estilo pedido.',
  ].join('\n');

  if (mode === 'pattern') {
    return [
      {
        role: 'system',
        content: `${commonSchema}\nFormato de saída (modo patrón único):\n{ "tempo": number, "swing": number, "timeSignature": [${timeSignature[0]}, ${timeSignature[1]}], "instruments": [...], "bassline": { ... }, "master": { ... } }`,
      },
      {
        role: 'user',
        content: `Xera un patrón de batería e baixo para este estilo/descrición: ${prompt.trim()}`,
      },
    ];
  }

  return [
    {
      role: 'system',
      content: [
        commonSchema,
        `Formato de saída (modo canción completa con ${clampedBars} compases):`,
        `{ "patterns": [p0, p1, p2, p3], "song": { "sequence": [índices 0..3 de lonxitude ${clampedBars}], "isLooping": true }, "master": { ... } }`,
        `Crea ata 4 patróns distintos (índices 0..3) con progresión musical (p. ex. intro, groove principal, variación/fill, clímax) e ordena os ${clampedBars} compases en "song.sequence".`,
      ].join('\n'),
    },
    {
      role: 'user',
      content: `Xera unha canción de ${clampedBars} compases en ${timeSignature[0]}/${timeSignature[1]} para este estilo/descrición: ${prompt.trim()}`,
    },
  ];
};

const isExplicitValidTimeSignature = (value: unknown): boolean =>
  Array.isArray(value) &&
  value.length === 2 &&
  Number.isInteger(value[0]) &&
  value[0] >= 1 &&
  value[0] <= 16 &&
  (value[1] === 4 || value[1] === 8);

const applyFallbackTimeSignature = (rawPattern: unknown, fallbackTimeSignature: TimeSignature): unknown => {
  if (typeof rawPattern !== 'object' || rawPattern === null || Array.isArray(rawPattern)) {
    return { timeSignature: fallbackTimeSignature };
  }
  const obj = rawPattern as Record<string, unknown>;
  if (isExplicitValidTimeSignature(obj.timeSignature)) {
    return obj;
  }
  return { ...obj, timeSignature: sanitizeTimeSignature(fallbackTimeSignature) };
};

export const parseGeneratedMaster = (rawText: string): MasterEffectsParams | undefined => {
  const parsed = extractJsonFromText(rawText);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return undefined;
  }
  const master = (parsed as Record<string, unknown>).master;
  if (typeof master !== 'object' || master === null || Array.isArray(master)) {
    return undefined;
  }
  return parseMasterSettings(master);
};

export const parseGeneratedPattern = (rawText: string, fallbackTimeSignature: TimeSignature): Pattern => {
  const parsed = extractJsonFromText(rawText);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('O patrón xerado non ten o formato esperado.');
  }
  const candidate = (parsed as Record<string, unknown>).patterns
    && Array.isArray((parsed as Record<string, unknown>).patterns)
    ? (parsed as Record<string, unknown[]>).patterns[0]
    : parsed;

  return mergePatternData(applyFallbackTimeSignature(candidate, fallbackTimeSignature));
};

export const parseGeneratedSong = (
  rawText: string,
  fallbackTimeSignature: TimeSignature,
  durationBars: number
): ProjectData => {
  const parsed = extractJsonFromText(rawText);
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('A canción xerada non ten o formato esperado.');
  }

  const clampedBars = Math.min(SONG_STEPS, Math.max(1, Math.round(durationBars)));
  const normalizedInput = Array.isArray(parsed)
    ? parsed.map(p => applyFallbackTimeSignature(p, fallbackTimeSignature))
    : (() => {
        const obj = parsed as Record<string, unknown>;
        if (!Array.isArray(obj.patterns)) {
          // If the model returned a single pattern object in song mode, wrap it cleanly
          return {
            patterns: [applyFallbackTimeSignature(obj, fallbackTimeSignature)],
            song: { sequence: Array.from({ length: clampedBars }, () => 0), isLooping: true },
          };
        }
        return {
          ...obj,
          patterns: obj.patterns.map(p => applyFallbackTimeSignature(p, fallbackTimeSignature)),
        };
      })();

  const project = parseProjectData(normalizedInput);
  const sequence = Array.from({ length: SONG_STEPS }, (_, i) =>
    i < clampedBars ? project.song.sequence[i] : null
  );
  const hasAnyStep = sequence.some(step => step !== null);
  if (!hasAnyStep) {
    for (let i = 0; i < clampedBars; i++) {
      sequence[i] = i % NUM_PATTERNS;
    }
  }

  return {
    patterns: project.patterns,
    song: {
      sequence,
      isLooping: project.song.isLooping,
    },
  };
};

const normalizeBaseUrl = (baseUrl: string): string => {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('Indica a URL do servidor de IA.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('A URL do servidor de IA non é válida.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('A URL do servidor debe usar http:// ou https://.');
  }
  return trimmed;
};

const buildHeaders = (apiKey?: string, withJsonBody = false): Record<string, string> => {
  const headers: Record<string, string> = {};
  if (withJsonBody) {
    headers['Content-Type'] = 'application/json';
  }
  const trimmedKey = apiKey?.trim();
  if (trimmedKey) {
    headers.Authorization = `Bearer ${trimmedKey}`;
  }
  return headers;
};

const formatFetchError = (error: unknown, provider: AiProvider): Error => {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return error;
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return error;
  }
  if (error instanceof TypeError) {
    const hint = provider === 'ollama-local'
      ? 'Comproba que Ollama está activo e con CORS permitido (OLLAMA_ORIGINS=*).'
      : 'Comproba a conexión, a URL e a configuración CORS do servidor.';
    return new Error(`Non se puido conectar co servidor de IA. ${hint}`);
  }
  return error instanceof Error ? error : new Error('Erro descoñecido ao chamar ao servidor de IA.');
};

export const fetchAvailableModels = async (
  provider: AiProvider,
  baseUrl: string,
  apiKey?: string,
  signal?: AbortSignal
): Promise<string[]> => {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  const endpoint = provider === 'llamacpp' ? `${cleanUrl}/v1/models` : `${cleanUrl}/api/tags`;

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'GET',
      headers: buildHeaders(apiKey),
      signal,
    });
  } catch (error) {
    throw formatFetchError(error, provider);
  }

  if (!response.ok) {
    throw new Error(`Erro HTTP ${response.status} ao obter a lista de modelos.`);
  }

  const data = (await response.json()) as Record<string, unknown>;
  if (provider === 'llamacpp') {
    const list = Array.isArray(data.data) ? data.data : [];
    return list
      .map(item => (typeof item === 'object' && item !== null ? (item as Record<string, unknown>).id : null))
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
  }

  const models = Array.isArray(data.models) ? data.models : [];
  return models
    .map(item => (typeof item === 'object' && item !== null ? (item as Record<string, unknown>).name : null))
    .filter((name): name is string => typeof name === 'string' && name.length > 0);
};

export const generateWithAI = async (request: AiGenerateRequest): Promise<AiGenerateResult> => {
  const { settings, apiKey, prompt, mode, timeSignature, durationBars, signal } = request;
  if (!prompt.trim()) {
    throw new Error('Escribe unha descrición do ritmo ou estilo antes de xerar.');
  }
  const cleanUrl = normalizeBaseUrl(settings.baseUrl);
  const model = settings.model.trim();
  if (!model) {
    throw new Error('Indica o nome do modelo a utilizar.');
  }
  if (settings.provider === 'ollama-cloud' && !apiKey.trim()) {
    throw new Error('Introduce a clave API de Ollama Cloud.');
  }

  const temperature = Math.min(1.5, Math.max(0, settings.temperature));
  const messages = buildPromptMessages({ prompt, mode, timeSignature, durationBars });
  const isLlamaCpp = settings.provider === 'llamacpp';
  const endpoint = isLlamaCpp ? `${cleanUrl}/v1/chat/completions` : `${cleanUrl}/api/chat`;
  const payload = isLlamaCpp
    ? {
        model,
        messages,
        temperature,
        stream: false,
        response_format: { type: 'json_object' },
      }
    : {
        model,
        messages,
        format: 'json',
        stream: false,
        options: { temperature },
      };

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: buildHeaders(apiKey, true),
      body: JSON.stringify(payload),
      signal,
    });
  } catch (error) {
    throw formatFetchError(error, settings.provider);
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    const detail = errText.trim().slice(0, 160);
    throw new Error(`Erro HTTP ${response.status} do servidor de IA${detail ? `: ${detail}` : '.'}`);
  }

  const data = (await response.json()) as Record<string, any>;
  const content = isLlamaCpp
    ? data?.choices?.[0]?.message?.content
    : (data?.message?.content ?? data?.response);

  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('O modelo devolveu unha resposta baleira.');
  }

  const master = parseGeneratedMaster(content);

  if (mode === 'pattern') {
    return {
      mode: 'pattern',
      pattern: parseGeneratedPattern(content, timeSignature),
      master,
    };
  }

  return {
    mode: 'song',
    project: parseGeneratedSong(content, timeSignature, durationBars),
    master,
  };
};
