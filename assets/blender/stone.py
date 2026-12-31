"""Stone blocks for the pillars: stone.webp (r = tone, g = joints, b = moss patches) and stone-n.webp.
u wraps once around a pillar, and the picture is as tall as that is long. Run: assets/blender/build.sh"""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from common import *

N, ROWS, BLOCKS = 1024, 8, 6
rng = np.random.default_rng(3)
y, x = np.mgrid[0:N, 0:N] / N
# Hand-cut edges: the joints wander a little.
wx = x + (tile_noise(N, 61, 1.6, low=3) - 0.5) * 0.016
wy = y + (tile_noise(N, 62, 1.6, low=3) - 0.5) * 0.016
row = np.floor(wy * ROWS)
shift = np.where(row % 2 == 0, 0.0, 0.5) + rng.uniform(-0.12, 0.12, ROWS)[row.astype(int) % ROWS]
col = np.floor(wx * BLOCKS + shift)
fx, fy = (wx * BLOCKS + shift) % 1, (wy * ROWS) % 1
# Distance to the nearest joint, in units of one block's height.
edge = np.minimum(np.minimum(fx, 1 - fx) * ROWS / BLOCKS, np.minimum(fy, 1 - fy))
rough = tile_noise(N, 63, 1.1, low=6)
pits = np.clip((tile_noise(N, 64, 0.9, low=20) - 0.62) * 5, 0, 1)
face = np.clip((edge - 0.02 - rough * 0.035) / 0.07, 0, 1)
face = face * face * (3 - 2 * face)
index = (row.astype(int) % ROWS) * BLOCKS + col.astype(int) % BLOCKS
each = rng.random(ROWS * BLOCKS)[index]
strata = tile_noise(N, 65, 1.5, stretch=(2.6, 0.7))
height = face * (0.72 + each * 0.1) + strata * 0.1 * face + rough * 0.09 - pits * 0.06
tone = np.clip(0.28 + each * 0.3 + strata * 0.28 + rough * 0.2 - pits * 0.22, 0, 1)
moss = tile_noise(N, 66, 1.35, low=2)
moss = np.clip(moss * 0.8 + (1 - face) * 0.22 + tile_noise(N, 67, 0.8, low=16) * 0.14 - 0.07, 0, 1)
reset()
write(np.dstack([tone, 1 - face, moss]).astype(np.float32), "stone.webp", quality=88)
write(normal_map(height, 5).astype(np.float32), "stone-n.webp", quality=88)
