"""
Module:   services/order_places.py
Purpose:  The place of an order slot (MEH-4180): which pickup point or
          delivery zone a slot and an order belong to, the points the order
          menu lists, and the text kept on the order so a deleted point
          still reads. MEH-4187: pickup_points and expand_to_points, one
          week for every point unless a point has hours of its own.
          MEH-4196: SlotLoad, the cap per slot counted per place.
          MEH-4186: a delivery at shared hours is labelled with its city's zone.
          MEH-4467: tell_pickups_moved, the email when a point moves.
Touches:  producer_locations, orders, reserved bags and group buys (read),
          product_orders.place_label (via caller). Sends email.
Related:  services/product_order_slots.py (Slot.location_id / zone_name),
          routers/product_order_offer.py check_places (MEH-4172 writes).
Does NOT: decide which slots are offered (product_order_menu.offered_slots).
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime
from types import SimpleNamespace
from typing import Any, NamedTuple
from uuid import UUID

from sqlalchemy import and_, func, or_
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import set_committed_value

from app.data.site_languages import DEFAULT_LANGUAGE, LANGUAGES
from app.models import Producer, RescueOffer, RescueOrder, User
from app.models.catalog import ProducerLocation
from app.models.models import GroupBuy, GroupBuyCommit
from app.models.product_orders import (
    PRODUCT_ORDER_OPEN_STATUSES,
    ProducerOrderWindow,
    ProductOrder,
)
from app.schemas.schemas import DELIVERY_DAYS
from app.services.address_line import address_line
from app.services.buyer_language import (
    CustomerEmail,
    booking_words,
    language_site_url,
    words_in,
)
from app.services.delivery_zones import zone_names
from app.services.group_buy_pickup_place import location_out
from app.services.group_buy_pickup_text import is_delivery_only
from app.services.product_order_facts import buyer_link
from app.services.product_order_slots import Slot
from app.services.registration_emails import send_pickup_updated
from app.utils.clock import utc_now
from app.constants import GROUP_BUY_LIVE_STATUSES

# product_orders.place_label is String(255).
PLACE_LABEL_MAX = 255


def point_text(point: ProducerLocation) -> str:
    """«label, address, city» without blanks or repeats, as one line. The
    street only for an `exact` point: a home business that keeps her street
    off the site keeps it off the order too (views.pickup_address)."""
    street = point.address if point.location_precision == "exact" else None
    parts: list[str] = []
    for value in (point.label, street, point.city):
        text = (value or "").strip()
        if text and text not in parts:
            parts.append(text)
    return ", ".join(parts)[:PLACE_LABEL_MAX]


# MEH-4206: a place where customers collect an order. A market stall is one,
# the same as a pickup point; a branch (a shop with its own hours) is not.
ORDER_POINT_KINDS = ("pickup", "market_stand")


def pickup_points(db: Session, producer_id: Any) -> list[ProducerLocation]:
    """The business's own pickup places (ORDER_POINT_KINDS), oldest first."""
    return (
        db.query(ProducerLocation)
        .filter(
            ProducerLocation.producer_id == producer_id,
            ProducerLocation.kind.in_(ORDER_POINT_KINDS),
        )
        .order_by(ProducerLocation.created_at, ProducerLocation.id)
        .all()
    )


def only_places(db: Session, producer: Any) -> dict[str, str]:
    """MEH-4205: for each kind ("pickup", "delivery") with exactly one place,
    the label an order there carries. The owner's view leaves that label off:
    since MEH-4187 a business with one pickup point gets it on every order, and
    naming it on every card tells her nothing. Two or more places, or an order
    whose place is gone (its kept text differs), keep the label."""
    out: dict[str, str] = {}
    if producer is None:
        return out
    points = pickup_points(db, producer.id)
    if len(points) == 1:
        out["pickup"] = point_text(points[0])
    zones = zone_names(producer)
    if len(zones) == 1:
        out["delivery"] = next(iter(zones))
    return out


def expand_to_points(windows: list[Any], point_ids: list[Any]) -> list[Any]:
    """MEH-4187: one week for every point. A pickup window with no place
    applies to each pickup point that has no windows of its own, so a
    business with many points sets her week once (Barn2Door's master
    schedule). No points → the windows as they are; a point with its own
    windows → only those for it. Delivery windows are untouched."""
    known = set(point_ids)
    # A window at a point that is gone or no longer a pickup point offers
    # nothing; the owner screen drops it on her next save.
    windows = [w for w in windows if w.location_id is None or w.location_id in known]
    if not point_ids:
        return windows
    own = {w.location_id for w in windows if w.location_id is not None}
    shared = [p for p in point_ids if p not in own]
    out: list[Any] = []
    for window in windows:
        if window.fulfilment != "pickup" or window.location_id is not None:
            out.append(window)
            continue
        for point_id in shared:
            out.append(
                SimpleNamespace(
                    weekday=window.weekday,
                    start_time=window.start_time,
                    end_time=window.end_time,
                    fulfilment=window.fulfilment,
                    location_id=point_id,
                    zone_name=None,
                )
            )
    return out


def delivery_hour_days(db: Session, producer_id: Any) -> "DeliveryHours":
    """MEH-4821: the days of the shared delivery hours, Sunday first, and the
    zones that have hours of their own."""
    rows = (
        db.query(ProducerOrderWindow.weekday, ProducerOrderWindow.zone_name)
        .filter(
            ProducerOrderWindow.producer_id == producer_id,
            ProducerOrderWindow.fulfilment == "delivery",
        )
        .all()
    )
    shared = sorted({day for day, zone in rows if not zone})
    return DeliveryHours(
        [DELIVERY_DAYS[d] for d in shared], {str(z) for _, z in rows if z}
    )


class DeliveryHours(NamedTuple):
    """delivery_hour_days, with the rule of who gets the shared days."""

    shared: list[str]
    zones: set[str]

    def days_for(self, area: Any) -> list[str]:
        """The shared days for a city that names no day of its own; none for
        a zone with hours of its own, which is not served at the shared ones."""
        return [] if area.zone_name in self.zones else list(self.shared)


def point_days(db: Session, producer_id: Any) -> dict[Any, list[str]]:
    """MEH-4198: the days each pickup point is open, read from the order
    hours (its own windows, else the shared week), Sunday first. A point
    with no pickup hours is left out, so it keeps the days written on it."""
    point_ids = [p.id for p in pickup_points(db, producer_id)]
    if not point_ids:
        return {}
    return _days_of_points(_pickup_windows(db, [producer_id]), point_ids)


def show_point_days(db: Session, producers: list[Any]) -> None:
    """point_days on the loaded locations of listing rows that take site orders
    (MEH-4821): the map and the business page name the same days. One query."""
    points = {
        p.id: [loc for loc in p.locations if loc.kind in ORDER_POINT_KINDS]
        for p in producers
        if getattr(p, "takes_site_orders", False)
    }
    ids = [pid for pid, locations in points.items() if locations]
    if not ids:
        return
    windows: dict[Any, list[Any]] = defaultdict(list)
    for window in _pickup_windows(db, ids):
        windows[window.producer_id].append(window)
    for pid in ids:
        days = _days_of_points(windows[pid], [loc.id for loc in points[pid]])
        for loc in points[pid]:
            if loc.id in days:
                # Shown, never saved: the row does not turn dirty.
                set_committed_value(loc, "pickup_days", days[loc.id])


def _pickup_windows(db: Session, producer_ids: list[Any]) -> list[Any]:
    return (
        db.query(ProducerOrderWindow)
        .filter(
            ProducerOrderWindow.producer_id.in_(producer_ids),
            ProducerOrderWindow.fulfilment == "pickup",
        )
        .all()
    )


def _days_of_points(rows: list[Any], point_ids: list[Any]) -> dict[Any, list[str]]:
    weekdays: dict[Any, set[int]] = defaultdict(set)
    for window in expand_to_points(rows, point_ids):
        if window.location_id is not None:
            weekdays[window.location_id].add(window.weekday)
    return {
        point_id: [DELIVERY_DAYS[d] for d in sorted(days)]
        for point_id, days in weekdays.items()
    }


def menu_points(
    db: Session, producer_id: Any, slots: list[Slot]
) -> list[dict[str, Any]]:
    """The business's pickup points that the offered slots use, for the order
    form's chooser. Ordered by label so the list reads the same every time."""
    wanted = {slot.location_id for slot in slots if slot.location_id is not None}
    if not wanted:
        return []
    rows = (
        db.query(ProducerLocation)
        .filter(
            ProducerLocation.producer_id == producer_id,
            ProducerLocation.id.in_(wanted),
        )
        .all()
    )
    rows.sort(key=lambda p: (point_text(p), str(p.id)))
    # location_out keeps an `approximate` point's street off the public menu.
    keys = ("id", "label", "city", "address")
    return [{k: out[k] for k in keys} for out in map(location_out, rows) if out]


def choose_slot(
    slots: list[Slot],
    start: Any,
    fulfilment: str,
    location_id: UUID | None,
    zone_name: str | None,
) -> tuple[Slot | None, bool]:
    """The offered slot an order asks for, and whether its place is known.

    A request that names a place must match it. One that names none (a form
    from before MEH-4180, a weekly repeat made before it) matches by time
    and kind; the place is known only when every matching slot shares one.
    """
    same_time = [s for s in slots if s.start == start and s.fulfilment == fulfilment]
    if location_id is not None or zone_name is not None:
        for slot in same_time:
            if slot.location_id == location_id and slot.zone_name == zone_name:
                return slot, True
        return None, False
    if not same_time:
        return None, False
    places = {slot.place() for slot in same_time}
    return same_time[0], len(places) == 1


def same_place(slot: Slot, order: Any) -> bool:
    """Whether a slot is at the order's own place. An order with no place
    stored (before MEH-4180, or two places at one hour) fits any slot."""
    location_id = getattr(order, "pickup_location_id", None)
    zone_name = getattr(order, "delivery_zone_name", None)
    if location_id is None and zone_name is None:
        return True
    return slot.location_id == location_id and slot.zone_name == zone_name


def order_place(
    db: Session, producer_id: Any, slot: Slot, known: bool, city_zone: str | None = None
) -> dict[str, Any]:
    """The place columns written on a new order.

    MEH-4186: a delivery at the business's shared delivery hours (the only
    kind the owner's hours card writes) has no zone on its slot. Its label is
    then the zone of the buyer's city (`city_zone`), so the order card and the
    day sheet still say which zone it goes to. Only the label: the zone column
    stays the slot's, because the cap per slot, a change of time and a weekly
    repeat match orders to slots by it (place_key, same_place, choose_slot)."""
    if not known:
        return {
            "pickup_location_id": None,
            "delivery_zone_name": None,
            "place_label": city_zone if slot.fulfilment == "delivery" else None,
        }
    label = None
    if slot.location_id is not None:
        point = (
            db.query(ProducerLocation)
            .filter(
                ProducerLocation.id == slot.location_id,
                ProducerLocation.producer_id == producer_id,
            )
            .first()
        )
        label = point_text(point) if point is not None else None
    elif slot.zone_name:
        label = slot.zone_name
    elif slot.fulfilment == "delivery":
        label = city_zone
    return {
        "pickup_location_id": slot.location_id,
        "delivery_zone_name": slot.zone_name,
        "place_label": label or None,
    }


NO_PLACE: tuple[str, str] = ("", "")
# MEH-4293: the parcel fulfilment (product_order_shipping.SHIPPING; not imported
# from there, to keep this module free of the slot helpers it feeds).
SHIPPING = "shipping"


def place_key(location_id: Any, zone_name: Any) -> tuple[str, str]:
    """The same key as Slot.place(), for an order's stored place."""
    return (str(location_id or ""), zone_name or "")


class SlotLoad:
    """Open orders per start, kind and place, for the business's cap per slot
    (MEH-4196: the cap is per pickup point / delivery zone, not per hour).

    Built from (slot_start, fulfilment, pickup_location_id,
    delivery_zone_name, count) rows. An order of a kind with no place (before
    MEH-4180, or two places at one hour) counts at every place of that kind
    at its hour, so the cap is never passed; a delivery with no zone does not
    fill a pickup point. A slot with no place counts every order of its hour,
    as before MEH-4196. A parcel (MEH-4293, fulfilment «shipping») has no
    handover hour: parcels count only against parcels of the same dispatch
    day, never against a pickup or delivery slot that starts at 08:00 too."""

    def __init__(self, rows: Any) -> None:
        self._at: dict[tuple[datetime, str, tuple[str, str]], int] = defaultdict(int)
        self._hour: dict[datetime, int] = defaultdict(int)
        for start, fulfilment, location_id, zone_name, count in rows:
            key = (start, fulfilment, place_key(location_id, zone_name))
            self._at[key] += int(count)
            if fulfilment != SHIPPING:
                self._hour[start] += int(count)

    def taken(self, start: datetime, fulfilment: str, place: tuple[str, str]) -> int:
        if fulfilment == SHIPPING:
            return sum(
                n for (s, f, _), n in self._at.items() if s == start and f == SHIPPING
            )
        if place == NO_PLACE:
            return self._hour[start]
        return (
            self._at[(start, fulfilment, place)]
            + self._at[(start, fulfilment, NO_PLACE)]
        )


def load_between(
    db: Session, producer_id: Any, statuses: Any, first: datetime, last: datetime
) -> SlotLoad:
    """One business's orders in `statuses` with a start in [first, last], as
    a SlotLoad (the menu counts open orders, auto-confirm confirmed ones)."""
    rows = (
        db.query(
            ProductOrder.slot_start,
            ProductOrder.fulfilment,
            ProductOrder.pickup_location_id,
            ProductOrder.delivery_zone_name,
            func.count(ProductOrder.id),
        )
        .filter(
            ProductOrder.producer_id == producer_id,
            ProductOrder.status.in_(statuses),
            ProductOrder.slot_start >= first,
            ProductOrder.slot_start <= last,
            # MEH-4390: a custom request is for a day, not a slot: it takes
            # no seat from the business's cap per slot.
            ProductOrder.is_custom.is_(False),
        )
        .group_by(
            ProductOrder.slot_start,
            ProductOrder.fulfilment,
            ProductOrder.pickup_location_id,
            ProductOrder.delivery_zone_name,
        )
        .all()
    )
    return SlotLoad(rows)


# ---------- MEH-4467: a pickup point moved ----------


class Spot(NamedTuple):
    """Where a pickup is, without its name: a new name moves nobody."""

    full: str
    town: str
    exact: bool  # False = the site shows the town only, and so does an email
    # MEH-4467: the address only a buyer she confirmed sees; "" at an exact
    # point. DO NOT put it in an email from here: everyone waiting gets those.
    private: str = ""


PickupSpots = dict[Any, Spot]


def pickup_spots(db: Session, producer_id: Any) -> PickupSpots:
    """Every point of the business by id, and its main one under None as well:
    an order that names no point is collected there."""
    spots: PickupSpots = {}
    for loc in db.query(ProducerLocation).filter_by(producer_id=producer_id):
        full = " ".join(address_line(loc.address, loc.city).split())  # type: ignore[arg-type]
        exact = bool(loc.location_precision == "exact")
        private = "" if exact else " ".join((loc.private_pickup_address or "").split())
        spot = Spot(full, str(loc.city or ""), exact, private)
        spots[loc.id] = spot
        if loc.is_primary:
            spots[None] = spot
    return spots


def _same_place(was: Spot, now: Spot) -> bool:
    """A private address (MEH-4467) is where the buyer really goes, so once both
    have one it decides. Writing the first one, or taking it off, moves nobody."""
    if was.private and now.private:
        return (was.private, was.town) == (now.private, now.town)
    return now.full == was.full or _goes_to(was) == _goes_to(now)


def _goes_to(spot: Spot) -> str:
    return address_line(spot.private, spot.town) if spot.private else spot.full


def _spot_news(was: Spot, now: Spot, locale: str = DEFAULT_LANGUAGE) -> str:
    """ "" when the place is the same. A street the site did not show stays out."""
    if _same_place(was, now):
        return ""
    new, old = (s.full if s.exact else s.town for s in (now, was))
    words, town = booking_words(locale), words_in(locale).town
    if not new or new == old:
        return str(words.NEW_PLACE_ASK)
    # «במקום תל אביב» says nothing about a new street in Tel Aviv.
    place = town(new)
    if old and old != now.town:
        place = words.SIGNUP_INSTEAD.format(new=place, old=town(old))
    return str(words.NEW_PLACE.format(place=place))


def _said(name: str, **values: Any) -> dict[str, str]:
    """A text of booking_copy in each language a buyer may read."""
    return {
        locale: getattr(booking_words(locale), name).format(**values)
        for locale in LANGUAGES
    }


def _waiting_buyers(
    db: Session, producer_id: Any
) -> list[tuple[CustomerEmail, Any, dict[str, str], str]]:
    """(email, the point's id or None = the main one, what she waits for, its
    page) for everyone who has a reserved bag, an open order or a place in a
    live group buy that is collected at the business. An order without an
    account has no email: its page and the message on the day before already
    show the new place."""
    now, mine = utc_now(), "/my-orders"
    out: list[tuple[CustomerEmail, Any, dict[str, str], str]] = []
    bag, order_ = _said("BAG_YOURS"), _said("ORDER_YOURS")
    bags = (
        db.query(User.email, User.locale, ProducerLocation.id)
        .join(RescueOrder, RescueOrder.user_id == User.id)
        .join(RescueOffer, RescueOrder.offer_id == RescueOffer.id)
        .join(ProducerLocation, RescueOffer.producer_location_id == ProducerLocation.id)
        .filter(
            ProducerLocation.producer_id == producer_id,
            RescueOffer.pickup_end > now,
            RescueOrder.status == "reserved",
        )
    )
    out += [(CustomerEmail(e, lang), at, bag, mine) for e, lang, at in bags if e]
    groups = (
        db.query(User.email, User.locale, GroupBuy)
        .join(GroupBuyCommit, GroupBuyCommit.user_id == User.id)
        .join(GroupBuy, GroupBuyCommit.group_buy_id == GroupBuy.id)
        .filter(
            GroupBuy.producer_id == producer_id,
            GroupBuy.pickup_location_id.isnot(None),
            GroupBuyCommit.handed_at.is_(None),
            GroupBuyCommit.no_show_at.is_(None),
            User.email_verified.is_(True),
            # A finished group with no pickup time may be long over.
            or_(
                and_(
                    GroupBuy.status.in_(GROUP_BUY_LIVE_STATUSES),
                    GroupBuy.pickup_ends_at.is_(None),
                ),
                and_(
                    GroupBuy.status.in_((*GROUP_BUY_LIVE_STATUSES, "fulfilled")),
                    GroupBuy.pickup_ends_at > now,
                ),
            ),
        )
    )
    out += [
        (
            CustomerEmail(e, lang),
            gb.pickup_location_id,
            _said("GROUP_NAMED", title=gb.title),
            f"/group-buys/{gb.id}",
        )
        for e, lang, gb in groups
        if e
        and not is_delivery_only(gb.pickup_note, gb.delivery_note, gb.fulfillment_note)
    ]
    orders = (
        db.query(ProductOrder, User.email, User.locale)
        .join(User, ProductOrder.user_id == User.id)
        .filter(
            ProductOrder.producer_id == producer_id,
            ProductOrder.fulfilment == "pickup",
            ProductOrder.status.in_(PRODUCT_ORDER_OPEN_STATUSES),
            ProductOrder.slot_end > now,
            User.email_verified.is_(True),
            # A point that was deleted leaves its name on the order.
            or_(
                ProductOrder.pickup_location_id.isnot(None),
                ProductOrder.place_label.is_(None),
            ),
        )
    )
    out += [
        (
            CustomerEmail(e, lang),
            order.pickup_location_id,
            order_,
            buyer_link(order) or mine,
        )
        for order, e, lang in orders
        if e
    ]
    return out


def tell_pickups_moved(
    db: Session, producer: Producer, before: PickupSpots, background_tasks: Any
) -> int:
    """An edit moved a pickup point, or made another one the main one (already
    applied; ``before`` = ``pickup_spots`` read before it). One email a person
    for each place that moved, with everything she collects there."""
    now = pickup_spots(db, producer.id)
    news = {
        at: (was, now[at])
        for at, was in before.items()
        if at in now and _spot_news(was, now[at])
    }
    if not news:
        return 0
    people: dict[tuple[CustomerEmail, str], dict[str, set[str]]] = {}
    for email, at, what, url in _waiting_buyers(db, producer.id):
        if at in news:
            text = _spot_news(*news[at], email.locale)
            hers = people.setdefault((email, text), {})
            hers.setdefault(what[email.locale], set()).add(url)
    for (email, text), things in people.items():
        words, home = booking_words(email.locale), language_site_url(email.locale)
        what, of_what = words.AND.join(things), words.AND_OF.join(things)
        urls = set().union(*things.values())
        url = urls.pop() if len(urls) == 1 else "/my-orders"
        background_tasks.add_task(
            send_pickup_updated,
            email,
            words.THING_AT.format(thing=what, business=producer.name),
            words.PICKUP_PLACE_MOVED.format(
                things=of_what, business=producer.name, news=text
            ),
            # An order's own page comes whole, on the site she ordered on.
            (words.TO_DETAILS, f"{home}{url}" if url.startswith("/") else url),
            test_cause=bool(producer.is_test),
        )
    return len(people)
