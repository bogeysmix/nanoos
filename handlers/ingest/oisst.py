"""The sea surface since September 1981: NOAA's OISST analysis, as one map per month and as averages along the coast.

The daily maps in maps.py are sharper and only go back five years here. These are for comparing with the past, such as
the El Nino winters of 1982, 1997 and 2015. A run reads this month and the one before again, because NOAA replaces its
preliminary days after about two weeks. A backfill reads every month that is missing.
"""
import time
from calendar import monthrange
from datetime import datetime, timedelta, timezone

from handlers.ingest import fetch
from handlers.ingest.files import coverage_key, read_json, read_panel, write_json, write_panel
from handlers.ingest.maps import STOP_AFTER_SECONDS, Described, dates, map_key
from handlers.ingest.timebins import iso, parse

SERVER = "https://coastwatch.pfeg.noaa.gov/erddap"
FINAL, PRELIMINARY = "ncdcOisst21Agg_LonPM180", "ncdcOisst21NrtAgg_LonPM180"
FIRST_MONTH = (1981, 9)
AGAIN = 2  # months read again by every run
MONTHS_AT_ONCE = 6  # in one request: the server takes seconds to start on each
HOUR = 12
SOUTH, NORTH, WEST, EAST, STEP = 32.125, 49.875, -131.875, -117.125, 0.25
WIDTH, HEIGHT = 60, 72

MAP = Described("sst-anomaly-monthly", "Sea surface temperature anomaly by month", "degC", "NOAA OISST v2.1",
                "the 1971 to 2000 average for the same day of the year", dated_by="month", years=None)

# Averages of the cells nearest the shore, six to a row: about 120 km. South to north.
PANEL = "sst-since-1981"
CELLS_FROM_SHORE = 6
STRETCHES = [
    ("southern-california", "Southern California", 32.5, 34.5),
    ("northern-california", "Central and northern California", 34.5, 42.0),
    ("oregon", "Oregon", 42.0, 46.25),
    ("washington", "Washington", 46.25, 48.5),
]


def _months(now):
    year, month = FIRST_MONTH
    while (year, month) <= (now.year, now.month):
        yield f"{year}-{month:02}-01"
        year, month = (year, month + 1) if month < 12 else (year + 1, 1)


def _together(months):
    """Months in a row, newest first, in groups of up to MONTHS_AT_ONCE, each oldest first."""
    groups = []
    for month in months:
        following = groups and datetime.fromisoformat(groups[-1][0]) - datetime.fromisoformat(month) < timedelta(days=32)
        if following and len(groups[-1]) < MONTHS_AT_ONCE:
            groups[-1].insert(0, month)
        else:
            groups.append([month])
    return groups


def _days(dataset, get):
    url = fetch.griddap_url(SERVER, dataset, "time")
    return [parse(line) for line in get(url).decode().split("\n")[2:] if line]


def _maps(body):
    """The rows of each day in one answer, as (month, rows)."""
    lines = body.decode().split("\n")
    rows = [line for line in lines[2:] if line]
    size = WIDTH * HEIGHT
    if lines[0] != "time,zlev,latitude,longitude,sst,anom" or not rows or len(rows) % size:
        raise fetch.SourceError(f"expected maps of {WIDTH} by {HEIGHT} cells, got {len(rows)} rows")
    _, _, south, west, _, _ = rows[0].split(",")
    if abs(float(south) - SOUTH) > STEP / 2 or abs(float(west) - WEST) > STEP / 2:
        raise fetch.SourceError(f"the grid starts at {south}, {west}")
    for first in range(0, len(rows), size):
        yield f"{rows[first][:7]}-01", rows[first:first + size]


class _Sums:
    """Running totals per cell, from the south west as ERDDAP sends them."""

    def __init__(self):
        self.days = 0
        self.sst, self.anomaly = ([0.0] * WIDTH * HEIGHT for _ in range(2))
        self.counts = [0] * WIDTH * HEIGHT

    def add(self, rows):
        for i, row in enumerate(rows):
            sst, anomaly = (fetch.number(value) for value in row.rsplit(",", 2)[1:])
            if sst is not None and anomaly is not None:
                cell = i % (WIDTH * HEIGHT)
                self.sst[cell] += sst
                self.anomaly[cell] += anomaly
                self.counts[cell] += 1
        self.days += len(rows) // (WIDTH * HEIGHT)

    def _mean(self, sums, cell):
        return sums[cell] / self.counts[cell] if self.counts[cell] else None

    def from_the_north(self):
        means = ((self._mean(self.anomaly, row * WIDTH + column)) for row in reversed(range(HEIGHT)) for column in range(WIDTH))
        return [None if value is None else round(value, 2) for value in means]

    def along(self, low, high):
        """Mean temperature and anomaly of the cells nearest the shore between two latitudes."""
        cells = []
        for row in range(HEIGHT):
            if low < SOUTH + row * STEP < high:
                sea = next((column for column in range(WIDTH) if not self.counts[row * WIDTH + column]), WIDTH)
                cells += [row * WIDTH + column for column in range(max(0, sea - CELLS_FROM_SHORE), sea)]
        if not cells:
            raise fetch.SourceError("no sea in this stretch")
        return [round(sum(self._mean(sums, cell) for cell in cells) / len(cells), 2) for sums in (self.sst, self.anomaly)]


def _update_panel(files, fresh, newest_day, now):
    """`fresh` is month -> (its sums). Months already stored and not read again stay as they are."""
    before = {item["id"]: item["months"] for item in (read_panel(files, PANEL) or {}).get("items", [])}
    items = []
    for stretch, name, low, high in STRETCHES:
        months = {row["month"]: row for row in before.get(stretch, [])}
        for month, sums in fresh.items():
            temperature, anomaly = sums.along(low, high)
            months[month[:7]] = {"month": month[:7], "temperature": temperature, "anomaly": anomaly, "days": sums.days}
        months = [months[month] for month in sorted(months)]
        items.append({"id": stretch, "name": name, "lat": (low + high) / 2, "lon": -124.0 if low >= 38 else -121.0,
                      "south": low, "north": high, "newestDataAt": newest_day,
                      "latest": {key: months[-1][key] for key in ("temperature", "anomaly")}, "months": months})
    write_panel(files, PANEL, {"id": PANEL, "generatedAt": iso(now), "items": items})
    write_json(files, coverage_key(PANEL), {"firstDataAt": f"{items[0]['months'][0]['month']}-01T00:00:00Z"})


def update_maps(files, now, keep_raw, backfill=False, get=fetch.get, clock=time.monotonic):
    """(months written, problems by name)."""
    started, fresh, problems = clock(), {}, {}
    have, newest_first = set(dates(files, MAP.ID)), list(_months(now))[::-1]
    wanted = newest_first[:AGAIN] + ([month for month in newest_first[AGAIN:] if month not in have] if backfill else [])
    final, preliminary = _days(FINAL, get), _days(PRELIMINARY, get)

    for months in _together(wanted):
        if clock() - started > STOP_AFTER_SECONDS:
            problems["unfinished"] = f"out of time before {months[-1][:7]}. The next run goes on from there."
            break
        first = datetime.fromisoformat(months[0]).replace(tzinfo=timezone.utc)
        end = datetime.fromisoformat(months[-1]).replace(tzinfo=timezone.utc)
        end += timedelta(days=monthrange(end.year, end.month)[1])
        sums = {month: _Sums() for month in months}
        try:
            settled = [day for day in final if first <= day < end]
            recent = [day for day in preliminary if first <= day < end and day > final[-1]]
            for dataset, days in ((FINAL, settled), (PRELIMINARY, recent)):
                if days:
                    span = (f"({iso(days[0])}):({iso(days[-1])})", "(0.0)", f"({SOUTH}):({NORTH})", f"({WEST}):({EAST})")
                    body = get(fetch.griddap_url(SERVER, dataset, ("sst", "anom"), *span))
                    keep_raw(f"{months[0][:7]}_{months[-1][:7]}-{dataset}.csv", body)
                    for month, rows in _maps(body):
                        sums[month].add(rows)
            for month, total in sums.items():
                if total.days:  # none in the first days of a month, before anything is out
                    write_json(files, map_key(MAP.ID, month), {
                        "id": MAP.ID, "date": month, "unit": MAP.unit, "west": WEST, "north": NORTH, "step": STEP,
                        "width": WIDTH, "height": HEIGHT, "values": total.from_the_north()})
                    fresh[month] = total
        except Exception as err:  # one bad answer must not cost the other months
            problems[f"{months[0][:7]} to {months[-1][:7]}"] = f"{type(err).__name__}: {err}"[:500]
    if fresh:
        _update_panel(files, fresh, iso(max(final[-1], preliminary[-1])), now)
    return sorted(fresh), problems
