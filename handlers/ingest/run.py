"""One run of one source: fetch, keep the raw files, publish the panel, note how it went.

On a stage: a schedule in serverless.yml calls `handler` with {"source": "tide-gauges"}.
On your computer: npm run ingest            (all sources, into .data)
"""
import sys
import traceback
from datetime import datetime, timedelta, timezone

from handlers.common.store import get_store
from handlers.ingest import chaba, files as storage, gliders, tide_gauges
from handlers.ingest.timebins import iso

SOURCES = {module.ID: module for module in (tide_gauges, chaba, gliders)}
KEEP_RUNS_DAYS = 90


class RunFailed(Exception):
    """Raised at the end of a run that had any failure, so the alarm sees it. What worked is already saved."""


def ingest(source, store=None, files=None, now=None):
    if source not in SOURCES:
        raise ValueError(f"Unknown source {source!r}. One of: {', '.join(SOURCES)}")
    module, store, files = SOURCES[source], store or get_store(), files or storage.get_files()
    now = now or datetime.now(timezone.utc)
    day = now.strftime("%Y-%m-%d")

    def keep_raw(name, body):
        storage.write_raw(files, source, day, name, body)

    fresh, problems, order = {}, {}, []
    for item_id, build in module.collect(now, keep_raw):
        order.append(item_id)
        try:
            fresh[item_id] = build()
        except Exception as err:  # one station's trouble must not cost the others their update
            traceback.print_exc()
            problems[item_id] = f"{type(err).__name__}: {err}"[:500]

    if fresh:
        # An item that failed today keeps yesterday's data, whose newestDataAt says how old it is.
        before = {item["id"]: item for item in (storage.read_panel(files, source) or {}).get("items", [])}
        merged = {**before, **fresh}
        items = [merged[item_id] for item_id in order if item_id in merged]
        storage.write_panel(files, source, {"id": source, "generatedAt": iso(now), "items": items})
        for item in fresh.values():
            store.put("readings", {"seriesId": f"{source}/{item['id']}", "source": source, "at": item["newestDataAt"],
                                   "ingestedAt": iso(now), **module.readings(item)})

    run = {
        "source": source, "startedAt": iso(now),
        "status": "ok" if not problems else "partial" if fresh else "failed",
        "itemsUpdated": len(fresh), "problems": problems,
        "newestDataAt": max((item["newestDataAt"] for item in fresh.values()), default=None),
        "expiresAt": int((now + timedelta(days=KEEP_RUNS_DAYS)).timestamp()),
    }
    store.put("runs", run)
    print(run)
    if problems:
        raise RunFailed(f"{source}: {run['status']}, problems with {', '.join(problems)}")
    return run


def handler(event, context=None):
    return ingest(event["source"])


if __name__ == "__main__":
    failed = False
    for name in sys.argv[1:] or SOURCES:
        try:
            ingest(name)
        except RunFailed as err:
            print(err, file=sys.stderr)
            failed = True
    sys.exit(failed)
