"""NOAA CO-OPS tide gauges: observed water level, predicted tide, and the difference between them.

NOAA's own hourly product is only published after a month is verified, so the hours here are averaged from the
6-minute preliminary readings. Heights are metres above mean sea level (NOAA's MSL datum for each station).
"""
from datetime import timedelta
from urllib.parse import urlencode

from handlers.ingest import fetch
from handlers.ingest.timebins import hour_of, hourly, iso, parse

ID = "tide-gauges"
API = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter"
DAYS = 30  # one request can cover at most a month of 6-minute readings
HOURS = DAYS * 24
SAMPLES_PER_HOUR = 10

# The gauges on or near the open coast, south to north, from NOAA's station list. The Columbia River and inner
# Puget Sound gauges are left out, apart from Seattle, which has the long record the scope document compares with.
STATIONS = [
    ("9432780", "Charleston", "OR", 43.345, -124.322),
    ("9435380", "South Beach", "OR", 44.62545, -124.04495),
    ("9437540", "Garibaldi", "OR", 45.55453, -123.91895),
    ("9439040", "Astoria", "OR", 46.20731, -123.7683),
    ("9440581", "Cape Disappointment", "WA", 46.28103, -124.04628),
    ("9440910", "Toke Point", "WA", 46.7075, -123.96694),
    ("9441102", "Westport", "WA", 46.90431, -124.10508),
    ("9442396", "La Push", "WA", 47.91284, -124.63574),
    ("9443090", "Neah Bay", "WA", 48.37072, -124.60159),
    ("9444090", "Port Angeles", "WA", 48.125, -123.44),
    ("9447130", "Seattle", "WA", 47.60264, -122.3393),
    ("9449424", "Cherry Point", "WA", 48.86272, -122.75858),
]


def _failed_checks(flags):
    """NOAA's flags are 'count,flat,rate,limit'. Flat and rate-of-change mean a faulty sensor. The limit flag is
    kept: a real storm surge can set it, and that is what this panel is for."""
    parts = (flags or "").split(",")
    return len(parts) >= 3 and "1" in parts[1:3]


def _series(station, product, first, last, get_json, **extra):
    query = {"station": station, "product": product, "begin_date": first.strftime("%Y%m%d %H:%M"),
             "end_date": last.strftime("%Y%m%d %H:%M"), "datum": "MSL", "units": "metric", "time_zone": "gmt",
             "format": "json", "application": "coastal_dashboard", **extra}
    answer, raw = get_json(f"{API}?{urlencode(query)}")
    rows = answer.get("data") or answer.get("predictions")
    if not rows:
        raise fetch.SourceError(f"{product}: {answer.get('error', {}).get('message', 'no data')}".strip())
    return rows, raw


def collect(now, keep_raw, get_json=fetch.get_json):
    """Yields (item id, a function that builds the item), so one bad station does not stop the others."""
    start = hour_of(now) - timedelta(hours=HOURS - 1)

    def build(station_id, name, state, lat, lon):
        rows, raw = _series(station_id, "water_level", start, now, get_json)
        keep_raw(f"{station_id}/water_level.json", raw)
        tide, raw = _series(station_id, "predictions", start, now, get_json, interval="6")
        keep_raw(f"{station_id}/predictions.json", raw)

        readings = [(parse(row["t"]), None if _failed_checks(row.get("f")) else fetch.number(row["v"])) for row in rows]
        good = [reading for reading in readings if reading[1] is not None]
        if not good:
            raise fetch.SourceError("no reading passed NOAA's checks")
        tides = {parse(row["t"]): fetch.number(row["v"]) for row in tide}
        # Compared reading by reading, so a gap in one series cannot shift the hourly difference.
        gaps = [(at, value - tides[at]) for at, value in good if tides.get(at) is not None]
        half = SAMPLES_PER_HOUR // 2
        latest_at, latest = good[-1]
        predicted = tides.get(latest_at)
        return {
            "id": station_id, "name": name, "state": state, "lat": lat, "lon": lon,
            "newestDataAt": iso(latest_at),
            "latest": {"observed": round(latest, 3), "predicted": predicted,
                       "anomaly": None if predicted is None else round(latest - predicted, 3)},
            "startAt": iso(start),
            "observed": hourly(good, start, HOURS, 3, half),
            "predicted": hourly(tides.items(), start, HOURS, 3, half),
            "anomaly": hourly(gaps, start, HOURS, 3, half),
        }

    for station in STATIONS:
        yield station[0], lambda station=station: build(*station)


def readings(item):
    return {"unit": "m", "values": item["latest"], "name": item["name"], "lat": item["lat"], "lon": item["lon"]}
