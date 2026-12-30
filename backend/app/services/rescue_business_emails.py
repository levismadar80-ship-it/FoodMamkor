"""
Module:   rescue_business_emails
Purpose:  The business hears about each surprise-bag reservation: one email to
          every owner login with the quantity, the pickup code and the window,
          so the counter knows a buyer is coming before she arrives.
Touches:  Resend (via send_email) — read-only on users.
Does NOT: email the buyer (rescue_emails.send_reservation_email) or decide
          whether a reservation stands (routers/rescue.py::create_order).
          The task gets plain values only; it never sees the Session.
Related:  app/routers/rescue.py::create_order (the caller, after the commit),
          app/services/booking_cancellations.py::owner_emails
History:  MEH-3313 (creation) · MEH-3895 (a buyer's cancel of a bag the
          business takes prepaid: «להחזיר X ₪») · MEH-3897 (the reservation
          email says the money was asked for ahead, not «בקופה»)
"""

from dataclasses import dataclass, replace
from datetime import date

from fastapi import BackgroundTasks
from sqlalchemy.orm import Session

from app.market import MARKET  # MEH-4443
from app.config import settings
from app.models.models import RescueOffer, RescueOrder
from app.services.booking_cancellations import owner_emails
from app.services.booking_still_true import cause_ref
from app.services.email import send_email
from app.schemas.payment_link import refund_timing
from app.services.prepay_copy import (
    CUSTOMER_CANCEL_DEPOSIT,
    CUSTOMER_CANCEL_MARKED,
    CUSTOMER_CANCEL_MAYBE,
    Prepay,
    business_pay_line,
    prepay_from_info,
)
from app.services.rescue_emails import day_word, israel_hhmm
from app.utils.money import shekels_text


@dataclass(frozen=True)
class BusinessReservation:
    """What the business email shows — read while the Session was open."""

    producer_name: str
    qty: int
    pickup_code: str
    total_agorot: int
    pickup_from: str
    pickup_until: str
    # MEH-3702: a bag reserved a day ahead says «מחר» (copy approved 24/11).
    tomorrow: bool = False
    # MEH-3897: the business asks for the money ahead (its own link).
    prepay: Prepay | None = None
    # MEH-4467: cancelled after the free cancel, by an account's deletion.
    late: bool = False
    # The buyer cancelled, so the business's own cancellation terms decide.
    by_customer: bool = False
    about: str | None = None  # MEH-4467: the reservation, for a late send


def _qty_line(qty: int) -> str:
    return "נשמר סל אחד" if qty == 1 else f"נשמרו {'שני' if qty == 2 else qty} סלים"


def _subject_words(qty: int) -> str:
    return f"{'נשמר' if qty == 1 else 'נשמרו'} {_surprise_bags(qty)}"


def send_business_reservation_email(
    to: str, m: BusinessReservation, test_cause: bool = False
) -> None:
    """MEH-3313 — one email per owner login (text body; send_email adds the branded HTML part, MEH-3587)."""
    name = " ".join(m.producer_name.split())
    subject = f"{_subject_words(m.qty)} ב{name}"
    day = "מחר" if m.tomorrow else "היום"
    which = "של היום ושל מחר" if m.tomorrow else "של היום"
    body = (
        "שלום,\n\n"
        f"{_qty_line(m.qty)} עכשיו מסלי ההפתעה של {day}.\n"
        + (
            business_pay_line(m.prepay, m.pickup_code, shekels_text(m.total_agorot))
            if m.prepay
            else f"קוד האיסוף: {m.pickup_code}. הלקוחות יגידו אותו בקופה וישלמו "
            f"{shekels_text(m.total_agorot)} {MARKET.currency_symbol}."
        )
        + "\n"
        f"איסוף {day} {m.pickup_from}–{m.pickup_until}.\n\n"
        f"לשריונים {which}:\n"
        f"{settings.frontend_url}/producer/dashboard/rescue\n\n"
        "צוות מהמקור"
    )
    send_email(
        to, subject, body, test_cause=test_cause, kind="rescue_business", about=m.about
    )


def queue_business_reservation_email(
    background_tasks: BackgroundTasks,
    db: Session,
    offer: RescueOffer,
    order: RescueOrder,
    today: date | None = None,
) -> int:
    """Queue one email per owner login, AFTER the reservation's commit.
    Returns how many were queued (0 = no owner with an email)."""
    location = offer.location
    producer = location.producer if location else None
    if producer is None:
        return 0
    facts = BusinessReservation(
        producer_name=str(producer.name or ""),
        qty=int(order.qty),
        pickup_code=str(order.pickup_code),
        total_agorot=int(offer.price_agorot) * int(order.qty),
        pickup_from=israel_hhmm(offer.pickup_start),  # type: ignore[arg-type]
        pickup_until=israel_hhmm(offer.pickup_end),  # type: ignore[arg-type]
        tomorrow=today is not None and day_word(offer.date, today) == "מחר",  # type: ignore[arg-type]
        prepay=prepay_from_info(producer.payment_info),  # MEH-3897
        about=cause_ref("rescue_order", order.id),
    )
    recipients = owner_emails(db, producer)
    for to in recipients:
        background_tasks.add_task(
            send_business_reservation_email,
            to,
            facts,
            test_cause=bool(producer.is_test),  # MEH-2952
        )
    return len(recipients)


def _bags(qty: int) -> str:
    return "סל אחד" if qty == 1 else f"{'שני' if qty == 2 else qty} סלים"


def _late_refund_line(deposit: bool, paid: bool) -> str:
    what = "המקדמה" if deposit else "התשלום מראש"
    came = "התקבלה" if deposit else "התקבל"
    ask = f"סימנתם ש{what} {came}." if paid else f"אם {what} כבר {came},"
    return f"{ask} ההחזר הוא באחריותכם, לפי תנאי הביטול שלכם ולפי החוק."


def _refund_ask(m: BusinessReservation, deposit: bool, paid: bool) -> str:
    if m.late:
        return _late_refund_line(deposit, paid)
    if m.by_customer:
        if paid:
            return CUSTOMER_CANCEL_MARKED
        return CUSTOMER_CANCEL_DEPOSIT if deposit else CUSTOMER_CANCEL_MAYBE
    if deposit:
        # A deposit's size is the business's, not ours: no amount.
        # MEH-3897: the business marked it paid, so no «אם».
        opening = "סימנתם שהמקדמה התקבלה, ולכן" if paid else "אם המקדמה כבר התקבלה,"
        return f"{opening} צריך להחזיר אותה באותה דרך שבה שולמה."
    opening = "סימנתם שהתשלום מראש התקבל, ולכן" if paid else "אם התשלום מראש כבר התקבל,"
    return f"{opening} צריך להחזיר {_sum_text(m)} באותה דרך שבה שולם."


def _sum_text(m: BusinessReservation) -> str:
    return f"{shekels_text(m.total_agorot)} {MARKET.currency_symbol}"


def _surprise_bags(qty: int) -> str:
    if qty == 1:
        return "סל הפתעה"
    return f"{'שני' if qty == 2 else qty} סלי הפתעה"


def send_business_refund_email(
    to: str,
    m: BusinessReservation,
    deposit: bool = False,
    test_cause: bool = False,
    paid: bool = False,
) -> None:
    """MEH-3895 — a reservation of a prepaid bag was cancelled, by the buyer
    (`m.by_customer`) or with the whole bag.

    The money went to the business directly (its own link), so only the
    business can return it; the email says how much. «אם התשלום התקבל»: the
    link does not tell us whether she paid. `m.late` (MEH-4467): after the free
    cancel, which only a deleted account can do, what is returned is by the
    business's own terms.
    """
    name = " ".join(m.producer_name.split())
    after = ", אחרי מועד הביטול החינמי" if m.late else ""
    # The sum stays a fact in the opening line (a deposit's is not ours to say).
    amount = f", {_sum_text(m)}" if m.by_customer and not deposit else ""
    body = (
        "שלום,\n\n"
        f"שריון של {_bags(m.qty)} בוטל עכשיו{after} (קוד האיסוף {m.pickup_code}{amount}).\n"
        f"{_refund_ask(m, deposit, paid)}\n\n"
        "לכל השריונים:\n"
        f"{settings.frontend_url}/producer/dashboard/rescue\n\n"
        "צוות מהמקור"
    )
    send_email(
        to,
        f"בוטל שריון של {_surprise_bags(m.qty)} ב{name}",
        body,
        test_cause=test_cause,
        kind="prepay_refund",
    )


def send_business_release_email(
    to: str, m: BusinessReservation, test_cause: bool = False
) -> None:
    """MEH-4467: it was mailed that a bag is kept; now it is not. Nothing to
    return: this bag is paid for at the pickup."""
    name = " ".join(m.producer_name.split())
    keep = "אותו" if m.qty == 1 else "אותם"
    body = (
        "שלום,\n\n"
        f"שריון של {_bags(m.qty)} בוטל עכשיו (קוד האיסוף {m.pickup_code}). "
        f"אין צורך לשמור {keep}.\n\n"
        "לכל השריונים:\n"
        f"{settings.frontend_url}/producer/dashboard/rescue\n\n"
        "צוות מהמקור"
    )
    send_email(
        to,
        f"בוטל שריון של {_surprise_bags(m.qty)} ב{name}",
        body,
        test_cause=test_cause,
        kind="rescue_released",
    )


def queue_business_release_email(
    background_tasks: BackgroundTasks,
    db: Session,
    offer: RescueOffer,
    order: RescueOrder,
) -> int:
    """For a bag nobody paid for ahead (queue_business_refund_email sent none)."""
    producer = offer.location.producer if offer.location else None
    if producer is None:
        return 0
    facts = _reservation_facts(offer, order, str(producer.name or ""))
    recipients = owner_emails(db, producer)
    for to in recipients:
        background_tasks.add_task(
            send_business_release_email, to, facts, test_cause=bool(producer.is_test)
        )
    return len(recipients)


def _reservation_facts(
    offer: RescueOffer, order: RescueOrder, name: str
) -> BusinessReservation:
    return BusinessReservation(
        producer_name=name,
        qty=int(order.qty),
        pickup_code=str(order.pickup_code),
        total_agorot=int(offer.price_agorot) * int(order.qty),
        pickup_from=israel_hhmm(offer.pickup_start),  # type: ignore[arg-type]
        pickup_until=israel_hhmm(offer.pickup_end),  # type: ignore[arg-type]
    )


def queue_business_refund_email(  # noqa: PLR0913 — one mail, its parts
    background_tasks: BackgroundTasks,
    db: Session,
    offer: RescueOffer,
    order: RescueOrder,
    late: bool = False,
    by_customer: bool = False,
) -> int:
    """Queue the refund note to every owner login, AFTER the cancel's commit,
    when the business asks for the money ahead or marked this order paid
    (MEH-3897: a mark outlives a link removed since). Returns how many were
    queued (0 = no prepayment and no mark, or no owner has an email)."""
    location = offer.location
    producer = location.producer if location else None
    paid = order.paid_at is not None
    if producer is None:
        return 0
    # MEH-3897: the reservation's own terms, not today's settings.
    timing = refund_timing(order.prepay_timing, producer.payment_info)  # type: ignore[arg-type]
    if timing is None and not paid:
        return 0
    facts = replace(
        _reservation_facts(offer, order, str(producer.name or "")),
        late=late,
        by_customer=by_customer,
    )
    recipients = owner_emails(db, producer)
    for to in recipients:
        background_tasks.add_task(
            send_business_refund_email,
            to,
            facts,
            deposit=(timing or (producer.payment_info or {}).get("timing"))
            == "deposit",
            test_cause=bool(producer.is_test),  # MEH-2952
            paid=paid,
        )
    return len(recipients)
