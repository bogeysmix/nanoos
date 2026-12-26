"""The rules at the top of handlers/todos.py."""
from handlers import todos

ME, OTHER, VAL = "u-admin", "u-admin-2", "u-viewer"
AT = "/admin/todos"
STARTER = todos.STARTERS[0]["todoId"]


def listed(call):
    return {item["todoId"]: item for item in call(ME, "GET", AT)[1]["todos"]}


def test_only_admins_see_or_change_the_list(call):
    assert call(VAL, "GET", AT)[0] == call(VAL, "POST", AT, {"title": "x"})[0] == 403
    assert call(VAL, "PATCH", f"{AT}/{STARTER}", {"done": True})[0] == 403


def test_the_site_comes_with_something_to_do_and_it_is_not_done(call):
    assert listed(call)[STARTER]["doneAt"] is None


def test_an_added_item_is_there_for_every_admin(call):
    status, body = call(ME, "POST", AT, {"title": "  Ask  about tides ", "note": " Soon.\n"})
    added = body["todos"][-1]
    assert (status, added["title"], added["note"], added["addedBy"]) == (200, "Ask about tides", "Soon.", "Avery Admin")
    assert call(OTHER, "GET", AT)[1] == body


def test_an_item_needs_words(call):
    assert call(ME, "POST", AT, {"title": "  "})[0] == call(ME, "POST", AT, {})[0] == 400


def test_ticking_keeps_who_did_it_first_and_can_be_undone(call):
    call(OTHER, "PATCH", f"{AT}/{STARTER}", {"done": True})
    call(ME, "PATCH", f"{AT}/{STARTER}", {"done": True})
    assert listed(call)[STARTER]["doneBy"] == "Sam Second" and len(listed(call)) == len(todos.STARTERS)
    call(ME, "PATCH", f"{AT}/{STARTER}", {"done": False})
    assert (listed(call)[STARTER]["doneAt"], listed(call)[STARTER]["doneBy"]) == (None, None)


def test_ticking_needs_an_item_and_an_answer(call):
    assert call(ME, "PATCH", f"{AT}/nothing", {"done": True})[0] == 404
    assert call(ME, "PATCH", f"{AT}/{STARTER}", {})[0] == 400


def test_a_starter_that_was_ticked_still_follows_the_words_in_the_code(call, monkeypatch):
    call(ME, "PATCH", f"{AT}/{STARTER}", {"done": True})
    monkeypatch.setattr(todos, "STARTERS", ({**todos.STARTERS[0], "note": "New words."},))
    assert listed(call)[STARTER]["note"] == "New words." and listed(call)[STARTER]["doneAt"]


def test_the_audit_log_says_what_was_done_but_not_the_words(call):
    call(ME, "POST", AT, {"title": "Secret title", "note": "secret note"})
    call(ME, "PATCH", f"{AT}/{STARTER}", {"done": True})
    entries = call(ME, "GET", "/admin/audit")[1]["entries"]
    assert sorted(entry["action"] for entry in entries) == ["todo.add", "todo.done"]
    assert "ecret" not in str(entries)
