# guard-ok: new module, passes mypy --strict; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   joining_still_true
Purpose:  Whether a queued email about a business's page (received, approved,
          refused, changes asked, taken off the site) is still true when its
          turn comes: the admin can change the decision while it waits.
Touches:  reads only.
Does NOT: decide who is mailed in the first place (admin_decisions.py,
          submission_confirmation.py, booking_cancellations.py).
Related:  email_still_true.py (calls these) · booking_still_true.py (its twin
          for sign-ups, bags and group buys)
History:  MEH-4467 (creation)

An email is dropped only when a later decision replaced it, and that decision
has an email of its own. Two moves have none: a page brought back from a pause
before «hidden» left (the owner hears neither «hidden» nor «back», and it is on
the site: change_notices.page_back), and an owner who answered a request for changes before its email came.
"""

from collections.abc import Callable
from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from app.models import Producer
from app.models.email_outbox import EmailOutbox
from app.services.booking_still_true import Check, _cause
from app.services.changes_reminder import owner_owes_changes


def _about_page(
    holds: Callable[[Producer, Any], bool], when_deleted: bool = False
) -> Check:
    def check(db: Session, row: Any, now: datetime) -> bool:
        if not row.about:
            return True
        page = _cause(db, row, "producer", Producer)
        if page is None:
            return when_deleted
        return holds(page, row) and not _said_again(db, row)

    return check


def _said_again(db: Session, row: Any) -> bool:
    """The same decision came twice while this one waited (approved, refused,
    approved): the newer email says it, once."""
    newer = db.query(EmailOutbox.id).filter(
        EmailOutbox.kind == row.kind,
        EmailOutbox.about == row.about,
        EmailOutbox.to_email == row.to_email,
        EmailOutbox.created_at > row.created_at,
    )
    return newer.first() is not None


def _says(row: Any, text: Any) -> bool:
    """The email carries this text whole. The admin may have written another
    one since, and that one has its own email."""
    return not text or f"{text}\n\n" in str(row.body or "")


def _still_waiting(page: Producer, row: Any) -> bool:
    return str(page.status) == "pending" and not page.requested_changes


def _changes_asked(page: Producer, row: Any) -> bool:
    # She may also have found the request on the dashboard and answered it.
    return owner_owes_changes(page) and _says(row, f"\n\n{page.requested_changes}")


def _still_refused(page: Producer, row: Any) -> bool:
    why = page.rejection_reason
    return str(page.status) == "rejected" and _says(row, why and f": {why}")


CHECKS: dict[str, Check] = {
    "submission_received": _about_page(_still_waiting),
    "producer_approved": _about_page(lambda page, row: str(page.status) == "approved"),
    "producer_changes_requested": _about_page(_changes_asked),
    "producer_rejected": _about_page(_still_refused),
    "page_back": _about_page(lambda page, row: str(page.status) == "approved"),
    "page_hidden": _about_page(
        lambda page, row: str(page.status) != "approved", when_deleted=True
    ),
}
