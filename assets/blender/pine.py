"""A full pine with two detail levels -> pine.glb, needle.webp, and the last third of tree-far.webp.
Vertex colour carries shader data: r = light reaching this spot, g = how much wind moves it, b = random tint."""
import math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from common import *

UP = np.array([0, 0, 1.0])
HEIGHT, REACH, BARE = 13.0, 3.5, 0.9
unit = lambda v: v / max(np.linalg.norm(v), 1e-9)


def bough_picture():
    """A broad, dense bough seen from above, stem at the bottom."""
    scene = reset(40)
    scene.render.film_transparent = True
    background(scene, 1.2)
    rng = np.random.default_rng(31)
    verts, faces, cols = [], [], []
    def strip(a, b, width, color, z):
        d = unit(b - a); s = np.array([-d[1], d[0]]) * width; i = len(verts)
        for p, k in ((a, 1), (b, 0.25)):
            for side in (-1, 1):
                verts.append((*(p + s * side * k), z + 0.006 * side)); cols.append(color)
        faces.append((i, i + 1, i + 3, i + 2))
    def twig(root, angle, length, z):
        d = np.array([math.cos(angle), math.sin(angle)])
        strip(root, root + d * length, 0.006, np.array([0.13, 0.08, 0.04]), z)
        for t in np.linspace(0.02, 1, max(int(length * 150), 8)):
            for side in (-1, 1):
                a = angle + side * (0.8 - 0.45 * t + rng.normal(0, 0.14))
                e = np.array([math.cos(a), math.sin(a)]) * (0.092 - 0.025 * t) * (0.8 + 0.4 * rng.random())
                # Fresh, lighter needles towards the tips.
                tone = (0.62 + 0.6 * rng.random()) * (0.8 + 0.5 * t)
                p = root + d * length * t
                strip(p, p + e, 0.0052, np.array([0.105, 0.26, 0.085]) * tone, z + 0.02 + rng.random() * 0.08)
    for i, t in enumerate(np.linspace(0.05, 0.86, 19)):
        side = 1 if i % 2 else -1
        twig(np.array([0.5, 0.02 + 0.86 * t]), math.pi / 2 - side * (1.02 - 0.35 * t), 0.5 * math.sin(math.pi * min(0.26 + t * 0.72, 0.94)) ** 0.8, i * 0.012)
    twig(np.array([0.5, 0.01]), math.pi / 2, 0.9, 0.3)
    def build(N, L):
        attr = N.new("ShaderNodeAttribute"); attr.attribute_name = "Col"
        bsdf = N.new("ShaderNodeBsdfDiffuse"); L.new(attr.outputs["Color"], bsdf.inputs["Color"])
        return bsdf.outputs[0]
    mesh_object("Spray", verts, faces, node_material("Needles", build), colors=cols)
    ortho_camera(scene, 1.0, (0.5, 0.5, 3))
    raw = os.path.join(TMP, "needle.png")
    render(scene, raw, 1024, 1024)
    write(fill_transparent(read(raw)), "needle.webp")


def reach_at(z):
    """Half the width of the crown at a height."""
    t = np.clip((z - BARE) / (HEIGHT - BARE), 0, 1)
    return REACH * (1 - t) ** 0.88 * min(1, 0.72 + t * 3) + 0.12


def bough(out, rng, z, a, length, width, cuts, droop, tint):
    """A strip of the bough picture that arches out and down, folded along its stem like a roof."""
    v, f, n, uv, c = out
    d = np.array([math.cos(a), math.sin(a), 0]); side = np.array([-d[1], d[0], 0]); b = len(v)
    for j in range(cuts + 1):
        t = j / cuts
        # Out, down, and a little up again at the very tip.
        mid = UP * (z + length * (0.12 * t - droop * t ** 1.5 + 0.16 * t ** 4)) + d * length * t
        for k, e in enumerate((-1, 0, 1)):
            p = mid + side * e * width / 2 - UP * abs(e) * width * 0.42
            v.append(p)
            n.append(unit(d * (0.6 + 0.4 * t) + side * e * 0.4 + UP * 0.65))
            # The stem is at the top of the picture's v here, because the game loads pictures upside down for glTF.
            uv.append((k / 2, 1 - t))
            c.append((np.clip(0.3 + 0.7 * t ** 0.8 + 0.08 * (e == 0), 0, 1), 0.2 + 0.8 * t, tint))
    for j in range(cuts):
        for k in range(2):
            q = b + j * 3 + k
            f.append((q, q + 1, q + 4, q + 3))


def leaves(level):
    rng = np.random.default_rng(17)
    out = [[], [], [], [], []]
    rows, cuts = (20, 11)[level], (2, 1)[level]
    for i in range(rows):
        t = i / (rows - 1)
        z = BARE + 0.35 + (HEIGHT - BARE - 1.0) * t ** 0.8
        reach = reach_at(z)
        # As many boughs as it takes for neighbours to overlap.
        count = max(4, round((9 if level == 0 else 7) * (1 - 0.5 * t)))
        width = 2 * math.pi * reach * 0.62 / count * (1.5 if level == 0 else 1.75)
        for j in range(count):
            a = (j + rng.random() * 0.45) / count * 2 * math.pi + i * 2.39996
            length = reach * (0.86 + 0.26 * rng.random())
            bough(out, rng, z + 0.35 * (1 - t) + rng.normal(0, 0.2) * (1 - 0.7 * t), a, length, width * (0.9 + 0.2 * rng.random()), cuts, 0.78 - 0.3 * t + rng.normal(0, 0.09), rng.random())
    # A bushy leader at the top.
    for j in range(3):
        a = j * math.pi / 3; side = np.array([math.cos(a), math.sin(a), 0]); b = len(out[0])
        for x, y in ((-1, 0), (1, 0), (1, 1), (-1, 1)):
            out[0].append(side * x * (0.75 - 0.6 * y) + UP * (HEIGHT - 2.5 + y * 2.5)); out[2].append(unit(side * x * 0.4 + UP))
            out[3].append(((x + 1) / 2, 1 - y)); out[4].append((0.9, 0.6, 0.6))
        out[1].append((b, b + 1, b + 2, b + 3))
    v, f, n, uv, c = out
    return mesh_object(f"tree2-leaf{level}", v, f, normals=n, uvs=uv, colors=c)


def wood(level):
    sides, zs = (9, 5)[level], np.linspace(-0.4, HEIGHT - 1.9, (7, 3)[level])
    v, f, n, uv, c = [], [], [], [], []
    for i, z in enumerate(zs):
        r = np.interp(z, [-0.4, 0.5, HEIGHT], [0.44, 0.3, 0.02])
        for k in range(sides + 1):
            a = k / sides * 2 * math.pi; o = np.array([math.cos(a), math.sin(a), 0])
            v.append(o * r + UP * z); n.append(o); uv.append((k / sides * 2, z * 0.35))
            c.append((1.0 if z < BARE else 0.3, 0.0, 0.5))
        if i:
            b = len(v) - 2 * (sides + 1)
            f += [(b + k, b + k + 1, b + k + sides + 2, b + k + sides + 1) for k in range(sides)]
    return mesh_object(f"tree2-wood{level}", v, f, normals=n, uvs=uv, colors=c)


bough_picture()
SIZE = 14.0  # matches BILLBOARD in src/render/assets.ts
scene = reset(40)
background(scene, 1.25)
scene.render.film_transparent = True
scene.cycles.transparent_max_bounces = 256
near, far = (wood(0), leaves(0)), (wood(1), leaves(1))
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "pine.glb"), export_format="GLB", export_yup=True,
                          export_materials="NONE", export_vertex_color="ACTIVE", export_animations=False)
print("STATS", {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in scene.objects if o.type == "MESH"})


def picture(name, file, cutout):
    def build(N, L):
        tex = N.new("ShaderNodeTexImage"); tex.image = bpy.data.images.load(os.path.join(OUT, file))
        diffuse = N.new("ShaderNodeBsdfDiffuse"); L.new(tex.outputs["Color"], diffuse.inputs["Color"])
        if not cutout:
            return diffuse.outputs[0]
        # Turn the picture the right way up again for Blender.
        coord, flip = N.new("ShaderNodeTexCoord"), N.new("ShaderNodeMapping")
        flip.inputs["Scale"].default_value = (1, -1, 1); flip.inputs["Location"].default_value = (0, 1, 0)
        L.new(coord.outputs["UV"], flip.inputs["Vector"]); L.new(flip.outputs[0], tex.inputs["Vector"])
        emit, both = N.new("ShaderNodeEmission"), N.new("ShaderNodeMixShader")
        L.new(tex.outputs["Color"], emit.inputs["Color"]); emit.inputs["Strength"].default_value = 0.8
        both.inputs[0].default_value = 0.55
        L.new(diffuse.outputs[0], both.inputs[1]); L.new(emit.outputs[0], both.inputs[2])
        clear, mix = N.new("ShaderNodeBsdfTransparent"), N.new("ShaderNodeMixShader")
        L.new(tex.outputs["Alpha"], mix.inputs[0]); L.new(clear.outputs[0], mix.inputs[1]); L.new(both.outputs[0], mix.inputs[2])
        return mix.outputs[0]
    return node_material(name, build)


near[0].data.materials.append(picture("Bark", "bark.webp", False))
near[1].data.materials.append(picture("Bough", "needle.webp", True))
for ob in far:
    ob.hide_render = True
ortho_camera(scene, SIZE, (0, -40, SIZE / 2 - 0.4), (math.pi / 2, 0, 0))
raw = os.path.join(TMP, "pine.png")
render(scene, raw, 768, 768)
# The two round trees share this picture and stay as they are.
sheet = read(os.path.join(OUT, "tree-far.webp")).copy()
sheet[:, 1536:] = fill_transparent(read(raw))
write(sheet, "tree-far.webp", quality=95)
