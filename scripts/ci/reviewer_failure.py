"""Classify Claude SDK failures without logging prompts, credentials or response text."""

import json
import re
import sys
from pathlib import Path

# Only fixed categories leave the runner. Never echo an unrecognized provider message.
REASONS = (
    ("no full answer", r"stopped early"),  # visual_review_api.py: a refusal or a cut answer
    ("authentication", r"authentication|unauthorized|invalid.{0,30}(?:token|key)|not logged in|login|sign in|oauth|\b401\b"),
    ("usage limit", r"rate.limit|usage.limit|spend(?:ing)?.limit|quota|too many requests|\b429\b|hit your limit|out of extra usage"),
    ("billing", r"billing|credit balance|payment required|insufficient credits"),
    ("model unavailable", r"model.{0,90}(?:unavailable|not found|not exist|access|invalid|unknown)|invalid model"),
    ("access denied", r"forbidden|permission.error|access.denied|not.allowed|\b403\b|not.permitted"),
    ("service unavailable", r"overloaded|temporarily unavailable|server.error|\b529\b|\b503\b"),
    ("connection", r"connection|timed out|timeout|network|certificate"),
    ("invalid request", r"invalid.request|bad.request|\b400\b"),
    ("turn limit", r"max.turns"),
)


def classify(messages):
    if not isinstance(messages, list):
        return "invalid diagnostic format"
    errors = []
    for event in messages:
        if not isinstance(event, dict):
            continue
        if event.get("type") == "result" and event.get("is_error"):
            errors.append(event)
        elif event.get("type") == "assistant" and (event.get("error") or event.get("isApiErrorMessage")):
            errors.append(event)
        elif event.get("type") == "system" and event.get("subtype") == "api_retry":
            errors.append(event)
    if not errors:
        return "no SDK error details"
    for event in reversed(errors):
        # Ignore identifiers, duration and cost when looking for HTTP status codes.
        fields = {k: event[k] for k in ("result", "error", "errors", "status", "status_code",
                  "error_status", "api_error_status", "apiErrorStatus", "message", "subtype") if k in event}
        text = json.dumps(fields, ensure_ascii=False)
        for reason, pattern in REASONS:
            if re.search(pattern, text, re.I):
                return reason
    return "unclassified SDK error"


def self_test():
    assert classify([{"type": "assistant", "error": "authentication_failed"}]) == "authentication"
    assert classify([{"type": "system", "subtype": "api_retry", "error_status": 429}]) == "usage limit"
    assert classify([{"type": "system", "subtype": "api_retry", "api_error_status": 503}]) == "service unavailable"
    assert classify([{"type": "user", "message": "401"}]) == "no SDK error details"
    assert classify([{"type": "result", "is_error": True, "result": "secret-14012"}]) == "unclassified SDK error"
    assert classify([{"type": "result", "is_error": True, "result": "the reviewer stopped early (max_tokens)"}]) == "no full answer"
    assert classify([{"type": "result", "is_error": True, "result": "API error 400: Your credit balance is too low"}]) == "billing"
    assert classify({}) == "invalid diagnostic format"
    print("diagnostic self-test passed")


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        self_test()
        sys.exit(0)
    try:
        messages = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
        if "--probe" in sys.argv:
            results = [m for m in messages if isinstance(m, dict) and m.get("type") == "result"] if isinstance(messages, list) else []
            if results and not results[-1].get("is_error") and str(results[-1].get("result")).strip() == "OK":
                print("Reviewer responded OK")
                sys.exit(0)
        print(classify(messages))
    except (OSError, ValueError, RecursionError):
        print("diagnostic file unavailable")
    if "--probe" in sys.argv:
        sys.exit(1)
