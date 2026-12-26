"""/admin/network: everything we hold as points and the links between them, for the diagram on the Data page.

NOTHING HERE IS DRAWN BY HAND. A link is there because the data says so, so a new source, station or dashboard appears
by itself:
  provider -> source        the catalog says who provides it, or the item says whom to credit
  source -> station         the station is in the source's panel or history
  source -> what it measures, and station -> the same   from the lists that really hold numbers (MEASURES reads their names)
  station - station         they belong to different sources and are within NEAR_KM of each other
  source -> dashboard       a query behind the dashboard names one of the source's tables
  source -> public site     the public API has an address for it
"""
import math
import re

from handlers import dashboards, inventory
from handlers.admin_router import router
from handlers.common.auth import ADMINS
from handlers.common.models import Network
from handlers.ingest.files import get_files
from handlers.public_api import router as public_router
from handlers.warehouse import about

NEAR_KM = 40
SAME_PLACE_KM = 1
# What a field is about, by the words in its name and in what the catalog says of it.
MEASURES = (("temperature", "Water temperature", r"temperature|warmer"),
            ("waves", "Waves", r"wave"),
            ("level", "Water level", r"water level|tide|flood|surface height"),
            ("upwelling", "Upwelling", r"upwelling"),
            ("plankton", "Plankton and algae", r"plankton|chlorophyll|algae"),
            ("weather", "Weather", r"wind|rain|pressure|visibility|air ?temperature"))


def _measures(text):
    found = [name for name, _, words in MEASURES if re.search(words, text, re.I)]
    return ["weather"] if "weather" in found else found  # the forecast's temperature is the air's, not the water's


def _any_number(value):
    if isinstance(value, dict):
        return any(map(_any_number, value.values()))
    if isinstance(value, list):
        return any(map(_any_number, value))
    return isinstance(value, (int, float))


def _measured(item, fields, meanings):
    """What one station measures. `fields` are those with numbers in its history. Without one, its panel item is asked."""
    if fields is None:
        fields = [key for key, value in item.items() if isinstance(value, (list, dict)) and _any_number(value)]
    found = {measure for field in fields for measure in _measures(f"{field} {meanings.get(field, '')}")}
    return [name for name, *_ in MEASURES if name in found]


def _km(a, b):
    lat1, lon1, lat2, lon2 = map(math.radians, (a["lat"], a["lon"], b["lat"], b["lon"]))
    half = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(half))


def _neighbours(stations):
    """Each station with the nearest one of every other source, when that is close."""
    placed = [station for station in stations if station["lat"] is not None and station["lon"] is not None]
    pairs = {}
    for one in placed:
        nearest = {}
        for other in placed:
            if other["source"] == one["source"]:
                continue
            km = _km(one, other)
            if km <= NEAR_KM and km < nearest.get(other["source"], (math.inf,))[0]:
                nearest[other["source"]] = (km, other["id"])
        for km, other in nearest.values():
            pairs[tuple(sorted((one["id"], other)))] = km
    return [{"start": a, "end": b, "kind": "near", "km": round(km, 1), "same": km < SAME_PLACE_KM} for (a, b), km in pairs.items()]


def _on_the_public_site(maps):
    """The sources the public API has an address for. /public/maps has every map layer."""
    paths = [route.pattern for route in public_router.routes]
    panels = {path.removeprefix("/public/panels/") for path in paths if path.startswith("/public/panels/")}
    return panels | {path.removeprefix("/public/") for path in paths} | (maps if "/public/maps" in paths else set())


def _dashboards(store):
    """(workspace, the sources behind its dashboard)."""
    rows = [row for row in store.all("workspaces") if row.get("dashboard") and not row.get("archived")]
    tables = {name: source for name, (source, _) in dashboards.warehouse(store).tables().items() if source} if rows else {}
    for row in rows:
        asked = " ".join(query["sql"] for query in row["dashboard"]["queries"]).lower()
        words = set(re.findall(r"\w+", asked))
        # latest_readings holds every source, and a query picks one out by its name.
        yield row, {source for table, source in tables.items() if table in words or f"'{source}'" in asked}


@router.route("GET", "/admin/network", ADMINS, returns=Network)
def read_network(_principal, store, _params, _body, _query):
    """All the data as a network: who provides it, where it is measured, what it measures and what uses it."""
    files = get_files()
    panels = inventory.items_by_source(files)
    sources = inventory.held(files)["sources"]
    nodes, links, stations = {}, [], []

    def node(node_id, kind, name, **more):
        return nodes.setdefault(node_id, {"id": node_id, "kind": kind, "name": name, **more})

    def link(start, end, kind):
        links.append({"start": start, "end": end, "kind": kind})

    titles = {name: title for name, title, _ in MEASURES}
    for source in sources:
        entry, items = about(source["id"]), {str(item.get("id")): item for item in panels.get(source["id"], [])}
        here, found = f"source/{source['id']}", set()
        for held in source["items"]:
            item = items.get(held["id"], {})
            measures = _measured(item, held.get("fields"), entry["fields"])
            found |= set(measures)
            station = node(f"station/{source['id']}/{held['id']}", "station", held["name"], measures=measures, lat=item.get("lat"),
                           lon=item.get("lon"), since=held.get("since"), until=held.get("until"),
                           readings=held.get("readings", 0),
                           photos=held.get("photos", 0), hidden=held.get("hidden", 0), file=held["key"])
            stations.append({**station, "source": source["id"]})
            link(here, station["id"], "station")
        if not any(station["source"] == source["id"] for station in stations):  # maps and warnings
            found |= set(_measures(entry["title"] if source["mapDays"] else entry["measures"]))
        node(here, "source", source["title"], about=entry["measures"], measures=[name for name in titles if name in found],
             since=source["since"], until=source["until"], readings=source["readings"], mapDays=source["mapDays"],
             photos=source["photos"], hidden=source["hidden"],
             bytes=source["bytes"], file=source["places"][0])
        credits = dict.fromkeys(item["credit"] for item in items.values() if item.get("credit"))
        for provider in [entry["provider"]] if entry["provider"] else credits:
            link(node(f"provider/{provider}", "provider", provider, url=entry["url"] or None)["id"], here, "provides")
        for name in nodes[here]["measures"]:
            link(here, node(f"measure/{name}", "measure", titles[name], measures=[name])["id"], "measures")

    known = {source["id"] for source in sources}
    public = _on_the_public_site({source["id"] for source in sources if source["mapDays"]}) & known
    for source in sorted(public):
        link(f"source/{source}", node("site", "site", "Public site")["id"], "feeds")
    for row, used in _dashboards(store):
        made = node(f"dashboard/{row['workspaceId']}", "dashboard", row["title"], about=row["dashboard"]["title"],
                    workspace=row["workspaceId"])
        for source in sorted(used & known):
            link(f"source/{source}", made["id"], "feeds")
    return {"nodes": list(nodes.values()), "links": links + _neighbours(stations)}
