"""Data access. Two interchangeable backends with the same tables (TABLES, below):

- FixtureStore: in-memory copy of handlers/fixtures/*.json. Used on your computer and in
  tests, where no table names are set. Nothing leaves the process.
- DynamoStore: the stage's own tables, named by environment variables set in serverless.yml.
  Used by every deployed stage, previews included.
"""
import copy
import json
import os
import threading
import time
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

from handlers.common.models import validate_stored

# table -> (partition key, sort key or None)
TABLES = {
    "users": ("userId", None),
    "audit": ("auditId", None),
    "interviews": ("interviewId", None),
    "readings": ("seriesId", None),
    "runs": ("source", "startedAt"),
    "workspaces": ("workspaceId", None),
    "turns": ("workspaceId", "turnId"),
    "links": ("linkId", None),
    "usage": ("userId", "usageId"),
    "todos": ("todoId", None),
    "waves": ("sessionId", None),
    "slots": ("camera", None),
    "publications": ("publicationId", None),
    "costs": ("costId", None),
}
FIXTURES_DIR = Path(__file__).resolve().parent.parent / "fixtures"


class Conflict(Exception):
    """The row was changed by somebody else since it was read."""


def has_tables():
    """True on every deployed stage: serverless.yml gives each Lambda its table names."""
    return bool(os.environ.get("USERS_TABLE"))


def _plain(value):
    if isinstance(value, Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    return str(value)


def to_dynamo(item):
    """DynamoDB takes Decimal and refuses float."""
    return json.loads(json.dumps(item, default=_plain), parse_float=Decimal)


def from_dynamo(item):
    """DynamoDB hands every number back as a Decimal; the rest of the code sees plain numbers."""
    return json.loads(json.dumps(item, default=_plain))


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def new_sortable_id():
    """Time-ordered and URL-safe, so newest-first is a plain reverse sort."""
    return f"{int(time.time() * 1000):013d}-{uuid.uuid4().hex[:8]}"


def _key(table, pk, sk=None):
    pk_name, sk_name = TABLES[table]
    return {pk_name: pk, **({sk_name: sk} if sk_name else {})}


class FixtureStore:
    def __init__(self):
        self._lock = threading.RLock()  # the local API answers several requests at once
        self.data = {name: [] for name in TABLES}
        for file in FIXTURES_DIR.glob("*.json"):
            self.data[file.stem] = json.loads(file.read_text())
            for row in self.data[file.stem]:
                validate_stored(file.stem, row)

    def _find(self, table, key):
        return next((i for i, row in enumerate(self.data[table]) if all(row.get(k) == v for k, v in key.items())), None)

    def all(self, table):
        with self._lock:
            return copy.deepcopy(self.data[table])

    def query(self, table, pk):
        """Every row under one partition key, in the order of the sort key."""
        pk_name, sk_name = TABLES[table]
        return sorted((row for row in self.all(table) if row[pk_name] == pk), key=lambda row: row[sk_name])

    def get(self, table, pk, sk=None):
        with self._lock:
            at = self._find(table, _key(table, pk, sk))
            return None if at is None else copy.deepcopy(self.data[table][at])

    def put(self, table, item):
        validate_stored(table, item)
        with self._lock:
            at = self._find(table, {name: item[name] for name in TABLES[table] if name})
            if at is None:
                self.data[table].append(copy.deepcopy(item))
            else:
                self.data[table][at] = copy.deepcopy(item)
        return item

    def replace(self, table, item, seen):
        """Like put, but only over the revision the caller read, None for no row yet. Raises Conflict otherwise."""
        with self._lock:
            at = self._find(table, {name: item[name] for name in TABLES[table] if name})
            if (None if at is None else self.data[table][at]["revision"]) != seen:
                raise Conflict
            return self.put(table, item)

    def delete(self, table, pk, sk=None):
        with self._lock:
            at = self._find(table, _key(table, pk, sk))
            if at is not None:
                del self.data[table][at]


class DynamoStore:
    def __init__(self):
        import boto3  # in the Lambda runtime; imported lazily so local runs need no AWS SDK

        self._db = boto3.resource("dynamodb")

    def _table(self, table):
        return self._db.Table(os.environ[f"{table.upper()}_TABLE"])

    def all(self, table):
        rows, kwargs = [], {}
        while True:
            page = self._table(table).scan(**kwargs)
            rows += [from_dynamo(item) for item in page.get("Items", [])]
            if "LastEvaluatedKey" not in page:
                return rows
            kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]

    def query(self, table, pk):
        """Every row under one partition key, in the order of the sort key."""
        rows, kwargs = [], {"KeyConditionExpression": "#pk = :pk", "ExpressionAttributeNames": {"#pk": TABLES[table][0]},
                            "ExpressionAttributeValues": {":pk": pk}}
        while True:
            page = self._table(table).query(**kwargs)
            rows += [from_dynamo(item) for item in page.get("Items", [])]
            if "LastEvaluatedKey" not in page:
                return rows
            kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]

    def get(self, table, pk, sk=None):
        item = self._table(table).get_item(Key=_key(table, pk, sk)).get("Item")
        return None if item is None else from_dynamo(item)

    def put(self, table, item):
        validate_stored(table, item)
        self._table(table).put_item(Item=to_dynamo(item))
        return item

    def replace(self, table, item, seen):
        """Like put, but only over the revision the caller read, None for no row yet. Raises Conflict otherwise."""
        validate_stored(table, item)
        handle = self._table(table)
        only_if = ({"ConditionExpression": "attribute_not_exists(revision)"} if seen is None else
                   {"ConditionExpression": "revision = :seen", "ExpressionAttributeValues": {":seen": seen}})
        try:
            handle.put_item(Item=to_dynamo(item), **only_if)
        except handle.meta.client.exceptions.ConditionalCheckFailedException:
            raise Conflict from None
        return item

    def delete(self, table, pk, sk=None):
        self._table(table).delete_item(Key=_key(table, pk, sk))


_store = None


def get_store():
    global _store
    if _store is None:
        _store = DynamoStore() if has_tables() else FixtureStore()
    return _store
