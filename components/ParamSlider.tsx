import React from 'react';

export interface ParamSliderProps {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
  format?: (value: number) => string;
  disabled?: boolean;
}

const defaultFormat = (v: number) => v.toFixed(2);

const ParamSlider: React.FC<ParamSliderProps> = React.memo(({
  id,
  label,
  min,
  max,
  step,
  value,
  onChange,
  format = defaultFormat,
  disabled = false,
}) => (
  <div className={`flex flex-col ${disabled ? 'opacity-50' : ''}`}>
    <div className="flex justify-between items-center mb-1">
      <label htmlFor={id} className="text-xs text-gray-400 font-medium">
        {label}
      </label>
      <span className="text-xs font-mono bg-gray-700 text-white px-1.5 py-0.5 rounded-sm">
        {format(value)}
      </span>
    </div>
    <input
      type="range"
      id={id}
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="w-full accent-yellow-500 h-1.5 disabled:cursor-not-allowed"
      disabled={disabled}
    />
  </div>
));

export default ParamSlider;
