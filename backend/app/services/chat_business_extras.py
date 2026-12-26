# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3510 PR)
"""
Module:   chat_business_extras
Purpose:  The business-page facts added after the chat first learned a
          business (MEH-3510): delivery zones with several days per city
          (MEH-3484), the next delivery date (MEH-3485, computed here and not
          by the model), product groups (MEH-3477), the price unit in Hebrew
          («למארז», #4918), and the business's public events, workshops and
          open group buys.
Touches:  DB read only — events, experiences, group_buys (through the same
          «is public» queries the site's lists use).
Does NOT: decide which business (chat_business_context.find), call the model
          or phrase answers (routers/chat.py).
Related:  services/next_handover.py (the one rule for the next date);
          routers/experiences.py _public_listing_query;
          routers/group_buys.py _status_tab_query.
History:  MEH-3510 (creation; reviews the page shows, no names); MEH-3584
          (contact_channel: the page button's channel)
"""

from __future__ import annotations

import re
from datetime import date, datetime
from typing import Any

from sqlalchemy.orm import object_session
from sqlalchemy.orm.exc import UnmappedInstanceError

from app.market import MARKET  # MEH-4443
from app.services.group_buy_pricing import (
    committed_units,
    group_buy_unit_price,
)  # MEH-4416
from app.services.next_handover import row_cutoff, upcoming_dates, window_cutoff
from app.services.own_page_link import is_mehamakor_link  # MEH-4147
from app.services.product_order_slots import ClosedDays, israel_weekday
from app.utils.clock import ISRAEL_TZ, israel_today
from app.utils.phone import split_number  # MEH-4465
from app.models.utc_datetime import as_utc

# frontend/lib/delivery-days.js DELIVERY_DAYS (Sunday = 0).
DAYS_HE = ("ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת")
# messages/he.json price_unit — the words the page shows next to a price.
PRICE_UNIT_HE = {
    "unit": "ליחידה",
    "kg": "לק״ג",
    "100g": "ל-100 גרם",
    "bottle": "לבקבוק",
    "box": "לארגז",
    "pack": "למארז",
    "jar": "לצנצנת",
    "liter": "לליטר",
    "tray": "למגש",
    "pan": "לתבנית",
    "loaf": "לכיכר",
    "person": "לאדם",
}
MAX_ACTIVITIES = 10  # per kind; a page's worth
MAX_REVIEWS = 20  # newest with text; the page's first two pages


def next_delivery(
    area: Any, order_window: Any, closed: ClosedDays, now: datetime
) -> dict[str, str] | None:
    """The next date this city's delivery still takes orders for: the business
    page's own rule (next_handover), so the chat never names a holiday, a
    closed date or a day whose orders have closed."""
    cutoff = row_cutoff(
        getattr(area, "order_cutoff_day", None),
        getattr(area, "order_cutoff_time", None),
    )
    dates = upcoming_dates(
        row_days(area), cutoff or window_cutoff(order_window), closed, now, count=1
    )
    if not dates:
        return None
    day = date.fromisoformat(dates[0]["date"])
    return {"date": day.isoformat(), "day": DAYS_HE[israel_weekday(day)]}


def row_days(area: Any) -> list[str]:
    """next-delivery.js daysOfRow: delivery_days when set (MEH-3484), else the
    single delivery_day."""
    many = [d for d in (getattr(area, "delivery_days", None) or []) if d]
    if many:
        return many
    one = getattr(area, "delivery_day", None)
    return [one] if one else []


def group_names(producer: Any) -> dict[str, str]:
    raw = getattr(producer, "product_groups", None) or []
    return {
        str(g["id"]): str(g["name"])
        for g in raw
        if isinstance(g, dict) and g.get("id") and g.get("name")
    }


def _money(value: Any) -> str | None:
    return None if value is None or value == 0 else f"{value} {MARKET.currency_symbol}"


def _israel_date(at: Any) -> str | None:
    """A stored deadline (naive UTC) as the Israel date the page shows."""
    if at is None:
        return None
    aware: datetime = as_utc(at)
    return aware.astimezone(ISRAEL_TZ).date().isoformat()


def activities(producer: Any) -> dict[str, list[dict[str, Any]]] | None:
    """The business's public events, workshops/experiences and open group
    buys — the same «public» predicates the site's lists use."""
    try:
        db = object_session(producer)
    except UnmappedInstanceError:  # a plain object in a unit test
        return None
    if db is None:
        return None
    # Imported here: routers import this module's caller, not the reverse.
    from app.models import Event, Experience, Producer
    from app.models.events import GroupBuy
    from app.routers.experiences import _public_listing_query
    from app.routers.group_buys import _status_tab_query

    today = israel_today()
    events = (
        db.query(Event)
        .filter(
            Event.producer_id == producer.id,
            Event.is_active.is_(True),
            Event.event_date >= today,
        )
        .order_by(Event.event_date.asc())
        .limit(MAX_ACTIVITIES)
        .all()
    )
    experiences = (
        _public_listing_query(db)
        .filter(Producer.id == producer.id)
        .order_by(Experience.event_date.asc())
        .limit(MAX_ACTIVITIES)
        .all()
    )
    buys = (
        # The «פתוחות» tab's own query: public, open and not past its deadline.
        _status_tab_query(db, "open", None)
        .filter(GroupBuy.producer_id == producer.id)
        .order_by(GroupBuy.deadline.asc())
        .limit(MAX_ACTIVITIES)
        .all()
    )
    out = {
        "events": [
            {
                "title": e.title,
                "date": e.event_date.isoformat(),
                "time": e.event_time.strftime("%H:%M") if e.event_time else None,
                "city": e.city,
                # MEH-4423: «מחיר בפנייה» — never «חינם».
                "price": (
                    "מחיר בפנייה" if e.price_on_request else _money(e.price) or "חינם"
                ),
            }
            for e in events
        ],
        "workshops_and_experiences": [
            {
                "title": x.title,
                "date": None if x.is_recurring else x.event_date.isoformat(),
                "recurring": x.recurring_schedule if x.is_recurring else None,
                "city": x.city,
                "price_per_person": (
                    "מחיר בפנייה"
                    if x.price_on_request
                    else _money(x.price_per_person) or "חינם"
                ),
            }
            for x in experiences
        ],
        "open_group_buys": [
            {
                "title": g.title,
                "product": g.product_name,
                # MEH-4416: the price now (tiers / frozen).
                "group_price": _money(
                    group_buy_unit_price(g, committed_units(g.commits))
                ),
                "regular_price": _money(g.price_per_unit_regular),
                "unit": g.unit,
                "until": _israel_date(g.deadline),
            }
            for g in buys
        ],
    }
    return out if any(out.values()) else None


def reviews(producer: Any) -> list[dict[str, Any]] | None:
    """The reviews the page shows (routers/reviews.py list_reviews_nested's
    filter), newest first, text only — never the reviewer's name or id."""
    try:
        db = object_session(producer)
    except UnmappedInstanceError:
        return None
    if db is None:
        return None
    from app.models import Producer
    from app.models.engagement import ProducerReview
    from app.services.review_conflicts import conflict_free

    # REUSES: backend/app/routers/reviews.py list_reviews_nested — the page's
    # visibility predicate (hidden, organizer, conflict of interest).
    rows = (
        db.query(ProducerReview)
        .join(Producer, Producer.id == ProducerReview.producer_id)
        .filter(
            ProducerReview.producer_id == producer.id,
            ProducerReview.is_hidden.is_(False),
            Producer.kind == "producer",
            conflict_free(),
            ProducerReview.body.isnot(None),
            ProducerReview.body != "",
        )
        .order_by(ProducerReview.created_at.desc())
        .limit(MAX_REVIEWS)
        .all()
    )
    out = [
        {
            "stars": r.stars,
            "text": (r.body or "")[:300],
            "business_reply": (r.reply or "")[:200] or None,
        }
        for r in rows
    ]
    return out or None


# ---------- MEH-3584: the contact button's channel ----------

# REUSES: frontend/lib/contact-method.js getResolvedMethod — the declared
# method if the business has the field it needs, else the first channel in
# this order that has one. The order is app.constants.CONTACT_METHODS (the
# frontend reads the same tuple); tests/test_meh3584_chat_contact_channel.py
# fails when the keys here leave that order.
CONTACT_CHANNELS: tuple[tuple[str, str], ...] = (
    ("whatsapp", "phone"),
    ("phone", "phone"),
    ("website", "website"),
    ("email", "contact_email"),
    ("instagram", "instagram"),
    ("facebook", "facebook"),
    ("external_order", "external_order_form"),
    ("reservation", "reservation_url"),  # MEH-4564
)
_FIELD = dict(CONTACT_CHANNELS)


# MEH-4465: the frontend's «whatsapp» rule (MARKET.phone.whatsapp in
# frontend/lib/site-region.js), on a national number. Held equal to the
# page's normalizePhone by the «whatsapp» column of
# tests/fixtures/phone-notations.json.
_WHATSAPP_NATIONAL = re.compile(r"[5-9]\d{8}")


def _whatsapp_reachable(value: str) -> bool:
    """Whether the page's normalizePhone builds a wa.me number from `value`."""
    # «+050…» is a stray «+» before a local number: the page reads it as
    # local (frontend/lib/phone.js), libphonenumber says None.
    parts = split_number(value) or split_number(value.strip().removeprefix("+"))
    return bool(
        parts
        and parts[0] == MARKET.phone_country_code
        and _WHATSAPP_NATIONAL.fullmatch(parts[1])
    )


def _text(producer: Any, channel: str) -> str:
    return str(getattr(producer, _FIELD[channel], None) or "").strip()


def _has(producer: Any, channel: str) -> bool:
    """Whether the page can build this channel's link (contactHref is not
    null): WhatsApp needs an Israeli mobile (lib/utils.js normalizePhone), a
    call needs a digit (telHref), Instagram a handle after any «@»."""
    value = _text(producer, channel)
    if channel in ("whatsapp", "phone"):
        digits = re.sub(r"\D", "", value)
        if channel == "phone":
            return bool(digits)
        return _whatsapp_reachable(value)
    if channel == "instagram":
        return bool(value.lstrip("@"))
    # MEH-4147: a link back to Mehamakor is a loop, and the page drops it
    # (contactHref → isMehamakorLink); so does the chat.
    if channel in ("website", "external_order", "reservation"):
        return bool(value) and not is_mehamakor_link(value)
    return bool(value)


def has_channel(producer: Any, channel: str) -> bool:
    """Whether the page shows this channel at all (MEH-4147)."""
    return _has(producer, channel)


def contact_channel(producer: Any) -> str | None:
    """The channel name only — never the number, address or link itself."""
    declared = getattr(producer, "primary_contact_method", None)
    if declared not in _FIELD:
        declared = "whatsapp"
    if _has(producer, declared):
        return str(declared)
    return next((c for c, _ in CONTACT_CHANNELS if _has(producer, c)), None)
