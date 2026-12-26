"""/public/*: what the public site reads. NO SIGN-IN, by design: anyone on the internet may read these.

They come in through the public site's CloudFront, which signs each request (README, "How the APIs are protected").

Only GET routes belong here, and only data that may be shown to everyone.
"""
from datetime import datetime, timezone

from handlers.common.http import HttpError, Router
from handlers.common.models import (Buoy, BuoyPanel, CameraList, Catalog, GliderLine, GliderPanel, MapField, MapLayerList,
                                    Mooring, MooringPanel, ReadingList, SectionList, SharedDashboard, TideGauge, TideGaugePanel)
from handlers import dashboards
from handlers.cameras import CAMERAS
from handlers.ingest import maps
from handlers.ingest.catalog import CATALOG
from handlers.ingest.files import get_files, history_key, panel_key, read_json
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


def _panel(source, query):
    panel, box = _stored(panel_key(source)), _box(query)
    if box is None:
        return panel
    west, south, east, north = box

    def inside(item):  # a glider line is in if any part of it is
        return any(place["lat"] is not None and place["lon"] is not None
                   and west <= place["lon"] <= east and south <= place["lat"] <= north
                   for place in (item, *item.get("columns", [])))

    return {**panel, "items": [item for item in panel["items"] if inside(item)]}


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


# ---------- The past year of one station, in the same shape as its panel item ----------
@router.route("GET", "/public/history/tide-gauges/{item}", returns=TideGauge)
def tide_gauge_history(_principal, _store, params, _body, _query):
    """Up to a year of one tide gauge."""
    return _stored(history_key("tide-gauges", params["item"]))


@router.route("GET", "/public/history/chaba-surface-temperature/{item}", returns=Mooring)
def mooring_history(_principal, _store, params, _body, _query):
    """Up to a year of one mooring."""
    return _stored(history_key("chaba-surface-temperature", params["item"]))


@router.route("GET", "/public/history/gliders/{item}", returns=GliderLine)
def glider_history(_principal, _store, params, _body, _query):
    """Up to a year of one glider line, counted back from its newest dive."""
    return _stored(history_key("gliders", params["item"]))


@router.route("GET", "/public/history/buoys/{item}", returns=Buoy)
def buoy_history(_principal, _store, params, _body, _query):
    """Up to a year of one buoy."""
    return _stored(history_key("buoys", params["item"]))


# ---------- Maps ----------
@router.route("GET", "/public/maps", returns=MapLayerList)
def list_maps(_principal, _store, _params, _body, _query):
    """The map layers and the days each one has, for the past year."""
    now = datetime.now(timezone.utc)
    return {"layers": [maps.describe(get_files(), layer, now) for layer in maps.LAYERS]}


@router.route("GET", "/public/maps/{layer}/{date}", returns=MapField)
def map_field(_principal, _store, params, _body, query):
    """One day of one map layer, or with ?box= only that part of it."""
    field, box = _stored(maps.map_key(params["layer"], params["date"])), _box(query)
    return field if box is None else maps.crop(field, *box)


@router.route("GET", "/public/cameras", returns=CameraList)
def cameras(_principal, _store, _params, _body, _query):
    """Beach cameras, each with its live video stream and a link to its own page."""
    return {"cameras": CAMERAS}


@router.route("GET", "/public/catalog", returns=Catalog)
def catalog(_principal, _store, _params, _body, _query):
    """Every dataset: what it measures, who provides it, and what to know before using it."""
    return {"datasets": CATALOG}


@router.route("GET", "/public/dashboards/{link}", returns=SharedDashboard)
def shared_dashboard(_principal, store, params, _body, _query):
    """The dashboard behind a public link, and nothing else about its workspace."""
    shown = dashboards.shared(store, params["link"])
    if shown is None:
        raise HttpError(404, "There is no dashboard at this address.")
    return shown


def handler(event, context=None):
    return router.dispatch(event)
