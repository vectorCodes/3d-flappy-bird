import { DoubleSide, MeshStandardNodeMaterial, Vector2, type Node, type Texture } from 'three/webgpu';
import {
  attribute, cameraPosition, cameraViewMatrix, cos, float, instanceIndex, interleavedGradientNoise, mix, modelWorldMatrix, normalView, normalViewGeometry,
  normalWorldGeometry, output, positionGeometry, positionLocal, positionWorld, screenCoordinate, sin, smoothstep, texture, time, uniform, uv, varying,
  vec2, vec3, vec4,
} from 'three/tsl';
import { CHANNEL } from '../world/terrain';
import { TREE_BANDS } from '../world/limits';
import type { Assets, Surface } from './assets';
import { caveGlow, covered } from './cave';
import { ambientLight, hazeColor, nightAmount, skyColor, sunDirection, sunLight, rainAmount, wetness } from './lighting';
import { originOffset, PERIOD, placeAt, placeHere } from './place';
import { rainRings } from './weather';

/** Dulls a surface at night: the low moon ahead would otherwise glare off it like snow. */
const afterDark = (roughness: Node<'float'>) => mix(roughness, float(1), nightAmount.mul(0.9));

export function setMaterialOrigin(x: number, z: number): void {
  const wrap = (v: number) => ((v % PERIOD) + PERIOD) % PERIOD;
  originOffset.value.set(wrap(x), wrap(z));
}

/** The bird's position on the ground; tree detail is measured from here. */
export const treeFocus = uniform(new Vector2());

type FloatNode = Node<'float'>;
type Vec3Node = Node<'vec3'>;

const toView = (n: Vec3Node) => cameraViewMatrix.mul(vec4(n, 0)).xyz.normalize();

/** Slow gusts that travel across the valley, plus quick leaf flutter. */
export function wind(position: Vec3Node, weight: FloatNode, flutter: number): Vec3Node {
  const phase = position.x.mul(0.13).add(position.z.mul(0.19));
  const gust = sin(time.mul(1.15).add(phase)).add(sin(time.mul(2.3).add(phase.mul(2.1))).mul(0.5)).add(0.6);
  const quick = sin(time.mul(6.5).add(position.x.mul(2.1)).add(position.y.mul(2.7)).add(position.z.mul(1.7))).mul(flutter);
  return vec3(gust.mul(0.075).add(quick), quick.mul(0.5), gust.mul(0.045).add(quick)).mul(weight);
}

/** Sunlight glowing through a leaf or blade when you look towards the sun. */
export function glow(color: Vec3Node, strength: number): Vec3Node {
  const towards = positionWorld.sub(cameraPosition).normalize().dot(sunDirection).max(0);
  return color.mul(sunLight).mul(vec3(1.25, 1.3, 0.45)).mul(towards.pow(3).mul(strength).add(strength * 0.13));
}

const SNOW = vec3(0.74, 0.81, 0.9);

export function createMaterials(assets: Assets) {
  /** Fallen leaves, petals and tree colours all vary slowly over the ground, so each tree is mostly one colour. */
  const patchy = (scale: number) => texture(assets.water, positionWorld.xz.add(originOffset).div(scale)).b;
  /** Red through orange to gold for 0 to 1, for something as bright as a green leaf. */
  const autumnColor = (pick: FloatNode) =>
    mix(mix(vec3(0.62, 0.07, 0.015), vec3(0.85, 0.27, 0.02), smoothstep(0.2, 0.48, pick)), vec3(0.85, 0.52, 0.05), smoothstep(0.5, 0.8, pick));

  const data = attribute<'vec3'>('data', 'vec3');

  const ground = new MeshStandardNodeMaterial();
  {
    const p = positionWorld.xz.add(originOffset);
    const blend = attribute<'vec3'>('blend', 'vec3');
    const sample = (s: Surface, at: Node<'vec2'>) => ({ color: texture(s.color, at).rgb, n: texture(s.normal, at).xy.mul(2).sub(1) });
    const grass = sample(assets.grass, p.div(2.4));
    const sand = sample(assets.sand, p.div(3));
    // Rock is projected from the side, because it only shows on steep slopes.
    const rock = sample(assets.rock, vec2(p.y.div(8), positionWorld.y.add(p.x.mul(0.5)).div(8)));
    // A second, much larger sample hides the grass texture's repeat in the distance.
    const broad = texture(assets.grass.color, p.div(19.2)).g.mul(5).clamp(0.55, 1.5);
    const tone = mix(vec3(1.2, 1.45, 0.9), vec3(2, 1.9, 1.1), blend.z).mul(broad);

    // Ragged transitions: let the grass texture itself decide where the edge falls.
    const edge = smoothstep(0.3, 0.7, blend.x.add(grass.color.g.sub(0.12).mul(1.6)));
    const steep = smoothstep(0.35, 0.65, blend.y.add(rock.color.r.sub(0.2)));
    // Damp sand is darker and shinier just above the waterline.
    const damp = smoothstep(0.42, 0.08, positionWorld.y).max(wetness.mul(0.6));
    const shore = sand.color.mul(mix(float(1), float(0.42), damp));
    // Sunlight focused by ripples, dancing over the riverbed.
    const drift = time.mul(0.045);
    const caustic = texture(assets.water, p.div(4).add(vec2(drift, drift.mul(0.6)))).r
      .min(texture(assets.water, p.div(3).sub(vec2(drift.mul(0.8), drift.negate()))).r);
    const lit = shore.mul(caustic.mul(smoothstep(0, -0.35, positionWorld.y)).mul(5).add(1));
    const place = placeAt(positionWorld).toVar();
    const specks = texture(assets.water, p.div(1.5)).g, light = grass.color.g.mul(broad);
    // Autumn: tired grass under fallen leaves. Blossom: petals on fresh grass. Desert: sand with wind ripples.
    const autumn = mix(vec3(1.7, 1.25, 0.32).mul(light), autumnColor(specks.add(patchy(12)).mul(0.6)).mul(0.55), smoothstep(0.42, 0.62, specks).mul(0.8));
    const petals = mix(grass.color.mul(tone), vec3(0.75, 0.42, 0.5), smoothstep(0.5, 0.68, specks).mul(0.35));
    const ripple = sin(p.y.add(p.x.mul(0.5)).mul((2 * Math.PI * 64) / PERIOD).add(patchy(24).mul(9))).mul(0.06).add(1);
    const dunes = sand.color.mul(vec3(1.75, 1.12, 0.62)).mul(patchy(48).mul(0.35).add(0.85)).mul(ripple);
    let turf: Vec3Node = mix(grass.color.mul(tone), autumn, place.x);
    turf = mix(mix(turf, petals, place.w), dunes, place.z);
    const cliff = rock.color.mul(mix(vec3(1.15), vec3(1.9, 0.95, 0.52), place.z));
    const bare = mix(mix(mix(lit, lit.mul(vec3(1.35, 1.05, 0.75)), place.z), turf, edge), cliff, steep);
    // Snow settles on whatever faces up, down to just above the water.
    const snow = place.y.mul(smoothstep(0.5, 0.78, normalWorldGeometry.y.add(grass.color.g.mul(0.4)))).mul(smoothstep(0.12, 0.4, positionWorld.y));
    ground.colorNode = mix(bare, SNOW.mul(broad.mul(0.1).add(0.88)), snow);
    ground.roughnessNode = afterDark(mix(float(0.95), float(0.35), damp.mul(edge.oneMinus())).max(snow.mul(0.7)));
    const bump = mix(mix(sand.n, grass.n, edge), rock.n.yx.mul(1.3), steep);
    ground.normalNode = toView(normalWorldGeometry.add(vec3(bump.x, 0, bump.y).mul(mix(float(0.8), float(0.25), snow))));
  }

  const river = new MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 1 });
  {
    const flow = attribute<'vec2'>('flow', 'vec2'); // metres from the centre, metres along the river
    const across = flow.x.abs();
    // The riverbed's shape is known, so depth needs no extra render pass. Mirrors groundHeight at COLUMNS.
    const [d5, d7, d8, d9] = CHANNEL;
    const depth = float(d5).sub(across.sub(5).clamp(0, 2).mul((d5 - d7) / 2)).sub(across.sub(7).clamp().mul(d7 - d8))
      .sub(across.sub(8).clamp().mul(d8 - d9));
    const at = (size: number, speed: number) => vec2(flow.x.div(size), flow.y.div(size).add(time.mul(speed)));
    const distance = positionWorld.sub(cameraPosition).length();
    const ripple = texture(assets.waterNormal, at(6, 0.07)).xy.add(texture(assets.waterNormal, at(2.5, 0.2).add(vec2(0.37, 0))).xy)
      .sub(1).mul(mix(float(0.42), float(0.1), smoothstep(12, 130, distance)))
      .add(rainRings(flow, time).mul(rainAmount).mul(smoothstep(45, 12, distance)).mul(0.2));
    const n = vec3(ripple.x, 1, ripple.y).normalize();
    const view = cameraPosition.sub(positionWorld).normalize();
    const mirror = view.negate().reflect(n).toVar();
    const fresnel = float(1).sub(n.dot(view).max(0)).pow(5).mul(0.9).add(0.035);

    // Reflections: sky overhead, and a ragged dark treeline wherever the mirrored ray leaves low over a bank.
    const crowns = texture(assets.water, vec2(flow.y.div(30), mirror.x.mul(0.12).add(flow.x.div(60)))).b;
    const trees = float(1).sub(smoothstep(0.2, 0.36, mirror.y.add(crowns.sub(0.5).mul(0.22))));
    const bankColor = vec3(0.035, 0.085, 0.022).add(vec3(0.1, 0, -0.01).mul(placeHere.x)).add(vec3(0.05, 0.03, 0.1).mul(placeHere.y))
      .add(vec3(0.16, 0.04, 0.02).mul(placeHere.z)).add(vec3(0.13, 0.02, 0.08).mul(placeHere.w));
    const treeline = mix(bankColor.mul(ambientLight), hazeColor(mirror).mul(0.75), smoothstep(30, 150, distance));
    const sky = skyColor(assets, vec3(mirror.x, mirror.y.max(0.02), mirror.z).normalize());
    const sparkle = mirror.dot(sunDirection).max(0).pow(260).mul(3.2);
    const reflection = mix(sky, treeline, trees.mul(0.9)).add(sunLight.mul(sparkle)).mul(fresnel);

    const bubbles = texture(assets.water, at(3, 0.1)).g;
    const lap = sin(time.mul(1.3).add(flow.y.mul(0.35))).mul(0.045).add(0.17);
    const foam = smoothstep(0.5, 0.95, bubbles.mul(0.8).add(float(1).sub(smoothstep(0, lap, depth)).mul(0.3)))
      .mul(float(1).sub(smoothstep(0.1, 0.45, depth))).mul(0.85);
    const deep = smoothstep(0.05, 1.25, depth);
    const water = mix(vec3(0.09, 0.3, 0.25), vec3(0.012, 0.2, 0.225), deep).mul(crowns.mul(0.5).add(0.75));
    // Shelves of ice reach out from snowy banks.
    const place = placeAt(positionWorld);
    const ice = place.y.mul(smoothstep(0.62, 0.5, depth.sub(crowns.mul(0.75)).add(0.3)));
    const cold = mix(water, vec3(0.03, 0.13, 0.2), place.y.mul(0.6));
    river.colorNode = mix(mix(mix(cold, SNOW.mul(vec3(0.8, 0.95, 1)), ice), vec3(water.dot(vec3(0.3, 0.55, 0.15))).mul(vec3(0.62, 0.9, 0.9)), rainAmount.mul(0.6)), vec3(0.8, 0.85, 0.82), foam);
    // Under a tunnel's roof it mirrors dark stone and glowing mushrooms instead of the sky.
    const roof = covered(positionWorld).mul(smoothstep(4.3, 3.5, across)).toVar();
    const lamps = caveGlow.mul(crowns.pow(2).mul(0.5).add(0.05)).mul(fresnel.mul(1.6).add(0.1));
    river.colorNode = (river.colorNode as Vec3Node).mul(roof.mul(0.75).oneMinus());
    river.aoNode = roof.mul(0.8).oneMinus();
    river.emissiveNode = mix(reflection.mul(foam.oneMinus()).mul(ice.mul(0.75).oneMinus()), lamps, roof.mul(0.92));
    river.opacityNode = mix(float(0.22), float(0.9), deep).max(fresnel).max(foam).max(ice.mul(0.93)).mul(smoothstep(-0.02, 0.03, depth));
    river.normalNode = toView(n);
  }

  /** Foam where the current meets a pipe. */
  const pipeFoam = new MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 1 });
  {
    const r = positionGeometry.xz.length();
    const p = positionWorld.xz.add(originOffset);
    const bubbles = texture(assets.water, p.div(2).add(vec2(0, time.mul(0.06)))).g;
    const broken = texture(assets.water, p.div(6).add(vec2(0, time.mul(0.03)))).b.sub(0.6).mul(0.9);
    const rings = sin(r.mul(7).sub(time.mul(2.6))).mul(0.14);
    pipeFoam.colorNode = vec3(0.82, 0.87, 0.85);
    pipeFoam.normalNode = toView(vec3(0, 1, 0));
    pipeFoam.opacityNode = smoothstep(0.5, 1.05, bubbles.mul(0.85).add(rings).add(broken).add(float(1).sub(smoothstep(1.4, 2.4, r)).mul(0.4)))
      .mul(float(1).sub(smoothstep(1.7, 2.9, r))).mul(0.75);
  }

  /** Pale limestone blocks, so the gaps stand out by day and night, with moss on ledges, in joints and near the river. */
  const stonePillar = (along: FloatNode) => {
    const m = new MeshStandardNodeMaterial();
    const at = vec2(uv().x.add(float(instanceIndex).mul(0.37)), along);
    const stone = texture(assets.stone.color, at).rgb, n = texture(assets.stone.normal, at).xy.mul(2).sub(1);
    const height = positionWorld.y, out = normalWorldGeometry;
    const ledge = smoothstep(0.35, 0.8, out.y);
    const moss = smoothstep(0.6, 0.76, stone.b.add(smoothstep(3.2, 0.2, height).mul(0.34)).add(ledge.mul(0.2)));
    const wet = smoothstep(0.5, 0.12, height).max(wetness.mul(0.55));
    const place = placeAt(positionWorld).toVar();
    const rock = mix(vec3(0.3, 0.275, 0.225), vec3(0.72, 0.68, 0.57), stone.r).mul(mix(float(1), float(0.5), stone.g));
    const green = mix(vec3(0.05, 0.09, 0.014), vec3(0.17, 0.25, 0.045), stone.r);
    // The same stone everywhere, dressed for the place. In snow it's darker, so that gaps still stand out against white.
    const tint = mix(mix(vec3(1), vec3(0.6, 0.63, 0.68), place.y), mix(vec3(1.18, 0.82, 0.56), vec3(1.7, 1.5, 1.35), nightAmount), place.z);
    const growth = mix(green, vec3(0.3, 0.15, 0.03).mul(stone.r.add(0.6)), place.x.mul(0.6));
    const dressed = mix(rock.mul(tint), growth, moss.mul(0.92).mul(place.y.mul(0.8).add(place.z.mul(0.9)).oneMinus()));
    const cap = place.y.mul(ledge.max(smoothstep(0.62, 0.72, stone.b).mul(0.75)));
    m.colorNode = mix(dressed, SNOW, cap).mul(mix(float(1), float(0.5), wet)).mul(data.x);
    m.roughnessNode = afterDark(mix(float(0.88), float(0.4), wet));
    m.aoNode = data.x.mul(stone.g.mul(0.35).oneMinus());
    // "Around" and "up" are the picture's two directions on an upright pillar.
    const around = vec3(out.z, 0, out.x.negate());
    m.normalNode = toView(out.add(around.mul(n.x.mul(0.9))).add(vec3(0, n.y.mul(0.9), 0)));
    return m;
  };
  const pipe = stonePillar(uv().y);
  const pipeShaft = stonePillar(positionWorld.y.div(6.6));

  /**
   * Trees dissolve between detail levels. Both levels overlap in a band and share one dither pattern,
   * so each pixel belongs to exactly one of them and the crown never thins or doubles.
   */
  const dissolve = (level: 0 | 1 | 2) => {
    const d = positionWorld.xz.sub(treeFocus).length();
    const noise = interleavedGradientNoise(screenCoordinate.xy);
    const past = (i: 0 | 1) => smoothstep(TREE_BANDS[i][0], TREE_BANDS[i][1], d).greaterThan(noise);
    return level === 0 ? past(0).not() : level === 1 ? past(0).and(past(1).not()) : past(1);
  };

  /** Dresses a crown for its place: autumn colours, blossom, or snow lying on top. */
  const dress = (color: Vec3Node, seasonal: boolean, vary: FloatNode, place: Node<'vec4'>): Vec3Node => {
    let out = color;
    if (seasonal) {
      const light = color.g.mul(3.1).min(1.15);
      out = mix(out, autumnColor(patchy(32).mul(1.1).add(vary.mul(0.25)).sub(0.1)).mul(light), place.x.mul(0.94));
      out = mix(out, mix(vec3(0.95, 0.42, 0.56), vec3(1, 0.74, 0.8), patchy(48)).mul(light.mul(1.05)), place.w.mul(0.95));
    }
    const top = smoothstep(-0.55, 0.85, normalWorldGeometry.y.add(vary.mul(0.5)).sub(0.2));
    return mix(out, SNOW, place.y.mul(top).mul(0.82));
  };
  /** Sun through pink or white isn't green. */
  const glowTint = (place: Node<'vec4'>) => mix(vec3(1), vec3(0.7, 0.62, 1.7), place.y.add(place.w)).mul(place.y.mul(0.5).oneMinus());

  const makeLeaf = (map: Texture, level: 0 | 1, dark: Node<'vec3'>, light: Node<'vec3'>, sway: number, seasonal = false) => {
    const m = new MeshStandardNodeMaterial({ side: DoubleSide, alphaTest: 0.42, alphaToCoverage: true });
    m.roughnessNode = afterDark(float(0.62));
    const t = texture(map, uv());
    const place = placeAt(positionWorld).toVar();
    const plain = t.rgb.mul(mix(dark, light, data.z));
    // On pines the snow lies along the middle of each bough, and the hanging tips stay green.
    const load = smoothstep(0.38, 0.85, data.x.oneMinus().mul(1.15).add(data.z.mul(0.35)).add(t.g.mul(1.4)));
    const color = seasonal ? dress(plain, true, data.z, place) : mix(plain, SNOW, place.y.mul(load).mul(0.88));
    m.colorNode = color;
    m.opacityNode = t.a;
    m.maskNode = dissolve(level);
    m.aoNode = data.x.mul(0.8).add(0.2);
    m.normalNode = normalViewGeometry; // not flipped on back faces: normals describe the crown, not the card
    m.emissiveNode = glow(color, 1.5).mul(data.x.mul(data.x)).mul(glowTint(place));
    m.positionNode = positionLocal.add(wind(positionLocal, data.y.mul(sway), 0.035));
    return m;
  };
  const makeWood = (level: 0 | 1) => {
    const m = new MeshStandardNodeMaterial({ roughness: 0.95 });
    m.colorNode = texture(assets.bark.color, uv()).rgb.mul(1.5);
    m.maskNode = dissolve(level);
    m.aoNode = data.x.mul(0.45).add(0.55);
    // Light the grooves by nudging the normal; good enough without storing tangents.
    m.normalNode = normalView.add(vec3(texture(assets.bark.normal, uv()).xy.mul(2).sub(1).mul(0.7), 0)).normalize();
    m.positionNode = positionLocal.add(wind(positionLocal, data.y, 0));
    return m;
  };
  const LEVELS = [0, 1] as const;
  const wood = LEVELS.map(makeWood);
  const foliage = {
    leaf: LEVELS.map((l) => makeLeaf(assets.foliage.leaf, l, vec3(0.62, 0.78, 0.55), vec3(1.15, 1.02, 0.75), 1, true)),
    needle: LEVELS.map((l) => makeLeaf(assets.foliage.needle, l, vec3(0.9, 1, 1), vec3(1.4, 1.35, 1.1), 0.6)),
    frond: LEVELS.map((l) => makeLeaf(assets.foliage.frond, l, vec3(0.6, 0.72, 0.6), vec3(1.05, 1, 0.8), 1.4)),
  };

  /** Ribbed skin: the folds are dark and the ridges carry pale spines. */
  const cactus = LEVELS.map((level) => {
    const m = new MeshStandardNodeMaterial({ roughness: 0.75 });
    const spines = smoothstep(0.9, 1, data.x).mul(smoothstep(0.55, 0.85, sin(uv().y.mul(110)))).mul(level ? 0 : 0.7);
    m.colorNode = mix(mix(vec3(0.03, 0.075, 0.025), vec3(0.15, 0.27, 0.09), data.x), vec3(0.7, 0.62, 0.42), spines);
    m.maskNode = dissolve(level);
    m.aoNode = data.x.mul(0.6).add(0.4);
    return m;
  });

  const makeFar = (picture: Texture, isForest: boolean) => {
    const treeFar = new MeshStandardNodeMaterial({ side: DoubleSide, alphaTest: 0.4, alphaToCoverage: true, roughness: 0.9 });
    const t = texture(picture, uv()), place = placeAt(positionWorld).toVar();
    // Only the two round trees change colour, not the pine beside them or anyone's trunk.
    const leafy = smoothstep(0.02, 0.09, t.g.sub(t.r)).mul(uv().x.lessThan(2 / 3).select(1, 0));
    const color = isForest ? mix(dress(t.rgb.mul(1.1), false, float(0.4), place), dress(t.rgb.mul(1.1), true, float(0.4), place), leafy) : t.rgb.mul(1.1);
    treeFar.colorNode = color;
    treeFar.opacityNode = t.a;
    treeFar.maskNode = dissolve(2);
    treeFar.normalNode = normalViewGeometry;
    treeFar.aoNode = float(0.75);
    treeFar.emissiveNode = glow(color, 0.8).mul(glowTint(place));
    return treeFar;
  };
  const treeFar = makeFar(assets.treeFar, true), desertFar = makeFar(assets.desertFar, false);

  const grassBlade = new MeshStandardNodeMaterial({ side: DoubleSide });
  grassBlade.roughnessNode = afterDark(float(0.7));
  {
    const place = attribute<'vec4'>('place', 'vec4'); // x, y, z, turn
    const look = attribute<'vec2'>('look', 'vec2'); // size, tone
    const root = modelWorldMatrix.mul(vec4(place.xyz, 1)).xyz;
    // Blades shrink into the ground texture with distance, so there is no visible edge.
    const near = float(1).sub(smoothstep(32, 56, root.xz.sub(cameraPosition.xz).length()));
    const region = placeAt(root).toVar();
    // Snow buries most of the grass, and in the desert only dry tufts are left.
    const survives = mix(float(1), look.y.lessThan(0.3).select(0.75, 0), region.y.max(region.z).mul(1.6).sub(look.y.mul(0.6)).clamp());
    const size = look.x.mul(near).mul(survives);
    const c = cos(place.w), s = sin(place.w), g = positionGeometry;
    const turned = vec3(g.x.mul(c).sub(g.z.mul(s)), g.y, g.x.mul(s).add(g.z.mul(c))).mul(size);
    grassBlade.positionNode = place.xyz.add(turned).add(wind(root, data.x.mul(data.x).mul(size), 0.03));
    grassBlade.normalNode = toView(vec3(0, 1, 0).add(normalWorldGeometry.mul(0.35)));
    const color = mix(vec3(0.035, 0.085, 0.012), mix(vec3(0.16, 0.32, 0.04), vec3(0.34, 0.4, 0.09), look.y.mul(0.7).add(data.z.mul(0.3))), data.x).toVar();
    const shown = varying(region), light = color.g;
    const dry = mix(vec3(1.25, 0.72, 0.16), vec3(1.5, 0.95, 0.25), data.z).mul(light);
    const dressed = mix(mix(color, dry, shown.x.mul(0.85)), mix(vec3(1.5, 1.15, 0.5).mul(light), SNOW, shown.y.mul(data.x)), shown.y.max(shown.z));
    grassBlade.colorNode = dressed;
    grassBlade.aoNode = data.x.mul(0.75).add(0.25);
    grassBlade.emissiveNode = glow(dressed, 0.9).mul(data.x).mul(shown.y.mul(0.8).oneMinus());
  }

  const flower = new MeshStandardNodeMaterial({ side: DoubleSide });
  flower.roughnessNode = afterDark(float(0.6));
  flower.colorNode = mix(vec3(0.12, 0.3, 0.05), vec3(1), data.y).mul(data.x);
  flower.normalNode = toView(vec3(0, 1, 0).add(normalWorldGeometry.mul(0.4)));
  flower.positionNode = positionLocal.add(wind(positionLocal, data.x, 0.02));

  const rock = new MeshStandardNodeMaterial({ roughness: 0.9 });
  {
    const p = positionWorld.add(vec3(originOffset.x, 0, originOffset.y)).div(3);
    const w = normalWorldGeometry.abs().pow(4);
    const total = w.x.add(w.y).add(w.z);
    const tri = texture(assets.rock.color, p.yz).rgb.mul(w.x).add(texture(assets.rock.color, p.xz).rgb.mul(w.y))
      .add(texture(assets.rock.color, p.xy).rgb.mul(w.z)).div(total);
    const wet = smoothstep(0.35, 0.05, positionWorld.y).max(wetness.mul(0.6));
    const place = placeAt(positionWorld).toVar();
    const cap = place.y.mul(smoothstep(0.35, 0.7, normalWorldGeometry.y)).mul(smoothstep(0.1, 0.3, positionWorld.y));
    rock.colorNode = mix(tri.mul(1.5).mul(mix(float(1), float(0.45), wet)).mul(mix(vec3(1), vec3(1.7, 0.88, 0.5), place.z)), SNOW, cap);
    rock.roughnessNode = afterDark(mix(float(0.9), float(0.3), wet));
  }
  /** Sun-bleached sandstone blocks, with a gold tip. */
  const pyramid = new MeshStandardNodeMaterial({ side: DoubleSide, fog: false });
  {
    const stone = texture(assets.stone.color, uv()).rgb, gold = data.y;
    const block = mix(vec3(0.86, 0.5, 0.2), vec3(1.15, 0.77, 0.38), stone.r.mul(0.7).add(data.z.mul(0.35))).mul(mix(float(1), float(0.6), stone.g));
    pyramid.colorNode = mix(block, vec3(1, 0.68, 0.16), gold).mul(data.x.mul(0.6).add(0.4));
    pyramid.roughnessNode = afterDark(mix(float(0.92), float(0.35), gold));
    pyramid.metalnessNode = gold.mul(0.6);
    pyramid.aoNode = data.x;
    // Landmarks show through the haze a little better than the rest, but still fade away completely.
    const ray = positionWorld.sub(cameraPosition);
    pyramid.outputNode = vec4(mix(output.rgb, hazeColor(ray.normalize()), smoothstep(75, 180, ray.length()).pow(1.3)), 1);
  }
  return { pyramid, ground, river, pipeFoam, pipe, pipeShaft, foliage, wood, cactus, treeFar, desertFar, grassBlade, flower, rock };
}
export type Materials = ReturnType<typeof createMaterials>;
