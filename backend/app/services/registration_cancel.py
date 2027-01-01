# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   registration_cancel
Purpose:  One sign-up to an event or a workshop is cancelled: the row, the
          booking the business is billed for and the freed place. Returns the
          emails that are due (the owner, the first ones waiting) as plain
          values; the caller sends them after its commit.
Touches:  registrations, billable_events. Does not commit.
Does NOT: check who may cancel. The visitor's link (routers/registrations.py,
          the token) and an admin's block (services/blocked_customer_orders.py)
          each decide that first, and hold the row lock. Takes the item's
          lock itself (the one a sign-up takes).
Related:  app/services/booking_cancellations.py (a whole item or business off)
History:  MEH-4467 (moved out of routers/registrations.py cancel_registration,
          whose rules are MEH-3179, MEH-3250, MEH-3314)
"""

from dataclasses import dataclass
from datetime import date, time
from typing import Any

from sqlalchemy.orm import Session

from app.config import settings
from app.models import Producer, Registration, User
from app.services import billing_ledger  # MEH-3179
from app.services import experience_sessions as sessions_svc
from app.services import registration_waitlist as waitlist
from app.services.booking_cancellations import is_test_item, registrant_message
from app.services.business_owner import owner_email
from app.services.date_rules import has_started, is_over
from app.services.experience_notifications import host_test_cause
from app.services.registration_emails import (
    SIGNUP_CANCELLED_BY_HER,
    OwnerCancelEmail,
    RegistrantEmail,
)
from app.services.registrations import lock_item
from app.services.signup_price import costs_money
from app.utils.clock import utc_now


def signup_item(reg: Registration) -> Any:
    return reg.event if reg.event_id else reg.experience


def signup_day(reg: Registration, item: Any) -> date:
    """MEH-3441: the date she booked, else the item's own."""
    return reg.session_date or item.event_date  # type: ignore[return-value]


def _occasion(reg: Registration, item: Any) -> tuple[date, time | None]:
    """The day and start time she booked."""
    at = reg.session_time if reg.session_date else item.event_time
    return signup_day(reg, item), at  # type: ignore[return-value]


def booked_when(reg: Registration, item: Any) -> str:
    """The day and hour she booked, for the business: one title can be many
    dates. A regular workshop with no date has only its own words (MEH-3250)."""
    if reg.session_date is None and getattr(item, "is_recurring", False):
        return str(item.recurring_schedule or "")
    return sessions_svc.text(*_occasion(reg, item))


def signup_upcoming(reg: Registration, item: Any) -> bool:
    """MEH-3250: a recurring experience is never past by its first date, and a
    course not before its last meeting (MEH-4467)."""
    return not has_started(*_occasion(reg, item)) or (
        reg.session_date is None
        and (bool(getattr(item, "is_recurring", False)) or not is_over(item))
    )


@dataclass(frozen=True)
class CancelMails:
    """What a cancel owes: the owner's email, and the places offered."""

    owner: tuple[str, OwnerCancelEmail, bool] | None  # to, message, test_cause
    offers: list[Any]  # registration_waitlist.offer_places
    # MEH-4467: her own record of it. An admin's block sends its own list.
    hers: tuple[str, RegistrantEmail, bool] | None = None


def _owner_mail(
    db: Session, reg: Registration, item: Any
) -> tuple[str, OwnerCancelEmail, bool] | None:
    """Only for a place she held, so a paid one may have been paid for."""
    if reg.event_id:
        to = owner_email(db, item.producer_id)
        owner = db.get(Producer, item.producer_id)
        test_cause = bool(owner and owner.is_test)  # MEH-2952
    else:
        host = db.get(User, item.host_user_id)
        to = str(host.email) if host and host.email else None
        test_cause = host_test_cause(host)  # MEH-2952
    if not to:
        return None
    # MEH-2884: the tab that lists this item's registrations.
    tab = "events" if reg.event_id else "experiences"
    message = OwnerCancelEmail(
        title=item.title,
        name=str(reg.name),
        session_text=booked_when(reg, item),
        manage_url=f"{settings.frontend_url}/producer/dashboard/{tab}",
        refund=SIGNUP_CANCELLED_BY_HER if costs_money(item) else "",
    )
    return to, message, test_cause


def cancel_signup(db: Session, reg: Registration) -> CancelMails:
    """Cancel a locked sign-up. One already cancelled is left as it is."""
    item = signup_item(reg)
    # MEH-4467 (46): the item's lock, which a sign-up takes too. Without it a
    # sign-up counted this place as taken while the cancel was not yet
    # committed, and joined the waitlist after the cancel found nobody there.
    lock_item(db, item)
    was_active = reg.status == "registered"
    was_waiting = reg.status == "waitlisted"
    # Read while she still holds the place: it says if she may have paid.
    hers = (
        (str(reg.email), registrant_message(reg, item), is_test_item(item))
        if was_active and reg.email and signup_upcoming(reg, item)
        else None
    )
    # MEH-3314: a waitlisted visitor leaves the list with the same link.
    # MEH-4019: an interested one too («הסרה» in the date-opened email).
    if was_active or reg.status in ("waitlisted", "interested"):
        reg.status = "cancelled"  # type: ignore[assignment]
        reg.cancelled_at = utc_now()  # type: ignore[assignment]
    # MEH-3179: a cancel before the item took place is not a booking the
    # business got. A late cancel of a past item stays counted.
    if was_active and not has_started(*_occasion(reg, item)):
        billing_ledger.void(
            db,
            kind="event_registration" if reg.event_id else "experience_registration",
            source_id=reg.id,
            item_date=signup_day(reg, item),
        )
    # MEH-3314: the freed spot goes to the first one waiting (stamped here,
    # mailed after the commit). Flush first: the session does not autoflush,
    # so without it the count below still sees the cancelled party.
    db.flush()
    if not was_active:
        # MEH-4467: she was offered a place and says no. The next one waiting
        # hears of it now, not after some later cancel.
        declined = was_waiting and reg.waitlist_offered_at is not None
        return CancelMails(
            None, waitlist.offer_open_places(db, item) if declined else []
        )
    offers = waitlist.offer_places(
        db,
        item,
        waitlist.places_to_offer(db, item, reg.session_date, reg.session_time),  # type: ignore[arg-type]
        *sessions_svc.scope(reg.session_date, reg.session_time),  # type: ignore[arg-type]
    )
    # A late cancel of a past item changes nothing for the owner — no email.
    owner = _owner_mail(db, reg, item) if signup_upcoming(reg, item) else None
    return CancelMails(owner, offers, hers)
