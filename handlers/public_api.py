"""/public/*: what the public site reads. NO SIGN-IN, by design: anyone on the internet may call these.

Only GET routes belong here, and only data that may be shown to everyone.
"""
from handlers.common.http import HttpError, Router
from handlers.common.models import GliderPanel, MooringPanel, ReadingList, SectionList, TideGaugePanel
from handlers.ingest.files import get_files, read_panel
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


def _panel(source):
    panel = read_panel(get_files(), source)
    if panel is None:
        raise HttpError(404, "This data has not been collected yet.")
    return panel


@router.route("GET", "/public/panels/tide-gauges", returns=TideGaugePanel)
def tide_gauges(_principal, _store, _params, _body, _query):
    """Water level, predicted tide and their difference at each tide gauge, for the past 30 days."""
    return _panel("tide-gauges")


@router.route("GET", "/public/panels/chaba-surface-temperature", returns=MooringPanel)
def chaba_surface_temperature(_principal, _store, _params, _body, _query):
    """Surface temperature at the Cha'Ba mooring for the past year."""
    return _panel("chaba-surface-temperature")


@router.route("GET", "/public/panels/gliders", returns=GliderPanel)
def gliders(_principal, _store, _params, _body, _query):
    """Temperature by depth over each glider line's most recent 90 days."""
    return _panel("gliders")


def handler(event, context=None):
    return router.dispatch(event)
