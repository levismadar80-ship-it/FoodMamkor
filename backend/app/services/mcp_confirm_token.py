"""
Module:   mcp_confirm_token
Purpose:  The confirm token of an MCP write tool: a preview hands it out, and
          only a confirm call that carries it, for the same subject, within
          CONFIRM_TTL, goes through.
          `dry_run` is the other half of the preview: it runs the save itself up
          to its commit, reads the row and undoes it, so she says yes to what
          the page will hold, and a refusal is met before any token.
Touches:  the token: nothing (HMAC with settings.secret_key). `dry_run`: the
          caller's session, inside a savepoint that is always rolled back.
Does NOT: decide what a subject is: each server signs its own (the owner's
          order move in services/mcp_owner_orders.py, the customer's cart or
          move in services/mcp_customer_orders.py). `dry_run` does not run what a save
          queues for after it (its BackgroundTasks is thrown away); a save run
          in it must do nothing outside the database before its commit, and
          asks no AI (the saves' own `dry_run` argument).
Related:  services/oauth_clients.py `_sign` (the same purpose-prefix idea).
History:  MEH-2109 step 3 (08/12/2026): moved out of mcp_owner_orders.py when
          the customer server became its second user. Refs MEH-4467 (27/12/2026): `dry_run`.

A token is "{issued}.{base64url HMAC}" over [grant id, *subject, issued].
The purpose prefix keeps one server's token from passing on the other, and
any HMAC made with the same secret for another purpose from matching.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import time
from collections.abc import Callable
from decimal import Decimal, InvalidOperation
from typing import Any

from fastapi import BackgroundTasks, HTTPException
from sqlalchemy.orm import Session

from app.config import settings
from app.services.mcp_directory import ToolInputError

logger = logging.getLogger(__name__)

CONFIRM_TTL = 15 * 60  # seconds a preview stays good for
TOKEN_MAX = 200


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def _mac(purpose: bytes, grant_id: Any, subject: list[Any], issued: int) -> str:
    payload = json.dumps(
        [str(grant_id), *subject, issued],
        sort_keys=True,
        default=str,
        ensure_ascii=False,
    )
    digest = hmac.new(
        settings.secret_key.encode(), purpose + payload.encode(), hashlib.sha256
    ).digest()
    return _b64url(digest)


def issue(purpose: bytes, grant_id: Any, subject: list[Any]) -> str:
    issued = int(time.time())
    return f"{issued}.{_mac(purpose, grant_id, subject, issued)}"


def valid(purpose: bytes, grant_id: Any, subject: list[Any], token: Any) -> bool:
    if not isinstance(token, str) or len(token) > TOKEN_MAX or "." not in token:
        return False
    issued_text, mac = token.split(".", 1)
    # isdigit() is True for "²", which int() refuses; compare_digest refuses a
    # non-ASCII str. Either would be a crash instead of a refusal.
    if not (issued_text.isascii() and issued_text.isdecimal() and mac.isascii()):
        return False
    issued = int(issued_text)
    if not 0 <= time.time() - issued <= CONFIRM_TTL:
        return False
    expected = _mac(purpose, grant_id, subject, issued)
    return hmac.compare_digest(mac.encode(), expected.encode())


def dry_run(
    db: Session,
    save: Callable[[BackgroundTasks], Any],
    read: Callable[[Any], dict[str, Any]],
    message_of: Callable[[HTTPException], str],
) -> dict[str, Any]:
    """`read` of what `save` would leave, or the save's refusal as a tool error."""
    point = db.begin_nested()
    try:
        return read(save(BackgroundTasks()))
    except HTTPException as exc:
        raise ToolInputError(message_of(exc)) from None
    except Exception:
        logger.exception("MCP preview: the save would fail")
        raise ToolInputError(
            "This change cannot be saved as given. Nothing was saved. Check the "
            "values, or make the change on the site."
        ) from None
    finally:
        # Not `is_active`: a save the database refuses leaves the point failed,
        # and the session unusable until it is rolled back.
        if db.get_nested_transaction() is point:
            point.rollback()


_WHY_DROPPED = {
    "max_participants": "Sign-up «none» keeps no participant cap.",
    "registration_url": "Only sign-up through a link keeps the link.",
    "price": "price_on_request keeps no price.",
    "price_per_person": "price_on_request keeps no price.",
    "item_name": "Beside a product's regular price it goes by the product's name.",
    "value_min_ils": "One regular price is kept, and only above the asked price.",
    "value_max_ils": "One regular price is kept, and only above the asked price.",
}


def _same_value(given: Any, kept: Any) -> bool:
    """A price comes back as text («40.00» for 40), so the two are read as sums."""
    if given == kept:
        return True
    try:
        return Decimal(str(given)) == Decimal(str(kept))
    except InvalidOperation:
        return False


def kept_note(args: dict[str, Any], after: dict[str, Any]) -> str | None:
    """What an owner's save keeps differently from what was given. A list that
    is kept (a workshop's dates) is not compared: the page adds its counts."""
    changed = [
        k
        for k, v in args.items()
        if (
            bool(v) and not after.get(k)
            if isinstance(v, list)
            else not _same_value(v, after.get(k))
        )
    ]
    if not changed:
        return None
    # A value that is gone needs its reason; a trimmed one speaks for itself.
    gone = [k for k in changed if after.get(k) is None or k == "item_name"]
    why = dict.fromkeys(_WHY_DROPPED[k] for k in gone if k in _WHY_DROPPED)
    return " ".join(
        [
            f"Kept differently from what was given: {', '.join(changed)}. Show "
            "her the values in `after`.",
            *why,
        ]
    )
