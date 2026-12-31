import { describe, expect, it } from 'vitest';
import { lightAt, SUNRISE, SUNSET, type Light } from '../src/world/daylight';

const COLORS = ['beam', 'ambient', 'zenith', 'horizon', 'haze', 'glare'] as const;
const change = (a: Light, b: Light) =>
  Math.max(...COLORS.flatMap((k) => a[k].map((v, i) => Math.abs(v - b[k][i]!))), Math.abs(a.night - b.night));

describe('lightAt', () => {
  it('never jumps, including from the end of one day to the start of the next', () => {
    const step = 1 / 7200; // one frame of a two-minute day
    for (let i = 0; i < 7200; i++) expect(change(lightAt(i * step), lightAt((i + 1) * step))).toBeLessThan(0.02);
  });

  it('only swaps sun and moon while the beam is dark', () => {
    for (let i = 0; i < 7200; i++) {
      const a = lightAt(i / 7200), b = lightAt((i + 1) / 7200);
      const turn = Math.hypot(...a.direction.map((v, k) => v - b.direction[k]!));
      if (turn > 0.02) expect(Math.max(...a.beam, ...b.beam)).toBeLessThan(0.02);
    }
    for (const t of [SUNSET, SUNRISE]) expect(Math.max(...lightAt(t).beam)).toBeLessThan(0.01);
  });

  it('goes morning, afternoon, evening, night', () => {
    expect(lightAt(0.25).direction[1]).toBeGreaterThan(lightAt(0).direction[1]);
    const evening = lightAt(0.49);
    expect(evening.beam[0] / evening.beam[2]).toBeGreaterThan(4);
    expect(lightAt(0.75).night).toBe(1);
    expect(lightAt(0.25).night).toBe(0);
    expect(lightAt(1.25)).toEqual(lightAt(0.25));
  });

  it('never gets too dark to see the pipes', () => {
    for (let t = 0; t < 1; t += 0.001) expect(Math.max(...lightAt(t).ambient)).toBeGreaterThan(0.3);
  });
});
