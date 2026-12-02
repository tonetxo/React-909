import { useState, useEffect, useRef, useCallback } from 'react';
import { VocoderParams } from '../types';
import { INITIAL_VOCODER_PARAMS, SYNTH_PITCH_MIN, SYNTH_PITCH_MAX, MAX_SYNTH_VOICES } from '../constants';
import { audioEngine } from '../services/audioService';
import { VOCODER_STORAGE_KEY, parseVocoderSettings, serializeVocoderSettings } from '../services/vocoderSettings';
import { HeldNotes, fitToRange, pcKeyToNote, velocityToGain, DEFAULT_VELOCITY, PC_OCTAVE_DOWN, PC_OCTAVE_UP } from '../services/noteInput';
import { ToastType } from '../components/Toast';
import { logger } from '../services/logger';

const DEFAULT_PC_KEYBOARD_BASE = 48; // the A key plays C3

const loadVocoderSettings = (): VocoderParams => {
  try {
    const saved = localStorage.getItem(VOCODER_STORAGE_KEY);
    return parseVocoderSettings(saved ? JSON.parse(saved) : null);
  } catch (error) {
    logger.error('Failed to load vocoder settings:', error);
    return parseVocoderSettings(null);
  }
};

export const useVocoder = (showToast: (message: string, type?: ToastType) => void) => {
  const [vocoderParams, setVocoderParams] = useState<VocoderParams>(loadVocoderSettings);
  const [pcKeyboardBase, setPcKeyboardBase] = useState<number>(DEFAULT_PC_KEYBOARD_BASE);
  // Latest vocoder params for note input listeners, which live outside React's render cycle
  const vocoderParamsRef = useRef(vocoderParams);
  vocoderParamsRef.current = vocoderParams;

  // Save vocoder settings (debounced: sliders fire many changes)
  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      try {
        localStorage.setItem(VOCODER_STORAGE_KEY, serializeVocoderSettings(vocoderParams));
      } catch (error) {
        logger.error('Failed to save vocoder settings:', error);
        showToast('Non se puideron gardar os axustes do vocoder.', 'error');
      }
    }, 300);
    return () => clearTimeout(timeoutId);
  }, [vocoderParams, showToast]);

  // Apply initial vocoder params on mount
  useEffect(() => {
    audioEngine.updateVocoderParams(vocoderParams);
  }, []);

  const setSynthPitch = useCallback((note: number) => {
    const synthPitch = fitToRange(note, SYNTH_PITCH_MIN, SYNTH_PITCH_MAX);
    if (vocoderParamsRef.current.synthPitch === synthPitch) return;
    const newParams = { ...vocoderParamsRef.current, synthPitch };
    vocoderParamsRef.current = newParams;
    setVocoderParams(newParams);
    audioEngine.updateVocoderParams(newParams);
  }, []);

  // Held note keys from MIDI and the PC keyboard together
  const heldNotesRef = useRef(new HeldNotes());
  const noteVelocitiesRef = useRef(new Map<number, number>());
  const lastVelocityRef = useRef(DEFAULT_VELOCITY);

  const updateSynthVoices = useCallback(() => {
    const params = vocoderParamsRef.current;
    const held = heldNotesRef.current.latest(params.poly ? MAX_SYNTH_VOICES : 1);
    const notes = held.length > 0 ? held : [params.synthPitch];
    const velocities = held.length > 0
      ? held.map(note => noteVelocitiesRef.current.get(note) ?? DEFAULT_VELOCITY)
      : [lastVelocityRef.current];
    audioEngine.setSynthNotes(
      notes.map(note => fitToRange(note, SYNTH_PITCH_MIN, SYNTH_PITCH_MAX)),
      params.poly ? 0 : params.glide,
      velocities.map(velocity => velocityToGain(velocity, params.velocitySensitivity)),
    );
    audioEngine.setNoteKeyHeld(held.length > 0);
  }, []);

  const handleNoteKey = useCallback((note: number, on: boolean, velocity: number) => {
    const held = heldNotesRef.current;
    if (on) {
      noteVelocitiesRef.current.set(note, velocity);
      lastVelocityRef.current = velocity;
    } else {
      noteVelocitiesRef.current.delete(note);
    }
    const current = on ? held.press(note) : held.release(note);
    if (current !== null) setSynthPitch(current);
    updateSynthVoices();
  }, [setSynthPitch, updateSynthVoices]);

  useEffect(() => audioEngine.subscribeMidiNotes(({ note, on, velocity }) => handleNoteKey(note, on, velocity)), [handleNoteKey]);

  useEffect(() => {
    updateSynthVoices();
  }, [vocoderParams.synthPitch, vocoderParams.poly, vocoderParams.velocitySensitivity, updateSynthVoices]);

  const pcKeyboardBaseRef = useRef(pcKeyboardBase);
  pcKeyboardBaseRef.current = pcKeyboardBase;

  useEffect(() => {
    const pressed = new Map<string, number>();
    const isTyping = (target: EventTarget | null) =>
      target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName));

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      if (e.code === PC_OCTAVE_DOWN || e.code === PC_OCTAVE_UP) {
        const step = e.code === PC_OCTAVE_UP ? 12 : -12;
        setPcKeyboardBase(base => Math.min(Math.max(base + step, SYNTH_PITCH_MIN), SYNTH_PITCH_MAX - 12));
        return;
      }
      const note = pcKeyToNote(e.code, pcKeyboardBaseRef.current);
      if (note === undefined) return;
      pressed.set(e.code, note);
      handleNoteKey(note, true, DEFAULT_VELOCITY);
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      const note = pressed.get(e.code);
      if (note === undefined) return;
      pressed.delete(e.code);
      handleNoteKey(note, false, 0);
    };
    const handleBlur = () => {
      pressed.forEach(note => handleNoteKey(note, false, 0));
      pressed.clear();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, [handleNoteKey]);

  const handleVocoderParamChange = useCallback((param: keyof VocoderParams, value: string | number | boolean) => {
    const newParams = { ...vocoderParamsRef.current, [param]: value } as VocoderParams;
    vocoderParamsRef.current = newParams;
    setVocoderParams(newParams);
    audioEngine.updateVocoderParams(newParams);

    if (param === 'enabled') {
      audioEngine.toggleVocoder(value as boolean).catch((error) => {
        logger.error('Failed to toggle vocoder:', error);
        setVocoderParams(prev => {
          const reverted = { ...prev, enabled: false };
          vocoderParamsRef.current = reverted;
          return reverted;
        });
        showToast('Non se puido activar o vocoder (comproba o permiso do micrófono).', 'error');
      });
    }
  }, [showToast]);

  const resetVocoder = useCallback(() => {
    const defaultVocoderParams = { ...INITIAL_VOCODER_PARAMS };
    vocoderParamsRef.current = defaultVocoderParams;
    setVocoderParams(defaultVocoderParams);
    audioEngine.updateVocoderParams(defaultVocoderParams);
    audioEngine.toggleVocoder(false).catch(() => {});
    localStorage.removeItem(VOCODER_STORAGE_KEY);
  }, []);

  const startMicVisualizer = useCallback((canvas: HTMLCanvasElement) => audioEngine.startMicVisualizer(canvas), []);
  const stopMicVisualizer = useCallback(() => audioEngine.stopMicVisualizer(), []);

  return {
    vocoderParams,
    pcKeyboardBase,
    handleVocoderParamChange,
    resetVocoder,
    startMicVisualizer,
    stopMicVisualizer,
  };
};
