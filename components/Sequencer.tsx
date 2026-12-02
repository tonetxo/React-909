import React, { useRef, useEffect } from 'react';
import { Instrument, InstrumentParams, Velocity, TimeSignature } from '../types';
import type { SkinId } from '../services/skinSettings';
import Step from './Step';
import InstrumentControls from './InstrumentControls';
import ParameterControls from './ParameterControls';

interface SequencerProps {
  instruments: Instrument[];
  currentStep: number | null;
  selectedInstrumentId: string | null;
  timeSignature: TimeSignature;
  onStepClick: (instrumentIndex: number, stepIndex: number) => void;
  onStepVelocityWheel: (instrumentIndex: number, stepIndex: number, deltaY: number) => void;
  onStepClear: (instrumentIndex: number, stepIndex: number) => void;
  onInstrumentSelect: (instrumentId: string) => void;
  onMuteToggle: (instrumentId: string) => void;
  onSoloToggle: (instrumentId: string) => void;
  onParamChange: (instrumentId: string, param: keyof InstrumentParams, value: number) => void;
  onVolumeChange: (instrumentId: string, value: number) => void;
  onInstrumentAction: (instrumentId: string, action: 'copy' | 'paste' | 'clear') => void;
  isInstrumentPasteDisabled: boolean;
  skin?: SkinId;
}

const Sequencer: React.FC<SequencerProps> = React.memo(({
  instruments,
  currentStep,
  selectedInstrumentId,
  timeSignature,
  onStepClick,
  onStepVelocityWheel,
  onStepClear,
  onInstrumentSelect,
  onMuteToggle,
  onSoloToggle,
  onParamChange,
  onVolumeChange,
  onInstrumentAction,
  isInstrumentPasteDisabled,
  skin = 'classic',
}) => {
  const beatsPerMeasure = timeSignature[0];
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      const cell = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-step-index]');
      if (!cell) return;
      e.preventDefault();
      if (e.deltaY === 0) return;
      const instrumentIndex = Number(cell.dataset.instrumentIndex);
      const stepIndex = Number(cell.dataset.stepIndex);
      if (Number.isInteger(instrumentIndex) && Number.isInteger(stepIndex)) {
        onStepVelocityWheel(instrumentIndex, stepIndex, e.deltaY);
      }
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [onStepVelocityWheel]);

  return (
    <div ref={gridRef} className="bg-gray-900/50 p-4 rounded-lg border border-gray-700 shadow-inner w-full">
      <div className="flex flex-col gap-y-1">
        {instruments.map((instrument, instrumentIndex) => (
          <div key={instrument.id}>
            <div className="flex">
              <InstrumentControls
                instrument={instrument}
                isSelected={selectedInstrumentId === instrument.id}
                onSelect={onInstrumentSelect}
                onMuteToggle={onMuteToggle}
                onSoloToggle={onSoloToggle}
                onAction={onInstrumentAction}
                isPasteDisabled={isInstrumentPasteDisabled}
              />
              <div className="flex items-center gap-1 ml-2 grow">
                {instrument.sequence.map((velocity, stepIndex) => {
                  const isBeatSeparator = stepIndex > 0 && stepIndex % beatsPerMeasure === 0;
                  return (
                    <React.Fragment key={stepIndex}>
                      {isBeatSeparator && <div className="w-2" />}
                      <Step
                        instrumentIndex={instrumentIndex}
                        stepIndex={stepIndex}
                        velocity={velocity as Velocity}
                        isCurrent={currentStep === stepIndex}
                        skin={skin}
                        onStepClick={onStepClick}
                        onStepClear={onStepClear}
                      />
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
            {selectedInstrumentId === instrument.id && (
              <ParameterControls
                instrument={instrument}
                onParamChange={onParamChange}
                onVolumeChange={onVolumeChange}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
});

export default Sequencer;