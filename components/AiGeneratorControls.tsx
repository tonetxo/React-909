import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Pattern, ProjectData, TimeSignature, MasterEffectsParams } from '../types';
import { ToastType } from './Toast';
import ParamSlider from './ParamSlider';
import {
  AiProvider,
  AiGenerationMode,
  AiSettings,
  AI_PROVIDER_DEFAULTS,
  loadAiSettings,
  saveAiSettings,
  loadAiApiKey,
  saveAiApiKey,
  fetchAvailableModels,
  generateWithAI,
} from '../services/aiGenerator';

interface AiGeneratorControlsProps {
  currentTimeSignature: TimeSignature;
  onApplyPattern: (pattern: Pattern, master?: MasterEffectsParams) => void;
  onApplySong: (project: ProjectData, master?: MasterEffectsParams) => void;
  onNotify: (message: string, type?: ToastType) => void;
}

const PROVIDERS: AiProvider[] = ['ollama-local', 'ollama-cloud', 'llamacpp'];

const TIME_SIGNATURES: { label: string; value: TimeSignature }[] = [
  { label: '4/4', value: [4, 4] },
  { label: '3/4', value: [3, 4] },
  { label: '5/4', value: [5, 4] },
  { label: '6/8', value: [6, 8] },
  { label: '7/8', value: [7, 8] },
  { label: '9/8', value: [9, 8] },
  { label: '12/8', value: [12, 8] },
];

const SONG_BAR_OPTIONS = [2, 4, 8, 12, 16];

const STYLE_PRESETS: { label: string; prompt: string; timeSig?: TimeSignature }[] = [
  {
    label: 'Techno 909',
    prompt: 'Techno clásico de Detroit a 132 BPM con bombo 4x4 contundente, caixa seca no 2 e 4, hi-hats abertos no contratempo e baixo ácido hipnótico.',
    timeSig: [4, 4],
  },
  {
    label: 'Acid 303',
    prompt: 'Acid house a 126 BPM con liña de baixo 303 resonante chea de slides, ties e acentos, acompañada dun groove minimalista de 909.',
    timeSig: [4, 4],
  },
  {
    label: 'Breakbeat',
    prompt: 'Breakbeat enérxico a 136 BPM con bombos sincopados, caixas fantasma, palmas marcadas e subbaixo profundo.',
    timeSig: [4, 4],
  },
  {
    label: 'Electro Funk',
    prompt: 'Electro funk oitenteiro a 116 BPM con swing marcado, claps con dinámica, toms melódicos e liña de baixo sincopada.',
    timeSig: [4, 4],
  },
  {
    label: 'Muiñeira 6/8',
    prompt: 'Ritmo tradicional galego de muiñeira en 6/8 a 118 BPM adaptado a caixa de ritmos e baixo con acentos fortes no primeiro e cuarto tempo.',
    timeSig: [6, 8],
  },
];

const formatTemp = (v: number) => v.toFixed(2);

const AiGeneratorControls: React.FC<AiGeneratorControlsProps> = React.memo(({
  currentTimeSignature,
  onApplyPattern,
  onApplySong,
  onNotify,
}) => {
  const [settings, setSettings] = useState<AiSettings>(loadAiSettings);
  const [apiKey, setApiKey] = useState<string>(loadAiApiKey);
  const [mode, setMode] = useState<AiGenerationMode>('pattern');
  const [selectedTimeSig, setSelectedTimeSig] = useState<TimeSignature>(currentTimeSignature);
  const [durationBars, setDurationBars] = useState<number>(4);
  const [prompt, setPrompt] = useState<string>('');
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [isLoadingModels, setIsLoadingModels] = useState<boolean>(false);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);

  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setSelectedTimeSig(currentTimeSignature);
  }, [currentTimeSignature]);

  useEffect(() => {
    const timer = window.setTimeout(() => saveAiSettings(settings), 300);
    return () => clearTimeout(timer);
  }, [settings]);

  useEffect(() => {
    saveAiApiKey(apiKey);
  }, [apiKey]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleProviderChange = (nextProvider: AiProvider) => {
    setSettings(prev => {
      const prevDefaults = AI_PROVIDER_DEFAULTS[prev.provider];
      const nextDefaults = AI_PROVIDER_DEFAULTS[nextProvider];
      const baseUrl = !prev.baseUrl.trim() || prev.baseUrl === prevDefaults.baseUrl
        ? nextDefaults.baseUrl
        : prev.baseUrl;
      const model = !prev.model.trim() || prev.model === prevDefaults.defaultModel
        ? nextDefaults.defaultModel
        : prev.model;
      return { ...prev, provider: nextProvider, baseUrl, model };
    });
    setAvailableModels([]);
  };

  const handleFetchModels = useCallback(async () => {
    setIsLoadingModels(true);
    try {
      const models = await fetchAvailableModels(settings.provider, settings.baseUrl, apiKey);
      setAvailableModels(models);
      if (models.length === 0) {
        onNotify('O servidor non devolveu modelos dispoñibles.', 'info');
      } else {
        setSettings(prev => (models.includes(prev.model) ? prev : { ...prev, model: models[0] }));
        onNotify(`Cargados ${models.length} modelos.`, 'success');
      }
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Non se puideron cargar os modelos.', 'error');
    } finally {
      setIsLoadingModels(false);
    }
  }, [settings.provider, settings.baseUrl, apiKey, onNotify]);

  const handleGenerate = useCallback(async () => {
    if (!prompt.trim() || isGenerating) return;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsGenerating(true);

    try {
      const result = await generateWithAI({
        settings,
        apiKey,
        prompt,
        mode,
        timeSignature: selectedTimeSig,
        durationBars: mode === 'pattern' ? 1 : durationBars,
        signal: controller.signal,
      });

      if (result.mode === 'pattern') {
        onApplyPattern(result.pattern, result.master);
        onNotify('Patrón xerado e cargado na ranura actual.', 'success');
      } else {
        onApplySong(result.project, result.master);
        onNotify(`Canción de ${durationBars} compases xerada no Modo Canción.`, 'success');
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        onNotify('Xeración cancelada.', 'info');
      } else {
        onNotify(error instanceof Error ? error.message : 'Erro ao xerar co modelo de IA.', 'error');
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsGenerating(false);
    }
  }, [
    prompt,
    isGenerating,
    settings,
    apiKey,
    mode,
    selectedTimeSig,
    durationBars,
    onApplyPattern,
    onApplySong,
    onNotify,
  ]);

  const handleCancel = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const handleTimeSignatureChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const [beats, beatType] = e.target.value.split(',').map(Number);
    setSelectedTimeSig([beats, beatType] as TimeSignature);
  };

  const handlePromptKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      void handleGenerate();
    }
  };

  const showApiKey = settings.provider === 'ollama-cloud' || settings.provider === 'llamacpp';

  return (
    <section className="p-4 bg-gray-900/50 rounded-lg border border-gray-700 w-full space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h4 className="text-sm font-bold text-gray-400 uppercase tracking-wider">IA Xenera</h4>
        <div className="flex gap-1" role="group" aria-label="Provedor de IA">
          {PROVIDERS.map(providerId => (
            <button
              key={providerId}
              type="button"
              onClick={() => handleProviderChange(providerId)}
              disabled={isGenerating}
              className={`px-3 py-1.5 text-xs font-semibold rounded-sm transition-colors disabled:opacity-50 ${
                settings.provider === providerId
                  ? 'bg-yellow-500 text-gray-900'
                  : 'bg-gray-700 text-gray-200 hover:bg-gray-600'
              }`}
            >
              {AI_PROVIDER_DEFAULTS[providerId].label}
            </button>
          ))}
        </div>
      </div>

      {/* Connection settings */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="flex flex-col">
          <label htmlFor="ai-base-url" className="text-xs text-gray-400 font-medium mb-1">
            URL do servidor
          </label>
          <input
            id="ai-base-url"
            type="url"
            value={settings.baseUrl}
            onChange={(e) => setSettings(prev => ({ ...prev, baseUrl: e.target.value }))}
            disabled={isGenerating}
            placeholder={AI_PROVIDER_DEFAULTS[settings.provider].baseUrl}
            className="bg-gray-800 border border-gray-600 text-white text-sm rounded-md px-3 py-2 focus:outline-hidden focus:border-yellow-500"
          />
        </div>

        <div className="flex flex-col">
          <label htmlFor="ai-model" className="text-xs text-gray-400 font-medium mb-1">
            Modelo
          </label>
          <div className="flex gap-2">
            {availableModels.length > 0 ? (
              <select
                id="ai-model"
                value={availableModels.includes(settings.model) ? settings.model : ''}
                onChange={(e) => {
                  if (e.target.value) setSettings(prev => ({ ...prev, model: e.target.value }));
                }}
                disabled={isGenerating}
                className="bg-gray-800 border border-gray-600 text-white text-sm rounded-md px-3 py-2 grow focus:outline-hidden focus:border-yellow-500"
              >
                {!availableModels.includes(settings.model) && (
                  <option value="">{settings.model || 'Selecciona un modelo'}</option>
                )}
                {availableModels.map(name => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            ) : (
              <input
                id="ai-model"
                type="text"
                value={settings.model}
                onChange={(e) => setSettings(prev => ({ ...prev, model: e.target.value }))}
                disabled={isGenerating}
                placeholder={AI_PROVIDER_DEFAULTS[settings.provider].defaultModel}
                className="bg-gray-800 border border-gray-600 text-white text-sm rounded-md px-3 py-2 grow focus:outline-hidden focus:border-yellow-500"
              />
            )}
            <button
              type="button"
              onClick={handleFetchModels}
              disabled={isLoadingModels || isGenerating}
              className="px-3 py-2 text-xs font-semibold bg-gray-700 text-white rounded-md hover:bg-gray-600 transition-colors disabled:opacity-50 shrink-0"
              title="Consultar modelos dispoñibles no servidor"
            >
              {isLoadingModels ? '...' : 'Actualizar'}
            </button>
          </div>
        </div>

        {showApiKey && (
          <div className="flex flex-col">
            <label htmlFor="ai-api-key" className="text-xs text-gray-400 font-medium mb-1">
              {settings.provider === 'ollama-cloud' ? 'Clave API (Ollama Cloud)' : 'Clave API (opcional)'}
            </label>
            <input
              id="ai-api-key"
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              disabled={isGenerating}
              placeholder="Bearer token"
              autoComplete="off"
              className="bg-gray-800 border border-gray-600 text-white text-sm rounded-md px-3 py-2 focus:outline-hidden focus:border-yellow-500"
            />
          </div>
        )}
      </div>

      {/* Musical parameters */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
        <div className="flex flex-col">
          <span className="text-xs text-gray-400 font-medium mb-1">Modo</span>
          <div className="flex gap-1" role="group" aria-label="Modo de xeración">
            <button
              type="button"
              onClick={() => setMode('pattern')}
              disabled={isGenerating}
              className={`flex-1 py-2 text-xs font-semibold rounded-sm transition-colors ${
                mode === 'pattern' ? 'bg-yellow-500 text-gray-900' : 'bg-gray-700 text-gray-200 hover:bg-gray-600'
              }`}
            >
              Patrón
            </button>
            <button
              type="button"
              onClick={() => setMode('song')}
              disabled={isGenerating}
              className={`flex-1 py-2 text-xs font-semibold rounded-sm transition-colors ${
                mode === 'song' ? 'bg-yellow-500 text-gray-900' : 'bg-gray-700 text-gray-200 hover:bg-gray-600'
              }`}
            >
              Canción
            </button>
          </div>
        </div>

        <div className="flex flex-col">
          <label htmlFor="ai-time-sig" className="text-xs text-gray-400 font-medium mb-1">
            Compás
          </label>
          <select
            id="ai-time-sig"
            value={selectedTimeSig.join(',')}
            onChange={handleTimeSignatureChange}
            disabled={isGenerating}
            className="bg-gray-800 border border-gray-600 text-white text-sm rounded-md px-3 py-2 focus:outline-hidden focus:border-yellow-500"
          >
            {TIME_SIGNATURES.map(ts => (
              <option key={ts.label} value={ts.value.join(',')}>{ts.label}</option>
            ))}
          </select>
        </div>

        <div className="flex flex-col">
          <label htmlFor="ai-duration-bars" className="text-xs text-gray-400 font-medium mb-1">
            Duración
          </label>
          <select
            id="ai-duration-bars"
            value={mode === 'pattern' ? 1 : durationBars}
            onChange={(e) => setDurationBars(Number(e.target.value))}
            disabled={mode === 'pattern' || isGenerating}
            className="bg-gray-800 border border-gray-600 text-white text-sm rounded-md px-3 py-2 focus:outline-hidden focus:border-yellow-500 disabled:opacity-50"
          >
            {mode === 'pattern' ? (
              <option value={1}>1 compás</option>
            ) : (
              SONG_BAR_OPTIONS.map(bars => (
                <option key={bars} value={bars}>{bars} compases</option>
              ))
            )}
          </select>
        </div>

        <ParamSlider
          id="ai-temperature"
          label="Temperatura"
          min={0}
          max={1.5}
          step={0.05}
          value={settings.temperature}
          onChange={(temperature) => setSettings(prev => ({ ...prev, temperature }))}
          format={formatTemp}
          disabled={isGenerating}
        />
      </div>

      {/* Style presets & prompt */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-gray-500">Exemplos:</span>
          {STYLE_PRESETS.map(preset => (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                setPrompt(preset.prompt);
                if (preset.timeSig) setSelectedTimeSig(preset.timeSig);
              }}
              disabled={isGenerating}
              className="px-2.5 py-1 text-xs bg-gray-800 border border-gray-700 text-gray-300 rounded-md hover:bg-gray-700 transition-colors disabled:opacity-50"
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col md:flex-row gap-3 items-stretch">
          <textarea
            id="ai-prompt"
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={handlePromptKeyDown}
            disabled={isGenerating}
            placeholder="Describe o estilo, tempo, enerxía ou liña de baixo (p. ex. 'Electro break a 128 BPM con hi-hats rápidos e baixo ácido')..."
            className="grow bg-gray-800 border border-gray-600 text-white text-sm rounded-md px-3 py-2 focus:outline-hidden focus:border-yellow-500 resize-y"
          />
          <div className="flex md:flex-col gap-2 shrink-0">
            <button
              type="button"
              onClick={handleGenerate}
              disabled={isGenerating || !prompt.trim()}
              className="px-5 py-2.5 bg-yellow-500 text-gray-900 font-bold text-sm rounded-md hover:bg-yellow-400 transition-colors disabled:bg-gray-700 disabled:text-gray-500 disabled:cursor-not-allowed grow"
            >
              {isGenerating
                ? 'Xerando...'
                : mode === 'pattern'
                  ? 'Xerar patrón'
                  : 'Xerar canción'}
            </button>
            {isGenerating && (
              <button
                type="button"
                onClick={handleCancel}
                className="px-5 py-2 bg-red-600 text-white font-semibold text-xs rounded-md hover:bg-red-500 transition-colors"
              >
                Cancelar
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
});

export default AiGeneratorControls;
