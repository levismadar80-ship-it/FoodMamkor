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

from app.auth import require_admin, require_producer, require_verified_producer
from app.database import get_db
from app.limits import enforce_cap
from app.models import User
from app.models.producer_faqs import ProducerFaq
from app.rate_limit import limiter
from app.services.ai_helper_limits import _business_key
from app.schemas.producer_faqs import (
    FaqConflictOut,
    ProducerFaqEditIn,
    ProducerFaqNewIn,
    ProducerFaqOut,
    SiteFaqsOut,
)
from app.services import (
    create_once,
    chat_business_context,
    faq_page_check,
    faq_site_import,
    product_order_menu,
)
from app.services.product_lead_days import site_order_page
from app.services.producer_faqs import (
    confirm_faq,
    faqs_of,
    faqs_query,
    stale_query,
)
from app.services.producer_faq_writes import (
    _NOT_FOUND,
    add_faq,
    check_faq_texts,
    edit_faq,
    faq_business,
    own_faq,
)

router = APIRouter(tags=["producer-faqs"])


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
    once = create_once.look(request, db, ProducerFaq, producer.id)
    if once.saved is not None:
        return once.saved
    # MEH-3022: the cap before the AI call, so a full business spends nothing.
    enforce_cap(faqs_query(db, producer.id).count(), "faqs")
    check_faq_texts(background_tasks, producer, user, data)
    with once.naming(db):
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


def _mark_faq_owner(
    request: Request, user: User = Depends(require_verified_producer)
) -> User:
    # REUSES: routers/product_describe.py — a paid AI call is capped per
    # business, not only per address (tests/test_ai_daily_caps.py).
    request.state.ai_key = f"faq-check:{user.producer_id or user.id}"
    return user


@router.post("/producers/me/faqs/check", response_model=list[FaqConflictOut])
@limiter.limit("20/hour")
@limiter.limit("30/day", key_func=_business_key)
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
            **(site_order_page(db, producer.id) if takes else {}),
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
