"""What a dashboard shows right now, for the console (handlers/workspaces.py) and for a public link (handlers/public_api.py).

A PUBLIC LINK SHOWS THE DASHBOARD AND NOTHING ELSE. Each line is held by handlers/tests/test_public_links.py.
1. The address is a long random word that nobody can guess. Turning the link off ends it, and turning it on again
   makes a new one.
2. What is sent is the dashboard's title, the code that draws it and the rows it draws. Never the chat, the queries,
   the workspace's own name, or who made it.
3. Whoever opens it chooses nothing: no query, no table, no version. The queries run at most once an hour for each
   dashboard however often it is opened, and what they gave is kept in between (SHARED).
"""
import secrets
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from handlers import analyst
from handlers.common.store import now_iso
from handlers.ingest.files import get_files, read_json, write_json
from handlers.ingest.timebins import iso, parse
from handlers.warehouse import QueryError, Warehouse

CELLS_AT_MOST = 300_000  # in a whole dashboard: a Lambda may answer with 6 MB
SHARED = "shared/{}.json"  # in the data bucket, one for each workspace with a link. The analyst cannot read this folder.
KEPT_FOR = timedelta(hours=1)  # most of the data is collected every six hours
KEPT_WHEN_BROKEN = timedelta(minutes=5)

_warehouse = None


def warehouse(store):
    """Kept between requests, so that the files behind a dashboard are not fetched again for every click."""
    global _warehouse
    if _warehouse is None or _warehouse.store is not store:
        _warehouse = Warehouse(get_files(), store)
    return _warehouse


def results(store, dashboard):
    """The rows of each of the dashboard's queries, run now, or what is wrong with it."""
    house = warehouse(store)

    def run(query):
        try:
            return query["name"], house.query(query["sql"], query["mapDays"], query["mapUntil"], most=analyst.DASHBOARD_ROWS)
        except QueryError as problem:
            return query["name"], {"problem": str(problem)}

    with ThreadPoolExecutor(4) as pool:
        found, cells = dict(pool.map(run, dashboard["queries"])), 0
    for name, result in found.items():
        cells += len(result.get("rows", [])) * len(result.get("columns", []))
        if cells > CELLS_AT_MOST:
            found[name] = {"problem": "This dashboard asks for more data than can be sent at once. Ask for it to be thinned."}
    return found


# ---------- Public links ----------
def make_link(store, workspace_id):
    link = secrets.token_urlsafe(24)
    store.put("links", {"linkId": link, "workspaceId": workspace_id, "madeAt": now_iso()})
    return link


def shared(store, link):
    """What a public link shows, or None when there is nothing to show at that address."""
    found = store.get("links", link)
    row = found and store.get("workspaces", found["workspaceId"])
    # The workspace has the last word, so a link that was turned off is off even if its row was left behind.
    if not row or row.get("publicLink") != link or row["archived"] or not row["dashboard"]:
        return None
    dashboard, files, key = row["dashboard"], get_files(), SHARED.format(row["workspaceId"])
    kept, now = read_json(files, key), datetime.now(timezone.utc)
    if kept and kept["turnId"] == dashboard["turnId"]:
        broken = any(result["problem"] for result in kept["shown"]["results"].values())
        if now - parse(kept["madeAt"]) < (KEPT_WHEN_BROKEN if broken else KEPT_FOR):
            return kept["shown"]
    rows = {name: {"columns": result.get("columns", []), "rows": result.get("rows", []), "problem": "problem" in result}
            for name, result in results(store, dashboard).items()}  # what went wrong can quote the query, so it stays here
    shown = {"title": dashboard["title"], "code": dashboard["code"], "results": rows}
    write_json(files, key, {"turnId": dashboard["turnId"], "madeAt": iso(now), "shown": shown})
    return shown
