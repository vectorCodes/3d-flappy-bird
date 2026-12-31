import { DynamicDrawUsage, Group, InstancedMesh, Object3D, type BufferGeometry, type Material } from 'three/webgpu';
import type { Assets } from '../render/assets';
import { treeFocus, type Materials } from '../render/materials';
import { TREE_BANDS, VIEW_DISTANCE } from './limits';
import type { FloatingOrigin } from './origin';

/** Absolute position, so trees survive origin jumps. */
export interface Tree { x: number; y: number; z: number; size: number; turn: number; model: number }

const CAPACITY = [90, 300, 620] as const;
const REFRESH = 3;
/** Crown radius plus how far the bird can fly between refreshes. */
const MARGIN = 9;

/** One kind of tree at one detail level: wood and leaves share the same transforms. */
class Bucket {
  used = 0;
  readonly meshes: InstancedMesh[];

  constructor(parts: [BufferGeometry, Material][], capacity: number, shadow: boolean) {
    this.meshes = parts.map(([g, m]) => {
      const mesh = new InstancedMesh(g, m, capacity);
      mesh.frustumCulled = false;
      mesh.castShadow = shadow;
      mesh.receiveShadow = shadow;
      return mesh;
    });
    const shared = this.meshes[0]!.instanceMatrix.setUsage(DynamicDrawUsage);
    for (const mesh of this.meshes) mesh.instanceMatrix = shared;
  }

  add(d: Object3D): void {
    if (this.used < this.meshes[0]!.instanceMatrix.count) this.meshes[0]!.setMatrixAt(this.used++, d.matrix);
  }

  finish(d: Object3D, hideEmpty: boolean): void {
    for (const mesh of this.meshes) mesh.visible = this.used > 0 || !hideEmpty;
    // Counts of 1 or less make three.js compile another shader, so pad with hidden trees.
    d.position.set(0, -80, 0); d.scale.setScalar(0.001); d.updateMatrix();
    while (this.used < 2) this.add(d);
    for (const mesh of this.meshes) mesh.count = this.used;
    this.meshes[0]!.instanceMatrix.needsUpdate = true;
  }
}

/** Sorts every tree in the loaded chunks into detail levels, a few times a second. */
export class Forest {
  readonly root = new Group();
  private readonly buckets: Bucket[][];
  private readonly dummy = new Object3D();
  /** Until this is set every model is drawn, so that all shaders are compiled before the first flight. */
  ready = false;
  private lastX = Infinity;
  private lastZ = Infinity;
  private lastYaw = 0;

  constructor(assets: Assets, m: Materials) {
    this.buckets = assets.trees.map((t) => {
      const near = (level: 0 | 1) => new Bucket(t.leaf
        ? [[t.wood[level], m.wood[level]!], [t.leaf[level], m.foliage[t.foliage][level]!]]
        : [[t.wood[level], m.cactus[level]!]], CAPACITY[level], true);
      return [near(0), near(1), new Bucket([[t.far, t.desert ? m.desertFar : m.treeFar]], CAPACITY[2], false)];
    });
    for (const b of this.buckets.flat()) this.root.add(...b.meshes);
  }

  /** x and z are the bird; yaw is where the camera looks. */
  update(x: number, z: number, yaw: number, groups: Iterable<{ trees: readonly Tree[] }>, origin: FloatingOrigin, force: boolean): void {
    treeFocus.value.set(x - origin.x, z - origin.z);
    if (!force && Math.hypot(x - this.lastX, z - this.lastZ) < REFRESH && Math.abs(yaw - this.lastYaw) < 0.12) return;
    this.lastX = x;
    this.lastZ = z;
    this.lastYaw = yaw;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    for (const b of this.buckets) for (const level of b) level.used = 0;
    const d = this.dummy;
    for (const { trees } of groups) {
      for (const t of trees) {
        const dx = t.x - x, dz = t.z - z, distance = Math.hypot(dx, dz);
        // Trees well behind the camera only matter for their shadows close by.
        if (distance > VIEW_DISTANCE + 10 || (dx * fx + dz * fz < -16 && distance > 26)) continue;
        d.position.set(t.x - origin.x, t.y, t.z - origin.z);
        d.rotation.set(0, t.turn, 0);
        d.scale.setScalar(t.size);
        d.updateMatrix();
        // Near a dissolve band a tree is drawn at both levels, and the shader splits the pixels.
        const levels = this.buckets[t.model]!, [near, far] = TREE_BANDS;
        if (distance < near[1] + MARGIN) levels[0]!.add(d);
        if (distance > near[0] - MARGIN && distance < far[1] + MARGIN) levels[1]!.add(d);
        if (distance > far[0] - MARGIN) levels[2]!.add(d);
      }
    }
    for (const b of this.buckets) for (const level of b) level.finish(d, this.ready);
  }
}
