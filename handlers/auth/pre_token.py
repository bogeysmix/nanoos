"""Cognito pre-token-generation trigger.

Runs on every sign-in and token refresh. Looks the user up in the Users table and stamps
`role` into the ID token. Raising an error here refuses the sign-in.
"""
from handlers.common.auth import ROLES
from handlers.common.store import get_store


def handler(event, context=None, store=None):
    store = store or get_store()
    user = store.get("users", event["request"]["userAttributes"]["sub"])
    if not user or user.get("status") != "active" or user.get("role") not in ROLES:
        raise Exception("This account is not active. Ask whoever invited you for help.")
    event["response"]["claimsOverrideDetails"] = {
        "claimsToAddOrOverride": {"role": user["role"], "name": user.get("name", "")}
    }
    return event
