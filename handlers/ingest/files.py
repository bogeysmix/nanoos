"""Where ingested files go: the stage's private data bucket, or the .data folder on your computer.

  raw/<source>/<date>/...   exactly what the data server sent, compressed
  panels/<source>.json      what the public site draws, replaced by each run
  history/<source>/<item>.json   the past year of one station, in the same shape as its panel item
  years/<source>/<item>/<year>.json, daily/<source>/<item>.json   up to five years of it: see history.py
  coverage/<source>.json    when a source's first stored reading is from
  maps/<layer>/<date>.json  one day of one map layer
"""
import gzip
import json
import os
from pathlib import Path

LOCAL = Path(__file__).resolve().parent.parent.parent / ".data"


class LocalFiles:
    def __init__(self, root=LOCAL):
        self.root = Path(root)

    def write(self, key, body, content_type):
        path = self.root / key
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(body)

    def read(self, key):
        path = self.root / key
        return path.read_bytes() if path.is_file() else None

    def list(self, prefix):
        """Every key that begins with `prefix`, in order."""
        keys = (path.relative_to(self.root).as_posix() for path in self.root.rglob("*") if path.is_file())
        return sorted(key for key in keys if key.startswith(prefix))


class S3Files:
    def __init__(self, bucket):
        import boto3  # in the Lambda runtime

        self._s3, self._bucket = boto3.client("s3"), bucket

    def write(self, key, body, content_type):
        self._s3.put_object(Bucket=self._bucket, Key=key, Body=body, ContentType=content_type)

    def read(self, key):
        try:
            return self._s3.get_object(Bucket=self._bucket, Key=key)["Body"].read()
        except self._s3.exceptions.NoSuchKey:
            return None

    def list(self, prefix):
        pages = self._s3.get_paginator("list_objects_v2").paginate(Bucket=self._bucket, Prefix=prefix)
        return sorted(item["Key"] for page in pages for item in page.get("Contents", []))


_files = None


def get_files():
    global _files
    if _files is None:
        bucket = os.environ.get("DATA_BUCKET")
        _files = S3Files(bucket) if bucket else LocalFiles()
    return _files


def panel_key(source):
    return f"panels/{source}.json"


def history_key(source, item_id):
    return f"history/{source}/{item_id}.json"


def year_key(source, item_id, year):
    return f"years/{source}/{item_id}/{year}.json"


def daily_key(source, item_id):
    return f"daily/{source}/{item_id}.json"


def coverage_key(source):
    return f"coverage/{source}.json"


def read_json(files, key):
    body = files.read(key)
    return None if body is None else json.loads(body)


def write_json(files, key, value):
    files.write(key, json.dumps(value, separators=(",", ":")).encode(), "application/json")


def read_panel(files, source):
    return read_json(files, panel_key(source))


def write_panel(files, source, panel):
    write_json(files, panel_key(source), panel)


def write_raw(files, source, day, name, body):
    files.write(f"raw/{source}/{day}/{name}.gz", gzip.compress(body, mtime=0), "application/gzip")
