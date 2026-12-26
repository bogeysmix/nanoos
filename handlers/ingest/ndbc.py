"""Readings from NOAA's National Data Buoy Center: buoys, and the weather stations on headlands and piers.

Read from NOAA CoastWatch's copy, which holds decades and the past half hour in one dataset.
"""
from handlers.ingest import fetch
from handlers.ingest.timebins import iso, parse

SERVER = "https://coastwatch.pfeg.noaa.gov/erddap"
DATASET = "cwwcNDBCMet"
AREA = ("latitude>=32", "latitude<=50", "longitude>=-132", "longitude<=-117")
# The dataset holds what the instruments sent, faults included: its water temperatures begin at -98.7 C.
PLAUSIBLE = {"WTMP": (-2.0, 35.0), "WVHT": (0.0, 30.0), "WSPD": (0.0, 75.0), "GST": (0.0, 100.0), "WD": (0.0, 360.0),
             "ATMP": (-30.0, 50.0), "BAR": (900.0, 1080.0)}


def one(station, columns, since, get):
    """(rows, the raw CSV) for one station."""
    rows, raw = fetch.erddap_rows(SERVER, DATASET, ("time", *columns), f'station="{station}"', f"time>={iso(since)}", fetch=get)
    return list(rows), raw


def every(columns, since, get):
    """(station -> its rows, the raw CSV) for the whole coast in one request: quick, for days and not for years."""
    rows, raw = fetch.erddap_rows(SERVER, DATASET, ("station", "time", *columns), f"time>={iso(since)}", *AREA, fetch=get)
    stations = {}
    for row in rows:
        stations.setdefault(row["station"], []).append(row)
    return stations, raw


def good(rows, column):
    """(time, value) for each reading that can be true."""
    low, high = PLAUSIBLE[column]
    pairs = ((parse(row["time"]), fetch.number(row[column])) for row in rows)
    return [(at, value) for at, value in pairs if value is not None and low <= value <= high]
