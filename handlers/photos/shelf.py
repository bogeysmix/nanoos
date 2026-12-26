"""Where photos are kept, in the data bucket.

  photos/<camera>/<year-month>/<stamp>.jpg         the whole picture. Anyone may see it: CloudFront serves it
  photos-small/<camera>/<year-month>/<stamp>.webp  a small copy, for lists and averages. Served the same way
  photos-hidden/<camera>/<year-month>/...          both files of a photo an admin has hidden. Never served
  photo-settings/*.json                            choices made in the console, and how collecting is going

A stamp is the time of the photo in UTC, 20261225T2010. The listing of a month is the only index there is, so nothing can
disagree with it. Hiding moves the files, so a hidden photo is gone from its address and not merely left out of a list.
"""
import io
import re
from datetime import datetime, timezone

from handlers.ingest import files as storage

FULL, SMALL, HIDDEN = "photos", "photos-small", "photos-hidden"
SETTINGS, STATUS, PAST = (f"photo-settings/{name}.json" for name in ("settings", "status", "past"))
STAMP = re.compile(r"\d{8}T\d{4}")
MONTH = re.compile(r"\d{4}-(0[1-9]|1[0-2])")
KEEP_FOR = "public, max-age=86400"  # a photo never changes, but an admin may hide it
SMALL_WIDTH = 640
STRIP_WIDTH = 1600   # a buoy's picture is six views side by side
DARK = 14            # of 255. Under this a picture shows nothing
CAPTION = 0.9        # a buoy's picture has a line of text under it, in the lowest tenth


def stamp_of(at):
    return at.astimezone(timezone.utc).strftime("%Y%m%dT%H%M")


def time_of(stamp):
    return datetime.strptime(stamp, "%Y%m%dT%H%M").replace(tzinfo=timezone.utc)


def month_of(stamp):
    return f"{stamp[:4]}-{stamp[4:6]}"


def full_key(camera, stamp):
    return f"{FULL}/{camera}/{month_of(stamp)}/{stamp}.jpg"


def small_key(camera, stamp):
    return f"{SMALL}/{camera}/{month_of(stamp)}/{stamp}.webp"


def hidden_keys(camera, stamp):
    folder = f"{HIDDEN}/{camera}/{month_of(stamp)}/{stamp}"
    return f"{folder}.jpg", f"{folder}.webp"


def _stamps(keys):
    return sorted({name.rsplit("/", 1)[1].split(".")[0] for name in keys})


def stamps(files, camera, month):
    """The photos of one month that anyone may see, oldest first."""
    return _stamps(files.list(f"{FULL}/{camera}/{month}/"))


def hidden(files, camera, month):
    return _stamps(files.list(f"{HIDDEN}/{camera}/{month}/"))


def months(files, camera):
    return files.folders(f"{FULL}/{camera}/")


def newest(files, camera):
    """The stamp of the newest photo anyone may see, or None."""
    for month in reversed(months(files, camera)):
        if found := stamps(files, camera, month):
            return found[-1]
    return None


def hours_held(files, camera, months_wanted):
    """Every hour that already has a photo, hidden ones included, so that a hidden photo is not fetched again."""
    return {stamp[:11] for month in months_wanted for stamp in (*stamps(files, camera, month), *hidden(files, camera, month))}


class Unusable(Exception):
    """The picture is broken."""


def save(files, camera, at, body, strip=False):
    """Keep one photo and its small copy. False, and nothing kept, when it was taken in the dark."""
    from PIL import Image, ImageStat

    try:
        picture = Image.open(io.BytesIO(body))
        kind, picture = picture.format, picture.convert("RGB")
    except (OSError, Image.DecompressionBombError) as err:
        raise Unusable(f"the picture could not be read: {err}") from err
    if kind != "JPEG":
        made = io.BytesIO()
        picture.save(made, "JPEG", quality=88)
        body = made.getvalue()
    if strip:
        picture = picture.crop((0, 0, picture.width, round(picture.height * CAPTION)))
    if ImageStat.Stat(picture.convert("L")).mean[0] < DARK:
        return False
    picture.thumbnail((STRIP_WIDTH if strip else SMALL_WIDTH, 1000))
    small = io.BytesIO()
    picture.save(small, "WEBP", quality=72)
    stamp = stamp_of(at)
    # The small one first: a photo is in the list once the full one is there.
    files.write(small_key(camera, stamp), small.getvalue(), "image/webp", cache=KEEP_FOR)
    files.write(full_key(camera, stamp), body, "image/jpeg", cache=KEEP_FOR)
    return True


def hide(files, camera, stamp):
    """False when there is no such photo."""
    return _move(files, zip((full_key(camera, stamp), small_key(camera, stamp)), hidden_keys(camera, stamp)))


def show_again(files, camera, stamp):
    return _move(files, zip(hidden_keys(camera, stamp), (full_key(camera, stamp), small_key(camera, stamp))))


def _move(files, pairs):
    found = False
    for old, new in pairs:
        body = files.read(old)
        if body is None:
            continue
        found = True
        files.write(new, body, "image/jpeg" if new.endswith(".jpg") else "image/webp", cache=KEEP_FOR)
        files.delete(old)
    return found


# ---------- Choices and progress ----------
def settings(files):
    return {"cameras": {}, "featured": [], **(storage.read_json(files, SETTINGS) or {})}


def choice(chosen, camera):
    """Whether photos are collected from a camera, and whether the public site lists it. Both unless an admin said no."""
    return {"collect": True, "listed": True, **chosen["cameras"].get(camera, {})}


def status(files):
    return storage.read_json(files, STATUS) or {}


def past(files):
    return storage.read_json(files, PAST)


def write(files, key, value):
    storage.write_json(files, key, value)
