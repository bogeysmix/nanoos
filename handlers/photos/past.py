"""The beach photos WebCOOS has kept, one a minute, of which we take one an hour.

They need a personal token from webcoos.org. An admin enters it in the console, and it is kept encrypted in AWS Systems
Manager: it is never sent back to a browser, written in a log or put in the bucket.

Months of photos take hours to fetch. Each run does what fits in a few minutes, writes down how far it is, and the next
one goes on from there. It works backwards, newest first.
API: https://webcoos-docs.srv.axds.co/doc/access.html
"""
import os
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from handlers.ingest.fetch import USER_AGENT, SourceError, get, get_json
from handlers.ingest.timebins import iso, parse
from handlers.photos import shelf
from handlers.photos.sun import is_light

API = "https://app.webcoos.org/webcoos/api/v1"
YEARS = 3
CHUNK_HOURS = 72
FAILURES_AT_MOST = 5
AT_ONCE = 4         # requests at a time: their server is shared
WITHIN = 5          # minutes. The photo nearest after the hour, if there is one this soon
REFUSED = "WebCOOS did not accept the token. Enter a new one."


# ---------- The token ----------
class LocalToken:
    """On your computer: kept in memory until the server stops."""

    def __init__(self):
        self._held = None

    def read(self):
        return self._held

    def write(self, token):
        self._held = token


class StoredToken:
    def __init__(self, name):
        import boto3  # in the Lambda runtime

        self._ssm, self._name = boto3.client("ssm"), name

    def read(self):
        try:
            return self._ssm.get_parameter(Name=self._name, WithDecryption=True)["Parameter"]["Value"]
        except self._ssm.exceptions.ParameterNotFound:
            return None

    def write(self, token):
        self._ssm.put_parameter(Name=self._name, Value=token, Type="SecureString", Overwrite=True)


_token = None


def get_token():
    global _token
    if _token is None:
        name = os.environ.get("WEBCOOS_TOKEN_NAME")
        _token = StoredToken(name) if name else LocalToken()
    return _token


# ---------- WebCOOS ----------
def accepts(token, opener=urlopen):
    """Whether WebCOOS knows this token. An OSError when it does not answer. One quick try: somebody is waiting."""
    try:
        with opener(Request(f"{API}/assets/", headers={"Authorization": f"Token {token}", "User-Agent": USER_AGENT}), timeout=15):
            return True
    except HTTPError as err:
        if err.code in (401, 403):
            return False
        raise


class Archive:
    def __init__(self, token, fetch=get_json):
        self._headers, self._fetch = {"Authorization": f"Token {token}", "Accept": "application/json"}, fetch

    def _ask(self, path, **query):
        address = f"{API}/{path}/" + (f"?{urlencode(query)}" if query else "")
        try:
            return self._fetch(address, headers=self._headers)[0]
        except SourceError as err:
            if "HTTP 401" in str(err) or "HTTP 403" in str(err):
                raise SourceError(REFUSED) from err
            raise

    def services(self):
        """camera -> the name of its archive of stills."""
        found, page = {}, 1
        while True:
            answer = self._ask("assets", page=page)
            for asset in answer["results"]:
                for feed in asset.get("feeds", []):
                    for product in feed.get("products", []):
                        for service in product.get("services", []):
                            slug = service["data"]["common"]["slug"]
                            if "still" in slug or "still" in product["data"]["common"].get("slug", ""):
                                found.setdefault(asset["data"]["common"]["slug"], slug)
            if not (answer.get("pagination") or {}).get("next"):
                return found
            page += 1

    def since(self, service):
        """When the archive begins, or None if it is empty."""
        answer = self._ask(f"services/{service}/inventory")
        rows = [row for result in answer["results"] for row in result.get("values", []) if row[1]]
        return min((parse(row[0]) for row in rows), default=None)

    def photo(self, service, at):
        """(when, address) of the first photo from `at` on, or None."""
        answer = self._ask("elements", service=service, starting_after=iso(at),
                           starting_before=iso(at + timedelta(minutes=WITHIN)), page_size=WITHIN)
        found = [(parse(row["data"]["extents"]["temporal"]["min"]), row["data"]["properties"]["url"])
                 for row in answer["results"]]
        return min(found, default=None)


# ---------- The job ----------
def begin(files, cameras, now):
    """Write down what is to be fetched. Asking again starts over, and skips every hour that already has a photo."""
    hour = iso(now.replace(minute=0, second=0, microsecond=0))
    job = {"askedAt": iso(now), "finishedAt": None, "problem": None, "cameras": {
        camera["id"]: {"next": hour, "since": None, "saved": 0, "done": False, "problem": None, "failures": 0}
        for camera in cameras}}
    shelf.write(files, shelf.PAST, job)
    return job


def go_on(files, cameras, token, now, seconds, archive=Archive, download=get, clock=time.monotonic):
    """Do as much of the job as fits. Returns the job, or None when there is nothing to do."""
    job, ends = shelf.past(files), clock() + seconds
    if not job or job["finishedAt"]:
        return None
    asked = job["askedAt"]

    def save(**changes):
        """False when somebody has asked for a new start meanwhile, which then is what counts."""
        if (shelf.past(files) or {}).get("askedAt") != asked:
            return False
        shelf.write(files, shelf.PAST, {**job, **changes})
        return True

    if not token:
        save(problem="No token has been entered.")
        return job
    try:
        source = archive(token)
        services = source.services()
    except SourceError as err:
        job["problem"] = str(err)[:300]
        save()
        return job
    job["problem"] = None
    known, resting = {camera["id"]: camera for camera in cameras}, set()
    with ThreadPoolExecutor(AT_ONCE) as pool:
        while clock() < ends:
            todo = [(name, part) for name, part in job["cameras"].items() if not part["done"]]
            if not todo:
                job["finishedAt"] = iso(now)
                save()
                break
            todo = [(name, part) for name, part in todo if name not in resting]
            if not todo:
                break
            for name, part in todo:  # a piece of each in turn, so every camera has something early on
                try:
                    _piece(files, known[name], part, source, services, now, pool, download)
                    part["failures"] = 0
                except (SourceError, KeyError, TypeError, ValueError) as err:
                    # Their server may be having a bad minute. The next run tries again, but not for ever.
                    part["failures"], part["problem"] = part["failures"] + 1, f"{type(err).__name__}: {err}"[:300]
                    part["done"] = part["failures"] >= FAILURES_AT_MOST
                    resting.add(name)
                if not save():
                    return job
                if clock() > ends:
                    break
    return job


def _piece(files, camera, part, source, services, now, pool, download):
    """The next few days of one camera."""
    service = services.get(camera["id"])
    if not service:
        part.update(done=True, problem="WebCOOS lists no archive of photos for this camera.")
        return
    if not part["since"]:
        since = source.since(service)
        if not since:
            part.update(done=True, problem="WebCOOS has no photos from this camera.")
            return
        part["since"] = iso(max(since, now - timedelta(days=round(365.25 * YEARS))).replace(minute=0, second=0, microsecond=0))
    last, first = parse(part["next"]), parse(part["since"])
    times = [last - timedelta(hours=n) for n in range(CHUNK_HOURS) if last - timedelta(hours=n) >= first]
    held = shelf.hours_held(files, camera["id"], {f"{at:%Y-%m}" for at in times})
    wanted = [at for at in times if is_light(camera, at) and shelf.stamp_of(at)[:11] not in held]

    def one(at):
        found = source.photo(service, at)
        if not found:
            return False
        when, address = found
        if not address.startswith("https://"):
            raise SourceError("WebCOOS gave an address that is not https")
        try:
            return shelf.save(files, camera["id"], when, download(address))  # without the token: the address is enough
        except shelf.Unusable:
            return False

    part["saved"] += sum(pool.map(one, wanted))
    part["next"], part["problem"] = iso(last - timedelta(hours=CHUNK_HOURS)), None
    part["done"] = parse(part["next"]) < first
