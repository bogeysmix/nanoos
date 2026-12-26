"""NOAA's wave forecast (GFS-Wave), 16 days ahead: hour by hour at our buoys, and as maps of each day's highest waves.

NOAA runs the model at 00, 06, 12 and 18 UTC and has put all 16 days in its open storage about five hours later. A run
here reads the newest forecast that is complete and replaces the one before it.
"""
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from handlers.ingest import buoys, fetch, grib
from handlers.ingest.files import read_json, write_json
from handlers.ingest.maps import Described, map_key
from handlers.ingest.timebins import iso

ID = "wave-forecast"
HISTORY = False  # a forecast is replaced, not added to
STORAGE = "https://noaa-gfs-bdp-pds.s3.amazonaws.com"
HOURS = 384
CYCLES_BACK = 6
AT_ONCE = 8
# NOAA computes no forecast for these buoys.
WITHOUT_FORECAST = {"46088", "46118", "46266", "46267", "46268", "46274", "46275", "46277", "46285", "46286"}
STATIONS = [station for station in buoys.STATIONS if station[0] not in WITHOUT_FORECAST]

MAP = Described("wave-height-forecast", "Wave height forecast", "m", "NOAA GFS-Wave", "",
                forecast=True)
MAP_HOURS = 3  # the model's own step in its second half
# Rows and columns of NOAA's west coast grid, which has its corner at 50 N, 150 W and six cells to a degree.
ROWS, COLUMNS = range(0, 109), range(108, 199)

_LINE = re.compile(r"^ \|\s*(\d+)\s+(\d+) \|\s*([\d.]+)\s+\d+\s+(?:\d+)?\s*\|(.*)")
_SYSTEM = re.compile(r"([\d.]+)\s+([\d.]+)\s+(\d+)\s*$")


def _cycles(now):
    newest = now.replace(hour=now.hour // 6 * 6, minute=0, second=0, microsecond=0)
    return [newest - timedelta(hours=6 * n) for n in range(CYCLES_BACK)]


def _folder(cycle):
    return f"{STORAGE}/gfs.{cycle:%Y%m%d}/{cycle:%H}/wave"


def _bulletin_url(cycle, station):
    return f"{_folder(cycle)}/station/bulls.t{cycle:%H}z/gfswave.{station}.bull"


def _grid_url(cycle, hour):
    return f"{_folder(cycle)}/gridded/gfswave.t{cycle:%H}z.wcoast.0p16.f{hour:03}.grib2"


def _newest(now, url, get):
    """The newest forecast for which `url(cycle)` is there."""
    for cycle in _cycles(now):
        try:
            get(url(cycle))
            return cycle
        except fetch.SourceError as err:
            if "HTTP 404" not in str(err):
                raise
    raise fetch.SourceError(f"no complete forecast in the past {CYCLES_BACK * 6} hours")


# ---------- At the buoys ----------
def _hours(text):
    """(height, period, direction) for each hour. The period and direction are those of the largest wave system."""
    for line in text.split("\n"):
        found = _LINE.match(line)
        if found:
            systems = [_SYSTEM.search(part) for part in found[4].split("|")]
            systems = [(float(s[1]), float(s[2]), int(s[3])) for s in systems if s]
            _, period, toward = max(systems, default=(0, None, None))
            # NOAA writes where the waves are going. Everywhere else here, a direction is where they come from.
            yield float(found[3]), period, None if toward is None else (toward + 180) % 360


def collect(now, keep_raw, days=None, get=fetch.get):
    chosen = []

    def build(station, name, state, lat, lon):
        if not chosen:
            chosen.append(_newest(now, lambda cycle: _bulletin_url(cycle, STATIONS[-1][0]), get))
        cycle = chosen[0]
        body = get(_bulletin_url(cycle, station))
        keep_raw(f"{cycle:%H}/{station}.bull", body)
        hours = list(_hours(body.decode("ascii", "replace")))
        if len(hours) != HOURS + 1:
            raise fetch.SourceError(f"expected {HOURS + 1} hours, got {len(hours)}")
        heights, periods, directions = (list(values) for values in zip(*hours))
        hour = min(HOURS, (now - cycle) // timedelta(hours=1))
        return {
            "id": station, "name": name, "state": state, "lat": lat, "lon": lon,
            "newestDataAt": iso(cycle), "firstDataAt": iso(cycle), "issuedAt": iso(cycle),
            "latest": {"waveHeight": heights[hour], "wavePeriod": periods[hour], "waveDirection": directions[hour]},
            "startAt": iso(cycle), "stepHours": 1,
            "waveHeight": heights, "wavePeriod": periods, "waveDirection": directions,
        }

    for station in STATIONS:
        yield station[0], lambda station=station: build(*station)


def readings(item):
    return {"unit": "forecast for now: waveHeight in m, wavePeriod in s, waveDirection in degrees it comes from",
            "values": item["latest"], "name": item["name"], "lat": item["lat"], "lon": item["lon"]}


# ---------- Maps ----------
def _heights(cycle, hour, get):
    """The wave height message alone, by its place in the file's index: the whole file is twenty times larger."""
    url = _grid_url(cycle, hour)
    lines = get(f"{url}.idx").decode().split("\n")
    starts = [int(line.split(":")[1]) for line in lines if line]
    at = next((i for i, line in enumerate(lines) if ":HTSGW:surface:" in line), None)
    if at is None or at + 1 >= len(starts):
        raise fetch.SourceError(f"no wave heights in {url}")
    field = grib.field(get(url, bytes_=(starts[at], starts[at + 1] - 1)))
    if (field["width"], field["height"], field["north"], field["west"]) != (241, 151, 50, -150):
        raise fetch.SourceError(f"{url} is on another grid")
    return [field["values"][row * 241 + column] for row in ROWS for column in COLUMNS]


def update_maps(files, now, keep_raw, backfill=False, get=fetch.get):
    """(days written, problems by name). A day's map is the highest forecast wave in each cell during that UTC day."""
    cycle = _newest(now, lambda cycle: f"{_grid_url(cycle, HOURS)}.idx", get)
    days = {}
    hours = range(0, HOURS + 1, MAP_HOURS)
    with ThreadPoolExecutor(AT_ONCE) as pool:
        for hour, values in zip(hours, pool.map(lambda hour: _heights(cycle, hour, get), hours)):
            date = f"{cycle + timedelta(hours=hour):%Y-%m-%d}"
            before = days.get(date, values)
            days[date] = [a if b is None else b if a is None else max(a, b) for a, b in zip(before, values)]

    first, last = min(days), max(days)
    if cycle.hour == 0:
        del days[last]  # its only hour is midnight
    written = []
    for date, values in days.items():
        key = map_key(MAP.ID, date)
        # A forecast that starts during a day says nothing of the hours before, so that day keeps the map it has.
        if date == first and cycle.hour and read_json(files, key):
            continue
        write_json(files, key, {
            "id": MAP.ID, "date": date, "unit": MAP.unit, "west": -132, "north": 50, "step": round(1 / 6, 5),
            "width": len(COLUMNS), "height": len(ROWS), "issuedAt": iso(cycle),
            "values": [None if value is None else round(value, 1) for value in values]})
        written.append(date)
    return sorted(written), {}
