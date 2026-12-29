"""
Module:   review_signed_up
Purpose:  Whether an account signed up on the site for an event or a workshop
          of one business that already took place. Proof of contact for a first
          review (routers/reviews.py guard 3), beside a click, an invite link
          and a received order.
Touches:  registrations, events, experiences, users (read only, one query).
Does NOT: put «הזמנה דרך מהמקור» on the review: a sign-up is not an order
          (review_ordered_here.py). Does not know who came: the owner's
          «לא הגיע» refuses, an unmarked sign-up counts.
Related:  services/retention_purge.py (sign-ups are deleted 30 days after the
          date, so this proof lasts that long)
History:  Refs MEH-4467 (creation, 29/12/2026, Sapir's go)
"""

from uuid import UUID

from sqlalchemy import and_, func, or_
from sqlalchemy.orm import Session

from app.models.models import Event, Experience, Registration, User
from app.utils.clock import israel_today


def signed_up_and_took_place(db: Session, producer_id: UUID, user: User) -> bool:
    """A sign-up carries an email and no account, so it is matched only to an
    account that proved the address is hers: anyone can type one."""
    if not user.email_verified or not user.email:
        return False
    today = israel_today()
    # A recurring workshop's own date is a placeholder, so only a sign-up for
    # one of its dates says when it took place.
    workshop_day = func.coalesce(Registration.session_date, Experience.event_date)
    dated = or_(
        Registration.session_date.isnot(None), Experience.is_recurring.isnot(True)
    )
    found = (
        db.query(Registration.id)
        .outerjoin(Event, Event.id == Registration.event_id)
        .outerjoin(Experience, Experience.id == Registration.experience_id)
        .outerjoin(User, User.id == Experience.host_user_id)
        .filter(
            func.lower(Registration.email) == str(user.email).lower(),
            Registration.status == "registered",
            Registration.attendance.is_distinct_from("no_show"),
            or_(
                and_(Event.producer_id == producer_id, Event.event_date < today),
                and_(User.producer_id == producer_id, dated, workshop_day < today),
            ),
        )
        .first()
    )
    return found is not None
