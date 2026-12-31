"""Physical sky with soft clouds, saved as an HDR panorama. The game adds the sun disc itself."""
import math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from common import *

# Direction to the sun in game axes (x right, y up, z towards the player at the start).
# This sky only lights the scene; the game tints it by the hour and draws the visible sky itself.
SUN = np.array([-0.72, 0.62, -0.42])

scene = reset(96)
nt = scene.world.node_tree
N, L = nt.nodes, nt.links
bg = next(n for n in N if n.type == "BACKGROUND")
sky = N.new("ShaderNodeTexSky")
sky.sky_type = "MULTIPLE_SCATTERING"
sky.sun_disc = False
sky.sun_elevation = math.asin(SUN[1] / np.linalg.norm(SUN))

amount, fade = cloud_nodes(N, L)
mix = N.new("ShaderNodeMix"); mix.data_type = "RGBA"
L.new(amount.outputs[0], mix.inputs["Factor"])
colors = [s for s in mix.inputs if s.type == "RGBA"]
L.new(sky.outputs[0], colors[0])
cloud = 1.0  # set properly below, once the sky has been measured
colors[1].default_value = (cloud, cloud * 0.97, cloud * 0.93, 1)
L.new([s for s in mix.outputs if s.type == "RGBA"][0], bg.inputs["Color"])

panorama_camera(scene)

raw = os.path.join(TMP, "sky.exr")
def measure():
    render(scene, raw, 512, 256, "OPEN_EXR", "RGB", "32")
    return read(raw)[..., :3]
# The sky's units are physical, so scale clouds to a natural multiple of the open sky.
amount.inputs[1].links and L.remove(amount.inputs[1].links[0]); amount.inputs[1].default_value = 0
clear = measure()
zenith = float(clear[200:230].mean())
print("zenith", zenith)
for k, tone in enumerate((1.0, 0.97, 0.93)):
    colors[1].default_value[k] = zenith * 3.4 * tone
L.new(fade.outputs[0], amount.inputs[1])
render(scene, raw, 2048, 1024, "OPEN_EXR", "RGB", "32")
px = read(raw)[..., :3]
h, w = px.shape[:2]

# Turn the panorama so its bright side lines up with the game's sun.
lum = clear[140:210].mean(axis=(0, 2))
bright = int(np.argmax(np.convolve(np.tile(lum, 3), np.ones(31) / 31, "same")[len(lum):2 * len(lum)])) * w // len(lum)
want = int((math.atan2(SUN[2], SUN[0]) / (2 * math.pi) + 0.5) * w)
px = np.roll(px, want - bright, axis=1)
px /= zenith  # average overhead sky = 1; the game sets the final brightness
# Below the horizon: bounce light from a green valley.
ground = np.array([0.30, 0.36, 0.20]) * 0.9
t = np.clip((h / 2 - np.arange(h)) / (h * 0.06), 0, 1)[:, None, None]
px = px * (1 - t) + ground * t

img = bpy.data.images.new("sky", w, h, float_buffer=True)
img.pixels.foreach_set(np.dstack([px, np.ones((h, w))]).astype(np.float32).ravel())
img.file_format = "HDR"
img.filepath_raw = os.path.join(OUT, "sky.hdr")
img.save()
print("horizon colour", px[h // 2 + 12].mean(axis=0), "max", px.max())
# A small preview for review.
write(np.clip(px[::2, ::2] * 0.6, 0, 1) ** (1 / 2.2), "../../assets/blender/.cache/sky-preview.png", "PNG")
