"""The router every /admin/* route is added to. handlers/admin_api.py is the Lambda that serves it."""
from handlers.common.http import HttpError, Router


def still_active(principal, store):
    """A token outlives the moment its owner is disabled, or given another role, by up to an hour. This closes that gap."""
    user = store.get("users", principal.user_id)
    if not user or user["status"] != "active":
        raise HttpError(401, "This account is not active. Ask whoever invited you for help.")
    if user["role"] != principal.role:
        raise HttpError(401, "What this account can do has changed. Sign in again.")


router = Router(guard=still_active)
