"""
Module:   freshness_month_numbers
Purpose:  Last calendar month's numbers for the one monthly owner email on the
          1st (MEH-3194, Sapir 24/11: one monthly touch, value before any
          bill): bookings through the site and their value first, then page
          views and clicks. Also the subject line those numbers lead with.
Touches:  reads billable_events (billing_summary.summarize), product_orders
          (product_order_month, MEH-3980) and the analytics
          tables (producer_insights.metric_count_between). Writes nothing.
Does NOT: send or schedule anything (services/page_freshness.py does); count
          anything itself; mention a fee, a threshold or a price — this is
          value, never a bill.
Related:  backend/app/services/weekly_owner_summary.py `_rows` (same labels,
          same "hide a zero row" rule) · backend/app/utils/money.py
          `shekels_text` (the shared shekel format).
History:  MEH-3194 (creation); MEH-3980 (product orders counted in);
          MEH-4404 (the month before for views and WhatsApp clicks, and no
          block for a thin month).
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import TypedDict
from uuid import UUID

from sqlalchemy.orm import Session

from app.market import MARKET  # MEH-4443
from app.services.billing_summary import Month, summarize
from app.services.product_order_month import month_product_orders
from app.services.producer_insights import metric_count_between
from app.services.weekly_owner_summary import MIN_VIEWS
from app.utils.clock import ISRAEL_TZ
from app.utils.money import shekels_text

# Copy approved by Sapir 24/11/2026 («מאשרת מה שתחליט», MEH-3194), after
# hebrew-content-writer + clarify. Neutral wording (BRAND.md §9).
HEBREW_MONTHS = (
    "ינואר",
    "פברואר",
    "מרץ",
    "אפריל",
    "מאי",
    "יוני",
    "יולי",
    "אוגוסט",
    "ספטמבר",
    "אוקטובר",
    "נובמבר",
    "דצמבר",
)


# MEH-4404: a month with no booking and no click is shown only from MIN_VIEWS
# views (imported: one threshold for the weekly and the monthly email,
# MEH-3476); below it the email keeps its plain «הכול עדיין נכון?» subject.
# MEH-4404: a row is compared with the month before only when BOTH months have
# at least this many, so «3 לעומת 1» never reads as a trend.
MIN_COMPARE = 5
# The rows that carry the month before (Sapir 7/12: views and WhatsApp).
COMPARED = ("profile_views", "whatsapp_clicks")


class MonthNumbers(TypedDict):
    bookings: int
    value_agorot: int
    profile_views: int
    whatsapp_clicks: int
    contact_clicks: int


def israel_month(now: datetime) -> Month:
    """The Israel calendar month that `now` (aware) falls in."""
    local = now.astimezone(ISRAEL_TZ)
    return Month(local.year, local.month)


def month_name(month: Month) -> str:
    return HEBREW_MONTHS[month.month - 1]


def month_numbers(db: Session, producer_id: UUID, month: Month) -> MonthNumbers:
    """One business, one Israel calendar month."""
    ledger = summarize(db, producer_id, month)
    # MEH-3980 · MEH-4320: product orders handed before MEH-4320 have no
    # ledger row; month_product_orders returns only those, so nothing is
    # counted twice, and the email and the dashboard line agree.
    orders = month_product_orders(db, producer_id, month)
    # The analytics columns are naive UTC (producer_insights.WindowFilter).
    span = tuple(
        t.astimezone(timezone.utc).replace(tzinfo=None)
        for t in (month.start(), month.next().start())
    )
    start, end = span

    def count(metric: str) -> int:
        return metric_count_between(db, producer_id, metric, (start, end))

    return {
        "bookings": int(ledger["bookings"]) + orders["product_orders"],
        "value_agorot": int(ledger["value_agorot"])
        + orders["product_orders_value_agorot"],
        "profile_views": count("profile_views"),
        "whatsapp_clicks": count("whatsapp_clicks"),
        "contact_clicks": count("contact_clicks"),
    }


def thin(n: MonthNumbers) -> bool:
    """MEH-4404: nothing worth a block — no booking, no click, and fewer than
    MIN_VIEWS views. Only measured numbers are shown, and not too few."""
    clicks = n["bookings"] + n["whatsapp_clicks"] + n["contact_clicks"]
    return clicks == 0 and n["profile_views"] < MIN_VIEWS


def _versus(
    key: str, n: MonthNumbers, before: MonthNumbers | None, month: Month
) -> str:
    """« (לעומת N באוקטובר)» after a compared row, or ""."""
    if before is None or key not in COMPARED:
        return ""
    now, then = n[key], before[key]  # type: ignore[literal-required]
    if min(now, then) < MIN_COMPARE:
        return ""
    return f" (לעומת {then} ב{month_name(month.previous())})"


def rows(
    n: MonthNumbers, month: Month, before: MonthNumbers | None = None
) -> list[tuple[str, str]]:
    """Label → shown value, bookings first. A zero row is left out, so the
    email never says «שווי 0 ₪» (card acceptance: 0 / 1 / many). `before` is
    the month before `month`; views and WhatsApp clicks carry it (MEH-4404)."""
    candidates = [
        ("הזמנות והרשמות דרך האתר", "bookings", str(n["bookings"])),
        (
            "שווי ההזמנות",
            "value_agorot",
            f"{shekels_text(n['value_agorot'])} {MARKET.currency_symbol}",
        ),
        ("צפיות בעמוד", "profile_views", str(n["profile_views"])),
        ("קליקים בוואטסאפ", "whatsapp_clicks", str(n["whatsapp_clicks"])),
        ("קליקים על טלפון, אתר ועוד", "contact_clicks", str(n["contact_clicks"])),
    ]
    return [
        (label, shown + _versus(key, n, before, month))
        for label, key, shown in candidates
        if n[key] > 0  # type: ignore[literal-required]
    ]


def subject(name: str, month: Month, n: MonthNumbers) -> str | None:
    """Bookings lead, then views. None when the month had neither, or was
    thin (MEH-4404): the caller keeps its own «הכול עדיין נכון?» subject."""
    if thin(n):
        return None
    head = f"{name} ב{month_name(month)}"
    if n["bookings"] == 1:
        return f"{head}: הזמנה אחת דרך מהמקור"
    if n["bookings"] > 1:
        return f"{head}: {n['bookings']} הזמנות דרך מהמקור"
    if n["profile_views"] == 1:
        return f"{head}: צפייה אחת בעמוד"
    if n["profile_views"] > 1:
        return f"{head}: {n['profile_views']} צפיות בעמוד"
    return None


def block(
    name: str, month: Month, n: MonthNumbers, before: MonthNumbers | None = None
) -> str:
    """The plain-text block, ending in a blank line; "" when the month is
    thin (MEH-4404) or every number is 0."""
    if thin(n):
        return ""
    shown = rows(n, month, before)
    if not shown:
        return ""
    heading = f"כך נראה {month_name(month)} בעמוד של {name} במהמקור:"
    lines = "\n".join(f"{label}: {value}" for label, value in shown)
    return f"{heading}\n{lines}\n\n"
