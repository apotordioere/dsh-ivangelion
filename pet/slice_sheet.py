"""Slice the generated 4x2 action sheet into clean pixel sprites.

The sheet is drawn in one pass, so every cell already shares one scale and one
character. This script only does three things: cut the white page out, align all
frames on a common feet baseline, and turn the soft rendering into hard pixel art
(one shared palette, hard alpha, nearest-neighbour upscale).

Usage:
    python slice_sheet.py <sheet.png> <out_dir> [--scale 4] [--colors 24]
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

COLS, ROWS = 4, 2
FRAMES = ("idle", "blink", "thinking", "coding", "done", "error", "pat", "sleepy")
CANVAS_W, CANVAS_H = 300, 564


def cut_background(cell: Image.Image) -> Image.Image:
    """Flood the white page from the corners; keep everything enclosed by the outline."""
    rgba = cell.convert("RGBA")
    if rgba.getchannel("A").getextrema()[0] == 255:
        rgb = rgba.convert("RGB")
        w, h = rgb.size
        for seed in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)):
            try:
                ImageDraw.floodfill(rgb, seed, (255, 0, 255), thresh=30)
            except Exception:
                pass
        arr = np.array(rgb)
        mask = np.all(arr == np.array([255, 0, 255]), axis=-1)
        arr[mask] = (255, 255, 255)
        out = np.dstack([arr, np.where(mask, 0, 255).astype(np.uint8)])
        rgba = Image.fromarray(out, "RGBA")
    return rgba


def bbox_of(alpha: np.ndarray) -> tuple[int, int, int, int]:
    ys, xs = np.nonzero(alpha > 8)
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def bleed_and_resize(rgba: Image.Image, target_h: int) -> Image.Image:
    """Resize with premultiplied alpha so the outline keeps its own colour."""
    arr = np.asarray(rgba, dtype=np.float32)
    a = arr[..., 3:4] / 255.0
    premul = np.concatenate([arr[..., :3] * a, arr[..., 3:4]], axis=-1)

    w, h = rgba.size
    target_w = max(1, round(w * target_h / h))
    p = Image.fromarray(np.clip(premul, 0, 255).astype(np.uint8), "RGBA").resize(
        (target_w, target_h), Image.Resampling.LANCZOS
    )
    pa = np.asarray(p, dtype=np.float32)
    alpha = np.clip(pa[..., 3:4], 0, 255)
    safe = np.where(alpha > 1.0, alpha, 1.0)
    rgb = np.clip(pa[..., :3] * 255.0 / safe, 0, 255)
    out = np.concatenate([rgb, alpha], axis=-1)
    return Image.fromarray(out.astype(np.uint8), "RGBA")


def feet_anchor(alpha: np.ndarray) -> int:
    """Horizontal centre of the lowest 8% of the figure: stable across poses."""
    ys, xs = np.nonzero(alpha > 128)
    if len(ys) == 0:
        return alpha.shape[1] // 2
    cut = ys.max() - max(3, int((ys.max() - ys.min()) * 0.08))
    low = xs[ys >= cut]
    return int(low.mean()) if len(low) else int(xs.mean())


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("sheet", type=Path)
    ap.add_argument("out", type=Path)
    ap.add_argument("--scale", type=int, default=4)
    ap.add_argument("--colors", type=int, default=24)
    args = ap.parse_args()

    low_w, low_h = CANVAS_W // args.scale, CANVAS_H // args.scale
    margin = 3
    target_h = low_h - margin * 2

    sheet = Image.open(args.sheet).convert("RGBA")
    cw, ch = sheet.width // COLS, sheet.height // ROWS

    frames: dict[str, tuple[Image.Image, int]] = {}
    for index, name in enumerate(FRAMES):
        col, row = index % COLS, index // COLS
        cell = sheet.crop((col * cw, row * ch, (col + 1) * cw, (row + 1) * ch))
        cell = cut_background(cell)
        box = bbox_of(np.asarray(cell)[..., 3])
        figure = cell.crop(box)
        anchor = feet_anchor(np.asarray(figure)[..., 3])
        frames[name] = (figure, anchor)

    # Height first, then cap by the idle frame's own width so the standing pose
    # (and its tail) is never clipped. Wide action frames like `done` may lose a
    # few sparkle pixels at the edge; that is cheaper than shrinking every frame.
    idle_fig = frames["idle"][0]
    target_h = min(target_h, round((low_w - margin * 2) * idle_fig.height / idle_fig.width))
    factor = target_h / idle_fig.height

    placed: dict[str, Image.Image] = {}
    for name, (figure, anchor) in frames.items():
        h = max(1, round(figure.height * factor))
        small = bleed_and_resize(figure, h)
        anchor_low = round(anchor * small.width / figure.width)
        canvas = Image.new("RGBA", (low_w, low_h), (0, 0, 0, 0))
        x = (low_w // 2) - anchor_low
        y = low_h - margin - small.height
        # Clamp instead of cropping: a tail must never lose its tip.
        x = min(max(margin, x), max(margin, low_w - margin - small.width))
        canvas.alpha_composite(small, (x, max(0, y)))
        placed[name] = canvas

    # One shared palette for every frame, so idle/blink do not shift in colour.
    strip = Image.new("RGBA", (low_w * len(FRAMES), low_h), (0, 0, 0, 0))
    for i, name in enumerate(FRAMES):
        strip.alpha_composite(placed[name], (i * low_w, 0))

    arr = np.asarray(strip)
    alpha = arr[..., 3]
    palette_src = strip.convert("RGB").quantize(colors=args.colors, method=Image.Quantize.MEDIANCUT)
    quant = np.asarray(palette_src.convert("RGB")).astype(np.uint8)
    hard = np.where(alpha >= 110, 255, 0).astype(np.uint8)
    composed = np.dstack([quant, hard])

    args.out.mkdir(parents=True, exist_ok=True)
    for i, name in enumerate(FRAMES):
        tile = composed[:, i * low_w : (i + 1) * low_w]
        sprite = Image.fromarray(tile, "RGBA").resize(
            (CANVAS_W, CANVAS_H), Image.Resampling.NEAREST
        )
        sprite.save(args.out / f"{name}.png")
        print(f"{name}: low={low_w}x{low_h} -> {sprite.size}")


if __name__ == "__main__":
    main()
