import { describe, it, expect } from 'vitest';
import {
  MAX_VELOCITY,
  MIN_ACTIVE_VELOCITY,
  applyWheelVelocityDelta,
  velocityToPercent,
  getDrumVelocityStyle,
  getBasslineVelocityStyle,
} from './velocity';

describe('applyWheelVelocityDelta', () => {
  it('returns current velocity unchanged when deltaY is 0', () => {
    expect(applyWheelVelocityDelta(2.35, 0)).toBe(2.35);
    expect(applyWheelVelocityDelta(0, 0)).toBe(0);
  });

  it('activates a muted cell smoothly on scroll up and supports fine trackpad deltas', () => {
    const first = applyWheelVelocityDelta(0, -10);
    expect(first).toBe(MIN_ACTIVE_VELOCITY);

    const notch = applyWheelVelocityDelta(0, -100);
    expect(notch).toBe(0.25);

    const fine = applyWheelVelocityDelta(1.5, -4);
    expect(fine).toBe(1.51);
  });

  it('clamps to [MIN_ACTIVE_VELOCITY..MAX_VELOCITY] and snaps to 0 on scroll down', () => {
    expect(applyWheelVelocityDelta(4.9, -1000)).toBe(MAX_VELOCITY);
    expect(applyWheelVelocityDelta(0.1, 30)).toBe(0);
    expect(applyWheelVelocityDelta(0, 100)).toBe(0);
  });
});

describe('velocityToPercent', () => {
  it('converts 0..5 velocities to clamped 0..100 percentages', () => {
    expect(velocityToPercent(-1)).toBe(0);
    expect(velocityToPercent(0)).toBe(0);
    expect(velocityToPercent(2.5)).toBe(50);
    expect(velocityToPercent(3)).toBe(60);
    expect(velocityToPercent(5)).toBe(100);
    expect(velocityToPercent(9)).toBe(100);
  });
});

describe('velocity style helpers', () => {
  it('returns undefined when velocity <= 0 and continuous gradient styles when active', () => {
    expect(getDrumVelocityStyle(0)).toBeUndefined();
    expect(getBasslineVelocityStyle(0)).toBeUndefined();

    const drumLow = getDrumVelocityStyle(1)!;
    const drumHigh = getDrumVelocityStyle(5)!;
    expect(drumLow.backgroundImage).toContain('20%');
    expect(drumHigh.backgroundImage).toContain('100%');
    expect(drumLow.borderColor).not.toBe(drumHigh.borderColor);

    const bassMid = getBasslineVelocityStyle(2.5)!;
    expect(bassMid.backgroundImage).toContain('50%');
    expect(bassMid.borderColor).toBeDefined();

    const carbonDrum = getDrumVelocityStyle(3, 'carbon-bronze')!;
    const carbonBass = getBasslineVelocityStyle(3, 'carbon-bronze')!;
    expect(carbonDrum.backgroundImage).not.toBe(getDrumVelocityStyle(3, 'classic')!.backgroundImage);
    expect(carbonBass.backgroundImage).not.toBe(getBasslineVelocityStyle(3, 'classic')!.backgroundImage);
  });
});
