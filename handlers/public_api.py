"""/public/*: what the public site reads. NO SIGN-IN, by design: anyone on the internet may read these.

They come in through the public site's CloudFront, which signs each request (README, "How the APIs are protected").

Only GET routes belong here, and only data that may be shown to everyone. The one exception is POST
/public/wave-sessions/{camera}, where visitors send in the waves their browser traced: handlers/wave_sessions.py has its rules.
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from handlers.common.http import HttpError, Router
from handlers.common.models import (BeatAnswer, Buoy, BuoyPanel, CameraList, CameraMonths, Catalog, ComparisonList, FloodPanel,
                                    ForecastPanel, GliderLine, GliderPanel, MapField, MapLayerList, MonthOfPhotos, Mooring,
                                    MooringPanel, PlanktonPanel, ReadingList, RunningSessions, SeaPanel, SectionList, SharedDashboard,
                                    TideGauge, TideGaugePanel, UpwellingPanel, WarningPanel, WaveBeat, WaveForecastPanel,
                                    WeatherPanel, WeatherStation)
from handlers import camera_photos, dashboards, wave_sessions
from handlers.ingest import chlorophyll, history, maps, oisst, waves
from handlers.ingest.catalog import CATALOG
from handlers.ingest.files import coverage_key, get_files, history_key, panel_key, read_json
from handlers.sections import SECTIONS

router = Router(public=True, cache="public, max-age=60")


@router.route("GET", "/public/sections", returns=SectionList)
def list_sections(_principal, _store, _params, _body, _query):
    """The parts of the dashboard and whether each is live."""
    return {"sections": SECTIONS}


@router.route("GET", "/public/readings", returns=ReadingList)
def list_readings(_principal, store, _params, _body, _query):
    """The newest good reading of every station, for a map."""
    return {"readings": sorted(store.all("readings"), key=lambda row: row["seriesId"])}


def _layers():
    return *maps.LAYERS, oisst.MAP, waves.MAP, chlorophyll.MAP


def _stored(key):
    found = read_json(get_files(), key)
    if found is None:
        raise HttpError(404, "This data has not been collected.")
    return found


def _box(query):
    """?box=west,south,east,north in degrees, to load one stretch of coast without the rest. None without it."""
    if "box" not in query:
        return None
    try:
        west, south, east, north = (float(edge) for edge in query["box"].split(","))
    except ValueError:
        west = south = east = north = 0
    if not (-180 <= west < east <= 180 and -90 <= south < north <= 90):
        raise HttpError(400, "box is west,south,east,north in degrees, such as -128,40.4,-121.8,49.4.")
    return west, south, east, north


def _period(query):
    """?from=2023-01-01&to=2023-03-31, both days included, UTC. None without them."""
    if "from" not in query and "to" not in query:
        return None
    try:
        first, last = (datetime.strptime(query.get(name, ""), "%Y-%m-%d").replace(tzinfo=timezone.utc)
                       for name in ("from", "to"))
    except ValueError:
        raise HttpError(400, "Give both from and to as days, such as from=2023-01-01&to=2023-03-31.")
    if not timedelta(0) <= last - first <= timedelta(days=history.BACKFILL_DAYS):
        raise HttpError(400, "to must be the same day as from or later, and at most five years later.")
    return first, last + timedelta(days=1)


def _panel(source, query, dated=True):
    """`dated` panels take ?from= and ?to=. The others hold all there is, or a forecast."""
    panel, box, period = _stored(panel_key(source)), _box(query), _period(query) if dated else None
    items = panel["items"]
    if box:
        west, south, east, north = box

        def inside(item):  # a glider line is in if any part of it is, and so is a warning
            if "zones" in item:  # better one too many than to leave out a warning nobody could place
                return not item["zones"] or any(zone["west"] <= east and zone["east"] >= west and zone["south"] <= north
                                                and zone["north"] >= south for zone in item["zones"])
            return any(place["lat"] is not None and place["lon"] is not None
                       and west <= place["lon"] <= east and south <= place["lat"] <= north
                       for place in (item, *item.get("columns", [])))

        items = [item for item in items if inside(item)]
    if period:
        files = get_files()
        with ThreadPoolExecutor(8) as pool:
            items = [item for item in pool.map(lambda item: history.during(files, source, item, *period), items) if item]
    return {**panel, "items": items}


def _history(source, params, query):
    """The past year, or with ?from= and ?to= any period of the past five."""
    period = _period(query)
    if not period:
        return _stored(history_key(source, params["item"]))
    item = next((item for item in _stored(panel_key(source))["items"] if item["id"] == params["item"]), None)
    found = item and history.during(get_files(), source, item, *period)
    if not found:
        raise HttpError(404, "There is no data for that period.")
    return found


@router.route("GET", "/public/panels/tide-gauges", returns=TideGaugePanel)
def tide_gauges(_principal, _store, _params, _body, query):
    """Water level, predicted tide and their difference at each tide gauge, for the past 30 days."""
    return _panel("tide-gauges", query)


@router.route("GET", "/public/panels/chaba-surface-temperature", returns=MooringPanel)
def chaba_surface_temperature(_principal, _store, _params, _body, query):
    """Surface temperature at the Cha'Ba mooring for the past year."""
    return _panel("chaba-surface-temperature", query)


@router.route("GET", "/public/panels/gliders", returns=GliderPanel)
def gliders(_principal, _store, _params, _body, query):
    """Temperature by depth over each glider line's most recent 90 days."""
    return _panel("gliders", query)


@router.route("GET", "/public/panels/buoys", returns=BuoyPanel)
def buoys(_principal, _store, _params, _body, query):
    """Water temperature and wave height at each offshore buoy, for the past 30 days."""
    return _panel("buoys", query)


@router.route("GET", "/public/panels/flood-days", returns=FloodPanel)
def flood_days(_principal, _store, _params, _body, query):
    """Days with coastal flooding at each tide gauge that has flood levels, for as long as it has measured."""
    return _panel("flood-days", query, dated=False)


@router.route("GET", "/public/panels/wave-forecast", returns=WaveForecastPanel)
def wave_forecast(_principal, _store, _params, _body, query):
    """Forecast waves at each buoy, hour by hour for 16 days."""
    return _panel("wave-forecast", query, dated=False)


@router.route("GET", "/public/panels/weather", returns=WeatherPanel)
def weather(_principal, _store, _params, _body, query):
    """Wind, air temperature, pressure and visibility along the coast, for the past 30 days. Refreshed every 20 minutes."""
    return _panel("weather", query)


@router.route("GET", "/public/panels/weather-forecast", returns=ForecastPanel)
def weather_forecast(_principal, _store, _params, _body, query):
    """The week's weather at each tide gauge, by half days."""
    return _panel("weather-forecast", query, dated=False)


@router.route("GET", "/public/panels/warnings", returns=WarningPanel)
def warnings(_principal, _store, _params, _body, query):
    """Coastal and marine warnings in force."""
    return _panel("warnings", query, dated=False)


@router.route("GET", "/public/panels/sst-since-1981", returns=SeaPanel)
def sea_since_1981(_principal, _store, _params, _body, _query):
    """Monthly sea surface temperature along four stretches of coast. ?box= does nothing here: there are only four."""
    return _stored(panel_key(oisst.PANEL))


@router.route("GET", "/public/panels/upwelling", returns=UpwellingPanel)
def upwelling(_principal, _store, _params, _body, _query):
    """Upwelling by month and season since 1988, along four stretches of coast. ?box= does nothing here."""
    return _stored(panel_key("upwelling"))


@router.route("GET", "/public/panels/chlorophyll-since-2003", returns=PlanktonPanel)
def plankton_since_2003(_principal, _store, _params, _body, _query):
    """Monthly plankton against normal near the shore, along four stretches of coast. ?box= does nothing here."""
    return _stored(panel_key(chlorophyll.PANEL))


# ---------- One station over a longer time, in the same shape as its panel item ----------
@router.route("GET", "/public/history/tide-gauges/{item}", returns=TideGauge)
def tide_gauge_history(_principal, _store, params, _body, query):
    """Up to a year of one tide gauge."""
    return _history("tide-gauges", params, query)


@router.route("GET", "/public/history/chaba-surface-temperature/{item}", returns=Mooring)
def mooring_history(_principal, _store, params, _body, query):
    """Up to a year of one mooring."""
    return _history("chaba-surface-temperature", params, query)


@router.route("GET", "/public/history/gliders/{item}", returns=GliderLine)
def glider_history(_principal, _store, params, _body, query):
    """Up to a year of one glider line, counted back from its newest dive."""
    return _history("gliders", params, query)


@router.route("GET", "/public/history/buoys/{item}", returns=Buoy)
def buoy_history(_principal, _store, params, _body, query):
    """Up to a year of one buoy."""
    return _history("buoys", params, query)


@router.route("GET", "/public/history/weather/{item}", returns=WeatherStation)
def weather_history(_principal, _store, params, _body, query):
    """Up to a year of one weather station."""
    return _history("weather", params, query)


# ---------- Maps ----------
@router.route("GET", "/public/maps", returns=MapLayerList)
def list_maps(_principal, _store, _params, _body, _query):
    """The map layers and the days each one has, up to five years back."""
    now = datetime.now(timezone.utc)
    return {"layers": [maps.describe(get_files(), layer, now) for layer in _layers()]}


@router.route("GET", "/public/maps/{layer}/{date}", returns=MapField)
def map_field(_principal, _store, params, _body, query):
    """One day of one map layer, or with ?box= only that part of it."""
    field, box = _stored(maps.map_key(params["layer"], params["date"])), _box(query)
    return field if box is None else maps.crop(field, *box)


@router.route("GET", "/public/cameras", returns=CameraList)
def cameras(_principal, _store, _params, _body, _query):
    """Beach cameras with their live video, buoy cameras, and the newest photo we keep from each."""
    return {"cameras": camera_photos.listed(get_files())}


@router.route("GET", "/public/cameras/{camera}/months", returns=CameraMonths)
def camera_months(_principal, _store, params, _body, _query):
    """The months a camera has photos from."""
    return camera_photos.months(get_files(), params["camera"])


@router.route("GET", "/public/cameras/{camera}/photos/{month}", returns=MonthOfPhotos)
def camera_month(_principal, _store, params, _body, _query):
    """Every photo from one camera in one month, such as 2026-12, oldest first."""
    return {"photos": camera_photos.month(get_files(), params["camera"], params["month"])}


@router.route("GET", "/public/comparisons", returns=ComparisonList)
def comparisons(_principal, _store, _params, _body, _query):
    """Pairs of photos an admin has chosen to show."""
    return {"comparisons": camera_photos.comparisons(get_files())}


# ---------- Recording waves together ----------
@router.route("GET", "/public/wave-sessions", returns=RunningSessions, cache="no-store")
def running_wave_sessions(_principal, store, _params, _body, _query):
    """The cameras where waves are being recorded right now."""
    return {"sessions": wave_sessions.running(store)}


@router.route("POST", "/public/wave-sessions/{camera}", body=WaveBeat, returns=BeatAnswer, cache="no-store")
def wave_beat(_principal, store, params, body, _query):
    """Start a session, or stay with the one that runs. One browser's readings are kept at a time; the answer says whose."""
    return wave_sessions.beat(store, params["camera"], body)


@router.route("GET", "/public/catalog", returns=Catalog)
def catalog(_principal, _store, _params, _body, _query):
    """Every dataset: what it measures, who provides it, and what to know before using it."""
    files, now = get_files(), datetime.now(timezone.utc)
    layers = {layer.ID: layer for layer in _layers()}

    def reach(source):
        if source in layers:
            described = maps.describe(files, layers[source], now)
            return next(iter(described["dates"]), None), described["newestDataAt"]
        panel = read_json(files, panel_key(source)) or {"items": []}
        return ((read_json(files, coverage_key(source)) or {}).get("firstDataAt"),
                max((item["newestDataAt"] for item in panel["items"]), default=None))

    with ThreadPoolExecutor(8) as pool:
        reaches = pool.map(reach, [entry["id"] for entry in CATALOG])
        return {"datasets": [{**entry, "firstDataAt": first, "newestDataAt": newest}
                             for entry, (first, newest) in zip(CATALOG, reaches)]}


@router.route("GET", "/public/dashboards/{link}", returns=SharedDashboard)
def shared_dashboard(_principal, store, params, _body, _query):
    """The dashboard behind a public link, and nothing else about its workspace."""
    shown = dashboards.shared(store, params["link"])
    if shown is None:
        raise HttpError(404, "There is no dashboard at this address.")
    return shown


def handler(event, context=None):
    return router.dispatch(event)
