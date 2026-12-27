# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3484 PR)
"""
Module:   delivery_zones
Purpose:  Write a business's named delivery zones and copy each zone's days,
          minimum, fee and free-delivery threshold onto the delivery_areas
          rows of its cities.
Touches:  producers.delivery_zones (JSONB), delivery_areas (zone_name,
          delivery_days, delivery_day, min_order, delivery_fee,
          free_delivery_above).
Does NOT: validate (schemas/catalog.py DeliveryZoneIn + check_zones), or
          replace the city list (services/producer_me_writes.py _sync_delivery_areas,
          services/admin_producer_writes.py _write_delivery_areas run first).
Related:  services/product_order_delivery.py (reads the copied threshold),
          services/listing_delivery_filters.py _delivery_day_condition (reads
          delivery_days).
History:  MEH-3484 (creation); MEH-3511 (delivery time + own cutoff copied
          too; a nationwide business may hold zones — areas on other terms);
          Refs MEH-4467 (a zone with order hours of its own delivers on the
          days of those hours: one place to say them, as MEH-4198 did for
          pickup points).

Why copy instead of resolving at read time: every reader of a city's day,
minimum and fee (the public page, DeliveryChecker, the «משלוחים» filter, the
order flow) reads the delivery_areas row. Copying keeps all of them unchanged,
and a business with no zones is untouched by construction. This module is
the only writer of the copy, so the zone stays the authority.
"""

from __future__ import annotations

from typing import Any

from fastapi import HTTPException
from sqlalchemy import case
from sqlalchemy.orm import Session

from app.data.cities import canonical_city
from app.limits import DELIVERY_CITIES_DETAIL, MAX_DELIVERY_CITIES
from app.models.models import DeliveryArea, Producer
from app.models.product_order_repeats import ProductOrderRepeat
from app.models.product_orders import (
    PRODUCT_ORDER_OPEN_STATUSES,
    ProducerOrderSettings,
    ProducerOrderWindow,
    ProductOrder,
)
from app.schemas.schemas import DELIVERY_DAYS
from app.utils.clock import utc_now


def city_key(city: Any) -> str:
    text = str(city or "").strip()
    return canonical_city(text) or text


def zone_names(producer: Producer) -> set[str]:
    """The names of the business's delivery zones, as stored (MEH-4157)."""
    stored: Any = producer.delivery_zones or []
    if not isinstance(stored, list):
        return set()
    return {
        str(z["name"]).strip()
        for z in stored
        if isinstance(z, dict) and isinstance(z.get("name"), str) and z["name"].strip()
    }


def _areas(db: Session, producer: Producer) -> list[DeliveryArea]:
    return db.query(DeliveryArea).filter(DeliveryArea.producer_id == producer.id).all()


def memberships(db: Session, producer: Producer) -> dict[str, str]:
    """{city: zone name} as stored — read BEFORE the city rows are replaced,
    so a save that sends only the cities keeps each city in its zone."""
    return {
        city_key(a.city): str(a.zone_name) for a in _areas(db, producer) if a.zone_name
    }


def _store(producer: Producer, zones: list[Any]) -> dict[str, str]:
    # A zone sent without days stores [] — None would 500 every read of it.
    stored = [
        {
            **z.model_dump(exclude={"cities", "previous_name"}),
            "delivery_days": z.delivery_days or [],
        }
        for z in zones
    ]
    producer.delivery_zones = stored or None  # type: ignore[assignment]
    return {city_key(c): z.name for z in zones for c in z.cities}


def _add_missing(
    db: Session, producer: Producer, zones: list[Any], areas: list[DeliveryArea]
) -> list[str]:
    """A city put in a zone is a delivery city — add its row if it has none."""
    have = {city_key(a.city) for a in areas}
    added: list[str] = []
    for zone in zones:
        for city in zone.cities:
            if city_key(city) not in have:
                db.add(DeliveryArea(producer_id=producer.id, city=city))
                have.add(city_key(city))
                added.append(city)
    return added


def _copy(area: DeliveryArea, name: str, zone: dict[str, Any]) -> None:
    days = list(zone.get("delivery_days") or [])
    area.zone_name = name  # type: ignore[assignment]
    area.delivery_days = days  # type: ignore[assignment]
    area.delivery_day = days[0] if days else None  # type: ignore[assignment]
    area.min_order = zone.get("min_order")  # type: ignore[assignment]
    area.delivery_fee = zone.get("delivery_fee")  # type: ignore[assignment]
    area.free_delivery_above = zone.get("free_delivery_above")  # type: ignore[assignment]
    # MEH-3511
    for key in _ZONE_ONLY:
        setattr(area, key, zone.get(key))


# MEH-3511: values a city has only through its zone — there is no per-city
# editor for them, so a city that leaves every zone loses them.
_ZONE_ONLY = (
    "delivery_days_min",
    "delivery_days_max",
    "order_cutoff_day",
    "order_cutoff_time",
)


# MEH-3511 review finding 2: «כל הארץ חוץ מ…» and a zone holding the same city
# answered differently on the checker, the filter and the order flow.
EXCLUDED_ZONE_CITY_DETAIL = "{city} נמצאת ברשימת הערים שאין אליהן משלוח, ולכן היא לא יכולה להיות גם באזור משלוח."


def _refuse_excluded_zone_city(producer: Producer, member: dict[str, str]) -> None:
    if not producer.delivery_nationwide:
        return
    stored: list[str] = list(producer.delivery_excluded_cities or [])
    excluded = {city_key(c) for c in stored}
    clash = sorted(c for c in member if c in excluded)
    if clash:
        raise HTTPException(
            status_code=422, detail=EXCLUDED_ZONE_CITY_DETAIL.format(city=clash[0])
        )


def _follow_zones(
    db: Session, producer: Producer, before: set[str], zones: list[Any]
) -> None:
    """MEH-4197: order windows and weekly repeats name their zone. A renamed
    zone takes them along; a zone that is gone leaves them business-wide.
    Open orders still to come follow a rename, so the cap per zone (MEH-4196)
    keeps counting them; an order of a deleted zone keeps its name as placed."""
    moves = zone_moves(before, zones)
    gone = before - set(moves)
    renames = {old: new for old, new in moves.items() if old != new}
    pid = producer.id
    targets: tuple[tuple[Any, Any, bool], ...] = (
        (ProducerOrderWindow, ProducerOrderWindow.zone_name, True),
        (ProductOrderRepeat, ProductOrderRepeat.delivery_zone_name, True),
        (ProductOrder, ProductOrder.delivery_zone_name, False),
    )
    for model, column, clears in targets:
        query = db.query(model).filter(model.producer_id == pid)
        if model is ProductOrder:
            query = query.filter(
                ProductOrder.status.in_(PRODUCT_ORDER_OPEN_STATUSES),
                ProductOrder.slot_start >= utc_now(),
            )
        # Clear first: a zone renamed onto the name of a deleted one must not
        # have its rows cleared with the deleted zone's.
        if clears and gone:
            query.filter(column.in_(gone)).update(
                {column: None}, synchronize_session=False
            )
        if renames:
            # One statement for every rename, so a swap (A↔B) or a chain
            # (A→B, B→C) reads each row's name once, before any change.
            query.filter(column.in_(renames)).update(
                {column: case(renames, value=column)}, synchronize_session=False
            )


def zone_moves(before: set[str], zones: list[Any]) -> dict[str, str]:
    """{stored name: name after this save} for each stored zone that stays.
    A zone that says its `previous_name` came from it; any other zone whose
    name was already stored, and was not claimed that way, is the same zone."""
    moves = {
        str(z.previous_name): str(z.name)
        for z in zones
        if z.previous_name and z.previous_name in before
    }
    for zone in zones:
        name = str(zone.name)
        if name in before and name not in moves and not zone.previous_name:
            moves[name] = name
    return moves


def _hour_days(db: Session, producer_id: Any) -> dict[str, list[str]]:
    """{zone: its delivery days} for each zone with order hours of its own."""
    rows = (
        db.query(ProducerOrderWindow.zone_name, ProducerOrderWindow.weekday)
        .filter(
            ProducerOrderWindow.producer_id == producer_id,
            ProducerOrderWindow.fulfilment == "delivery",
            ProducerOrderWindow.zone_name.isnot(None),
        )
        .distinct()
        .order_by(ProducerOrderWindow.weekday)
    )
    days: dict[str, list[str]] = {}
    for name, weekday in rows:
        days.setdefault(str(name), []).append(DELIVERY_DAYS[weekday])
    return days


def _zones_take_hours(
    producer: Producer, days: dict[str, list[str]]
) -> dict[str, dict[str, Any]]:
    """Write those days on the stored zones; returns the zones by name."""
    stored: Any = producer.delivery_zones or []
    zones = [
        {**z, "delivery_days": days[z["name"]]} if z.get("name") in days else z
        for z in stored
    ]
    if zones != stored:
        producer.delivery_zones = zones  # type: ignore[assignment]
    return {str(z.get("name")): z for z in zones}


def zone_days_after(
    db: Session, producer: Producer, times: list[tuple[str | None, int]]
) -> dict[str, list[str]]:
    """{zone: the days the page will name} for each zone whose days change if
    she saves these (zone, weekday) times; what follow_order_hours will do."""
    if not _takes_orders(db, producer):
        return {}
    days = {
        str(z): [DELIVERY_DAYS[d] for d in sorted({d for n, d in times if n == z})]
        for z in dict.fromkeys(name for name, _ in times)
        if z
    }
    stored: Any = producer.delivery_zones or []
    shown = {str(z.get("name")): z.get("delivery_days") for z in stored}
    return {z: d for z, d in days.items() if z in shown and shown[z] != d}


def follow_order_hours(db: Session, producer: Producer) -> None:
    """She saved her order hours, or switched ordering on: the page names the
    same days for each zone that has hours of its own. Nothing while ordering
    is off: the page's days are hers then. The caller commits."""
    db.flush()
    if not _takes_orders(db, producer):
        return
    days = _hour_days(db, producer.id)
    zones = _zones_take_hours(producer, days)
    for area in _areas(db, producer):
        name = str(area.zone_name or "")
        if name in days and name in zones:
            _copy(area, name, zones[name])


def _takes_orders(db: Session, producer: Producer) -> bool:
    """Order hours speak for the page only while she takes orders on the site."""
    return bool(
        db.query(ProducerOrderSettings.enabled)
        .filter(ProducerOrderSettings.producer_id == producer.id)
        .scalar()
    )


def sync(
    db: Session,
    producer: Producer,
    zones: list[Any] | None,
    before: dict[str, str],
) -> list[str]:
    """Apply zones after the city rows were written. `zones` None = the body
    did not send them: keep the stored zones and `before` memberships.
    Returns the cities this added (for the new-delivery-city alert)."""
    db.flush()
    if not producer.offers_delivery:
        # Not delivering: no city rows, so no zones either — judged on the
        # saved state, not only on what this body sent.
        zones = []
    # MEH-3511: nationwide keeps its zones (areas on other terms); the loop
    # below drops any city row of a nationwide business that is in no zone.
    areas = _areas(db, producer)
    added: list[str] = []
    if zones is not None:
        _follow_zones(db, producer, zone_names(producer), zones)
        member = _store(producer, zones)
        added = _add_missing(db, producer, zones, areas)
        if added:
            db.flush()
            areas = _areas(db, producer)
            # MEH-3022: zone cities count toward the same delivery-city cap.
            if len(areas) > MAX_DELIVERY_CITIES:
                raise HTTPException(status_code=422, detail=DELIVERY_CITIES_DETAIL)
    else:
        member = before
    stored: list[dict[str, Any]] = producer.delivery_zones or []  # type: ignore[assignment]
    by_name = {str(z.get("name")): z for z in stored}
    if stored and _takes_orders(db, producer):
        by_name = _zones_take_hours(producer, _hour_days(db, producer.id))
    _refuse_excluded_zone_city(producer, member)
    for area in areas:
        name = member.get(city_key(area.city))
        zone = by_name.get(name) if name else None
        if zone is None:
            # Out of every zone: the city keeps the day, minimum and fee it
            # had; only the zone-only threshold goes.
            if producer.delivery_nationwide and (
                stored or city_key(area.city) in before
            ):
                # MEH-3511: a nationwide business with zones keeps only zone
                # rows — a city outside every zone is just «כל הארץ». A city
                # that just left its zone goes too (review finding 4). Legacy
                # rows of a nationwide business without zones stay as before.
                db.delete(area)
                continue
            area.zone_name = None  # type: ignore[assignment]
            area.free_delivery_above = None  # type: ignore[assignment]
            for key in _ZONE_ONLY:
                setattr(area, key, None)
            continue
        _copy(area, str(name), zone)
    return added
