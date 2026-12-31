import {
  ACESFilmicToneMapping, DirectionalLight, EquirectangularReflectionMapping, PCFShadowMap, Vector3,
  type Node, type Scene, type WebGPURenderer,
} from 'three/webgpu';
import {
  cameraPosition, equirectUV, float, fog, mix, normalWorldGeometry, pmremTexture, positionWorld, smoothstep, texture,
  time, uniform, vec2, vec3,
} from 'three/tsl';
import type { TimeChoice } from '../core/settings';
import { DAY_LENGTH, inPlace, lightAt, underWeather } from '../world/daylight';
import { VIEW_DISTANCE } from '../world/limits';
import type { PlaceMix } from '../world/places';
import type { Sky } from '../world/weather';
import type { Assets } from './assets';
import { cameraInside, covered } from './cave';

type Vec3Node = Node<'vec3'>;

/** Direction to the sun by day and the moon by night. */
export const sunDirection = uniform(new Vector3(0, 1, 0));
/** Its colour and strength, scaled so that a bright afternoon is about 1. */
export const sunLight = uniform(new Vector3(1, 1, 1));
/** Tint of the light from the rest of the sky. */
export const ambientLight = uniform(new Vector3(1, 1, 1));
/** 0 by day, 1 at night. */
export const nightAmount = uniform(0);
/** Weather, each 0 to 1. Wetness outlasts the rain. */
export const rainAmount = uniform(0);
export const wetness = uniform(0);
const fogAmount = uniform(0);
/** Grey sky, from rain or snow clouds. */
const overcast = uniform(0);
const zenith = uniform(new Vector3());
const horizon = uniform(new Vector3());
const haze = uniform(new Vector3());
const glare = uniform(new Vector3());

const FULL_BEAM = 4.5;
/** The lighting panorama's strength. */
const SKY_LEVEL = 0.42;
/** Shadows would stretch forever under a setting sun, so its light never comes from lower than this. */
const LOWEST_LIGHT = 0.26;

/** Mist brightens and takes on colour towards the sun or moon. */
export const hazeColor = (direction: Vec3Node): Vec3Node =>
  mix(haze, glare, direction.dot(sunDirection).max(0).pow(5).mul(0.75));

/** Sky colour in a direction, with clouds but without sun, moon or stars. Also used for reflections. */
export function skyColor(assets: Assets, direction: Vec3Node): Vec3Node {
  const towards = direction.dot(sunDirection).max(0);
  const clear = mix(horizon, zenith, smoothstep(0, 0.62, direction.y).pow(0.75)).add(glare.mul(towards.pow(9).mul(0.4)));
  // Mip level 0 avoids a seam where the panorama wraps around.
  const cloud = texture(assets.clouds, equirectUV(direction).add(vec2(time.mul(0.0011), 0))).level(float(0));
  const lit = horizon.mul(0.55).add(sunLight.mul(0.5)).add(ambientLight.mul(0.16)).add(glare.mul(towards.pow(4).mul(0.5)));
  const shaded = mix(zenith, horizon, 0.5).add(ambientLight.mul(0.1));
  return mix(clear, mix(shaded, lit, cloud.g), cloud.r.max(overcast.mul(0.8)));
}

const FIXED: Record<Exclude<TimeChoice, 'cycle'>, number> = { morning: 0.03, afternoon: 0.25, evening: 0.49, night: 0.75 };

export class Lighting {
  private frozen = false;
  /** Time of day: 0 morning, 0.25 afternoon, 0.5 evening, 0.75 night. Carries on across runs. */
  time = FIXED.morning;
  readonly sun = new DirectionalLight(0xffffff, 1);
  private readonly lightDirection = new Vector3();

  constructor(scene: Scene, renderer: WebGPURenderer, assets: Assets) {
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;

    assets.sky.mapping = EquirectangularReflectionMapping;
    scene.environmentNode = pmremTexture(assets.sky).mul(ambientLight).mul(SKY_LEVEL);

    const up = normalWorldGeometry;
    const facing = up.dot(sunDirection);
    const cover = texture(assets.clouds, equirectUV(up).add(vec2(time.mul(0.0011), 0))).level(float(0)).r.max(overcast.mul(0.95));
    const open = cover.oneMinus();
    const twinkle = time.mul(1.7).add(up.x.mul(90)).add(up.y.mul(130)).sin().mul(0.25).add(0.75);
    const stars = texture(assets.stars, equirectUV(up)).level(float(0)).r.pow(2.4).mul(twinkle).mul(1.5).mul(nightAmount).mul(open);
    const disc = smoothstep(0.9994, 0.99985, facing).mul(nightAmount.mul(3).oneMinus().max(0)).mul(open.mul(0.8).add(0.2));
    // The moon is a flat picture facing us: measure how far this pixel is from its centre, sideways and up.
    const side = vec3(0, 1, 0).cross(sunDirection).normalize();
    const across = vec2(up.dot(side).negate(), up.dot(sunDirection.cross(side))).div(0.1).add(0.5);
    const inside = smoothstep(0.5, 0.49, across.sub(0.5).length()).mul(facing.greaterThan(0).select(1, 0));
    const face = texture(assets.moon, across).level(float(0));
    const moon = face.rgb.mul(1.9).mul(inside).mul(face.a).mul(smoothstep(0.4, 0.8, nightAmount));
    const halo = facing.max(0).pow(220).mul(nightAmount).mul(0.16).mul(overcast.mul(0.7).oneMinus());

    const behindMoon = float(1).sub(inside.mul(face.a).mul(smoothstep(0.4, 0.8, nightAmount)));
    const sky = skyColor(assets, up).add(vec3(0.85, 0.92, 1).mul(stars.mul(1.5).mul(behindMoon)));
    const low = smoothstep(0.02, mix(float(0.3), float(0.95), fogAmount), up.y);
    scene.backgroundNode = mix(hazeColor(up), sky, low)
      .add(sunLight.mul(disc.mul(9)).add(moon.mul(open.mul(0.6).add(0.4))).add(vec3(0.6, 0.75, 1).mul(halo)).mul(smoothstep(0, 0.12, up.y)));

    // True distance rather than depth, so nothing fades in or out as the camera turns.
    const ray = positionWorld.sub(cameraPosition);
    // Fog and rain close in from the far end only: the next three pipes stay as clear as on a fine day.
    const murk = fogAmount.max(overcast.mul(0.45));
    const far = smoothstep(mix(float(30), float(46), murk), mix(float(VIEW_DISTANCE), float(112), murk), ray.length());
    // A little extra mist lying along the river.
    const mist = float(1).sub(smoothstep(0, 9, positionWorld.y)).mul(smoothstep(mix(float(25), float(42), fogAmount), 110, ray.length()))
      .mul(mix(float(0.22), float(0.5), fogAmount));
    scene.fogNode = fog(hazeColor(ray.normalize()), far.add(mist).clamp().mul(cameraInside.mul(covered(positionWorld)).oneMinus())); // no bright haze under a roof

    const { sun } = this;
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -44, right: 44, top: 44, bottom: -44, near: 1, far: 150 });
    sun.shadow.normalBias = 0.08;
    sun.shadow.bias = -0.0004;
    scene.add(sun, sun.target);
    this.advance(0);
  }

  get night(): number { return nightAmount.value; }

  /** Holds one time of day, or lets the clock run on from where it is. */
  choose(choice: TimeChoice): void {
    this.frozen = choice !== 'cycle';
    if (choice !== 'cycle') this.time = FIXED[choice];
    this.advance(0);
  }

  /** Moves the clock on and updates every light, colour and shader that depends on it. */
  advance(dt: number, sky?: Sky, place?: PlaceMix): void {
    if (!this.frozen) this.time = (this.time + dt / DAY_LENGTH) % 1;
    const now = sky && place ? underWeather(inPlace(lightAt(this.time), place), sky.fog, sky.overcast) : lightAt(this.time);
    fogAmount.value = sky?.fog ?? 0;
    overcast.value = sky?.overcast ?? 0;
    rainAmount.value = sky?.rain ?? 0;
    wetness.value = sky?.wet ?? 0;
    sunDirection.value.set(...now.direction);
    sunLight.value.set(...now.beam).divideScalar(FULL_BEAM);
    ambientLight.value.set(...now.ambient);
    zenith.value.set(...now.zenith);
    horizon.value.set(...now.horizon);
    haze.value.set(...now.haze);
    glare.value.set(...now.glare);
    nightAmount.value = now.night;
    this.sun.color.setRGB(...now.beam);
    this.lightDirection.copy(sunDirection.value);
    this.lightDirection.y = Math.max(this.lightDirection.y, LOWEST_LIGHT);
    this.lightDirection.normalize();
  }

  follow(x: number, z: number): void {
    this.sun.target.position.set(x, 0, z);
    this.sun.position.copy(this.lightDirection).multiplyScalar(75).add(this.sun.target.position);
  }
}
