"""The rules at the top of handlers/feature_requests.py."""
import io
import json
import urllib.error

import pytest

from handlers import feature_requests as fr

ME, OTHER, VAL = "u-admin", "u-admin-2", "u-viewer"
AT = "/admin/requests"


@pytest.fixture(autouse=True)
def github(monkeypatch):
    pretend = fr.PretendGitHub()
    monkeypatch.setattr(fr, "get_github", lambda: pretend)
    return pretend


class Wire:
    """Stands in for the network: gives the answers in turn, and keeps what was asked."""

    def __init__(self, *answers):
        self.answers, self.asked = list(answers), []

    def __call__(self, request, timeout):
        self.asked.append(request)
        answer = self.answers.pop(0)
        if isinstance(answer, int):
            raise urllib.error.HTTPError(request.full_url, answer, "no", {}, io.BytesIO(b"secret-token"))
        if isinstance(answer, Exception):
            raise answer
        return io.BytesIO(json.dumps(answer).encode())


def issue(number=7, **changes):
    return {"number": number, "title": "Tides", "body": None, "state": "open", "state_reason": None,
            "created_at": "2026-01-02T03:04:05Z", "html_url": f"https://github.com/a/b/issues/{number}", **changes}


def wired(monkeypatch, *answers):
    wire = Wire(*answers)
    monkeypatch.setattr(fr, "get_github", lambda: fr.GitHub("a/b", "secret-token", wire))
    return wire


def test_only_admins_see_or_send_requests(call, github):
    assert call(VAL, "GET", AT)[0] == call(VAL, "POST", AT, {"title": "x"})[0] == 403
    assert github.issues() == []


def test_a_request_becomes_an_issue_that_every_admin_sees_and_that_does_not_say_who_asked(call, github, store):
    status, sent = call(ME, "POST", AT, {"title": "  A  map of kelp ", "details": " For divers.\n"})
    assert (status, sent["title"], sent["details"], sent["status"]) == (200, "A map of kelp", "For divers.", "open")
    assert call(OTHER, "GET", AT)[1] == {"connected": True, "public": True, "requests": [sent]}
    assert "Avery" not in json.dumps(github.issues())
    entry = store.all("audit")[-1]
    assert (entry["actorId"], entry["action"], entry["target"], entry["detail"]) == (ME, "request.send", "#1", {})


def test_nobody_is_notified_by_an_at_sign_and_the_page_shows_it_as_typed(call, github):
    sent = call(ME, "POST", AT, {"title": "Ask @someone", "details": "cc @someone"})[1]
    assert "@someone" not in github.issues()[0]["title"] + github.issues()[0]["body"]
    assert (sent["title"], sent["details"]) == ("Ask @someone", "cc @someone")


def test_an_empty_or_endless_request_is_refused(call, github):
    for body in ({"title": " "}, {"title": "x" * 121}, {"title": "x", "details": "x" * 6001}, {"title": "x", "labels": ["y"]}):
        assert call(ME, "POST", AT, body)[0] == 400
    assert github.issues() == []


def test_only_so_many_are_taken_in_an_hour(call, github):
    for n in range(fr.AN_HOUR):
        assert call(ME, "POST", AT, {"title": f"Wish {n}"})[0] == 200
    assert call(OTHER, "POST", AT, {"title": "One more"})[0] == 429
    for old in github.issues():
        old["created_at"] = "2026-01-02T03:04:05Z"  # the way GitHub writes a time
    assert call(OTHER, "POST", AT, {"title": "One more"})[0] == 200


def test_what_is_asked_of_github(call, monkeypatch):
    wire = wired(monkeypatch, [], issue())
    assert call(ME, "POST", AT, {"title": "Tides"})[0] == 200
    listing, sending = wire.asked
    assert "labels=feature+request" in listing.full_url and "state=all" in listing.full_url and listing.get_method() == "GET"
    assert sending.full_url == "https://api.github.com/repos/a/b/issues" and sending.get_method() == "POST"
    assert json.loads(sending.data) == {"title": "Tides", "body": "", "labels": ["feature request"]}
    assert sending.get_header("Authorization") == "Bearer secret-token"


def test_how_a_request_stands_comes_from_how_its_issue_was_closed(call, monkeypatch):
    wired(monkeypatch, {"private": True}, [issue(4), issue(3, state="closed", state_reason="completed"),
                                            issue(2, state="closed", state_reason="not_planned"), issue(1, pull_request={})])
    body = call(ME, "GET", AT)[1]
    assert body["public"] is False
    assert [(row["number"], row["status"]) for row in body["requests"]] == [(4, "open"), (3, "done"), (2, "declined")]


@pytest.mark.parametrize("refusal", [401, 403, 404])
def test_a_token_that_github_refuses_is_said_plainly_and_never_leaks(call, monkeypatch, capsys, refusal):
    wired(monkeypatch, refusal)
    assert call(ME, "GET", AT) == (200, {"connected": False, "public": True, "requests": []})
    wired(monkeypatch, [], refusal)
    status, body = call(ME, "POST", AT, {"title": "Tides"})
    assert status == 502 and "Nothing was sent" in body["error"]
    logged = capsys.readouterr()
    assert str(refusal) in logged.out and "secret-token" not in logged.out + logged.err


def test_when_github_does_not_answer_nobody_is_told_to_send_twice(call, monkeypatch, store):
    before = len(store.all("audit"))
    wired(monkeypatch, TimeoutError())
    assert "nothing was sent" in call(ME, "POST", AT, {"title": "Tides"})[1]["error"]
    wired(monkeypatch, [], TimeoutError())
    assert "Look at the list" in call(ME, "POST", AT, {"title": "Tides"})[1]["error"]
    assert len(store.all("audit")) == before


def test_without_a_token_the_page_says_so(call, monkeypatch):
    monkeypatch.setattr(fr, "get_github", lambda: None)
    assert call(ME, "GET", AT)[1]["connected"] is False
    assert call(ME, "POST", AT, {"title": "Tides"})[0] == 503
