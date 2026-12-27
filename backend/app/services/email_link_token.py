"""
Module:   email_link_token
Purpose:  Signed, scope-bound tokens for links in emails (an unsubscribe link,
          and anything like it), our page's address that carries one, and the
          headers of a mail client's own «unsubscribe» button. Stateless, so
          the link needs no DB column.
Touches:  nothing; SECRET_KEY only.
Does NOT: expire. An unsubscribe link must keep working months later.
Related:  services/weekly_owner_summary.py, holiday_campaigns.py,
          owner_email_prefs.py, cart_reminder.py, order_destination_outbox.py
          and their one-click routes (the callers).
History:  MEH-4429 (creation), MEH-4467 (one copy of the address and headers).

The scope keeps a token of one list from acting on another, and the subject
is the one thing it may act on, so a forwarded email can stop only itself.
"""

from typing import Any
from urllib.parse import urlencode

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


def token_page(path: str, token: str) -> str:
    """The address of our own page at `path`, with the token quoted into it."""
    base = settings.frontend_url.rstrip("/")
    return f"{base}{path}?{urlencode({'token': token})}"


def one_click_headers(path: str, token: str) -> dict[str, str]:
    """List-Unsubscribe + RFC 8058 one-click, so a mail client can offer its
    own «unsubscribe» button. `path` is the backend route, reached through the
    frontend's /api rewrite so the header carries our own domain. It only acts
    on a POST; a GET of it lands on the same page as the link in the body."""
    return {
        "List-Unsubscribe": f"<{token_page('/api' + path, token)}>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    }
