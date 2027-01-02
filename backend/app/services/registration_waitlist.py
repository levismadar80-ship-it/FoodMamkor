"""
Module:   registration_waitlist
Purpose:  A full event or one-off workshop takes a waitlist through the same
          on-site form (MEH-3314). When a sign-up is cancelled, the first
          waitlisted visitor not yet offered gets one email with the link to
          sign up — the spot is not held; whoever submits the form first gets
          it, and a waitlisted visitor who signs up keeps her row (promoted).
Touches:  registrations (status 'waitlisted', waitlist_offered_at), Resend via
          registration_emails (queued by the caller after the commit).
          An event or a workshop also offers what an edit opened (MEH-4801,
          MEH-4467): a lower off-site number, a higher cap, a page back.
Does NOT: decide visibility (routers/registrations.py does).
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
from typing import Any, TypeGuard
from uuid import UUID

from fastapi import BackgroundTasks, HTTPException
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.models.models import Event, Experience, Producer, Registration
from app.schemas.schemas import RegistrationCreate, RegistrationCreatedOut
from app.sentry import one_row
from app.services import capabilities  # MEH-3180
from app.services.booking_cancellations import _host_name_for, _message, is_test_item
from app.services import experience_sessions as sessions_svc  # MEH-3441
from app.services.date_rules import has_started
from app.services.email import emails_owed_in
from app.services.experience_interest import page_is_up
from app.services.producer_listing import is_live_owner_row
from app.services.registration_emails import RegistrantEmail, send_waitlist_offer
from app.services.registrations import is_hers, registered_counts
from app.utils.clock import utc_now
from app.constants import SIGNUP_ACTIVE_STATUSES

# MEH-3022: nothing grows without bound — a waitlist longer than this would
# never be reached, and every row is a stranger's contact details.
WAITLIST_MAX = 50

# How long an edit counts a place as offered to somebody. After it, or when a
# stranger took the place meanwhile, the next in line is asked.
# MEH-4467: an hour under a day, so that the evening job finds the offer it made
# yesterday at the same hour already over.
OFFER_STANDS = timedelta(hours=23)

_WAITLIST_FULL = {"code": "waitlist_full", "message": "רשימת ההמתנה מלאה"}

WAITLISTED = RegistrationCreatedOut(status="waitlisted")


def paid_stopped(db: Session, item: Event | Experience) -> bool:
    """MEH-3180: a paid sign-up with a business that did not approve the
    payment terms. A free one goes on, and so does a host with no business."""
    return item.id in paid_stopped_among(db, [item])


def paid_stopped_among(db: Session, items: list[Any]) -> set[Any]:
    """The ids paid_stopped() answers yes for, in one query for a list."""
    business: dict[Any, Any] = {}
    for item in items:
        is_event = isinstance(item, Event)
        price = item.price if is_event else item.price_per_person
        owner = item if is_event else item.host
        if owner is not None and capabilities.is_paid_site_signup(
            price, item.registration_method, on_request=item.price_on_request
        ):
            business[item.id] = owner.producer_id
    stopped = capabilities.stopped_among(db, list(business.values()))
    return {item_id for item_id, who in business.items() if who in stopped}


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
    if isinstance(item, Experience) and (
        d is not None or sessions_svc.has_sessions(item)
    ):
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
    if found is None or d is None or t is None:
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
            Registration.status.in_(SIGNUP_ACTIVE_STATUSES),
            *scope,
        )
        .first()
    )


def own_row(
    db: Session,
    column: Any,
    item_id: Any,
    data: RegistrationCreate,
    *scope: Any,
    public_form: bool,
) -> Registration | None:
    """MEH-4821: the active row this sign-up may change. On the public form the
    email alone proves nothing (is_hers); the assistant signs up the account it
    is connected to, whose email is verified (mcp_customer_signups.py)."""
    row = active_row(db, column, item_id, data.email, *scope)
    return row if row is not None and (not public_form or is_hers(row, data)) else None


def missed_offer(row: Registration | None) -> TypeGuard[Registration]:
    """She waits, was offered a place and did not take it. Asking for the
    list again puts her back in line (services/signup_writes.py::_signup_row);
    the site's form and the assistant both ask this."""
    return bool(
        row is not None
        and row.status == "waitlisted"
        and row.waitlist_offered_at is not None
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


Offer = tuple[str, RegistrantEmail, str, bool]


def personal_link(reg: Registration, message: RegistrantEmail) -> str:
    """MEH-4821: the item's page, and the proof that this sign-up is hers. After
    the «#», as the order link is, so it reaches no server log."""
    return f"{message.item_url}#t={reg.cancel_token}"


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
    offer: Offer = (
        str(reg.email),
        message,
        personal_link(reg, message),
        is_test_item(item),
    )
    return offer, int(reg.party_size or 1)


def takes_signups(db: Session, item: Event | Experience) -> bool:
    """The page is up and its form signs people up."""
    return bool(item.registration_method == "site_form" and _page_up(db, item))


def offer_open_places(db: Session, item: Event | Experience, *only: Any) -> list[Offer]:
    """MEH-4801: offer the places an event or a workshop has open now to
    whoever is still waiting for them. A waitlist exists only because it was
    full, so an open place with somebody waiting means an edit opened it (a
    higher cap or none, a lower «נרשמו מחוץ לאתר», a page back from review),
    and no cancel will ever offer it. MEH-4467 (25): events too, through the
    same door. A place offered in the last day (OFFER_STANDS) is not offered
    again, so any edit may call this. Only while the page is up and takes
    sign-ups. The caller commits, then `queue_offers`. `only`: conditions on
    who may be offered."""
    if not takes_signups(db, item):
        return []
    if paid_stopped(db, item):  # MEH-3180: the form would refuse her
        return []
    db.flush()  # the session does not autoflush; the counts below read rows
    offers: list[Offer] = []
    for scope, left in _open_places(db, item):
        # No cap any more: there is a place for the whole list.
        places = sys.maxsize if left is None else left
        open_now = places - _on_offer(db, item, scope)
        offers += offer_places(db, item, open_now, *scope, *only)
    return offers


def pass_on_missed_offers(db: Session) -> int:
    """MEH-4467: a place offered over a day ago that nobody took goes to the
    next in line. Until now she heard only if something else happened to the
    item, and the place could stay empty. Only whoever was never offered one,
    so nobody is mailed every evening. Once a day, with the reminders
    (registration_reminders.py). Returns how many were offered a place."""
    never = Registration.waitlist_offered_at.is_(None)
    missed = Registration.waitlist_offered_at < utc_now() - OFFER_STANDS
    told = 0
    model: Any
    for model, column in (
        (Event, Registration.event_id),
        (Experience, Registration.experience_id),
    ):
        waiting = db.query(column).filter(Registration.status == "waitlisted")
        ids = waiting.filter(missed).intersect(waiting.filter(never)).all()
        for (item_id,) in ids:
            with one_row(db, "waitlist_next_in_line", str(item_id)):
                item = db.query(model).filter(model.id == item_id).with_for_update()
                # An offer made since, by a cancel or by this job in a second
                # process, is counted here, under the lock (_on_offer).
                found = offer_open_places(db, item.populate_existing().one(), never)
                _owe_offers(db, found)
                told += len(found)
    db.commit()
    return told


def _owe_offers(db: Session, offers: list[Offer]) -> None:
    """The offer emails, in the caller's own transaction."""
    with emails_owed_in(db):
        for to, message, url, test_cause in offers:
            send_waitlist_offer(to, message, url, test_cause=test_cause)
    db.flush()


def offer_freed(
    db: Session, item: Event | Experience, d: date | None, t: time | None
) -> list[Offer]:
    """What a cancel opened on its own date. MEH-4821: less the places already
    on offer, as in offer_open_places; two changes in a row offered one place
    twice. The caller commits, then `queue_offers`."""
    scope = sessions_svc.scope(d, t)
    places = places_to_offer(db, item, d, t)
    if places is not None:
        places -= _on_offer(db, item, scope)
    return offer_places(db, item, places, *scope)


def pass_on_freed_places(db: Session, item: Event | Experience) -> None:
    """MEH-4821: a sign-up changed to fewer people. Offer what it freed, as a
    cancel does; the caller commits."""
    _owe_offers(db, offer_open_places(db, item))


def queue_offers(background_tasks: BackgroundTasks, offers: list[Offer]) -> None:
    """The offer emails. After the commit: the row is stamped by then."""
    for to, message, url, test_cause in offers:
        background_tasks.add_task(
            send_waitlist_offer, to, message, url, test_cause=test_cause
        )


def _open_places(
    db: Session, ex: Event | Experience
) -> list[tuple[tuple[Any, ...], int | None]]:
    """[(scope, places left)]: one per upcoming date, or the one pool of a
    workshop without dates, or of an event, that is still ahead."""
    if isinstance(ex, Event):
        if has_started(ex.event_date, ex.event_time):  # type: ignore[arg-type]
            return []
        return [(sessions_svc.scope(None, None), places_to_offer(db, ex))]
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


def _on_offer(db: Session, ex: Event | Experience, scope: tuple[Any, ...]) -> int:
    """Places offered lately to people who have not signed up yet."""
    column = (
        Registration.event_id if isinstance(ex, Event) else Registration.experience_id
    )
    held = (
        db.query(func.sum(Registration.party_size))
        .filter(
            column == ex.id,
            Registration.status == "waitlisted",
            Registration.waitlist_offered_at > utc_now() - OFFER_STANDS,
            *scope,
        )
        .scalar()
    )
    return int(held or 0)
