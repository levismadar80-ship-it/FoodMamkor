"""
Module:   email_link_token
Purpose:  Signed, scope-bound tokens for links in emails (an unsubscribe link,
          and anything like it). Stateless, so the link needs no DB column.
Touches:  nothing; SECRET_KEY only.
Does NOT: expire. An unsubscribe link must keep working months later.
Related:  services/weekly_owner_summary.py (the same pattern, MEH-3212) ·
          services/order_destination_outbox.py (first caller, MEH-4429).
History:  MEH-4429 (creation).

The scope keeps a token of one list from acting on another, and the subject
is the one thing it may act on, so a forwarded email can stop only itself.
"""

from typing import Any

from joserfc import jwt as jose_jwt
from joserfc.errors import JoseError
from joserfc.jwk import OctKey

from app.config import settings


def _link_key() -> OctKey:
    return OctKey.import_key(settings.secret_key.encode())


def sign_link(scope: str, subject: str) -> str:
    """A token that names `subject` inside `scope`."""
    payload = {"sub": subject, "scope": scope}
    token: str = jose_jwt.encode({"alg": settings.algorithm}, payload, _link_key())
    return token


def read_link(scope: str, token: str) -> str | None:
    """The subject of a valid token of `scope`, else None. Never raises."""
    try:
        claims: Any = jose_jwt.decode(
            token, _link_key(), algorithms=[settings.algorithm]
        ).claims
    except (JoseError, ValueError):
        return None
    if claims.get("scope") != scope:
        return None
    sub = claims.get("sub")
    return sub if isinstance(sub, str) else None
