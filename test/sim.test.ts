import { describe, expect, it } from "vitest";
import { FixedStep } from "../src/core/loop";
import { CONFIG as C } from "../src/game/config";
import { hitsPipe, Sim } from "../src/game/sim";

/** Flaps whenever the bird sinks below a line in the lower half of the next gap. */
function autopilot(sim: Sim): void {
  const next = sim.pipes.find((p) => p.s + C.lipRadius + C.birdRadius > sim.s);
  if (
    next &&
    sim.y < next.gapY - next.gap / 2 + C.birdRadius + 0.35 &&
    sim.vy <= 0
  )
    sim.press();
}

describe("Sim", () => {
  it("waits for the first press", () => {
    const sim = new Sim(1);
    for (let i = 0; i < 600; i++) sim.step();
    expect(sim.phase).toBe("ready");
    expect(sim.s).toBe(0);
  });

  it("dies in the water when nobody flaps", () => {
    const sim = new Sim(1);
    sim.press();
    for (let i = 0; i < 600; i++) sim.step();
    expect(sim.phase).toBe("dead");
    expect(sim.score).toBe(0);
  });

  it("ignores presses right after a crash, then asks for a restart", () => {
    const sim = new Sim(1);
    sim.press();
    while (sim.phase !== "dead") sim.step();
    expect(sim.press()).toBe(false);
    for (let i = 0; i < 120; i++) sim.step();
    expect(sim.press()).toBe(true);
  });

  it("keeps getting harder after the first ramp, and never impossible", () => {
    for (let i = 0; i < 400; i++) {
      expect(Sim.speedAt(i + 1)).toBeGreaterThanOrEqual(Sim.speedAt(i));
      expect(Sim.gapAt(i + 1)).toBeLessThanOrEqual(Sim.gapAt(i));
      // Room for the bird plus one whole flap.
      expect(Sim.gapAt(i)).toBeGreaterThan(2 * C.birdRadius + C.flapVelocity ** 2 / (2 * -C.gravity));
    }
    expect(Sim.speedAt(150)).toBeGreaterThan(Sim.speedAt(50) + 3);
    expect(Sim.gapAt(150)).toBeLessThan(Sim.gapAt(50) - 0.5);
  });

  it("gives everyone the same river for the same seed", () => {
    const [a, b] = [new Sim(9), new Sim(9)];
    expect(a.pipes).toEqual(b.pipes);
    expect(new Sim(10).pipes).not.toEqual(a.pipes);
  });

  it("freezes while paused and resumes on a press", () => {
    const sim = new Sim(1);
    sim.press();
    sim.step();
    sim.pause();
    const { s, y } = sim;
    for (let i = 0; i < 240; i++) sim.step();
    expect([sim.s, sim.y]).toEqual([s, y]);
    sim.press();
    expect(sim.phase).toBe("playing");
  });

  it("collides with both pipes but not the gap", () => {
    const p = { index: 0, s: 0, gapY: 6, gap: 4, passed: false };
    expect(hitsPipe(0, 6, p)).toBe(false);
    expect(hitsPipe(0, 4.1, p)).toBe(true);
    expect(hitsPipe(0, 7.9, p)).toBe(true);
    expect(hitsPipe(0, 12, p)).toBe(true);
    expect(hitsPipe(5, 1, p)).toBe(false);
  });

  it("is winnable: a simple autopilot clears 150 pipes on 40 seeds", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const sim = new Sim(seed);
      sim.press();
      while (sim.phase === "playing" && sim.score < 150) {
        autopilot(sim);
        sim.step();
      }
      expect(sim.score, `seed ${seed}`).toBe(150);
      expect(sim.pipes.length).toBe(C.pipesAhead);
    }
  });
});

describe("FixedStep", () => {
  it("takes the same number of steps at any frame rate", () => {
    for (const fps of [30, 60, 144]) {
      const loop = new FixedStep(1 / 120);
      let ticks = 0;
      for (let i = 0; i < fps * 10; i++) loop.advance(1 / fps, () => ticks++);
      expect(Math.abs(ticks - 1200)).toBeLessThanOrEqual(1);
    }
  });
  it("does not try to catch up after a long stall", () => {
    let ticks = 0;
    new FixedStep(1 / 120).advance(30, () => ticks++);
    expect(ticks).toBeLessThanOrEqual(12);
  });
});
