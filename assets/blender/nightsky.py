"""Pictures for the moving sky: clouds.webp (r = cover, g = brightness), stars.webp and moon.webp."""
import math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from common import *

W, H = 2048, 1024


def clouds():
    scene = reset(24)
    nt = scene.world.node_tree
    bg = next(n for n in nt.nodes if n.type == "BACKGROUND")
    amount, _ = cloud_nodes(nt.nodes, nt.links)
    nt.links.new(amount.outputs[0], bg.inputs["Color"])
    panorama_camera(scene)
    scene.view_settings.view_transform = "Raw"
    raw = os.path.join(TMP, "clouds.exr")
    render(scene, raw, W, H, "OPEN_EXR", "RGB", "32")
    cover = np.clip(read(raw)[..., 0], 0, 1)
    # Thick parts are darker underneath; thin edges catch the light.
    soft = cover.copy()
    for _ in range(3):
        soft = sum(np.roll(soft, (dy, dx), (0, 1)) for dy in (-7, 0, 7) for dx in (-9, 0, 9)) / 9
    bright = np.clip(1 - soft * 0.55 + (cover - soft) * 0.8, 0, 1)
    write(np.dstack([cover, bright, np.zeros_like(cover)]), "clouds.webp")


def stars():
    rng = np.random.default_rng(77)
    px = np.zeros((H, W), np.float32)
    yy, xx = np.mgrid[-3:4, -8:9]
    for _ in range(3600):
        z = rng.random()  # even over the dome
        row = int((math.asin(z) / math.pi + 0.5) * (H - 1))
        stretch = min(1 / math.sqrt(max(1 - z * z, 0.02)), 6)  # panoramas squeeze towards the zenith
        level = 0.18 + 0.82 * rng.random() ** 6
        spot = np.exp(-(yy ** 2 + (xx / stretch) ** 2) / (0.4 + 0.45 * level)) * level
        r = np.clip(row + yy, 0, H - 1)
        c = (rng.integers(W) + xx) % W
        px[r, c] = np.maximum(px[r, c], spot)
    write(np.dstack([px] * 3), "stars.webp")


def moon():
    scene = reset(64)
    scene.render.film_transparent = True
    background(scene, 0.03)
    def surface(nodes, links):
        coord = nodes.new("ShaderNodeTexCoord")
        maria = nodes.new("ShaderNodeTexNoise"); maria.inputs["Scale"].default_value = 1.7; maria.inputs["Detail"].default_value = 7
        ramp_node = nodes.new("ShaderNodeValToRGB")
        ramp_node.color_ramp.elements[0].position, ramp_node.color_ramp.elements[1].position = 0.42, 0.6
        ramp_node.color_ramp.elements[0].color, ramp_node.color_ramp.elements[1].color = (0.32, 0.33, 0.36, 1), (0.88, 0.86, 0.8, 1)
        craters = nodes.new("ShaderNodeTexVoronoi"); craters.inputs["Scale"].default_value = 5
        bump = nodes.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.35; bump.inputs["Distance"].default_value = 0.15
        bsdf = nodes.new("ShaderNodeBsdfDiffuse")
        for t in (maria, craters):
            links.new(coord.outputs["Object"], t.inputs["Vector"])
        links.new(maria.outputs[0], ramp_node.inputs[0]); links.new(craters.outputs["Distance"], bump.inputs["Height"])
        links.new(ramp_node.outputs[0], bsdf.inputs["Color"]); links.new(bump.outputs[0], bsdf.inputs["Normal"])
        return bsdf.outputs[0]
    bpy.ops.mesh.primitive_uv_sphere_add(segments=96, ring_count=48, radius=0.46)
    ball = bpy.context.object
    bpy.ops.object.shade_smooth()
    ball.data.materials.append(node_material("Moon", surface))
    light = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
    light.data.energy = 3.4
    light.rotation_euler = (math.radians(24), math.radians(-34), 0)
    scene.collection.objects.link(light)
    ortho_camera(scene, 1.0, (0, 0, 3))
    raw = os.path.join(TMP, "moon.png")
    render(scene, raw, 256, 256)
    write(read(raw), "moon.webp")


clouds(); stars(); moon()
