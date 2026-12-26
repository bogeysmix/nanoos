"""Reading a web page whose address somebody typed in.

THE RULES. Each is held by handlers/tests/test_outside.py.
1. ONLY THE PUBLIC INTERNET. The name is looked up once, every address it has must be public, and the connection goes to
   the very address that was checked, so a name cannot point somewhere else a moment later. Each redirect is checked anew.
2. ONLY https, ON ITS USUAL PORT, and nothing about us or the person asking is sent.
3. ONLY SO MUCH: a page is cut off at a size and at a time.
"""
import http.client
import ipaddress
import re
import socket
import ssl
import time
from urllib.parse import urljoin, urlsplit

REDIRECTS = 5
SECONDS = 9
BYTES = 3_000_000
HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; link-preview/1.0)", "Accept": "text/html,application/json;q=0.9,*/*;q=0.5",
           "Accept-Encoding": "identity", "Accept-Language": "en"}


class Unreadable(Exception):
    """The page could not be read. The message is for the person who gave the address."""


def public_address(host):
    """One address of `host` that is out on the internet. If any of its addresses is not, none is used."""
    try:
        found = {info[4][0] for info in socket.getaddrinfo(host, 443, socket.AF_INET, socket.SOCK_STREAM)}
    except (OSError, UnicodeError):
        raise Unreadable("There is no website at that address.") from None
    if not found or not all(_is_public(ipaddress.ip_address(address)) for address in found):
        raise Unreadable("That address is not a public website.")
    return sorted(found)[0]


def _is_public(address):
    return address.is_global and not (address.is_multicast or address.is_reserved)


class _Pinned(http.client.HTTPSConnection):
    """A connection to an address that was checked, still proving that it is the named site."""

    def __init__(self, host, address, timeout):
        super().__init__(host, 443, timeout=timeout, context=ssl.create_default_context())
        self.address = address

    def connect(self):
        self.sock = self._context.wrap_socket(socket.create_connection((self.address, 443), self.timeout), server_hostname=self.host)


def _ask(host, address, target, timeout):
    """(status, headers, a way to read the body). Replaced in the tests."""
    connection = _Pinned(host, address, timeout)
    connection.request("GET", target, headers=HEADERS)
    answer = connection.getresponse()
    return answer.status, answer.headers, answer.read1, connection.close


def read_page(url):
    """(the address it ended at, its kind, its text)."""
    stop_at = time.monotonic() + SECONDS
    for _ in range(REDIRECTS + 1):
        host, target = _parts(url)
        address, left = public_address(host), stop_at - time.monotonic()
        if left <= 0:
            break
        try:
            status, headers, read, close = _ask(host, address, target, left)
            try:
                if status in (301, 302, 303, 307, 308) and headers.get("location"):
                    url = urljoin(url, headers["location"])
                    continue
                if status != 200:
                    raise Unreadable(f"The website would not show us the page (it answered {status}).")
                return url, *_text(headers, read, stop_at)
            finally:
                close()
        except (OSError, http.client.HTTPException):
            raise Unreadable("The website did not answer.") from None
    raise Unreadable("The website took too long, or sent us round in circles.")


def _parts(url):
    try:
        parts = urlsplit(url)
        host, port = parts.hostname, parts.port
    except ValueError:
        raise Unreadable("That is not a web address.") from None
    # An old http address nearly always works as https too, and we never read one without encryption.
    if parts.scheme not in ("https", "http") or not host or parts.username or port not in (None, 443, 80):
        raise Unreadable("Give an address that starts with https://")
    target = re.sub(r"[^!-~]", lambda odd: "".join(f"%{byte:02X}" for byte in odd[0].encode()), parts.path or "/")
    query = re.sub(r"[^!-~]", lambda odd: "".join(f"%{byte:02X}" for byte in odd[0].encode()), parts.query)
    return host, f"{target}?{query}" if query else target


def _text(headers, read, stop_at):
    kind = headers.get_content_type()
    if kind not in ("text/html", "application/xhtml+xml", "application/json", "text/plain"):
        raise Unreadable("That is a file, not a web page.")
    body = b""
    while len(body) < BYTES and time.monotonic() < stop_at:
        more = read(65_536)
        if not more:
            break
        body += more
    try:
        return kind, body.decode(headers.get_content_charset() or "utf-8", "replace")
    except LookupError:  # a charset nobody has heard of
        return kind, body.decode("utf-8", "replace")
