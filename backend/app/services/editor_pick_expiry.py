# guard-ok: mypy --strict clean; backend/pyproject.toml [tool.mypy].files is edit-denied for this session, Sapir adds the module (MEH-4406)
"""
Module:   editor_pick_expiry
Purpose:  The «בחירת העורכות» mark ends by itself 12 months after it was given,
          so no one has to remember to review it (MEH-4406, Sapir 14/12: «כל
          דבר שאני צריכה לזכור או לעשות ידנית זה לא טוב»).
Touches:  producers.is_recommended, producers.recommended_at.
Does NOT: give the mark. It stays a person's choice (badges.recommended says
          «בחירה אישית של עורכות»), so a machine only takes it away; the
          home «היכרות» block rotates on its own instead
          (frontend/lib/featured-producer.js). Does not touch recommended_note,
          so an admin who gives the mark again sees her old reason.
Related:  admin_producer_reads.recommended_review_due_clause (the same
          12-month window, REVIEW_WINDOW_DAYS) · admin_producer_writes
          (stamps recommended_at when the mark is given) ·
          startup._run_group_buy_expiry_job (the daily trigger).
History:  MEH-4406 (creation).
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from app.models.models import Producer
from app.sentry import capture_background_exception
from app.services.admin_producer_reads import REVIEW_WINDOW_DAYS
from app.utils.clock import israel_now

logger = logging.getLogger(__name__)


def expire_editor_picks(db: Session, now: datetime | None = None) -> tuple[int, int]:
    """(clocks started, picks ended). Commits.

    A mark given before recommended_at existed has no date. Rather than end
    it on the first run with no warning, its 12 months start now; the date
    written is when the clock started, not when the mark was given.
    """
    current = now if now is not None else israel_now()
    started = (
        db.query(Producer)
        .filter(Producer.is_recommended.is_(True), Producer.recommended_at.is_(None))
        .update({Producer.recommended_at: current}, synchronize_session=False)
    )
    cutoff = current - timedelta(days=REVIEW_WINDOW_DAYS)
    ended = (
        db.query(Producer)
        .filter(Producer.is_recommended.is_(True), Producer.recommended_at < cutoff)
        .update(
            {Producer.is_recommended: False, Producer.recommended_at: None},
            synchronize_session=False,
        )
    )
    db.commit()
    if started or ended:
        logger.info("[EDITOR-PICK] clocks started=%s picks ended=%s", started, ended)
    return int(started), int(ended)


def run_editor_pick_expiry(db: Session) -> None:
    """The daily run (app/startup.py, inside the group-buy expiry job): any
    error is rolled back and reported, never raised, so the job goes on."""
    try:
        expire_editor_picks(db)
    except Exception as exc:  # noqa: BLE001 — the scheduler thread must live
        try:
            db.rollback()
        except Exception:  # noqa: BLE001 — a dead connection must not skip db.close()
            logger.error("[EDITOR-PICK] rollback failed", exc_info=True)
        capture_background_exception(exc, task="editor_pick_expiry")
        logger.error("[EDITOR-PICK] daily run crashed", exc_info=True)
