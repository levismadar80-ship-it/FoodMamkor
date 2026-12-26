"""
Module:   weekly_owner_summary
Purpose:  Once a week, each live business owner gets a short email with the
          last 7 days of her page: views, WhatsApp clicks, other contact
          clicks and new saves to favorites, plus a link to the dashboard's
          «תובנות» screen (MEH-3079, like Google Business / Etsy weekly stats),
          and one line on products without a photo when there are any
          (25/12/2026, MEH-4823).
Touches:  reads producers + users + products; writes producers.weekly_summary_sent_at;
          sends through app.services.email.send_email (Resend, fail-open).
Does NOT: count anything itself — every number comes from
          services/producer_insights.py, the same functions the dashboard
          endpoint calls; the photo count comes from
          services/page_payoffs.product_photo_counts (the insights card's). Does not hold the scheduler (app/startup.py) and
          does not own the unsubscribe route (routers/marketing.py).
Related:  backend/app/startup.py `_register_weekly_owner_summary` ·
          backend/app/routers/marketing.py `unsubscribe_weekly_summary` ·
          frontend/app/[locale]/unsubscribe/weekly/page.js ·
          migration 0cfa83f0f53e (the two producers columns).
History:  MEH-3079 (creation).

Rules (all enforced in `send_weekly_summaries`):
  - never a zero email: a business whose deduped 7-day views are 0 is skipped
    (and NOT stamped, so it is looked at again next week);
  - never a near-empty email (MEH-3476): below MIN_VIEWS views it is sent only
    when the week also had a WhatsApp or contact click; otherwise skipped,
    not stamped;
  - live businesses only (`producer_listing.is_business()`: approved, a
    business not an organizer, not a seeded test row — MEH-2952);
  - an owner with a verified email only;
  - not opted out, and not already sent within the last 6 days;
  - each row is CLAIMED with one conditional UPDATE … RETURNING before its
    send, so two overlapping runs (a rolling deploy) cannot both send it.
    An exception between the claim and the hand-off to `send_email` (token
    or email building) puts the previous stamp back, so the next run retries
    it. A failed DELIVERY does not: `send_email` is fail-open and returns
    None on every path (MEH-1613), so once handed off the claim stands. A
    process killed between the claim and the hand-off loses that one
    business's week;
  - sends are spaced SEND_INTERVAL_SECONDS apart (Resend's per-second cap),
    the pause taken BEFORE the claim so a kill during it leaves no claim;
  - candidates are read as plain column rows, never ORM instances: every
    claim commits, and a commit expires instances — a re-SELECT on attribute
    access outside the per-business try would end the run for everyone.
"""

from __future__ import annotations

import importlib
import logging
import time
from dataclasses import dataclass
from datetime import date, datetime
from datetime import time as dtime
from datetime import timedelta, timezone
from html import escape as html_escape
from typing import Any
from urllib.parse import urlencode
from uuid import UUID
from zoneinfo import ZoneInfo

from joserfc import jwt as jose_jwt
from joserfc.errors import JoseError
from joserfc.jwk import OctKey
from sqlalchemy import or_, update
from sqlalchemy.orm import Session

from app.market import MARKET  # MEH-4444
from app.config import settings
from app.models import Producer, User
from app.services.send_stamp import send_stamp
from app.services.email import send_email
from app.services import owner_email_prefs as prefs
from app.services.email_layout import button_table, frame
from app.services.producer_insights import WeeklyNumbers, weekly_numbers
from app.services.page_payoffs import product_photo_counts

logger = logging.getLogger(__name__)

# A business stamped less than this long ago is skipped. Six days, not seven,
# so a run that fires a few hours late one week still sends the next week.
RESEND_AFTER = timedelta(days=6)

JOB_ID = "meh_3079_weekly_owner_summary"
CATCHUP_JOB_ID = "meh_3079_weekly_owner_summary_catchup"

# The weekly fire time, on the Israel clock (the CronTrigger in startup.py).
FIRE_TZ = ZoneInfo(MARKET.time_zone)
FIRE_WEEKDAY = 6  # Sunday (Monday = 0)
FIRE_TIME = dtime(8, 0)
# How late a run may still go out: the cron's misfire grace, and the window in
# which a boot after the fire time adds a one-off catch-up run.
LATE_RUN_WINDOW = timedelta(hours=12)
CATCHUP_DELAY = timedelta(minutes=1)

# Pause between two sends. Resend rate-limits its API per team (documented
# default: 2 requests/second — not re-measured for this account), and every
# other email the app sends shares that budget; 0.6 s (~1.7/s) leaves room
# for them. Tests set `_sleep` to a recorder instead of sleeping.
SEND_INTERVAL_SECONDS = 0.6
_sleep = time.sleep

# MEH-3476 (Sapir 20/11): a week below this many views is not worth an email
# on its own. A WhatsApp or contact click is a lead, so it sends anyway.
MIN_VIEWS = 5


def worth_sending(n: WeeklyNumbers) -> bool:
    """True when this week's numbers earn an email (zero views never do)."""
    if n["profile_views"] <= 0:
        return False
    if n["profile_views"] >= MIN_VIEWS:
        return True
    return n["whatsapp_clicks"] + n["contact_clicks"] > 0


INSIGHTS_PATH = "/producer/dashboard/insights"
# Products without a photo (25/12/2026, MEH-4823): the products editor.
PRODUCTS_PATH = "/producer/dashboard/edit#profile-products"
UNSUBSCRIBE_PATH = "/unsubscribe/weekly"
# MEH-3212: the RFC 8058 one-click target named in the List-Unsubscribe
# header (routers/producer_me_weekly_summary.py). Reached through the
# frontend's /api rewrite, so the header carries our own domain.
ONE_CLICK_PATH = "/weekly-summary/unsubscribe/one-click"


def unsubscribe_headers(base: str, token: str) -> dict[str, str]:
    """MEH-3212: List-Unsubscribe + RFC 8058 one-click, so a mail client can
    offer its own «unsubscribe» button. The URL only acts on a POST; a GET of
    it lands on the same page as the link in the body."""
    query = urlencode({"token": token})
    return {
        "List-Unsubscribe": f"<{base}/api{ONE_CLICK_PATH}?{query}>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    }


def summary_enabled() -> bool:
    """The send gate. Default False: merging this sends nothing.

    MEH-3212: `settings.weekly_owner_summary_enabled` is a declared field
    (config.py, added by Sapir 19/11), so the env var
    WEEKLY_OWNER_SUMMARY_ENABLED=true now really turns the job on. Until
    then the field did not exist, pydantic ignored the variable, and the
    summary was off everywhere whatever the environment said.
    """
    return settings.weekly_owner_summary_enabled


# ---------------------------------------------------------------------------
# Unsubscribe token — stateless, signed, its own scope.
# REUSES: backend/app/routers/marketing.py:57-87 — the MEH-1330 newsletter
# token (joserfc + SECRET_KEY, no exp so an old email still works). A separate
# scope so a newsletter token cannot opt a business out, and vice versa; the
# subject is the producer id, so the token only ever opts out its own business.
# ---------------------------------------------------------------------------
UNSUBSCRIBE_SCOPE = "weekly_summary_unsubscribe"


def _key() -> OctKey:
    return OctKey.import_key(settings.secret_key.encode())


def create_unsubscribe_token(producer_id: UUID) -> str:
    payload = {"sub": str(producer_id), "scope": UNSUBSCRIBE_SCOPE}
    token: str = jose_jwt.encode({"alg": settings.algorithm}, payload, _key())
    return token


def decode_unsubscribe_token(token: str) -> UUID | None:
    """The producer id of a valid token, else None. Never raises."""
    try:
        claims: Any = jose_jwt.decode(
            token, _key(), algorithms=[settings.algorithm]
        ).claims
    except (JoseError, ValueError):
        return None
    if claims.get("scope") != UNSUBSCRIBE_SCOPE:
        return None
    sub = claims.get("sub")
    if not isinstance(sub, str):
        return None
    try:
        return UUID(sub)
    except ValueError:
        return None


# ---------------------------------------------------------------------------
# The email. Copy: Hebrew, gender-neutral plural (ADR-037). Copy decisions
# were delegated for MEH-3079; the strings are listed in the PR body.
# ---------------------------------------------------------------------------


def subject_for(views: int) -> str:
    # Views are visitor-days (one visitor counts once per Israel day), not
    # people — so the copy says «צפיות», never «אנשים».
    if views == 1:
        return "השבוע הייתה צפייה אחת בחנות שלכם"
    return f"השבוע היו {views} צפיות בחנות שלכם"


@dataclass(frozen=True)
class SummaryEmail:
    business_name: str
    numbers: WeeklyNumbers
    insights_url: str
    unsubscribe_url: str
    # Public products, and how many of them have no photo (page_payoffs'
    # count, the same one the insights card shows). 0 missing = no line.
    products_total: int = 0
    photos_missing: int = 0
    products_url: str = ""


def photo_line(missing: int, total: int) -> str | None:
    """One sentence on products without a photo, or None when none is missing.
    Hebrew counts: one / two / other, and «none of N» when all are missing
    (wording chosen 25/12/2026; the insights card has a shorter one)."""
    if missing <= 0 or total <= 0:
        return None
    if missing >= total:
        words = {1: "למוצר שבחנות", 2: "לשני המוצרים בחנות"}
        who = words.get(total, f"לאף אחד מ-{total} המוצרים בחנות")
    else:
        words = {
            1: f"למוצר אחד מתוך {total} בחנות",
            2: f"לשני מוצרים מתוך {total} בחנות",
        }
        who = words.get(missing, f"ל-{missing} מתוך {total} המוצרים בחנות")
    return f"{who} שלכם עוד אין תמונה."


def _photos_missing(db: Session, producer_id: UUID) -> tuple[int, int]:
    """(public products, how many have no photo). A failed count costs the
    email its photo line, never the email."""
    try:
        total, with_photo = product_photo_counts(db, producer_id)
    except Exception:  # noqa: BLE001 — logged; the numbers still go out
        db.rollback()
        logger.warning(
            "[WEEKLY-SUMMARY] producer_id=%s photo count failed",
            producer_id,
            exc_info=True,
        )
        return 0, 0
    return total, total - with_photo


PHOTO_LINK_TEXT = "להוספת תמונות למוצרים"


def _rows(n: WeeklyNumbers) -> list[tuple[str, int]]:
    """Label → number. Views always; the others only when not zero."""
    rows = [("צפיות בחנות שלכם", n["profile_views"])]
    optional = [
        ("קליקים בוואטסאפ", n["whatsapp_clicks"]),
        ("קליקים על טלפון, אתר ועוד", n["contact_clicks"]),
        ("שמירות במועדפים", n["new_followers"]),
    ]
    rows += [(label, value) for label, value in optional if value > 0]
    return rows


def build_email(m: SummaryEmail) -> tuple[str, str, str]:
    """(subject, plain text, html)."""
    name = " ".join((m.business_name or "").split())
    subject = subject_for(m.numbers["profile_views"])
    intro = f"כך נראו 7 הימים האחרונים של {name} במהמקור:"
    rows = _rows(m.numbers)
    footer = "הסיכום הזה נשלח פעם בשבוע לבתי העסק במהמקור."
    stop = "להפסקת הסיכום השבועי"
    photos = photo_line(m.photos_missing, m.products_total) if m.products_url else None

    plain = (
        f"{subject}\n\n{intro}\n"
        + "\n".join(f"{label}: {value}" for label, value in rows)
        + f"\n\nלכל הנתונים: {m.insights_url}\n\n"
        + (f"{photos}\n{PHOTO_LINK_TEXT}: {m.products_url}\n\n" if photos else "")
        + f"{footer}\n{stop}: {m.unsubscribe_url}\n\nצוות מהמקור"
    )

    e = html_escape
    photos_html = (
        f"""\
          <tr><td style="padding:0 22px 22px;text-align:right;font-size:15px;color:#1c1a17;line-height:1.8;">
            {e(photos)}<br>
            <a href="{e(m.products_url)}" style="color:#2e6853;text-decoration:underline;">{e(PHOTO_LINK_TEXT)}</a>
          </td></tr>
"""
        if photos
        else ""
    )
    rows_html = "".join(
        '<tr><td style="padding:6px 0;border-bottom:1px solid #E5DFD3;'
        f'text-align:right;">{e(label)}</td>'
        '<td style="padding:6px 0;border-bottom:1px solid #E5DFD3;'
        f'text-align:left;font-weight:bold;">{value}</td></tr>'
        for label, value in rows
    )
    # REUSES: backend/app/services/registration_emails.py:37 — the card shell
    # (logo, green heading band, outline button), plus an unsubscribe footer.
    html = frame(
        e(subject),
        "",
        f"""\
          <tr><td style="padding:18px 22px 6px;text-align:right;font-size:15px;color:#1c1a17;line-height:1.8;">
            {e(intro)}
            <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin-top:8px;font-size:15px;color:#1c1a17;">{rows_html}</table>
          </td></tr>
          <tr><td style="padding:16px 22px 24px;text-align:center;">{button_table(m.insights_url, "לכל הנתונים", primary=False)}</td></tr>
{photos_html}""",
        f"""{e(footer)}<br>
        <a href="{e(m.unsubscribe_url)}" style="color:#5C584F;text-decoration:underline;">{e(stop)}</a>""",
    )
    return subject, plain, html


# ---------------------------------------------------------------------------
# The job.
# ---------------------------------------------------------------------------


def _owner(db: Session, producer_id: UUID) -> Any:
    """The business's earliest account with a verified email (or None).

    ORM rows are typed Any here: models.py is untyped, so its Column
    attributes would read as Column[...] instead of their values.
    """
    owner: Any = (
        db.query(User)
        .filter(
            User.producer_id == producer_id,
            User.email.isnot(None),
            User.email_verified.is_(True),
            User.is_blocked.isnot(True),
        )
        .order_by(User.created_at.asc())
        .first()
    )
    return owner


def _is_business() -> Any:
    """`producer_listing.is_business()` — THE live-business rule (ADR-036,
    MEH-2952: approved, kind=producer, not a test row).

    Loaded by name, not imported, so mypy --strict over this module does not
    pull producer_listing's untyped import tree (routers/rescue, schemas, …)
    into the backend-mypy ratchet. It is still the one rule, not a copy.
    """
    return importlib.import_module("app.services.producer_listing").is_business()


def last_scheduled_fire(now: datetime) -> datetime:
    """The most recent Sunday 08:00 Israel time at or before `now` (aware).

    Built from the Israel calendar date with the zone attached, so a DST
    switch between `now` and that Sunday cannot move it off 08:00.
    """
    local = now.astimezone(FIRE_TZ)
    back = (local.weekday() - FIRE_WEEKDAY) % 7
    day: date = local.date() - timedelta(days=back)
    fire = datetime.combine(day, FIRE_TIME, tzinfo=FIRE_TZ)
    if fire > local:
        fire = datetime.combine(day - timedelta(days=7), FIRE_TIME, tzinfo=FIRE_TZ)
    return fire


def catchup_due(now: datetime) -> bool:
    """True when the last fire time passed less than LATE_RUN_WINDOW ago.

    The scheduler is in-memory: a process that boots at 08:05 Sunday never
    saw the 08:00 fire, and its CronTrigger's next fire is NEXT Sunday — the
    misfire grace only covers a fire the running process itself missed. A
    one-off run soon after boot covers that week; the 6-day stamp and the
    per-row claim make a duplicate run send nothing twice.
    """
    return now - last_scheduled_fire(now) < LATE_RUN_WINDOW


@dataclass(frozen=True)
class _Candidate:
    """The columns the loop needs, copied out — no ORM instance to expire."""

    id: Any
    name: str
    test_business: (
        bool  # Producer.is_test, read only (MEH-2952 guard: no is_test writes)
    )
    sent_at: Any


def _candidates(db: Session, now: datetime) -> list[_Candidate]:
    # Notifications audit 10/12: a Sunday that is a festival (Pesach, Shavuot,
    # Sukkot) skips the week; the numbers are in the dashboard meanwhile.
    if prefs.rest_day_today(now.astimezone(FIRE_TZ).date()):
        return []
    cutoff = now - RESEND_AFTER
    rows: list[Any] = (
        db.query(
            Producer.id,
            Producer.name,
            Producer.is_test,
            Producer.weekly_summary_sent_at,
        )
        .filter(
            _is_business(),
            Producer.weekly_summary_opt_out.is_(False),
            or_(
                Producer.weekly_summary_sent_at.is_(None),
                Producer.weekly_summary_sent_at < cutoff,
            ),
        )
        .order_by(Producer.id)
        .all()
    )
    return [
        _Candidate(id=r[0], name=r[1] or "", test_business=bool(r[2]), sent_at=r[3])
        for r in rows
    ]


def _claim(db: Session, producer_id: Any, now: datetime) -> bool:
    """Atomically stamp the row for THIS run; True only for the winner.

    The WHERE re-checks opt-out and the 6-day window inside the UPDATE, so a
    second run that selected the same candidate before the first committed
    gets zero rows back (Postgres re-evaluates the WHERE on the row the first
    run updated). Committed at once so the other run can see it.
    """
    cutoff = now - RESEND_AFTER
    stmt = (
        update(Producer)
        .where(
            Producer.id == producer_id,
            Producer.weekly_summary_opt_out.is_(False),
            or_(
                Producer.weekly_summary_sent_at.is_(None),
                Producer.weekly_summary_sent_at < cutoff,
            ),
        )
        .values(**send_stamp(weekly_summary_sent_at=now))  # MEH-4455: holds updated_at
        .returning(Producer.id)
        .execution_options(synchronize_session=False)
    )
    won = db.execute(stmt).first() is not None
    db.commit()
    return won


def _unclaim(db: Session, producer_id: Any, now: datetime, previous: Any) -> None:
    """Put the previous stamp back — only if it is still this run's claim."""
    db.execute(
        update(Producer)
        .where(
            Producer.id == producer_id,
            Producer.weekly_summary_sent_at == now,
        )
        # MEH-4455: send_stamp holds updated_at.
        .values(**send_stamp(weekly_summary_sent_at=previous))
        .execution_options(synchronize_session=False)
    )
    db.commit()


def send_weekly_summaries(db: Session, now: datetime | None = None) -> dict[str, int]:
    """Send this week's summaries. Fail-isolated per business; never raises
    for one business's failure. Returns counters for the job log.

    `now` is aware; it is the stamp, and (as naive UTC) the clock every
    7-day number is counted back from.
    """
    now = now or datetime.now(timezone.utc)
    count_now = now.astimezone(timezone.utc)
    counters = {
        "scanned": 0,
        "sent": 0,
        "zero_views": 0,
        "below_threshold": 0,
        "no_owner": 0,
        "already_claimed": 0,
        "failed": 0,
    }
    base = settings.frontend_url.rstrip("/")
    first_send = True
    for cand in _candidates(db, now):
        # Plain values (see _candidates): nothing here can re-SELECT after the
        # claim commits or the except block rolls back.
        pid = cand.id
        counters["scanned"] += 1
        claimed = False
        try:
            owner = _owner(db, pid)
            if owner is None:
                counters["no_owner"] += 1
                continue
            owner_email = owner.email
            owner_is_test = bool(owner.is_test)
            numbers = weekly_numbers(db, pid, now=count_now)
            if numbers["profile_views"] <= 0:
                counters["zero_views"] += 1
                continue
            if not worth_sending(numbers):
                counters["below_threshold"] += 1
                continue
            # Before the claim: a failed count rolls back, and must not undo it.
            products_total, photos_missing = _photos_missing(db, pid)
            # Pause BEFORE claiming: a kill during the sleep leaves no claim.
            if not first_send:
                _sleep(SEND_INTERVAL_SECONDS)
            if not _claim(db, pid, now):
                counters["already_claimed"] += 1
                continue
            claimed = True
            first_send = False
            token = create_unsubscribe_token(pid)
            subject, plain, html = build_email(
                SummaryEmail(
                    business_name=cand.name,
                    numbers=numbers,
                    insights_url=f"{base}{INSIGHTS_PATH}",
                    unsubscribe_url=f"{base}{UNSUBSCRIBE_PATH}?token={token}",
                    products_total=products_total,
                    photos_missing=photos_missing,
                    products_url=f"{base}{PRODUCTS_PATH}",
                )
            )
            # send_email is fail-open and returns None on every path (its
            # MEH-1613 contract, pinned by tests), and never raises — so from
            # here the claim stands for "handed to the sender", like the
            # MEH-539 email_followup_*_sent_at columns, even if Resend then
            # refuses it. Only an exception BEFORE this call undoes the claim.
            send_email(
                owner_email,
                subject,
                plain,
                html=html,
                test_cause=cand.test_business or owner_is_test,
                headers=unsubscribe_headers(base, token),
                kind="weekly_summary",
            )
            counters["sent"] += 1
        except Exception:  # noqa: BLE001 — one business never stops the run
            db.rollback()
            counters["failed"] += 1
            logger.warning("[WEEKLY-SUMMARY] producer_id=%s failed", pid, exc_info=True)
            if claimed:
                try:
                    _unclaim(db, pid, now, cand.sent_at)
                except Exception:  # noqa: BLE001
                    db.rollback()
                    logger.warning(
                        "[WEEKLY-SUMMARY] producer_id=%s claim not undone",
                        pid,
                        exc_info=True,
                    )
    return counters
