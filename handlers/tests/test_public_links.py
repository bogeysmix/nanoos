"""The rules at the top of handlers/dashboards.py."""
from datetime import datetime, timedelta, timezone

import pytest

from handlers import analyst, dashboards
from handlers.common.store import now_iso
from handlers.ingest.files import LocalFiles, read_json, write_json, write_panel

OWNER, OTHER_ADMIN, VAL = "u-admin", "u-admin-2", "u-viewer"
SECRET = "Is the mooring broken?"


@pytest.fixture
def files(monkeypatch, tmp_path):
    files = LocalFiles(tmp_path)
    write_panel(files, "gauges", {"items": [{"id": "a", "name": "Alpha"}]})
    monkeypatch.setattr(dashboards, "get_files", lambda: files)
    return files


@pytest.fixture
def space(store, call, files):
    """A workspace named after its first question, with a dashboard of which one query is broken."""
    made = call(OWNER, "POST", "/admin/workspaces")[1]
    dashboard = {"turnId": "t1", "title": "Levels", "summary": "Bars", "code": "export default 1", "queries": [
        {"name": "good", "sql": "SELECT name FROM gauges", "mapDays": 1, "mapUntil": None},
        {"name": "bad", "sql": "SELECT nope FROM gauges", "mapDays": 1, "mapUntil": None}]}
    analyst.change_workspace(store, made["workspaceId"], lambda _row: {"dashboard": dashboard, "title": SECRET, "lastTurnId": "t1"})
    store.put("turns", {"workspaceId": made["workspaceId"], "turnId": "t1", "kind": "question", "question": SECRET, "model": "pretend",
                        "status": "done", "askedAt": now_iso(), "updatedAt": now_iso(), "revision": 1})
    return made["workspaceId"]


@pytest.fixture
def switch(call, space):
    return lambda on=True, by=OWNER: call(by, "POST", f"/admin/workspaces/{space}/link", {"on": on})


@pytest.fixture
def visit(call):
    return lambda link: call(None, "GET", f"/public/dashboards/{link}")


# ---------- 1. The address ----------
def test_there_is_no_link_until_the_owner_turns_it_on(call, space, switch, visit):
    assert call(OWNER, "GET", f"/admin/workspaces/{space}")[1]["publicLink"] is None
    assert visit(space)[0] == visit("None")[0] == 404
    assert switch(by=OTHER_ADMIN)[0] == switch(by=VAL)[0] == 403
    link = switch()[1]["publicLink"]
    assert len(link) >= 32 and visit(link)[0] == 200
    assert switch()[1]["publicLink"] == link  # asking twice keeps the address people already have


def test_turning_it_off_ends_the_address_for_good(store, switch, visit):
    first = switch()[1]["publicLink"]
    assert switch(False)[1]["publicLink"] is None and visit(first)[0] == 404 and store.all("links") == []
    second = switch()[1]["publicLink"]
    assert second != first and visit(first)[0] == 404 and visit(second)[0] == 200


def test_a_link_left_behind_opens_nothing(store, space, switch, visit):
    link = switch()[1]["publicLink"]
    analyst.change_workspace(store, space, lambda _row: {"publicLink": None})
    assert visit(link)[0] == 404


def test_putting_the_workspace_away_closes_its_link(call, space, switch, visit):
    link = switch()[1]["publicLink"]
    call(OWNER, "PATCH", f"/admin/workspaces/{space}", {"archived": True})
    assert visit(link)[0] == 404


def test_the_audit_log_says_it_happened_and_not_where(call, switch):
    link = switch()[1]["publicLink"]
    entries = call(OWNER, "GET", "/admin/audit")[1]["entries"]
    assert "workspace.link-on" in [entry["action"] for entry in entries] and link not in str(entries)


def test_a_viewer_is_not_told_the_link(call, space, switch):
    switch()
    call(OWNER, "POST", f"/admin/workspaces/{space}/share", {"userId": VAL, "shared": True})
    assert call(VAL, "GET", f"/admin/workspaces/{space}")[1]["publicLink"] is None


# ---------- 2. What is sent ----------
def test_only_what_draws_the_dashboard_is_sent(switch, visit, space):
    shown = visit(switch()[1]["publicLink"])[1]
    assert shown == {"title": "Levels", "code": "export default 1", "results": {
        "good": {"columns": ["name"], "rows": [["Alpha"]], "problem": False}, "bad": {"columns": [], "rows": [], "problem": True}}}
    assert not any(word in str(shown) for word in (SECRET, "SELECT", "nope", "Avery", space))


# ---------- 3. However often it is opened ----------
def test_the_queries_run_once_and_again_after_an_hour_or_a_new_version(store, files, space, switch, visit, monkeypatch):
    ran, real = [], dashboards.results
    monkeypatch.setattr(dashboards, "results", lambda store, dashboard: ran.append(1) or
                        {name: result for name, result in real(store, dashboard).items() if name == "good"})
    link = switch()[1]["publicLink"]
    assert visit(link) == visit(link) == visit(link) and len(ran) == 1
    key = dashboards.SHARED.format(space)
    long_ago = (datetime.now(timezone.utc) - timedelta(minutes=61)).strftime("%Y-%m-%dT%H:%M:%SZ")
    write_json(files, key, {**read_json(files, key), "madeAt": long_ago})
    visit(link)
    assert len(ran) == 2
    analyst.change_workspace(store, space, lambda row: {"dashboard": {**row["dashboard"], "turnId": "t2", "title": "Newer"}})
    assert visit(link)[1]["title"] == "Newer" and len(ran) == 3


def test_the_kept_copy_is_out_of_the_analysts_reach():
    assert not dashboards.SHARED.startswith(analyst.FOLDERS)
