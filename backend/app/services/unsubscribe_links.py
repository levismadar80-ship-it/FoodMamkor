# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   unsubscribe_links
Purpose:  The signed unsubscribe link of a mail, and what a press on it does.
Does NOT: hold a route; routers/marketing.py does.
Related:  backend/app/routers/marketing.py.
History:  Moved out of routers/marketing.py, unchanged, because other files use it too (MEH-4467).
"""

from fastapi import BackgroundTasks
from sqlalchemy.orm import Session

from app.services.email_link_token import read_link, sign_link
from app.services.newsletter_consents import end_subscription
from app.services.newsletter_sync import sync_unsubscribe
from app.services.signup_race import canonical_email

# ============================================================
# NEWSLETTER UNSUBSCRIBE TOKEN (MEH-1330)
# ============================================================
# Stateless signed token so the unsubscribe link needs no DB column and never
# puts a raw (forgeable) email in a GET URL. Reuses the existing joserfc/JWT
# util + SECRET_KEY (same key derivation as app/auth.py:_jwt_key) — no new
# dependency. Scope-namespaced so an access/refresh token can't unsubscribe,
# and vice-versa. No `exp`: unsubscribe links must keep working months later
# (compliance) — the token only ever authorizes removing its own address.
_UNSUBSCRIBE_SCOPE = "newsletter_unsubscribe"


def create_unsubscribe_token(email: str) -> str:
    return sign_link(_UNSUBSCRIBE_SCOPE, email)


def decode_unsubscribe_token(token: str) -> str | None:
    """Return the subscriber email for a valid unsubscribe token, else None.

    Never raises — mirrors app/auth.py:decode_refresh_token. Any failure
    (bad signature, wrong/absent scope, malformed) resolves to None so the
    endpoint returns a calm error state instead of a 500.
    """
    return read_link(_UNSUBSCRIBE_SCOPE, token) or None


def end_by_token(db: Session, token: str, background_tasks: BackgroundTasks) -> bool:
    """Take the address the token names off the list, here and at Resend.
    False = a bad token. Used by the page's POST below and by the mail
    client's own button (routers/newsletter_one_click.py)."""
    email = decode_unsubscribe_token(token)
    if not email:
        return False
    address = canonical_email(email)
    end_subscription(db, address)
    db.commit()
    background_tasks.add_task(sync_unsubscribe, address)
    return True
