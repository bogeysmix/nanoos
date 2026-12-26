"""The photos the cameras have taken: what the public site may ask for, and what the console can change.

Collecting them is handlers/photos/. The pictures themselves never pass through here: CloudFront serves them straight
from the bucket, at the address in `url`.
"""
import uuid
from datetime import datetime, timezone

from handlers.admin_router import router
from handlers.cameras import CAMERAS, EVERY_CAMERA
from handlers.common.audit import record
from handlers.common.auth import ADMINS
from handlers.common.http import HttpError
from handlers.common.models import CameraDesk, CameraPatch, ComparisonList, MonthForAdmins, NewComparison, PhotosToHide, WebcoosToken
from handlers.common.store import now_iso
from handlers.ingest.files import get_files
from handlers.ingest.timebins import iso, parse
from handlers.photos import past, shelf

COMPARISONS_AT_MOST = 24


# ---------- What the public site shows ----------
def _photo(camera, stamp):
    return {"at": iso(shelf.time_of(stamp)), "url": f"/{shelf.full_key(camera, stamp)}", "small": f"/{shelf.small_key(camera, stamp)}"}


def _with_newest(camera, status):
    newest = status.get(camera["id"], {}).get("newest")
    return {**camera, "photo": _photo(camera["id"], newest) if newest else None}


def listed(files):
    """A buoy is only listed once it has sent a picture. A beach camera also has its video."""
    chosen, status = shelf.settings(files), shelf.status(files)
    cameras = [_with_newest(camera, status) for camera in EVERY_CAMERA.values() if shelf.choice(chosen, camera["id"])["listed"]]
    return [camera for camera in cameras if camera["photo"] or camera["kind"] == "beach"]


def _listed(files, camera_id):
    found = next((camera for camera in listed(files) if camera["id"] == camera_id), None)
    if not found:
        raise HttpError(404, "There is no such camera.")
    return found


def _month(text):
    if not shelf.MONTH.fullmatch(text):
        raise HttpError(400, "A month is written like 2026-12.")
    return text


def months(files, camera_id):
    return {"camera": _listed(files, camera_id), "months": shelf.months(files, camera_id)}


def month(files, camera_id, wanted):
    _listed(files, camera_id)
    return [_photo(camera_id, stamp) for stamp in shelf.stamps(files, camera_id, _month(wanted))]


def comparisons(files):
    """The chosen pairs, newest first, without any whose camera or photos have been taken off the site since."""
    cameras, held, shown = {camera["id"]: camera for camera in listed(files)}, {}, []

    def there(camera, stamp):
        at = camera, shelf.month_of(stamp)
        if at not in held:
            held[at] = set(shelf.stamps(files, *at))
        return stamp in held[at]

    for pair in shelf.settings(files)["featured"]:
        camera, first, second = pair["camera"], shelf.stamp_of(parse(pair["first"])), shelf.stamp_of(parse(pair["second"]))
        if camera in cameras and there(camera, first) and there(camera, second):
            shown.append({**pair, "camera": cameras[camera], "first": _photo(camera, first), "second": _photo(camera, second)})
    return shown


# ---------- What the console changes ----------
def _known(camera_id):
    if camera_id not in EVERY_CAMERA:
        raise HttpError(404, "There is no such camera.")
    return EVERY_CAMERA[camera_id]


@router.route("GET", "/admin/cameras", ADMINS, returns=CameraDesk)
def camera_desk(_principal, _store, _params, _body, _query):
    """Every camera and how collecting from it is going, and how far the past photos are."""
    files = get_files()
    chosen, status = shelf.settings(files), shelf.status(files)
    return {
        "cameras": [{"camera": _with_newest(camera, status), **shelf.choice(chosen, name),
                     "triedAt": status.get(name, {}).get("triedAt"), "problem": status.get(name, {}).get("problem")}
                    for name, camera in EVERY_CAMERA.items()],
        "tokenAt": chosen.get("tokenAt"), "past": shelf.past(files)}


@router.route("PATCH", "/admin/cameras/{camera}", ADMINS, body=CameraPatch, returns=CameraDesk)
def change_camera(principal, store, params, body, query):
    """Stop or start collecting from a camera, or take it off the public site."""
    files, camera = get_files(), _known(params["camera"])["id"]
    changes = {name: value for name, value in body.items() if value is not None}
    chosen = shelf.settings(files)
    chosen["cameras"][camera] = {**chosen["cameras"].get(camera, {}), **changes}
    shelf.write(files, shelf.SETTINGS, chosen)
    record(store, principal, "camera.update", camera, changes)
    return camera_desk(principal, store, params, body, query)


@router.route("GET", "/admin/cameras/{camera}/months/{month}", ADMINS, returns=MonthForAdmins)
def month_for_admins(_principal, _store, params, _body, _query):
    """One month of photos, with the hidden ones apart. Those have no public address, so they come with a short-lived one."""
    files, camera, wanted = get_files(), _known(params["camera"])["id"], _month(params["month"])

    def private(stamp):
        full, small = shelf.hidden_keys(camera, stamp)
        return {"at": iso(shelf.time_of(stamp)), "url": files.link(full), "small": files.link(small)}

    return {"photos": [_photo(camera, stamp) for stamp in shelf.stamps(files, camera, wanted)],
            "hidden": [private(stamp) for stamp in shelf.hidden(files, camera, wanted)]}


@router.route("GET", "/admin/cameras/{camera}/months", ADMINS)
def months_for_admins(_principal, _store, params, _body, _query):
    """The months with photos, hidden ones included."""
    files, camera = get_files(), _known(params["camera"])["id"]
    return {"months": sorted({*shelf.months(files, camera), *files.folders(f"{shelf.HIDDEN}/{camera}/")})}


@router.route("POST", "/admin/cameras/{camera}/hidden", ADMINS, body=PhotosToHide)
def hide_photos(principal, store, params, body, _query):
    """Take photos off the public site, or put them back. A hidden photo is kept, and its public address stops working."""
    files, camera = get_files(), _known(params["camera"])["id"]
    try:
        stamps = [shelf.stamp_of(parse(at)) for at in body["at"]]
    except ValueError:
        raise HttpError(400, "A photo is named by its time.")
    change = shelf.hide if body["hidden"] else shelf.show_again
    moved = [stamp for stamp in stamps if change(files, camera, stamp)]
    status = shelf.status(files)
    if camera in status:
        shelf.write(files, shelf.STATUS, {**status, camera: {**status[camera], "newest": shelf.newest(files, camera)}})
    record(store, principal, "photo.hide" if body["hidden"] else "photo.show", camera, {"photos": moved})
    return {"changed": len(moved)}


@router.route("POST", "/admin/camera-token", ADMINS, body=WebcoosToken, returns=CameraDesk)
def save_token(principal, store, params, body, query):
    """Keep the WebCOOS token that opens the archive of past photos. It is checked first and never sent back."""
    try:
        accepted = past.accepts(body["token"])
    except OSError:
        raise HttpError(502, "WebCOOS did not answer, so the token could not be checked. Try again in a few minutes.")
    if not accepted:
        raise HttpError(400, "WebCOOS does not accept this token. Copy it again from your profile on webcoos.org.")
    past.get_token().write(body["token"])
    files = get_files()
    shelf.write(files, shelf.SETTINGS, {**shelf.settings(files), "tokenAt": now_iso()})
    record(store, principal, "camera.token", "webcoos")
    return camera_desk(principal, store, params, body, query)


@router.route("POST", "/admin/past-photos", ADMINS, returns=CameraDesk)
def get_past_photos(principal, store, params, body, query):
    """Ask for one past photo an hour from every beach camera. The collector starts within fifteen minutes."""
    files = get_files()
    if not shelf.settings(files).get("tokenAt"):
        raise HttpError(400, "Enter a WebCOOS access token first.")
    past.begin(files, CAMERAS, datetime.now(timezone.utc))
    record(store, principal, "camera.past-photos", "webcoos")
    return camera_desk(principal, store, params, body, query)


@router.route("GET", "/admin/comparisons", ADMINS, returns=ComparisonList)
def list_comparisons(_principal, _store, _params, _body, _query):
    """The pairs of photos on the public site."""
    return {"comparisons": comparisons(get_files())}


@router.route("POST", "/admin/comparisons", ADMINS, body=NewComparison, returns=ComparisonList)
def publish_comparison(principal, store, _params, body, _query):
    """Put a pair of photos on the public site, as it was lined up in the console."""
    files, camera = get_files(), _listed(get_files(), body["camera"])["id"]
    pair = NewComparison(**body).model_dump()
    try:
        there = all(files.read(shelf.small_key(camera, shelf.stamp_of(parse(pair[side])))) for side in ("first", "second"))
    except ValueError:
        there = False
    if not there:
        raise HttpError(400, "One of the two photos is not on the public site.")
    chosen = shelf.settings(files)
    if len(chosen["featured"]) >= COMPARISONS_AT_MOST:
        raise HttpError(400, f"There are {COMPARISONS_AT_MOST} comparisons on the site already. Take one off first.")
    pair["id"] = uuid.uuid4().hex[:12]
    shelf.write(files, shelf.SETTINGS, {**chosen, "featured": [pair, *chosen["featured"]]})
    record(store, principal, "comparison.publish", pair["id"], {"title": pair["title"], "camera": camera})
    return {"comparisons": comparisons(files)}


@router.route("POST", "/admin/comparisons/{comparison}/removal", ADMINS, returns=ComparisonList)
def remove_comparison(principal, store, params, _body, _query):
    """Take a pair off the public site. The photos stay."""
    files = get_files()
    chosen = shelf.settings(files)
    left = [pair for pair in chosen["featured"] if pair["id"] != params["comparison"]]
    if len(left) == len(chosen["featured"]):
        raise HttpError(404, "There is no such comparison.")
    shelf.write(files, shelf.SETTINGS, {**chosen, "featured": left})
    record(store, principal, "comparison.remove", params["comparison"])
    return {"comparisons": comparisons(files)}
