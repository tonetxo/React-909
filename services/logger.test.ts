import { describe, it, expect, vi, afterEach } from 'vitest';
import { logger, getEffectiveLevel, LogLevel } from './logger';

const globalObj = globalThis as Record<string, unknown>;
const originalLogLevel = globalObj.__LOG_LEVEL__;

const setLevel = (level: LogLevel | undefined) => {
  if (level === undefined) {
    delete globalObj.__LOG_LEVEL__;
  } else {
    globalObj.__LOG_LEVEL__ = level;
  }
};

describe('logger', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    if (originalLogLevel === undefined) {
      delete globalObj.__LOG_LEVEL__;
    } else {
      globalObj.__LOG_LEVEL__ = originalLogLevel;
    }
  });

  it('defaults to error in test mode and respects __LOG_LEVEL__ overrides', () => {
    setLevel(undefined);
    expect(getEffectiveLevel()).toBe('error');
    setLevel('debug');
    expect(getEffectiveLevel()).toBe('debug');
  });

  it('logs all levels when set to debug', () => {
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    setLevel('debug');
    logger.debug('d');
    logger.info('i');
    logger.warn('w');
    logger.error('e');

    expect(debugSpy).toHaveBeenCalledWith('d');
    expect(infoSpy).toHaveBeenCalledWith('i');
    expect(warnSpy).toHaveBeenCalledWith('w');
    expect(errorSpy).toHaveBeenCalledWith('e');
  });

  it('filters debug and info when set to warn', () => {
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    setLevel('warn');
    logger.debug('d');
    logger.info('i');
    logger.warn('w');
    logger.error('e');

    expect(debugSpy).not.toHaveBeenCalled();
    expect(infoSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith('w');
    expect(errorSpy).toHaveBeenCalledWith('e');
  });

  it('filters everything except error when set to error', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    setLevel('error');
    logger.warn('w');
    logger.error('e');

    expect(warnSpy).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledWith('e');
  });

  it('suppresses all logs when set to silent', () => {
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    setLevel('silent');
    logger.debug('d');
    logger.info('i');
    logger.warn('w');
    logger.error('e');

    expect(debugSpy).not.toHaveBeenCalled();
    expect(infoSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
