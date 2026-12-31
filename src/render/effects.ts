import { RenderPipeline, Vector2, Vector3, type Camera, type Node, type Scene, type WebGPURenderer } from 'three/webgpu';
import {
  float, Fn, interleavedGradientNoise, Loop, luminance, mix, pass, rtt, screenCoordinate, smoothstep, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import { nightAmount, rainAmount, sunDirection } from './lighting';

const SHAFT_STEPS = 20;
const BLUR_STEPS = 10;
/** Longest streak, as a share of the distance from the point we are flying towards. */
const BLUR_LENGTH = 0.028;

/** Draws the scene at an adjustable resolution, then adds motion blur, glow, light shafts and a soft vignette. */
export class Effects {
  private readonly pipeline: RenderPipeline;
  private readonly scenePass;
  private readonly compose: (blur: boolean, glowing: boolean) => Node<'vec4'>;
  private inUse = 'true:true';
  /** Where the sun or moon is on screen, and how strongly its shafts show. */
  private readonly sunSpot = uniform(new Vector2());
  private readonly shaftLevel = uniform(0);
  private readonly aspect = uniform(1);
  private readonly shaftTexel = uniform(new Vector2());
  private readonly blur = uniform(0);
  /** On screen: the point we are flying towards, and the bird. */
  private readonly goal = uniform(new Vector2(0.5, 0.5));
  private readonly birdSpot = uniform(new Vector2(0.5, 0.5));
  private readonly probe = new Vector3();

  constructor(private readonly renderer: WebGPURenderer, scene: Scene, private readonly camera: Camera) {
    this.scenePass = pass(scene, camera, { samples: 4 });
    const picture = this.scenePass.getTextureNode();

    // Only light sources and glints glow by day; at night the moon and fireflies are much dimmer.
    // Capped, because a stray glint on one edge pixel can be thousands of times too bright and would bloom into a dot.
    const glow = bloom(picture.min(5), 0.22, 0.55, mix(float(1.5), float(0.75), nightAmount) as never).setResolutionScale(0.33);
    glow.smoothWidth.value = 0.5;

    // Smear the bright sky away from the sun: whatever stands in front of it leaves dark gaps, which read as shafts.
    const shafts = rtt(Fn(() => {
      const here = uv(), step = this.sunSpot.sub(here).mul(0.85 / SHAFT_STEPS);
      const at = here.add(step.mul(interleavedGradientNoise(screenCoordinate.xy))).toVar();
      const sum = vec3(0).toVar();
      Loop(SHAFT_STEPS, () => {
        const color = picture.sample(at.clamp(0.002, 0.998)).rgb.min(4);
        const away = at.sub(this.sunSpot).mul(vec2(this.aspect, 1)).length();
        const bright = smoothstep(mix(float(0.55), float(0.12), nightAmount), mix(float(1.3), float(0.6), nightAmount), luminance(color));
        sum.addAssign(color.mul(bright).mul(away.mul(-2.6).exp()));
        at.addAssign(step);
      });
      return vec4(sum.div(SHAFT_STEPS).mul(this.shaftLevel), 1);
    })(), null, null, { resolutionScale: 0.25, depthBuffer: false });

    // Four soft samples a texel apart average out the grain from the random start above.
    const texel = this.shaftTexel;
    const soft = [[-1, -1], [1, -1], [-1, 1], [1, 1]]
      .map(([x, y]) => shafts.sample(uv().add(texel.mul(vec2(x!, y!)))).rgb as Node<'vec3'>)
      .reduce((a, b) => a.add(b)).mul(0.25);

    // Flying forward streams everything outwards from the point ahead, fastest at the edges of the screen.
    // The middle, where the next gap is, and the bird stay sharp.
    const moving = Fn(() => {
      const here = uv(), square = vec2(this.aspect, 1);
      const out = here.sub(this.goal);
      const edge = smoothstep(0.3, 0.95, out.mul(square).length());
      const clear = smoothstep(0.22, 0.45, here.sub(this.birdSpot).mul(square).length());
      const step = out.mul(this.blur.mul(edge).mul(clear).mul(BLUR_LENGTH / BLUR_STEPS));
      const at = here.sub(step.mul(interleavedGradientNoise(screenCoordinate.xy).add(BLUR_STEPS / 2 - 0.5))).toVar();
      const sum = vec3(0).toVar();
      Loop(BLUR_STEPS, () => {
        sum.addAssign(picture.sample(at.clamp(0.001, 0.999)).rgb);
        at.addAssign(step);
      });
      return sum.div(BLUR_STEPS);
    })();

    const vignette = smoothstep(0.45, 0.95, uv().sub(0.5).length()).mul(0.22).oneMinus();
    const lights = (glow as unknown as Node<'vec4'>).rgb.add(soft);
    this.compose = (blur, glowing) => {
      const base = (blur ? moving : picture.rgb) as Node<'vec3'>;
      return vec4((glowing ? base.add(lights) : base).mul(vignette), 1);
    };
    this.pipeline = new RenderPipeline(renderer, this.compose(true, true));
  }

  /** Leaves unused effects out of the shader entirely, so they cost nothing. */
  use(blur: boolean, glowing: boolean): void {
    const key = `${blur}:${glowing}`;
    if (key === this.inUse) return;
    this.inUse = key;
    this.pipeline.outputNode = this.compose(blur, glowing);
    this.pipeline.needsUpdate = true;
  }

  set scale(value: number) { this.scenePass.setResolutionScale(value); }

  /** `amount` runs from 0 to 1; `heading` is the direction of flight and `bird` its position. */
  setMotion(amount: number, heading: number, bird: Vector3): void {
    const { probe, camera } = this;
    camera.updateMatrixWorld();
    this.blur.value = amount;
    probe.set(-Math.sin(heading), 0, -Math.cos(heading)).multiplyScalar(100).add(camera.position).project(camera);
    this.goal.value.set(probe.x * 0.5 + 0.5, 0.5 - probe.y * 0.5);
    probe.copy(bird).project(camera);
    this.birdSpot.value.set(probe.x * 0.5 + 0.5, 0.5 - probe.y * 0.5);
  }

  async compile(): Promise<void> {
    await this.scenePass.compileAsync(this.renderer);
    this.render(1);
  }

  render(aspect: number): void {
    this.aspect.value = aspect;
    const { probe, camera } = this;
    this.renderer.getDrawingBufferSize(this.shaftTexel.value);
    this.shaftTexel.value.set(4 / this.shaftTexel.value.x, 4 / this.shaftTexel.value.y);
    camera.updateMatrixWorld();
    probe.copy(sunDirection.value).transformDirection(camera.matrixWorldInverse);
    const ahead = -probe.z;
    if (ahead > 0.05) {
      probe.applyMatrix4(camera.projectionMatrix);
      this.sunSpot.value.set(probe.x * 0.5 + 0.5, 0.5 - probe.y * 0.5);
      // Fade out as the sun leaves the picture, so shafts never switch off suddenly.
      const outside = Math.max(Math.abs(probe.x), Math.abs(probe.y)) - 1;
      this.shaftLevel.value = Math.min(Math.max(1 - outside / 0.7, 0), 1) * (0.5 - 0.15 * nightAmount.value) * (1 - rainAmount.value);
    } else this.shaftLevel.value = 0;
    this.pipeline.render();
  }
}
