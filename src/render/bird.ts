import {
  DoubleSide, Group, InstancedMesh, Matrix4, Mesh, MeshPhysicalNodeMaterial, MeshStandardNodeMaterial,
  type BufferGeometry, type Material,
} from 'three/webgpu';
import {
  attribute, float, floor, fract, instanceIndex, mix, normalGeometry, normalViewGeometry, positionGeometry,
  positionLocal, sin, texture, time, uniform, uv, varying, vec3,
} from 'three/tsl';
import type { Sim } from '../game/sim';
import type { PathPoint } from '../world/path';
import type { Assets } from './assets';
import { glow } from './materials';

/** Fur is this many copies of the body, each a little larger, with only hair tips left visible. */
const SHELLS = 17;
const FUR_LENGTH = 0.1;
/** Hairs per metre. */
const HAIR_DENSITY = 100;

export class BirdView {
  readonly root = new Group();
  private readonly body = new Group();
  private readonly wings: Group[] = [];
  /** Lets wing tips trail behind the shoulder on each beat. */
  private readonly bend = uniform(0);
  private angle = 0;
  private pitch = 0;
  private roll = 0;
  /** Seconds since it fell in the river. */
  private afloatFor = 0;

  constructor({ bird, feather }: Assets) {
    const fur = furMaterial();
    const shells = new InstancedMesh(bird.body, fur, SHELLS);
    const identity = new Matrix4();
    for (let i = 0; i < SHELLS; i++) shells.setMatrixAt(i, identity);
    shells.frustumCulled = false;
    shells.receiveShadow = true;

    const add = (g: BufferGeometry, m: Material, parent = this.body, shadow = true) => {
      const mesh = new Mesh(g, m);
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      parent.add(mesh);
    };
    add(bird.body, new MeshStandardNodeMaterial({ color: 0xd98a10, roughness: 1 })); // skin under the fur
    this.body.add(shells);

    const plume = this.featherMaterial(feather);
    add(bird.tail, plume);
    for (const [side, shape] of [[-1, bird.wingL], [1, bird.wingR]] as const) {
      const wing = new Group();
      wing.position.set(side * 0.33, 0.09, -0.06);
      add(shape, plume, wing);
      this.body.add(wing);
      this.wings.push(wing);
    }
    const beak = new MeshPhysicalNodeMaterial({ roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.3 });
    beak.colorNode = vec3(0.95, 0.2, 0.02).mul(attribute<'vec3'>('data', 'vec3').x);
    add(bird.beak, beak);
    add(bird.eyes, new MeshPhysicalNodeMaterial({ color: 0xfaf8f2, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.04 }));
    add(bird.pupils, new MeshPhysicalNodeMaterial({ color: 0x0b0806, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.03 }), this.body, false);
    this.root.add(this.body);
  }

  reset(): void { this.pitch = this.roll = this.afloatFor = 0; }

  /** `p` is relative to the floating origin. */
  update(sim: Sim, p: PathPoint, y: number, turn: number, dt: number): void {
    this.root.position.set(p.x, y, p.z);
    this.root.rotation.y = p.yaw;

    const dead = sim.phase === 'dead';
    // Tumble while falling, then bob to the surface the right way up.
    const afloat = dead && y < 0.3;
    // It plunges under, pops up again and then rides the ripples. Only for show: the sim's bird stays put.
    this.afloatFor = afloat ? this.afloatFor + dt : 0;
    const wet = this.afloatFor;
    if (afloat) this.root.position.y += Math.sin(wet * 5.2) * Math.exp(-2.6 * wet) * -1.15 + Math.sin(wet * 3) * 0.03 * Math.min(wet, 1);
    const targetPitch = afloat ? 0.12 + Math.sin(sim.sinceDeath * 2.1) * 0.06 : dead ? -1.3 : sim.phase === 'ready' ? 0 : Math.min(Math.max(sim.vy * 0.07, -0.85), 0.45);
    // Tip up fast on a flap and nose down slowly, like the original.
    const rate = targetPitch > this.pitch ? 16 : 6;
    this.pitch += (targetPitch - this.pitch) * (1 - Math.exp(-rate * dt));
    this.roll += ((afloat ? 0.16 + Math.sin(sim.sinceDeath * 1.6) * 0.1 : dead ? 0.9 : Math.min(Math.max(turn * 3, -0.4), 0.4)) - this.roll) * (1 - Math.exp(-6 * dt));
    this.body.rotation.set(this.pitch, 0, this.roll);

    // One strong beat per flap, settling into a glide with a slight tremble.
    const t = Math.min(sim.sinceFlap / 0.36, 1);
    const beat = Math.sin(t * Math.PI * 2) * (1 - t * 0.35);
    const angle = afloat ? -0.12 : dead ? 0.8
      : sim.phase === 'ready' ? 0.12 + Math.sin(sim.time * 10) * 0.55
        : 0.3 - beat * 0.95 + Math.sin(sim.time * 21) * 0.02;
    const speed = dt > 0 ? (angle - this.angle) / dt : 0;
    this.angle = angle;
    const drag = Math.min(Math.max(-speed * 0.05, -0.7), 0.7);
    this.bend.value += (drag - this.bend.value) * (1 - Math.exp(-22 * dt));
    this.wings[0]!.rotation.z = -angle;
    this.wings[1]!.rotation.z = angle;
    // A touch of squash and stretch gives each flap weight.
    const squash = sim.phase === 'playing' ? Math.sin(t * Math.PI) * 0.05 : 0;
    this.body.scale.set(1 - squash * 0.6, 1 + squash, 1 - squash * 0.4);
  }

  private featherMaterial(map: Assets['feather']): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial({ side: DoubleSide, alphaTest: 0.45, alphaToCoverage: true, roughness: 0.6 });
    const data = attribute<'vec3'>('data', 'vec3');
    const t = texture(map, uv());
    const color = mix(vec3(0.95, 0.42, 0.014), vec3(1, 0.65, 0.05), data.y.mul(0.65).add(data.x.mul(0.35))).mul(t.r.mul(0.7).add(0.42));
    m.colorNode = color;
    m.opacityNode = t.a;
    m.emissiveNode = glow(color, 0.55);
    m.aoNode = data.z.mul(0.5).add(0.5);
    const reach = positionLocal.x.abs();
    m.positionNode = positionLocal.add(vec3(0, reach.mul(reach).mul(this.bend), 0));
    return m;
  }
}

function furMaterial(): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial({ alphaTest: 0.5, alphaToCoverage: true, roughness: 0.85 });
  const data = attribute<'vec3'>('data', 'vec3'); // length, paleness
  const height = float(instanceIndex).add(1).div(SHELLS);
  const length = data.x.mul(FUR_LENGTH);
  // Hair leans back and down, more towards the tip, and ruffles in the airflow.
  const ruffle = sin(time.mul(17).add(positionGeometry.z.mul(9)).add(positionGeometry.x.mul(6))).mul(0.12);
  const lean = vec3(ruffle, -0.3, 0.95);
  const flat = lean.sub(normalGeometry.mul(lean.dot(normalGeometry)));
  m.positionNode = positionGeometry.add(normalGeometry.mul(length.mul(height))).add(flat.mul(length.mul(height).mul(height).mul(0.95)));

  const cell = varying(positionGeometry).mul(HAIR_DENSITY);
  const id = floor(cell);
  const random = fract(sin(id.dot(vec3(127.1, 311.7, 74.7))).mul(43758.545));
  const other = fract(random.mul(57.31));
  const h = varying(height);
  const offset = fract(cell).sub(0.5).add(vec3(random, other, fract(other.mul(91.7))).sub(0.5).mul(0.35)).length();
  // Each hair is a cone: wide at the root, a point at its own random height.
  const width = float(1).sub(h.div(random.mul(0.4).add(0.68))).mul(0.85);
  m.opacityNode = width.sub(offset).mul(7).add(0.5).clamp();

  const pale = varying(data.y);
  const tip = mix(vec3(1, 0.72, 0.07), vec3(1, 0.86, 0.34), pale);
  const color = mix(vec3(0.95, 0.5, 0.03), tip, h.pow(0.7)).mul(other.mul(0.16).add(0.92));
  m.colorNode = color;
  m.aoNode = h.mul(0.5).add(0.5);
  m.normalNode = normalViewGeometry;
  m.emissiveNode = glow(color, 0.45).mul(h);
  return m;
}
