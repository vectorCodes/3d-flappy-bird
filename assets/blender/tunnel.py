"""Pieces of the tunnel between two places -> tunnel.glb. Blender is z-up with +y forward (the way the bird flies).

  tunnel-mouth      ring of stone blocks around the origin, facing the arriving bird; r = shade
  tunnel-mushrooms  a cluster growing up (+z) from the origin; r = how much it glows, g = random tone
  tunnel-roots, tunnel-icicles  hang down (-z) from the origin; r = shade, g = distance from the ceiling
The tube itself is bent along the river in src/render/tunnel.ts. RADIUS must match CONFIG.tunnel.radius.
"""
import math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from common import *

RADIUS = 4.9
unit = lambda v: v / max(np.linalg.norm(v), 1e-9)
rng = np.random.default_rng(8)


class Part:
    def __init__(self):
        self.v, self.f, self.c, self.u = [], [], [], []

    def add(self, v, f, c, u=None):
        n = len(self.v)
        self.v += list(v); self.c += list(c); self.u += list(u if u is not None else [(0, 0)] * len(v))
        self.f += [tuple(i + n for i in q) for q in f]

    def tube(self, pts, radii, color, sides=8):
        """color(t) for t from 0 to 1 along it. Both ends are closed."""
        pts = np.array(pts, float); v, c, f, prev = [], [], [], None
        for i, (p, r) in enumerate(zip(pts, radii)):
            d = unit(pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)])
            x = unit(np.cross(d, (0, 1, 0) if abs(d[1]) < 0.9 else (1, 0, 0))) if prev is None else unit(prev - d * np.dot(prev, d))
            prev = x; y = np.cross(d, x)
            for k in range(sides):
                a = k / sides * 2 * math.pi
                v.append(p + (x * math.cos(a) + y * math.sin(a)) * r); c.append(color(i / (len(pts) - 1)))
            if i:
                b = (i - 1) * sides
                f += [(b + k, b + (k + 1) % sides, b + sides + (k + 1) % sides, b + sides + k) for k in range(sides)]
        f += [tuple(range(sides))[::-1], tuple((len(pts) - 1) * sides + k for k in range(sides))]
        self.add(v, f, c)

    def save(self, name):
        mesh_object(name, self.v, self.f, uvs=self.u, colors=np.array(self.c))


def block(part, a0, a1, r0, r1, y0, y1):
    """One hand-cut stone with rounded edges, bent round the arch."""
    cuts, size = 6, np.array([(a1 - a0) * (r0 + r1) / 2, r1 - r0, y1 - y0]) / 2
    middle, bevel = np.array([(a0 + a1) / 2, (r0 + r1) / 2, (y0 + y1) / 2]), 0.13
    steps = np.array([-1, -0.86, -0.6, 0, 0.6, 0.86, 1]); shade = 0.8 + 0.2 * rng.random()
    v, f, c, u = [], [], [], []
    for axis in range(3):
        for s in (-1, 1):
            n = len(v); i, j = (axis + 1) % 3, (axis + 2) % 3
            for p in steps:
                for q in steps:
                    w = np.zeros(3); w[axis], w[i], w[j] = s, p, q
                    w = w * size; core = np.clip(w, -(size - bevel), size - bevel); d = w - core
                    edge = np.count_nonzero(np.abs(d) > 1e-6)
                    w = core + unit(d) * bevel if edge else w
                    a, r, y = middle[0] + w[0] / middle[1], middle[1] + w[1], middle[2] + w[2]
                    v.append((math.sin(a) * r, y, math.cos(a) * r))
                    c.append((shade * (0.55 if edge > 1 else 1), 0, 0)); u.append((a / math.tau * 5, (y + r) / 6.9))
            for p in range(cuts):
                for q in range(cuts):
                    k = n + p * (cuts + 1) + q
                    face = (k, k + cuts + 1, k + cuts + 2, k + 1)
                    f.append(face if s > 0 else face[::-1])
    part.add(v, f, c, u)


def ring(part, count, r0, r1, y0, y1, start=0.0):
    for i in range(count):
        a, gap = (i + start) / count * math.tau, 0.012
        j = rng.uniform(-1, 1, 4) * 0.07
        block(part, a + gap, a + math.tau / count - gap, r0 + j[0] * 0.5, r1 + j[1] * 2.4, y0 + j[2] * 2, y1 + j[3])


reset()
mouth = Part()
ring(mouth, 19, RADIUS + 0.25, RADIUS + 2.0, -1.5, 0.2)       # the big front arch
ring(mouth, 23, RADIUS - 0.12, RADIUS + 1.35, 0.1, 1.5, 0.5)  # and a smaller one behind it
mouth.save("tunnel-mouth")

shrooms = Part()
for x, y, h, r, lean in ((0, 0, 0.62, 0.36, 0.1), (0.42, 0.14, 0.4, 0.25, 0.5), (-0.38, 0.2, 0.34, 0.22, -0.5), (0.14, -0.4, 0.28, 0.19, 0.2), (-0.24, -0.3, 0.2, 0.13, -0.4), (0.5, -0.24, 0.15, 0.1, 0.5)):
    tone = rng.random(); top = np.array([x + lean * h * 0.5, y, h])
    shrooms.tube([(x, y, -0.12), (x + lean * h * 0.12, y, h * 0.4), top], [r * 0.3, r * 0.2, r * 0.2], lambda t: (0.16 + 0.3 * t, tone, 0), 10)
    v, f, c, seg = [], [], [], 18
    # Cap: a dome that curls under into glowing gills.
    profile = [(0.0, 0.62), (0.3, 0.58), (0.6, 0.44), (0.85, 0.22), (1.0, 0.0), (0.93, -0.08), (0.6, -0.02), (0.2, 0.03)]
    for i, (pr, pz) in enumerate(profile):
        for k in range(seg):
            a = k / seg * math.tau
            spot = 1.25 if i in (1, 2) and (k * 7 + i * 5) % 9 < 2 else 1
            v.append(top + np.array([math.cos(a) * pr * r, math.sin(a) * pr * r, pz * r])); c.append(((0.62 * spot) if i < 5 else 1.0, tone, 0))
        if i:
            b = (i - 1) * seg
            f += [(b + k, b + seg + k, b + seg + (k + 1) % seg, b + (k + 1) % seg) for k in range(seg)]
    shrooms.add(v, f, c)
shrooms.save("tunnel-mushrooms")

roots = Part()
for i in range(9):
    a, long = rng.random() * math.tau, 0.6 + 1.3 * rng.random()
    p = np.array([math.cos(a), math.sin(a), 0]) * 0.55 * rng.random(); drift = rng.normal(0, 0.16, 2); wave = rng.random() * 6
    pts = [p + np.array([drift[0] * t * long + math.sin(t * 5 + wave) * 0.07 * t, drift[1] * t * long + math.cos(t * 4 + wave) * 0.07 * t, 0.25 - t * long]) for t in np.linspace(0, 1, 9)]
    thick = 0.035 + 0.05 * rng.random()
    roots.tube(pts, [thick * (1 - t) ** 0.7 + 0.006 for t in np.linspace(0, 1, 9)], lambda t, s=0.6 + 0.4 * rng.random(): (s, t, 0), 6)
roots.save("tunnel-roots")

ice = Part()
for i in range(8):
    a, long = rng.random() * math.tau, 0.5 + 1.2 * rng.random() ** 1.5
    p = np.array([math.cos(a), math.sin(a), 0]) * (0.1 + 0.6 * rng.random()); r = 0.07 + 0.075 * long
    ts = np.linspace(0, 1, 8)
    ice.tube([p + np.array([0, 0, 0.25 - t * (long + 0.25)]) for t in ts], [r * (1 - t) ** 0.85 * (1 + 0.1 * math.sin(t * 23)) + 0.004 for t in ts], lambda t: (0.75 + 0.25 * t, t, 0), 9)
ice.save("tunnel-icicles")

bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "tunnel.glb"), export_format="GLB", export_yup=True,
                          export_materials="NONE", export_vertex_color="ACTIVE", export_animations=False)
print("STATS", {o.name: len(o.data.polygons) for o in bpy.context.scene.objects})
