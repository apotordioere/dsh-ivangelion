"""Slice generated action sheets into clean, aligned pixel sprites.

Each sheet is drawn in one pass, so every cell inside a sheet already shares one
scale and one character. This script does three things: cut the white page out,
align frames on a common feet baseline, and turn the soft rendering into hard
pixel art (one shared palette across ALL sheets, hard alpha, nearest-neighbour).

Usage:
    python slice_sheet.py <out_dir> --sheet A.png=idle,blink,... --sheet B.png=reading,...

All frames from all sheets share one palette so an idle frame and an activity
frame never shift in colour when they swap.
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

CANVAS_W, CANVAS_H = 300, 564


def parse_sheet(value: str) -> tuple[Path, list[str]]:
    path, _, names = value.partition("=")
    if not names:
        raise argparse.ArgumentTypeError("expected PATH=name1,name2,...")
    return Path(path), [n.strip() for n in names.split(",") if n.strip()]


def cut_background(cell: Image.Image) -> Image.Image:
    """Flood the white page from the corners; keep everything inside the outline."""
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
        rgba = Image.fromarray(
            np.dstack([arr, np.where(mask, 0, 255).astype(np.uint8)]), "RGBA"
        )
    return rgba


def bbox_of(alpha: np.ndarray) -> tuple[int, int, int, int]:
    ys, xs = np.nonzero(alpha > 8)
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def drop_slivers(rgba: Image.Image, keep_ratio: float = 0.02) -> Image.Image:
    """Erase detached specks: a hand from the neighbouring cell often bleeds in."""
    arr = np.asarray(rgba).copy()
    alpha = arr[..., 3] > 40
    h, w = alpha.shape
    label = np.zeros((h, w), dtype=np.int32)
    sizes: list[int] = [0]
    for y in range(h):
        row = alpha[y]
        for x in range(w):
            if not row[x] or label[y, x]:
                continue
            stack = [(y, x)]
            label[y, x] = len(sizes)
            count = 0
            while stack:
                cy, cx = stack.pop()
                count += 1
                for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                    if 0 <= ny < h and 0 <= nx < w and alpha[ny, nx] and not label[ny, nx]:
                        label[ny, nx] = label[cy, cx]
                        stack.append((ny, nx))
            sizes.append(count)
    if len(sizes) <= 2:
        return rgba
    limit = max(sizes) * keep_ratio
    keep = {i for i, s in enumerate(sizes) if s >= limit}
    mask = np.isin(label, list(keep))
    arr[..., 3] = np.where(mask, arr[..., 3], 0)
    return Image.fromarray(arr, "RGBA")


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
    return Image.fromarray(
        np.concatenate([rgb, alpha], axis=-1).astype(np.uint8), "RGBA"
    )


def feet_anchor(alpha: np.ndarray) -> int:
    """Centre of the lowest 8% of the figure: stable across poses."""
    ys, xs = np.nonzero(alpha > 128)
    if len(ys) == 0:
        return alpha.shape[1] // 2
    cut = ys.max() - max(3, int((ys.max() - ys.min()) * 0.08))
    low = xs[ys >= cut]
    return int(low.mean()) if len(low) else int(xs.mean())


def head_width(rgba: Image.Image) -> int:
    """Width of the crown band: the size the eye actually reads as "the character"."""
    alpha = np.asarray(rgba)[..., 3]
    ys, _ = np.nonzero(alpha > 8)
    top, bottom = int(ys.min()), int(ys.max())
    band = alpha[top + int((bottom - top) * 0.08) : top + int((bottom - top) * 0.12) + 4] > 8
    cols = np.nonzero(band.any(axis=0))[0]
    return int(cols.max() - cols.min() + 1) if len(cols) else 1


def head_span(rgba: Image.Image) -> tuple[int, int]:
    """Head height (crown to neck) in pixels, with its width.

    Each sheet is drawn independently, so figures come out a few percent apart
    in body length even at the same crown width. Matching the head *height*
    keeps the whole character the same apparent size when frames swap.
    """
    alpha = np.asarray(rgba)[..., 3]
    ys, _ = np.nonzero(alpha > 8)
    top, bottom = int(ys.min()), int(ys.max())
    widths = []
    for y in range(top, bottom + 1):
        cols = np.nonzero(alpha[y] > 8)[0]
        widths.append(int(cols.max() - cols.min() + 1) if len(cols) else 0)
    if not widths:
        return 1, 1
    crown = max(widths[: max(1, len(widths) // 3)])
    head_h = 0
    for w in widths[: len(widths) // 2]:
        if w >= crown * 0.62:
            head_h += 1
        else:
            break
    return max(1, head_h), crown


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("out", type=Path)
    ap.add_argument("--sheet", action="append", required=True, type=parse_sheet,
                    metavar="PATH=name1,name2,...")
    ap.add_argument("--scale", type=int, default=4)
    ap.add_argument("--colors", type=int, default=28)
    ap.add_argument("--baseline", default="idle", help="standing frame that defines the scale")
    args = ap.parse_args()

    low_w, low_h = CANVAS_W // args.scale, CANVAS_H // args.scale
    margin = 3
    raw_h = low_h - margin * 2

    limit_h = raw_h

    frames: dict[str, tuple[Image.Image, int, float]] = {}
    head_target = 0.0
    for sheet_path, names in args.sheet:
        sheet = Image.open(sheet_path).convert("RGBA")
        cols = 4
        rows = max(1, (len(names) + cols - 1) // cols)
        cw, ch = sheet.width // cols, sheet.height // rows
        sheet_frames: dict[str, tuple[Image.Image, int]] = {}
        for index, name in enumerate(names):
            col, row = index % cols, index // cols
            cell = sheet.crop((col * cw, row * ch, (col + 1) * cw, (row + 1) * ch))
            cut = drop_slivers(cut_background(cell))
            figure = cut.crop(bbox_of(np.asarray(cut)[..., 3]))
            sheet_frames[name] = (figure, feet_anchor(np.asarray(figure)[..., 3]))

        # One scale per sheet, taken from a plain standing frame: normalising each
        # pose by its own bbox height would shrink the body whenever an arm goes up.
        ref_name = next(
            (n for n in names if n in (args.baseline, "reading_look", "idle")), names[0]
        )
        ref = sheet_frames[ref_name][0]
        ref_head, _ = head_span(ref)
        if head_target == 0:
            # First sheet defines the look: fit it by height, then keep its head size.
            factor = min(limit_h / ref.height, (low_w - margin * 2) / ref.width)
            head_target = ref_head * factor
        else:
            # Later sheets are scaled by head height so the character reads the
            # same size in every frame, whatever its body length came out as.
            factor = head_target / ref_head
            factor = min(factor, limit_h / ref.height, (low_w - margin * 2) / ref.width)
        for name, (figure, anchor) in sheet_frames.items():
            frames[name] = (figure, anchor, factor)

    placed: dict[str, Image.Image] = {}
    for name, (figure, anchor, factor) in frames.items():
        h = max(1, round(figure.height * factor))
        small = bleed_and_resize(figure, h)
        anchor_low = round(anchor * small.width / figure.width)
        canvas = Image.new("RGBA", (low_w, low_h), (0, 0, 0, 0))
        x = (low_w // 2) - anchor_low
        y = low_h - margin - small.height
        # Clamp, never crop: a tail must not lose its tip.
        x = min(max(margin, x), max(margin, low_w - margin - small.width))
        canvas.alpha_composite(small, (x, max(0, y)))
        placed[name] = canvas

    order = list(placed)
    strip = Image.new("RGBA", (low_w * len(order), low_h), (0, 0, 0, 0))
    for i, name in enumerate(order):
        strip.alpha_composite(placed[name], (i * low_w, 0))

    arr = np.asarray(strip)
    alpha = arr[..., 3]
    quant = np.asarray(
        strip.convert("RGB")
        .quantize(colors=args.colors, method=Image.Quantize.MEDIANCUT)
        .convert("RGB")
    ).astype(np.uint8)
    hard = np.where(alpha >= 110, 255, 0).astype(np.uint8)
    composed = np.dstack([quant, hard])

    args.out.mkdir(parents=True, exist_ok=True)
    for i, name in enumerate(order):
        tile = composed[:, i * low_w : (i + 1) * low_w]
        sprite = Image.fromarray(tile, "RGBA").resize(
            (CANVAS_W, CANVAS_H), Image.Resampling.NEAREST
        )
        sprite.save(args.out / f"{name}.png")
    print(f"wrote {len(order)} frames to {args.out}: {' '.join(order)}")


if __name__ == "__main__":
    main()
