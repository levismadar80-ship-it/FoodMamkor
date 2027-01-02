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
    same 201 and creates no second row: an email alone teaches nothing about
    who signed up. MEH-4821: with the same phone too (or the link from her
    email) the form is hers, so the answer is about her own place, also on a
    full item, and another number of people changes it and mails both sides.
  - Registrant PII is returned only to the owner or an admin (IDOR rule);
    the visitor's only credential is the cancel token in her email.
  - Emails are queued after the commit, as plain values (rescue.py MEH-2715).
  - MEH-3314: a full item takes a waitlist through the same form
    (services/registration_waitlist.py); a cancel offers the freed spot to
    the first one waiting.
"""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from sqlalchemy.orm import Session, joinedload

from app.auth import get_current_user
from app.database import get_db
from app.models import Event, Experience, Producer, Registration, User
from app.rate_limit import email_from_body, limiter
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
from app.services.registration_emails import (
    send_owner_cancellation,
    send_own_cancel_confirmation,
    send_waitlist_offer,
)
from app.services import registration_waitlist as waitlist  # MEH-3314
from app.services.human_check import require_human  # MEH-4467
from app.services.registration_cancel import (  # MEH-4467
    cancel_signup,
    signup_day,
    signup_item,
)
from app.services.registrations import lock_item
from app.schemas.seller_details import SellerDetailsOut  # MEH-4467
from app.services.seller_details import (  # MEH-4467
    SellerDetails,
    seller_details,
    sells_a_place,
)
from app.services.buyer_language import (  # MEH-4467
    SiteLocale,
    known_language,
)
from app.services.signup_writes import sign_up_for_event, sign_up_for_experience

router = APIRouter(tags=["registrations"])


# ---------- item lookups ----------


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
    return sign_up_for_event(
        db, event_id, data, known_language(locale), public_form=True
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
    return sign_up_for_experience(
        db, experience_id, data, known_language(locale), public_form=True
    )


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
    own = None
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
        refund_from=own.host_name if own and own.may_have_paid else None,
    )
