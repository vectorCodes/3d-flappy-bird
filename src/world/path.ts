import { createRng } from '../core/rng';

export interface PathPoint { x: number; z: number; yaw: number }

/** The river never turns further than this from straight ahead, so it can't loop back over itself. */
export const MAX_YAW = 0.75;
const START = -260;
const STRAIGHT_UNTIL = 30;
const TARGET_YAW = 0.66;
const MAX_BEND = 1 / 36;

/**
 * Endless river centreline, generated one metre at a time from a seed.
 * `s` is true distance along the river, so bird speed is constant through bends.
 * Results depend only on the seed, never on the order of queries.
 */
export class RiverPath {
  private readonly rng: () => number;
  private readonly nodes: PathPoint[] = [];
  /** Distance of nodes[0]. */
  private first = START;
  private readonly head = { x: 0, z: -START, yaw: 0 };
  private bend = 0;
  private target = 0;
  private legEnd = STRAIGHT_UNTIL;

  constructor(readonly seed: number) { this.rng = createRng(seed ^ 0x51f15e); }

  get size(): number { return this.nodes.length; }

  sample(s: number, out: PathPoint): PathPoint {
    const at = s - this.first;
    const i = Math.floor(at);
    if (i < 0) throw new RangeError(`River at ${s} m was already discarded`);
    while (this.nodes.length < i + 2) this.extend();
    const a = this.nodes[i]!, b = this.nodes[i + 1]!, t = at - i;
    out.x = a.x + (b.x - a.x) * t;
    out.z = a.z + (b.z - a.z) * t;
    out.yaw = a.yaw + (b.yaw - a.yaw) * t;
    return out;
  }

  /** Forgets the river before `s`. Works in batches, so it is cheap to call often. */
  discardBefore(s: number): void {
    const n = Math.floor(s) - this.first;
    if (n < 256) return;
    this.nodes.splice(0, n);
    this.first += n;
  }

  private extend(): void {
    const { head } = this;
    this.nodes.push({ x: head.x, z: head.z, yaw: head.yaw });
    const s = this.first + this.nodes.length - 1;
    if (s >= this.legEnd) {
      // Always pick a clearly different heading, so there is never a long dull straight.
      const previous = this.target;
      do this.target = (this.rng() * 2 - 1) * TARGET_YAW; while (Math.abs(this.target - previous) < 0.3);
      this.legEnd = s + 35 + this.rng() * 45;
    }
    const wanted = Math.min(Math.max((this.target - head.yaw) * 0.06, -MAX_BEND), MAX_BEND);
    this.bend += (wanted - this.bend) * 0.12;
    const mid = head.yaw + this.bend / 2;
    head.x -= Math.sin(mid);
    head.z -= Math.cos(mid);
    head.yaw += this.bend;
  }
}
