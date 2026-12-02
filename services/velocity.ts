import type { CSSProperties } from 'react';
import type { Velocity } from '../types';
import type { SkinId } from './skinSettings';

export const MAX_VELOCITY = 5;
export const DEFAULT_STEP_VELOCITY = 3;
export const MIN_ACTIVE_VELOCITY = 0.05;

export const applyWheelVelocityDelta = (current: number, deltaY: number): Velocity => {
  if (deltaY === 0) return current;
  const rawDelta = Math.max(-0.5, Math.min(0.5, -deltaY * 0.0025));
  const next = Math.min(MAX_VELOCITY, Math.max(0, current + rawDelta));

  if (deltaY > 0 && next < MIN_ACTIVE_VELOCITY) {
    return 0;
  }
  if (deltaY < 0 && current === 0) {
    return Math.round(Math.max(MIN_ACTIVE_VELOCITY, next) * 100) / 100;
  }
  return Math.round(next * 100) / 100;
};

export const velocityToPercent = (velocity: number): number =>
  Math.round((Math.min(MAX_VELOCITY, Math.max(0, velocity)) / MAX_VELOCITY) * 100);

export const getDrumVelocityStyle = (
  velocity: number,
  skin: SkinId = 'classic'
): CSSProperties | undefined => {
  if (velocity <= 0) return undefined;
  const t = Math.min(1, velocity / MAX_VELOCITY);
  const pct = Math.round(t * 100);
  if (skin === 'carbon-bronze') {
    const hue = Math.round(38 - t * 22);
    const sat = Math.round(44 + t * 12);
    const lightness = Math.round(60 - t * 22);
    return {
      backgroundImage: `linear-gradient(to top, hsl(${hue} ${sat}% ${lightness}%) ${pct}%, rgba(22, 25, 29, 0.92) ${pct}%)`,
      borderColor: `hsl(${hue} ${sat}% ${Math.min(72, lightness + 10)}%)`,
    };
  }
  const hue = Math.round(54 - t * 54);
  const lightness = Math.round(76 - t * 26);
  return {
    backgroundImage: `linear-gradient(to top, hsl(${hue} 92% ${lightness}%) ${pct}%, rgba(55, 65, 81, 0.85) ${pct}%)`,
    borderColor: `hsl(${hue} 90% ${Math.min(85, lightness + 10)}%)`,
  };
};

export const getBasslineVelocityStyle = (
  velocity: number,
  skin: SkinId = 'classic'
): CSSProperties | undefined => {
  if (velocity <= 0) return undefined;
  const t = Math.min(1, velocity / MAX_VELOCITY);
  const pct = Math.round(t * 100);
  if (skin === 'carbon-bronze') {
    const hue = Math.round(204 + t * 10);
    const sat = Math.round(26 + t * 8);
    const lightness = Math.round(56 - t * 18);
    return {
      backgroundImage: `linear-gradient(to top, hsl(${hue} ${sat}% ${lightness}%) ${pct}%, rgba(18, 21, 25, 0.92) ${pct}%)`,
      borderColor: `hsl(${hue} ${sat}% ${Math.min(70, lightness + 10)}%)`,
    };
  }
  const hue = Math.round(199 + t * 25);
  const lightness = Math.round(74 - t * 32);
  return {
    backgroundImage: `linear-gradient(to top, hsl(${hue} 85% ${lightness}%) ${pct}%, rgba(31, 41, 55, 0.85) ${pct}%)`,
    borderColor: `hsl(${hue} 85% ${Math.min(85, lightness + 10)}%)`,
  };
};
