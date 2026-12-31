# guard-ok: new module, passes mypy --strict; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   review_request_stop
Purpose:  The way out of the «איך היה?» email, from every business at once
          (Sapir 31/12/2026): the link and headers it carries, and who used it.
Touches:  review_request_stops.
Does NOT: send, or stop anything else: order updates still arrive, and she can
          still write a review. Does NOT turn it back on.
Related:  product_order_outbox.py (asks before sending) ·
          routers/review_request_unsubscribe.py (the link's routes) ·
          email_stops.py (the count) · users_me.py and user_deletion.py (the
          stop follows an address change and goes with the account).
History:  MEH-4069 (creation)
"""

from datetime import datetime
from typing import cast

from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.models.engagement import ReviewRequestStop
from app.services import email_link_token
from app.services.signup_race import canonical_email

UNSUBSCRIBE_SCOPE = "review_request_unsubscribe"
UNSUBSCRIBE_PATH = "/unsubscribe/review-requests"
ONE_CLICK_PATH = "/review-requests/unsubscribe/one-click"


def stop_token(address: str) -> str:
    return email_link_token.sign_link(UNSUBSCRIBE_SCOPE, canonical_email(address))


def stop_url(address: str, language_prefix: str) -> str:
    return email_link_token.token_page(
        language_prefix + UNSUBSCRIBE_PATH, stop_token(address)
    )


def stop_headers(address: str) -> dict[str, str]:
    return email_link_token.one_click_headers(ONE_CLICK_PATH, stop_token(address))


def is_stopped(db: Session, address: str) -> bool:
    return (
        db.query(ReviewRequestStop.email)
        .filter(ReviewRequestStop.email == canonical_email(address))
        .first()
        is not None
    )


def stop_by_token(db: Session, token: str) -> bool:
    """False = a bad token. Idempotent: a second press keeps the first time."""
    address = email_link_token.read_link(UNSUBSCRIBE_SCOPE, token)
    if not address:
        return False
    _add(db, address)
    db.commit()
    return True


def _add(db: Session, address: str, since: datetime | None = None) -> None:
    values: dict[str, object] = {"email": address}
    if since is not None:
        values["created_at"] = since
    db.execute(
        pg_insert(ReviewRequestStop)
        .values(**values)
        .on_conflict_do_nothing(index_elements=["email"])
    )


def follow(db: Session, old: str, new: str, *, old_is_hers: bool) -> None:
    """The account's address changed: the stop goes with it. An old address that
    was never proved may be a stranger's, so its own stop stays. Never committed."""
    row = db.get(ReviewRequestStop, canonical_email(old))
    if row is None:
        return
    _add(db, canonical_email(new), since=cast(datetime, row.created_at))
    if old_is_hers:
        db.delete(row)


def erase(db: Session, address: str) -> None:
    """The account is deleted. Never committed."""
    db.query(ReviewRequestStop).filter(ReviewRequestStop.email == address).delete(
        synchronize_session=False
    )
