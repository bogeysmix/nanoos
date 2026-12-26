"""/admin/*: what the console reads and changes. Every route needs a signed-in, active account.

THE RULES ABOUT PEOPLE. Each is held by handlers/tests/test_people.py.
1. A VIEWER REACHES ONLY WHAT IS SHARED WITH THEM. A route is for admins unless it says ANYONE_SIGNED_IN, and the
   few that do are listed in the test.
2. WHOEVER IS INVITED HERE IS A VIEWER. An admin can spend money and read everything, so an admin is only made by
   somebody who holds the AWS keys, with scripts/seed-root-user.sh.
3. NOBODY IS EMAILED BEFORE THEIR ACCOUNT WORKS (handlers/accounts.py makes it, then this file sends the invitation).
"""
from handlers import (accounts, camera_photos, costs, feature_requests, interviews, inventory, network, publications,  # noqa: F401
                      todos, wave_sessions, workspaces)  # (add their routes to the router)
from handlers.admin_router import router
from handlers.common.audit import record
from handlers.common.auth import ADMINS, ANYONE_SIGNED_IN, VIEWER
from handlers.common.http import HttpError
from handlers.common.models import AuditList, IngestRunList, Invitation, Me, Summary, User, UserList, UserPatch
from handlers.common.store import now_iso
from handlers.sections import SECTIONS

AUDIT_SHOWN = 200
RUNS_SHOWN = 100


@router.route("GET", "/admin/me", ANYONE_SIGNED_IN, returns=Me)
def me(principal, store, _params, _body, _query):
    """The signed-in person. The first time, it is noted that they took up their invitation."""
    user = store.get("users", principal.user_id)
    if not user.get("joinedAt"):
        user = store.put("users", {**user, "joinedAt": now_iso()})
    return {"user": user}


@router.route("GET", "/admin/summary", ADMINS, returns=Summary)
def summary(_principal, store, _params, _body, _query):
    """The numbers on the dashboard page."""
    users = store.all("users")
    return {"usersActive": sum(user["status"] == "active" for user in users), "usersTotal": len(users), "sections": SECTIONS}


@router.route("GET", "/admin/users", ADMINS, returns=UserList)
def list_users(_principal, store, _params, _body, _query):
    """Everyone who can sign in to the console."""
    return {"users": sorted(store.all("users"), key=lambda user: user["name"].lower())}


@router.route("POST", "/admin/users", ADMINS, body=Invitation, returns=User)
def invite(principal, store, _params, body, _query):
    """Make an account for a viewer and email them how to sign in."""
    name, email = " ".join(body["name"].split()), body["email"].strip().lower()
    if any((user.get("email") or "").lower() == email for user in store.all("users")):
        raise HttpError(409, "Somebody with that email address already has an account.")
    directory = accounts.get_directory()
    user = {"userId": directory.make(email), "name": name, "email": email, "role": VIEWER, "status": "active",
            "createdAt": now_iso()}
    if store.get("users", user["userId"]):  # the same mailbox, listed here under an older address
        raise HttpError(409, "Somebody with that email address already has an account.")
    store.put("users", user)
    record(store, principal, "user.invite", user["userId"], {"name": name, "role": VIEWER})
    return _send_invitation(store, directory, user)


@router.route("POST", "/admin/users/{userId}/invitation", ADMINS, returns=User)
def invite_again(principal, store, params, _body, _query):
    """Send the invitation again, with a new temporary password. The old one stops working."""
    user = _find(store, params["userId"])
    if user["status"] != "active":
        raise HttpError(400, "This account is disabled. Enable it first.")
    if user.get("joinedAt"):
        raise HttpError(400, "They have already signed in. If they lost their password, they can choose Forgot your password.")
    user = _send_invitation(store, accounts.get_directory(), user)
    if user["invitedAt"]:
        record(store, principal, "user.invite-again", user["userId"])
    return user


def _find(store, user_id):
    user = store.get("users", user_id)
    if not user:
        raise HttpError(404, "No such user.")
    return user


def _send_invitation(store, directory, user):
    """`invitedAt` stays empty when the email could not be sent, and the page then offers to send it again."""
    try:
        directory.invite(user["email"])
    except accounts.NotSent:
        return store.put("users", {**user, "invitedAt": None})
    return store.put("users", {**user, "invitedAt": now_iso()})


@router.route("PATCH", "/admin/users/{userId}", ADMINS, body=UserPatch, returns=User)
def update_user(principal, store, params, body, _query):
    """Enable or disable an account."""
    user = _find(store, params["userId"])
    if user["userId"] == principal.user_id:
        raise HttpError(400, "You cannot change your own account.")  # so there is always one admin left
    if body:
        before = {name: user.get(name) for name in body}
        store.put("users", {**user, **body})
        record(store, principal, "user.update", user["userId"], {"before": before, "after": body})
    return {**user, **body}


@router.route("GET", "/admin/audit", ADMINS, returns=AuditList)
def list_audit(_principal, store, _params, _body, _query):
    """The newest changes made in the console."""
    return {"entries": sorted(store.all("audit"), key=lambda entry: entry["auditId"], reverse=True)[:AUDIT_SHOWN]}


@router.route("GET", "/admin/ingest-runs", ADMINS, returns=IngestRunList)
def list_ingest_runs(_principal, store, _params, _body, _query):
    """The newest data collection runs, and what went wrong in any that failed."""
    return {"runs": sorted(store.all("runs"), key=lambda run: run["startedAt"], reverse=True)[:RUNS_SHOWN]}


def handler(event, context=None):
    return router.dispatch(event)
