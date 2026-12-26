"""Every admin change leaves a row here. Nothing in the API deletes them."""
from handlers.common.store import new_sortable_id, now_iso


def record(store, principal, action, target, detail=None, outcome="ok"):
    store.put("audit", {
        "auditId": new_sortable_id(),
        "at": now_iso(),
        "actorId": principal.user_id,
        "actorName": principal.name,
        "actorRole": principal.role,
        "action": action,
        "target": target,
        "detail": detail or {},
        "outcome": outcome,
    })
