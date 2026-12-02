import React from 'react';
import { MasterEffectsParams, SidechainTarget } from '../types';
import { MASTER_PARAM_RANGES, SIDECHAIN_TARGETS } from '../constants';
import ParamSlider from './ParamSlider';
import ToggleSwitch from './ToggleSwitch';

interface MasterControlsProps {
  params: MasterEffectsParams;
  onParamChange: <K extends keyof MasterEffectsParams>(param: K, value: MasterEffectsParams[K]) => void;
}

const SIDECHAIN_TARGET_LABELS: Record<SidechainTarget, string> = {
  bass: 'Baixo',
  vocoder: 'Vocoder',
  both: 'Ambos',
};

const formatPercent = (v: number) => `${Math.round(v * 100)}%`;

const MasterControls: React.FC<MasterControlsProps> = React.memo(({ params, onParamChange }) => {
  const sidechainDisabled = !params.enabled || params.sidechain <= 0.001;

  return (
    <section className="p-4 bg-gray-900/50 rounded-lg border border-gray-700 w-full">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-4">
          <h4 className="text-sm font-bold text-gray-400 uppercase tracking-wider">Master</h4>
          <ToggleSwitch
            checked={params.enabled}
            onChange={() => onParamChange('enabled', !params.enabled)}
            ariaLabel="Alternar efectos master"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className={`flex items-center gap-1 ${sidechainDisabled ? 'opacity-50' : ''}`}
            role="group"
            aria-label="Destino do sidechain"
            title="Sinal sobre a que actúa o bombeo (ducking) do bombo"
          >
            {SIDECHAIN_TARGETS.map(target => (
              <button
                key={target}
                type="button"
                onClick={() => onParamChange('sidechainTarget', target)}
                disabled={sidechainDisabled}
                aria-pressed={params.sidechainTarget === target}
                className={`text-xs font-semibold px-2.5 py-1 rounded-sm transition-colors disabled:cursor-not-allowed ${
                  params.sidechainTarget === target
                    ? 'bg-yellow-500 text-gray-900'
                    : 'bg-gray-700 text-gray-200 hover:bg-gray-600'
                }`}
              >
                {SIDECHAIN_TARGET_LABELS[target]}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onParamChange('limiter', !params.limiter)}
            disabled={!params.enabled}
            aria-pressed={params.limiter}
            title="Limitador de seguridade (-1 dB) para evitar saturación dixital na saída"
            className={`text-xs font-semibold px-3 py-1 rounded-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
              params.limiter ? 'bg-yellow-500 text-gray-900' : 'bg-gray-700 text-gray-200 hover:bg-gray-600'
            }`}
          >
            Limitador {params.limiter ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <ParamSlider
          id="master-compression"
          label="Compresión"
          {...MASTER_PARAM_RANGES.compression}
          value={params.compression}
          onChange={(v) => onParamChange('compression', v)}
          format={formatPercent}
          disabled={!params.enabled}
        />
        <ParamSlider
          id="master-drive"
          label="Calidez (Drive)"
          {...MASTER_PARAM_RANGES.drive}
          value={params.drive}
          onChange={(v) => onParamChange('drive', v)}
          format={formatPercent}
          disabled={!params.enabled}
        />
        <ParamSlider
          id="master-sidechain"
          label="Sidechain (Kick)"
          {...MASTER_PARAM_RANGES.sidechain}
          value={params.sidechain}
          onChange={(v) => onParamChange('sidechain', v)}
          format={formatPercent}
          disabled={!params.enabled}
        />
      </div>
    </section>
  );
});

export default MasterControls;
