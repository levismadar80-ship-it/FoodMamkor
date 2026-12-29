# guard-ok: backend/pyproject.toml is edit-denied for this session; Sapir adds this file to [tool.mypy].files (MEH-4406 PR body).
"""
Module:   holiday_campaign_auto
Purpose:  Write and approve the holiday campaign of each holiday with a page
          by itself, a week before it, so the subscribers hear about it with
          nobody pressing a button (Sapir 14/12/2026: «אוטומטי עם הסכמה»).
          Owns the text and time of that campaign (automatic_campaign), which
          the admin screen shows before the row exists.
Touches:  holiday_campaigns (inserts one approved row per holiday season).
          Reads producers and categories (the holiday page's category count).
Does NOT: send anything: services/holiday_campaigns.send_due sends an approved
          row to subscribers with recorded consent only, adds «פרסומת:»,
          skips Shabbat and festivals and holds the 30-day cap. Does NOT
          touch an admin's own campaign: a holiday that already has a row for
          this season (any status, a cancelled one included) gets none.
Related:  frontend/lib/holiday-pages.js (SLUGS, HOLIDAY_PAGE_MIN),
          frontend/lib/holidays.js (categorySlug), services/hebrew_calendar.py,
          services/holiday_campaigns_job.py (calls ensure_auto_campaigns),
          services/holiday_campaign_admin.py (the admin's view and changes)
History:  MEH-4406 (creation, 14/12/2026)
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.models.holiday_campaigns import HolidayCampaign
from app.models.models import Category, Producer
from app.models.utc_datetime import as_utc
from app.services.hebrew_calendar import NISAN, SIVAN, TISHRI, hebrew_to_gregorian
from app.services.producer_listing import is_business
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now
from app.utils.weekdays import HEBREW_DAY_NAMES

log = logging.getLogger(__name__)

KISLEV, SHEVAT = 9, 11  # months counted from Nisan, as hebrew_calendar does
# The campaign goes out this many days before the holiday, at SEND_TIME
# Israel; send_due moves it past Shabbat or a festival by itself.
DAYS_AHEAD = 7
SEND_TIME = time(10, 0)
# Below this many businesses the holiday page is thin (HOLIDAY_PAGE_MIN in
# frontend/lib/holiday-pages.js): no email sends people to it.
PAGE_MIN = 3


@dataclass(frozen=True)
class Holiday:
    key: str  # holiday_campaigns.holiday_key, frontend lib/holidays.js key
    name: str
    slug: str  # /producers/holiday/<slug>
    category: str  # categories.slug the holiday page lists


# MEH-4406: the holidays that have a page (frontend/lib/holiday-pages.js
# SLUGS ∩ a categorySlug). Pesach has no page, so no campaign.
HOLIDAYS: tuple[Holiday, ...] = (
    Holiday("rosh_hashana", "ראש השנה", "rosh-hashana", "honey"),
    Holiday("sukkot", "סוכות", "sukkot", "fruit"),
    Holiday("chanuka", "חנוכה", "hanukkah", "oil"),
    Holiday("tu_bishvat", "ט״ו בשבט", "tu-bishvat", "fruit"),
    Holiday("purim", "פורים", "purim", "chocolate"),
    Holiday("shavuot", "שבועות", "shavuot", "dairy"),
)

# The admin screen looks for these words, to say when a moved email makes them wrong.
A_WEEK = "בעוד שבוע"
SUBJECT = "{name} " + A_WEEK + ": בתי עסק מקומיים לקראת החג"
# The holiday begins the evening before its first day, and orders are planned
# for that evening (wording: Sapir 29/12/2026).
BODY = (
    "החג מתחיל ב{eve}, בערב.\n\n"
    "בעמוד החג ריכזנו בתי עסק מקומיים שמוכרים לקראתו. "
    "יש עוד זמן להזמין ולתאם איסוף או משלוח ישירות מול בית העסק."
)
_MONTHS = (
    "בינואר", "בפברואר", "במרץ", "באפריל", "במאי", "ביוני",
    "ביולי", "באוגוסט", "בספטמבר", "באוקטובר", "בנובמבר", "בדצמבר",
)  # fmt: skip


def _hebrew_date(key: str, hebrew_year: int) -> date:
    if key == "purim":
        # 14 Adar (Adar II in a leap year) is always 30 days before Pesach.
        return hebrew_to_gregorian(hebrew_year, NISAN, 15) - timedelta(days=30)
    month, day = {
        "rosh_hashana": (TISHRI, 1),
        "sukkot": (TISHRI, 15),
        "chanuka": (KISLEV, 25),
        "tu_bishvat": (SHEVAT, 15),
        "shavuot": (SIVAN, 6),
    }[key]
    return hebrew_to_gregorian(hebrew_year, month, day)


def next_day(key: str, today: date) -> date:
    """The next first day of this holiday on or after today."""
    year = today.year + 3760
    return min(
        d for y in (year, year + 1, year + 2) if (d := _hebrew_date(key, y)) >= today
    )


def day_text(day: date) -> str:
    """«יום ראשון, 13 בספטמבר» — the house date style, no year."""
    return f"{HEBREW_DAY_NAMES[day.weekday()]}, {day.day} {_MONTHS[day.month - 1]}"


def send_at_for(day: date) -> datetime:
    """Naive UTC, as holiday_campaigns.send_at is stored."""
    local = datetime.combine(
        day - timedelta(days=DAYS_AHEAD), SEND_TIME, tzinfo=ISRAEL_TZ
    )
    return local.astimezone(timezone.utc)


def page_business_count(db: Session, category: str) -> int:
    """How many businesses the holiday page lists; under PAGE_MIN nothing goes
    out, because the email would lead to a thin page."""
    return (
        db.query(Producer.id)
        .filter(is_business(), Producer.categories.any(Category.slug == category))
        .count()
    )


def leads_to_thin_page(db: Session, campaign: HolidayCampaign) -> bool:
    """Whether the email links to a holiday page with under PAGE_MIN
    businesses today. A campaign that links elsewhere is never thin."""
    for holiday in HOLIDAYS:
        if campaign.cta_path == holiday_page_path(holiday):
            return page_business_count(db, holiday.category) < PAGE_MIN
    return False


def holiday_page_path(holiday: Holiday) -> str:
    return f"/he/producers/holiday/{holiday.slug}"


def lock_season(db: Session, key: str) -> None:
    """One writer at a time per holiday, until the transaction ends. No unique
    constraint says «one row per season», so without it the hourly job and an
    admin's change could each insert one, and two emails would go out."""
    db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:k, 0))"),
        {"k": f"holiday_campaign:{key}"},
    )


def season_window(day: date) -> tuple[datetime, datetime]:
    """The send times that belong to this season of the holiday."""
    return (
        send_at_for(day) - timedelta(days=30),
        datetime.combine(day, time(23, 59), tzinfo=timezone.utc),
    )


def season_row(db: Session, key: str, day: date) -> HolidayCampaign | None:
    """The row of this holiday aimed at this season: an admin's own, a sent
    one, or one an admin cancelled (a cancel means «not this year»)."""
    start, end = season_window(day)
    return (
        db.query(HolidayCampaign)
        .filter(
            HolidayCampaign.holiday_key == key,
            HolidayCampaign.send_at >= start,
            HolidayCampaign.send_at <= end,
        )
        .order_by(HolidayCampaign.created_at.desc())
        .first()
    )


def automatic_campaign(holiday: Holiday, day: date) -> dict[str, Any]:
    """The email the calendar writes for this holiday. One owner of its text
    and time: the job inserts it and the admin screen shows it beforehand."""
    return {
        "holiday_key": holiday.key,
        "subject": SUBJECT.format(name=holiday.name),
        "body": BODY.format(eve=day_text(day - timedelta(days=1))),
        "cta_path": holiday_page_path(holiday),
        "send_at": send_at_for(day),
    }


def ensure_auto_campaigns(db: Session, now: datetime | None = None) -> int:
    """Approve the campaign of every holiday whose email is due within the
    next day and has no row yet. Returns how many were written."""
    at = now or utc_now()
    today = israel_today() if now is None else as_utc(at).astimezone(ISRAEL_TZ).date()
    written = 0
    for holiday in HOLIDAYS:
        day = next_day(holiday.key, today)
        # Written from the day before it is due to the day after, so the page
        # count is the one at send time, and a late start (a deploy, an outage)
        # never writes an email for a holiday a day or two away.
        if not DAYS_AHEAD - 1 <= (day - today).days <= DAYS_AHEAD + 1:
            continue
        lock_season(db, holiday.key)
        if season_row(db, holiday.key, day) is not None:
            continue
        if page_business_count(db, holiday.category) < PAGE_MIN:
            log.info(
                "[CAMPAIGN-AUTO] %s: page has fewer than %d businesses",
                holiday.key,
                PAGE_MIN,
            )
            continue
        db.add(
            HolidayCampaign(
                **automatic_campaign(holiday, day),
                status="approved",
                approved_at=as_utc(at),
                approved_by=None,
            )
        )
        written += 1
    db.commit()
    if written:
        log.info("[CAMPAIGN-AUTO] %d campaign(s) approved by the calendar", written)
    return written
