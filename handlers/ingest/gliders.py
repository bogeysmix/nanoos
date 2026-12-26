"""Temperature by depth along the glider lines, from the IOOS glider archive.

NANOOS copies its glider data from this archive, and its copy can be months behind, so we read the archive.
Every deployment is a new dataset with a new name. Nothing here names one: each run asks the archive which
datasets belong to a line, by their description or (Scripps names no line in its own) by where they went, and uses those that reach into its most recent 90 days (or, for a backfill, year).
"""
import re
from collections import defaultdict
from datetime import timedelta

from handlers.ingest import fetch
from handlers.ingest.timebins import iso, parse

ID = "gliders"
SERVER = "https://gliders.ioos.us/erddap"
PANEL_DAYS = 90  # counted back from the line's own newest data, which can be months old between deployments
COLUMN_HOURS = 12
PLAUSIBLE = (-2.0, 35.0)  # degrees C. The servers carry some impossible values.
QC_GOOD = ("0", "1")  # "not checked" and "good": most of this data is never checked
DELAYED = "-delayed"  # the cleaned-up copy of a deployment, published after it ends

# id, name, what picks out its datasets, metres per depth step, deepest metre shown.
# Either words found only in this line's descriptions, or who flies it and the box it stays in: west, south, east, north.
OREGON_STATE, SCRIPPS = "Oregon State University", "Scripps Institution of Oceanography"
LINES = [
    ("la-push", "La Push", "La Push glider line", 10, 1000),
    ("washington-shelf", "Washington Shelf", "central Washington shelf", 5, 200),
    ("trinidad-head", "Trinidad Head", (OREGON_STATE, (-130.0, 40.6, -124.0, 41.5)), 10, 1000),
    # The California Underwater Glider Network's lines, which run southwest from these places.
    ("bodega-bay", "Bodega Bay", (SCRIPPS, (-127.2, 36.6, -121.9, 38.8)), 10, 500),
    ("monterey-bay", "Monterey Bay", (SCRIPPS, (-126.5, 34.2, -121.6, 37.4)), 10, 500),
    ("point-conception", "Point Conception", (SCRIPPS, (-124.3, 32.2, -119.6, 34.7)), 10, 500),
    ("dana-point", "Dana Point", (SCRIPPS, (-123.0, 30.9, -117.1, 33.6)), 10, 500),
]
NARROWEST = 1.5  # degrees of longitude. Less is a glider held near one spot, or lost in its first days.


def choose(datasets, days=PANEL_DAYS):
    """The datasets covering a line's newest days, and that newest time. `datasets`: [(id, first, last)].

    A deployment can be listed twice, live and delayed. The delayed one wins once it is complete."""
    if not datasets:
        raise fetch.SourceError("the archive lists no dataset for this line")
    by_deployment = {}
    for name, first, last in sorted(datasets):  # "x" sorts before "x-delayed"
        key = name.removesuffix(DELAYED)
        if key not in by_deployment or last >= by_deployment[key][2] - timedelta(days=2):
            by_deployment[key] = (name, first, last)
    newest = max(last for _, _, last in by_deployment.values())
    start = newest - timedelta(days=days)
    return sorted((d for d in by_deployment.values() if d[2] >= start), key=lambda d: d[1]), newest


def one_at_a_time(datasets):
    """Drops a glider that worked a short part of a line while another flew all of it: averaged together, the two would
    put the line where neither was. `datasets`: [(id, first, last, degrees of longitude covered)]."""
    kept = []
    for name, first, last, width in sorted(datasets, key=lambda d: -d[3]):
        if width < NARROWEST:
            break
        shared = (min(last, end) - max(first, begin) for other, begin, end in kept
                  if other.removesuffix(DELAYED) != name.removesuffix(DELAYED))
        if all(overlap < (last - first) / 2 for overlap in shared):
            kept.append((name, first, last))
    return kept


def average(total, count, digits):
    return round(total / count, digits) if count else None


def _datasets(line, get):
    if isinstance(line, tuple):
        who, (west, south, east, north) = line
        rows, _ = fetch.erddap_rows(
            SERVER, "allDatasets", ("datasetID", "minTime", "maxTime", "minLongitude", "maxLongitude"),
            f'institution="{who}"', f"minLongitude>={west}", f"maxLongitude<={east}",
            f"minLatitude>={south}", f"maxLatitude<={north}", fetch=get)
        return one_at_a_time([(r["datasetID"], parse(r["minTime"]), parse(r["maxTime"]),
                               float(r["maxLongitude"]) - float(r["minLongitude"]))
                              for r in rows if r["minTime"] and r["maxTime"]])
    words = line
    pattern = "(?s).*" + re.sub(r"\s+", r"\\s+", words) + ".*"  # summaries wrap their lines anywhere
    rows, _ = fetch.erddap_rows(SERVER, "allDatasets", ("datasetID", "minTime", "maxTime"),
                                f'summary=~"{pattern}"', fetch=get)
    return [(r["datasetID"], parse(r["minTime"]), parse(r["maxTime"])) for r in rows if r["minTime"] and r["maxTime"]]


def _has_qc(dataset, get):
    """Seagliders carry a quality flag on temperature. The shelf line's Slocum gliders do not."""
    info = get(f"{SERVER}/info/{dataset}/index.csv").decode("utf-8", "replace")
    return any(line.startswith("variable,temperature_qc,") for line in info.splitlines())


def collect(now, keep_raw, days=None, get=fetch.get):
    def build(line_id, name, words, step, deepest):
        chosen, newest = choose(_datasets(words, get), days or PANEL_DAYS)
        # Columns begin at 00:00 and 12:00, so two runs cut the days in the same places.
        start = newest.replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=days or PANEL_DAYS)
        # Sums and counts, not the readings: five years of them would not fit in memory.
        cells, places, flown_by, last = defaultdict(lambda: [0, 0]), defaultdict(lambda: [0, 0, 0]), {}, None
        for dataset, _, _ in chosen:
            columns = ["time", "latitude", "longitude", "depth", "temperature"]
            if _has_qc(dataset, get):
                columns.append("temperature_qc")
            rows, raw = fetch.erddap_rows(SERVER, dataset, columns, f"time>={iso(start)}", "temperature>-5", fetch=get)
            keep_raw(f"{line_id}/{dataset}.csv", raw)
            for row in rows:
                value, depth = fetch.number(row["temperature"]), fetch.number(row["depth"])
                if value is None or depth is None or not PLAUSIBLE[0] <= value <= PLAUSIBLE[1]:
                    continue
                if row.get("temperature_qc", "1") not in QC_GOOD or not 0 <= depth < deepest:
                    continue
                at = parse(row["time"])
                column = (at - start) // timedelta(hours=COLUMN_HOURS)
                if flown_by.setdefault(column, dataset) != dataset:  # the earlier glider keeps the line until it leaves
                    continue
                cell = cells[column, int(depth // step)]
                cell[0] += value
                cell[1] += 1
                lat, lon = fetch.number(row["latitude"]), fetch.number(row["longitude"])
                if lat is not None and lon is not None:
                    place = places[column]
                    place[0] += lat
                    place[1] += lon
                    place[2] += 1
                    if last is None or at >= last[0]:
                        last = (at, lat, lon)
        if last is None:
            raise fetch.SourceError("no usable temperature in the newest deployment")
        columns = sorted({column for column, _ in cells})
        return {
            "id": line_id, "name": name, "newestDataAt": iso(last[0]), "lat": round(last[1], 4), "lon": round(last[2], 4),
            "deployments": [dataset for dataset, _, _ in chosen],
            "depthStep": step,
            "columns": [{
                "at": iso(start + timedelta(hours=COLUMN_HOURS * (column + 0.5))),
                "lat": average(places[column][0], places[column][2], 4),
                "lon": average(places[column][1], places[column][2], 4),
                "temperature": [average(*cells.get((column, i), (0, 0)), 2) for i in range(deepest // step)],
            } for column in columns],
        }

    for line in LINES:
        yield line[0], lambda line=line: build(*line)


def readings(item):
    surface = next((t for column in reversed(item["columns"]) for t in column["temperature"][:1] if t is not None), None)
    return {"unit": "degC", "values": {"surfaceTemperature": surface}, "name": item["name"], "lat": item["lat"], "lon": item["lon"]}
