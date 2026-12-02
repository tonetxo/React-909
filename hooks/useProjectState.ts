import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Velocity,
  InstrumentParams,
  Pattern,
  ProjectData,
  BasslineParams,
  Waveform,
  TimeSignature,
} from '../types';
import {
  NUM_PATTERNS,
  SONG_STEPS,
  stepsFromTimeSig,
  resizeSequence,
  emptyBasslineStep,
  createDefaultPattern,
  createDefaultProject,
  parseProjectData,
  serializeProject,
} from '../services/projectIO';
import { ToastType } from '../components/Toast';
import { logger } from '../services/logger';
import { applyWheelVelocityDelta, DEFAULT_STEP_VELOCITY } from '../services/velocity';

const PROJECT_STORAGE_KEY = 'gemini-groove-project';
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export const useProjectState = (
  showToast: (message: string, type?: ToastType) => void,
  onProjectImported?: () => void
) => {
  const [timeSignature, setTimeSignature] = useState<TimeSignature>([4, 4]);
  const [patterns, setPatterns] = useState<(Pattern | null)[]>(() => createDefaultProject().patterns);
  const [selectedPatternIndex, setSelectedPatternIndex] = useState<number>(0);
  const [clipboard, setClipboard] = useState<Pattern | null>(null);
  const [instrumentClipboard, setInstrumentClipboard] = useState<Velocity[] | null>(null);

  const [songSequence, setSongSequence] = useState<(number | null)[]>(() => Array(SONG_STEPS).fill(null));
  const [isSongLooping, setIsSongLooping] = useState<boolean>(false);
  const [isLoaded, setIsLoaded] = useState<boolean>(false);

  const saveTimeoutRef = useRef<number | null>(null);
  const onProjectImportedRef = useRef(onProjectImported);
  onProjectImportedRef.current = onProjectImported;

  const activePattern = patterns[selectedPatternIndex] ?? createDefaultPattern(timeSignature);

  const saveProject = useCallback((
    patternsToSave: (Pattern | null)[],
    songSeqToSave: (number | null)[],
    isLoopingToSave: boolean
  ) => {
    try {
      const projectData: ProjectData = {
        patterns: patternsToSave,
        song: { sequence: songSeqToSave, isLooping: isLoopingToSave },
      };
      localStorage.setItem(PROJECT_STORAGE_KEY, serializeProject(projectData));
    } catch (error) {
      logger.error('Failed to save project to localStorage:', error);
      showToast('Non se puido gardar o proxecto no navegador.', 'error');
    }
  }, [showToast]);

  const applyProject = useCallback((project: ProjectData, patternIndex: number) => {
    setPatterns(project.patterns);
    setSongSequence(project.song.sequence);
    setIsSongLooping(project.song.isLooping);
    const pattern = project.patterns[patternIndex];
    if (pattern) setTimeSignature(pattern.timeSignature);
  }, []);

  useEffect(() => {
    try {
      const savedProject = localStorage.getItem(PROJECT_STORAGE_KEY);
      if (savedProject) {
        applyProject(parseProjectData(JSON.parse(savedProject)), selectedPatternIndex);
      }
    } catch (error) {
      logger.error('Failed to load project, using defaults:', error);
      showToast('Erro ao cargar o proxecto gardado; usando valores por defecto.', 'error');
    } finally {
      setIsLoaded(true);
    }
  }, []);

  // Autosave project changes
  useEffect(() => {
    if (!isLoaded) return;
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }
    saveTimeoutRef.current = window.setTimeout(() => {
      saveProject(patterns, songSequence, isSongLooping);
    }, 1000);
    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
    };
  }, [patterns, songSequence, isSongLooping, isLoaded, saveProject]);

  const updateCurrentPattern = useCallback((updater: (pattern: Pattern) => Pattern) => {
    setPatterns(prevPatterns => {
      const newPatterns = [...prevPatterns];
      const currentPattern = newPatterns[selectedPatternIndex] ?? createDefaultPattern(timeSignature);
      newPatterns[selectedPatternIndex] = updater(currentPattern);
      return newPatterns;
    });
  }, [selectedPatternIndex, timeSignature]);

  const handleTempoChange = useCallback(
    (newTempo: number) => updateCurrentPattern(p => ({ ...p, tempo: newTempo })),
    [updateCurrentPattern]
  );

  const handleSwingChange = useCallback(
    (newSwing: number) => updateCurrentPattern(p => ({ ...p, swing: newSwing })),
    [updateCurrentPattern]
  );

  const handleTimeSignatureChange = useCallback((newTimeSignature: TimeSignature) => {
    setTimeSignature(newTimeSignature);
    const newSteps = stepsFromTimeSig(newTimeSignature);
    updateCurrentPattern(p => ({
      ...p,
      timeSignature: newTimeSignature,
      instruments: p.instruments.map(inst => ({
        ...inst,
        sequence: resizeSequence(inst.sequence, newSteps, () => 0 as Velocity),
      })),
      bassline: p.bassline
        ? { ...p.bassline, sequence: resizeSequence(p.bassline.sequence, newSteps, emptyBasslineStep) }
        : null,
    }));
  }, [updateCurrentPattern]);

  const handleStepClick = useCallback((instrumentIndex: number, stepIndex: number) => {
    updateCurrentPattern(p => ({
      ...p,
      instruments: p.instruments.map((inst, idx) =>
        idx !== instrumentIndex
          ? inst
          : {
            ...inst,
            sequence: inst.sequence.map((v, sIdx) =>
              sIdx === stepIndex ? (v > 0 ? 0 : DEFAULT_STEP_VELOCITY) : v
            ),
          }
      ),
    }));
  }, [updateCurrentPattern]);

  const handleStepVelocityWheel = useCallback((instrumentIndex: number, stepIndex: number, deltaY: number) => {
    updateCurrentPattern(p => ({
      ...p,
      instruments: p.instruments.map((inst, idx) =>
        idx !== instrumentIndex
          ? inst
          : {
            ...inst,
            sequence: inst.sequence.map((v, sIdx) =>
              sIdx === stepIndex ? applyWheelVelocityDelta(v, deltaY) : v
            ),
          }
      ),
    }));
  }, [updateCurrentPattern]);

  const handleClearStep = useCallback((instrumentIndex: number, stepIndex: number) => {
    updateCurrentPattern(p => ({
      ...p,
      instruments: p.instruments.map((inst, idx) =>
        idx !== instrumentIndex
          ? inst
          : {
            ...inst,
            sequence: inst.sequence.map((v, sIdx) => (sIdx === stepIndex ? (0 as Velocity) : v)),
          }
      ),
    }));
  }, [updateCurrentPattern]);

  const handleMuteToggle = useCallback(
    (id: string) => updateCurrentPattern(p => ({
      ...p,
      instruments: p.instruments.map(i => i.id === id ? { ...i, isMuted: !i.isMuted } : i),
    })),
    [updateCurrentPattern]
  );

  const handleSoloToggle = useCallback(
    (id: string) => updateCurrentPattern(p => ({
      ...p,
      instruments: p.instruments.map(i => i.id === id ? { ...i, isSolo: !i.isSolo } : i),
    })),
    [updateCurrentPattern]
  );

  const handleParamChange = useCallback(
    (id: string, param: keyof InstrumentParams, value: number) => updateCurrentPattern(p => ({
      ...p,
      instruments: p.instruments.map(i => i.id === id ? { ...i, params: { ...i.params, [param]: value } } : i),
    })),
    [updateCurrentPattern]
  );

  const handleVolumeChange = useCallback(
    (id: string, value: number) => updateCurrentPattern(p => ({
      ...p,
      instruments: p.instruments.map(i => i.id === id ? { ...i, volume: value } : i),
    })),
    [updateCurrentPattern]
  );

  const handleInstrumentAction = useCallback((id: string, action: 'copy' | 'paste' | 'clear') => {
    switch (action) {
      case 'copy': {
        const instrument = activePattern.instruments.find(inst => inst.id === id);
        if (instrument) {
          setInstrumentClipboard(instrument.sequence);
        }
        break;
      }
      case 'paste':
        if (instrumentClipboard) {
          updateCurrentPattern(p => ({
            ...p,
            instruments: p.instruments.map(inst => inst.id === id
              ? { ...inst, sequence: resizeSequence([...instrumentClipboard], inst.sequence.length, () => 0 as Velocity) }
              : inst),
          }));
        }
        break;
      case 'clear':
        updateCurrentPattern(p => ({
          ...p,
          instruments: p.instruments.map(inst =>
            inst.id === id ? { ...inst, sequence: Array(inst.sequence.length).fill(0) as Velocity[] } : inst
          ),
        }));
        break;
    }
  }, [activePattern, instrumentClipboard, updateCurrentPattern]);

  const handleSavePattern = useCallback(() => {
    saveProject(patterns, songSequence, isSongLooping);
  }, [patterns, songSequence, isSongLooping, saveProject]);

  const handleCopyPattern = useCallback(() => setClipboard(activePattern), [activePattern]);

  const handlePastePattern = useCallback(() => {
    if (clipboard) {
      updateCurrentPattern(() => JSON.parse(JSON.stringify(clipboard)));
      setTimeSignature(clipboard.timeSignature);
    }
  }, [clipboard, updateCurrentPattern]);

  const handleExportPatterns = useCallback(() => {
    const projectData: ProjectData = { patterns, song: { sequence: songSequence, isLooping: isSongLooping } };
    const blob = new Blob([serializeProject(projectData, true)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `gemini-groove-project-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  }, [patterns, songSequence, isSongLooping]);

  const handleImportPatterns = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      showToast('Erro ao importar o proxecto: o ficheiro supera o límite de 5 MB.', 'error');
      input.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const projectData = parseProjectData(JSON.parse(e.target?.result as string));
        applyProject(projectData, 0);
        setSelectedPatternIndex(0);
        onProjectImportedRef.current?.();
        showToast('Proxecto importado correctamente.', 'success');
      } catch (error) {
        showToast(`Erro ao importar o proxecto: ${error instanceof Error ? error.message : 'Erro descoñecido'}`, 'error');
      } finally {
        input.value = '';
      }
    };
    reader.onerror = () => {
      showToast('Erro ao importar o proxecto: non se puido ler o ficheiro.', 'error');
      input.value = '';
    };
    reader.readAsText(file);
  }, [applyProject, showToast]);

  const handleToggleSongLoop = useCallback(() => {
    const newLoopingState = !isSongLooping;
    setIsSongLooping(newLoopingState);
    saveProject(patterns, songSequence, newLoopingState);
  }, [isSongLooping, patterns, songSequence, saveProject]);

  const handleSongStepClick = useCallback((stepIndex: number) => {
    setSongSequence(prevSequence => {
      const newSequence = [...prevSequence];
      const currentValue = newSequence[stepIndex];
      let nextValue: number | null = null;
      if (currentValue === null) {
        nextValue = 0;
      } else if (currentValue < NUM_PATTERNS - 1) {
        nextValue = currentValue + 1;
      }
      newSequence[stepIndex] = nextValue;
      return newSequence;
    });
  }, []);

  const handleClearSong = useCallback(() => {
    setSongSequence(Array(SONG_STEPS).fill(null));
  }, []);

  const handleBasslineParamChange = useCallback((param: keyof BasslineParams, value: number | Waveform | boolean) => {
    updateCurrentPattern(p => p.bassline
      ? { ...p, bassline: { ...p.bassline, params: { ...p.bassline.params, [param]: value } } }
      : p);
  }, [updateCurrentPattern]);

  const handleBasslineNoteClick = useCallback((stepIndex: number, note: number) => {
    updateCurrentPattern(p => {
      if (!p.bassline) return p;
      const newSequence = p.bassline.sequence.map((step, idx) => {
        if (idx !== stepIndex) return step;
        if (step.note === note && step.velocity > 0) {
          return { ...step, note: null, velocity: 0 };
        }
        return {
          ...step,
          note,
          velocity: step.velocity > 0 ? step.velocity : DEFAULT_STEP_VELOCITY,
        };
      });
      return { ...p, bassline: { ...p.bassline, sequence: newSequence } };
    });
  }, [updateCurrentPattern]);

  const handleBasslineVelocityWheel = useCallback((stepIndex: number, note: number, deltaY: number) => {
    updateCurrentPattern(p => {
      if (!p.bassline) return p;
      const newSequence = p.bassline.sequence.map((step, idx) => {
        if (idx !== stepIndex) return step;
        if (step.note === note) {
          const next = applyWheelVelocityDelta(step.velocity, deltaY);
          return next <= 0 ? { ...step, note: null, velocity: 0 } : { ...step, velocity: next };
        }
        if (deltaY < 0) {
          const next = applyWheelVelocityDelta(0, deltaY);
          return { ...step, note, velocity: next };
        }
        return step;
      });
      return { ...p, bassline: { ...p.bassline, sequence: newSequence } };
    });
  }, [updateCurrentPattern]);

  const handleClearBasslineStep = useCallback((stepIndex: number) => {
    updateCurrentPattern(p => {
      if (!p.bassline) return p;
      const newSequence = p.bassline.sequence.map((step, idx) =>
        idx === stepIndex ? { ...step, note: null, velocity: 0 as Velocity } : step
      );
      return { ...p, bassline: { ...p.bassline, sequence: newSequence } };
    });
  }, [updateCurrentPattern]);

  const handleBasslineControlToggle = useCallback((stepIndex: number, control: 'slide' | 'tie') => {
    updateCurrentPattern(p => {
      if (!p.bassline) return p;
      const newSequence = p.bassline.sequence.map((step, idx) =>
        idx === stepIndex ? { ...step, [control]: !step[control] } : step
      );
      return { ...p, bassline: { ...p.bassline, sequence: newSequence } };
    });
  }, [updateCurrentPattern]);

  const applyGeneratedPattern = useCallback((pattern: Pattern) => {
    updateCurrentPattern(() => pattern);
    setTimeSignature(pattern.timeSignature);
  }, [updateCurrentPattern]);

  const applyGeneratedSong = useCallback((project: ProjectData) => {
    applyProject(project, 0);
    setSelectedPatternIndex(0);
  }, [applyProject]);

  const resetProject = useCallback(() => {
    applyProject(createDefaultProject(), 0);
    setSelectedPatternIndex(0);
    setClipboard(null);
    localStorage.removeItem(PROJECT_STORAGE_KEY);
  }, [applyProject]);

  return {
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
  };
};
