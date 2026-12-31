import type { Quality } from '../core/settings';

export interface QualityLevel {
  /** Most pixels drawn per screen point, per side. */
  pixelRatio: number;
  /** Share of the grass that is drawn. */
  grass: number;
  /** Share of the raindrops and falling leaves. */
  weather: number;
  shadowSize: number;
  /** Glow and light shafts. */
  effects: boolean;
}

export const QUALITY: Record<Quality, QualityLevel> = {
  low: { pixelRatio: 1, grass: 0.35, weather: 0.4, shadowSize: 1024, effects: false },
  medium: { pixelRatio: 1.25, grass: 0.65, weather: 0.7, shadowSize: 1024, effects: true },
  high: { pixelRatio: 1.5, grass: 1, weather: 1, shadowSize: 2048, effects: true },
};
