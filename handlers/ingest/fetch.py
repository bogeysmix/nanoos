"""Reading the public data servers. Standard library only, so nothing extra ships in the Lambda."""
import csv
import io
import json
import time
import urllib.error
import urllib.parse
import urllib.request

TIMEOUT_SECONDS = 150  # the sea height server can think for over a minute before it answers
WAITS = (2, 8)  # seconds before the second and third try
WAITS_WHEN_TOLD_OFF = (30, 90)  # NOAA's tide server answers 403 for a while after many quick requests
USER_AGENT = "coastal-dashboard-ingest"
# Servers that could not be reached in this run. Now and then a server does not answer one of our machines while it answers
# the others. Asking it again for each of 58 buoys used up the 15 minutes; giving up lets the retry have its turn.
unreachable = set()


class SourceError(Exception):
    """The data server could not be read, or said something we do not understand."""


class Silent(SourceError):
    """The server answered, and this station has sent nothing lately. That is news about the station, not a failure."""


def get(url, opener=urllib.request.urlopen, sleep=time.sleep, bytes_=None, headers=None):
    """The body, or only the `bytes_` (first, last) of it. Tries again when the server is busy or unreachable, not when it refuses the question."""
    headers = {"User-Agent": USER_AGENT, **({"Range": f"bytes={bytes_[0]}-{bytes_[1]}"} if bytes_ else {}), **(headers or {})}
    request = urllib.request.Request(url, headers=headers)
    if request.host in unreachable:
        raise SourceError(f"Did not ask {url}: {request.host} could not be reached a moment ago")
    for wait, longer in zip((*WAITS, None), (*WAITS_WHEN_TOLD_OFF, None)):
        try:
            with opener(request, timeout=TIMEOUT_SECONDS) as answer:
                return answer.read()
        except urllib.error.HTTPError as err:
            said = err.read(500).decode("utf-8", "replace")
            if err.code < 500 and err.code not in (403, 429) or wait is None:
                raise SourceError(f"HTTP {err.code} from {url}: {said}") from err
            if err.code < 500:
                wait = longer
        except OSError as err:  # refused, reset, timed out, bad certificate
            if wait is None:
                unreachable.add(request.host)
                raise SourceError(f"Could not reach {url}: {err}") from err
        sleep(wait)


def get_json(url, **kwargs):
    body = get(url, **kwargs)
    try:
        return json.loads(body), body
    except ValueError as err:
        raise SourceError(f"Not JSON from {url}: {body[:200]!r}") from err


# ---------- ERDDAP, the server NANOOS, UW and the IOOS glider archive all run ----------
def erddap_url(server, dataset, columns, *constraints):
    """Constraints are written plainly ('time>=2026-01-01') and encoded here: ERDDAP answers 400 to a raw > or "."""
    query = ",".join(columns) + "".join("&" + urllib.parse.quote(rule, safe="=") for rule in constraints)
    return f"{server}/tabledap/{urllib.parse.quote(dataset)}.csv?{query}"


def griddap_url(server, dataset, variables, *ranges):
    """For gridded data, one variable or several. Each range is one dimension, 'first:every:last'. Values go in (brackets), as ERDDAP has it."""
    names = (variables,) if isinstance(variables, str) else variables
    query = ",".join(name + "".join(f"[{part}]" for part in ranges) for name in names)
    return f"{server}/griddap/{urllib.parse.quote(dataset)}.csv?{urllib.parse.quote(query, safe='=():,')}"


def erddap_rows(server, dataset, columns, *constraints, fetch=get):
    """(rows as dicts of text, the raw CSV). A question that matches nothing is an empty list, not an error.

    The rows are made as they are read, once: a long glider deployment would take gigabytes as a list."""
    try:
        body = fetch(erddap_url(server, dataset, columns, *constraints))
    except SourceError as err:
        if "no matching results" in str(err):
            return [], b""
        raise
    lines = csv.reader(io.TextIOWrapper(io.BytesIO(body), "utf-8", "replace", newline=""))
    if next(lines, None) != list(columns):
        raise SourceError(f"Unexpected answer from {server} for {dataset}: {body[:200]!r}")
    next(lines, None)  # the units
    return (dict(zip(columns, line)) for line in lines), body


def number(text):
    """A float, or None for the blanks and NaNs these servers use for "no reading"."""
    try:
        value = float(text)
    except (TypeError, ValueError):
        return None
    return value if value == value and abs(value) != float("inf") else None
