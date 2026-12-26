"""Makes public-app/src/coast/seafloor*.png, the height of the land and seafloor under the 3D coast.

The seafloor does not change, so this is run by hand and its output is committed. It needs numpy and Pillow,
which nothing else here uses:

    pip install numpy pillow && python scripts/build_seafloor.py

Source: the Terrain Tiles open data set on AWS (https://registry.opendata.aws/terrain-tiles/), which off this
coast is NOAA's ETOPO1. Height in metres is red * 256 + green - 8000. public-app/src/coast/geo.ts holds the
same bounds: change both together.
"""
import io
import math
import pathlib
import urllib.request

import numpy as np
from PIL import Image

# The coast is cut into three blocks that share their edges, all on one grid, so the ground meets where they touch.
# Each is (file, first column, columns, first row, rows), counted from 128 W, 49.4 N.
WEST, NORTH = -128.0, 49.4
LON, LAT = 6.2 / 479, 9.0 / 959  # degrees between columns and between rows
BLOCKS = (
    ("seafloor.png", 0, 480, 0, 960),
    ("seafloor-middle.png", 0, 558, 959, 470),
    ("seafloor-south.png", 294, 557, 1428, 534),
)
ZOOM, TILE = 7, 256
URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
OUT = pathlib.Path(__file__).parent.parent / "public-app/src/coast"
SIZE = TILE * 2 ** ZOOM


def heights(lon, lat):
    lat = np.radians(lat)
    px = (lon + 180) / 360 * SIZE - 0.5
    py = (1 - np.arcsinh(np.tan(lat)) / math.pi) / 2 * SIZE - 0.5
    x0, x1, y0, y1 = int(px[0] // TILE), int((px[-1] + 1) // TILE), int(py[0] // TILE), int((py[-1] + 1) // TILE)

    mosaic = np.zeros(((y1 - y0 + 1) * TILE, (x1 - x0 + 1) * TILE), np.float32)
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            with urllib.request.urlopen(URL.format(z=ZOOM, x=x, y=y), timeout=60) as answer:
                r, g, b = np.moveaxis(np.asarray(Image.open(io.BytesIO(answer.read())).convert("RGB"), np.float32), 2, 0)
            mosaic[(y - y0) * TILE:(y - y0 + 1) * TILE, (x - x0) * TILE:(x - x0 + 1) * TILE] = r * 256 + g + b / 256 - 32768

    # Bilinear, from the tiles' Mercator grid to an even grid of degrees.
    px, py = px - x0 * TILE, py - y0 * TILE
    ix, iy = px.astype(int), py.astype(int)
    fx, fy = (px - ix)[None, :], (py - iy)[:, None]
    at = lambda dy, dx: mosaic[np.ix_(iy + dy, ix + dx)]
    return (at(0, 0) * (1 - fx) + at(0, 1) * fx) * (1 - fy) + (at(1, 0) * (1 - fx) + at(1, 1) * fx) * fy


for name, column, columns, row, rows in BLOCKS:
    lon = WEST + (column + np.arange(columns)) * LON
    lat = NORTH - (row + np.arange(rows)) * LAT
    height = heights(lon, lat)
    # Coarser steps where nobody can see the difference, which halves the file.
    step = np.select([np.abs(height) < 60, np.abs(height) < 400], [1, 4], 16)
    code = (np.round(height / step) * step + 8000).astype(np.uint16)
    Image.fromarray(np.dstack([code >> 8, code & 255, np.zeros_like(code)]).astype(np.uint8)).save(OUT / name, optimize=True)
    print(name, f"{lon[0]:.4f} to {lon[-1]:.4f}, {lat[0]:.4f} to {lat[-1]:.4f}", (OUT / name).stat().st_size, "bytes")
