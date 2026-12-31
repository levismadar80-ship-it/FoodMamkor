"""
Module:   product_order_outbox
Purpose:  The messages an order owes: written in the same transaction as the
          status move that causes them, and sent later by the dispatcher, with
          retries, so a message is neither lost to a provider hiccup nor sent
          because a move was rolled back.
Touches:  DB table product_order_notifications (insert, then status/attempts);
          reads product_orders, producers, users, producer_order_settings.
          Sends through whatsapp.send_template_result and
          email.send_email_result — both fail-open, neither raises.
Does NOT: change an order's status (product_order_state / product_order_sweeper).
          Does NOT store a phone, an address or a link: each is read from the
          order when the row is sent, so an account deleted in between leaves
          nothing to send to (the row ends `skipped`, `no_address`).
Related:  app/services/product_order_state.py (calls on_status on every move),
          app/services/product_order_sweeper.py (expiry),
          app/startup.py (the two scheduler jobs)
History:  MEH-3296 (creation; stage 3 of MEH-3216); MEH-4424 (a new order and
          a buyer's cancel also owe the business's extra destinations, through
          order_destination_outbox); MEH-3624 (the «איך היה?»
          email a day after the hand-over); MEH-4066 (the buyer's «נשלחה» and
          «closed» emails, and what she ordered in «נשלחה» and «אושרה»);
          MEH-4113 («מוכנה»: a WhatsApp to every buyer, an email to an
          account); MEH-4200 (an order the business added itself owes nothing,
          except the business's email when the buyer cancels it); MEH-4650
          (a new order is also pushed to the business's phones, through
          business_push, on the first attempt of its email row); MEH-4867
          (the buyer's private thank-you, an email to the business)

Delivery is at least once: a row is locked (SKIP LOCKED), sent, marked and
committed one at a time, so a crash between the send and the commit sends
that one message again on the next tick. There is no `sending` state to get
stuck in.
"""

import logging
from collections.abc import Callable
from typing import Any, cast
from dataclasses import dataclass
from datetime import datetime, time, timedelta, timezone
from types import ModuleType

from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.data.site_languages import LANGUAGES
from app.models.engagement import ProducerReview
from app.models.utc_datetime import as_utc
from app.models.models import Producer, User
from app.models.product_orders import (
    ProducerOrderSettings,
    ProductOrder,
    ProductOrderEvent,
    ProductOrderNotification,
)
from app.services.business_owner import owner_account
from app.services import business_push  # MEH-4650
from app.services import product_order_business_text as business_text
from app.services import product_order_copy as hebrew
from app.services import product_daily_stock  # daily stock (27/11)
from app.services import product_order_arrival  # pickup confirm (15/12)
from app.services import email as email_service
from app.services import email_layout
from app.services import whatsapp
from app.services import whatsapp_templates as wt
from app.services.email_one_a_day import put_off
from app.services.email_quota_wait import hold_order_email
from app.services import review_request_stop  # MEH-4069
from app.services.review_invite import review_invite_url
from app.services.product_order_clock import active_deadline, rest_end_if_inside
from app.services.product_order_news import business_news, still_relevant
from app.services.product_order_news import starts_at as _starts
from app.schemas.payment_link import refund_timing
from app.services.prepay_copy import (
    CUSTOMER_CANCEL_DEPOSIT,
    CUSTOMER_CANCEL_MARKED,
    CUSTOMER_CANCEL_MAYBE,
)
from app.services.product_order_paid import (
    CUSTOMER_BLOCKED_NOTE,
    cancelled_after_paying,
    with_logged_payment,
)
from app.services.buyer_language import buyer_locale, buyer_words, language_prefix
from app.services.product_order_copy import (  # MEH-4467
    BUSINESS_SUBJECT,
    _no_links as _no_links,  # noqa: PLC2701, PLC0414 — other files take it from here
)
from app.services.product_order_business_text import REMIND_BUSINESS_AFTER_HOURS
from app.services.product_order_facts import (
    _day,
    _ends,
    _fulfilment_text,
    _hhmm,
    _shipping,
    _to_pay,
    _when_day,
    business_pickup_place,
    buyer_link,
    deadline_sentence,
    order_facts,
    pickup_facts,
    pickup_place,
    wa_param,
)
from app.services.product_order_menu import is_test_run
from app.services.seller_details import seller_line  # MEH-4467
from app.services.product_order_customers import orders_so_far  # MEH-3962
from app.services.outbound_guard import scheduled_send_blocked
from app.utils.clock import ISRAEL_TZ, utc_now
from app.utils.money import shekels_text
from app.utils.phone import canonical_il_msisdn

log = logging.getLogger(__name__)

# The account-deletion cancel (services/product_order_privacy.py) carries this
# note; the buyer asked to leave, so no message goes to her.
ACCOUNT_DELETED_NOTE = "החשבון נמחק"

# Sapir's 24-hour answer window, as the reminder states it.
ANSWER_HOURS = 24
DAY_BEFORE = timedelta(hours=24)
# A confirmation that lands this close to the slot needs no separate
# reminder: it would arrive minutes after the confirmation itself.
DAY_BEFORE_MIN_NOTICE = timedelta(hours=26)
# MEH-4772: the pickup-day reminder to a buyer who has not answered the
# day-before one goes out this long before the window, never before the hour
# below on the Israel clock, and not at all when less than the minimum is left.
DAY_OF_LEAD = timedelta(hours=3)
DAY_OF_EARLIEST = time(8)
DAY_OF_MIN_NOTICE = timedelta(hours=2)
MAX_ATTEMPTS = 5
RETRY_BASE = timedelta(minutes=5)
# A message more than this late (downtime, the flag turned on over a backlog)
# is dropped, not sent: "your order was confirmed" a day later misleads.
STALE_AFTER = timedelta(hours=6)
BATCH = 20
# MEH-3624: a day after the hand-over the buyer has had time to eat it.
REVIEW_REQUEST_AFTER = timedelta(hours=24)
# MEH-4069 (Sapir 31/12): only in these hours on the Israel clock. A business
# that marks an order at 23:50 is not a reason for an email at 23:50.
REVIEW_REQUEST_HOURS = (time(9), time(20))
# From any business, like the cart reminder: nobody waits for this email
# (Sapir 31/12/2026).
REVIEW_REQUEST_RESTS = True

# Sapir 15/12: the day-before reminder of a pickup order carries the
# «אני מגיע/ה לאסוף» button (product_order_tomorrow_v3, submitted to Meta
# 15/12). Live by her word the same night. While Meta has not approved it (or
# if it rejects it), Meta answers 4xx and _wa sends v2 instead, so the buyer
# always gets her reminder; set False to stop offering the button.
PICKUP_CONFIRM_LIVE = True
# Sapir 16/12: v4 adds «לא מסתדר לי» beside it (product_order_arrival). Same
# rule as v3, by the same word («תניח שמטא אישרה»): while Meta has not approved
# v4, it refuses with a 4xx and v3 goes out, then v2. Only while
# PICKUP_CONFIRM_LIVE is on too: False there stops both buttons.
PICKUP_CANT_LIVE = True
# MEH-4772: product_order_today_v1. While Meta has not approved it, it refuses
# with a 4xx and nothing goes out instead (the buyer already had her reminder).
PICKUP_TODAY_LIVE = True
# --- enqueue ---------------------------------------------------------------


def _owe(
    db: Session,
    order: ProductOrder,
    kind: str,
    channels: tuple[str, ...],
    when: datetime,
) -> None:
    # MEH-4146: an order a scheduled job made (a repeat, an expiry) owes no
    # message outside production — the delivering tick is opted out, so the
    # refusal has to happen here, where the row is written.
    if scheduled_send_blocked():
        log.info("[PRODUCT-ORDERS] %s not owed outside production: scheduled job", kind)
        return
    for channel in channels:
        db.execute(
            pg_insert(ProductOrderNotification)
            .values(order_id=order.id, kind=kind, channel=channel, send_after=when)
            .on_conflict_do_nothing(index_elements=["order_id", "kind", "channel"])
        )


def _in_review_hours(at: datetime) -> datetime:
    """`at`, or the next morning when that is at night, on Shabbat or on a
    festival."""
    rest_end = rest_end_if_inside(at) if REVIEW_REQUEST_RESTS else None
    due = as_utc(rest_end or at).astimezone(ISRAEL_TZ)
    opens, closes = REVIEW_REQUEST_HOURS
    if opens <= due.time() < closes:
        return due.astimezone(timezone.utc)
    day = due.date() + timedelta(days=1 if due.time() >= closes else 0)
    return datetime.combine(day, opens, ISRAEL_TZ).astimezone(timezone.utc)


def _day_of_at(order: ProductOrder) -> datetime | None:
    """MEH-4772: when the pickup-day reminder is due; None when there is none
    (nobody comes for a delivery; an early window leaves no time for it)."""
    if not PICKUP_TODAY_LIVE or str(order.fulfilment) != "pickup":
        return None
    start = as_utc(cast(datetime, _starts(order)))
    day = start.astimezone(ISRAEL_TZ).date()
    earliest = datetime.combine(day, DAY_OF_EARLIEST, ISRAEL_TZ).astimezone(
        timezone.utc
    )
    at = max(start - DAY_OF_LEAD, earliest)
    return at if start - at >= DAY_OF_MIN_NOTICE else None


def owe_buyer_cant_come(db: Session, order: ProductOrder, now: datetime) -> None:
    """The buyer tapped «לא מסתדר לי» (product_order_arrival): an email to the
    business now. Once per order (the outbox key); a second «לא מסתדר לי»
    after an «אני מגיע/ה» shows on the card only, unless the first was never
    sent (she took it back in time): then it is owed again. Order destinations
    (MEH-4424) are not told: Remaining on the PR."""
    _owe(db, order, "buyer_cant_come", ("email",), now)
    _owe_unsent_again(db, order, "buyer_cant_come", now)


def _owe_unsent_again(
    db: Session, order: ProductOrder, kind: str, now: datetime
) -> None:
    """A message dropped because it stopped being true, and is true again."""
    db.query(ProductOrderNotification).filter(
        ProductOrderNotification.order_id == order.id,
        ProductOrderNotification.kind == kind,
        ProductOrderNotification.last_error == "not_relevant",
    ).update(
        {
            "outcome": "pending",
            "attempts": 0,
            "send_after": now,
            "last_error": None,
        }
    )


def owe_buyer_thanks(db: Session, order: ProductOrder, now: datetime) -> None:
    """MEH-4867: the buyer thanked the business (product_order_thanks). By
    email to the owner only: not urgent, and not for the extra addresses."""
    _owe(db, order, "buyer_thanks", ("email",), now)


def on_status(  # noqa: PLR0913 — the move, as product_order_state sees it
    db: Session,
    order: ProductOrder,
    to_status: str,
    actor_kind: str,
    note: str | None,
    now: datetime | None = None,
    from_status: str | None = None,
) -> None:
    """Write the messages this move owes. Called by product_order_state for
    the birth of an order (to_status "pending") and for every move.
    from_status: where the order was, None at birth."""
    if order.source == "owner" and not _buyer_cancelled(to_status, actor_kind):
        # MEH-4200: the business added this order itself. The business needs
        # no «new order» about it, and the buyer gave her number to the
        # business, not to us: the site sends her nothing. Only her own
        # cancel, through the link the business chose to send her, is owed.
        return
    at = as_utc(now or utc_now())
    _owe_for_move(db, order, to_status, actor_kind, note, at)
    news = business_news(from_status, to_status)
    if news is not None:
        _owe(db, order, news, ("email",), at)
        _destinations().owe_news(db, order, news, at)


def _owe_for_move(  # noqa: PLR0913 — the move, as on_status got it
    db: Session,
    order: ProductOrder,
    to_status: str,
    actor_kind: str,
    note: str | None,
    now: datetime,
) -> None:
    if to_status == "pending":
        _owe_born(db, order, now)
    elif to_status == "confirmed":
        # MEH-4008: an account buyer also gets it by email, with the seller's
        # details; a guest has no address on file.
        channels = ("whatsapp", "email") if order.user_id is not None else ("whatsapp",)
        _owe(db, order, "confirmed", channels, now)
        _owe_reminders(db, order, now)
    elif to_status == "ready":
        _owe_ready(db, order, now)
    elif to_status == "handed" and order.user_id is not None:
        # MEH-3624: only a buyer with an account has an email; a guest sees
        # «כתבו ביקורת» on her order page instead (MEH-3620).
        at = _in_review_hours(now + REVIEW_REQUEST_AFTER)
        _owe(db, order, "review_request", ("email",), at)
    elif to_status == "change_proposed":
        _owe(db, order, "change_proposed", ("whatsapp",), now)
    elif to_status == "cancelled" and actor_kind == "customer":
        _owe(db, order, "buyer_cancelled", ("email",), now)
        _destinations().owe_news(db, order, "buyer_cancelled", now)  # MEH-4424
    elif (
        to_status == "cancelled"
        and actor_kind == "system"
        and note in (ACCOUNT_DELETED_NOTE, CUSTOMER_BLOCKED_NOTE)
    ):
        # Only the system writes this note; a business typing the same words
        # still owes the buyer the «בוטלה» message below.
        _owe(db, order, "buyer_cancelled", ("email",), now)
        if note == CUSTOMER_BLOCKED_NOTE:
            # The buyer gets one email about all of it (blocked_customer_orders).
            _destinations().owe_news(db, order, "buyer_cancelled", now)
    elif to_status in ("cancelled", "declined", "expired"):
        _owe_closed(db, order, now)


def _owe_reminders(db: Session, order: ProductOrder, now: datetime) -> None:
    """The day-before reminder, and the pickup-day one for whoever does not
    answer it (MEH-4772)."""
    slot_start = _starts(order)  # MEH-4012: the agreed hour, if any
    if (
        not isinstance(slot_start, datetime)
        or slot_start - now < DAY_BEFORE_MIN_NOTICE
        # MEH-4293: nobody comes to a parcel; there is no «מחר».
        or _shipping(order)
    ):
        return
    _owe(db, order, "day_before", ("whatsapp",), slot_start - DAY_BEFORE)
    day_of = _day_of_at(order)
    if day_of is not None:
        _owe(db, order, "day_of", ("whatsapp",), day_of)


def _buyer_cancelled(to_status: str, actor_kind: str) -> bool:
    return to_status == "cancelled" and actor_kind == "customer"


def _owe_born(db: Session, order: ProductOrder, now: datetime) -> None:
    """A new order: the business hears now and is reminded later."""
    # MEH-4390: a custom request is owed on both channels too. Its first
    # message uses product_order_custom_v1 and its reminder
    # product_order_waiting_v1, both approved by Meta 8/12/2026 (MEH-4423).
    business: tuple[str, ...] = ("whatsapp", "email")
    _owe(db, order, "new_order", business, now)
    if order.user_id is not None:
        # MEH-4066: the buyer hears her order went out; a guest has no
        # address on file. Dropped in still_relevant once answered.
        _owe(db, order, "received", ("email",), now)
    _owe(
        db,
        order,
        "business_reminder",
        business,
        active_deadline(now, REMIND_BUSINESS_AFTER_HOURS),
    )
    _destinations().owe_born(db, order, now)  # MEH-4424: staff, branches, backup


def _destinations() -> ModuleType:
    """MEH-4424: the business's extra destinations (ADR-045), the second lane.
    Imported late: that module reads this one's composer."""
    from app.services import order_destination_outbox

    return order_destination_outbox


def _owe_ready(db: Session, order: ProductOrder, now: datetime) -> None:
    """MEH-4113: every buyer by WhatsApp (template product_order_ready_v1,
    approved 01/12). MEH-4345: WhatsApp only; the email goes out only when the
    WhatsApp cannot (KINDS: email_instead)."""
    _owe(db, order, "ready", ("whatsapp",), now)


def _owe_closed(db: Session, order: ProductOrder, now: datetime) -> None:
    """Declined, cancelled by the business, or expired: the buyer hears."""
    # MEH-4345: WhatsApp only; «closed_email» (MEH-4066) is owed only when
    # the WhatsApp cannot go out (KINDS: email_instead).
    _owe(db, order, "closed", ("whatsapp",), now)


# --- composing ---------------------------------------------------------------


@dataclass(frozen=True)
class _Message:
    send: Callable[[], str]  # → an outcome: "sent", "failed", or a skip code


def _wa(
    to: str,
    template: wt.WhatsAppTemplate,
    test: bool,
    fallbacks: tuple[wt.WhatsAppTemplate, ...] = (),
    on_sent: Callable[[wt.WhatsAppTemplate], None] | None = None,
) -> Callable[[], str]:
    """fallbacks: tried in order, right away, while Meta refuses with a 4xx
    (a template still in review or rejected: product_order_tomorrow_v4 → v3
    → v2). on_sent: told which template Meta accepted."""

    def send() -> str:
        result = whatsapp.send_template_result(to, template, test_cause=test)
        if result.ok:
            if on_sent is not None:
                on_sent(template)
            return "sent"
        status = result.http_status or 0
        if fallbacks and 400 <= status < 500 and not result.worth_retrying:
            log.warning(
                "template %s (%s) refused (%s); sending fallback",
                template.name,
                template.send_language,
                status,
            )
            return _wa(to, fallbacks[0], test, fallbacks[1:], on_sent)()
        if result.outcome in (
            whatsapp.OUTCOME_SKIPPED_TEST,
            whatsapp.OUTCOME_UNCONFIGURED,
            whatsapp.OUTCOME_BLOCKED_NON_PROD,
            whatsapp.OUTCOME_OPTED_OUT,
        ):
            return result.outcome
        return "failed" if result.worth_retrying else "refused"

    return send


def _mail(  # noqa: PLR0913 — headers is the destination lane's (MEH-4429)
    to: str,
    subject: str,
    body: str,
    test: bool,
    kind: str,
    headers: dict[str, str] | None = None,
    html: str | None = None,
    reply_to: str | None = None,
) -> Callable[[], str]:
    def send() -> str:
        return email_service.send_email_result(
            to,
            subject,
            body,
            html=html,
            reply_to=reply_to,
            test_cause=test,
            kind=kind,
            headers=headers,
        )

    return send


def sold_out_line(db: Session, order: ProductOrder) -> str:
    """Daily stock (27/11): the new-order email's last line when the order's
    day has no units left of a limited product or variant. Email only, by the
    channel table (.claude/rules/notifications.md): a heads-up, not urgent."""
    names = product_daily_stock.filled_by(db, order)
    if not names:
        return ""
    listed = ", ".join(f"«{name}»" for name in names)
    return f"\n\nליום {_day(order.slot_start)} כבר אזל: {listed}. לקוחות לא יוכלו להזמין אותם לאותו יום."


def price_line(db: Session, order: ProductOrder, body: str, reader: str) -> str:
    """The email with a weekly order's changed price (Refs MEH-4467)."""
    from app.services.product_order_repeat import with_price_line  # import cycle

    return with_price_line(db, order, body, reader)


def refund_line(db: Session, order: ProductOrder, producer: Producer) -> str:
    """The buyer-cancelled email's last line: whose the refund is."""
    logged = order.id in with_logged_payment(db, [order])
    if not cancelled_after_paying(order, producer.payment_info, logged):
        return ""
    if logged or order.paid_at is not None:
        return f"\n{CUSTOMER_CANCEL_MARKED}"
    timing = refund_timing(order.prepay_timing, producer.payment_info)
    deposit = timing == "deposit"
    return f"\n{CUSTOMER_CANCEL_DEPOSIT if deposit else CUSTOMER_CANCEL_MAYBE}"


def _tomorrow_v2(
    order: ProductOrder,
    name: str,
    link: str,
    place: str | None,
    words: ModuleType = hebrew,
) -> wt.ProductOrderTomorrowV2:
    return wt.ProductOrderTomorrowV2(
        business_name=name,
        fulfilment=_fulfilment_text(order, place, words),
        starts=_hhmm(_starts(order)),
        ends=_hhmm(_ends(order)),
        link=link,
    )


def _tomorrow_v3(
    order: ProductOrder,
    name: str,
    link: str,
    place: str | None,
    words: ModuleType = hebrew,
) -> wt.ProductOrderTomorrowV3:
    # Sapir 15/12: v3 adds «אני מגיע/ה לאסוף» (product_order_arrival).
    return wt.ProductOrderTomorrowV3(
        business_name=name,
        fulfilment=_fulfilment_text(order, place, words),
        starts=_hhmm(_starts(order)),
        ends=_hhmm(_ends(order)),
        link=link,
        payload=product_order_arrival.payload_for(order),
    )


def _tomorrow(
    order: ProductOrder,
    name: str,
    link: str,
    place: str | None,
    words: ModuleType = hebrew,
) -> wt.WhatsAppTemplate:
    """The day-before reminder: v4 (two buttons), v3 (one) or v2 (none)."""
    pickup = str(order.fulfilment) == "pickup"
    if PICKUP_CONFIRM_LIVE and PICKUP_CANT_LIVE and pickup:
        # Sapir 16/12: v4 adds «לא מסתדר לי» (product_order_arrival).
        return wt.ProductOrderTomorrowV4(
            business_name=name,
            fulfilment=_fulfilment_text(order, place, words),
            starts=_hhmm(_starts(order)),
            ends=_hhmm(_ends(order)),
            link=link,
            payload=product_order_arrival.payload_for(order),
            cant_payload=product_order_arrival.cant_payload_for(order),
        )
    if PICKUP_CONFIRM_LIVE and pickup:
        return _tomorrow_v3(order, name, link, place, words)
    # MEH-4343: v2, no «לא מסתדר? אפשר לבטל כאן», with the pickup address.
    return _tomorrow_v2(order, name, link, place, words)


def _confirmed(
    order: ProductOrder, name: str, link: str, place: str | None, words: ModuleType
) -> wt.WhatsAppTemplate:
    return wt.ProductOrderConfirmedV1(
        business_name=name,
        fulfilment=_fulfilment_text(order, place, words),
        day=_when_day(order, words),
        starts=_hhmm(_starts(order)),
        ends=_hhmm(_ends(order)),
        total=shekels_text(_to_pay(order)),
        link=link,
    )


def _change_proposed(
    _order: ProductOrder, name: str, link: str, _place: str | None, _words: ModuleType
) -> wt.WhatsAppTemplate:
    return wt.ProductOrderChangeV2(business_name=name, link=link)


def _today(
    order: ProductOrder, name: str, link: str, place: str | None, words: ModuleType
) -> wt.WhatsAppTemplate:
    return wt.ProductOrderTodayV1(
        business_name=name,
        fulfilment=_fulfilment_text(order, place, words),
        starts=_hhmm(_starts(order)),
        ends=_hhmm(_ends(order)),
        link=link,
        payload=product_order_arrival.payload_for(order),
        cant_payload=product_order_arrival.cant_payload_for(order),
    )


def _closed(
    _order: ProductOrder, name: str, link: str, _place: str | None, _words: ModuleType
) -> wt.WhatsAppTemplate:
    return wt.ProductOrderClosedV1(business_name=name, link=link)


def _ready(
    order: ProductOrder, name: str, link: str, place: str | None, words: ModuleType
) -> wt.WhatsAppTemplate:
    return wt.ProductOrderReadyV1(
        business_name=name,
        fulfilment=_fulfilment_text(order, place, words),
        day=_when_day(order, words),
        starts=_hhmm(_starts(order)),
        ends=_hhmm(_ends(order)),
        link=link,
    )


def _asked_before(db: Session, order: ProductOrder, producer: Producer) -> bool:
    """MEH-3624: one «איך היה?» per buyer per business, ever — a second order
    from the same place is not a reason to ask again. Counts a row that was
    sent, or is still owed for another order (two hand-overs on one day)."""
    earlier = (
        db.query(ProductOrderNotification.id)
        .join(ProductOrder, ProductOrder.id == ProductOrderNotification.order_id)
        .filter(
            ProductOrderNotification.kind == "review_request",
            ProductOrderNotification.outcome == "sent",
            ProductOrder.user_id == order.user_id,
            ProductOrder.producer_id == producer.id,
            ProductOrder.id != order.id,
        )
        .first()
    )
    return earlier is not None


def _not_to_ask(
    db: Session, order: ProductOrder, producer: Producer, buyer: User
) -> str | None:
    """She stopped these emails, or this business was asked about or reviewed."""
    if review_request_stop.is_stopped(db, str(buyer.email)):
        return "stopped"  # MEH-4069
    if _asked_before(db, order, producer):
        return "asked_before"
    reviewed = (
        db.query(ProducerReview.id)
        .filter(
            ProducerReview.producer_id == producer.id,
            ProducerReview.user_id == buyer.id,
        )
        .first()
    )
    return "already_reviewed" if reviewed is not None else None


def _review_request(
    db: Session,
    order: ProductOrder,
    producer: Producer,
    buyer: User | None,
    test: bool,
) -> _Message | str:
    """MEH-3624: the «איך היה?» email, or why there is none."""
    if str(order.status) != "handed" or producer.status != "approved":
        return "not_live"  # the review page opens only for a live business
    if buyer is None or not buyer.email or not buyer.email_verified:
        return "no_address"  # an unverified address may be someone else's
    if buyer.is_blocked or buyer.producer_id == producer.id:
        return "not_eligible"  # blocked, or the owner ordering from herself
    refused = _not_to_ask(db, order, producer, buyer)
    if refused is not None:
        return refused
    name = wa_param(str(producer.name))
    words = buyer_words(order)
    subject = words.REVIEW_REQUEST_SUBJECT.format(business_name=name)
    invited_at = order.handed_at or order.created_at
    link = review_invite_url(
        producer,
        buyer_locale(order),
        invited_at,  # type: ignore[arg-type]
    )
    address, locale = str(buyer.email), buyer_locale(order)
    stop = review_request_stop.stop_url(address, language_prefix(locale))
    body = (
        words.REVIEW_REQUEST_BODY.format(business_name=name, link=link)
        + f"\n\n{LANGUAGES[locale].team}"
        + f"\n\n{words.REVIEW_REQUEST_STOP}: {stop}"
    )
    headers = review_request_stop.stop_headers(address)
    return _buyer_mail(order, address, (subject, body), test, "review_request", headers)


def _buyer_address(buyer: User | None) -> str | None:
    """An address the buyer proved is hers, or none."""
    if buyer is None or not buyer.email or not buyer.email_verified:
        return None  # an unverified address may be someone else's
    return str(buyer.email)


def received_body(order: ProductOrder, name: str, link: str) -> str:
    """The «נשלחה» email, also shown to the owner (product_order_customer_messages).
    No pickup address: the buyer sees it once the business confirmed."""
    words = buyer_words(order)
    return str(
        words.RECEIVED_BODY.format(
            business_name=name,
            facts=order_facts(order, words=words),
            link=link,
            until=deadline_sentence(order, words.RECEIVED_UNTIL, words),
        )
    )


def _item_images(order: ProductOrder) -> list[str | None]:
    """Photos in items_block order, preserving a slot for each missing photo."""
    from app.services.product_order_views import _line_image  # import cycle

    return [_line_image(item) for item in order.items]


def _order_html(
    subject: str, body: str, order: ProductOrder, lang: str = "he"
) -> str | None:
    """The branded HTML part with item photos; None (send_email builds it
    from the text) if anything here fails, so a photo never costs the email."""
    try:
        return email_layout.text_to_html(subject, body, _item_images(order), lang)
    except Exception:  # noqa: BLE001 — fail open, as email._branded_html does
        return None


def _buyer_mail(  # noqa: PLR0913 — headers is the review request's (MEH-4069)
    order: ProductOrder,
    to: str,
    text: tuple[str, str],
    test: bool,
    kind: str,
    headers: dict[str, str] | None = None,
) -> _Message:
    """An email to the order's buyer, framed in the language she ordered in."""
    subject, body = text
    html = _order_html(subject, body, order, buyer_locale(order))
    return _Message(_mail(to, subject, body, test, kind, headers, html))


def _received_email(
    db: Session, order: ProductOrder, producer: Producer, buyer: User | None, test: bool
) -> _Message | str:
    """MEH-4066: «ההזמנה נשלחה», with what she ordered."""
    address, link = _buyer_address(buyer), buyer_link(order)
    if address is None or link is None:
        return "no_address"
    name = wa_param(str(producer.name))
    words = buyer_words(order)
    if order.is_custom:  # MEH-4390: no lines and no price yet
        body = words.CUSTOM_RECEIVED_BODY.format(
            business_name=name,
            fulfilment=words.FULFILMENT[str(order.fulfilment)],
            day=_day(order.slot_start, words),
            guests=order.guests,
            link=link,
            until=deadline_sentence(order, words.CUSTOM_RECEIVED_UNTIL, words),
        )
        subject = words.CUSTOM_RECEIVED_SUBJECT.format(business_name=name)
        return _buyer_mail(order, address, (subject, body), test, "order_received")
    text = received_body(order, name, link)
    body = price_line(db, order, text, "buyer")
    subject = words.RECEIVED_SUBJECT.format(business_name=name)
    return _buyer_mail(order, address, (subject, body), test, "order_received")


def _ready_email(
    db: Session, order: ProductOrder, producer: Producer, buyer: User | None, test: bool
) -> _Message | str:
    """MEH-4113: «ההזמנה מוכנה», worded for pickup or delivery."""
    address, link = _buyer_address(buyer), buyer_link(order)
    if address is None or link is None:
        return "no_address"
    name = wa_param(str(producer.name))
    words = buyer_words(order)
    body = words.READY_BODY[str(order.fulfilment)].format(
        business_name=name,
        facts=pickup_facts(db, order, words),
        link=link,
        seller=seller_line(db, producer, words),
    )
    subject = words.READY_SUBJECT.format(business_name=name)
    return _buyer_mail(order, address, (subject, body), test, "order_ready")


def _change_proposal_email(
    db: Session, order: ProductOrder, producer: Producer, buyer: User | None, test: bool
) -> _Message | str:
    """MEH-4467: the change (or, for a custom request, the price) the business
    proposed, when the WhatsApp cannot reach the buyer: with no answer by the
    deadline the order is cancelled, so silence here costs her the order."""
    address, link = _buyer_address(buyer), buyer_link(order)
    if address is None or link is None:
        return "no_address"
    name = wa_param(str(producer.name))
    words = buyer_words(order)
    subject, body = words.CHANGE_EMAIL["custom" if order.is_custom else "order"]
    body = body.format(
        business_name=name,
        day=_day(order.slot_start, words),
        deadline=words.DEADLINE.format(
            day=_day(order.expires_at, words), time=_hhmm(order.expires_at)
        ),
        link=link,
    )
    subject = subject.format(business_name=name)
    return _buyer_mail(order, address, (subject, body), test, "order_change")


def _closed_variant(db: Session, order: ProductOrder) -> str:
    """Which «closed» wording is true: the business declined or cancelled, the
    business did not answer in time, or neither (see CLOSED_EMAIL["neutral"])."""
    status = str(order.status)
    event = (
        db.query(ProductOrderEvent)
        .filter(
            ProductOrderEvent.order_id == order.id,
            ProductOrderEvent.to_status == status,
        )
        .order_by(ProductOrderEvent.created_at.desc())
        .first()
    )
    if event is None:
        return "neutral"
    if status == "expired" and event.from_status == "change_proposed":
        # the buyer was the one asked to answer
        return "price_unanswered" if order.is_custom else "change_unanswered"
    if status == "cancelled" and event.actor not in ("business", "admin"):
        return "neutral"  # e.g. the business was taken off the site
    return status


def _closed_email(
    db: Session, order: ProductOrder, producer: Producer, buyer: User | None, test: bool
) -> _Message | str:
    """MEH-4066: declined, cancelled by the business, or expired, by email —
    with the reason the business wrote, when it wrote one."""
    address, link = _buyer_address(buyer), buyer_link(order)
    if address is None or link is None:
        return "no_address"
    name = wa_param(str(producer.name))
    words = buyer_words(order)
    subject, opening = words.CLOSED_EMAIL[_closed_variant(db, order)]
    lines = [opening.format(business_name=name, day=_day(order.slot_start, words))]
    if order.confirmed_at is not None:
        lines = [lines[0].removesuffix(words.NOT_CHARGED)]
    logged = order.id in with_logged_payment(db, [order])
    if cancelled_after_paying(order, producer.payment_info, logged):
        lines.append(words.paid_refund_line(name))
    # Imported here: product_order_views → product_order_actions →
    # product_order_state → this module would be a cycle at import time.
    from app.services.product_order_views import business_note

    note = business_note(db, order)
    note = _no_links(note) if note else None
    if note:
        lines.append(words.CLOSED_NOTE_LINE.format(note=note))
    lines.append(words.CLOSED_LINK_LINE.format(link=link))
    text = (subject.format(business_name=name), "\n".join(lines))
    return _buyer_mail(order, address, text, test, "order_closed")


def _cancel_line(db: Session, order: ProductOrder, words: ModuleType) -> str:
    """«אפשר לבטל עד …»; "" once the deadline has passed."""
    from app.services.product_order_actions import cancel_until, cutoff_hours  # cycle

    until = cancel_until(order, cutoff_hours(db, order), utc_now())
    return cancel_text(until, words) if until is not None else ""


def cancel_text(until: datetime, words: ModuleType = hebrew) -> str:
    at = as_utc(until)
    cutoff = words.DAY_AND_TIME.format(day=_day(at, words), time=_hhmm(at))
    return str(words.CANCEL_UNTIL_LINE.format(cutoff=cutoff))


def confirmed_body(  # noqa: PLR0913 — the facts of one email
    name: str,
    link: str,
    seller: str,
    facts: str,
    cancel: str,
    words: ModuleType = hebrew,
    pay_ahead: bool = False,
) -> str:
    """The «אושרה» email, also shown to the owner (product_order_customer_messages)."""
    return str(
        words.CONFIRMED_BODY.format(
            business_name=name,
            facts=facts + (words.CONFIRMED_PAY_AHEAD if pay_ahead else ""),
            cancel=cancel,
            details=words.CONFIRMED_PAY_DETAILS
            if pay_ahead
            else words.CONFIRMED_DETAILS,
            link=link,
            seller=seller,
        )
    )


def _confirmed_email(
    db: Session, order: ProductOrder, producer: Producer, buyer: User | None, test: bool
) -> _Message | str:
    """MEH-4008: «ההזמנה אושרה» by email, naming the seller and her number;
    MEH-4066: and what she ordered."""
    from app.services.product_order_views import pays_all_ahead  # import cycle

    address, link = _buyer_address(buyer), buyer_link(order)
    if address is None or link is None:
        return "no_address"
    name = wa_param(str(producer.name))
    words = buyer_words(order)
    seller = seller_line(db, producer, words)
    facts, cancel = pickup_facts(db, order, words), _cancel_line(db, order, words)
    ahead = pays_all_ahead(producer, order)
    body = confirmed_body(name, link, seller, facts, cancel, words, ahead)
    body = price_line(db, order, body, "buyer")
    subject = words.CONFIRMED_SUBJECT.format(business_name=name)
    return _buyer_mail(order, address, (subject, body), test, "order_confirmed")


def _owner_mobile(owner: User | None) -> str | None:
    """MEH-3965: a shop whose public number is a landline still gets its
    WhatsApp, on the owner's own mobile — only one she verified with a code
    and still consents to (whatsapp_ready: «הסר» clears it). The opt-out list
    is checked again at send time (whatsapp._recipient_opted_out)."""
    if owner is None or not owner.whatsapp_ready:
        return None
    return canonical_il_msisdn(str(owner.phone or ""))


def order_people(
    db: Session, producer: Producer, order: ProductOrder
) -> tuple[User | None, User | None, bool]:
    """The business's first linked account, the buyer's account, and whether
    the send is a test (MEH-3965: the earliest account, so the recipient is
    not arbitrary). Shared by both order lanes (MEH-4424)."""
    owner = owner_account(db, producer.id)
    buyer = (
        db.query(User).filter(User.id == order.user_id).first()
        if order.user_id
        else None
    )
    # An admin's own order from a hidden test business goes out for real, so
    # the messages are part of what is tested; a test account never gets one.
    test = bool(
        (producer.is_test and not is_test_run(producer, buyer))
        or (owner is not None and owner.is_test)
        or (buyer is not None and buyer.is_test)
    )
    return owner, buyer, test


def held_for_rest(db: Session, row: Any, producer: Producer, now: datetime) -> bool:
    """Every message of an observant business's order waits out Shabbat and
    festivals, the buyer's too: they go out in its name. Not an attempt.
    True when `row` was moved to the end of the rest. Shared by both lanes."""
    observant = (
        db.query(ProducerOrderSettings.shabbat_observant)
        .filter(ProducerOrderSettings.producer_id == producer.id)
        .scalar()
    )
    rest_end = rest_end_if_inside(now) if observant else None
    if rest_end is None:
        return False
    row.send_after = rest_end
    return True


def _held_for_the_morning(row: ProductOrderNotification, now: datetime) -> bool:
    """MEH-4069: the end of Shabbat, a retry or a day's wait can all bring the
    review request to a late hour or a day of rest, so both are asked again."""
    if row.kind != "review_request":
        return False
    at = _in_review_hours(now)
    if at <= as_utc(now):
        return False
    row.send_after = at  # type: ignore[assignment]
    return True


def _no_show_email(
    db: Session, order: ProductOrder, producer: Producer, buyer: User | None, test: bool
) -> _Message | str:
    from app.services import product_order_no_show_email as no_show_email  # cycle

    return no_show_email.write_no_show(db, order, producer, buyer, test)


def _late_email(
    db: Session, order: ProductOrder, producer: Producer, buyer: User | None, test: bool
) -> _Message | str:
    from app.services import product_order_late as late  # cycle

    return late.write_late(db, order, producer, buyer, test)


def _items_removed_email(
    db: Session, order: ProductOrder, producer: Producer, buyer: User | None, test: bool
) -> _Message | str:
    from app.services import product_order_items_removed_email as removed_email  # cycle

    return removed_email.write_items_removed(db, order, producer, buyer, test)


def _finish_new_order(
    db: Session, order: ProductOrder, _producer: Producer, body: str
) -> str:
    return price_line(db, order, body, "business") + sold_out_line(db, order)


def _finish_cancelled(
    db: Session, order: ProductOrder, producer: Producer, body: str
) -> str:
    return body + refund_line(db, order, producer)


def _as_is(_db: Session, _order: ProductOrder, _producer: Producer, body: str) -> str:
    return body


# --- the kinds -----------------------------------------------------------------

# order, business name, link, pickup place, the buyer's language
BuyerWhatsApp = Callable[
    [ProductOrder, str, str, str | None, ModuleType], wt.WhatsAppTemplate
]
BuyerEmail = Callable[[Session, ProductOrder, Producer, User | None, bool], Any]


@dataclass(frozen=True)
class Kind:
    """Everything that differs between one order message and another. A kind
    goes to the business (to_business) or to the buyer (the other two)."""

    to_business: business_text.BusinessText | None = None
    buyer_whatsapp: BuyerWhatsApp | None = None
    buyer_email: BuyerEmail | None = None
    # The text names where the order is picked up.
    names_place: bool = False
    # The email kind owed when this WhatsApp cannot reach the buyer (MEH-4345,
    # Sapir 06/12: «מוכנה» and «בוטלה» go by WhatsApp only, one message per
    # event). MEH-4467: every WhatsApp that asks the buyer for an answer or
    # ends her order has one (test_order_answer_emails).
    email_instead: str | None = None
    # The rest are for a message to the business.
    # Its WhatsApp asks for approval, so an order already approved gets the
    # auto-approved text or none.
    asks_approval: bool = False
    # The email carries the item photos and marks a returning customer
    # (Refs MEH-3962 21/12: counted as the order card counts her).
    full_email: bool = False
    # The lines its email adds that need the database, in both order lanes.
    finish_email: Callable[[Session, ProductOrder, Producer, str], str] = _as_is


# One row per kind of PRODUCT_ORDER_NOTICE_KINDS. A new message is a new row
# here: DO NOT ask «which kind is this» anywhere else
# (scripts/checks/one-owner-per-job.sh, job order-message-kind).
KINDS: dict[str, Kind] = {
    # To the business
    "new_order": Kind(
        to_business=business_text.new_order,
        names_place=True,
        asks_approval=True,
        full_email=True,
        finish_email=_finish_new_order,
    ),
    "business_reminder": Kind(to_business=business_text.still_waiting),
    "buyer_cancelled": Kind(
        to_business=business_text.buyer_cancelled, finish_email=_finish_cancelled
    ),
    "buyer_cant_come": Kind(to_business=business_text.buyer_cant_come),
    "change_accepted": Kind(to_business=business_text.news("change_accepted")),
    "expired": Kind(to_business=business_text.news("expired")),
    "change_unanswered": Kind(to_business=business_text.news("change_unanswered")),
    "buyer_thanks": Kind(to_business=business_text.news("buyer_thanks")),
    # To the buyer
    "confirmed": Kind(
        buyer_whatsapp=_confirmed, buyer_email=_confirmed_email, names_place=True
    ),
    "change_proposed": Kind(
        buyer_whatsapp=_change_proposed, email_instead="change_email"
    ),
    "day_before": Kind(buyer_whatsapp=_tomorrow, names_place=True),
    "day_of": Kind(buyer_whatsapp=_today, names_place=True),
    "ready": Kind(buyer_whatsapp=_ready, names_place=True, email_instead="ready_email"),
    "closed": Kind(buyer_whatsapp=_closed, email_instead="closed_email"),
    "received": Kind(buyer_email=_received_email),
    "review_request": Kind(buyer_email=_review_request),
    "ready_email": Kind(buyer_email=_ready_email),
    "closed_email": Kind(buyer_email=_closed_email),
    "change_email": Kind(buyer_email=_change_proposal_email),
    "no_show_email": Kind(buyer_email=_no_show_email),
    "late_email": Kind(buyer_email=_late_email),  # MEH-4035
    "items_removed": Kind(buyer_email=_items_removed_email),  # MEH-4467
}


def _business_text(
    kind: str,
    order: ProductOrder,
    now: datetime,  # noqa: ARG001 — the callers' shape
    place: str | None = None,
    repeat: int = 0,
) -> business_text.Text:
    row = KINDS.get(kind)
    if row is None or row.to_business is None:
        # MEH-4467: a kind with no words here must fail, never say «בוטלה».
        raise ValueError(f"no business text for {kind}")
    return row.to_business(order, place, repeat)


def _buyer_template(  # noqa: PLR0913 — words: the buyer's language (MEH-4467)
    kind: str,
    order: ProductOrder,
    name: str,
    link: str,
    place: str | None = None,
    words: ModuleType = hebrew,
) -> wt.WhatsAppTemplate:
    """place: the pickup address (pickup_place), for a kind that names it."""
    row = KINDS.get(kind)
    if row is None or row.buyer_whatsapp is None:
        # MEH-3624: an unknown kind must not fall through to «closed»: that
        # tells a buyer her order was closed (see ROLLBACK.md §2b).
        raise ValueError(f"no buyer WhatsApp for kind {kind!r}")
    return row.buyer_whatsapp(order, name, link, place, words)


def _business_message(
    db: Session,
    row: ProductOrderNotification,
    order: ProductOrder,
    business: tuple[Producer, User | None, bool],
    now: datetime,
) -> _Message | str:
    producer, owner, test = business
    kind = KINDS[str(row.kind)]
    place = business_pickup_place(order) if kind.names_place else None
    by_email = row.channel == "email"
    repeat = orders_so_far(db, order) if kind.full_email and by_email else 0
    template, subject, body = _business_text(str(row.kind), order, now, place, repeat)
    if by_email:
        address = owner.email if owner is not None else None
        body = kind.finish_email(db, order, producer, body)
        # MEH-3691 (04/12): the business's own name first, as Shopify's
        # «[Store] Order placed» does. Her inbox also holds the mails of
        # what she bought herself (each names the business she bought from).
        subject = BUSINESS_SUBJECT.format(business_name=producer.name, subject=subject)
        # Email-structure doc 13/12: the item photos.
        html = _order_html(subject, body, order) if kind.full_email else None
        if not address:
            return "no_address"
        log_kind = f"order_{row.kind}"
        return _Message(_mail(str(address), subject, body, test, log_kind, html=html))
    if kind.asks_approval and str(order.status) != "pending":
        approved = _destinations().auto_approved_template(db, order, template)
        if approved is None:
            return "auto_confirmed"
        template = approved
    # The business's phone is stored as typed (0501234567); WhatsApp
    # needs the international form, and a landline has none.
    msisdn = canonical_il_msisdn(str(producer.phone or "")) or _owner_mobile(owner)
    first, rest = _destinations().by_fulfilment(order, template)
    return _Message(_wa(f"+{msisdn}", first, test, rest)) if msisdn else "no_address"


def _compose(
    db: Session,
    row: ProductOrderNotification,
    order: ProductOrder,
    producer: Producer,
    now: datetime,
) -> _Message | str:
    """The message to send, or the skip code that says why there is none."""
    owner, buyer, test = order_people(db, producer, order)
    kind = KINDS.get(str(row.kind), Kind())
    if kind.to_business is not None:
        return _business_message(db, row, order, (producer, owner, test), now)
    if kind.buyer_email is not None and (
        kind.buyer_whatsapp is None or row.channel == "email"
    ):
        message: _Message | str = kind.buyer_email(db, order, producer, buyer, test)
        return message
    link = buyer_link(order)
    if not order.customer_phone or link is None:
        return "no_address"
    place = pickup_place(db, order) if kind.names_place else None
    name = wa_param(str(producer.name))
    from app.services.product_order_buyer_whatsapp import buyer_templates  # cycle

    not_approved = str(row.kind) == "closed" and _closed_variant(db, order) in (
        "declined",
        "expired",
    )
    template, *fallbacks = buyer_templates(
        str(row.kind), order, name, link, place, not_approved=not_approved
    )
    return _Message(
        _wa(
            f"+{order.customer_phone}",
            template,
            test,
            tuple(fallbacks),
            on_sent=lambda sent: _stamp_asked(order, sent),
        )
    )


def _stamp_asked(order: ProductOrder, sent: wt.WhatsAppTemplate) -> None:
    """A reminder with buttons went out: from now on the business's card says
    «עוד לא ענו» until she taps (Sapir 16/12). Committed with the row."""
    buttons = (wt.ProductOrderTomorrowV3, wt.ProductOrderTomorrowV4)
    if isinstance(sent, buttons) and order.arrival_asked_at is None:
        order.arrival_asked_at = utc_now()


# --- dispatching ---------------------------------------------------------------


def _finish(row: ProductOrderNotification, outcome: str, now: datetime) -> None:
    if outcome == "sent":
        row.outcome, row.sent_at, row.last_error = "sent", now, None  # type: ignore[assignment]
        return
    if outcome not in ("failed", "refused"):
        row.outcome, row.last_error = "skipped", outcome[:20]  # type: ignore[assignment]
        return
    row.attempts = int(row.attempts) + 1  # type: ignore[assignment]
    row.last_error = "provider"  # type: ignore[assignment]
    if outcome == "refused" or int(row.attempts) >= MAX_ATTEMPTS:
        row.outcome = "failed"  # type: ignore[assignment]
    else:
        row.send_after = now + RETRY_BASE * (2 ** (int(row.attempts) - 1))


def _handle(db: Session, row: ProductOrderNotification, now: datetime) -> None:
    order = db.query(ProductOrder).filter(ProductOrder.id == row.order_id).one()
    producer = db.query(Producer).filter(Producer.id == order.producer_id).one()
    if row.send_after < now - STALE_AFTER:
        _finish(row, "stale", now)
        return
    if not still_relevant(row, order, now):
        _finish(row, "not_relevant", now)
        return
    if held_for_rest(db, row, producer, now) or _held_for_the_morning(row, now):
        return
    if put_off(db, row, order, now):  # MEH-4069: one «can wait» email a day
        return
    _push_new_order_once(db, row, order, producer)
    message = _compose(db, row, order, producer, now)
    # A retry of an email that timed out but left is not a second email
    # (email.idempotent_send). WhatsApp has no such key.
    with email_service.idempotent_send(f"order-outbox/{row.id}"):
        outcome = message if isinstance(message, str) else message.send()
    if hold_order_email(row, outcome, now, row.channel):
        return
    _finish(row, outcome, now)
    _fall_back_to_email(db, row, order, outcome, now)


def _push_new_order_once(
    db: Session, row: ProductOrderNotification, order: ProductOrder, producer: Producer
) -> None:
    """MEH-4650: a new order also goes to the business's phones by Web Push,
    once. It rides on the first attempt of the order's «new_order» email row,
    which every new order owes (_owe_born), after the relevance and Shabbat
    checks above — so a closed order or a resting business pushes nothing.
    Not a channel of its own: the old dispatcher of a deploy overlap would
    read an unknown business channel as WhatsApp (_compose) and send twice."""
    if row.kind != "new_order" or row.channel != "email" or int(row.attempts) > 0:
        return
    if row.last_error == "quota":  # held by email_quota_wait: already pushed
        return
    try:
        business_push.push_new_order(db, order, producer)
    except Exception:  # noqa: BLE001 — a push never costs the email
        log.warning("[PRODUCT-ORDERS] new-order push failed (non-fatal)")


# A buyer with an account still hears by email when the WhatsApp will not reach
# her: she opted out, WhatsApp is not set up, or Meta refused it or it failed
# for good. A test or non-production skip is not a reason.
_UNREACHABLE = (whatsapp.OUTCOME_OPTED_OUT, whatsapp.OUTCOME_UNCONFIGURED)


def _fall_back_to_email(
    db: Session,
    row: ProductOrderNotification,
    order: ProductOrder,
    outcome: str,
    now: datetime,
) -> None:
    email_kind = KINDS.get(str(row.kind), Kind()).email_instead
    if email_kind is None or row.channel != "whatsapp" or order.user_id is None:
        return
    gave_up = str(row.outcome) == "failed"
    if gave_up or outcome in _UNREACHABLE:
        _owe(db, order, email_kind, ("email",), now)


def dispatch_due(db: Session, now: datetime | None = None, limit: int = BATCH) -> int:
    """Send up to `limit` due messages, one short transaction each. Returns
    how many rows were handled (sent, retried later, or closed)."""
    return drain(db, ProductOrderNotification, _handle, now or utc_now(), limit)


def drain(
    db: Session,
    model: Any,
    handle: Callable[[Session, Any, datetime], None],
    now: datetime,
    limit: int,
) -> int:
    """The at-least-once loop both order lanes share (MEH-4424): lock one due
    row with SKIP LOCKED, handle it, commit; a row that raises is closed as
    failed and the batch goes on. `model` is an outbox table with
    OutboxRowColumns (product_order_notifications, or the destinations'
    deliveries)."""
    now = as_utc(now)  # MEH-4443 C3: rows read back aware
    handled = 0
    while handled < limit:
        row = (
            db.query(model)
            .filter(model.outcome == "pending", model.send_after <= now)
            .order_by(model.send_after)
            .with_for_update(skip_locked=True)
            .first()
        )
        if row is None:
            break
        try:
            handle(db, row, now)
            db.commit()
        except Exception:  # noqa: BLE001 — one bad row must not stop the batch
            db.rollback()
            log.exception(
                "product orders: outbox row failed (%s id=%s)",
                model.__tablename__,
                row.id,
            )
            # Only while still pending: after the rollback another worker may
            # have taken and sent the row, and "sent" must not become "failed".
            failed = (
                db.query(model)
                .filter_by(id=row.id, outcome="pending")
                .with_for_update()
                .first()
            )
            if failed is not None:
                failed.outcome, failed.last_error = "failed", "error"
            db.commit()
        handled += 1
    return handled
