import json
from pathlib import Path

import pytest

from handlers import admin_api, public_api
from handlers.common.http import Router
from handlers.sections import SECTIONS


# ---------- Public ----------
def test_the_public_site_reads_its_sections_without_signing_in(call):
    status, body = call(None, "GET", "/public/sections")
    assert status == 200
    assert body["sections"] == SECTIONS


def test_public_routes_only_read():
    assert public_api.router.public
    writes = [(route.method, route.pattern) for route in public_api.router.routes if route.method != "GET"]
    assert writes == [("POST", "/public/wave-sessions/{camera}")]  # its rules are in handlers/wave_sessions.py
    assert all(route.pattern.startswith("/public/") for route in public_api.router.routes)


def test_a_route_cannot_become_public_by_forgetting_its_roles():
    with pytest.raises(ValueError):
        Router().route("GET", "/admin/oops")
    with pytest.raises(ValueError):
        Router(public=True).route("GET", "/public/oops", ("admin",))


def test_unknown_addresses_are_not_found(call):
    assert call(None, "GET", "/public/nothing")[0] == 404


# ---------- Admin ----------
def test_every_admin_route_refuses_someone_who_is_not_signed_in(call):
    for route in admin_api.router.routes:
        assert route.pattern.startswith("/admin/")
        assert call(None, route.method, route.pattern)[0] == 401, route.pattern


def test_a_token_without_a_known_role_is_refused(call):
    assert call(None, "GET", "/admin/users", claims={"sub": "u-admin", "role": "visitor"})[0] == 403


def test_a_disabled_account_cannot_sign_in(claims_of):
    with pytest.raises(Exception, match="not active"):
        claims_of("u-disabled")


def test_disabling_someone_shuts_out_the_token_they_already_hold(call, claims_of):
    held = claims_of("u-admin-2")
    assert call(None, "GET", "/admin/me", claims=held)[0] == 200
    assert call("u-admin", "PATCH", "/admin/users/u-admin-2", {"status": "disabled"})[0] == 200
    assert call(None, "GET", "/admin/me", claims=held)[0] == 401


def test_changing_a_user_is_written_in_the_audit_log(call):
    call("u-admin", "PATCH", "/admin/users/u-admin-2", {"status": "disabled"})
    entry = call("u-admin", "GET", "/admin/audit")[1]["entries"][0]
    assert (entry["actorName"], entry["action"], entry["target"]) == ("Avery Admin", "user.update", "u-admin-2")
    assert entry["detail"] == {"before": {"status": "active"}, "after": {"status": "disabled"}}


def test_an_admin_cannot_lock_themselves_out(call):
    assert call("u-admin", "PATCH", "/admin/users/u-admin", {"status": "disabled"})[0] == 400


@pytest.mark.parametrize("body", [{"status": "gone"}, {"role": "owner"}, {"userId": "x"}])
def test_a_change_the_api_does_not_know_is_refused(call, body):
    assert call("u-admin", "PATCH", "/admin/users/u-admin-2", body)[0] == 400


def test_the_summary_counts_accounts(call):
    body = call("u-admin", "GET", "/admin/summary")[1]
    assert (body["usersActive"], body["usersTotal"]) == (4, 5)


def test_every_shape_a_route_names_reaches_the_apps():
    described = json.loads((Path(__file__).parents[2] / "docs" / "openapi.json").read_text())
    named = {shape.__name__ for api in (admin_api, public_api) for route in api.router.routes
             for shape in (route.returns, route.body) if shape}
    assert named <= set(described["components"]["schemas"])
