"""Shared helpers for the asset scripts. Run through build.sh."""
import math, os
import bpy
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "public", "assets")
TMP = os.path.join(ROOT, "assets", "blender", ".cache")
os.makedirs(OUT, exist_ok=True)
os.makedirs(TMP, exist_ok=True)


def reset(samples=48):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    # CPU on purpose: these scenes are tiny, and the first GPU render compiles shaders for many minutes.
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.view_settings.view_transform = "Standard"
    scene.world = bpy.data.worlds.new("World")
    scene.world.use_nodes = True
    return scene


def background(scene, strength):
    node = next(n for n in scene.world.node_tree.nodes if n.type == "BACKGROUND")
    node.inputs["Color"].default_value = (1, 1, 1, 1)
    node.inputs["Strength"].default_value = strength


def ortho_camera(scene, size, location, rotation=(0, 0, 0)):
    data = bpy.data.cameras.new("Cam")
    data.type = "ORTHO"
    data.ortho_scale = size
    data.clip_end = 200
    cam = bpy.data.objects.new("Cam", data)
    cam.location, cam.rotation_euler = location, rotation
    scene.collection.objects.link(cam)
    scene.camera = cam


def render(scene, path, w, h, fmt="PNG", mode="RGBA", depth="8"):
    scene.render.resolution_x, scene.render.resolution_y = w, h
    scene.render.resolution_percentage = 100
    s = scene.render.image_settings
    s.file_format, s.color_mode, s.color_depth = fmt, mode, depth
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def read(path):
    """Raw stored pixel values as (h, w, 4), bottom row first."""
    img = bpy.data.images.load(path, check_existing=False)
    img.colorspace_settings.name = "Non-Color"
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    return px.reshape(h, w, 4)


def write(px, name, fmt="WEBP", quality=90):
    """Saves raw values to public/assets."""
    h, w = px.shape[:2]
    if px.shape[2] == 3:
        px = np.dstack([px, np.ones((h, w), np.float32)])
    img = bpy.data.images.new(name, w, h, alpha=True)
    img.colorspace_settings.name = "Non-Color"
    img.alpha_mode = "CHANNEL_PACKED"
    img.pixels.foreach_set(np.clip(px, 0, 1).astype(np.float32).ravel())
    img.file_format = fmt
    img.filepath_raw = os.path.join(OUT, name)
    img.save(quality=quality)
    bpy.data.images.remove(img)


def fill_transparent(px):
    """Gives see-through pixels the average colour, so leaf edges don't get dark fringes."""
    a = px[..., 3]
    px[a < 0.35, :3] = px[a > 0.9, :3].mean(axis=0)
    return px


def tile_noise(n, seed, falloff=2.0, stretch=(1, 1), low=1):
    """Fractal noise that repeats perfectly, made by filtering random waves. Range 0..1."""
    rng = np.random.default_rng(seed)
    fy = np.fft.fftfreq(n)[:, None] * n * stretch[1]
    fx = np.fft.rfftfreq(n)[None, :] * n * stretch[0]
    f = np.hypot(fx, fy)
    amp = np.where(f < low, 0, 1 / np.maximum(f, 1e-6) ** falloff)
    field = np.fft.irfft2(np.fft.rfft2(rng.standard_normal((n, n))) * amp, s=(n, n))
    lo, hi = np.percentile(field, [0.5, 99.5])
    return np.clip((field - lo) / (hi - lo), 0, 1)


def normal_map(height, strength):
    """Tileable tangent-space normals from a height field (rows run bottom to top)."""
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    n = np.dstack([-dx, -dy, np.ones_like(height)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return n * 0.5 + 0.5


def ramp(t, stops):
    """Piecewise-linear colour ramp; stops are (position, (r, g, b))."""
    xs = [s[0] for s in stops]
    return np.dstack([np.interp(t, xs, [s[1][k] for s in stops]) for k in range(3)])


def mesh_object(name, verts, faces, material=None, normals=None, uvs=None, colors=None, smooth=True):
    """uvs, normals and colors are per vertex."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(map(float, v)) for v in verts], [], [tuple(map(int, f)) for f in faces])
    if smooth:
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    loops = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get("vertex_index", loops)
    if uvs is not None:
        me.uv_layers.new(name="UVMap").data.foreach_set("uv", np.asarray(uvs, np.float32)[loops].ravel())
    if colors is not None:
        c = np.asarray(colors, np.float32)
        if c.shape[1] == 3:
            c = np.column_stack([c, np.ones(len(c))]).astype(np.float32)
        me.color_attributes.new("Col", "FLOAT_COLOR", "POINT").data.foreach_set("color", c.ravel())
    if normals is not None:
        me.normals_split_custom_set_from_vertices([tuple(map(float, n)) for n in normals])
    if material:
        me.materials.append(material)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def node_material(name, build):
    """build(nodes, links) returns the socket to plug into the surface."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(build(nt.nodes, nt.links), out.inputs["Surface"])
    return mat


def vertex_color_material(name="VCol"):
    def build(nodes, links):
        attr = nodes.new("ShaderNodeAttribute")
        attr.attribute_name = "Col"
        bsdf = nodes.new("ShaderNodeBsdfDiffuse")
        links.new(attr.outputs["Color"], bsdf.inputs["Color"])
        return bsdf.outputs[0]
    return node_material(name, build)


def cloud_nodes(N, L):
    """Adds cloud cover to a world shader; returns the nodes holding cover and its fade at the horizon."""
    # Clouds: noise on a flat ceiling, projected from the view direction.
    coord = N.new("ShaderNodeTexCoord")
    sep = N.new("ShaderNodeSeparateXYZ")
    L.new(coord.outputs["Generated"], sep.inputs[0])
    up = N.new("ShaderNodeMath"); up.operation = "MAXIMUM"; up.inputs[1].default_value = 0.04
    L.new(sep.outputs["Z"], up.inputs[0])
    div = N.new("ShaderNodeVectorMath"); div.operation = "DIVIDE"
    L.new(coord.outputs["Generated"], div.inputs[0])
    comb = N.new("ShaderNodeCombineXYZ")
    for i in range(3):
        L.new(up.outputs[0], comb.inputs[i])
    L.new(comb.outputs[0], div.inputs[1])
    noise = N.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 0.9
    noise.inputs["Detail"].default_value = 9
    noise.inputs["Roughness"].default_value = 0.56
    noise.inputs["Distortion"].default_value = 0.35
    L.new(div.outputs[0], noise.inputs["Vector"])
    cover = N.new("ShaderNodeMapRange")
    cover.interpolation_type = "SMOOTHSTEP"
    cover.inputs["From Min"].default_value = 0.5
    cover.inputs["From Max"].default_value = 0.72
    cover.inputs["To Max"].default_value = 0.85
    L.new(noise.outputs[0], cover.inputs["Value"])
    fade = N.new("ShaderNodeMapRange")
    fade.inputs["From Min"].default_value = 0.03
    fade.inputs["From Max"].default_value = 0.3
    L.new(sep.outputs["Z"], fade.inputs["Value"])
    amount = N.new("ShaderNodeMath"); amount.operation = "MULTIPLY"
    L.new(cover.outputs[0], amount.inputs[0]); L.new(fade.outputs[0], amount.inputs[1])
    return amount, fade


def panorama_camera(scene):
    cam = bpy.data.cameras.new("Pano")
    cam.type = "PANO"
    (cam if hasattr(cam, "panorama_type") else cam.cycles).panorama_type = "EQUIRECTANGULAR"
    ob = bpy.data.objects.new("Pano", cam)
    ob.rotation_euler = (math.pi / 2, 0, 0)
    scene.collection.objects.link(ob)
    scene.camera = ob
