# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-297 PR)
"""
Module:   draft_reminder
Purpose:  The morning digest's reminder about ready pages nobody took: an
          ownerless draft whose newest preview link turned 30 days old today
          gets one «כדאי לבדוק» line, so the admin can follow up or ask the
          business whether to delete it. Nothing is deleted.
Touches:  reads producers, users and share_links (scope draft_preview).
Does NOT: send anything itself (admin_digest.send_morning_digest does), mint
          a new link (the line points at the admin edit page, where the
          preview-link button is: a claim-capable link must not sit in an
          email), or delete a draft (Sapir 14/12: keep them with no limit).
Related:  routers/producer_draft_preview.py `_ownerless_draft` (the same
          gate) · services/admin_digest.py `_overdue_lines` (same shape).
History:  MEH-297 (14/12/2026): Sapir chose to keep unanswered drafts and
          asked for a reminder after 30 days.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import exists, func
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Producer, User
from app.models.share_links import ShareLink

# REUSES: services/product_order_month_report.py:105 — naive UTC -> Israel day
from app.services.product_order_month_report import _israel_day
from app.utils.clock import utc_now

REMIND_AFTER_DAYS = 30
SCOPE = "draft_preview"  # routers/producer_draft_preview.py mints this scope


def due_drafts(db: Session, *, now: datetime | None = None) -> list[Producer]:
    """Ownerless drafts whose newest preview link was made exactly
    REMIND_AFTER_DAYS Israel days ago: one reminder per link, on one morning.
    A new link moves the date, so a draft sent again is reminded again."""
    day = _israel_day(now or utc_now()) - timedelta(days=REMIND_AFTER_DAYS)
    newest = (
        db.query(ShareLink.producer_id, func.max(ShareLink.created_at).label("at"))
        .filter(ShareLink.scope == SCOPE)
        .group_by(ShareLink.producer_id)
        .subquery()
    )
    has_owner = exists().where(User.producer_id == Producer.id)
    rows = (
        db.query(Producer, newest.c.at)
        .join(newest, newest.c.producer_id == Producer.id)
        .filter(
            Producer.status == "draft",
            Producer.kind == "producer",
            Producer.is_test.is_(False),
            ~has_owner,
        )
        .order_by(Producer.name)
        .all()
    )
    return [p for p, at in rows if _israel_day(at) == day]


def reminder_lines(db: Session, *, now: datetime | None = None) -> list[str]:
    drafts = due_drafts(db, now=now)
    if not drafts:
        return []
    from app.services.auth_notifications import _sanitize_wa_param

    site = settings.frontend_url.rstrip("/")
    # The name is typed by whoever made the draft: flattened so it cannot add
    # a line (a fake link) to the email.
    names = "; ".join(
        f"{_sanitize_wa_param(str(p.name))} {site}/admin/producers/{p.id}/edit"
        for p in drafts
    )
    # DRAFT COPY: awaits Sapir's word-for-word OK (workflow rule 22).
    return [
        "עמודים מוכנים שעוד אין להם בעלים, וקישור התצוגה האחרון שלהם "
        f"נוצר לפני 30 ימים (אפשר לפנות שוב או לשאול אם למחוק): {names}"
    ]
