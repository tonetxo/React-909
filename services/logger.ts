export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

const LOG_WEIGHTS: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
  silent: 4,
};

const isLogLevel = (value: unknown): value is LogLevel =>
  typeof value === 'string' && value in LOG_WEIGHTS;

export const getEffectiveLevel = (): LogLevel => {
  const override = (globalThis as Record<string, unknown>).__LOG_LEVEL__;
  if (isLogLevel(override)) return override;
  const env = (import.meta as { env?: { MODE?: string; DEV?: boolean } }).env;
  if (env?.MODE === 'test') return 'error';
  if (env?.DEV) return 'debug';
  return 'warn';
};

const shouldLog = (level: Exclude<LogLevel, 'silent'>): boolean =>
  LOG_WEIGHTS[level] >= LOG_WEIGHTS[getEffectiveLevel()];

export const logger = {
  debug: (...args: unknown[]) => {
    if (shouldLog('debug')) console.debug(...args);
  },
  info: (...args: unknown[]) => {
    if (shouldLog('info')) console.info(...args);
  },
  warn: (...args: unknown[]) => {
    if (shouldLog('warn')) console.warn(...args);
  },
  error: (...args: unknown[]) => {
    if (shouldLog('error')) console.error(...args);
  },
};
