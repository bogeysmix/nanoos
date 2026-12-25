"""The router every /admin/* route is added to. handlers/admin_api.py is the Lambda that serves it."""
from handlers.common.http import HttpError, Router


def still_active(principal, store):
    """A token outlives the moment its owner is disabled by up to an hour. This closes that gap."""
    user = store.get("users", principal.user_id)
    if not user or user["status"] != "active":
        raise HttpError(401, "This account is not active. Ask another admin for help.")


router = Router(guard=still_active)
