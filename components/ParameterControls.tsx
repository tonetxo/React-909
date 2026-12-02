import React from 'react';
import { Instrument, InstrumentParams } from '../types';
import { VOLUME_PARAM_DEFINITION } from '../constants';
import ParamSlider from './ParamSlider';

interface ParameterControlsProps {
    instrument: Instrument;
    onParamChange: (instrumentId: string, param: keyof InstrumentParams, value: number) => void;
    onVolumeChange: (instrumentId: string, value: number) => void;
}

const CHANNEL_PARAM_KEYS: Array<keyof InstrumentParams> = ['reverbSend', 'delaySend', 'flangerSend'];

const ParameterControls: React.FC<ParameterControlsProps> = React.memo(({ instrument, onParamChange, onVolumeChange }) => {
    const allParamKeys = Object.keys(instrument.paramDefinitions) as Array<keyof InstrumentParams>;
    const synthParamKeys = allParamKeys.filter(k => !CHANNEL_PARAM_KEYS.includes(k));

    return (
        <div className="bg-gray-800/80 mt-1 p-3 rounded-md border border-gray-700">
            <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Síntese</h4>
            <div className="grid grid-cols-2 gap-x-6 gap-y-2">
                {synthParamKeys.map((paramKey) => {
                    const def = instrument.paramDefinitions[paramKey];
                    if (!def) return null;
                    // Only render slider if the parameter actually exists and is defined for this instrument
                    const paramValue = instrument.params[paramKey];
                    if (typeof paramValue === 'undefined') return null;

                    return (
                        <ParamSlider
                            key={paramKey}
                            id={`${instrument.id}-${String(paramKey)}`}
                            {...def}
                            value={paramValue as number}
                            onChange={(value) => onParamChange(instrument.id, paramKey, value)}
                        />
                    );
                })}
            </div>

            <hr className="border-gray-700 my-3" />

            <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">Canle</h4>
            <div className="grid grid-cols-3 gap-x-4 gap-y-2">
                <ParamSlider
                    id={`${instrument.id}-volume`}
                    {...VOLUME_PARAM_DEFINITION}
                    value={instrument.volume}
                    onChange={(value) => onVolumeChange(instrument.id, value)}
                />

                {CHANNEL_PARAM_KEYS.map((paramKey) => {
                    const def = instrument.paramDefinitions[paramKey];
                    if (!def) return null;

                    return (
                        <ParamSlider
                            key={paramKey}
                            id={`${instrument.id}-${String(paramKey)}`}
                            {...def}
                            value={instrument.params[paramKey] as number}
                            onChange={(value) => onParamChange(instrument.id, paramKey, value)}
                        />
                    );
                })}
            </div>
        </div>
    );
});

export default ParameterControls;