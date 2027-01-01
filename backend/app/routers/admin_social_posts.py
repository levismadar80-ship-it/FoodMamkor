"""
Module:   routers/admin_social_posts
Purpose:  The admin list «פוסטים לרשתות»: the posts queued for Mehamakor's
          Instagram and Facebook, one per newly approved business that agreed
          (MEH-3327), and the record of how each went. Sapir approves a queued
          post here (16/12); the site publishes it at its slot through the
          Meta Graph API (services/social_publisher.py). A post sent by hand
          (Metricool) is recorded here with its outcome.
Touches:  Cloudinary (the approved story image, MEH-4467); social_posts
          (approved_at, story_image_url; queued → published|failed|skipped; cancelled →
          published when the post went out before the cancel).
Does NOT: publish, call Metricool or Meta, or queue posts
          (services/social_post_queue.py does, on approval and consent).
Related:  backend/app/models/social_posts.py · docs/STATE_MACHINES.md
          «Social post» · frontend/app/[locale]/admin/social-posts/page.jsx.
History:  MEH-3327 (creation, 10/12/2026); MEH-4467 (story, 29/12/2026).
"""

from __future__ import annotations

import base64
import binascii
import logging
from datetime import datetime, timezone
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.api_errors import api_error_detail
from app.auth import require_admin
from app.cloudinary_utils import CLOUDINARY_TIMEOUT_S, configure_cloudinary
from app.config import settings
from app.database import get_db
from app.models import Producer, User
from app.models.social_posts import SocialPost
from app.rate_limit import limiter
from app.schemas.social_posts import (
    SocialPostApproveIn,
    SocialPostOut,
    SocialPostOutcomeIn,
)
from app.services.content_notifications import notify_owner_brand_post
from app.services.image_mirror import schedule_mirror
from app.services.social_post_queue import owner_mail_args
from app.services.social_publisher import is_enabled

log = logging.getLogger(__name__)

router = APIRouter(prefix="/admin/social-posts", tags=["admin"])

# Only a queued post takes an outcome. Claude tries both channels in the same
# run before it records «failed», so failed, like published, skipped and
# cancelled, is history (and a failed row has released its day in the
# one-a-day index, so turning it into published later could collide).
_OPEN_STATUSES = ("queued",)
LIST_LIMIT = 200


def _is_vegan(producer: Producer) -> bool:
    """The whole business is vegan: said in its details, or in its own words
    when the detail was never filled in. The story then shows no animals."""
    words = f"{producer.name} {producer.short_description or ''}"
    return bool(
        producer.vegan_scope == "all"
        or (producer.vegan_scope == "unknown" and "טבעונ" in words)
    )


def _post_out(row: SocialPost, producer: Producer | None) -> SocialPostOut:
    return SocialPostOut(
        id=row.id,
        status=row.status,
        scheduled_for=row.scheduled_for,
        image_url=row.image_url,
        caption=row.caption,
        consent_at=row.consent_at,
        collaborator=row.collaborator,
        published_via=row.published_via,
        external_post_id=row.external_post_id,
        post_url=row.post_url,
        published_at=row.published_at,
        error=row.error,
        approved_at=row.approved_at,
        story_image_url=row.story_image_url,
        story_published_at=row.story_published_at,
        publisher_on=is_enabled(),
        producer_id=row.producer_id,
        producer_name=producer.name if producer else None,
        producer_slug=producer.slug if producer else None,
        producer_status=producer.status if producer else None,
        producer_city=producer.city if producer else None,
        producer_categories=[c.name for c in producer.categories] if producer else [],
        producer_vegan=_is_vegan(producer) if producer else False,
    )


@router.get("", response_model=list[SocialPostOut])
@limiter.limit("60/minute")
def list_social_posts(
    request: Request,
    view: Literal["open", "done"] = Query(default="open"),
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[SocialPostOut]:
    """open: queued, soonest first. done: the rest, newest first."""
    q = (
        db.query(SocialPost, Producer)
        .outerjoin(Producer, Producer.id == SocialPost.producer_id)
        .options(selectinload(Producer.categories))
    )
    if view == "open":
        q = q.filter(SocialPost.status.in_(_OPEN_STATUSES)).order_by(
            SocialPost.scheduled_for.asc()
        )
    else:
        q = q.filter(SocialPost.status.notin_(_OPEN_STATUSES)).order_by(
            SocialPost.updated_at.desc()
        )
    return [_post_out(row, p) for row, p in q.limit(LIST_LIMIT).all()]


@router.post("/{post_id}/outcome", response_model=SocialPostOut)
@limiter.limit("60/minute")
def record_social_post_outcome(  # noqa: PLR0913 — +background_tasks, the owner mail
    request: Request,
    post_id: UUID,
    body: SocialPostOutcomeIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> SocialPostOut:
    row = (
        db.query(SocialPost).filter(SocialPost.id == post_id).with_for_update().first()
    )
    if row is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("social_post_not_found", "הפוסט לא נמצא"),
        )
    # A post Claude already sent out can be recorded even if the business
    # left the site or withdrew consent in the minutes in between: the live
    # post needs its link on record for a takedown.
    late_publish = row.status == "cancelled" and body.status == "published"
    if row.status not in _OPEN_STATUSES and not late_publish:
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "social_post_not_queued", "הפוסט כבר לא בתור. רעננו את הרשימה"
            ),
        )
    row.status = body.status  # type: ignore[assignment]
    if body.status == "published":
        row.published_via = body.via  # type: ignore[assignment]
        row.published_at = datetime.now(timezone.utc)  # type: ignore[assignment]
        row.post_url = body.post_url  # type: ignore[assignment]
        # Not the publisher's work any more, so it never looks for its story.
        row.publish_started_at = None  # type: ignore[assignment]  # publish_started_at is nullable; None clears it, which mypy refuses on a Column[datetime] field
        row.error = None  # type: ignore[assignment]
    elif body.status == "failed":
        row.error = body.error.strip()  # type: ignore[assignment,union-attr]
    try:
        db.commit()
    except IntegrityError:
        # Only the late publish can collide: its day was taken by another
        # post after it was cancelled.
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "social_post_day_taken",
                "באותו יום כבר יש פוסט אחר. עדכנו את Claude",
            ),
        ) from None
    log.info("[SOCIAL] post %s → %s by %s", post_id, body.status, user.id)
    producer = (
        db.query(Producer).filter(Producer.id == row.producer_id).first()
        if row.producer_id
        else None
    )
    if body.status == "published" and not late_publish and producer is not None:
        _queue_owner_mail(db, background_tasks, row, producer)
    return _post_out(row, producer)


def _queue_owner_mail(
    db: Session,
    background_tasks: BackgroundTasks,
    row: SocialPost,
    producer: Producer,
) -> None:
    """Sapir 10/12: the owner hears the post is live, to accept the Collab and
    share it. Not for a late publish: that business left or withdrew."""
    args = owner_mail_args(db, row, producer)
    if args is not None:
        to, name, url, collab, path, test_cause = args
        background_tasks.add_task(
            notify_owner_brand_post, to, name, url, collab, path, test_cause=test_cause
        )


def _queued_or_error(row: SocialPost | None) -> SocialPost:
    if row is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("social_post_not_found", "הפוסט לא נמצא"),
        )
    if row.status not in _OPEN_STATUSES:
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "social_post_not_queued", "הפוסט כבר לא בתור. רעננו את הרשימה"
            ),
        )
    return row


def _store_story(post_id: UUID, image: str) -> str | None:
    """The story JPEG on our Cloudinary, under a name of its own: the picture
    she approved is never overwritten. None only where Cloudinary is not set
    up (dev)."""
    try:
        raw = base64.b64decode(image.split(",", 1)[-1], validate=True)
    except (binascii.Error, ValueError):
        raw = b""
    # Meta takes a story image as JPEG only.
    if not raw.startswith(b"\xff\xd8\xff"):
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "admin_image_data_invalid", "נתוני תמונה לא תקינים"
            ),
        )
    if not settings.cloudinary_cloud_name:
        return None
    try:
        import cloudinary.uploader

        configure_cloudinary()
        url = str(
            cloudinary.uploader.upload(
                raw,
                timeout=CLOUDINARY_TIMEOUT_S,  # MEH-4443
                folder="mehamakor/social-stories",
                resource_type="image",
                format="jpg",
            )["secure_url"]
        )
    except Exception:
        # MEH-2375: Cloudinary's error text stays in the log. The post is not
        # approved either, so it never goes up without the story she saw.
        log.exception("[SOCIAL] story upload failed for post %s", post_id)
        raise HTTPException(
            status_code=500,
            detail=api_error_detail("admin_image_upload_failed", "העלאת התמונה נכשלה"),
        ) from None
    schedule_mirror(url)  # MEH-4190
    return url


@router.post("/{post_id}/approve", response_model=SocialPostOut)
@limiter.limit("60/minute")
def approve_social_post(
    request: Request,
    post_id: UUID,
    body: SocialPostApproveIn | None = None,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> SocialPostOut:
    """Sapir's tap (16/12): the site publishes this post at its slot through
    Meta (services/social_publisher.py), and right after it the story she saw
    beside the button (MEH-4467). Only a queued post; approving twice keeps the
    first time and the first story."""
    story_url = None
    if body is not None and body.story_image:
        # Uploaded before the row is locked: Cloudinary can take a minute.
        seen = _queued_or_error(
            db.query(SocialPost).filter(SocialPost.id == post_id).first()
        )
        if seen.approved_at is None and seen.collaborator:
            story_url = _store_story(post_id, body.story_image)
    row = _queued_or_error(
        db.query(SocialPost)
        .filter(SocialPost.id == post_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if row.approved_at is None:
        row.approved_at = datetime.now(timezone.utc)
        row.story_image_url = story_url
        db.commit()
        log.info("[SOCIAL] post %s approved by %s", post_id, user.id)
    producer = (
        db.query(Producer).filter(Producer.id == row.producer_id).first()
        if row.producer_id
        else None
    )
    return _post_out(row, producer)
