# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   signup_writes
Purpose:  Sign a person up for an event or a workshop: the locks, the places left and the saved row.
Does NOT: hold a route; routers/registrations.py does.
Related:  backend/app/routers/registrations.py.
History:  Moved out of routers/registrations.py, unchanged, because other files use it too (MEH-4467).
"""

from __future__ import annotations

import logging
import secrets
from collections.abc import Callable
from dataclasses import dataclass
from datetime import time
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Event, Experience, Producer, Registration, User
from app.schemas.schemas import RegistrationCreate, RegistrationCreatedOut
from app.sentry import capture_background_exception
from app.services import billing_ledger
from app.services import experience_interest as interest
from app.services import experience_sessions as sessions_svc
from app.services import registration_waitlist as waitlist
from app.services.address_line import address_line
from app.services.booking_cancellations import experience_place
from app.services.booking_still_true import cause_ref
from app.services.business_owner import owner_email as business_email
from app.services.buyer_language import (
    booking_words,
    buyer_locale,
    day_in,
    language_site_url,
    words_in,
)
from app.services.date_rules import has_started
from app.services.email_outbox import enqueue_email
from app.services.experience_notifications import host_test_cause
from app.services.offer_supply import visible_experiences_query
from app.services.producer_listing import is_live_owner_row
from app.services.registration_cancel import booked_when
from app.services.registration_repeat import (
    send_personal_link,
    tell_already_signed_up,
)
from app.services.registration_emails import (
    Mail,
    OwnerNewEmail,
    VisitorEmail,
    compose_owner_new_registration,
    compose_visitor_confirmation,
    compose_waitlist_confirmation,
)
from app.services.registrations import (
    add_missing_note,
    registered_counts,
)
from app.services.seller_details import seller_line, sells_a_place
from app.services.signup_price import price_each
from app.utils.clock import utc_now
from app.api_errors import api_error_detail

_log = logging.getLogger(__name__)


_CLOSED = {"code": "registration_closed", "message": "ההרשמה סגורה"}


_FULL = {"code": "registration_full", "message": "אין יותר מקומות"}


def _event_for_signup(db: Session, event_id: UUID) -> Event:
    """The event, row-locked, or 404 if a stranger could not see it."""
    event = db.query(Event).filter(Event.id == event_id).with_for_update().first()
    if event is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("event_not_found", "האירוע לא נמצא"),
        )
    producer = db.get(Producer, event.producer_id)
    # MEH-2952: a seeded test row's event takes no real sign-ups either.
    if not is_live_owner_row(producer):
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("event_not_found", "האירוע לא נמצא"),
        )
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
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("experience_not_found", "החוויה לא נמצאה"),
        )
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


def _time_text(t: time | None) -> str:
    return t.strftime("%H:%M") if t else ""


def _experience_when(ex: Experience, locale: str) -> str:
    if ex.is_recurring:
        words = booking_words(locale)
        schedule = (ex.recurring_schedule or "").strip()
        text = words.RECURRING_ON if schedule else words.RECURRING
        return str(text.format(schedule=schedule))
    return day_in(locale, ex.event_date)  # type: ignore[arg-type]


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
    own: Registration | None,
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
    existing = waitlist.active_row(db, column, item_id, data.email, *scope)
    resized = existing is not None and existing.party_size != data.party_size
    changes = own is not None and resized
    # MEH-4821: a new number on her own row takes no new place on the list.
    # Another phone is answered like a stranger, so the cap still says nothing
    # about an address.
    if full and not changes:
        waitlist.refuse_if_waitlist_full(db, column, item_id, *scope)
    item: dict[str, Any] = {column.key: item_id, **on}
    if full and own is not None and waitlist.missed_offer(existing):
        # An address alone moves nobody in the line (MEH-4821): another phone
        # goes on to the branch below, which mails whoever owns the address.
        # MEH-4467: she was offered a place, missed it and joins again. An offer
        # is made once, so without this her row waited for an email that never
        # came. She is next in line from now, behind whoever is waiting.
        existing.waitlist_offered_at = None  # type: ignore[assignment]
        existing.created_at = utc_now()  # type: ignore[assignment]
        _take_details(existing, data)
        existing.buyer_locale = locale  # type: ignore[assignment]
        if not resized:
            db.commit()
        return (
            existing if resized else None
        )  # MEH-4821: the caller mails the new number
    waits = existing is not None and existing.status == "waitlisted"
    if existing is not None and (full or own is None or not waits):
        if waits and not full:
            # MEH-4821: a place is free and somebody wrote her address, with
            # another phone and not through her link. Her row stays as it is,
            # and the link goes to the address.
            send_personal_link(db, existing)
        else:
            # MEH-4467: nothing new, but her emails follow the site she used last
            # (MEH-4821: hers, not whoever wrote her address).
            noted = add_missing_note(existing, data)
            if own is not None:
                existing.buyer_locale = locale  # type: ignore[assignment]
            if changes:
                # MEH-4821: she changed how many come. The caller mails both sides.
                existing.party_size = data.party_size  # type: ignore[assignment]  # a Column() in the types, a number on the row
                return existing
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


@dataclass(frozen=True)
class _Room:
    spots: int | None  # the places left once she is in; None = no cap
    full: bool  # no room for THIS party (MEH-3315)
    resized: bool  # she has a row here, with another number of people
    moved: bool  # the same, and she holds places: the business knew another number
    frees: bool  # her new number gives places back


def _no_room_to_add(more: int) -> dict[str, str]:
    """MEH-4821: she has a place and asked for more people than fit."""
    if more <= 0:
        why = "אין מקום לעוד אנשים"
    elif more == 1:
        why = "יש מקום רק לעוד אדם אחד"
    else:
        why = f"יש מקום רק לעוד {more} אנשים"
    return {
        "code": "registration_change_no_room",
        "message": f"{why}. ההרשמה שלכם לא השתנתה.",
    }


def _room_for_party(
    data: RegistrationCreate, cap: Any, taken: int, row: Registration | None
) -> _Room:
    """Is there room for her party, or a 409. `row` = her own active row.

    A full item refuses a plain sign-up; the waitlist is opt-in. Places left,
    but fewer than she asked for, says how many are left instead of «אין יותר
    מקומות». MEH-4821: the places she holds already are hers to keep, so only
    a bigger number can be refused; then her sign-up stays as it was, and the
    waitlist is not offered to somebody who has a place."""
    size = int(row.party_size or 1) if row is not None else 0
    held = size if row is not None and row.status == "registered" else 0
    others = taken - held
    left = _left(cap, others)
    full = left is not None and data.party_size > max(left, held)
    if full and held:
        raise HTTPException(status_code=409, detail=_no_room_to_add(left - held))  # type: ignore[operator]  # full means there is a cap, so left is a number
    if full and not data.waitlist:
        detail = _FULL
        if left:
            message = "נשאר רק מקום אחד" if left == 1 else f"נשארו רק {left} מקומות"
            detail = {"code": "registration_not_enough", "message": message}
        raise HTTPException(status_code=409, detail=detail)
    return _Room(
        spots=None if cap is None else cap - others - data.party_size,
        full=full,
        resized=row is not None and size != data.party_size,
        moved=held not in (0, data.party_size),
        frees=data.party_size < held,
    )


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


def sign_up_for_event(
    db: Session,
    event_id: UUID,
    data: RegistrationCreate,
    locale: str | None = None,
    *,
    public_form: bool = False,
) -> RegistrationCreatedOut:
    """The sign-up after the route's own checks; commits. The customer MCP
    server calls it too (services/mcp_customer_signups.py), for an account whose
    email is verified; `public_form`: nobody checked who is asking."""
    event = _event_for_signup(db, event_id)
    # Capacity before the duplicate check: the other order answers 201 for an
    # email already signed up and 409 for a new one on a full item, which
    # tells a stranger whether that address is on the list.
    taken = registered_counts(db, event_ids=[event.id]).get(event.id, 0)  # type: ignore[call-overload,list-item]
    # MEH-4800: the people the owner signed up off the site share the cap.
    taken += int(event.participants_count or 0)
    # MEH-3315: places are people — the party must fit, not just one more row.
    own = waitlist.own_row(
        db,
        Registration.event_id,
        event.id,
        data,
        *sessions_svc.scope(None, None),
        public_form=public_form,
    )
    room = _room_for_party(data, event.max_participants, taken, own)
    full = room.full
    reg = _signup_row(
        db,
        data,
        Registration.event_id,
        event.id,  # type: ignore[arg-type]
        full=full,
        own=own,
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
            party_size=int(reg.party_size or 1),
            party_changed=room.resized,
        ),
        # MEH-2952: caused by the business that runs the event.
        test_cause=bool(producer and producer.is_test),
    )
    if full:
        db.commit()
        return waitlist.WAITLISTED  # the owner reads the waitlist in her list
    owner_email = business_email(db, event.producer_id)
    if owner_email:
        _queue_mail(
            db,
            "owner_new_registration",
            owner_email,
            OwnerNewEmail(
                title=event.title,  # type: ignore[arg-type]
                name=reg.name,  # type: ignore[arg-type]
                phone=reg.phone,  # type: ignore[arg-type]
                email=reg.email,  # type: ignore[arg-type]
                spots_left=room.spots,
                party_size=int(reg.party_size or 1),  # MEH-3315
                party_changed=room.moved,
                note=str(reg.note or ""),  # MEH-4467
                session_text=booked_when(reg, event),  # MEH-4821
                # MEH-2884 (placement audit item 10): straight to the tool that lists
                # the registrations, not the dashboard home (one tap saved).
                manage_url=f"{settings.frontend_url}/producer/dashboard/events",
                about=cause_ref("registration", reg.id),
            ),
            test_cause=bool(producer and producer.is_test),  # MEH-2952
        )
    if room.frees:
        waitlist.pass_on_freed_places(db, event)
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
    room: _Room,
) -> None:
    full = room.full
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
            party_size=int(reg.party_size or 1),
            party_changed=room.resized,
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
    room: _Room,
) -> None:
    _queue_mail(
        db,
        "owner_new_registration",
        host.email,  # type: ignore[arg-type]
        OwnerNewEmail(
            title=ex.title,  # type: ignore[arg-type]
            name=reg.name,  # type: ignore[arg-type]
            phone=reg.phone,  # type: ignore[arg-type]
            email=reg.email,  # type: ignore[arg-type]
            spots_left=room.spots,
            party_size=int(reg.party_size or 1),  # MEH-3315
            party_changed=room.moved,
            note=str(reg.note or ""),  # MEH-4467
            session_text=booked_when(reg, ex),  # MEH-3441, MEH-4821
            # MEH-2884: experiences tab, where the host sees this registration.
            manage_url=f"{settings.frontend_url}/producer/dashboard/experiences",
            about=cause_ref("registration", reg.id),
        ),
        test_cause=host_test_cause(host),  # MEH-2952
    )


def sign_up_for_experience(
    db: Session,
    experience_id: UUID,
    data: RegistrationCreate,
    locale: str | None = None,
    *,
    public_form: bool = False,
) -> RegistrationCreatedOut:
    """The sign-up after the route's own checks; commits. The customer MCP
    server calls it too (services/mcp_customer_signups.py), for an account whose
    email is verified; `public_form`: nobody checked who is asking."""
    ex = _experience_for_signup(db, experience_id)
    # MEH-4019: «בתיאום מראש» with no date yet — an interest, not a place.
    if interest.takes_interest(ex):
        return interest.sign_up(db, ex, data, locale)
    on, occupied = _experience_places(db, ex, data)
    own = waitlist.own_row(
        db,
        Registration.experience_id,
        ex.id,
        data,
        *sessions_svc.scope(on.get("session_date"), on.get("session_time")),
        public_form=public_form,
    )
    room = _room_for_party(data, ex.max_participants, occupied, own)
    full = room.full
    reg = _signup_row(
        db,
        data,
        Registration.experience_id,
        ex.id,  # type: ignore[arg-type]
        full=full,
        own=own,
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
    _queue_experience_visitor_mail(db, ex, reg, host, on=on, room=room)
    if full:
        db.commit()
        return waitlist.WAITLISTED
    if host and host.email:
        _queue_host_mail(db, ex, reg, host, room=room)
    if room.frees:
        waitlist.pass_on_freed_places(db, ex)
    db.commit()
    return RegistrationCreatedOut()
