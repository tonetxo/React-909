import React from 'react';

export interface ToggleSwitchProps {
  checked: boolean;
  onChange: () => void;
  id?: string;
  disabled?: boolean;
  ariaLabel?: string;
}

const ToggleSwitch: React.FC<ToggleSwitchProps> = React.memo(({
  checked,
  onChange,
  id,
  disabled = false,
  ariaLabel,
}) => (
  <button
    id={id}
    type="button"
    onClick={onChange}
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden focus:ring-2 focus:ring-yellow-500 focus:ring-offset-2 focus:ring-offset-gray-800 disabled:cursor-not-allowed ${
      checked ? 'bg-yellow-500' : 'bg-gray-600'
    }`}
  >
    <span
      aria-hidden="true"
      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
        checked ? 'translate-x-5' : 'translate-x-0'
      }`}
    />
  </button>
));

export default ToggleSwitch;
