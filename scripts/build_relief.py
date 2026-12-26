"""Draw the lit sea floor behind the dashboards' flat map (admin-app/frame/relief.webp).

It is the public page's 3D coast seen from straight above: the same heights (public-app/src/coast/seafloor*.png, made by
scripts/build_seafloor.py, which says how the blocks lie) in the same colors as the shader in scene.ts. Run it again only when one of those changes:

    uv run --with pillow --with numpy python scripts/build_relief.py
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
BLOCKS = (("seafloor.png", 0, 0), ("seafloor-middle.png", 0, 959), ("seafloor-south.png", 294, 1428))  # first column and row
FADE = 34  # pixels. The picture ends softly, because the map around it goes further.


def mix(a, b, t):
    return a + (np.asarray(b) - a) * t[..., None]


def step(low, high, value):
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def main():
    blocks = [(np.asarray(Image.open(ROOT / "public-app/src/coast" / name).convert("RGB")).astype(float), x, y) for name, x, y in BLOCKS]
    size = max(y + len(b) for b, _, y in blocks), max(x + b.shape[1] for b, x, _ in blocks)
    high, known = np.zeros(size), np.zeros(size, np.uint8)
    for pixels, x, y in blocks:
        here = np.s_[y:y + len(pixels), x:x + pixels.shape[1]]
        high[here], known[here] = pixels[..., 0] * 256 + pixels[..., 1] - 8000, 255
    down, across = np.gradient(high)
    normal = np.stack([-across * 2, np.full_like(high, 620.0), -down * 2], -1)
    sun = np.array([-0.55, 0.75, -0.45])
    light = (normal / np.linalg.norm(normal, axis=-1, keepdims=True)) @ (sun / np.linalg.norm(sun))

    deep = np.maximum(-high, 0)
    sea = mix(np.full((*high.shape, 3), (0.20, 0.55, 0.66)), (0.09, 0.36, 0.50), step(0, 200, deep))
    sea = mix(sea, (0.05, 0.22, 0.35), step(200, 1500, deep))
    sea = mix(sea, (0.03, 0.12, 0.22), step(1500, 3500, deep)) * (0.25 + light)[..., None]
    # Land stays darker than in 3D: here it is the frame around the sea, and names are written on it.
    land = mix(np.full((*high.shape, 3), (0.20, 0.27, 0.31)), (0.44, 0.50, 0.52), step(0, 2200, high)) * (0.35 + 0.85 * light)[..., None]
    color = np.where((high > 0)[..., None], land, sea)

    tall, wide = high.shape
    # Blurred, the mask is a half at a straight edge and whole inside it. The border counts as an edge too.
    around = Image.fromarray(np.pad(known, FADE)).filter(ImageFilter.GaussianBlur(FADE / 2))
    edge = step(0.5, 1, np.asarray(around)[FADE:-FADE, FADE:-FADE] / 255)
    picture = np.dstack([np.clip(color, 0, 1), edge]) * 255
    out = ROOT / "admin-app/frame/relief.webp"
    Image.fromarray(picture.round().astype(np.uint8), "RGBA").save(out, quality=82, method=6)
    print(out.relative_to(ROOT), f"{wide}x{tall}", f"{out.stat().st_size / 1000:.0f} kB")


if __name__ == "__main__":
    main()
