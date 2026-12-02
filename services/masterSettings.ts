import { MasterEffectsParams, SidechainTarget } from '../types';
import { INITIAL_MASTER_PARAMS, MASTER_PARAM_RANGES, SIDECHAIN_TARGETS } from '../constants';

export const MASTER_STORAGE_KEY = 'o-grove-son-master';

const clamp = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

export const parseMasterSettings = (data: unknown): MasterEffectsParams => {
  const params: MasterEffectsParams = { ...INITIAL_MASTER_PARAMS };
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return params;
  const stored = data as Record<string, unknown>;

  if (typeof stored.enabled === 'boolean') params.enabled = stored.enabled;
  if (typeof stored.limiter === 'boolean') params.limiter = stored.limiter;
  params.compression = clamp(
    stored.compression,
    MASTER_PARAM_RANGES.compression.min,
    MASTER_PARAM_RANGES.compression.max,
    params.compression
  );
  params.drive = clamp(
    stored.drive,
    MASTER_PARAM_RANGES.drive.min,
    MASTER_PARAM_RANGES.drive.max,
    params.drive
  );
  params.sidechain = clamp(
    stored.sidechain,
    MASTER_PARAM_RANGES.sidechain.min,
    MASTER_PARAM_RANGES.sidechain.max,
    params.sidechain
  );
  if (SIDECHAIN_TARGETS.includes(stored.sidechainTarget as SidechainTarget)) {
    params.sidechainTarget = stored.sidechainTarget as SidechainTarget;
  }
  return params;
};

export const serializeMasterSettings = (params: MasterEffectsParams): string =>
  JSON.stringify(params);
