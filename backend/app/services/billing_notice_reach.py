# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_notice_reach
Purpose:  Did the written notice of business terms §4 reach every business:
          the admin's list of every live business and its notice.
Touches:  producers, users, business_billing, billing_notices (read only).
Does NOT: send anything (services/billing_notice.py), or know whether the
          email arrived.
Related:  app/routers/billing.py admin_billing_notices ·
          app/services/billing_notice.py check_can_be_told (who can be told).
History:  MEH-3180 (creation: the button was only next to businesses with a
          booking this month, 29/12/2026).
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy.orm import Session, load_only

from app.models.billing import BusinessBilling
from app.models.billing_accounts import BillingNotice
from app.models.models import Producer
from app.services.billing_notice import NoOwnerEmail, NotEligible, check_can_be_told
from app.services.business_owner import verified_owners
from app.services.producer_listing import is_business


def _first_notices(db: Session) -> dict[UUID, Any]:
    """producer_id → the last day of its first notice."""
    sent = db.query(BillingNotice.producer_id, BillingNotice.ends_on).filter(
        BillingNotice.kind == "start",
        BillingNotice.sent_at.isnot(None),
        BillingNotice.producer_id.isnot(None),
    )
    return {row.producer_id: row.ends_on for row in sent}


def _has_nobody_to_tell(producer: Any, state: str, owner: Any) -> bool:
    try:
        check_can_be_told(producer, state, owner)
    except NoOwnerEmail:
        return True
    except NotEligible:
        pass  # charging started already: nothing is left to send
    return False


def everyone(db: Session) -> list[dict[str, Any]]:
    """Every live business: the ones not told yet first, by name."""
    sent = _first_notices(db)
    owners = verified_owners(db)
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
        ends_on = sent.get(producer.id)
        rows.append(
            {
                "producer_id": producer.id,
                "name": producer.name,
                "billing_state": state,
                "notice_ends_on": ends_on,
                "no_owner": ends_on is None
                and _has_nobody_to_tell(producer, state, owners.get(producer.id)),
            }
        )
    rows.sort(key=lambda r: r["notice_ends_on"] is not None)
    return rows
