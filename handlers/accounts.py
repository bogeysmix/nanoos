"""Making sign-in accounts, in Amazon Cognito. handlers/admin_api.py is its only caller.

An account is two things: a sign-in here, and a row in the Users table that says what the person may do. Without the
row nobody gets in (handlers/auth/pre_token.py). So the sign-in is made silently, then the row, and only then is the
person emailed. Whatever fails in between, inviting the same address again picks up where it stopped.
"""
import os
import uuid

from handlers.common.http import HttpError
from handlers.common.store import has_tables


class NotSent(Exception):
    """The account is there, but its invitation could not be emailed."""


class Cognito:
    def __init__(self, pool, client=None):
        self.pool = pool
        if client is None:
            import boto3  # in the Lambda runtime

            client = boto3.client("cognito-idp")
        self._client = client

    def make(self, email):
        """The new account's id. Emails nobody."""
        problems = self._client.exceptions
        try:
            user = self._client.admin_create_user(
                UserPoolId=self.pool, Username=email, MessageAction="SUPPRESS",
                UserAttributes=[{"Name": "email", "Value": email}, {"Name": "email_verified", "Value": "true"}])["User"]
            attributes = user["Attributes"]
        except problems.UsernameExistsException:  # made by an earlier try that got no further
            attributes = self._client.admin_get_user(UserPoolId=self.pool, Username=email)["UserAttributes"]
        except problems.InvalidParameterException:
            raise HttpError(400, "That email address was not accepted. Check it and try again.") from None
        return next(attribute["Value"] for attribute in attributes if attribute["Name"] == "sub")

    def invite(self, email):
        """Email how to sign in, with a new temporary password (serverless.yml, InviteMessageTemplate)."""
        try:
            self._client.admin_create_user(UserPoolId=self.pool, Username=email, MessageAction="RESEND",
                                           DesiredDeliveryMediums=["EMAIL"])
        except Exception as problem:  # the daily limit on emails, a refused address: the person who asked sees "not sent"
            code = (getattr(problem, "response", None) or {}).get("Error", {}).get("Code") or type(problem).__name__
            print(f"accounts: an invitation could not be sent ({code})")
            raise NotSent from None


class PretendDirectory:
    """For your own computer and the tests: it makes up an id and emails nobody. A deployed stage never uses it."""

    def __init__(self):
        self.invited = []

    def make(self, _email):
        return f"u-{uuid.uuid4().hex[:8]}"

    def invite(self, email):
        self.invited.append(email)


_directory = None


def get_directory():
    global _directory
    if _directory is None:
        _directory = Cognito(os.environ["USER_POOL_ID"]) if has_tables() else PretendDirectory()
    return _directory
