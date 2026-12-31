import { MathUtils, PerspectiveCamera, Scene, Vector3, WebGPURenderer } from 'three/webgpu';
import { fluffOf } from '../core/birds';
import type { Settings } from '../core/settings';
import { CONFIG } from '../game/config';
import { tunnelsBefore, tunnelAt } from '../game/course';
import type { Sim } from '../game/sim';
import type { PathPoint } from '../world/path';
import { mixAt, pickStart, type PlaceMix } from '../world/places';
import { skyOver, Weather, type Sky } from '../world/weather';
import { World } from '../world/world';
import type { Assets } from './assets';
import { AutoScale } from './autoscale';
import { BirdView, SURFACES } from './bird';
import { CinemaCamera } from './cinema';
import { Effects } from './effects';
import { Fireflies } from './fireflies';
import { Lighting } from './lighting';
import { createMaterials } from './materials';
import { Particles } from './particles';
import { PipesView } from './pipes';
import { QUALITY } from './quality';
import { Splash } from './splash';
import { birdInside, cameraInside } from './cave';
import { TunnelView } from './tunnel';
import { WeatherView } from './weather';

const EXPOSURE = 1.12;

export class View {
  readonly renderer = new WebGPURenderer({ antialias: false }) /* edges are smoothed in Effects */;
  readonly world: World;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(60, 1, 0.1, 260);
  private readonly cinema = new CinemaCamera(this.camera);
  readonly lighting: Lighting;
  private readonly fireflies = new Fireflies();
  private readonly particles = new Particles();
  private readonly splash: Splash;
  /** Looks and sound only: it never touches the flight. */
  readonly weather = new Weather();
  readonly placeMix: PlaceMix = { autumn: 0, snow: 0, desert: 0, blossom: 0 };
  /** The weather as this place shows it. */
  readonly sky: Sky = { fog: 0, rain: 0, snowfall: 0, leaves: 0, petals: 0, wet: 0, overcast: 0 };
  private readonly weatherView = new WeatherView();
  private readonly bird: BirdView;
  private readonly pipes: PipesView;
  private readonly tunnel: TunnelView;
  /** The weather that reaches the bird: none of it falls inside a tunnel. */
  readonly shelter: Sky = { ...this.sky };
  /** 0..1, how deep inside a tunnel the bird is. */
  inside = 0;
  private glitter = 0;
  private readonly effects: Effects;
  autoScale = new AutoScale();
  private motionBlur = true;
  private pixelRatio = 1.5;
  private quality = '';
  private blur = 0;
  /** Drops still to be thrown, in fractions. */
  private dripping = 0;
  /** True once whoever fell in has come up for air. */
  surfaced = false;
  private readonly here: PathPoint = { x: 0, z: 0, yaw: 0 };
  private readonly front: PathPoint = { x: 0, z: 0, yaw: 0 };
  private readonly birdAt = new Vector3();

  constructor(private readonly host: HTMLElement, seed: number, assets: Assets) {
    this.lighting = new Lighting(this.scene, this.renderer, assets);
    const materials = createMaterials(assets);
    this.world = new World(seed, assets, materials);
    this.bird = new BirdView(assets);
    this.pipes = new PipesView(assets, materials);
    this.splash = new Splash(assets.water);
    this.tunnel = new TunnelView(assets, materials);
    this.scene.add(this.tunnel.root, this.bird.root, this.pipes.root, this.world.root, this.fireflies.mesh, this.particles.mesh, this.splash.root, this.weatherView.root);
    this.effects = new Effects(this.renderer, this.scene, this.camera);
  }

  /** Needs a started renderer. Compiles every shader now, so nothing hitches mid-run. */
  async init(sim: Sim): Promise<void> {
    this.host.appendChild(this.renderer.domElement);
    this.resize();
    window.addEventListener('resize', this.resize);
    this.place(sim, 1, 0);
    const showOne = this.bird.showAll();
    await this.effects.compile();
    showOne();
    this.weatherView.ready();
    this.splash.ready();
    this.tunnel.ready = true;
    this.world.ready();
  }

  /** Starts a new river in a new place, with new weather. */
  reset(seed: number): void {
    pickStart();
    this.world.reset(seed);
    this.cinema.reset();
    this.bird.reset();
    this.weather.reset(this.lighting.time);
    this.particles.reset();
    this.splash.reset();
    this.tunnel.reset();
    this.renderer.toneMappingExposure = EXPOSURE;
    this.blur = this.dripping = 0;
    this.surfaced = false;
  }

  get backend(): string {
    return (this.renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL2';
  }

  apply(settings: Settings): void {
    const level = QUALITY[settings.quality];
    this.lighting.choose(settings.timeOfDay);
    this.bird.wear(settings.bird);
    this.particles.fluff = fluffOf(settings.bird);
    this.motionBlur = settings.motionBlur;
    this.effects.use(settings.motionBlur, level.effects);
    if (settings.quality === this.quality) return;
    this.quality = settings.quality;
    this.world.grassDensity = level.grass;
    this.weatherView.density = level.weather;
    this.lighting.sun.shadow.mapSize.setScalar(level.shadowSize);
    this.pixelRatio = level.pixelRatio;
    this.autoScale = new AutoScale();
    this.effects.scale = 1;
    this.resize();
  }

  /** A burst at the bird: sparks for a pipe passed, fluff for a crash, drops for a splash. */
  celebrate(what: 'pass' | 'milestone' | 'crash' | 'splash', speed: number): void {
    const { here, particles: p } = this, { origin } = this.world, y = this.birdAt.y;
    const x = here.x + origin.x, z = here.z + origin.z;
    const vx = -Math.sin(here.yaw) * speed, vz = -Math.cos(here.yaw) * speed;
    if (what === 'pass') p.burst('spark', 14, x, y, z, vx, 0.6, vz, 2, 0.3);
    else if (what === 'milestone') p.burst('spark', 48, x, y, z, vx, 1, vz, 2.8, 0.4);
    else if (what === 'crash') p.burst('fluff', 26, x, y, z, 0, 1.2, 0, 3.4, 0.35);
    else {
      this.splash.start(x, z);
      // Drops thrown off the rim of the crown, and a taller spray in the middle.
      for (let i = 0; i < 120; i++) {
        const a = (i / 120) * Math.PI * 2, out = 1.4 + Math.random() * 2.4;
        p.burst('drop', 1, x + Math.cos(a) * 0.5, 0.15, z + Math.sin(a) * 0.5, Math.cos(a) * out, 3.2 + Math.random() * 3, Math.sin(a) * out, 0.5, 0.12);
      }
      p.burst('drop', 50, x, 0.1, z, 0, 5.6, 0, 1.5, 0.25);
    }
  }

  render(sim: Sim, alpha: number, dt: number, menuOpen: boolean): void {
    this.cinema.makeRoom(menuOpen && sim.phase === 'ready');
    this.place(sim, alpha, dt);
    this.effects.render(this.camera.aspect);
  }

  /** Reports how long the last frame took, so resolution can follow. */
  pace(ms: number): void {
    if (this.autoScale.frame(ms)) this.effects.scale = this.autoScale.scale;
  }

  /** Works out how deep inside a tunnel we are. Eyes adjust to the dark slowly, so the way out is dazzling. */
  private enter(s: number, dt: number): void {
    const { smoothstep } = MathUtils;
    const deep = (at: number) => {
      const { mouth, exit } = tunnelAt(tunnelsBefore(at));
      return smoothstep(at, mouth, mouth + 8) * (1 - smoothstep(at, exit - 7, exit));
    };
    this.inside = birdInside.value = deep(s);
    cameraInside.value = deep(s - 6.2);
    const wanted = EXPOSURE * (1 + 0.4 * cameraInside.value);
    this.renderer.toneMappingExposure += (wanted - this.renderer.toneMappingExposure) * (1 - Math.exp(-2.2 * dt));
  }

  /** A trail of sparks from both wingtips while it spins. */
  private sparkle(sim: Sim, dt: number): void {
    const { spinning } = this.bird, { here, birdAt } = this, { origin } = this.world;
    if (!spinning || sim.phase !== 'playing') return;
    this.glitter += dt * 110 * spinning;
    for (; this.glitter >= 1; this.glitter--) {
      const side = (Math.random() < 0.5 ? -1 : 1) * 0.75, a = this.bird.angleOfSpin;
      this.particles.burst('spark', 1, here.x + origin.x + Math.cos(here.yaw) * Math.cos(a) * side, birdAt.y + Math.sin(a) * side, here.z + origin.z - Math.sin(here.yaw) * Math.cos(a) * side,
        -Math.sin(here.yaw) * sim.speed * 0.7, 0.8, -Math.cos(here.yaw) * sim.speed * 0.7, 0.7, 0.08);
    }
  }

  /** The river carries the bird away from the rocks around the pipe it hit. */
  private drift(sim: Sim): number {
    const wet = this.bird.afloatFor;
    if (!wet) return 0;
    const from = sim.pipes.reduce((a, b) => (Math.abs(a.s - sim.s) < Math.abs(b.s - sim.s) ? a : b)).s;
    return (sim.s < from ? -1 : 1) * 1.5 * (1 - Math.exp(-0.9 * wet));
  }

  /** Water thrown about by a bird that surfaces, shakes itself and paddles. */
  private drip(dt: number): void {
    const { afloatFor: wet, shaking } = this.bird, { here, particles: p } = this, { origin } = this.world;
    if (wet < SURFACES) return;
    const x = here.x + origin.x, z = here.z + origin.z;
    if (!this.surfaced) {
      this.surfaced = true;
      for (let i = 0; i < 46; i++) {
        const a = Math.random() * Math.PI * 2, out = 0.8 + Math.random() * 1.3;
        p.burst('drop', 1, x + Math.cos(a) * 0.35, 0.1, z + Math.sin(a) * 0.35, Math.cos(a) * out, 2.2 + Math.random() * 2, Math.sin(a) * out, 0.3, 0.08);
      }
    }
    this.dripping += dt * (shaking * 110 + 26 * Math.exp(-0.7 * (wet - SURFACES)) + 3);
    for (; this.dripping >= 1; this.dripping--) {
      const a = Math.random() * Math.PI * 2, high = shaking > 0.1;
      const from = high ? 0.25 : 0.55, out = high ? 2.4 : 0.5;
      p.burst('drop', 1, x + Math.cos(a) * from, high ? 0.45 : 0.05, z + Math.sin(a) * from, Math.cos(a) * out, high ? 1.3 : 1.9, Math.sin(a) * out, 0.6, 0.06);
    }
  }

  private place(sim: Sim, alpha: number, dt: number): void {
    const s = sim.prevS + (sim.s - sim.prevS) * alpha + this.drift(sim);
    const y = sim.prevY + (sim.y - sim.prevY) * alpha;
    const { here, front } = this;
    const { path, origin } = this.world;
    path.sample(s, here);
    path.sample(s + 9, front);
    const turn = front.yaw - here.yaw;
    const originMoved = this.world.update(s, here, this.cinema.yaw);
    here.x -= origin.x;
    here.z -= origin.z;

    this.bird.update(sim, here, y, turn, this.cinema.yaw, dt);
    this.pipes.update(sim.pipes, path, origin, originMoved);
    this.tunnel.update(s, path, origin, sim.phase === 'paused' ? 0 : dt);
    this.enter(s, dt);
    this.cinema.place(sim, path, origin, here, s, y, turn, dt);
    const aheadX = here.x - Math.sin(here.yaw) * 24, aheadZ = here.z - Math.cos(here.yaw) * 24;
    if (sim.phase !== 'paused') {
      this.weather.step(this.lighting.time, dt);
      skyOver(this.weather, mixAt(s, this.placeMix), this.sky);
      this.lighting.advance(dt, this.sky, this.placeMix);
      for (const key of Object.keys(this.sky) as (keyof Sky)[]) this.shelter[key] = this.sky[key] * (1 - this.inside);
      this.weatherView.update(this.shelter, here, origin, sim.phase === 'playing' ? sim.speed : 0, dt);
    }
    this.lighting.follow(aheadX, aheadZ);
    this.fireflies.update(aheadX, aheadZ, origin);

    if (sim.phase !== 'paused') {
      this.drip(dt);
      this.sparkle(sim, dt);
      this.particles.update(dt, origin);
      this.splash.update(dt, origin, here, MathUtils.smoothstep(this.bird.afloatFor, SURFACES, 1.5));
    }

    // Eases in as the camera drops behind the bird, and out after a crash.
    const wanted = this.motionBlur && sim.phase === 'playing' ? Math.min(sim.speed / CONFIG.speed[1], 1.2) : 0;
    this.blur += (wanted - this.blur) * (1 - Math.exp(-4 * dt));
    if (this.blur < 0.002) this.blur = 0;
    this.effects.setMotion(this.blur, here.yaw, this.birdAt.set(here.x, y, here.z));
  }

  private readonly resize = (): void => {
    const w = window.innerWidth, h = window.innerHeight;
    // With edge smoothing on, 1.5x looks nearly the same as 2x for about half the pixels.
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.pixelRatio));
    this.renderer.setSize(w, h);
    this.cinema.resize(w, h);
  };
}
