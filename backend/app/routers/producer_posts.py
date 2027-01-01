"""
Module:   producer_posts (router)
Purpose:  A business writes, lists and deletes the short updates on its page
          (MEH-4569); the admin lists and deletes them for any business.
Touches:  DB table producer_posts; Claude Haiku through
          services/approved_edit_moderation (ITEM_CHECKS["post"]); the follower alert
          (services/producer_posts.fire_new_post_alert).
Does NOT: serve the public page: live posts ride on the business payload
          (services/producer_detail.py detail_payload → `posts`).
          Does NOT edit a post: an owner deletes and writes a new one, like a
          Google Business Profile post, so there is no PATCH to moderate twice.
Related:  app/routers/producer_recipes.py:142 (owner create, cap, images) ·
          app/services/approved_edit_moderation.py check_item (MEH-4184
          contract: REJECTED → 422, FLAGGED → saved + one admin line).
History:  MEH-4569 (creation).
"""

from datetime import timedelta
from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import require_admin, require_producer, require_verified_producer
from app.database import get_db
from app.limits import enforce_cap
from app.models import Producer, User
from app.models.producer_posts import ProducerPost
from app.models.utc_datetime import as_utc
from app.rate_limit import limiter
from app.schemas.producer_posts import OwnerPostOut, ProducerPostCreate, ProducerPostOut
import app.services.approved_edit_moderation as moderation
from app.services.image_ownership import assert_own_upload
from app.services.owner_notices import post_removed, mail_owner_after
from app.services.producer_posts import (
    fire_new_post_alert,
    live_post_count,
    live_posts_query,
    new_post_hold,
    owner_post,
    owner_posts,
)
from app.services.producer_owner_update import _test_cause  # MEH-2952, one owner
from app.services.producer_queries import get_producer_or_404
from app.utils.clock import utc_now

router = APIRouter(tags=["producer-posts"])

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


@router.get("/producers/me/posts", response_model=list[OwnerPostOut])
@limiter.limit("120/minute")
def list_my_posts(
    request: Request,  # required by slowapi
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> list[OwnerPostOut]:
    producer = posting_producer(db, user)
    return owner_posts(db, producer.id)


@router.post("/producers/me/posts", response_model=OwnerPostOut, status_code=201)
@limiter.limit("20/hour")
def create_my_post(
    request: Request,  # required by slowapi
    data: ProducerPostCreate,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_verified_producer),
    db: Session = Depends(get_db),
) -> OwnerPostOut:
    producer = updates_business(db, user)
    # MEH-3022: the cap before the AI call, so a full business spends nothing.
    enforce_cap(live_post_count(db, producer.id), "posts")
    # MEH-3247, strict (MEH-4254): the photo is exactly her own upload to our
    # cloud. A link to another host could change after it is shown.
    assert_own_upload(user, data.image_url)
    verdict = check_post_text(background_tasks, producer, user, data)
    return owner_post(db, add_post(db, producer, data, verdict, background_tasks))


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


@router.delete("/producers/me/posts/{post_id}", response_model=None)
@limiter.limit("60/hour")  # MEH-3022
def delete_my_post(
    request: Request,  # required by slowapi
    post_id: UUID,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    producer = posting_producer(db, user)
    db.delete(own_post(db, producer, post_id))
    db.commit()
    return {"detail": "deleted"}


# ---------- Admin: take an update down on any business ----------


@router.get(
    "/admin/producers/{producer_id}/posts", response_model=list[ProducerPostOut]
)
def admin_list_posts(
    producer_id: UUID,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[ProducerPost]:
    return list(live_posts_query(db, producer_id))


@router.delete("/admin/producers/{producer_id}/posts/{post_id}", response_model=None)
def admin_delete_post(
    producer_id: UUID,
    post_id: UUID,
    background_tasks: BackgroundTasks,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    post = (
        db.query(ProducerPost)
        .filter(ProducerPost.id == post_id, ProducerPost.producer_id == producer_id)
        # Two admins at once: the second one finds nothing to delete.
        .with_for_update()
        .first()
    )
    if post is None:
        raise HTTPException(status_code=404, detail=_NOT_FOUND)
    mail = post_removed(str(post.body), post.created_at)  # type: ignore[arg-type]  # producer_posts.created_at is NOT NULL; mypy sees Column[datetime]
    was_live = as_utc(post.expires_at) > as_utc(utc_now())  # type: ignore[arg-type]  # producer_posts.expires_at is NOT NULL; mypy sees Column[datetime]
    db.delete(post)
    db.commit()
    if was_live:
        producer = get_producer_or_404(db, producer_id)
        mail_owner_after(db, background_tasks, producer, mail)
    return {"detail": "deleted"}
