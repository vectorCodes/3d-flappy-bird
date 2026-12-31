"""Tileable ground, bark and rock textures plus the leaf card."""
import math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from common import *

N = 1024


def bake_tile(name, build, normal_strength):
    """Films a 1x1 tile from above: once lit softly for colour, once as height for normals."""
    scene = reset(40)
    background(scene, 1.0)
    build()
    ortho_camera(scene, 1.0, (0.5, 0.5, 3))
    raw = os.path.join(TMP, name + ".png")
    render(scene, raw, N, N, mode="RGB")
    color = read(raw)[..., :3]

    def height(nodes, links):
        geo = nodes.new("ShaderNodeNewGeometry")
        sep = nodes.new("ShaderNodeSeparateXYZ")
        links.new(geo.outputs["Position"], sep.inputs[0])
        rng = nodes.new("ShaderNodeMapRange")
        rng.inputs["From Min"].default_value, rng.inputs["From Max"].default_value = -0.1, 0.1
        links.new(sep.outputs["Z"], rng.inputs["Value"])
        emit = nodes.new("ShaderNodeEmission")
        links.new(rng.outputs[0], emit.inputs["Color"])
        return emit.outputs[0]
    mat = node_material("Height", height)
    for ob in scene.objects:
        if ob.type == "MESH":
            ob.data.materials.clear()
            ob.data.materials.append(mat)
    scene.cycles.samples = 16
    scene.view_settings.view_transform = "Raw"
    raw = os.path.join(TMP, name + "-h.exr")
    render(scene, raw, N, N, "OPEN_EXR", "RGB", "32")
    write(color, name + ".webp")
    write(normal_map(read(raw)[..., 0], normal_strength), name + "-n.webp")


def base_plane(height, colors):
    """Grid over the tile with a margin, coloured per vertex; wraps because the inputs do."""
    n = height.shape[0]
    m = n // 16
    idx = np.arange(-m, n + m + 1)
    gx, gy = np.meshgrid(idx / n, idx / n)
    pick = np.ix_(idx % n, idx % n)
    verts = np.column_stack([gx.ravel(), gy.ravel(), height[pick].ravel()])
    k = len(idx)
    a = (np.arange(k - 1)[:, None] * k + np.arange(k - 1)[None, :]).ravel()
    faces = np.column_stack([a, a + 1, a + k + 1, a + k])
    mesh_object("Base", verts, faces, vertex_color_material(), colors=colors[pick].reshape(-1, 3))


def wrapped(points, margin):
    """Repeats points near an edge on the other side, so the tile has no seam."""
    for p in points:
        for ox in (-1, 0, 1):
            for oy in (-1, 0, 1):
                x, y = p[0] + ox, p[1] + oy
                if -margin < x < 1 + margin and -margin < y < 1 + margin:
                    yield (x, y), p


def grass():
    rng = np.random.default_rng(3)
    soil = tile_noise(256, 1, 1.4)
    base_plane((soil - 0.5) * 0.02 - 0.03, ramp(soil, [(0, (0.03, 0.035, 0.012)), (1, (0.07, 0.06, 0.025))]))
    patch = tile_noise(128, 8, 2.0)
    verts, faces, cols = [], [], []
    points = [(rng.random(), rng.random(), rng.random(6)) for _ in range(9000)]
    for (x, y), (px, py, r) in wrapped(points, 0.12):
        angle, length, width = r[0] * 6.283, 0.035 + r[1] * 0.075, 0.0018 + r[2] * 0.0026
        d = np.array([math.cos(angle), math.sin(angle)])
        side = np.array([-d[1], d[0]]) * width
        lift = 0.012 + r[3] * 0.05
        p = patch[int(py * 128) % 128, int(px * 128) % 128]
        tone = 0.65 + 0.6 * r[4]
        col = np.array([0.075 + 0.075 * p, 0.17 + 0.07 * p, 0.022]) * tone
        if r[5] < 0.07:
            col = np.array([0.24, 0.19, 0.07]) * tone
        b = len(verts)
        for t in (0, 0.5, 1):
            c = np.array([x, y]) + d * length * t
            z = -0.02 + lift * math.sin(t * 2.2)
            w = side * (1 - t * 0.85)
            verts += [(c[0] - w[0], c[1] - w[1], z), (c[0] + w[0], c[1] + w[1], z)]
            cols += [col * (0.5 + 0.6 * t)] * 2
        faces += [(b, b + 1, b + 3, b + 2), (b + 2, b + 3, b + 5, b + 4)]
    mesh_object("Blades", verts, faces, vertex_color_material("Blade"), colors=cols)


def sand():
    rng = np.random.default_rng(5)
    h = tile_noise(512, 2, 1.7)
    fine = tile_noise(512, 12, 0.7)
    base_plane((h - 0.5) * 0.05 + (fine - 0.5) * 0.003,
               ramp(h * 0.7 + fine * 0.3, [(0, (0.17, 0.12, 0.07)), (0.5, (0.33, 0.25, 0.155)), (1, (0.46, 0.37, 0.25))]))
    import bmesh
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1)
    ball = np.array([v.co[:] for v in bm.verts])
    tris = np.array([[v.index for v in f.verts] for f in bm.faces])
    bm.free()
    verts, faces, cols, count = [], [], [], 0
    points = [(rng.random(), rng.random(), rng.random(8)) for _ in range(520)]
    for (x, y), (px, py, r) in wrapped(points, 0.06):
        size = 0.004 + 0.026 * r[0] ** 3.5
        turn = r[1] * 6.283
        lump = 1 + 0.16 * np.sin(ball @ (r[2:5] * 9 - 4) * 2)
        p = ball * lump[:, None] * [1, 0.62 + 0.3 * r[5], 0.5] * size
        c, s = math.cos(turn), math.sin(turn)
        z = (h[int(py * 512) % 512, int(px * 512) % 512] - 0.5) * 0.05
        verts.append(np.column_stack([p[:, 0] * c - p[:, 1] * s + x, p[:, 0] * s + p[:, 1] * c + y, p[:, 2] + z]))
        faces.append(tris + count)
        count += len(ball)
        tone = 0.12 + 0.3 * r[6]
        cols.append(np.tile(np.array([1, 0.92 + 0.05 * r[7], 0.78 + 0.15 * r[7]]) * tone, (len(ball), 1)))
    mesh_object("Pebbles", np.vstack(verts), np.vstack(faces), vertex_color_material("Pebble"), colors=np.vstack(cols))


def rock():
    big = tile_noise(512, 21, 1.9)
    strata = tile_noise(512, 22, 1.6, stretch=(3, 0.6))
    cracks = np.abs(tile_noise(512, 23, 1.7) - 0.5) * 2
    fine = tile_noise(512, 24, 0.9)
    crack = np.clip(cracks / 0.09, 0, 1)
    h = big * 0.35 + strata * 0.4 + fine * 0.08 + crack * 0.17
    tone = ramp(h, [(0.1, (0.07, 0.068, 0.06)), (0.5, (0.22, 0.21, 0.185)), (0.95, (0.42, 0.4, 0.35))])
    moss = np.clip((tile_noise(512, 25, 1.8) - 0.62) * 5, 0, 1)[..., None] * 0.65
    base_plane((h - 0.5) * 0.16, tone * (1 - moss) + np.array([0.09, 0.14, 0.03]) * moss)


def bark():
    ridges = 1 - np.abs(tile_noise(N, 31, 1.5, stretch=(0.35, 1.6)) - 0.5) * 2
    plates = tile_noise(N, 32, 1.4, stretch=(0.6, 1.4))
    fine = tile_noise(N, 33, 0.8)
    h = np.clip(ridges ** 2 * 0.6 + plates * 0.3 + fine * 0.12, 0, 1)
    tone = ramp(h, [(0.1, (0.13, 0.10, 0.08)), (0.45, (0.33, 0.27, 0.21)), (0.9, (0.56, 0.49, 0.41))])
    moss = np.clip((tile_noise(N, 34, 1.9) - 0.6) * 4, 0, 1)[..., None] * 0.5
    write(tone * (1 - moss) + np.array([0.34, 0.40, 0.18]) * moss, "bark.webp")
    write(normal_map(h, 7), "bark-n.webp")


def leaf_card():
    """A spray of leaves filmed against nothing: the building block of every tree crown."""
    scene = reset(64)
    scene.render.film_transparent = True
    background(scene, 1.15)
    rng = np.random.default_rng(11)
    verts, faces, cols = [], [], []

    def leaf(base, angle, length, tone, tilt):
        d = np.array([math.cos(angle), math.sin(angle)])
        s = np.array([-d[1], d[0]])
        b, steps = len(verts), 7
        z0 = rng.random() * 0.12
        for i in range(steps + 1):
            t = i / steps
            half = 0.27 * length * math.sin(math.pi * t ** 0.8) ** 0.85 if 0 < i < steps else 0.002
            for k in (-1, 0, 1):
                p = base + d * length * t + s * half * k
                verts.append((p[0], p[1], z0 + abs(k) * half * 0.35 + tilt * half * k - 0.06 * t * t))
                light = 1.35 if k == 0 else 1.0
                cols.append(np.array([0.13, 0.27, 0.035]) * tone * light)
        for i in range(steps):
            for k in (0, 1):
                a = b + i * 3 + k
                faces.append((a, a + 1, a + 4, a + 3))

    def twig(p, q, w):
        d = (q - p) / np.linalg.norm(q - p)
        s = np.array([-d[1], d[0]]) * w
        b = len(verts)
        for c, k in ((p, 1), (q, 0.35)):
            verts.extend([(*(c - s * k), -0.01), (*(c + s * k), -0.01)])
            cols.extend([np.array([0.12, 0.085, 0.05])] * 2)
        faces.append((b, b + 1, b + 3, b + 2))

    root = np.array([0.5, 0.03])
    for spread in np.linspace(-1.15, 1.15, 8):
        reach = 0.80 - 0.26 * abs(spread) + rng.random() * 0.08
        angle = math.pi / 2 - spread * 0.92
        tip = root + np.array([math.cos(angle), math.sin(angle)]) * reach
        tip = np.clip(tip, 0.17, 0.84)
        twig(root, tip, 0.006)
        for i, t in enumerate(np.linspace(0.22, 1.0, 9)):
            p = root + (tip - root) * t
            for side in (-1, 1):
                a = angle + side * (0.55 + rng.random() * 0.6)
                length = 0.09 + rng.random() * 0.045
                leaf(p, a, length, 0.6 + rng.random() * 0.75, rng.random() * 0.8 - 0.4)
        leaf(tip, angle, 0.12, 1.2, 0)
    mesh_object("Leaves", verts, faces, vertex_color_material(), colors=cols)
    ortho_camera(scene, 1.0, (0.5, 0.5, 3))
    raw = os.path.join(TMP, "leaf.png")
    render(scene, raw, N, N)
    write(fill_transparent(read(raw)), "leaf.webp")


def spray(name, seed, draw):
    """Films thin strips against nothing. draw(rng, strip) lays them out on a unit square, root at the bottom."""
    scene = reset(48)
    scene.render.film_transparent = True
    background(scene, 1.15)
    verts, faces, cols = [], [], []

    def strip(points, width, color, z=0.0, taper=0.15):
        p = np.array(points, float)
        d = np.gradient(p, axis=0)
        d /= np.linalg.norm(d, axis=1, keepdims=True)
        s = np.column_stack([-d[:, 1], d[:, 0]])
        b, n = len(verts), len(p)
        for i in range(n):
            t = i / (n - 1)
            w = width * (math.sin(math.pi * min(t + 0.12, 1)) ** 0.7 if taper == 0 else 1 - (1 - taper) * t)
            for k in (-1, 1):
                q = p[i] + s[i] * w * k
                verts.append((q[0], q[1], z + 0.01 * k)); cols.append(color)
            if i:
                a = b + i * 2
                faces.append((a - 2, a - 1, a + 1, a))
    draw(np.random.default_rng(seed), strip)
    mesh_object("Spray", verts, faces, vertex_color_material(), colors=cols)
    ortho_camera(scene, 1.0, (0.5, 0.5, 3))
    raw = os.path.join(TMP, name + ".png")
    render(scene, raw, N, N)
    write(fill_transparent(read(raw)), name + ".webp")


def needles(rng, strip):
    def twig(root, angle, length):
        d = np.array([math.cos(angle), math.sin(angle)])
        strip([root, root + d * length], 0.006, np.array([0.1, 0.06, 0.03]), 0.0)
        for t in np.linspace(0.04, 1, int(length * 120)):
            for side in (-1, 1):
                a = angle + side * (0.75 - 0.35 * t + rng.normal(0, 0.12))
                e = np.array([math.cos(a), math.sin(a)]) * (0.085 - 0.03 * t) * (0.8 + 0.4 * rng.random())
                strip([root + d * length * t, root + d * length * t + e], 0.0042,
                      np.array([0.07, 0.17, 0.05]) * (0.6 + 0.9 * rng.random()), rng.random() * 0.1)
    root = np.array([0.5, 0.02])
    twig(root, math.pi / 2, 0.88)
    for i, t in enumerate(np.linspace(0.12, 0.8, 9)):
        side = 1 if i % 2 else -1
        twig(root + [0, 0.88 * t], math.pi / 2 - side * 0.8, 0.42 * (1.05 - 0.55 * t))


def cells(n, count, seed):
    """Tileable distances to the nearest and second-nearest of some random points."""
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:n, 0:n] / n
    first, second = np.full((n, n), 9.0), np.full((n, n), 9.0)
    for px, py in rng.random((count, 2)):
        dx, dy = np.abs(x - px), np.abs(y - py)
        d = np.hypot(np.minimum(dx, 1 - dx), np.minimum(dy, 1 - dy)) * math.sqrt(count)
        second = np.where(d < first, first, np.minimum(second, d))
        first = np.minimum(first, d)
    return first, second


def water():
    n = 512
    swell = tile_noise(n, 41, 1.9, low=3) * 0.7 + tile_noise(n, 42, 1.3, low=9) * 0.3
    write(normal_map(swell, 11), "water-n.webp")
    warp = (tile_noise(n, 43, 2.0) - 0.5) * 46
    a, b = cells(n, 46, 5)
    yy, xx = np.mgrid[0:n, 0:n]
    ix, iy = (xx + warp).astype(int) % n, (yy + np.roll(warp, 170, 1)).astype(int) % n
    caustic = np.exp(-((b - a)[iy, ix] / 0.13))
    f, g = cells(n, 420, 6)
    bubbles = np.clip(1 - (g - f) * 2.2, 0, 1) * 0.65 + tile_noise(n, 44, 1.2) * 0.45
    # r = caustic lines, g = foam, b = soft noise
    write(np.dstack([caustic, np.clip(bubbles, 0, 1), tile_noise(n, 45, 1.8)]), "water.webp")


def paint():
    """Wear for painted metal: r = grime streaks, g = chips, b = moss patches. u wraps around the pipe."""
    n = 512
    streaks = tile_noise(n, 51, 1.3, stretch=(0.35, 4)) * 0.75 + tile_noise(n, 52, 1.6) * 0.25
    chips = np.clip((tile_noise(n, 53, 1.1, low=4) - 0.73) * 9, 0, 1)
    moss = tile_noise(n, 54, 1.35, low=2)
    write(np.dstack([streaks, chips, moss]), "paint.webp")


def feather():
    """One feather, quill at the bottom. Barbs are fine diagonal lines with a few natural splits."""
    h, w = 512, 256
    rng = np.random.default_rng(8)
    y, x = np.mgrid[0:h, 0:w]
    v, u = (y + 0.5) / h, (x + 0.5) / w * 2 - 1
    half = np.interp(v, [0, 0.06, 0.2, 0.55, 0.85, 0.96, 1], [0.03, 0.1, 0.6, 0.86, 0.72, 0.36, 0.0])
    lane = v - np.abs(u) * 0.2  # barbs sweep towards the tip
    fine = np.interp(lane, np.linspace(-0.3, 1, 420), rng.random(420))
    ragged = np.interp(lane, np.linspace(-0.3, 1, 90), rng.random(90))
    half = half * (0.88 + 0.12 * ragged)
    split = np.zeros_like(v)
    for c, side in ((0.34, 1), (0.52, -1), (0.7, 1)):
        split = np.maximum(split, (np.abs(lane - c) < 0.006 * np.abs(u) * 3) * (np.sign(u) == side) * (np.abs(u) > 0.35))
    alpha = np.clip((half - np.abs(u)) * 26, 0, 1) * (1 - split)
    alpha = np.maximum(alpha, (np.abs(u) < 0.035) * (v < 0.95))
    shade = 0.70 + 0.24 * fine + 0.10 * v
    shade = np.where(np.abs(u) < 0.03, 1.08, shade - 0.18 * np.exp(-((np.abs(u) - 0.05) / 0.05) ** 2))
    px = np.dstack([shade, shade, shade, alpha]).astype(np.float32)
    write(np.clip(px, 0, 1), "feather.webp")


jobs = {
    "grass": lambda: bake_tile("grass", grass, 40),
    "sand": lambda: bake_tile("sand", sand, 45),
    "rock": lambda: bake_tile("rock", rock, 30),
    "bark": lambda: (reset(), bark()),
    "leaf": leaf_card,
    "needle": lambda: spray("needle", 21, needles),
    "water": lambda: (reset(), water()),
    "paint": lambda: (reset(), paint()),
    "feather": lambda: (reset(), feather()),
}
wanted = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else jobs
for job in wanted or jobs:
    jobs[job]()
