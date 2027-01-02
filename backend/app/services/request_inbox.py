# guard-ok: backend/pyproject.toml is edit-denied for this session; Sapir adds this file to [tool.mypy].files (MEH-4467 PR body).
"""
Module:   request_inbox
Purpose:  What people wrote to the site's team and a person answers by hand:
          the contact form, wrong details on a page, a reported review, a
          request for a new claim link, and WhatsApp messages to the site's
          number. One list for the admin screen «פניות», and the mark «נענה».
Touches:  contact_messages (insert, answered_at) and inbound_messages
          (human_replied, which the auto-reply watchdog also reads).
Does NOT: send anything: the routes still send their emails, and the admin
          answers from her own mailbox or WhatsApp. Does not store the reply
          address of a report: /privacy says it reaches us only by email.
Related:  services/admin_waiting.py (counts, morning digest) ·
          routers/admin_requests.py ·
          frontend/app/[locale]/admin/requests/page.js.
History:  MEH-4467 (creation, Sapir 29/12/2026).
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import and_, func, update
from sqlalchemy.orm import Session

from app.models.admin_ops import InboundMessage
from app.models.engagement import ContactMessage
from app.models.models import Producer
from app.schemas.admin_requests import IDS_MAX, AdminRequestOut
from app.sentry import capture_background_exception
from app.services.order_destination_verify import CODE_ALONE
from app.services.user_phone_verify import OPTOUT_KEYWORDS
from app.utils.clock import utc_now

logger = logging.getLogger(__name__)

WHATSAPP = "whatsapp"
#: ck_contact_messages_message_len
MESSAGE_MAX = 5100
#: The waiting view is a list to work through; the count says how many there are.
WAITING_LIMIT = 200
ANSWERED_LIMIT = 50
#: How far back a business's order problems are counted.
ORDER_PROBLEM_DAYS = 90

# Messages from before the screen were answered outside it, and nothing says
# which. Listing a year of them on the first morning would hide the new ones.
WHATSAPP_SINCE = datetime(2026, 12, 29, tzinfo=timezone.utc)
# Python's strip(), which the webhook uses; btrim() alone drops spaces only.
_BLANKS = "".join(c for c in map(chr, range(0x3001)) if c.isspace())
# What the webhook stores for a tap or a reaction (whatsapp_webhook._persist_message).
_NOT_WORDS = ("[button]", "[interactive]", "[reaction]", "[system]", "[unsupported]")

form_waits = and_(
    ContactMessage.source.isnot(None), ContactMessage.answered_at.is_(None)
)
_whatsapp_words = and_(
    InboundMessage.received_at >= WHATSAPP_SINCE,
    InboundMessage.body.notin_(_NOT_WORDS),
    # The site answers these itself (whatsapp_webhook._maybe_process_optout).
    func.lower(func.btrim(InboundMessage.body, _BLANKS)).notin_(
        sorted(OPTOUT_KEYWORDS)
    ),
)
whatsapp_waits = and_(_whatsapp_words, InboundMessage.human_replied.is_(False))
# A code the site confirmed by itself was not answered by a person.
_whatsapp_answered = and_(
    _whatsapp_words,
    InboundMessage.human_replied.is_(True),
    ~InboundMessage.body.regexp_match(CODE_ALONE),
)


def keep_request(
    db: Session,
    source: str,
    *,
    message: str = "",
    producer_id: Any = None,
) -> None:
    """Keep a request that used to be an email only. Fail-open: an error here
    must not fail the visitor's form. Call it LAST, after the email is on its
    way: the commit or the rollback expires every object the route holds, and
    reading one again can raise."""
    try:
        db.add(
            ContactMessage(
                name="",
                email="",
                message=message[:MESSAGE_MAX],
                source=source,
                producer_id=producer_id,
            )
        )
        db.commit()
    except Exception as exc:  # noqa: BLE001 — fail-open, the email is still sent
        db.rollback()
        capture_background_exception(exc, task="request_inbox")
        logger.error("[REQUEST INBOX] %s was not stored: %s", source, exc)


def order_problems(db: Session, producer_ids: set[Any]) -> dict[Any, int]:
    """How many messages about an order with each business reached us in the
    last ORDER_PROBLEM_DAYS. MEH-4118: a buyer writes to the business first, so
    these are only the ones it left open; eBay counts a seller the same way, by
    the cases closed without the seller (seller standards policy)."""
    if not producer_ids:
        return {}
    rows = (
        db.query(ContactMessage.producer_id, func.count(ContactMessage.id))
        .filter(
            ContactMessage.source == "contact",
            ContactMessage.producer_id.in_(producer_ids),
            ContactMessage.created_at > utc_now() - timedelta(days=ORDER_PROBLEM_DAYS),
        )
        .group_by(ContactMessage.producer_id)
    )
    return {producer_id: int(count) for producer_id, count in rows}


def order_problem_line(db: Session, producer_id: Any, name: str) -> str:
    """The admin mail's line under the name: the business, and how many wrote
    to us about it, this message too."""
    count = order_problems(db, {producer_id}).get(producer_id, 1)
    times = "" if count < 2 else f" ({count} פניות ב-{ORDER_PROBLEM_DAYS} הימים האחרונים)"
    return f"בית העסק: {' '.join(name.split())}{times}\n"


def _forms(db: Session, *, answered: bool) -> list[AdminRequestOut]:
    rows = (
        db.query(ContactMessage, Producer.name)
        .outerjoin(Producer, Producer.id == ContactMessage.producer_id)
        .filter(ContactMessage.source.isnot(None))
    )
    if answered:
        rows = rows.filter(ContactMessage.answered_at.isnot(None)).order_by(
            ContactMessage.answered_at.desc()
        )
    else:
        rows = rows.filter(form_waits).order_by(ContactMessage.created_at)
    found = rows.limit(ANSWERED_LIMIT if answered else WAITING_LIMIT).all()
    problems = order_problems(
        db, {row.producer_id for row, _ in found if row.source == "contact"} - {None}
    )
    return [
        AdminRequestOut(
            ids=[row.id],
            source=row.source,
            name=row.name,
            email=row.email,
            text=row.message,
            producer_id=row.producer_id,
            producer_name=producer_name or "",
            order_problems=problems.get(row.producer_id, 0)
            if row.source == "contact"
            else 0,
            sent_at=row.created_at,
            answered_at=row.answered_at,
        )
        for row, producer_name in found
    ]


def _chats(db: Session, *, answered: bool) -> list[AdminRequestOut]:
    """One item per phone: three messages in a row are one person waiting.
    Answered: one item per press of «נענה» (one UPDATE, so one updated_at), so
    taking it back does not reopen what was answered another day."""
    where = _whatsapp_answered if answered else whatsapp_waits
    key: tuple[Any, ...] = (InboundMessage.from_phone,)
    if answered:
        key += (InboundMessage.updated_at,)
    groups = (
        db.query(*key)
        .filter(where)
        .group_by(*key)
        .order_by(
            InboundMessage.updated_at.desc()
            if answered
            else func.min(InboundMessage.received_at)
        )
        .limit(ANSWERED_LIMIT if answered else WAITING_LIMIT)
        .subquery()
    )
    chats: dict[tuple[Any, ...], list[InboundMessage]] = {}
    for row in (
        db.query(InboundMessage)
        .join(groups, and_(*(groups.c[col.key] == col for col in key)))
        .filter(where)
        .order_by(InboundMessage.received_at)
    ):
        chat = chats.setdefault(tuple(getattr(row, c.key) for c in key), [])
        # The rest stay waiting: one press can mark only so many.
        if len(chat) < IDS_MAX:
            chat.append(row)
    return [
        AdminRequestOut(
            ids=[r.id for r in rows],
            source=WHATSAPP,
            phone=str(rows[0].from_phone),
            text="\n".join(str(r.body) for r in rows),
            sent_at=rows[0].received_at,
            answered_at=rows[0].updated_at if answered else None,
        )
        for rows in chats.values()
    ]


def listing(db: Session, *, answered: bool) -> list[AdminRequestOut]:
    """Waiting: who has waited longest is first. Answered: the latest first."""
    items = _forms(db, answered=answered) + _chats(db, answered=answered)
    if answered:
        items.sort(key=lambda i: i.answered_at or i.sent_at, reverse=True)
        return items[:ANSWERED_LIMIT]
    return sorted(items, key=lambda i: i.sent_at)


def set_answered(db: Session, source: str, ids: list[UUID], *, answered: bool) -> int:
    """Only the ids that were on the screen: a message that came in since is
    still waiting. Returns how many rows are there."""
    if source == WHATSAPP:
        change = (
            update(InboundMessage)
            .where(InboundMessage.id.in_(ids))
            .values(human_replied=answered)
        )
    else:
        change = (
            update(ContactMessage)
            .where(ContactMessage.id.in_(ids), ContactMessage.source == source)
            .values(answered_at=utc_now() if answered else None)
        )
    done = db.execute(change.execution_options(synchronize_session=False))
    db.commit()
    return int(done.rowcount)  # type: ignore[attr-defined]  # an UPDATE returns a CursorResult, which has rowcount; Session.execute is typed as the plain Result
