import { smoothstep } from '../core/noise';
import type { PlaceMix } from './places';

type Rgb = readonly [number, number, number];

/** Everything about the light at one moment. Colours are linear and may exceed 1. */
export interface Light {
  /** Direction to the sun or moon. */
  direction: Rgb;
  /** Colour and strength of its light. */
  beam: Rgb;
  /** Tint of the light arriving from the rest of the sky. */
  ambient: Rgb;
  zenith: Rgb;
  horizon: Rgb;
  haze: Rgb;
  /** Haze when looking towards the sun or moon. */
  glare: Rgb;
  /** 0 by day, 1 at night: stars, moon and fireflies. */
  night: number;
}
interface Key extends Light { at: number }

/** Seconds for a full day: 30 seconds each for morning, afternoon, evening and night. */
export const DAY_LENGTH = 120;
/** The sun hands over to the moon here, and back again; the beam is dark at both moments. */
export const SUNSET = 0.62, SUNRISE = 0.93;

const MORNING: Light = {
  direction: [-0.8, 0.36, -0.5], beam: [3.9, 2.95, 1.95], ambient: [0.95, 0.88, 0.86],
  zenith: [0.13, 0.27, 0.52], horizon: [0.72, 0.6, 0.48], haze: [0.5, 0.53, 0.53], glare: [1.15, 0.78, 0.42], night: 0,
};
const NIGHT: Light = {
  direction: [-0.4, 0.3, -0.86], beam: [0.46, 0.64, 1.08], ambient: [0.2, 0.28, 0.5],
  zenith: [0.006, 0.013, 0.045], horizon: [0.035, 0.065, 0.13], haze: [0.04, 0.07, 0.125], glare: [0.12, 0.17, 0.27], night: 1,
};
const DAWN: Omit<Light, 'direction'> = {
  beam: [0, 0, 0], ambient: [0.34, 0.36, 0.52], zenith: [0.035, 0.07, 0.2], horizon: [0.42, 0.25, 0.24],
  haze: [0.19, 0.19, 0.25], glare: [0.5, 0.26, 0.2], night: 0.25,
};
const DUSK: Omit<Light, 'direction'> = {
  beam: [0, 0, 0], ambient: [0.33, 0.33, 0.5], zenith: [0.03, 0.04, 0.14], horizon: [0.34, 0.15, 0.2],
  haze: [0.15, 0.13, 0.21], glare: [0.45, 0.17, 0.15], night: 0.3,
};

const KEYS: Key[] = [
  { at: 0, ...MORNING },
  { // afternoon
    at: 0.25, direction: [-0.4, 0.84, -0.36], beam: [4.5, 3.95, 3.15], ambient: [1, 1, 1],
    zenith: [0.1, 0.27, 0.64], horizon: [0.5, 0.68, 0.8], haze: [0.42, 0.56, 0.62], glare: [0.95, 0.8, 0.52], night: 0,
  },
  { // evening
    at: 0.49, direction: [0.6, 0.27, -0.75], beam: [4.3, 1.75, 0.6], ambient: [0.78, 0.6, 0.64],
    zenith: [0.11, 0.13, 0.33], horizon: [1.05, 0.42, 0.17], haze: [0.48, 0.34, 0.34], glare: [1.6, 0.6, 0.18], night: 0,
  },
  { at: SUNSET - 1e-6, direction: [0.64, 0.02, -0.77], ...DUSK },
  { at: SUNSET, direction: [-0.66, 0.14, -0.74], ...DUSK },
  { at: 0.7, ...NIGHT },
  { at: 0.86, ...NIGHT, direction: [0.12, 0.34, -0.93] },
  { at: SUNRISE - 1e-6, direction: [0.36, 0.26, -0.9], ...DAWN },
  { at: SUNRISE, direction: [-0.82, 0.04, -0.57], ...DAWN },
  { at: 1, ...MORNING },
];

const blend = (a: Rgb, b: Rgb, t: number): Rgb =>
  [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** The light at a time of day: 0 morning, 0.25 afternoon, 0.5 evening, 0.75 night, 1 morning again. */
export function lightAt(time: number): Light {
  const t = ((time % 1) + 1) % 1;
  let i = 1;
  while (KEYS[i]!.at <= t) i++;
  const a = KEYS[i - 1]!, b = KEYS[i]!;
  const k = smoothstep(a.at, b.at, t);
  // The sun and moon glide steadily; colours ease, so each part of the day lingers a little.
  const d = blend(a.direction, b.direction, (t - a.at) / (b.at - a.at));
  const length = Math.hypot(...d);
  return {
    direction: [d[0] / length, d[1] / length, d[2] / length],
    beam: blend(a.beam, b.beam, k), ambient: blend(a.ambient, b.ambient, k),
    zenith: blend(a.zenith, b.zenith, k), horizon: blend(a.horizon, b.horizon, k),
    haze: blend(a.haze, b.haze, k), glare: blend(a.glare, b.glare, k), night: a.night + (b.night - a.night) * k,
  };
}

const grey = (c: Rgb, amount: number, level = 1): Rgb => {
  const l = (c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15) * level;
  return blend(c, [l * 0.95, l, l * 1.07], amount);
};
const times = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];

/** Fog softens the sun; rain dims and greys everything, but lifts the shade so that nights stay readable. */
export function underWeather(light: Light, fog: number, rain: number): Light {
  return {
    ...light,
    beam: times(grey(light.beam, rain * 0.6), 1 - rain * 0.62 - fog * 0.4),
    ambient: times(grey(light.ambient, rain * 0.5), 1 + rain * 0.3 * light.night + fog * 0.1),
    zenith: grey(light.zenith, rain * 0.85, 1.15),
    horizon: grey(light.horizon, rain * 0.8, 0.8),
    haze: times(grey(light.haze, rain * 0.75, 0.85), 1 + fog * 0.12),
    glare: grey(light.glare, rain * 0.9, 0.5),
  };
}

/** The air of each place: golden in autumn, crisp in snow, dusty in the desert, rosy among blossom. */
export function inPlace(light: Light, p: PlaceMix): Light {
  const tint = (c: Rgb, autumn: Rgb, snow: Rgb, desert: Rgb, blossom: Rgb): Rgb => {
    const k = (i: 0 | 1 | 2) => 1 + (autumn[i] - 1) * p.autumn + (snow[i] - 1) * p.snow + (desert[i] - 1) * p.desert + (blossom[i] - 1) * p.blossom;
    return [c[0] * k(0), c[1] * k(1), c[2] * k(2)];
  };
  return {
    ...light,
    beam: tint(light.beam, [1.03, 0.97, 0.86], [0.9, 0.95, 1.08], [1.08, 1, 0.86], [1.02, 0.97, 0.98]),
    ambient: tint(light.ambient, [1.05, 0.98, 0.9], [0.92, 0.98, 1.1], [1.1, 0.98, 0.86], [1.06, 0.97, 1.03]),
    horizon: tint(light.horizon, [1.15, 0.97, 0.78], [1, 1.04, 1.12], [1.3, 1, 0.72], [1.18, 0.95, 1.03]),
    haze: tint(light.haze, [1.18, 0.98, 0.76], [1.12, 1.14, 1.2], [1.45, 1.02, 0.66], [1.2, 0.95, 1.02]),
  };
}
