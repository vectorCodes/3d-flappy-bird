import {
  DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Sphere, Vector3,
  type BufferGeometry, type Material,
} from 'three/webgpu';
import { createRng } from '../core/rng';
import type { FloatingOrigin } from './origin';
import type { PathPoint, RiverPath } from './path';
import { groundHeight, wildness, worldOffset } from './terrain';

const LENGTH = 15;
const BEHIND = 4;
const AHEAD = 4;
const RING = BEHIND + 1 + AHEAD;
const CLUMPS = 2000;
const at: PathPoint = { x: 0, z: 0, yaw: 0 };

/** 15 m of grass along one bank. Clumps are in random order, so drawing fewer thins it evenly. */
class Patch {
  index = Number.NaN;
  readonly mesh: Mesh;
  private readonly geometry = new InstancedBufferGeometry();
  private readonly place = new InstancedBufferAttribute(new Float32Array(CLUMPS * 4), 4).setUsage(DynamicDrawUsage);
  private readonly look = new InstancedBufferAttribute(new Float32Array(CLUMPS * 2), 2).setUsage(DynamicDrawUsage);
  private readonly corner = { x: 0, z: 0 };

  constructor(clump: BufferGeometry, material: Material, readonly side: number) {
    for (const name of ['position', 'normal', 'data']) this.geometry.setAttribute(name, clump.getAttribute(name));
    this.geometry.setIndex(clump.getIndex());
    this.geometry.setAttribute('place', this.place);
    this.geometry.setAttribute('look', this.look);
    this.geometry.boundingSphere = new Sphere(new Vector3(), 1);
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.receiveShadow = true;
  }

  build(path: RiverPath, index: number, origin: FloatingOrigin): void {
    this.index = index;
    const { seed } = path, start = index * LENGTH, { side } = this;
    const rng = createRng(seed ^ Math.imul(index * 2 + side + 99991, 0x85ebca6b));
    path.sample(start, at);
    this.corner.x = at.x;
    this.corner.z = at.z;
    const wild = wildness(start + LENGTH / 2, side, seed);
    const place = this.place.array, look = this.look.array;
    for (let i = 0; i < CLUMPS; i++) {
      const s = start + rng() * LENGTH, r = rng();
      const offset = side * (9.5 + (r * 0.45 + r * r * 0.55) * 27);
      path.sample(s, at);
      const x = at.x + worldOffset(offset, at.yaw);
      place[i * 4] = x - this.corner.x;
      place[i * 4 + 1] = groundHeight(offset, x, at.z, wildness(s, side, seed), seed) - 0.05;
      place[i * 4 + 2] = at.z - this.corner.z;
      place[i * 4 + 3] = rng() * 6.283;
      // Short at the sandy edge, taller inland.
      look[i * 2] = (0.7 + rng() * 0.8) * Math.min(0.55 + r * 2.2, 1.15);
      look[i * 2 + 1] = rng() * (1 - wild * 0.5);
    }
    this.place.needsUpdate = this.look.needsUpdate = true;
    const sphere = this.geometry.boundingSphere!;
    path.sample(start + LENGTH / 2, at);
    sphere.center.set(at.x - this.corner.x + side * 24, 4, at.z - this.corner.z);
    sphere.radius = 25;
    this.moveTo(origin);
  }

  moveTo(origin: FloatingOrigin): void {
    this.mesh.position.set(this.corner.x - origin.x, 0, this.corner.z - origin.z);
  }

  thin(share: number): void { this.geometry.instanceCount = Math.floor(CLUMPS * share); }
}

export class Grass {
  readonly root = new Group();
  /** Share of the clumps to draw, set by the quality level. */
  density = 1;
  private readonly patches: Patch[] = [];

  constructor(clump: BufferGeometry, material: Material) {
    for (let i = 0; i < RING; i++) for (const side of [-1, 1]) this.patches.push(new Patch(clump, material, side));
    this.root.add(...this.patches.map((p) => p.mesh));
  }

  reset(): void { for (const p of this.patches) p.index = Number.NaN; }

  update(s: number, path: RiverPath, origin: FloatingOrigin, originMoved: boolean): void {
    const current = Math.floor(s / LENGTH);
    let built = 0;
    for (let i = current - BEHIND; i <= current + AHEAD; i++) {
      for (let k = 0; k < 2; k++) {
        const patch = this.patches[(((i % RING) + RING) % RING) * 2 + k]!;
        if (patch.index !== i) {
          // New patches start invisible in the distance, so building one per frame is unnoticeable.
          if (built && !Number.isNaN(patch.index)) continue;
          patch.build(path, i, origin);
          built++;
        } else if (originMoved) patch.moveTo(origin);
        const away = Math.abs(i - current);
        patch.thin((away < 2 ? 1 : away === 2 ? 0.5 : 0.2) * this.density);
      }
    }
  }
}
