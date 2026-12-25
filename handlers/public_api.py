"""/public/*: what the public site reads. NO SIGN-IN, by design: anyone on the internet may call these.

Only GET routes belong here, and only data that may be shown to everyone.
"""
from handlers.common.http import Router
from handlers.common.models import SectionList
from handlers.sections import SECTIONS

router = Router(public=True, cache="public, max-age=60")


@router.route("GET", "/public/sections", returns=SectionList)
def list_sections(_principal, _store, _params, _body, _query):
    """The parts of the dashboard and whether each is live."""
    return {"sections": SECTIONS}


def handler(event, context=None):
    return router.dispatch(event)
