import { BufferAttribute, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial } from 'three/webgpu';
import { attribute, cameraWorldMatrix, mix, positionGeometry, vec3, vec4 } from 'three/tsl';
import type { FloatingOrigin } from '../world/origin';
import { ambientLight, sunLight } from './lighting';

const COUNT = 220;
interface Look { color: number[]; size: number; life: number; gravity: number; drag: number; /** 1 shines by itself, 0 is lit by the sky. */ shine: number }
const LOOKS = {
  spark: { color: [0xffd24a, 0xfff0a8, 0xffb020], size: 0.034, life: 0.6, gravity: -4, drag: 0.35, shine: 1 },
  drop: { color: [0xd8f4f4, 0xffffff, 0xa8dfe4], size: 0.045, life: 1.15, gravity: -12, drag: 0.3, shine: 0 },
  fluff: { color: [0xffd23c, 0xffe27a, 0xf7b52a], size: 0.06, life: 1.5, gravity: -1.1, drag: 2.6, shine: 0 },
} satisfies Record<string, Look>;
interface Particle { look: Look; x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; size: number; color: Color }

const spread = (v: number) => (Math.random() * 2 - 1) * v;

/** Sparks, water drops and loose fluff, all in one draw. Positions are kept in world space, so origin jumps don't matter. */
export class Particles {
  readonly mesh: Mesh;
  /** Colours of loose feathers, to match the bird. */
  fluff: readonly number[] = LOOKS.fluff.color;
  private readonly live: Particle[] = [];
  private readonly place = new InstancedBufferAttribute(new Float32Array(COUNT * 4), 4).setUsage(DynamicDrawUsage);
  private readonly tint = new InstancedBufferAttribute(new Float32Array(COUNT * 4), 4).setUsage(DynamicDrawUsage);

  constructor() {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('place', this.place);
    g.setAttribute('tint', this.tint);
    g.instanceCount = COUNT;
    const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const place = attribute<'vec4'>('place', 'vec4'), tint = attribute<'vec4'>('tint', 'vec4');
    m.positionNode = place.xyz.add(cameraWorldMatrix.mul(vec4(positionGeometry.xy.mul(place.w), 0, 0)).xyz);
    m.colorNode = tint.rgb.mul(mix(ambientLight.mul(0.55).add(sunLight.mul(0.5)), vec3(1.8), tint.a));
    m.opacityNode = positionGeometry.xy.length().oneMinus().mul(1.6).clamp().mul(0.9);
    this.mesh = new Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  reset(): void { this.live.length = 0; }

  /** Positions and velocities are in world space; `force` is how fast pieces fly apart. */
  burst(kind: keyof typeof LOOKS, count: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, force: number, radius = 0.2): void {
    const look = LOOKS[kind], colors = kind === 'fluff' ? this.fluff : look.color;
    for (let i = 0; i < count; i++) {
      if (this.live.length >= COUNT) this.live.shift();
      this.live.push({
        look, x: x + spread(radius), y: y + spread(radius * 0.5), z: z + spread(radius),
        vx: vx + spread(force), vy: vy + spread(force), vz: vz + spread(force),
        age: -Math.random() * 0.06, size: look.size * (0.6 + Math.random() * 0.8),
        color: new Color(colors[i % colors.length]),
      });
    }
  }

  update(dt: number, origin: FloatingOrigin): void {
    const place = this.place.array, tint = this.tint.array;
    if (!this.live.length && place[3] === 0) return;
    for (let i = this.live.length - 1; i >= 0; i--) if ((this.live[i]!.age += dt) > this.live[i]!.look.life) this.live.splice(i, 1);
    place.fill(0);
    this.live.forEach((p, i) => {
      const { look } = p, slow = Math.exp(-look.drag * dt);
      p.vx *= slow;
      p.vz *= slow;
      p.vy = p.vy * slow + look.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (look === LOOKS.drop && p.y < 0 && p.vy < 0) p.age = look.life; // back in the river
      const left = 1 - Math.max(p.age, 0) / look.life;
      place.set([p.x - origin.x, p.y, p.z - origin.z, p.size * Math.min(left * 2.5, 1)], i * 4);
      tint.set([p.color.r, p.color.g, p.color.b, look.shine], i * 4);
    });
    this.place.needsUpdate = this.tint.needsUpdate = true;
  }
}
