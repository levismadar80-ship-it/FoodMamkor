"""
Module:   available_on
Purpose:  «מתי?» on the businesses list (MEH-4074, Sapir 22/12/2026): which
          businesses a customer can receive from on one Israel date, in any
          way: a delivery day, a pickup day, opening hours, or an open
          site-order slot. Businesses that stated no day are kept apart, so
          the list shows them last («בתיאום מראש») instead of hiding them.
Touches:  Reads producers, delivery_areas, producer_locations and what
          order_date_filter reads. Writes nothing. A fixed number of queries.
Does NOT: replace ?order_date= (services/order_date_filter.py), which answers
          only for site orders and is what the MCP server's tool promises.
          Does NOT own a rule: the cutoff and festival rule is next_handover's,
          the slots order_date_filter's, the hours grammar the chat's.
Related:  services/producer_listing.py build_producers_query (the caller),
          services/store_condition.py on_site_condition (the SQL twin of the
          store arm), schemas/producer_out.py `date_match`.
History:  MEH-4074 (creation)

Each way to receive answers YES, NO or ASK (no day stated). A business is a
day match on any YES, «בתיאום מראש» on any ASK, and out when all are NO.
"""

from dataclasses import dataclass
from datetime import date, datetime
from typing import Any, Literal

from sqlalchemy import ColumnElement
from sqlalchemy.orm import Session, selectinload

from app.data.cities import places_within, town_key
from app.models import Producer
from app.models.utc_datetime import as_utc
from app.schemas.schemas import DELIVERY_DAYS
from app.services.hebrew_calendar import festival_days
from app.services.next_handover import Cutoff, offered_on, row_cutoff, window_cutoff
from app.services.order_date_filter import (
    _site_order_rows,
    order_date_fulfilment,
    order_date_ids,
    slot_day_answers,
)
from app.services.order_places import ORDER_POINT_KINDS
from app.services.producer_listing import is_business
from app.services.product_order_delivery import area_of
from app.services.product_order_menu import closed_days
from app.services.product_order_slots import israel_weekday
from app.services.store_condition import visits_by_arrangement
from app.services.store_hours import read_week
from app.utils.clock import ISRAEL_TZ, utc_now

Answer = Literal["yes", "no", "ask"]


@dataclass(frozen=True)
class DayMatch:
    """The two groups the list shows for one date."""

    by_day: frozenset[Any]
    by_arrangement: frozenset[Any]


@dataclass(frozen=True)
class DayFilters:
    """What the listing query applies for ?order_date= and ?available_on=.
    `first` is the leading order key: FALSE sorts before TRUE, so arrangement
    comes last under every sort."""

    conditions: tuple[ColumnElement[bool], ...]
    first: tuple[ColumnElement[bool], ...]
    match: DayMatch | None

    def attach(self, rows: list[Any]) -> None:
        if self.match is None:
            return
        for row in rows:
            row.date_match = "day" if row.id in self.match.by_day else "arrangement"


@dataclass(frozen=True)
class _Ask:
    """One request: the date, and the clock and city it is read against.
    `towns` is what she asked for, `cities` every spelling of a place in them."""

    day: date
    now: datetime
    towns: list[str]
    cities: frozenset[str] | None

    def in_scope(self, city: str | None) -> bool:
        return self.cities is None or (city or "").lower() in self.cities


def _asked_towns(filters: dict[str, Any]) -> list[str]:
    asked = [
        filters.get("delivery_city"),
        *(filters.get("delivery_cities") or []),
        filters.get("near_city"),
    ]
    names = [c.strip() for c in asked if c and c.strip()]
    return names


def _by_days(
    days: list[str] | None, cutoff: Cutoff | None, producer: Any, ask: _Ask
) -> Answer:
    if not days:
        return "ask"
    if DELIVERY_DAYS[israel_weekday(ask.day)] not in days:
        return "no"
    return (
        "yes" if offered_on(ask.day, cutoff, closed_days(producer), ask.now) else "no"
    )


def _by_hours(raw: str, ask: _Ask) -> Answer:
    week = read_week(raw)
    if week is None or ask.day in festival_days(ask.day.year):
        return "ask"
    ranges = week.hours.get(israel_weekday(ask.day), [])
    local = ask.now.astimezone(ISRAEL_TZ)
    if ask.day == local.date():
        minute = local.hour * 60 + local.minute
        ranges = [r for r in ranges if r[1] > minute]
    if ranges:
        return "yes"
    return "no" if week.whole else "ask"


def _delivery_answers(
    producer: Any, business: Cutoff | None, ask: _Ask
) -> list[Answer]:
    if not producer.offers_delivery:
        return []
    areas: list[Any] = list(producer.delivery_areas)
    # An excluded town beats a row of its own, as in product_order_delivery.delivers_to.
    excluded = producer.delivery_excluded_cities or []  # guard-ok: rows carry the days
    left_out = {town_key(name) for name in excluded}
    found: list[Any] = [area_of(areas, town, excluded) for town in ask.towns]
    rows = [a for a in found if a is not None]
    if not ask.towns:
        rows = [a for a in areas if town_key(a.city) not in left_out]
    if not rows:
        # Nationwide, or «משלוחים» with no cities listed: no day was stated.
        # With rows for other cities only, it does not reach this one.
        listed = producer.delivery_areas and not producer.delivery_nationwide
        return [] if listed else ["ask"]
    # Nationwide and no city asked: the rest of the country has no stated day.
    rest: list[Answer] = (
        ["ask"] if producer.delivery_nationwide and ask.cities is None else []
    )
    return rest + [
        _by_days(
            # delivery_day: rows saved before several days per city (MEH-3484).
            a.delivery_days or ([a.delivery_day] if a.delivery_day else None),
            row_cutoff(a.order_cutoff_day, a.order_cutoff_time) or business,
            producer,
            ask,
        )
        for a in rows
    ]


def _point_answers(producer: Any, business: Cutoff | None, ask: _Ask) -> list[Answer]:
    found: list[Answer] = []
    for loc in producer.locations:
        if loc.kind not in ORDER_POINT_KINDS or not ask.in_scope(loc.city):
            continue
        hours = (loc.opening_hours or "").strip()
        if not loc.pickup_days and hours and not visits_by_arrangement(producer):
            found.append(_by_hours(hours, ask))
            continue
        cutoff = row_cutoff(loc.order_cutoff_day, loc.order_cutoff_time) or business
        found.append(_by_days(loc.pickup_days, cutoff, producer, ask))
    return found


def _has_points(producer: Any) -> bool:
    return any(loc.kind in ORDER_POINT_KINDS for loc in producer.locations)


def _is_in_scope(producer: Any, ask: _Ask) -> bool:
    """Its own city, or its primary location's."""
    primary = next((loc for loc in producer.locations if loc.is_primary), None)
    own = ask.in_scope(producer.city)
    return own or bool(primary and ask.in_scope(primary.city))


def _store_answers(producer: Any, ask: _Ask) -> list[Answer]:
    """store_condition.walk_in_store_condition, asked about one day; a store
    «בתיאום מראש» is visited by appointment, so it is an ASK."""
    if not producer.has_physical_location or not _is_in_scope(producer, ask):
        return []
    if producer.by_arrangement:
        return ["ask"]
    primary = next((loc for loc in producer.locations if loc.is_primary), None)
    raw = ((primary and primary.opening_hours) or "").strip()
    raw = raw or (producer.opening_hours or "").strip()
    return [_by_hours(raw, ask)] if raw else []


def _answers(
    producer: Any, fulfilment: str | None, ask: _Ask, *, site_orders: bool
) -> list[Answer]:
    found: list[Answer] = []
    business = window_cutoff(producer.order_window)
    # A business that takes site orders hands over by its slots, which the
    # caller already read; only walking into its store is a separate answer.
    if fulfilment != "pickup" and not site_orders:
        found += _delivery_answers(producer, business, ask)
    if fulfilment != "delivery":
        found += _store_answers(producer, ask)
        if not site_orders:
            found += _point_answers(producer, business, ask)
    stated = found or site_orders or producer.offers_delivery or _has_points(producer)
    if not stated and fulfilment != "delivery" and _is_in_scope(producer, ask):
        return ["ask"]  # its card says «בתיאום מראש» for the same reason
    return found


def _day_match(db: Session, filters: dict[str, Any]) -> DayMatch | None:
    """The two groups for `filters["available_on"]`, or None when not asked."""
    day = filters.get("available_on")
    if not day:
        return None
    fulfilment = order_date_fulfilment(filters)
    towns = _asked_towns(filters)
    places = frozenset(v for town in towns for v in places_within(town))
    ask = _Ask(day, as_utc(utc_now()), towns, places or None)
    site = {producer.id for _, producer in _site_order_rows(db)}
    # `arrangement` starts with whoever has not opened orders for that day yet.
    by_day, arrangement = slot_day_answers(db, day, fulfilment)
    live = (
        db.query(Producer)
        .options(
            selectinload(Producer.delivery_areas), selectinload(Producer.locations)
        )
        .filter(is_business())
    )
    for producer in live:
        if producer.id in by_day or closed_days(producer).covers(day):
            continue
        if producer.opening_date and producer.opening_date > day:
            continue
        answers = _answers(producer, fulfilment, ask, site_orders=producer.id in site)
        if "yes" in answers:
            by_day.add(producer.id)
        elif "ask" in answers:
            arrangement.add(producer.id)
    return DayMatch(frozenset(by_day), frozenset(arrangement - by_day))


def day_question(filters: dict[str, Any]) -> tuple[Any, ...]:
    """Everything day_filters reads from the filters: two requests with the
    same question have the same answer."""
    day, order_day = filters.get("available_on"), filters.get("order_date")
    if not (day or order_day):
        return ()
    return (
        day,
        order_day,
        order_date_fulfilment(filters),
        tuple(_asked_towns(filters)),
    )


def day_filters(db: Session, filters: dict[str, Any]) -> DayFilters:
    """Both date questions of the listing, read once per request."""
    conditions = []
    if filters.get("order_date"):
        conditions.append(Producer.id.in_(order_date_ids(db, filters)))
    match = _day_match(db, filters)
    if match is None:
        return DayFilters(tuple(conditions), (), None)
    conditions.append(Producer.id.in_(match.by_day | match.by_arrangement))
    return DayFilters(
        tuple(conditions), (Producer.id.in_(match.by_arrangement),), match
    )
