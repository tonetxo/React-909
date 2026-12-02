import { describe, it, expect } from 'vitest';
import { INITIAL_MASTER_PARAMS } from '../constants';
import { parseMasterSettings, serializeMasterSettings } from './masterSettings';

describe('masterSettings', () => {
  it('returns defaults for null or invalid data', () => {
    expect(parseMasterSettings(null)).toEqual(INITIAL_MASTER_PARAMS);
    expect(parseMasterSettings([])).toEqual(INITIAL_MASTER_PARAMS);
    expect(parseMasterSettings('bad')).toEqual(INITIAL_MASTER_PARAMS);
  });

  it('clamps compression, drive, and sidechain and validates booleans and sidechainTarget', () => {
    expect(
      parseMasterSettings({
        enabled: false,
        limiter: 'yes',
        compression: 5,
        drive: -2,
        sidechain: 3.5,
        sidechainTarget: 'drums',
      })
    ).toEqual({
      enabled: false,
      limiter: INITIAL_MASTER_PARAMS.limiter,
      compression: 1,
      drive: 0,
      sidechain: 1,
      sidechainTarget: INITIAL_MASTER_PARAMS.sidechainTarget,
    });
  });

  it('survives a serialize/parse round trip', () => {
    const custom = {
      enabled: true,
      compression: 0.65,
      drive: 0.4,
      limiter: false,
      sidechain: 0.75,
      sidechainTarget: 'both' as const,
    };
    expect(parseMasterSettings(JSON.parse(serializeMasterSettings(custom)))).toEqual(custom);
  });
});
