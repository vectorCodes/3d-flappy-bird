import { describe, expect, it } from "vitest";
import { FixedStep } from "../src/core/loop";
import { CONFIG as C } from "../src/game/config";
import { gapAt, speedAt, tunnelAt } from "../src/game/course";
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
      expect(speedAt(i + 1)).toBeGreaterThanOrEqual(speedAt(i));
      expect(gapAt(i + 1)).toBeLessThanOrEqual(gapAt(i));
      // Room for the bird plus one whole flap.
      expect(gapAt(i)).toBeGreaterThan(2 * C.birdRadius + C.flapVelocity ** 2 / (2 * -C.gravity));
    }
    expect(speedAt(150)).toBeGreaterThan(speedAt(50) + 3);
    expect(gapAt(150)).toBeLessThan(gapAt(50) - 0.5);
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

/** Flies to the point where the wind takes over for the given ride. */
function flyToTunnel(sim: Sim, ride = 0): void {
  sim.press();
  while (sim.phase === "playing" && !(sim.guided && sim.rides === ride)) {
    autopilot(sim);
    sim.step();
  }
  expect(sim.guided).toBe(true);
}

describe("tunnel", () => {
  const T = C.tunnel;
  it("carries everyone through without a single tap, for no points", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const sim = new Sim(seed);
      flyToTunnel(sim, seed % 3);
      const { score } = sim, { mouth, exit, until } = tunnelAt(sim.rides), rides = sim.rides;
      let inside = 0;
      while (sim.rides === rides) {
        sim.step();
        expect(sim.phase).toBe("playing");
        expect(sim.score).toBe(score);
        if (sim.s > mouth && sim.s < exit) {
          inside += C.step;
          expect(Math.abs(sim.y - T.y)).toBeLessThan(0.5);
        }
      }
      expect(inside).toBeCloseTo(T.seconds, 1);
      expect(sim.s).toBeCloseTo(until, 0);
    }
  });
  it("turns taps into spins, however wild, and never into a crash", () => {
    const sim = new Sim(3);
    flyToTunnel(sim);
    const { exit } = tunnelAt(0);
    let taps = 0;
    for (let i = 0; sim.s < exit; i++) { if (i % 9 === 0) { sim.press(); taps++; } sim.step(); }
    expect([sim.phase, sim.guided, sim.spins]).toEqual(["playing", true, taps]);
    expect(Math.abs(sim.y - T.y)).toBeLessThan(0.5);
  });
  it("glides on after the way out, and gives control back at the first tap", () => {
    const sim = new Sim(3);
    flyToTunnel(sim);
    const { exit } = tunnelAt(0);
    while (sim.s < exit + sim.speed) sim.step();
    expect(sim.guided).toBe(true);
    sim.press();
    expect([sim.guided, sim.rides, sim.spins]).toEqual([false, 1, 0]);
    expect(sim.vy).toBe(C.flapVelocity);
  });
  it("stays guided through a pause, and the tap that resumes it isn't a spin", () => {
    const sim = new Sim(3);
    flyToTunnel(sim);
    sim.pause();
    sim.press();
    expect([sim.phase, sim.guided, sim.spins]).toEqual(["playing", true, 0]);
  });
  it("has clear air all the way, and time to react before the next pipe", () => {
    const sim = new Sim(7);
    flyToTunnel(sim);
    const { from, until } = tunnelAt(0), reach = C.lipRadius + C.birdRadius;
    for (const p of sim.pipes) expect(p.s + reach < from || (p.s - reach - until) / sim.speed > 1).toBe(true);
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
