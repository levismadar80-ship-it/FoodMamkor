# guard-ok: backend/pyproject.toml is edit-denied for this session; Sapir adds this file to [tool.mypy].files (MEH-4406 PR body).
"""
Module:   holiday_campaign_auto
Purpose:  Write and approve the holiday campaign of each holiday with a page
          by itself, a week before it, so the subscribers hear about it with
          nobody pressing a button (Sapir 14/12/2026: «אוטומטי עם הסכמה»).
Touches:  holiday_campaigns (inserts one approved row per holiday season).
          Reads producers and categories (the holiday page's category count).
Does NOT: send anything: services/holiday_campaigns.send_due sends an approved
          row to subscribers with recorded consent only, adds «פרסומת:»,
          skips Shabbat and festivals and holds the 30-day cap. Does NOT
          touch an admin's own campaign: a holiday that already has a row for
          this season (any status, a cancelled one included) gets none.
Related:  frontend/lib/holiday-pages.js (SLUGS, HOLIDAY_PAGE_MIN),
          frontend/lib/holidays.js (categorySlug), services/hebrew_calendar.py,
          services/holiday_campaigns_job.py (calls ensure_auto_campaigns)
History:  MEH-4406 (creation, 14/12/2026)
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy.orm import Session

from app.models.holiday_campaigns import HolidayCampaign
from app.models.models import Category, Producer
from app.models.utc_datetime import as_utc
from app.services.hebrew_calendar import NISAN, SIVAN, TISHRI, hebrew_to_gregorian
from app.services.producer_listing import is_business
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now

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

SUBJECT = "{name} בעוד שבוע: בתי עסק מקומיים לקראת החג"
BODY = (
    "תאריך החג: {day}.\n\n"
    "בעמוד החג ריכזנו בתי עסק מקומיים שמוכרים לקראתו. "
    "יש עוד זמן להזמין ולתאם איסוף או משלוח ישירות מול בית העסק."
)
_WEEKDAYS = (
    "יום שני",
    "יום שלישי",
    "יום רביעי",
    "יום חמישי",
    "יום שישי",
    "שבת",
    "יום ראשון",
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
    return f"{_WEEKDAYS[day.weekday()]}, {day.day} {_MONTHS[day.month - 1]}"


def send_at_for(day: date) -> datetime:
    """Naive UTC, as holiday_campaigns.send_at is stored."""
    local = datetime.combine(
        day - timedelta(days=DAYS_AHEAD), SEND_TIME, tzinfo=ISRAEL_TZ
    )
    return local.astimezone(timezone.utc)


def _page_has_businesses(db: Session, category: str) -> bool:
    count = (
        db.query(Producer.id)
        .filter(is_business(), Producer.categories.any(Category.slug == category))
        .limit(PAGE_MIN)
        .count()
    )
    return count >= PAGE_MIN


def _has_row_this_season(db: Session, key: str, day: date) -> bool:
    """Any row for this holiday aimed at this season: an admin's own, a sent
    one, or one an admin cancelled (a cancel means «not this year»)."""
    start = send_at_for(day) - timedelta(days=30)
    end = datetime.combine(day, time(23, 59))
    return (
        db.query(HolidayCampaign.id)
        .filter(
            HolidayCampaign.holiday_key == key,
            HolidayCampaign.send_at >= start,
            HolidayCampaign.send_at <= end,
        )
        .first()
        is not None
    )


def ensure_auto_campaigns(db: Session, now: datetime | None = None) -> int:
    """Approve the campaign of every holiday whose email is due within the
    next day and has no row yet. Returns how many were written."""
    at = now or utc_now()
    today = (
        israel_today()
        if now is None
        else at.replace(tzinfo=timezone.utc).astimezone(ISRAEL_TZ).date()
    )
    written = 0
    for holiday in HOLIDAYS:
        day = next_day(holiday.key, today)
        # Written from the day before it is due to the day after, so the page
        # count is the one at send time, and a late start (a deploy, an outage)
        # never writes an email for a holiday a day or two away.
        if not DAYS_AHEAD - 1 <= (day - today).days <= DAYS_AHEAD + 1:
            continue
        if _has_row_this_season(db, holiday.key, day):
            continue
        if not _page_has_businesses(db, holiday.category):
            log.info(
                "[CAMPAIGN-AUTO] %s: page has fewer than %d businesses",
                holiday.key,
                PAGE_MIN,
            )
            continue
        db.add(
            HolidayCampaign(
                holiday_key=holiday.key,
                subject=SUBJECT.format(name=holiday.name),
                body=BODY.format(name=holiday.name, day=day_text(day)),
                cta_path=f"/he/producers/holiday/{holiday.slug}",
                send_at=send_at_for(day),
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
