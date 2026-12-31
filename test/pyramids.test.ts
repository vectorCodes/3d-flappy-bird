import { describe, expect, it } from 'vitest';
import { borderAfter, placeOf } from '../src/world/places';
import { pyramidsIn, underPyramid } from '../src/world/pyramids';

describe('pyramids', () => {
  it('stand on both banks of every desert, and nowhere else', () => {
    for (let visit = 0; visit < 15; visit++) {
      const all = pyramidsIn(visit);
      if (placeOf(visit).kind !== 'desert') { expect(all).toEqual([]); continue; }
      expect(all.filter((p) => p.offset < 0)).toHaveLength(2);
      expect(all.filter((p) => p.offset > 0)).toHaveLength(2);
      for (const p of all) {
        expect(p.s).toBeGreaterThan(borderAfter(visit - 1) + 40);
        expect(p.s).toBeLessThan(borderAfter(visit) - 40);
        // Even turned corner-on, the stone stays far from the pipes in the middle of the river.
        expect(Math.abs(p.offset) - 20 * p.size * Math.SQRT2).toBeGreaterThan(25);
        expect(underPyramid(p.s, p.offset)).toBe(true);
        expect(underPyramid(p.s, 0)).toBe(false);
      }
    }
  });
});
