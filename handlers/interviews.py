"""The interview: an AI agent asks the person who leads the dashboard what success looks like, how the first public
version should change to get there, and where more data comes from (handlers/interview_brief.py has its goal, its
topics and what it is told).

THE RULES. Each is held by handlers/tests/test_interviews.py.
1. AN ANSWER IS NEVER LOST. It is stored before the model is asked anything. When the model does not answer,
   the interview is `waiting`, and asking again picks up from there.
2. ONLY THE PERSON WHO STARTED AN INTERVIEW ANSWERS IT. Every admin can read it, and the start screen says so.
3. THE MODEL IS NOT TOLD WHO ANYBODY IS. It is sent the brief and what was typed, never a name or an email.
4. THE TRANSCRIPT ONLY GROWS. Nothing said is edited or removed.
"""
from handlers.admin_router import router
from handlers.common.audit import record
from handlers.common.auth import ADMINS
from handlers.common.http import HttpError
from handlers.common.models import ANSWERS_AT_MOST, InterviewAnswer, InterviewList, InterviewView
from handlers.common.store import Conflict, new_sortable_id, now_iso
from handlers.common.usage import record_usage
from handlers.interview_brief import INTERVIEWER, OPENING, SUMMARY, TOPICS
from handlers.model_api import ModelError, get_model

HEADER = "COVERED:"
CHANGED = "This interview has moved on in another window. Reload to see where it is."


# ---------- Reading an interview ----------
def _covered(row):
    """The topics covered so far, as the interviewer last counted them."""
    return next((message["covered"] for message in reversed(row["messages"]) if message["by"] == "agent"), [])


def _answers(row):
    return sum(message["by"] == "person" for message in row["messages"])


def _waiting(row):
    """True when the last word is the person's: the interviewer still owes a reply."""
    return row["messages"][-1]["by"] == "person"


def _view(row):
    covered = _covered(row)
    return {**row, "waiting": _waiting(row),
            "topics": [{"key": key, "label": label, "covered": key in covered} for key, label in TOPICS]}


def _find(store, interview_id):
    row = store.get("interviews", interview_id)
    if not row:
        raise HttpError(404, "No such interview.")
    return row


def _mine(principal, store, interview_id):
    row = _find(store, interview_id)
    if row["userId"] != principal.user_id:
        raise HttpError(403, "Only the person who started this interview can answer it.")
    return row


# ---------- Changing one ----------
def _save(store, row, **changes):
    """Store the next version of a row, unless somebody else has stored one since it was read."""
    after = {**row, **changes, "revision": row["revision"] + 1, "updatedAt": now_iso()}
    try:
        store.replace("interviews", after, seen=row["revision"])
    except Conflict:
        raise HttpError(409, CHANGED)
    return after


def _message(by, text, covered=()):
    return {"by": by, "text": text, "at": now_iso(), "covered": list(covered)}


def _turns(row):
    """The interview as the model reads it. A conversation has to begin with the other side."""
    turns = [("user", "Begin the interview.")]
    for message in row["messages"]:
        if message["by"] == "agent":
            turns.append(("assistant", f"{HEADER} {', '.join(message['covered']) or 'none'}\n\n{message['text']}"))
        else:
            turns.append(("user", message["text"]))
    return turns


def read_reply(text, before):
    """(topics covered, what to say) from what the model wrote. A topic once covered stays covered."""
    first, _, rest = text.strip().partition("\n")
    named = set()
    if first.upper().startswith(HEADER):
        named = {word.strip().lower() for word in first[len(HEADER):].split(",")}
        text = rest
    if not text.strip():
        raise ModelError("nothing was said")
    return [key for key, _ in TOPICS if key in named or key in before], text.strip()


def _count(store, row):
    return lambda model, usage: record_usage(store, row["userId"], "interview", row["interviewId"], model, usage)


def _ask(store, row):
    """Have the interviewer reply. If it cannot, the interview is left waiting and nothing is lost."""
    try:
        covered, said = read_reply(get_model().write(INTERVIEWER, _turns(row), _count(store, row)), _covered(row))
    except ModelError:
        return row
    return _save(store, row, messages=row["messages"] + [_message("agent", said, covered)])


# ---------- Routes ----------
@router.route("GET", "/admin/interviews", ADMINS, returns=InterviewList)
def list_interviews(_principal, store, _params, _body, _query):
    """Every interview, newest first, without what was said."""
    rows = sorted(store.all("interviews"), key=lambda row: row["interviewId"], reverse=True)
    return {"interviews": [{**row, "answers": _answers(row)} for row in rows]}


@router.route("POST", "/admin/interviews", ADMINS, returns=InterviewView)
def start_interview(principal, store, _params, _body, _query):
    """Start the caller's interview, or give back the one they have not finished."""
    for row in store.all("interviews"):
        if row["userId"] == principal.user_id and row["status"] == "open":
            return _view(row)
    row = {"interviewId": new_sortable_id(), "userId": principal.user_id, "personName": principal.name,
           "status": "open", "messages": [_message("agent", OPENING)], "summary": None, "revision": 1,
           "updatedAt": now_iso()}
    store.put("interviews", row)
    record(store, principal, "interview.start", row["interviewId"])
    return _view(row)


@router.route("GET", "/admin/interviews/{interviewId}", ADMINS, returns=InterviewView)
def read_interview(_principal, store, params, _body, _query):
    """One interview with everything said in it."""
    return _view(_find(store, params["interviewId"]))


@router.route("POST", "/admin/interviews/{interviewId}/answers", ADMINS, body=InterviewAnswer, returns=InterviewView)
def answer(principal, store, params, body, _query):
    """Store the person's answer, then have the interviewer reply to it."""
    row = _mine(principal, store, params["interviewId"])
    if row["revision"] != body["revision"] or _waiting(row):
        raise HttpError(409, CHANGED)
    if _answers(row) >= ANSWERS_AT_MOST:
        raise HttpError(400, "This interview is full. Finish it to get the summary.")
    said = list(row["messages"])
    if row["summary"]:  # they are adding to a finished interview: keep the summary they are reacting to
        said.append(_message("agent", row["summary"], _covered(row)))
    said.append(_message("person", body["text"]))
    return _view(_ask(store, _save(store, row, messages=said, status="open", summary=None)))


@router.route("POST", "/admin/interviews/{interviewId}/reply", ADMINS, returns=InterviewView)
def ask_again(principal, store, params, _body, _query):
    """Ask for the reply the interviewer still owes."""
    row = _mine(principal, store, params["interviewId"])
    return _view(_ask(store, row) if _waiting(row) else row)


@router.route("POST", "/admin/interviews/{interviewId}/finish", ADMINS, returns=InterviewView)
def finish(principal, store, params, _body, _query):
    """Write the summary and close the interview. Answering again reopens it."""
    row = _mine(principal, store, params["interviewId"])
    if row["status"] == "finished":
        return _view(row)
    if not _answers(row):
        raise HttpError(400, "Answer at least one question first.")
    said = "\n\n".join(f"{'INTERVIEWER' if m['by'] == 'agent' else 'PERSON'}: {m['text']}" for m in row["messages"])
    try:
        summary = get_model().write(SUMMARY, [("user", f"THE INTERVIEW\n\n{said}")], _count(store, row)).strip()
    except ModelError:
        summary = ""
    if not summary:
        raise HttpError(503, "The summary could not be written just now. Your answers are saved. Try again in a minute.")
    row = _save(store, row, status="finished", summary=summary)
    record(store, principal, "interview.finish", row["interviewId"], {"answers": _answers(row)})
    return _view(row)
