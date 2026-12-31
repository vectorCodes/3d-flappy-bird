import { Vector2, Vector4, type Node } from 'three/webgpu';
import { mix, sin, smoothstep, uniform } from 'three/tsl';
import { BLEND, borderAfter, mixAt, placeOf, visitAt, type PlaceKind } from '../world/places';
import type { RiverPath } from '../world/path';

/** Every ground texture repeats a whole number of times in this distance, so origin jumps are invisible. */
export const PERIOD = 96;
export const originOffset = uniform(new Vector2());

/** Only one border is ever in sight: its z, and the places before and after it, as (autumn, snow, desert, blossom). */
const border = uniform(0);
const before = uniform(new Vector4());
const after = uniform(new Vector4());
/** The place the bird is in, for things that look the same everywhere at once, such as reflections. */
export const placeHere = uniform(new Vector4());

const KINDS: readonly PlaceKind[] = ['autumn', 'snow', 'desert', 'blossom'];
const pure = (out: Vector4, visit: number) => {
  const { kind } = placeOf(visit);
  return out.fromArray(KINDS.map((k) => (k === kind ? 1 : 0)));
};

/** The place at a point in the world: (autumn, snow, desert, blossom). The river always runs towards -z, so borders run across it. */
export function placeAt(p: Node<'vec3'>): Node<'vec4'> {
  const q = p.xz.add(originOffset).mul((2 * Math.PI) / PERIOD);
  const ragged = sin(q.x.mul(3).add(q.y)).mul(5).add(sin(q.x.mul(8).sub(q.y.mul(3))).mul(3));
  return mix(before, after, smoothstep(-BLEND, BLEND, border.sub(p.z).add(ragged)));
}

const point = { x: 0, z: 0, yaw: 0 };
const mixture = { autumn: 0, snow: 0, desert: 0, blossom: 0 };
export function setPlaces(s: number, path: RiverPath, originZ: number): void {
  const m = mixAt(s, mixture);
  placeHere.value.set(m.autumn, m.snow, m.desert, m.blossom);
  const visit = visitAt(s);
  const next = borderAfter(visit), last = visit ? borderAfter(visit - 1) : -Infinity;
  const nearest = next - s < s - last ? next : last;
  // Too far off to be seen: everything in sight is one place.
  if (nearest - s > 300 || s - nearest > 190) {
    pure(before.value, visit);
    pure(after.value, visit);
    return;
  }
  const first = nearest === next ? visit : visit - 1;
  pure(before.value, first);
  pure(after.value, first + 1);
  border.value = path.sample(nearest, point).z - originZ;
}
