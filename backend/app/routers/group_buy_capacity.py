"""
Module:   group_buy_capacity (router)
Purpose:  The MEH-3592 group-buy routes: a participant changes her quantity,
          a visitor joins or leaves the waitlist of a full group, and the
          business changes its caps or stops / reopens joins.
Touches:  group_buys (max_participants, max_units, joins_closed_at),
          group_buy_commits (quantity), group_buy_waitlist (rows).
Does NOT: join, leave or change status (routers/group_buys.py); decide room or
          send mail itself (services/group_buy_capacity.py).
Related:  routers/group_buys.py::commit_to_group_buy (same lock + public gate)
History:  MEH-3592 (creation).
"""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.auth import get_current_user, require_verified_email
from app.data.site_languages import LANGUAGES
from app.database import get_db
from app.models.models import (
    GroupBuy,
    GroupBuyCommit,
    GroupBuyWaitlist,
    ProducerLocation,
    User,
)
from app.rate_limit import limiter
from app.services.group_buy_join_mails import _maybe_notify_funded
from app.services.offer_supply import is_group_buy_public
from app.schemas.group_buys_requests import (
    MAX_BELOW_TARGET,
    MAX_UNITS_BELOW_TARGET,
    PICKUP_ALREADY_ENDED,
    PICKUP_BEFORE_DEADLINE,
)
from app.schemas.schemas import (
    GroupBuyQuantityUpdate,
    GroupBuySettingsUpdate,
    GroupBuyWaitlistRequest,
)
from app.services import group_buy_capacity as capacity
from app.services import prepay_refunds
from app.services.group_buy_state import move
from app.services.group_buy_goal_flap import (
    notify_below_goal,
    participant_emails,
    tell_units_changed,
)
from app.services.group_buy_notifications import (
    send_allergens_changed,
    send_pickup_changed,
)
from app.services.buyer_language import (
    booking_words,
    email_language,
    in_every_language,
    language_site_url,
    words_in,
)
from app.services.group_buy_pickup_place import own_location, place_line  # MEH-3610
from app.services.group_buy_pickup_text import (
    is_delivery_only,
    note_lines,
    pickup_window,
)
from app.services.group_buy_no_show import group_or_404
from app.services.registration_emails import send_pickup_updated  # MEH-4467
from app.utils.clock import utc_now
from app.api_errors import api_error_detail
from app.constants import GROUP_BUY_LIVE_STATUSES

router = APIRouter(prefix="/group-buys", tags=["group-buys"])

_NOT_FOUND = "קבוצת הרכישה לא נמצאה"
_NOT_OPEN = "קבוצת הרכישה אינה פתוחה להצטרפות"
_DEADLINE = "המועד האחרון חלף"


def _refuse_unless_owner(db: Session, group_buy_id: UUID, user: User) -> None:
    """IDOR (security.md): the owning business, or an admin — checked before
    the row lock, and a hidden group answers 404 to a stranger (MEH-2484)."""
    peek = db.query(GroupBuy.producer_id).filter(GroupBuy.id == group_buy_id).first()
    if not peek:
        raise HTTPException(
            status_code=404, detail=api_error_detail("group_buy_not_found", _NOT_FOUND)
        )
    if (user.producer_id and user.producer_id == peek[0]) or user.role == "admin":
        return
    if not is_group_buy_public(db, group_buy_id):
        raise HTTPException(
            status_code=404, detail=api_error_detail("group_buy_not_found", _NOT_FOUND)
        )
    raise HTTPException(
        status_code=403,
        detail=api_error_detail(
            "group_buy_forbidden", "אין הרשאה לשנות את קבוצת הרכישה הזאת"
        ),
    )


def _cap_grew(old: Any, new: Any) -> bool:
    """None is no cap: removing one, or a bigger number, is more room."""
    if old is None:
        return False
    return new is None or new > old


def _room(gb: GroupBuy) -> tuple[Any, Any, bool, tuple[int, int]]:
    """What decides how much room a group has, to compare before and after."""
    closed = gb.joins_closed_at is not None
    return gb.max_participants, gb.max_units, closed, capacity.outside(gb)


def _room_grew(before: tuple[Any, Any, bool, tuple[int, int]], gb: GroupBuy) -> bool:
    """Only a raised cap, reopened joins or a lower off-site number (MEH-4802)
    offers waitlist places (review: an unchanged save must not spend the next
    offer)."""
    old_people, old_units, was_closed, old_outside = before
    now_outside = capacity.outside(gb)
    return (
        (was_closed and gb.joins_closed_at is None)
        or _cap_grew(old_people, gb.max_participants)
        or _cap_grew(old_units, gb.max_units)
        or now_outside[0] < old_outside[0]
        or now_outside[1] < old_outside[1]
    )


def _refuse_unless_running(gb: GroupBuy) -> None:
    if gb.status not in GROUP_BUY_LIVE_STATUSES:
        raise HTTPException(
            status_code=400, detail=api_error_detail("group_buy_not_open", _NOT_OPEN)
        )
    if gb.deadline < utc_now():
        raise HTTPException(
            status_code=400,
            detail=api_error_detail("group_buy_deadline_passed", _DEADLINE),
        )


@router.patch("/{group_buy_id}/commit", response_model=None)
@limiter.limit("20/minute")  # MEH-3022
def update_commit(  # noqa: PLR0913 — FastAPI-injected args
    request: Request,
    group_buy_id: UUID,
    data: GroupBuyQuantityUpdate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    # Her commit first: a stranger learns nothing about a hidden group (review).
    if (
        not db.query(GroupBuyCommit.id)
        .filter(
            GroupBuyCommit.group_buy_id == group_buy_id,
            GroupBuyCommit.user_id == current_user.id,
        )
        .first()
    ):
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("group_buy_join_not_found", "לא נמצאה הצטרפות"),
        )
    gb = group_or_404(db, group_buy_id, lock=True)
    _refuse_unless_running(gb)
    commit = (
        db.query(GroupBuyCommit)
        .filter(
            GroupBuyCommit.group_buy_id == gb.id,
            GroupBuyCommit.user_id == current_user.id,
        )
        .first()
    )
    if not commit:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("group_buy_join_not_found", "לא נמצאה הצטרפות"),
        )
    before = int(commit.quantity or 0)
    delta = data.quantity - before
    if delta > 0:
        people, units = capacity.counts(db, gb.id)
        capacity.refuse_unless_room(gb, people, units, 0, delta)
    if delta:
        capacity.refuse_many_changes(gb, current_user)  # MEH-4900
    commit.quantity = data.quantity  # type: ignore[assignment]
    db.flush()
    lowered: list[prepay_refunds.Mail] = []
    if delta < 0:
        capacity.offer_freed_place(db, gb, background_tasks)
        # MEH-4467: she may have paid for the larger quantity already.
        lowered = prepay_refunds.group_buy_lowered_mails(db, gb, commit, before)
    if delta and not lowered:  # the refund note says the new quantity itself
        tell_units_changed(db, gb, background_tasks)
    db.commit()
    prepay_refunds.queue_mails(background_tasks, lowered)
    return {"detail": "הכמות עודכנה", "quantity": data.quantity}


@router.post("/{group_buy_id}/waitlist", status_code=201, response_model=None)
@limiter.limit("20/minute")  # MEH-3022
def join_waitlist(  # noqa: PLR0913 — FastAPI-injected args
    request: Request,
    group_buy_id: UUID,
    data: GroupBuyWaitlistRequest,
    current_user: User = Depends(require_verified_email),  # MEH-4900
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    gb = group_or_404(db, group_buy_id, lock=True)
    if not is_group_buy_public(db, gb.id):  # type: ignore[arg-type]
        raise HTTPException(
            status_code=404, detail=api_error_detail("group_buy_not_found", _NOT_FOUND)
        )
    _refuse_unless_running(gb)
    capacity.refuse_own_group(gb, current_user)  # MEH-3691
    if gb.joins_closed_at is not None:
        raise HTTPException(status_code=400, detail=capacity.JOINS_CLOSED)
    people, units = capacity.counts(db, gb.id)
    left = capacity.units_left(gb, units)
    has_room = not capacity.is_full(gb, people, units) and (
        left is None or data.quantity <= left
    )
    if has_room:
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "group_buy_has_room", "יש מקום בקבוצה, אפשר להצטרף ישירות"
            ),
        )
    joined = (
        db.query(GroupBuyCommit.id)
        .filter(
            GroupBuyCommit.group_buy_id == gb.id,
            GroupBuyCommit.user_id == current_user.id,
        )
        .first()
    )
    if joined:
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "group_buy_already_joined", "אתם כבר בקבוצת הרכישה הזאת"
            ),
        )
    waiting = (
        db.query(GroupBuyWaitlist.id)
        .filter(
            GroupBuyWaitlist.group_buy_id == gb.id,
            GroupBuyWaitlist.user_id == current_user.id,
        )
        .first()
    )
    if waiting:
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "group_buy_waitlist_already_joined", "אתם כבר ברשימת ההמתנה"
            ),
        )
    if capacity.waitlist_count(db, gb.id) >= capacity.WAITLIST_MAX:
        raise HTTPException(
            status_code=409,
            detail=api_error_detail("group_buy_waitlist_full", "רשימת ההמתנה מלאה"),
        )
    db.add(
        GroupBuyWaitlist(
            group_buy_id=gb.id, user_id=current_user.id, quantity=data.quantity
        )
    )
    db.commit()
    return {"detail": "ההרשמה לרשימת ההמתנה נקלטה"}


@router.delete("/{group_buy_id}/waitlist", response_model=None)
@limiter.limit("20/minute")  # MEH-3022
def leave_waitlist(
    request: Request,
    group_buy_id: UUID,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    # The group first, as everything that offers a place locks it.
    gb = group_or_404(db, group_buy_id, lock=True)
    row = (
        db.query(GroupBuyWaitlist)
        .filter(
            GroupBuyWaitlist.group_buy_id == gb.id,
            GroupBuyWaitlist.user_id == current_user.id,
        )
        .first()
    )
    if row is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail(
                "group_buy_waitlist_entry_not_found", "לא נמצאה הרשמה לרשימת ההמתנה"
            ),
        )
    declined = row.offered_at is not None
    db.delete(row)
    db.flush()
    if declined:
        # MEH-4467: she was offered a place and says no. The next one waiting
        # hears of it now, not after some later cancel.
        capacity.offer_freed_place(db, gb, background_tasks)
    db.commit()
    return {"detail": "יצאת מרשימת ההמתנה"}


_PICKUP_FIELDS = {"pickup_starts_at", "pickup_ends_at"}
# MEH-3610: what a participant needs to collect safely can still be fixed once
# joining closed — the time, the branch, the allergens.
_AFTER_CLOSE_FIELDS = _PICKUP_FIELDS | {"pickup_location_id", "allergens"}


def _set_pickup_window(
    db: Session,
    gb: GroupBuy,
    data: GroupBuySettingsUpdate,
    background_tasks: BackgroundTasks,
) -> None:
    """MEH-3597: the window, never starting before joining closes. A change
    on a group people already joined emails each of them the new time."""
    if data.pickup_starts_at is not None and data.pickup_starts_at < gb.deadline:
        raise HTTPException(status_code=400, detail=PICKUP_BEFORE_DEADLINE)
    if (gb.pickup_starts_at, gb.pickup_ends_at) == (
        data.pickup_starts_at,
        data.pickup_ends_at,
    ):  # type: ignore[comparison-overlap]
        return
    # MEH-3735: a new end that already passed would let the business mark
    # «לא הגיע» before anyone could come. An unchanged window is let through above.
    if data.pickup_ends_at is not None and data.pickup_ends_at <= utc_now():
        raise HTTPException(status_code=400, detail=PICKUP_ALREADY_ENDED)
    first = gb.pickup_starts_at is None
    gb.pickup_starts_at = data.pickup_starts_at  # type: ignore[assignment]
    gb.pickup_ends_at = data.pickup_ends_at  # type: ignore[assignment]
    # MEH-3610: one reminder per pickup time, not per group — a moved pickup
    # is reminded again before its new date.
    gb.pickup_reminder_sent_at = None  # type: ignore[assignment]
    # A delivery-only group shows no pickup time, so nobody is told of one.
    if is_delivery_only(gb.pickup_note, gb.delivery_note, gb.fulfillment_note):  # type: ignore[arg-type]
        return
    emails = participant_emails(db, gb)
    if emails:
        capacity.refuse_many_notices(gb, "pickup", background_tasks)  # MEH-4900
        # By id, not the relationship: a branch set in this same request is
        # not flushed yet, and the relationship would still say the old one.
        branch = (
            db.get(ProducerLocation, gb.pickup_location_id)
            if gb.pickup_location_id
            else None
        )
        background_tasks.add_task(
            send_pickup_changed,
            emails,
            str(gb.title),
            str(gb.id),
            in_every_language(
                lambda at: pickup_window(
                    gb.pickup_starts_at,  # type: ignore[arg-type]
                    gb.pickup_ends_at,  # type: ignore[arg-type]
                    booking_words(at),
                )
            ),
            in_every_language(
                lambda at: note_lines(
                    gb.pickup_note,  # type: ignore[arg-type]
                    gb.delivery_note,  # type: ignore[arg-type]
                    booking_words(at),
                )
            ),
            first=first,
            place=in_every_language(lambda at: place_line(branch, at)),
            test_cause=bool(gb.producer and gb.producer.is_test),  # MEH-2952
        )


def _set_allergens_and_place(
    db: Session,
    gb: GroupBuy,
    data: GroupBuySettingsUpdate,
    background_tasks: BackgroundTasks,
) -> None:
    """MEH-3610: allergens and the pickup branch; an explicit null clears
    either, a field left out is unchanged. A real allergen change on a group
    people already joined emails each of them (safety: she joined on the old
    list)."""
    sent = data.model_fields_set
    new_list = False
    if "allergens" in sent and (gb.allergens or None) != (data.allergens or None):
        gb.allergens = data.allergens  # type: ignore[assignment]
        new_list = True
    where = _move_branch(db, gb, data) if "pickup_location_id" in sent else {}
    emails = participant_emails(db, gb) if new_list or where else []
    test_cause = bool(gb.producer and gb.producer.is_test)  # MEH-2952
    if emails and new_list:
        capacity.refuse_many_notices(gb, "allergens", background_tasks)  # MEH-4900
    if emails and where:
        capacity.refuse_many_notices(gb, "place", background_tasks)
    if emails and not where:
        background_tasks.add_task(
            send_allergens_changed,
            emails,
            str(gb.title),
            str(gb.id),
            test_cause=test_cause,
        )
        return
    # Both changed in one save: one email, the allergens first (safety).
    for email in emails:  # MEH-4467
        locale = email_language(email)
        words = booking_words(locale)
        also = words.GROUP_ALLERGENS_ALSO if new_list else ""
        background_tasks.add_task(
            send_pickup_updated,
            email,
            words.GROUP_NAMED.format(title=gb.title),
            words.GROUP_UPDATED.format(title=gb.title, news=f"{also}{where[locale]}"),
            (words.TO_GROUP, f"{language_site_url(locale)}/group-buys/{gb.id}"),
            test_cause=test_cause,
        )


def _move_branch(
    db: Session, gb: GroupBuy, data: GroupBuySettingsUpdate
) -> dict[str, str]:
    """Set the pickup branch. The sentence for whoever joined, in each language
    she may read, or {} when it is the same place or does not concern them."""
    place_before = _place_of(db, gb)
    gb.pickup_location_id = own_location(  # type: ignore[assignment]
        db, gb.producer_id, data.pickup_location_id
    )
    place = _place_of(db, gb)
    # A new pickup time in the same save sends its own email, which names the
    # place; a delivery-only group shows no place.
    if (
        place in ("", place_before)
        or _moves_window(gb, data)
        or (gb.pickup_ends_at and gb.pickup_ends_at <= utc_now())
        or is_delivery_only(gb.pickup_note, gb.delivery_note, gb.fulfillment_note)  # type: ignore[arg-type]
    ):
        return {}

    def news(locale: str) -> str:
        words, town = booking_words(locale), words_in(locale).town
        where = town(place)
        if place_before:
            where = words.SIGNUP_INSTEAD.format(new=where, old=town(place_before))
        return str(words.GROUP_NEW_PLACE.format(place=where))

    return {locale: news(locale) for locale in LANGUAGES}


def _moves_window(gb: GroupBuy, data: GroupBuySettingsUpdate) -> bool:
    return "pickup_starts_at" in data.model_fields_set and (
        gb.pickup_starts_at,
        gb.pickup_ends_at,
    ) != (data.pickup_starts_at, data.pickup_ends_at)  # type: ignore[comparison-overlap]


def _place_of(db: Session, gb: GroupBuy) -> str:
    """By id: a branch set in this request is not flushed yet."""
    if not gb.pickup_location_id:
        return ""
    line = place_line(db.get(ProducerLocation, gb.pickup_location_id))
    return line.removeprefix("איפה: ").strip()


def _set_outside(
    gb: GroupBuy, data: GroupBuySettingsUpdate, people: int, units: int
) -> None:
    """MEH-4802: what the business took off the site. A number above the free
    places is lowered to them, as on an event (events.py _trim_outside_to_cap)."""
    if data.outside_participants is not None:
        new_people = data.outside_participants
        if gb.max_participants:
            new_people = min(new_people, max(0, int(gb.max_participants) - people))
        gb.outside_participants = new_people  # type: ignore[assignment]
    if data.outside_units is not None:
        new_units = data.outside_units
        if gb.max_units is not None:
            new_units = min(new_units, max(0, int(gb.max_units) - units))
        gb.outside_units = new_units  # type: ignore[assignment]


OUTSIDE_LAST_CALL = "ב-24 השעות שלפני המועד האחרון אי אפשר להוריד את הקבוצה מתחת ליעד"


def _settle_goal(
    db: Session, gb: GroupBuy, people: int, background_tasks: BackgroundTasks
) -> None:
    """MEH-4802: a new off-site number can take the group to its goal or below
    it, with the same status change and the same one-time emails as a join or a
    leave (group_buys.py)."""
    reached = capacity.at_goal(gb, people)
    if gb.status == "open" and reached:
        move(gb, "funded")
        _maybe_notify_funded(gb, db, background_tasks)
    elif gb.status == "funded" and not reached:
        # Kickstarter's rule holds for the owner too: a drop on the last day
        # would cancel the group for everyone (the daily job, MEH-3287).
        if gb.deadline - utc_now() < capacity.LAST_CALL:
            raise HTTPException(
                status_code=400,
                detail=api_error_detail(
                    "group_buy_last_call_outside_refused", OUTSIDE_LAST_CALL
                ),
            )
        move(gb, "open")
        notify_below_goal(db, gb, background_tasks, someone_left=False)


def _set_max_participants(gb: GroupBuy, maximum: int | None, people: int) -> None:
    # Eventbrite: capacity can change, never below what is already sold.
    if maximum is not None and maximum < people:
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "group_buy_max_below_joined",
                "כבר הצטרפו {joined_people}, אי אפשר להגביל לפחות מזה",
                joined_people=people,
            ),
        )
    if maximum is not None and maximum < gb.min_participants:
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "group_buy_max_below_target",
                MAX_BELOW_TARGET,
                min_participants=gb.min_participants,
            ),
        )
    gb.max_participants = maximum  # type: ignore[assignment]


def _set_max_units(gb: GroupBuy, maximum: int | None, units: int, people: int) -> None:
    if maximum is not None and maximum < units:
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "group_buy_max_units_below_ordered",
                "כבר הוזמנו {ordered_units} יחידות, אי אפשר להגביל לפחות מזה",
                ordered_units=units,
            ),
        )
    # MEH-4467: everyone takes a unit at least, so such a group never gets there.
    if maximum is not None and people < gb.min_participants > maximum:
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "group_buy_max_units_below_target",
                MAX_UNITS_BELOW_TARGET,
                min_participants=gb.min_participants,
            ),
        )
    gb.max_units = maximum  # type: ignore[assignment]


def _set_caps(
    gb: GroupBuy, data: GroupBuySettingsUpdate, people: int, units: int
) -> None:
    """Never below what is taken, on the site and off it (MEH-4802). An
    off-site number sent with the cap is the one that counts."""
    out_people, out_units = capacity.outside(gb)
    if data.outside_participants is not None:
        out_people = data.outside_participants
    if data.outside_units is not None:
        out_units = data.outside_units
    sent = data.model_fields_set
    if "max_participants" in sent:
        _set_max_participants(gb, data.max_participants, people + out_people)
    if "max_units" in sent:
        _set_max_units(gb, data.max_units, units + out_units, people + out_people)


@router.patch("/{group_buy_id}/settings", response_model=None)
@limiter.limit("30/minute")  # MEH-3022
def update_group_buy_settings(  # noqa: PLR0913 — FastAPI-injected args
    request: Request,
    group_buy_id: UUID,
    data: GroupBuySettingsUpdate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    _refuse_unless_owner(db, group_buy_id, current_user)
    gb = group_or_404(db, group_buy_id, lock=True)
    sent = data.model_fields_set
    # MEH-3597: the pickup time can still change once joining has closed —
    # that is when a business most needs to move it. Everything else waits
    # for a running group.
    if not (sent <= _AFTER_CLOSE_FIELDS and gb.status in GROUP_BUY_LIVE_STATUSES):
        _refuse_unless_running(gb)
    before = _room(gb)
    people, units = capacity.counts(db, gb.id)
    _set_caps(gb, data, people, units)
    # The place before the mails below: they name it (MEH-4467).
    _set_allergens_and_place(db, gb, data, background_tasks)
    _set_outside(gb, data, people, units)
    # The pickup time before the goal: the funded email names it (MEH-4467).
    if "pickup_starts_at" in sent:  # MEH-3597: the schema sends both or neither
        _set_pickup_window(db, gb, data, background_tasks)
    if capacity.outside(gb)[0] != before[3][0]:
        _settle_goal(db, gb, people, background_tasks)
    if data.joins_open is not None:
        gb.joins_closed_at = (
            None if data.joins_open else (gb.joins_closed_at or utc_now())  # type: ignore[assignment]
        )
    db.flush()
    if _room_grew(before, gb):
        capacity.offer_freed_place(db, gb, background_tasks)
    db.commit()
    return {
        "detail": "ההגדרות נשמרו",
        "max_participants": gb.max_participants,
        "max_units": gb.max_units,
        "outside_participants": gb.outside_participants,
        "outside_units": gb.outside_units,
        "status": gb.status,
        "joins_closed": gb.joins_closed_at is not None,
        "pickup_starts_at": gb.pickup_starts_at,
        "pickup_ends_at": gb.pickup_ends_at,
        "allergens": gb.allergens,
        "pickup_location_id": gb.pickup_location_id,
    }
