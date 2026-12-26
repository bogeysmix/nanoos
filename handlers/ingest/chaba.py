"""Surface temperature at the Cha'Ba mooring off La Push.

NANOOS lists this as `chaba_hydro` but forwards every request to the University of Washington server that holds
it, over plain http. We read that server directly, by the name its certificate covers.

There are two sensors near the surface, at 1.0 m and 1.5 m, and they swap: when this was written every 1.0 m
temperature was blank and marked bad, and the good ones were at 1.5 m. So both are read, and the shallowest
one with good data in an hour is used.

That dataset begins in 2025. Older summers are in two others, read only when more than a year is asked for. Many
deployments had no sensor near the surface, so the years have long gaps.
"""
from collections import defaultdict
from datetime import timedelta

from handlers.ingest import fetch
from handlers.ingest.timebins import hour_of, iso, mean, parse

ID = "chaba-surface-temperature"
SERVER = "https://nwem.apl.uw.edu/erddap"
DATASET = "chaba_ctd_nrt"
OLDER = (("chaba_thermistor", "depth"), ("chaba_wqm_historic", "target_depth"))  # and what each calls depth
PANEL_DAYS = 365
SURFACE_METRES = 2
PASSED = "1"
COLUMNS = ("time", "sea_water_temperature", "sea_water_temperature_qc_aggregate")


def collect(now, keep_raw, days=None, get=fetch.get):
    def build():
        length = (days or PANEL_DAYS) * 24
        start = hour_of(now) - timedelta(hours=length - 1)
        rows = []
        for dataset, depth in ((DATASET, "depth"), *(OLDER if length > PANEL_DAYS * 24 else ())):
            some, raw = fetch.erddap_rows(SERVER, dataset, (*COLUMNS, depth), f"time>={iso(start)}",
                                          f"{depth}<={SURFACE_METRES}", fetch=get)
            keep_raw(f"{dataset}.csv", raw)
            rows += [{**row, "depth": row[depth]} for row in some]
        hours, newest = defaultdict(lambda: defaultdict(list)), None
        for row in rows:
            value, depth = fetch.number(row["sea_water_temperature"]), fetch.number(row["depth"])
            if row["sea_water_temperature_qc_aggregate"] != PASSED or value is None or depth is None:
                continue
            at = parse(row["time"])
            if at < start:
                continue
            hours[(at - start) // timedelta(hours=1)][depth].append(value)
            if newest is None or at > newest[0]:
                newest = (at, value, depth)
        if newest is None:
            raise fetch.SourceError("no surface temperature passed the quality checks in the past year")
        return {
            "id": "chaba", "name": "Cha'Ba", "lat": 47.965, "lon": -124.95,
            "newestDataAt": iso(newest[0]),
            "latest": {"temperature": round(newest[1], 2), "depth": newest[2]},
            "startAt": iso(start),
            "temperature": [mean(hours[i][min(hours[i])], 2) if i in hours else None for i in range(length)],
        }

    yield "chaba", build


def readings(item):
    return {"unit": "degC", "values": item["latest"], "name": item["name"], "lat": item["lat"], "lon": item["lon"]}
