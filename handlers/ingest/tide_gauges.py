"""NOAA CO-OPS tide gauges: observed water level, predicted tide, and the difference between them.

NOAA's own hourly product is only published after a month is verified, so the hours here are averaged from the
6-minute preliminary readings. Heights are metres above mean sea level (NOAA's MSL datum for each station).
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from urllib.parse import urlencode

from handlers.ingest import fetch
from handlers.ingest.timebins import hour_of, hourly, iso, parse

ID = "tide-gauges"
API = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter"
PANEL_DAYS = 30
REQUEST_DAYS = 30  # one request can cover at most a month of 6-minute readings
AT_ONCE = 4  # requests, so years of every gauge fit in one run
HIGHS = ("anomaly",)  # a daily mean would hide a storm surge
SAMPLES_PER_HOUR = 10

# The gauges on or near the open coast, south to north, from NOAA's station list. Those up rivers and inside Puget
# Sound, San Francisco Bay and Long Beach harbor are left out, apart from Seattle, which has the long record the scope
# document compares with. La Jolla is left out because it has stopped reporting.
STATIONS = [
    ("9410170", "San Diego", "CA", 32.71556, -117.17667),
    ("9410660", "Los Angeles", "CA", 33.72, -118.272),
    ("9410840", "Santa Monica", "CA", 34.0083, -118.5),
    ("9411340", "Santa Barbara", "CA", 34.40459, -119.6925),
    ("9412110", "Port San Luis", "CA", 35.16889, -120.75417),
    ("9413450", "Monterey", "CA", 36.60889, -121.89139),
    ("9414290", "San Francisco", "CA", 37.80631, -122.46589),
    ("9415020", "Point Reyes", "CA", 37.99417, -122.97361),
    ("9416841", "Arena Cove", "CA", 38.91456, -123.71108),
    ("9418767", "North Spit", "CA", 40.76691, -124.21735),
    ("9419750", "Crescent City", "CA", 41.74561, -124.18439),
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
    return answer.get("data") or answer.get("predictions") or [], raw, answer.get("error", {}).get("message", "no data")


def collect(now, keep_raw, days=None, get_json=fetch.get_json):
    """Yields (item id, a function that builds the item), so one bad station does not stop the others."""
    hours = (days or PANEL_DAYS) * 24
    start = hour_of(now) - timedelta(hours=hours - 1)
    months = [start + timedelta(days=n) for n in range(0, days or PANEL_DAYS, REQUEST_DAYS)]

    def everything(station_id, product, **extra):
        def month(first):
            last = min(now, first + timedelta(days=REQUEST_DAYS, minutes=-6))
            return first, *_series(station_id, product, first, last, get_json, **extra)

        rows = []
        with ThreadPoolExecutor(AT_ONCE) as pool:
            for first, some, raw, said in pool.map(month, months):
                keep_raw(f"{station_id}/{product}-{first:%Y%m%d}.json", raw)
                rows += some
        if not rows:  # a month without readings is a gap, but none at all is trouble
            raise fetch.SourceError(f"{product}: {said}")
        return rows

    def build(station_id, name, state, lat, lon):
        rows = everything(station_id, "water_level")
        tide = everything(station_id, "predictions", interval="6")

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
            "observed": hourly(good, start, hours, 3, half),
            "predicted": hourly(tides.items(), start, hours, 3, half),
            "anomaly": hourly(gaps, start, hours, 3, half),
        }

    for station in STATIONS:
        yield station[0], lambda station=station: build(*station)


def readings(item):
    return {"unit": "m", "values": item["latest"], "name": item["name"], "lat": item["lat"], "lon": item["lon"]}
