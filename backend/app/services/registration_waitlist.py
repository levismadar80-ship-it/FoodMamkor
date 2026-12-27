"""
Module:   registration_waitlist
Purpose:  A full event or one-off workshop takes a waitlist through the same
          on-site form (MEH-3314). When a sign-up is cancelled, the first
          waitlisted visitor not yet offered gets one email with the link to
          sign up — the spot is not held; whoever submits the form first gets
          it, and a waitlisted visitor who signs up keeps her row (promoted).
Touches:  registrations (status 'waitlisted', waitlist_offered_at), Resend via
          registration_emails (queued by the caller after the commit).
          A workshop also offers what an edit opened (MEH-4801): a lower
          off-site number, a higher cap, a page back from review.
Does NOT: decide visibility (routers/registrations.py does). An event offers
          only after a cancel or a lower «נרשמו מחוץ לאתר» (MEH-4800).
          A recurring workshop's waitlist is offered like any other.
Related:  routers/registrations.py::register_for_event / ::cancel_registration;
          services/booking_cancellations.py::_active_registrations (an item
          cancelled by its business mails the waitlist too);
          routers/experiences.py::update_experience_row and
          services/content_publish.py::publish_experience (offer_open_places)
History:  MEH-3314 (creation); MEH-3441 (scope: one date of a workshop);
          MEH-4800 (places_to_offer moved here from the router);
          MEH-4801 (a workshop's places opened by an edit)
"""

from __future__ import annotations

import sys
from datetime import date, time, timedelta
from typing import Any
from uuid import UUID

from fastapi import BackgroundTasks, HTTPException
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.config import settings
from app.models.models import Event, Experience, Producer, Registration
from app.schemas.schemas import RegistrationCreatedOut
from app.services import capabilities  # MEH-3180
from app.services.booking_cancellations import _host_name_for, _message, is_test_item
from app.services import experience_sessions as sessions_svc  # MEH-3441
from app.services.date_rules import has_started
from app.services.experience_interest import page_is_up
from app.services.producer_listing import is_live_owner_row
from app.services.registration_emails import RegistrantEmail, send_waitlist_offer
from app.services.registrations import registered_counts
from app.utils.clock import utc_now

# MEH-3022: nothing grows without bound — a waitlist longer than this would
# never be reached, and every row is a stranger's contact details.
WAITLIST_MAX = 50

# How long an edit counts a place as offered to somebody. After it, or when a
# stranger took the place meanwhile, the next in line is asked.
OFFER_STANDS = timedelta(hours=24)

_WAITLIST_FULL = {"code": "waitlist_full", "message": "רשימת ההמתנה מלאה"}

WAITLISTED = RegistrationCreatedOut(status="waitlisted")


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
    if paid_stopped(db, item) or not _page_up(db, item):
        # MEH-4467 (12): the link in the offer would open a 404. She keeps
        # her turn: offer_open_places offers the place when the page is back.
        return 0
    recurring = bool(getattr(item, "is_recurring", False))
    if has_started(item.event_date, item.event_time) and not recurring:  # type: ignore[arg-type]
        return 0
    if isinstance(item, Experience) and d is not None:
        # MEH-4467 (12): a place freed on a date is that date's only, and
        # only while the date is ahead (after its last date a workshop is one
        # pool again, which must not reach yesterday's waiting list).
        return _date_places(db, item, d, t)
    if item.max_participants is None:
        return None
    if isinstance(item, Event):
        taken = registered_counts(db, event_ids=[item.id]).get(item.id, 0)  # type: ignore[call-overload,list-item]
    else:
        taken = registered_counts(db, experience_ids=[item.id]).get(item.id, 0)  # type: ignore[call-overload,list-item]
    taken += item.participants_count or 0  # MEH-4800: on events too
    return max(int(item.max_participants) - int(taken), 0)


def _page_up(db: Session, item: Event | Experience) -> bool:
    """The page the offer links to opens for a stranger, as the sign-up's
    own lookup demands (routers/registrations.py::_event_for_signup,
    ::_experience_for_signup)."""
    if isinstance(item, Experience):
        return page_is_up(db, item)
    return is_live_owner_row(db.get(Producer, item.producer_id))


def _date_places(
    db: Session, ex: Experience, d: date | None, t: time | None
) -> int | None:
    """MEH-3441: on a workshop with dates, a freed place belongs to its date,
    and only while that date is open (None = no cap). An undated sign-up
    from before the dates existed frees nothing: the form now takes only a
    date."""
    found = sessions_svc.find(ex, d, t)
    if found is None or t is None:
        return 0
    if ex.max_participants is None:
        return None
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
    `places` None = no cap: one offer. A row is offered again only a day
    after its last offer (offer_next)."""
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
    """Stamp the first waitlisted visitor not offered in the last day (whose party fits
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
            # MEH-4467 (23): never offered first, then whoever was offered
            # over a day ago, as group buys do (group_buy_capacity
            # ._next_in_line). An offer the day's email quota swallowed, or
            # one she missed, does not spend her turn for good.
            or_(
                Registration.waitlist_offered_at.is_(None),
                Registration.waitlist_offered_at < utc_now() - OFFER_STANDS,
            ),
            *([Registration.party_size <= max_party] if max_party is not None else []),
            *scope,  # MEH-3441: a freed place goes to the same date's list
        )
        .order_by(
            Registration.waitlist_offered_at.asc().nullsfirst(),
            Registration.created_at.asc(),
        )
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


def offer_open_places(db: Session, ex: Experience) -> list[Offer]:
    """MEH-4801: offer the places a workshop has open now to whoever is still
    waiting for them. A waitlist exists only because a date was full, so an
    open place with somebody waiting means an edit opened it, and no cancel
    will ever offer it. A place offered in the last day (OFFER_STANDS) is not
    offered again, so any edit may call this. Only while the page is
    up and takes sign-ups. The caller commits, then `queue_offers`."""
    if ex.registration_method != "site_form" or not page_is_up(db, ex):
        return []
    if paid_stopped(db, ex):  # MEH-3180: the form would refuse her
        return []
    db.flush()  # the session does not autoflush; the counts below read rows
    offers: list[Offer] = []
    for scope, left in _open_places(db, ex):
        # No cap any more: there is a place for the whole list.
        places = sys.maxsize if left is None else left
        offers += offer_places(db, ex, places - _on_offer(db, ex, scope), *scope)
    return offers


def queue_offers(background_tasks: BackgroundTasks, offers: list[Offer]) -> None:
    """The offer emails. After the commit: the row is stamped by then."""
    for to, message, url, test_cause in offers:
        background_tasks.add_task(
            send_waitlist_offer, to, message, url, test_cause=test_cause
        )


def _open_places(
    db: Session, ex: Experience
) -> list[tuple[tuple[Any, ...], int | None]]:
    """[(scope, places left)]: one per upcoming date, or the one pool of a
    workshop without dates that is still ahead."""
    if sessions_svc.has_sessions(ex):
        return [
            (
                sessions_svc.scope(
                    date.fromisoformat(s["date"]), time.fromisoformat(s["time"])
                ),
                s["spots_left"],
            )
            for s in sessions_svc.public_list(db, ex)
        ]
    if not ex.is_recurring and (
        ex.event_date is None
        or sessions_svc._started((ex.event_date, ex.event_time or time.max))  # type: ignore[arg-type]
    ):
        return []
    left = None
    if ex.max_participants is not None:
        signed = registered_counts(db, experience_ids=[ex.id]).get(ex.id, 0)  # type: ignore[call-overload,list-item]
        left = int(ex.max_participants) - int(ex.participants_count or 0) - signed
    return [(sessions_svc.scope(None, None), left)]


def _on_offer(db: Session, ex: Experience, scope: tuple[Any, ...]) -> int:
    """Places offered lately to people who have not signed up yet."""
    held = (
        db.query(func.sum(Registration.party_size))
        .filter(
            Registration.experience_id == ex.id,
            Registration.status == "waitlisted",
            Registration.waitlist_offered_at > utc_now() - OFFER_STANDS,
            *scope,
        )
        .scalar()
    )
    return int(held or 0)
