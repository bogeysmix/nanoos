"""The past year of every station, kept apart from the panels so a page view stays small.

Each run reads a source's usual window and lays it over the stored year, so the year grows by itself. A backfill
run ({"source": ..., "backfill": true}) reads the whole year at once. Both kinds of item are handled here: hourly
lists that begin at `startAt`, and a glider line's dated `columns`.
"""
from datetime import timedelta

from handlers.ingest.timebins import iso, parse

DAYS = 365


def _series(item):
    return [name for name, value in item.items() if isinstance(value, list)]


def merge(old, fresh):
    """`fresh` as it is, with whatever `old` holds from before it began. Fresh wins: servers revise what is recent."""
    if not old:
        return fresh
    if "columns" in fresh:
        first = fresh["columns"][0]["at"]
        earlier = [column for column in old["columns"] if column["at"] < first]
        return {**fresh, "columns": earlier + fresh["columns"],
                "deployments": list(dict.fromkeys(old["deployments"] + fresh["deployments"]))}
    hours = (parse(fresh["startAt"]) - parse(old["startAt"])) // timedelta(hours=1)
    if hours <= 0:
        return fresh
    joined = {}
    for name in _series(fresh):
        before = old.get(name, [])[:hours]
        joined[name] = before + [None] * (hours - len(before)) + fresh[name]
    return {**fresh, **joined, "startAt": old["startAt"]}


def newest(item, days):
    """The item cut down to its last `days`."""
    if "columns" in item:
        start = iso(parse(item["newestDataAt"]) - timedelta(days=days))
        return {**item, "columns": [column for column in item["columns"] if column["at"] >= start]}
    names = _series(item)
    extra = max(0, len(item[names[0]]) - days * 24)
    return {**item, **{name: item[name][extra:] for name in names},
            "startAt": iso(parse(item["startAt"]) + timedelta(hours=extra))}
