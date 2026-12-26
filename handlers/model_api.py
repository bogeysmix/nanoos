"""A language model, asked through Amazon Bedrock. handlers/interviews.py is its only caller.

One thing is asked of Bedrock: Converse, on the ONE model named by INTERVIEW_MODEL (stage-config.js). The effort
setting is the only thing sent that belongs to one family of models: every current Claude model takes it, and
Claude Haiku 4.5 refuses it, so do not name that one.

Anything Bedrock refuses, an answer that was cut short, and Bedrock not answering in time are all a ModelError.
"""
import os
import time

from handlers.common.store import has_tables

CONNECT_S = 2
ANSWER_S = 24
LONGEST_S = CONNECT_S + ANSWER_S  # must stay inside the adminApi timeout, and API Gateway gives a request 30 seconds
MOST_TOKENS = 4000  # includes any thinking the model does first; the words themselves are far fewer


class ModelError(Exception):
    """The model said no, was cut short, or could not be reached."""


class Bedrock:
    def __init__(self, model, client=None):
        self.model = model
        self._client = client

    def _runtime(self):
        if self._client is None:
            import boto3  # in the Lambda runtime
            from botocore.config import Config

            self._client = boto3.client("bedrock-runtime", config=Config(
                connect_timeout=CONNECT_S, read_timeout=ANSWER_S, retries={"total_max_attempts": 1}))
        return self._client

    def write(self, system, turns, on_usage=None):
        """What the model says next. `turns` is a list of ("user" or "assistant", text), starting with the user.
        `on_usage(model, usage)` hears the tokens used, also when the answer was cut short: those are paid for too."""
        started = time.monotonic()
        try:
            answer = self._runtime().converse(
                modelId=self.model,
                system=[{"text": system}],
                messages=[{"role": role, "content": [{"text": text}]} for role, text in turns],
                inferenceConfig={"maxTokens": MOST_TOKENS},
                additionalModelRequestFields={"output_config": {"effort": "low"}},
            )
        except Exception as problem:  # refused, throttled, timed out, no permission: all one thing to the caller
            code = (getattr(problem, "response", None) or {}).get("Error", {}).get("Code") or type(problem).__name__
            # The log says what kind of thing went wrong and never what was said in the interview.
            print(f"interview: the model could not be asked ({code}) after {time.monotonic() - started:.1f} s")
            raise ModelError(code) from None
        usage, stop = answer.get("usage") or {}, answer.get("stopReason")
        print(f"interview: {usage.get('outputTokens')} tokens written from {usage.get('inputTokens')} "
              f"in {time.monotonic() - started:.1f} s ({stop})")
        if on_usage:
            on_usage(self.model, usage)
        if stop != "end_turn":
            raise ModelError(stop)
        # A model that thinks first hands its thinking back in blocks of another kind.
        return "".join(block.get("text", "") for block in answer["output"]["message"]["content"])


class PretendModel:
    """For your own computer and the tests: it understands nothing and says so. A deployed stage never uses it."""

    def __init__(self):
        self.asked = []

    def write(self, system, turns, on_usage=None):
        from handlers.interview_brief import SUMMARY, TOPICS

        self.asked.append((system, turns))
        if system == SUMMARY:
            return ("## What success looks like\nA stand-in wrote this, not a model. On a deployed site, this is "
                    "where the interview is summed up.\n\n## Still open\n- Everything")
        answers = sum(role == "user" for role, _ in turns) - 1
        covered = [key for key, _ in TOPICS][:answers]
        ask = "That is all five topics. Add anything you like, or finish." if len(covered) == len(TOPICS) \
            else f"What should I know about this one: {dict(TOPICS)[list(dict(TOPICS))[answers]].lower()}?"
        return f"COVERED: {', '.join(covered)}\n\n(Pretend) {ask}"


_model = None


def get_model():
    global _model
    if _model is None:
        name = os.environ.get("INTERVIEW_MODEL")
        if not name and has_tables():
            raise ModelError("INTERVIEW_MODEL is not set on a deployed stage")
        _model = Bedrock(name) if name else PretendModel()
    return _model
