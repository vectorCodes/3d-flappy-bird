import { gsap } from 'gsap';
import { MathUtils, Vector3, type PerspectiveCamera } from 'three/webgpu';
import { CONFIG as C } from '../game/config';
import type { Phase, Sim } from '../game/sim';
import type { PathPoint, RiverPath } from '../world/path';
import type { FloatingOrigin } from '../world/origin';

const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
const point = (): PathPoint => ({ x: 0, z: 0, yaw: 0 });

/**
 * One camera, three shots: a slow circle while waiting, the chase view while playing,
 * and a drifting pull-back after a crash. GSAP moves the numbers in `shot`; `place` turns them into a pose.
 */
export class CinemaCamera {
  /** chase: 1 follows the river behind the bird, 0 circles it. angle: 0 is directly behind. */
  private readonly shot = { chase: 0, angle: 2.5, distance: 3.6, height: 0.5, lift: 0.25, fov: -8 };
  /** Direction the camera looked last frame. */
  yaw = 0;
  private phase: Phase | null = null;
  private motion: gsap.core.Timeline | null = null;
  private y: number = C.startY;
  private roll = 0;
  private baseFov = 60;
  /** How far the picture is slid aside to leave room for the menu, as a share of the screen. */
  private readonly slide = { amount: 0 };
  private roomy = false;
  private width = 1;
  private height = 1;
  private readonly back = point();
  private readonly front = point();
  private readonly target = new Vector3();

  constructor(private readonly camera: PerspectiveCamera) {}

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.camera.aspect = width / height;
    this.baseFov = width < height ? 72 : 60;
    this.camera.updateProjectionMatrix();
  }

  /** The menu sits left on wide screens and at the bottom on tall ones, so the bird moves right or up. */
  makeRoom(on: boolean): void {
    if (on === this.roomy) return;
    this.roomy = on;
    gsap.to(this.slide, { amount: on ? 1 : 0, duration: calm.matches ? 0 : 0.7, ease: 'power3.out' });
  }

  reset(): void {
    this.y = C.startY;
    this.roll = 0;
    this.phase = null;
  }

  private cut(phase: Phase): void {
    const previous = this.phase;
    this.phase = phase;
    if (phase === 'paused' || previous === 'paused') return;
    const { shot } = this;
    this.motion?.kill();
    this.motion = gsap.timeline();
    const chase = { chase: 1, angle: 0, distance: 6.2, height: 1.5, lift: 0.1, fov: 0 };
    if (calm.matches) { Object.assign(shot, chase); return; }
    if (phase === 'ready') {
      Object.assign(shot, { chase: 0, angle: 2.6, distance: 3.7, height: 0.45, lift: 0.1, fov: -10 });
      this.motion.to(shot, { angle: 0.9, height: 1.1, distance: 4.6, duration: 11, ease: 'sine.inOut', yoyo: true, repeat: -1 });
    } else if (phase === 'playing') {
      // Quick, and well before the first pipe, so the shot never costs a run.
      this.motion.to(shot, { ...chase, duration: 1, ease: 'power3.out' });
    } else {
      this.motion.to(shot, { fov: 5, duration: 0.12, ease: 'power2.out' })
        .to(shot, { fov: -6, duration: 2.6, ease: 'power2.out' })
        .to(shot, { chase: 0, angle: 1.05, distance: 3.9, height: 1.15, lift: 0.2, duration: 2.1, ease: 'power2.inOut' }, 0.1)
        .to(shot, { distance: 4.8, lift: -1, duration: 0.8, ease: 'power2.inOut' }, 2.2); // up above the Game Over card
    }
  }

  /** The camera follows through the same gap as the bird, easing up or down so that it never enters the stone. */
  private throughGap(sim: Sim, s: number, height: number): number {
    for (const pipe of sim.pipes) {
      const away = Math.abs(pipe.s - s);
      if (away > 6) continue;
      const room = pipe.gap / 2 - 0.55;
      const inside = MathUtils.clamp(height, pipe.gapY - room, pipe.gapY + room);
      return MathUtils.lerp(height, inside, 1 - MathUtils.smoothstep(away, 1.7, 6));
    }
    return height;
  }

  /** `here` is the bird, already relative to `origin`. */
  place(sim: Sim, path: RiverPath, origin: FloatingOrigin, here: PathPoint, s: number, y: number, turn: number, dt: number): void {
    if (sim.phase !== this.phase) this.cut(sim.phase);
    const { back, front, camera, shot, target } = this;
    path.sample(s - 6.2, back);
    path.sample(s + 9, front);

    // Follow height softly: the bird should bob in frame, not drag the horizon with it.
    this.y += (y - this.y) * (1 - Math.exp(-4.5 * dt));
    this.roll += (turn * 0.35 - this.roll) * (1 - Math.exp(-3 * dt));

    const heading = here.yaw + shot.angle, k = shot.chase;
    const height = Math.max(this.y + shot.height, 1.1);
    camera.position.set(
      MathUtils.lerp(here.x + Math.sin(heading) * shot.distance, back.x - origin.x, k),
      MathUtils.lerp(height, this.throughGap(sim, s - 6.2, height), k),
      MathUtils.lerp(here.z + Math.cos(heading) * shot.distance, back.z - origin.z, k));
    target.set(
      MathUtils.lerp(here.x, front.x - origin.x, k), this.y + shot.lift, MathUtils.lerp(here.z, front.z - origin.z, k));
    this.yaw = Math.atan2(camera.position.x - target.x, camera.position.z - target.z);
    camera.lookAt(target);
    camera.rotateZ(this.roll * k);

    const fast = Math.min((sim.speed - C.speed[0]) / (C.speed[1] - C.speed[0]), 1.5);
    const fov = this.baseFov + fast * 8 + shot.fov;
    const { width, height: tall } = this, { amount } = this.slide;
    if (amount > 0.001) {
      camera.fov = fov;
      const [right, up] = width > tall ? [0.17, 0] : [0, 0.24];
      camera.setViewOffset(width, tall, -right * amount * width, up * amount * tall, width, tall);
    } else if (camera.view?.enabled || Math.abs(fov - camera.fov) > 0.01) {
      camera.fov = fov;
      camera.clearViewOffset();
    }
  }
}
