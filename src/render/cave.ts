import { Vector2, Vector3, type Node } from 'three/webgpu';
import { smoothstep, uniform } from 'three/tsl';

/** The tunnel in sight, as the z of its two ends relative to the origin. The river always runs towards -z. */
export const caveSpan = uniform(new Vector2(-1e6, -1e6));
/** Light of the mushrooms, in the colour of the place ahead. */
export const caveGlow = uniform(new Vector3());
/** 0 in the open, 1 deep inside: for the camera, and for the bird. */
export const cameraInside = uniform(0);
export const birdInside = uniform(0);

/** How far under the tunnel's roof a point on the river is, 0 to 1. */
export const covered = (p: Node<'vec3'>): Node<'float'> => smoothstep(0, 9, caveSpan.x.sub(p.z)).mul(smoothstep(0, 9, p.z.sub(caveSpan.y)));
