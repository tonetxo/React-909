import React, { useState, useEffect, useRef, useCallback } from 'react';
import { SequencerEngine } from './sequencer/SequencerEngine';
import Sequencer from './components/Sequencer';
import TransportControls from './components/TransportControls';
import PatternControls from './components/PatternControls';
import SongSequencer from './components/SongSequencer';
import BasslineSequencer from './components/BasslineSequencer';
import VocoderControls from './components/VocoderControls';
import MidiPortSelector from './components/MidiPortSelector';
import AiGeneratorControls from './components/AiGeneratorControls';
import MasterControls from './components/MasterControls';
import Toast from './components/Toast';
import { Pattern, ProjectData, MasterEffectsParams } from './types';
import { INITIAL_MASTER_PARAMS } from './constants';
import { MASTER_STORAGE_KEY, parseMasterSettings, serializeMasterSettings } from './services/masterSettings';
import { SkinId, SKIN_OPTIONS, loadSkin, saveSkin, applySkinToDocument } from './services/skinSettings';
import { audioEngine } from './services/audioService';
import { ALL_MIDI_INPUTS } from './services/MidiService';
import { logger } from './services/logger';
import { useToast } from './hooks/useToast';
import { useVocoder } from './hooks/useVocoder';
import { useProjectState } from './hooks/useProjectState';

const MIDI_OUTPUT_OPTIONS = [{ value: '', label: 'Ningún (Desactivado)' }];
const MIDI_INPUT_OPTIONS = [{ value: ALL_MIDI_INPUTS, label: 'Todas as entradas' }, { value: '', label: 'Ningún (Desactivado)' }];

const loadMasterSettings = (): MasterEffectsParams => {
  try {
    const saved = localStorage.getItem(MASTER_STORAGE_KEY);
    return parseMasterSettings(saved ? JSON.parse(saved) : null);
  } catch (error) {
    logger.error('Failed to load master settings:', error);
    return parseMasterSettings(null);
  }
};

const App: React.FC = () => {
  const { toast, showToast, dismissToast } = useToast();
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentStep, setCurrentStep] = useState<number | null>(null);
  const [selectedInstrumentId, setSelectedInstrumentId] = useState<string | null>(null);
  const [masterVolume, setMasterVolume] = useState<number>(0.7);
  const [masterParams, setMasterParams] = useState<MasterEffectsParams>(loadMasterSettings);
  const [skin, setSkin] = useState<SkinId>(loadSkin);
  const [isSongModeActive, setIsSongModeActive] = useState<boolean>(false);

  useEffect(() => {
    applySkinToDocument(skin);
    saveSkin(skin);
  }, [skin]);
  const [currentSongStep, setCurrentSongStep] = useState<number | null>(null);

  useEffect(() => {
    audioEngine.updateMasterParams(masterParams);
    const timeoutId = window.setTimeout(() => {
      try {
        localStorage.setItem(MASTER_STORAGE_KEY, serializeMasterSettings(masterParams));
      } catch (error) {
        logger.error('Failed to save master settings:', error);
      }
    }, 300);
    return () => clearTimeout(timeoutId);
  }, [masterParams]);

  const handleMasterParamChange = useCallback(<K extends keyof MasterEffectsParams>(
    param: K,
    value: MasterEffectsParams[K]
  ) => {
    setMasterParams(prev => {
      const next = { ...prev, [param]: value };
      audioEngine.updateMasterParams(next);
      return next;
    });
  }, []);

  const handleProjectImported = useCallback(() => {
    setIsSongModeActive(false);
  }, []);

  const {
    timeSignature,
    setTimeSignature,
    patterns,
    selectedPatternIndex,
    setSelectedPatternIndex,
    activePattern,
    clipboard,
    instrumentClipboard,
    songSequence,
    isSongLooping,
    isLoaded,
    handleTempoChange,
    handleSwingChange,
    handleTimeSignatureChange,
    handleStepClick,
    handleStepVelocityWheel,
    handleClearStep,
    handleMuteToggle,
    handleSoloToggle,
    handleParamChange,
    handleVolumeChange,
    handleInstrumentAction,
    handleSavePattern,
    handleCopyPattern,
    handlePastePattern,
    handleExportPatterns,
    handleImportPatterns,
    handleToggleSongLoop,
    handleSongStepClick,
    handleClearSong,
    handleBasslineParamChange,
    handleBasslineNoteClick,
    handleBasslineVelocityWheel,
    handleClearBasslineStep,
    handleBasslineControlToggle,
    applyGeneratedPattern,
    applyGeneratedSong,
    resetProject,
  } = useProjectState(showToast, handleProjectImported);

  const {
    vocoderParams,
    pcKeyboardBase,
    handleVocoderParamChange,
    resetVocoder,
    startMicVisualizer,
    stopMicVisualizer,
  } = useVocoder(showToast);

  const { tempo, swing, instruments, bassline: basslinePattern } = activePattern;

  const loadPatternState = useCallback((patternIndex: number, songStepIndex: number | null = null) => {
    const patternToLoad = patterns[patternIndex];
    if (!patternToLoad) return;

    setSelectedPatternIndex(patternIndex);
    setCurrentSongStep(songStepIndex);
    setTimeSignature(patternToLoad.timeSignature);
    setCurrentStep(null);
  }, [patterns, setSelectedPatternIndex, setTimeSignature]);

  const sequencerEngineRef = useRef<SequencerEngine | null>(null);
  if (sequencerEngineRef.current === null) {
    sequencerEngineRef.current = new SequencerEngine();
  }
  const sequencerEngine = sequencerEngineRef.current;

  useEffect(() => {
    sequencerEngine.setCallbacks({
      onStepChange: setCurrentStep,
      onSongStepChange: setCurrentSongStep,
      onPatternChange: (patternIndex) => {
        loadPatternState(patternIndex);
      },
      onPlaybackEnd: () => setIsPlaying(false),
      onTimeSignatureChange: setTimeSignature,
    });
  }, [sequencerEngine, loadPatternState, setTimeSignature]);

  useEffect(() => {
    sequencerEngine.setPatterns(patterns);
  }, [sequencerEngine, patterns]);

  useEffect(() => {
    sequencerEngine.setSongSequence(songSequence);
  }, [sequencerEngine, songSequence]);

  useEffect(() => {
    sequencerEngine.setSongLooping(isSongLooping);
  }, [sequencerEngine, isSongLooping]);

  useEffect(() => {
    sequencerEngine.setSongMode(isSongModeActive);
  }, [sequencerEngine, isSongModeActive]);

  // Sync selected pattern to engine when stopped
  useEffect(() => {
    if (!isPlaying && patterns[selectedPatternIndex]) {
      sequencerEngine.loadPattern(selectedPatternIndex);
    }
  }, [isPlaying, selectedPatternIndex, patterns, sequencerEngine]);

  // Sync live edits (mutes, steps, params) to engine during playback
  useEffect(() => {
    if (isPlaying && activePattern) {
      sequencerEngine.reloadCurrentPattern(activePattern);
      sequencerEngine.updateTempo(tempo);
      sequencerEngine.updateSwing(swing);
    }
  }, [isPlaying, activePattern, tempo, swing, sequencerEngine]);

  const handlePlayToggle = useCallback(async () => {
    if (!isLoaded) return;
    try {
      await sequencerEngine.togglePlayback(tempo, swing);
      setIsPlaying(sequencerEngine.isPlayingState());
    } catch (error) {
      logger.error('Failed to toggle playback:', error);
      setIsPlaying(false);
      showToast('Erro ao iniciar o motor de audio.', 'error');
    }
  }, [isLoaded, sequencerEngine, tempo, swing, showToast]);

  const handleMasterVolumeChange = useCallback((value: number) => {
    setMasterVolume(value);
    audioEngine.setMasterVolume(value);
  }, []);

  const handleInstrumentSelect = useCallback(
    (id: string) => setSelectedInstrumentId(prev => prev === id ? null : id),
    []
  );

  const handleLoadPattern = useCallback((index: number) => {
    if (isPlaying) {
      sequencerEngine.loadPattern(index);
    }
    setSelectedPatternIndex(index);
    setIsSongModeActive(false);
  }, [isPlaying, sequencerEngine, setSelectedPatternIndex]);

  const handleToggleSongMode = useCallback(() => {
    if (isPlaying) {
      sequencerEngine.stop();
      setIsPlaying(false);
    }
    setIsSongModeActive(prev => !prev);
  }, [isPlaying, sequencerEngine]);

  const handleReset = useCallback(() => {
    if (isPlaying) {
      sequencerEngine.stop();
      setIsPlaying(false);
    }
    resetProject();
    resetVocoder();
    const defaultMaster = { ...INITIAL_MASTER_PARAMS };
    setMasterParams(defaultMaster);
    audioEngine.updateMasterParams(defaultMaster);
    localStorage.removeItem(MASTER_STORAGE_KEY);
    setIsSongModeActive(false);
    showToast('Estado da aplicación restablecido aos valores por defecto.', 'info');
  }, [isPlaying, sequencerEngine, resetProject, resetVocoder, showToast]);

  const handleMidiOutputChange = useCallback((outputName: string) => {
    sequencerEngine.setMidiOutput(outputName);
  }, [sequencerEngine]);

  const handleMidiInputChange = useCallback((inputName: string) => {
    audioEngine.setMidiInput(inputName);
  }, []);

  const handleApplyGeneratedPattern = useCallback((pattern: Pattern, master?: MasterEffectsParams) => {
    applyGeneratedPattern(pattern);
    if (master) {
      setMasterParams(master);
      audioEngine.updateMasterParams(master);
    }
    setIsSongModeActive(false);
  }, [applyGeneratedPattern]);

  const handleApplyGeneratedSong = useCallback((project: ProjectData, master?: MasterEffectsParams) => {
    if (isPlaying) {
      sequencerEngine.stop();
      setIsPlaying(false);
    }
    applyGeneratedSong(project);
    if (master) {
      setMasterParams(master);
      audioEngine.updateMasterParams(master);
    }
    setIsSongModeActive(true);
  }, [isPlaying, sequencerEngine, applyGeneratedSong]);

  const getMasterLevel = useCallback(() => audioEngine.getMasterLevel(), []);

  return (
    <div className="app-shell bg-gray-900 text-white min-h-screen flex flex-col items-center justify-start p-4 font-sans">
      <div className="w-full max-w-7xl mx-auto space-y-6">
        <header className="flex flex-col md:flex-row items-center justify-between gap-4 pb-2 border-b border-gray-800">
          <div className="text-center md:text-left">
            <h1 className="text-4xl md:text-5xl font-bold text-yellow-400 tracking-tight">O Grove Son</h1>
            <p className="text-gray-400 mt-1">Unha caixa de ritmos con liña de baixo e vocoder</p>
          </div>
          <div className="flex items-center gap-2 bg-gray-900/70 border border-gray-700 rounded-lg px-3 py-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-gray-400">Aspecto</span>
            <div className="flex gap-1" role="group" aria-label="Selector de aspecto">
              {SKIN_OPTIONS.map(option => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setSkin(option.id)}
                  aria-pressed={skin === option.id}
                  className={`px-3 py-1 text-xs font-semibold rounded-sm transition-colors ${
                    skin === option.id
                      ? 'bg-yellow-500 text-gray-900'
                      : 'bg-gray-700 text-gray-200 hover:bg-gray-600'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        </header>
        <main className="space-y-6 flex flex-col items-center">
          <TransportControls
            isPlaying={isPlaying}
            onPlayToggle={handlePlayToggle}
            tempo={tempo}
            onTempoChange={handleTempoChange}
            swing={swing}
            onSwingChange={handleSwingChange}
            timeSignature={timeSignature}
            onTimeSignatureChange={handleTimeSignatureChange}
            masterVolume={masterVolume}
            onMasterVolumeChange={handleMasterVolumeChange}
            skin={skin}
            getMasterLevel={getMasterLevel}
          />
          <div className="flex flex-col md:flex-row gap-4">
            <MidiPortSelector id="midi-output" label="Saída MIDI" fixedOptions={MIDI_OUTPUT_OPTIONS} onSelect={handleMidiOutputChange} subscribePorts={audioEngine.subscribeMidiOutputs} />
            <MidiPortSelector id="midi-input" label="Entrada MIDI" fixedOptions={MIDI_INPUT_OPTIONS} onSelect={handleMidiInputChange} subscribePorts={audioEngine.subscribeMidiInputs} />
          </div>
          <PatternControls
            patterns={patterns}
            selectedPatternIndex={selectedPatternIndex}
            onLoad={handleLoadPattern}
            onSave={handleSavePattern}
            onExport={handleExportPatterns}
            onImport={handleImportPatterns}
            onCopy={handleCopyPattern}
            onPaste={handlePastePattern}
            isClipboardEmpty={clipboard === null}
            isPlaying={isPlaying}
            onReset={handleReset}
          />
          <SongSequencer
            sequence={songSequence}
            isActive={isSongModeActive}
            isLooping={isSongLooping}
            currentStep={currentSongStep}
            onToggle={handleToggleSongMode}
            onToggleLoop={handleToggleSongLoop}
            onStepClick={handleSongStepClick}
            onClear={handleClearSong}
          />

          {isLoaded && (
            <>
              <Sequencer
                instruments={instruments}
                currentStep={currentStep}
                selectedInstrumentId={selectedInstrumentId}
                timeSignature={timeSignature}
                onStepClick={handleStepClick}
                onStepVelocityWheel={handleStepVelocityWheel}
                onStepClear={handleClearStep}
                onInstrumentSelect={handleInstrumentSelect}
                onMuteToggle={handleMuteToggle}
                onSoloToggle={handleSoloToggle}
                onParamChange={handleParamChange}
                onVolumeChange={handleVolumeChange}
                onInstrumentAction={handleInstrumentAction}
                isInstrumentPasteDisabled={instrumentClipboard === null}
                skin={skin}
              />
              {basslinePattern && (
                <BasslineSequencer
                  basslinePattern={basslinePattern}
                  currentStep={currentStep}
                  timeSignature={timeSignature}
                  onNoteClick={handleBasslineNoteClick}
                  onVelocityWheel={handleBasslineVelocityWheel}
                  onStepClear={handleClearBasslineStep}
                  onParamChange={handleBasslineParamChange}
                  onControlToggle={handleBasslineControlToggle}
                  skin={skin}
                />
              )}
              <MasterControls
                params={masterParams}
                onParamChange={handleMasterParamChange}
              />
              <VocoderControls
                params={vocoderParams}
                onParamChange={handleVocoderParamChange}
                pcKeyboardBase={pcKeyboardBase}
                startVisualizer={startMicVisualizer}
                stopVisualizer={stopMicVisualizer}
              />
              <AiGeneratorControls
                currentTimeSignature={timeSignature}
                onApplyPattern={handleApplyGeneratedPattern}
                onApplySong={handleApplyGeneratedSong}
                onNotify={showToast}
              />
            </>
          )}
        </main>

        <footer className="text-center text-gray-500 text-sm">
          <p>Síntese de son impulsada pola Web Audio API.</p>
        </footer>
      </div>
      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
};

export default App;
