"""MEH-2763 — on-site sign-ups for events and experiences («איך נרשמים?» =
טופס הרשמה באתר).

POST /events/{id}/registrations            visitor signs up (no account)
POST /experiences/{id}/registrations       visitor signs up (no account)
GET  /events/{id}/registrations            the owner's list (owner / admin)
GET  /experiences/{id}/registrations       the host's list (host / admin)
GET  /registrations/{token}                what the cancel page shows
POST /registrations/{token}/cancel         visitor cancels from her email

Rules:
  - Sign-up is open only while the item is public, upcoming, active, and its
    owner picked registration_method = "site_form".
  - Capacity is checked under a row lock on the item, so two last-seat
    sign-ups can't both land (the group_buys MEH-773 pattern).
  - The same email signing up twice to the same item is answered with the
    same 201 and creates / sends nothing — no new copy, and nothing to learn
    about who else signed up.
  - Registrant PII is returned only to the owner or an admin (IDOR rule);
    the visitor's only credential is the cancel token in her email.
  - Emails are queued after the commit, as plain values (rescue.py MEH-2715).
  - MEH-3314: a full item takes a waitlist through the same form
    (services/registration_waitlist.py); a cancel offers the freed spot to
    the first one waiting.
"""

from __future__ import annotations

import logging
from datetime import date, time
from collections.abc import Callable
from typing import Any
import secrets
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from sqlalchemy.orm import Session, joinedload

from app.auth import get_current_user
from app.config import settings
from app.database import get_db
from app.models import Event, Experience, Producer, Registration, User
from app.rate_limit import email_from_body, limiter
from app.services import billing_ledger  # MEH-3179
from app.services import capabilities  # MEH-3180
from app.services.producer_listing import is_live_owner_row  # MEH-2952
from app.routers.experiences import _publicly_visible_query
from app.schemas.schemas import (
    RegistrationCancelInfoOut,
    RegistrationCreate,
    RegistrationCreatedOut,
    RegistrationAttendanceIn,
    RegistrationOwnerOut,
)
from app.services.experience_notifications import host_test_cause  # MEH-2952
from app.services.registration_emails import (
    OwnerCancelEmail,
    OwnerNewEmail,
    VisitorEmail,
    send_owner_cancellation,
    compose_owner_new_registration,
    compose_visitor_confirmation,
    compose_waitlist_confirmation,
    Mail,
    send_waitlist_offer,
)
from app.services.email_outbox import enqueue_email  # MEH-3535
from app.sentry import capture_background_exception  # MEH-3535
from app.services import registration_waitlist as waitlist  # MEH-3314
from app.services.human_check import require_human  # MEH-4467
from app.services.registrations import registered_counts
from app.services import experience_sessions as sessions_svc  # MEH-3441
from app.services import experience_interest as interest  # MEH-4019
from app.utils.clock import israel_now, israel_today, utc_now
from app.services.address_line import address_line  # MEH-3959
from app.services.booking_cancellations import experience_place  # MEH-4361

_log = logging.getLogger(__name__)
router = APIRouter(tags=["registrations"])

_CLOSED = {"code": "registration_closed", "message": "ההרשמה סגורה"}
_FULL = {"code": "registration_full", "message": "אין יותר מקומות"}


# ---------- item lookups ----------


def _has_started(day: date, at: time | None) -> bool:
    """MEH-3288: past day, or today at/after its start time (Israel clock).

    No start time = the whole day stays open, as before."""
    today = israel_today()
    if day != today:
        return day < today
    return at is not None and israel_now().time() >= at


def _paid_stopped(db: Session, item: Event | Experience) -> bool:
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


def _places_to_offer(
    db: Session, item: Event | Experience, reg: Registration | None = None
) -> int | None:
    """MEH-3314: a freed place is offered only where the form would take it —
    active, on-site form, not started (a recurring workshop never closes by
    its first date), and below the cap after this cancel (a workshop's own
    tally of off-site sign-ups shares it). Mirrors the sign-up gates above.
    MEH-3315: how many places are free (0 = offer nothing, None = no cap)."""
    if not item.is_active or item.registration_method != "site_form":
        return 0
    if _paid_stopped(db, item):
        return 0
    recurring = bool(getattr(item, "is_recurring", False))
    if _has_started(item.event_date, item.event_time) and not recurring:  # type: ignore[arg-type]
        return 0
    if item.max_participants is None:
        return None
    if isinstance(item, Experience) and sessions_svc.has_sessions(item):
        return _date_places(db, item, reg)
    if isinstance(item, Event):
        taken = registered_counts(db, event_ids=[item.id]).get(item.id, 0)  # type: ignore[call-overload,list-item]
    else:
        taken = registered_counts(db, experience_ids=[item.id]).get(item.id, 0)  # type: ignore[call-overload,list-item]
        taken += item.participants_count or 0
    return max(int(item.max_participants) - int(taken), 0)


def _date_places(db: Session, ex: Experience, reg: Registration | None) -> int:
    """MEH-3441: on a workshop with dates, a freed place belongs to its date,
    and only while that date is open. An undated sign-up from before the
    dates existed frees nothing: the form now takes only a date."""
    if reg is None or reg.session_date is None or ex.max_participants is None:
        return 0
    d: date = reg.session_date  # type: ignore[assignment]
    t: time | None = reg.session_time  # type: ignore[assignment]
    found = sessions_svc.find(ex, d, t)
    if found is None or t is None:
        return 0
    used = int(found["participants_count"]) + sessions_svc.taken(db, ex).get((d, t), 0)
    return max(int(ex.max_participants) - used, 0)


def _event_for_signup(db: Session, event_id: UUID) -> Event:
    """The event, row-locked, or 404 if a stranger could not see it."""
    event = db.query(Event).filter(Event.id == event_id).with_for_update().first()
    if event is None:
        raise HTTPException(status_code=404, detail="האירוע לא נמצא")
    producer = db.get(Producer, event.producer_id)
    # MEH-2952: a seeded test row's event takes no real sign-ups either.
    if not is_live_owner_row(producer):
        raise HTTPException(status_code=404, detail="האירוע לא נמצא")
    if not event.is_active or _has_started(event.event_date, event.event_time):  # type: ignore[arg-type]
        raise HTTPException(status_code=409, detail=_CLOSED)
    if event.registration_method != "site_form" or _paid_stopped(db, event):
        raise HTTPException(status_code=409, detail=_CLOSED)
    return event


def _experience_for_signup(db: Session, experience_id: UUID) -> Experience:
    # Visible (approved host + business) — past / cancelled are 409 below,
    # like events, not 404: the detail page still shows them by link.
    visible = _publicly_visible_query(db).filter(Experience.id == experience_id).first()
    if visible is None:
        raise HTTPException(status_code=404, detail="החוויה לא נמצאה")
    ex = (
        db.query(Experience)
        .filter(Experience.id == experience_id)
        .with_for_update()
        .first()
    )
    # Re-check on the locked row: it can be deleted, cancelled or moved into
    # the past between the visibility query and the lock.
    if ex is None:
        raise HTTPException(status_code=404, detail="החוויה לא נמצאה")
    # MEH-3219 B12: a recurring experience's event_date is its first
    # occasion, not its last — it stays open after it (experiences.py feed).
    # MEH-3288: a dated one also closes once it has started today.
    started = _has_started(ex.event_date, ex.event_time)  # type: ignore[arg-type]
    if not ex.is_active or (started and not ex.is_recurring):
        raise HTTPException(status_code=409, detail=_CLOSED)
    if ex.registration_method != "site_form" or _paid_stopped(db, ex):
        raise HTTPException(status_code=409, detail=_CLOSED)
    return ex


def _owner_email_for_event(db: Session, event: Event) -> str | None:
    # .first(): no DB constraint stops two users sharing a producer_id
    # (group_buys.py:208 convention).
    row = db.query(User.email).filter(User.producer_id == event.producer_id).first()
    return row[0] if row else None


def _date_text(d: date) -> str:
    return d.strftime("%d.%m.%Y")


def _time_text(t: time | None) -> str:
    return t.strftime("%H:%M") if t else ""


def _experience_when(ex: Experience) -> str:
    if ex.is_recurring:
        schedule = (ex.recurring_schedule or "").strip()
        return f"מתקיימת באופן קבוע: {schedule}" if schedule else "מתקיימת באופן קבוע"
    return _date_text(ex.event_date)  # type: ignore[arg-type]


# ---------- sign-up ----------


# MEH-3373: a sign-up needs no account and mails the address that was typed,
# so the RECIPIENT gets a ceiling too — the per-IP limit does not stop one
# address being mailed from many IPs. One bucket for both routes: three
# confirmations an hour and ten a day reach an address, whatever is signed up
# for. A 429 that clears by itself; nothing is stored on the address.
# DO NOT add sender-typed text (name, phone, a note) to VisitorEmail — that
# mail goes to an address nobody verified
# (tests/test_meh3373_registration_recipient_limit.py).
# REUSES: backend/app/routers/auth.py — per-email key next to the per-IP limit.
_recipient_limit = limiter.shared_limit(
    "3/hour;10/day", scope="registration-recipient", key_func=email_from_body
)


def _new_registration(
    data: RegistrationCreate, status: str = "registered", **item: Any
) -> Registration:
    return Registration(
        name=data.name,
        phone=data.phone,
        email=data.email,
        cancel_token=secrets.token_urlsafe(32),
        status=status,
        party_size=data.party_size,  # MEH-3315
        **item,
    )


def _signup_row(  # noqa: PLR0913 — MEH-3441 added the date
    db: Session,
    data: RegistrationCreate,
    column: Any,
    item_id: UUID,
    *,
    full: bool,
    on: dict[str, Any] | None = None,
) -> Registration | None:
    """MEH-3314: the row this submit writes, or None when it writes nothing.

    Full → a new waitlisted row (None if she is already on either list).
    Free → her waitlisted row promoted, else a new registered row (None if
    she is already registered). Capacity is decided before this, so the
    answer never depends on who else is on the list."""
    # The cap before the duplicate check, as capacity is: the other order
    # answers 201 for an address already listed and 409 for a new one.
    # MEH-3441: `on` = {session_date, session_time} keeps the waitlist and
    # the duplicate check to that date.
    on = on or {}
    scope = sessions_svc.scope(on.get("session_date"), on.get("session_time"))
    if full:
        waitlist.refuse_if_waitlist_full(db, column, item_id, *scope)
    existing = waitlist.active_row(db, column, item_id, data.email, *scope)
    item: dict[str, Any] = {column.key: item_id, **on}
    if existing is not None and (full or existing.status == "registered"):
        db.rollback()  # releases the FOR UPDATE lock on the item row
        return None
    if full:
        reg = _new_registration(data, status="waitlisted", **item)
        db.add(reg)
        return reg
    if existing is not None:
        existing.status = "registered"  # type: ignore[assignment]
        existing.party_size = data.party_size  # type: ignore[assignment]
        return existing
    reg = _new_registration(data, **item)
    db.add(reg)
    return reg


def _gate(data: RegistrationCreate, *, full: bool, left: int | None) -> None:
    """A full item refuses a plain sign-up; the waitlist is opt-in.

    MEH-3315: "full" is for THIS party — places left, but fewer than she asked
    for, says how many are left instead of «אין יותר מקומות»."""
    if full and not data.waitlist:
        if left:
            message = "נשאר רק מקום אחד" if left == 1 else f"נשארו רק {left} מקומות"
            raise HTTPException(
                status_code=409,
                detail={"code": "registration_not_enough", "message": message},
            )
        raise HTTPException(status_code=409, detail=_FULL)


# MEH-3535: kind → composer. The kind is what an email_outbox row says it is.
_COMPOSERS: dict[str, Callable[[Any], Mail]] = {
    "visitor_confirmation": compose_visitor_confirmation,
    "waitlist_confirmation": compose_waitlist_confirmation,
    "owner_new_registration": compose_owner_new_registration,
}


def _queue_mail(
    db: Session, kind: str, to: str, m: Any, test_cause: bool = False
) -> None:
    """Queue one sign-up email in the caller's transaction (no commit).

    MEH-3535 review: a sign-up never fails because of its email. A composer
    or queue error is reported and the sign-up is kept, as before the queue
    (a BackgroundTask that failed after the 201). The row is added last, so
    an error leaves nothing half-added in the session."""
    try:
        mail = _COMPOSERS[kind](m)
        enqueue_email(
            db, kind, to, mail.subject, mail.body, html=mail.html, test_cause=test_cause
        )
    except Exception as exc:  # noqa: BLE001 — reported, never raised
        capture_background_exception(exc, task="email_outbox_enqueue")
        _log.error("[EMAIL-OUTBOX] could not queue %s", kind, exc_info=True)


def _left(cap: int | None, occupied: int) -> int | None:
    return None if cap is None else max(cap - occupied, 0)


@router.post(
    "/events/{event_id}/registrations",
    response_model=RegistrationCreatedOut,
    status_code=201,
)
@limiter.limit("10/hour")
@_recipient_limit
def register_for_event(
    request: Request,
    event_id: UUID,
    data: RegistrationCreate,
    db: Session = Depends(get_db),
) -> RegistrationCreatedOut:
    require_human(request, "registration")
    event = _event_for_signup(db, event_id)
    # Capacity before the duplicate check: the other order answers 201 for an
    # email already signed up and 409 for a new one on a full item, which
    # tells a stranger whether that address is on the list.
    taken = registered_counts(db, event_ids=[event.id]).get(event.id, 0)  # type: ignore[call-overload,list-item]
    # MEH-3315: places are people — the party must fit, not just one more row.
    left = _left(event.max_participants, taken)  # type: ignore[arg-type]
    full = left is not None and data.party_size > left
    _gate(data, full=full, left=left)
    reg = _signup_row(db, data, Registration.event_id, event.id, full=full)  # type: ignore[arg-type]
    if reg is None:
        return waitlist.WAITLISTED if full else RegistrationCreatedOut()
    db.flush()
    if not full:
        # MEH-3179: counted in the same transaction; never fails the sign-up.
        billing_ledger.record_event_registration(db, reg, event)

    producer = db.get(Producer, event.producer_id)
    place = address_line(event.location, event.city)  # type: ignore[arg-type]
    item_url = f"{settings.frontend_url}/events/{event.id}"
    # MEH-3535: the emails are queued in the sign-up's own transaction and
    # sent by the outbox dispatcher — committed together or not at all.
    _queue_mail(
        db,
        "waitlist_confirmation" if full else "visitor_confirmation",
        reg.email,  # type: ignore[arg-type]
        VisitorEmail(
            title=event.title,  # type: ignore[arg-type]
            date_text=_date_text(event.event_date),  # type: ignore[arg-type]
            time_text=_time_text(event.event_time),  # type: ignore[arg-type]
            place=place,
            host_name=producer.name if producer else "",  # type: ignore[arg-type]
            item_url=item_url,
            cancel_url=f"{settings.frontend_url}/registration/{reg.cancel_token}",
        ),
        # MEH-2952: caused by the business that runs the event.
        test_cause=bool(producer and producer.is_test),
    )
    if full:
        db.commit()
        return waitlist.WAITLISTED  # the owner reads the waitlist in her list
    owner_email = _owner_email_for_event(db, event)
    if owner_email:
        spots = (
            event.max_participants - (taken + reg.party_size)
            if event.max_participants is not None
            else None
        )
        _queue_mail(
            db,
            "owner_new_registration",
            owner_email,
            OwnerNewEmail(
                title=event.title,  # type: ignore[arg-type]
                name=reg.name,  # type: ignore[arg-type]
                phone=reg.phone,  # type: ignore[arg-type]
                email=reg.email,  # type: ignore[arg-type]
                spots_left=spots,
                party_size=int(reg.party_size or 1),  # MEH-3315
                # MEH-2884 (placement audit item 10): straight to the tool that lists
                # the registrations, not the dashboard home (one tap saved).
                manage_url=f"{settings.frontend_url}/producer/dashboard/events",
            ),
            test_cause=bool(producer and producer.is_test),  # MEH-2952
        )
    db.commit()
    return RegistrationCreatedOut()


def _experience_places(
    db: Session, ex: Experience, data: RegistrationCreate
) -> tuple[dict[str, Any], int]:
    """(the date booked, for a workshop with dates; the places already taken)."""
    # MEH-3441: a workshop with dates books one date; its places are its own.
    chosen = sessions_svc.require_choice(ex, data.session_date, data.session_time)
    if chosen is not None:
        key = (data.session_date, data.session_time.replace(second=0, microsecond=0))  # type: ignore[union-attr]
        taken = sessions_svc.taken(db, ex).get(key, 0)  # type: ignore[arg-type]
        on = {"session_date": key[0], "session_time": key[1]}
        return on, chosen["participants_count"] + taken
    # Capacity first, for the same reason as register_for_event.
    taken = registered_counts(db, experience_ids=[ex.id]).get(ex.id, 0)  # type: ignore[call-overload,list-item]
    # The host's own tally (WhatsApp / phone sign-ups) shares the cap.
    return {}, (ex.participants_count or 0) + taken


def _session_when(ex: Experience, on: dict[str, Any]) -> tuple[str, str]:
    """The date and the time the visitor's email names."""
    if on:
        return _date_text(on["session_date"]), _time_text(on["session_time"])
    # MEH-3250: a recurring experience's event_date is its FIRST
    # occasion, often long past — the email gives the host's schedule
    # (approved page copy «מתקיימת באופן קבוע» when she left none).
    time_text = "" if ex.is_recurring else _time_text(ex.event_time)  # type: ignore[arg-type]
    return _experience_when(ex), time_text


def _queue_experience_visitor_mail(  # noqa: PLR0913 — the sign-up and who it is with
    db: Session,
    ex: Experience,
    reg: Registration,
    host: User | None,
    *,
    on: dict[str, Any],
    full: bool,
) -> None:
    business = host.producer if host else None
    host_name = (business.name if business else None) or (host.name if host else "")
    # A home address is private (MEH-1417): the waitlist email names the city
    # only. A registered visitor gets the full address (MEH-4361).
    place = experience_place(ex, registered=not full)
    date_text, time_text = _session_when(ex, on)
    # MEH-3535: queued in the sign-up's transaction, as in register_for_event.
    _queue_mail(
        db,
        "waitlist_confirmation" if full else "visitor_confirmation",
        reg.email,  # type: ignore[arg-type]
        VisitorEmail(
            title=ex.title,  # type: ignore[arg-type]
            date_text=date_text,
            time_text=time_text,
            place=place,
            host_name=host_name,  # type: ignore[arg-type]
            item_url=f"{settings.frontend_url}/experiences/{ex.id}",
            cancel_url=f"{settings.frontend_url}/registration/{reg.cancel_token}",
        ),
        # MEH-2952: caused by the host (or her business).
        test_cause=host_test_cause(host),
    )


def _queue_host_mail(  # noqa: PLR0913 — the sign-up and who it is with
    db: Session,
    ex: Experience,
    reg: Registration,
    host: User,
    *,
    on: dict[str, Any],
    occupied: int,
) -> None:
    spots = (
        ex.max_participants - (occupied + reg.party_size)
        if ex.max_participants is not None
        else None
    )
    _queue_mail(
        db,
        "owner_new_registration",
        host.email,  # type: ignore[arg-type]
        OwnerNewEmail(
            title=ex.title,  # type: ignore[arg-type]
            name=reg.name,  # type: ignore[arg-type]
            phone=reg.phone,  # type: ignore[arg-type]
            email=reg.email,  # type: ignore[arg-type]
            spots_left=spots,  # type: ignore[arg-type]
            party_size=int(reg.party_size or 1),  # MEH-3315
            session_text=(  # MEH-3441
                sessions_svc.text(on["session_date"], on["session_time"]) if on else ""
            ),
            # MEH-2884: experiences tab, where the host sees this registration.
            manage_url=f"{settings.frontend_url}/producer/dashboard/experiences",
        ),
        test_cause=host_test_cause(host),  # MEH-2952
    )


@router.post(
    "/experiences/{experience_id}/registrations",
    response_model=RegistrationCreatedOut,
    status_code=201,
)
@limiter.limit("10/hour")
@_recipient_limit
def register_for_experience(
    request: Request,
    experience_id: UUID,
    data: RegistrationCreate,
    db: Session = Depends(get_db),
) -> RegistrationCreatedOut:
    require_human(request, "registration")
    ex = _experience_for_signup(db, experience_id)
    # MEH-4019: «בתיאום מראש» with no date yet — an interest, not a place.
    if interest.takes_interest(ex):
        return interest.sign_up(db, ex, data)
    on, occupied = _experience_places(db, ex, data)
    left = _left(ex.max_participants, occupied)  # type: ignore[arg-type]
    full = left is not None and data.party_size > left
    _gate(data, full=full, left=left)
    reg = _signup_row(db, data, Registration.experience_id, ex.id, full=full, on=on)  # type: ignore[arg-type]
    if reg is None:
        return waitlist.WAITLISTED if full else RegistrationCreatedOut()
    db.flush()
    if not full:
        # MEH-3179: counted for the host's business, if the host has one.
        ledger_host = db.get(User, ex.host_user_id)
        billing_ledger.record_experience_registration(
            db, reg, ex, ledger_host.producer_id if ledger_host else None
        )

    host = db.get(User, ex.host_user_id)
    _queue_experience_visitor_mail(db, ex, reg, host, on=on, full=full)
    if full:
        db.commit()
        return waitlist.WAITLISTED
    if host and host.email:
        _queue_host_mail(db, ex, reg, host, on=on, occupied=occupied)
    db.commit()
    return RegistrationCreatedOut()


# ---------- owner list ----------


def _is_admin(user: User) -> bool:
    return getattr(user, "role", None) == "admin"


@router.get(
    "/events/{event_id}/registrations", response_model=list[RegistrationOwnerOut]
)
@limiter.limit("30/minute")
def list_event_registrations(
    request: Request,
    event_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[RegistrationOwnerOut] | list[Registration]:
    event = db.get(Event, event_id)
    # MEH-1001: 404, not 403, so a stranger can't confirm the event exists.
    if event is None or not (
        _is_admin(user)
        or (user.producer_id is not None and user.producer_id == event.producer_id)
    ):
        raise HTTPException(status_code=404, detail="האירוע לא נמצא")
    return (
        db.query(Registration)
        .filter(Registration.event_id == event.id)
        .order_by(Registration.created_at.asc())
        .all()
    )


@router.get(
    "/experiences/{experience_id}/registrations",
    response_model=list[RegistrationOwnerOut],
)
@limiter.limit("30/minute")
def list_experience_registrations(
    request: Request,
    experience_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[RegistrationOwnerOut] | list[Registration]:
    ex = db.get(Experience, experience_id)
    if ex is None or not (_is_admin(user) or ex.host_user_id == user.id):
        raise HTTPException(status_code=404, detail="החוויה לא נמצאה")
    return (
        db.query(Registration)
        .filter(Registration.experience_id == ex.id)
        .order_by(Registration.created_at.asc())
        .all()
    )


# ---------- attendance (MEH-3315) ----------


@router.patch(
    "/registrations/{registration_id}/attendance",
    response_model=RegistrationOwnerOut,
)
@limiter.limit("60/minute")
def set_registration_attendance(
    request: Request,
    registration_id: UUID,
    body: RegistrationAttendanceIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RegistrationOwnerOut | Registration:
    """«הגיעו» / «לא הגיעו» on one sign-up — the item's owner or an admin.

    A note for the business only: nothing reads it to block a visitor
    (card MEH-3315). 403 for anyone else, as the card asks; 404 for an id
    that does not exist. Only an active sign-up is marked (409 otherwise)."""
    reg = (
        db.query(Registration)
        .filter(Registration.id == registration_id)
        .with_for_update()
        .first()
    )
    if reg is None:
        raise HTTPException(status_code=404, detail="ההרשמה לא נמצאה")
    if reg.event_id is not None:
        event = db.get(Event, reg.event_id)
        owns = (
            event is not None
            and user.producer_id is not None
            and user.producer_id == event.producer_id
        )
    else:
        ex = db.get(Experience, reg.experience_id)
        owns = ex is not None and ex.host_user_id == user.id
    if not (owns or _is_admin(user)):
        raise HTTPException(status_code=403, detail="רק בית העסק יכול לסמן הגעה")
    if reg.status != "registered":
        raise HTTPException(status_code=409, detail="אפשר לסמן הגעה רק להרשמה פעילה")
    reg.attendance = body.attendance  # type: ignore[assignment]
    db.commit()
    db.refresh(reg)
    return reg


# ---------- cancel by token ----------


def _by_token(db: Session, token: str, *, lock: bool = False) -> Registration:
    q = db.query(Registration).options(
        joinedload(Registration.event), joinedload(Registration.experience)
    )
    if lock:
        q = q.with_for_update(of=Registration)
    reg = q.filter(Registration.cancel_token == token).first()
    if reg is None:
        raise HTTPException(status_code=404, detail="ההרשמה לא נמצאה")
    return reg


def _item(reg: Registration) -> Any:
    return reg.event if reg.event_id else reg.experience


def _day(reg: Registration, item: Any) -> date:
    """MEH-3441: the date she booked, else the item's own."""
    return reg.session_date or item.event_date  # type: ignore[return-value]


@router.get("/registrations/{token}", response_model=RegistrationCancelInfoOut)
@limiter.limit("30/minute")
def get_registration(
    request: Request, token: str, db: Session = Depends(get_db)
) -> RegistrationCancelInfoOut:
    reg = _by_token(db, token)
    item = _item(reg)
    return RegistrationCancelInfoOut(
        kind="event" if reg.event_id else "experience",
        item_id=item.id,
        title=item.title,
        event_date=_day(reg, item),
        status=reg.status,
    )


def _tell_owner_of_cancel(
    db: Session, background_tasks: BackgroundTasks, reg: Any, item: Any
) -> None:
    if reg.event_id:
        owner_email = _owner_email_for_event(db, item)
        owner = db.get(Producer, item.producer_id)
        test_cause = bool(owner and owner.is_test)  # MEH-2952
    else:
        host = db.get(User, item.host_user_id)
        owner_email = host.email if host else None  # type: ignore[assignment]
        test_cause = host_test_cause(host)  # MEH-2952
    if owner_email:
        background_tasks.add_task(
            send_owner_cancellation,
            owner_email,
            OwnerCancelEmail(
                title=item.title,
                name=reg.name,
                # MEH-2884: the tab that lists this item's registrations.
                manage_url=(
                    f"{settings.frontend_url}/producer/dashboard/"
                    + ("events" if reg.event_id else "experiences")
                ),
            ),
            test_cause=test_cause,
        )


@router.post("/registrations/{token}/cancel", response_model=RegistrationCancelInfoOut)
@limiter.limit("10/minute")
def cancel_registration(
    request: Request,
    token: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
) -> RegistrationCancelInfoOut:
    reg = _by_token(db, token, lock=True)
    item = _item(reg)
    was_active = reg.status == "registered"
    # MEH-3314: a waitlisted visitor leaves the list with the same link.
    # MEH-4019: an interested one too («הסרה» in the date-opened email).
    if was_active or reg.status in ("waitlisted", "interested"):
        reg.status = "cancelled"  # type: ignore[assignment]
        reg.cancelled_at = utc_now()  # type: ignore[assignment]
    if was_active:
        # MEH-3179: a cancel before the item took place is not a booking the
        # business got. A late cancel of a past item stays counted.
        if _day(reg, item) >= israel_today():
            billing_ledger.void(
                db,
                kind=(
                    "event_registration" if reg.event_id else "experience_registration"
                ),
                source_id=reg.id,
            )
    # A late cancel of a past item changes nothing for the owner — no email.
    # MEH-3250: a recurring experience is never past by its first date.
    is_upcoming = _day(reg, item) >= israel_today() or (
        reg.session_date is None and bool(getattr(item, "is_recurring", False))
    )
    # MEH-3314: the freed spot goes to the first one waiting (stamped here,
    # mailed after the commit). Flush first: the session does not autoflush,
    # so without it the count below still sees the cancelled party.
    db.flush()
    offers = (
        waitlist.offer_places(
            db,
            item,
            _places_to_offer(db, item, reg),
            *sessions_svc.scope(reg.session_date, reg.session_time),  # type: ignore[arg-type]
        )
        if was_active
        else []
    )
    db.commit()
    for to, message, url, test_offer in offers:
        background_tasks.add_task(
            send_waitlist_offer, to, message, url, test_cause=test_offer
        )

    if was_active and is_upcoming:
        _tell_owner_of_cancel(db, background_tasks, reg, item)
    return RegistrationCancelInfoOut(
        kind="event" if reg.event_id else "experience",
        item_id=item.id,
        title=item.title,
        event_date=_day(reg, item),
        status=reg.status,
    )
