"""
Module:   producer_name_requests
Purpose:  The re-moderated route for changing a business name. A name the AI
          approves is on the site at once; any other waits, the public name
          holds still, and an admin approves or rejects.
Touches:  producer_name_change_requests (read/write), producers.name (write,
          ONLY for a name the AI approved or inside an admin approval),
          Anthropic (one call per request), the admin morning digest. Emails
          the owner the admin's decision.
Does NOT: expose `name` on the owner's ordinary edit path. That was removed in
          MEH-1851 and stays removed — see producer_me.py
          `_PRODUCER_WRITABLE_FIELDS`. Nothing here re-opens it.
Related:  app/routers/category_requests.py (the request/review idiom this
          mirrors), app/models/models.py `ProducerNameChangeRequest`.
History:  MEH-1872 (creation) — reopens the gap MEH-1851 left when it closed
          the unmoderated setattr path. 30/12/2026: Sapir chose that a name
          the AI approves goes up at once, except for a business with a
          verified badge.
"""

import logging
from collections.abc import Iterable
from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.auth import get_current_user, require_admin
from app.config import settings
from app.database import get_db
from app.limits import enforce_cap
from app.models.models import Producer, ProducerNameChangeRequest, User
from app.rate_limit import limiter
from app.schemas.group_buys_requests import NameTakenByOut
from app.schemas.schemas import (
    ProducerNameChangeRequestCreate,
    ProducerNameChangeRequestOut,
    ProducerNameChangeRequestOwnerOut,
    ProducerNameChangeRequestUpdate,
)
from app.services import admin_digest
from app.services.approved_edit_moderation import name_reads_as_same_business
from app.services.auth_notifications import _sanitize_wa_param
from app.services.cert_badges import attach_cert_badges
from app.services.content_notifications import (
    notify_name_approved,
    notify_name_rejected,
)
from app.services.business_owner import owner_email
from app.services.kashrut_claim_words import kashrut_gated, text_claims
from app.services.producer_duplicates import name_key, names_are_close
from app.services.producer_listing import is_live_owner_row
from app.services.submission_gate import is_host_page
from app.services.producer_queries import get_producer_or_404
from app.utils.clock import utc_now

log = logging.getLogger(__name__)
router = APIRouter(tags=["producer-name-requests"])


def _own_producer(user: User, db: Session) -> Producer:
    """The caller's own producer, or 403. Never trusts an id from the body."""
    producer_id = getattr(user, "producer_id", None)
    if producer_id is None:
        raise HTTPException(status_code=403, detail="אין בית עסק משויך לחשבון")
    return get_producer_or_404(db, producer_id)


def _refuse_if_not_open(db: Session, producer: Producer, requested: str) -> None:
    if requested == (producer.name or "").strip():
        raise HTTPException(status_code=400, detail="השם המבוקש זהה לשם הנוכחי")

    # One open request at a time. Without this an owner can queue several and
    # the admin approves them in an order nobody chose — and the audit trail
    # stops saying which change was actually wanted.
    existing = (
        db.query(ProducerNameChangeRequest)
        .filter(
            ProducerNameChangeRequest.producer_id == producer.id,
            ProducerNameChangeRequest.status == "pending",
        )
        .first()
    )
    if existing:
        raise HTTPException(
            status_code=409, detail="כבר קיימת בקשת שינוי שם שממתינה לאישור"
        )
    enforce_cap(
        db.query(ProducerNameChangeRequest)
        .filter(ProducerNameChangeRequest.producer_id == producer.id)
        .count(),
        "name_changes",
    )


def _needs_a_person(db: Session, producer: Producer, requested: str) -> bool:
    """What no AI answer can settle. A page that is not up is read whole by the
    admin. A checked document (the verified badge, any certificate badge) names
    the business, so its name does not move without her. A name that says
    «כשר», or that another business has or nearly has, is hers too."""
    if producer.status != "approved" or producer.verified_at is not None:
        return True
    attach_cert_badges([producer], db)
    certified = producer.cert_badges or producer.kashrut_supervision
    if certified or not kashrut_gated(producer) or text_claims(requested):
        return True
    others = db.query(Producer.name).filter(Producer.id != producer.id)
    return any(names_are_close(name, requested) for (name,) in others)


def _one_name_at_a_time(db: Session) -> None:
    """Until this transaction ends no other request moves a name, so two
    businesses asking for one name at the same moment cannot both get it."""
    # REUSES: backend/app/services/admin_create_duplicates.py — xact advisory lock.
    if db.get_bind().dialect.name == "postgresql":
        db.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:k, 0))"),
            {"k": "producer-name-change"},
        )


def _with_taken_by(
    db: Session, rows: Iterable[ProducerNameChangeRequest]
) -> list[ProducerNameChangeRequestOut]:
    """Each waiting request says which other businesses have that name or one
    close to it. One query for the whole queue."""
    out = [ProducerNameChangeRequestOut.model_validate(r) for r in rows]
    if not any(r.status == "pending" for r in out):
        return out
    businesses: list[Any] = db.query(Producer.id, Producer.name, Producer.status).all()
    for r in out:
        if r.status != "pending":
            continue
        key = name_key(r.requested_name)
        r.taken_by = sorted(
            (
                NameTakenByOut(
                    id=b.id, name=b.name, status=b.status, same=name_key(b.name) == key
                )
                for b in businesses
                if b.id != r.producer_id and names_are_close(b.name, r.requested_name)
            ),
            key=lambda t: (not t.same, t.name),
        )
    return out


def _publish_name(
    db: Session, producer: Producer, row: ProducerNameChangeRequest
) -> None:
    """The AI approved it: the name moves now, in the caller's transaction,
    with one line in the admin's morning email (wording: Sapir 30/12/2026)."""
    row.status = "approved"  # type: ignore[assignment]  # status is a Column() string; "approved" is one of its states
    row.reviewed_at = utc_now()  # type: ignore[assignment]  # reviewed_at is a Column() datetime; mypy types the field as Column[datetime]
    producer.name = row.requested_name
    if not is_live_owner_row(producer):  # a test business
        return
    edit = f"{settings.frontend_url.rstrip('/')}/admin/producers/{producer.id}/edit"
    old, new = (
        _sanitize_wa_param(str(n)) for n in (row.current_name, row.requested_name)
    )
    admin_digest.defer_in(
        db, admin_digest.AUTO, f"שם חדש: {old} נקראת עכשיו {new}. לשינוי: {edit}"
    )


@router.post(
    "/producers/me/name-change-requests",
    response_model=ProducerNameChangeRequestOwnerOut,
    status_code=201,
)
@limiter.limit("5/hour")
def request_name_change(
    request: Request,
    body: ProducerNameChangeRequestCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProducerNameChangeRequestOwnerOut | ProducerNameChangeRequest:
    """Change the business name. `status` in the answer says which: `approved`
    means the new name is on the site now, `pending` means it waits for an
    admin and the public name did not move."""
    producer = _own_producer(user, db)
    requested = body.requested_name.strip()
    _refuse_if_not_open(db, producer, requested)
    seen = (producer.name, producer.description, producer.short_description)
    ai_approved = not _needs_a_person(
        db, producer, requested
    ) and name_reads_as_same_business(producer, requested)

    # The AI call takes seconds: read the business again under a lock, so a
    # badge, a pause or another change made meanwhile still counts. A yes given
    # against words that are no longer hers is not a yes for this name.
    db.refresh(producer, with_for_update=True)
    ai_approved = ai_approved and seen == (
        producer.name,
        producer.description,
        producer.short_description,
    )
    _refuse_if_not_open(db, producer, requested)

    row = ProducerNameChangeRequest(
        producer_id=producer.id,
        current_name=producer.name,
        requested_name=requested,
        reason=body.reason,
        status="pending",
    )
    db.add(row)
    if ai_approved:
        _one_name_at_a_time(db)
    if ai_approved and not _needs_a_person(db, producer, requested):
        _publish_name(db, producer, row)
    db.commit()
    db.refresh(row)
    return row


@router.get(
    "/producers/me/name-change-requests",
    response_model=list[ProducerNameChangeRequestOwnerOut],
)
@limiter.limit("60/minute")
def list_own_name_change_requests(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ProducerNameChangeRequestOwnerOut] | list[ProducerNameChangeRequest]:
    """The owner's own history — so she can see a request is still pending."""
    producer = _own_producer(user, db)
    return (
        db.query(ProducerNameChangeRequest)
        .filter(ProducerNameChangeRequest.producer_id == producer.id)
        .order_by(ProducerNameChangeRequest.created_at.desc())
        .all()
    )


@router.get(
    "/admin/name-change-requests",
    response_model=list[ProducerNameChangeRequestOut],
)
@limiter.limit("60/minute")
def list_name_change_requests(
    request: Request,
    status: str = "pending",
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
) -> list[ProducerNameChangeRequestOut]:
    """The admin queue. Old and new name travel together on every row, with the
    businesses that already have the new one."""
    return _with_taken_by(
        db,
        db.query(ProducerNameChangeRequest)
        .filter(ProducerNameChangeRequest.status == status)
        .order_by(ProducerNameChangeRequest.created_at.asc())
        .all(),
    )


def _mail_decision(
    background_tasks: BackgroundTasks,
    db: Session,
    row: ProducerNameChangeRequest,
    reason: str | None,
) -> None:
    """MEH-4467: the form promises «נשלח עדכון כשהשם החדש יאושר», and nothing
    was sent. After the commit: a mail problem never undoes the decision, and
    never answers 500 for one that is saved (a retry would get a 409)."""
    try:
        _queue_decision_mail(background_tasks, db, row, reason)
    except Exception:  # the decision is already saved
        log.exception("[NAME-CHANGE] decision mail not queued: %s", row.id)


def _queue_decision_mail(
    background_tasks: BackgroundTasks,
    db: Session,
    row: ProducerNameChangeRequest,
    reason: str | None,
) -> None:
    producer = db.get(Producer, row.producer_id)
    email = owner_email(db, row.producer_id)
    if producer is None or not email:
        return
    name = str(row.requested_name)
    test_cause = bool(producer.is_test)
    if row.status == "rejected":
        background_tasks.add_task(
            notify_name_rejected, email, name, reason, test_cause=test_cause
        )
        return
    public = producer.status == "approved" and producer.slug
    background_tasks.add_task(
        notify_name_approved,
        email,
        name,
        f"/p/{producer.slug}" if public else None,
        host_page=is_host_page(producer),
        test_cause=test_cause,
    )


@router.patch(
    "/admin/name-change-requests/{request_id}",
    response_model=ProducerNameChangeRequestOut,
)
@limiter.limit("60/minute")
def review_name_change_request(  # noqa: PLR0913 — FastAPI-injected args
    request: Request,
    request_id: UUID,
    body: ProducerNameChangeRequestUpdate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
) -> ProducerNameChangeRequestOut | ProducerNameChangeRequest:
    """Approve (the name moves) or reject (it does not). With `_publish_name`,
    the only writers of `producers.name` outside the admin producer form."""
    # Locked: of two decisions at once the second is told it was decided.
    row = db.get(ProducerNameChangeRequest, request_id, with_for_update=True)
    if not row:
        raise HTTPException(status_code=404, detail="בקשה לא נמצאה")
    if row.status != "pending":
        # Re-reviewing a decided request would move the public name a second
        # time from a decision already taken.
        raise HTTPException(status_code=409, detail="הבקשה כבר נסקרה")

    if body.status == "approved":
        _one_name_at_a_time(db)
        producer = get_producer_or_404(db, row.producer_id)
        producer.name = row.requested_name

    row.status = body.status  # type: ignore[assignment]
    if body.status == "rejected" and body.reason_for_business:
        # Kept with the decision, so the team can see later what it told her.
        row.admin_notes = body.reason_for_business  # type: ignore[assignment]
    row.reviewed_at = utc_now()  # type: ignore[assignment]
    db.commit()
    db.refresh(row)
    _mail_decision(background_tasks, db, row, body.reason_for_business)
    return row
