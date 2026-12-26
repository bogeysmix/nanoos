"""One run of one source: fetch, keep the raw files, publish the panel or maps, add to the year, note how it went.

On a stage: a schedule in serverless.yml calls `handler` with {"source": "tide-gauges"}.
On your computer: npm run ingest            (all sources, into .data)
With "backfill": true, or --backfill, a run collects the past five years instead and leaves the panel alone. A glider
line takes minutes, so give {"source": "gliders", "backfill": true, "item": "la-push"} one line at a time.
With "live": true a run reads only the past hours of a source that supports it, and updates only the panel.
"""
import sys
import traceback
from datetime import datetime, timedelta, timezone

from handlers.common.store import get_store
from handlers.cameras import CAMERAS
from handlers.ingest import (buoys, chaba, chlorophyll, fetch, files as storage, flood_days, forecast, gliders, history, maps, oisst,
                             tide_gauges, upwelling, warnings, waves, weather)
from handlers.ingest.timebins import iso

PANELS = {module.ID: module for module in (tide_gauges, chaba, gliders, buoys, flood_days, waves, weather, forecast,
                                         upwelling)}
# Every map layer, and what draws it.
LAYERS = {layer.ID: (layer, lambda *asked, layer=layer: maps.update(layer, *asked)) for layer in maps.LAYERS}
LAYERS |= {module.MAP.ID: (module.MAP, module.update_maps) for module in (oisst, waves, chlorophyll)}
FEEDS = {warnings.ID: warnings}  # read whole and replaced whole, even when there is nothing
SOURCES = {**PANELS, **LAYERS, **FEEDS}
KEEP_RUNS_DAYS = 90


class RunFailed(Exception):
    """Raised at the end of a run that had any failure, so the alarm sees it. What worked is already saved."""


def _panel(module, store, files, now, keep_raw, backfill, only, live):
    """(items updated, problems, when the newest data is from)."""
    source, fresh, problems, order = module.ID, {}, {}, []
    keeps_history = getattr(module, "HISTORY", True)  # some sources are read whole by every run
    first = (storage.read_json(files, storage.coverage_key(source)) or {}).get("firstDataAt")
    before = {item["id"]: item for item in (storage.read_panel(files, source) or {}).get("items", [])}
    asked = (now, keep_raw, history.BACKFILL_DAYS if backfill else None)
    for item_id, build in module.collect(*asked, live=True) if live else module.collect(*asked):
        if only and item_id != only:
            continue
        order.append(item_id)
        try:
            item, key = build(), storage.history_key(source, item_id)
            if not keeps_history:
                first = min(filter(None, (first, item["firstDataAt"])))
                fresh[item_id] = item
                continue
            if live:  # a few hours: the daily run adds them to the history
                fresh[item_id] = history.newest(history.merge(before.get(item_id), item), module.PANEL_DAYS)
                continue
            year = history.merge(storage.read_json(files, key), item)
            storage.write_json(files, key, history.newest(year, history.DAYS))
            history.add(files, source, item, getattr(module, "HIGHS", ()), getattr(module, "BEARINGS", ()))
            first = min(filter(None, (first, history.first_data(item))))
            fresh[item_id] = history.newest(year, module.PANEL_DAYS)
        except fetch.Silent:
            pass  # its last readings stay up, with their date
        except Exception as err:  # one station's trouble must not cost the others their update
            traceback.print_exc()
            problems[item_id] = f"{type(err).__name__}: {err}"[:500]

    if only and not order:
        problems[only] = "this source has no such item"
    storage.write_json(files, storage.coverage_key(source), {"firstDataAt": first})
    if fresh and not (backfill and keeps_history):
        # An item that failed today keeps yesterday's data, whose newestDataAt says how old it is.
        merged = {**before, **fresh}
        items = [merged[item_id] for item_id in dict.fromkeys([*order, *(before if only else ())]) if item_id in merged]
        storage.write_panel(files, source, {"id": source, "generatedAt": iso(now), "items": items})
        for item in fresh.values():
            store.put("readings", {"seriesId": f"{source}/{item['id']}", "source": source, "at": item["newestDataAt"],
                                   "ingestedAt": iso(now), **module.readings(item)})
    return len(fresh), problems, max((item["newestDataAt"] for item in fresh.values()), default=None)


def _maps(layer, update, files, now, keep_raw, backfill):
    try:
        written, problems = update(files, now, keep_raw, backfill)
    except Exception as err:  # the server would not even say which days it has
        traceback.print_exc()
        return 0, {layer.ID: f"{type(err).__name__}: {err}"[:500]}, None
    return len(written), problems, maps.describe(files, layer, now)["newestDataAt"]


def _feed(module, files, now, keep_raw):
    try:
        found, problems = module.refresh(files, now, keep_raw)
    except Exception as err:  # what the panel said before stays, and its generatedAt says how old it is
        traceback.print_exc()
        return 0, {module.ID: f"{type(err).__name__}: {err}"[:500]}, None
    return found, problems, iso(now)


def ingest(source, store=None, files=None, now=None, backfill=False, only=None, live=False):
    if source not in SOURCES:
        raise ValueError(f"Unknown source {source!r}. One of: {', '.join(SOURCES)}")
    store, files = store or get_store(), files or storage.get_files()
    fetch.unreachable.clear()  # this process may have run before
    now = now or datetime.now(timezone.utc)
    day = now.strftime("%Y-%m-%d")

    def keep_raw(name, body):
        if not live:  # the daily run reads the same hours again
            storage.write_raw(files, source, day, name, body)

    live = live or source in FEEDS
    if source in FEEDS:
        updated, problems, newest = _feed(FEEDS[source], files, now, keep_raw)
    elif source in LAYERS:
        updated, problems, newest = _maps(*LAYERS[source], files, now, keep_raw, backfill)
    else:
        updated, problems, newest = _panel(PANELS[source], store, files, now, keep_raw, backfill, only, live)
    # A fixed list with nothing to fetch. Stored with the rest for tools that read the files and not the API.
    storage.write_panel(files, "cameras", {"id": "cameras", "generatedAt": iso(now), "items": CAMERAS})

    run = {
        "source": source, "startedAt": iso(now),
        "status": "ok" if not problems else "partial" if updated else "failed",
        "itemsUpdated": updated, "problems": problems, "newestDataAt": newest,
        "expiresAt": int((now + timedelta(days=KEEP_RUNS_DAYS)).timestamp()),
    }
    if not live or problems:  # one every 20 minutes would bury the rest
        store.put("runs", run)
    print(run)
    if problems:
        raise RunFailed(f"{source}: {run['status']}, problems with {', '.join(problems)}")
    return run


def handler(event, context=None):
    return ingest(event["source"], backfill=event.get("backfill") is True, only=event.get("item"),
                  live=event.get("live") is True)


if __name__ == "__main__":
    failed, names = False, sys.argv[1:]
    if backfilling := "--backfill" in names:
        names.remove("--backfill")
    for name in names or SOURCES:
        try:
            ingest(name, backfill=backfilling)
        except RunFailed as err:
            print(err, file=sys.stderr)
            failed = True
    sys.exit(failed)
