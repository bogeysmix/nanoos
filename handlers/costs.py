"""What this site costs on AWS: each day, this month so far, and where the month is heading.

THE RULES. Each is held by handlers/tests/test_costs.py.
1. ONLY ADMINS SEE IT.
2. ONLY THIS SITE'S COSTS. The AWS account runs other things too, and AWS cannot limit a permission to one label. So every
   question to AWS goes through LABELLED, below, and nothing about the rest of the account is asked for, kept or shown.
3. AWS IS ASKED AT MOST EVERY SIX HOURS, because it charges a cent a question and has new figures about three times a day.
4. THE NEWEST DAYS ARE NOT TRUSTED YET. AWS goes on adding to a day for about a day after it ends, so a day counts
   towards the daily average only once it is SETTLED_AFTER days old.

What belongs to the site is known by the label Service=nanoos, which serverless.yml puts on everything it makes. The models
have no such thing to label, so AWS notes the label of who called them instead (iamPrincipal/Service). Both labels have
to be turned on once in the account's billing settings, and AWS then takes up to a day: README, "What it costs".
"""
import calendar
import math
from datetime import date, datetime, timedelta, timezone

from handlers.admin_router import router
from handlers.common.audit import record
from handlers.common.auth import ADMINS
from handlers.common.http import HttpError
from handlers.common.models import BudgetPatch, CostReport
from handlers.common.store import has_tables, now_iso

LABELLED = {"Or": [{"Tags": {"Key": key, "Values": ["nanoos"], "MatchOptions": ["EQUALS"]}}
                   for key in ("Service", "iamPrincipal/Service")]}
KEEP = timedelta(hours=6)
SETTLED_AFTER = 2  # days
AVERAGE_OVER = 7   # settled days
TOO_SMALL = 0.000001

# AWS's own names say little to somebody who does not work with them.
PLAIN = {
    "Amazon Simple Storage Service": "File storage (S3)",
    "Amazon DynamoDB": "Database (DynamoDB)",
    "AWS Lambda": "Running the code (Lambda)",
    "Amazon CloudFront": "Delivering the sites (CloudFront)",
    "AWS WAF": "Firewall (WAF)",
    "AmazonCloudWatch": "Logs and alarms (CloudWatch)",
    "Amazon API Gateway": "Admin API (API Gateway)",
    "Amazon Cognito": "Sign-in (Cognito)",
    "Amazon Route 53": "Domain name lookups (Route 53)",
}


class CostExplorer:
    def __init__(self, client=None):
        if client is None:
            import boto3  # in the Lambda runtime
            from botocore.config import Config

            client = boto3.client("ce", region_name="us-east-1",
                                  config=Config(connect_timeout=5, read_timeout=15, retries={"total_max_attempts": 1}))
        self._client = client

    def days(self, first, after_last):
        """[{day, services: {name: dollars}}], a row for each day, with `after_last` not included."""
        asked = {"TimePeriod": {"Start": first.isoformat(), "End": after_last.isoformat()}, "Granularity": "DAILY",
                 "Metrics": ["UnblendedCost"], "GroupBy": [{"Type": "DIMENSION", "Key": "SERVICE"}], "Filter": LABELLED}
        days = {}
        while True:
            page = self._client.get_cost_and_usage(**asked)
            for result in page["ResultsByTime"]:
                services = days.setdefault(result["TimePeriod"]["Start"], {})
                for group in result.get("Groups", []):
                    amount = float(group["Metrics"]["UnblendedCost"]["Amount"])
                    if abs(amount) >= TOO_SMALL:
                        services[group["Keys"][0]] = round(amount, 6)
            if not page.get("NextPageToken"):
                return [{"day": day, "services": services} for day, services in sorted(days.items())]
            asked["NextPageToken"] = page["NextPageToken"]


class PretendCosts:
    """For your own computer and the tests: made-up numbers. The page says so. A deployed stage never uses it."""

    def days(self, first, after_last):
        usual = {"Claude Sonnet 5 (Amazon Bedrock Edition)": 1.1, "AWS Lambda": 0.42, "AWS WAF": 0.23, "AmazonCloudWatch": 0.19,
                 "Amazon DynamoDB": 0.12, "Amazon Simple Storage Service": 0.08, "Amazon CloudFront": 0.02, "Amazon API Gateway": 0.004}
        made = []
        for n in range((after_last - first).days):
            day = first + timedelta(days=n)
            share = {1: 0.0, 2: 0.6}.get((after_last - day).days, 1.0)  # today is empty and yesterday half counted
            services = {name: round(each * share * (1 + 0.45 * math.sin(day.toordinal() * (1 + at / 3))), 6)
                        for at, (name, each) in enumerate(usual.items())}
            made.append({"day": day.isoformat(), "services": {name: v for name, v in services.items() if v}})
        return made


_source = None


def get_source():
    global _source
    if _source is None:
        _source = CostExplorer() if has_tables() else PretendCosts()
    return _source


def _now():
    return datetime.now(timezone.utc)


def _figures(store, now):
    """What AWS last said, asked again when that is over six hours ago. Old figures are better than none."""
    kept = store.get("costs", "aws")
    if kept and now - datetime.fromisoformat(kept["fetchedAt"]) < KEEP:
        return kept
    today = now.date()
    first = (today.replace(day=1) - timedelta(days=1)).replace(day=1)  # last month and this one
    try:
        days = get_source().days(first, today + timedelta(days=1))
    except Exception as problem:
        code = (getattr(problem, "response", None) or {}).get("Error", {}).get("Code") or type(problem).__name__
        print(f"costs: AWS did not give the costs ({code})")
        if kept:
            return kept
        raise HttpError(502, "AWS did not answer with the costs. Try again in a few minutes.") from None
    return store.put("costs", {"costId": "aws", "fetchedAt": now.isoformat(timespec="seconds"), "days": days})


def work_out(days, today):
    """From dollars a day to the sums on the page. `days` is as CostExplorer.days gives it."""
    totals = {date.fromisoformat(row["day"]): sum(row["services"].values()) for row in days}
    started = min((day for day, total in totals.items() if total), default=None)
    if started is None:
        return {"days": [], "monthSoFar": 0, "dailyAverage": None, "monthProjected": None, "fullMonth": None, "services": []}
    settled_until = today - timedelta(days=SETTLED_AFTER)
    # The first day is left out of the average: it is only part of one.
    settled = [total for day, total in sorted(totals.items()) if started < day <= settled_until][-AVERAGE_OVER:]
    average = sum(settled) / len(settled) if settled else None

    month = [today.replace(day=n + 1) for n in range(calendar.monthrange(today.year, today.month)[1])]
    projected = None
    if average is not None:
        projected = sum(totals.get(day, 0) if day <= settled_until else max(totals.get(day, 0), average) for day in month)
    services = {}
    for row in days:
        if date.fromisoformat(row["day"]) >= month[0]:
            for name, amount in row["services"].items():
                services[name] = services.get(name, 0) + amount
    return {
        "days": [{"day": day.isoformat(), "amount": round(total, 4), "settled": day <= settled_until}
                 for day, total in sorted(totals.items()) if started <= day <= today],
        "monthSoFar": round(sum(totals.get(day, 0) for day in month), 4),
        "dailyAverage": None if average is None else round(average, 4),
        "monthProjected": None if projected is None else round(projected, 4),
        "fullMonth": None if average is None else round(average * 30, 4),
        "services": [{"name": _plain_name(name), "amount": round(amount, 4)}
                     for name, amount in sorted(services.items(), key=lambda each: -each[1])],
    }


def _plain_name(name):
    if "Bedrock" in name:
        return f"AI: {name.replace(' (Amazon Bedrock Edition)', '')}"
    return PLAIN.get(name, name)


def _report(store):
    now = _now()
    figures = _figures(store, now)
    budget = store.get("costs", "budget") or {}
    return {**work_out(figures["days"], now.date()), "today": now.date().isoformat(), "fetchedAt": figures["fetchedAt"],
            "budget": budget.get("monthly"), "pretend": isinstance(get_source(), PretendCosts)}


@router.route("GET", "/admin/costs", ADMINS, returns=CostReport)
def read_costs(_principal, store, _params, _body, _query):
    """What the site costs on AWS a day, this month so far, and by the end of the month."""
    return _report(store)


@router.route("PATCH", "/admin/costs", ADMINS, body=BudgetPatch, returns=CostReport)
def set_budget(principal, store, _params, body, _query):
    """Set the monthly budget the costs are compared with, or take it away. It never stops anything."""
    if "budget" not in body:
        raise HttpError(400, "budget: say how much a month, or null for none.")
    store.put("costs", {"costId": "budget", "monthly": body["budget"], "setAt": now_iso()})
    record(store, principal, "costs.budget", "budget", {"monthly": body["budget"]})
    return _report(store)
