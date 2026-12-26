"""Daily anomaly maps of the sea off Washington, Oregon and California: how far each spot is from its normal.

One file per layer and day, maps/<layer>/<date>.json. A run reads the days it is missing, plus the newest week
again because both providers revise recent days. A backfill looks through the past five years for days that are missing
or were stored with another grid, so changing a layer's area below and running a
backfill redraws every map.
"""
import math
import time
from dataclasses import KW_ONLY, dataclass
from datetime import timedelta

from handlers.ingest import fetch
from handlers.ingest.files import read_json, write_json
from handlers.ingest.history import BACKFILL_DAYS
from handlers.ingest.timebins import iso, parse

REFRESH_DAYS = 7
LOOK_BACK_DAYS = 30
STOP_AFTER_SECONDS = 780  # the Lambda has 900. What is left is found missing by the next run.


@dataclass(frozen=True)
class Dataset:
    server: str
    name: str
    days_per_request: int


@dataclass(frozen=True)
class Described:
    """What the site is told about any layer, whoever draws it: this module, oisst.py, waves.py or chlorophyll.py."""
    ID: str
    title: str
    unit: str
    source: str
    baseline: str  # what "normal" is, or "" where the values are not differences from one
    _: KW_ONLY
    hour: int = 0  # of the day each map is stamped with, UTC
    dated_by: str = "day"  # or "month", when a map's date is the first of its month
    years: int | None = 5  # how far back the site may go. None is everything
    forecast: bool = False


@dataclass(frozen=True)
class Layer(Described):
    variable: str
    south: float  # the first and last cells asked for, by their centres
    north: float
    west: float
    east: float
    every: int  # take every nth cell
    step: float  # degrees between the cells we keep
    digits: int
    dataset: Dataset
    archive: Dataset | None = None  # the same maps on a faster server that runs weeks behind, for backfills
    _: KW_ONLY
    eastward: bool = False  # the server counts longitude from 0 to 360
    starts: str | None = None  # the first map there is. A server refuses to be asked for anything earlier


LAYERS = (
    Layer("sst-anomaly", "Sea surface temperature anomaly", "degC", "NASA JPL MUR v4.1, by NOAA CoastWatch",
          "the 2003 to 2014 average for the same day of the year", "sstAnom",
          32, 50, -132, -117, 5, 0.05, 2,
          Dataset("https://coastwatch.pfeg.noaa.gov/erddap", "jplMURSST41anom1day", 5), hour=9),
    # This server needs half a minute to answer anything, then about three seconds more for each day.
    Layer("ssh-anomaly", "Sea surface height anomaly", "m",
          "NOAA CoastWatch blended altimetry, using Copernicus and AVISO+ data",
          "the 20-year mean sea surface (DTU15)", "sla",
          32.125, 49.875, -131.875, -117.125, 1, 0.25, 3,
          Dataset("https://coastwatch.noaa.gov/erddap", "noaacwBLENDEDsshDaily", 10),
          Dataset("https://coastwatch.pfeg.noaa.gov/erddap", "nesdisSSH1day", 30)),
    # Of the model's three chances, the one of toxin inside the algae is the one that moves. The chance of toxin in the
    # water stays between about 50 and 90% all year, and is too much alike everywhere to tell anyone anything.
    # Its forecasts of one to three days arrive about as late as they look ahead, so this is its estimate for the day.
    Layer("toxic-algae", "Toxic algae, model estimate", "chance",
          "C-HARM v4, experimental, by NOAA CoastWatch, UC Santa Cruz and Scripps", "", "cellular_domoic",
          31.3, 43, -127.5, -117, 2, 0.06, 2,
          Dataset("https://coastwatch.pfeg.noaa.gov/erddap", "wvcharmV4_0day", 5), hour=12, eastward=True,
          starts="2024-06-25T12:00:00Z"),
)


def map_key(layer_id, date):
    return f"maps/{layer_id}/{date}.json"


def dates(files, layer_id):
    return [key.rsplit("/", 1)[1].removesuffix(".json") for key in files.list(f"maps/{layer_id}/")]


def describe(files, layer, now):
    """What /public/maps says about a layer: up to five years of it, unless the layer is for looking further back."""
    since = f"{now - timedelta(days=BACKFILL_DAYS):%Y-%m-%d}" if layer.years else ""
    days = [date for date in dates(files, layer.ID) if date >= since]
    issued = (read_json(files, map_key(layer.ID, days[-1])) or {}).get("issuedAt") if days and layer.forecast else None
    return {"id": layer.ID, "title": layer.title, "unit": layer.unit, "source": layer.source,
            "baseline": layer.baseline, "every": layer.dated_by, "issuedAt": issued,
            "newestDataAt": issued or (_stamp(layer, days[-1]) if days else None), "dates": days}


def _stamp(layer, date):
    return f"{date}T{layer.hour:02}:00:00Z"


def _available(layer, dataset, since, get):
    url = fetch.griddap_url(dataset.server, dataset.name, "time", f"({iso(since)}):(last)")
    return [f"{parse(line):%Y-%m-%d}" for line in get(url).decode().split("\n")[2:] if line]


def _requests(wanted, days_per_request):
    """Newest first, as (first, last) spans of at most `days_per_request` days."""
    spans = []
    for date in sorted(wanted, reverse=True):
        if spans and parse(spans[-1][1]) - parse(date) < timedelta(days=days_per_request):
            spans[-1][0] = date
        else:
            spans.append([date, date])
    return spans


def _grid(layer):
    return {"west": layer.west, "north": layer.north, "step": layer.step,
            "width": round((layer.east - layer.west) / layer.step) + 1,
            "height": round((layer.north - layer.south) / layer.step) + 1}


def _on_this_grid(files, layer, date):
    field = read_json(files, map_key(layer.ID, date))
    return all(field[name] == value for name, value in _grid(layer).items())


def crop(field, west, south, east, north):
    """The part of a map whose cells touch the box. A box beside the map gives a map of no cells."""
    step, width = field["step"], field["width"]

    def span(low, high, cells):  # cell centres are at 0, 1, 2..., and each cell reaches half a step either way
        first = min(cells, max(0, math.ceil(low / step - 0.5)))
        return first, max(first, min(cells, math.floor(high / step + 0.5) + 1))

    left, right = span(west - field["west"], east - field["west"], width)
    top, bottom = span(field["north"] - north, field["north"] - south, field["height"])
    return {**field, "west": round(field["west"] + left * step, 4), "north": round(field["north"] - top * step, 4),
            "width": right - left, "height": bottom - top,
            "values": [value for row in range(top, bottom) for value in field["values"][row * width + left:row * width + right]]}


def _fields(layer, body):
    """The maps in one answer. ERDDAP sends a row per cell: by time, then south to north, then west to east."""
    grid = _grid(layer)
    width, height = grid["width"], grid["height"]
    size = width * height
    lines = body.decode().split("\n")
    rows = [line for line in lines[2:] if line]
    if lines[0] != f"time,latitude,longitude,{layer.variable}" or not rows or len(rows) % size:
        raise fetch.SourceError(f"{layer.ID}: expected maps of {width} by {height} cells, got {len(rows)} rows")
    for first in range(0, len(rows), size):
        at, south, west, _ = rows[first].split(",")
        west = float(west) - (360 if layer.eastward else 0)
        if abs(float(south) - layer.south) > layer.step / 2 or abs(west - layer.west) > layer.step / 2:
            raise fetch.SourceError(f"{layer.ID}: the grid starts at {south}, {west}, not {layer.south}, {layer.west}")
        values = [fetch.number(row.rsplit(",", 1)[1]) for row in rows[first:first + size]]
        values = [None if value is None else round(value, layer.digits) for value in values]
        yield {
            "id": layer.ID, "date": at[:10], "unit": layer.unit, **grid,
            "values": [value for row in reversed(range(height)) for value in values[row * width:(row + 1) * width]],
        }


def update(layer, files, now, keep_raw, backfill=False, get=fetch.get, clock=time.monotonic):
    """(days written, problems by name)."""
    started, written, problems = clock(), set(), {}
    today = f"{now:%Y-%m-%d}"
    since = now - timedelta(days=BACKFILL_DAYS if backfill else LOOK_BACK_DAYS)
    if layer.starts:
        since = max(since, parse(layer.starts))
    have = {date for date in dates(files, layer.ID)
            if not backfill or date < f"{since:%Y-%m-%d}" or _on_this_grid(files, layer, date)}

    def read(dataset, wanted):
        for first, last in _requests(wanted, dataset.days_per_request):
            if clock() - started > STOP_AFTER_SECONDS:
                problems["unfinished"] = f"out of time before {last}. The next run goes on from there."
                return
            try:
                turn = 360 if layer.eastward else 0
                url = fetch.griddap_url(
                    dataset.server, dataset.name, layer.variable, f"({_stamp(layer, first)}):({_stamp(layer, last)})",
                    f"({layer.south}):{layer.every}:({layer.north})", f"({layer.west + turn}):{layer.every}:({layer.east + turn})")
                body = get(url)
                keep_raw(f"{first}_{last}.csv", body)
                for field in _fields(layer, body):
                    if field["date"] <= today and any(value is not None for value in field["values"]):
                        write_json(files, map_key(layer.ID, field["date"]), field)
                        written.add(field["date"])
            except Exception as err:  # one bad answer must not cost the other days
                problems[f"{first} to {last}"] = f"{type(err).__name__}: {err}"[:500]

    if backfill and layer.archive:
        read(layer.archive, set(_available(layer, layer.archive, since, get)) - have)
    current = _available(layer, layer.dataset, since, get)
    read(layer.dataset, (set(current) - have - written) | set(current[-REFRESH_DAYS:]))
    return sorted(written), problems
