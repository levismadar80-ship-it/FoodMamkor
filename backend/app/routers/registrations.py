"""MEH-2763 — on-site sign-ups for events and experiences («איך נרשמים?» =
טופס הרשמה באתר).

POST /events/{id}/registrations            visitor signs up (no account)
POST /experiences/{id}/registrations       visitor signs up (no account)
GET  /events/{id}/registrations            the owner's list (owner / admin)
GET  /experiences/{id}/registrations       the host's list (host / admin)
GET  /events/{id}/seller                   who sells a paid place (MEH-4467)
GET  /experiences/{id}/seller              the same, for a workshop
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
from datetime import time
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
from app.services.date_rules import has_started
from app.services.producer_listing import is_live_owner_row  # MEH-2952
from app.services.offer_supply import visible_experiences_query
from app.schemas.schemas import (
    RegistrationCancelInfoOut,
    RegistrationCreate,
    RegistrationCreatedOut,
    RegistrationAttendanceIn,
    RegistrationOwnerOut,
)
from app.services.experience_notifications import host_test_cause  # MEH-2952
from app.services.registration_emails import (
    OwnerNewEmail,
    VisitorEmail,
    send_owner_cancellation,
    send_own_cancel_confirmation,
    compose_owner_new_registration,
    compose_visitor_confirmation,
    compose_waitlist_confirmation,
    Mail,
    send_waitlist_offer,
)
from app.services.email_outbox import enqueue_email  # MEH-3535
from app.sentry import capture_background_exception  # MEH-3535
from app.services import registration_waitlist as waitlist  # MEH-3314
from app.services.registrations import add_missing_note
from app.services.human_check import require_human  # MEH-4467
from app.services.registration_cancel import (  # MEH-4467
    cancel_signup,
    signup_day,
    signup_item,
)
from app.services.registration_repeat import tell_already_signed_up
from app.services.registrations import lock_item, registered_counts
from app.schemas.seller_details import SellerDetailsOut  # MEH-4467
from app.services.seller_details import (  # MEH-4467
    SellerDetails,
    seller_details,
    seller_line,
    sells_a_place,
)
from app.services import experience_sessions as sessions_svc  # MEH-3441
from app.services import experience_interest as interest  # MEH-4019
from app.services.business_owner import owner_email as business_email
from app.services.address_line import address_line  # MEH-3959
from app.services.booking_still_true import cause_ref
from app.services.booking_cancellations import experience_place  # MEH-4361
from app.services.signup_price import price_each  # MEH-4467
from app.services.buyer_language import (  # MEH-4467
    SiteLocale,
    booking_words,
    buyer_locale,
    day_in,
    known_language,
    language_site_url,
    words_in,
)
from app.utils.clock import utc_now

_log = logging.getLogger(__name__)
router = APIRouter(tags=["registrations"])

_CLOSED = {"code": "registration_closed", "message": "ההרשמה סגורה"}
_FULL = {"code": "registration_full", "message": "אין יותר מקומות"}


# ---------- item lookups ----------


def _event_for_signup(db: Session, event_id: UUID) -> Event:
    """The event, row-locked, or 404 if a stranger could not see it."""
    event = db.query(Event).filter(Event.id == event_id).with_for_update().first()
    if event is None:
        raise HTTPException(status_code=404, detail="האירוע לא נמצא")
    producer = db.get(Producer, event.producer_id)
    # MEH-2952: a seeded test row's event takes no real sign-ups either.
    if not is_live_owner_row(producer):
        raise HTTPException(status_code=404, detail="האירוע לא נמצא")
    if not event.is_active or has_started(event.event_date, event.event_time):  # type: ignore[arg-type]
        raise HTTPException(status_code=409, detail=_CLOSED)
    if event.registration_method != "site_form" or waitlist.paid_stopped(db, event):
        raise HTTPException(status_code=409, detail=_CLOSED)
    return event


def _experience_for_signup(db: Session, experience_id: UUID) -> Experience:
    # The lock first: everything below is read after it, so an experience that
    # was cancelled, or a business that left the site, while this sign-up
    # waited is seen as it is now.
    ex = (
        db.query(Experience)
        .filter(Experience.id == experience_id)
        .with_for_update()
        .first()
    )
    # Visible (approved host + business) — past / cancelled are 409 below,
    # like events, not 404: the detail page still shows them by link.
    if (
        ex is None
        or visible_experiences_query(db).filter(Experience.id == experience_id).first()
        is None
    ):
        raise HTTPException(status_code=404, detail="החוויה לא נמצאה")
    # MEH-3219 B12: a recurring experience's event_date is its first
    # occasion, not its last — it stays open after it (experiences.py feed).
    # MEH-3288: a dated one also closes once it has started today.
    started = has_started(ex.event_date, ex.event_time)  # type: ignore[arg-type]
    if not ex.is_active or (started and not ex.is_recurring):
        raise HTTPException(status_code=409, detail=_CLOSED)
    if ex.registration_method != "site_form" or waitlist.paid_stopped(db, ex):
        raise HTTPException(status_code=409, detail=_CLOSED)
    return ex


def _place_seller_line(
    db: Session, item: Event | Experience, producer: Producer | None, locale: str
) -> str:
    """MEH-4467: who sells, for the email after a paid sign-up; "" for a free
    one, which is no sale."""
    if not producer or not sells_a_place(item):
        return ""
    return seller_line(db, producer, words_in(locale))


def _seller_or_404(
    db: Session, item: Event | Experience | None, producer: Producer | None, gone: str
) -> SellerDetails:
    if (
        item is None
        or producer is None
        or not sells_a_place(item)
        or waitlist.paid_stopped(db, item)
        or (
            has_started(item.event_date, item.event_time)  # type: ignore[arg-type]
            and not getattr(item, "is_recurring", False)
        )
    ):
        raise HTTPException(status_code=404, detail=gone)
    return seller_details(db, producer)


@router.get("/events/{event_id}/seller", response_model=SellerDetailsOut)
@limiter.limit("20/minute")
def event_seller(
    request: Request, event_id: UUID, db: Session = Depends(get_db)
) -> SellerDetails:
    """Who sells (MEH-4467): asked for when «פרטי המוכר» is opened, and only
    for a public event with a paid sign-up on the site. Never part of the
    event itself: for an exempt dealer the number is an ID number."""
    event = db.get(Event, event_id)
    producer = db.get(Producer, event.producer_id) if event else None
    public = producer if is_live_owner_row(producer) else None
    return _seller_or_404(db, event, public, "האירוע לא נמצא")


@router.get("/experiences/{experience_id}/seller", response_model=SellerDetailsOut)
@limiter.limit("20/minute")
def experience_seller(
    request: Request, experience_id: UUID, db: Session = Depends(get_db)
) -> SellerDetails:
    """The same, for a workshop: the host's business."""
    ex = visible_experiences_query(db).filter(Experience.id == experience_id).first()
    producer = ex.host.producer if ex and ex.host else None
    return _seller_or_404(db, ex, producer, "החוויה לא נמצאה")


def _time_text(t: time | None) -> str:
    return t.strftime("%H:%M") if t else ""


def _experience_when(ex: Experience, locale: str) -> str:
    if ex.is_recurring:
        words = booking_words(locale)
        schedule = (ex.recurring_schedule or "").strip()
        text = words.RECURRING_ON if schedule else words.RECURRING
        return str(text.format(schedule=schedule))
    return day_in(locale, ex.event_date)  # type: ignore[arg-type]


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
        note=data.note,  # MEH-4467
        **item,
    )


def _take_details(row: Registration, data: RegistrationCreate) -> None:
    """Her waitlisted row takes what she sent now. MEH-4467 (32): the
    business got the phone she gave when she joined the list, not the one she
    just typed."""
    row.name = data.name  # type: ignore[assignment]
    row.phone = data.phone  # type: ignore[assignment]
    row.party_size = data.party_size  # type: ignore[assignment]
    # An empty line in a second form is not «delete what I wrote before».
    row.note = data.note or row.note  # type: ignore[assignment]  # note is a nullable Column() string; the old note stays when the new one is empty


def _signup_row(  # noqa: PLR0913 — MEH-3441 added the date
    db: Session,
    data: RegistrationCreate,
    column: Any,
    item_id: UUID,
    *,
    full: bool,
    on: dict[str, Any] | None = None,
    locale: str | None = None,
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
    if full and waitlist.missed_offer(existing):
        # MEH-4467: she was offered a place, missed it and joins again. An offer
        # is made once, so without this her row waited for an email that never
        # came. She is next in line from now, behind whoever is waiting.
        existing.waitlist_offered_at = None  # type: ignore[assignment]
        existing.created_at = utc_now()  # type: ignore[assignment]
        _take_details(existing, data)
        existing.buyer_locale = locale  # type: ignore[assignment]
        db.commit()
        return None
    if existing is not None and (full or existing.status == "registered"):
        # MEH-4467: nothing new, but her emails follow the site she used last.
        noted = add_missing_note(existing, data)
        existing.buyer_locale = locale  # type: ignore[assignment]
        # The answer is the same for every address; the email is how she hears.
        tell_already_signed_up(db, existing, data.party_size, noted=noted)
        db.commit()  # releases the FOR UPDATE lock on the item row
        return None
    item["buyer_locale"] = locale
    if full:
        reg = _new_registration(data, status="waitlisted", **item)
        db.add(reg)
        return reg
    if existing is not None:
        existing.status = "registered"  # type: ignore[assignment]
        _take_details(existing, data)
        existing.buyer_locale = locale  # type: ignore[assignment]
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
            db,
            kind,
            to,
            mail.subject,
            mail.body,
            html=mail.html,
            test_cause=test_cause,
            about=m.about,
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
    locale: SiteLocale = None,
    db: Session = Depends(get_db),
) -> RegistrationCreatedOut:
    require_human(request, "registration")
    return sign_up_for_event(db, event_id, data, known_language(locale))


def sign_up_for_event(
    db: Session, event_id: UUID, data: RegistrationCreate, locale: str | None = None
) -> RegistrationCreatedOut:
    """The sign-up after the route's own checks; commits. The customer MCP
    server calls it too (services/mcp_customer_signups.py)."""
    event = _event_for_signup(db, event_id)
    # Capacity before the duplicate check: the other order answers 201 for an
    # email already signed up and 409 for a new one on a full item, which
    # tells a stranger whether that address is on the list.
    taken = registered_counts(db, event_ids=[event.id]).get(event.id, 0)  # type: ignore[call-overload,list-item]
    # MEH-4800: the people the owner signed up off the site share the cap.
    taken += int(event.participants_count or 0)
    # MEH-3315: places are people — the party must fit, not just one more row.
    left = _left(event.max_participants, taken)  # type: ignore[arg-type]
    full = left is not None and data.party_size > left
    _gate(data, full=full, left=left)
    reg = _signup_row(
        db,
        data,
        Registration.event_id,
        event.id,  # type: ignore[arg-type]
        full=full,
        locale=locale,
    )
    if reg is None:
        return waitlist.WAITLISTED if full else RegistrationCreatedOut()
    db.flush()
    if not full:
        # MEH-3179: counted in the same transaction; never fails the sign-up.
        billing_ledger.record_event_registration(db, reg, event)

    producer = db.get(Producer, event.producer_id)
    place = address_line(event.location, event.city)  # type: ignore[arg-type]
    language = buyer_locale(reg)
    site = language_site_url(language)
    # MEH-3535: the emails are queued in the sign-up's own transaction and
    # sent by the outbox dispatcher — committed together or not at all.
    _queue_mail(
        db,
        "waitlist_confirmation" if full else "visitor_confirmation",
        reg.email,  # type: ignore[arg-type]
        VisitorEmail(
            title=event.title,  # type: ignore[arg-type]
            date_text=day_in(language, event.event_date),  # type: ignore[arg-type]
            time_text=_time_text(event.event_time),  # type: ignore[arg-type]
            place=words_in(language).town(place),
            host_name=producer.name if producer else "",  # type: ignore[arg-type]
            item_url=f"{site}/events/{event.id}",
            cancel_url=f"{site}/registration/{reg.cancel_token}",
            seller=_place_seller_line(db, event, producer, language),
            price=price_each(event, language),
            locale=language,
            about=cause_ref("registration", reg.id),
        ),
        # MEH-2952: caused by the business that runs the event.
        test_cause=bool(producer and producer.is_test),
    )
    if full:
        db.commit()
        return waitlist.WAITLISTED  # the owner reads the waitlist in her list
    owner_email = business_email(db, event.producer_id)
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
                note=str(reg.note or ""),  # MEH-4467
                # MEH-2884 (placement audit item 10): straight to the tool that lists
                # the registrations, not the dashboard home (one tap saved).
                manage_url=f"{settings.frontend_url}/producer/dashboard/events",
                about=cause_ref("registration", reg.id),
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


def _session_when(ex: Experience, on: dict[str, Any], locale: str) -> tuple[str, str]:
    """The date and the time the visitor's email names."""
    if on:
        return day_in(locale, on["session_date"]), _time_text(on["session_time"])
    # MEH-3250: a recurring experience's event_date is its FIRST
    # occasion, often long past — the email gives the host's schedule
    # (approved page copy «מתקיימת באופן קבוע» when she left none).
    time_text = "" if ex.is_recurring else _time_text(ex.event_time)  # type: ignore[arg-type]
    return _experience_when(ex, locale), time_text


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
    locale = buyer_locale(reg)
    site = language_site_url(locale)
    date_text, time_text = _session_when(ex, on, locale)
    # MEH-3535: queued in the sign-up's transaction, as in register_for_event.
    _queue_mail(
        db,
        "waitlist_confirmation" if full else "visitor_confirmation",
        reg.email,  # type: ignore[arg-type]
        VisitorEmail(
            title=ex.title,  # type: ignore[arg-type]
            date_text=date_text,
            time_text=time_text,
            place=words_in(locale).town(place),
            host_name=host_name,  # type: ignore[arg-type]
            item_url=f"{site}/experiences/{ex.id}",
            cancel_url=f"{site}/registration/{reg.cancel_token}",
            seller=_place_seller_line(db, ex, business, locale),
            price=price_each(ex, locale),
            locale=locale,
            about=cause_ref("registration", reg.id),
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
            note=str(reg.note or ""),  # MEH-4467
            session_text=(  # MEH-3441
                sessions_svc.text(on["session_date"], on["session_time"]) if on else ""
            ),
            # MEH-2884: experiences tab, where the host sees this registration.
            manage_url=f"{settings.frontend_url}/producer/dashboard/experiences",
            about=cause_ref("registration", reg.id),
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
    locale: SiteLocale = None,
    db: Session = Depends(get_db),
) -> RegistrationCreatedOut:
    require_human(request, "registration")
    return sign_up_for_experience(db, experience_id, data, known_language(locale))


def sign_up_for_experience(
    db: Session,
    experience_id: UUID,
    data: RegistrationCreate,
    locale: str | None = None,
) -> RegistrationCreatedOut:
    """The sign-up after the route's own checks; commits. The customer MCP
    server calls it too (services/mcp_customer_signups.py)."""
    ex = _experience_for_signup(db, experience_id)
    # MEH-4019: «בתיאום מראש» with no date yet — an interest, not a place.
    if interest.takes_interest(ex):
        return interest.sign_up(db, ex, data, locale)
    on, occupied = _experience_places(db, ex, data)
    left = _left(ex.max_participants, occupied)  # type: ignore[arg-type]
    full = left is not None and data.party_size > left
    _gate(data, full=full, left=left)
    reg = _signup_row(
        db,
        data,
        Registration.experience_id,
        ex.id,  # type: ignore[arg-type]
        full=full,
        on=on,
        locale=locale,
    )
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


@router.get("/registrations/{token}", response_model=RegistrationCancelInfoOut)
@limiter.limit("30/minute")
def get_registration(
    request: Request, token: str, db: Session = Depends(get_db)
) -> RegistrationCancelInfoOut:
    reg = _by_token(db, token)
    item = signup_item(reg)
    return RegistrationCancelInfoOut(
        kind="event" if reg.event_id else "experience",
        item_id=item.id,
        title=item.title,
        event_date=signup_day(reg, item),
        status=reg.status,
        waitlist_offered=reg.status == "waitlisted"
        and reg.waitlist_offered_at is not None,
    )


@router.post("/registrations/{token}/cancel", response_model=RegistrationCancelInfoOut)
@limiter.limit("10/minute")
def cancel_registration(
    request: Request,
    token: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
) -> RegistrationCancelInfoOut:
    # The item's lock before her row's, in the order a sign-up takes them
    # (it may update her waitlisted row): cancel_signup locks the item too.
    lock_item(db, signup_item(_by_token(db, token)))
    reg = _by_token(db, token, lock=True)
    item = signup_item(reg)
    mails = cancel_signup(db, reg)
    db.commit()
    for to, message, url, test_offer in mails.offers:
        background_tasks.add_task(
            send_waitlist_offer, to, message, url, test_cause=test_offer
        )
    if mails.owner is not None:
        owner, cancelled, test_cause = mails.owner
        background_tasks.add_task(
            send_owner_cancellation, owner, cancelled, test_cause=test_cause
        )
    if mails.hers is not None:  # MEH-4467
        to, own, test_cause = mails.hers
        background_tasks.add_task(
            send_own_cancel_confirmation, to, own, test_cause=test_cause
        )
    return RegistrationCancelInfoOut(
        kind="event" if reg.event_id else "experience",
        item_id=item.id,
        title=item.title,
        event_date=signup_day(reg, item),
        status=reg.status,
    )
