"""Water temperature and wave height at offshore buoys from Washington to San Diego, from NOAA's National Data Buoy Center.

Read from NOAA CoastWatch's copy, which holds the past year and the past hour in one dataset. The CDIP wave buoys
report through NDBC too, so they are here under their NDBC numbers.

A whole year is read every day: it is one quick request per buoy, and a buoy that has been silent for months still
says when it last reported.
"""
from datetime import timedelta

from handlers.ingest import fetch
from handlers.ingest.timebins import hour_of, hourly, iso, parse

ID = "buoys"
PANEL_DAYS = 30
SERVER = "https://coastwatch.pfeg.noaa.gov/erddap"
DATASET = "cwwcNDBCMet"
DAYS = 365
HIGHS = ("waveHeight",)  # a daily mean would hide a big swell
COLUMNS = ("time", "WTMP", "WVHT")
CURRENT = timedelta(hours=3)  # waves come hourly and temperature more often, so the newest of each differ a little
PLAUSIBLE = {"WTMP": (-2.0, 35.0), "WVHT": (0.0, 30.0)}  # the dataset's own range runs from -98.7 C to 92 m

# NDBC number, name, state it lies off, position. Southern California has dozens, so there it is a spread of those
# that report both waves and temperature.
STATIONS = [
    ("46087", "Neah Bay", "WA", 48.494, -124.727),
    ("46088", "New Dungeness", "WA", 48.333, -123.167),
    ("46041", "Cape Elizabeth", "WA", 47.353, -124.731),
    ("46005", "Washington offshore", "WA", 46.1, -131.001),
    ("46029", "Columbia River Bar", "OR", 46.144, -124.51),
    ("46089", "Tillamook", "OR", 45.908, -125.76),
    ("46050", "Stonewall Bank", "OR", 44.641, -124.5),
    ("46015", "Port Orford", "OR", 42.747, -124.823),
    ("46002", "Oregon offshore", "OR", 42.57, -130.46),
    ("46027", "St Georges", "CA", 41.85, -124.381),
    ("46022", "Eel River", "CA", 40.763, -124.577),
    ("46211", "Grays Harbor", "WA", 46.857, -124.244),  # CDIP 036
    ("46243", "Clatsop Spit", "OR", 46.216, -124.128),  # CDIP 162
    ("46248", "Astoria Canyon", "OR", 46.133, -124.667),  # CDIP 179
    ("46229", "Umpqua Offshore", "OR", 43.769, -124.551),  # CDIP 139
    ("46213", "Cape Mendocino", "CA", 40.294, -124.74),  # CDIP 094
    ("46244", "Humboldt Bay", "CA", 40.888, -124.357),
    ("46014", "Point Arena", "CA", 39.196, -123.969),
    ("46214", "Point Reyes", "CA", 37.945, -123.47),
    ("46026", "San Francisco", "CA", 37.759, -122.833),
    ("46059", "West California", "CA", 38.047, -129.969),
    ("46042", "Monterey", "CA", 36.789, -122.404),
    ("46028", "Cape San Martin", "CA", 35.741, -121.884),
    ("46054", "West Santa Barbara", "CA", 34.274, -120.459),
    ("46069", "South Santa Rosa Island", "CA", 33.67, -120.2),
    ("46025", "Santa Monica Basin", "CA", 33.749, -119.053),
    ("46219", "San Nicolas Island", "CA", 33.221, -119.882),
    ("46047", "Tanner Bank", "CA", 32.433, -119.533),
    ("46222", "San Pedro", "CA", 33.618, -118.317),
    ("46224", "Oceanside", "CA", 33.179, -117.471),
    ("46232", "Point Loma South", "CA", 32.53, -117.431),
]


def collect(now, keep_raw, days=None, get=fetch.get):
    hours = (days or DAYS) * 24
    start = hour_of(now) - timedelta(hours=hours - 1)

    def build(station, name, state, lat, lon):
        rows, raw = fetch.erddap_rows(SERVER, DATASET, COLUMNS, f'station="{station}"', f"time>={iso(start)}", fetch=get)
        rows = list(rows)
        keep_raw(f"{station}.csv", raw)

        def good(column):
            low, high = PLAUSIBLE[column]
            pairs = ((parse(row["time"]), fetch.number(row[column])) for row in rows)
            return [(at, value) for at, value in pairs if value is not None and low <= value <= high]

        temperature, waves = good("WTMP"), good("WVHT")
        if not temperature and not waves:
            raise fetch.SourceError("no water temperature or wave height in all that time")
        last = max(at for at, _ in temperature + waves)

        def current(series, digits):
            at, value = max(series, default=(None, None))
            return round(value, digits) if at and last - at <= CURRENT else None

        return {
            "id": station, "name": name, "state": state, "lat": lat, "lon": lon, "newestDataAt": iso(last),
            "latest": {"temperature": current(temperature, 1), "waveHeight": current(waves, 2)},
            "startAt": iso(start),
            "temperature": hourly(temperature, start, hours, 2),
            "waveHeight": hourly(waves, start, hours, 2),
        }

    for station in STATIONS:
        yield station[0], lambda station=station: build(*station)


def readings(item):
    return {"unit": "temperature in degC, waveHeight in m", "values": item["latest"], "name": item["name"],
            "lat": item["lat"], "lon": item["lon"]}
