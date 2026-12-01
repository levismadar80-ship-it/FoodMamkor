"""
Module:   identity_nightly_scan
Purpose:  Once a night, compare every real business with every other one and
          email the admin ONE list of the pairs that look like the same
          business and were not reported before. Nothing new → no email.
Touches:  reads producers, users, producer_staff (through business_identity);
          reads and writes one admin_settings row (REPORTED_KEY); sends one
          email via app.services.email.send_email_result (Resend, fail-open).
Does NOT: decide what «the same business» means (business_identity.identity_reasons
          is the one rule); check a business at creation or edit (MEH-3884,
          MEH-4077 do that); merge or block anything; hold the scheduler
          (app.startup).
Related:  backend/app/services/business_identity.py:_existing, _match ·
          backend/app/services/draft_merge_emails.py:notify_admin_identity_matches
          (the per-event sibling, same reason labels) ·
          backend/app/services/admin_pending_reminder.py (the same job shape).
History:  MEH-4089 (creation, 01/12/2026: step 3 of the duplicate-business
          order Sapir approved on 26/11).
"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from typing import Any, cast
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import settings
from app.models import AdminSetting, User
from app.services.auth_notifications import _sanitize_wa_param
from app.services.business_identity import _existing, _match
from app.services.draft_merge_emails import reasons_text
from app.services.email import send_email_result

logger = logging.getLogger(__name__)

# The pairs already emailed, as a JSON list of "a:b" keys. A key-value row and
# not a table: no schema change for one list (db.md, a revision waits for Sapir).
REPORTED_KEY = "identity_scan_reported"
# One shared phone can pair dozens of drafts; the email names this many and
# counts the rest.
MAX_PAIRS_LISTED = 10
# A session-level advisory lock: two processes firing the same cron minute
# (a rolling deploy, a misfire replay) must not both send (rule-5a review).
_LOCK_KEY = 4089


@dataclass(frozen=True)
class Pair:
    """Two businesses that look like one. `ids` is sorted, so a pair has one key."""

    ids: tuple[UUID, UUID]
    names: tuple[str, str]
    owner_emails: tuple[str | None, str | None]
    reasons: list[str]

    @property
    def key(self) -> str:
        return f"{self.ids[0]}:{self.ids[1]}"


def find_pairs(db: Session) -> list[Pair]:
    """Every pair of real businesses that shares a strong signal.

    One load of the table, then each business against the others through the
    same `_match` the creation check uses. Test businesses, and businesses
    linked to a test account, are left out on both sides: the email goes to
    the real admin, and MEH-2952 keeps test sends away from her (the same
    filter as admin_pending_reminder.find_overdue).

    O(n²) in pure Python: about 1 s at 1,000 businesses, 8 s at 3,000
    (measured 01/12). Listed in SYSTEM_MAP «What gives first under load».
    """
    test_owned = {
        pid
        for (pid,) in db.query(User.producer_id).filter(
            User.producer_id.isnot(None), User.is_test.is_(True)
        )
    }
    existing = {
        pid: entry
        for pid, entry in _existing(db).items()
        if not entry[0].is_test and pid not in test_owned
    }
    pairs: list[Pair] = []
    for pid in sorted(existing, key=str):
        row, ident, owner = existing[pid]
        for m in _match(existing, ident, (pid, False)):
            if str(m.producer_id) <= str(pid):
                continue  # each pair once, from its smaller id
            pairs.append(
                Pair(
                    (pid, m.producer_id),
                    (row.name or "", m.name or ""),
                    (owner, m.owner_email),
                    m.reasons,
                )
            )
    return pairs


def _reported(db: Session) -> set[str]:
    row = db.get(AdminSetting, REPORTED_KEY)
    # AdminSetting is a legacy Column-typed model: the value is a str at runtime.
    raw = cast("str | None", row.value) if row is not None else None
    try:
        keys = json.loads(raw) if raw else []
    except ValueError:
        logger.warning("[MEH-4089] saved pair list unreadable; reading it as empty")
        return set()
    return {k for k in keys if isinstance(k, str)} if isinstance(keys, list) else set()


def _remember(db: Session, keys: set[str]) -> None:
    value = json.dumps(sorted(keys))
    row: Any = db.get(AdminSetting, REPORTED_KEY)
    if row is None:
        db.add(AdminSetting(key=REPORTED_KEY, value=value))
    else:
        row.value = value
    db.commit()


def _forget_fixed(db: Session, reported: set[str], current: set[str]) -> None:
    """After an unsent email: drop the fixed pairs only, so one that comes
    back while the email keeps failing is still treated as new (rule-5a
    review). Nothing is marked reported here."""
    if reported - current:
        _remember(db, reported & current)


def _pair_line(p: Pair) -> str:
    # Every name and email was typed outside Mehamakor: flattened so a crafted
    # value cannot add a line (as notify_admin_identity_matches).
    a, b = (_sanitize_wa_param(n) or "ללא שם" for n in p.names)
    oa, ob = (_sanitize_wa_param(o or "") or "אין בעלים" for o in p.owner_emails)
    return f"- {a} (חשבון: {oa}) ו-{b} (חשבון: {ob}). למה: {reasons_text(p.reasons)}"


def build_scan_email(pairs: list[Pair]) -> tuple[str, str]:
    """(subject, body) for the new pairs. Copy approved word for word by Sapir, 01/12."""
    lines = [_pair_line(p) for p in pairs[:MAX_PAIRS_LISTED]]
    extra = len(pairs) - MAX_PAIRS_LISTED
    if extra > 0:
        lines.append(f"ועוד {extra}.")
    subject = "מהמקור - ייתכן שיש עמודים כפולים באתר"
    body = (
        "בבדיקה של הלילה נמצאו עמודים שנראים כמו אותו עסק:\n"
        + "\n".join(lines)
        + "\n\nזוג שכבר נשלח לא יישלח שוב."
        + f"\nכדאי לבדוק באדמין: {settings.frontend_url}/admin/producers"
    )
    return subject, body


def run_nightly_scan(db: Session) -> int:
    """Email the pairs not reported before. Returns how many were emailed.

    The saved list is replaced by tonight's pairs after a sent email (or when
    nothing is new), so a pair that was fixed drops out and is reported again
    if it comes back. A failed or skipped send marks nothing new: it only
    drops the pairs that were fixed, and tomorrow's run tries the new ones
    again. A crash between a sent email and the save repeats that email the
    next night; that is the accepted worst case. A second process that finds
    the lock taken does nothing.
    """
    # The lock lives on a connection of its own: the session's commits may
    # hand its connection back to the pool, and an unlock on another
    # connection would leave the lock held for good.
    with db.get_bind().engine.connect() as lock_conn:
        lock = {"k": _LOCK_KEY}
        if not lock_conn.execute(
            text("SELECT pg_try_advisory_lock(:k)"), lock
        ).scalar():
            logger.info("[MEH-4089] nightly scan already running elsewhere — skipped")
            return 0
        try:
            return _scan_and_send(db)
        finally:
            lock_conn.execute(text("SELECT pg_advisory_unlock(:k)"), lock)


def _scan_and_send(db: Session) -> int:
    pairs = find_pairs(db)
    current = {p.key for p in pairs}
    reported = _reported(db)
    new = [p for p in pairs if p.key not in reported]
    if not new:
        if current != reported:
            _remember(db, current)
        return 0
    if not settings.admin_email:
        logger.warning("[MEH-4089] ADMIN_EMAIL not set — nightly scan email skipped")
        _forget_fixed(db, reported, current)
        return 0
    subject, body = build_scan_email(new)
    outcome = send_email_result(settings.admin_email, subject, body)
    if outcome != "sent":
        logger.warning("[MEH-4089] nightly scan email not sent: %s", outcome)
        _forget_fixed(db, reported, current)
        return 0
    _remember(db, current)
    logger.info("[MEH-4089] nightly scan emailed %d new pair(s)", len(new))
    return len(new)
