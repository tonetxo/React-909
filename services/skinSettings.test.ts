import { describe, it, expect } from 'vitest';
import { parseSkin } from './skinSettings';

describe('skinSettings', () => {
  it('parses valid skin ids and defaults to carbon-bronze', () => {
    expect(parseSkin('classic')).toBe('classic');
    expect(parseSkin('carbon-bronze')).toBe('carbon-bronze');
    expect(parseSkin('unknown-skin')).toBe('carbon-bronze');
    expect(parseSkin(null)).toBe('carbon-bronze');
    expect(parseSkin(undefined)).toBe('carbon-bronze');
  });
});
