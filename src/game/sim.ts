import { createRng } from '../core/rng';
import { CONFIG as C } from './config';
import { difficulty, followsTunnel, gapAt, pipeAt, speedAt, tunnelAt } from './course';

export type Phase = 'ready' | 'playing' | 'paused' | 'dead';
export interface Pipe { index: number; s: number; gapY: number; gap: number; passed: boolean }

/**
 * The whole game with no rendering or DOM. The bird lives in path space:
 * `s` is distance along the river, `y` is height.
 */
export class Sim {
  phase: Phase = 'ready';
  s = 0;
  y: number = C.startY;
  vy = 0;
  prevS = 0;
  prevY: number = C.startY;
  score = 0;
  time = 0;
  /** Seconds since the last flap; drives the wing animation. */
  sinceFlap = 10;
  sinceDeath = 0;
  /** True while the wind flies the bird through a tunnel. Taps only make it spin. */
  guided = false;
  /** Tunnels finished, and spins so far. */
  rides = 0;
  spins = 0;
  pipes: Pipe[] = [];
  seed = 0;
  private rng = createRng(1);
  private nextIndex = 0;
  private hitPipe: Pipe | null = null;

  constructor(seed: number) { this.reset(seed); }

  reset(seed: number): void {
    this.seed = seed;
    this.rng = createRng(seed);
    this.phase = 'ready';
    this.s = this.prevS = 0;
    this.y = this.prevY = C.startY;
    this.vy = this.score = this.time = this.sinceDeath = 0;
    this.sinceFlap = 10;
    this.guided = false;
    this.rides = this.spins = 0;
    this.pipes = [];
    this.nextIndex = 0;
    this.hitPipe = null;
    while (this.pipes.length < C.pipesAhead) this.addPipe();
  }

  get speed(): number { return speedAt(this.score); }

  /** Returns true if the press asks for a new run. */
  press(): boolean {
    if (this.phase === 'dead') return this.sinceDeath >= C.restartDelay;
    const resumed = this.phase === 'paused';
    this.phase = 'playing';
    if (this.guided) {
      if (resumed) return false;
      this.sinceFlap = 0;
      if (this.s < tunnelAt(this.rides).exit + this.speed * C.tunnel.grace) { this.spins++; return false; }
      this.release();
    }
    this.vy = C.flapVelocity;
    this.sinceFlap = 0;
    return false;
  }

  pause(): void { if (this.phase === 'playing') this.phase = 'paused'; }

  step(): void {
    const dt = C.step;
    this.prevS = this.s;
    this.prevY = this.y;
    if (this.phase === 'paused') return;
    this.time += dt;
    this.sinceFlap += dt;

    if (this.phase === 'ready') {
      this.y = C.startY + Math.sin(this.time * 3) * 0.18;
      return;
    }

    if (this.guided) {
      // A soft spring to the middle of the tunnel, whatever height the last gap was at.
      const middle = C.tunnel.y + Math.sin(this.time * 2.2) * 0.15;
      this.vy += ((middle - this.y) * 25 - this.vy * 10) * dt;
    } else this.vy = Math.max(this.vy + C.gravity * dt, C.maxFall);
    this.y += this.vy * dt;

    if (this.phase === 'dead') {
      this.sinceDeath += dt;
      // Bounce clear of the pipe, so the bird falls beside it and not through it.
      const p = this.hitPipe;
      if (p && Math.abs(this.s - p.s) < C.lipRadius + C.birdRadius) {
        this.s += (this.s > p.s ? 1 : -1) * C.knockback * dt;
      }
      if (this.y < C.waterY + C.birdRadius * 0.4) { this.y = C.waterY + C.birdRadius * 0.4; this.vy = 0; }
      return;
    }

    this.s += this.speed * dt;
    const tunnel = tunnelAt(this.rides);
    if (!this.guided && this.s >= tunnel.from) this.guided = true;
    else if (this.guided && this.s >= tunnel.until) this.release();
    if (this.y > C.ceilingY) { this.y = C.ceilingY; this.vy = Math.min(this.vy, 0); }

    for (const p of this.pipes) {
      if (hitsPipe(this.s, this.y, p)) return this.die(p);
      if (!p.passed && this.s > p.s) { p.passed = true; this.score++; }
    }
    if (this.y - C.birdRadius <= C.waterY) return this.die();

    // Keep a pipe until it is well behind the camera, then recycle its slot.
    if (this.pipes[0] && this.pipes[0].s < this.s - 16) { this.pipes.shift(); this.addPipe(); }
  }

  private release(): void {
    this.guided = false;
    this.rides++;
  }

  private die(pipe: Pipe | null = null): void {
    this.hitPipe = pipe;
    this.phase = 'dead';
    this.sinceDeath = 0;
    this.vy = Math.min(this.vy, 2);
  }

  private addPipe(): void {
    const index = this.nextIndex++;
    const gap = gapAt(index), s = pipeAt(index);
    const prev = this.pipes[this.pipes.length - 1];
    const lo = C.waterY + C.gapMargin + gap / 2;
    const hi = C.ceilingY - C.gapMargin - gap / 2;
    let gapY: number = C.startY;
    if (prev) {
      // Limit the height change to what fits in the clear air between two pipes.
      const spacing = C.spacing[0] + (C.spacing[1] - C.spacing[0]) * difficulty(index);
      const reach = ((spacing - 2 * C.lipRadius) / speedAt(index)) * C.comfortableClimb;
      gapY = (followsTunnel(index) ? C.tunnel.y : prev.gapY) + (this.rng() * 2 - 1) * reach;
      // Reflect at the limits, so gaps don't bunch up at the top or bottom.
      if (gapY < lo) gapY = 2 * lo - gapY;
      if (gapY > hi) gapY = 2 * hi - gapY;
    }
    this.pipes.push({ index, s, gapY, gap, passed: false });
  }
}

/** Sphere against two vertical capped cylinders, using the wider lip radius. */
export function hitsPipe(s: number, y: number, p: Pipe): boolean {
  const side = Math.max(Math.abs(s - p.s) - C.lipRadius, 0);
  if (side >= C.birdRadius) return false;
  const below = Math.max(y - (p.gapY - p.gap / 2), 0);
  const above = Math.max(p.gapY + p.gap / 2 - y, 0);
  const vertical = Math.min(below, above);
  return side * side + vertical * vertical < C.birdRadius * C.birdRadius;
}
