import { smoothstep } from '../core/noise';
import type { PlaceMix } from './places';

export type WeatherKind = 'clear' | 'fog' | 'rain' | 'leaves';

/** What each part of the day may bring, and how likely. Otherwise it's clear. */
const CHANCES: readonly (readonly [WeatherKind, number])[] = [
  ['fog', 0.5], // morning
  ['rain', 0.45], // afternoon
  ['leaves', 0.5], // evening
  ['rain', 0.35], // night
];
/** Seconds for weather to come or go, and for wet stone to dry. */
export const FADE = 5, DRYING = 14;

/** What the sky really does, once the place has had its say. All 0 to 1. */
export interface Sky { fog: number; rain: number; snowfall: number; leaves: number; petals: number; wet: number; overcast: number }

/** It snows where it would rain among the snowy pines, never rains in the desert, and leaves or petals fall where they should. */
export function skyOver(w: { fog: number; rain: number; leaves: number; wet: number }, place: PlaceMix, out: Sky): Sky {
  const mild = 1 - place.snow - place.desert;
  out.fog = w.fog * (1 - 0.7 * place.desert);
  out.rain = w.rain * mild;
  out.wet = w.wet * mild;
  out.snowfall = place.snow * (0.4 + 0.6 * w.rain);
  out.leaves = Math.max(w.leaves, 0.6 * place.autumn) * mild * (1 - place.blossom);
  out.petals = 0.85 * place.blossom;
  out.overcast = Math.max(out.rain, place.snow * (0.25 + 0.5 * w.rain));
  return out;
}

/** 0 morning, 1 afternoon, 2 evening, 3 night, each centred on its time of day. */
export const partOfDay = (time: number): number => Math.floor(((time + 0.125) % 1) * 4);

const approach = (value: number, target: number, step: number) =>
  value < target ? Math.min(value + step, target) : Math.max(value - step, target);

/** Decides the weather and fades it in and out. It only affects looks and sound, never the flight. */
export class Weather {
  /** The weather for the four parts of this day. */
  plan: WeatherKind[] = [];
  /** How wet everything is: follows the rain, but dries slowly. */
  wet = 0;
  private part = 0;
  private readonly level = { fog: 0, rain: 0, leaves: 0 };

  constructor(private readonly random: () => number = Math.random) { this.draw(); }

  get fog(): number { return smoothstep(0, 1, this.level.fog); }
  get rain(): number { return smoothstep(0, 1, this.level.rain); }
  get leaves(): number { return smoothstep(0, 1, this.level.leaves); }

  /** A new run gets a different mix from the last one, never clear all day, and already under way when it starts. */
  reset(time: number): void {
    this.draw();
    this.part = partOfDay(time);
    this.wet = 0;
    this.step(time, FADE);
  }

  step(time: number, dt: number): void {
    const part = partOfDay(time);
    if (part !== this.part && part === 0) this.draw();
    this.part = part;
    const now = this.plan[part];
    for (const kind of ['fog', 'rain', 'leaves'] as const) this.level[kind] = approach(this.level[kind], now === kind ? 1 : 0, dt / FADE);
    this.wet = this.rain > this.wet ? this.rain : approach(this.wet, this.rain, dt / DRYING);
  }

  private draw(): void {
    const last = this.plan.join();
    do this.plan = CHANCES.map(([kind, chance]) => (this.random() < chance ? kind : 'clear'));
    while (this.plan.join() === last || this.plan.every((kind) => kind === 'clear'));
  }
}
