import {
  AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, DynamicDrawUsage, FrontSide, Group, InstancedMesh, Matrix4, Mesh, MeshBasicNodeMaterial,
  Quaternion, Vector3, type Material,
} from 'three/webgpu';
import { attribute, cameraPosition, float, mix, normalWorldGeometry, positionWorld, sin, smoothstep, texture, time, uniform, uv, vec3 } from 'three/tsl';
import { hash2, smoothstep as ease } from '../core/noise';
import { CONFIG } from '../game/config';
import { tunnelAt, type Tunnel } from '../game/course';
import type { FloatingOrigin } from '../world/origin';
import type { PathPoint, RiverPath } from '../world/path';
import { placeOf, type PlaceKind } from '../world/places';
import type { Assets } from './assets';
import { caveGlow, caveSpan, covered } from './cave';
import { ambientLight, sunLight } from './lighting';
import type { Materials } from './materials';
import { placeAt } from './place';

const T = CONFIG.tunnel;
/** Rings along the tube and corners around it. */
const RINGS = 84, SIDES = 44;
const OUTER = T.radius + 0.85;
/** The floor is flat, just above the riverbed. */
const FLOOR = -1.1;
/** Metres of wall covered by one stone picture, five of which go around. */
const PICTURE = 6.9;
const MUSHROOMS = 40, HANGING = 26, STREAKS = 64;

/** Colour of the light inside: a taste of the place it leads to. */
const GLOW: Record<PlaceKind, readonly [number, number, number]> = {
  valley: [0.2, 1, 0.42], autumn: [1, 0.4, 0.07], snow: [0.26, 0.66, 1], desert: [1, 0.66, 0.16], blossom: [1, 0.26, 0.62],
};

/** Daylight reaching in from outside. */
const daylight = ambientLight.mul(0.42).add(sunLight.mul(0.3));

/**
 * The stone tunnel between two places. There is one set of meshes: it is bent along the river again for each tunnel
 * while that is still far off in the haze. Its light is baked into the corners of the wall at the same time.
 */
export class TunnelView {
  readonly root = new Group();
  private readonly shell = new Group();
  private readonly outer: Mesh;
  private readonly inner: Mesh;
  private readonly mouths: [Mesh, Mesh];
  private readonly mushrooms: InstancedMesh;
  private readonly roots: InstancedMesh;
  private readonly icicles: InstancedMesh;
  private readonly streaks: InstancedMesh;
  private readonly draft = uniform(0);
  private readonly anchor = { x: 0, z: 0 };
  private readonly at: PathPoint = { x: 0, z: 0, yaw: 0 };
  private readonly matrix = new Matrix4();
  private built = -1;
  private ride = 0;
  private wind = 0;
  /** Until this is set everything is drawn, so that its shaders are ready before the first tunnel. */
  ready = false;

  constructor(assets: Assets, materials: Materials) {
    const { tunnel } = assets;
    this.outer = new Mesh(tube(false), materials.pipe);
    this.inner = new Mesh(tube(true), wallMaterial(assets));
    this.mouths = [new Mesh(tunnel.mouth, materials.pipe), new Mesh(tunnel.mouth, materials.pipe)];
    this.outer.castShadow = true;
    for (const mesh of [this.outer, ...this.mouths]) mesh.receiveShadow = true;
    for (const mesh of this.mouths) mesh.castShadow = true;
    const many = (g: BufferGeometry, m: Material, count: number) => {
      const mesh = new InstancedMesh(g, m, count);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      return mesh;
    };
    this.mushrooms = many(tunnel.mushrooms, mushroomMaterial(), MUSHROOMS);
    this.roots = many(tunnel.roots, hangingMaterial(false), HANGING);
    this.icicles = many(tunnel.icicles, hangingMaterial(true), HANGING);
    const air = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending });
    air.colorNode = vec3(0.75, 0.9, 0.95).mul(ambientLight.mul(0.5).add(0.25));
    air.opacityNode = smoothstep(0, 0.35, uv().x).mul(smoothstep(1, 0.65, uv().x)).mul(this.draft);
    this.streaks = many(new BoxGeometry(0.035, 0.035, 2.6), air, STREAKS);
    this.streaks.renderOrder = 2;
    this.shell.add(this.outer, this.inner, ...this.mouths, this.mushrooms, this.roots, this.icicles);
    this.root.add(this.shell, this.streaks);
    this.root.traverse((o) => { o.frustumCulled = false; });
  }

  /** A new river: everything has to be bent again. */
  reset(): void {
    this.built = -1;
    this.ride = 0;
    this.wind = 0;
  }

  /** `s` is the bird. `dt` moves the air. */
  update(s: number, path: RiverPath, origin: FloatingOrigin, dt: number): void {
    // Keep the last one until it is far behind the camera.
    while (tunnelAt(this.ride).exit + 70 < s) this.ride++;
    const tunnel = tunnelAt(this.ride), near = tunnel.mouth - s < 230;
    if ((near || !this.ready) && this.built !== this.ride) this.build(tunnel, path);
    this.shell.visible = near || !this.ready;
    this.shell.position.set(this.anchor.x - origin.x, 0, this.anchor.z - origin.z);
    if (near) caveSpan.value.set(path.sample(tunnel.mouth, this.at).z - origin.z, path.sample(tunnel.exit, this.at).z - origin.z);
    else caveSpan.value.set(-1e6, -1e6);
    this.blow(s, tunnel, path, origin, dt);
  }

  /** Streaks of air rushing past the bird and into the tunnel. */
  private blow(s: number, t: Tunnel, path: RiverPath, origin: FloatingOrigin, dt: number): void {
    const pulled = ease(t.from - 3, t.from + 8, s), inside = ease(t.mouth, t.mouth + 12, s), gone = ease(t.exit - 4, t.exit + 8, s);
    const strength = pulled * (1 - inside * 0.55) * (1 - gone);
    this.draft.value = strength * 0.5;
    this.streaks.visible = strength > 0 || !this.ready;
    if (!this.streaks.visible) return;
    this.wind += dt * 17;
    for (let i = 0; i < STREAKS; i++) {
      const at = s - 3 + ((hash2(i, 1, 5) * 46 + this.wind * (0.8 + hash2(i, 2, 5) * 0.5)) % 46);
      const a = hash2(i, 3, 5) * Math.PI * 2, wide = 1 - ease(t.mouth - 26, t.mouth - 1, at);
      const r = (0.36 + hash2(i, 4, 5) * 0.53) * T.radius * (1 + wide * 1.1);
      path.sample(at, this.at);
      const y = T.y + Math.cos(a) * r;
      const hidden = y < 0.3 || at < t.from - 5 || at > t.exit;
      this.matrix.makeRotationY(this.at.yaw);
      this.matrix.setPosition(this.at.x - origin.x + Math.cos(this.at.yaw) * Math.sin(a) * r, hidden ? -200 : y, this.at.z - origin.z - Math.sin(this.at.yaw) * Math.sin(a) * r);
      this.streaks.setMatrixAt(i, this.matrix);
    }
    this.streaks.instanceMatrix.needsUpdate = true;
  }

  private build(t: Tunnel, path: RiverPath): void {
    this.built = this.ride;
    const { at, anchor } = this, { kind } = placeOf(this.ride + 1), length = t.exit - t.mouth;
    path.sample(t.mouth, at);
    anchor.x = at.x;
    anchor.z = at.z;
    caveGlow.value.set(...GLOW[kind]);
    const chance = (i: number, salt: number) => hash2(i + this.ride * 101, salt, path.seed);

    // Mushrooms: in bunches down both sides, above the water.
    const lamps: { s: number; a: number; size: number }[] = [];
    for (let i = 0; i < MUSHROOMS; i++) {
      const side = i % 2 ? 1 : -1, bunch = Math.floor(i / 2);
      lamps.push({
        s: t.mouth + 3 + ((bunch + chance(i, 1) * 0.9) / (MUSHROOMS / 2)) * (length - 6),
        a: side * (1.25 + chance(i, 2) * 0.95), size: 0.6 + chance(i, 3) * 0.75,
      });
    }
    lamps.forEach((l, i) => this.plant(this.mushrooms, i, path, l.s, l.a, l.size, chance(i, 4) * 6.28));
    for (let i = 0; i < HANGING; i++) {
      const s = t.mouth + 2 + ((i + chance(i, 5) * 0.8) / HANGING) * (length - 4), a = (chance(i, 6) - 0.5) * 1.5;
      for (const mesh of [this.roots, this.icicles]) this.hang(mesh, i, path, s, a, 0.65 + chance(i, 7) * 0.7, chance(i, 8) * 6.28);
    }
    this.icicles.visible = kind === 'snow' || !this.ready;
    this.roots.visible = kind !== 'snow' || !this.ready;

    for (const [mesh, radius, facing] of [[this.outer, OUTER, 1], [this.inner, T.radius, -1]] as const) {
      const g = mesh.geometry, position = g.getAttribute('position') as BufferAttribute, normal = g.getAttribute('normal') as BufferAttribute;
      const picture = g.getAttribute('uv') as BufferAttribute, light = g.getAttribute('light') as BufferAttribute | undefined;
      for (let r = 0, v = 0; r < RINGS; r++) {
        const s = t.mouth + (r / (RINGS - 1)) * length;
        path.sample(s, at);
        const cx = at.x - anchor.x, cz = at.z - anchor.z, rx = Math.cos(at.yaw), rz = -Math.sin(at.yaw);
        const door = Math.exp(-(s - t.mouth) / 4) + Math.exp(-(t.exit - s) / 6);
        const close = light ? lamps.filter((l) => Math.abs(l.s - s) < 6) : [];
        for (let k = 0; k <= SIDES; k++, v++) {
          const a = (k / SIDES) * Math.PI * 2, sin = Math.sin(a), cos = Math.cos(a);
          position.setXYZ(v, cx + rx * sin * radius, Math.max(T.y + cos * radius, FLOOR), cz + rz * sin * radius);
          normal.setXYZ(v, rx * sin * facing, cos * facing, rz * sin * facing);
          picture.setXY(v, (k / SIDES) * 5, (s - t.mouth) / PICTURE);
          if (!light) continue;
          let glow = 0;
          for (const l of close) {
            const turn = Math.abs(((a - l.a + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * radius, along = s - l.s;
            glow += l.size * Math.exp(-(turn * turn + along * along) / 5.5);
          }
          light.setXY(v, Math.min(door, 1), glow);
        }
      }
      for (const name of ['position', 'normal', 'uv', 'light']) if (g.getAttribute(name)) g.getAttribute(name)!.needsUpdate = true;
    }
    for (const [mesh, s, turn] of [[this.mouths[0], t.mouth, 0], [this.mouths[1], t.exit, Math.PI]] as const) {
      path.sample(s, at);
      mesh.position.set(at.x - anchor.x, T.y, at.z - anchor.z);
      mesh.rotation.y = at.yaw + turn;
    }
  }

  /** Stands something on the wall, pointing at the middle. `a` is 0 at the top and grows to the right. */
  private plant(mesh: InstancedMesh, i: number, path: RiverPath, s: number, a: number, size: number, turn: number): void {
    const { at, anchor } = this;
    path.sample(s, at);
    const right = new Vector3(Math.cos(at.yaw), 0, -Math.sin(at.yaw));
    const out = right.multiplyScalar(Math.sin(a)).add(new Vector3(0, Math.cos(a), 0));
    const spin = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn);
    // Leaning up a little, as if growing towards the light.
    const up = out.clone().negate().add(new Vector3(0, 0.45, 0)).normalize();
    mesh.setMatrixAt(i, new Matrix4().compose(
      new Vector3(at.x - anchor.x, T.y, at.z - anchor.z).addScaledVector(out, T.radius - 0.02),
      new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), up).multiply(spin), new Vector3(size, size, size)));
    mesh.instanceMatrix.needsUpdate = true;
  }

  private hang(mesh: InstancedMesh, i: number, path: RiverPath, s: number, a: number, size: number, turn: number): void {
    const { at, anchor } = this;
    path.sample(s, at);
    const x = Math.sin(a) * T.radius;
    mesh.setMatrixAt(i, new Matrix4().compose(
      new Vector3(at.x - anchor.x + Math.cos(at.yaw) * x, T.y + Math.cos(a) * T.radius, at.z - anchor.z - Math.sin(at.yaw) * x),
      new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn), new Vector3(size, size, size)));
    mesh.instanceMatrix.needsUpdate = true;
  }
}

/** An empty tube; `build` fills in where its corners are. */
function tube(inside: boolean): BufferGeometry {
  const count = RINGS * (SIDES + 1), g = new BufferGeometry(), index: number[] = [];
  const add = (name: string, size: number, value = 0) => g.setAttribute(name, new BufferAttribute(new Float32Array(count * size).fill(value), size).setUsage(DynamicDrawUsage));
  add('position', 3);
  add('normal', 3);
  add('uv', 2);
  if (inside) add('light', 2);
  else add('data', 3, 1);
  for (let r = 0; r + 1 < RINGS; r++) for (let k = 0; k < SIDES; k++) {
    const a = r * (SIDES + 1) + k, b = a + SIDES + 1;
    index.push(a, a + 1, b, a + 1, b + 1, b);
  }
  g.setIndex(index);
  return g;
}

/** The inner wall lights itself: daylight near the ends, and pools of colour around the mushrooms. */
function wallMaterial(assets: Assets): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ side: BackSide });
  const light = attribute<'vec2'>('light', 'vec2');
  const stone = texture(assets.stone.color, uv()).rgb, bump = texture(assets.stone.normal, uv()).xy.mul(2).sub(1);
  const place = placeAt(positionWorld).toVar();
  const rock = mix(vec3(0.3, 0.275, 0.225), vec3(0.72, 0.68, 0.57), stone.r).mul(mix(float(1), float(0.3), stone.g));
  const tint = mix(mix(vec3(1), vec3(0.72, 0.86, 1.05), place.y), vec3(1.25, 0.86, 0.58), place.z);
  const moss = smoothstep(0.6, 0.76, stone.b.add(smoothstep(2.4, 0.2, positionWorld.y).mul(0.3))).mul(place.y.max(place.z).mul(0.8).oneMinus());
  const wall = mix(rock.mul(tint), mix(vec3(0.05, 0.09, 0.014), vec3(0.17, 0.25, 0.045), stone.r), moss.mul(0.85));
  const relief = bump.x.mul(0.45).add(bump.y.mul(0.45)).add(1).max(0.25);
  const wet = smoothstep(0.7, 0.1, positionWorld.y).mul(0.5).oneMinus();
  const breathing = sin(time.mul(1.3).add(positionWorld.z.mul(0.2))).mul(0.1).add(0.95);
  const glow = caveGlow.add(0.05).mul(light.y.mul(breathing).mul(0.5).add(0.035));
  m.colorNode = wall.mul(relief).mul(wet).mul(daylight.mul(light.x).mul(0.8).add(glow)).add(caveGlow.mul(light.y.mul(0.008)));
  return m;
}

function mushroomMaterial(): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial({ side: FrontSide });
  const data = attribute<'vec3'>('data', 'vec3');
  const pulse = sin(time.mul(1.7).add(positionWorld.z).add(data.y.mul(6))).mul(0.14).add(0.95);
  const shade = normalWorldGeometry.dot(cameraPosition.sub(positionWorld).normalize()).abs().mul(0.5).add(0.6);
  m.colorNode = mix(caveGlow, vec3(1), data.x.pow(3).mul(0.1)).mul(data.x.pow(1.5)).mul(shade).mul(pulse).mul(1.25);
  return m;
}

function hangingMaterial(ice: boolean): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial();
  const data = attribute<'vec3'>('data', 'vec3');
  const light = mix(daylight, caveGlow.mul(0.3).add(0.04), covered(positionWorld));
  const edge = normalWorldGeometry.dot(cameraPosition.sub(positionWorld).normalize()).abs().oneMinus();
  m.colorNode = ice
    ? vec3(0.62, 0.85, 1).mul(light.mul(1.5).add(caveGlow.mul(0.16))).mul(data.x).mul(edge.pow(1.5).mul(1.6).add(0.5))
    : mix(vec3(0.16, 0.1, 0.055), vec3(0.3, 0.3, 0.1), data.y).mul(data.x).mul(light.mul(1.7)).mul(edge.mul(0.7).add(0.7));
  return m;
}
