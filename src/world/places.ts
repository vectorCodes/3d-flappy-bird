import { smoothstep } from '../core/noise';
import { CONFIG as C } from '../game/config';
import { Sim } from '../game/sim';

/** How much of each special place there is somewhere. All zero is the green valley. */
export interface PlaceMix { autumn: number; snow: number; desert: number; blossom: number }
export type PlaceKind = 'valley' | keyof PlaceMix;

/** Visited in this order, then round again. Each run joins the journey at a different place. */
export const PLACES: readonly { kind: PlaceKind; name: string }[] = [
  { kind: 'valley', name: 'Green valley' },
  { kind: 'autumn', name: 'Autumn forest' },
  { kind: 'snow', name: 'Snowy pines' },
  { kind: 'desert', name: 'Desert oasis' },
  { kind: 'blossom', name: 'Blossom valley' },
];
/** Seconds of flying in each place. */
export const STAY = 35;
/** Metres either side of a border over which one place turns into the next. */
export const BLEND = 20;

/**
 * Where the places meet, in metres along the river. The bird's speed depends only on the pipes it has passed,
 * so the distance covered in that time is known in advance, and is the same for everyone.
 */
const borders: number[] = [];
let at = 0, clock = 0, passed = 0, nextPipe: number = C.firstPipe;
export function borderAfter(visit: number): number {
  while (borders.length <= visit) {
    const goal = (borders.length + 1) * STAY, speed = Sim.speedAt(passed), arrives = clock + (nextPipe - at) / speed;
    if (arrives >= goal) { borders.push(at + (goal - clock) * speed); continue; }
    clock = arrives;
    at = nextPipe;
    passed++;
    nextPipe += C.spacing[0] + (C.spacing[1] - C.spacing[0]) * Sim.difficulty(passed);
  }
  return borders[visit]!;
}

let first = 0;
let waiting: number[] = [];
/** Moves the start of the journey to a random place. All five get their turn before any comes up again, so everyone sees them all. */
export function pickStart(random: () => number = Math.random): void {
  if (!waiting.length) {
    waiting = PLACES.map((_, i) => i);
    for (let i = waiting.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [waiting[i], waiting[j]] = [waiting[j]!, waiting[i]!];
    }
    // Never the same place twice running.
    if (waiting.at(-1) === first) waiting.reverse();
  }
  first = waiting.pop()!;
}

/** Which stay this is: 0 for the place where the run starts, 1 for the next, and so on. */
export function visitAt(s: number): number {
  let visit = 0;
  while (borderAfter(visit) <= s) visit++;
  return visit;
}
export const placeOf = (visit: number) => PLACES[(first + visit) % PLACES.length]!;

/** Share of one kind of place at a distance along the river, 0 to 1. */
export function amountOf(kind: PlaceKind, s: number): number {
  const visit = visitAt(s), here = placeOf(visit).kind === kind ? 1 : 0;
  const next = borderAfter(visit);
  if (s > next - BLEND) return here + ((placeOf(visit + 1).kind === kind ? 1 : 0) - here) * smoothstep(next - BLEND, next + BLEND, s);
  if (visit === 0) return here;
  const last = borderAfter(visit - 1);
  if (s > last + BLEND) return here;
  const before = placeOf(visit - 1).kind === kind ? 1 : 0;
  return before + (here - before) * smoothstep(last - BLEND, last + BLEND, s);
}

export function mixAt(s: number, out: PlaceMix): PlaceMix {
  out.autumn = amountOf('autumn', s);
  out.snow = amountOf('snow', s);
  out.desert = amountOf('desert', s);
  out.blossom = amountOf('blossom', s);
  return out;
}
