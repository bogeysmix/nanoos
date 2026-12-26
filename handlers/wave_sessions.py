"""Recorded wave tracking: visitors help collect what the beach cameras see.

The tracing happens in the browser (public-app/src/cameras/waves/). While a session runs at a camera, one of the browsers
on that camera's page sends what it found every few seconds. We keep those numbers, and we fetch the video ourselves,
from the camera's own stream. The console replays that video with the tracing on it.

THE RULES. Each is held by handlers/tests/test_wave_sessions.py.
1. ONE SESSION A CAMERA, half an hour at most, and only while the camera is live.
2. ONE BROWSER SENDS AT A TIME, the lead. When it goes quiet the next one that asks takes over. When nobody is left, the
   session is over. Nothing has to be sent to end it.
3. A VISITOR SENDS NUMBERS AND NOTHING ELSE. Numbers have limits (WaveBeat) and come at most every SOONEST seconds. No
   text, picture or video from a visitor is stored, and nothing about the visitor. The numbers are still a stranger's word:
   the console can trace the kept video again to check them.
4. VIDEO IS COUNTED. FILMS_A_DAY sessions a camera a day are filmed; further ones keep numbers only. Storage deletes
   the video after a while (serverless.yml, wave-video-is-large) and keeps the numbers.
5. ONLY ADMINS SEE OR REMOVE SESSIONS. The public learns only which cameras have one running, and until when.

  waves/<session>/<message>.json                  the numbers one message brought
  wave-video/<session>/start.mp4                  what every piece of video needs before it
  wave-video/<session>/<time>-<length>.m4s        one piece, by when it was filmed and how long it is, in milliseconds
"""
import re
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

from handlers.admin_router import router
from handlers.cameras import CAMERAS
from handlers.common.audit import record
from handlers.common.auth import ADMINS
from handlers.common.http import HttpError
from handlers.common.models import WaveSessionList, WaveSessionView
from handlers.common.store import Conflict, new_sortable_id
from handlers.ingest.fetch import USER_AGENT
from handlers.ingest.files import get_files, read_json, write_json
from handlers.photos.beach import LENGTH, TIME

LONGEST = timedelta(minutes=30)
SOONEST = 8  # seconds between two messages that count. The page sends every 15
QUIET = 35  # seconds after which another browser may take over
OVER = 80  # seconds after which a session nobody sends to is over
LIVE = timedelta(minutes=3)
FILMS_A_DAY = 8
PIECES_AT_ONCE = 5
PIECE_BYTES = 8_000_000
WATCH_SECONDS = 4 * 3600
BEACHES = {camera["id"]: camera for camera in CAMERAS}


def _now():
    return datetime.now(timezone.utc)


def _iso(at):
    return at.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _time(text):
    return datetime.fromisoformat(re.sub(r"([+-]\d\d)(\d\d)$", r"\1:\2", text.strip()).replace("Z", "+00:00"))


def _since(text, now):
    return (now - _time(text)).total_seconds()


# ---------- The camera's own stream ----------
def fetch(url):
    """One quick try: a visitor is waiting, and a piece that was missed is still there at the next message."""
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": USER_AGENT}), timeout=6) as answer:
        body = answer.read(PIECE_BYTES + 1)
    if len(body) > PIECE_BYTES:
        raise OSError("that is not a piece of video")
    return body


def pieces(camera):
    """([(address, when filmed, seconds)...], address of the start) as the camera's stream lists them now."""
    address = camera["stream"]
    playlist = fetch(address).decode("utf-8", "replace")
    if LENGTH not in playlist:  # a list of picture sizes: the first is the one to follow
        choice = next((line for line in playlist.splitlines() if line and not line.startswith("#")), None)
        if not choice:
            return [], None
        address = urllib.parse.urljoin(address, choice)
        playlist = fetch(address).decode("utf-8", "replace")
    found, start, at, length = [], None, None, 0.0
    for line in playlist.splitlines():
        if line.startswith("#EXT-X-MAP:"):
            named = re.search(r'URI="([^"]+)"', line)
            start = named and urllib.parse.urljoin(address, named[1])
        elif line.startswith(TIME):
            at = _time(line[len(TIME):])
        elif line.startswith(LENGTH):
            length = float(line[len(LENGTH):].split(",")[0])
        elif line and not line.startswith("#") and at:
            found.append((urllib.parse.urljoin(address, line), at, length))
            at += timedelta(seconds=length)
    return found, start


def _film(files, slot, camera):
    """Keep the pieces that came since the last message. The time in the newest one kept."""
    found, start = pieces(camera)
    folder, kept = f"wave-video/{slot['sessionId']}/", slot.get("filmedTo")
    fresh = [piece for piece in found if not kept or piece[1] > _time(kept)][-PIECES_AT_ONCE:]
    if start and fresh and not kept:
        files.write(f"{folder}start.mp4", fetch(start), "video/mp4")
    for address, at, length in fresh:
        files.write(f"{folder}{int(at.timestamp() * 1000)}-{round(length * 1000)}.m4s", fetch(address), "video/mp4")
        kept = _iso(at)
    return kept


# ---------- What visitors' pages ask and say (their addresses are in handlers/public_api.py) ----------
def _running(slot, now):
    return bool(slot) and now < _time(slot["endsAt"]) and _since(slot["beatAt"], now) < OVER


def _told(slot):
    return {name: slot[name] for name in ("camera", "startedAt", "endsAt")}


def running(store):
    now = _now()
    return [_told(slot) for slot in store.all("slots") if _running(slot, now)]


def _begin(store, camera, before, who, now):
    try:
        newest = max((at for _, at, _ in pieces(camera)[0]), default=None)
    except (OSError, ValueError):
        newest = None
    if not newest or now - newest > LIVE:
        raise HttpError(409, "This camera is not live right now, so there is nothing to record.")
    day = now.strftime("%Y-%m-%d")
    films = before["films"] if before and before["day"] == day else 0
    filmed = films < FILMS_A_DAY
    slot = {"camera": camera["id"], "revision": before["revision"] + 1 if before else 1, "sessionId": new_sortable_id(),
            "startedAt": _iso(now), "endsAt": _iso(now + LONGEST), "lead": who, "beatAt": _iso(now), "filmed": filmed,
            "helpers": 1, "messages": 0, "day": day, "films": films + filmed}
    store.replace("slots", slot, before["revision"] if before else None)
    store.put("waves", {"sessionId": slot["sessionId"], "camera": camera["id"], "cameraName": camera["name"], "filmed": filmed,
                        "startedAt": slot["startedAt"], "endsAt": slot["endsAt"], "savedAt": slot["startedAt"]})
    return slot


def _keep(store, slot, camera, readings, now):
    """The numbers first, then the video. A camera that does not answer costs a few seconds of video, not the numbers."""
    files, elapsed = get_files(), _since(slot["startedAt"], now)
    changed = {**slot, "revision": slot["revision"] + 1, "beatAt": _iso(now), "messages": slot["messages"] + 1}
    store.replace("slots", changed, slot["revision"])  # so of two messages at once only one goes on

    def placed(rows, **more):
        return [{**{name: value for name, value in row.items() if name != "ago"}, "second": round(max(0, elapsed - row["ago"]), 1),
                 **{name: make(row) for name, make in more.items()}} for row in rows]

    write_json(files, f"waves/{slot['sessionId']}/{changed['messages']:04d}.json", {
        "waves": placed(readings["waves"], id=lambda row: f"{slot['helpers']}-{row['id']}"), "samples": placed(readings["samples"])})
    session = store.get("waves", slot["sessionId"])
    if session:  # it may have been removed while it ran
        store.put("waves", {**session, "savedAt": _iso(now), "helpers": slot["helpers"], "summary": readings["summary"]})
    if slot["filmed"] and session:
        try:
            filmed_to = _film(files, slot, camera)
        except (OSError, ValueError) as err:
            print(f"no video from {camera['id']}: {err}")
            return
        if filmed_to != slot.get("filmedTo"):
            store.replace("slots", {**changed, "revision": changed["revision"] + 1, "filmedTo": filmed_to}, changed["revision"])


def beat(store, camera_id, body):
    camera, who, now = BEACHES.get(camera_id), body["who"], _now()
    if not camera:
        raise HttpError(404, "There is no such beach camera.")
    slot = store.get("slots", camera["id"])
    try:
        if not _running(slot, now):
            if not body.get("start"):
                return {"session": None, "lead": False}
            return {"session": _told(_begin(store, camera, slot, who, now)), "lead": True}
        if slot["lead"] != who:
            if _since(slot["beatAt"], now) < QUIET:
                return {"session": _told(slot), "lead": False}
            store.replace("slots", {**slot, "revision": slot["revision"] + 1, "lead": who, "beatAt": _iso(now),
                                    "helpers": slot["helpers"] + 1}, slot["revision"])
        elif body.get("readings") and _since(slot["beatAt"], now) >= SOONEST:
            _keep(store, slot, camera, body["readings"], now)
        return {"session": _told(slot), "lead": True}
    except Conflict:  # somebody else was a moment earlier: the next message sorts it out
        latest = store.get("slots", camera["id"])
        return {"session": _told(latest), "lead": latest["lead"] == who}


# ---------- The console ----------
def _row(session, now):
    running_ = now < _time(session["endsAt"]) and _since(session["savedAt"], now) < OVER
    return {"helpers": 1, "summary": {}, "filmed": False, **session, "running": running_, "seconds": max(0, (_time(session["savedAt"]) - _time(session["startedAt"])).total_seconds())}


def _find(store, session_id):
    session = store.get("waves", session_id)
    if not session:
        raise HttpError(404, "There is no such session.")
    return session


@router.route("GET", "/admin/wave-sessions", ADMINS, returns=WaveSessionList)
def list_sessions(_principal, store, _params, _body, _query):
    """Every recorded session, newest first."""
    now = _now()
    return {"sessions": [_row(session, now) for session in sorted(store.all("waves"), key=lambda row: row["startedAt"], reverse=True)]}


def _playlist(files, session):
    """The kept video as an HLS playlist, and its length. Pieces that were missed are marked, so the player goes on."""
    folder = f"wave-video/{session['sessionId']}/"
    keys = files.list(folder)
    found = sorted((int(at), int(length), key) for key in keys for at, length in re.findall(r"/(\d+)-(\d+)\.m4s$", key))
    if not found:
        return None, 0

    def link(key):
        return files.link(key, WATCH_SECONDS, inline=True)

    lines = ["#EXTM3U", "#EXT-X-VERSION:7", f"#EXT-X-TARGETDURATION:{max(length for _, length, _ in found) // 1000 + 1}", "#EXT-X-PLAYLIST-TYPE:VOD"]
    if f"{folder}start.mp4" in keys:
        lines.append(f'#EXT-X-MAP:URI="{link(f"{folder}start.mp4")}"')
    expected = None
    for at, length, key in found:
        if expected is not None and at - expected > 1500:
            lines.append("#EXT-X-DISCONTINUITY")
        expected = at + length
        lines += [f"#EXT-X-PROGRAM-DATE-TIME:{_iso(datetime.fromtimestamp(at / 1000, timezone.utc))}", f"{LENGTH}{length / 1000:.3f},", link(key)]
    return "\n".join([*lines, "#EXT-X-ENDLIST", ""]), sum(length for _, length, _ in found) / 1000


@router.route("GET", "/admin/wave-sessions/{session}", ADMINS, returns=WaveSessionView)
def one_session(_principal, store, params, _body, _query):
    """Everything one session holds, with its video if that is still kept."""
    session, files = _find(store, params["session"]), get_files()
    waves, samples = {}, []
    for key in files.list(f"waves/{session['sessionId']}/"):
        part = read_json(files, key)
        waves.update({wave["id"]: wave for wave in part["waves"]})  # a wave is sent again when more is known about it
        samples += part["samples"]
    playlist, seconds = _playlist(files, session)
    return {"session": _row(session, _now()), "waves": sorted(waves.values(), key=lambda wave: wave["second"]),
            "samples": sorted(samples, key=lambda sample: sample["second"]), "playlist": playlist, "videoSeconds": seconds}


@router.route("POST", "/admin/wave-sessions/{session}/removal", ADMINS)
def remove_session(principal, store, params, _body, _query):
    """Delete a session with its numbers and video, for good."""
    session, files = _find(store, params["session"]), get_files()
    store.delete("waves", session["sessionId"])
    for folder in ("waves", "wave-video"):
        for key in files.list(f"{folder}/{session['sessionId']}/"):
            files.delete(key)
    record(store, principal, "waves.remove", session["sessionId"], {"camera": session["camera"], "startedAt": session["startedAt"]})
    return {"removed": True}
