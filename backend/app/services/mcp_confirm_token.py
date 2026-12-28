"""
Module:   mcp_confirm_token
Purpose:  The confirm token of an MCP write tool: a preview hands it out, and
          only a confirm call that carries it, for the same subject, within
          CONFIRM_TTL, goes through.
Touches:  nothing (HMAC with settings.secret_key).
Does NOT: decide what a subject is: each server signs its own (the owner's
          order move in services/mcp_owner_orders.py, the customer's cart or
          move in services/mcp_customer_orders.py).
Related:  services/oauth_clients.py `_sign` (the same purpose-prefix idea).
History:  MEH-2109 step 3 (08/12/2026): moved out of mcp_owner_orders.py when
          the customer server became its second user.

A token is "{issued}.{base64url HMAC}" over [grant id, *subject, issued].
The purpose prefix keeps one server's token from passing on the other, and
any HMAC made with the same secret for another purpose from matching.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from typing import Any

from app.config import settings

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
