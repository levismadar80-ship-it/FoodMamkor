"""
Module:   routers/producer_video
Purpose:  The business video (MEH-339): the owner sets or removes one link,
          the admin approves, rejects, or sets it directly.
Touches:  producers.video_* columns; Resend (owner mail on approve / reject);
          the admin morning digest (a new link to review).
Does NOT: fetch anything from YouTube or Meta (the nightly liveness job), parse
          links (services/producer_video.py), or decide what the public page
          shows (Producer.video in models.py).
Related:  backend/app/schemas/producer_video.py,
          docs/STATE_MACHINES.md «Business video».
History:  MEH-339 (creation, 04/12/2026).
"""

from __future__ import annotations

import logging
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.services.business_owner import owner_email
from app.services.producer_queries import business_not_found
from app.api_errors import api_error_detail
from app.auth import require_admin, require_producer
from app.database import get_db
from app.models import Producer, User
from app.rate_limit import limiter
from app.schemas.producer_video import (
    AdminVideoRow,
    OwnerVideoOut,
    VideoLinkIn,
    VideoOut,
    VideoRejectIn,
    VideoReviewIn,
)
from app.services import admin_digest
from app.services.content_notifications import (
    notify_video_approved,
    notify_video_rejected,
)
from app.services.producer_video import ParsedVideo, parse_video_url, video_dict
from app.utils.clock import utc_now

log = logging.getLogger(__name__)

router = APIRouter(tags=["producer-video"])


def _video_out(provider: str | None, key: str | None) -> VideoOut | None:
    data = video_dict(provider, key)
    return VideoOut(**data) if data else None


def owner_video_view(p: Producer) -> OwnerVideoOut:
    live = None
    if p.video_verified_at is not None:
        live = _video_out(p.video_provider, p.video_id)  # type: ignore[arg-type]
    return OwnerVideoOut(
        live=live,
        pending=_video_out(p.video_pending_provider, p.video_pending_id),  # type: ignore[arg-type]
        pending_at=p.video_pending_at,
        rejection_reason=p.video_rejection_reason,
        status=str(p.video_status or "unchecked"),
    )


def parse_video_or_422(raw: str) -> ParsedVideo:
    parsed = parse_video_url(raw)
    if parsed is None:
        raise HTTPException(
            status_code=422,
            detail=api_error_detail(
                "video_link_unsupported",
                "הקישור לא נראה כמו סרטון מיוטיוב, מאינסטגרם או מפייסבוק. צריך להדביק קישור לסרטון אחד.",
            ),
        )
    return parsed


def _locked_producer(db: Session, producer_id: object) -> Producer:
    # populate_existing: a caller that read the row before waiting for the lock
    # must decide on what it holds now, e.g. a video approved meanwhile.
    p = (
        db.query(Producer)
        .filter(Producer.id == producer_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if p is None:
        raise business_not_found()
    return p


def _set_live(p: Producer, parsed: ParsedVideo | None) -> None:
    p.video_provider = parsed.provider if parsed else None  # type: ignore[assignment]
    p.video_id = parsed.key if parsed else None  # type: ignore[assignment]
    p.video_verified_at = utc_now() if parsed else None  # type: ignore[assignment]
    p.video_status = "unchecked"  # type: ignore[assignment]
    p.video_checked_at = None  # type: ignore[assignment]


def _clear_pending(p: Producer) -> None:
    p.video_pending_provider = None  # type: ignore[assignment]
    p.video_pending_id = None  # type: ignore[assignment]
    p.video_pending_at = None  # type: ignore[assignment]


def _require_reviewed_pending(p: Producer, body: VideoReviewIn) -> None:
    """409 unless the video the admin reviewed is still the one waiting."""
    if not (p.video_pending_provider and p.video_pending_id):
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "video_nothing_pending", "אין סרטון שממתין לאישור."
            ),
        )
    # MEH-4251 review: the owner may have swapped the link after the admin
    # opened the queue; never publish (or reject) a video she did not see.
    if (str(p.video_pending_provider), str(p.video_pending_id)) != (
        body.provider,
        body.id,
    ):
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "video_pending_changed",
                "בית העסק החליף את הקישור בינתיים. צריך לרענן ולבדוק את הסרטון החדש.",
            ),
        )


def _page_path(p: Producer) -> str:
    return f"/p/{p.slug}" if p.slug else f"/producer/{p.id}"


# --- owner -----------------------------------------------------------------


@router.get("/producers/me/video", response_model=OwnerVideoOut)
@limiter.limit("60/minute")
def get_my_video(
    request: Request,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> OwnerVideoOut:
    p = db.query(Producer).filter(Producer.id == user.producer_id).first()
    if p is None:
        raise business_not_found()
    return owner_video_view(p)


@router.put("/producers/me/video", response_model=OwnerVideoOut)
@limiter.limit("10/minute")
def set_my_video(
    request: Request,
    body: VideoLinkIn,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> OwnerVideoOut:
    """The owner's new link waits for the admin; the live one stays meanwhile."""
    return send_video(db, user.producer_id, parse_video_or_422(body.url))


def send_video(db: Session, producer_id: object, parsed: ParsedVideo) -> OwnerVideoOut:
    """Also the owner's AI tools' save (services/mcp_owner_page_content.py)."""
    p = _locked_producer(db, producer_id)
    p.video_rejection_reason = None  # type: ignore[assignment]
    same_as_live = (
        p.video_verified_at is not None
        and str(p.video_provider) == parsed.provider
        and str(p.video_id) == parsed.key
    )
    # MEH-4251 review: re-sending the link that already waits keeps its place
    # in the queue and adds no second digest line.
    same_as_pending = (
        str(p.video_pending_provider) == parsed.provider
        and str(p.video_pending_id) == parsed.key
    )
    if same_as_live:
        _clear_pending(p)
    elif not same_as_pending:
        p.video_pending_provider = parsed.provider  # type: ignore[assignment]
        p.video_pending_id = parsed.key  # type: ignore[assignment]
        p.video_pending_at = utc_now()  # type: ignore[assignment]
    db.commit()
    if not same_as_live and not same_as_pending and not p.is_test:
        try:
            admin_digest.defer(admin_digest.APPROVE, f"סרטון חדש לאישור: {p.name}")
        except Exception as e:  # noqa: BLE001 — fire-and-forget, logged
            log.error("[VIDEO] digest line failed for %s: %s", p.id, e)
    return owner_video_view(p)


@router.delete("/producers/me/video", response_model=OwnerVideoOut)
@limiter.limit("10/minute")
def remove_my_video(
    request: Request,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> OwnerVideoOut:
    """Removing needs no review: it can only take content off the page."""
    return drop_video(db, user.producer_id)


def drop_video(db: Session, producer_id: object) -> OwnerVideoOut:
    p = _locked_producer(db, producer_id)
    _set_live(p, None)
    _clear_pending(p)
    p.video_rejection_reason = None  # type: ignore[assignment]
    db.commit()
    return owner_video_view(p)


# --- admin -----------------------------------------------------------------


@router.get("/admin/videos/pending", response_model=list[AdminVideoRow])
@limiter.limit("60/minute")
def list_pending_videos(
    request: Request,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[AdminVideoRow]:
    rows = (
        db.query(Producer)
        .filter(Producer.video_pending_id.isnot(None))
        .order_by(Producer.video_pending_at.asc())
        .all()
    )
    out: list[AdminVideoRow] = []
    for p in rows:
        pending = _video_out(p.video_pending_provider, p.video_pending_id)  # type: ignore[arg-type]
        if pending is None:
            continue
        view = owner_video_view(p)
        out.append(
            AdminVideoRow(
                producer_id=str(p.id),
                producer_name=str(p.name),
                slug=p.slug,
                pending=pending,
                pending_at=p.video_pending_at,
                live=view.live,
            )
        )
    return out


@router.post(
    "/admin/producers/{producer_id}/video/approve", response_model=OwnerVideoOut
)
@limiter.limit("60/minute")
def approve_video(  # noqa: PLR0913 — FastAPI-injected args
    request: Request,
    producer_id: UUID,
    body: VideoReviewIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> OwnerVideoOut:
    p = _locked_producer(db, producer_id)
    _require_reviewed_pending(p, body)
    parsed = ParsedVideo(str(p.video_pending_provider), str(p.video_pending_id))
    _set_live(p, parsed)
    _clear_pending(p)
    p.video_rejection_reason = None  # type: ignore[assignment]
    db.commit()
    log.info("[VIDEO] approved %s for %s by %s", parsed.url, p.id, user.id)
    email = owner_email(db, p.id)
    if email:
        background_tasks.add_task(
            notify_video_approved,
            email,
            str(p.name),
            _page_path(p),
            test_cause=bool(p.is_test),
        )
    return owner_video_view(p)


@router.post(
    "/admin/producers/{producer_id}/video/reject", response_model=OwnerVideoOut
)
@limiter.limit("60/minute")
def reject_video(  # noqa: PLR0913 — FastAPI-injected args
    request: Request,
    producer_id: UUID,
    body: VideoRejectIn,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> OwnerVideoOut:
    p = _locked_producer(db, producer_id)
    _require_reviewed_pending(p, body)
    _clear_pending(p)
    p.video_rejection_reason = body.reason.strip()  # type: ignore[assignment]
    db.commit()
    log.info("[VIDEO] rejected for %s by %s", p.id, user.id)
    email = owner_email(db, p.id)
    if email:
        background_tasks.add_task(
            notify_video_rejected,
            email,
            str(p.name),
            body.reason,
            test_cause=bool(p.is_test),
        )
    return owner_video_view(p)


@router.put("/admin/producers/{producer_id}/video", response_model=OwnerVideoOut)
@limiter.limit("60/minute")
def admin_set_video(
    request: Request,
    producer_id: UUID,
    body: VideoLinkIn,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> OwnerVideoOut:
    """An admin's link is approved as it is saved (the admin is the reviewer)."""
    parsed = parse_video_or_422(body.url)
    p = _locked_producer(db, producer_id)
    _set_live(p, parsed)
    _clear_pending(p)
    p.video_rejection_reason = None  # type: ignore[assignment]
    db.commit()
    log.info("[VIDEO] admin set %s for %s by %s", parsed.url, p.id, user.id)
    return owner_video_view(p)


@router.delete("/admin/producers/{producer_id}/video", response_model=OwnerVideoOut)
@limiter.limit("60/minute")
def admin_remove_video(
    request: Request,
    producer_id: UUID,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> OwnerVideoOut:
    p = _locked_producer(db, producer_id)
    _set_live(p, None)
    _clear_pending(p)
    p.video_rejection_reason = None  # type: ignore[assignment]
    db.commit()
    log.info("[VIDEO] admin removed video for %s by %s", p.id, user.id)
    return owner_video_view(p)
