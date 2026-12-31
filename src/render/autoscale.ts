/** Share of full resolution, per side, at each level. */
export const SCALES = [1, 0.85, 0.7, 0.6, 0.5] as const;

/** A frame longer than this missed 60 fps, allowing for timer noise and 50 Hz screens. */
const SLOW_MS = 21;
const WINDOW_MS = 750;
/** Frames ignored after a change, while the new picture size settles in. */
const SETTLE_FRAMES = 12;
const FIRST_WAIT = 6000, LONGEST_WAIT = 120_000, HOLD_MS = 30_000;

/**
 * Picks a drawing resolution from frame times: drops quickly when frames run late and climbs back
 * carefully. If a climb fails, it waits twice as long before the next one, so it never flips back and forth.
 */
export class AutoScale {
  private level = 0;
  private settle = SETTLE_FRAMES;
  private frames = 0;
  private slow = 0;
  private total = 0;
  private healthy = 0;
  /** Windows in a row with at least mild stutter. */
  private stutter = 0;
  private wait = FIRST_WAIT;
  private sinceClimb = Infinity;
  private hold = 0;
  /** Where the current run of drops began, to tell whether dropping helps. */
  private before: { level: number; mean: number } | null = null;

  get scale(): number { return SCALES[this.level]!; }

  /** Feed every frame's duration; returns true when the scale changed. */
  frame(ms: number): boolean {
    if (ms > 250) { this.clear(); return false; } // hidden tab, not a slow GPU
    if (this.settle > 0) { this.settle--; return false; }
    this.frames++;
    this.total += ms;
    if (ms > SLOW_MS) this.slow++;
    if (this.total < WINDOW_MS) return false;

    const share = this.slow / this.frames, mean = this.total / this.frames, span = this.total;
    this.clear();
    this.sinceClimb += span;
    this.hold -= span;
    // Heavy stutter counts at once; mild stutter only if it lasts, so a stray hitch or two is ignored.
    this.stutter = share > 0.04 ? this.stutter + 1 : 0;
    return share > 0.12 || this.stutter >= 3 ? this.late(mean) : this.onTime(share, span);
  }

  private late(mean: number): boolean {
    this.healthy = 0;
    if (this.hold > 0) return false;
    const last = SCALES.length - 1;
    if (!this.before) this.before = { level: this.level, mean };
    else if ((this.level - this.before.level >= 3 || this.level === last) && this.level > this.before.level && mean > this.before.mean * 0.9) {
      // Fewer pixels changed nothing, so something else sets the pace, such as a 30 fps power-saving cap.
      const { level } = this.before;
      this.before = null;
      this.hold = HOLD_MS;
      return this.go(level);
    }
    if (this.level === last) return false;
    if (this.sinceClimb < 8000) this.wait = Math.min(this.wait * 2, LONGEST_WAIT);
    // Far behind: take two steps at once.
    return this.go(Math.min(this.level + (mean > 40 ? 2 : 1), last));
  }

  private onTime(share: number, span: number): boolean {
    if (this.stutter === 0) this.before = null;
    this.healthy = share < 0.03 ? this.healthy + span : 0;
    if (this.level === 0 || this.healthy < this.wait) return false;
    this.sinceClimb = 0;
    return this.go(this.level - 1);
  }

  private go(level: number): boolean {
    this.level = level;
    this.healthy = this.stutter = 0;
    this.settle = SETTLE_FRAMES;
    return true;
  }

  private clear(): void { this.frames = this.slow = this.total = 0; }
}
