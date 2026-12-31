"""
Module:   booking_cancellations
Purpose:  When bookings stop being real, cancel them and tell the people who
          made them (D1 of the 14/11 grill retro, MEH-3227):
            1. the site takes a business off (suspend, reject a live one,
               admin delete, owner deletes her account) → its live rescue
               bags and the sign-ups to its upcoming events and experiences
               are cancelled, each buyer / registrant mailed once, and the
               owner is told (suspend / admin delete);
            2. the business cancels, deletes or moves one event or
               experience → its sign-ups are cancelled (cancel, delete) or
               kept (move), each registrant mailed.
Touches:  rescue_offers / rescue_orders / registrations (status), users +
          events + experiences (read, for recipients), Resend via
          rescue_emails / registration_emails (background tasks).
Does NOT: commit — the caller commits its own change and these
          cancellations together (the group_buy_delist convention). Group
          buys stay in services/group_buy_delist.py. Does not decide WHEN a
          business leaves the site; the admin routes and user_deletion do.
Related:  services/group_buy_delist.py::cancel_live_group_buys (MEH-2498,
          the precedent) · routers/rescue.py::cancel_offer (the business's
          own bag cancel) · routers/registrations.py (the confirmation email
          these mirror).
History:  MEH-3227 (creation); MEH-3310 (leaving site_form tells registrants);
          MEH-3375 (count_open_bookings, the pre-block count); MEH-3768 (the
          business's unaccepted on-site orders are cancelled on delist);
          MEH-4467 (an edit of the place, the price or the regular time tells
          whoever already signed up; a pickup place or a bag's allergens tells
          whoever waits for an order, a bag or a group buy)
"""

from __future__ import annotations

from datetime import date, time, timedelta
from dataclasses import replace
from functools import partial
from types import ModuleType
from typing import Any, NamedTuple

from fastapi import BackgroundTasks
from sqlalchemy import and_, or_
from sqlalchemy.orm import Session

from app.config import settings
from app.models import (
    Event,
    Experience,
    Producer,
    ProducerLocation,
    Registration,
    RescueOffer,
    RescueOrder,
    User,
)
from app.data.site_languages import DEFAULT_LANGUAGE
from app.services import billing_ledger, booking_copy
from app.services.date_rules import has_started, is_over, is_under_way
from app.services.email import send_email
from app.services.experience_sessions import upcoming
from app.services.group_buy_delist import cancel_live_group_buys, count_live_commits
from app.services.registration_emails import (
    RegistrantEmail,
    send_registrant_cancelled,
    send_registrant_course_changed,
    send_registrant_delisted,
    send_registrant_details_changed,
    send_pickup_updated,
    send_registrant_method_changed,
    send_registrant_moved,
    send_registrant_taken_down,
)
from app.services.product_order_actions import (  # MEH-3768
    count_unaccepted_orders,
    release_unaccepted_orders,
)
from app.services.buyer_language import (
    CustomerEmail,
    booking_words,
    buyer_locale,
    day_in,
    email_language,
    language_site_url,
    words_in,
)
from app.services.rescue_emails import send_delisted_cancel_email
from app.utils.clock import israel_now, israel_today, utc_now
from app.services.address_line import address_line  # MEH-3959
from app.services.booking_still_true import cause_ref
from app.services.producer_listing import is_business_row
from app.services.signup_price import costs_money, price_each, price_text
from app.services.social_post_queue import cancel_queued  # MEH-3327


def _time_text(t: time | None) -> str:
    return t.strftime("%H:%M") if t else ""


def _event_place(event: Event) -> str:
    return address_line(event.location, event.city)  # type: ignore[arg-type]


def experience_place(ex: Experience, registered: bool = False) -> str:
    """A home address is private (MEH-1417): the page and a waitlisted visitor
    get the city only. A registered visitor has to know where to come, so her
    emails carry the full address (Sapir 06/12, MEH-4361)."""
    if ex.address and (ex.location_type == "public" or registered):
        return address_line(ex.address, ex.city)  # type: ignore[arg-type]
    return ex.city or ""  # type: ignore[return-value]


def _experience_host_name(ex: Experience) -> str:
    host = ex.host
    business = host.producer if host else None
    return (business.name if business else None) or (host.name if host else "") or ""


def _message(
    reg: Registration,
    item: Event | Experience,
    host_name: str,
    locale: str | None = None,
) -> RegistrantEmail:
    place = (
        _event_place(item)
        if isinstance(item, Event)
        # bool(): mypy reads the comparison as a SQL expression; at runtime it is a str.
        else experience_place(item, registered=bool(reg.status == "registered"))
    )
    # Also a course after its first meeting (MEH-4467).
    past_first = (_is_recurring(item) or _course_began(item)) and has_started(
        item.event_date,  # type: ignore[arg-type]
        item.event_time,  # type: ignore[arg-type]
    )
    day, at = item.event_date, item.event_time
    if reg.session_date is not None:  # MEH-3441: the date she booked
        day, at, past_first = reg.session_date, reg.session_time, False
    locale = locale or buyer_locale(reg)
    site = language_site_url(locale)
    return RegistrantEmail(
        title=item.title or "",  # type: ignore[arg-type]
        # MEH-2871: a recurring experience's event_date is its FIRST occasion;
        # once that is past the email names no date rather than a past one.
        date_text="" if past_first else day_in(locale, day),  # type: ignore[arg-type]
        time_text="" if past_first else _time_text(at),  # type: ignore[arg-type]
        place=words_in(locale).town(place),
        host_name=host_name,
        cancel_url=f"{site}/registration/{reg.cancel_token}",
        item_url=f"{site}/{_kind_path(item)}/{item.id}",
        host_url=_host_url(item, site),
        locale=locale,
        about=cause_ref("registration", reg.id),
        price=price_each(item, locale),
        # Not the waiting list: nobody pays for a place she does not have.
        may_have_paid=bool(reg.status == "registered") and costs_money(item),
    )


def _host_url(item: Event | Experience, site: str) -> str:
    """MEH-4467: the business's public page; "" for a host without one."""
    if isinstance(item, Event):
        host = item.producer
    else:
        host = item.host.producer if item.host else None
    if host is not None and host.kind == "organizer":  # no page without a slug
        return f"{site}/organizers/{host.slug}" if host.slug else ""
    if not is_business_row(host):  # off the site: a 404
        return ""
    return f"{site}/producer/{host.id}"


def _kind_path(item: Event | Experience) -> str:
    """MEH-4357: the item's public page, for the reminder's «לפרטים» button."""
    return "events" if isinstance(item, Event) else "experiences"


# MEH-3314: a waitlisted visitor is told the item is off too.
_ACTIVE_SIGNUP = ("registered", "waitlisted")


def _not_past_date() -> Any:
    """MEH-3441: a sign-up for a date that has started took place — it is
    neither cancelled nor mailed, and its booking stays. Shared by the cancel
    and the admin's pre-block count (MEH-3375), so the two agree. The same
    rule as ``date_rules.has_started``, in SQL."""
    today = israel_today()
    return or_(
        Registration.session_date.is_(None),
        Registration.session_date > today,
        and_(
            Registration.session_date == today,
            or_(
                Registration.session_time.is_(None),
                Registration.session_time > israel_now().time(),
            ),
        ),
    )


def _active_registrations(
    db: Session, column: Any, ids: list[Any]
) -> list[Registration]:
    if not ids:
        return []
    return (
        db.query(Registration)
        # MEH-3314: a waitlisted visitor is told the item is off too.
        .filter(
            column.in_(ids),
            Registration.status.in_(_ACTIVE_SIGNUP),
            _not_past_date(),
        )
        .with_for_update()
        .all()
    )


def _cancel_and_queue(
    db: Session,
    background_tasks: BackgroundTasks,
    regs: list[tuple[Registration, Event | Experience, str]],
    sender: Any,
    test_cause: bool,
) -> int:
    """Cancel each sign-up and queue one email per sign-up (plain values).

    MEH-2871: also void its billing-ledger row. Every caller passes upcoming
    items only, so these are bookings the business never received — the same
    rule the registrant's own cancel applies (registrations.py). Except a
    course that began or an event under way (MEH-4467): guests came, so the
    booking stays counted and stopping it now does not erase the commission."""
    now = utc_now()
    for reg, item, host_name in regs:
        message = _message(reg, item, host_name)
        reg.status = "cancelled"  # type: ignore[assignment]
        reg.cancelled_at = now  # type: ignore[assignment]
        if not (_course_began(item) or is_under_way(item)):
            billing_ledger.void(
                db,
                kind=billing_ledger.kind_of(item),
                source_id=reg.id,
                item_date=reg.session_date or item.event_date,  # type: ignore[arg-type]
                # A workshop that repeats is still live on the evening of its
                # first day, and whoever came that morning had it.
                started=billing_ledger.occasion_started(reg, item),
            )
        if reg.email:
            background_tasks.add_task(sender, reg.email, message, test_cause=test_cause)
    return len(regs)


# ---------- 1. the site takes a business off ----------


# MEH-3375: the cancel and the admin's pre-block count share these filters, so
# the number she is shown is the set the block cancels. DO NOT copy a filter
# into count_open_bookings — change it here.
def _live_offers_query(db: Session, producer: Producer) -> Any:
    """Active rescue bags of ``producer`` whose pickup has not ended."""
    return (
        db.query(RescueOffer)
        .join(ProducerLocation, RescueOffer.producer_location_id == ProducerLocation.id)
        .filter(
            ProducerLocation.producer_id == producer.id,
            RescueOffer.status == "active",
            RescueOffer.pickup_end > utc_now(),
        )
    )


def _upcoming_items(
    db: Session, producer: Producer, *, lock: bool = False
) -> tuple[list[Event], list[Experience]]:
    """Events of ``producer`` that did not end yet, and such experiences its
    owner hosts (a recurring one whatever its first date, MEH-2871; a course
    until its last meeting, MEH-4467).
    `lock`: hold the rows, as a sign-up does, so none lands after the sign-ups
    are read and stays with a business that left the site."""
    today = israel_today()
    events_query = (
        db.query(Event)
        .filter(Event.producer_id == producer.id, Event.event_date >= today)
        .order_by(Event.id)
    )
    experiences_query = (
        db.query(Experience)
        .join(User, Experience.host_user_id == User.id)
        .filter(User.producer_id == producer.id)
        # MEH-2871: a recurring experience is live past its first date.
        .filter(
            or_(
                Experience.event_date >= today,
                Experience.is_recurring.is_(True),
                Experience.course_meetings.isnot(None),
            )
        )
        .order_by(Experience.id)
    )
    if lock:
        events_query = events_query.with_for_update(of=Event)
        experiences_query = experiences_query.with_for_update(of=Experience)
    return (
        [e for e in events_query.all() if _signups_live(e)],
        [x for x in experiences_query.all() if _signups_live(x)],
    )


def _not_own(producer: Producer) -> Any:
    """A user outside ``producer`` — the people a delist mails as customers."""
    return (User.producer_id.is_(None)) | (User.producer_id != producer.id)


def count_open_bookings(db: Session, producer: Producer) -> int:
    """MEH-3375: how many customers' bookings taking ``producer`` off would
    cancel and mail — reserved bags, sign-ups (registered or waitlisted) and
    group-buy participants, without the business's own users (they get the
    owner email). Reads only; shown to the admin before she blocks the owner,
    and returned by the block as ``cancelled``."""
    offer_ids = [o.id for o in _live_offers_query(db, producer).all()]
    bags = 0
    if offer_ids:
        bags = (
            db.query(RescueOrder)
            .join(User, RescueOrder.user_id == User.id)
            .filter(
                RescueOrder.offer_id.in_(offer_ids), RescueOrder.status == "reserved"
            )
            # As in _cancel_live_bags: the business's own users get the owner
            # email, not a buyer's, so the admin's «כל מי שהזמינה תקבל מייל»
            # does not count them.
            .filter(_not_own(producer))
            .count()
        )
    events, experiences = _upcoming_items(db, producer)
    signups = 0
    for column, ids in (
        (Registration.event_id, [e.id for e in events]),
        (Registration.experience_id, [x.id for x in experiences]),
    ):
        if ids:
            signups += (
                db.query(Registration)
                .filter(
                    column.in_(ids),
                    Registration.status.in_(_ACTIVE_SIGNUP),
                    _not_past_date(),
                )
                .count()
            )
    orders = count_unaccepted_orders(db, producer.id)  # MEH-3768
    return bags + signups + count_live_commits(db, producer) + orders


def _cancel_live_bags(
    db: Session, producer: Producer, background_tasks: BackgroundTasks
) -> int:
    """Every active bag whose pickup has not ended → cancelled, with its
    reservations; one email per buyer. Rows are locked as cancel_offer locks
    them, so a reservation landing at the same instant cannot slip past."""
    now = utc_now()
    offers: list[RescueOffer] = (
        _live_offers_query(db, producer).with_for_update(of=RescueOffer).all()
    )
    if not offers:
        return 0
    offer_ids = [o.id for o in offers]
    # Imported here: prepay_refunds -> booking_cancellations.
    from app.services.prepay_refunds import (
        bag_business_cancel_mails,
        bag_may_have_paid,
        queue_mails,
    )

    # email -> could she have paid ahead (any of her reservations)
    emails: dict[str, bool] = {}
    for email, locale, order in (
        db.query(User.email, User.locale, RescueOrder)
        .join(RescueOrder, RescueOrder.user_id == User.id)
        .filter(RescueOrder.offer_id.in_(offer_ids), RescueOrder.status == "reserved")
        # The business's own users are told by the owner email instead.
        .filter(_not_own(producer))
    ):
        if email:
            emails[CustomerEmail(email, locale)] = emails.get(
                email, False
            ) or bag_may_have_paid(order, producer)
    # MEH-3897: reservations the business marked paid, read under the same
    # lock before the cancel — each one's owners get the refund email.
    paid: list[RescueOrder] = (
        db.query(RescueOrder)
        .filter(
            RescueOrder.offer_id.in_(offer_ids),
            RescueOrder.status == "reserved",
            RescueOrder.paid_at.isnot(None),
        )
        .all()
    )
    # MEH-3897: who held each bag, read before the cancel; the reservations
    # not marked paid get the «אם … התקבל» list (the paid ones get theirs below).
    buyers: dict[Any, set[Any]] = {}
    for offer_id, user_id in (
        db.query(RescueOrder.offer_id, RescueOrder.user_id)
        .filter(RescueOrder.offer_id.in_(offer_ids), RescueOrder.status == "reserved")
        .all()
    ):
        buyers.setdefault(offer_id, set()).add(user_id)
    cancelled = (
        db.query(RescueOrder)
        .filter(RescueOrder.offer_id.in_(offer_ids), RescueOrder.status == "reserved")
        .update({"status": "cancelled", "cancelled_at": now}, synchronize_session=False)
    )
    for offer in offers:
        offer.status = "cancelled"  # type: ignore[assignment]

    for offer in offers:
        queue_mails(
            background_tasks,
            bag_business_cancel_mails(
                db, offer, buyers.get(offer.id, set()), "delisted"
            ),
        )
    if paid:
        # Imported here: rescue_payment -> rescue_writes, kept off this
        # module's import graph.
        from app.services.rescue_payment import queue_paid_refunds

        queue_paid_refunds(background_tasks, db, {o.id: o for o in offers}, paid)
    for email in sorted(emails):
        background_tasks.add_task(
            send_delisted_cancel_email,
            email,
            str(producer.name or ""),
            test_cause=bool(producer.is_test),  # MEH-2952
            may_have_paid=emails[email],
        )
    return int(cancelled or 0)


def _cancel_upcoming_signups(
    db: Session, producer: Producer, background_tasks: BackgroundTasks
) -> int:
    """Sign-ups to this business's events, and to experiences its owner
    hosts, from today on → cancelled, one email each. A recurring experience
    counts whatever its first date (MEH-2871)."""
    events, experiences = _upcoming_items(db, producer, lock=True)
    by_event = {e.id: e for e in events}
    by_ex = {x.id: x for x in experiences}
    name = str(producer.name or "")
    regs: list[tuple[Registration, Event | Experience, str]] = [
        (r, by_event[r.event_id], name)
        for r in _active_registrations(db, Registration.event_id, list(by_event))
    ] + [
        (r, by_ex[r.experience_id], name)
        for r in _active_registrations(db, Registration.experience_id, list(by_ex))
    ]
    return _cancel_and_queue(
        db, background_tasks, regs, send_registrant_delisted, bool(producer.is_test)
    )


def cancel_business_bookings(
    db: Session, producer: Producer, background_tasks: BackgroundTasks
) -> int:
    """Rescue bags + sign-ups of a business leaving the site; return how many
    bookings were cancelled. Call it BEFORE a delete — the cascade removes
    the rows these emails are read from."""
    return _cancel_live_bags(db, producer, background_tasks) + _cancel_upcoming_signups(
        db, producer, background_tasks
    )


def owner_emails(db: Session, producer: Producer) -> list[str]:
    """The business's own login emails — read before an unlink or a delete."""
    return sorted(
        {
            e
            for (e,) in db.query(User.email).filter(User.producer_id == producer.id)
            if e
        }
    )


def send_owner_delisted(  # noqa: PLR0913 — one flag per line of the email (MEH-3768)
    to: str,
    producer_name: str,
    *,
    producer_id: Any,
    deleted: bool,
    cancelled_any: bool,
    test_cause: bool = False,
    orders_cancelled: bool = False,
    orders_kept: bool = False,
) -> None:
    """The site hid (suspend) or removed (admin delete) the owner's page.
    Copy approved by Sapir 14/11. No reason is given, as in every other
    delisting email; the contact page is where she asks."""
    name = " ".join((producer_name or "").split())
    contact = f"{settings.frontend_url}/contact"
    if deleted:
        subject = f"החנות של {name} הוסרה ממהמקור"
        first = f"החנות של {name} הוסרה על ידי צוות מהמקור. החשבון שלכם נשאר פעיל."
    else:
        subject = f"החנות של {name} לא מוצגת כרגע במהמקור"
        first = (
            f"החנות של {name} הוסתרה על ידי צוות מהמקור, וכרגע היא לא מופיעה "
            "בחיפוש, במפה וברשימות."
        )
    lines = [first]
    if cancelled_any:
        lines.append(
            "שריונים לסלי הפתעה, הרשמות לאירועים וקבוצות רכישה פתוחות בוטלו, "
            "והלקוחות קיבלו על כך מייל."
        )
    # MEH-3768 (copy: Sapir let Claude choose, 24/11).
    if orders_cancelled:
        lines.append("הזמנות שעוד לא אישרתם בוטלו, והלקוחות קיבלו על כך הודעה.")
    # We cancelled it, so nobody told the business yet (MEH-4467).
    if cancelled_any or orders_cancelled:
        lines.append(
            "אם כבר קיבלתם תשלום על משהו שבוטל, צריך להחזיר אותו באותה דרך שבה שולם."
        )
    if orders_kept:
        lines.append(
            "הזמנות שכבר אישרתם נשארות בתוקף. צריך למסור אותן ללקוחות כרגיל, "
            "דרך לוח הבקרה."
        )
    lines.append(f"לשאלות אפשר לכתוב לנו: {contact}")
    body = "שלום,\n\n" + "\n".join(lines) + "\n\nבברכה,\nצוות מהמקור"
    send_email(
        to,
        subject,
        body,
        test_cause=test_cause,
        kind="page_hidden",
        about=cause_ref("producer", producer_id),
    )


def queue_owner_delisted(  # noqa: PLR0913 — the email's flags, passed through (MEH-3768)
    background_tasks: BackgroundTasks,
    emails: list[str],
    producer: Producer,
    *,
    deleted: bool,
    cancelled_any: bool,
    orders_cancelled: bool = False,
    orders_kept: bool = False,
) -> None:
    for email in emails:
        background_tasks.add_task(
            send_owner_delisted,
            email,
            str(producer.name or ""),
            producer_id=producer.id,
            deleted=deleted,
            cancelled_any=cancelled_any,
            test_cause=bool(producer.is_test),
            orders_cancelled=orders_cancelled,
            orders_kept=orders_kept,
        )


def delist_business(
    db: Session,
    producer: Producer,
    background_tasks: BackgroundTasks,
    owner_notice: str | None = None,
) -> int:
    """The one call every take-off path makes (MEH-3227): group buys
    (MEH-2498), rescue bags and sign-ups are cancelled and their holders
    mailed; with ``owner_notice`` "hidden" or "deleted" the owner is mailed
    too. Before any unlink or delete — it reads User.producer_id."""
    owners = owner_emails(db, producer) if owner_notice else []
    # MEH-3327: a post that has not gone out yet does not introduce a business
    # that is no longer on the site.
    cancel_queued(db, producer.id)
    count = cancel_live_group_buys(db, producer, background_tasks)
    count += cancel_business_bookings(db, producer, background_tasks)
    orders, kept = release_unaccepted_orders(db, producer.id)  # MEH-3768
    queue_owner_delisted(
        background_tasks,
        owners,
        producer,
        deleted=owner_notice == "deleted",
        cancelled_any=count > 0,
        orders_cancelled=orders > 0,
        orders_kept=kept,
    )
    return count + orders


def hide_business(
    db: Session, producer: Producer, background_tasks: BackgroundTasks
) -> int:
    """approved → inactive for cause (admin pause, or its owner blocked —
    MEH-2871). Revokes an outstanding owner invite (MEH-2974: accepting it
    would otherwise put the page back up) and runs ``delist_business``.
    The caller commits."""
    producer.status = "inactive"  # type: ignore[assignment]
    # MEH-3945: an unclaimed /c/ link must not come back when it is re-approved.
    producer.claim_link_sent_at = None  # type: ignore[assignment]
    if producer.owner_invite_token_hash and not producer.owner_invite_accepted_at:
        producer.owner_invite_token_hash = None  # type: ignore[assignment]
        producer.owner_invite_code_hash = None  # type: ignore[assignment]
        producer.owner_invite_code_expires_at = None  # type: ignore[assignment]
        producer.owner_invite_code_attempts = None  # type: ignore[assignment]
    return delist_business(db, producer, background_tasks, "hidden")


# ---------- 2. the business changes one event or experience ----------


def _host_name_for(item: Event | Experience) -> str:
    if isinstance(item, Event):
        return (item.producer.name if item.producer else "") or ""
    return _experience_host_name(item)


def _column_for(item: Event | Experience) -> Any:
    return (
        Registration.event_id if isinstance(item, Event) else Registration.experience_id
    )


def _is_recurring(item: Event | Experience) -> bool:
    return bool(getattr(item, "is_recurring", False))


def _course_began(item: Event | Experience) -> bool:
    """A course whose first meeting took place (its own date is that meeting)."""
    return bool(getattr(item, "course_meetings", None)) and has_started(
        item.event_date,  # type: ignore[arg-type]
        item.event_time,  # type: ignore[arg-type]
    )


def _is_upcoming(item: Event | Experience) -> bool:
    return not is_over(item)


def _signups_live(item: Event | Experience) -> bool:
    """MEH-2871: sign-up to a recurring experience stays open after its first
    date (registrations.py), so its sign-ups are live after it too. Used for
    CANCELLING only: a "moved" email for a recurring item past its first date
    would have no date to give, so ``notify_item_moved`` keeps
    ``_is_upcoming``. MEH-4467: an event with an end time is live until then."""
    return _is_recurring(item) or _is_upcoming(item) or is_under_way(item)


def cancel_item_signups(
    db: Session,
    item: Event | Experience,
    background_tasks: BackgroundTasks,
    test_cause: bool,
    *,
    by_the_team: bool = False,
) -> int:
    """The business cancelled or is deleting ``item``, or the team took it off
    the site (``by_the_team``): cancel its active sign-ups and mail each
    registrant. Before a delete — the cascade removes the rows. A past item is
    left alone (nobody is waiting on it)."""
    if not _signups_live(item):
        return 0
    host_name = _host_name_for(item)
    # In one statement, before the row-by-row cancel below finds them already
    # void: the shared `voided_at` is how billing_signals tells an item called
    # off from people who cancelled one by one.
    billing_ledger.void_item_registrations(
        db,
        item,
        kind=billing_ledger.kind_of(item),
    )
    regs = [
        (r, item, host_name)
        for r in _active_registrations(db, _column_for(item), [item.id])
    ]
    sender = send_registrant_taken_down if by_the_team else send_registrant_cancelled
    return _cancel_and_queue(db, background_tasks, regs, sender, test_cause)


def cancel_session_signups(
    db: Session,
    ex: Experience,
    keys: list[tuple[date, time]],
    background_tasks: BackgroundTasks,
    test_cause: bool,
) -> int:
    """MEH-3441: the owner removed upcoming dates of a recurring workshop —
    cancel the sign-ups (and waitlist) of those dates only, one email each,
    the same email as a cancelled workshop."""
    if not keys:
        return 0
    host_name = _host_name_for(ex)
    regs: list[tuple[Registration, Event | Experience, str]] = [
        (r, ex, host_name)
        for r in (
            db.query(Registration)
            .filter(
                Registration.experience_id == ex.id,
                Registration.status.in_(("registered", "waitlisted")),
                or_(
                    *(
                        (Registration.session_date == d)
                        & (Registration.session_time == t)
                        for d, t in keys
                    )
                ),
            )
            .with_for_update()
            .all()
        )
    ]
    return _cancel_and_queue(
        db, background_tasks, regs, send_registrant_cancelled, test_cause
    )


def notify_item_moved(  # noqa: PLR0913 — one walk, every email about an edit
    db: Session,
    item: Event | Experience,
    background_tasks: BackgroundTasks,
    test_cause: bool,
    sender: Any = None,
    was: tuple[date, time | None] | None = None,
    before: ItemState | None = None,
    own_dates: bool | None = False,
) -> int:
    """The business edited ``item`` (already applied): each active registrant
    gets the news and her cancel link. Sign-ups stay. The default ``sender`` is
    the «moved» email; ``was`` = the old day and hour,
    ``before`` = the item before the edit, for the details that changed with it. MEH-3441: a sign-up for a
    listed date keeps its own date when the workshop's first date moves, so
    ``own_dates`` says who hears: False = sign-ups with no date of their own,
    True = only those that have one still ahead, None = both."""
    if not _signups_live(item) if own_dates is not False else not _is_upcoming(item):
        return 0
    sender = sender or send_registrant_moved  # resolved per call (tests patch it)
    host_name = _host_name_for(item)
    query = db.query(Registration).filter(
        _column_for(item) == item.id, Registration.status == "registered"
    )
    if own_dates is not None:
        dated = Registration.session_date
        query = query.filter(dated.isnot(None) if own_dates else dated.is_(None))
    regs = [
        r
        for r in query.all()
        if r.session_date is None or not has_started(r.session_date, r.session_time)  # type: ignore[arg-type]
    ]
    for reg in regs:
        if reg.email:
            message = _message(reg, item, host_name)
            if was:
                message = replace(message, was=day_in(message.locale, *was))
            if before:
                changes = _detail_changes(item, before, message.locale)
                message = replace(message, changes=changes)
            background_tasks.add_task(
                sender,
                str(reg.email),
                message,
                test_cause=test_cause,
            )
    return len(regs)


def _meeting_changes(
    old: list[dict[str, Any]], new: list[dict[str, Any]], locale: str
) -> tuple[tuple[str, ...], tuple[str, ...]]:
    """MEH-4467: (the new list, the meetings that are off). As many meetings as
    before → meeting 2 names what meeting 2 was; otherwise a new one is marked
    «מפגש חדש» and the ones that went are listed."""
    words = booking_words(locale)

    def line(m: dict[str, Any]) -> str:
        return f"{day_in(locale, date.fromisoformat(str(m['date'])))}, {m['time']}"

    before, after = [line(m) for m in old], [line(m) for m in new]
    if len(before) == len(after):
        pairs = zip(before, after, strict=True)
        return tuple(
            a if a == b else words.SIGNUP_INSTEAD.format(new=a, old=b) for b, a in pairs
        ), ()
    return (
        tuple(
            x if x in before else words.COURSE_NEW_MEETING.format(when=x) for x in after
        ),
        tuple(x for x in before if x not in after),
    )


def notify_course_changed(  # noqa: PLR0913 — as notify_item_moved
    db: Session,
    item: Experience,
    old_meetings: list[dict[str, Any]] | None,
    background_tasks: BackgroundTasks,
    test_cause: bool,
    before: ItemState | None = None,
) -> int:
    """MEH-3898: a course's meetings changed: each registrant gets the new
    list. ``after_item_edit`` calls it when the first meeting moved; the route
    calls it when that call sent nothing."""
    new: list[dict[str, Any]] = item.course_meetings or []  # type: ignore[assignment]
    if not new and item.event_date:  # MEH-4467: one meeting is left
        at = _time_text(item.event_time)  # type: ignore[arg-type]
        new = [{"date": item.event_date.isoformat(), "time": at}]
    if not (item.is_active and old_meetings and new) or new == old_meetings:
        return 0
    old = old_meetings

    def tell_of_meetings(to: str, m: RegistrantEmail, test_cause: bool) -> None:
        meetings, dropped = _meeting_changes(old, new, m.locale)
        send_registrant_course_changed(
            to, m, test_cause=test_cause, meetings=meetings, dropped=dropped
        )

    return notify_item_moved(
        db, item, background_tasks, test_cause, tell_of_meetings, before=before
    )


def registrant_message(
    reg: Registration, item: Event | Experience, locale: str | None = None
) -> RegistrantEmail:
    """MEH-3312: the same plain values every registrant email carries, in her
    language unless `locale` names one."""
    return _message(reg, item, _host_name_for(item), locale)


def is_test_item(item: Event | Experience) -> bool:
    """MEH-2952: a test business's mail goes to the test sink."""
    if isinstance(item, Event):
        return bool(item.producer and item.producer.is_test)
    business = item.host.producer if item.host else None
    return bool(business and business.is_test)


class ItemState(NamedTuple):
    """What an edit is compared against, read before the route applies it."""

    is_active: bool
    day: Any
    at: Any
    method: Any
    place: str
    price: Any  # None = on request
    when: str  # a workshop with no date of its own: its regular time, or «בתיאום»
    under_way: bool = False  # started today, its end time still ahead


def _regular_time(item: Event | Experience) -> str:
    """ "" for an item with a date, or with a list of dates still ahead. Hebrew, or as the
    business wrote it; `_regular_in` says it in the reader's language."""
    if not isinstance(item, Experience) or upcoming(item):
        return ""
    if item.by_arrangement:
        return booking_copy.BY_ARRANGEMENT
    return (
        str(item.recurring_schedule or booking_copy.REGULAR_MEETING)
        if item.is_recurring
        else ""
    )


def item_state(item: Event | Experience) -> ItemState:
    event = isinstance(item, Event)
    price = item.price if isinstance(item, Event) else item.price_per_person
    return ItemState(
        bool(item.is_active),
        item.event_date,
        item.event_time,
        item.registration_method,
        _event_place(item) if event else experience_place(item, registered=True),  # type: ignore[arg-type]
        None if item.price_on_request else (price or 0),
        _regular_time(item),
        is_under_way(item),
    )


def _remind_again(db: Session, item: Event | Experience) -> None:
    """MEH-3312: the reminder already sent was for the old date, so a later one
    gets its own. Not when the new date is tomorrow or today: the «moved» email
    of this edit just said so. A booked session keeps its date and its stamp."""
    if item.event_date <= israel_today() + timedelta(days=1):
        return
    db.query(Registration).filter(
        _column_for(item) == item.id,
        Registration.status == "registered",
        Registration.session_date.is_(None),
    ).update({"reminder_sent_at": None}, synchronize_session="fetch")


def _regular_in(when: str, words: ModuleType) -> str:
    ours = {
        booking_copy.BY_ARRANGEMENT: words.BY_ARRANGEMENT,
        booking_copy.REGULAR_MEETING: words.REGULAR_MEETING,
    }
    return str(ours.get(when, when))


def _detail_changes(
    item: Event | Experience, before: ItemState, locale: str = DEFAULT_LANGUAGE
) -> tuple[tuple[str, str], ...]:
    """MEH-4467: what someone who signed up planned by, besides a date, in her
    language."""
    words = booking_words(locale)

    def instead(new: str, old: str) -> str:
        return str(words.SIGNUP_INSTEAD.format(new=new, old=old)) if old else new

    now = item_state(item)
    rows: list[tuple[str, str]] = []
    if now.when != before.when and (
        before.when or now.when == booking_copy.BY_ARRANGEMENT
    ):
        old = _regular_in(before.when, words)
        if not old and before.day:
            old = day_in(locale, before.day, before.at)
        # A regular workshop that now has one date names it.
        new = _regular_in(now.when, words) or (
            day_in(locale, now.day, now.at)
            if now.day and not _is_recurring(item) and not has_started(now.day, now.at)
            else ""
        )
        if new:
            rows.append((words.WHEN, instead(new, old)))
    # A regular meeting whose first date is behind it still has an hour. While
    # that date is ahead, the «moved» email names the hour.
    first_ahead = before.day and not has_started(before.day, before.at)
    if _is_recurring(item) and now.at and now.at != before.at and not first_ahead:
        hours = _time_text(now.at), _time_text(before.at) if before.at else ""
        rows.append((words.HOUR, instead(*hours)))
    if now.place and now.place != before.place:
        # The street was taken off: do not print it again.
        old_place = "" if before.place.endswith(now.place) else before.place
        town = words_in(locale).town
        rows.append((words.PLACE, instead(town(now.place), town(old_place))))
    if None not in (now.price, before.price) and now.price != before.price:
        prices = price_text(now.price, words), price_text(before.price, words)
        rows.append((words.PRICE, instead(*prices)))
    return tuple(rows)


def _date_reused(
    item: Event | Experience,
    before: ItemState,
    old_meetings: list[dict[str, Any]] | None,
) -> bool:
    """Last month's date, used again for a new one: whoever came to it is done.
    Not for a regular workshop, a course with a meeting ahead, or an event that
    is still going on (its guests are told it moved), and not for another hour on
    the same day: that corrects the date, and whoever signed up is on it."""
    moved = (item.event_date, item.event_time) != (before.day, before.at)
    if not (moved and before.day and has_started(before.day, before.at)):
        return False
    if item.event_date == before.day:
        return False
    if before.under_way or before.when or _is_recurring(item):
        return False
    return not any(
        not has_started(date.fromisoformat(str(m["date"])), None)
        for m in old_meetings or []
    )


def _retire_past_signups(db: Session, item: Event | Experience) -> None:
    """MEH-4467: close the sign-ups of the date that passed, so they do not hold
    places on the new one or get its reminder. No email, and the booking stays
    counted: it took place."""
    for reg in _active_registrations(db, _column_for(item), [item.id]):
        reg.status = "cancelled"  # type: ignore[assignment]
        reg.cancelled_at = utc_now()  # type: ignore[assignment]
    db.flush()


def after_item_edit(  # noqa: PLR0913 — the state before the edit and the send context
    db: Session,
    item: Event | Experience,
    before: ItemState,
    background_tasks: BackgroundTasks,
    test_cause: bool,
    old_meetings: list[dict[str, Any]] | None = None,
) -> int:
    """Call after the edit is applied, before the commit (MEH-3227 D1b):
    active → cancelled cancels the sign-ups. On a live item each registrant
    gets one email about the edit: a new date or time; a course's new meetings;
    MEH-3310: leaving «site_form», her sign-up stands; MEH-4467: another place,
    price or regular time. Anything else sends nothing."""
    # Before the cancel below: one edit may move the item and cancel it.
    billing_ledger.item_edited(db, item, before.day, before.at, before.under_way)
    reused = _date_reused(item, before, old_meetings)
    if reused:
        _retire_past_signups(db, item)
    if before.is_active and not item.is_active:
        return cancel_item_signups(db, item, background_tasks, test_cause)
    if not item.is_active:
        return 0
    send = partial(
        notify_item_moved, db, item, background_tasks, test_cause, before=before
    )
    sent = 0
    moved = (item.event_date, item.event_time) != (before.day, before.at)
    # A past item moved forward: its registrants were for the old, past date.
    # One whose hour was corrected on the day itself is ahead by the new hour.
    was_upcoming = before.under_way or any(
        day and day == before.day and not has_started(day, at)  # type: ignore[arg-type]
        for day, at in ((before.day, before.at), (item.event_date, item.event_time))
    )
    arranged = isinstance(item, Experience) and bool(item.by_arrangement)
    if was_upcoming and item.event_date and item.event_date != before.day:
        _remind_again(db, item)
    # A meeting added before the first one replaces nothing (MEH-4467), so a
    # course sends its list and not «{new} במקום {old}».
    if old_meetings and not arranged and (was_upcoming or not moved):
        sent += notify_course_changed(
            db,
            item,  # type: ignore[arg-type]  # only an experience has meetings
            old_meetings,
            background_tasks,
            test_cause,
            before,
        )
    if moved and was_upcoming and not sent:
        sent += send(was=(before.day, before.at))
    # One email per edit, not two: whoever heard above (the sign-ups with no
    # date of their own) already has the details and the cancel link.
    rest = True if sent or reused else None
    if before.method == "site_form" and item.registration_method != "site_form":
        sent += send(send_registrant_method_changed, own_dates=rest)
        # Lazy: signup_closing reads this module's helpers.
        from app.services.signup_closing import close_waiting_list

        close_waiting_list(db, item, background_tasks)
    elif _detail_changes(item, before):
        sent += send(send_registrant_details_changed, own_dates=rest)
    return sent


# ---------- MEH-4467: what is in a reserved bag changed ----------


def tell_bag_allergens_changed(
    db: Session, producer: Producer, background_tasks: BackgroundTasks
) -> int:
    """The allergens of the business's usual bag changed. A bag of one listed
    or typed item does not show that list (rescue_reads._allergens)."""
    emails = {
        CustomerEmail(email, locale)
        for email, locale in db.query(User.email, User.locale)
        .join(RescueOrder, RescueOrder.user_id == User.id)
        .join(RescueOffer, RescueOrder.offer_id == RescueOffer.id)
        .join(ProducerLocation, RescueOffer.producer_location_id == ProducerLocation.id)
        .filter(
            ProducerLocation.producer_id == producer.id,
            RescueOffer.item_name.is_(None),
            RescueOffer.pickup_end > utc_now(),
            RescueOrder.status == "reserved",
        )
        if email
    }
    for email in sorted(emails):
        locale = email_language(email)
        words = booking_words(locale)
        background_tasks.add_task(
            send_pickup_updated,
            email,
            words.THING_AT.format(thing=words.BAG_YOURS, business=producer.name),
            words.BAG_ALLERGENS.format(business=producer.name),
            (words.TO_MY_ORDERS, f"{language_site_url(locale)}/my-orders"),
            test_cause=bool(producer.is_test),
        )
    return len(emails)
