"""Reading the one kind of GRIB2 message NOAA's wave model writes: a plain latitude and longitude grid, its land cells
left out by a bitmap, its values packed as a JPEG 2000 picture. Anything else is refused.
"""
import io
import struct

from PIL import Image


class GribError(Exception):
    """Not the kind of message described above."""


def _signed(raw):
    """GRIB writes a negative number as a sign bit and a size, not as two's complement."""
    return -(raw & 0x7FFF) if raw & 0x8000 else raw


def _sections(message):
    if len(message) < 20 or message[:4] != b"GRIB" or message[7] != 2 or message[-4:] != b"7777":
        raise GribError("not one whole GRIB2 message")
    at = 16
    while at < len(message) - 4:
        length, number = struct.unpack_from(">IB", message, at)
        if length < 5:
            raise GribError("a section has no length")
        yield number, message[at:at + length]
        at += length


def _picture(data):
    """The whole numbers in a JPEG 2000 codestream, whose header begins with the start and size markers."""
    if data[:4] != b"\xff\x4f\xff\x51":
        raise GribError("the values are not a JPEG 2000 picture")
    bits = (data[42] & 0x7F) + 1
    with Image.open(io.BytesIO(data)) as picture:
        if picture.mode not in ("L", "I;16"):
            raise GribError(f"unexpected picture mode {picture.mode}")
        spare = (8 if picture.mode == "L" else 16) - bits  # Pillow stretches the numbers to fill 8 or 16 bits
        raw = picture.tobytes()
    numbers = raw if spare + bits == 8 else struct.unpack(f"<{len(raw) // 2}H", raw)
    return [number >> spare for number in numbers]


def field(message):
    """{north, west, step, width, height, values}: row by row from the north, None where the model has no sea."""
    parts = dict(_sections(message))
    grid, packing, bitmap, data = parts[3], parts[5], parts[6], parts[7][5:]
    if struct.unpack_from(">H", grid, 12)[0] != 0 or grid[71] != 0:
        raise GribError("not a latitude and longitude grid that runs from the north west")
    if struct.unpack_from(">H", packing, 9)[0] != 40:
        raise GribError("not packed as JPEG 2000")
    width, height = struct.unpack_from(">II", grid, 30)
    north, west = (value / 1e6 for value in struct.unpack_from(">II", grid, 46))
    east = struct.unpack_from(">I", grid, 59)[0] / 1e6
    lowest, = struct.unpack_from(">f", packing, 11)
    twos, tens = (_signed(raw) for raw in struct.unpack_from(">HH", packing, 15))
    count, = struct.unpack_from(">I", packing, 5)

    numbers = _picture(data) if packing[19] else [0] * count  # no bits at all: every value is the lowest
    if len(numbers) != count:
        raise GribError(f"expected {count} values, got {len(numbers)}")
    values = iter([(lowest + number * 2 ** twos) / 10 ** tens for number in numbers])
    if bitmap[5] == 255:
        filled = list(values)
    elif bitmap[5] == 0:
        filled = [next(values) if bitmap[6 + i // 8] >> (7 - i % 8) & 1 else None for i in range(width * height)]
    else:
        raise GribError("the bitmap is in another message")
    return {"north": north, "west": west - 360 if west > 180 else west, "step": (east - west) / (width - 1),
            "width": width, "height": height, "values": filled}
