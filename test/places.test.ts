import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/game/config';
import { createRng } from '../src/core/rng';
import { Sim } from '../src/game/sim';
import { amountOf, borderAfter, mixAt, pickStart, placeOf, PLACES, STAY, visitAt } from '../src/world/places';

describe('places', () => {
  it('changes on time in real flight, for ten places', () => {
    const sim = new Sim(5);
    sim.press();
    for (let step = 1; step <= (10 * STAY) / CONFIG.step; step++) {
      const p = sim.pipes.find((q) => q.s + CONFIG.lipRadius + CONFIG.birdRadius > sim.s)!;
      sim.y = p.gapY; // a perfect pilot
      sim.vy = 0;
      sim.step();
      if (step % Math.round(STAY / CONFIG.step) === 0) {
        const visit = Math.round((step * CONFIG.step) / STAY);
        expect(Math.abs(sim.s - borderAfter(visit - 1))).toBeLessThan(0.5);
      }
    }
    expect(sim.phase).toBe('playing');
  });
  it('visits valley, autumn, snow, desert and blossom, then starts again', () => {
    const seen = Array.from({ length: 6 }, (_, i) => placeOf(visitAt(i ? borderAfter(i - 1) + 60 : 0)).kind);
    expect(seen).toEqual(['valley', 'autumn', 'snow', 'desert', 'blossom', 'valley']);
  });
  it('starts in every place once in each five runs, never the same twice running', () => {
    const random = createRng(4), starts: string[] = [];
    for (let i = 0; i < 500; i++) { pickStart(random); starts.push(placeOf(0).kind); }
    for (let i = 0; i < 500; i += 5) expect(new Set(starts.slice(i, i + 5)).size).toBe(5);
    starts.forEach((kind, i) => expect(kind).not.toBe(starts[i - 1]));
    while (placeOf(0).kind !== 'valley') pickStart(random);
  });
  it('blends without jumps, and the shares always add up to one', () => {
    let last = PLACES.map(() => -1);
    for (let s = -200; s < borderAfter(6); s += 0.5) {
      const now = PLACES.map(({ kind }) => amountOf(kind, s));
      expect(now.reduce((a, b) => a + b)).toBeCloseTo(1, 9);
      if (last[0]! >= 0) now.forEach((v, i) => expect(Math.abs(v - last[i]!)).toBeLessThan(0.03));
      last = now;
    }
    expect(mixAt(-200, { autumn: 1, snow: 1, desert: 1, blossom: 1 })).toEqual({ autumn: 0, snow: 0, desert: 0, blossom: 0 });
  });
});
