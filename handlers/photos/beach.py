"""A still from a beach camera's live video.

A camera that has stopped still answers, and hands out its last seconds of video as if nothing were wrong. The time
written in the playlist says when the video was filmed, and nothing else does.
"""
import io
import re
import urllib.parse
from datetime import datetime, timedelta

from handlers.ingest.fetch import SourceError, get

FRESH = timedelta(minutes=20)
TIME, LENGTH = "#EXT-X-PROGRAM-DATE-TIME:", "#EXTINF:"


def newest_piece(playlist):
    """(address, when it was filmed) of the last piece of video, and the address of the part that starts every piece."""
    at, length, last, start = None, 0.0, None, None
    for line in playlist.splitlines():
        if line.startswith("#EXT-X-MAP:"):
            found = re.search(r'URI="([^"]+)"', line)
            start = found and found[1]
        elif line.startswith(TIME):
            at = datetime.fromisoformat(re.sub(r"([+-]\d\d)(\d\d)$", r"\1:\2", line[len(TIME):].strip()).replace("Z", "+00:00"))
        elif line.startswith(LENGTH):
            length = float(line[len(LENGTH):].split(",")[0])
        elif line and not line.startswith("#"):
            last = (line, at)
            at = at and at + timedelta(seconds=length)
    return last, start


def first_frame(video):
    """The first picture in a piece of video, as a JPEG."""
    import av  # only in the photo collector's Lambda

    try:
        with av.open(io.BytesIO(video)) as opened:
            picture = next(opened.decode(video=0)).to_image()
    except (av.error.FFmpegError, StopIteration, IndexError) as err:
        raise SourceError(f"the video could not be read: {err}") from err
    made = io.BytesIO()
    picture.save(made, "JPEG", quality=85, progressive=True, optimize=True)
    return made.getvalue()


def take(camera, now, fetch=get):
    """(when, JPEG), or (when, None) if the newest video is old: the camera is down, or it is night there."""
    address = camera["stream"]
    playlist = fetch(address).decode("utf-8", "replace")
    if LENGTH not in playlist:  # a list of picture sizes: the first is the one to follow
        choice = next((line for line in playlist.splitlines() if line and not line.startswith("#")), None)
        if not choice:
            raise SourceError("the camera's playlist is empty")
        address = urllib.parse.urljoin(address, choice)
        playlist = fetch(address).decode("utf-8", "replace")
    last, start = newest_piece(playlist)
    if not last or not last[1]:
        raise SourceError("the camera's video does not say when it was filmed")
    piece, at = last
    if now - at > FRESH:
        return at, None
    video = (fetch(urllib.parse.urljoin(address, start)) if start else b"") + fetch(urllib.parse.urljoin(address, piece))
    return at, first_frame(video)
