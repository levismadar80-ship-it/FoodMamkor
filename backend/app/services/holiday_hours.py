"""
Module:   holiday_hours
Purpose:  The pre-holiday hours reminder (MEH-4568, Google's «confirm your
          holiday hours»): which festival days of the coming season a business
          has not set yet, the one-click answers «פתוחים כרגיל» / «סגורים
          בחג» that fill them in producers.special_hours, the signed link in
          the email, and the daily job that sends that email once per season.
Touches:  reads producers + users; writes producers.special_hours (apply_choice)
          and holiday_hours_reminders (claim, opt-out); sends through
          app.services.email.send_email (Resend, fail-open).
Does NOT: hold the scheduler (app.startup's daily tick calls
          send_holiday_hours_emails) or the
          HTTP routes (routers/holiday_hours.py, routers/producer_me.py). Does
          NOT ask about the eve of a festival: the «שעות אחרות» link is where
          an owner sets it.
Related:  app/services/hebrew_calendar.py (the festival days; SEASONS must
          cover exactly its _FESTIVAL_DAYS, tests/test_meh4568_holiday_hours.py),
          app/services/page_freshness.py (the claim / token / send shape this
          copies), app/schemas/schemas.py _special_hours_validator.
History:  MEH-4568 (creation, 11/12/2026)
"""

from __future__ import annotations

import importlib
import logging
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import or_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.config import settings
from app.database import rollback_or_log
from app.models import HolidayHoursReminder, Producer, ProductOrder
from app.models.product_orders import PRODUCT_ORDER_CODE_STATUSES
from app.schemas.schemas import _special_hours_validator
from app.services.business_owner import link_still_hers, verified_owner
from app.services import owner_email_prefs as prefs
from app.services.email import send_email

# REUSES: services/page_freshness.py _owner — the earliest verified owner.
from app.services.producer_link_token import make_producer_token, read_producer_link
from app.services.hebrew_calendar import (
    NISAN,
    SIVAN,
    TISHRI,
    hebrew_to_gregorian,
)
from app.sentry import capture_background_exception
from app.utils.clock import ISRAEL_TZ, israel_day_start, israel_today

logger = logging.getLogger(__name__)

# The festival days, grouped into the three seasons an owner is asked about.
# Tishrei is one email, not four: its festivals fall within three weeks.
# (season, ((Hebrew month, day, name key), ...)). Must cover exactly
# hebrew_calendar._FESTIVAL_DAYS (a test holds it).
SEASONS: tuple[tuple[str, tuple[tuple[int, int, str], ...]], ...] = (
    (
        "tishrei",
        (
            (TISHRI, 1, "rosh_hashana"),
            (TISHRI, 2, "rosh_hashana"),
            (TISHRI, 10, "yom_kippur"),
            (TISHRI, 15, "sukkot"),
            (TISHRI, 22, "simchat_torah"),
        ),
    ),
    ("pesach", ((NISAN, 15, "pesach"), (NISAN, 21, "shvii_pesach"))),
    ("shavuot", ((SIVAN, 6, "shavuot"),)),
)

# The question opens this many days before the season's first festival day
# (the card: «about 10 days before»), on the dashboard and by email, and stays
# on the dashboard until the last day. The email goes only in the first
# SEND_DAYS of that, so a run missed for a week never emails three days
# before the holiday.
ASK_BEFORE = timedelta(days=10)
SEND_DAYS = 7
# Friday and Saturday (date.weekday()) and festival days: no email.
NO_SEND_WEEKDAYS = (4, 5)
LINK_TTL = timedelta(days=30)
LINK_SCOPE = "holiday_hours"
CHOICES = ("as_usual", "closed")
CONFIRM_PATH = "/holiday-hours/confirm"
EDIT_PATH = "/producer/dashboard/edit?group=location"

_DAY_KEYS = (
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
)  # date.weekday() order

# ---------------------------------------------------------------------------
# Copy — approved word for word by Sapir on 11/12/2026 (workflow rule 22).
# ---------------------------------------------------------------------------
HOLIDAY_NAMES = {
    "rosh_hashana": "ראש השנה",
    "yom_kippur": "יום כיפור",
    "sukkot": "סוכות",
    "simchat_torah": "שמחת תורה",
    "pesach": "פסח",
    "shvii_pesach": "שביעי של פסח",
    "shavuot": "שבועות",
}
SEASON_NAMES = {
    "tishrei": "ראש השנה, יום כיפור וסוכות",
    "pesach": "פסח",
    "shavuot": "שבועות",
}
_WEEKDAYS_HE = ("שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת", "ראשון")
_MONTHS_HE = (
    "בינואר",
    "בפברואר",
    "במרץ",
    "באפריל",
    "במאי",
    "ביוני",
    "ביולי",
    "באוגוסט",
    "בספטמבר",
    "באוקטובר",
    "בנובמבר",
    "בדצמבר",
)
SUBJECT = "{season}: מה שעות הפעילות שלכם בחג?"
BODY = """\
לקוחות בודקים בחנות שלכם אם אתם פתוחים בחג. אלה הימים שעוד לא עודכנו:
{days}

פתוחים כרגיל:
{as_usual_url}

סגורים בחג:
{closed_url}

שעות אחרות:
{edit_url}

צוות מהמקור

להפסקת התזכורות לפני חג: {stop_url}
"""


class SeasonClosed(Exception):
    """No season is open: the link or the row came too late."""


@dataclass(frozen=True)
class HolidayDay:
    day: date
    name: str  # a HOLIDAY_NAMES key


@dataclass(frozen=True)
class Season:
    key: str  # «5787-pesach»
    name: str  # a SEASON_NAMES key
    days: tuple[HolidayDay, ...]

    @property
    def first(self) -> date:
        return self.days[0].day

    @property
    def last(self) -> date:
        return self.days[-1].day

    def asks_on(self, today: date) -> bool:
        return self.first - ASK_BEFORE <= today <= self.last


def seasons_around(today: date) -> list[Season]:
    """Every season of the Hebrew years that touch `today`, in date order."""
    found = []
    for hebrew_year in (today.year + 3760, today.year + 3761):
        for name, days in SEASONS:
            found.append(
                Season(
                    key=f"{hebrew_year}-{name}",
                    name=name,
                    days=tuple(
                        HolidayDay(hebrew_to_gregorian(hebrew_year, m, d), holiday)
                        for m, d, holiday in days
                    ),
                )
            )
    return sorted(found, key=lambda s: s.first)


def current_season(today: date) -> Season | None:
    """The season whose question is open today, or None."""
    return next((s for s in seasons_around(today) if s.asks_on(today)), None)


def _weekday_ranges(order_window: Any, day: date) -> list[dict[str, str]]:
    """The weekly ranges of that weekday, in the canonical list shape (a
    legacy single-dict row is read as one range)."""
    if not isinstance(order_window, dict):
        return []
    hours = order_window.get(_DAY_KEYS[day.weekday()])
    if isinstance(hours, dict):
        hours = [hours]
    if not isinstance(hours, list):
        return []
    return [
        {"open": str(r["open"]), "close": str(r["close"])}
        for r in hours
        if isinstance(r, dict) and r.get("open") and r.get("close")
    ]


def _on_vacation(producer: Any, day: date) -> bool:
    if getattr(producer, "availability_state", None) != "on_vacation":
        return False
    until = getattr(producer, "vacation_until", None)
    return until is None or day <= until


def missing_days(producer: Any, season: Season, today: date) -> list[HolidayDay]:
    """The season's days from today on that the business has not set: it
    is normally open that weekday, has no special_hours entry for the date
    and is not on vacation then. A day it is closed on anyway needs no
    answer."""
    special = producer.special_hours if isinstance(producer.special_hours, dict) else {}
    return [
        h
        for h in season.days
        if h.day >= today
        and h.day.isoformat() not in special
        and _weekday_ranges(producer.order_window, h.day)
        and not _on_vacation(producer, h.day)
    ]


def question_for(producer: Any, today: date | None = None) -> dict[str, Any] | None:
    """The dashboard's holiday-hours row: None when there is nothing to ask."""
    today = today or israel_today()
    season = current_season(today)
    if season is None:
        return None
    days = missing_days(producer, season, today)
    if not days:
        return None
    return {
        "season": season.name,
        "days": [{"date": h.day.isoformat(), "holiday": h.name} for h in days],
    }


def refresh_as_usual(producer: Any) -> None:
    """Keep «פתוחים כרגיל» true after the weekly hours change: every date
    marked `as_usual` takes the weekday's CURRENT ranges (none = closed, as
    usual). Called after every owner and admin save; assigns only on change.
    No validation: ranges read from a validated order_window are valid."""
    special = producer.special_hours
    if not isinstance(special, dict):
        return
    fresh = dict(special)
    for key, entry in special.items():
        if not (isinstance(entry, dict) and entry.get("as_usual") is True):
            continue
        try:
            day = date.fromisoformat(key)
        except ValueError:
            continue
        fresh[key] = {**entry, "ranges": _weekday_ranges(producer.order_window, day)}
    if fresh != special:
        producer.special_hours = fresh


def apply_choice(
    db: Session, producer: Any, choice: str, today: date | None = None
) -> list[str]:
    """Fill every missing day of the open season: «as_usual» copies the
    weekday's weekly ranges and marks the date `as_usual` (the page says
    «שעות רגילות בחג»), «closed» writes the CLOSED marker. Dates already set
    are never touched; the owner's past dates (up to 30 days back, which
    readers already ignore) are dropped, because the validator refuses
    them. Returns the dates written (YYYY-MM-DD); empty when nothing is missing.
    Raises SeasonClosed outside a season, and ValueError when the result
    does not validate (the 60-date cap, or a stored entry that no longer
    passes); the routes answer those 404 and 409. Commits."""
    if choice not in CHOICES:
        raise ValueError(choice)
    today = today or israel_today()
    season = current_season(today)
    if season is None:
        raise SeasonClosed()
    days = missing_days(producer, season, today)
    if not days:
        return []
    special = dict(producer.special_hours or {})
    # Past dates are dropped first: the validator refuses a date older than
    # 30 days, and readers ignore past dates anyway.
    special = {k: v for k, v in special.items() if k >= today.isoformat()}
    for h in days:
        if choice == "closed":
            special[h.day.isoformat()] = {"ranges": []}
        else:
            special[h.day.isoformat()] = {
                "ranges": _weekday_ranges(producer.order_window, h.day),
                "as_usual": True,
            }
    producer.special_hours = _special_hours_validator(special)
    db.commit()
    return [h.day.isoformat() for h in days]


def orders_on_closed_days(
    db: Session, producer_id: UUID, days: list[str]
) -> int | None:
    """How many accepted orders still ahead fall on the days just closed, for
    an owner who answered from the email and may be signed out. None when the
    read failed: the hours are saved, and the page says it could not check."""
    try:
        starts = [
            slot
            for (slot,) in db.query(ProductOrder.slot_start).filter(
                ProductOrder.producer_id == producer_id,
                ProductOrder.status.in_(PRODUCT_ORDER_CODE_STATUSES),
                ProductOrder.slot_end > datetime.now(timezone.utc),
                ProductOrder.slot_start
                >= israel_day_start(date.fromisoformat(min(days))),
            )
        ]
    except Exception as exc:  # noqa: BLE001 — the choice is saved, never undone here
        capture_background_exception(exc, task="holiday_hours_orders")
        rollback_or_log(db, "holiday hours orders")
        return None
    return sum(s.astimezone(ISRAEL_TZ).date().isoformat() in days for s in starts)


# ---------------------------------------------------------------------------
# The signed link. Its own scope: it cannot confirm a page, claim or log in.
# ---------------------------------------------------------------------------


def create_holiday_token(
    producer_id: UUID, now: datetime | None = None, owner_id: UUID | None = None
) -> str:
    return make_producer_token(
        producer_id, LINK_SCOPE, LINK_TTL, now, owner_id=owner_id
    )


def business_for_token(db: Session, token: str) -> Any:
    """The live business a mailed link may answer for, locked, or None. A link
    mailed to an owner who no longer has the business is dead
    (business_owner.link_still_hers). Links mailed before the owner was in
    them carry none and work until they expire (LINK_TTL)."""
    link = read_producer_link(token, LINK_SCOPE)
    if link is None:
        return None
    producer = live_business(db, link[0])
    if producer is None or not link_still_hers(db, link[0], link[1]):
        return None
    return producer


def _live_clause() -> Any:
    return importlib.import_module("app.services.producer_listing").is_business()


def live_business(db: Session, producer_id: UUID) -> Any:
    row: Any = (
        db.query(Producer)
        .filter(Producer.id == producer_id, _live_clause())
        .with_for_update()
        .first()
    )
    return row


def stop_holiday_reminders(
    db: Session, producer_id: UUID, now: datetime | None = None
) -> None:
    """«לא לשלוח לי תזכורות לפני חג». Idempotent."""
    stamp = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    stmt = insert(HolidayHoursReminder).values(
        producer_id=producer_id, opted_out_at=stamp
    )
    db.execute(
        stmt.on_conflict_do_update(
            index_elements=["producer_id"],
            set_={"opted_out_at": stamp},
            where=HolidayHoursReminder.opted_out_at.is_(None),
        )
    )
    db.commit()


# ---------------------------------------------------------------------------
# The daily job.
# ---------------------------------------------------------------------------


def format_day(h: HolidayDay) -> str:
    d = h.day
    return f"יום {_WEEKDAYS_HE[d.weekday()]}, {d.day} {_MONTHS_HE[d.month - 1]}: {HOLIDAY_NAMES[h.name]}"


def build_holiday_email(
    season: Season, days: list[HolidayDay], urls: dict[str, str]
) -> tuple[str, str]:
    """(subject, plain body). str.replace, never .format: nothing here comes
    from the owner, but the shape is the same as page_freshness."""
    subject = SUBJECT.replace("{season}", SEASON_NAMES[season.name])
    body = BODY.replace("{days}", "\n".join(format_day(h) for h in days))
    for key, url in urls.items():
        body = body.replace("{" + key + "}", url)
    return subject, body


def _claim_season(db: Session, producer_id: Any, season: str, now: datetime) -> bool:
    """One row per business; True only for the run that moves it to this
    season. An opted-out row never moves."""
    stamp = now.astimezone(timezone.utc)
    stmt = (
        insert(HolidayHoursReminder)
        .values(producer_id=producer_id, season=season, sent_at=stamp)
        .on_conflict_do_update(
            index_elements=["producer_id"],
            set_={"season": season, "sent_at": stamp},
            where=(
                HolidayHoursReminder.opted_out_at.is_(None)
                & or_(
                    HolidayHoursReminder.season.is_(None),
                    HolidayHoursReminder.season != season,
                )
            ),
        )
        .returning(HolidayHoursReminder.producer_id)
    )
    won = db.execute(stmt).first() is not None
    db.commit()
    return won


def _unclaim_season(db: Session, producer_id: Any, season: str) -> None:
    """A failed send gives the season back, so a later day of the first
    week can try again. Never raises."""
    try:
        db.query(HolidayHoursReminder).filter(
            HolidayHoursReminder.producer_id == producer_id,
            HolidayHoursReminder.season == season,
        ).update({"season": None, "sent_at": None}, synchronize_session=False)
        db.commit()
    except Exception:  # noqa: BLE001
        db.rollback()
        logger.warning(
            "[HOLIDAY-HOURS] producer_id=%s claim not undone",
            producer_id,
            exc_info=True,
        )


def _askable(db: Session) -> list[Any]:
    """Live businesses with weekly hours, not opted out of the weekly email
    (the card: respect that opt-out too) nor of this reminder."""
    rows: list[Any] = (
        db.query(Producer)
        .outerjoin(
            HolidayHoursReminder, HolidayHoursReminder.producer_id == Producer.id
        )
        .filter(
            _live_clause(),
            Producer.order_window.isnot(None),
            Producer.weekly_summary_opt_out.is_(False),
            HolidayHoursReminder.opted_out_at.is_(None),
        )
        .order_by(Producer.id)
        .all()
    )
    return rows


def sends_today(today: date) -> Season | None:
    """The season whose email may go today, or None."""
    if today.weekday() in NO_SEND_WEEKDAYS or prefs.rest_day_today(today):
        return None
    season = current_season(today)
    if season is None:
        return None
    opens = season.first - ASK_BEFORE
    return season if today < opens + timedelta(days=SEND_DAYS) else None


def send_holiday_hours_emails(
    db: Session, now: datetime | None = None
) -> dict[str, int]:
    """Send today's emails. Fail-isolated per business; never raises for one
    business. A business with no verified owner is not claimed."""
    counters = {
        "scanned": 0,
        "sent": 0,
        "nothing_missing": 0,
        "no_owner": 0,
        "already": 0,
        "waiting": 0,
        "failed": 0,
    }
    now = now or datetime.now(timezone.utc)
    today = now.astimezone(ISRAEL_TZ).date()
    season = sends_today(today)
    if season is None:
        return counters
    base = settings.frontend_url.rstrip("/")
    for producer in _askable(db):
        counters["scanned"] += 1
        pid = producer.id
        claimed = False
        try:
            days = missing_days(producer, season, today)
            if not days:
                counters["nothing_missing"] += 1
                continue
            owner = verified_owner(db, pid)
            if owner is None:
                counters["no_owner"] += 1
                continue
            # Stopped «info_reminders» (owner email categories), or another
            # reminder went out today: a later day of the send window sends it.
            if prefs.send_block_reason(producer, prefs.INFO, now) is not None:
                counters["waiting"] += 1
                continue
            if not _claim_season(db, pid, season.key, now):
                counters["already"] += 1
                continue
            claimed = True
            token = create_holiday_token(pid, now, owner.id)
            link = f"{base}{CONFIRM_PATH}?token={token}"
            subject, body = build_holiday_email(
                season,
                days,
                {
                    "as_usual_url": f"{link}&choice=as_usual",
                    "closed_url": f"{link}&choice=closed",
                    "edit_url": f"{base}{EDIT_PATH}",
                    "stop_url": f"{link}&choice=stop",
                },
            )
            # Its own «not before holidays» link stays in the body; the
            # category line and the one-click header stop every reminder.
            stop_line, stop_headers = prefs.stop_footer(pid, prefs.INFO)
            send_email(
                owner.email,
                subject,
                f"{body.rstrip()}\n\n{stop_line}\n",
                test_cause=bool(producer.is_test) or bool(owner.is_test),
                headers=stop_headers,
                kind="holiday_hours",
            )
            counters["sent"] += 1
        except Exception:  # noqa: BLE001 — one business never stops the run
            db.rollback()
            counters["failed"] += 1
            logger.warning("[HOLIDAY-HOURS] producer_id=%s failed", pid, exc_info=True)
            if claimed:
                _unclaim_season(db, pid, season.key)
    return counters
