"""One run of one source: fetch, keep the raw files, publish the panel or maps, add to the year, note how it went.

On a stage: a schedule in serverless.yml calls `handler` with {"source": "tide-gauges"}.
On your computer: npm run ingest            (all sources, into .data)
With "backfill": true, or --backfill, a run collects the past five years instead and leaves the panel alone. A glider
line takes minutes, so give {"source": "gliders", "backfill": true, "item": "la-push"} one line at a time.
"""
import sys
import traceback
from datetime import datetime, timedelta, timezone

from handlers.common.store import get_store
from handlers.cameras import CAMERAS
from handlers.ingest import buoys, chaba, files as storage, flood_days, gliders, history, maps, oisst, tide_gauges, waves
from handlers.ingest.timebins import iso

PANELS = {module.ID: module for module in (tide_gauges, chaba, gliders, buoys, flood_days, waves)}
# Every map layer, and what draws it.
LAYERS = {layer.ID: (layer, lambda *asked, layer=layer: maps.update(layer, *asked)) for layer in maps.LAYERS}
LAYERS |= {module.MAP.ID: (module.MAP, module.update_maps) for module in (oisst, waves)}
SOURCES = {**PANELS, **LAYERS}
KEEP_RUNS_DAYS = 90


class RunFailed(Exception):
    """Raised at the end of a run that had any failure, so the alarm sees it. What worked is already saved."""


def _panel(module, store, files, now, keep_raw, backfill, only):
    """(items updated, problems, when the newest data is from)."""
    source, fresh, problems, order = module.ID, {}, {}, []
    keeps_history = getattr(module, "HISTORY", True)  # some sources are read whole by every run
    first = (storage.read_json(files, storage.coverage_key(source)) or {}).get("firstDataAt")
    for item_id, build in module.collect(now, keep_raw, history.BACKFILL_DAYS if backfill else None):
        if only and item_id != only:
            continue
        order.append(item_id)
        try:
            item, key = build(), storage.history_key(source, item_id)
            if not keeps_history:
                first = min(filter(None, (first, item["firstDataAt"])))
                fresh[item_id] = item
                continue
            year = history.merge(storage.read_json(files, key), item)
            storage.write_json(files, key, history.newest(year, history.DAYS))
            history.add(files, source, item, getattr(module, "HIGHS", ()))
            first = min(filter(None, (first, history.first_data(item))))
            fresh[item_id] = history.newest(item, module.PANEL_DAYS)
        except Exception as err:  # one station's trouble must not cost the others their update
            traceback.print_exc()
            problems[item_id] = f"{type(err).__name__}: {err}"[:500]

    if only and not order:
        problems[only] = "this source has no such item"
    storage.write_json(files, storage.coverage_key(source), {"firstDataAt": first})
    if fresh and not (backfill and keeps_history):
        # An item that failed today keeps yesterday's data, whose newestDataAt says how old it is.
        before = {item["id"]: item for item in (storage.read_panel(files, source) or {}).get("items", [])}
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


def ingest(source, store=None, files=None, now=None, backfill=False, only=None):
    if source not in SOURCES:
        raise ValueError(f"Unknown source {source!r}. One of: {', '.join(SOURCES)}")
    store, files = store or get_store(), files or storage.get_files()
    now = now or datetime.now(timezone.utc)
    day = now.strftime("%Y-%m-%d")

    def keep_raw(name, body):
        storage.write_raw(files, source, day, name, body)

    if source in LAYERS:
        updated, problems, newest = _maps(*LAYERS[source], files, now, keep_raw, backfill)
    else:
        updated, problems, newest = _panel(PANELS[source], store, files, now, keep_raw, backfill, only)
    # A fixed list with nothing to fetch. Stored with the rest for tools that read the files and not the API.
    storage.write_panel(files, "cameras", {"id": "cameras", "generatedAt": iso(now), "items": CAMERAS})

    run = {
        "source": source, "startedAt": iso(now),
        "status": "ok" if not problems else "partial" if updated else "failed",
        "itemsUpdated": updated, "problems": problems, "newestDataAt": newest,
        "expiresAt": int((now + timedelta(days=KEEP_RUNS_DAYS)).timestamp()),
    }
    store.put("runs", run)
    print(run)
    if problems:
        raise RunFailed(f"{source}: {run['status']}, problems with {', '.join(problems)}")
    return run


def handler(event, context=None):
    return ingest(event["source"], backfill=event.get("backfill") is True, only=event.get("item"))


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
