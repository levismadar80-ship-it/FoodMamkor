"""
Module:   admin_digest
Purpose:  One morning email to the admin instead of one email per event.
          A notice that does not need her action now is written here with
          `defer`; at 08:00 Israel `send_morning_digest` sends everything
          collected, with the businesses waiting 2+ business days, how many
          wait in each other queue (admin_waiting), the
          ready pages nobody took for 30 days (draft_reminder) and the
          licences and certificates whose date has passed
          (lapsed_documents), as one email. Nothing collected → no email.
Touches:  DB table email_outbox (rows kind="admin_digest": inserted by
          `defer`, finished by the digest); Resend via email.send_email_result.
Does NOT: send the urgent notices (new business, reports, contact form …):
          those stay immediate in auth_notifications.py and friends. Does NOT
          run on staging: the job is a @heartbeat job, so MEH-4146's
          scheduled context drops the send there.
Related:  app/services/email_outbox.py `_claim` (skips these rows);
          app/services/admin_pending_reminder.py `find_overdue` (the overdue
          section); app/services/retention_purge.py (deletes old rows).
History:  MEH-4148 (creation, 02/12/2026 — Sapir chose «דחוף מיד + מייל
          בוקר» and approved the copy word for word the same day).
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import settings
from app.models.email_outbox import EmailOutbox
from app.services.sanitization import unlinked
from app.utils.clock import utc_now

logger = logging.getLogger(__name__)

DIGEST_KIND = "admin_digest"
# A digest row is never "due" for the email dispatcher: it waits for the
# morning job. DO NOT give it a real time — the dispatcher would send it
# alone (email_outbox._claim also skips the kind, belt and braces).
HOLD_UNTIL = datetime(9999, 12, 31, tzinfo=UTC)  # MEH-4443 C3: aware UTC

# Advisory lock key for the morning send (MEH-4148).
_LOCK_KEY = 4148

APPROVE = "approve"
CHECK = "check"
AUTO = "auto"  # MEH-4188: published by the AI with no admin (MEH-4150)
# Copy approved word for word by Sapir, 02/12/2026 (AUTO: MEH-4188, same night).
SECTION_TITLES = {
    APPROVE: "ממתינים לאישור שלך",
    CHECK: "כדאי לבדוק",
    AUTO: "פורסמו אוטומטית (אושרו ב-AI)",
}
SECTION_ORDER = (APPROVE, CHECK, AUTO)
INTRO = "אלה העדכונים מ-24 השעות האחרונות שלא צריכים טיפול מיידי."


def defer(section: str, line: str) -> None:
    """Add one line to tomorrow morning's digest. Fire-and-forget: opens its
    own session (callers are background tasks) and never raises."""
    from app.database import SessionLocal

    db = SessionLocal()
    try:
        defer_in(db, section, line)
        db.commit()
    except Exception:  # noqa: BLE001 — a notice must never break its caller
        db.rollback()
        logger.exception("[ADMIN-DIGEST] could not queue a line (%s)", section)
    finally:
        db.close()


def defer_in(db: Session, section: str, line: str) -> None:
    """`defer` inside the caller's transaction (the caller commits)."""
    if section not in SECTION_TITLES:
        raise ValueError(f"unknown digest section {section!r}")
    if not settings.admin_email:
        logger.warning("[ADMIN-DIGEST] ADMIN_EMAIL not set — line dropped")
        return
    text = " ".join(line.split())  # one row is one line of the email
    # MEH-4900: the same news twice in a day is one line.
    waiting = db.query(EmailOutbox.id).filter(
        EmailOutbox.kind == DIGEST_KIND,
        EmailOutbox.outcome == "pending",
        EmailOutbox.subject == section,
        EmailOutbox.body == text,
        EmailOutbox.created_at > utc_now() - timedelta(days=1),
    )
    if waiting.first() is not None:
        return
    db.add(
        EmailOutbox(
            kind=DIGEST_KIND,
            to_email=settings.admin_email,
            subject=section,
            body=text,
            send_after=HOLD_UNTIL,
        )
    )


def defer_count_in(db: Session, section: str, count: int, line: str) -> None:
    """`defer_in` for a line that counts: `line` holds "{n}" once. News of the
    same kind that still waits is added to, so 2 and then 3 say 5; two equal
    counts would otherwise read as one piece of news and be dropped."""
    before, after = (" ".join(part.split()) for part in line.split("{n}"))
    waiting = (
        db.query(EmailOutbox)
        .filter(
            EmailOutbox.kind == DIGEST_KIND,
            EmailOutbox.outcome == "pending",
            EmailOutbox.subject == section,
            EmailOutbox.body.startswith(before, autoescape=True),
            EmailOutbox.body.endswith(after, autoescape=True),
        )
        .with_for_update()
        .all()
    )
    for row in waiting:
        said = str(row.body)[len(before) : -len(after)].strip()
        if said.isdigit():
            row.body = f"{before} {int(said) + count} {after}"  # type: ignore[assignment]  # body is a Column() text field; the new line replaces the count in it
            return
    defer_in(db, section, f"{before} {count} {after}")


# MEH-4467: one optional question at the end of a step; every answer is read here.
STEP_ANSWERS = {
    "account_deleted": "מחיקת חשבון, למה עזבו",
    "shop_opened": "פתיחת חנות, מה היה קשה או לא ברור",
}


def _shop_answer_start(place: str, shop: str) -> str:
    return " ".join(f"{STEP_ANSWERS[place]} ({unlinked(shop)}):".split())


def defer_shop_answer(db: Session, place: str, answer: str, shop: str) -> None:
    """An owner's answer, with her shop's name, in the caller's transaction.
    No web address in it becomes a link in the email (MEH-4900)."""
    if answer:  # nothing but spaces or tags is no answer
        defer_in(db, CHECK, f"{_shop_answer_start(place, shop)} {unlinked(answer)}")


def forget_shop_answers(db: Session, shop: str) -> None:
    """The shop is being deleted: an answer the morning email has not taken yet
    goes with it, in the caller's transaction."""
    db.query(EmailOutbox).filter(
        EmailOutbox.kind == DIGEST_KIND,
        EmailOutbox.outcome == "pending",
        EmailOutbox.body.startswith(
            _shop_answer_start("shop_opened", shop), autoescape=True
        ),
    ).delete(synchronize_session=False)


def defer_reason_for_leaving(answer: str | None) -> None:
    """After the account is gone, in a session of its own (`defer` never
    raises), so a lost answer cannot make a finished deletion look failed.
    DO NOT add who left: the form promises the answer comes without a name."""
    if answer:
        defer(CHECK, f"{STEP_ANSWERS['account_deleted']}: {unlinked(answer)}")


def _overdue_lines(db: Session, now: datetime | None) -> list[str]:
    from app.services.admin_pending_reminder import find_overdue

    overdue = find_overdue(db, now=now)
    if not overdue:
        return []
    from app.services.auth_notifications import _sanitize_wa_param

    # Name and city are typed by the owner: flattened so neither can add a
    # line (a fake link) to the email.
    # MEH-4467: two lines, by whose turn it is (approved by Sapir 30/12/2026).
    titles = {
        False: "בתי עסק שמחכים לאישור יותר מיומיים",
        True: "בתי עסק שביקשנו מהם תיקונים ועוד לא חזרו",
    }
    lines = []
    for owners_turn, title in titles.items():
        names = "; ".join(
            f"{_sanitize_wa_param(w.name)} "
            f"({_sanitize_wa_param(w.city or '') or 'לא צוין'}), {w.days} ימי עסקים"
            for w in overdue
            if w.owners_turn == owners_turn
        )
        if names:
            lines.append(f"{title}: {names}")
    return lines


def build_email(sections: dict[str, list[str]]) -> tuple[str, str]:
    """(subject, body) — copy approved word for word by Sapir, 02/12/2026."""
    count = sum(len(lines) for lines in sections.values())
    subject = (
        "מהמקור - סיכום הבוקר: עדכון אחד"
        if count == 1
        else f"מהמקור - סיכום הבוקר: {count} עדכונים"
    )
    parts = [INTRO]
    for key in SECTION_ORDER:
        lines = sections.get(key) or []
        if lines:
            parts.append(
                SECTION_TITLES[key] + "\n" + "\n".join(f"- {line}" for line in lines)
            )
    parts.append(f"לכל העדכונים: {settings.frontend_url.rstrip('/')}/admin")
    return subject, "\n\n".join(parts)


def send_morning_digest(db: Session, *, now: datetime | None = None) -> int:
    """Send the digest if there is anything in it. Returns how many lines it
    listed. The collected rows are closed only when the email was sent; any
    other outcome leaves them for tomorrow's digest."""
    from app.services.email import send_email_result

    # Two processes firing the same minute (a second replica): the first
    # holds this lock until its commit/rollback; the second sends nothing,
    # or it would mail an overdue-only digest while the first holds the
    # rows (SKIP LOCKED). REUSES: identity_nightly_scan._LOCK_KEY idea.
    if not db.execute(
        text("SELECT pg_try_advisory_xact_lock(:k)"), {"k": _LOCK_KEY}
    ).scalar():
        db.rollback()
        logger.info("[ADMIN-DIGEST] another process is sending — skipped")
        return 0
    rows = (
        db.query(EmailOutbox)
        .filter(EmailOutbox.kind == DIGEST_KIND, EmailOutbox.outcome == "pending")
        .order_by(EmailOutbox.created_at)
        .with_for_update(skip_locked=True)
        .all()
    )
    sections: dict[str, list[str]] = {APPROVE: [], CHECK: []}
    for row in rows:
        sections.setdefault(str(row.subject), []).append(str(row.body))
    sections[CHECK].extend(_overdue_lines(db, now))
    # MEH-4467: what is still waiting in the other queues, every day until none.
    from app.services.admin_waiting import waiting_lines

    sections[APPROVE].extend(waiting_lines(db))
    # MEH-297: ready pages nobody took, 30 days after their preview link.
    from app.services.draft_reminder import reminder_lines

    sections[CHECK].extend(reminder_lines(db, now=now))
    # MEH-2572: a licence or certificate that lapsed, once per document. The
    # "already reported" list is saved by this function's commit only.
    from app.services.lapsed_documents import lapsed_lines

    sections[CHECK].extend(lapsed_lines(db, now=now))
    # MEH-2572: a page that says it is kosher with no current certificate.
    from app.services.kashrut_text_claims import claim_lines

    sections[CHECK].extend(claim_lines(db, now=now))
    # MEH-3327: today's brand post, waiting for her «כן».
    from app.services.social_post_queue import israel_date_of, todays_post_lines

    sections[APPROVE].extend(todays_post_lines(db, today=israel_date_of(now)))
    count = sum(len(v) for v in sections.values())
    if count == 0:
        db.rollback()
        return 0
    if not settings.admin_email:
        db.rollback()
        logger.warning("[ADMIN-DIGEST] ADMIN_EMAIL not set — digest skipped")
        return 0
    subject, body = build_email(sections)
    outcome = send_email_result(settings.admin_email, subject, body, kind=DIGEST_KIND)
    if outcome != "sent":
        db.rollback()
        logger.warning("[ADMIN-DIGEST] not sent (%s) — lines kept", outcome)
        return 0
    finished = now or utc_now()
    for row in rows:
        row.outcome = "sent"  # type: ignore[assignment]
        row.sent_at = finished  # type: ignore[assignment]
        row.to_email = row.subject = row.body = None  # type: ignore[assignment]
    db.commit()
    logger.info("[ADMIN-DIGEST] sent, %d line(s)", count)
    return count
