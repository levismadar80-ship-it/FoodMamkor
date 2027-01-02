# guard-ok: new module, passes mypy --strict; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   booking_still_true
Purpose:  Whether a queued email about a sign-up, a surprise bag, a group buy
          or the delivery waiting list is still true when its turn comes.
Touches:  reads; `_put_right` corrects the queued row, `_date_opened` and
          `_town_open` give back a «told once» (their docstrings).
Does NOT: decide who is mailed in the first place (each area's own sender).
Related:  email_still_true.py (calls these) · email_outbox `about`.
History:  MEH-4467 (creation)

A row with no `about` was queued before the column existed and goes out as it
always did. A cause that was deleted makes a promise untrue.
"""

import uuid
from collections.abc import Callable
from datetime import datetime
from html import escape
from typing import Any

from sqlalchemy.orm import Session

from app.data.site_languages import LANGUAGES
from app.models.models import (
    DeliveryWaitlistEntry,
    Event,
    Experience,
    GroupBuy,
    GroupBuyCommit,
    GroupBuyWaitlist,
    Registration,
    RescueOrder,
    User,
)
from app.services.buyer_language import booking_words, day_in
from app.services.registration_emails import _one_line

Check = Callable[[Session, Any, datetime], bool]


def cause_ref(what: str, row_id: Any) -> str:
    """The value of email_outbox.about: «registration:<id>»."""
    return f"{what}:{row_id}"


def _cause(db: Session, row: Any, what: str, model: Any) -> Any:
    kind, _, row_id = str(row.about or "").partition(":")
    if kind != what:
        raise ValueError(f"{row.kind} is about {kind or 'nothing'}, not {what}")
    return db.get(model, uuid.UUID(row_id), populate_existing=True)


def _body_lines(row: Any) -> list[str]:
    return [_one_line(line) for line in str(row.body or "").splitlines()]


def _put_right(row: Any, label: str, value: str) -> bool:
    """The «label: value» line of the email says today's `value`, corrected in
    place when it said an older one. False: there is no value now, or the old
    one was not found in the html part, so the email cannot be put right. A
    label that is not in the email is no answer either way."""
    old = next((x for x in _body_lines(row) if x.startswith(f"{label}: ")), "")
    now = f"{label}: {_one_line(value)}"
    # The whole value: «Example 1» is not still true of «Example 12».
    # «value (instead of the old one)» gives the value too.
    instead = [
        booking_words(at).SIGNUP_INSTEAD.partition("{old}")[0].format(new=now)
        for at in LANGUAGES
    ]
    if not old or old == now or old.startswith(tuple(instead)):
        return True
    if not value:
        return False
    if row.html:
        plain, bold = escape(f"{label}: "), f"<b>{escape(label)}:</b> "
        was, new = (escape(x.partition(": ")[2]) for x in (old, now))
        html = str(row.html).replace(plain + was, plain + new)
        html = html.replace(bold + was, bold + new)
        if html == row.html:
            return False
        row.html = html
    row.body = "\n".join(
        now if _one_line(x) == old else x for x in str(row.body).splitlines()
    )
    return True


# ---------- sign-ups to events and workshops ----------


def _facts_of_today(row: Any, reg: Registration, item: Event | Experience) -> bool:
    """The date, the hour, the place and the price in the email are the ones of
    today, corrected if the business changed them since. Dropping the email
    could lose news that is only in it. False only when it cannot be put right,
    or a «tomorrow» whose day moved."""
    # Lazy: booking_cancellations reaches email_outbox.
    from app.services.booking_cancellations import registrant_message
    from app.services.signup_price import price_text

    price: Any
    if isinstance(item, Event):
        price, has_day = item.price, True
    else:
        price = item.price_per_person
        # A regular workshop names its schedule, not its first date.
        has_day = reg.session_date is not None or not (
            item.is_recurring or item.by_arrangement
        )
    # In every language: she may have changed hers since it was written.
    for at in LANGUAGES:
        m = registrant_message(reg, item, at)
        words = booking_words(at)
        when = f"{m.date_text}, {m.time_text}" if m.time_text else m.date_text
        facts = [
            (words.PLACE, m.place),
            (words.HOW_MANY_PEOPLE, str(reg.party_size or 1)),  # MEH-4821
        ]
        if has_day:
            said = [x for x in _body_lines(row) if x.startswith(f"{words.WHEN}: ")]
            if row.kind == "registration_reminder" and said:
                if not (m.date_text and m.date_text in said[0]):
                    return False
            facts += [(words.WHEN, when), (words.ITEM_MOVED_WHEN, when)]
        if not item.price_on_request:
            now = price_text(price, words)
            facts += [(words.PRICE, now), (words.PRICE_EACH, now)]
        if not all(_put_right(row, k, v) for k, v in facts if v):
            return False
    return True


def _signup(*statuses: str, facts: bool = False) -> Check:
    def check(db: Session, row: Any, now: datetime) -> bool:
        if not row.about:
            return True
        reg = _cause(db, row, "registration", Registration)
        if reg is None or str(reg.status) not in statuses:
            return False
        return not facts or _facts_of_today(row, reg, reg.event or reg.experience)

    return check


def _waitlist_link(db: Session, row: Any, now: datetime) -> bool:
    """As an offer, for any place: the form may have asked for fewer people
    than her row (MEH-4821)."""
    return _waitlist_offer(db, row, now, whole_party=False)


def _waitlist_offer(
    db: Session, row: Any, now: datetime, whole_party: bool = True
) -> bool:
    """She still waits, and there is still room for all of her party."""
    if not row.about:
        return True
    # Lazy: registration_waitlist reaches email_outbox.
    from app.services.registration_waitlist import places_to_offer

    reg = _cause(db, row, "registration", Registration)
    if reg is None or str(reg.status) != "waitlisted":
        return False
    item = reg.event or reg.experience
    places = places_to_offer(db, item, reg.session_date, reg.session_time)
    need = int(reg.party_size or 1) if whole_party else 1
    return places is None or places >= need


def _waitlist_closed(db: Session, row: Any, now: datetime) -> bool:
    """The sign-ups did not come back since the email was written."""
    if not row.about:
        return True
    # Lazy, as above.
    from app.services.registration_waitlist import takes_signups

    reg = _cause(db, row, "registration", Registration)
    if reg is None or str(reg.status) != "waitlisted":
        return False
    return not takes_signups(db, reg.event or reg.experience)


def _date_opened(db: Session, row: Any, now: datetime) -> bool:
    """The date in the email can still be booked. She is told once ever, so an
    email that is dropped gives her that once back: the date that is open now
    is queued in its place, or the next one that opens."""
    if not row.about:
        return True
    # Lazy: experience_interest imports email_outbox.
    from app.services import experience_interest as interest

    reg = _cause(db, row, "registration", Registration)
    if reg is None or str(reg.status) != "interested":
        return False
    first = interest._first_open_date(reg.experience)
    if first and interest.page_is_up(db, reg.experience):
        if any(day_in(at, *first) in _one_line(row.body) for at in LANGUAGES):
            return True
    reg.interest_notified_at = None
    db.flush()
    interest.notify_date_opened(db, reg.experience)
    return False


# ---------- surprise bags ----------


def _bag(status: str, before_pickup_ends: bool = True) -> Check:
    def check(db: Session, row: Any, now: datetime) -> bool:
        if not row.about:
            return True
        order = _cause(db, row, "rescue_order", RescueOrder)
        if order is None or str(order.status) != status:
            return False
        return not before_pickup_ends or bool(order.offer.pickup_end > now)

    return check


# ---------- group buys ----------


def _pickup_of_today(row: Any, gb: GroupBuy) -> bool:
    """The pickup time in the email is the one set now, corrected if it moved.
    Not in the reminder: it says when to come, and the new time has its own."""
    # Lazy: group_buy_pickup_text is on the senders' import graph.
    from app.services.group_buy_pickup_text import pickup_window

    before = row.body
    for at in LANGUAGES:
        words = booking_words(at)
        label = words.PICKUP_TIME.partition(":")[0]
        window = pickup_window(gb.pickup_starts_at, gb.pickup_ends_at, words)  # type: ignore[arg-type]  # pickup_window takes None for an open end; mypy sees Column[datetime] for both columns
        if not _put_right(row, label, window):
            return False
    return bool(row.kind != "group_buy_pickup_reminder" or row.body == before)


def _group_still(*statuses: str, member: bool = False, pickup: bool = False) -> Check:
    """`member`: the reader is still in it. `pickup`: the pickup time too."""

    def check(db: Session, row: Any, now: datetime) -> bool:
        if not row.about:
            return True
        gb = _cause(db, row, "group_buy", GroupBuy)
        if gb is None or str(gb.status) not in statuses:
            return False
        if member and not _reader_has(db, row, gb, GroupBuyCommit):
            return False
        return not pickup or _pickup_of_today(row, gb)

    return check


def _reader_has(db: Session, row: Any, gb: GroupBuy, model: Any) -> bool:
    return (
        db.query(model.id)
        .join(User, User.id == model.user_id)
        .filter(model.group_buy_id == gb.id, User.email == row.to_email)
        .first()
        is not None
    )


def _group_place(db: Session, row: Any, now: datetime) -> bool:
    """She still waits, and the group still has room."""
    if not row.about:
        return True
    # Lazy: group_buy_capacity imports the senders.
    from app.services import group_buy_capacity as capacity

    gb = _cause(db, row, "group_buy", GroupBuy)
    return (
        gb is not None
        and capacity.takes_joins(gb)
        and not capacity.is_full(gb, *capacity.counts(db, gb.id))
        and _reader_has(db, row, gb, GroupBuyWaitlist)
    )


def _group_no_show(db: Session, row: Any, now: datetime) -> bool:
    if not row.about:
        return True
    commit = _cause(db, row, "group_buy_commit", GroupBuyCommit)
    return commit is not None and commit.no_show_at is not None


# ---------- the delivery waiting list ----------


def _town_open(db: Session, row: Any, now: datetime) -> bool:
    """She did not ask to stop, and the business still delivers there. She is
    told once, so an email that is dropped gives her that once back."""
    if not row.about:
        return True
    # Lazy: delivery_waitlist imports the senders.
    from app.services.delivery_waitlist import still_reached

    entry = _cause(db, row, "delivery_waitlist", DeliveryWaitlistEntry)
    if entry is None:
        return False
    if not still_reached(db, entry):
        entry.notified_at = None
        return False
    return True


CHECKS: dict[str, Check] = {
    "visitor_confirmation": _signup("registered", facts=True),
    "waitlist_confirmation": _signup("waitlisted"),
    "registration_reminder": _signup("registered", facts=True),
    "registration_moved": _signup("registered", facts=True),
    "registration_updated": _signup("registered", facts=True),
    "registration_repeat": _signup("registered", "waitlisted"),
    "waitlist_personal_link": _waitlist_link,
    "waitlist_closed": _waitlist_closed,
    "owner_new_registration": _signup("registered"),
    "owner_new_interest": _signup("interested"),
    "waitlist_offer": _waitlist_offer,
    "interest_date_opened": _date_opened,
    "rescue_reserved": _bag("reserved"),
    "rescue_business": _bag("reserved"),
    "rescue_reminder": _bag("reserved"),
    "rescue_reminder_eve": _bag("reserved"),
    "rescue_no_show": _bag("no_show", before_pickup_ends=False),
    "group_buy_join_confirmed": _group_still("open", member=True),
    "group_buy_goal_reached": _group_still("funded", member=True, pickup=True),
    "group_buy_final_price": _group_still("funded", member=True),
    "group_buy_below_goal": _group_still("open", member=True),
    "group_buy_pickup_changed": _group_still(
        "open", "funded", member=True, pickup=True
    ),
    "group_buy_pickup_reminder": _group_still("funded", member=True, pickup=True),
    # Also once the group is done: the food may be at her home. Not asked if she
    # is a member: whoever changed her address since would not be found.
    "group_buy_allergens_changed": _group_still("open", "funded", "fulfilled"),
    "group_buy_funded": _group_still("funded"),
    "group_buy_joined": _group_still("funded"),
    # Joining may have closed meanwhile; the count stays the last one.
    "group_buy_units_changed": _group_still("funded"),
    "group_buy_below_goal_business": _group_still("open"),
    "group_buy_back_at_goal_business": _group_still("funded"),
    "group_buy_waitlist_place": _group_place,
    "group_buy_no_show": _group_no_show,
    "delivery_city_opened": _town_open,
}
