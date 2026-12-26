"""/admin/inventory and /admin/files: how much data we hold and since when, and every file of it, folder by folder.

It only reads, and only the data bucket (handlers/ingest/files.py says what is kept where). Admins only.
A source is found by its folders, so a new one is here as soon as it is collected.
"""
import csv
import gzip
import io
import json
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from handlers.admin_router import router
from handlers.cameras import EVERY_CAMERA
from handlers.common.auth import ADMINS
from handlers.common.http import HttpError
from handlers.common.models import FileFolder, FileLink, Inventory, OpenFile
from handlers.ingest.catalog import CATALOG
from handlers.ingest.files import get_files, read_json
from handlers.ingest.timebins import iso, parse
from handlers.photos import shelf
from handlers.warehouse import about

FRESH_SECONDS = 60      # how long one listing of the bucket is used again. A thousand files take S3 about 0.1 s
ROWS_AT_ONCE = 200
OPEN_AT_MOST = 50_000_000  # bytes, as stored
JSON_AT_MOST = 16_000_000  # bytes, unpacked: a Lambda may answer with 6 MB, and this packs down to well under it
TEXT_SHOWN = 100_000
PHOTOS_FRESH_SECONDS = 600  # the same for a month of photos that is over. Only hiding one, or fetching the past, changes it
# The folders that hold ocean data. The bucket also keeps pictures of dashboards, small copies of the photos, and notes
# about the collecting, which are not data and are not shown.
ABOUT = {
    "raw/": "Exactly what each data server sent us, compressed. The dated folders are the day we downloaded a file, "
            "not the days it describes: a year of history fetched in one go sits under a single date.",
    "panels/": "What the public site draws first: one file per source, replaced by each daily run.",
    "history/": "The past year, hour by hour: one file per station.",
    "years/": "The long record: every hour we have, one file per station and calendar year.",
    "daily/": "Up to five years in one file per station, with one value a day.",
    "maps/": "One file for each map layer and day. Here the date is the day the map shows.",
    "log/": "Every coastal warning we have seen, one file per month.",
    "zones/": "Where each forecast zone lies, so that a warning can be drawn on the map.",
    "coverage/": "When each source's first reading is from.",
    f"{shelf.FULL}/": "Photos from the beach and buoy cameras, one an hour by daylight. A file's name is its time in UTC.",
    f"{shelf.HIDDEN}/": "Hidden from the public site by an admin. Only admins can see these.",
}
PHOTOS = (f"{shelf.FULL}/", f"{shelf.HIDDEN}/")
OF_ONE_SOURCE = {shelf.FULL: "cameras", shelf.HIDDEN: "cameras", "zones": "warnings"}  # not sorted by source inside
PACIFIC = ZoneInfo("America/Los_Angeles")

_listing = None  # (when, which files, the entries)
_months = {}     # folder of a month of photos -> (when, its entry)
_spans = {}      # (key, modified) -> what a history file covers, so a file is only read again once it has changed


def _entries(files):
    """Every file of data we hold. A month of photos is one entry with a count: there are over a hundred thousand a year."""
    global _listing
    if not _listing or _listing[1] is not files or time.monotonic() - _listing[0] > FRESH_SECONDS:
        _listing = (time.monotonic(), files, [
            *(entry for folder in sorted(ABOUT) if folder not in PHOTOS for entry in files.entries(folder)), *_photos(files)])
    return _listing[2]


def _photos(files):
    this_month, now = f"{datetime.now(timezone.utc):%Y-%m}", time.monotonic()

    def month_of_photos(folder):
        kept = _months.get(folder)
        if kept and now - kept[0] < PHOTOS_FRESH_SECONDS and not folder.endswith(f"{this_month}/"):
            return kept[1]
        found = files.entries(folder)
        pictures = [entry["key"].rsplit("/", 1)[1].split(".")[0] for entry in found if entry["key"].endswith(".jpg")]
        entry = {"key": folder, "files": len(found), "bytes": sum(e["bytes"] for e in found), "photos": len(pictures),
                 "modified": max((e["modified"] for e in found), default=""), "stamps": (min(pictures), max(pictures)) if pictures else None}
        _months[folder] = now, entry
        return entry

    with ThreadPoolExecutor(10) as pool:
        cameras = [f"{folder}{camera}/" for folder in PHOTOS for camera in files.folders(folder)]
        months = [f"{camera}{month}/" for camera, found in zip(cameras, pool.map(files.folders, cameras)) for month in found]
        return [entry for entry in pool.map(month_of_photos, months) if entry["files"]]


def _source_of(key):
    """history/buoys/46087.json and panels/buoys.json are both `buoys`."""
    parts = key.split("/")
    return OF_ONE_SOURCE.get(parts[0]) or parts[1].removesuffix(".json") if len(parts) > 1 else None


def _items(files, entries):
    """source -> the stations, lines or cameras in its panel."""
    found = {_source_of(entry["key"]): (read_json(files, entry["key"]) or {}).get("items", [])
             for entry in entries if entry["key"].startswith("panels/")}
    with_photos = {entry["key"].split("/")[1] for entry in entries if entry["key"].startswith(PHOTOS)}
    beach = found.get("cameras", [])  # the panel has the ones with video. The buoys' are known by their photos
    more = with_photos - {camera["id"] for camera in beach}
    if beach or more:  # known ones in their own order, down the coast
        found["cameras"] = [*beach, *(camera for name, camera in EVERY_CAMERA.items() if name in more),
                            *({"id": name} for name in sorted(more - EVERY_CAMERA.keys()))]
    return found


# ---------- What we hold ----------
def _numbers(values):
    return [i for i, value in enumerate(values) if isinstance(value, (int, float))]


def span(item):
    """When the first and last readings in a history file are from, and how many there are."""
    if item.get("startAt"):  # lists with one value per step
        found = [at for value in item.values() if isinstance(value, list) for at in [_numbers(value)] if at]
        start, step = parse(item["startAt"]), timedelta(hours=item.get("stepHours") or 1)
        times = [iso(start + step * at) for at in (min((f[0] for f in found), default=None),
                                                   max((f[-1] for f in found), default=None)) if at is not None]
        return {"since": times[0], "until": times[1], "readings": sum(map(len, found)),
                "fields": [name for name, value in item.items() if isinstance(value, list) and _numbers(value)]} if times else None
    rows = next((value for value in item.values() if isinstance(value, list) and value
                 and isinstance(value[0], dict) and "at" in value[0]), None)
    if not rows:
        return None
    count = sum(len(_numbers(value)) for row in rows for value in row.values() if isinstance(value, list))
    return {"since": rows[0]["at"], "until": rows[-1]["at"], "readings": count,
            "fields": list(dict.fromkeys(name for row in rows for name, value in row.items()
                                         if isinstance(value, list) and _numbers(value)))}


def _photos_of(camera, entries):
    """What the inventory says of one camera: how many photos, how many of them are hidden, and when they are from."""
    mine = [entry for entry in entries if entry["key"].startswith(PHOTOS) and entry["key"].split("/")[1] == camera and entry["stamps"]]
    if not mine:
        return {}
    hidden = sum(entry["photos"] for entry in mine if entry["key"].startswith(f"{shelf.HIDDEN}/"))
    return {"key": f"{shelf.FULL}/{camera}/" if any(entry["key"].startswith(f"{shelf.FULL}/") for entry in mine) else f"{shelf.HIDDEN}/{camera}/",
            "since": iso(shelf.time_of(min(entry["stamps"][0] for entry in mine))),
            "until": iso(shelf.time_of(max(entry["stamps"][1] for entry in mine))),
            "photos": sum(entry["photos"] for entry in mine), "hidden": hidden}


def _spans_of(files, entries):
    """history key -> its span. The past year is in that file, and the first of the years says when it really begins."""
    first = {}
    for entry in entries:  # in the order of their names, so the oldest year comes first
        if entry["key"].startswith("years/"):
            first.setdefault(entry["key"].rsplit("/", 1)[0], entry)
    history = [entry for entry in entries if entry["key"].startswith("history/")]
    found = _read_spans(files, [*history, *first.values()])
    for entry in history:
        oldest = first.get(entry["key"].replace("history/", "years/", 1).removesuffix(".json"))
        begins = oldest and found[oldest["key"]]
        if begins and found[entry["key"]]:
            found[entry["key"]] = {**found[entry["key"]], "since": min(begins["since"], found[entry["key"]]["since"])}
    return {entry["key"]: found[entry["key"]] for entry in history}


def _read_spans(files, history):
    unread = [entry for entry in history if (entry["key"], entry["modified"]) not in _spans]
    with ThreadPoolExecutor(8) as pool:
        for entry, found in zip(unread, pool.map(lambda e: span(read_json(files, e["key"]) or {}), unread)):
            _spans[entry["key"], entry["modified"]] = found
    return {entry["key"]: _spans[entry["key"], entry["modified"]] for entry in history}


def _total(entries):
    return {"files": sum(entry.get("files", 1) for entry in entries), "bytes": sum(entry["bytes"] for entry in entries)}


@router.route("GET", "/admin/inventory", ADMINS, returns=Inventory)
def read_inventory(_principal, _store, _params, _body, _query):
    """How much of everything there is, and which dates it covers."""
    return held(get_files())


def items_by_source(files):
    return _items(files, _entries(files))


def held(files):
    """Every source with its stations, their dates and how much there is."""
    entries = _entries(files)
    items, spans, by_source = _items(files, entries), _spans_of(files, entries), {}
    for entry in entries:
        by_source.setdefault(_source_of(entry["key"]), []).append(entry)
    sources = []
    for source, mine in by_source.items():
        if source is None:
            continue
        days = sorted(entry["key"].rsplit("/", 1)[1].removesuffix(".json") for entry in mine if entry["key"].startswith("maps/"))
        stations = []
        for item in items.get(source, []):
            if "endsAt" in item:
                continue  # a warning is not a place: it comes and goes
            key = f"history/{source}/{item['id']}.json"
            stations.append({"id": item["id"], "name": item.get("name") or item["id"],
                             "key": key if key in spans else None, **(spans.get(key) or {}),
                             **(_photos_of(item["id"], mine) if source == "cameras" else {})})
        known = {station["key"] for station in stations}
        stations += [{"id": key.rsplit("/", 1)[1].removesuffix(".json"), "name": key.rsplit("/", 1)[1].removesuffix(".json"),
                      "key": key, **(found or {})}
                     for key, found in spans.items() if _source_of(key) == source and key not in known]
        since = [f"{days[0]}T00:00:00Z"] if days else [s["since"] for s in stations if s.get("since")]
        until = [f"{days[-1]}T00:00:00Z"] if days else [s["until"] for s in stations if s.get("until")]
        folders = sorted({entry["key"].split("/")[0] for entry in mine})
        sources.append({
            "id": source, "title": about(source)["title"], **_total(mine),
            "since": min(since, default=None), "until": max(until, default=None),
            "mapDays": len(days), "readings": sum(s.get("readings", 0) for s in stations), "items": stations,
            "photos": sum(s.get("photos", 0) for s in stations), "hidden": sum(s.get("hidden", 0) for s in stations),
            "places": [f"{folder}/" if folder in OF_ONE_SOURCE else f"{folder}/{source}.json" if folder in ("panels", "coverage")
                       else f"{folder}/{source}/" for folder in folders],
        })
    order = [entry["id"] for entry in CATALOG]
    sources.sort(key=lambda s: (order.index(s["id"]) if s["id"] in order else 99, s["id"]))
    return {**_total(entries), "sources": sources}


# ---------- Folders ----------
@router.route("GET", "/admin/files", ADMINS, returns=FileFolder)
def list_folder(_principal, _store, _params, _body, query):
    """What is directly inside the folder `?in=`, and how much each folder there holds."""
    files, inside = get_files(), query.get("in") or ""
    if inside and not inside.endswith("/"):
        inside += "/"
    everything = _entries(files)
    entries = [entry for entry in everything if entry["key"].startswith(inside)]
    if inside and not entries:
        raise HttpError(404, "There is no such folder.")
    names = {}  # a station's folder and files are named by its number
    if inside.startswith(PHOTOS):
        names = {camera["id"]: camera["name"] for camera in EVERY_CAMERA.values()}
        if any(entry["key"] == inside for entry in entries):
            entries = files.entries(inside)
            names = {stamp: f"{shelf.time_of(stamp).astimezone(PACIFIC):%b %-d, %-I:%M %p} Pacific"
                     for stamp in (entry["key"].rsplit("/", 1)[1].split(".")[0] for entry in entries) if shelf.STAMP.fullmatch(stamp)}
    elif inside.count("/") >= 2:
        names = {item["id"]: item.get("name") for item in _items(files, everything).get(_source_of(inside), [])}
    elif inside and inside != "zones/":
        names = {_source_of(entry["key"]): about(_source_of(entry["key"]))["title"] for entry in entries}
    found = {}
    for entry in entries:
        name, slash, _ = entry["key"][len(inside):].partition("/")
        row = found.setdefault(name + slash, {"name": name, "key": inside + name + slash, "folder": bool(slash), "files": 0,
                                              "bytes": 0, "modified": "", "label": names.get(name.split(".")[0])})
        row["files"] += entry.get("files", 1)
        row["bytes"] += entry["bytes"]
        row["modified"] = max(row["modified"], entry["modified"])
    return {"key": inside, "about": ABOUT.get(inside.split("/")[0] + "/", "") if inside else "",
            "entries": [{**row, "label": row["label"] or (ABOUT.get(row["key"]) if not inside else None)}
                        for row in found.values()]}


# ---------- Files ----------
def _file(files, key):
    """The entry for exactly this file. Asking the listing means nothing outside it can be opened."""
    entry = next((entry for entry in files.entries(key) if entry["key"] == key), None) if (key or "").startswith(tuple(ABOUT)) else None
    if not entry:
        raise HttpError(404, "There is no such file.")
    return entry


def _rows(stream, first):
    """One page of a CSV, and how many rows there are in all. It is read as a stream: some unpack to 60 MB."""
    reader = csv.reader(io.TextIOWrapper(stream, "utf-8", "replace", newline=""))
    columns, rows, total = next(reader, []), [], 0
    for row in reader:
        if first <= total < first + ROWS_AT_ONCE:
            rows.append(row)
        total += 1
    return {"kind": "table", "columns": columns, "rows": rows, "first": first, "total": total}


def _inside(name, body, first):
    stream = gzip.GzipFile(fileobj=io.BytesIO(body)) if name.endswith(".gz") else io.BytesIO(body)
    plain = name.removesuffix(".gz")
    if plain.endswith(".csv"):
        return _rows(stream, first)
    limit = JSON_AT_MOST if plain.endswith(".json") else TEXT_SHOWN
    text = stream.read(limit + 1)
    if plain.endswith(".json") and len(text) <= limit:
        return {"kind": "json", "value": json.loads(text)}
    try:  # a character cut in half at the end is not a sign of a binary file
        shown = text[:TEXT_SHOWN]
        return {"kind": "text", "text": shown.decode("utf-8", "strict" if len(text) <= TEXT_SHOWN else "ignore"),
                "cut": len(text) > TEXT_SHOWN}
    except UnicodeDecodeError:
        return {"kind": "none"}


@router.route("GET", "/admin/files/open", ADMINS, returns=OpenFile)
def open_file(_principal, _store, _params, _body, query):
    """What is inside the file `?key=`. A table comes a page at a time, from row `?from=`."""
    files = get_files()
    entry = _file(files, query.get("key"))
    first = query.get("from") or "0"
    if not first.isdecimal():
        raise HttpError(400, "`from` must be a row number.")
    found = {"kind": "none"}
    if entry["key"].endswith((".jpg", ".webp")):
        found = {"kind": "image", "url": files.link(entry["key"]), "hidden": entry["key"].startswith(f"{shelf.HIDDEN}/")}
    elif entry["bytes"] <= OPEN_AT_MOST:
        try:
            found = _inside(entry["key"], files.read(entry["key"]), int(first))
        except (ValueError, EOFError, OSError, csv.Error):  # it is not what its name says. It can still be downloaded
            pass
    return {**entry, **found}


@router.route("GET", "/admin/files/link", ADMINS, returns=FileLink)
def link_to_file(_principal, _store, _params, _body, query):
    """An address the browser can download the file `?key=` from, good for a few minutes."""
    files = get_files()
    return {"url": files.link(_file(files, query.get("key"))["key"])}
