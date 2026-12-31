import { DynamicDrawUsage, Group, InstancedMesh, Object3D, RingGeometry, type BufferGeometry, type Material } from 'three/webgpu';
import { hash2 } from '../core/noise';
import { CONFIG as C } from '../game/config';
import type { Pipe } from '../game/sim';
import type { FloatingOrigin } from '../world/origin';
import type { PathPoint, RiverPath } from '../world/path';
import type { Assets } from './assets';
import type { Materials } from './materials';

/** High enough that the open top end is never on screen, even in portrait. */
const TOP = 120;
const BOTTOM = -2;

/** Every pipe in five instanced draws. Rewritten only when the pipe list changes. */
export class PipesView {
  readonly root = new Group();
  private readonly shafts: InstancedMesh;
  private readonly lips: InstancedMesh;
  private readonly elbows: InstancedMesh;
  private readonly rocks: InstancedMesh;
  private readonly foam: InstancedMesh;
  private readonly all: InstancedMesh[];
  private readonly dummy = new Object3D();
  private readonly point: PathPoint = { x: 0, z: 0, yaw: 0 };
  private firstPipe: Pipe | undefined;

  constructor({ pipe }: Assets, m: Materials) {
    const n = C.pipesAhead;
    const make = (g: BufferGeometry, material: Material, count: number, shadow = true) => {
      const mesh = new InstancedMesh(g, material, count);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      return mesh;
    };
    this.shafts = make(pipe.shaft, m.pipeShaft, n * 2);
    this.lips = make(pipe.lip, m.pipe, n * 2);
    this.elbows = make(pipe.elbow, m.pipe, n);
    this.rocks = make(pipe.rocks, m.rock, n);
    this.foam = make(new RingGeometry(1, 3.1, 40, 1).rotateX(-Math.PI / 2), m.pipeFoam, n, false);
    this.foam.renderOrder = 1; // after the river surface
    this.all = [this.shafts, this.lips, this.elbows, this.rocks, this.foam];
    this.root.add(...this.all);
  }

  update(pipes: readonly Pipe[], path: RiverPath, origin: FloatingOrigin, originMoved: boolean): void {
    if (pipes[0] === this.firstPipe && !originMoved) return;
    this.firstPipe = pipes[0];
    let elbows = 0;
    // Slots follow the pipe's number, so a pipe keeps its wear pattern for its whole life.
    for (const p of pipes) {
      const i = p.index % C.pipesAhead;
      const chance = (salt: number) => hash2(p.index, salt, path.seed);
      path.sample(p.s, this.point);
      this.point.x -= origin.x;
      this.point.z -= origin.z;
      const low = p.gapY - p.gap / 2, high = p.gapY + p.gap / 2, turn = chance(1) * 6.28;
      this.put(this.shafts, i * 2, BOTTOM, low - 0.4 - BOTTOM, turn);
      this.put(this.shafts, i * 2 + 1, high + 0.4, TOP - high, turn);
      this.put(this.lips, i * 2, low, 1, turn);
      this.put(this.lips, i * 2 + 1, high, 1, turn, Math.PI);
      this.put(this.rocks, i, 0, 0.9 + chance(2) * 0.3, turn);
      this.put(this.foam, i, 0.015, 1, 0);
      // Some top pipes branch off sideways and down into the bank, always clear of the flight path.
      if (chance(3) < 0.45) {
        const heading = this.point.yaw + (chance(4) < 0.5 ? Math.PI : 0);
        this.put(this.elbows, elbows++, high + 2.6 + chance(5) * 2.5, 1, heading);
      }
    }
    // Keep at least two instances: smaller counts make three.js compile another shader.
    while (elbows < 2) this.put(this.elbows, elbows++, -200, 1, 0);
    this.elbows.count = elbows;
    for (const mesh of this.all) mesh.instanceMatrix.needsUpdate = true;
  }

  private put(mesh: InstancedMesh, i: number, y: number, scaleY: number, turn: number, flip = 0): void {
    const d = this.dummy;
    d.position.set(this.point.x, y, this.point.z);
    d.rotation.set(flip, turn, 0);
    d.scale.set(1, scaleY, 1);
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
  }
}
