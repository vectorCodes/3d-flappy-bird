import {
  BufferAttribute, BufferGeometry, DoubleSide, FrontSide, Group, InstancedMesh, MathUtils, Matrix4, Mesh, MeshBasicNodeMaterial, MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial, Vector3,
  type Material, type Node,
} from 'three/webgpu';
import {
  attribute, cameraPosition, float, floor, fract, instanceIndex, mix, normalGeometry, normalViewGeometry, normalWorldGeometry, positionGeometry,
  positionLocal, positionWorld, sin, smoothstep, texture, time, uniform, uv, varying, vec3,
} from 'three/tsl';
import { BIRD_KINDS, FEATHERED, LOOKS, type BirdKind } from '../core/birds';
import type { Sim } from '../game/sim';
import type { PathPoint } from '../world/path';
import type { Assets, PipParts } from './assets';
import { birdInside, caveGlow } from './cave';
import { ambientLight, nightAmount } from './lighting';
import { glow } from './materials';

/** Fur is this many copies of the body, each a little larger, with only hair tips left visible. */
const SHELLS = 17;
/** Hairs per metre. */
const HAIR_DENSITY = 100;

/** Pip's joints in metres, matching assets/blender/pip.py: shoulders, elbows measured from them, hips and neck. */
const PIP = { shoulder: [0.15, 0.045, -0.07], elbow: 0.29, hip: [0.1, -0.165, 0.4], neck: [0, 0.1, -0.2] } as const;

const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
const ease = MathUtils.smoothstep;
/** After falling in: seconds until it bursts out of the water, and when it first shakes itself, for how long and how often. */
export const SURFACES = 0.55;
const SHAKE = { from: 1.15, lasts: 0.65, every: 6.5 };

/** One set of colours for whichever bird is showing, so that changing birds never builds a new shader. */
const paint = {
  fur: uniform(0.1), rim: uniform(0), hoodAmount: uniform(0),
  root: uniform(new Vector3()), tip: uniform(new Vector3()), pale: uniform(new Vector3()), hood: uniform(new Vector3()), hoodEdge: uniform(new Vector3()),
  wing: uniform(new Vector3()), wingLight: uniform(new Vector3()), wingTip: uniform(new Vector3()), wingTipAmount: uniform(0),
  tail: uniform(new Vector3()), tailLight: uniform(new Vector3()), tailTip: uniform(new Vector3()), tailTipAmount: uniform(0),
  beak: uniform(new Vector3()), feet: uniform(new Vector3()), eye: uniform(new Vector3()),
};

export class BirdView {
  readonly root = new Group();
  private readonly body = new Group();
  private readonly models = {} as Record<BirdKind, { root: Group; wings: Group[] }>;
  private readonly forearms: Group[] = [];
  private readonly legs: Group[] = [];
  private readonly head = new Group();
  private readonly stars = dizzyStars();
  private kind: BirdKind = 'chick';
  /** How far it has spun in a tunnel, and how far it should have, in turns. */
  private spun = 0;
  /** 0..1, how fast it is spinning. */
  spinning = 0;
  /** Lets wing tips trail behind the shoulder on each beat. */
  private readonly bend = uniform(0);
  private angle = 0;
  private pitch = 0;
  private roll = 0;
  /** Seconds since it fell in the river. */
  afloatFor = 0;
  /** 0..1, how hard it is shaking the water off. */
  shaking = 0;

  constructor({ birds, pip, feather }: Assets) {
    const fur = furMaterial();
    const skin = new MeshStandardNodeMaterial({ roughness: 1 }); // under the fur
    const bare = attribute<'vec3'>('data', 'vec3');
    skin.colorNode = mix(paint.root, paint.hood, bare.z.mul(paint.hoodAmount)).mul(vec3(0.9, 0.62, 0.9));
    const plume = this.featherMaterial(feather, 'wing'), tail = this.featherMaterial(feather, 'tail');
    const beak = new MeshPhysicalNodeMaterial({ roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.3 });
    beak.colorNode = mix(paint.beak, paint.feet, bare.y).mul(bare.x);
    const eye = new MeshPhysicalNodeMaterial({ roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.04 });
    eye.colorNode = paint.eye;
    const pupil = new MeshPhysicalNodeMaterial({ color: 0x0b0806, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.03 });

    const identity = new Matrix4();
    for (const kind of FEATHERED) {
      const parts = birds[kind], root = new Group(), wings: Group[] = [];
      const add = (g: BufferGeometry, m: Material, parent = root, shadow = true) => {
        const mesh = new Mesh(g, m);
        mesh.castShadow = shadow;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        parent.add(mesh);
      };
      const shells = new InstancedMesh(parts.body, fur, SHELLS);
      for (let i = 0; i < SHELLS; i++) shells.setMatrixAt(i, identity);
      shells.frustumCulled = false;
      shells.receiveShadow = true;
      add(parts.body, skin);
      root.add(shells);
      add(parts.tail, tail);
      for (const [side, shape] of [[-1, parts.wingL], [1, parts.wingR]] as const) {
        const wing = new Group();
        wing.position.set(side * LOOKS[kind].shoulder, 0.09, -0.06);
        add(shape, plume, wing);
        root.add(wing);
        wings.push(wing);
      }
      add(parts.beak, beak);
      add(parts.eyes, eye);
      add(parts.pupils, pupil, root, false);
      this.body.add(root);
      this.models[kind] = { root, wings };
    }
    this.addPip(pip, pupil);
    this.root.add(this.body, this.stars);
    this.dimInTunnels();
    this.wear(this.kind);
  }

  /** Less daylight in a tunnel, and some of the mushrooms' colour instead. */
  private dimInTunnels(): void {
    const done = new Set<Material>();
    this.body.traverse((o) => {
      const m = o instanceof Mesh ? o.material as Material : null;
      if (!(m instanceof MeshStandardNodeMaterial) || done.has(m)) return;
      done.add(m);
      m.aoNode = (m.aoNode as Node<'float'> | null ?? float(1)).mul(birdInside.mul(0.45).oneMinus());
      if (m.colorNode) m.emissiveNode = (m.emissiveNode as Node<'vec3'> | null ?? vec3(0)).add((m.colorNode as Node<'vec3'>).mul(caveGlow.add(0.35)).mul(birdInside.mul(0.3)));
    });
  }

  private addPip(parts: PipParts, pupil: Material): void {
    const cloth = pipMaterial(false), eye = new MeshPhysicalNodeMaterial({ color: 0xfaf8f2, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.04 });
    const root = new Group(), wings: Group[] = [];
    const add = (g: BufferGeometry, m: Material, parent: Group, shadow = true) => {
      const mesh = new Mesh(g, m);
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      parent.add(mesh);
    };
    add(parts.body, cloth, root);
    add(parts.scarf, pipMaterial(true), root);
    this.head.position.set(...PIP.neck);
    add(parts.head, cloth, this.head);
    add(parts.eyes, eye, this.head);
    add(parts.pupils, pupil, this.head, false);
    root.add(this.head);
    for (const [sign, side] of [[-1, 'l'], [1, 'r']] as const) {
      const arm = new Group(), fore = new Group(), leg = new Group();
      arm.position.set(sign * PIP.shoulder[0], PIP.shoulder[1], PIP.shoulder[2]);
      fore.position.x = sign * PIP.elbow;
      leg.position.set(sign * PIP.hip[0], PIP.hip[1], PIP.hip[2]);
      add(parts[`upper-${side}`], cloth, arm);
      add(parts[`fore-${side}`], cloth, fore);
      add(parts[`leg-${side}`], cloth, leg);
      arm.add(fore);
      root.add(arm, leg);
      wings.push(arm);
      this.forearms.push(fore);
      this.legs.push(leg);
    }
    this.body.add(root);
    this.models.pip = { root, wings };
  }

  /** Shows everyone while the shaders compile, so that picking someone else never stutters. Returns what ends it. */
  showAll(): () => void {
    for (const k of BIRD_KINDS) this.models[k].root.visible = true;
    return () => this.wear(this.kind);
  }

  /** Shows one bird and hides the others. */
  wear(kind: BirdKind): void {
    this.kind = kind;
    for (const k of BIRD_KINDS) this.models[k].root.visible = k === kind;
    if (kind === 'pip') { paint.rim.value = 0.03; return; }
    const look = LOOKS[kind];
    for (const key of Object.keys(paint) as (keyof typeof paint)[]) {
      const value = look[key], to = paint[key];
      if (typeof value === 'number') (to as { value: number }).value = value;
      else (to.value as Vector3).set(...value);
    }
  }

  get angleOfSpin(): number { return this.spun * Math.PI * 2; }

  reset(): void { this.pitch = this.roll = this.afloatFor = this.shaking = this.spun = this.spinning = 0; }

  /** `p` is relative to the floating origin. After a fall it turns to face the camera, which looks along `cameraYaw`. */
  update(sim: Sim, p: PathPoint, y: number, turn: number, cameraYaw: number, dt: number): void {
    this.root.position.set(p.x, y, p.z);
    this.root.rotation.y = p.yaw;

    const dead = sim.phase === 'dead', pip = this.kind === 'pip';
    const afloat = dead && (this.afloatFor > 0 || y < 0.3);
    // Only for show from here on: the sim's bird stays put.
    if (afloat && !this.afloatFor) this.pitch = MathUtils.euclideanModulo(this.pitch + Math.PI, Math.PI * 2) - Math.PI;
    this.afloatFor = afloat ? this.afloatFor + dt : 0;
    const wet = this.afloatFor, up = ease(wet, SURFACES, 1.3);
    const shake = (wet - SHAKE.from) % SHAKE.every / SHAKE.lasts;
    this.shaking = afloat && shake > 0 && shake < 1 ? Math.sin(shake * Math.PI) : 0;
    if (afloat) {
      // Down into the deep, back out with a jump, then riding the ripples. Pip treads water with his head out.
      const plunge = Math.sin(wet * 4) * Math.exp(-2 * wet) * -2.2;
      const rest = (pip ? 0.04 + Math.sin(wet * 5.5) * 0.035 * up : 0.12) + Math.sin(wet * 2.3) * 0.035;
      this.root.position.y = MathUtils.lerp(y, rest, Math.min(wet * 6, 1)) + plunge;
      const toCamera = MathUtils.euclideanModulo(cameraYaw - p.yaw + Math.PI, Math.PI * 2) - Math.PI * 2 + 0.45;
      this.root.rotation.y += toCamera * ease(wet, 0.15, 1.1) + Math.sin(wet * 0.9) * 0.22 * up;
    }

    if (dead && !afloat && !calm.matches) this.pitch += 8.5 * dt; // head over heels
    else {
      const target = afloat ? (pip ? 1.2 : 0.12) + Math.sin(wet * 2.1) * 0.05 : dead ? -1.3 : sim.phase === 'ready' ? 0 : MathUtils.clamp(sim.vy * 0.07, -0.85, 0.45);
      // Tip up fast on a flap and nose down slowly, like the original.
      const rate = target > this.pitch ? 16 : 6;
      this.pitch += (target - this.pitch) * (1 - Math.exp(-rate * dt));
    }
    this.roll += ((afloat ? Math.sin(wet * 1.6) * 0.1 : dead ? 0.35 : MathUtils.clamp(turn * 3, -0.4, 0.4)) - this.roll) * (1 - Math.exp(-6 * dt));
    // One turn for each tap in a tunnel; quick taps add up to a faster spin.
    const left = calm.matches ? 0 : sim.spins - this.spun;
    this.spun = left > 0.002 ? this.spun + left * (1 - Math.exp(-7 * dt)) : sim.spins;
    this.spinning = Math.min(left * 1.6, 1);
    const wobble = Math.sin(wet * 40) * this.shaking;
    this.body.rotation.set(this.pitch, 0, this.roll + (pip ? 0 : wobble * 0.3) + this.spun * Math.PI * 2);

    // One strong beat per flap, settling into a glide with a slight tremble.
    const t = Math.min(sim.sinceFlap / 0.36, 1);
    const beat = Math.sin(t * Math.PI * 2) * (1 - t * 0.35);
    // In the river it splashes about in a panic, then calms down.
    const panic = Math.exp(-0.9 * Math.max(wet - SURFACES, 0));
    const angle = afloat ? (pip ? Math.sin(wet * 5) * 0.3 : 0.05 + Math.sin(wet * 24) * 0.6 * panic * panic) : dead ? 0.45 + Math.sin(sim.sinceDeath * 30) * 0.6
      : sim.phase === 'ready' ? 0.12 + Math.sin(sim.time * 10) * 0.55
        : 0.3 - beat * 0.95 + Math.sin(sim.time * 21) * 0.02;
    const speed = dt > 0 ? (angle - this.angle) / dt : 0;
    this.angle = angle;
    const drag = Math.min(Math.max(-speed * 0.05, -0.7), 0.7);
    this.bend.value += (drag - this.bend.value) * (1 - Math.exp(-22 * dt));
    const { wings } = this.models[this.kind];
    wings[0]!.rotation.z = -angle;
    wings[1]!.rotation.z = angle;
    // Birds fold their wings along their sides once they are calm. Pip's arms reach up and slap the water in turn.
    const fold = afloat ? ease(wet, 1.7, 2.5) * 1.25 : 0;
    for (const [i, sign] of [[0, -1], [1, 1]] as const) {
      const slap = afloat ? (0.2 + 0.5 * Math.sin(wet * (6 + 5 * panic) + (sign > 0 ? 0 : Math.PI)) * (0.35 + 0.65 * panic)) * up : 0;
      wings[i]!.rotation.y = pip ? sign * slap : -sign * fold;
      if (!pip) continue;
      // Elbows trail behind the shoulders, and his legs kick on every flap and paddle in the river.
      const kick = afloat ? Math.sin(wet * 6) * 0.45 : dead ? Math.sin(sim.sinceDeath * 26) * 0.6
        : sim.phase === 'ready' ? Math.sin(sim.time * 10) * 0.3 : Math.sin(t * Math.PI * 3) * (1 - t) * 0.6 + Math.sin(sim.time * 7) * 0.06;
      this.forearms[i]!.rotation.set(0, sign * slap * 0.6, sign * (this.bend.value * 1.1 + 0.12));
      this.legs[i]!.rotation.x = sign * kick - 0.05;
    }
    // His head stays level when his body hangs down in the water.
    if (pip) this.head.rotation.set(afloat ? -this.pitch * up : 0, 0, wobble * 0.5);

    const giddy = afloat ? ease(wet, 1, 1.4) * (1 - ease(wet, 5, 5.8)) : 0;
    this.stars.scale.setScalar(giddy);
    this.stars.position.y = pip ? 0.93 : 0.66;
    this.stars.rotation.set(0.16 * Math.sin(wet * 2.6), wet * 3.4, 0.16 * Math.cos(wet * 2.6));

    // A touch of squash and stretch gives each flap weight, and it flattens against whatever it hits.
    const squash = sim.phase === 'playing' ? Math.sin(t * Math.PI) * 0.05 : 0;
    const hit = dead && !afloat ? Math.exp(-11 * sim.sinceDeath) * 0.4 : 0;
    this.body.scale.set(1 - squash * 0.6 + hit * 0.5, 1 + squash + hit * 0.5, 1 - squash * 0.4 - hit);
  }

  private featherMaterial(map: Assets['feather'], on: 'wing' | 'tail'): MeshStandardNodeMaterial {
    const m = new MeshStandardNodeMaterial({ side: DoubleSide, alphaTest: 0.45, alphaToCoverage: true, roughness: 0.6 });
    const data = attribute<'vec3'>('data', 'vec3');
    const t = texture(map, uv());
    const plain = mix(paint[on], paint[`${on}Light`], data.y.mul(0.65).add(data.x.mul(0.35)));
    const color = mix(plain, paint[`${on}Tip`], smoothstep(0.7, 0.84, data.z).mul(paint[`${on}TipAmount`])).mul(t.r.mul(0.7).add(0.42));
    m.colorNode = color;
    m.opacityNode = t.a;
    m.emissiveNode = glow(color, 0.55).add(moonlit().mul(data.z.mul(0.2).add(0.04)));
    m.aoNode = data.z.mul(0.5).add(0.5);
    const reach = positionLocal.x.abs();
    m.positionNode = positionLocal.add(vec3(0, reach.mul(reach).mul(this.bend), 0));
    return m;
  }
}

/** Five gold stars in a ring, for a bird that has just hit its head. */
function dizzyStars(): Mesh {
  const position: number[] = [], shade: number[] = [], COUNT = 5, RING = 0.36;
  for (let n = 0; n < COUNT; n++) {
    const at = (n / COUNT) * Math.PI * 2;
    const corner = (i: number) => {
      const a = (i / 10) * Math.PI * 2, r = i % 2 ? 0.034 : 0.078;
      return [Math.sin(a) * r, Math.cos(a) * r] as const;
    };
    const put = (x: number, y: number, out: number, tone: number) => {
      position.push(Math.sin(at) * (RING + out) + Math.cos(at) * x, y, Math.cos(at) * (RING + out) - Math.sin(at) * x);
      shade.push(tone);
    };
    // Facets, light and dark in turn, on both sides.
    for (const side of [1, -1]) for (let i = 0; i < 10; i++) {
      put(0, 0, side * 0.022, i % 2 ? 1 : 0.72);
      for (const k of [i, i + 1]) put(...corner(k), 0, i % 2 ? 1 : 0.72);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('shade', new BufferAttribute(new Float32Array(shade), 1));
  const m = new MeshBasicNodeMaterial({ side: DoubleSide });
  m.colorNode = vec3(1.5, 0.95, 0.12).mul(attribute<'float'>('shade', 'float'));
  const mesh = new Mesh(g, m);
  mesh.frustumCulled = false;
  return mesh;
}

/** Light that keeps a dark bird readable, much stronger after dark. */
const moonlit = () => ambientLight.mul(paint.rim).mul(nightAmount.mul(2.4).add(1));

/** Skin, wool and hair, all from the model's own colours. The scarf also flutters, more towards its ends. */
function pipMaterial(flutter: boolean): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial({ roughness: 0.82, side: flutter ? DoubleSide : FrontSide });
  const color = attribute<'vec3'>('data', 'vec3');
  const facing = normalWorldGeometry.dot(cameraPosition.sub(positionWorld).normalize()).abs().clamp();
  m.colorNode = color;
  m.emissiveNode = glow(color, 0.3).add(moonlit().mul(facing.oneMinus().pow(3)));
  if (flutter) {
    const along = uv().y.oneMinus(); // the game's pictures run the other way up from Blender's
    const wave = sin(time.mul(15).sub(along.mul(8)).add(positionLocal.x.sign().mul(0.9)));
    m.positionNode = positionLocal.add(vec3(wave.mul(0.03), wave.mul(0.085), 0).mul(along));
  }
  return m;
}

function furMaterial(): MeshStandardNodeMaterial {
  const m = new MeshStandardNodeMaterial({ alphaTest: 0.5, alphaToCoverage: true, roughness: 0.85 });
  const data = attribute<'vec3'>('data', 'vec3'); // length, paleness, hood
  const height = float(instanceIndex).add(1).div(SHELLS);
  const length = data.x.mul(paint.fur);
  // Hair leans back and down, more towards the tip, and ruffles in the airflow.
  const ruffle = sin(time.mul(17).add(positionGeometry.z.mul(9)).add(positionGeometry.x.mul(6))).mul(0.12);
  const lean = vec3(ruffle, -0.3, 0.95);
  const flat = lean.sub(normalGeometry.mul(lean.dot(normalGeometry)));
  m.positionNode = positionGeometry.add(normalGeometry.mul(length.mul(height))).add(flat.mul(length.mul(height).mul(height).mul(0.95)));

  // Short plumage would show the grid behind the hairs as rings, so the grid is bent for sleek birds.
  const at = varying(positionGeometry);
  const bent = sin(at.yzx.mul(31)).add(sin(at.zxy.mul(73).add(1.3)).mul(0.7)).mul(paint.fur.oneMinus().sub(0.9).mul(34));
  const cell = at.mul(HAIR_DENSITY).add(bent);
  const id = floor(cell);
  const random = fract(sin(id.dot(vec3(127.1, 311.7, 74.7))).mul(43758.545));
  const other = fract(random.mul(57.31));
  const h = varying(height);
  const offset = fract(cell).sub(0.5).add(vec3(random, other, fract(other.mul(91.7))).sub(0.5).mul(0.35)).length();
  // Each hair is a cone: wide at the root, a point at its own random height.
  const width = float(1).sub(h.div(random.mul(0.4).add(0.68))).mul(0.85);
  m.opacityNode = width.sub(offset).mul(7).add(0.5).clamp();

  const pale = varying(data.y), hooded = varying(data.z).mul(paint.hoodAmount);
  // The hood shifts colour with the angle, which gives the crow its sheen.
  const facing = normalWorldGeometry.dot(cameraPosition.sub(positionWorld).normalize()).clamp();
  const hood = mix(paint.hoodEdge, paint.hood, smoothstep(0.35, 0.8, facing));
  const tip = mix(mix(paint.tip, paint.pale, pale), hood, hooded);
  const color = mix(mix(paint.root, hood.mul(0.75), hooded), tip, h.pow(0.7)).mul(other.mul(0.16).add(0.92));
  m.colorNode = color;
  m.aoNode = h.mul(0.5).add(0.5);
  m.normalNode = normalViewGeometry;
  m.emissiveNode = glow(color, 0.45).mul(h).add(moonlit().mul(facing.oneMinus().pow(3).add(0.03)));
  return m;
}
