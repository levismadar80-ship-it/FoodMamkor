"""
Module:   kashrut_status
Purpose:  «בלי תעודת כשרות» (MEH-4476): the owner's own statement that her
          business has no kashrut certificate, and the three answers the chat
          and the AI apps give about a business: a verified certificate, no
          certificate (she said so), or unknown.
Touches:  producers (read: kashrut_none_declared_at, kashrut_verified_at,
          kashrut_expires_at; write kashrut_none_declared_at, owner only,
          through set_no_certificate).
Does NOT: show anything on the business page (Sapir 08/12: no tag), or let
          anyone but the owner say it: admin, drafts and imports never write
          the column. A verified certificate always wins, and approving one
          clears the statement (services/kashrut_grant.py).
Related:  app/services/producer_listing.py (_kosher_condition, the verified
          rule), app/routers/producer_me_review.py (PUT /kashrut-none),
          frontend/lib/filter-taxonomy.js (no_kashrut_certificate axis).
History:  MEH-4476 (creation; Sapir 08/12/2026, option 2 of the kashrut
          mockup, wording «בלי תעודת כשרות»).
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal

from sqlalchemy import ColumnElement, and_

from app.models import Producer
from app.utils.clock import utc_now

KashrutStatus = Literal["certified", "no_certificate"]


def kashrut_current(verified_at: datetime | None, expires_at: datetime | None) -> bool:
    """Verified and not expired: the Python twin of _kosher_condition(True)
    (naive UTC, like the columns; an aware value is converted first)."""
    if verified_at is None:
        return False
    if expires_at is not None and expires_at.tzinfo is not None:
        expires_at = expires_at.astimezone(timezone.utc).replace(tzinfo=None)
    return expires_at is None or expires_at > utc_now()


def kashrut_status(
    declared_at: datetime | None,
    verified_at: datetime | None,
    expires_at: datetime | None,
) -> KashrutStatus | None:
    """certified · no_certificate · None (unknown: she never said)."""
    if kashrut_current(verified_at, expires_at):
        return "certified"
    if declared_at is not None:
        return "no_certificate"
    return None


def no_certificate_condition() -> ColumnElement[bool]:
    """?no_kashrut_certificate=true: she said so, and no current certificate."""
    from app.services.producer_listing import _kosher_condition

    return and_(
        Producer.kashrut_none_declared_at.isnot(None),
        _kosher_condition(False),
    )


def apply_no_kashrut_certificate(
    q: Any, count_q: Any, filters: dict[str, Any]
) -> tuple[Any, Any]:
    """Both queries unchanged unless ?no_kashrut_certificate=true. Only `true`
    is offered: «not said» is not «has a certificate»."""
    if not filters.get("no_kashrut_certificate"):
        return q, count_q
    cond = no_certificate_condition()
    return q.filter(cond), count_q.filter(cond)


def set_no_certificate(producer: Producer, declared: bool) -> None:
    """The owner's switch. Saying it again keeps the first date."""
    if declared:
        if producer.kashrut_none_declared_at is None:
            producer.kashrut_none_declared_at = utc_now()
    else:
        producer.kashrut_none_declared_at = None  # type: ignore[assignment]
