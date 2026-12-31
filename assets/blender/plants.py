"""Trees with two detail levels and distant billboards, grass and flowers -> plants.glb.

Vertex colour carries data for the game's shaders, not colour:
  trees   r = light reaching this depth of the crown, g = how much wind moves it, b = random tint
  grass   r = height along the blade, b = random tint
  flower  r = height, g = 1 on petals
"""
import math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from common import *

UP = np.array([0, 0, 1.0])
GOLDEN = 2.39996


def unit(v):
    return v / max(np.linalg.norm(v), 1e-9)


class Tree:
    def __init__(self, seed, height, spread, crown_start):
        self.rng = np.random.default_rng(seed)
        self.tubes, self.anchors = [], []
        self.height, self.spread, self.crown_start = height, spread, crown_start
        self.grow(np.zeros(3) - UP * 0.4, UP, height * 0.86, height * 0.036, 0)
        tips = np.array([a[0] for a in self.anchors])
        self.center = np.array([*tips[:, :2].mean(0), tips[:, 2].mean() - height * 0.06])
        self.radius = np.percentile(np.linalg.norm(tips - self.center, axis=1), 92) + 0.5

    def grow(self, start, direction, length, radius, depth):
        rng, steps = self.rng, (9, 5, 3)[depth]
        points, radii = [start], [radius * (1.5 if depth == 0 else 1)]
        d, p = unit(direction), start
        for i in range(steps):
            t = (i + 1) / steps
            d = unit(d + rng.normal(0, (0.07, 0.15, 0.2)[depth], 3) + UP * (0.05, 0.07, 0.03)[depth])
            p = p + d * length / steps
            points.append(p)
            radii.append(radius * (1 - t * (0.75 if depth == 0 else 0.8)))
        points = np.array(points)
        self.tubes.append((points, np.array(radii), depth))
        at = lambda t: np.array([np.interp(t * steps, range(steps + 1), points[:, k]) for k in range(3)])

        if depth == 2:
            for t in (0.15, 0.45, 0.72, 1.0):
                self.anchors.append((at(t), d))
            return
        count = (15, 6)[depth]
        first = self.crown_start if depth == 0 else 0.3
        phase = rng.random() * 6.28
        for i in range(count):
            f = (i + rng.random() * 0.6) / count
            t = first + (1 - first) * f
            a = phase + i * GOLDEN
            axis = unit(np.cross(d, UP if depth else np.array([1.0, 0, 0])))
            out = axis * math.cos(a) + np.cross(d, axis) * math.sin(a)
            if depth == 0:
                size = self.spread * (0.55 + 0.6 * math.sin(math.pi * min(f * 0.8 + 0.18, 1))) * (0.85 + 0.3 * rng.random())
                self.grow(at(t), out + UP * (0.25 + 0.8 * f), size, radius * (0.42 - 0.2 * f), 1)
            else:
                self.grow(at(t), d * 0.7 + out * 0.8 + UP * 0.12, length * 0.42 * (1.15 - 0.5 * f), radius * 0.45, 2)
        self.anchors.append((points[-1], d))

    def light(self, p):
        r = np.linalg.norm((p - self.center) * [1, 1, 1.1], axis=-1) / self.radius
        top = (p[..., 2] - self.center[2]) / self.radius
        return np.clip(0.18 + 0.72 * np.clip(r, 0, 1.1) ** 1.8 + 0.14 * top, 0.12, 1)

    def wood(self, name, sides, deepest):
        verts, faces, normals, uvs, colors = [], [], [], [], []
        for points, radii, depth in self.tubes:
            if depth > deepest:
                continue
            n = max(sides - depth * 2, 3)
            along = 0.0
            for i, (p, r) in enumerate(zip(points, radii)):
                d = unit(points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)])
                x = unit(np.cross(d, [0.3, 1, 0.1]))
                y = np.cross(d, x)
                if i:
                    along += np.linalg.norm(p - points[i - 1])
                for k in range(n + 1):
                    a = k / n * 2 * math.pi
                    o = x * math.cos(a) + y * math.sin(a)
                    flare = 1 + 0.35 * max(0, 1 - i) * math.sin(a * 5) ** 2 if depth == 0 else 1
                    verts.append(p + o * r * flare)
                    normals.append(o)
                    uvs.append((k / n * (2 if depth == 0 else 1), along * 0.35))
                    colors.append((self.light(p) * (0.75 if p[2] > self.height * 0.35 else 1.0), depth * 0.3, 0.5))
                if i:
                    b = len(verts) - 2 * (n + 1)
                    faces += [(b + k, b + k + 1, b + k + n + 2, b + k + n + 1) for k in range(n)]
        return mesh_object(name, verts, faces, normals=normals, uvs=uvs, colors=colors)

    def leaves(self, name, keep, size):
        rng = np.random.default_rng(99)
        picks = rng.permutation(len(self.anchors))[: int(len(self.anchors) * keep)]
        verts, faces, normals, uvs, colors = [], [], [], [], []
        for i in picks:
            p, d = self.anchors[i]
            out = unit(p - self.center)
            grow = unit(d * 0.5 + out * 0.6 + rng.normal(0, 0.45, 3))
            side = unit(np.cross(grow, rng.normal(0, 1, 3) + out * 0.5))
            s = size * (0.8 + 0.45 * rng.random())
            tint = rng.random()
            base = p - grow * s * 0.35
            b = len(verts)
            for u, v in ((0, 0), (1, 0), (1, 1), (0, 1)):
                q = base + side * (u - 0.5) * s + grow * v * s
                verts.append(q)
                # Rounded normals make the crown shade like one soft volume, not loose cards.
                normals.append(unit(unit(q - self.center) + UP * 0.25 + rng.normal(0, 0.16, 3)))
                uvs.append((u, v))
                colors.append((self.light(q), 0.55 + 0.45 * v, tint))
            faces.append((b, b + 1, b + 2, b + 3))
        return mesh_object(name, verts, faces, normals=normals, uvs=uvs, colors=colors)


def card(verts, faces, normals, uvs, colors, tree, base, side, grow, width, height, tint, jitter):
    """One leaf picture standing on `base`, with soft rounded normals and wind that builds towards its tip."""
    b = len(verts)
    for u, v in ((0, 0), (1, 0), (1, 1), (0, 1)):
        q = base + side * (u - 0.5) * width + grow * v * height
        verts.append(q)
        normals.append(unit(unit(q - tree.center) + UP * 0.25 + jitter))
        uvs.append((u, v))
        colors.append((tree.light(q), 0.25 + 0.75 * v, tint))
    faces.append((b, b + 1, b + 2, b + 3))


class Pine(Tree):
    """Straight trunk with drooping rings of flat branches."""
    def __init__(self, seed, height):
        rng = self.rng = np.random.default_rng(seed)
        self.height, self.tubes, self.cards = height, [], []
        levels = np.linspace(-0.4, height, 8)
        lean = rng.normal(0, 0.05, 2)
        trunk = np.column_stack([lean[0] * np.sin(levels / 4), lean[1] * np.sin(levels / 3), levels])
        self.tubes.append((trunk, np.interp(levels, [-0.4, 0.5, height], [0.4, 0.27, 0.02]), 0))
        for k in range(25):
            t = k / 24
            z = height * (0.13 + 0.84 * t ** 0.92)
            reach = (3.0 * (1 - t) ** 0.85 + 0.35) * (1.0 if k % 2 == 0 else 0.8)
            count = 7 if t < 0.6 else 5
            for j in range(count):
                a = (j + rng.random() * 0.5) / count * 6.283 + k * 1.1
                d = unit(np.array([math.cos(a), math.sin(a), 0.5 * t - 0.2 + rng.normal(0, 0.09)]))
                r = reach * (0.82 + 0.3 * rng.random())
                root = np.array([0, 0, z + rng.normal(0, 0.16)])
                mid, tip = root + d * r * 0.55, root + d * r - UP * r * (0.1 + 0.16 * rng.random())
                if r > 0.9:
                    self.tubes.append((np.array([root, mid, tip]), np.array([0.05, 0.03, 0.008]) * (1.3 - t), 1))
                self.cards.append((root + d * r * 0.12, unit(tip - root), r, a, rng.random()))
        self.cards.append((np.array([0, 0, height * 0.93]), UP, 1.0, 0, 0.5))
        self.cards.append((np.array([0, 0, height * 0.93]), UP, 1.0, 1.57, 0.5))
        self.center, self.radius = np.array([0, 0, height * 0.42]), height * 0.5

    def light(self, p):
        r = np.linalg.norm(p[..., :2], axis=-1) / (3.4 * np.clip(1 - p[..., 2] / (self.height * 1.08), 0.08, 1))
        return np.clip(0.22 + 0.78 * np.clip(r, 0, 1) ** 1.3, 0, 1)

    def leaves(self, name, keep, size):
        rng = np.random.default_rng(6)
        out = [[], [], [], [], []]
        for i, (base, grow, r, a, tint) in enumerate(self.cards):
            if keep < 1 and i % 2 and r > 0.6:
                continue
            flat = np.array([-math.sin(a), math.cos(a), 0])
            for roll in ((0.5, -0.6) if keep == 1 else (0.25,)):
                side = unit(flat * math.cos(roll) + np.cross(grow, flat) * math.sin(roll))
                card(*out, self, base, side, grow, min(r * 1.15, 2.3) * size, r * 1.02, tint, UP * 0.5 + rng.normal(0, 0.1, 3))
        v, f, n, uv, c = out
        return mesh_object(name, v, f, normals=n, uvs=uv, colors=c)


def grass_clump():
    rng = np.random.default_rng(4)
    verts, faces, normals, colors = [], [], [], []
    for i in range(8):
        a, r = i * GOLDEN, 0.16 * math.sqrt(rng.random())
        root = np.array([math.cos(a * 1.7) * r, math.sin(a * 1.7) * r, -0.03])
        face = np.array([math.cos(a), math.sin(a), 0])
        side = np.array([-face[1], face[0], 0])
        h, lean, w, tint = 0.3 + rng.random() * 0.28, 0.06 + rng.random() * 0.2, 0.019 + rng.random() * 0.011, rng.random()
        b = len(verts)
        for t in (0, 0.45, 0.8):
            c = root + UP * h * t + face * lean * t * t
            for k in (-1, 1):
                verts.append(c + side * k * w * (1 - t * 0.55))
                normals.append(unit(UP * 0.9 + face * 0.25 + side * k * 0.3))
                colors.append((t, 0, tint))
        verts.append(root + UP * h * 0.98 + face * lean * 1.05)
        normals.append(unit(UP * 0.9 + face * 0.3))
        colors.append((1, 0, tint))
        faces += [(b, b + 1, b + 3, b + 2), (b + 2, b + 3, b + 5, b + 4), (b + 4, b + 5, b + 6)]
    mesh_object("grass", verts, faces, normals=normals, colors=colors)


def flower():
    verts, faces, normals, colors = [], [], [], []
    for k in range(3):
        a = k * 2.094
        verts.append((math.cos(a) * 0.008, math.sin(a) * 0.008, 0)); normals.append((0, 0, 1)); colors.append((0.1, 0, 0))
        verts.append((math.cos(a) * 0.006 + 0.03, math.sin(a) * 0.006, 0.5)); normals.append((0, 0, 1)); colors.append((0.8, 0, 0))
    faces += [(k * 2, (k * 2 + 2) % 6, (k * 2 + 3) % 6, k * 2 + 1) for k in range(3)]
    top = np.array([0.03, 0, 0.5])
    for k in range(6):
        a = k * math.pi / 3
        d, s = np.array([math.cos(a), math.sin(a), 0]), np.array([-math.sin(a), math.cos(a), 0])
        b = len(verts)
        for p, light in ((top, 0.55), (top + d * 0.07 + s * 0.045 + UP * 0.035, 0.9),
                         (top + d * 0.135 + UP * 0.04, 1), (top + d * 0.07 - s * 0.045 + UP * 0.035, 0.9)):
            verts.append(p); normals.append(unit(UP + d * 0.3)); colors.append((light, 1, 0))
        faces.append((b, b + 1, b + 2, b + 3))
    mesh_object("flower", verts, faces, normals=normals, colors=colors)


def rock():
    """A sphere chopped by random planes: flat broken faces with slightly worn edges."""
    import bmesh
    rng = np.random.default_rng(12)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1)
    p = np.array([v.co[:] for v in bm.verts])
    faces = [[v.index for v in f.verts] for f in bm.faces]
    bm.free()
    for _ in range(16):
        n = unit(rng.normal(0, 1, 3))
        over = p @ n - (0.6 + rng.random() * 0.28)
        p -= np.outer(np.clip(over, 0, None) * 0.94, n)
    mesh_object("rock", p, faces)


def image_material(name, file, cutout):
    def build(nodes, links):
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(os.path.join(OUT, file))
        bsdf = nodes.new("ShaderNodeBsdfDiffuse")
        links.new(tex.outputs["Color"], bsdf.inputs["Color"])
        if not cutout:
            return bsdf.outputs[0]
        # Part self-lit: dense crowns would otherwise trap all the light and bake to black.
        emit, both = nodes.new("ShaderNodeEmission"), nodes.new("ShaderNodeMixShader")
        links.new(tex.outputs["Color"], emit.inputs["Color"])
        emit.inputs["Strength"].default_value = 0.8
        both.inputs[0].default_value = 0.55
        links.new(bsdf.outputs[0], both.inputs[1])
        links.new(emit.outputs[0], both.inputs[2])
        clear, mix = nodes.new("ShaderNodeBsdfTransparent"), nodes.new("ShaderNodeMixShader")
        links.new(tex.outputs["Alpha"], mix.inputs[0])
        links.new(clear.outputs[0], mix.inputs[1])
        links.new(both.outputs[0], mix.inputs[2])
        return mix.outputs[0]
    return node_material(name, build)


SIZE = 14.0  # metres covered by a billboard; matches BILLBOARD in src/render/assets.ts
scene = reset(40)
background(scene, 1.25)
scene.render.film_transparent = True
scene.cycles.transparent_max_bounces = 256
# Order matters: MODELS in src/render/assets.ts names them.
trees = [Tree(2, 11.5, 3.5, 0.3), Tree(9, 9.5, 4.0, 0.26), Pine(5, 13.0)]
pictures = ["leaf", "leaf", "needle"]
light_size = [2.05, 2.05, 1.5]
stats = []
for i, tree in enumerate(trees):
    stats.append([tree.wood(f"tree{i}-wood0", 9, 2), tree.leaves(f"tree{i}-leaf0", 1.0, 1.25 if i < 2 else 1.0),
                  tree.wood(f"tree{i}-wood1", 5, 1), tree.leaves(f"tree{i}-leaf1", 0.34 if i < 2 else 0.5, light_size[i])])
grass_clump()
flower()
rock()

bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "plants.glb"), export_format="GLB", export_yup=True,
                          export_materials="NONE", export_vertex_color="ACTIVE", export_animations=False)
print("STATS", [[len(o.data.polygons) for o in s] for s in stats], [(round(t.radius, 1), t.center.round(1).tolist()) for t in trees])

wood = image_material("Wood", "bark.webp", False)
sheet = []
ortho_camera(scene, SIZE, (0, -40, SIZE / 2 - 0.4), (math.pi / 2, 0, 0))
for i, parts in enumerate(stats):
    for ob in scene.objects:
        if ob.type == "MESH":
            ob.hide_render = ob not in parts[:2]
    leaf = image_material("Leaf", pictures[i] + ".webp", True)
    for ob, mat in ((parts[0], wood), (parts[1], leaf)):
        ob.data.materials.append(mat)
    raw = os.path.join(TMP, f"tree{i}.png")
    render(scene, raw, 768, 768)
    sheet.append(read(raw))
write(fill_transparent(np.hstack(sheet)), "tree-far.webp")
