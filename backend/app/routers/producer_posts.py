"""
Module:   producer_posts (router)
Purpose:  A business writes, lists and deletes the short updates on its page
          (MEH-4569); the admin lists and deletes them for any business.
Touches:  DB table producer_posts; Claude Haiku through
          services/approved_edit_moderation.check_item; the follower alert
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
from app.rate_limit import limiter
from app.schemas.producer_posts import ProducerPostCreate, ProducerPostOut
from app.services.approved_edit_moderation import check_item
from app.services.image_ownership import assert_own_upload
from app.services.producer_posts import (
    fire_new_post_alert,
    live_post_count,
    live_posts_query,
)
from app.services.producer_owner_update import _test_cause  # MEH-2952, one owner
from app.utils.clock import utc_now

router = APIRouter(tags=["producer-posts"])

# MEH-1943: the copy lives in messages/*.json under error.api.<code>.
_NO_BUSINESS = api_error_detail("post_no_business", "לא נמצא עסק מקושר לחשבון")
_NOT_FOUND = api_error_detail("post_not_found", "העדכון לא נמצא")


def _posting_producer(db: Session, user: User) -> Producer:
    if not user.producer_id:
        raise HTTPException(status_code=403, detail=_NO_BUSINESS)
    producer = db.query(Producer).filter(Producer.id == user.producer_id).first()
    if producer is None:
        raise HTTPException(status_code=403, detail=_NO_BUSINESS)
    return producer


@router.get("/producers/me/posts", response_model=list[ProducerPostOut])
@limiter.limit("120/minute")
def list_my_posts(
    request: Request,  # required by slowapi
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> list[ProducerPost]:
    producer = _posting_producer(db, user)
    return list(live_posts_query(db, producer.id))


@router.post("/producers/me/posts", response_model=ProducerPostOut, status_code=201)
@limiter.limit("20/hour")
def create_my_post(
    request: Request,  # required by slowapi
    data: ProducerPostCreate,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_verified_producer),
    db: Session = Depends(get_db),
) -> ProducerPost:
    producer = _posting_producer(db, user)
    # MEH-3022: the cap before the AI call, so a full business spends nothing.
    enforce_cap(live_post_count(db, producer.id), "posts")
    # MEH-3247, strict (MEH-4254): the photo is exactly her own upload to our
    # cloud. A link to another host could change after it is shown.
    assert_own_upload(user, data.image_url)
    # MEH-4184 contract, before anything is written: REJECTED → 422,
    # FLAGGED → saved and one line in the admin digest, fail-open → saved.
    # A business that is not approved yet is skipped, like every item under
    # this contract: its page is not public, and the admin who approves the
    # business sees its live updates on the edit page and can delete them.
    check_item(
        background_tasks,
        producer,
        None,
        {"body": data.body},
        "post",
        _test_cause(producer, user),
    )
    now = utc_now()
    post = ProducerPost(
        producer_id=producer.id,
        body=data.body,
        image_url=data.image_url,
        expires_at=now + timedelta(days=data.days),
        created_at=now,
        updated_at=now,
    )
    db.add(post)
    db.commit()
    db.refresh(post)
    if producer.status == "approved":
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
    producer = _posting_producer(db, user)
    post = db.query(ProducerPost).filter(ProducerPost.id == post_id).first()
    # IDOR: another business's post answers exactly like a missing one.
    if post is None or post.producer_id != producer.id:
        raise HTTPException(status_code=404, detail=_NOT_FOUND)
    db.delete(post)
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
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    post = (
        db.query(ProducerPost)
        .filter(ProducerPost.id == post_id, ProducerPost.producer_id == producer_id)
        .first()
    )
    if post is None:
        raise HTTPException(status_code=404, detail=_NOT_FOUND)
    db.delete(post)
    db.commit()
    return {"detail": "deleted"}
