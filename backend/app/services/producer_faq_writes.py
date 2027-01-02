# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   producer_faq_writes
Purpose:  Add, change and find a business's questions and answers.
Does NOT: hold a route; routers/producer_faqs.py does.
Related:  backend/app/routers/producer_faqs.py.
History:  Moved out of routers/producer_faqs.py, unchanged, because other files use it too (MEH-4467).
"""

from uuid import UUID

from fastapi import BackgroundTasks, HTTPException
from sqlalchemy.orm import Session

import app.services.approved_edit_moderation as moderation
from app.api_errors import api_error_detail
from app.limits import enforce_cap
from app.models import Producer, User
from app.models.producer_faqs import ProducerFaq
from app.schemas.producer_faqs import (
    ProducerFaqEditIn,
    ProducerFaqIn,
    ProducerFaqNewIn,
    ProducerFaqOut,
)
from app.services import unanswered_topics
from app.services.edit_conflict import FAQ_LINKED, merge_row_edit
from app.services.producer_faqs import faqs_query
from app.services.producer_owner_update import _test_cause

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
    the moment it is approved. A FLAGGED text sends its line there too."""
    fields, surface, label = moderation.ITEM_CHECKS["faq"]
    texts = moderation.changed_texts(None, data.model_dump(), fields)
    if moderation.check_or_reject(texts, surface) == "FLAGGED":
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
