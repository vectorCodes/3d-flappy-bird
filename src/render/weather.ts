import {
  BufferAttribute, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, Vector3,
  type Node,
} from 'three/webgpu';
import {
  attribute, cameraPosition, cameraWorldMatrix, cos, float, mix, mod, positionGeometry, screenUV, sin, smoothstep, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { createRng } from '../core/rng';
import type { FloatingOrigin } from '../world/origin';
import type { PathPoint } from '../world/path';
import type { Sky } from '../world/weather';
import { ambientLight, sunLight } from './lighting';

const DROPS = 1100, LEAVES = 300, FLAKES = 900;
/** Both fill a box that travels with the bird, while each drop or leaf keeps its own place in the world. */
const WIDE = 38, LONG = 46, RAIN_HIGH = 17, LEAF_HIGH = 11;
/** How far ahead of the bird the box is centred. */
const AHEAD = 11;
const FALL = 17;

function quads(count: number, seed: number): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const rng = createRng(seed);
  g.setAttribute('seed', new InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, rng), 4));
  g.instanceCount = count;
  return g;
}

/** Falling rain, snow, leaves and petals: one draw each, and none at all in clear weather. */
export class WeatherView {
  readonly root = new Group();
  private readonly rain: Mesh<InstancedBufferGeometry>;
  private readonly leaves: Mesh<InstancedBufferGeometry>;
  private readonly snow: Mesh<InstancedBufferGeometry>;
  private readonly snowAmount = uniform(0);
  /** 1 turns the falling leaves into petals. */
  private readonly petals = uniform(0);
  private readonly center = uniform(new Vector3());
  private readonly wrap = uniform(new Vector3());
  /** Own clock, so everything hangs still while paused. */
  private readonly clock = uniform(0);
  /** A drop's path as seen from the moving bird. */
  private readonly streak = uniform(new Vector3(0, -1, 0));
  private readonly rainAmount = uniform(0);
  private readonly leafAmount = uniform(0);
  private compiled = false;

  constructor() {
    const seed = attribute<'vec4'>('seed', 'vec4'), corner = positionGeometry.xy;
    const spotX = mod(seed.x.mul(WIDE).sub(this.wrap.x), WIDE).sub(WIDE / 2);
    const spotZ = mod(seed.z.mul(LONG).sub(this.wrap.z), LONG).sub(LONG / 2);
    const daylight = ambientLight.mul(0.5).add(sunLight.mul(0.35));
    {
      const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
      const fall = mod(seed.y.mul(RAIN_HIGH).sub(this.clock.mul(seed.w.mul(4).add(FALL - 2))), RAIN_HIGH);
      const at = this.center.add(vec3(spotX, fall, spotZ));
      const toEye = cameraPosition.sub(at), distance = toEye.length();
      const side = this.streak.cross(toEye).normalize();
      // Drops join one by one as the rain sets in; ones about to hit the lens are left out.
      const size = seed.w.lessThan(this.rainAmount).select(1, 0).mul(smoothstep(1.5, 4, distance));
      // Never thinner than about a pixel, or distant rain would sparkle.
      const width = distance.mul(0.0007).max(0.006);
      m.positionNode = at.add(this.streak.mul(corner.y.mul(size).mul(0.02))).add(side.mul(corner.x.mul(width).mul(size)));
      // Thinner in the middle of the screen, where the gaps are.
      const clearView = mix(float(0.3), float(1), smoothstep(0.08, 0.5, screenUV.sub(0.5).length()));
      m.colorNode = daylight.mul(vec3(1.25, 1.38, 1.48)).add(0.03);
      m.opacityNode = corner.y.abs().oneMinus().mul(corner.x.abs().oneMinus().mul(0.6).add(0.4)).mul(clearView).mul(0.7);
      this.rain = new Mesh(quads(DROPS, 11), m);
    }
    {
      const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
      const t = this.clock.add(seed.w.mul(50));
      // The last part of each fall is spent resting on the water.
      const rest = LEAF_HIGH * 0.25, whole = LEAF_HIGH + rest;
      const y = mod(seed.y.mul(whole).sub(this.clock.mul(seed.w.mul(0.6).add(0.9))), whole).sub(rest);
      const air = smoothstep(0, 0.6, y);
      const sway = vec3(sin(t.mul(1.1)), 0, cos(t.mul(0.8))).mul(0.7).mul(smoothstep(-0.2, 3, y));
      const turn = seed.w.mul(40).add(t.mul(0.9).mul(air)), tilt = sin(t.mul(2.3)).mul(1.1).mul(air);
      const whole01 = smoothstep(-rest, -rest * 0.6, y).mul(smoothstep(LEAF_HIGH, LEAF_HIGH - 1.5, y));
      const size = seed.x.mul(7).fract().mul(0.07).add(0.12).mul(whole01).mul(seed.w.lessThan(this.leafAmount).select(1, 0));
      const flat = vec3(corner.x.mul(cos(tilt)), corner.x.mul(sin(tilt)).add(corner.y.mul(tilt).mul(0.4)), corner.y).mul(size);
      const spun = vec3(flat.x.mul(cos(turn)).sub(flat.z.mul(sin(turn))), flat.y, flat.x.mul(sin(turn)).add(flat.z.mul(cos(turn))));
      m.positionNode = this.center.add(vec3(spotX, y.max(0.05), spotZ)).add(sway).add(spun);
      const pick = varying(seed.z.mul(13).fract()), shade = varying(tilt.mul(0.25).add(0.95));
      const color = mix(mix(vec3(0.62, 0.13, 0.03), vec3(0.85, 0.36, 0.04), smoothstep(0, 0.5, pick)), vec3(0.8, 0.6, 0.1), smoothstep(0.5, 1, pick));
      const leafOrPetal = mix(color, mix(vec3(0.95, 0.5, 0.62), vec3(1, 0.8, 0.86), pick), this.petals);
      const rib = smoothstep(0.02, 0.09, corner.x.abs()).mul(0.3).add(0.7);
      m.colorNode = leafOrPetal.mul(ambientLight.mul(0.7).add(sunLight.mul(0.6))).mul(shade).mul(rib);
      // A pointed oval, wider towards the stem.
      const edge = corner.y.mul(corner.y).oneMinus().mul(corner.y.mul(-0.18).add(0.52)).sub(corner.x.abs());
      m.opacityNode = smoothstep(0, 0.08, edge);
      m.alphaTest = 0.02;
      this.leaves = new Mesh(quads(LEAVES, 12), m);
    }
    {
      const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
      const t = this.clock.add(seed.w.mul(50));
      const y = mod(seed.y.mul(RAIN_HIGH).sub(this.clock.mul(seed.w.mul(0.8).add(1.3))), RAIN_HIGH);
      const at = this.center.add(vec3(spotX, y, spotZ)).add(vec3(sin(t.mul(1.2)), 0, cos(t.mul(0.9))).mul(0.45));
      const size = seed.x.mul(7).fract().mul(0.022).add(0.022).mul(seed.w.lessThan(this.snowAmount).select(1, 0))
        .mul(smoothstep(1.5, 4, cameraPosition.sub(at).length()));
      m.positionNode = at.add(cameraWorldMatrix.mul(vec4(corner.mul(size), 0, 0)).xyz);
      m.colorNode = ambientLight.mul(0.75).add(sunLight.mul(0.35)).add(0.04);
      const clearView = mix(float(0.5), float(1), smoothstep(0.08, 0.4, screenUV.sub(0.5).length()));
      m.opacityNode = corner.length().oneMinus().mul(1.8).clamp().mul(0.9).mul(clearView);
      this.snow = new Mesh(quads(FLAKES, 13), m);
    }
    for (const mesh of [this.rain, this.leaves, this.snow]) {
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      this.root.add(mesh);
    }
  }

  /** Share of drops and leaves to draw, for slower computers. */
  set density(share: number) {
    this.rain.geometry.instanceCount = Math.round(DROPS * share);
    this.leaves.geometry.instanceCount = Math.round(LEAVES * share);
    this.snow.geometry.instanceCount = Math.round(FLAKES * share);
  }

  /** Until this is called both are drawn, even at zero, so their shaders are ready before the first rain. */
  ready(): void { this.compiled = true; }

  update(sky: Sky, here: PathPoint, origin: FloatingOrigin, speed: number, dt: number): void {
    const falling = Math.max(sky.leaves, sky.petals);
    this.rain.visible = sky.rain > 0 || !this.compiled;
    this.leaves.visible = falling > 0 || !this.compiled;
    this.snow.visible = sky.snowfall > 0 || !this.compiled;
    this.rainAmount.value = sky.rain;
    this.leafAmount.value = falling;
    this.petals.value = falling ? sky.petals / (sky.leaves + sky.petals) : 0;
    this.snowAmount.value = sky.snowfall;
    this.clock.value += dt;
    const forwardX = -Math.sin(here.yaw), forwardZ = -Math.cos(here.yaw);
    const x = here.x + forwardX * AHEAD, z = here.z + forwardZ * AHEAD;
    const wrap = (v: number, size: number) => ((v % size) + size) % size;
    this.center.value.set(x, 0, z);
    this.wrap.value.set(wrap(x + origin.x, WIDE), 0, wrap(z + origin.z, LONG));
    this.streak.value.set(-forwardX * speed, -FALL, -forwardZ * speed);
  }
}

/** Slope of the rings that raindrops leave on water, for a position in metres. */
export function rainRings(p: Node<'vec2'>, clock: Node<'float'>) {
  const layer = (size: number, shift: number) => {
    const q = p.div(size).add(shift), cell = mod(q.floor(), 61);
    const random = (a: number, b: number) => sin(cell.x.mul(a).add(cell.y.mul(b))).mul(4373.7).fract();
    const beat = clock.mul(1.3).add(random(12.99, 78.23)), age = beat.fract();
    const away = q.fract().sub(vec2(random(39.3, 11.1), random(73.1, 52.2)).mul(0.4).add(0.3));
    const r = away.length().max(0.001), wave = r.sub(age.mul(0.3)).mul(34);
    const ring = sin(wave.clamp(-Math.PI, Math.PI)).mul(age.oneMinus()).mul(smoothstep(0, 0.1, age));
    return away.div(r).mul(ring);
  };
  return layer(0.9, 0).add(layer(0.62, 7.3));
}
