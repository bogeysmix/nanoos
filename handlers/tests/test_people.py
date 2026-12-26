"""The rules at the top of handlers/admin_api.py, and what a viewer gets from handlers/workspaces.py."""
import pytest

from handlers import accounts, admin_api, analyst, dashboards, workspaces
from handlers.common.auth import VIEWER
from handlers.ingest.files import LocalFiles, write_panel

OWNER, OTHER_ADMIN, VAL, WES = "u-admin", "u-admin-2", "u-viewer", "u-viewer-2"
AT = "/admin/workspaces"
NEW = {"name": " New  Person ", "email": "New.Person@Example.org"}
SECRET = "Is the mooring broken?"


@pytest.fixture(autouse=True)
def directory(monkeypatch):
    pretend = accounts.PretendDirectory()
    monkeypatch.setattr(accounts, "_directory", pretend)
    return pretend


@pytest.fixture
def space(store, call, monkeypatch, tmp_path):
    """A workspace with one question asked in it and a dashboard. Nobody else can see it yet."""
    files = LocalFiles(tmp_path)
    write_panel(files, "gauges", {"items": [{"id": "a", "name": "Alpha"}]})
    for module in (dashboards, workspaces):
        monkeypatch.setattr(module, "get_files", lambda: files)
    monkeypatch.setattr(analyst, "begin", lambda *_: None)
    made = call(OWNER, "POST", AT)[1]
    turn = call(OWNER, "POST", f"{AT}/{made['workspaceId']}/turns", {"text": SECRET, "model": "pretend"})[1]["turns"][0]
    dashboard = {"turnId": turn["turnId"], "title": "Levels", "summary": "Bars", "code": "export default 1",
                 "queries": [{"name": "good", "sql": "SELECT name FROM gauges", "mapDays": 1, "mapUntil": None}]}
    store.put("turns", {**store.get("turns", turn["workspaceId"], turn["turnId"]), "status": "done", "dashboard": dashboard})
    analyst.change_workspace(store, made["workspaceId"], lambda _row: {"dashboard": dashboard})
    return f"{AT}/{made['workspaceId']}"


def share(call, space, person=VAL, shared=True, by=OWNER):
    return call(by, "POST", f"{space}/share", {"userId": person, "shared": shared})


# ---------- 1. A viewer reaches only what is shared with them ----------
def test_these_are_the_only_routes_a_viewer_may_call(call, space):
    may = {(route.method, route.pattern) for route in admin_api.router.routes if VIEWER in route.roles}
    assert may == {("GET", "/admin/me"), ("GET", AT), ("GET", f"{AT}/{{workspaceId}}"), ("GET", f"{AT}/{{workspaceId}}/data"),
                   ("GET", f"{AT}/{{workspaceId}}/pictures/{{turnId}}")}
    share(call, space)
    for route in admin_api.router.routes:
        if (route.method, route.pattern) not in may:
            path = route.pattern.replace("{workspaceId}", space.rsplit("/", 1)[1])
            assert call(VAL, route.method, path, {})[0] == 403, route.pattern


def test_a_workspace_that_is_not_shared_does_not_exist_for_a_viewer(call, space):
    share(call, space, WES)
    assert call(VAL, "GET", AT)[1] == {"workspaces": [], "models": []}
    missing = call(VAL, "GET", f"{AT}/nothing")
    assert call(VAL, "GET", space) == call(VAL, "GET", f"{space}/data") == missing and missing[0] == 404


def test_a_viewer_sees_the_picture_of_the_version_they_can_open_and_no_other(call, store, space):
    now = store.get("workspaces", space.rsplit("/", 1)[1])["dashboard"]["turnId"]
    assert call(VAL, "GET", f"{space}/pictures/{now}")[0] == 404
    share(call, space)
    assert call(VAL, "GET", f"{space}/pictures/{now}") == (200, {"picture": None})
    assert call(VAL, "GET", f"{space}/pictures/another")[0] == 404
    assert call(VAL, "GET", AT)[1]["workspaces"][0]["picture"] == now


def test_a_viewer_opens_what_is_shared_and_stops_at_once_when_it_is_not(call, space):
    share(call, space)
    assert [row["title"] for row in call(VAL, "GET", AT)[1]["workspaces"]] == [SECRET]
    assert call(VAL, "GET", space)[1]["dashboard"]["code"] == "export default 1"
    assert call(VAL, "GET", f"{space}/data")[1]["results"]["good"]["rows"] == [["Alpha"]]
    share(call, space, shared=False)
    assert call(VAL, "GET", space)[0] == call(VAL, "GET", f"{space}/data")[0] == 404
    assert call(VAL, "GET", AT)[1]["workspaces"] == []


def test_a_viewer_is_not_sent_the_chat_the_queries_or_who_else_can_see_it(call, space):
    share(call, space)
    share(call, space, WES)
    call(OWNER, "PATCH", space, {"title": "Levels"})
    view = call(VAL, "GET", space)[1]
    assert (view["turns"], view["sharedWith"], view["dashboard"]["queries"], view["lastTurnId"]) == ([], [], [], None)
    said = str(view) + str(call(VAL, "GET", AT)[1])
    assert not any(word in said for word in (SECRET, "SELECT", WES))


def test_a_workspace_that_is_put_away_leaves_the_viewers_list(call, space):
    share(call, space)
    call(OWNER, "PATCH", space, {"archived": True})
    assert call(VAL, "GET", AT)[1]["workspaces"] == []


def test_a_disabled_viewer_is_shut_out_at_once(call, claims_of, space):
    share(call, space)
    held = claims_of(VAL)
    call(OWNER, "PATCH", f"/admin/users/{VAL}", {"status": "disabled"})
    assert call(None, "GET", space, claims=held)[0] == 401


def test_a_token_with_yesterdays_role_is_refused(store, call, claims_of):
    held = claims_of(OTHER_ADMIN)
    store.put("users", {**store.get("users", OTHER_ADMIN), "role": "viewer"})
    assert call(None, "GET", "/admin/users", claims=held)[0] == 401


# ---------- Sharing ----------
def test_only_the_owner_shares(call, space):
    assert share(call, space, by=OTHER_ADMIN)[0] == share(call, space, by=VAL)[0] == 403
    assert share(call, space)[1]["sharedWith"] == [VAL]


def test_sharing_twice_changes_nothing_and_each_change_is_in_the_audit_log(call, space):
    share(call, space)
    assert share(call, space)[1]["sharedWith"] == [VAL]
    assert share(call, space, shared=False)[1]["sharedWith"] == []
    actions = [entry["action"] for entry in call(OWNER, "GET", "/admin/audit")[1]["entries"]]
    assert sorted(action for action in actions if "share" in action) == ["workspace.share", "workspace.unshare"]


@pytest.mark.parametrize("person, status", [("nobody", 404), ("u-disabled", 404), (OTHER_ADMIN, 400)])
def test_it_is_only_shared_with_a_viewer_who_can_sign_in(call, space, person, status):
    assert share(call, space, person)[0] == status


def test_a_workspace_from_before_sharing_still_opens(store, call, space):
    row = store.get("workspaces", space.rsplit("/", 1)[1])
    del row["sharedWith"]
    store.put("workspaces", row)
    assert call(OWNER, "GET", space)[1]["sharedWith"] == [] and call(VAL, "GET", space)[0] == 404
    assert share(call, space)[1]["sharedWith"] == [VAL]


# ---------- 2. Whoever is invited is a viewer ----------
def test_an_invited_person_is_a_viewer_and_can_sign_in(call, directory):
    status, user = call(OWNER, "POST", "/admin/users", NEW)
    assert status == 200 and (user["name"], user["email"], user["role"]) == ("New Person", "new.person@example.org", "viewer")
    assert user["invitedAt"] and not user["joinedAt"] and directory.invited == ["new.person@example.org"]
    assert call(user["userId"], "GET", "/admin/me")[1]["user"]["joinedAt"]


@pytest.mark.parametrize("body", [{**NEW, "role": "admin"}, {**NEW, "email": "nobody"}, {**NEW, "email": "a@b.org, c@d.org"},
                                  {**NEW, "name": "  "}, {"email": "a@b.org"}])
def test_an_invitation_that_is_not_right_makes_no_account(call, store, directory, body):
    before = len(store.all("users"))
    assert call(OWNER, "POST", "/admin/users", body)[0] == 400
    assert len(store.all("users")) == before and not directory.invited


def test_nobody_is_invited_twice(call, directory):
    call(OWNER, "POST", "/admin/users", NEW)
    assert call(OWNER, "POST", "/admin/users", {**NEW, "email": "NEW.person@example.org"})[0] == 409
    assert len(directory.invited) == 1


# ---------- 3. Nobody is emailed before their account works ----------
def test_the_account_is_stored_before_the_email_goes_out(call, store, directory, monkeypatch):
    seen = []
    monkeypatch.setattr(directory, "invite", lambda email: seen.append([u["email"] for u in store.all("users")].count(email)))
    call(OWNER, "POST", "/admin/users", NEW)
    assert seen == [1]


def test_an_invitation_that_could_not_be_sent_can_be_sent_again(call, directory, monkeypatch):
    def refuse(_email):
        raise accounts.NotSent

    with monkeypatch.context() as patch:
        patch.setattr(directory, "invite", refuse)
        user = call(OWNER, "POST", "/admin/users", NEW)[1]
        assert user["invitedAt"] is None
    again = f"/admin/users/{user['userId']}/invitation"
    assert call(OWNER, "POST", again)[1]["invitedAt"]
    call(user["userId"], "GET", "/admin/me")
    assert call(OWNER, "POST", again)[0] == 400  # they are in: a new password would only confuse them


# ---------- Cognito ----------
class FakeCognito:
    class exceptions:
        UsernameExistsException = type("UsernameExistsException", (Exception,), {})
        InvalidParameterException = type("InvalidParameterException", (Exception,), {})

    def __init__(self, fails=None):
        self.calls, self.fails = [], fails

    def admin_create_user(self, **ask):
        self.calls.append(ask)
        if self.fails:
            raise self.fails
        return {"User": {"Attributes": [{"Name": "email", "Value": ask["Username"]}, {"Name": "sub", "Value": "sub-1"}]}}

    def admin_get_user(self, **_ask):
        return {"UserAttributes": [{"Name": "sub", "Value": "sub-old"}]}


def test_making_an_account_is_silent_and_inviting_sends_the_email():
    client = FakeCognito()
    cognito = accounts.Cognito("pool", client)
    assert cognito.make("a@b.org") == "sub-1"
    cognito.invite("a@b.org")
    assert [ask["MessageAction"] for ask in client.calls] == ["SUPPRESS", "RESEND"]
    assert all(ask["UserPoolId"] == "pool" for ask in client.calls)


def test_an_account_left_half_made_is_picked_up():
    assert accounts.Cognito("pool", FakeCognito(FakeCognito.exceptions.UsernameExistsException())).make("a@b.org") == "sub-old"


def test_a_failed_email_is_told_apart_from_a_failed_account():
    with pytest.raises(accounts.NotSent):
        accounts.Cognito("pool", FakeCognito(RuntimeError())).invite("a@b.org")


def test_a_deployed_stage_never_pretends(monkeypatch):
    monkeypatch.setattr(accounts, "_directory", None)
    monkeypatch.setenv("USERS_TABLE", "Users")
    with pytest.raises(KeyError):
        accounts.get_directory()
