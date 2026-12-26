"""The rules at the top of handlers/interviews.py, and what the model is asked."""
import re
from pathlib import Path

import pytest

from handlers import interviews, model_api
from handlers.common import models
from handlers.common.store import Conflict
from handlers.interview_brief import INTERVIEWER, MOST_QUESTIONS, OPENING, SUMMARY, TOPICS
from handlers.sections import SECTIONS
from handlers.model_api import Bedrock, ModelError

ME, OTHER = "u-admin", "u-admin-2"
KEYS = [key for key, _ in TOPICS]


class Script:
    """A model that says what a test tells it to. An exception on the list is raised."""

    def __init__(self, *says):
        self.says, self.asked = list(says), []

    def write(self, system, turns, on_usage=None):
        self.asked.append((system, turns))
        if on_usage:
            on_usage("a-model", {"inputTokens": 7, "outputTokens": 3})
        said = self.says.pop(0)
        if isinstance(said, Exception):
            raise said
        return said


@pytest.fixture
def model(monkeypatch):
    def _use(*says):
        script = Script(*says)
        monkeypatch.setattr(interviews, "get_model", lambda: script)
        return script

    return _use


@pytest.fixture
def start(call):
    return lambda user=ME: call(user, "POST", "/admin/interviews")[1]


@pytest.fixture
def say(call):
    def _say(interview, text, user=ME, **changes):
        body = {"text": text, "revision": interview["revision"], **changes}
        return call(user, "POST", f"/admin/interviews/{interview['interviewId']}/answers", body)

    return _say


# ---------- What it is for ----------
def test_it_opens_by_asking_what_success_looks_like_without_a_model(start, model):
    asked = model()
    interview = start()
    assert [m["text"] for m in interview["messages"]] == [OPENING]
    assert "success" in OPENING and "AI" in OPENING
    assert interview["topics"][0] == {"key": "success", "label": "What success looks like", "covered": False}
    assert asked.asked == []


def test_the_goal_reaches_the_model_with_the_conversation(start, say, model):
    asked = model("TOPIC: success\n\nWho would notice first?")
    status, interview = say(start(), "Harbor masters move boats sooner.")
    assert status == 200
    assert interview["messages"][-1]["text"] == "Who would notice first?"
    system, turns = asked.asked[0]
    assert system.startswith(INTERVIEWER) and "Learn what success looks like" in system
    assert "You are on success. You have asked 1 on it" in system
    assert [role for role, _ in turns] == ["user", "assistant", "user"]
    assert turns[-1][1] == "Harbor masters move boats sooner."


def test_it_knows_which_parts_of_the_site_are_up():
    for section in SECTIONS:
        now = "on the site now" if section["status"] == "live" else "not on the site yet"
        assert f"- {section['title']} ({now}): " in INTERVIEWER and f"- {section['title']} ({now}): " in SUMMARY


def test_a_covered_topic_stays_covered(start, say, model):
    model("TOPIC: audience\n\nWho comes first?", "TOPIC: success\n\nWhat do they use now?", "No first line this time?")
    interview = start()
    for answer in ("One", "Two", "Three"):
        interview = say(interview, answer)[1]
        assert [t["key"] for t in interview["topics"] if t["covered"]] == ["success"]
    assert interview["messages"][-1]["text"] == "No first line this time?"


# ---------- 1. An answer is never lost ----------
@pytest.mark.parametrize("problem", [ModelError("ThrottlingException"), "TOPIC: success\n\n"])
def test_an_answer_is_kept_when_the_model_fails_and_the_reply_can_be_asked_for_again(call, start, say, model, problem):
    model(problem, "TOPIC: success\n\nAnd then?")
    status, interview = say(start(), "Fishers check it before going out.")
    assert (status, interview["waiting"]) == (200, True)
    assert interview["messages"][-1]["text"] == "Fishers check it before going out."
    status, interview = call(ME, "POST", f"/admin/interviews/{interview['interviewId']}/reply")
    assert (status, interview["waiting"], interview["messages"][-1]["text"]) == (200, False, "And then?")
    assert sum(m["by"] == "person" for m in interview["messages"]) == 1


def test_the_same_answer_sent_twice_is_taken_once(start, say, model):
    model("TOPIC: success\n\nNext?")
    opened = start()
    assert say(opened, "Once.")[0] == 200
    assert say(opened, "Once.")[0] == 409


def test_a_store_refuses_to_write_over_a_newer_row(store, start):
    row = store.get("interviews", start()["interviewId"])
    store.replace("interviews", {**row, "revision": 2}, seen=1)
    with pytest.raises(Conflict):
        store.replace("interviews", {**row, "revision": 2}, seen=1)


def test_coming_back_gives_the_same_interview(start, say, model):
    model("TOPIC: success\n\nNext?")
    interview = say(start(), "An answer.")[1]
    assert start()["messages"] == interview["messages"]


# ---------- 2. Only its person answers ----------
def test_another_admin_reads_an_interview_and_cannot_change_it(call, start, say, model):
    model()
    interview = start()
    path = f"/admin/interviews/{interview['interviewId']}"
    assert call(OTHER, "GET", path)[1]["messages"] == interview["messages"]
    assert call(OTHER, "GET", "/admin/interviews")[1]["interviews"][0]["personName"] == "Avery Admin"
    assert say(interview, "Not mine.", user=OTHER)[0] == 403
    assert call(OTHER, "POST", f"{path}/finish")[0] == call(OTHER, "POST", f"{path}/reply")[0] == 403


# ---------- 3. The model is not told who anybody is ----------
def test_no_name_or_address_is_sent_to_the_model(call, store, start, say, model):
    asked = model("TOPIC: success\n\nNext?", "## What success looks like\nBoats move.")
    interview = say(start(), "Boats move sooner.")[1]
    call(ME, "POST", f"/admin/interviews/{interview['interviewId']}/finish")
    user = store.get("users", ME)
    for private in (user["name"], user["name"].split()[0], user["email"], user["userId"]):
        assert private not in str(asked.asked)


# ---------- 5. It always moves on ----------
def _covered(interview):
    return [t["key"] for t in interview["topics"] if t["covered"]]


def test_the_topic_a_question_is_about_is_not_covered_yet(start, say, model):
    model("TOPIC: changes\n\nWhat would you change?")
    assert _covered(say(start(), "Harbor masters, and they come first.")[1]) == ["success", "audience"]


def test_a_goodbye_without_a_first_line_ends_the_interview(start, say, model):
    model("Please look at the site first.",
          "I have what I need. Is there anything you want to add, or should we finish here?")
    interview = say(start(), "One")[1]
    assert _covered(interview) == []
    assert _covered(say(interview, "Two")[1]) == KEYS


def test_a_model_that_never_leaves_a_topic_is_moved_through_all_of_them(start, say, model):
    questions = sum(MOST_QUESTIONS.values())
    asked = model(*["TOPIC: success\n\nAnd what else?"] * questions)
    interview = start()
    for number in range(1, questions + 1):
        interview = say(interview, f"A real answer, number {number}.")[1]
        ended = [key for at, key in enumerate(KEYS) if number >= sum(MOST_QUESTIONS[k] for k in KEYS[:at + 1])]
        assert _covered(interview) == ended
    assert "Every topic is covered." in asked.asked[-1][0]


def test_passing_twice_in_a_row_ends_a_topic(start, say, model):
    asked = model(*["TOPIC: success\n\nAnd what else?"] * 4)
    interview = start()
    for answer, covered in (("Not sure.", []), ("I don’t know", ["success"]), ("skip", ["success"]),
                            ("Skip", ["success", "audience"])):
        interview = say(interview, answer)[1]
        assert _covered(interview) == covered
    assert "You are finished with success" in asked.asked[1][0]


def test_a_short_answer_with_something_in_it_is_not_a_pass(start, say, model):
    model(*["TOPIC: success\n\nAnd what else?"] * 3)
    interview = start()
    for answer in ("Not sure, ask the glider team.", "Fishers.", "Not sure."):
        interview = say(interview, answer)[1]
        assert _covered(interview) == []


# ---------- Finishing ----------
def test_finishing_writes_a_summary_and_answering_again_reopens_it(call, start, say, model):
    asked = model("TOPIC: done\n\nI have what I need.", "## What success looks like\nBoats move.",
                  "TOPIC: success\n\nWhat should it say?")
    interview = say(start(), "Boats move sooner.")[1]
    assert all(topic["covered"] for topic in interview["topics"])
    status, done = call(ME, "POST", f"/admin/interviews/{interview['interviewId']}/finish")
    assert (status, done["status"], done["summary"]) == (200, "finished", "## What success looks like\nBoats move.")
    assert asked.asked[1][0] == SUMMARY and "PERSON: Boats move sooner." in asked.asked[1][1][0][1]
    again = say(done, "That misses the fishers.")[1]
    assert (again["status"], again["summary"]) == ("open", None)
    assert [m["text"] for m in again["messages"][-3:]] == [done["summary"], "That misses the fishers.", "What should it say?"]
    assert all(topic["covered"] for topic in again["topics"])


def test_a_summary_that_cannot_be_written_leaves_the_interview_open(call, start, say, model):
    model("TOPIC: success\n\nNext?", ModelError("ReadTimeoutError"))
    interview = say(start(), "An answer.")[1]
    path = f"/admin/interviews/{interview['interviewId']}"
    assert call(ME, "POST", f"{path}/finish")[0] == 503
    assert call(ME, "GET", path)[1]["status"] == "open"


def test_there_is_nothing_to_finish_before_the_first_answer(call, start, model):
    model()
    assert call(ME, "POST", f"/admin/interviews/{start()['interviewId']}/finish")[0] == 400


# ---------- Limits ----------
@pytest.mark.parametrize("text", ["", "  \n ", "x" * (models.ANSWER_LETTERS + 1)])
def test_an_answer_needs_words_and_has_a_longest_length(start, say, model, text):
    model()
    assert say(start(), text)[0] == 400


def test_an_interview_has_a_most_answers(monkeypatch, start, say, model):
    monkeypatch.setattr(interviews, "ANSWERS_AT_MOST", 1)
    model("TOPIC: success\n\nNext?")
    assert say(say(start(), "One")[1], "Two")[0] == 400


# ---------- Asking Amazon Bedrock ----------
class Runtime:
    def __init__(self, stop="end_turn", problem=None):
        self.stop, self.problem = stop, problem

    def converse(self, **request):
        self.request = request
        if self.problem:
            raise self.problem
        return {"stopReason": self.stop, "usage": {}, "output": {"message": {"content": [
            {"reasoningContent": {"reasoningText": {"text": "hm"}}}, {"text": "Who comes first?"}]}}}


def test_bedrock_is_asked_for_one_model_and_its_thinking_is_left_out():
    runtime = Runtime()
    assert Bedrock("a-model", runtime).write("Be brief.", [("user", "Hello")]) == "Who comes first?"
    assert runtime.request["modelId"] == "a-model"
    assert runtime.request["messages"] == [{"role": "user", "content": [{"text": "Hello"}]}]


def test_the_tokens_of_a_cut_short_answer_are_counted_too():
    runtime, heard = Runtime(stop="max_tokens"), []
    with pytest.raises(ModelError):
        Bedrock("a-model", runtime).write("s", [("user", "Hello")], lambda *used: heard.append(used))
    assert heard == [("a-model", {})]


def test_every_call_is_counted_under_the_person_without_their_words(start, say, model, store):
    model("TOPIC: success\n\nWhy?")
    interview = start()
    say(interview, "my secret words")
    [row] = store.query("usage", ME)
    assert (row["source"], row["sourceId"], row["model"]) == ("interview", interview["interviewId"], "a-model")
    assert (row["inputTokens"], row["outputTokens"]) == (7, 3) and "secret" not in str(row)


@pytest.mark.parametrize("runtime", [Runtime(stop="max_tokens"), Runtime(stop="refusal"), Runtime(problem=TimeoutError())])
def test_a_cut_short_refused_or_late_answer_is_one_kind_of_error_and_its_log_repeats_nothing(runtime, capsys):
    with pytest.raises(ModelError):
        Bedrock("a-model", runtime).write("s", [("user", "my secret words")])
    assert "secret" not in capsys.readouterr().out


def test_a_deployed_stage_never_uses_the_stand_in(monkeypatch):
    monkeypatch.setattr(model_api, "_model", None)
    monkeypatch.setenv("USERS_TABLE", "Users-nanoos-pr-1")
    with pytest.raises(ModelError):
        model_api.get_model()


def test_the_lambda_outlives_the_longest_wait_for_the_model():
    text = (Path(__file__).resolve().parents[2] / "serverless.yml").read_text()
    timeout = int(re.search(r"admin_api\.handler\n\s+timeout: (\d+)", text)[1])
    assert model_api.LONGEST_S < timeout < 30
