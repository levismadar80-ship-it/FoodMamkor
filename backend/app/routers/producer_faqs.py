# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3506 PR)
"""
Module:   producer_faqs (router)
Purpose:  A business writes, edits and deletes the questions and answers on
          its page (MEH-3506); the admin lists and deletes them for any
          business. Also tells the owner which answer contradicts her page.
Touches:  DB table producer_faqs; Claude Haiku through
          services/approved_edit_moderation (ITEM_CHECKS["faq"]) and
          services/faq_page_check; the business's own website through
          services/faq_site_import (read only when she asks).
Does NOT: serve them: they ride on the business payload and the owner profile
          (`faqs`, services/producer_faqs.py), and on the chat's facts.
Related:  app/routers/producer_posts.py (the same contract: cap → AI check →
          row lock → write; REJECTED → 422, FLAGGED → saved + one admin line).
History:  MEH-3506 (creation).
"""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from sqlalchemy.orm import Session

import app.services.approved_edit_moderation as moderation
from app.api_errors import api_error_detail
from app.auth import require_admin, require_producer, require_verified_producer
from app.database import get_db
from app.limits import enforce_cap
from app.models import Producer, User
from app.models.producer_faqs import ProducerFaq
from app.rate_limit import get_real_client_ip, limiter
from app.schemas.producer_faqs import (
    FaqConflictOut,
    ProducerFaqEditIn,
    ProducerFaqIn,
    ProducerFaqNewIn,
    ProducerFaqOut,
    SiteFaqsOut,
)
from app.services import (
    chat_business_context,
    faq_page_check,
    faq_site_import,
    order_places,
    product_order_menu,
    unanswered_topics,
)
from app.services.edit_conflict import FAQ_LINKED, merge_row_edit  # MEH-3625
from app.services.producer_faqs import (
    confirm_faq,
    faqs_of,
    faqs_query,
    stale_query,
)
from app.services.producer_owner_update import _test_cause  # MEH-2952, one owner

router = APIRouter(tags=["producer-faqs"])

# MEH-1943: the copy lives in messages/*.json under error.api.<code>.
_NO_BUSINESS = api_error_detail("faq_no_business", "לחשבון הזה לא מקושר בית עסק")
_NOT_FOUND = api_error_detail("faq_not_found", "השאלה כבר נמחקה. רעננו את הדף.")
_ORGANIZER = api_error_detail("faq_organizer", "שאלות ותשובות זמינות לבתי עסק בלבד.")


def faq_business(db: Session, user: User) -> Producer:
    producer = (
        db.query(Producer).filter(Producer.id == user.producer_id).first()
        if user.producer_id
        else None
    )
    if producer is None:
        raise HTTPException(status_code=403, detail=_NO_BUSINESS)
    # T10 (docs/business-types.md): an event organizer has no business page.
    if producer.kind == "organizer":
        raise HTTPException(status_code=403, detail=_ORGANIZER)
    return producer


def own_faq(
    db: Session, producer: Producer, faq_id: UUID, *, lock: bool = False
) -> ProducerFaq:
    query = db.query(ProducerFaq).filter(ProducerFaq.id == faq_id)
    if lock:
        query = query.populate_existing().with_for_update()
    row = query.first()
    # IDOR: another business's row answers exactly like a missing one.
    if row is None or row.producer_id != producer.id:
        raise HTTPException(status_code=404, detail=_NOT_FOUND)
    return row


def check_faq_texts(
    background_tasks: BackgroundTasks,
    producer: Producer,
    user: User,
    data: ProducerFaqIn,
) -> None:
    """MEH-4184 contract, before anything is written: REJECTED → 422, FLAGGED →
    saved and one line in the admin digest, fail-open → saved. Both texts go
    together, also on an edit: «כן» instead of «לא» says nothing alone.
    A business not approved yet is checked too, because its answers go public
    the moment it is approved. There a FLAGGED text sends no line; the admin
    reads the answers on the edit page before approving."""
    fields, surface, label = moderation.ITEM_CHECKS["faq"]
    texts = moderation.changed_texts(None, data.model_dump(), fields)
    if moderation.check_or_reject(texts, surface) == "FLAGGED":
        # fire_content_edit itself skips a business that is not approved.
        moderation.fire_content_edit(
            background_tasks, producer, [label], True, _test_cause(producer, user)
        )


def add_faq(db: Session, producer: Producer, data: ProducerFaqNewIn) -> ProducerFaq:
    """Save a new pair whose texts were already checked. The cap is asked under
    a row lock, so two parallel saves cannot both pass it; the lock is taken
    after the AI call, so it is not held while that runs. The owner's AI tools
    save through here too (services/mcp_owner_page_content.py)."""
    db.query(Producer).filter(Producer.id == producer.id).with_for_update().first()
    enforce_cap(faqs_query(db, producer.id).count(), "faqs")
    row = ProducerFaq(
        producer_id=producer.id, question=data.question, answer=data.answer
    )
    db.add(row)
    if data.topic:
        unanswered_topics.clear_topic(db, producer.id, data.topic)
    db.commit()
    db.refresh(row)
    return row


def edit_faq(
    db: Session, producer: Producer, faq_id: UUID, data: ProducerFaqEditIn
) -> ProducerFaq:
    """Save an edit whose texts were already checked."""
    # Read again: an admin may have deleted it while the AI check ran.
    row = own_faq(db, producer, faq_id, lock=True)
    data = merge_row_edit(db, row, data, ProducerFaqOut, linked=FAQ_LINKED)
    # What another window changed and this form did not is left out: it stays.
    for field in data.model_fields_set - {"seen"}:
        setattr(row, field, getattr(data, field))
    db.commit()
    db.refresh(row)
    return row


@router.post("/producers/me/faqs", response_model=ProducerFaqOut, status_code=201)
@limiter.limit("30/hour")
def create_my_faq(
    request: Request,  # required by slowapi
    data: ProducerFaqNewIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_verified_producer),
    db: Session = Depends(get_db),
) -> ProducerFaq:
    producer = faq_business(db, user)
    # MEH-3022: the cap before the AI call, so a full business spends nothing.
    enforce_cap(faqs_query(db, producer.id).count(), "faqs")
    check_faq_texts(background_tasks, producer, user, data)
    return add_faq(db, producer, data)


@router.put("/producers/me/faqs/{faq_id}", response_model=ProducerFaqOut)
@limiter.limit("60/hour")
def update_my_faq(  # noqa: PLR0913 — FastAPI injects each argument
    request: Request,  # required by slowapi
    faq_id: UUID,
    data: ProducerFaqEditIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_verified_producer),
    db: Session = Depends(get_db),
) -> ProducerFaq:
    producer = faq_business(db, user)
    row = own_faq(db, producer, faq_id)
    if row.question == data.question and row.answer == data.answer:
        # Nothing changed: no AI call. Saving it as it is says it is still
        # right, so an old one stops being asked about.
        if stale_query(db, producer.id).filter(ProducerFaq.id == row.id).count():
            confirm_faq(db, producer.id, faq_id)
            db.refresh(row)
        return row
    check_faq_texts(background_tasks, producer, user, data)
    return edit_faq(db, producer, faq_id, data)


@router.post("/producers/me/faqs/{faq_id}/confirm", response_model=None)
@limiter.limit("60/hour")
def confirm_my_faq(
    request: Request,  # required by slowapi
    faq_id: UUID,
    user: User = Depends(require_verified_producer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """«כן, עדיין נכונה» on an old answer: the text stays, its date moves."""
    producer = faq_business(db, user)
    if not confirm_faq(db, producer.id, faq_id):
        raise HTTPException(status_code=404, detail=_NOT_FOUND)
    return {"detail": "confirmed"}


def _faq_check_key(request: Request) -> str:
    key = getattr(request.state, "ai_key", None)
    return key or get_real_client_ip(request)


def _mark_faq_owner(
    request: Request, user: User = Depends(require_verified_producer)
) -> User:
    # REUSES: routers/product_describe.py — a paid AI call is capped per
    # business, not only per address (tests/test_ai_daily_caps.py).
    request.state.ai_key = f"faq-check:{user.producer_id or user.id}"
    return user


@router.post("/producers/me/faqs/check", response_model=list[FaqConflictOut])
@limiter.limit("20/hour")
@limiter.limit("30/day", key_func=_faq_check_key)
def check_my_faqs(
    request: Request,  # required by slowapi
    user: User = Depends(_mark_faq_owner),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    """Her own answers that contradict her page. Reads only; an AI that is off
    or failing answers an empty list."""
    producer = faq_business(db, user)
    faqs = faqs_of(db, producer.id)
    if not faqs:
        return []
    takes = product_order_menu.takes_site_orders(db, producer)
    page = faq_page_check.page_facts(
        chat_business_context.facts(
            producer,
            "",
            takes_site_orders=takes,
            point_days=order_places.point_days(db, producer.id) if takes else None,
        ),
        producer,
    )
    # MEH-3481: no pooled connection is held through the model call.
    db.rollback()
    return faq_page_check.conflicts(faqs, page)


@router.post("/producers/me/faqs/from-site", response_model=SiteFaqsOut)
@limiter.limit("6/hour;20/day")  # each is up to two outside fetches
def faqs_from_my_site(
    request: Request,  # required by slowapi
    user: User = Depends(require_verified_producer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """The questions and answers on the business's own website, for her to look
    over. Saves nothing. The address is the one on her page, never the body's."""
    producer = faq_business(db, user)
    website: Any = producer.website  # typed as a Column without the mypy plugin
    existing = [row.question for row in faqs_query(db, producer.id)]
    # MEH-3481: no pooled connection is held through the outside fetch.
    db.rollback()
    status, items = faq_site_import.from_site(website, existing)
    return {"status": status, "items": items}


@router.delete("/producers/me/faqs/{faq_id}", response_model=None)
@limiter.limit("60/hour")
def delete_my_faq(
    request: Request,  # required by slowapi
    faq_id: UUID,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    producer = faq_business(db, user)
    db.delete(own_faq(db, producer, faq_id))
    db.commit()
    return {"detail": "deleted"}


# ---------- Admin: take an answer down on any business ----------


@router.get("/admin/producers/{producer_id}/faqs", response_model=list[ProducerFaqOut])
def admin_list_faqs(
    producer_id: UUID,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[ProducerFaq]:
    return list(faqs_query(db, producer_id))


@router.delete("/admin/producers/{producer_id}/faqs/{faq_id}", response_model=None)
def admin_delete_faq(
    producer_id: UUID,
    faq_id: UUID,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    row = (
        db.query(ProducerFaq)
        .filter(ProducerFaq.id == faq_id, ProducerFaq.producer_id == producer_id)
        .first()
    )
    if row is None:
        raise HTTPException(status_code=404, detail=_NOT_FOUND)
    db.delete(row)
    db.commit()
    return {"detail": "deleted"}
