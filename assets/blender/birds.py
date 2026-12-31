"""The crow -> birds.glb. The chick is in props.glb. Blender is z-up with +y forward.

It is about the chick's size, because every bird uses the same hit circle. Vertex colour carries shader data:
  *-body  r = plumage length, g = paleness, b = sheen
  *-wing, *-tail  r = random tone per feather, g = 1 on the top layer, b = distance along the feather
  *-beak  r = light, g = 1 on the feet
"""
import math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from common import *
import bmesh

UP = np.array([0, 0, 1.0])
unit = lambda v: v / max(np.linalg.norm(v), 1e-9)
step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))

# head and blobs: (centre, size). look: where the eyes sit. bill: length, width, height, hook.
BIRDS = {
    "crow": dict(
        head=((0, 0.37, 0.23), (0.245, 0.28, 0.23)), blobs=[((0, 0, 0), (0.37, 0.52, 0.345)), ((0, 0.22, 0.12), (0.26, 0.28, 0.26)), ((0, -0.45, 0.05), (0.19, 0.3, 0.14))],
        look=(0.72, 0.62, 0.26), eye=0.078, bill=(0.34, 0.088, 0.082, 0.05),
        wing=dict(count=15, reach=0.5, length=0.5, tip=0.17, width=0.14, fingers=0.75), tail=(7, 0.62, 26, 0.15, 0.32), foot=0.95),
}


def on_head(b, look, sink):
    c, r = map(np.array, b["head"]); d = unit(np.array(look, float))
    return c + d * (1 / np.linalg.norm(d / r) - sink)


def ellipsoid(center, scale, rotation=(0, 0, 0), seg=32):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, radius=1, location=tuple(center), rotation=rotation)
    bpy.context.object.scale = scale
    return bpy.context.object


def body(name, b, eyes, bill):
    parts = [ellipsoid(*p) for p in [b["head"], *b["blobs"]]]
    bpy.ops.object.select_all(action="DESELECT")
    for ob in parts:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    ob = bpy.context.object
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    m = ob.modifiers.new("Merge", "REMESH"); m.mode, m.voxel_size = "VOXEL", 0.034
    m = ob.modifiers.new("Soften", "SMOOTH"); m.factor, m.iterations = 0.5, 11
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    v = np.array([p.co[:] for p in me.vertices]); faces = [tuple(p.vertices) for p in me.polygons]
    bpy.data.objects.remove(ob)
    near = np.min([np.linalg.norm(v - e, axis=1) - b["eye"] * 0.95 for e in eyes] + [np.linalg.norm(v - bill, axis=1) - 0.09], axis=0)
    face = np.clip(near / 0.14, 0, 1)
    belly = np.clip((-v[:, 2] - 0.02) / 0.3, 0, 1)
    hood = 0.75 * step(0.0, 0.3, v[:, 2])
    length = np.clip((0.1 + 0.9 * face) * (0.8 + 0.3 * belly), 0, 1)
    mesh_object(f"{name}-body", v, faces, colors=np.column_stack([length, belly * 0.8, hood]))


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


def wings(name, w, tail):
    rng, items = np.random.default_rng(3), []
    for i in range(w["count"]):
        t = i / (w["count"] - 1)
        root = (0.03 + w["reach"] * t ** 0.9, 0.12 - 0.04 * t, 0.012 + 0.0025 * i)
        a = math.radians(-96 + 92 * t ** 1.6)
        # Outer feathers get narrower, like fingers, so that sky shows between them.
        width = w["width"] * (1 - (1 - w["fingers"]) * step(0.5, 0.9, t))
        items.append((root, (math.cos(a), math.sin(a), 0.1 * t if w["fingers"] < 1 else 0), UP, w["length"] + w["tip"] * math.sin(t * 2.4), width, 0.14 - 0.2 * t * (1 - w["fingers"]), rng.random(), 0))
    k = w["reach"] / 0.42
    for row, (count, length, y, z) in enumerate(((14, 0.35, 0.15, 0.05), (13, 0.25, 0.18, 0.075), (12, 0.175, 0.205, 0.098), (10, 0.12, 0.225, 0.112))):
        for i in range(count):
            t = i / (count - 1)
            a = math.radians(-94 + 74 * t ** 1.5 + rng.normal(0, 3))
            items.append(((0.45 * k * t, y - 0.06 * t, z), (math.cos(a), math.sin(a), 0.03), UP, length * (1 - 0.1 * t), 0.13 * k ** 0.6, 0.14, rng.random(), 0.3 + row * 0.23))
    feathers(f"{name}-wing-r", items)
    feathers(f"{name}-wing-l", items, -1)
    count, length, fan, width, lift = tail
    items = []
    for row, (n, l, z) in enumerate(((count, length, 0.08), (count - 1, length * 0.7, 0.115), (count - 2, length * 0.48, 0.14))):
        for i in range(n):
            t = i / (n - 1) * 2 - 1
            a = math.radians(-90 + t * (fan - row * 3))
            items.append(((t * 0.1, -0.5 + row * 0.02, z - abs(t) * 0.035), (math.cos(a), math.sin(a), lift), (t * 0.3, 0, 1), l * (1 - 0.1 * abs(t)), width, 0.1, rng.random(), row * 0.5))
    feathers(f"{name}-tail", items)


def beak_and_feet(name, b, at):
    verts, faces, colors = [], [], []
    long, wide, high, hook = b["bill"]
    def cone(rows, light, sides=20):
        i0 = len(verts)
        for y, w, top, bottom, drop in rows:
            for k in range(sides):
                a = k / sides * 6.28318
                verts.append(at + [math.cos(a) * w, y, math.sin(a) * (top if math.sin(a) > 0 else bottom) + drop]); colors.append((light, 0, 0))
        for i in range(len(rows) - 1):
            faces.extend((i0 + i * sides + k, i0 + i * sides + (k + 1) % sides, i0 + (i + 1) * sides + (k + 1) % sides, i0 + (i + 1) * sides + k) for k in range(sides))
        faces.append(tuple(i0 + (len(rows) - 1) * sides + k for k in range(sides)))
    upper, lower = [], []
    for t in np.linspace(0, 1, 11):
        taper = (1 - t ** 1.9) ** 0.75
        # The upper half curves down past the lower one at the tip.
        upper.append((-0.07 + (long + 0.07) * t * (1 - 0.12 * hook * 5 * t ** 4), wide * taper + 0.003, high * taper ** 0.85 + 0.003, 0.014 + hook * 0.3 * t ** 2 * taper, 0.012 - hook * t ** 3.2))
        lower.append((-0.07 + (long * 0.76 + 0.07) * t, wide * 0.86 * taper + 0.002, 0.005, high * 0.62 * taper + 0.002, -0.002 - hook * 0.12 * t ** 2))
    cone(upper, 1.0); cone(lower, 0.72)

    k = b["foot"]
    for s in (-1, 1):  # feet tucked back under the belly
        for spread in (-0.4, 0, 0.4):
            p, d = np.array([s * 0.15, -0.2, -0.36]), unit(np.array([spread, -1, -0.16]))
            x = np.cross(d, UP); i0 = len(verts)
            for t, r in ((0, 0.026), (0.07, 0.022), (0.13, 0.017), (0.18, 0.003)):
                for j in range(8):
                    a = j / 8 * 6.28318
                    verts.append(p + (d * t + x * math.cos(a) * r + UP * math.sin(a) * r) * k); colors.append((0.85, 1, 0))
            for i in range(3):
                faces.extend((i0 + i * 8 + j, i0 + i * 8 + (j + 1) % 8, i0 + i * 8 + 8 + (j + 1) % 8, i0 + i * 8 + 8 + j) for j in range(8))
    ob = mesh_object(f"{name}-beak", verts, faces, colors=colors)
    bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(ob.data); bm.free()


def eyeballs(name, b, eyes):
    for part, r, push in (("eyes", b["eye"], 0), ("pupils", b["eye"] * 0.72, b["eye"] * 0.36)):
        verts, faces, normals, n = [], [], [], 0
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=28, v_segments=20, radius=1)
        ball = np.array([v.co[:] for v in bm.verts]); polys = [[v.index for v in f.verts] for f in bm.faces]; bm.free()
        for e, s in zip(eyes, (-1, 1)):
            look = unit(np.array([s * 0.66, 0.75, 0.1]))
            verts.append(ball * r * [1, 1, 1.08] + e + look * push); normals.append(ball)
            faces += [[i + n for i in f] for f in polys]; n += len(ball)
        mesh_object(f"{name}-{part}", np.vstack(verts), faces, normals=np.vstack(normals))


reset()
for name, b in BIRDS.items():
    eyes = [on_head(b, np.array(b["look"]) * [s, 1, 1], 0.03) for s in (-1, 1)]
    bill = on_head(b, (0, 1, -0.16), 0.0)
    body(name, b, eyes, bill); wings(name, b["wing"], b["tail"]); beak_and_feet(name, b, bill); eyeballs(name, b, eyes)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "birds.glb"), export_format="GLB", export_yup=True,
                          export_materials="NONE", export_vertex_color="ACTIVE", export_animations=False)
print("STATS", {o.name: len(o.data.polygons) for o in bpy.context.scene.objects})
