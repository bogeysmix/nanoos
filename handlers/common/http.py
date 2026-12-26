"""Tiny router for API Gateway HTTP API (payload v2) events. One Lambda serves one route family."""
import base64
import gzip
import json
import re
import traceback
from collections import namedtuple
from decimal import Decimal

from pydantic import ValidationError

from handlers.common.auth import principal_from_event
from handlers.common.models import friendly_error
from handlers.common.store import get_store

Route = namedtuple("Route", "method pattern regex roles fn body returns cache")


class HttpError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


def _json_default(value):
    if isinstance(value, Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    return str(value)


def response(status, body, cache="no-store"):
    return {
        "statusCode": status,
        "headers": {"content-type": "application/json", "cache-control": cache},
        "body": json.dumps(body, default=_json_default),
    }


GZIP_FROM_BYTES = 10_000  # API Gateway does not compress. A map or a year of readings shrinks to a quarter or less.


def _compressed(answer, event):
    accepts = (event.get("headers") or {}).get("accept-encoding", "")
    if "gzip" not in accepts or len(answer["body"]) < GZIP_FROM_BYTES:
        return answer
    return {**answer, "headers": {**answer["headers"], "content-encoding": "gzip", "vary": "accept-encoding"},
            "body": base64.b64encode(gzip.compress(answer["body"].encode(), 6)).decode(), "isBase64Encoded": True}


class Router:
    """`public=True` makes a router whose routes anyone may call. It refuses routes that name roles, and an
    ordinary router refuses routes that name none, so nothing is opened to everyone by leaving a word out."""

    def __init__(self, public=False, guard=None, cache="no-store"):
        self._routes = []
        self.public = public
        self._guard = guard  # optional check run for every matched route: guard(principal, store)
        self._cache = cache  # the cache-control header of a good answer

    def route(self, method, pattern, roles=(), body=None, returns=None, cache=None):
        """Register a handler.

        roles   - who may call it. Required, except on a public router, where it is refused.
        body    - model the request body must match (handlers/common/models.py). Without one, the body is ignored.
        returns - model the response is passed through. Fields not on it never leave the API.
        cache   - the cache-control header of a good answer, where it differs from the router's.
        """
        if bool(roles) == self.public:
            raise ValueError(f"{method} {pattern}: a public router takes no roles, and any other route must name them.")
        regex = re.compile("^" + re.sub(r"\{(\w+)\}", r"(?P<\1>[^/]+)", pattern) + "$")

        def decorator(fn):
            self._routes.append(Route(method, pattern, regex, tuple(roles), fn, body, returns, cache or self._cache))
            return fn

        return decorator

    @property
    def routes(self):
        return list(self._routes)

    @staticmethod
    def _parse_body(route, event):
        """Validated body as a dict holding only the fields the caller actually sent."""
        if not route.body:
            return {}
        try:
            raw = json.loads(event.get("body") or "{}")
        except ValueError:
            raise HttpError(400, "Request body is not valid JSON.")
        if not isinstance(raw, dict):
            raise HttpError(400, "Request body must be a JSON object.")
        try:
            parsed = route.body.model_validate(raw)
        except ValidationError as err:
            raise HttpError(400, friendly_error(err))
        return parsed.model_dump(exclude_unset=True)

    def dispatch(self, event, store=None):
        try:
            principal = None if self.public else principal_from_event(event)
            method = event["requestContext"]["http"]["method"]
            path = event.get("rawPath", "")
            for route in self._routes:
                match = route.regex.match(path)
                if route.method != method or not match:
                    continue
                if not self.public and principal.role not in route.roles:
                    raise HttpError(403, "You do not have permission to do that.")
                body = self._parse_body(route, event)
                query = event.get("queryStringParameters") or {}
                active_store = store or get_store()
                if self._guard:
                    self._guard(principal, active_store)
                result = route.fn(principal, active_store, match.groupdict(), body, query)
                if route.returns:
                    result = route.returns.model_validate(result).model_dump(mode="json")
                return _compressed(response(200, result, route.cache), event)
            raise HttpError(404, "Not found.")
        except HttpError as err:
            return response(err.status, {"error": err.message})
        except Exception:  # never leak internals to the caller
            traceback.print_exc()
            return response(500, {"error": "Something went wrong on our side."})
