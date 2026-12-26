"""What the people who run the site would like changed. Each request is an issue on GitHub, which is where it is worked on.

THE RULES. Each is held by handlers/tests/test_feature_requests.py.
1. ONLY ADMINS SEE THE PAGE OR SEND ONE.
2. AN ISSUE NEVER SAYS WHO ASKED. The repository may be public. The audit log, which is not, has who sent which number.
3. NOBODY IS NOTIFIED BY WHAT SOMEBODY TYPED: an @ in a request does not reach the GitHub account of that name.
4. THE PAGE LISTS ONLY ISSUES WITH OUR LABEL. Anybody can open an issue on a public repository, but only somebody with
   write access can label one. So the label is also how to tell, on GitHub, that a request came from here.
5. THE TOKEN STAYS ON THE SERVER. scripts/store-github-token.sh puts it in AWS, and it is read from there each time, so
   a new one works at once. GitHub's refusals are logged by number only.
"""
import json
import os
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

from handlers.admin_router import router
from handlers.common.audit import record
from handlers.common.auth import ADMINS
from handlers.common.http import HttpError
from handlers.common.models import FeatureRequest, FeatureRequestList, NewFeatureRequest
from handlers.common.store import has_tables, now_iso

LABEL = "feature request"
AN_HOUR = 10  # from everybody together
LISTED = 100  # the newest, and the most GitHub gives at once
QUIET_AT = "@\u200b"  # an invisible space after the @, so GitHub does not read a name


class GitHubProblem(Exception):
    def __init__(self, status):
        super().__init__(f"GitHub answered {status}")
        self.status = status  # None when it could not be reached


class GitHub:
    def __init__(self, repo, token, opener=urllib.request.urlopen):
        self._at, self._token, self._open = f"https://api.github.com/repos/{repo}", token, opener

    def _ask(self, path, body=None):
        request = urllib.request.Request(self._at + path, data=json.dumps(body).encode() if body else None, headers={
            "Authorization": f"Bearer {self._token}", "Accept": "application/vnd.github+json",
            "Content-Type": "application/json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "coastal-dashboard-console"})
        try:
            with self._open(request, timeout=8) as answer:
                return json.loads(answer.read())
        except urllib.error.HTTPError as err:
            problem = GitHubProblem(err.code)
        except (OSError, ValueError):
            problem = GitHubProblem(None)
        print(f"feature_requests: {problem}")
        raise problem

    def is_public(self):
        return not self._ask("")["private"]

    def issues(self):
        query = urllib.parse.urlencode({"labels": LABEL, "state": "all", "sort": "created", "direction": "desc", "per_page": LISTED})
        return [issue for issue in self._ask(f"/issues?{query}") if "pull_request" not in issue]  # GitHub lists both

    def open_issue(self, title, body):
        return self._ask("/issues", {"title": title, "body": body, "labels": [LABEL]})


class PretendGitHub:
    """For your own computer and the tests: nothing leaves it. A deployed stage never uses this."""

    def __init__(self):
        self._issues = []

    def is_public(self):
        return True

    def issues(self):
        return self._issues[::-1]

    def open_issue(self, title, body):
        number = len(self._issues) + 1
        self._issues.append({"number": number, "title": title, "body": body, "state": "open", "state_reason": None,
                             "created_at": now_iso(), "html_url": f"https://github.com/example/example/issues/{number}"})
        return self._issues[-1]


def _token():
    """The token, or None when none has been stored yet."""
    import boto3  # in the Lambda runtime

    ssm = boto3.client("ssm")
    try:
        return ssm.get_parameter(Name=os.environ["GITHUB_TOKEN_NAME"], WithDecryption=True)["Parameter"]["Value"]
    except ssm.exceptions.ParameterNotFound:
        return None


_pretend = PretendGitHub()


def get_github():
    """GitHub, or None when this stage has no token for it."""
    if not has_tables():
        return _pretend
    token = _token()
    return GitHub(os.environ["REQUESTS_REPO"], token) if token else None


def _status(issue):
    if issue["state"] == "open":
        return "open"
    return "done" if issue.get("state_reason") in (None, "completed") else "declined"


def _shown(issue):
    return {"number": issue["number"], "title": issue["title"].replace(QUIET_AT, "@"),
            "details": (issue.get("body") or "").replace(QUIET_AT, "@"),
            "url": issue["html_url"], "status": _status(issue), "askedAt": issue["created_at"]}


@router.route("GET", "/admin/requests", ADMINS, returns=FeatureRequestList)
def list_requests(_principal, _store, _params, _body, _query):
    """The requests sent from the console, newest first, and how each one stands."""
    github = get_github()
    if not github:
        return {"connected": False, "public": True, "requests": []}
    try:
        return {"connected": True, "public": github.is_public(), "requests": [_shown(issue) for issue in github.issues()]}
    except GitHubProblem as problem:
        if problem.status in (401, 403, 404):  # the token has run out, or may not read this repository
            return {"connected": False, "public": True, "requests": []}
        raise HttpError(502, "GitHub could not be reached. Try again in a minute.") from None


@router.route("POST", "/admin/requests", ADMINS, body=NewFeatureRequest, returns=FeatureRequest)
def send_request(principal, store, _params, body, _query):
    """Ask for a feature. It becomes an issue on GitHub."""
    title = " ".join(body["title"].split()).replace("@", QUIET_AT)
    details = body.get("details", "").strip().replace("@", QUIET_AT)
    github = get_github()
    if not github:
        raise HttpError(503, "Requests are not connected to GitHub yet, so nothing was sent.")
    try:
        hour_ago = datetime.now(timezone.utc) - timedelta(hours=1)
        if sum(datetime.fromisoformat(issue["created_at"]) > hour_ago for issue in github.issues()) >= AN_HOUR:
            raise HttpError(429, f"{AN_HOUR} requests were sent in the last hour, which is the most we take. Try again later.")
    except GitHubProblem:
        raise HttpError(502, "GitHub could not be reached, so nothing was sent. Try again in a minute.") from None
    try:
        issue = github.open_issue(title, details)
    except GitHubProblem as problem:
        if problem.status in (401, 403, 404):
            raise HttpError(502, "GitHub did not accept the request, because this site's key may not add issues. Nothing was sent.") from None
        raise HttpError(502, "GitHub did not confirm the request. Look at the list before you send it again.") from None
    record(store, principal, "request.send", f"#{issue['number']}")
    return _shown(issue)
