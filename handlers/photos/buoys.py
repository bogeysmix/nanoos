"""The pictures NOAA's buoys take: six views side by side, all the way round, once an hour.

NOAA takes a picture down after about three days, so whatever we do not fetch by then is gone. An older one is asked for
by its name, which is the camera's own code and the time. The code changes when a buoy is replaced, so it is looked up.
"""
import re
from datetime import datetime, timedelta, timezone

from handlers.ingest.fetch import SourceError, get, get_json

LIST = "https://www.ndbc.noaa.gov/buoycams.php"
PICTURE = "https://www.ndbc.noaa.gov/images/buoycam/"
KEPT_HOURS = 84
NAME = re.compile(r"([A-Z0-9]+)_(\d{4})_(\d\d)_(\d\d)_(\d\d)(\d\d)\.jpg")


def newest(fetch=get_json):
    """station -> (the camera's code, when its newest picture is from). Stations without a picture are left out."""
    listed, _ = fetch(LIST)
    found = {}
    for row in listed:
        if name := NAME.fullmatch(row.get("img") or ""):
            code, *when = name.groups()
            found[row["id"]] = code, datetime(*map(int, when), tzinfo=timezone.utc)
    return found


def picture(code, at, fetch=get):
    """The JPEG, or None when NOAA has none for that hour."""
    try:
        return fetch(f"{PICTURE}{code}_{at:%Y_%m_%d_%H%M}.jpg")
    except SourceError as err:
        if "HTTP 404" in str(err):
            return None
        raise


def hours(newest_at, now, hours_back):
    """The times to ask for, newest first."""
    at = newest_at
    while now - at < timedelta(hours=hours_back):
        yield at
        at -= timedelta(hours=1)
