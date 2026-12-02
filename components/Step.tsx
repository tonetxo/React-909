import React from 'react';
import { Velocity } from '../types';
import { getDrumVelocityStyle, velocityToPercent } from '../services/velocity';
import type { SkinId } from '../services/skinSettings';

interface StepProps {
  instrumentIndex: number;
  stepIndex: number;
  velocity: Velocity;
  isCurrent: boolean;
  skin?: SkinId;
  onStepClick: (instrumentIndex: number, stepIndex: number) => void;
  onStepClear: (instrumentIndex: number, stepIndex: number) => void;
}

const Step: React.FC<StepProps> = React.memo(({
  instrumentIndex,
  stepIndex,
  velocity,
  isCurrent,
  skin = 'classic',
  onStepClick,
  onStepClear,
}) => {
  const baseClasses = "w-full h-8 rounded-md border-2 transition-all duration-100 focus:outline-hidden focus:ring-2 focus:ring-offset-2 focus:ring-offset-gray-800 focus:ring-yellow-400";
  const velocityStyle = getDrumVelocityStyle(velocity, skin);
  const volumePercent = velocityToPercent(velocity);

  const activeClasses = velocity > 0
    ? "shadow-md"
    : "bg-gray-700 border-gray-600 hover:bg-gray-600";

  const currentStepClasses = isCurrent
    ? "border-white transform scale-110 ring-2 ring-white z-10"
    : "";

  return (
    <button
      data-instrument-index={instrumentIndex}
      data-step-index={stepIndex}
      onClick={() => onStepClick(instrumentIndex, stepIndex)}
      onContextMenu={(e) => {
        e.preventDefault();
        onStepClear(instrumentIndex, stepIndex);
      }}
      style={velocityStyle}
      title={`${volumePercent}%`}
      className={`${baseClasses} ${activeClasses} ${currentStepClasses}`}
      aria-pressed={velocity > 0}
      aria-label={`Paso ${stepIndex + 1}, Volume ${volumePercent}%`}
    />
  );
});

export default Step;