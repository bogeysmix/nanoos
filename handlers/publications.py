"""The hall of fame in the console: the lead scientist's publications as tiles, with the people they were written with.

THE RULES. Each is held by handlers/tests/test_publications.py.
1. ONLY ADMINS SEE AND CHANGE IT.
2. MOST OF IT SHIPS WITH THE SITE (handlers/publication_list.py). What is added in the page is stored.
3. NOTHING IS DELETED. A tile can be taken down, which also takes it out of what the analyst reads, and put back.
4. ONE TILE FOR EACH WORK, by its DOI or its address.
5. EVERY LINK IS https, so that a tile can never run code in the console.
"""
from handlers.admin_router import router
from handlers.common.audit import record
from handlers.common.auth import ADMINS
from handlers.common.http import HttpError
from handlers.common.models import NewPublication, PublicationDraft, PublicationLink, PublicationPatch, PublicationWall
from handlers.common.store import new_sortable_id, now_iso
from handlers.publication_list import LEAD, everything
from handlers.publication_lookup import look_up


def _listed(store):
    return {"lead": LEAD, "publications": everything(store)}


def _same_place(url):
    return url.lower().split("#")[0].rstrip("/").removeprefix("https://").removeprefix("www.")


def _refuse_twice(store, url, doi):
    for item in everything(store):
        if (doi and (item.get("doi") or "").lower() == doi.lower()) or _same_place(item["url"]) == _same_place(url):
            where = "It was taken down. You can put it back" if item.get("hidden") else "It is already here"
            raise HttpError(409, f"{where}: {item['title']}")


@router.route("GET", "/admin/publications", ADMINS, returns=PublicationWall)
def list_publications(_principal, store, _params, _body, _query):
    """Every publication, newest first, also the ones that were taken down."""
    return _listed(store)


@router.route("POST", "/admin/publications/lookup", ADMINS, body=PublicationLink, returns=PublicationDraft)
def look_up_publication(_principal, store, _params, body, _query):
    """Read a link or DOI and suggest what to put on its tile. Stores nothing."""
    draft = look_up(body["link"])
    _refuse_twice(store, draft["url"], draft["doi"])
    return draft


@router.route("POST", "/admin/publications", ADMINS, body=NewPublication, returns=PublicationWall)
def add_publication(principal, store, _params, body, _query):
    """Put up a tile."""
    _refuse_twice(store, body["url"], body.get("doi"))
    item = {**body, "title": " ".join(body["title"].split()), "authors": [" ".join(name.split()) for name in body["authors"]],
            "venue": " ".join(body.get("venue", "").split()), "summary": body.get("summary", "").strip(),
            "publicationId": new_sortable_id(), "addedAt": now_iso(), "addedBy": principal.name}
    store.put("publications", item)
    record(store, principal, "publication.add", item["publicationId"], {"title": item["title"]})
    return _listed(store)


@router.route("PATCH", "/admin/publications/{publicationId}", ADMINS, body=PublicationPatch, returns=PublicationWall)
def change_publication(principal, store, params, body, _query):
    """Take a tile down, or put it back."""
    item = next((one for one in everything(store) if one["publicationId"] == params["publicationId"]), None)
    if not item:
        raise HttpError(404, "No such publication.")
    if body["hidden"] != bool(item.get("hidden")):
        store.put("publications", {**item, "hidden": body["hidden"]})
        record(store, principal, "publication.take-down" if body["hidden"] else "publication.put-back", item["publicationId"])
    return _listed(store)
