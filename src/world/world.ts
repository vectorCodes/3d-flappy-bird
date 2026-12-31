import { Group } from 'three/webgpu';
import type { Assets } from '../render/assets';
import { setMaterialOrigin, type Materials } from '../render/materials';
import { setPlaces } from '../render/place';
import { Chunk, createPlantKit, createSharedGrid } from './chunk';
import { CHUNKS_AHEAD, CHUNKS_BEHIND } from './limits';
import { Forest } from './forest';
import { Grass } from './grass';
import { FloatingOrigin } from './origin';
import { Pyramids } from './pyramids';
import { RiverPath, type PathPoint } from './path';
import { CHUNK_LENGTH } from './terrain';

const COUNT = CHUNKS_BEHIND + 1 + CHUNKS_AHEAD;

/** Endless valley made from a fixed ring of chunks, rebuilt in place as the bird moves on. */
export class World {
  readonly root = new Group();
  readonly origin = new FloatingOrigin();
  path: RiverPath;
  /** Total chunk builds, for the stability test. */
  builds = 0;
  private readonly chunks: Chunk[] = [];
  private readonly forest: Forest;
  private readonly grass: Grass;
  private readonly pyramids: Pyramids;
  private fresh = true;

  constructor(seed: number, assets: Assets, materials: Materials) {
    this.path = new RiverPath(seed);
    const kit = createPlantKit(assets, materials);
    const shared = createSharedGrid();
    for (let i = 0; i < COUNT; i++) {
      const chunk = new Chunk(kit, materials, shared);
      this.chunks.push(chunk);
      this.root.add(chunk.root);
    }
    this.forest = new Forest(assets, materials);
    this.grass = new Grass(assets.grassClump, materials.grassBlade);
    this.pyramids = new Pyramids(assets.pyramid, materials.pyramid);
    this.root.add(this.pyramids.mesh, this.forest.root, this.grass.root);
  }

  set grassDensity(share: number) { this.grass.density = share; }

  /** Call once the first picture has been drawn. */
  ready(): void { this.forest.ready = this.pyramids.ready = true; }

  /** Starts a new river, reusing every buffer. */
  reset(seed: number): void {
    this.path = new RiverPath(seed);
    this.origin.set(0, 0);
    for (const chunk of this.chunks) chunk.index = Number.NaN;
    this.grass.reset();
    this.fresh = true;
  }

  /** Returns true when the origin jumped, so other placed objects can follow. */
  update(s: number, bird: PathPoint, viewYaw: number): boolean {
    const moved = this.origin.follow(bird.x, bird.z);
    if (moved) for (const chunk of this.chunks) chunk.moveTo(this.origin);

    let changed = moved || this.fresh;
    if (changed) setMaterialOrigin(this.origin.x, this.origin.z);
    this.fresh = false;
    setPlaces(s, this.path, this.origin.z);

    const current = Math.floor(s / CHUNK_LENGTH);
    for (let i = current - CHUNKS_BEHIND; i <= current + CHUNKS_AHEAD; i++) {
      const chunk = this.chunks[((i % COUNT) + COUNT) % COUNT]!;
      if (chunk.index === i) continue;
      chunk.build(this.path, i, this.origin);
      this.builds++;
      changed = true;
    }
    if (changed) this.pyramids.update(this.path, (current - CHUNKS_BEHIND) * CHUNK_LENGTH, (current + CHUNKS_AHEAD + 1) * CHUNK_LENGTH, this.origin);
    this.forest.update(bird.x, bird.z, viewYaw, this.chunks, this.origin, changed);
    this.grass.update(s, this.path, this.origin, moved);
    this.path.discardBefore((current - CHUNKS_BEHIND) * CHUNK_LENGTH - 20);
    return moved;
  }
}
