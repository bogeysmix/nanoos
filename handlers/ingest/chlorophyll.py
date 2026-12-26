"""Plankton against normal, month by month since 2003, as satellites see it: the color of the water gives its chlorophyll.

Oregon State University makes the maps from NASA's MODIS Aqua, and calls them highly experimental. A run reads the
newest two months again. A backfill reads every month that is missing. The server has no map for some months.
"""
import time
from statistics import median

from handlers.ingest import fetch
from handlers.ingest.files import coverage_key, read_json, read_panel, write_json, write_panel
from handlers.ingest.maps import STOP_AFTER_SECONDS, Described, dates, map_key
from handlers.ingest.oisst import STRETCHES
from handlers.ingest.timebins import iso

SERVER, DATASET, VARIABLE = "https://coastwatch.pfeg.noaa.gov/erddap", "osu2ChlaAnom", "chla_anomaly"
AGAIN = 2  # months read again by every run
SOUTH, NORTH, WEST, EAST, STEP = 32, 50, -132, -117, 0.05
EVERY = 4  # of the server's cells
WIDTH, HEIGHT = round((EAST - WEST) / STEP) + 1, round((NORTH - SOUTH) / STEP) + 1

MAP = Described("chlorophyll-anomaly-monthly", "Chlorophyll anomaly by month", "mg/m3",
                "Oregon State University, from NASA MODIS Aqua, by NOAA CoastWatch",
                "the July 2002 to June 2013 average for the same time of year", dated_by="month", years=None)

# The cells nearest the shore, ten to a row: about 40 km. Cloud leaves holes in many maps, and a hole looks like land, so
# the shore is taken from one month that has none.
PANEL = "chlorophyll-since-2003"
CELLS_FROM_SHORE = 10
CLOUDLESS = "2009-08-01"


def _field(body):
    """The map in one answer, from the north west."""
    lines = body.decode().split("\n")
    rows = [line for line in lines[2:] if line]
    if lines[0] != f"time,altitude,latitude,longitude,{VARIABLE}" or len(rows) != WIDTH * HEIGHT:
        raise fetch.SourceError(f"expected a map of {WIDTH} by {HEIGHT} cells, got {len(rows)} rows")
    _, _, south, west, _ = rows[0].split(",")
    if abs(float(south) - SOUTH) > STEP / 2 or abs(float(west) - 360 - WEST) > STEP / 2:
        raise fetch.SourceError(f"the grid starts at {south}, {west}")
    values = [fetch.number(row.rsplit(",", 1)[1]) for row in rows]
    values = [None if value is None or abs(value) > 1e3 else round(value, 2) for value in values]
    return [value for row in reversed(range(HEIGHT)) for value in values[row * WIDTH:(row + 1) * WIDTH]]


def _shore(values):
    """The first column of land in each row, coming from the sea."""
    rows = [values[row * WIDTH:(row + 1) * WIDTH] for row in range(HEIGHT)]
    return [next((column for column in range(WIDTH) if line[column] is None and any(
        value is not None for value in line[:column])), WIDTH) for line in rows]


def _near_shore(values, shore):
    """One month along each stretch of coast. A stretch more than half hidden by cloud is left out."""
    along = {}
    for stretch, _, low, high in STRETCHES:
        cells = [value for row in range(HEIGHT) if low < NORTH - row * STEP < high
                 for value in values[row * WIDTH:(row + 1) * WIDTH][max(0, shore[row] - CELLS_FROM_SHORE):shore[row]]]
        seen = [value for value in cells if value is not None]
        if seen and len(seen) >= len(cells) / 2:
            along[stretch] = {"anomaly": round(median(seen), 3), "above": round(sum(value > 0 for value in seen) / len(seen), 3)}
    return along


def _stored_months(files):
    return {item["id"]: {row["month"]: row for row in item["months"]}
            for item in (read_panel(files, PANEL) or {}).get("items", [])}


def _update_panel(files, fresh, newest, now):
    """`fresh` is month -> its stretches. Months stored before and not read again stay as they are."""
    before, items = _stored_months(files), []
    for stretch, name, low, high in STRETCHES:
        months = before.get(stretch, {})
        for month, along in fresh.items():
            months.pop(month[:7], None)
            if stretch in along:
                months[month[:7]] = {"month": month[:7], **along[stretch]}
        months = [months[month] for month in sorted(months)]
        if months:
            items.append({"id": stretch, "name": name, "lat": (low + high) / 2, "lon": -124.0 if low >= 38 else -121.0,
                          "south": low, "north": high, "newestDataAt": newest,
                          "latest": {key: months[-1][key] for key in ("anomaly", "above")}, "months": months})
    if items:
        write_panel(files, PANEL, {"id": PANEL, "generatedAt": iso(now), "items": items})
        write_json(files, coverage_key(PANEL), {"firstDataAt": f"{items[0]['months'][0]['month']}-01T00:00:00Z"})


def update_maps(files, now, keep_raw, backfill=False, get=fetch.get, clock=time.monotonic):
    """(months written, problems by name)."""
    started, fresh, problems = clock(), {}, {}
    stamps = [line for line in get(fetch.griddap_url(SERVER, DATASET, "time")).decode().split("\n")[2:] if line]
    there = {f"{stamp[:7]}-01": stamp for stamp in sorted(stamps)}  # each map is dated in the middle of its month
    newest_first, have = sorted(there, reverse=True), set(dates(files, MAP.ID))

    def read(month):
        body = get(fetch.griddap_url(SERVER, DATASET, VARIABLE, f"({there[month]})", "(0.0)",
                                     f"({SOUTH}):{EVERY}:({NORTH})", f"({WEST + 360}):{EVERY}:({EAST + 360})"))
        keep_raw(f"{month[:7]}.csv", body)
        values = _field(body)
        write_json(files, map_key(MAP.ID, month), {
            "id": MAP.ID, "date": month, "unit": MAP.unit, "west": WEST, "north": NORTH, "step": STEP,
            "width": WIDTH, "height": HEIGHT, "values": values})
        return values

    def stored(month):
        return read_json(files, map_key(MAP.ID, month))["values"]

    shore = _shore(stored(CLOUDLESS) if CLOUDLESS in have else read(CLOUDLESS))
    wanted = newest_first[:AGAIN]
    if backfill:  # what is missing, and what a run that was cut short stored without reaching the panel
        listed = {f"{month}-01" for months in _stored_months(files).values() for month in months}
        wanted += [month for month in newest_first[AGAIN:] if month not in have or month not in listed]
    for month in wanted:
        if clock() - started > STOP_AFTER_SECONDS:
            problems["unfinished"] = f"out of time before {month[:7]}. The next run goes on from there."
            break
        try:
            again = month in newest_first[:AGAIN] or month not in have
            fresh[month] = _near_shore(read(month) if again else stored(month), shore)
        except Exception as err:  # one bad answer must not cost the other months
            problems[month[:7]] = f"{type(err).__name__}: {err}"[:500]
    if fresh:
        _update_panel(files, fresh, there[newest_first[0]], now)
    return sorted(fresh), problems
