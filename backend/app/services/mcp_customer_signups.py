"""
Module:   mcp_customer_signups
Purpose:  The customer MCP server's tools that take a place for her: sign up to
          an event or a workshop, and reserve a surprise bag — the site's own
          sign-up and reserve, after her yes to a preview.
Touches:  registrations and rescue_orders (through the site's own functions),
          which queue the emails to her and to the business. A sign-up sends her
          account's name, phone and email to the business, as the site's form
          does; a bag shows the business the pickup code only.
Does NOT: take a name, phone or email as an argument (all three come from the
          connection's account, and the email must be verified), ever return a
          registration's cancel link (it goes to her inbox only), cancel, or
          check the token (routers/mcp_customer.py).
Related:  routers/registrations.py sign_up_for_event / _experience ·
          services/rescue_writes.py reserve · services/mcp_customer_orders.py
          (the same preview-and-confirm) · docs/MCP.md «The customer server».
History:  MEH-2109 (26/12/2026, approved by Sapir: «הרשמה ושמירת מקום»).

Every write is preview-and-confirm. The token covers what she saw (item, date,
price, how many, and whether it is a place or the waitlist); a change in any of
them asks for a new preview. The site's sign-up form is guarded against bots by
Turnstile; here her own connected account and her confirmation stand in for it.
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Callable
from datetime import date, time, timedelta
from typing import Any

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.constants import SIGNUP_ACTIVE_STATUSES
from app.models import Experience, Producer
from app.models.events import Registration
from app.models.rescue import (
    RESCUE_MAX_QTY_PER_ORDER,
    RESCUE_ORDER_HELD_STATUSES,
    RescueOffer,
    RescueOrder,
)
from app.schemas.payment_link import reservation_timing
from app.schemas.experiences import RegistrationCreate
from app.schemas.rescue import RescueOrderCreate
from app.services import experience_interest as interest
from app.services.address_line import address_line
from app.services import experience_sessions as sessions_svc
from app.services import mcp_confirm_token as confirm_token
from app.services import registration_waitlist as waitlist
from app.services.kashrut_claim_words import public_item_name  # MEH-2572
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_orders import _hebrew
from app.services.mcp_owner_orders import _WRITE, _known
from app.services.mcp_search_args import _bool_arg
from app.services.seller_details import seller_details, sells_a_place
from app.services.rescue_no_show import NO_SHOW_BLOCK_AT
from app.services.rescue_writes import (
    BLOCKED_DETAIL,
    active_no_shows,
    refuse_reservation,
)
from app.utils.clock import israel_iso, israel_today, utc_now

logger = logging.getLogger(__name__)

SCOPE = "signups:write"
# Its own purpose, so an order's confirm token never passes here.
_PURPOSE = b"mcp-customer-signup:"
# The site limits the confirmation emails to one address (MEH-3373).
_HOURLY, _DAILY = 3, 10

_STALE = (
    "This confirmation does not match a current preview (the arguments, the "
    "price, the date or the places changed, or it is older than 15 minutes). "
    "Call again without confirm and show her the new preview."
)
_YES = (
    "Show her all of this in her language, including what is sent to the "
    "business and who sells. Nothing is booked yet. Only if she says yes, call "
    "again with the same arguments, confirm=true and this confirm_token."
)


def _need_signup(ctx: Any) -> None:
    if not ctx.session.has_scope(SCOPE):
        raise ToolInputError(
            "This connection may not sign her up. Ask her to disconnect and "
            "connect Mehamakor again, and to allow it."
        )
    if not ctx.session.user.email_verified:
        raise ToolInputError(
            "Her email is not verified yet. She verifies it on Mehamakor."
        )


def _item_id(arguments: dict[str, Any], key: str) -> uuid.UUID:
    try:
        return uuid.UUID(str(arguments.get(key, "")))
    except ValueError:
        raise ToolInputError(
            f"{key} must be the id at the end of the item's url."
        ) from None


def _count_arg(arguments: dict[str, Any], key: str, most: int) -> int:
    value = arguments.get(key, 1)
    if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= most:
        raise ToolInputError(f"{key} must be a whole number from 1 to {most}.")
    return value


def _issue_token(ctx: Any, subject: list[Any]) -> str:
    return confirm_token.issue(_PURPOSE, ctx.session.grant.id, subject)


def _token_holds(ctx: Any, subject: list[Any], token: Any) -> bool:
    return confirm_token.valid(_PURPOSE, ctx.session.grant.id, subject, token)


def _guarded(db: Session, action: Callable[[], Any]) -> Any:
    """Run one of the site's functions: its refusal becomes the tool's, and
    nothing stays half-done."""
    try:
        return action()
    except HTTPException as exc:
        db.rollback()
        raise ToolInputError(_hebrew(exc)) from None
    except ToolInputError:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        logger.exception("customer MCP sign-up failed")
        raise ToolInputError(
            "It did not work. Call again without confirm to see what stands "
            "now, or do it on the item's page."
        ) from None


# --- events and workshops ------------------------------------------------------


def _form(ctx: Any, arguments: dict[str, Any]) -> RegistrationCreate:
    """The site's sign-up form, filled from her account."""
    user = ctx.session.user
    day, hour = arguments.get("session_date"), arguments.get("session_time")
    size = _count_arg(arguments, "party_size", 10)
    wait = bool(_bool_arg(arguments, "waitlist"))
    try:
        return RegistrationCreate(
            name=user.name or "",
            phone=user.phone or "",
            email=user.email,
            party_size=size,
            waitlist=wait,
            session_date=date.fromisoformat(day) if day else None,
            session_time=time.fromisoformat(hour) if hour else None,
        )
    except ValidationError as exc:
        missing = sorted({str(e["loc"][0]) for e in exc.errors()})
        raise ToolInputError(
            f"Her account is missing a valid {', '.join(missing)}. She fills it "
            "in on Mehamakor, or signs up on the item's page."
        ) from None
    except (TypeError, ValueError):
        raise ToolInputError(
            "session_date is YYYY-MM-DD and session_time is HH:MM."
        ) from None


def _seller(db: Session, producer: Any) -> dict[str, Any]:
    """Who sells. The dealer or ID number stays on the item's page: the app is
    not given it (docs/MCP.md «What the app does not get»)."""
    who = seller_details(db, producer)
    return {"name": who["name"], "city": who["city"]}


def _history(db: Session, column: Any, item_id: uuid.UUID, email: str) -> list[int]:
    """Her sign-ups on this item, all and cancelled. A token from before she
    cancelled must not book again."""
    rows = db.query(Registration.status).filter(
        column == item_id, Registration.email == email
    )
    statuses = [str(row[0]) for row in rows.all()]
    return [len(statuses), statuses.count("cancelled")]


def _already_signed_up(
    db: Session, column: Any, item_id: uuid.UUID, form: RegistrationCreate
) -> tuple[str | None, int]:
    """Where she stands already, and for how many people."""
    scope = sessions_svc.scope(form.session_date, form.session_time)
    row = waitlist.active_row(db, column, item_id, str(form.email), *scope)
    if row is None or waitlist.missed_offer(row):
        # MEH-4467 (19): she missed the place she was offered. On the site
        # the form puts her back in line; here her yes does the same, rather
        # than an answer that says she is waiting for an offer already used.
        return None, 0
    return str(row.status), int(row.party_size or 1)


def _kept_language(
    db: Session, column: Any, item_id: uuid.UUID, form: RegistrationCreate
) -> str | None:
    """MEH-4467: an app says nothing about the language, so who signed up for
    this item on the English site before keeps her emails in English."""
    row = (
        db.query(Registration.buyer_locale)
        .filter(column == item_id, Registration.email == str(form.email))
        .order_by(Registration.created_at.desc())
        .first()
    )
    return None if row is None else row.buyer_locale


def _not_too_many(db: Session, email: str) -> None:
    for window, most in ((timedelta(hours=1), _HOURLY), (timedelta(days=1), _DAILY)):
        made = (
            db.query(func.count(Registration.id))
            .filter(
                Registration.email == email,
                Registration.created_at > utc_now() - window,
            )
            .scalar()
        )
        if made >= most:
            raise ToolInputError(
                "Too many sign-ups in a short time. Try again later, or sign "
                "up on the item's page."
            )


def _place_preview(  # noqa: PLR0913 — what one preview shows
    ctx: Any,
    form: RegistrationCreate,
    *,
    item: Any,
    seller: Producer | None,
    price: Any,
    left: int | None,
) -> dict[str, Any]:
    db: Session = ctx.db
    full = left is not None and form.party_size > left
    if isinstance(item, Experience) and interest.takes_interest(item):
        outcome = "interested"
    elif not full:
        outcome = "registered"
    else:
        outcome = "waitlisted"
    # A recurring workshop with no open date has only the host's schedule; its
    # event_date is the first occasion, often long past (MEH-3250).
    undated = bool(getattr(item, "is_recurring", False)) and form.session_date is None
    shown: dict[str, Any] = {
        "preview": True,
        "applied": False,
        "title": item.title,
        "city": item.city,
        "date": None
        if outcome == "interested" or undated
        else str(form.session_date or item.event_date),
        "time": None
        if undated
        else str(form.session_time or item.event_time or "") or None,
        "schedule": item.recurring_schedule if undated else None,
        "party_size": form.party_size,
        "outcome": outcome,
        "price_per_person_ils": None if price is None else float(price),
        "price_on_request": bool(item.price_on_request),
        "places_left": left,
        "seller": _seller(db, seller)
        if seller is not None and sells_a_place(item)
        else None,
        # Which of her account's details, not their values: the app is not
        # given her phone (docs/MCP.md «What the app does not get»).
        "sent_to_business": ["name", "phone", "email"],
    }
    if outcome == "waitlisted" and not form.waitlist:
        shown["next_step"] = (
            f"There is no room for {form.party_size} (places left: {left}). "
            "Nothing was done. She may ask for fewer, or for the waitlist: call "
            "again with waitlist=true."
        )
        return shown
    column = (
        Registration.experience_id
        if isinstance(item, Experience)
        else Registration.event_id
    )
    history = _history(db, column, item.id, str(form.email))
    shown["confirm_token"] = _issue_token(ctx, [*_yes_covers(item.id, shown), *history])
    shown["next_step"] = _YES
    return shown


def _yes_covers(item_id: Any, shown: dict[str, Any]) -> list[Any]:
    """What her yes covers: the preview and the confirm build it the same way."""
    return [
        str(item_id),
        shown["date"],
        shown["time"],
        shown["party_size"],
        shown["outcome"],
        shown["price_per_person_ils"],
    ]


def _check_room(  # noqa: PLR0913 — what the site's sign-up would refuse
    db: Session,
    shown: dict[str, Any],
    column: Any,
    item: Any,
    form: RegistrationCreate,
    earlier: str | None,
) -> None:
    """A full waitlist or interest list is refused at the preview, not after
    her yes."""
    if earlier is not None:
        return
    if shown["outcome"] == "waitlisted":
        scope = sessions_svc.scope(form.session_date, form.session_time)
        waitlist.refuse_if_waitlist_full(db, column, item.id, *scope)
    elif shown["outcome"] == "interested":
        if interest._count(db, item) >= interest.INTEREST_MAX:
            raise ToolInputError("The host's interest list is full.")


def _booked(
    status: str, url: str, *, again: bool, stands: int = 0, asked: int | None = None
) -> dict[str, Any]:
    """`stands`: how many people her earlier sign-up is for; `asked`: how many
    she says now, None when the app gave no number. A second sign-up from here
    changes nothing (the site's own form does), so a new number is said, with
    where to change it."""
    before = "She was signed up already"
    if stands:
        before += f", party size {stands}"
    done = "nothing new was done"
    if stands and asked is not None and asked != stands:
        done += f", and the new number ({asked}) was not saved"
        if status in SIGNUP_ACTIVE_STATUSES:  # MEH-4821
            done += (
                "; to change it she sends the sign-up form on the page again, with"
                " the same email and phone and the new number"
            )
    what, mail = {
        "registered": (
            "Her place is booked.",
            "The details and the link to cancel are in her email.",
        ),
        "waitlisted": (
            "She is on the waitlist, not booked.",
            "The details and the link to cancel are in her email.",
        ),
        "interested": (
            "The host got her wish to take part; no date is booked.",
            "No email is sent to her; the host gets back to her.",
        ),
    }[status]
    return {
        "applied": True,
        "already_signed_up": again,
        "outcome": status,
        "url": url,
        "next_step": (f"{what} {mail}" if not again else f"{before}; {done}. {what}"),
    }


def tool_sign_up_event(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    # Call-time: the routers import the MCP servers' neighbours.
    from app.services.signup_writes import _event_for_signup, sign_up_for_event
    from app.services.registrations import registered_counts

    _known(
        arguments, {"event_id", "party_size", "waitlist", "confirm", "confirm_token"}
    )
    _need_signup(ctx)
    db: Session = ctx.db
    event_id = _item_id(arguments, "event_id")
    form = _form(ctx, arguments)
    url = site_url(f"events/{event_id}")
    earlier, stands = _already_signed_up(db, Registration.event_id, event_id, form)
    if earlier == "registered":
        return _booked(
            earlier, url, again=True, stands=stands, asked=arguments.get("party_size")
        )

    def preview() -> dict[str, Any]:
        event = _event_for_signup(db, event_id)
        taken = registered_counts(db, event_ids=[event.id]).get(event.id, 0)  # type: ignore[call-overload,list-item]
        taken += int(event.participants_count or 0)
        cap: Any = event.max_participants
        left = None if cap is None else max(int(cap) - taken, 0)
        shown = _place_preview(
            ctx,
            form,
            item=event,
            seller=db.get(Producer, event.producer_id),
            price=event.price,
            left=left,
        )
        _check_room(db, shown, Registration.event_id, event, form, earlier)
        db.rollback()  # releases the row lock
        shown["url"] = url
        return shown

    shown: dict[str, Any] = _guarded(db, preview)
    if earlier == "waitlisted" and shown.get("outcome") == "waitlisted":
        return _booked(
            earlier, url, again=True, stands=stands, asked=arguments.get("party_size")
        )
    if not _bool_arg(arguments, "confirm") or "confirm_token" not in shown:
        return shown
    return _confirm_signup(
        ctx,
        arguments,
        shown,
        url,
        lambda: sign_up_for_event(
            db,
            event_id,
            form,
            locale=_kept_language(db, Registration.event_id, event_id, form),
        ),
        str(form.email),
    )


def tool_sign_up_experience(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    from app.services.signup_writes import (
        _experience_for_signup,
        _experience_places,
        sign_up_for_experience,
    )

    _known(
        arguments,
        {
            "experience_id",
            "party_size",
            "session_date",
            "session_time",
            "waitlist",
            "confirm",
            "confirm_token",
        },
    )
    _need_signup(ctx)
    db: Session = ctx.db
    experience_id = _item_id(arguments, "experience_id")
    form = _form(ctx, arguments)
    url = site_url(f"experiences/{experience_id}")
    found = db.get(Experience, experience_id)
    if found is not None and not sessions_svc.has_sessions(found):
        # The site's sign-up ignores a date here; the preview must too.
        form = form.model_copy(update={"session_date": None, "session_time": None})
    if found is not None and interest.takes_interest(found):
        waiting = interest._waiting_row(db, found, str(form.email))
        if waiting is not None:
            return _booked(
                "interested",
                url,
                again=True,
                stands=int(waiting.party_size or 0),
                asked=arguments.get("party_size"),
            )
    earlier, stands = _already_signed_up(
        db, Registration.experience_id, experience_id, form
    )
    if earlier == "registered":
        return _booked(
            earlier, url, again=True, stands=stands, asked=arguments.get("party_size")
        )

    def preview() -> dict[str, Any]:
        ex = _experience_for_signup(db, experience_id)
        dates = sessions_svc.upcoming(ex) if sessions_svc.has_sessions(ex) else []
        if dates and (form.session_date is None or form.session_time is None):
            db.rollback()
            return {
                "applied": False,
                "choose_a_date": [
                    {"session_date": str(s["date"]), "session_time": str(s["time"])}
                    for s in dates
                ],
                "next_step": "Ask her which date, then call again with it.",
            }
        left = None
        if not interest.takes_interest(ex):
            _, occupied = _experience_places(db, ex, form)
            cap: Any = ex.max_participants
            left = None if cap is None else max(int(cap) - occupied, 0)
        shown = _place_preview(
            ctx,
            form,
            item=ex,
            seller=ex.host.producer if ex.host else None,
            price=ex.price_per_person,
            left=left,
        )
        _check_room(db, shown, Registration.experience_id, ex, form, earlier)
        db.rollback()
        shown["url"] = url
        return shown

    shown: dict[str, Any] = _guarded(db, preview)
    if earlier == "waitlisted" and shown.get("outcome") == "waitlisted":
        return _booked(
            earlier, url, again=True, stands=stands, asked=arguments.get("party_size")
        )
    if not _bool_arg(arguments, "confirm") or "confirm_token" not in shown:
        return shown
    return _confirm_signup(
        ctx,
        arguments,
        shown,
        url,
        lambda: sign_up_for_experience(
            db,
            experience_id,
            form,
            locale=_kept_language(db, Registration.experience_id, experience_id, form),
        ),
        str(form.email),
    )


def _confirm_signup(  # noqa: PLR0913 — the confirmed half of both sign-ups
    ctx: Any,
    arguments: dict[str, Any],
    shown: dict[str, Any],
    url: str,
    action: Callable[[], Any],
    email: str,
) -> dict[str, Any]:
    # `shown` was rebuilt just now, so its subject is today's facts.
    item_id = uuid.UUID(
        str(arguments.get("event_id") or arguments.get("experience_id"))
    )
    column = (
        Registration.event_id
        if arguments.get("event_id")
        else Registration.experience_id
    )
    subject = [*_yes_covers(item_id, shown), *_history(ctx.db, column, item_id, email)]
    if not _token_holds(ctx, subject, arguments.get("confirm_token")):
        raise ToolInputError(_STALE)
    _not_too_many(ctx.db, email)
    result = _guarded(ctx.db, action)
    return _booked(result.status, url, again=False)


# --- surprise bags ------------------------------------------------------------


def _held(db: Session, user_id: Any, offer_id: uuid.UUID) -> tuple[int, int]:
    """(bags she holds now, reservations of this offer she ever made). The
    second never goes down, so a token from before a cancel stays used."""
    rows = (
        db.query(RescueOrder.qty, RescueOrder.status)
        .filter(RescueOrder.offer_id == offer_id, RescueOrder.user_id == user_id)
        .all()
    )
    holding = sum(int(q) for q, status in rows if status in RESCUE_ORDER_HELD_STATUSES)
    return holding, len(rows)


def _bag_subject(offer: RescueOffer, qty: int, held: int, made: int) -> list[Any]:
    return [
        str(offer.id),
        qty,
        offer.price_agorot,
        str(offer.date),
        str(offer.pickup_start),
        str(offer.pickup_end),
        held,
        made,
    ]


def _as_datetime(value: Any) -> Any:
    return value  # a Column to the type checker, a datetime at run time


def _open_offer(db: Session, offer_id: uuid.UUID) -> RescueOffer:
    """The bag, if it is one the bag list shows now."""
    from app.services.rescue_reads import public_offers, rescue_cities

    listed = public_offers(
        db,
        today=israel_today(),
        pilot=rescue_cities(),
        city=None,
        lat=None,
        lng=None,
    )
    offer = db.get(RescueOffer, offer_id)
    if offer is None or str(offer_id) not in {str(row["id"]) for row in listed}:
        raise ToolInputError("That bag is not available now (search_rescue_bags).")
    return offer


def tool_reserve_rescue_bag(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    from app.services.rescue_reads import require_rescue_enabled

    _known(arguments, {"offer_id", "qty", "confirm", "confirm_token"})
    _need_signup(ctx)
    db: Session = ctx.db
    _guarded(db, require_rescue_enabled)
    offer_id = _item_id(arguments, "offer_id")
    qty = _count_arg(arguments, "qty", RESCUE_MAX_QTY_PER_ORDER)
    held, made = _held(db, ctx.session.user.id, offer_id)
    token = arguments.get("confirm_token")
    offer = db.get(RescueOffer, offer_id)
    if _bool_arg(arguments, "confirm"):
        # A repeated confirm: she holds them already, by this very token.
        if offer is not None and held >= qty and made:
            before = _bag_subject(offer, qty, held - qty, made - 1)
            if _token_holds(ctx, before, token):
                return _reserved(ctx, offer_id, again=True)
        if offer is None or not _token_holds(
            ctx, _bag_subject(offer, qty, held, made), token
        ):
            raise ToolInputError(_STALE)
        return _reserve(ctx, offer_id, qty, (held, made))
    offer = _open_offer(db, offer_id)
    user = ctx.session.user

    def refused() -> None:
        if active_no_shows(db, user) >= NO_SHOW_BLOCK_AT:
            raise ToolInputError(BLOCKED_DETAIL)
        refuse_reservation(db, user, offer, qty, today=israel_today())

    _guarded(db, refused)
    location = offer.location
    business = location.producer
    return {
        "preview": True,
        "applied": False,
        "business": business.name,
        "item": public_item_name(business, offer.item_name),  # MEH-2572
        "qty": qty,
        "price_per_bag_ils": offer.price_agorot / 100,
        "total_ils": offer.price_agorot * qty / 100,
        "date": str(offer.date),
        "pickup_start": israel_iso(_as_datetime(offer.pickup_start)),
        "pickup_end": israel_iso(_as_datetime(offer.pickup_end)),
        "address": address_line(location.address, location.city),
        "cancel_until": israel_iso(_as_datetime(offer.cancel_until)),
        "you_already_hold": held,
        "url": site_url(f"rescue/{offer_id}"),
        "seller": _seller(db, business),
        "paid_before_pickup": reservation_timing(business.payment_info),
        "confirm_token": _issue_token(ctx, _bag_subject(offer, qty, held, made)),
        "next_step": (
            f"{_YES} The business sees only her pickup code. Payment is to "
            "the business, not on Mehamakor; paid_before_pickup says if it asks "
            "for money first. Not "
            "collecting a reserved bag twice blocks reserving for a while."
        ),
    }


def _reserve(
    ctx: Any, offer_id: uuid.UUID, qty: int, before: tuple[int, int]
) -> dict[str, Any]:
    from app.services.rescue_offer_writes import _offer_for_update, mail_reservation
    from app.services.rescue_writes import reserve

    db: Session = ctx.db

    def lock(session: Session, wanted: uuid.UUID) -> RescueOffer:
        offer = _offer_for_update(session, wanted)
        # Two confirms at once: the second reads the first's bags here, under
        # the offer's lock, and takes nothing.
        if _held(session, ctx.session.user.id, wanted) != before:
            raise ToolInputError(_STALE)
        return offer

    order, offer = _guarded(
        db,
        lambda: reserve(
            db,
            user=ctx.session.user,
            body=RescueOrderCreate(offer_id=offer_id, qty=qty),
            today=israel_today(),
            lock=lock,
        ),
    )
    mail_reservation(ctx.tasks, db, ctx.session.user, offer, order)
    return _reserved(ctx, offer_id, again=False)


def _reserved(ctx: Any, offer_id: uuid.UUID, *, again: bool) -> dict[str, Any]:
    order = (
        ctx.db.query(RescueOrder)
        .filter(
            RescueOrder.offer_id == offer_id,
            RescueOrder.user_id == ctx.session.user.id,
            RescueOrder.status.in_(RESCUE_ORDER_HELD_STATUSES),
        )
        .order_by(RescueOrder.created_at.desc())
        .first()
    )
    return {
        "applied": True,
        "already_reserved": again,
        "qty": order.qty if order else None,
        "pickup_code": order.pickup_code if order else None,
        "url": site_url(f"rescue/{offer_id}"),
        "next_step": (
            "Tell her the 4-digit pickup code; she says it at the counter. The "
            'details are in her email, and she cancels under "ההזמנות שלי". '
            "If the business asks for payment before pickup, the payment link "
            "is there too."
        ),
    }


# --- registration -------------------------------------------------------------

_CONFIRM = {
    "confirm": {"type": "boolean", "description": "Only after her yes."},
    "confirm_token": {
        "type": "string",
        "maxLength": confirm_token.TOKEN_MAX,
        "description": "From the preview.",
    },
}
_PARTY = {
    "party_size": {"type": "integer", "minimum": 1, "maximum": 10},
    "waitlist": {
        "type": "boolean",
        "description": "Join the waitlist of a full one. Only if she asks.",
    },
}


def _signup_tool(
    name: str, title: str, what: str, key: str, more: dict[str, Any]
) -> dict[str, Any]:
    return {
        "name": name,
        "title": title,
        "description": (
            f"{what} Without confirm it only returns a preview; nothing is booked "
            "until she agrees. Her name, phone and email come from her account."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                key: {
                    "type": "string",
                    "maxLength": 36,
                    "description": "The id at the end of the item's url.",
                },
                **more,
                **_CONFIRM,
            },
            "required": [key],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    }


SIGNUP_TOOLS: list[dict[str, Any]] = [
    _signup_tool(
        "sign_up_for_event",
        "Sign up to an event",
        "Sign her up to an event from search_events whose sign-up is on the site.",
        "event_id",
        _PARTY,
    ),
    _signup_tool(
        "sign_up_for_experience",
        "Sign up to a workshop",
        "Sign her up to a workshop from search_experiences whose sign-up is on "
        "the site. One with several dates needs session_date and session_time.",
        "experience_id",
        {
            **_PARTY,
            "session_date": {
                "type": "string",
                "maxLength": 10,
                "description": "YYYY-MM-DD",
            },
            "session_time": {
                "type": "string",
                "maxLength": 8,
                "description": "HH:MM",
            },
        },
    ),
    _signup_tool(
        "reserve_rescue_bag",
        "Reserve a surprise bag",
        "Reserve a surprise bag from search_rescue_bags (today or tomorrow).",
        "offer_id",
        {
            "qty": {
                "type": "integer",
                "minimum": 1,
                "maximum": RESCUE_MAX_QTY_PER_ORDER,
            }
        },
    ),
]

SIGNUP_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "sign_up_for_event": tool_sign_up_event,
    "sign_up_for_experience": tool_sign_up_experience,
    "reserve_rescue_bag": tool_reserve_rescue_bag,
}
