"""
Module:   nightly_reported
Purpose:  What a nightly admin scan shares: one advisory lock so two
          processes never queue the same digest lines, and the list of
          cases already reported, kept as a JSON list in one admin_settings
          row per scan.
Touches:  admin_settings (one row per key); a Postgres session-level
          advisory lock on its own connection.
Does NOT: decide what a case is or write digest lines (each scan does:
          services/identity_nightly_scan.py, services/product_source_scan.py,
          services/lapsed_documents.py, services/kashrut_text_claims.py).
Related:  services/admin_digest.py (where the lines go).
History:  MEH-3977 (extracted from identity_nightly_scan, MEH-4089, when the
          product-source scan became its second user); MEH-2572
          (stage_reported, for the digest's own transaction).
"""

from __future__ import annotations

import json
import logging
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any, cast

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.models import AdminSetting

logger = logging.getLogger(__name__)


@contextmanager
def scan_lock(db: Session, lock_key: int) -> Iterator[bool]:
    """Yields True when this process holds the lock, False when another does.

    The lock lives on a connection of its own: the session's commits may
    hand its connection back to the pool, and an unlock on another
    connection would leave the lock held for good (MEH-4089 review)."""
    with db.get_bind().engine.connect() as lock_conn:
        params = {"k": lock_key}
        if not lock_conn.execute(
            text("SELECT pg_try_advisory_lock(:k)"), params
        ).scalar():
            yield False
            return
        try:
            yield True
        finally:
            lock_conn.execute(text("SELECT pg_advisory_unlock(:k)"), params)


def read_reported(db: Session, key: str) -> set[str]:
    """The keys saved under `key`; an unreadable value reads as empty."""
    row = db.get(AdminSetting, key)
    # AdminSetting is a legacy Column-typed model: the value is a str at runtime.
    raw = cast("str | None", row.value) if row is not None else None
    try:
        keys = json.loads(raw) if raw else []
    except ValueError:
        logger.warning(
            "[nightly-scan] saved list %s unreadable; reading it as empty", key
        )
        return set()
    return {k for k in keys if isinstance(k, str)} if isinstance(keys, list) else set()


def stage_reported(db: Session, key: str, keys: set[str]) -> None:
    """Replace the list under `key` in the caller's transaction (the caller
    commits, or rolls it back with an email that was not sent; MEH-2572)."""
    value = json.dumps(sorted(keys))
    row: Any = db.get(AdminSetting, key)
    if row is None:
        db.add(AdminSetting(key=key, value=value))
    else:
        row.value = value


def save_reported(db: Session, key: str, keys: set[str]) -> None:
    """Replace the list under `key` and commit (with any lines queued before)."""
    stage_reported(db, key, keys)
    db.commit()
