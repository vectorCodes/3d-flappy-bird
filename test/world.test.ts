import { describe, expect, it } from 'vitest';
import { CHUNKS_AHEAD, CHUNKS_BEHIND, VIEW_DISTANCE } from '../src/world/limits';
import { FloatingOrigin } from '../src/world/origin';
import { MAX_YAW, RiverPath, type PathPoint } from '../src/world/path';
import { CHUNK_LENGTH, COLUMNS, fillTerrain, ROWS, VERTS, worldOffset } from '../src/world/terrain';

const point = (): PathPoint => ({ x: 0, z: 0, yaw: 0 });

describe('RiverPath', () => {
  it('depends only on the seed, not on query order', () => {
    const a = new RiverPath(5), b = new RiverPath(5);
    a.sample(3000, point());
    for (let s = -100; s < 3000; s += 37.3) expect(b.sample(s, point())).toEqual(a.sample(s, point()));
    expect(new RiverPath(6).sample(500, point())).not.toEqual(a.sample(500, point()));
  });

  it('always moves forward, never bends too hard and keeps true distance over 10 km', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const path = new RiverPath(seed);
      let p = path.sample(0, point());
      let widest = 0;
      for (let s = 1; s <= 10_000; s++) {
        const q = path.sample(s, point());
        expect(Math.hypot(q.x - p.x, q.z - p.z)).toBeCloseTo(1, 6);
        expect(Math.abs(q.yaw)).toBeLessThan(MAX_YAW);
        expect(Math.abs(q.yaw - p.yaw)).toBeLessThan(1 / 35);
        widest = Math.max(widest, Math.abs(q.yaw));
        p = q;
      }
      expect(widest).toBeGreaterThan(0.4);
    }
  });

  it('stays small when old river is discarded', () => {
    const path = new RiverPath(1);
    for (let s = 0; s < 20_000; s += 5) { path.sample(s + 360, point()); path.discardBefore(s - 80); }
    expect(path.size).toBeLessThan(800);
    expect(() => path.sample(0, point())).toThrow(RangeError);
  });
});

describe('terrain', () => {
  const build = (path: RiverPath, index: number) => {
    const corner = path.sample(index * CHUNK_LENGTH, point());
    const [p, n, c] = [0, 1, 2].map(() => new Float32Array(VERTS * 3)) as [Float32Array, Float32Array, Float32Array];
    fillTerrain(path, index, corner, p, n, c);
    return { corner, p, n, c };
  };

  it('has matching edges, normals and colours between neighbouring chunks', () => {
    for (const seed of [1, 2, 3]) {
      const path = new RiverPath(seed);
      let a = build(path, 0);
      for (let i = 1; i < 140; i++) {
        const b = build(path, i);
        let worst = 0;
        for (let k = 0; k < COLUMNS.length * 3; k++) {
          const last = (ROWS - 1) * COLUMNS.length * 3 + k;
          const shift = k % 3 === 0 ? a.corner.x - b.corner.x : k % 3 === 2 ? a.corner.z - b.corner.z : 0;
          worst = Math.max(worst, Math.abs(a.p[last]! + shift - b.p[k]!),
            Math.abs(a.n[last]! - b.n[k]!), Math.abs(a.c[last]! - b.c[k]!));
        }
        expect(worst).toBeLessThan(1e-4);
        a = b;
      }
    }
  });

  it('never folds and always faces up', () => {
    for (let yaw = -MAX_YAW; yaw <= MAX_YAW; yaw += 0.05) {
      for (let c = 1; c < COLUMNS.length; c++) {
        expect(worldOffset(COLUMNS[c]!, yaw)).toBeGreaterThan(worldOffset(COLUMNS[c - 1]!, yaw));
      }
    }
    const { n } = build(new RiverPath(9), 12);
    for (let v = 1; v < n.length; v += 3) expect(n[v]).toBeGreaterThan(0);
  });
});

describe('FloatingOrigin', () => {
  it('keeps drawn coordinates small and rarely moves', () => {
    const origin = new FloatingOrigin(500);
    let moves = 0;
    for (let z = 0; z > -20_000; z -= 1) {
      if (origin.follow(0, z)) moves++;
      expect(Math.abs(z - origin.z)).toBeLessThanOrEqual(500);
    }
    expect(moves).toBeLessThan(45);
  });
});

describe('view coverage', () => {
  it('has ground everywhere the camera can see before the haze closes, even on a 21:9 screen', () => {
    const halfView = 1.01; // radians, 21:9 at the widest field of view
    for (let seed = 1; seed <= 12; seed++) {
      const path = new RiverPath(seed);
      for (let s = 0; s < 4000; s += 23) {
        const chunk = Math.floor(s / CHUNK_LENGTH);
        const near = (chunk - CHUNKS_BEHIND) * CHUNK_LENGTH, far = (chunk + CHUNKS_AHEAD + 1) * CHUNK_LENGTH;
        const rows: PathPoint[] = [];
        for (let r = near; r <= far; r += 5) rows.push(path.sample(r, point()));
        const cam = path.sample(s - 6.2, point()), look = path.sample(s + 9, point());
        const yaw = Math.atan2(-(look.x - cam.x), -(look.z - cam.z));
        for (let a = -halfView; a <= halfView; a += halfView / 8) {
          for (const d of [20, 60, 110, VIEW_DISTANCE]) {
            const x = cam.x - Math.sin(yaw + a) * d, z = cam.z - Math.cos(yaw + a) * d;
            const row = rows.findIndex((r) => r.z <= z);
            expect(row, `seed ${seed}, ${s} m, angle ${a.toFixed(2)}, ${d} m out`).toBeGreaterThan(0);
            expect(Math.abs(x - rows[row]!.x), `sideways: seed ${seed}, ${s} m`).toBeLessThan(270);
          }
        }
      }
    }
  });
});
