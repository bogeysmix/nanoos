"""Everything collected so far, kept apart from the panels so a page view stays small.

  history/<source>/<item>.json        the past year, hourly, in one file
  years/<source>/<item>/<year>.json   every hour of one calendar year
  daily/<source>/<item>.json          the past five years, one value per UTC day

All three have the shape of a panel item. Each run lays the window it read over what is stored, so they grow by
themselves; a backfill run ({"source": ..., "backfill": true}) reads all five years at once. There are two kinds of
item: lists with a value per `stepHours` that begin at `startAt`, and a glider line's dated `columns`. Gliders have no
daily file.

`during` answers a question about any period from the smallest files that can: hours for up to three months, days
beyond that.
"""
from datetime import datetime, timedelta, timezone

from handlers.ingest.files import daily_key, read_json, write_json, year_key
from handlers.ingest.timebins import bearing, iso, mean, parse

DAYS = 365
BACKFILL_DAYS = 5 * 365 + 1
HOURLY_UP_TO_DAYS = 92
HOURS_FOR_A_DAY = 12  # with fewer, a day is a gap
COLUMNS_AT_MOST = 750


def _series(item):
    return [name for name, value in item.items() if isinstance(value, list)]


def _step(item):
    return timedelta(hours=item.get("stepHours", 1))


def _cut(item, first, last):
    """Positions `first` up to `last` of every list."""
    return {**item, **{name: item[name][first:last] for name in _series(item)},
            "startAt": iso(parse(item["startAt"]) + first * _step(item))}


def merge(old, fresh):
    """`fresh` as it is, with whatever `old` holds from before and after it. Fresh wins: servers revise what is recent."""
    if not old:
        return fresh
    if "columns" in fresh:
        first, last = fresh["columns"][0]["at"], fresh["columns"][-1]["at"]
        return {**fresh, "columns": [c for c in old["columns"] if c["at"] < first] + fresh["columns"]
                + [c for c in old["columns"] if c["at"] > last],
                "deployments": list(dict.fromkeys(old["deployments"] + fresh["deployments"]))}
    ahead = (parse(fresh["startAt"]) - parse(old["startAt"])) // _step(fresh)  # how far in front `old` begins
    joined = {}
    for name in _series(fresh):
        before, ends = old.get(name, []), ahead + len(fresh[name])
        lead = before[:max(0, ahead)]
        joined[name] = (lead + [None] * (ahead - len(lead)) + fresh[name]
                        + [None] * -ends + before[max(0, ends):])  # a negative count adds nothing
    newer = old if old["newestDataAt"] > fresh["newestDataAt"] else fresh
    return {**newer, **joined, "startAt": min(old["startAt"], fresh["startAt"])}


def newest(item, days):
    """The item cut down to its last `days`."""
    if "columns" in item:
        start = iso(parse(item["newestDataAt"]) - timedelta(days=days))
        return {**item, "columns": [column for column in item["columns"] if column["at"] >= start]}
    length = len(item[_series(item)[0]])
    return _cut(item, max(0, length - timedelta(days=days) // _step(item)), length)


def between(item, first, end):
    """The item from the moment `first` up to, not including, `end`. None if it holds no reading in that time."""
    if "columns" in item:
        columns = [column for column in item["columns"] if iso(first) <= column["at"] < iso(end)]
        return {**item, "columns": columns} if columns else None
    start = parse(item["startAt"])
    part = _cut(item, max(0, -((start - first) // _step(item))), max(0, -((start - end) // _step(item))))
    return part if any(value is not None for name in _series(part) for value in part[name]) else None


def daily(item, highs=(), bearings=()):
    """One mean per whole UTC day, and for the lists named in `highs` the day's highest hour too, as <name>Max."""
    start = parse(item["startAt"])
    skip = -start.hour % 24  # a day the window only half covers would replace a whole one
    days = {}
    for name in _series(item):
        hours = item[name][skip:]
        chunks = [[v for v in hours[i:i + 24] if v is not None] for i in range(0, len(hours), 24)]
        chunks = [chunk if len(chunk) >= HOURS_FOR_A_DAY else [] for chunk in chunks]
        if name in bearings:
            means = [bearing(chunk) if chunk else None for chunk in chunks]
            days[name] = [None if value is None else round(value) for value in means]
        else:
            days[name] = [mean(chunk, 3) for chunk in chunks]
        if name in highs:
            days[f"{name}Max"] = [max(chunk, default=None) for chunk in chunks]
    return {**item, **days, "startAt": iso(start + timedelta(hours=skip)), "stepHours": 24}


def first_data(item):
    """When the item's first reading is from."""
    if "columns" in item:
        return item["columns"][0]["at"]
    first = min(next((i for i, value in enumerate(item[name]) if value is not None), len(item[name]))
                for name in _series(item))
    return iso(parse(item["startAt"]) + first * _step(item))


def add(files, source, item, highs=(), bearings=()):
    """Lays a freshly read item over the stored years and days."""
    begins = parse(item["columns"][0]["at"] if "columns" in item else item["startAt"]).year
    for year in range(begins, parse(item["newestDataAt"]).year + 1):
        part = between(item, *(datetime(y, 1, 1, tzinfo=timezone.utc) for y in (year, year + 1)))
        if part:
            key = year_key(source, item["id"], year)
            write_json(files, key, merge(read_json(files, key), part))
    if "columns" not in item:
        key = daily_key(source, item["id"])
        write_json(files, key, newest(merge(read_json(files, key), daily(item, highs, bearings)), BACKFILL_DAYS))


def during(files, source, item, first, end):
    """A panel item with its readings from `first` up to `end`, or None if it has none then."""
    long = end - first > timedelta(days=HOURLY_UP_TO_DAYS)
    if long and "columns" not in item:
        stored = read_json(files, daily_key(source, item["id"]))
    else:
        stored = None
        for year in range(first.year, (end - timedelta(hours=1)).year + 1):
            part = read_json(files, year_key(source, item["id"], year))
            stored = merge(stored, part) if part else stored
        if stored and "columns" not in item:
            stored = merge(stored, item)  # a live source's panel is hours ahead of its history
    found = stored and between(stored, first, end)
    if not found:
        return None
    if long and "columns" in found:
        every = -(-len(found["columns"]) // COLUMNS_AT_MOST)
        found["columns"] = found["columns"][::every]
    # What it is and its newest reading come from the panel: the stored years carry what was true when they were written.
    return {**found, **{name: value for name, value in item.items() if not isinstance(value, list) and name != "startAt"}}
