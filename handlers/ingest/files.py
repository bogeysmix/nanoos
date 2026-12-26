"""Where ingested files go: the stage's private data bucket, or the .data folder on your computer.

  raw/<source>/<date>/...   exactly what the data server sent, compressed
  panels/<source>.json      what the public site draws, replaced by each run
  history/<source>/<item>.json   the past year of one station, in the same shape as its panel item
  years/<source>/<item>/<year>.json, daily/<source>/<item>.json   up to five years of it: see history.py
  coverage/<source>.json    when a source's first stored reading is from
  maps/<layer>/<date>.json  one day of one map layer
  log/warnings/<month>.json every coastal warning seen that month
  zones/<code>.json         where a forecast zone lies
  waves/, wave-video/       recorded wave tracking: see handlers/wave_sessions.py
  photos*/, photo-settings/ pictures from the cameras: see handlers/photos/shelf.py
"""
import base64
import gzip
import json
import os
from datetime import datetime, timezone
from pathlib import Path

LOCAL = Path(__file__).resolve().parent.parent.parent / ".data"
LINK_SECONDS = 300
DEV_API = f"http://localhost:{os.environ.get('DEV_API_PORT', '8797')}"  # scripts/dev_api.py


def _entry(key, size, modified):
    return {"key": key, "bytes": size, "modified": modified.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}


class LocalFiles:
    def __init__(self, root=LOCAL):
        self.root = Path(root)

    def write(self, key, body, content_type, cache=None):
        path = self.root / key
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(body)

    def read(self, key):
        path = self.root / key
        return path.read_bytes() if path.is_file() else None

    def delete(self, key):
        (self.root / key).unlink(missing_ok=True)

    def list(self, prefix):
        """Every key that begins with `prefix`, in order."""
        return [entry["key"] for entry in self.entries(prefix)]

    def folders(self, prefix):
        """The names of the folders right inside `prefix`, in order. Only folders with files in them."""
        return sorted({key[len(prefix):].split("/")[0] for key in self.list(prefix) if "/" in key[len(prefix):]})

    def entries(self, prefix):
        """The same, with the size of each file and when it was written."""
        if ".." in prefix.split("/"):
            return []  # as in S3, where it is only a name and leads nowhere
        folder = self.root / prefix.rpartition("/")[0]
        found = ((path.relative_to(self.root).as_posix(), path.stat()) for path in folder.rglob("*") if path.is_file())
        return [_entry(key, stat.st_size, datetime.fromtimestamp(stat.st_mtime, timezone.utc))
                for key, stat in sorted(found) if key.startswith(prefix)]

    def link(self, key, seconds=LINK_SECONDS, inline=False):
        """Where a browser can download the file, or show it when `inline`."""
        if inline:
            return f"{DEV_API}/dev/files/{key}"
        return "data:application/octet-stream;base64," + base64.b64encode(self.read(key)).decode()


class S3Files:
    def __init__(self, bucket):
        import boto3  # in the Lambda runtime
        from botocore.config import Config

        self._s3, self._bucket = boto3.client("s3", config=Config(signature_version="s3v4")), bucket

    def write(self, key, body, content_type, cache=None):
        """`cache`: how long a browser may keep the file, for the few that are served straight from here."""
        self._s3.put_object(Bucket=self._bucket, Key=key, Body=body, ContentType=content_type, **({"CacheControl": cache} if cache else {}))

    def delete(self, key):
        self._s3.delete_object(Bucket=self._bucket, Key=key)

    def read(self, key):
        try:
            return self._s3.get_object(Bucket=self._bucket, Key=key)["Body"].read()
        except self._s3.exceptions.NoSuchKey:
            return None

    def list(self, prefix):
        return [entry["key"] for entry in self.entries(prefix)]

    def folders(self, prefix):
        pages = self._s3.get_paginator("list_objects_v2").paginate(Bucket=self._bucket, Prefix=prefix, Delimiter="/")
        return sorted(found["Prefix"][len(prefix):-1] for page in pages for found in page.get("CommonPrefixes", []))

    def entries(self, prefix):
        pages = self._s3.get_paginator("list_objects_v2").paginate(Bucket=self._bucket, Prefix=prefix)
        return sorted((_entry(item["Key"], item["Size"], item["LastModified"])
                       for page in pages for item in page.get("Contents", [])), key=lambda entry: entry["key"])

    def link(self, key, seconds=LINK_SECONDS, inline=False):
        name = key.rsplit("/", 1)[-1].replace('"', "")
        return self._s3.generate_presigned_url("get_object", ExpiresIn=seconds, Params={
            "Bucket": self._bucket, "Key": key,
            "ResponseContentDisposition": "inline" if inline else f'attachment; filename="{name}"'})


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
