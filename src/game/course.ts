import { CONFIG as C } from './config';

const T = C.tunnel;
const lerp = (range: readonly [number, number], t: number) => range[0] + (range[1] - range[0]) * t;

export const difficulty = (index: number) => Math.min(index / C.rampPipes, 1);
export const speedAt = (index: number) =>
  Math.min(lerp(C.speed, difficulty(index)) + Math.max(index - C.rampPipes, 0) * C.after.speed, C.after.maxSpeed);
export const gapAt = (index: number) =>
  Math.max(lerp(C.gap, difficulty(index)) - Math.max(index - C.rampPipes, 0) * C.after.gap, C.after.minGap);

/** A ride through a tunnel, as distances along the river. The wind takes over at `from` and lets go at `until`, or at the first tap past `exit`. */
export interface Tunnel { /** The last pipe before it. */ after: number; from: number; mouth: number; exit: number; until: number }

/**
 * Where every pipe and tunnel stands. The bird's speed depends only on the pipes it has passed, so all of this
 * is known in advance and is the same for everyone; only the heights of the gaps depend on the seed.
 */
const pipes: number[] = [C.firstPipe];
const tunnels: Tunnel[] = [];
/** Seconds of real flying from the last tunnel to the newest pipe. */
let flown: number = C.firstPipe / speedAt(0);

function extend(): void {
  const after = pipes.length - 1, at = pipes[after]!, speed = speedAt(after + 1);
  if (flown < (tunnels.length ? T.every : T.first)) {
    const spacing = lerp(C.spacing, difficulty(after + 1));
    pipes.push(at + spacing);
    flown += spacing / speed;
    return;
  }
  const from = at + T.clear, mouth = from + T.pull * speed, exit = mouth + T.seconds * speed, until = exit + T.glide * speed;
  tunnels.push({ after, from, mouth, exit, until });
  pipes.push(until + T.warning * speed);
  flown = T.glide + T.warning;
}

export function pipeAt(index: number): number {
  while (pipes.length <= index) extend();
  return pipes[index]!;
}
/** The tunnels in order, from 0. */
export function tunnelAt(ride: number): Tunnel {
  while (tunnels.length <= ride) extend();
  return tunnels[ride]!;
}
/** True for the first pipe after a tunnel. */
export function followsTunnel(index: number): boolean {
  pipeAt(index);
  return tunnels.some((t) => t.after === index - 1);
}
/** How many tunnels end before `s`. */
export function tunnelsBefore(s: number): number {
  let ride = 0;
  while (tunnelAt(ride).exit <= s) ride++;
  return ride;
}
