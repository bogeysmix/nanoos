import json
import os

import pytest

for name in ("STAGE", "USERS_TABLE", "AUDIT_TABLE", "INTERVIEWS_TABLE", "INTERVIEW_MODEL",
             "READINGS_TABLE", "RUNS_TABLE", "DATA_BUCKET", "WORKSPACES_TABLE", "TURNS_TABLE", "USAGE_TABLE", "ANALYST_MODELS",
             "ANALYST_FUNCTION", "USER_POOL_ID", "LINKS_TABLE", "WEBCOOS_TOKEN_NAME", "TODOS_TABLE", "WAVES_TABLE", "SLOTS_TABLE",
             "REQUESTS_REPO", "GITHUB_TOKEN_NAME", "PUBLICATIONS_TABLE", "COSTS_TABLE"):
    os.environ.pop(name, None)

from handlers import admin_api, public_api  # noqa: E402
from handlers.auth import pre_token  # noqa: E402
from handlers.common.store import FixtureStore  # noqa: E402


@pytest.fixture
def store():
    return FixtureStore()


@pytest.fixture
def claims_of(store):
    """The token claims a user would really get, through the pre-token trigger."""

    def _claims(user_id):
        token = pre_token.handler({"request": {"userAttributes": {"sub": user_id}}, "response": {}}, store=store)
        return dict(token["response"]["claimsOverrideDetails"]["claimsToAddOrOverride"], sub=user_id)

    return _claims


@pytest.fixture
def call(store, claims_of):
    """call(user_id or None, 'GET', '/admin/users', body=None, claims=None) -> (status, json)."""

    def _call(user_id, method, path, body=None, claims=None):
        event = {"rawPath": path, "body": json.dumps(body) if body is not None else None,
                 "requestContext": {"http": {"method": method}}}
        if user_id or claims:
            event["requestContext"]["authorizer"] = {"jwt": {"claims": claims or claims_of(user_id)}}
        module = admin_api if path.startswith("/admin/") else public_api
        result = module.router.dispatch(event, store=store)
        return result["statusCode"], json.loads(result["body"])

    return _call
