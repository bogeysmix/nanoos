"""The model behind the data workspace, streamed through Amazon Bedrock (ConverseStream).

The models on offer are ANALYST_MODELS (stage-config.js), which is also the list the Lambda is allowed to ask. Each
says how it thinks: "adaptive" decides for itself, and "budget" is for Claude Haiku 4.5, which takes a fixed amount.
"""
import json
import os
import time

from handlers.common.store import has_tables
from handlers.model_api import ModelError

MOST_TOKENS = 32_000
THINKING_TOKENS = 4_000
SILENCE_S = 180  # the longest wait for the next word before giving up
THINKING = {
    # "summarized" because by default these models send their thinking back empty.
    "adaptive": {"thinking": {"type": "adaptive", "display": "summarized"}, "output_config": {"effort": "medium"}},
    "budget": {"thinking": {"type": "enabled", "budget_tokens": THINKING_TOKENS}},
}
# What the person is told. Anything else is WENT_WRONG.
REASONS = {
    "AccessDeniedException": "This model is not available to this account. Choose another model and ask again.",
    "ResourceNotFoundException": "This model is not available to this account. Choose another model and ask again.",
    "ThrottlingException": "The model is busy. Wait a minute and ask again, or choose another model.",
    "ServiceUnavailableException": "The model is busy. Wait a minute and ask again, or choose another model.",
}
WENT_WRONG = "The model could not be reached. Ask again in a minute."


class Bedrock:
    def __init__(self, client=None):
        self._client = client

    def _runtime(self):
        if self._client is None:
            import boto3  # in the Lambda runtime
            from botocore.config import Config

            self._client = boto3.client("bedrock-runtime", config=Config(
                connect_timeout=5, read_timeout=SILENCE_S, retries={"mode": "standard", "total_max_attempts": 3}))
        return self._client

    def reply(self, model, system, messages, tools, on_part):
        """One reply, whole: (message, why it stopped, usage). `on_part(kind, text)` hears it as it is written, where
        kind is "thinking", "text" or the name of a tool, whose input arrives as JSON a piece at a time."""
        started = time.monotonic()
        request = {
            "modelId": model["id"],
            # Everything up to a cachePoint is kept by Bedrock for a few minutes, and costs a tenth to read again.
            "system": [{"text": system}, {"cachePoint": {"type": "default"}}],
            "messages": _with_cache(messages),
            "toolConfig": {"tools": [{"toolSpec": {"name": tool["name"], "description": tool["description"],
                                                   "inputSchema": {"json": tool["schema"]}}} for tool in tools]},
            "inferenceConfig": {"maxTokens": MOST_TOKENS},
            "additionalModelRequestFields": THINKING[model["thinking"]],
        }
        try:
            message, stop, usage = _gather(self._runtime().converse_stream(**request)["stream"], on_part)
        except ModelError:
            raise
        except _boto_errors() as problem:
            code = (getattr(problem, "response", None) or {}).get("Error", {}).get("Code") or type(problem).__name__
            detail = (getattr(problem, "response", None) or {}).get("Error", {}).get("Message", "")
            print(f"analyst: {model['id']} could not be asked ({code}: {detail[:300]}) after {time.monotonic() - started:.1f} s")
            raise ModelError(REASONS.get(code, WENT_WRONG)) from None
        print(f"analyst: {model['id']} wrote {usage.get('outputTokens')} tokens from {usage.get('inputTokens')} "
              f"(+{usage.get('cacheReadInputTokens', 0)} kept) in {time.monotonic() - started:.1f} s ({stop})")
        return message, stop, usage


def _boto_errors():
    from botocore.exceptions import BotoCoreError, ClientError
    from urllib3.exceptions import HTTPError

    return BotoCoreError, ClientError, HTTPError


def _with_cache(messages):
    """The last message marked as a place to keep from. The marks are never stored, so they do not pile up."""
    *before, last = messages
    return [*before, {**last, "content": [*last["content"], {"cachePoint": {"type": "default"}}]}]


def _gather(stream, on_part):
    """Put a streamed reply back together, block by block, exactly as the model has to be shown it again."""
    blocks, stop, usage = {}, None, {}
    for event in stream:
        if "contentBlockStart" in event:
            start = event["contentBlockStart"]
            tool = start["start"].get("toolUse")
            if tool:
                blocks[start["contentBlockIndex"]] = {"toolUse": {"toolUseId": tool["toolUseId"], "name": tool["name"], "input": ""}}
                on_part(tool["name"], "")
        elif "contentBlockDelta" in event:
            at, delta = event["contentBlockDelta"]["contentBlockIndex"], event["contentBlockDelta"]["delta"]
            if "text" in delta:
                blocks.setdefault(at, {"text": ""})["text"] += delta["text"]
                on_part("text", delta["text"])
            elif "toolUse" in delta:
                blocks[at]["toolUse"]["input"] += delta["toolUse"]["input"]
                on_part(blocks[at]["toolUse"]["name"], delta["toolUse"]["input"])
            elif "reasoningContent" in delta:
                part = delta["reasoningContent"]
                if "redactedContent" in part:
                    kept = blocks.setdefault(at, {"reasoningContent": {"redactedContent": b""}})["reasoningContent"]
                    kept["redactedContent"] += part["redactedContent"]
                    continue
                kept = blocks.setdefault(at, {"reasoningContent": {"reasoningText": {"text": ""}}})["reasoningContent"]["reasoningText"]
                if "text" in part:
                    kept["text"] += part["text"]
                    on_part("thinking", part["text"])
                if "signature" in part:
                    kept["signature"] = kept.get("signature", "") + part["signature"]
        elif "contentBlockStop" in event:
            on_part("end", "")
        elif "messageStop" in event:
            stop = event["messageStop"]["stopReason"]
        elif "metadata" in event:
            usage = event["metadata"].get("usage", {})
    if stop is None:
        raise ModelError(WENT_WRONG)  # the connection closed half way through
    content = []
    for _, block in sorted(blocks.items()):
        if "toolUse" in block:
            try:
                block["toolUse"]["input"] = json.loads(block["toolUse"]["input"] or "{}")
            except ValueError:
                if stop == "tool_use":
                    raise ModelError(WENT_WRONG) from None
                block["toolUse"]["input"] = {}  # cut short; the caller sees why from `stop` and runs nothing
        if block.get("text") != "":  # Bedrock refuses to be shown an empty text block again
            content.append(block)
    return {"role": "assistant", "content": content}, stop, usage


def models():
    """The models on offer: [{id, label, note, thinking}]. The first is the usual one."""
    listed = os.environ.get("ANALYST_MODELS")
    if listed:
        return json.loads(listed)
    if has_tables():
        raise ModelError("ANALYST_MODELS is not set on a deployed stage")
    return [{"id": "pretend", "label": "Pretend", "note": "A stand-in for your own computer", "thinking": "adaptive"}]


_bedrock = None


def get_model():
    """A stand-in answers on your own computer, unless ANALYST_MODELS is set."""
    global _bedrock
    if models()[0]["id"] == "pretend":
        from handlers.analyst_pretend import PretendAnalyst

        return PretendAnalyst()
    if _bedrock is None:
        _bedrock = Bedrock()
    return _bedrock
