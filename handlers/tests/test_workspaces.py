"""The rules at the top of handlers/workspaces.py."""
from datetime import datetime, timedelta, timezone

import pytest

from handlers import analyst, dashboards, workspaces
from handlers.ingest.files import LocalFiles, write_panel

ME, OTHER = "u-admin", "u-admin-2"
AT = "/admin/workspaces"
DASHBOARD = {"title": "Levels", "summary": "Bars", "code": "export default 1", "queries": [
    {"name": "good", "sql": "SELECT name FROM gauges", "mapDays": 1, "mapUntil": None},
    {"name": "bad", "sql": "SELECT nope FROM gauges", "mapDays": 1, "mapUntil": None}]}


@pytest.fixture(autouse=True)
def begun(monkeypatch, tmp_path):
    """No analyst is set to work: the list says which turns it was handed."""
    turns, files = [], LocalFiles(tmp_path)
    write_panel(files, "gauges", {"items": [{"id": "a", "name": "Alpha"}]})
    monkeypatch.setattr(analyst, "begin", lambda _store, workspace, turn: turns.append((workspace, turn)))
    for module in (dashboards, workspaces):
        monkeypatch.setattr(module, "get_files", lambda: files)
    return turns


@pytest.fixture
def made(call):
    return call(ME, "POST", AT)[1]


@pytest.fixture
def ask(call, made):
    return lambda text="How high is the water?", user=ME, **more: call(
        user, "POST", f"{AT}/{made['workspaceId']}/turns", {"text": text, "model": "pretend", **more})


def finish(store, workspace, dashboard=None):
    """What the analyst does at the end of a turn."""
    last = store.get("workspaces", workspace["workspaceId"])["lastTurnId"]
    turn = store.get("turns", workspace["workspaceId"], last)
    dashboard = dashboard and {**dashboard, "turnId": turn["turnId"]}
    store.put("turns", {**turn, "status": "done", "answer": "High.", "dashboard": dashboard})
    if dashboard:
        analyst.change_workspace(store, workspace["workspaceId"], lambda _row: {"dashboard": dashboard})
    return turn["turnId"]


# ---------- 1. A question is never lost ----------
def test_a_question_is_stored_before_the_analyst_is_set_to_work(store, made, ask, monkeypatch):
    seen = []
    monkeypatch.setattr(analyst, "begin", lambda store, workspace, turn: seen.append(store.get("turns", workspace, turn)["question"]))
    status, view = ask()
    assert status == 200 and seen == ["How high is the water?"] and view["turns"][0]["status"] == "queued"
    assert view["title"] == "How high is the water?"


def test_a_question_is_kept_when_the_analyst_cannot_be_started(made, ask, monkeypatch):
    def refuse(*_):
        raise RuntimeError

    monkeypatch.setattr(analyst, "begin", refuse)
    turn = ask()[1]["turns"][0]
    assert (turn["status"], turn["problem"], turn["question"]) == ("failed", workspaces.NOT_BEGUN, "How high is the water?")


def test_a_turn_whose_worker_died_is_shown_as_failed_and_another_can_be_asked(store, call, made, ask):
    ask()
    turn = store.query("turns", made["workspaceId"])[0]
    long_ago = (datetime.now(timezone.utc) - timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
    store.put("turns", {**turn, "status": "working", "askedAt": long_ago})
    assert call(ME, "GET", f"{AT}/{made['workspaceId']}/turns/{turn['turnId']}")[1]["problem"] == workspaces.LOST
    assert ask("Again?")[0] == 200


# ---------- 2. Only its owner changes a workspace ----------
def test_every_admin_reads_a_workspace_and_only_its_owner_changes_it(store, call, made, ask):
    ask()
    turn, path = finish(store, made, DASHBOARD), f"{AT}/{made['workspaceId']}"
    assert call(OTHER, "GET", path)[0] == call(OTHER, "GET", f"{path}/data")[0] == call(OTHER, "GET", f"{path}/turns/{turn}")[0] == 200
    assert ask(user=OTHER)[0] == 403
    assert call(OTHER, "PATCH", path, {"title": "Mine"})[0] == 403
    assert call(OTHER, "POST", f"{path}/dashboard", {"turnId": turn})[0] == 403
    assert call(OTHER, "POST", f"{path}/turns/{turn}/stop")[0] == 403


@pytest.mark.parametrize("path", [AT, f"{AT}/x", "/admin/data", "/admin/data/gauges"])
def test_nobody_reads_any_of_it_without_signing_in(call, path):
    assert call(None, "GET", path)[0] in (401, 403)


# ---------- 3. One turn at a time ----------
def test_a_second_question_waits_for_the_first(store, made, ask, begun):
    ask()
    assert ask("And now?")[0] == 409 and len(begun) == 1
    finish(store, made)
    assert ask("And now?")[0] == 200 and len(begun) == 2


def test_stopping_a_turn_lets_the_next_question_in(call, made, ask):
    turn = ask()[1]["turns"][0]["turnId"]
    assert call(ME, "POST", f"{AT}/{made['workspaceId']}/turns/{turn}/stop")[1]["status"] == "stopped"
    assert ask("Next?")[0] == 200


# ---------- 4. No version is lost ----------
def test_an_earlier_dashboard_can_be_brought_back(store, call, made, ask):
    ask()
    first = finish(store, made, DASHBOARD)
    ask("Change it")
    second = finish(store, made, {**DASHBOARD, "title": "Newer"})
    path = f"{AT}/{made['workspaceId']}/dashboard"
    assert call(ME, "POST", path, {"turnId": first})[1]["dashboard"]["title"] == "Levels"
    assert call(ME, "POST", path, {"turnId": second})[1]["dashboard"]["title"] == "Newer"
    ask("Just a question")
    assert call(ME, "POST", path, {"turnId": finish(store, made)})[0] == 400


def test_putting_a_workspace_away_deletes_nothing(call, made, ask):
    ask()
    path = f"{AT}/{made['workspaceId']}"
    view = call(ME, "PATCH", path, {"archived": True, "title": " Kept "})[1]
    assert view["archived"] is True and view["title"] == "Kept" and len(view["turns"]) == 1


# ---------- The rest ----------
def test_only_a_model_on_the_list_can_be_chosen(ask):
    assert ask(model="us.anthropic.something-else")[0] == 400 and ask(text="")[0] == 400


def test_one_broken_query_does_not_take_the_others_down(store, call, made, ask):
    ask()
    finish(store, made, DASHBOARD)
    results = call(OTHER, "GET", f"{AT}/{made['workspaceId']}/data")[1]["results"]
    assert results["good"]["rows"] == [["Alpha"]] and "nope" in results["bad"]["problem"]


def test_the_data_page_lists_and_opens_the_tables(call):
    assert "gauges" in [table["name"] for source in call(ME, "GET", "/admin/data")[1]["sources"] for table in source["tables"]]
    assert call(ME, "GET", "/admin/data/gauges")[1]["rows"] and call(ME, "GET", "/admin/data/users")[0] == 404


def test_what_is_there_can_be_listed(call, made):
    listed = call(OTHER, "GET", AT)[1]
    assert [row["workspaceId"] for row in listed["workspaces"]] == [made["workspaceId"]] and listed["models"]


def test_a_dashboard_has_a_picture_for_its_card_that_only_its_owner_can_make(store, call, made, ask):
    path = f"{AT}/{made['workspaceId']}/pictures"
    assert call(ME, "GET", AT)[1]["workspaces"][0]["picture"] is None
    ask()
    version = finish(store, made, DASHBOARD)
    before = store.get("workspaces", made["workspaceId"])
    picture = "data:image/jpeg;base64,/9j/4AAQSkZJRg=="
    assert call(OTHER, "POST", path, {"turnId": version, "picture": picture})[0] == 403
    assert call(ME, "GET", f"{path}/{version}") == (200, {"picture": None})
    assert call(ME, "POST", path, {"turnId": version, "picture": picture})[0] == 200
    assert call(OTHER, "GET", f"{path}/{version}") == (200, {"picture": picture})
    assert call(ME, "GET", AT)[1]["workspaces"][0]["picture"] == version
    assert store.get("workspaces", made["workspaceId"]) == before  # looking at it does not count as changing it
    for wrong in ("data:image/jpeg;base64,PHN2Zz4=", "data:image/svg+xml;base64,PHN2Zz4=", "https://example.com/a.jpg"):
        assert call(ME, "POST", path, {"turnId": version, "picture": wrong})[0] == 400
    assert call(ME, "POST", path, {"turnId": "../../panels/gauges", "picture": picture})[0] == 404


def test_a_question_can_be_about_one_part_of_the_dashboard(store, ask):
    part = {"kind": "panel", "title": "Now, by gauge", "text": "Garibaldi 0.59"}
    turn = ask("Why is this so high?", about=part)[1]["turns"][0]
    assert turn["about"] == part and turn["question"] == "Why is this so high?"
    said = analyst.conversation([], turn, None)[-1]["content"][0]["text"]
    assert "Now, by gauge" in said and "that part only" in said and said.endswith("Why is this so high?")
    assert "picked" not in analyst.conversation([], {**turn, "about": None}, None)[-1]["content"][0]["text"]


def test_a_part_that_is_not_put_right_is_refused(ask):
    assert ask(about={"kind": "panel", "title": ""})[0] == 400 and ask(about={"kind": "x", "title": "A"})[0] == 400
