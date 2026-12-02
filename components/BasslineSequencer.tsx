import React, { useRef, useEffect } from 'react';
import { BasslinePattern, BasslineParams, BasslineStep, Waveform, TimeSignature } from '../types';
import { BASSLINE_NOTES, WAVEFORMS, WAVEFORM_LABELS, BASSLINE_PARAM_DEFINITIONS } from '../constants';
import { getBasslineVelocityStyle, velocityToPercent } from '../services/velocity';
import type { SkinId } from '../services/skinSettings';
import ParamSlider from './ParamSlider';
import ToggleSwitch from './ToggleSwitch';

interface BasslineSequencerProps {
    basslinePattern: BasslinePattern;
    currentStep: number | null;
    timeSignature: TimeSignature;
    onNoteClick: (stepIndex: number, note: number) => void;
    onVelocityWheel: (stepIndex: number, note: number, deltaY: number) => void;
    onStepClear: (stepIndex: number) => void;
    onParamChange: (param: keyof BasslineParams, value: number | Waveform | boolean) => void;
    onControlToggle: (stepIndex: number, control: 'slide' | 'tie') => void;
    skin?: SkinId;
}

const SYNTH_PARAMS: (keyof typeof BASSLINE_PARAM_DEFINITIONS)[] = ['cutoff', 'resonance', 'envelopeAmount', 'decay', 'accent'];
const CHANNEL_PARAMS: (keyof typeof BASSLINE_PARAM_DEFINITIONS)[] = ['volume', 'reverbSend', 'delaySend', 'flangerSend'];

const BasslineParamsPanel: React.FC<{
    params: BasslineParams;
    onParamChange: (param: keyof BasslineParams, value: number | Waveform | boolean) => void;
}> = React.memo(({ params, onParamChange }) => (
    <div className="flex flex-col gap-y-4 w-52 shrink-0">
        <div className={`transition-opacity ${params.enabled ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}>
            <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Síntese</h4>
            <div className="flex flex-col space-y-4">
                <div>
                    <label className="text-xs text-gray-400 font-medium mb-1 block">Forma de onda</label>
                    <div className="flex gap-1">
                        {WAVEFORMS.map(wf => (
                            <button key={wf} onClick={() => onParamChange('waveform', wf)} className={`text-xs font-semibold flex-1 py-1 rounded-sm transition-colors ${params.waveform === wf ? 'bg-yellow-500 text-gray-900' : 'bg-gray-700 hover:bg-gray-600'}`}>
                                {WAVEFORM_LABELS[wf]}
                            </button>
                        ))}
                    </div>
                </div>

                {SYNTH_PARAMS.map(key => (
                    <ParamSlider
                        key={key}
                        id={`bass-${key}`}
                        {...BASSLINE_PARAM_DEFINITIONS[key]}
                        value={params[key]}
                        onChange={(value) => onParamChange(key, value)}
                    />
                ))}
            </div>
        </div>
        <div className={`transition-opacity ${params.enabled ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}>
            <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Canle</h4>
            <div className="grid grid-cols-2 gap-x-4 gap-y-4">
                {CHANNEL_PARAMS.map(key => (
                    <ParamSlider
                        key={key}
                        id={`bass-${key}`}
                        {...BASSLINE_PARAM_DEFINITIONS[key]}
                        value={params[key]}
                        onChange={(value) => onParamChange(key, value)}
                    />
                ))}
            </div>
        </div>
    </div>
));

const BasslineStepColumn: React.FC<{
    step: BasslineStep;
    stepIndex: number;
    isCurrent: boolean;
    skin: SkinId;
    onNoteClick: (stepIndex: number, note: number) => void;
    onStepClear: (stepIndex: number) => void;
    onControlToggle: (stepIndex: number, control: 'slide' | 'tie') => void;
}> = React.memo(({ step, stepIndex, isCurrent, skin, onNoteClick, onStepClear, onControlToggle }) => {
    const handleContextMenu = (event: React.MouseEvent) => {
        event.preventDefault();
        onStepClear(stepIndex);
    };

    return (
        <div className="flex-1 min-w-0">
            <div className="flex flex-col gap-px">
                {BASSLINE_NOTES.map(({ note, isBlack }) => {
                    const isActive = step.note === note && step.velocity > 0;
                    const volumePercent = isActive ? velocityToPercent(step.velocity) : 0;
                    return (
                        <button
                            key={note}
                            data-bass-step={stepIndex}
                            data-bass-note={note}
                            onClick={() => onNoteClick(stepIndex, note)}
                            onContextMenu={handleContextMenu}
                            style={isActive ? getBasslineVelocityStyle(step.velocity, skin) : undefined}
                            title={`${volumePercent}%`}
                            className={`w-full h-5 rounded-xs border transition-all duration-100 
                                ${isCurrent ? 'ring-2 ring-white z-10' : ''}
                                ${isActive ? '' : `${isBlack ? 'bg-gray-800/60' : 'bg-gray-700/50'} border-gray-600/50 hover:bg-gray-600`}
                            `}
                            aria-label={`Paso ${stepIndex + 1}, Nota ${note}, Volume ${volumePercent}%`}
                        />
                    );
                })}
            </div>
            <div className="mt-2">
                <button
                    onClick={() => onControlToggle(stepIndex, 'slide')}
                    className={`w-full h-5 text-xs font-bold rounded-sm border transition-colors ${step.slide ? 'bg-orange-600 text-white border-orange-500' : 'bg-gray-800 text-gray-500 border-gray-700 hover:bg-gray-700'}`}
                    aria-pressed={step.slide}
                    title="Alternar Slide"
                >
                    SL
                </button>
            </div>
            <div className="mt-1">
                <button
                    onClick={() => onControlToggle(stepIndex, 'tie')}
                    className={`w-full h-5 text-xs font-bold rounded-sm border transition-colors ${step.tie ? 'bg-green-600 text-white border-green-500' : 'bg-gray-800 text-gray-500 border-gray-700 hover:bg-gray-700'}`}
                    aria-pressed={step.tie}
                    title="Alternar Tie"
                >
                    TIE
                </button>
            </div>
        </div>
    );
});

const BasslineSequencer: React.FC<BasslineSequencerProps> = React.memo(({
    basslinePattern,
    currentStep,
    timeSignature,
    onNoteClick,
    onVelocityWheel,
    onStepClear,
    onParamChange,
    onControlToggle,
    skin = 'classic',
}) => {
    const { sequence, params } = basslinePattern;
    const beatsPerMeasure = timeSignature[0];
    const gridRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const el = gridRef.current;
        if (!el) return;
        const handleWheel = (e: WheelEvent) => {
            const cell = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-bass-step]');
            if (!cell) return;
            e.preventDefault();
            if (e.deltaY === 0) return;
            const stepIndex = Number(cell.dataset.bassStep);
            const note = Number(cell.dataset.bassNote);
            if (Number.isInteger(stepIndex) && Number.isInteger(note)) {
                onVelocityWheel(stepIndex, note, e.deltaY);
            }
        };
        el.addEventListener('wheel', handleWheel, { passive: false });
        return () => el.removeEventListener('wheel', handleWheel);
    }, [onVelocityWheel]);

    return (
        <div className="bg-gray-900/50 p-4 rounded-lg border border-gray-700 shadow-inner w-full">
            {/* Component Header */}
            <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-4">
                    <h4 className="text-sm font-bold text-gray-400 uppercase tracking-wider">Liña de baixo</h4>
                    <ToggleSwitch
                        checked={params.enabled}
                        onChange={() => onParamChange('enabled', !params.enabled)}
                        ariaLabel="Alternar liña de baixo"
                    />
                </div>
            </div>

            <div className="flex flex-col md:flex-row gap-4">
                <BasslineParamsPanel params={params} onParamChange={onParamChange} />

                {/* Sequencer Grid */}
                <div className="grow flex overflow-x-auto pb-2">
                    {/* Piano Keys */}
                    <div className="flex flex-col gap-px sticky left-0 z-20 bg-gray-900/80 pr-2">
                        {BASSLINE_NOTES.map(({ name, isBlack }) => (
                            <div key={name} className={`h-5 flex items-center justify-end pr-2 text-xs font-mono rounded-l-xs w-8 ${isBlack ? 'bg-gray-800 text-white' : 'bg-gray-600 text-gray-200'}`}>
                                {name}
                            </div>
                        ))}
                        <div className="h-5 mt-2"></div>
                        <div className="h-5 mt-1"></div>
                    </div>

                    <div ref={gridRef} className="grow flex items-stretch gap-1">
                        {sequence.map((step, stepIndex) => {
                            const isBeatSeparator = stepIndex > 0 && stepIndex % beatsPerMeasure === 0;
                            return (
                                <React.Fragment key={stepIndex}>
                                    {isBeatSeparator && <div className="w-1.5 shrink-0" />}
                                    <BasslineStepColumn
                                        step={step}
                                        stepIndex={stepIndex}
                                        isCurrent={currentStep === stepIndex}
                                        skin={skin}
                                        onNoteClick={onNoteClick}
                                        onStepClear={onStepClear}
                                        onControlToggle={onControlToggle}
                                    />
                                </React.Fragment>
                            );
                        })}
                    </div>
                </div>
            </div>
        </div>
    );
});

export default BasslineSequencer;