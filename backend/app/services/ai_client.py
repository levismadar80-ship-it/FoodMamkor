# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (one AI client builder PR)
"""
Module:   ai_client
Purpose:  The one place that builds an Anthropic client. Each caller says how
          long a person waits (`timeout_s`) and how many retries it allows;
          neither has a default, so a new caller cannot forget them.
Touches:  Nothing at build time. The client talks to the Anthropic API.
          log_stopped is the one line written when an answer ended early.
Does NOT: cache a client, decide a prompt or handle an answer.
Related:  config.AI_HTTP_TIMEOUT_S; tests/test_anthropic_http_client.py fails
          when another module under backend/app builds a client itself.
History:  MEH-4467 (creation). Eight modules built their own, and when the waits
          were shortened (MEH-4717) three of them were missed: a stuck model
          held a customer's review for minutes.
"""

import logging
from typing import Any

from app.config import settings

logger = logging.getLogger(__name__)

# MEH-4717: a call a person waits on. The fast tier answers in a few seconds.
# httpx applies the timeout per phase (connect, read, write), so it does not
# bound the total time.
FAST_TIMEOUT_S = 20.0
FAST_MAX_RETRIES = 1


def build_client(tag: str, *, timeout_s: float, max_retries: int) -> Any:
    """A new client, or None with no key or a broken package (AI is off)."""
    if not settings.anthropic_api_key:
        logger.debug("%s ANTHROPIC_API_KEY not set, client unavailable", tag)
        return None
    try:
        # Lazy import: a broken anthropic install must not crash module load.
        import anthropic

        # DO NOT drop the explicit http_client, .claude/rules/backend.md. It
        # must be the SDK's DefaultHttpxClient: anthropic 1.0+ runs on httpx2
        # and raises TypeError on a plain httpx.Client.
        return anthropic.Anthropic(
            api_key=settings.anthropic_api_key,
            http_client=anthropic.DefaultHttpxClient(timeout=timeout_s),
            # Said here too: the SDK ignores the http client's wait when it
            # equals httpx's default (5 s) and takes its own 600 s.
            timeout=timeout_s,
            max_retries=max_retries,
        )
    except Exception as exc:
        logger.warning("%s anthropic client init failed: %s", tag, exc)
        return None


def log_stopped(tag: str, stop_reason: str | None) -> None:
    """The model ended without a whole answer. A refusal (HTTP 200, so no error
    handler sees it) is logged as an error, which reaches Sentry: the server's
    own log is kept for days, and «does it ever refuse?» decides whether a
    second model is worth adding (docs/TECH_DEBT.md). Anything else, a full
    max_tokens say, stays a warning. No text of the request is written."""
    if stop_reason == "refusal":
        logger.error("[AI] the model refused to answer: %s", tag)
    else:
        logger.warning("[AI] the answer stopped early: %s (%s)", tag, stop_reason)
