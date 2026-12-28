"""
Module:   human_check
Purpose:  Ask Cloudflare Turnstile whether a public form was sent by a person,
          before the form sends a message or writes a row.
Touches:  outbound HTTPS POST to challenges.cloudflare.com (httpx) with our
          secret and the one-time token the browser got. No DB.
Does NOT: send the visitor's IP (optional for Cloudflare, so we leave it out) ·
          replace a rate limit: every caller keeps its own, and it is what
          still holds when we cannot reach Cloudflare · help a browser that
          cannot reach it: no token is a 403, or skipping the script would be
          the way around the check · guard login, which has its own
          per-address failure limit.
Related:  frontend/lib/human-check.js (gets the token);
          tests/test_meh4467_human_check.py
History:  MEH-4467 (creation; Sapir 23/12/2026: the order code, then «צריך גם
          להגן על הטפסים»)
"""

from __future__ import annotations

import logging
import os
from typing import Any, Literal

import httpx
from fastapi import HTTPException, Request, status

from app.api_errors import api_error_detail

logger = logging.getLogger(__name__)

VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
HEADER = "x-human-check"
MAX_TOKEN_LENGTH = 2048  # Cloudflare's documented maximum
TIMEOUT_SECONDS = 5.0

REFUSED_DETAIL = "לא הצלחנו לוודא שאתם לא רובוט, ולכן הפעולה לא בוצעה. נסו שוב"

# The form a token was made for. The browser names it when it asks for the
# token, so one from the newsletter cannot be spent on an order code.
Form = Literal[
    "order_phone_code",
    "contact",
    "newsletter",
    "business_suggestion",
    "signup",
    "business_signup",
    "forgot_password",
    "registration",
    "category_request",
    "delivery_waitlist",
    "report",
    "request_photo",
    "signup_import",
    "identity_check",
    "access_request",
    "pricing_fill",
    "chat",
]

# Answers that are about us or about Cloudflare, never about the visitor.
_OUR_KEY_IS_WRONG = frozenset({"missing-input-secret", "invalid-input-secret"})
_CLOUDFLARE_FAILED = frozenset({"internal-error"})


def require_human(request: Request, form: Form) -> None:
    """Refuse with 403 unless Cloudflare says a person sent this form.

    A no-op without a secret. DO NOT turn this into a `Depends`: dependencies
    run before slowapi's decorator, so junk tokens would make outbound calls
    that no rate limit counts.
    """
    # Read on every call, as in page_revalidate: a value set on Railway takes
    # effect, and removing it turns the check off, without a code change.
    secret = os.getenv("TURNSTILE_SECRET_KEY", "").strip()
    if not secret:
        return
    token = (request.headers.get(HEADER) or "").strip()
    if not token or len(token) > MAX_TOKEN_LENGTH or not token.isascii():
        raise _not_a_person(form, "no usable token")
    answer = _ask_cloudflare(secret, token)
    if answer is None:
        return  # Cloudflare did not answer; the rate limits still hold.
    if answer.get("success") is True:
        if answer.get("action") != form:
            raise _not_a_person(form, "token made for another form")
        return
    codes = set(answer.get("error-codes") or [])
    if codes & _OUR_KEY_IS_WRONG:
        logger.error(
            "human_check: Cloudflare rejects TURNSTILE_SECRET_KEY; "
            "forms are open without the check until it is fixed"
        )
        return
    if codes & _CLOUDFLARE_FAILED:
        logger.warning("human_check: Cloudflare internal error, form let through")
        return
    raise _not_a_person(form, ",".join(sorted(map(str, codes))) or "no reason given")


def _ask_cloudflare(secret: str, token: str) -> dict[str, Any] | None:
    try:
        res = httpx.post(
            VERIFY_URL,
            data={"secret": secret, "response": token},
            timeout=TIMEOUT_SECONDS,
        )
        if res.status_code >= 500:
            raise httpx.HTTPError(f"status {res.status_code}")
        answer = res.json()
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning("human_check: Cloudflare unreachable, form let through: %s", exc)
        return None
    return answer if isinstance(answer, dict) else None


def _not_a_person(form: str, why: str) -> HTTPException:
    logger.info("human_check: %s refused (%s)", form, why)
    return HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail=api_error_detail("human_check_failed", REFUSED_DETAIL),
    )
