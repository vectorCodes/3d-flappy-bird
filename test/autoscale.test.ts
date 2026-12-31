import { describe, expect, it } from 'vitest';
import { AutoScale, SCALES } from '../src/render/autoscale';

const VSYNC = 1000 / 60;
/** Plays `seconds` on a 60 Hz screen with a GPU needing `cost` ms at full resolution; returns the number of changes. */
function play(auto: AutoScale, seconds: number, cost: number, fixed = 2): number {
  let changes = 0;
  for (let t = 0; t < seconds * 1000;) {
    const ms = Math.max(1, Math.ceil((fixed + (cost - fixed) * auto.scale ** 2) / VSYNC)) * VSYNC;
    if (auto.frame(ms)) changes++;
    t += ms;
  }
  return changes;
}

describe('AutoScale', () => {
  it('leaves a fast machine at full resolution', () => {
    const auto = new AutoScale();
    expect(play(auto, 300, 11)).toBe(0);
    expect(auto.scale).toBe(1);
  });

  it('ignores a single hitch and a hidden tab', () => {
    const auto = new AutoScale();
    play(auto, 5, 11);
    for (const ms of [120, 5000]) expect(auto.frame(ms)).toBe(false);
    expect(play(auto, 5, 11)).toBe(0);
  });

  it('reaches 60 fps within four seconds on a slower GPU', () => {
    for (const cost of [20, 25, 32, 45]) {
      const auto = new AutoScale();
      play(auto, 4, cost);
      expect(2 + (cost - 2) * auto.scale ** 2).toBeLessThan(VSYNC);
    }
  });

  it('reacts to mild stutter that lasts, but not to a short burst', () => {
    const burst = new AutoScale(), lasting = new AutoScale();
    for (let i = 0; i < 600; i++) burst.frame(i > 100 && i < 160 && i % 14 === 0 ? 2 * VSYNC : VSYNC);
    expect(burst.scale).toBe(1);
    for (let i = 0; i < 400; i++) lasting.frame(i % 14 === 0 ? 2 * VSYNC : VSYNC); // about 56 fps
    expect(lasting.scale).toBeLessThan(1);
  });

  it('settles instead of flipping back and forth', () => {
    const auto = new AutoScale();
    play(auto, 60, 25);
    expect(play(auto, 300, 25)).toBeLessThanOrEqual(8);
  });

  it('returns to full resolution when the load lifts', () => {
    const auto = new AutoScale();
    play(auto, 10, 45);
    expect(auto.scale).toBeLessThan(0.7);
    play(auto, 60, 8);
    expect(auto.scale).toBe(1);
  });

  it('keeps the picture sharp when the screen itself is capped at 30 fps', () => {
    const auto = new AutoScale();
    let blurred = 0;
    for (let i = 0; i < 30 * 120; i++) { auto.frame(1000 / 30); if (auto.scale < 1) blurred++; }
    expect(blurred / (30 * 120)).toBeLessThan(0.12);
  });

  it('never goes below the smallest scale', () => {
    const auto = new AutoScale();
    play(auto, 60, 400);
    expect(auto.scale).toBeGreaterThanOrEqual(SCALES.at(-1)!);
  });
});
