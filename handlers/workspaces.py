"""/admin/workspaces and /admin/data: chat with the ocean data, and a dashboard that grows out of the chat.

THE RULES. Each is held by handlers/tests/test_workspaces.py.
1. A QUESTION IS NEVER LOST. It is stored before the model is asked anything (handlers/analyst.py does the asking).
2. ONLY ITS OWNER CHANGES A WORKSPACE OR SHARES IT. Every admin can open it and read it. A viewer it is shared with gets
   its title and its dashboard as it is now, and never the chat, the queries, earlier versions or who else can see it.
   To any other viewer it does not exist.
3. ONE TURN AT A TIME, so two answers never write over each other's dashboard.
4. NO VERSION OF A DASHBOARD IS LOST. Each turn keeps the one it made, and any of them can be brought back.
5. THE MODEL IS NOT TOLD WHO ANYBODY IS. It sees the questions and the data, never a name or an email.
"""
import base64
import traceback
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from handlers import analyst
from handlers.admin_router import router
from handlers.analyst_model import models
from handlers.common.audit import record
from handlers.common.auth import ADMIN, ADMINS, ANYONE_SIGNED_IN, VIEWER
from handlers.common.http import HttpError
from handlers.common.models import (DashboardChoice, DashboardData, DataCatalog, Picture, PictureOf, Question, QueryResult, Share, Turn,
                                    WorkspaceList, WorkspacePatch, WorkspaceView)
from handlers.common.store import Conflict, new_sortable_id, now_iso
from handlers.ingest.files import get_files
from handlers.ingest.timebins import parse
from handlers.warehouse import QueryError, Warehouse

UNTITLED = "New workspace"
CHANGED = "This workspace changed in another window. Reload to see it."
RUNNING = ("queued", "working")
LOST_AFTER = timedelta(minutes=16)  # longer than the worker can run (serverless.yml), so it cannot still be at it
NOT_BEGUN = "Work on this could not be started. Ask again in a minute."
LOST = "This turn stopped without finishing. Ask again."
CELLS_AT_MOST = 300_000  # in a whole dashboard: a Lambda may answer with 6 MB
PREVIEW_ROWS = 5_000

_warehouse = None


def warehouse(store):
    """Kept between requests, so that the files behind a dashboard are not fetched again for every click."""
    global _warehouse
    if _warehouse is None or _warehouse.store is not store:
        _warehouse = Warehouse(get_files(), store)
    return _warehouse


# ---------- Reading ----------
def _find(store, workspace_id):
    row = store.get("workspaces", workspace_id)
    if not row:
        raise HttpError(404, "No such workspace.")
    return row


def _shared(principal, row):
    return principal.user_id in row.get("sharedWith", [])


def _readable(principal, store, workspace_id):
    """The workspace, for an admin or for a viewer it is shared with."""
    row = _find(store, workspace_id)
    if principal.role != ADMIN and not _shared(principal, row):
        raise HttpError(404, "No such workspace.")  # the same words as when there is none
    return row


def _mine(principal, store, workspace_id):
    row = _find(store, workspace_id)
    if row["userId"] != principal.user_id:
        raise HttpError(403, "Only the person who made this workspace can change it.")
    return row


def _turn_view(turn):
    if turn["status"] in RUNNING and datetime.now(timezone.utc) - parse(turn["askedAt"]) > LOST_AFTER:
        return {**turn, "status": "failed", "problem": LOST, "writing": None}
    return turn


def _find_turn(store, workspace_id, turn_id):
    turn = store.get("turns", workspace_id, turn_id)
    if not turn:
        raise HttpError(404, "No such question.")
    return turn


def _view(store, row):
    return {**row, "turns": [_turn_view(turn) for turn in store.query("turns", row["workspaceId"])]}


def _for_viewer(row):
    """What leaves the API when a viewer reads a workspace. The code is what draws the dashboard, so it has to go."""
    dashboard = row["dashboard"] and {**row["dashboard"], "queries": []}
    return {**row, "dashboard": dashboard, "sharedWith": [], "turns": [], "lastTurnId": None}


def _card(row):
    return {**row, "picture": row["dashboard"] and row["dashboard"]["turnId"]}


def _busy(store, row):
    last = row["lastTurnId"] and store.get("turns", row["workspaceId"], row["lastTurnId"])
    return bool(last) and _turn_view(last)["status"] in RUNNING


# ---------- Workspaces ----------
@router.route("GET", "/admin/workspaces", ANYONE_SIGNED_IN, returns=WorkspaceList)
def list_workspaces(principal, store, _params, _body, _query):
    """The last changed first. An admin gets every workspace and the models that can be chosen, and a viewer gets
    the workspaces that are shared with them and not put away."""
    rows = sorted(store.all("workspaces"), key=lambda row: row["updatedAt"], reverse=True)
    if principal.role != ADMIN:
        return {"workspaces": [_card(_for_viewer(row)) for row in rows if _shared(principal, row) and not row["archived"]], "models": []}
    return {"workspaces": [_card(row) for row in rows], "models": models()}


@router.route("POST", "/admin/workspaces", ADMINS, returns=WorkspaceView)
def make_workspace(principal, store, _params, _body, _query):
    """Make an empty workspace."""
    row = {"workspaceId": new_sortable_id(), "userId": principal.user_id, "personName": principal.name, "title": UNTITLED,
           "model": models()[0]["id"], "archived": False, "dashboard": None, "lastTurnId": None, "sharedWith": [],
           "revision": 1, "updatedAt": now_iso()}
    store.put("workspaces", row)
    record(store, principal, "workspace.make", row["workspaceId"])
    return {**row, "turns": []}


@router.route("GET", "/admin/workspaces/{workspaceId}", ANYONE_SIGNED_IN, returns=WorkspaceView)
def read_workspace(principal, store, params, _body, _query):
    """One workspace with its dashboard and everything asked in it. A viewer gets the dashboard only."""
    row = _readable(principal, store, params["workspaceId"])
    return _view(store, row) if principal.role == ADMIN else _for_viewer(row)


@router.route("PATCH", "/admin/workspaces/{workspaceId}", ADMINS, body=WorkspacePatch, returns=WorkspaceView)
def change_workspace(principal, store, params, body, _query):
    """Rename a workspace, or put it away and take it out again. Nothing is deleted."""
    row = _mine(principal, store, params["workspaceId"])
    fields = {name: value.strip() if name == "title" else value for name, value in body.items() if value is not None}
    if fields:
        row = analyst.change_workspace(store, row["workspaceId"], lambda _row: fields)
        record(store, principal, "workspace.change", row["workspaceId"], fields)
    return _view(store, row)


@router.route("POST", "/admin/workspaces/{workspaceId}/share", ADMINS, body=Share, returns=WorkspaceView)
def share(principal, store, params, body, _query):
    """Let one viewer open this workspace, or stop letting them. It takes effect at once."""
    row = _mine(principal, store, params["workspaceId"])
    if body["shared"]:
        person = store.get("users", body["userId"])
        if not person or person["status"] != "active":
            raise HttpError(404, "Nobody with an active account was found. Reload the page and try again.")
        if person["role"] != VIEWER:
            raise HttpError(400, "They can already open every workspace.")

    def change(now):
        others = [user_id for user_id in now.get("sharedWith", []) if user_id != body["userId"]]
        after = others + [body["userId"]] * body["shared"]
        return None if after == now.get("sharedWith", []) else {"sharedWith": after}

    after = analyst.change_workspace(store, row["workspaceId"], change)
    if after["revision"] != row["revision"]:
        record(store, principal, "workspace.share" if body["shared"] else "workspace.unshare", row["workspaceId"], {"userId": body["userId"]})
    return _view(store, after)


# ---------- Asking ----------
@router.route("POST", "/admin/workspaces/{workspaceId}/turns", ADMINS, body=Question, returns=WorkspaceView)
def ask(principal, store, params, body, _query):
    """Store a question and set the analyst to work on it. The page then reads the turn until it is finished."""
    row = _mine(principal, store, params["workspaceId"])
    if body["model"] not in [model["id"] for model in models()]:
        raise HttpError(400, "That model is not offered. Choose another.")
    if _busy(store, row):
        raise HttpError(409, "The last question is still being answered.")
    question, now = body["text"].strip(), now_iso()
    turn = {"workspaceId": row["workspaceId"], "turnId": new_sortable_id(), "kind": body.get("kind", "question"),
            "question": question, "about": body.get("about"), "model": body["model"], "status": "queued", "steps": [], "writing": None, "answer": "",
            "problem": None, "dashboard": None, "askedAt": now, "updatedAt": now, "tokensIn": 0, "tokensOut": 0, "revision": 1}
    title = _title(question) if row["title"] == UNTITLED and not row["lastTurnId"] else row["title"]
    store.put("turns", turn)
    after = {**row, "title": title, "model": body["model"], "lastTurnId": turn["turnId"], "archived": False,
             "revision": row["revision"] + 1, "updatedAt": now}
    try:  # whoever changes the workspace first has the floor
        store.replace("workspaces", after, seen=row["revision"])
    except Conflict:
        store.delete("turns", turn["workspaceId"], turn["turnId"])
        raise HttpError(409, CHANGED)
    try:
        analyst.begin(store, turn["workspaceId"], turn["turnId"])
    except Exception:  # the question is kept, and the page says it was not answered
        traceback.print_exc()
        store.put("turns", {**turn, "status": "failed", "problem": NOT_BEGUN, "revision": 2})
    return _view(store, after)


def _title(question):
    words = " ".join(question.split())
    return words if len(words) <= 48 else words[:48].rsplit(" ", 1)[0] + "…"


@router.route("GET", "/admin/workspaces/{workspaceId}/turns/{turnId}", ADMINS, returns=Turn)
def read_turn(_principal, store, params, _body, _query):
    """One question and what has been done about it so far."""
    return _turn_view(_find_turn(store, params["workspaceId"], params["turnId"]))


@router.route("POST", "/admin/workspaces/{workspaceId}/turns/{turnId}/stop", ADMINS, returns=Turn)
def stop_turn(principal, store, params, _body, _query):
    """Stop work on a question. The worker finds the row changed and puts its work down."""
    _mine(principal, store, params["workspaceId"])
    for _ in range(20):  # the worker writes about once a second, so this can take more than one try
        turn = _find_turn(store, params["workspaceId"], params["turnId"])
        if turn["status"] not in RUNNING:
            return turn
        after = {**turn, "status": "stopped", "writing": None, "revision": turn["revision"] + 1, "updatedAt": now_iso()}
        try:
            return store.replace("turns", after, seen=turn["revision"])
        except Conflict:
            continue
    raise HttpError(409, "It could not be stopped just now. Try again.")


# ---------- The dashboard ----------
@router.route("POST", "/admin/workspaces/{workspaceId}/dashboard", ADMINS, body=DashboardChoice, returns=WorkspaceView)
def choose_dashboard(principal, store, params, body, _query):
    """Bring back an earlier version of the dashboard."""
    row = _mine(principal, store, params["workspaceId"])
    if _busy(store, row):
        raise HttpError(409, "The last question is still being answered.")
    turn = _find_turn(store, row["workspaceId"], body["turnId"])
    if not turn["dashboard"]:
        raise HttpError(400, "That question did not change the dashboard.")
    return _view(store, analyst.change_workspace(store, row["workspaceId"], lambda _row: {"dashboard": turn["dashboard"]}))


@router.route("GET", "/admin/workspaces/{workspaceId}/data", ANYONE_SIGNED_IN, returns=DashboardData)
def dashboard_data(principal, store, params, _body, _query):
    """Run the dashboard's queries against the newest data."""
    dashboard = _readable(principal, store, params["workspaceId"])["dashboard"]
    if not dashboard:
        raise HttpError(404, "There is no dashboard here yet.")
    house = warehouse(store)

    def run(query):
        try:
            return query["name"], house.query(query["sql"], query["mapDays"], query["mapUntil"], most=analyst.DASHBOARD_ROWS)
        except QueryError as problem:
            return query["name"], {"problem": str(problem)}

    with ThreadPoolExecutor(4) as pool:
        results, cells = dict(pool.map(run, dashboard["queries"])), 0
    for name, result in results.items():
        cells += len(result.get("rows", [])) * len(result.get("columns", []))
        if cells > CELLS_AT_MOST:
            results[name] = {"problem": "This dashboard asks for more data than can be sent at once. Ask for it to be thinned."}
    return {"turnId": dashboard["turnId"], "results": results}


def _picture_key(workspace_id, turn_id):
    return f"pictures/{workspace_id}/{turn_id}.jpg"  # not one of the folders the analyst may read


@router.route("POST", "/admin/workspaces/{workspaceId}/pictures", ADMINS, body=PictureOf, returns=Picture)
def keep_picture(principal, store, params, body, _query):
    """Keep a small picture of one version of the dashboard, for its card. The owner's page makes it."""
    row = _mine(principal, store, params["workspaceId"])
    turn = _find_turn(store, row["workspaceId"], body["turnId"])
    if not turn["dashboard"]:
        raise HttpError(400, "That question did not change the dashboard.")
    try:
        picture = base64.b64decode(body["picture"].partition(",")[2], validate=True)
    except ValueError:
        picture = b""
    if not picture.startswith(b"\xff\xd8\xff"):
        raise HttpError(400, "That is not a picture.")
    get_files().write(_picture_key(row["workspaceId"], turn["turnId"]), picture, "image/jpeg")
    return {"picture": None}


@router.route("GET", "/admin/workspaces/{workspaceId}/pictures/{turnId}", ANYONE_SIGNED_IN, returns=Picture)
def read_picture(principal, store, params, _body, _query):
    """The picture of one version of the dashboard, if one was made. A viewer gets the version they can see, only."""
    row = _readable(principal, store, params["workspaceId"])
    now = row["dashboard"] and row["dashboard"]["turnId"]
    if principal.role == ADMIN and params["turnId"] != now:
        _find_turn(store, row["workspaceId"], params["turnId"])
    elif params["turnId"] != now:
        raise HttpError(404, "No such picture.")
    picture = get_files().read(_picture_key(row["workspaceId"], params["turnId"]))
    return {"picture": picture and "data:image/jpeg;base64," + base64.b64encode(picture).decode()}


# ---------- The data itself ----------
@router.route("GET", "/admin/data", ADMINS, returns=DataCatalog)
def read_catalog(_principal, store, _params, _body, _query):
    """Every data source that has been collected, with its tables."""
    return {"sources": warehouse(store).catalog()}


@router.route("GET", "/admin/data/{table}", ADMINS, returns=QueryResult)
def read_table(_principal, store, params, _body, _query):
    """The first rows of one table."""
    found = warehouse(store).preview(params["table"], PREVIEW_ROWS)
    if found is None:
        raise HttpError(404, "No such table.")
    return found
