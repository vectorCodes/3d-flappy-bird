"""Pip, a nervous boy who flies by flapping his arms -> pip.glb. Blender is z-up with +y forward.

Vertex colour is his real colour. Moving parts have their joint at the origin: upper arms at the shoulder, forearms at the
elbow, legs at the hip, and the head (with its eyes) at the neck. The matching positions are in PIP in src/render/bird.ts. The scarf's v runs from the neck to its ends.
"""
import math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from common import *
import bmesh

UP = np.array([0, 0, 1.0])
V = lambda *a: np.array(a, float)
unit = lambda v: v / max(np.linalg.norm(v), 1e-9)
SKIN, BLUSH, HAIR = V(0.88, 0.49, 0.29), V(0.86, 0.27, 0.17), V(0.15, 0.042, 0.014)
ORANGE, CREAM, RED = V(0.9, 0.2, 0.012), V(0.88, 0.76, 0.55), V(0.62, 0.018, 0.022)
BROWN, CUFF, YELLOW, PURPLE, DARK = V(0.12, 0.07, 0.038), V(0.3, 0.19, 0.11), V(0.95, 0.56, 0.03), V(0.25, 0.06, 0.45), V(0.06, 0.012, 0.01)
HEAD, SIZE = V(0, 0.33, 0.24), V(0.285, 0.275, 0.285)
NECK = V(0, 0.2, 0.1)


class Part:
    def __init__(self):
        self.v, self.f, self.c = [], [], []

    def ball(self, center, scale, color, turn=None, seg=28):
        """color is one colour, or a function of the point on the unit ball."""
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg * 2 // 3, radius=1); n = len(self.v)
        for p in bm.verts:
            q = V(*p.co); w = q * scale
            self.v.append((turn @ w if turn is not None else w) + center); self.c.append(color(q) if callable(color) else color)
        self.f += [[p.index + n for p in f.verts] for f in bm.faces]; bm.free()

    def tube(self, points, radii, color, sides=18, flat=1.0, steps=5):
        """A smooth limb with round ends. color is one colour, or a function of 0..1 along it."""
        pts, rad = np.array(points, float), np.array(radii, float); m = len(pts)
        at = np.linspace(0, m - 1, (m - 1) * steps + 1); out = []
        for t in at:
            i = min(int(t), m - 2); u = t - i
            p0, p1, p2, p3 = pts[max(i - 1, 0)], pts[i], pts[i + 1], pts[min(i + 2, m - 1)]
            out.append((0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (3 * p1 - p0 - 3 * p2 + p3) * u ** 3), rad[i] + (rad[i + 1] - rad[i]) * u, t / (m - 1)))
        first, last = unit(out[1][0] - out[0][0]), unit(out[-1][0] - out[-2][0])
        cap = [(math.cos(a), math.sin(a)) for a in np.linspace(0.12, math.pi / 2, 5)[:-1]]
        rings = [(out[0][0] - first * out[0][1] * c, out[0][1] * s, 0) for c, s in cap] + out + [(out[-1][0] + last * out[-1][1] * c, out[-1][1] * s, 1) for c, s in cap[::-1]]
        n0, prev = len(self.v), None
        for i, (p, r, t) in enumerate(rings):
            d = unit(rings[min(i + 1, len(rings) - 1)][0] - rings[max(i - 1, 0)][0])
            x = unit(np.cross(d, UP if abs(d[2]) < 0.95 else V(0, 1, 0))) if prev is None else unit(prev - d * np.dot(prev, d))
            prev = x; y = np.cross(d, x)
            for k in range(sides):
                a = k / sides * 2 * math.pi
                self.v.append(p + (x * math.cos(a) + y * math.sin(a) * flat) * r); self.c.append(color(t) if callable(color) else color)
        for i in range(len(rings) - 1):
            a, b = n0 + i * sides, n0 + (i + 1) * sides
            self.f += [(a + k, a + (k + 1) % sides, b + (k + 1) % sides, b + k) for k in range(sides)]
        self.f += [tuple(n0 + k for k in range(sides)), tuple(n0 + (len(rings) - 1) * sides + k for k in range(sides))]

    def save(self, name, mirror=False, joint=(0, 0, 0)):
        v = (np.array(self.v) - joint) * ([-1, 1, 1] if mirror else [1, 1, 1])
        ob = mesh_object(name, v, self.f, colors=np.array(self.c))
        bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(ob.data); bm.free()


def face_point(x, z, out=0.0):
    """A point on the front of the face; x and z run from -1 to 1."""
    return HEAD + SIZE * V(x, math.sqrt(max(1 - x * x - z * z, 0)), z) * (1 + out)


def stripes(t):
    return CREAM if 0.36 < t < 0.5 or 0.62 < t < 0.76 else ORANGE


def body():
    p = Part()
    # A pear-shaped jumper, leaning forward, with trousers behind it.
    p.tube([(0, -0.3, -0.13), (0, -0.16, -0.085), (0, 0.0, -0.02), (0, 0.13, 0.05)], [0.205, 0.225, 0.2, 0.135], stripes, sides=36, steps=12)
    p.tube([(0, -0.41, -0.165), (0, -0.33, -0.14)], [0.175, 0.205], BROWN, sides=30)
    p.tube([(0, -0.345, -0.145), (0, -0.325, -0.138)], [0.212, 0.214], ORANGE * 0.72, sides=36)  # ribbed hem
    p.tube([(0, 0.1, 0.03), (0, 0.24, 0.13)], [0.085, 0.085], SKIN)
    # Scarf, wound round the neck.
    ring = [V(math.cos(a) * 0.145, 0.165 + math.sin(a) * 0.12, 0.075 - math.sin(a) * 0.055) for a in np.linspace(0, 2 * math.pi, 15)]
    p.tube(ring, [0.055] * 15, lambda t: RED * (1.0 + 0.2 * math.sin(t * 60)), sides=14, steps=4)
    p.save("pip-body")


def head():
    p = Part()
    # Pink cheeks and nose.
    def skin(q):
        cheek = max(0, 1 - np.linalg.norm(np.abs(q) - V(0.62, 0.7, -0.3)) / 0.36)
        return SKIN + (BLUSH - SKIN) * min(cheek * 1.1, 0.75)
    p.ball(HEAD, SIZE, skin, seg=48)
    p.ball(face_point(0, -0.12, 0.1), (0.05, 0.055, 0.045), SKIN * 0.55 + BLUSH * 0.45)
    for s in (-1, 1):
        ear = HEAD + V(s * 0.285, -0.02, -0.02)
        p.ball(ear, (0.035, 0.06, 0.075), SKIN); p.ball(ear + V(s * 0.022, 0.012, 0), (0.02, 0.035, 0.047), SKIN * 0.5 + BLUSH * 0.5)
        # Worried eyebrows: high in the middle.
        p.tube([face_point(s * 0.2, 0.66, 0.05), face_point(s * 0.4, 0.62, 0.05), face_point(s * 0.6, 0.46, 0.05)], [0.017, 0.022, 0.012], HAIR, sides=10)
    # A wobbly mouth, turned down at the ends.
    p.tube([face_point(x, z, 0.012) for x, z in ((-0.34, -0.6), (-0.2, -0.5), (-0.06, -0.54), (0.08, -0.49), (0.2, -0.53), (0.33, -0.62))], [0.01, 0.014, 0.015, 0.015, 0.014, 0.01], DARK, sides=10)
    # Messy hair: a cap, and locks blown back by the wind.
    rng = np.random.default_rng(12)
    p.ball(HEAD + V(0, -0.045, 0.045), (0.292, 0.268, 0.268), HAIR, seg=36)
    for i in range(64):
        a, h = rng.random() * 2 * math.pi, rng.random()
        d = unit(V(math.cos(a) * (1 - h * 0.6), math.sin(a) * (1 - h * 0.6) - 0.25, 0.1 + h))
        if d[1] > 0.35 and d[2] < 0.72:
            continue
        root = HEAD + V(0, -0.04, 0.04) + d * V(0.27, 0.25, 0.25)
        flow = unit(d * 0.55 + V(0, -0.85, 0.15) + rng.normal(0, 0.22, 3)); l = 0.12 + 0.09 * rng.random()
        p.tube([root, root + (d * 0.35 + flow * 0.6) * l, root + flow * l * 1.25 + UP * 0.03], [0.05, 0.036, 0.005], HAIR * (0.75 + 0.8 * rng.random()), sides=8, steps=3)
    for x, y in ((-0.35, 0.04), (0.05, 0.07), (0.4, 0.03)):  # fringe
        a = face_point(x, 0.8, 0.02)
        p.tube([a - V(0, 0.08, -0.03), a + V(0.02, 0.03, 0.03), a + V(0.06, y, -0.035)], [0.06, 0.045, 0.006], HAIR * 1.3, sides=10)
    p.save("pip-head", joint=NECK)


def scarf():
    v, f, uv, c = [], [], [], []
    for s, long in ((-1, 0.72), (1, 0.58)):
        b, n = len(v), 16
        for i in range(n + 1):
            t = i / n
            mid = V(s * (0.035 + 0.07 * t), 0.06 - long * t, 0.16 + 0.17 * math.sin(t * 2.2))
            for k in (-1, 0, 1):
                v.append(mid + V(k * 0.062, 0, 0.012 * (1 - abs(k)))); uv.append(((k + 1) / 2, t)); c.append(CREAM if 0.78 < t < 0.9 else RED * (0.85 + 0.15 * (k == 0)))
            if i:
                a = b + (i - 1) * 3
                f += [(a, a + 1, a + 4, a + 3), (a + 1, a + 2, a + 5, a + 4)]
    mesh_object("pip-scarf", v, f, uvs=uv, colors=c)


def arms():
    upper, fore = Part(), Part()
    upper.tube([(-0.05, 0, -0.01), (0.12, 0, 0), (0.29, 0, 0)], [0.09, 0.078, 0.068], lambda t: CREAM if 0.55 < t < 0.75 else ORANGE, sides=22, steps=8)
    fore.tube([(0, 0, 0), (0.12, 0.008, 0), (0.21, 0.016, 0)], [0.068, 0.064, 0.066], lambda t: CREAM if 0.25 < t < 0.5 else ORANGE, sides=22, steps=8)
    fore.tube([(0.205, 0.016, 0), (0.232, 0.018, 0)], [0.072, 0.072], ORANGE * 0.72, sides=22)
    fore.tube([(0.22, 0.017, 0), (0.29, 0.02, 0)], [0.038, 0.04], SKIN)
    # Big open hands, fingers spread to catch as much air as possible.
    fore.ball(V(0.345, 0.02, 0), (0.085, 0.085, 0.036), SKIN)
    for a, l in ((38, 0.11), (14, 0.135), (-10, 0.13), (-35, 0.105)):
        d = V(math.cos(math.radians(a)), math.sin(math.radians(a)), 0); r = V(0.355, 0.02, 0) + d * 0.055
        fore.tube([r, r + d * l * 0.55 + UP * 0.012, r + d * l], [0.029, 0.027, 0.023], SKIN, sides=12)
    fore.tube([(0.3, 0.07, 0), (0.315, 0.13, -0.008), (0.345, 0.165, -0.01)], [0.03, 0.028, 0.023], SKIN, sides=12)
    for p, name in ((upper, "upper"), (fore, "fore")):
        p.save(f"pip-{name}-r"); p.save(f"pip-{name}-l", True)


def legs():
    for side, sock, name in ((1, YELLOW, "r"), (-1, PURPLE, "l")):
        p = Part()
        p.tube([(0, 0.05, 0.01), (0, -0.12, -0.03), (0, -0.25, -0.015)], [0.108, 0.092, 0.084], BROWN, sides=20, steps=6)
        p.tube([(0, -0.235, -0.017), (0, -0.28, -0.012)], [0.095, 0.095], CUFF, sides=20)  # rolled up
        p.tube([(0, -0.25, -0.015), (0, -0.36, 0.0)], [0.05, 0.046], SKIN)
        band = lambda t: sock if t < 0.12 or 0.24 < t < 0.4 or t > 0.52 else CREAM
        p.tube([(0, -0.34, 0), (0, -0.44, 0.005), (0, -0.485, -0.03), (0, -0.505, -0.13)], [0.056, 0.058, 0.066, 0.05], band, sides=18, steps=8)
        p.save(f"pip-leg-{name}")


def eyes():
    look = [(s, face_point(s * 0.36, 0.2, -0.13)) for s in (-1, 1)]
    for name, r, push in (("eyes", 0.094, 0), ("pupils", 0.036, 0.066)):
        p = Part()
        for s, e in look:  # looking a little inwards, at what is coming
            p.ball(e + unit(V(s * 0.12, 0.95, -0.02)) * push, V(1, 1, 1.12) * r, V(1, 1, 1), seg=32)
        p.save(f"pip-{name}", joint=NECK)


reset()
body(); head(); scarf(); arms(); legs(); eyes()
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "pip.glb"), export_format="GLB", export_yup=True,
                          export_materials="NONE", export_vertex_color="ACTIVE", export_animations=False)
print("STATS", {o.name: len(o.data.polygons) for o in bpy.context.scene.objects})
