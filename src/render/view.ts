import { PerspectiveCamera, Scene, Vector3, WebGPURenderer } from 'three/webgpu';
import type { Settings } from '../core/settings';
import { CONFIG } from '../game/config';
import type { Sim } from '../game/sim';
import type { PathPoint } from '../world/path';
import { mixAt, pickStart, type PlaceMix } from '../world/places';
import { skyOver, Weather, type Sky } from '../world/weather';
import { World } from '../world/world';
import type { Assets } from './assets';
import { AutoScale } from './autoscale';
import { BirdView } from './bird';
import { CinemaCamera } from './cinema';
import { Effects } from './effects';
import { Fireflies } from './fireflies';
import { Lighting } from './lighting';
import { createMaterials } from './materials';
import { Particles } from './particles';
import { PipesView } from './pipes';
import { QUALITY } from './quality';
import { Splash } from './splash';
import { WeatherView } from './weather';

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
  private readonly effects: Effects;
  autoScale = new AutoScale();
  private motionBlur = true;
  private pixelRatio = 1.5;
  private quality = '';
  private blur = 0;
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
    this.scene.add(this.bird.root, this.pipes.root, this.world.root, this.fireflies.mesh, this.particles.mesh, this.splash.root, this.weatherView.root);
    this.effects = new Effects(this.renderer, this.scene, this.camera);
  }

  /** Needs a started renderer. Compiles every shader now, so nothing hitches mid-run. */
  async init(sim: Sim): Promise<void> {
    this.host.appendChild(this.renderer.domElement);
    this.resize();
    window.addEventListener('resize', this.resize);
    this.place(sim, 1, 0);
    await this.effects.compile();
    this.weatherView.ready();
    this.splash.ready();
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
    this.blur = 0;
  }

  get backend(): string {
    return (this.renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL2';
  }

  apply(settings: Settings): void {
    const level = QUALITY[settings.quality];
    this.lighting.choose(settings.timeOfDay);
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

  private place(sim: Sim, alpha: number, dt: number): void {
    const s = sim.prevS + (sim.s - sim.prevS) * alpha;
    const y = sim.prevY + (sim.y - sim.prevY) * alpha;
    const { here, front } = this;
    const { path, origin } = this.world;
    path.sample(s, here);
    path.sample(s + 9, front);
    const turn = front.yaw - here.yaw;
    const originMoved = this.world.update(s, here, this.cinema.yaw);
    here.x -= origin.x;
    here.z -= origin.z;

    this.bird.update(sim, here, y, turn, dt);
    this.pipes.update(sim.pipes, path, origin, originMoved);
    this.cinema.place(sim, path, origin, here, s, y, turn, dt);
    const aheadX = here.x - Math.sin(here.yaw) * 24, aheadZ = here.z - Math.cos(here.yaw) * 24;
    if (sim.phase !== 'paused') {
      this.weather.step(this.lighting.time, dt);
      skyOver(this.weather, mixAt(s, this.placeMix), this.sky);
      this.lighting.advance(dt, this.sky, this.placeMix);
      this.weatherView.update(this.sky, here, origin, sim.phase === 'playing' ? sim.speed : 0, dt);
    }
    this.lighting.follow(aheadX, aheadZ);
    this.fireflies.update(aheadX, aheadZ, origin);

    if (sim.phase !== 'paused') {
      this.particles.update(dt, origin);
      this.splash.update(dt, origin);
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
