# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_price_change
Purpose:  Business terms §4 «change»: a new price list applies to a business only
          price_change_notice_days after it was told in writing. Sends that
          email once per business and list, and records the first day the new
          prices apply to it.
Touches:  billing_notices (kind `price_change`), through the claim-and-send of
          services/billing_notice.py; reads billing_tracks.
Does NOT: raise a price: a list with a higher price is not sent, because a
          rise needs the owner's new approval. Change a price or a track. Who pays by which list is read back from
          the same rows (services/billing_track.py lists_told), so a business
          that could not be told goes on paying the prices it knows.
Related:  app/pricing.py (PRICE_LISTS, PRICE_CHANGES_TO_ANNOUNCE) ·
          docs/PRICING.md «איך משנים מחיר».
History:  MEH-3180 (stage 5, 2026-12-24).
"""

from __future__ import annotations

import logging
from datetime import date, timedelta
from typing import Any

from sqlalchemy.orm import Session

from app import pricing
from app.config import settings
from app.models.billing import BusinessBilling
from app.models.billing_accounts import BillingNotice
from app.models.models import Producer
from app.models.utc_datetime import as_utc
from app.pricing import PriceList
from app.sentry import capture_background_exception
from app.services import billing_track
from app.services.billing_notice import (
    CHARGED_STATES,
    AlreadySent,
    NotDelivered,
    _bags_on,  # noqa: PLC2701 — the words and the send of every billing notice
    _choose_link,  # noqa: PLC2701
    _Letter,  # noqa: PLC2701
    _notice_day,  # noqa: PLC2701
    _percent,  # noqa: PLC2701
    _price_text,  # noqa: PLC2701
    _send_letter,  # noqa: PLC2701
)
from app.services.billing_statement import Subscription
from app.services.weekly_owner_summary import (
    _owner,  # noqa: PLC2701 — the verified, unblocked owner, one definition
)
from app.utils.clock import ISRAEL_TZ, utc_now

logger = logging.getLogger(__name__)

KIND = "price_change"


# ---------- the words ----------


def changed_lines(old: PriceList, new: PriceList) -> list[str]:
    """One line for every price that differs, the new one first."""
    lines = [
        (
            "עמלה בלי מנוי",
            _percent(new.paid_booking_percent),
            _percent(old.paid_booking_percent),
        ),
        (
            "עמלה עם מנוי",
            _percent(new.subscriber_booking_percent),
            _percent(old.subscriber_booking_percent),
        ),
        (
            "מנוי חודשי",
            _price_text(new.subscription_monthly_agorot),
            _price_text(old.subscription_monthly_agorot),
        ),
        (
            "מנוי שנתי",
            _price_text(new.subscription_yearly_agorot),
            _price_text(old.subscription_yearly_agorot),
        ),
        (
            "סכום ההזמנות בחודש שאין עליו עמלה",
            _price_text(new.threshold_paid_bookings_agorot),
            _price_text(old.threshold_paid_bookings_agorot),
        ),
        (
            "הסכום הקטן ביותר שגובים בחודש",
            _price_text(new.min_charge_agorot),
            _price_text(old.min_charge_agorot),
        ),
        (
            "ימים לכתוב לנו על הזמנה שלא התקיימה, מקבלת הסיכום החודשי",
            str(new.dispute_days),
            str(old.dispute_days),
        ),
    ]
    if _bags_on():
        lines += [
            (
                "עמלה בלי מנוי על כל סל הפתעה שנאסף",
                _price_text(new.rescue_bag_fee_agorot),
                _price_text(old.rescue_bag_fee_agorot),
            ),
            (
                "עמלה עם מנוי על כל סל הפתעה שנאסף",
                _price_text(new.subscriber_bag_fee_agorot),
                _price_text(old.subscriber_bag_fee_agorot),
            ),
        ]
    return [f"{what}: {to} במקום {was}" for what, to, was in lines if to != was]


def _own_fee(old: int | float, new: int | float) -> str:
    if old == new:
        return f"העמלה שלכם לא משתנה: {_percent(new)}."
    return f"העמלה שלכם תהיה {_percent(new)} במקום {_percent(old)}."


def _own_words(
    db: Session, producer: Any, starts: date, old: PriceList, new: PriceList
) -> str:
    """What changes for this business, with its own numbers."""
    reduced = _own_fee(old.subscriber_booking_percent, new.subscriber_booking_percent)
    notice = billing_track.open_notice(db, producer.id)
    if billing_track.at_reduced_rate(db, producer, notice):
        return (
            "אצלכם: הצטרפתם בתקופת ההשקה, ולכן קיבלתם במתנה את העמלה של מנוי, "
            f"בלי דמי מנוי. {reduced} דמי מנוי עדיין לא תשלמו, ולפני שהמתנה "
            "תיגמר נודיע לכם."
        )
    row: Any = billing_track.running_track(db, producer.id)
    if row is None or notice is not None:
        return ""  # it may still choose, or choose again: every line may be about it
    if row.track == "yearly":
        end = Subscription("yearly", row.starts_on).end()
        if end is None or end <= starts:
            return ""
        last = _notice_day(end - timedelta(days=1))
        return (
            f"אצלכם: יש לכם מנוי שנתי, ולכן עד {last}, כולל, לא משתנה דבר. "
            "אחרי התאריך הזה יחולו גם עליכם המחירים החדשים."
        )
    if row.track == "monthly":
        price = ""
        if old.subscription_monthly_agorot != new.subscription_monthly_agorot:
            price = (
                f"דמי המנוי יהיו {_price_text(new.subscription_monthly_agorot)} לחודש "
                f"במקום {_price_text(old.subscription_monthly_agorot)}, החל "
                f"בתשלום החודשי הראשון מ-{_notice_day(starts)} והלאה. "
            )
        return (
            f"אצלכם: יש לכם מנוי חודשי. {reduced} {price}"
            "אפשר לבטל את המנוי בכל רגע, והוא נשאר פעיל עד סוף החודש ששילמתם עליו."
        )
    plain = _own_fee(old.paid_booking_percent, new.paid_booking_percent)
    return f"אצלכם: אתם בלי מנוי. {plain}"


def build_price_change_email(
    business: str, starts: date, lines: list[str], own: str
) -> tuple[str, str]:
    """(subject, body). `starts` is the first day of the new prices."""
    day = _notice_day(starts)
    changes = "\n".join(f"- {line}" for line in lines)
    own_part = f"{own}\n\n" if own else ""
    body = (
        f"שלום {business},\n\n"
        f"ב-{day} משתנים המחירים שבתי עסק משלמים למהמקור. "
        f"עד {_notice_day(starts - timedelta(days=1))}, כולל, נשארים המחירים של היום.\n\n"
        f"{own_part}"
        f"כל השינויים במחירון:\n{changes}\n\n"
        f"החנות שלכם נשארת בחינם. על הזמנות שנספרו לפני {day} תשלמו את העמלה "
        "הקודמת. אין צורך לעשות דבר. מי שלא רוצה את המחירים החדשים יכול להפסיק "
        "בכל רגע לקבל הזמנות והרשמות בתשלום דרך מהמקור.\n\n"
        f"המחירון המלא: {settings.frontend_url}/he/join/pricing\n"
        f"המסלול שלכם היום: {_choose_link()}\n\n"
        "צוות מהמקור"
    )
    return f"מהמקור: המחירים לבתי עסק משתנים ב-{day}", body


# ---------- sending ----------


def first_day_of(new: PriceList, sent_on: date) -> date:
    """The first day `new` applies to a business told on `sent_on`: the list's
    own date, or the first 1st of a month after the notice days when it was
    told late. Always a 1st: the threshold is one amount for a whole month."""
    earliest = sent_on + timedelta(
        days=pricing.price_list_on(sent_on).price_change_notice_days + 1
    )
    day = max(earliest, date.fromisoformat(new.effective_from))
    if day.day == 1:
        return day
    return (day.replace(day=1) + timedelta(days=32)).replace(day=1)


def _to_announce(told: list[tuple[int, date]], today: date) -> list[PriceList]:
    """The approved lists this business does not know, the oldest first. A list
    that a newer one already replaced is skipped."""
    known = max(version for version, _ in told)
    return [
        pricing.PRICE_LISTS[version]
        for version in sorted(pricing.PRICE_CHANGES_TO_ANNOUNCE)
        if version > known and version >= pricing.price_list_on(today).version
    ]


def _tell(db: Session, producer: Any) -> bool:
    now = utc_now()
    today = as_utc(now).astimezone(ISRAEL_TZ).date()
    told = billing_track.lists_told(db, producer.id)
    for new in _to_announce(told, today) if told else ():
        starts = first_day_of(new, today)
        old = pricing.price_list_told(told, starts)
        if pricing.raises_a_price(old, new):
            # Only with a new approval, which is not built (§4 «change»).
            # Unsent, so the business stays on the prices it knows.
            logger.error("[BILLING-NOTICE] a list that raises a price was not sent")
            return False
        lines = changed_lines(old, new)
        if lines:
            break
        # Nothing it pays changes: it stays on the list it knows, and the next
        # approved list is looked at now, not when it already applies.
    else:
        return False
    owner = _owner(db, producer.id)
    if owner is None or owner.is_test:
        logger.error("[BILLING-NOTICE] no owner email for a price change")
        return False
    subject, body = build_price_change_email(
        str(producer.name), starts, lines, _own_words(db, producer, starts, old, new)
    )
    ends_on = starts - timedelta(days=1)
    letter = _Letter(KIND, subject, body, ends_on, new.version, now, str(new.version))
    _send_letter(db, producer, owner, letter)
    db.commit()
    return True


def send_price_change_notices(db: Session) -> int:
    """Tell every business that pays, or was told it will, about the next
    approved price list. A business that was not told keeps its prices, so a
    failed send costs it nothing and the next run tries again."""
    if not pricing.BILLING_NOTICES_OPEN or not pricing.PRICE_CHANGES_TO_ANNOUNCE:
        return 0
    started = (
        db.query(BillingNotice.id)
        .filter(
            BillingNotice.producer_id == Producer.id,
            BillingNotice.kind == "start",
            BillingNotice.sent_at.isnot(None),
        )
        .exists()
    )
    rows = (
        db.query(Producer)
        .join(BusinessBilling, BusinessBilling.producer_id == Producer.id)
        .filter(
            BusinessBilling.state.in_(("notice", *CHARGED_STATES)),
            Producer.is_test.is_(False),
            started,
        )
        .all()
    )
    sent = 0
    for producer in rows:
        try:
            sent += _tell(db, producer)
        except (AlreadySent, NotDelivered):
            logger.error("[BILLING-NOTICE] a price change was not sent")
        except Exception as exc:  # noqa: BLE001 — isolate one business
            db.rollback()
            capture_background_exception(exc, task="billing_notice.price_change")
    return sent
