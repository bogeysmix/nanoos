"""The Lambda that collects photos. Schedules in serverless.yml call it.

{"job": "hour"}                    one photo from every camera where it is light
{"job": "hour", "hoursBack": 84}   the same, and every buoy picture NOAA still has. Once a day, to fill gaps
{"job": "past"}                    go on with the past beach photos, if an admin has asked for them

On your computer: npm run photos                (into .data, with every buoy picture NOAA still has)
"""
import sys
import traceback
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from handlers.cameras import BUOY_CAMERAS, CAMERAS
from handlers.ingest.files import get_files
from handlers.ingest.timebins import iso
from handlers.photos import beach, buoys, past, shelf
from handlers.photos.sun import is_light

USUAL_HOURS_BACK = 6  # a picture that was late, or an hour we missed, is picked up by a later run
PAST_SECONDS = 700    # it is started every fifteen minutes, and two at once would do the same work


class NothingWorked(Exception):
    """Raised when every camera failed, so the alarm sees it. One camera's trouble is only shown in the console."""


def _beach(files, camera, now):
    if not is_light(camera, now):
        return 0, None
    held = shelf.hours_held(files, camera["id"], {f"{now:%Y-%m}"})
    if shelf.stamp_of(now)[:11] in held:
        return 0, None
    at, picture = beach.take(camera, now)
    if picture is None:
        return 0, f"The camera has sent nothing new since {at:%-d %B %Y, %H:%M} UTC."
    return int(shelf.save(files, camera["id"], at, picture)), None


def _buoy(files, camera, now, listed, hours_back):
    if camera["station"] not in listed:
        return 0, "NOAA has no picture from this buoy at the moment."
    code, newest = listed[camera["station"]]
    times = [at for at in buoys.hours(newest, now, hours_back) if is_light(camera, at)]
    held = shelf.hours_held(files, camera["id"], {f"{at:%Y-%m}" for at in times})
    saved = 0
    for at in times:
        if shelf.stamp_of(at)[:11] not in held and (picture := buoys.picture(code, at)):
            try:
                saved += shelf.save(files, camera["id"], at, picture, strip=True)
            except shelf.Unusable:
                continue  # NOAA sometimes publishes half a file
    late = (now - newest).total_seconds() / 3600
    return saved, f"NOAA's newest picture is from {newest:%-d %B %Y, %H:%M} UTC." if late > 24 else None


def hour(files, now, hours_back=USUAL_HOURS_BACK):
    chosen, before = shelf.settings(files), shelf.status(files)
    cameras = [camera for camera in (*CAMERAS, *BUOY_CAMERAS) if shelf.choice(chosen, camera["id"])["collect"]]
    try:
        listed, unlisted = buoys.newest(), None
    except Exception as err:  # the beach cameras can still be asked
        traceback.print_exc()
        listed, unlisted = {}, f"NOAA's list of pictures could not be read: {err}"[:300]
    failures = []

    def one(camera):
        try:
            if camera["kind"] == "buoy":
                if unlisted:
                    raise RuntimeError(unlisted)
                saved, problem = _buoy(files, camera, now, listed, hours_back)
            else:
                saved, problem = _beach(files, camera, now)
        except Exception as err:  # one camera's trouble must not cost the others their photo
            traceback.print_exc()
            failures.append(camera["id"])
            saved, problem = 0, f"{err}"[:300]
        row = {**before.get(camera["id"], {}), "triedAt": iso(now), "problem": problem}
        if saved or not row.get("newest"):
            row["newest"] = shelf.newest(files, camera["id"])
        return camera["id"], saved, row

    with ThreadPoolExecutor(8) as pool:
        done = list(pool.map(one, cameras))
    shelf.write(files, shelf.STATUS, {**before, **{name: row for name, _, row in done}})
    result = {"saved": sum(saved for _, saved, _ in done), "failed": sorted(failures)}
    print(result)
    if cameras and len(failures) == len(cameras):
        raise NothingWorked("No camera could be read.")
    return result


def handler(event, context=None):
    files, now = get_files(), datetime.now(timezone.utc)
    if event["job"] == "past":
        if not (shelf.past(files) or {"finishedAt": True})["finishedAt"]:
            job = past.go_on(files, CAMERAS, past.get_token().read(), now, PAST_SECONDS)
            print({name: (part["saved"], part["next"], part["problem"]) for name, part in job["cameras"].items()})
        return None
    return hour(files, now, event.get("hoursBack", USUAL_HOURS_BACK))


if __name__ == "__main__":
    hour(get_files(), datetime.now(timezone.utc), int(sys.argv[1]) if len(sys.argv) > 1 else buoys.KEPT_HOURS)
