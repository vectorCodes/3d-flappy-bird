import { BIRD_KINDS, type BirdKind } from './birds';

export const QUALITIES = ['low', 'medium', 'high'] as const;
export const TIMES = ['cycle', 'morning', 'afternoon', 'evening', 'night'] as const;
export type Quality = (typeof QUALITIES)[number];
export type TimeChoice = (typeof TIMES)[number];

export interface Settings {
  quality: Quality;
  motionBlur: boolean;
  sound: boolean;
  timeOfDay: TimeChoice;
  showFps: boolean;
  bird: BirdKind;
}

const KEY = 'settings';
const oneOf = <T extends string>(list: readonly T[], value: unknown): T | undefined => list.find((v) => v === value);

/** Keeps only valid saved values, so an old or damaged save can't break the game. */
export function mergeSettings(defaults: Settings, saved: unknown): Settings {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  return {
    quality: oneOf(QUALITIES, s.quality) ?? defaults.quality,
    motionBlur: typeof s.motionBlur === 'boolean' ? s.motionBlur : defaults.motionBlur,
    sound: typeof s.sound === 'boolean' ? s.sound : defaults.sound,
    timeOfDay: oneOf(TIMES, s.timeOfDay) ?? defaults.timeOfDay,
    showFps: typeof s.showFps === 'boolean' ? s.showFps : defaults.showFps,
    bird: oneOf(BIRD_KINDS, s.bird) ?? defaults.bird,
  };
}

export function loadSettings(defaults: Settings): Settings {
  try { return mergeSettings(defaults, JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return { ...defaults }; }
}

export function saveSettings(settings: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* storage blocked */ }
}
