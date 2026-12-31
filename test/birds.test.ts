import { describe, expect, it } from 'vitest';
import { BIRD_KINDS, fluffOf } from '../src/core/birds';
import config from '../src/game/config.ts?raw';
import sim from '../src/game/sim.ts?raw';
import { FACES } from '../src/ui/faces';

describe('birds', () => {
  it('gives every bird its colours and a face for the picker', () => {
    for (const kind of BIRD_KINDS) {
      expect(fluffOf(kind).length).toBeGreaterThan(0);
      expect(FACES[kind]).toContain('<path');
    }
  });
  it('never reaches the rules, so every bird flies and scores the same', () => {
    for (const rules of [sim, config]) expect(rules).not.toMatch(/bird(s'|Kind)|LOOKS/);
  });
});
