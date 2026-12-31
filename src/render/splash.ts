import { CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector3, type Texture } from 'three/webgpu';
import { cos, float, mix, positionGeometry, sin, smoothstep, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import type { FloatingOrigin } from '../world/origin';
import { ambientLight, sunLight } from './lighting';

/** Seconds until the last ripple has faded. */
const LASTS = 3;
const REACH = 5;

/** What the river does when the bird falls in: a crown of water jumps up around it, then rings of foam spread out. */
export class Splash {
  readonly root = new Group();
  private readonly age = uniform(LASTS);
  /** World space, so origin jumps don't matter. */
  private readonly at = new Vector3();
  private compiled = false;

  constructor(water: Texture) {
    const { age } = this;
    const lit = ambientLight.mul(0.6).add(sunLight.mul(0.42));

    const crown = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
    {
      const h = uv().y, a = uv().x.mul(Math.PI * 2);
      // Up fast, then falling back under its own weight.
      const k = age.div(0.8).clamp();
      const rise = k.mul(k.oneMinus()).mul(4).pow(0.8);
      const fingers = sin(a.mul(9)).mul(0.5).add(0.5).pow(2).mul(0.4).add(sin(a.mul(5).add(1.7)).mul(0.16)).add(sin(a.mul(14).add(0.6)).mul(0.08)).add(0.66);
      const radius = age.mul(-3.4).exp().oneMinus().mul(1.25).add(0.4).mul(h.mul(h).mul(0.45).add(0.85));
      crown.positionNode = vec3(cos(a).mul(radius), h.mul(rise).mul(fingers).mul(1.55).sub(0.05), sin(a).mul(radius));
      // The sheet tears into drops from the top down.
      const film = texture(water, vec2(uv().x.mul(3), h.mul(0.5).sub(age.mul(0.5)))).g;
      const torn = smoothstep(0, 0.35, film.add(0.62).sub(h.mul(0.45)).sub(k.mul(0.75)));
      crown.colorNode = mix(vec3(0.42, 0.78, 0.8), vec3(0.95, 1, 1), film.mul(0.6).add(h.mul(0.55)).clamp()).mul(lit);
      crown.opacityNode = torn.mul(mix(float(0.55), float(0.92), film)).mul(smoothstep(1, 0.8, k));
    }
    const sheet = new Mesh(new CylinderGeometry(1, 1, 1, 72, 8, true), crown);

    const rings = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    {
      const r = positionGeometry.xy.length().mul(REACH);
      const bubbles = texture(water, positionGeometry.xy.mul(REACH / 2.4)).g;
      const ring = (delay: number, strength: number) => {
        const t = age.sub(delay).max(0);
        const front = t.mul(-0.9).exp().oneMinus().mul(4.6).add(0.3);
        const width = t.mul(0.05).add(0.1);
        return r.sub(front).div(width).pow(2).negate().exp().mul(strength).mul(smoothstep(0, 0.08, t)).mul(smoothstep(1.7, 0.1, t));
      };
      const churn = smoothstep(1.7, 0.5, r).mul(smoothstep(0.32, 0.8, bubbles)).mul(smoothstep(0.02, 0.15, age)).mul(smoothstep(2.6, 0.6, age));
      const waves = ring(0, 0.95).add(ring(0.28, 0.75)).add(ring(0.62, 0.55)).mul(mix(float(0.62), bubbles, 0.4));
      rings.colorNode = vec3(0.88, 0.97, 0.97).mul(lit);
      rings.opacityNode = waves.mul(0.75).add(churn.mul(0.8)).clamp().mul(0.85);
    }
    const flat = new Mesh(new PlaneGeometry(2, 2), rings);
    flat.rotation.x = -Math.PI / 2;
    flat.scale.setScalar(REACH);
    flat.position.y = 0.03;

    for (const mesh of [flat, sheet]) {
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      this.root.add(mesh);
    }
  }

  /** Both shaders are compiled now, so the splash can stay hidden until it's needed. */
  ready(): void { this.compiled = true; }

  reset(): void { this.age.value = LASTS; }

  /** x and z are in world space. */
  start(x: number, z: number): void {
    this.at.set(x, 0, z);
    this.age.value = 0;
  }

  update(dt: number, origin: FloatingOrigin): void {
    this.age.value = Math.min(this.age.value + dt, LASTS);
    this.root.visible = !this.compiled || this.age.value < LASTS;
    this.root.position.set(this.at.x - origin.x, 0, this.at.z - origin.z);
  }
}
