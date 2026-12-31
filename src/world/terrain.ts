import { noise2, smoothstep } from '../core/noise';
import type { PathPoint, RiverPath } from './path';
import { amountOf } from './places';

export const CHUNK_LENGTH = 60;
const ROW_STEP = 2.5;
export const ROWS = CHUNK_LENGTH / ROW_STEP + 1;

/** Distances from the river centre; dense at the banks, sparse on the far hills. */
const HALF = [5, 7, 8, 9, 10.5, 13, 16, 20, 25, 31, 38, 47, 58, 72, 90, 115, 150, 200, 270];
export const COLUMNS: readonly number[] = [...HALF.map((o) => -o).reverse(), 0, ...HALF];
export const VERTS = ROWS * COLUMNS.length;

/**
 * World x offset for a distance from the river. Rows run straight across the world,
 * so they can never fold over each other on a bend; near the river they are stretched
 * so that its width stays the same whatever its heading.
 */
export function worldOffset(offset: number, yaw: number): number {
  const stretch = 1 / Math.cos(yaw) - 1;
  return offset * (1 + stretch * (1 - smoothstep(12, 90, Math.abs(offset))));
}

/** Slowly varying character of the valley: 0 is open meadow, 1 is a steep wooded gorge. */
export function wildness(s: number, side: number, seed: number): number {
  const wild = smoothstep(0.25, 0.75, noise2(s / 170, side < 0 ? 3.5 : 40.5, seed));
  // Snow lies among mountains; the desert is open.
  return wild + (1 - wild) * 0.4 * amountOf('snow', s) - wild * 0.6 * amountOf('desert', s);
}

/** Ground height. A pure function of world position, so neighbouring chunks always agree. */
export function groundHeight(offset: number, x: number, z: number, wild: number, seed: number): number {
  const d = Math.abs(offset);
  if (d <= 9) return -1.3 + 1.65 * smoothstep(6.6, 9, d);
  const bank = 0.35 + 0.75 * smoothstep(9, 13, d);
  const slope = smoothstep(14, 70, d) * (7 + 20 * wild);
  const ridge = smoothstep(70, 220, d) * 48;
  const rough = noise2(x / 23, z / 23, seed + 1) * 0.7 + noise2(x / 8, z / 8, seed + 2) * 0.3 - 0.5;
  return Math.max(bank + slope + ridge + rough * smoothstep(13, 50, d) * (5 + 13 * wild), 0.35);
}

const point: PathPoint = { x: 0, z: 0, yaw: 0 };

/** Water depth at 5, 7, 8 and 9 m from the centre; the terrain is straight between these columns. */
export const CHANNEL = [5, 7, 8, 9].map((d) => -groundHeight(d, 0, 0, 0, 0)) as [number, number, number, number];

const WATER = [-9.2, -8, -6, -3, 0, 3, 6, 8, 9.2];
export const WATER_VERTS = ROWS * WATER.length;
/** Flow coordinates wrap here; every water texture repeats a whole number of times within it. */
const FLOW_PERIOD = 240;

/** Flat river surface. `flow` carries (metres from the centre, metres along) so ripples follow the bends. */
export function fillWater(path: RiverPath, index: number, origin: { x: number; z: number }, position: Float32Array, flow: Float32Array): void {
  const start = index * CHUNK_LENGTH, base = ((start % FLOW_PERIOD) + FLOW_PERIOD) % FLOW_PERIOD;
  for (let r = 0, v = 0; r < ROWS; r++) {
    path.sample(start + r * ROW_STEP, point);
    for (const o of WATER) {
      position[v * 3] = point.x + worldOffset(o, point.yaw) - origin.x;
      position[v * 3 + 1] = 0;
      position[v * 3 + 2] = point.z - origin.z;
      flow[v * 2] = o;
      flow[v * 2 + 1] = base + r * ROW_STEP;
      v++;
    }
  }
}

const G = COLUMNS.length;
// Scratch grid with one extra row at each end, so edge normals match the next chunk's.
const gx = new Float64Array((ROWS + 2) * G);
const gy = new Float64Array((ROWS + 2) * G);
const gz = new Float64Array((ROWS + 2) * G);

/**
 * Writes one chunk's vertices relative to `origin`. Allocates nothing.
 * `blend` holds what the ground material needs: grass amount, rock amount, grass tone.
 */
export function fillTerrain(
  path: RiverPath, index: number, origin: { x: number; z: number },
  position: Float32Array, normal: Float32Array, blend: Float32Array,
): void {
  const { seed } = path;
  for (let r = 0; r < ROWS + 2; r++) {
    const s = index * CHUNK_LENGTH + (r - 1) * ROW_STEP;
    path.sample(s, point);
    const left = wildness(s, -1, seed), right = wildness(s, 1, seed);
    for (let c = 0; c < G; c++) {
      const o = COLUMNS[c]!, i = r * G + c;
      gx[i] = point.x + worldOffset(o, point.yaw);
      gz[i] = point.z;
      gy[i] = groundHeight(o, gx[i]!, point.z, o < 0 ? left : right, seed);
    }
  }
  for (let r = 0, v = 0; r < ROWS; r++) {
    for (let c = 0; c < G; c++, v += 3) {
      const i = (r + 1) * G + c;
      position[v] = gx[i]! - origin.x;
      position[v + 1] = gy[i]!;
      position[v + 2] = gz[i]! - origin.z;

      const l = c > 0 ? i - 1 : i, k = c < G - 1 ? i + 1 : i;
      const ax = gx[k]! - gx[l]!, ay = gy[k]! - gy[l]!;
      const bx = gx[i + G]! - gx[i - G]!, by = gy[i + G]! - gy[i - G]!, bz = gz[i + G]! - gz[i - G]!;
      // across (ax, ay, 0) x along (bx, by, bz); `along` runs towards -z, so this points up.
      const nx = ay * bz, ny = -ax * bz, nz = ax * by - ay * bx;
      const inv = 1 / Math.hypot(nx, ny, nz);
      normal[v] = nx * inv;
      normal[v + 1] = ny * inv;
      normal[v + 2] = nz * inv;

      const d = Math.abs(COLUMNS[c]!);
      const grass = smoothstep(9.2, 11.5, d);
      blend[v] = grass;
      blend[v + 1] = (1 - smoothstep(0.7, 0.86, ny * inv)) * grass;
      blend[v + 2] = noise2(gx[i]! / 14, gz[i]! / 14, seed + 3);
    }
  }
}

function gridIndices(columns: number): number[] {
  const out: number[] = [];
  for (let r = 0; r + 1 < ROWS; r++) {
    for (let c = 0; c + 1 < columns; c++) {
      const v = r * columns + c;
      out.push(v, v + 1, v + columns, v + 1, v + columns + 1, v + columns);
    }
  }
  return out;
}

export const terrainIndices = () => gridIndices(COLUMNS.length);
export const waterIndices = () => gridIndices(WATER.length);
