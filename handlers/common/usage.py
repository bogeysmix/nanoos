"""What each call to a language model used, one row a call, so that spending can be added up by person, workspace and
month later on. It holds counts and ids, and never what was asked or answered. No screen reads it yet.

A call that is stopped or breaks off before its end is not here, because Bedrock counts the tokens at the end.
"""
from handlers.common.store import new_sortable_id, now_iso

COUNTS = {"inputTokens": "inputTokens", "outputTokens": "outputTokens",
          "cacheReadTokens": "cacheReadInputTokens", "cacheWriteTokens": "cacheWriteInputTokens"}


def record_usage(store, user_id, source, source_id, model, usage):
    """`source` is "workspace" or "interview". Never raises: an answer is not lost because its count was."""
    if not usage:
        return
    try:
        store.put("usage", {"userId": user_id, "usageId": new_sortable_id(), "at": now_iso(), "source": source,
                            "sourceId": source_id, "model": model,
                            **{ours: usage.get(theirs) or 0 for ours, theirs in COUNTS.items()}})
    except Exception as problem:
        print(f"usage: a call to {model} was not counted ({type(problem).__name__})")
