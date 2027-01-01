# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   producer_video_owner
Purpose:  Save, show and remove the video of a business.
Does NOT: hold a route; routers/producer_video.py does.
Related:  backend/app/routers/producer_video.py.
History:  Moved out of routers/producer_video.py, unchanged, because other files use it too (MEH-4467).
"""

from __future__ import annotations

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.config import settings
from app.models import Producer
from app.schemas.producer_video import OwnerVideoOut, VideoOut
from app.services import admin_digest
from app.services.auth_notifications import _sanitize_wa_param
from app.services.producer_queries import get_producer_or_404
from app.services.producer_video import ParsedVideo, parse_video_url
from app.utils.video_link import video_dict
from app.utils.clock import utc_now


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


def send_video(db: Session, producer_id: object, parsed: ParsedVideo) -> OwnerVideoOut:
    """Also the owner's AI tools' save (services/mcp_owner_page_content.py)."""
    p = get_producer_or_404(db, producer_id, lock=True)
    p.video_rejection_reason = None  # type: ignore[assignment]
    same_as_live = (
        p.video_verified_at is not None
        and str(p.video_provider) == parsed.provider
        and str(p.video_id) == parsed.key
    )
    # A link sent before 30/12/2026 may still wait: a newer one drops it.
    _clear_pending(p)
    if not same_as_live:
        _set_live(p, parsed)
        # A page that is not public yet is read whole, its video included,
        # before it is approved. A paused one is not: un-pausing shows the
        # video with no more reading, so its line is due now.
        if p.status in ("approved", "inactive") and not p.is_test:
            _defer_digest_line(db, p)
    db.commit()
    return owner_video_view(p)


def _defer_digest_line(db: Session, p: Producer) -> None:
    """Inside the caller's transaction. CHECK and not AUTO: that section says
    the AI approved it, and nobody reads the video itself."""
    edit = f"{settings.frontend_url.rstrip('/')}/admin/producers/{p.id}/edit"
    admin_digest.defer_in(
        db,
        admin_digest.CHECK,
        f"סרטון חדש: {_sanitize_wa_param(str(p.name))}. להסרה: {edit}",
    )


def drop_video(db: Session, producer_id: object) -> OwnerVideoOut:
    p = get_producer_or_404(db, producer_id, lock=True)
    _set_live(p, None)
    _clear_pending(p)
    p.video_rejection_reason = None  # type: ignore[assignment]
    db.commit()
    return owner_video_view(p)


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
