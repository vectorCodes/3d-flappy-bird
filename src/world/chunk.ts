import {
  BufferAttribute, BufferGeometry, CircleGeometry, Color, DynamicDrawUsage, Group, InstancedBufferAttribute,
  InstancedMesh, Mesh, MeshStandardMaterial, Object3D, type Material,
} from 'three/webgpu';
import { createRng } from '../core/rng';
import { noise2 } from '../core/noise';
import type { Assets } from '../render/assets';
import type { Materials } from '../render/materials';
import type { Tree } from './forest';
import type { FloatingOrigin } from './origin';
import type { PathPoint, RiverPath } from './path';
import { hidesPyramid, underPyramid } from './pyramids';
import { BLEND, placeOf, visitAt, type PlaceKind } from './places';
import {
  CHUNK_LENGTH, fillTerrain, fillWater, groundHeight, terrainIndices, VERTS, WATER_VERTS, waterIndices, wildness, worldOffset,
} from './terrain';

type PlantKind = 'rock' | 'flower' | 'lily';

/** Geometry and materials, shared by every chunk. */
export function createPlantKit(assets: Assets, m: Materials): Record<PlantKind, { geometry: BufferGeometry; material: Material; capacity: number; shadow: boolean }> {
  return {
    rock: { geometry: assets.rockShape, material: m.rock, capacity: 48, shadow: true },
    flower: { geometry: assets.flower, material: m.flower, capacity: 1000, shadow: false },
    lily: { geometry: new CircleGeometry(1, 30, 0.3, 5.7).rotateX(-Math.PI / 2), material: new MeshStandardMaterial({ roughness: 0.45 }), capacity: 56, shadow: false },
  };
}
export type PlantKit = ReturnType<typeof createPlantKit>;

const dummy = new Object3D();
const tint = new Color();
const at: PathPoint = { x: 0, z: 0, yaw: 0 };
/** Position in MODELS, src/render/assets.ts. */
const PINE = 2, PALM = 3, CACTUS = 4;
/** Flower colours, and how thickly they grow. */
const FLOWERS: Record<PlaceKind, { colors: number[]; amount: number }> = {
  valley: { colors: [0xd8231f, 0xd8231f, 0x3f5fd0, 0xf4f1e6, 0xf2c230], amount: 1 },
  autumn: { colors: [0xc8641e, 0xb8860b, 0x8a2f4a], amount: 0.35 },
  snow: { colors: [0xffffff], amount: 0 },
  desert: { colors: [0xe8557a, 0xf2c230], amount: 0.12 },
  blossom: { colors: [0xf09ab8, 0xf6d5e0, 0xffffff, 0xb58be0], amount: 1.3 },
};
/** The place at `s`, with borders blurred by a 0 to 1 random number so that plants mingle there. */
const kindAt = (s: number, blur: number): PlaceKind => placeOf(visitAt(s + (blur - 0.5) * 1.6 * BLEND)).kind;

/** Fixed-capacity instances that can be refilled without allocating. */
class Batch {
  readonly mesh: InstancedMesh;
  private used = 0;

  constructor(kit: PlantKit[PlantKind]) {
    this.mesh = new InstancedMesh(kit.geometry, kit.material, kit.capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(kit.capacity * 3), 3).setUsage(DynamicDrawUsage);
    this.mesh.castShadow = kit.shadow;
    this.mesh.receiveShadow = true;
  }

  begin(): void { this.used = 0; }

  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, turn: number, tilt: number, color: Color): void {
    if (this.used >= this.mesh.instanceMatrix.count) return;
    dummy.position.set(x, y, z);
    dummy.rotation.set(tilt, turn, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    this.mesh.setMatrixAt(this.used, dummy.matrix);
    this.mesh.setColorAt(this.used++, color);
  }

  end(): void {
    // Three.js compiles a separate shader for counts of 1 or less, so pad to two to avoid a hitch.
    while (this.used < 2) this.add(0, -50, 0, 0.001, 0.001, 0.001, 0, 0, tint);
    this.mesh.count = this.used;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
    this.mesh.computeBoundingSphere();
  }
}

/** One reusable stretch of valley. `build` overwrites its buffers in place. */
export class Chunk {
  readonly root = new Group();
  readonly trees: Tree[] = [];
  index = Number.NaN;
  private readonly corner = { x: 0, z: 0 };
  private readonly position = new BufferAttribute(new Float32Array(VERTS * 3), 3).setUsage(DynamicDrawUsage);
  private readonly normal = new BufferAttribute(new Float32Array(VERTS * 3), 3).setUsage(DynamicDrawUsage);
  private readonly blend = new BufferAttribute(new Float32Array(VERTS * 3), 3).setUsage(DynamicDrawUsage);
  private readonly waterPosition = new BufferAttribute(new Float32Array(WATER_VERTS * 3), 3).setUsage(DynamicDrawUsage);
  private readonly flow = new BufferAttribute(new Float32Array(WATER_VERTS * 2), 2).setUsage(DynamicDrawUsage);
  private readonly ground: Mesh;
  private readonly water: Mesh;
  private readonly plants: Record<PlantKind, Batch>;

  constructor(kit: PlantKit, materials: Materials, shared: SharedGrid) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('normal', this.normal);
    geometry.setAttribute('blend', this.blend);
    geometry.setIndex(shared.ground);
    this.ground = new Mesh(geometry, materials.ground);
    this.ground.receiveShadow = true;
    const surface = new BufferGeometry();
    surface.setAttribute('position', this.waterPosition);
    surface.setAttribute('normal', shared.waterNormal);
    surface.setAttribute('flow', this.flow);
    surface.setIndex(shared.water);
    this.water = new Mesh(surface, materials.river);
    this.water.receiveShadow = true;
    this.root.add(this.ground, this.water);
    this.plants = Object.fromEntries(
      Object.entries(kit).map(([kind, part]) => [kind, new Batch(part)])) as Record<PlantKind, Batch>;
    for (const batch of Object.values(this.plants)) this.root.add(batch.mesh);
  }

  build(path: RiverPath, index: number, origin: FloatingOrigin): void {
    this.index = index;
    path.sample(index * CHUNK_LENGTH, at);
    this.corner.x = at.x;
    this.corner.z = at.z;
    fillTerrain(path, index, this.corner, this.position.array as Float32Array,
      this.normal.array as Float32Array, this.blend.array as Float32Array);
    this.position.needsUpdate = this.normal.needsUpdate = this.blend.needsUpdate = true;
    this.ground.geometry.computeBoundingSphere();
    fillWater(path, index, this.corner, this.waterPosition.array as Float32Array, this.flow.array as Float32Array);
    this.waterPosition.needsUpdate = this.flow.needsUpdate = true;
    this.water.geometry.computeBoundingSphere();
    this.plant(path);
    this.moveTo(origin);
  }

  moveTo(origin: FloatingOrigin): void {
    this.root.position.set(this.corner.x - origin.x, 0, this.corner.z - origin.z);
  }

  private plant(path: RiverPath): void {
    const { seed } = path;
    const { rock, flower, lily } = this.plants;
    const rng = createRng(seed ^ Math.imul(this.index + 7919, 0x9e3779b1));
    for (const batch of Object.values(this.plants)) batch.begin();

    let x = 0, y = 0, z = 0;
    const put = (s: number, offset: number) => {
      path.sample(s, at);
      const wx = at.x + worldOffset(offset, at.yaw);
      y = groundHeight(offset, wx, at.z, wildness(s, offset, seed), seed);
      x = wx - this.corner.x;
      z = at.z - this.corner.z;
    };
    const start = this.index * CHUNK_LENGTH;

    this.trees.length = 0;
    for (let i = 0; i < 175; i++) {
      const s = start + rng() * CHUNK_LENGTH;
      const side = rng() < 0.5 ? -1 : 1;
      const offset = side * (13.5 + rng() ** 1.5 * 95);
      const [size, turn, pick, keep] = [0.72 + rng() ** 1.5 * 0.6, rng() * 6.28, rng(), rng()];
      const wild = wildness(s, side, seed), inland = Math.abs(offset);
      if (keep > 0.4 + 0.6 * wild) continue;
      // Pines take over on wild, high ground.
      const kind = kindAt(s, (turn * 7.3) % 1), roll = (pick * 17.9) % 1;
      const pines = Math.min(0.08 + 0.55 * wild, 0.5) * Math.min(inland / 40, 1.3) * (kind === 'valley' ? 1 : 0.35);
      let model = pick > 1 - pines ? PINE : i % 2;
      if (kind === 'snow') {
        if (roll > 0.8) continue;
        model = PINE;
      } else if (kind === 'desert') {
        // Palms drink from the river; cacti stand scattered over the sand.
        const oasis = inland < 27;
        if (roll > (oasis ? 0.75 : 0.42) || underPyramid(s, offset)) continue;
        model = oasis && pick < 0.8 ? PALM : CACTUS;
      }
      put(s, offset);
      this.trees.push({ x: x + this.corner.x, y: y - 0.1, z: z + this.corner.z, size, turn, model });
    }

    for (let i = 0; i < 26; i++) {
      const s = start + rng() * CHUNK_LENGTH;
      const nearWater = rng() < 0.6;
      const offset = (rng() < 0.5 ? -1 : 1) * (nearWater ? 7.6 + rng() * 2 : 12 + rng() * 50);
      const size = (nearWater ? 0.25 : 0.5) + rng() ** 2 * (nearWater ? 0.7 : 1.8);
      const grey = 0.65 + rng() * 0.4;
      put(s, offset);
      tint.setRGB(grey, grey, grey * 0.93);
      rock.add(x, y + size * 0.15, z, size, size * 0.75, size * 1.2, rng() * 6.28, rng() * 0.6, tint);
    }

    // Great weathered boulders stand in the desert.
    for (let i = 0; i < 9; i++) {
      const s = start + rng() * CHUNK_LENGTH, offset = (rng() < 0.5 ? -1 : 1) * (34 + rng() * 60), size = 3 + rng() ** 2 * 7, turn = rng() * 6.28;
      if (kindAt(s, 0.5) !== 'desert' || hidesPyramid(s, offset)) continue;
      put(s, offset);
      tint.setRGB(0.95, 0.92, 0.88);
      rock.add(x, y + size * 0.25, z, size, size * (0.7 + turn * 0.1), size * 1.1, turn, 0.1, tint);
    }

    // Flowers grow in patches of mostly one colour, thickest in open meadow.
    for (let patch = 0; patch < 16; patch++) {
      const s0 = start + rng() * CHUNK_LENGTH;
      const side = rng() < 0.5 ? -1 : 1;
      const o0 = 11 + rng() ** 1.5 * 22;
      const { colors, amount: share } = FLOWERS[kindAt(s0, 0.5)];
      const hue = Math.floor(rng() * colors.length);
      const amount = share * noise2(s0 / 60, side * 9, seed + 5) * (1 - 0.6 * wildness(s0, side, seed)) * 190;
      for (let i = 0; i < amount; i++) {
        const s = Math.min(Math.max(s0 + (rng() + rng() - 1) * 4.5, start), start + CHUNK_LENGTH);
        const offset = side * Math.max(o0 + (rng() + rng() - 1) * 3.2, 9.8);
        const size = 0.9 + rng() * 0.6;
        tint.set(colors[rng() < 0.85 ? hue : Math.floor(rng() * colors.length)]!);
        put(s, offset);
        flower.add(x, y - 0.05, z, size, size * 1.1, size, rng() * 6.28, 0, tint);
      }
    }

    for (let i = 0; i < 24; i++) {
      const s = start + rng() * CHUNK_LENGTH;
      const offset = (rng() < 0.5 ? -1 : 1) * (2 + rng() * 4.4);
      let size = 0.25 + rng() * 0.4;
      put(s, offset);
      tint.setRGB(0.12 + rng() * 0.08, 0.38, 0.06);
      const kind = kindAt(s, rng());
      if (kind === 'snow') { size *= 1.5; tint.setRGB(0.7, 0.82, 0.92); } // ice floes
      else if (kind === 'desert' && i % 3) continue;
      const turn = rng() * 6.28;
      lily.add(x, 0.03, z, size, 1, size, turn, 0, tint);
      // A second pad fills the notch, which makes an uneven slab of ice.
      if (kind === 'snow') lily.add(x, 0.034, z, size * 0.85, 1, size * 1.15, turn + 2.6, 0, tint);
    }
    for (const batch of Object.values(this.plants)) batch.end();
  }
}

/** Buffers that are identical in every chunk. */
export function createSharedGrid() {
  const up = new Float32Array(WATER_VERTS * 3);
  for (let i = 1; i < up.length; i += 3) up[i] = 1;
  return {
    ground: new BufferAttribute(new Uint16Array(terrainIndices()), 1),
    water: new BufferAttribute(new Uint16Array(waterIndices()), 1),
    waterNormal: new BufferAttribute(up, 3),
  };
}
type SharedGrid = ReturnType<typeof createSharedGrid>;
