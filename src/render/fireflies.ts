import {
  AdditiveBlending, BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, Vector3,
} from 'three/webgpu';
import { attribute, cameraWorldMatrix, mod, positionGeometry, sin, time, uniform, vec3, vec4 } from 'three/tsl';
import { createRng } from '../core/rng';
import type { FloatingOrigin } from '../world/origin';
import { nightAmount, rainAmount } from './lighting';

const COUNT = 110;
/** They fill a box this wide and long that travels with the bird, but each one stays put in the world. */
const WIDE = 46, LONG = 72;

/** Night-time fireflies in a single draw. By day they shrink to nothing. */
export class Fireflies {
  readonly mesh: Mesh;
  private readonly center = uniform(new Vector3());
  private readonly wrap = uniform(new Vector3());

  constructor() {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const rng = createRng(4), seeds = new Float32Array(COUNT * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = rng();
    g.setAttribute('seed', new InstancedBufferAttribute(seeds, 4));
    g.instanceCount = COUNT;

    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false });
    const seed = attribute<'vec4'>('seed', 'vec4');
    const t = time.mul(seed.w.mul(0.5).add(0.5)).add(seed.w.mul(40));
    const drift = vec3(sin(t.mul(0.9)), sin(t.mul(1.3)).mul(0.5), sin(t.mul(0.7).add(2)));
    const spot = vec3(mod(seed.x.mul(WIDE).sub(this.wrap.x), WIDE).sub(WIDE / 2), seed.y.mul(seed.y).mul(4.2).add(0.7),
      mod(seed.z.mul(LONG).sub(this.wrap.z), LONG).sub(LONG / 2));
    const blink = sin(t.mul(2.1)).mul(0.5).add(0.5).pow(2).mul(0.85).add(0.15);
    const size = nightAmount.sub(0.35).max(0).mul(rainAmount.oneMinus()).mul(0.26).mul(seed.w.mul(0.5).add(0.6));
    m.positionNode = this.center.add(spot).add(drift).add(cameraWorldMatrix.mul(vec4(positionGeometry.xy.mul(size), 0, 0)).xyz);
    const r = positionGeometry.xy.length();
    const core = r.mul(5).oneMinus().clamp(), halo = r.oneMinus().max(0).pow(2.5);
    m.colorNode = vec3(0.75, 1, 0.22).mul(halo.mul(0.7).add(core.mul(3))).mul(blink);
    this.mesh = new Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  /** x and z are the bird, relative to the origin; ahead is a point the box is centred on. */
  update(aheadX: number, aheadZ: number, origin: FloatingOrigin): void {
    const wrap = (v: number, size: number) => ((v % size) + size) % size;
    this.center.value.set(aheadX, 0, aheadZ);
    this.wrap.value.set(wrap(aheadX + origin.x, WIDE), 0, wrap(aheadZ + origin.z, LONG));
  }
}
