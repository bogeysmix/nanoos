"""The rules at the top of handlers/common/outside.py: a pasted address can never reach inside."""
import io
import socket
from email.message import Message

import pytest

from handlers.common import outside
from handlers.common.outside import Unreadable, read_page

PUBLIC = "93.184.216.34"


@pytest.fixture
def web(monkeypatch):
    """web(names, pages): what each name resolves to, and what each address answers. Gives the list of what was asked."""
    asked = []

    def _web(names, pages):
        def lookup(host, *_):
            if host not in names:
                raise socket.gaierror
            return [(2, 1, 6, "", (address, 443)) for address in names[host]]

        def ask(host, address, target, _timeout):
            asked.append((host, address, target))
            status, headers, body = pages[host + target]
            sent = Message()
            for name, value in {"Content-Type": "text/html; charset=utf-8", **headers}.items():
                sent[name] = value
            return status, sent, io.BytesIO(body).read, lambda: None

        monkeypatch.setattr(outside.socket, "getaddrinfo", lookup)
        monkeypatch.setattr(outside, "_ask", ask)
        return asked

    return _web


@pytest.mark.parametrize("address", ["127.0.0.1", "169.254.169.254", "10.0.0.8", "172.16.4.4", "192.168.1.1", "100.64.0.1", "0.0.0.0",
                                     "224.0.0.1", "240.0.0.1"])
def test_a_name_that_points_inside_is_never_asked(web, address):
    asked = web({"trick.example": [address], "half.example": [PUBLIC, address]}, {})
    for host in ("trick.example", "half.example"):
        with pytest.raises(Unreadable, match="public website"):
            read_page(f"https://{host}/")
    assert asked == []


def test_a_numeric_address_is_checked_like_any_other():
    for url in ("https://127.0.0.1/", "https://2130706433/", "https://0x7f000001/", "https://169.254.169.254/latest/meta-data/"):
        with pytest.raises(Unreadable):
            read_page(url)


def test_a_redirect_is_checked_too(web):
    asked = web({"a.example": [PUBLIC], "inside.example": ["10.0.0.1"]},
                {"a.example/": (302, {"Location": "https://inside.example/secrets"}, b"")})
    with pytest.raises(Unreadable, match="public website"):
        read_page("https://a.example/")
    assert len(asked) == 1


@pytest.mark.parametrize("url", ["file:///etc/passwd", "ftp://a.example/", "https://me:pw@a.example/", "https://a.example:8080/",
                                 "https:///x", "nonsense", "https://a.example:x/", "https://[::1]/"])
def test_only_plain_web_addresses_are_read(web, url):
    asked = web({"a.example": [PUBLIC]}, {})
    with pytest.raises(Unreadable):
        read_page(url)
    assert asked == []


def test_the_connection_goes_to_the_address_that_was_checked(web):
    asked = web({"a.example": [PUBLIC]}, {"a.example/caf%C3%A9?q=1": (200, {}, "Olé".encode())})
    assert read_page("https://a.example/café?q=1") == ("https://a.example/café?q=1", "text/html", "Olé")
    assert asked == [("a.example", PUBLIC, "/caf%C3%A9?q=1")]


def test_a_page_is_cut_off_and_a_circle_ends(web, monkeypatch):
    monkeypatch.setattr(outside, "BYTES", 100_000)
    web({"a.example": [PUBLIC]}, {"a.example/big": (200, {}, b"x" * 400_000), "a.example/loop": (301, {"Location": "/loop"}, b""),
                                  "a.example/pdf": (200, {"Content-Type": "application/pdf"}, b"%PDF"), "a.example/no": (403, {}, b"")})
    assert len(read_page("https://a.example/big")[2]) < 200_000
    for path, says in (("loop", "circles"), ("pdf", "a file"), ("no", "403")):
        with pytest.raises(Unreadable, match=says):
            read_page(f"https://a.example/{path}")
