import { DynamicDrawUsage, InstancedMesh, Object3D, type BufferGeometry, type Material } from 'three/webgpu';
import type { FloatingOrigin } from './origin';
import type { PathPoint, RiverPath } from './path';
import { borderAfter, placeOf, visitAt } from './places';
import { groundHeight, wildness, worldOffset } from './terrain';

/** `s` along the river and `offset` metres from its centre; negative is the left bank. */
export interface Pyramid { s: number; offset: number; size: number; turn: number }

/** Half the width of the model in assets/blender/desert.py. */
const HALF = 20;

/** Two pairs in every desert, one of each pair on either bank, set well back from the pipes. */
export function pyramidsIn(visit: number): Pyramid[] {
  if (visit < 0 || placeOf(visit).kind !== 'desert') return [];
  const start = visit ? borderAfter(visit - 1) : 0, length = borderAfter(visit) - start;
  return [
    { s: start + length * 0.24, offset: -70, size: 0.66, turn: 0.3 },
    { s: start + length * 0.24 + 16, offset: 68, size: 0.54, turn: -0.25 },
    { s: start + length * 0.64, offset: 74, size: 0.7, turn: 0.2 },
    { s: start + length * 0.64 + 18, offset: -67, size: 0.52, turn: -0.35 },
  ];
}

/** Whether a pyramid stands here, so that nothing grows through it. */
export function underPyramid(s: number, offset: number): boolean {
  return pyramidsIn(visitAt(s)).some((p) => Math.abs(s - p.s) < HALF * p.size * 1.35 && Math.abs(offset - p.offset) < HALF * p.size * 1.35);
}

/** Whether something tall here would hide a pyramid from the river. */
export function hidesPyramid(s: number, offset: number): boolean {
  return pyramidsIn(visitAt(s)).some((p) => s > p.s - 75 && s < p.s + 25 && offset * p.offset > 0);
}

const at: PathPoint = { x: 0, z: 0, yaw: 0 };

export class Pyramids {
  readonly mesh: InstancedMesh;
  /** Until this is set it is always drawn, so that its shader is ready before the first desert. */
  ready = false;
  private readonly dummy = new Object3D();

  constructor(shape: BufferGeometry, material: Material) {
    this.mesh = new InstancedMesh(shape, material, 8);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
  }

  /** `from` and `to` are the stretch of river that is loaded. */
  update(path: RiverPath, from: number, to: number, origin: FloatingOrigin): void {
    const d = this.dummy;
    let used = 0;
    for (let visit = visitAt(from); visit <= visitAt(to); visit++) {
      for (const p of pyramidsIn(visit)) {
        if (p.s < from || p.s > to || used >= 8) continue;
        path.sample(p.s, at);
        const x = at.x + worldOffset(p.offset, at.yaw);
        d.position.set(x - origin.x, groundHeight(p.offset, x, at.z, wildness(p.s, p.offset, path.seed), path.seed) - 0.6, at.z - origin.z);
        d.rotation.set(0, at.yaw + p.turn, 0);
        d.scale.setScalar(p.size);
        d.updateMatrix();
        this.mesh.setMatrixAt(used++, d.matrix);
      }
    }
    this.mesh.visible = used > 0 || !this.ready;
    // Counts of 1 or less make three.js compile another shader.
    d.position.set(0, -200, 0); d.scale.setScalar(0.001); d.updateMatrix();
    while (used < 2) this.mesh.setMatrixAt(used++, d.matrix);
    this.mesh.count = used;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
