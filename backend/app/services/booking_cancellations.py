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
          business's unaccepted on-site orders are cancelled on delist)
"""

from __future__ import annotations

from datetime import date, time, timedelta
from dataclasses import replace
from functools import partial
from typing import Any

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
from app.services import billing_ledger
from app.services.date_rules import has_started, is_over
from app.services.email import send_email
from app.services.group_buy_delist import cancel_live_group_buys, count_live_commits
from app.services.registration_emails import (
    RegistrantEmail,
    send_registrant_cancelled,
    send_registrant_course_changed,
    send_registrant_delisted,
    send_registrant_method_changed,
    send_registrant_moved,
)
from app.services.product_order_actions import (  # MEH-3768
    count_unaccepted_orders,
    release_unaccepted_orders,
)
from app.services.rescue_emails import send_delisted_cancel_email
from app.utils.clock import israel_now, israel_today, utc_now
from app.services.address_line import address_line  # MEH-3959
from app.services.email_dates import day_he, day_time_he
from app.services.producer_listing import is_business_row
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
    reg: Registration, item: Event | Experience, host_name: str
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
    return RegistrantEmail(
        title=item.title or "",  # type: ignore[arg-type]
        # MEH-2871: a recurring experience's event_date is its FIRST occasion;
        # once that is past the email names no date rather than a past one.
        date_text="" if past_first else day_he(day),  # type: ignore[arg-type]
        time_text="" if past_first else _time_text(at),  # type: ignore[arg-type]
        place=place,
        host_name=host_name,
        cancel_url=f"{settings.frontend_url}/registration/{reg.cancel_token}",
        item_url=f"{settings.frontend_url}/{_kind_path(item)}/{item.id}",
        host_url=_host_url(item),
    )


def _host_url(item: Event | Experience) -> str:
    """MEH-4467: the business's public page; "" for a host without one."""
    if isinstance(item, Event):
        host = item.producer
    else:
        host = item.host.producer if item.host else None
    if host is not None and host.kind == "organizer":  # no page without a slug
        return f"{settings.frontend_url}/organizers/{host.slug}" if host.slug else ""
    if not is_business_row(host):  # off the site: a 404
        return ""
    return f"{settings.frontend_url}/producer/{host.id}"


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
    course that began (MEH-4467): its guests came, so the booking stays counted
    and stopping it before the last meeting does not erase the commission."""
    now = utc_now()
    for reg, item, host_name in regs:
        message = _message(reg, item, host_name)
        reg.status = "cancelled"  # type: ignore[assignment]
        reg.cancelled_at = now  # type: ignore[assignment]
        if not _course_began(item):
            billing_ledger.void(
                db,
                kind="event_registration"
                if reg.event_id
                else "experience_registration",
                source_id=reg.id,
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
    """Events of ``producer`` that did not start yet, and such experiences its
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
    for email, order in (
        db.query(User.email, RescueOrder)
        .join(RescueOrder, RescueOrder.user_id == User.id)
        .filter(RescueOrder.offer_id.in_(offer_ids), RescueOrder.status == "reserved")
        # The business's own users are told by the owner email instead.
        .filter(_not_own(producer))
    ):
        if email:
            emails[email] = emails.get(email, False) or bag_may_have_paid(
                order, producer
            )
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
    if orders_kept:
        lines.append(
            "הזמנות שכבר אישרתם נשארות בתוקף. צריך למסור אותן ללקוחות כרגיל, "
            "דרך לוח הבקרה."
        )
    lines.append(f"לשאלות אפשר לכתוב לנו: {contact}")
    body = "שלום,\n\n" + "\n".join(lines) + "\n\nבברכה,\nצוות מהמקור"
    send_email(to, subject, body, test_cause=test_cause, kind="page_hidden")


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
    ``_is_upcoming``."""
    return _is_recurring(item) or _is_upcoming(item)


def cancel_item_signups(
    db: Session,
    item: Event | Experience,
    background_tasks: BackgroundTasks,
    test_cause: bool,
) -> int:
    """The business cancelled or is deleting ``item``: cancel its active
    sign-ups and mail each registrant. Before a delete — the cascade removes
    the rows. A past item is left alone (nobody is waiting on it)."""
    if not _signups_live(item):
        return 0
    host_name = _host_name_for(item)
    # In one statement, before the row-by-row cancel below finds them already
    # void: the shared `voided_at` is how billing_signals tells an item called
    # off from people who cancelled one by one.
    billing_ledger.void_item_registrations(
        db,
        item,
        kind="event_registration"
        if isinstance(item, Event)
        else "experience_registration",
    )
    regs = [
        (r, item, host_name)
        for r in _active_registrations(db, _column_for(item), [item.id])
    ]
    return _cancel_and_queue(
        db, background_tasks, regs, send_registrant_cancelled, test_cause
    )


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


def notify_item_moved(  # noqa: PLR0913 — one walk, two emails
    db: Session,
    item: Event | Experience,
    background_tasks: BackgroundTasks,
    test_cause: bool,
    sender: Any = None,
    was: str = "",
    was_place: str | None = None,
) -> int:
    """The business moved ``item``'s date or time (already applied): each
    active registrant gets the new time and her cancel link. Sign-ups stay.
    MEH-3310: the same walk with ``send_registrant_method_changed`` when the
    business stops taking sign-ups on the site. ``was`` = the old day and hour,
    ``was_place`` = the place line before the edit, when it changed."""
    if not _is_upcoming(item):
        return 0
    sender = sender or send_registrant_moved  # resolved per call (tests patch it)
    host_name = _host_name_for(item)
    regs = (
        db.query(Registration)
        .filter(
            _column_for(item) == item.id,
            Registration.status == "registered",
            # MEH-3441: a sign-up for a listed date keeps its own date when
            # the workshop's first date moves, so it is not told it moved.
            Registration.session_date.is_(None),
        )
        .all()
    )
    for reg in regs:
        if reg.email:
            background_tasks.add_task(
                sender,
                str(reg.email),
                replace(_message(reg, item, host_name), was=was, was_place=was_place),
                test_cause=test_cause,
            )
    return len(regs)


def _meeting_changes(
    old: list[dict[str, Any]], new: list[dict[str, Any]]
) -> tuple[tuple[str, ...], tuple[str, ...]]:
    """MEH-4467: (the new list, the meetings that are off). As many meetings as
    before → meeting 2 names what meeting 2 was; otherwise a new one is marked
    «מפגש חדש» and the ones that went are listed."""

    def line(m: dict[str, Any]) -> str:
        return f"{day_he(date.fromisoformat(str(m['date'])))}, {m['time']}"

    before, after = [line(m) for m in old], [line(m) for m in new]
    if len(before) == len(after):
        pairs = zip(before, after, strict=True)
        return tuple(a if a == b else f"{a} (במקום {b})" for b, a in pairs), ()
    return (
        tuple(x if x in before else f"{x} (מפגש חדש)" for x in after),
        tuple(x for x in before if x not in after),
    )


def notify_course_changed(  # noqa: PLR0913 — the list before, the place before, the send context
    db: Session,
    item: Experience,
    old_meetings: list[dict[str, Any]] | None,
    background_tasks: BackgroundTasks,
    test_cause: bool,
    was_place: str | None = None,
) -> int:
    """MEH-3898: a course's meetings changed: each registrant gets the new
    list. ``after_item_edit`` calls it when the first meeting moved; the route
    calls it when that call sent nothing."""
    new: list[dict[str, Any]] = item.course_meetings or []  # type: ignore[assignment]
    if not (item.is_active and old_meetings and new) or new == old_meetings:
        return 0
    lines, dropped = _meeting_changes(old_meetings, new)
    return notify_item_moved(
        db,
        item,
        background_tasks,
        test_cause,
        partial(send_registrant_course_changed, meetings=lines, dropped=dropped),
        was_place=was_place,
    )


def registrant_message(reg: Registration, item: Event | Experience) -> RegistrantEmail:
    """MEH-3312: the same plain values every registrant email carries."""
    return _message(reg, item, _host_name_for(item))


def is_test_item(item: Event | Experience) -> bool:
    """MEH-2952: a test business's mail goes to the test sink."""
    if isinstance(item, Event):
        return bool(item.producer and item.producer.is_test)
    business = item.host.producer if item.host else None
    return bool(business and business.is_test)


def _shown_place(item: Event | Experience) -> str:
    """The place line a registrant's emails print (``_message``), tidied, so a
    space or a trailing comma typed in an edit is not a new place."""
    street = item.location if isinstance(item, Event) else item.address
    return address_line(street, item.city)  # type: ignore[arg-type]


def item_state(item: Event | Experience) -> tuple[Any, Any, Any, Any, str]:
    """What an edit is compared against: (is_active, date, time, method, place).
    Read it before the route applies the edit."""
    return (
        bool(item.is_active),
        item.event_date,
        item.event_time,
        item.registration_method,
        _shown_place(item),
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


def _notify_new_place(  # noqa: PLR0913 — what changed and the send context
    db: Session,
    item: Event | Experience,
    background_tasks: BackgroundTasks,
    test_cause: bool,
    *,
    was: str,
    was_place: str,
    was_upcoming: bool,
) -> int:
    """The place changed: one email to everyone still due to come. Unlike a
    date move, that includes a booked session of a recurring workshop. ``was``
    (the old day and hour) goes only to a sign-up whose date moved too."""
    # A past one-off moved forward: its registrants were for the old date. A
    # course is live until its last meeting, a recurring workshop always.
    undated_live = _is_recurring(item) or (
        _is_upcoming(item)
        and (was_upcoming or bool(getattr(item, "course_meetings", None)))
    )
    host_name = _host_name_for(item)
    # A date this same edit removed already cancelled its sign-ups (autoflush off).
    db.flush()
    sent = 0
    for reg in (
        db.query(Registration)
        .filter(
            _column_for(item) == item.id,
            Registration.status == "registered",
            _not_past_date(),
        )
        .all()
    ):
        dated = reg.session_date is not None
        if not reg.email or not (dated or undated_live):
            continue
        message = replace(
            _message(reg, item, host_name),
            was="" if dated else was,
            was_place=was_place,
        )
        background_tasks.add_task(
            send_registrant_moved, str(reg.email), message, test_cause=test_cause
        )
        sent += 1
    return sent


def after_item_edit(  # noqa: PLR0913 — the state before the edit and the send context
    db: Session,
    item: Event | Experience,
    before: tuple[Any, Any, Any, Any, str],
    background_tasks: BackgroundTasks,
    test_cause: bool,
    old_meetings: list[dict[str, Any]] | None = None,
) -> int:
    """Call after the edit is applied, before the commit (MEH-3227 D1b):
    active → cancelled cancels the sign-ups; a new date, time or place on a
    live item mails each registrant one email with what is new; MEH-3310:
    leaving «site_form» tells each registrant her sign-up stands. Anything
    else sends nothing."""
    was_active, old_date, old_time, old_method, old_place = before
    if was_active and not item.is_active:
        return cancel_item_signups(db, item, background_tasks, test_cause)
    sent = 0
    moved = (item.event_date, item.event_time) != (old_date, old_time)
    # A past item moved forward: its registrants were for the old, past date.
    was_upcoming = bool(old_date) and not has_started(old_date, old_time)
    place = _shown_place(item)
    was_place = old_place if place and place != old_place else None
    if was_place and was_place.endswith(place):
        was_place = ""  # the street was taken off: do not print it again
    if was_upcoming and item.event_date != old_date:
        _remind_again(db, item)
    if (
        item.is_active
        and old_meetings
        and ((moved and was_upcoming) or was_place is not None)
    ):
        # A meeting added before the first one replaces nothing (MEH-4467), so
        # a course sends its list and not «{new} במקום {old}».
        sent += notify_course_changed(
            db,
            item,  # type: ignore[arg-type]  # only an experience has meetings
            old_meetings,
            background_tasks,
            test_cause,
            was_place,
        )
    was = day_time_he(old_date, old_time) if moved and was_upcoming else ""
    if item.is_active and was_place is not None and not sent:
        sent += _notify_new_place(
            db,
            item,
            background_tasks,
            test_cause,
            was=was,
            was_place=was_place,
            was_upcoming=was_upcoming,
        )
    if item.is_active and was and not sent:
        sent += notify_item_moved(db, item, background_tasks, test_cause, was=was)
    left_site_form = (
        old_method == "site_form" and item.registration_method != "site_form"
    )
    # A move already mailed each registrant her kept sign-up and cancel link;
    # one email per edit, not two.
    if item.is_active and left_site_form and not sent:
        sent += notify_item_moved(
            db, item, background_tasks, test_cause, send_registrant_method_changed
        )
    return sent
