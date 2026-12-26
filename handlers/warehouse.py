"""Everything the pipeline has collected, as SQL tables. The data workspace and the console's Data page read this.

THE FILES ARE READ BY THEIR SHAPE, never by the name of a source, so a new source is here as soon as it is collected:

  panels/<source>.json   <source>            one row per item: its plain fields, `latest` spread out as latest_*
                         <source>_hourly     one row per item and time, from the lists beside `startAt`
                                             (joined with history/<source>/<item>.json where there is one)
                         <source>_daily      one row per item and UTC day, up to five years back
                                             (from daily/<source>/<item>.json)
                         <source>_profiles   one row per item, time and depth, from lists inside a list of rows
                                             (also joined with its history)
                         <source>_<list>     any other list of rows
  maps/<layer>/<date>.json   map_<layer>     one row per cell and day, only for the days that are asked for
  DynamoDB                   latest_readings, ingest_runs
  the hall of fame           publications

A query gets a database of its own, in memory, holding only the tables it names. It may read those and do nothing
else: no writing, no files, no other database, a limit on time and on rows.
"""
import json
import math
import re
import sqlite3
import statistics
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from handlers.ingest.catalog import CATALOG
from handlers.ingest.timebins import iso, parse
from handlers.publication_list import as_rows

QUERY_SECONDS = 8
ROWS_AT_MOST = 20_000
CELL_LETTERS = 2_000
MAP_DAYS_AT_MOST = 31
FRESH_SECONDS = 300  # how long a file read once is used again by the same Lambda
READ_ONLY = {sqlite3.SQLITE_SELECT, sqlite3.SQLITE_READ, sqlite3.SQLITE_FUNCTION, sqlite3.SQLITE_RECURSIVE}
PLACE = {"id": "which station, mooring or line", "name": "its name", "lat": "latitude", "lon": "longitude",
         "newestDataAt": "when it last had good data (UTC)", "time": "UTC, as 2026-12-25T13:00:00Z",
         "date": "the day, as 2026-12-25"}

PUBLISHED = {
    "id": "publications", "title": "Published work", "provider": "The hall of fame in the console", "url": "",
    "measures": "What the scientist who leads this dashboard has published, and with whom. Background, not measurements.",
    "caveats": "A summary is short. Titles and summaries can be added by hand.",
    "fields": {"id": "for read_publication", "authors": "separated by ;", "kind": "article, conference, thesis, dataset, talk or story",
               "venue": "the journal, meeting or series", "summary": "what it found, in a few sentences", "url": "where to read it"}}


class QueryError(Exception):
    """The query could not be run. The message is for whoever wrote it."""


def about(source):
    """The catalog's entry for a source. One nobody has described yet still gets a title."""
    return next((entry for entry in CATALOG if entry["id"] == source), {
        "id": source, "title": source.replace("-", " ").capitalize(), "measures": "", "provider": "", "url": "",
        "caveats": "Nobody has described this source yet.", "fields": {}})


# ---------- From files to tables ----------
def table_name(source):
    return re.sub(r"\W", "_", source).lower()


def _plain(value):
    return value is None or isinstance(value, (str, int, float))


def _scalars(item):
    """The plain fields of an item, with one level of nesting spread out."""
    row = {}
    for key, value in item.items():
        if _plain(value):
            row[key] = value
        elif isinstance(value, dict):
            row.update({f"{key}_{inner}": v for inner, v in value.items() if _plain(v)})
        elif isinstance(value, list) and all(isinstance(v, str) for v in value):
            row[key] = ", ".join(value)
    return row


def _series(item):
    """The names of the lists that hold one value per time step from `startAt`."""
    if not item.get("startAt"):
        return []
    return [key for key, value in item.items() if isinstance(value, list) and value and all(
        v is None or isinstance(v, (int, float)) for v in value)]


def _hourly(item, before=None):
    """One row per time step. `before` is a step from which another file takes over."""
    fields = _series(item)
    if not fields:
        return
    start, step = parse(item["startAt"]), timedelta(hours=item.get("stepHours") or 1)
    for i in range(max(len(item[field]) for field in fields)):
        at = start + i * step
        if before and at >= before:
            return
        row = {field: item[field][i] if i < len(item[field]) else None for field in fields}
        if any(value is not None for value in row.values()):
            yield {"id": item["id"], "name": item.get("name"), "time": iso(at), **row}


def _daily(item):
    """One row per UTC day: the mean of its hours, and for some fields its highest hour as <field>Max."""
    for row in _hourly(item):
        time = row.pop("time")
        yield {"id": row.pop("id"), "name": row.pop("name"), "date": time[:10], **row}


def _row_lists(item):
    return [key for key, value in item.items() if isinstance(value, list) and value and isinstance(value[0], dict)]


def _nested(row):
    return [key for key, value in row.items() if isinstance(value, list)]


def _profiles(item, key):
    """A list of rows that themselves hold lists, as one row per time and depth."""
    step = item.get("depthStep") or 1
    for row in item[key]:
        fields = _nested(row)
        base = {("time" if k == "at" else k): v for k, v in _scalars(row).items()}
        for i in range(max((len(row[field]) for field in fields), default=0)):
            values = {field: row[field][i] if i < len(row[field]) else None for field in fields}
            if any(value is not None for value in values.values()):
                yield {"id": item["id"], "name": item.get("name"), **base, "depth": i * step, **values}


def _cells(day):
    for i, value in enumerate(day["values"]):
        if value is not None:
            row, column = divmod(i, day["width"])
            yield {"date": day["date"], "lat": round(day["north"] - row * day["step"], 4),
                   "lon": round(day["west"] + column * day["step"], 4), "value": value}


class Warehouse:
    def __init__(self, files, store):
        self.files, self.store, self._read = files, store, {}

    # ---------- Reading files ----------
    def _json(self, key):
        kept = self._read.get(key)
        if kept and time.monotonic() - kept[0] < FRESH_SECONDS:
            return kept[1]
        body = self.files.read(key)
        value = None if body is None else json.loads(body)
        self._read[key] = (time.monotonic(), value)
        if len(self._read) > 120:  # a map is over a megabyte in memory
            self._read.pop(next(iter(self._read)))
        return value

    def _many(self, keys):
        with ThreadPoolExecutor(8) as pool:
            return [value for value in pool.map(self._json, keys) if value is not None]

    def _keys(self, prefix):
        kept = self._read.get(prefix)
        if not kept or time.monotonic() - kept[0] >= FRESH_SECONDS:
            kept = self._read[prefix] = (time.monotonic(), self.files.list(prefix))
        return kept[1]

    def _items(self, source):
        items = (self._json(f"panels/{source}.json") or {}).get("items", [])
        return [item for item in items if isinstance(item, dict) and "id" in item]

    # ---------- What there is ----------
    def _sources(self):
        """Every table there is -> (its source, how to make its rows)."""
        tables = {}
        for key in self._keys("panels/"):
            source = key.removeprefix("panels/").removesuffix(".json")
            name, items = table_name(source), self._items(source)
            if not items:
                continue
            tables[name] = (source, lambda items=items: (_scalars(item) for item in items))
            if any(_series(item) for item in items):
                tables[f"{name}_hourly"] = (source, lambda source=source, items=items: self._hourly_rows(source, items))
            if self._keys(f"daily/{source}/"):
                tables[f"{name}_daily"] = (source, lambda source=source, items=items: self._daily_rows(source, items))
            for field in dict.fromkeys(field for item in items for field in _row_lists(item)):
                having = [item for item in items if field in _row_lists(item)]
                if any(_nested(row) for item in having for row in item[field]):
                    label = f"{name}_profiles"
                    label = f"{name}_{table_name(field)}" if label in tables else label
                    tables[label] = (source, lambda source=source, having=having, field=field: (
                        row for item in self._longest(source, having, field) for row in _profiles(item, field)))
                else:
                    tables[f"{name}_{table_name(field)}"] = (source, lambda having=having, field=field: (
                        {"id": item["id"], "name": item.get("name"), **_scalars(row)}
                        for item in having for row in item[field]))
        return tables

    def _longest(self, source, items, field):
        """The items with the rows of their history in front of what the panel holds."""
        history = {item["id"]: item for item in self._many(self._keys(f"history/{source}/")) if "id" in item}
        for item in items:
            first, older = item[field][0].get("at"), history.get(item["id"], {}).get(field) or []
            yield {**item, field: [row for row in older if first and row.get("at") and row["at"] < first] + item[field]}

    def _hourly_rows(self, source, items):
        history = {item["id"]: item for item in self._many(self._keys(f"history/{source}/")) if "id" in item}
        for item in items:
            older = history.pop(item["id"], None)
            if older:
                yield from _hourly({**older, "name": item.get("name")}, parse(item["startAt"]) if item.get("startAt") else None)
            yield from _hourly(item)
        for item in history.values():  # collected once, and not in the panel any more
            yield from _hourly(item)

    def _daily_rows(self, source, items):
        names = {item["id"]: item.get("name") for item in items}
        for item in self._many(self._keys(f"daily/{source}/")):
            yield from _daily({**item, "name": names.get(item["id"]) or item.get("name")})

    def _layers(self):
        """layer -> its days, oldest first."""
        layers = {}
        for key in self._keys("maps/"):
            parts = key.split("/")
            if len(parts) == 3 and re.fullmatch(r"\d{4}-\d\d-\d\d\.json", parts[2]):
                layers.setdefault(parts[1], []).append(parts[2].removesuffix(".json"))
        return layers

    def _map_rows(self, layer, days, count, until):
        wanted = [day for day in days if not until or day <= until][-count:]
        for day in self._many([f"maps/{layer}/{day}.json" for day in wanted]):
            yield from _cells(day)

    def _unit(self, layer, day):
        return (self._json(f"maps/{layer}/{day}.json") or {}).get("unit")

    def _readings(self):
        for row in self.store.all("readings"):
            for measure, value in row["values"].items():
                yield {"source": row["source"], "name": row["name"], "lat": row["lat"], "lon": row["lon"],
                       "time": row["at"], "measure": measure, "value": value, "unit": row["unit"]}

    def _runs(self):
        for run in self.store.all("runs"):
            yield {**_scalars({k: v for k, v in run.items() if k not in ("problems", "expiresAt")}),
                   "problems": "; ".join(f"{item}: {what}" for item, what in run["problems"].items())}

    def tables(self, map_days=1, map_until=None):
        """name -> (source or None, a function that makes its rows)."""
        found = self._sources()
        for layer, days in self._layers().items():
            found[f"map_{table_name(layer)}"] = (layer, lambda layer=layer, days=days: self._map_rows(
                layer, days, map_days, map_until))
        found["latest_readings"] = (None, self._readings)
        found["ingest_runs"] = (None, self._runs)
        found["publications"] = ("publications", lambda: as_rows(self.store))
        return found

    def catalog(self):
        """Every source with its tables and their columns, for a person or a model to read."""
        layers, sources, tables = self._layers(), {}, self.tables()
        for name, (source, rows) in tables.items():
            entry = sources.setdefault(source or "pipeline", self._describe(source))
            if source in layers and name.startswith("map_"):
                fields = {"date": PLACE["date"], "lat": "middle of the cell", "lon": "middle of the cell",
                          "value": ", ".join(filter(None, (entry["measures"], self._unit(source, layers[source][-1]))))}
                days = layers[source]
                table = {"name": name, "columns": list(fields), "about": f"One row per grid cell and day. {len(days)} days, "
                         f"{days[0]} to {days[-1]}. Holds only the newest day unless map_days asks for more."}
            else:
                # Hourly tables can be long. Their columns are known from the panel, without the history.
                first = [row for _, row in zip(range(50), rows())] if not name.endswith("_hourly") else [
                    row for item in self._items(source) for _, row in zip(range(1), _hourly(item))]
                fields = {**PLACE, **entry["fields"]}
                table = {"name": name, "columns": list(dict.fromkeys(key for row in first for key in row)), "about": ""}
                if name.endswith("_hourly"):
                    table["about"] = "The past year, hour by hour."
                if name.endswith("_daily"):
                    table["about"] = "Up to five years: the mean of each UTC day, and its highest hour where a column ends in Max."
                    fields.update({f"{field}Max": f"the day's highest hour of {field}" for field in entry["fields"]})
            table["meanings"] = {column: fields[known] for column in table["columns"]
                                 for known in [column if column in fields else column.removeprefix("latest_")] if known in fields}
            entry["tables"].append(table)
        for source, entry in sources.items():
            items = self._items(source)
            entry["items"] = [{"id": item["id"], "name": item.get("name") or item["id"],
                               "newestDataAt": item.get("newestDataAt")} for item in items]
            entry["newestDataAt"] = max((i["newestDataAt"] for i in entry["items"] if i["newestDataAt"]), default=None) \
                or (layers[source][-1] if source in layers else None)
        order = [entry["id"] for entry in CATALOG]
        return sorted(sources.values(), key=lambda e: (e["id"] == "pipeline", order.index(e["id"]) if e["id"] in order else 99))

    @staticmethod
    def _describe(source):
        entry = PUBLISHED if source == "publications" else about(source) if source else {
            "id": "pipeline", "title": "The pipeline itself", "provider": "This dashboard", "url": "", "caveats": "",
            "measures": "The newest reading of every station, and how each collection run went.",
            "fields": {"measure": "what was measured", "value": "the reading, in `unit`", "unit": "the unit",
                       "source": "which data source", "startedAt": "when the run began (UTC)",
                       "status": "ok, partial or failed", "itemsUpdated": "stations updated by the run",
                       "problems": "what went wrong, by station"}}
        return {**entry, "fields": dict(entry["fields"]), "tables": []}

    # ---------- Asking ----------
    def query(self, sql, map_days=1, map_until=None, most=ROWS_AT_MOST):
        """{columns, rows, more}: the answer to one SELECT. `more` says rows were left out."""
        if not 1 <= map_days <= MAP_DAYS_AT_MOST:
            raise QueryError(f"map_days must be between 1 and {MAP_DAYS_AT_MOST}")
        db = sqlite3.connect(":memory:")
        try:
            _teach(db)
            words = set(re.findall(r"\w+", sql.lower()))
            for name, (_, rows) in self.tables(map_days, map_until).items():
                if name in words:
                    _load(db, name, rows())
            return _ask(db, sql, most)
        finally:
            db.close()

    def preview(self, name, most):
        """The first rows of one table, for the Data page."""
        if name not in self.tables():
            return None
        return self.query(f'SELECT * FROM "{name}"', most=most)


# ---------- SQLite ----------
def _load(db, name, rows):
    rows = list(rows)
    columns = list(dict.fromkeys(key for row in rows for key in row)) or ["empty"]
    quoted = ", ".join('"' + column.replace('"', "") + '"' for column in columns)
    db.execute(f'CREATE TABLE "{name}" ({quoted})')
    db.executemany(f'INSERT INTO "{name}" VALUES ({", ".join("?" * len(columns))})',
                   ([row.get(column) for column in columns] for row in rows))


class _Collect:
    """An aggregate over the numbers in one or two columns. SQLite calls these methods from C."""

    def __init__(self):
        self.seen = []

    def step(self, *values):
        if all(isinstance(value, (int, float)) for value in values):
            self.seen.append(values)

    def finalize(self):
        try:
            return self.work(self.seen)
        except (statistics.StatisticsError, ValueError, IndexError):
            return None


def _aggregate(work):
    return type("Aggregate", (_Collect,), {"work": staticmethod(work)})


def _percentile(seen):
    values, at = sorted(value for value, _ in seen), seen[0][1] / 100 * (len(seen) - 1)
    low = int(at)
    return values[low] + (values[min(low + 1, len(values) - 1)] - values[low]) * (at - low)


def _teach(db):
    """Statistics SQLite does not have."""
    db.create_aggregate("median", 1, _aggregate(lambda seen: statistics.median(v for v, in seen)))
    db.create_aggregate("stddev", 1, _aggregate(lambda seen: statistics.stdev(v for v, in seen)))
    db.create_aggregate("percentile", 2, _aggregate(_percentile))
    db.create_aggregate("corr", 2, _aggregate(lambda seen: statistics.correlation(*zip(*seen))))
    db.create_aggregate("slope", 2, _aggregate(lambda seen: statistics.linear_regression(
        [x for _, x in seen], [y for y, _ in seen]).slope))


def _sendable(value):
    if isinstance(value, str):
        return value[:CELL_LETTERS]
    if isinstance(value, bytes) or (isinstance(value, float) and not math.isfinite(value)):
        return None  # neither JSON nor DynamoDB has a way to write these
    return value


def _ask(db, sql, most):
    if hasattr(db, "setlimit"):  # Python 3.11 and newer
        db.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, 1_000_000)
    db.commit()
    db.set_authorizer(lambda action, *_: sqlite3.SQLITE_OK if action in READ_ONLY else sqlite3.SQLITE_DENY)
    stop_at = time.monotonic() + QUERY_SECONDS
    db.set_progress_handler(lambda: time.monotonic() > stop_at, 10_000)
    try:
        answer = db.execute(sql.strip().rstrip(";"))
        if answer.description is None:
            raise QueryError("Write one SELECT.")
        rows = answer.fetchmany(most + 1)
    except (sqlite3.Error, sqlite3.Warning, UnicodeError) as err:
        reason = str(err)
        if "interrupted" in reason:
            reason = f"stopped after {QUERY_SECONDS} seconds. Ask for less, or group it"
        elif "not authorized" in reason or "prohibited" in reason:
            reason = "only reading is allowed: write one SELECT"
        raise QueryError(reason) from None
    return {"columns": [column[0] for column in answer.description],
            "rows": [[_sendable(value) for value in row] for row in rows[:most]],
            "more": len(rows) > most}
