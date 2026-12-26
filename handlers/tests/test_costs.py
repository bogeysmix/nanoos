"""The rules at the top of handlers/costs.py, and the sums."""
from datetime import date, datetime, timedelta, timezone

import pytest

from handlers import costs

ME, VAL, AT = "u-admin", "u-viewer", "/admin/costs"
NOW = datetime(2027, 1, 10, 15, tzinfo=timezone.utc)


class Source:
    def __init__(self):
        self.asked, self.broken = [], False

    def days(self, first, after_last):
        self.asked.append((first, after_last))
        if self.broken:
            raise RuntimeError("secret detail")
        return [{"day": "2027-01-05", "services": {"AWS Lambda": 2.0}}, {"day": "2027-01-06", "services": {"AWS Lambda": 1.0}}]


@pytest.fixture
def source(monkeypatch):
    source = Source()
    monkeypatch.setattr(costs, "_source", source)
    monkeypatch.setattr(costs, "_now", lambda: NOW)
    return source


def spent(first, *amounts):
    first = date.fromisoformat(first)
    return [{"day": (first + timedelta(days=n)).isoformat(), "services": {"AWS Lambda": amount} if amount else {}}
            for n, amount in enumerate(amounts)]


def test_only_admins_see_or_change_it(call, source):
    assert call(VAL, "GET", AT)[0] == call(VAL, "PATCH", AT, {"budget": 5})[0] == 403
    assert source.asked == []


def test_every_question_to_aws_is_only_about_this_site():
    asked = []

    class Client:
        def get_cost_and_usage(self, **question):
            asked.append(question)
            group = {"Keys": ["AWS Lambda"], "Metrics": {"UnblendedCost": {"Amount": "0.5", "Unit": "USD"}}}
            more = {"NextPageToken": "more"} if len(asked) == 1 else {}
            return {"ResultsByTime": [{"TimePeriod": {"Start": f"2027-01-0{len(asked)}"}, "Groups": [group]}], **more}

    days = costs.CostExplorer(Client()).days(date(2027, 1, 1), date(2027, 1, 3))
    assert [row["day"] for row in days] == ["2027-01-01", "2027-01-02"] and asked[1]["NextPageToken"] == "more"
    for question in asked:
        labels = [each["Tags"] for each in question["Filter"]["Or"]]
        assert [(label["Key"], label["Values"]) for label in labels] == [("Service", ["nanoos"]), ("iamPrincipal/Service", ["nanoos"])]


def test_aws_is_asked_once_in_six_hours(call, source, monkeypatch):
    call(ME, "GET", AT), call(ME, "GET", AT)
    assert source.asked == [(date(2026, 12, 1), date(2027, 1, 11))]
    monkeypatch.setattr(costs, "_now", lambda: NOW + timedelta(hours=6))
    call(ME, "GET", AT)
    assert len(source.asked) == 2


def test_when_aws_does_not_answer_the_last_figures_stay(call, source, monkeypatch, capsys):
    before = call(ME, "GET", AT)[1]
    source.broken = True
    monkeypatch.setattr(costs, "_now", lambda: NOW + timedelta(hours=7))
    assert call(ME, "GET", AT) == (200, before)
    assert "secret detail" not in capsys.readouterr().out


def test_when_aws_never_answered_it_says_so(call, source):
    source.broken = True
    status, body = call(ME, "GET", AT)
    assert status == 502 and "secret" not in str(body)


def test_the_projection_is_what_was_spent_and_the_average_for_the_rest():
    # The first day is part of one, and the 9th and 10th are still being counted.
    found = costs.work_out(spent("2027-01-05", 0.1, 2, 2, 2, 0.5, 0), NOW.date())
    assert found["dailyAverage"] == 2 and found["fullMonth"] == 60
    assert found["monthSoFar"] == pytest.approx(6.6)
    assert found["monthProjected"] == pytest.approx(0.1 + 6 + 23 * 2)
    assert [day["settled"] for day in found["days"]] == [True] * 4 + [False] * 2


def test_an_unusual_newest_day_is_not_projected_away():
    assert costs.work_out(spent("2027-01-05", 1, 2, 2, 2, 9), NOW.date())["monthProjected"] == 1 + 6 + 9 + 22 * 2


def test_a_new_month_goes_by_the_days_before_it():
    found = costs.work_out(spent("2026-12-20", *[3] * 13), date(2027, 1, 1))
    assert (found["monthSoFar"], found["monthProjected"]) == (3, 93) and len(found["services"]) == 1


def test_nothing_is_projected_before_there_is_a_whole_day():
    found = costs.work_out(spent("2027-01-09", 1, 1), NOW.date())
    assert found["monthSoFar"] == 2 and found["dailyAverage"] is found["monthProjected"] is found["fullMonth"] is None


def test_no_labelled_costs_yet_is_an_empty_page_and_not_an_error():
    assert costs.work_out(spent("2027-01-01", 0, 0, 0), NOW.date())["days"] == []


def test_the_services_are_this_month_with_the_largest_first_in_plain_words():
    days = [{"day": "2026-12-31", "services": {"AWS WAF": 50}},
            {"day": "2027-01-02", "services": {"AWS Lambda": 1, "Claude Sonnet 5 (Amazon Bedrock Edition)": 4, "New Thing": 0.5}}]
    named = [each["name"] for each in costs.work_out(days, NOW.date())["services"]]
    assert named == ["AI: Claude Sonnet 5", "Running the code (Lambda)", "New Thing"]


def test_a_budget_is_set_and_taken_away_and_noted(call, source):
    assert call(ME, "PATCH", AT, {"budget": 75})[1]["budget"] == 75 == call(ME, "GET", AT)[1]["budget"]
    assert call(ME, "PATCH", AT, {"budget": None})[1]["budget"] is None
    assert [e["action"] for e in call(ME, "GET", "/admin/audit")[1]["entries"]] == ["costs.budget"] * 2
    assert call(ME, "PATCH", AT, {"budget": 0})[0] == call(ME, "PATCH", AT, {})[0] == 400


def test_a_computer_shows_made_up_numbers_and_says_so(call, monkeypatch):
    monkeypatch.setattr(costs, "_source", None)
    body = call(ME, "GET", AT)[1]
    assert body["pretend"] is True and body["monthProjected"] > 0
