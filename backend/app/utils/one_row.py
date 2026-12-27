"""
Module:   one_row
Purpose:  In a job that handles many rows and commits once, keep a row that
          raises from holding back the rest (Refs MEH-4467).
Does:     Opens a savepoint for the row; on an error undoes that row alone,
          reports it, and lets the loop go on.
Related:  services/group_buy_expiry.py · group_buy_pickup_reminder.py ·
          rescue_reminders.py. A job that commits per row
          (product_order_sweeper) does not need it.
"""

from __future__ import annotations

import logging
from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy.orm import Session

from app.sentry import capture_background_exception

logger = logging.getLogger(__name__)


@contextmanager
def one_row(db: Session, task: str, row: str) -> Iterator[None]:
    """`with one_row(db, "task", str(id)):` around the work on one row. An
    email list the caller sends after the commit is added to last, after a
    `db.flush()`, so that a row that was undone mails nobody."""
    try:
        with db.begin_nested():
            yield
    except Exception as exc:  # noqa: BLE001 — reported, and the rest go on
        capture_background_exception(exc, task=task)
        logger.exception("[%s] %s failed; the rest go on", task, row)
