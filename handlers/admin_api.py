"""/admin/*: what the admin console reads and changes. Every route needs a signed-in, active admin."""
from handlers.common.audit import record
from handlers.common.auth import ADMINS
from handlers.common.http import HttpError, Router
from handlers.common.models import AuditList, IngestRunList, Me, Summary, User, UserList, UserPatch
from handlers.sections import SECTIONS

AUDIT_SHOWN = 200
RUNS_SHOWN = 100


def still_active(principal, store):
    """A token outlives the moment its owner is disabled by up to an hour. This closes that gap."""
    user = store.get("users", principal.user_id)
    if not user or user["status"] != "active":
        raise HttpError(401, "This account is not active. Ask another admin for help.")


router = Router(guard=still_active)


@router.route("GET", "/admin/me", ADMINS, returns=Me)
def me(principal, store, _params, _body, _query):
    """The signed-in admin."""
    return {"user": store.get("users", principal.user_id)}


@router.route("GET", "/admin/summary", ADMINS, returns=Summary)
def summary(_principal, store, _params, _body, _query):
    """The numbers on the dashboard page."""
    users = store.all("users")
    return {"usersActive": sum(user["status"] == "active" for user in users), "usersTotal": len(users), "sections": SECTIONS}


@router.route("GET", "/admin/users", ADMINS, returns=UserList)
def list_users(_principal, store, _params, _body, _query):
    """Everyone who can sign in to the console."""
    return {"users": sorted(store.all("users"), key=lambda user: user["name"].lower())}


@router.route("PATCH", "/admin/users/{userId}", ADMINS, body=UserPatch, returns=User)
def update_user(principal, store, params, body, _query):
    """Enable or disable an account."""
    user = store.get("users", params["userId"])
    if not user:
        raise HttpError(404, "No such user.")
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
