"""Pipe parts and the bird -> props.glb. Blender is z-up with +y forward; the game is y-up with -z forward.

Vertex colour carries data for the game's shaders:
  pipe-*     r = light (dark inside the mouth)
  bird-body  r = fur length, g = paleness (belly and cheeks)
  bird-wing* r = random tone per feather, g = 1 on the top layer
"""
import math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from common import *
import bmesh

UP = np.array([0, 0, 1.0])
unit = lambda v: v / max(np.linalg.norm(v), 1e-9)


# ---------- pipes ----------
def lathe(name, profile, sides=48):
    """Spins (radius, height, light) points around z. A None starts a new smooth section, giving a crisp edge."""
    verts, faces, normals, uvs, colors = [], [], [], [], []
    sections, current = [], []
    for p in profile + [None]:
        if p is None:
            sections.append(current)
            current = []
        else:
            current.append(p)
    for sec in sections:
        pts = np.array(sec, float)
        d = np.gradient(pts[:, :2], axis=0)
        for i, (r, z, light) in enumerate(pts):
            nr, nz = d[i][1], -d[i][0]
            l = math.hypot(nr, nz)
            for k in range(sides + 1):
                a = k / sides * 2 * math.pi
                verts.append((math.cos(a) * r, math.sin(a) * r, z))
                normals.append((math.cos(a) * nr / l, math.sin(a) * nr / l, nz / l))
                uvs.append((k / sides, z / 6.6))
                colors.append((light, 0, 0))
            if i:
                b = len(verts) - 2 * (sides + 1)
                faces += [(b + k, b + k + 1, b + k + sides + 2, b + k + sides + 1) for k in range(sides)]
    return mesh_object(name, verts, faces, normals=normals, uvs=uvs, colors=colors)


def arc(cx, cz, r, a0, a1, steps, light=1.0):
    return [(cx + math.cos(a) * r, cz + math.sin(a) * r, light) for a in np.linspace(a0, a1, steps)]


def pipes():
    # Mouth at z = 0, collar below it. Outer sizes match lipRadius, lipHeight and pipeRadius in config.ts.
    b = 0.09
    lathe("pipe-lip", [(1.04, -0.86, 0.45), (1.2, -0.8, 0.7)]
          + arc(1.3 - b, -0.8 + b, b, -math.pi / 2, 0, 5) + arc(1.3 - b, -b, b, 0, math.pi / 2, 6)
          + arc(0.98 + 0.05, -0.05, 0.05, math.pi / 2, math.pi, 4, 0.9)
          + [(0.98, -0.3, 0.5), (0.98, -0.9, 0.16), (0.98, -2.2, 0.02), None, (0.98, -2.2, 0.02), (0.01, -2.21, 0.02)])
    lathe("pipe-shaft", [(1.05, 0, 1), (1.05, 0.5, 1), (1.05, 1, 1)])

    # Side branch: out from the shaft, round a bend, then down into the trees.
    radius, bend = 0.62, 1.9
    path = [np.array([x, 0, 0.0]) for x in (0.7, 1.4, 4.6, 8.0)]
    path += [np.array([8.0 + math.sin(a) * bend, 0, -bend + math.cos(a) * bend]) for a in np.linspace(0, math.pi / 2, 11)[1:]]
    path += [np.array([8.0 + bend, 0, -bend - d]) for d in (2, 6, 12, 26)]
    rings = [(p, radius) for p in path]
    verts, faces, normals, uvs, colors = [], [], [], [], []
    def tube(rings, sides=28):
        along = 0
        for i, (p, r) in enumerate(rings):
            q0, q1 = rings[max(i - 1, 0)][0], rings[min(i + 1, len(rings) - 1)][0]
            d = unit(q1 - q0)
            y = np.array([0, 1.0, 0]); x = np.cross(y, d)
            if i:
                along += np.linalg.norm(p - rings[i - 1][0])
            for k in range(sides + 1):
                a = k / sides * 2 * math.pi
                o = x * math.cos(a) + y * math.sin(a)
                verts.append(p + o * r); normals.append(o); uvs.append((k / sides, along / 4)); colors.append((1, 0, 0))
            if i:
                b0 = len(verts) - 2 * (sides + 1)
                faces.extend((b0 + k, b0 + k + 1, b0 + k + sides + 2, b0 + k + sides + 1) for k in range(sides))
    tube(rings)
    def collar(c, d, r, w):
        d = unit(np.array(d, float))
        c = np.array(c, float)
        base = len(verts)
        tube([(c - d * w, r * 0.86), (c - d * w * 0.98, r * 0.97), (c - d * w * 0.8, r), (c + d * w * 0.8, r), (c + d * w * 0.98, r * 0.97), (c + d * w, r * 0.86)])
    collar((1.3, 0, 0), (1, 0, 0), 0.8, 0.2)
    collar((7.9, 0, 0), (1, 0, 0), 0.76, 0.16)
    collar((8.0 + bend, 0, -bend - 0.3), (0, 0, -1), 0.76, 0.16)
    mesh_object("pipe-elbow", verts, faces, normals=normals, uvs=uvs, colors=colors)

    # Boulders piled around the foot of a pipe.
    rng = np.random.default_rng(17)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1)
    ball = np.array([v.co[:] for v in bm.verts]); tris = np.array([[v.index for v in f.verts] for f in bm.faces]); bm.free()
    vs, fs, n = [], [], 0
    for i in range(11):
        p = ball.copy()
        for _ in range(9):
            q = unit(rng.normal(0, 1, 3))
            p -= np.outer(np.clip(p @ q - (0.6 + rng.random() * 0.25), 0, None) * 0.92, q)
        size = 0.34 + rng.random() * 0.38
        a = i / 11 * 6.283 + rng.random() * 0.3
        r = 1.12 + rng.random() * 0.35
        vs.append(p * size * [1.15, 1, 0.8] + [math.cos(a) * r, math.sin(a) * r, -0.12 + rng.random() * 0.16]); fs.append(tris + n); n += len(ball)
    mesh_object("pipe-rocks", np.vstack(vs), np.vstack(fs))


# ---------- bird ----------
HEAD = np.array([0, 0.27, 0.25])
EYES = [HEAD + unit(np.array([s * 0.66, 0.74, 0.26])) * 0.275 for s in (-1, 1)]
BEAK = HEAD + np.array([0, 0.3, -0.045])


def ellipsoid(center, scale, seg=32):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, radius=1, location=tuple(center))
    ob = bpy.context.object
    ob.scale = scale
    return ob


def body():
    parts = [ellipsoid((0, 0, 0), (0.44, 0.52, 0.40)), ellipsoid(HEAD, (0.315, 0.305, 0.30)),
             ellipsoid((0, -0.42, 0.06), (0.2, 0.26, 0.15))]
    bpy.ops.object.select_all(action="DESELECT")
    for ob in parts:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    ob = bpy.context.object
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    m = ob.modifiers.new("Merge", "REMESH"); m.mode, m.voxel_size = "VOXEL", 0.037
    m = ob.modifiers.new("Soften", "SMOOTH"); m.factor, m.iterations = 0.5, 14
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    verts = np.array([v.co[:] for v in me.vertices]); faces = [tuple(p.vertices) for p in me.polygons]
    bpy.data.objects.remove(ob)
    near = np.min([np.linalg.norm(verts - e, axis=1) - 0.085 for e in EYES] + [np.linalg.norm(verts - BEAK, axis=1) - 0.08], axis=0)
    face = np.clip(near / 0.16, 0, 1)
    belly = np.clip((-verts[:, 2] - 0.02) / 0.3, 0, 1)
    cheek = np.clip(1 - np.linalg.norm(np.abs(verts) - [0.2, 0.44, 0.14], axis=1) / 0.17, 0, 1)
    length = (0.12 + 0.88 * face) * (0.85 + 0.45 * belly) * (1 + 0.3 * np.clip(-verts[:, 1] - 0.2, 0, 1))
    length = np.clip(length / 1.4, 0, 1)
    ob = mesh_object("bird-body", verts, faces, colors=np.column_stack([length, np.maximum(belly * 0.8, cheek * 0.55), face]))
    print("BODY", len(verts))


def feathers(name, items, mirror=1):
    """items: (root, direction, surface normal, length, width, droop, tone, layer)."""
    verts, faces, uvs, colors = [], [], [], []
    for root, d, n, length, width, droop, tone, layer in items:
        d = unit(np.array(d, float)); n = unit(np.array(n, float) - d * np.dot(n, d)); side = np.cross(d, n)
        b, steps = len(verts), 5
        for i in range(steps + 1):
            t = i / steps
            c = np.array(root) + d * length * t - n * droop * length * t * t
            for k, u in ((-1, 0), (0, 0.5), (1, 1)):
                p = c + side * k * width / 2 + n * (0.10 * width * (1 - abs(k)))
                verts.append((p[0] * mirror, p[1], p[2])); uvs.append((u, t)); colors.append((tone, layer, t))
        for i in range(steps):
            for k in (0, 1):
                a = b + i * 3 + k
                f = (a, a + 1, a + 4, a + 3)
                faces.append(f if mirror > 0 else f[::-1])
    mesh_object(name, verts, faces, uvs=uvs, colors=colors)


def wings():
    rng = np.random.default_rng(3)
    items = []
    # Flight feathers fan from pointing outwards at the tip to straight back at the body.
    for i in range(15):
        t = i / 14
        root = (0.03 + 0.42 * t ** 0.9, 0.12 - 0.04 * t, 0.012 + 0.0025 * i)
        a = math.radians(-96 + 88 * t ** 1.6)
        items.append((root, (math.cos(a), math.sin(a), 0), UP, 0.44 + 0.13 * math.sin(t * 2.4), 0.15, 0.16, rng.random(), 0))
    for row, (count, length, y, z) in enumerate(((14, 0.33, 0.15, 0.05), (13, 0.24, 0.18, 0.075), (12, 0.17, 0.205, 0.098), (10, 0.12, 0.225, 0.112))):
        for i in range(count):
            t = i / (count - 1)
            a = math.radians(-94 + 74 * t ** 1.5 + rng.normal(0, 3))
            items.append(((0.0 + 0.45 * t, y - 0.06 * t, z), (math.cos(a), math.sin(a), 0.03), UP, length * (1 - 0.1 * t), 0.13, 0.14, rng.random(), 0.3 + row * 0.23))
    feathers("bird-wing-r", items)
    feathers("bird-wing-l", items, -1)
    # Leading edge: a slim padded arm that the feathers grow from.
    tail = []
    for row, (count, length, z) in enumerate(((7, 0.52, 0.1), (6, 0.38, 0.135), (5, 0.27, 0.16))):
        for i in range(count):
            t = i / (count - 1) * 2 - 1
            a = math.radians(-90 + t * (30 - row * 3))
            tail.append(((t * 0.1, -0.5 + row * 0.02, z - abs(t) * 0.035), (math.cos(a), math.sin(a), 0.3), (t * 0.3, 0, 1), length, 0.16, 0.1, rng.random(), row * 0.5))
    feathers("bird-tail", tail)


def beak_and_feet():
    verts, faces, colors = [], [], []
    def cone(rows, sides=20, light=1.0):
        b = len(verts)
        for y, w, top, bottom, drop in rows:
            for k in range(sides):
                a = k / sides * 6.28318
                z = math.sin(a) * (top if math.sin(a) > 0 else bottom)
                verts.append(BEAK + [math.cos(a) * w, y, z + drop]); colors.append((light, 0, 0))
        for i in range(len(rows) - 1):
            faces.extend((b + i * sides + k, b + i * sides + (k + 1) % sides, b + (i + 1) * sides + (k + 1) % sides, b + (i + 1) * sides + k) for k in range(sides))
        faces.append(tuple(b + (len(rows) - 1) * sides + k for k in range(sides)))
    cone([(-0.06, 0.105, 0.075, 0.012, 0.012), (0.02, 0.1, 0.07, 0.012, 0.012), (0.09, 0.075, 0.052, 0.012, 0.008), (0.15, 0.042, 0.03, 0.012, -0.004), (0.19, 0.012, 0.01, 0.008, -0.02)])
    cone([(-0.06, 0.09, 0.006, 0.055, 0.0), (0.02, 0.085, 0.006, 0.05, 0.0), (0.08, 0.06, 0.005, 0.034, 0.0), (0.13, 0.02, 0.004, 0.012, -0.004)], light=0.72)
    for s in (-1, 1):  # feet tucked back under the belly
        for spread in (-0.35, 0, 0.35):
            p, d = np.array([s * 0.15, -0.2, -0.40]), unit(np.array([spread, -1, -0.12]))
            x = np.cross(d, UP); b = len(verts)
            for t, r in ((0, 0.026), (0.07, 0.022), (0.13, 0.017), (0.165, 0.004)):
                for k in range(8):
                    a = k / 8 * 6.28318
                    verts.append(p + d * t + x * math.cos(a) * r + UP * math.sin(a) * r); colors.append((0.85, 0, 0))
            for i in range(3):
                faces.extend((b + i * 8 + k, b + i * 8 + (k + 1) % 8, b + i * 8 + 8 + (k + 1) % 8, b + i * 8 + 8 + k) for k in range(8))
    ob = mesh_object("bird-beak", verts, faces, colors=colors)
    bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(ob.data); bm.free()


def eyes():
    for name, r, push in (("bird-eyes", 0.092, 0), ("bird-pupils", 0.068, 0.031)):
        verts, faces, normals, n = [], [], [], 0
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=40, v_segments=28, radius=1)
        ball = np.array([v.co[:] for v in bm.verts]); polys = [[v.index for v in f.verts] for f in bm.faces]; bm.free()
        for e, s in zip(EYES, (-1, 1)):
            look = unit(np.array([s * 0.62, 0.8, 0.12]))
            verts.append(ball * r * [1, 1, 1.12] + e + look * push); normals.append(ball)
            faces += [[i + n for i in f] for f in polys]; n += len(ball)
        mesh_object(name, np.vstack(verts), faces, normals=np.vstack(normals))


reset()
pipes(); body(); wings(); beak_and_feet(); eyes()
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "props.glb"), export_format="GLB", export_yup=True,
                          export_materials="NONE", export_vertex_color="ACTIVE", export_animations=False)
print("PARTS", {o.name: len(o.data.polygons) for o in bpy.context.scene.objects})
