"""Palm and cactus with two detail levels and distant pictures, and a pyramid -> desert.glb, frond.webp, desert-far.webp.
Vertex colour carries shader data: r = light reaching this spot, g = how much wind moves it, b = random tint."""
import math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from common import *

UP = np.array([0, 0, 1.0])
unit = lambda v: v / max(np.linalg.norm(v), 1e-9)


def frond_picture(n=512):
    """A feathery palm frond, stem at the bottom."""
    v, u = np.mgrid[0:n, 0:n] / n
    x = np.abs(u - 0.5) * 2
    side = np.where(u < 0.5, 0.0, 0.5)
    reach = np.clip(np.sin(np.pi * np.clip(v * 0.86 + 0.13, 0, 1)) ** 0.6, 0, 1) * 0.97
    q = (v - x * 0.24) * 25 + side
    cell = np.floor(q)
    rnd = np.random.default_rng(5).random(200)
    each = rnd[(cell.astype(int) + 40 + (side * 100).astype(int)) % 200]
    reach = reach * (0.82 + 0.18 * each)
    along = np.clip(x / np.maximum(reach, 1e-3), 0, 1)
    width = 0.43 * np.sqrt(np.clip(1 - along, 0, 1)) * np.clip(0.5 + along * 3, 0, 1)
    off = np.abs(q - cell - 0.5)
    leaf = np.clip((width - off) * n / 25 / 1.5 + 0.5, 0, 1) * (along < 1) * (v > 0.02) * (v - x * 0.24 > 0) * (v < 0.985)
    stem = np.clip((0.03 * (1.1 - v) - x) * n / 3 + 0.5, 0, 1) * (v < 0.96)
    tone = 0.75 + 0.35 * each + 0.2 * (off < 0.06) - 0.25 * (1 - along) * 0.6
    color = np.dstack([0.42 * tone, 0.6 * tone, 0.24 * tone])
    color = color * (1 - stem[..., None]) + np.array([0.62, 0.62, 0.32]) * stem[..., None]
    write(fill_transparent(np.dstack([color, np.maximum(leaf, stem)]).astype(np.float32)), "frond.webp")


def tube(out, points, radii, sides, uv_scale, light, ribs=0, wind=0.0, caps=False):
    """ribs > 0 folds the surface like a cactus: every other side is a ridge."""
    verts, faces, normals, uvs, colors = out
    along = 0.0
    for i, (p, r) in enumerate(zip(points, radii)):
        d = unit(points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)])
        x = unit(np.cross(d, [0.3, 1, 0.1])); y = np.cross(d, x)
        if i: along += np.linalg.norm(p - points[i - 1])
        for k in range(sides + 1):
            a = k / sides * 2 * math.pi
            o = x * math.cos(a) + y * math.sin(a)
            ridge = (k % 2) if ribs else 1
            verts.append(p + o * r * (1 if ridge else 0.8))
            normals.append(unit(o + d * (0.6 if caps and i >= len(points) - 2 else 0)))
            uvs.append((k / sides * uv_scale, along * 0.35))
            colors.append((light * (1 if ridge else 0.35), wind * i / len(points), 0.5))
        if i:
            b = len(verts) - 2 * (sides + 1)
            faces += [(b + k, b + k + 1, b + k + sides + 2, b + k + sides + 1) for k in range(sides)]


def finish(name, out):
    v, f, n, uv, c = out
    return mesh_object(name, v, f, normals=n, uvs=uv, colors=c)


empty = lambda: [[], [], [], [], []]


def palm(level):
    rng = np.random.default_rng(8)
    steps = (14, 6)[level]
    t = np.linspace(0, 1, steps)
    points = np.column_stack([1.5 * t ** 1.8, 0.35 * np.sin(t * 2.4), -0.4 + 8.3 * t])
    ringed = 1 + 0.07 * (np.arange(steps) % 2) * (level == 0)
    wood = empty()
    tube(wood, points, (0.3 - 0.13 * t + 0.16 * np.exp(-t * 14)) * ringed, (9, 5)[level], 2, 0.9)
    top = points[-1]
    leaf, count, cuts = empty(), (17, 11)[level], (5, 3)[level]
    for i in range(count):
        a, lift = i * 2.39996, 0.95 - 1.15 * i / count
        out = np.array([math.cos(a), math.sin(a), 0]); side = np.array([-out[1], out[0], 0])
        length = 3.7 * (0.85 + 0.25 * rng.random()); width = (0.78, 0.98)[level] * (0.9 + 0.2 * rng.random())
        droop = 2.3 + 0.5 * rng.random(); tint = rng.random(); b = len(leaf[0])
        for j in range(cuts + 1):
            f = j / cuts
            c = top + out * length * (f * 0.92) + UP * length * (lift * f - droop * 0.32 * f ** 2.1)
            for k, e in enumerate((-1, 0, 1)):
                # Leaflets hang from the rib, like a roof.
                leaf[0].append(c + side * e * width - UP * abs(e) * 0.34 * width)
                leaf[2].append(unit(UP * 0.8 + out * 0.35 * f + side * e * 0.45))
                leaf[3].append((k / 2, f))
                leaf[4].append((0.45 + 0.55 * f, 0.25 + 0.95 * f, tint))
        for j in range(cuts):
            for k in range(2):
                q = b + j * 3 + k
                leaf[1].append((q, q + 1, q + 4, q + 3))
    return finish(f"palm-wood{level}", wood), finish(f"palm-leaf{level}", leaf)


def cactus(level):
    out, sides = empty(), (22, 10)[level]
    def column(points, r):
        points = np.array(points, float)
        # Round the tip off.
        d = unit(points[-1] - points[-2]); end = points[-1]
        extra = [(0.5, 0.88), (0.85, 0.55), (1.0, 0.02)] if level == 0 else [(0.7, 0.7), (1.0, 0.02)]
        radii = [r * 0.88] + [r] * (len(points) - 1) + [r * k for _, k in extra]
        tube(out, np.vstack([points] + [end + d * r * h for h, _ in extra]), radii, sides, 1, 1.0, ribs=1, caps=True)
    column([(0, 0, -0.4), (0, 0, 1.6), (0.03, 0, 3.2), (0, 0.02, 4.9)], 0.42)
    for a, z, reach, high in ((0.3, 1.9, 1.15, 1.7), (3.3, 2.5, 1.0, 1.3), (1.9, 1.45, 0.95, 0.9)):
        d = np.array([math.cos(a), math.sin(a), 0])
        base = UP * z + d * 0.25
        column([base, base + d * reach * 0.6 + UP * 0.05, base + d * reach * 0.9 + UP * 0.28, base + d * reach + UP * 0.65, base + d * reach + UP * (0.65 + high)], 0.26)
    return finish(f"cactus-wood{level}", out)


def pyramid(half=20.0, courses=11, step=2.35, sunk=2):
    """Weathered courses of stone with a gold tip. r = light in the corners, g = 1 on the gold, b = tint of each course.
    Every course shows exactly one row of blocks from the stone picture, which has 8 rows. It reaches below ground, so it can stand on a slope."""
    rng = np.random.default_rng(21)
    out = empty()
    def quad(points, normal, uvs, light, gold, tint):
        b = len(out[0])
        for p, t, l in zip(points, uvs, light):
            out[0].append(np.array(p, float)); out[2].append(normal); out[3].append(t); out[4].append((l, gold, tint))
        out[1].append((b, b + 1, b + 2, b + 3))
    shrink = half / courses
    for i in range(-sunk, courses):
        gold = 1.0 if i >= courses - 1 else 0.0
        r = half - i * shrink; inner = r - shrink if i < courses - 1 else 0.0
        z0, z1, tint = i * step, (i + 1) * step, rng.random()
        for k in range(4):
            a = k * math.pi / 2
            out_dir, along = np.array([math.cos(a), math.sin(a), 0]), np.array([-math.sin(a), math.cos(a), 0])
            if not gold:
                # Solid stone behind the crumbled blocks, or the sky would show through the cracks.
                c, low, high = r - 0.78, z0 - 0.75, z1 - 0.6
                quad([out_dir * c - along * c + UP * low, out_dir * c + along * c + UP * low,
                      out_dir * c + along * c + UP * high, out_dir * c - along * c + UP * high], out_dir,
                     [(-c / 6.6, low / 6.6), (c / 6.6, low / 6.6), (c / 6.6, high / 6.6), (-c / 6.6, high / 6.6)], (0.4,) * 4, 0, tint)
            # Each side is cut into stretches that have crumbled by different amounts.
            cuts = 1 if gold else max(2, int(r / 3.2))
            edges = np.linspace(-1, 1, cuts + 1)
            for j in range(cuts):
                worn = 0 if gold else rng.random() ** 3 * 0.55
                drop = 0 if gold else rng.random() ** 4 * 0.45
                l, m = edges[j] * r, edges[j + 1] * r
                face, top = r - worn, z1 - drop
                shade = 0.8 + 0.2 * rng.random()
                foot = z0 - (0.65 if i > -sunk else 0)
                quad([out_dir * face + along * l + UP * foot, out_dir * face + along * m + UP * foot,
                      out_dir * face + along * m + UP * top, out_dir * face + along * l + UP * top], out_dir,
                     [((l + k * 9) / 17, foot / step / 8), ((m + k * 9) / 17, foot / step / 8), ((m + k * 9) / 17, top / step / 8), ((l + k * 9) / 17, top / step / 8)],
                     (0.45 * shade, 0.45 * shade, shade, shade), gold, tint)
                il, im = edges[j] * (inner), edges[j + 1] * (inner)
                back = max(inner - 0.85, 0.0)
                quad([out_dir * face + along * l + UP * top, out_dir * face + along * m + UP * top,
                      out_dir * back + along * im + UP * top, out_dir * back + along * il + UP * top], UP,
                     [(l / 6.6, 0), (m / 6.6, 0), (im / 6.6, 0.3), (il / 6.6, 0.3)], (shade, shade, 0.5 * shade, 0.5 * shade), gold, tint)
    v, f, n, uv, c = out
    return mesh_object("pyramid", v, f, normals=n, uvs=uv, colors=c, smooth=False)


frond_picture()
SIZE = 14.0  # matches BILLBOARD in src/render/assets.ts
scene = reset(40)
background(scene, 1.25)
scene.render.film_transparent = True
scene.cycles.transparent_max_bounces = 64
palms, cacti = [palm(0), palm(1)], [cactus(0), cactus(1)]
pyramid()
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "desert.glb"), export_format="GLB", export_yup=True,
                          export_materials="NONE", export_vertex_color="ACTIVE", export_animations=False)
print("STATS", {o.name: len(o.data.polygons) for o in scene.objects if o.type == "MESH"})


def picture(name, file=None, color=(0.2, 0.34, 0.13)):
    def build(N, L):
        diffuse = N.new("ShaderNodeBsdfDiffuse")
        if not file:
            attr = N.new("ShaderNodeAttribute"); attr.attribute_name = "Col"
            sep = N.new("ShaderNodeSeparateColor"); L.new(attr.outputs["Color"], sep.inputs[0])
            mix = N.new("ShaderNodeVectorMath"); mix.operation = "SCALE"; mix.inputs[0].default_value = color
            L.new(sep.outputs[0], mix.inputs["Scale"]); L.new(mix.outputs[0], diffuse.inputs["Color"])
            return diffuse.outputs[0]
        tex = N.new("ShaderNodeTexImage"); tex.image = bpy.data.images.load(os.path.join(OUT, file))
        L.new(tex.outputs["Color"], diffuse.inputs["Color"])
        # Part self-lit, or the crown bakes to black.
        emit, both = N.new("ShaderNodeEmission"), N.new("ShaderNodeMixShader")
        L.new(tex.outputs["Color"], emit.inputs["Color"]); emit.inputs["Strength"].default_value = 0.85
        both.inputs[0].default_value = 0.65
        L.new(diffuse.outputs[0], both.inputs[1]); L.new(emit.outputs[0], both.inputs[2])
        clear, mix = N.new("ShaderNodeBsdfTransparent"), N.new("ShaderNodeMixShader")
        L.new(tex.outputs["Alpha"], mix.inputs[0]); L.new(clear.outputs[0], mix.inputs[1]); L.new(both.outputs[0], mix.inputs[2])
        return mix.outputs[0]
    return node_material(name, build)


palms[0][0].data.materials.append(picture("Bark", "bark.webp"))
palms[0][1].data.materials.append(picture("Frond", "frond.webp"))
cacti[0].data.materials.append(picture("Cactus"))
ortho_camera(scene, SIZE, (0, -40, SIZE / 2 - 0.4), (math.pi / 2, 0, 0))
sheet = []
for i, parts in enumerate((palms[0], (cacti[0],))):
    for ob in scene.objects:
        if ob.type == "MESH": ob.hide_render = ob not in parts
    raw = os.path.join(TMP, f"desert{i}.png")
    render(scene, raw, 512, 512)
    sheet.append(read(raw))
write(fill_transparent(np.hstack(sheet)), "desert-far.webp")
