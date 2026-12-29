# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_notice
Purpose:  The written notices business terms §4 requires before a business is charged,
          and before a launch joiner's reduced rate ends: sends each one once
          and records the day it left. Two reminders before a notice ends, a
          confirmation of what the owner approved, and an email when it ended
          with no approval.
Touches:  billing_notices; reads billing_statements (the reduced months that
          were charged); business_billing and billing_tracks through
          services/billing_track.py; sends the notice through Resend and
          queues the other emails in email_outbox.
Does NOT: send the first notice (`start`) without an admin's click, or any
          notice while pricing.BILLING_NOTICES_OPEN is False. Does NOT charge.
Related:  app/services/billing_track.py (what may be chosen, and the end) ·
          app/routers/billing.py · docs/PRICING.md · business terms §4.
History:  MEH-3180 (stage 3, 2026-12-23; the end of the reduced months, stage
          4, 2026-12-24).

The row is the proof of the 60 days, so `sent_at` is written only after the
mail service took the email (send_email_result, not the outbox: an outbox row
says «owed», not «sent»). A crash between the two leaves a claim with no
`sent_at`; it counts as not sent, and after CLAIM_MINUTES the admin may press
again. The business may then get the email twice, and only the later one counts.
A notice whose email came back counts as not sent (billing_notice_reach.py).

An account notice: the owner cannot opt out of it (owner_email_prefs).
"""

from __future__ import annotations

import logging
from calendar import monthrange
from datetime import date, datetime, timedelta
from typing import Any, NamedTuple
from uuid import UUID

from sqlalchemy import and_, func, or_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app import pricing
from app.config import settings
from app.constants import TERMS_VERSION
from app.market import MARKET
from app.models.billing import BusinessBilling
from app.models.billing_accounts import BillingNotice, BillingStatement
from app.models.models import Producer, User
from app.models.utc_datetime import as_utc
from app.pricing import PriceList
from app.sentry import capture_background_exception
from app.services.business_owner import verified_owner
from app.services import billing_mail, billing_track
from app.services.capabilities import TRACK_NOTICES, billing_state
from app.services.document_expiry_email import (
    catch_up_since,  # the last sending day, or earlier when runs were missed
)
from app.services.email import send_email_result
from app.services.email_outbox import enqueue_email
from app.services.hebrew_calendar import is_rest_day
from app.services.job_heartbeat import (
    BILLING_NOTICE_CRON,
    BILLING_NOTICE_TZ,
    cron_monitor_config,
    heartbeat,
)
from app.services.producer_listing import is_business_row
from app.services.rescue_reads import rescue_bags_enabled
from app.services.rescue_reminders import (
    _already_ran,  # noqa: PLC2701 — one run per kind per Israel day
)
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now
from app.utils.money import shekels_text

logger = logging.getLogger(__name__)

KIND_NOTICE = "billing_notice"
KIND_REMINDER = "billing_notice_reminder"
KIND_TRACK = "billing_track"
KIND_STOPPED = "billing_stopped"
REMIND_DAYS_BEFORE = (14, 3)
CLAIM_MINUTES = 5
# While `joiner_end` runs the business stays in its state and keeps being
# charged: only `start` moves it to «notice».
CHARGED_STATES = ("active", "unpaid")


class NoticesClosed(Exception):
    """pricing.BILLING_NOTICES_OPEN is False."""


class NotEligible(Exception):
    """Not a live business, or it already left the launch state."""


class NoOwnerEmail(Exception):
    """No unblocked owner with a verified email: nobody to notify."""


class AlreadySent(Exception):
    """This business already got this notice, or it is being sent now."""


class NotDelivered(Exception):
    """The mail service did not take the email."""


# ---------- the words ----------


def _notice_day(day: date) -> str:
    return f"{day:%d.%m.%Y}"


def _price_text(agorot: int) -> str:
    return f"{shekels_text(agorot)} {MARKET.currency_symbol}"


def _percent(value: float) -> str:
    return f"{value:g}%"


def _choose_link() -> str:
    return f"{settings.frontend_url}/he/producer/dashboard/billing"


def _terms_link() -> str:
    return f"{settings.frontend_url}/he/terms/business#pricing"


def _bags_on() -> bool:
    """Rescue bags are a pilot; while it is off no owner reads about them."""
    return rescue_bags_enabled()


def _commission_words(pl: PriceList, *, reduced: bool) -> str:
    """«5% על הזמנה בתשלום», and the fixed fee of a bag while bags are on."""
    percent = pl.subscriber_booking_percent if reduced else pl.paid_booking_percent
    fee = pl.subscriber_bag_fee_agorot if reduced else pl.rescue_bag_fee_agorot
    bag = f" ו-{_price_text(fee)} על סל הפתעה שנאסף" if _bags_on() else ""
    return f"{_percent(percent)} על הזמנה בתשלום{bag}"


def _joiner_commission_words(pl: PriceList) -> str:
    """The reduced commission, next to the one it replaces."""
    return _commission_words(pl, reduced=True).replace(
        "על הזמנה בתשלום",
        f"על הזמנה בתשלום במקום {_percent(pl.paid_booking_percent)}",
    )


def track_words(track: str, pl: PriceList, *, joiner: bool) -> str:
    """One track in one line, with its prices."""
    reduced = _commission_words(pl, reduced=True)
    if track == "monthly":
        return (
            f"מנוי חודשי: {_price_text(pl.subscription_monthly_agorot)} לחודש, גם בחודש בלי הזמנות, "
            f"ועמלה של {reduced}"
        )
    if track == "yearly":
        return (
            f"מנוי שנתי: {_price_text(pl.subscription_yearly_agorot)} לשנה, גם אם אין הזמנות, "
            f"ועמלה של {reduced}"
        )
    if joiner:
        return (
            f"עמלה מופחתת בלי דמי מנוי: {_joiner_commission_words(pl)}, "
            f"ב-{pl.launch_joiner_months} החודשים הראשונים עם חיוב. "
            "חודש בלי חיוב לא נספר. "
            "לפני שההנחה נגמרת נודיע לכם במייל, ותבחרו איך להמשיך"
        )
    return f"בלי מנוי: עמלה של {_commission_words(pl, reduced=False)}, ובלי דמי מנוי"


def _counted_words() -> str:
    """What the commission is on. An owner read «free» next to a commission
    and could not tell what an «order» is (Sapir, 24/12/2026)."""
    bags = ", סלי הפתעה" if _bags_on() else ""
    return (
        "החנות שלכם נשארת בחינם. העמלה היא רק על מה שלקוחות מזמינים מכם "
        f"בתשלום דרך מהמקור: מוצרים, קבוצות רכישה{bags} "
        "והרשמות בתשלום לאירוע, לסדנה או לחוויה."
    )


def _pays_reduced(track: str | None, *, joiner: bool) -> bool:
    return joiner or track in ("monthly", "yearly")


def _threshold_words(pl: PriceList, *, reduced: bool) -> str:
    """What the commission is on, with an example at the rate she pays. The
    example amount is the price page's (lib/pricing.js monthAbove)."""
    threshold = pl.threshold_paid_bookings_agorot
    percent = pl.subscriber_booking_percent if reduced else pl.paid_booking_percent
    above = threshold * 3
    booking = [("event_registration", 1, above, pricing.percent_of(above, percent))]
    (fee,) = pricing.fees_above_threshold(booking, threshold)
    return (
        f"על {_price_text(threshold)} הראשונים בכל חודש אין עמלה, עם מנוי או בלי. "
        "העמלה היא רק על מה שמעבר לזה. "
        f"לדוגמה, כשהעמלה {_percent(percent)}: על הזמנות ב-{_price_text(above)} "
        f"משלמים {_price_text(fee)}."
    )


def _no_approval_words(ends_on: date) -> str:
    """No answer is not a yes: no charge, and no new paid orders either."""
    day = _notice_day(ends_on)
    return (
        "לא נחייב אתכם בלי אישור. "
        f"אם לא תאשרו עד {day}, הזמנות חדשות בתשלום ייעצרו עד שתאשרו."
    )


def _reduced_ends_words(ends_on: date) -> str:
    """The same rule for a business that is charged already, at the launch
    joiner's rate: it holds for every booking counted until the last day."""
    day, after = _notice_day(ends_on), _notice_day(ends_on + timedelta(days=1))
    return (
        f"אם עד {day} לא תבחרו מסלול ולא תאשרו את תנאי התשלום, הזמנות חדשות "
        f"בתשלום דרך מהמקור ייעצרו ב-{after} עד שתאשרו. החנות תישאר בחינם, "
        f"ועל הזמנות מ-{after} ואילך לא תחויבו."
    )


def _joiner_approves_words(ends_on: date) -> str:
    return (
        f"אין צורך לבחור מסלול. צריך רק לאשר את תנאי התשלום עד {_notice_day(ends_on)}."
    )


def build_notice_email(
    business: str, ends_on: date, pl: PriceList, *, joiner: bool
) -> tuple[str, str]:
    """(subject, body) of the notice itself."""
    starts = _notice_day(ends_on + timedelta(days=1))
    subject = f"מהמקור: מ-{starts} מתחילה עמלה על הזמנות בתשלום"
    opening = (
        f"שלום {business},\n\n"
        f"מ-{starts} נתחיל לגבות מבתי העסק עמלה על הזמנות בתשלום שמגיעות "
        f"דרך מהמקור. עד {_notice_day(ends_on)}, כולל, הכול בחינם.\n\n"
        f"{_counted_words()}\n\n"
        "תנאי השימוש התעדכנו. כל מה שקשור לתשלום נמצא בסעיף 4 של התנאים לבתי עסק: "
        f"{_terms_link()}\n\n"
    )
    limits = (
        f"{_threshold_words(pl, reduced=joiner)} "
        "פניות בוואטסאפ, בטלפון ובמייל והרשמות בחינם אינן נספרות. "
        f"כל המחירים: {settings.frontend_url}/he/join/pricing\n\n"
    )
    if joiner:
        body = (
            f"{opening}"
            "הצטרפתם בתקופת ההשקה, ולכן קיבלתם:\n"
            f"{track_words('commission', pl, joiner=True)}.\n\n"
            f"{limits}"
            f"{_joiner_approves_words(ends_on)} {_no_approval_words(ends_on)}\n\n"
            f"לאישור: {_choose_link()}"
        )
    else:
        tracks = "\n".join(
            f"- {track_words(t, pl, joiner=False)}"
            for t in billing_track.offered_tracks(reduced=False)
        )
        body = (
            f"{opening}"
            "כדי להמשיך לקבל הזמנות בתשלום בוחרים מסלול, ומאשרים את תנאי "
            f"התשלום, עד {_notice_day(ends_on)}, כולל. אלה המסלולים:\n{tracks}\n\n"
            f"{limits}"
            f"{_no_approval_words(ends_on)}\n\n"
            f"לבחירה ולאישור: {_choose_link()}"
        )
    return subject, f"{body}\n\nצוות מהמקור"


def build_joiner_end_email(
    business: str, ends_on: date, pl: PriceList, months: int, had: PriceList
) -> tuple[str, str]:
    """(subject, body): the reduced months are over, choose how to go on. `had`
    is the list it pays by today, `pl` the one of the first day after."""
    ends, starts = _notice_day(ends_on), _notice_day(ends_on + timedelta(days=1))
    tracks = "\n".join(
        f"- {track_words(t, pl, joiner=False)}"
        for t in billing_track.offered_tracks(reduced=False)
    )
    body = (
        f"שלום {business},\n\n"
        "הצטרפתם בתקופת ההשקה, ולכן קיבלתם במתנה עמלה מופחתת של "
        f"{_percent(had.subscriber_booking_percent)} ל-{months} חודשים שבהם שילמתם "
        f"עמלה. {months} החודשים הסתיימו. כדי שיהיה לכם זמן לבחור, העמלה המופחתת "
        f"נמשכת עד {ends}, כולל.\n\n"
        f"עד אז צריך לבחור איך להמשיך מ-{starts} ולאשר את תנאי התשלום:\n{tracks}\n\n"
        "כל מה שקשור לתשלום נמצא בסעיף 4 של התנאים לבתי עסק: "
        f"{_terms_link()}\n\n"
        f"{_threshold_words(pl, reduced=False)} "
        f"כל המחירים: {settings.frontend_url}/he/join/pricing\n\n"
        f"{_reduced_ends_words(ends_on)}\n\n"
        f"לבחירה ולאישור: {_choose_link()}\n\n"
        "צוות מהמקור"
    )
    return f"מהמקור: העמלה המופחתת שלכם נגמרת ב-{ends}", body


def build_reminder_email(  # noqa: PLR0913 — the facts one reminder states
    business: str,
    ends_on: date,
    chosen: str | None,
    pl: PriceList,
    *,
    joiner: bool,
    reduced_ends: bool = False,
) -> tuple[str, str]:
    """`reduced_ends`: the notice is `joiner_end`, so a commission is paid
    already and what changes is its rate."""
    subject = f"מהמקור: עד {_notice_day(ends_on)} בוחרים מסלול ומאשרים את תנאי התשלום"
    change = f"אפשר לבחור או לשנות עד {_notice_day(ends_on)}, כולל.\nלבחירה: {_choose_link()}"
    if chosen is not None and joiner:
        subject = f"מהמקור: מ-{_notice_day(ends_on + timedelta(days=1))} מתחילה עמלה"
        now = f"זה המסלול שאישרתם:\n{track_words(chosen, pl, joiner=True)}."
        change = f"לפרטים: {_choose_link()}"
    elif chosen is not None:
        subject = f"מהמקור: אפשר לשנות את הבחירה עד {_notice_day(ends_on)}"
        now = f"זו הבחירה שלכם כרגע:\n{track_words(chosen, pl, joiner=False)}."
    elif joiner:
        subject = f"מהמקור: צריך לאשר את תנאי התשלום עד {_notice_day(ends_on)}"
        now = (
            f"הצטרפתם בתקופת ההשקה, ולכן קיבלתם:\n{track_words('commission', pl, joiner=True)}.\n\n"
            f"{_joiner_approves_words(ends_on)} {_no_approval_words(ends_on)}"
        )
        change = f"לאישור: {_choose_link()}"
    else:
        tracks = "\n".join(
            f"- {track_words(t, pl, joiner=False)}"
            for t in billing_track.offered_tracks(reduced=False)
        )
        now = (
            f"עוד לא בחרתם איך להמשיך. אלה האפשרויות:\n{tracks}\n\n"
            f"{_reduced_ends_words(ends_on) if reduced_ends else _no_approval_words(ends_on)}"
        )
        change = (
            f"בוחרים ומאשרים עד {_notice_day(ends_on)}, כולל. "
            "אפשר לשנות את הבחירה עד אותו יום.\n"
            f"לבחירה ולאישור: {_choose_link()}"
        )
    opening = (
        f"מ-{_notice_day(ends_on + timedelta(days=1))} מתחילה עמלה על הזמנות בתשלום "
        f"דרך מהמקור. {_counted_words()}"
    )
    if reduced_ends:
        opening = f"העמלה המופחתת שלכם נגמרת ב-{_notice_day(ends_on)}, כולל."
    body = (
        f"שלום {business},\n\n{opening}\n\n{now}\n\n"
        f"{_threshold_words(pl, reduced=_pays_reduced(chosen, joiner=joiner))}\n\n"
        f"{change}\n\n"
        "צוות מהמקור"
    )
    return subject, body


def build_track_email(  # noqa: PLR0913 — the facts one confirmation states
    business: str,
    track: str,
    starts: date,
    pl: PriceList,
    *,
    joiner: bool,
    approved_on: date,
    change_until: date | None,
) -> tuple[str, str]:
    """The confirmation of what the owner approved, and since when."""
    subject = "מהמקור: האישור שלכם נשמר"
    change = (
        f"אפשר לשנות עד {_notice_day(change_until)}, כולל.\n" if change_until else ""
    )
    body = (
        f"שלום {business},\n\n"
        f"רשמנו את האישור שלכם מ-{_notice_day(approved_on)}. "
        f"המסלול שלכם מ-{_notice_day(starts)}:\n"
        f"{track_words(track, pl, joiner=joiner)}.\n\n"
        f"{_threshold_words(pl, reduced=_pays_reduced(track, joiner=joiner))}\n\n"
        f"{change}"
        f"לפרטים: {_choose_link()}\n\n"
        "צוות מהמקור"
    )
    return subject, body


def build_stopped_email(
    business: str, since: date, *, reduced_ended: bool
) -> tuple[str, str]:
    """The notice ended with no approval. `reduced_ended`: it was the end of a
    launch joiner's reduced months, so there was a charge before."""
    subject = "מהמקור: ההזמנות בתשלום נעצרו עד שתאשרו"
    day = _notice_day(since)
    why = "לא קיבלנו מכם אישור לתנאי התשלום"
    shop = "לא חייבנו אתכם, והחנות שלכם נשארת פעילה ובחינם"
    orders = "ממשיכות כרגיל, בלי עמלה."
    if reduced_ended:
        last = _notice_day(since - timedelta(days=1))
        why = "עוד לא בחרתם איך להמשיך אחרי סוף ההנחה"
        shop = "החנות שלכם נשארת פעילה ובחינם"
        orders = (
            f"ממשיכות כרגיל. על הזמנות שנספרו עד {last} עוד חלה העמלה "
            f"המופחתת. על הזמנות מ-{day} ואילך לא תחויבו."
        )
    body = (
        f"שלום {business},\n\n"
        f"{why}, ולכן מ-{day} לקוחות לא יכולים "
        f"להזמין מכם בתשלום דרך מהמקור. {shop}. "
        "לקוחות עדיין יכולים לפנות אליכם ישירות.\n\n"
        f"הזמנות שכבר קיבלתם {orders}\n\n"
        "רוצים לחזור לקבל הזמנות בתשלום? אפשר לאשר את תנאי התשלום בכל זמן, "
        "וההזמנות ייפתחו מיד. המסלול יתחיל באותו יום, ועמלה תהיה רק על "
        "הזמנות שיגיעו מאותו יום.\n\n"
        f"לאישור: {_choose_link()}\n\n"
        "צוות מהמקור"
    )
    return subject, body


# ---------- sending the notice ----------


class _Letter(NamedTuple):
    kind: str
    subject: str
    body: str
    ends_on: date
    version: int
    now: datetime
    # What tells two notices of one kind apart (BillingNotice.about).
    about: str = ""


def _claim_notice(db: Session, producer_id: UUID, letter: _Letter) -> Any:
    """Take the one row of this notice, or refuse. Committed before the send,
    so two clicks cannot both send."""
    kind, about, version, now = letter.kind, letter.about, letter.version, letter.now
    db.execute(
        insert(BillingNotice)
        .values(
            producer_id=producer_id,
            producer_ref=producer_id,
            kind=kind,
            about=about,
            price_list_version=version,
            created_at=now,
            updated_at=now - timedelta(minutes=CLAIM_MINUTES),
        )
        .on_conflict_do_nothing(constraint="uq_billing_notices_once")
    )
    row: Any = (
        db.query(BillingNotice)
        .filter(
            BillingNotice.producer_id == producer_id,
            BillingNotice.kind == kind,
            BillingNotice.about == about,
        )
        .with_for_update()
        .populate_existing()
        .one()
    )
    held = as_utc(row.updated_at) > now - timedelta(minutes=CLAIM_MINUTES)
    if row.undelivered_at is not None:
        # The admin sends `start` by hand, so it may go again at once. The daily
        # run waits; until it arrives the business keeps the prices it has.
        held = kind != "start" and not billing_mail.may_send(row, now)
    if row.sent_at is not None or held:
        db.rollback()
        raise AlreadySent
    # `undelivered_at` stays until the new email leaves, and the old email's id
    # goes now: a report about it can no longer take the new one back.
    row.resend_email_id = None
    row.price_list_version = version
    row.updated_at = now
    db.commit()
    return row


def _send_letter(
    db: Session, producer: Any, owner: Any, letter: _Letter
) -> BillingNotice:
    """Claim the notice, send it, and record the day. The caller commits."""
    if not billing_mail.bounces_are_reported():
        raise NoticesClosed
    address = str(owner.email)
    # Always False here (the callers checked); the send layer asks every caller.
    test = bool(owner.is_test or producer.is_test)
    notice = _claim_notice(db, producer.id, letter)
    outcome = send_email_result(
        address, letter.subject, letter.body, kind=KIND_NOTICE, test_cause=test
    )
    if outcome != "sent":
        logger.error("[BILLING-NOTICE] not sent: %s", outcome)
        if notice.undelivered_at is None:
            db.delete(notice)
        # Else the row stays: it says that an earlier email came back, and when.
        db.commit()
        raise NotDelivered
    notice.sent_at = letter.now
    notice.ends_on = letter.ends_on
    billing_mail.left(notice)
    return notice  # type: ignore[no-any-return]


def check_can_be_told(producer: Producer, state: str, owner: Any) -> None:
    """The one rule for who can get the first notice: the send and the admin's
    list of every business (services/billing_notice_reach.py) both ask here.
    `owner` is verified_owner()'s answer. Raises NotEligible or NoOwnerEmail."""
    if not is_business_row(producer) or state not in ("launch", "notice"):
        raise NotEligible
    if owner is None or owner.is_test:
        raise NoOwnerEmail


def send_start_notice(db: Session, producer: Producer) -> BillingNotice:
    """Send the notice to one business and record the day. Commits."""
    if not pricing.BILLING_NOTICES_OPEN:
        raise NoticesClosed
    producer_id: Any = producer.id
    owner = verified_owner(db, producer_id)
    check_can_be_told(producer, billing_state(db, producer_id), owner)
    now = utc_now()
    today = as_utc(now).astimezone(ISRAEL_TZ).date()
    ends_on = today + timedelta(days=pricing.price_list_on(today).notice_days)
    # The list the business will be charged by, not the one of today.
    pl = pricing.price_list_on(ends_on + timedelta(days=1))
    joiner = billing_track.is_launch_joiner(producer)
    subject, body = build_notice_email(str(producer.name), ends_on, pl, joiner=joiner)
    notice = _send_letter(
        db, producer, owner, _Letter("start", subject, body, ends_on, pl.version, now)
    )
    billing_track.move_state(db, producer_id, "notice", "notice_sent", pl.version)
    db.commit()
    return notice


# ---------- the end of a launch joiner's reduced months ----------


def _months_are_over(db: Session, producer: Any) -> bool:
    """Were all the reduced months charged? Only a closed month counts: until
    then a report can still take its commission off, and the month with it."""
    used = (
        db.query(func.count(BillingStatement.id))
        .filter(
            BillingStatement.producer_id == producer.id,
            BillingStatement.uses_joiner_month.is_(True),
            BillingStatement.status.in_(("due", "paid", "unpaid")),
        )
        .scalar()
        or 0
    )
    return int(used) >= _joiner_months(producer)


def _joiner_months(producer: Any) -> int:
    joined = billing_track.joined_on(producer)
    return pricing.price_list_on(joined).launch_joiner_months


def _month_end(day: date) -> date:
    return day.replace(day=monthrange(day.year, day.month)[1])


def _send_joiner_end(db: Session, producer: Any) -> bool:
    owner = verified_owner(db, producer.id)
    if owner is None or owner.is_test:
        logger.error("[BILLING-NOTICE] no owner email for the end of the reduced rate")
        return False
    now = utc_now()
    today = as_utc(now).astimezone(ISRAEL_TZ).date()
    # At least the days §4 promises, and then to the end of that month: a
    # commission is one rate for a whole month.
    ends_on = _month_end(
        today + timedelta(days=pricing.price_list_on(today).notice_days)
    )
    # Only a list it was told about: a newer one is told by its own email
    # (billing_price_change.py), which this notice must not stand in for.
    told = billing_track.lists_told(db, producer.id)
    pl = pricing.price_list_told(told, ends_on + timedelta(days=1))
    had = pricing.price_list_told(told, today)
    subject, body = build_joiner_end_email(
        str(producer.name), ends_on, pl, _joiner_months(producer), had
    )
    _send_letter(
        db,
        producer,
        owner,
        _Letter("joiner_end", subject, body, ends_on, pl.version, now),
    )
    db.commit()
    return True


def send_joiner_end_notices(db: Session) -> int:
    """Tell every launch joiner whose reduced months were all charged, once.
    The rate stays reduced until this notice ends (billing_month.py), so a
    notice that could not be sent costs the business nothing."""
    if not pricing.BILLING_NOTICES_OPEN:
        return 0
    told = (
        db.query(BillingNotice.id)
        .filter(
            BillingNotice.producer_id == Producer.id,
            BillingNotice.kind == "joiner_end",
            BillingNotice.sent_at.isnot(None),
        )
        .exists()
    )
    rows = (
        db.query(Producer)
        .join(BusinessBilling, BusinessBilling.producer_id == Producer.id)
        .filter(
            BusinessBilling.state.in_(CHARGED_STATES),
            Producer.is_test.is_(False),
            ~told,
        )
        .all()
    )
    sent = 0
    for producer in rows:
        try:
            if billing_track.is_launch_joiner(producer) and _months_are_over(
                db, producer
            ):
                sent += _send_joiner_end(db, producer)
        except (AlreadySent, NotDelivered):
            logger.error("[BILLING-NOTICE] the end of the reduced rate was not sent")
        except Exception as exc:  # noqa: BLE001 — isolate one business
            db.rollback()
            capture_background_exception(exc, task="billing_notice.joiner_end")
    return sent


# ---------- the choice, and the daily run ----------


def _queue_letter(
    db: Session, producer: Producer, kind: str, words: tuple[str, str]
) -> bool:
    """Queue one of these emails to the business's owner, if it has one."""
    owner: User | None = verified_owner(db, producer.id)
    if owner is None:
        return False
    subject, body = words
    test = bool(owner.is_test or producer.is_test)
    enqueue_email(db, kind, str(owner.email), subject, body, test_cause=test)
    return True


def record_choice(
    db: Session, producer: Producer, track: str, version: int, user_id: UUID
) -> None:
    """The owner's approval of the payment terms with a track, the version of
    the terms it approved, and the confirmation email, in one transaction."""
    notice: Any = billing_track.open_notice(db, producer.id)
    row, changed = billing_track.choose_track(db, producer, track, version, user_id)
    user: Any = db.get(User, user_id)
    user.terms_accepted_at = utc_now()
    user.terms_version = TERMS_VERSION
    if changed:
        starts: Any = row.starts_on
        joiner = billing_track.at_reduced_rate(db, producer, notice)
        words = build_track_email(
            str(producer.name),
            str(row.track),
            starts,
            pricing.PRICE_LISTS[int(row.price_list_version)],
            joiner=joiner,
            approved_on=israel_today(),
            change_until=notice.ends_on if notice and not joiner else None,
        )
        _queue_letter(db, producer, KIND_TRACK, words)
    db.commit()


def _in_notice(db: Session, *, ended: bool) -> list[tuple[Any, Any]]:
    """(notice, business) for every business that a notice still waits on, by
    its newest notice only: an old one that already ended is never applied
    again. `joiner_end` runs while the business is charged as usual, so what
    says it was applied is the track that starts after it."""
    rows = (
        db.query(BillingNotice, Producer)
        .join(Producer, Producer.id == BillingNotice.producer_id)
        .join(BusinessBilling, BusinessBilling.producer_id == Producer.id)
        .filter(
            or_(
                BusinessBilling.state == "notice",
                and_(
                    BusinessBilling.state.in_(CHARGED_STATES),
                    BillingNotice.kind == "joiner_end",
                ),
            ),
            BillingNotice.kind.in_(TRACK_NOTICES),
            BillingNotice.ends_on.isnot(None),
        )
        .order_by(BillingNotice.ends_on)
        .all()
    )
    newest: dict[Any, tuple[Any, Any]] = {p.id: (notice, p) for notice, p in rows}
    today = israel_today()
    return [
        (notice, producer)
        for notice, producer in newest.values()
        if (notice.ends_on < today) == ended
        and not (ended and _was_applied(db, notice, producer))
    ]


def _was_applied(db: Session, notice: Any, producer: Any) -> bool:
    if billing_state(db, producer.id) == "notice":
        return False
    row: Any = billing_track.running_track(db, producer.id)
    if row is None:
        # Ended with no approval: `active` moved on, and a business that owes
        # stays `unpaid` with its track closed.
        return billing_state(db, producer.id) == "unpaid"
    return row.starts_on >= billing_track.first_day(notice)  # type: ignore[no-any-return]


def end_due_notices(db: Session) -> int:
    """Apply every notice whose last day has passed. Safe to run twice: the
    state leaves `notice`, so the business is not found again."""
    done = 0
    for notice, producer in _in_notice(db, ended=True):
        try:
            with db.begin_nested():
                if not billing_track.end_notice(db, notice, producer):
                    words = build_stopped_email(
                        str(producer.name),
                        billing_track.first_day(notice),
                        reduced_ended=notice.kind == "joiner_end",
                    )
                    _queue_letter(db, producer, KIND_STOPPED, words)
            done += 1
        except Exception as exc:  # noqa: BLE001 — isolate one business
            capture_background_exception(exc, task="billing_notice.end")
    db.commit()
    return done


def _reminder_is_due(ends_on: date, today: date, since: date) -> bool:
    """Did a reminder's day fall after `since`, up to today?"""
    return any(since < ends_on - timedelta(days=n) <= today for n in REMIND_DAYS_BEFORE)


def _queue_reminder(db: Session, notice: Any, producer: Any) -> bool:
    words = build_reminder_email(
        str(producer.name),
        notice.ends_on,
        billing_track.chosen_for(db, notice),
        pricing.PRICE_LISTS[notice.price_list_version],
        joiner=billing_track.joiner_notice(notice.kind, producer),
        reduced_ends=notice.kind == "joiner_end",
    )
    return _queue_letter(db, producer, KIND_REMINDER, words)


def send_notice_reminders(db: Session) -> int:
    """Queue the reminders due today, once a day."""
    today = israel_today()
    if _already_ran(db, KIND_REMINDER, today):
        db.rollback()
        return 0
    # Shabbat, a festival or a run that never happened: the next run covers it.
    since = catch_up_since(db, today, KIND_REMINDER)
    queued = 0
    for notice, producer in _in_notice(db, ended=False):
        if not _reminder_is_due(notice.ends_on, today, since):
            continue
        try:
            with db.begin_nested():
                queued += _queue_reminder(db, notice, producer)
        except Exception as exc:  # noqa: BLE001 — isolate one business
            capture_background_exception(exc, task="billing_notice.reminder")
    db.commit()
    return queued


@heartbeat(
    "billing-notice-daily",
    cron_monitor_config(BILLING_NOTICE_CRON, timezone=BILLING_NOTICE_TZ),
)
def run_billing_notice_job() -> None:
    """End the notices whose last day passed, remind the others, and tell the
    launch joiners whose reduced months are over, and everyone about a price
    change (services/billing_price_change.py). Before that, take back the
    notices that did not arrive (services/billing_notice_reach.py). Nothing on
    Shabbat or a festival; the next day covers it."""
    from app.database import SessionLocal
    from app.services.billing_notice_reach import keep_undelivered
    from app.services.billing_price_change import send_price_change_notices

    if is_rest_day(israel_today()):
        return
    db = SessionLocal()
    try:
        keep_undelivered(db)
        ended = end_due_notices(db)
        reminded = send_notice_reminders(db)
        told = send_joiner_end_notices(db)
        changed = send_price_change_notices(db)
        logger.info(
            "[BILLING-NOTICE] ended=%s reminded=%s joiner_end=%s price_change=%s",
            ended,
            reminded,
            told,
            changed,
        )
    except Exception as exc:
        db.rollback()
        capture_background_exception(exc, task="billing_notice")
        logger.error("[BILLING-NOTICE] run crashed", exc_info=True)
    finally:
        db.close()


def register_billing_notice(scheduler: Any) -> None:
    """Daily at 09:10 Israel, after the document-expiry run."""
    from apscheduler.triggers.cron import CronTrigger

    scheduler.add_job(
        run_billing_notice_job,
        CronTrigger.from_crontab(BILLING_NOTICE_CRON, timezone=BILLING_NOTICE_TZ),
        id="meh_3180_billing_notice_daily",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=50 * 60,
    )
