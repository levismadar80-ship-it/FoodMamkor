# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   producer_post_writes
Purpose:  Add and find a business's updates.
Does NOT: hold a route; routers/producer_posts.py does.
Related:  backend/app/routers/producer_posts.py.
History:  Moved out of routers/producer_posts.py, unchanged, because other files use it too (MEH-4467).
"""

from datetime import timedelta
from uuid import UUID

from fastapi import BackgroundTasks, HTTPException
from sqlalchemy.orm import Session

import app.services.approved_edit_moderation as moderation
from app.api_errors import api_error_detail
from app.limits import enforce_cap
from app.models import Producer, User
from app.models.producer_posts import ProducerPost
from app.schemas.producer_posts import ProducerPostCreate
from app.services.producer_owner_update import _test_cause
from app.services.producer_posts import (
    fire_new_post_alert,
    live_post_count,
    new_post_hold,
)
from app.utils.clock import utc_now

# MEH-1943: the copy lives in messages/*.json under error.api.<code>.
_NO_BUSINESS = api_error_detail("post_no_business", "לא נמצא עסק מקושר לחשבון")


_NOT_FOUND = api_error_detail("post_not_found", "העדכון כבר נמחק. רעננו את הרשימה.")


_ORGANIZER = api_error_detail(
    "post_organizer", "עדכונים זמינים לבתי עסק. למארגני אירועים יש את דף האירועים."
)


def posting_producer(db: Session, user: User) -> Producer:
    if not user.producer_id:
        raise HTTPException(status_code=403, detail=_NO_BUSINESS)
    producer = db.query(Producer).filter(Producer.id == user.producer_id).first()
    if producer is None:
        raise HTTPException(status_code=403, detail=_NO_BUSINESS)
    return producer


def updates_business(db: Session, user: User) -> Producer:
    """T10 (docs/business-types.md): an event organizer has no business page to
    post on; the dashboard hides the card, and the server agrees."""
    producer = posting_producer(db, user)
    if producer.kind == "organizer":
        raise HTTPException(status_code=403, detail=_ORGANIZER)
    return producer


def own_post(
    db: Session, producer: Producer, post_id: UUID, *, lock: bool = False
) -> ProducerPost:
    query = db.query(ProducerPost).filter(ProducerPost.id == post_id)
    if lock:
        query = query.populate_existing().with_for_update()
    post = query.first()
    # IDOR: another business's post answers exactly like a missing one.
    if post is None or post.producer_id != producer.id:
        raise HTTPException(status_code=404, detail=_NOT_FOUND)
    return post


def check_post_text(
    background_tasks: BackgroundTasks,
    producer: Producer,
    user: User,
    data: ProducerPostCreate,
) -> str | None:
    """The AI check of a new update; its verdict goes to `add_post`."""
    # MEH-4184 contract, before anything is written: REJECTED → 422,
    # FLAGGED → saved and one line in the admin digest, fail-open → saved.
    # Unlike other items, a business not approved yet is checked too: its
    # posts go public the moment it is approved, and nothing checks them then.
    fields, surface, label = moderation.ITEM_CHECKS["post"]
    texts = moderation.changed_texts(None, {"body": data.body}, fields)
    verdict = moderation.check_or_reject(texts, surface)
    # MEH-4900: also before the page is up, when nothing else shows her this.
    if verdict == "FLAGGED":
        moderation.fire_content_edit(
            background_tasks, producer, [label], True, _test_cause(producer, user)
        )
    return verdict


def add_post(
    db: Session,
    producer: Producer,
    data: ProducerPostCreate,
    verdict: str | None,
    background_tasks: BackgroundTasks,
) -> ProducerPost:
    """Save an update whose text was already checked, and queue the alert to
    the people who saved the business. The owner's AI tools save through here
    too (services/mcp_owner_page_content.py)."""
    # The cap again under a row lock, so two parallel posts cannot both pass
    # it. Taken after the AI call, so the lock is not held while it runs.
    db.query(Producer).filter(Producer.id == producer.id).with_for_update().first()
    enforce_cap(live_post_count(db, producer.id), "posts")
    now = utc_now()
    # A borderline post waits for the admin's look before it reaches anyone's
    # phone: a sent alert cannot be taken back by a delete.
    tells = producer.status == "approved" and verdict != "FLAGGED"
    post = ProducerPost(
        producer_id=producer.id,
        body=data.body,
        image_url=data.image_url,
        expires_at=now + timedelta(days=data.days),
        created_at=now,
        updated_at=now,
        alert_due_at=new_post_hold(producer, data.body, now) if tells else None,
    )
    db.add(post)
    db.commit()
    db.refresh(post)
    if tells:
        fire_new_post_alert(background_tasks, db, producer, post)
    return post
