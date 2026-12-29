# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_notice_reach
Purpose:  Did the written notice of business terms §4 reach every business:
          the admin's list of every live business and its notice, and the
          notices whose email did not arrive: such a notice is taken back, as
          if it was never sent.
Touches:  producers, users, business_billing, billing_notices (read); writes
          billing_notices: undelivered_at, bounces, sent_at, ends_on.
Does NOT: send anything, also not again (services/billing_notice.py).
Related:  app/routers/billing.py admin_billing_notices ·
          app/services/billing_notice.py check_can_be_told (who can be told) ·
          app/services/billing_mail.py (which emails came back).
History:  MEH-3180 (creation: the button was only next to businesses with a
          booking this month, and nobody looked at a bounce, 29/12/2026).
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.orm import Session, load_only

from app.models.billing import BusinessBilling
from app.models.billing_accounts import BillingNotice
from app.models.models import Producer
from app.services import billing_mail, billing_track
from app.services.billing_notice import NoOwnerEmail, NotEligible, check_can_be_told
from app.services.business_owner import verified_owners
from app.services.capabilities import TRACK_NOTICES
from app.services.producer_listing import is_business
from app.utils.clock import israel_today


def keep_undelivered(db: Session) -> int:
    """Take back every notice, summary and bill that Resend reported as not
    arrived. Runs when a notice's report comes in (routers/resend_webhook.py) and
    daily, before notices are ended. Commits; safe to run twice."""
    found = billing_mail.came_back(db, BillingNotice)
    for notice, reported in found:
        notice.undelivered_at = reported
        notice.bounces += 1
        if _still_counts(db, notice):
            continue
        # As if it was never sent: its days stop counting for every reader of
        # `ends_on`, and it can be sent again (billing_notice._claim_notice).
        notice.sent_at = None
        notice.ends_on = None
    others = billing_mail.take_back_undelivered(db)
    db.commit()
    return len(found) + others


def _still_counts(db: Session, notice: Any) -> bool:
    """An owner who approved the terms of this notice read them on the site. A
    notice that already ran out was acted on, and is not reopened here."""
    if notice.ends_on is None or notice.ends_on < israel_today():
        return True
    return notice.kind in TRACK_NOTICES and billing_track.approved_after(db, notice)


def _sent_notices(db: Session) -> dict[UUID, tuple[Any, bool]]:
    """producer_id → (last day of its first notice, None once that one was
    taken back; did the newest notice of any kind fail to arrive)."""
    at = func.coalesce(BillingNotice.sent_at, BillingNotice.undelivered_at)
    found: dict[UUID, tuple[Any, bool]] = {}
    for producer_id, kind, ends_on, missed_at in (
        db.query(
            BillingNotice.producer_id,
            BillingNotice.kind,
            BillingNotice.ends_on,
            BillingNotice.undelivered_at,
        )
        .filter(at.isnot(None), BillingNotice.producer_id.isnot(None))
        .order_by(at)
    ):
        first_ends_on, _ = found.get(producer_id, (None, False))
        if kind == "start":
            first_ends_on = ends_on
        found[producer_id] = (first_ends_on, missed_at is not None)
    return found


def _has_nobody_to_tell(producer: Any, state: str, owner: Any) -> bool:
    try:
        check_can_be_told(producer, state, owner)
    except NoOwnerEmail:
        return True
    except NotEligible:
        pass  # charging started already: nothing is left to send
    return False


def everyone(db: Session) -> list[dict[str, Any]]:
    """Every live business: the ones to look at first (an email that did not
    arrive, then the ones not told yet), by name."""
    sent = _sent_notices(db)
    owners = verified_owners(db)
    not_reached = billing_mail.businesses_not_reached(db)
    rows: list[dict[str, Any]] = []
    shown: Any = (Producer.name, Producer.status, Producer.kind, Producer.is_test)
    businesses = (
        db.query(Producer, BusinessBilling.state)
        .outerjoin(BusinessBilling, BusinessBilling.producer_id == Producer.id)
        .filter(is_business())
        .options(load_only(*shown))
        .order_by(Producer.name, Producer.id)
    )
    for producer, state in businesses:
        state = state or "launch"
        ends_on, undelivered = sent.get(producer.id, (None, False))
        rows.append(
            {
                "producer_id": producer.id,
                "name": producer.name,
                "billing_state": state,
                "notice_ends_on": ends_on,
                "undelivered": undelivered or producer.id in not_reached,
                "no_owner": ends_on is None
                and _has_nobody_to_tell(producer, state, owners.get(producer.id)),
            }
        )
    rows.sort(key=lambda r: (not r["undelivered"], r["notice_ends_on"] is not None))
    return rows
