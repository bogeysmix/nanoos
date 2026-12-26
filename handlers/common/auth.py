"""Who is calling. API Gateway has already verified the token; we only read its claims.

`role` is stamped into the token by handlers/auth/pre_token.py from the Users table,
so a user cannot change it from the browser. The public site has no accounts: its routes
(handlers/public_api.py) never look at who is calling.
"""
from dataclasses import dataclass

ADMIN = "admin"    # makes workspaces, asks the models, invites people, and reads everything in the console
VIEWER = "viewer"  # opens the dashboards of the workspaces shared with them, and nothing else
ROLES = (ADMIN, VIEWER)
ADMINS = (ADMIN,)
ANYONE_SIGNED_IN = ROLES  # a route that names this decides for itself what a viewer gets


@dataclass(frozen=True)
class Principal:
    user_id: str
    role: str
    name: str = ""


def principal_from_event(event):
    from handlers.common.http import HttpError

    try:
        claims = event["requestContext"]["authorizer"]["jwt"]["claims"]
    except (KeyError, TypeError):
        raise HttpError(401, "Not signed in.")
    role = claims.get("role")
    user_id = claims.get("sub")
    if not user_id or role not in ROLES:
        raise HttpError(403, "This account has not been set up yet.")
    return Principal(user_id=user_id, role=role, name=claims.get("name") or claims.get("email") or "")
