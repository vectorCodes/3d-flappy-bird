import { describe, expect, it } from 'vitest';
import { createRng } from '../src/core/rng';
import { DAY_LENGTH } from '../src/world/daylight';
import { partOfDay, Weather } from '../src/world/weather';

describe('weather', () => {
  it('suits the time of day', () => {
    const w = new Weather(createRng(1)), allowed = [['fog'], ['rain'], ['leaves'], ['rain']];
    for (let i = 0; i < 300; i++) {
      w.reset(0.03);
      w.plan.forEach((kind, part) => expect(['clear', ...allowed[part]!]).toContain(kind));
    }
  });
  it('differs from the run before, and is never clear all day', () => {
    const w = new Weather(createRng(2));
    for (let i = 0; i < 300; i++) {
      const last = w.plan.join();
      w.reset(0.03);
      expect(w.plan.join()).not.toBe(last);
      expect(w.plan.some((kind) => kind !== 'clear')).toBe(true);
    }
  });
  it('fades smoothly and stays within 0 and 1 for ten days', () => {
    const w = new Weather(createRng(3)), dt = 1 / 60;
    w.reset(0.03);
    let [fog, rain, leaves] = [w.fog, w.rain, w.leaves];
    const seen = new Set<string>();
    for (let t = 0.03 * DAY_LENGTH; t < 10 * DAY_LENGTH; t += dt) {
      w.step((t / DAY_LENGTH) % 1, dt);
      for (const [now, before] of [[w.fog, fog], [w.rain, rain], [w.leaves, leaves]] as const) {
        expect(now >= 0 && now <= 1).toBe(true);
        expect(Math.abs(now - before)).toBeLessThan(0.01);
      }
      expect(w.wet).toBeGreaterThanOrEqual(w.rain);
      [fog, rain, leaves] = [w.fog, w.rain, w.leaves];
      if (rain === 1) seen.add('rain');
      if (fog === 1) seen.add('fog');
      if (leaves === 1) seen.add('leaves');
    }
    expect(seen.size).toBe(3);
  });
  it('centres each part of the day on its light', () => {
    expect([0, 0.25, 0.5, 0.75, 0.95].map(partOfDay)).toEqual([0, 1, 2, 3, 0]);
  });
});
