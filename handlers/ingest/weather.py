"""The weather along the coast now: wind, air temperature, pressure and visibility.

Three kinds of station. Buoys and shore stations come from NDBC (ndbc.py) and measure no visibility. Coastal airports
do, and come from the Aviation Weather Center's hourly reports. A station that is also one of our buoys or tide gauges
carries the same id, so the site can draw it once.

A "live" run every 20 minutes reads the past hours of all stations in a few requests and only updates the panel. The
daily run reads the past days again and adds them to the history. A backfill reads five years for the NDBC stations.
The airports' server keeps two weeks, so their history begins when we did.
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from handlers.ingest import buoys, fetch, ndbc, tide_gauges
from handlers.ingest.timebins import bearing, hour_of, hourly, iso

ID = "weather"
PANEL_DAYS = 30
READ_DAYS = 5
LIVE_HOURS = 6
HIGHS = ("windGust",)  # a daily mean would hide a storm
BEARINGS = ("windDirection",)
CURRENT = timedelta(hours=2)  # a station's instruments report at different minutes
COLUMNS = {"windSpeed": "WSPD", "windGust": "GST", "windDirection": "WD", "airTemperature": "ATMP", "pressure": "BAR"}
DIGITS = {"windSpeed": 1, "windGust": 1, "windDirection": 0, "airTemperature": 1, "pressure": 1, "visibility": 1}

# Our buoys that carry a weather mast, but not the wave buoys.
AT_SEA = {"46087", "46088", "46041", "46005", "46029", "46089", "46050", "46015", "46002", "46027", "46022", "46014", "46026",
          "46059", "46042", "46028", "46054", "46069", "46025", "46047", "46119", "46118", "46099", "46097", "46013",
          "46092", "46011", "46053", "46086"}
# NDBC's name for the station at each of our tide gauges that also measures weather.
AT_GAUGES = {"CPNW1": "9449424", "PTAW1": "9444090", "LAPW1": "9442396", "WPTW1": "9441102", "TOKW1": "9440910",
             "ASTO3": "9439040", "CHAO3": "9432780", "CECC1": "9419750", "HBYC1": "9418767", "ANVC1": "9416841",
             "FTPC1": "9414290", "MEYC1": "9413450", "NTBC1": "9411340", "ICAC1": "9410840", "NEAW1": "9443090",
             "SBEO3": "9435380", "PRYC1": "9415020", "PSLC1": "9412110", "OHBC1": "9410660", "SDBC1": "9410170",
             "EBSW1": "9447130"}
_GAUGES = {station[0]: station for station in tide_gauges.STATIONS}
# Shore stations away from our gauges, under NDBC's own code.
SHORE = [
    ("FRDW1", "Friday Harbor", "WA", 48.545, -123.012),
    ("SISW1", "Smith Island", "WA", 48.321, -122.831),
    ("PTWW1", "Port Townsend", "WA", 48.111, -122.76),
    ("WPOW1", "West Point, Seattle", "WA", 47.662, -122.435),
    ("DESW1", "Destruction Island", "WA", 47.675, -124.485),
    ("NWPO3", "Newport", "OR", 44.613, -124.068),
    ("PORO3", "Port Orford harbor", "OR", 42.739, -124.498),
    ("PTGC1", "Point Arguello", "CA", 34.577, -120.647),
    ("LJAC1", "La Jolla", "CA", 32.867, -117.257),
]
NDBC_STATIONS = [
    *((*station, station[0]) for station in buoys.STATIONS if station[0] in AT_SEA),
    *((*_GAUGES[gauge], code) for code, gauge in AT_GAUGES.items()),
    *((*station, station[0]) for station in SHORE),
]
AIRPORTS = [
    ("KBLI", "Bellingham airport", "WA", 48.799, -122.541),
    ("KFHR", "Friday Harbor airport", "WA", 48.52, -123.026),
    ("KNUW", "Whidbey Island air station", "WA", 48.355, -122.664),
    ("KCLM", "Port Angeles airport", "WA", 48.122, -123.507),
    ("KUIL", "Quillayute airport", "WA", 47.937, -124.558),
    ("KBFI", "Boeing Field, Seattle", "WA", 47.546, -122.315),
    ("KHQM", "Hoquiam airport", "WA", 46.973, -123.931),
    ("KAST", "Astoria airport", "OR", 46.157, -123.883),
    ("KTMK", "Tillamook airport", "OR", 45.421, -123.814),
    ("KONP", "Newport airport", "OR", 44.583, -124.058),
    ("K6S2", "Florence airport", "OR", 43.984, -124.11),
    ("KOTH", "North Bend airport", "OR", 43.419, -124.244),
    ("KCEC", "Crescent City airport", "CA", 41.784, -124.238),
    ("KACV", "Arcata airport", "CA", 40.978, -124.105),
    ("KHAF", "Half Moon Bay airport", "CA", 37.514, -122.5),
    ("KSFO", "San Francisco airport", "CA", 37.62, -122.366),
    ("KWVI", "Watsonville airport", "CA", 36.939, -121.79),
    ("KMRY", "Monterey airport", "CA", 36.59, -121.849),
    ("KSBP", "San Luis Obispo airport", "CA", 35.238, -120.644),
    ("KVBG", "Vandenberg air base", "CA", 34.733, -120.583),
    ("KSBA", "Santa Barbara airport", "CA", 34.424, -119.843),
    ("KOXR", "Oxnard airport", "CA", 34.2, -119.204),
    ("KSMO", "Santa Monica airport", "CA", 34.021, -118.447),
    ("KLAX", "Los Angeles airport", "CA", 33.938, -118.387),
    ("KAVX", "Catalina Island airport", "CA", 33.404, -118.415),
    ("KLGB", "Long Beach airport", "CA", 33.812, -118.147),
    ("KSNA", "Santa Ana airport", "CA", 33.68, -117.868),
    ("KNSI", "San Nicolas Island airfield", "CA", 33.234, -119.456),
    ("KNUC", "San Clemente Island airfield", "CA", 33.022, -118.583),
    ("KOKB", "Oceanside airport", "CA", 33.22, -117.35),
    ("KSAN", "San Diego airport", "CA", 32.736, -117.197),
]
METAR = "https://aviationweather.gov/api/data/metar"
METARS_AT_MOST = 400  # in one answer. It leaves out the oldest and does not say so
AIRPORTS_PER_REQUEST = 10
AT_ONCE = 4
KNOT, MILE = 0.514444, 1.609344  # in metres a second, in kilometres
UNITS = "wind in m/s, windDirection in degrees it comes from, airTemperature in degC, pressure in hPa, visibility in km"


def _visibility(said):
    """Kilometres. The airports stop counting at 10 miles and send "10+"."""
    value = fetch.number(str(said).removesuffix("+"))
    return None if value is None else value * MILE


def _reports(rows):
    """What one airport sent, as measure -> [(time, value)]."""
    found = {name: [] for name in DIGITS}
    for row in sorted(rows, key=lambda row: row["obsTime"]):
        at, wind, gust = datetime.fromtimestamp(row["obsTime"], timezone.utc), row.get("wspd"), row.get("wgst")
        direction = row.get("wdir")  # "VRB" when it keeps changing, and 0 when there is no wind to have one
        values = {"windSpeed": None if wind is None else wind * KNOT, "windGust": None if gust is None else gust * KNOT,
                  "windDirection": direction if wind and isinstance(direction, (int, float)) else None,
                  "airTemperature": row.get("temp"), "pressure": row.get("slp") or row.get("altim"),
                  "visibility": _visibility(row.get("visib"))}
        for name, value in values.items():
            if value is not None:
                found[name].append((at, value))
    return found


def collect(now, keep_raw, days=None, get=fetch.get, get_json=fetch.get_json, live=False):
    hours = LIVE_HOURS if live else (days or READ_DAYS) * 24
    start = hour_of(now) - timedelta(hours=hours - 1)
    asked = {}

    def once(name, ask):
        """The answer to a request that many stations share. If it failed, it failed for each of them."""
        if name not in asked:
            try:
                asked[name] = ask()
            except Exception as err:
                asked[name] = err
        if isinstance(asked[name], Exception):
            raise asked[name]
        return asked[name]

    def whole_coast():
        stations, raw = ndbc.every(COLUMNS.values(), start, get)
        keep_raw("ndbc.csv", raw)
        return stations

    def airports():
        # Few enough stations to a request that a report every 20 minutes still fits in one answer.
        size = AIRPORTS_PER_REQUEST if live else 1
        ids = [airport[0] for airport in AIRPORTS]

        def some(first):
            wanted = ids[first:first + size]
            url = f"{METAR}?ids={','.join(wanted)}&format=json&hours={min(hours, READ_DAYS * 24)}"
            try:
                rows, raw = get_json(url)
            except Exception as err:
                return dict.fromkeys(wanted, err)
            keep_raw(f"metar-{wanted[0]}.json", raw)
            return {station: [row for row in rows if row["icaoId"] == station] for station in wanted}

        with ThreadPoolExecutor(AT_ONCE) as pool:
            return {station: rows for part in pool.map(some, range(0, len(ids), size)) for station, rows in part.items()}

    def build(series, station, name, state, lat, lon):
        times = [at for values in series.values() for at, _ in values]
        if not times:
            raise fetch.Silent("no weather in all that time")
        last = max(times)

        def current(measure):
            at, value = max(series[measure], default=(None, None))
            return round(value, DIGITS[measure]) if at and last - at <= CURRENT else None

        latest = {measure: current(measure) for measure in DIGITS}
        if latest["windSpeed"] == 0:
            latest["windDirection"] = None  # what it was before the wind died
        return {
            "id": station, "name": name, "state": state, "lat": lat, "lon": lon, "newestDataAt": iso(last),
            "latest": latest, "startAt": iso(start),
            **{measure: hourly(series[measure], start, hours, digits,
                               how=bearing if measure in BEARINGS else max if measure == "windGust" else None)
               for measure, digits in DIGITS.items()},
        }

    def from_ndbc(*place, code):
        if days:
            rows, raw = ndbc.one(code, COLUMNS.values(), start, get)
            keep_raw(f"{code}.csv", raw)
        else:
            rows = once("ndbc", whole_coast).get(code, [])
        series = {measure: ndbc.good(rows, column) for measure, column in COLUMNS.items()}
        return build({**series, "visibility": []}, *place)

    def from_airport(*place):
        rows = once("airports", airports)[place[0]]
        if isinstance(rows, Exception):
            raise rows
        return build(_reports(rows), *place)

    for *place, code in NDBC_STATIONS:
        yield place[0], lambda place=place, code=code: from_ndbc(*place, code=code)
    for place in AIRPORTS:
        yield place[0], lambda place=place: from_airport(*place)


def readings(item):
    return {"unit": UNITS, "values": item["latest"], "name": item["name"], "lat": item["lat"], "lon": item["lon"]}
