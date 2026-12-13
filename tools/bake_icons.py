"""Bakes the picked icons into one texture for the ASCII renderer.

Each icon gets a 256 px tile (the 200 px source, one to one, with a margin).
  red          signed distance to the outline, +-16 px, positive inside
  green, blue  the direction the outline runs, as a doubled angle (y up),
               scaled by how sure that direction is

    python tools/bake_icons.py        (needs numpy, scipy, Pillow)
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "reference" / "noun-y2k" / "picked"
OUT = ROOT / "assets" / "icons" / "y2k.png"

# tile order; the renderer refers to icons by this index. Numbers are Noun
# Project ids; "crossed-orbits" was drawn for this site.
ICONS = [
    7603769, 6513903, 6247825, 6901126, 6901136, 6247820, 6247794, 6645110, 7113382,
    6729218, 6901140, 6764528, "crossed-orbits", 6913815, 7086183, 6764486, 7136203,
]
COLS, ROWS, TILE, SRC, UP, RANGE = 5, 4, 256, 200, 4, 16.0


def bake(path):
    alpha = Image.open(path).convert("RGBA").getchannel("A")
    big = np.zeros((TILE * UP, TILE * UP), np.float32)
    pad = (TILE - SRC) * UP // 2
    up = np.asarray(alpha.resize((SRC * UP, SRC * UP), Image.BICUBIC), np.float32) / 255.0
    big[pad:pad + SRC * UP, pad:pad + SRC * UP] = up
    inside = big > 0.42

    dist = (ndi.distance_transform_edt(inside) - ndi.distance_transform_edt(~inside)) / UP
    dist = ndi.gaussian_filter(dist, UP * 0.35)

    # which way the outline runs: the structure tensor of the softened shape
    soft = ndi.gaussian_filter(big, UP * 0.6)
    gx = ndi.sobel(soft, axis=1)
    gy = -ndi.sobel(soft, axis=0)  # y up
    blur = UP * 1.4
    jxx, jyy, jxy = (ndi.gaussian_filter(v, blur) for v in (gx * gx, gy * gy, gx * gy))
    # the gradient's doubled angle is (jxx - jyy, 2 jxy); the outline is at a right angle
    c2, s2 = -(jxx - jyy), -2.0 * jxy
    sure = np.sqrt(c2 * c2 + s2 * s2) / (jxx + jyy + 1e-9)
    near = np.clip((jxx + jyy) / ((jxx + jyy).max() * 0.002 + 1e-9), 0, 1)
    norm = np.sqrt(c2 * c2 + s2 * s2) + 1e-9
    c2, s2 = c2 / norm * sure * near, s2 / norm * sure * near

    def small(a):
        return a.reshape(TILE, UP, TILE, UP).mean(axis=(1, 3))

    tile = np.zeros((TILE, TILE, 3), np.float32)
    tile[..., 0] = np.clip(small(dist) / RANGE, -1, 1) * 0.5 + 0.5
    tile[..., 1] = small(c2) * 0.5 + 0.5
    tile[..., 2] = small(s2) * 0.5 + 0.5
    return tile, small(inside.astype(np.float32))


def main():
    sheet = np.zeros((ROWS * TILE, COLS * TILE, 3), np.float32)
    sheet[..., 1:] = 0.5
    for i, icon in enumerate(ICONS):
        tile, cover = bake(SOURCE / f"{icon}.png")
        r, c = divmod(i, COLS)
        sheet[r * TILE:(r + 1) * TILE, c * TILE:(c + 1) * TILE] = tile
        ys, xs = np.nonzero(cover > 0.5)
        box = (xs.min() / TILE, 1 - (ys.max() + 1) / TILE, (xs.max() + 1) / TILE, 1 - ys.min() / TILE)
        note = ""
        if "--hole" in sys.argv:
            # the largest empty region enclosed by the shape, as u, v (v up) in the tile
            labels, n = ndi.label(cover < 0.5)
            edge = set(np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]])))
            sizes = [(np.sum(labels == k), k) for k in range(1, n + 1) if k not in edge]
            if sizes:
                hy, hx = np.nonzero(labels == max(sizes)[1])
                note = "  hole %.4f %.4f %.4f %.4f" % (hx.min() / TILE, 1 - (hy.max() + 1) / TILE, (hx.max() + 1) / TILE, 1 - hy.min() / TILE)
        print(f"{i:2d} {icon!s:>14}  box %.3f %.3f %.3f %.3f{note}" % box)
    Image.fromarray((np.clip(sheet, 0, 1) * 255 + 0.5).astype(np.uint8), "RGB").save(OUT, optimize=True)
    print(OUT, OUT.stat().st_size, "bytes")


main()
