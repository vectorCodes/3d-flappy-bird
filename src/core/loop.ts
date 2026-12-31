/**
 * Fixed-step accumulator. Physics always advances in equal steps, so difficulty
 * is identical at 30, 60 or 120 fps; `alpha` lets rendering interpolate between steps.
 */
export class FixedStep {
  private accumulator = 0;
  constructor(readonly step: number, private readonly maxFrame = 0.1) {}

  /** Runs due steps and returns how far we are into the next one (0..1). */
  advance(dt: number, tick: () => void): number {
    this.accumulator += Math.min(Math.max(dt, 0), this.maxFrame);
    while (this.accumulator >= this.step) {
      tick();
      this.accumulator -= this.step;
    }
    return this.accumulator / this.step;
  }
}
