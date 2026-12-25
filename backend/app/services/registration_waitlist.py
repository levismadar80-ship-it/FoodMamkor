"""
Module:   registration_waitlist
Purpose:  A full event or one-off workshop takes a waitlist through the same
          on-site form (MEH-3314). When a sign-up is cancelled, the first
          waitlisted visitor not yet offered gets one email with the link to
          sign up — the spot is not held; whoever submits the form first gets
          it, and a waitlisted visitor who signs up keeps her row (promoted).
Touches:  registrations (status 'waitlisted', waitlist_offered_at), Resend via
          registration_emails (queued by the caller after the commit).
Does NOT: decide visibility (routers/registrations.py does), and offers
          nothing when the host raises the cap — only a cancel, or a lower
          «נרשמו מחוץ לאתר» (MEH-4800), frees a spot here.
          A recurring workshop's waitlist is offered like any other.
Related:  routers/registrations.py::register_for_event / ::cancel_registration;
          services/booking_cancellations.py::_active_registrations (an item
          cancelled by its business mails the waitlist too)
History:  MEH-3314 (creation); MEH-3441 (scope: one date of a workshop);
          MEH-4800 (has_started / places_to_offer moved here from the router)
"""

from __future__ import annotations

from datetime import date, time
from typing import Any
from uuid import UUID

from fastapi import BackgroundTasks, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.models.models import Event, Experience, Registration
from app.schemas.schemas import RegistrationCreatedOut
from app.services import capabilities  # MEH-3180
from app.services.booking_cancellations import _host_name_for, _message, is_test_item
from app.services import experience_sessions as sessions_svc  # MEH-3441
from app.services.registration_emails import RegistrantEmail, send_waitlist_offer
from app.services.registrations import registered_counts
from app.utils.clock import israel_now, israel_today, utc_now

# MEH-3022: nothing grows without bound — a waitlist longer than this would
# never be reached, and every row is a stranger's contact details.
WAITLIST_MAX = 50

_WAITLIST_FULL = {"code": "waitlist_full", "message": "רשימת ההמתנה מלאה"}

WAITLISTED = RegistrationCreatedOut(status="waitlisted")


def has_started(day: date, at: time | None) -> bool:
    """MEH-3288: past day, or today at/after its start time (Israel clock).

    No start time = the whole day stays open, as before."""
    today = israel_today()
    if day != today:
        return day < today
    return at is not None and israel_now().time() >= at


def paid_stopped(db: Session, item: Event | Experience) -> bool:
    """MEH-3180: a paid sign-up with a business that did not approve the
    payment terms. A free one goes on, and so does a host with no business."""
    price: Any
    producer_id: Any
    if isinstance(item, Event):
        price, producer_id = item.price, item.producer_id
    else:
        price = item.price_per_person
        producer_id = item.host.producer_id if item.host is not None else None
    return capabilities.is_paid_site_signup(
        price, item.registration_method, on_request=item.price_on_request
    ) and capabilities.orders_stopped(db, producer_id)


def places_to_offer(
    db: Session,
    item: Event | Experience,
    d: date | None = None,
    t: time | None = None,
) -> int | None:
    """MEH-3314: a freed place is offered only where the form would take it —
    active, on-site form, not started (a recurring workshop never closes by
    its first date), and below the cap after this cancel (the owner's own
    tally of off-site sign-ups shares it). Mirrors the sign-up gates above.
    MEH-3315: how many places are free (0 = offer nothing, None = no cap)."""
    if not item.is_active or item.registration_method != "site_form":
        return 0
    if paid_stopped(db, item):
        return 0
    recurring = bool(getattr(item, "is_recurring", False))
    if has_started(item.event_date, item.event_time) and not recurring:  # type: ignore[arg-type]
        return 0
    if item.max_participants is None:
        return None
    if isinstance(item, Experience) and sessions_svc.has_sessions(item):
        return _date_places(db, item, d, t)
    if isinstance(item, Event):
        taken = registered_counts(db, event_ids=[item.id]).get(item.id, 0)  # type: ignore[call-overload,list-item]
    else:
        taken = registered_counts(db, experience_ids=[item.id]).get(item.id, 0)  # type: ignore[call-overload,list-item]
    taken += item.participants_count or 0  # MEH-4800: on events too
    return max(int(item.max_participants) - int(taken), 0)


def _date_places(db: Session, ex: Experience, d: date | None, t: time | None) -> int:
    """MEH-3441: on a workshop with dates, a freed place belongs to its date,
    and only while that date is open. An undated sign-up from before the
    dates existed frees nothing: the form now takes only a date."""
    if d is None or ex.max_participants is None:
        return 0
    found = sessions_svc.find(ex, d, t)
    if found is None or t is None:
        return 0
    used = int(found["participants_count"]) + sessions_svc.taken(db, ex).get((d, t), 0)
    return max(int(ex.max_participants) - used, 0)


def active_row(
    db: Session, column: Any, item_id: UUID, email: str, *scope: Any
) -> Registration | None:
    """Her registered or waitlisted row on this item, if any. MEH-3441:
    `scope` keeps it to one date of a workshop (one address may book two)."""
    return (
        db.query(Registration)
        .filter(
            column == item_id,
            Registration.email == email,
            Registration.status.in_(("registered", "waitlisted")),
            *scope,
        )
        .first()
    )


def refuse_if_waitlist_full(
    db: Session, column: Any, item_id: UUID, *scope: Any
) -> None:
    waiting = (
        db.query(func.count(Registration.id))
        .filter(column == item_id, Registration.status == "waitlisted", *scope)
        .scalar()
    )
    if int(waiting or 0) >= WAITLIST_MAX:
        db.rollback()  # releases the FOR UPDATE lock on the item row
        raise HTTPException(status_code=409, detail=_WAITLIST_FULL)


def item_url(item: Event | Experience) -> str:
    kind = "events" if isinstance(item, Event) else "experiences"
    return f"{settings.frontend_url}/{kind}/{item.id}"


Offer = tuple[str, RegistrantEmail, str, bool]


def offer_places(
    db: Session, item: Event | Experience, places: int | None, *scope: Any
) -> list[Offer]:
    """MEH-3315: offer the freed places, in list order, to every party that
    fits — a party of 4 first in line is skipped while only 1 place is free,
    and a cancelled party of 4 can be offered to more than one visitor.
    `places` None = no cap: one offer. Each row is offered once, ever."""
    if places is None:
        one = offer_next(db, item, None, *scope)
        return [one[0]] if one else []
    offers: list[Offer] = []
    while places > 0:
        found = offer_next(db, item, places, *scope)
        if found is None:
            break
        offers.append(found[0])
        places -= found[1]
    return offers


def _outside(item: Event | Experience, d: date | None, t: time | None) -> int:
    """The owner's own count of sign-ups off the site, for the item or a date."""
    if isinstance(item, Experience) and d is not None:
        found = sessions_svc.find(item, d, t)
        return int(found["participants_count"]) if found else 0
    return int(item.participants_count or 0)


def offer_after_outside_drop(
    db: Session,
    item: Event | Experience,
    background_tasks: BackgroundTasks,
    *,
    before: int,
    on: tuple[date, time] | None = None,
) -> None:
    """MEH-4800: when the owner lowered «נרשמו מחוץ לאתר» from `before`,
    places opened: offer them to the waitlist, as a cancelled sign-up does.
    Call after the new number is set and before the commit; `on` names one
    date of a workshop with dates. The emails go out after the response."""
    if item.max_participants is None:  # nothing was full
        return
    d, t = on or (None, None)
    if _outside(item, d, t) >= before:
        return
    db.flush()
    places = places_to_offer(db, item, d, t)
    for to, message, url, test in offer_places(
        db, item, places, *sessions_svc.scope(d, t)
    ):
        background_tasks.add_task(
            send_waitlist_offer, to, message, url, test_cause=test
        )


def offer_next(
    db: Session, item: Event | Experience, max_party: int | None = None, *scope: Any
) -> tuple[Offer, int] | None:
    """Stamp the first waitlisted visitor not yet offered (whose party fits
    `max_party`, when given) and return what send_waitlist_offer needs (plain
    values) with her party size, or None. The caller commits, then queues the
    email."""
    column = (
        Registration.event_id if isinstance(item, Event) else Registration.experience_id
    )
    reg = (
        db.query(Registration)
        .filter(
            column == item.id,
            Registration.status == "waitlisted",
            Registration.waitlist_offered_at.is_(None),
            *([Registration.party_size <= max_party] if max_party is not None else []),
            *scope,  # MEH-3441: a freed place goes to the same date's list
        )
        .order_by(Registration.created_at.asc())
        .with_for_update(skip_locked=True)
        .first()
    )
    if reg is None or not reg.email:
        return None
    reg.waitlist_offered_at = utc_now()  # type: ignore[assignment]
    db.flush()  # the session does not autoflush; offer_places asks again
    message = _message(reg, item, _host_name_for(item))
    offer: Offer = (str(reg.email), message, item_url(item), is_test_item(item))
    return offer, int(reg.party_size or 1)
