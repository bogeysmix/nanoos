"""The to-do list in the console: what the people who run the site still have to do.

THE RULES. Each is held by handlers/tests/test_todos.py.
1. ONLY ADMINS SEE IT. Somebody invited to look at a workspace does not.
2. SOME ITEMS COME WITH THE SITE (STARTERS). Their words are always the ones in this file, and only whether they are
   done is stored. This repository is public, so they name nobody.
3. WHAT AN ITEM SAYS IS NOT COPIED INTO THE AUDIT LOG, where nothing can be taken out again.
"""
from handlers.admin_router import router
from handlers.common.audit import record
from handlers.common.auth import ADMINS
from handlers.common.http import HttpError
from handlers.common.models import NewTodo, TodoList, TodoTick
from handlers.common.store import new_sortable_id, now_iso

STARTERS = (
    {"todoId": "webcoos-account", "addedAt": "2026-12-26T03:26:00+00:00",
     "title": "Get a WebCOOS account, so we can add past beach camera photos",
     "note": """The beach cameras on the site belong to WebCOOS. They keep a photo for every minute, going back to March 2025 at the oldest camera. With an account we can copy one photo an hour and compare the same month across years.

1. Open https://webcoos.org and register. You can sign in with Google, or choose a username and password.
2. Sign in, and open your profile page. Your access token (WebCOOS calls it an API token) is there.
3. Keep the token private, like a password. Never paste it into this list, an email or a chat.
4. Enter it on the Camera photos page of this console, under WebCOOS access token. That page is still being built. If it is not in the menu yet, leave the token on your WebCOOS profile page until it is.

WebCOOS explains the same steps here: https://webcoos.srv.axds.co/docs/doc/access/"""},
)


def _all(store):
    """Every item by its id: the ones that come with the site, then what is stored."""
    items = {item["todoId"]: item for item in STARTERS}
    for row in store.all("todos"):
        items[row["todoId"]] = {**row, **items.get(row["todoId"], {})}
    return items


def _listed(store):
    return {"todos": sorted(_all(store).values(), key=lambda item: (item["addedAt"], item["todoId"]))}


@router.route("GET", "/admin/todos", ADMINS, returns=TodoList)
def list_todos(_principal, store, _params, _body, _query):
    """Everything on the to-do list, done or not, oldest first."""
    return _listed(store)


@router.route("POST", "/admin/todos", ADMINS, body=NewTodo, returns=TodoList)
def add_todo(principal, store, _params, body, _query):
    """Add something to do."""
    item = {"todoId": new_sortable_id(), "title": " ".join(body["title"].split()), "note": body.get("note", "").strip(),
            "addedAt": now_iso(), "addedBy": principal.name}
    store.put("todos", item)
    record(store, principal, "todo.add", item["todoId"])
    return _listed(store)


@router.route("PATCH", "/admin/todos/{todoId}", ADMINS, body=TodoTick, returns=TodoList)
def tick_todo(principal, store, params, body, _query):
    """Tick something off, or put it back on the list."""
    item = _all(store).get(params["todoId"])
    if not item:
        raise HttpError(404, "No such to-do.")
    if body["done"] != bool(item.get("doneAt")):  # ticking twice keeps who did it first
        store.put("todos", {**item, "doneAt": now_iso() if body["done"] else None,
                            "doneBy": principal.name if body["done"] else None})
        record(store, principal, "todo.done" if body["done"] else "todo.reopen", item["todoId"])
    return _listed(store)
