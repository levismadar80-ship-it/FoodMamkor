# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_feed
Purpose:  MEH-3962 — a business's orders as an iCalendar feed (RFC 5545) for
          the owner's own calendar app, and the private link that opens it.
          Each event: the time, the buyer's first name and what was ordered.
Touches:  DB table producer_order_feeds (create / replace / delete the
          link); reads product_orders and their items.
Does NOT: put a phone, an address, a note or a price in the feed: a calendar
          is synced to other devices and often shared, so it carries only
          what the owner needs to see the day (Sapir 9/12: time, first name,
          items). Does NOT store the token: only its sha256
          (services/one_time_secret.py). Hand-written iCalendar, no library:
          ten lines of escaping and folding (backend/pyproject.toml is
          edit-denied in threads, and the format is small).
Related:  routers/product_order_feed.py, models/product_order_feeds.py,
          services/product_order_outbox.py (item_line_text, the order's own
          item wording), services/product_order_handover.py (the agreed hour)
History:  MEH-3962 (creation, 09/12/2026)
"""

from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.market import MARKET
from app.models.product_order_feeds import ProducerOrderFeed
from app.models.product_orders import ProductOrder
from app.services.one_time_secret import new_token, token_hash

# REUSES: services/product_order_outbox.py:148 — the order's own item line.
from app.services.product_order_copy import ITEM_VARIANT, item_line_text
from app.services.product_order_outbox import _no_links
from app.utils.clock import utc_now

# Orders the owner is going to hand over or has handed: a pending order is
# not hers yet, and a refused or cancelled one is off her day.
FEED_STATUSES = ("confirmed", "ready", "handed")
DAYS_BACK = 7
DAYS_AHEAD = 90
MAX_EVENTS = 1000
CUSTOM_ITEMS = "בקשה אישית"
SEPARATOR = " · "
PRODID = "-//Mehamakor//Orders//HE"
_FOLD_AT = 75  # octets per line, RFC 5545 §3.1


def feed_url(frontend_url: str, raw: str) -> str:
    """The link the owner pastes in her calendar app (through the site's
    /api proxy, the address every other link of the site uses)."""
    return f"{frontend_url.rstrip('/')}/api/calendar/orders/{raw}.ics"


def make_feed(db: Session, producer_id: object) -> str:
    """A new private link for the business; any older link stops working.
    Returns the raw token, which exists only in this answer."""
    raw, stored = new_token()
    row = db.get(ProducerOrderFeed, producer_id)
    if row is None:
        db.add(ProducerOrderFeed(producer_id=producer_id, token_hash=stored))
    else:
        row.token_hash = stored  # type: ignore[assignment]
        row.created_at = utc_now()  # type: ignore[assignment]
    db.commit()
    return raw


def forget_feed(db: Session, producer_id: object) -> None:
    """Delete the business's link inside the caller's transaction (no commit).
    Owner detach uses it: the old owner's calendar must stop showing orders."""
    db.query(ProducerOrderFeed).filter(
        ProducerOrderFeed.producer_id == producer_id
    ).delete(synchronize_session=False)


def drop_feed(db: Session, producer_id: object) -> None:
    forget_feed(db, producer_id)
    db.commit()


def feed_for_token(db: Session, raw: str) -> ProducerOrderFeed | None:
    stored = token_hash(raw)
    return db.scalars(
        select(ProducerOrderFeed).where(ProducerOrderFeed.token_hash == stored)
    ).first()


def _escape(text: str) -> str:
    return (
        text.replace("\\", "\\\\")
        .replace(";", "\\;")
        .replace(",", "\\,")
        .replace("\r", "")
        .replace("\n", "\\n")
    )


def _fold(line: str) -> str:
    """Split a content line at 75 octets without cutting a UTF-8 character
    (Hebrew is 2 octets a letter); each next part starts with one space."""
    parts: list[str] = []
    current = ""
    limit = _FOLD_AT
    for char in line:
        if len((current + char).encode("utf-8")) > limit:
            parts.append(current)
            current = char
            limit = _FOLD_AT - 1  # the leading space counts
        else:
            current += char
    parts.append(current)
    return "\r\n ".join(parts)


def _ics_time(moment: datetime) -> str:
    return moment.strftime("%Y%m%dT%H%M%SZ")  # naive UTC in the DB


def first_name(order: ProductOrder) -> str:
    name = _no_links(str(order.customer_name or ""))
    return name.split()[0] if name else ""


def items_text(order: ProductOrder) -> str:
    lines = []
    for item in order.items:
        line = item_line_text(int(item.qty), _no_links(str(item.name)), item.price_unit)
        if item.variant_name:
            line += ITEM_VARIANT.format(variant=_no_links(str(item.variant_name)))
        lines.append(line)
    return ", ".join(lines) if lines else CUSTOM_ITEMS


def order_window(order: ProductOrder) -> tuple[datetime, datetime]:
    # MEH-4012: a day order whose hour was agreed shows that hour.
    if order.time_coordinated and order.handover_start is not None:
        end = order.handover_end or order.handover_start
        return order.handover_start, end  # type: ignore[return-value]
    return order.slot_start, order.slot_end  # type: ignore[return-value]


def _event(order: ProductOrder, now: datetime) -> list[str]:
    start, end = order_window(order)
    summary = SEPARATOR.join(p for p in (first_name(order), items_text(order)) if p)
    return [
        "BEGIN:VEVENT",
        f"UID:{order.id}@mehamakor",
        f"DTSTAMP:{_ics_time(now)}",
        f"DTSTART:{_ics_time(start)}",
        f"DTEND:{_ics_time(max(end, start))}",
        f"SUMMARY:{_escape(summary)}",
        "END:VEVENT",
    ]


def _feed_orders(db: Session, producer_id: object, now: datetime) -> list[ProductOrder]:
    return list(
        db.scalars(
            select(ProductOrder)
            .where(
                ProductOrder.producer_id == producer_id,
                ProductOrder.status.in_(FEED_STATUSES),
                ProductOrder.slot_start >= now - timedelta(days=DAYS_BACK),
                ProductOrder.slot_start < now + timedelta(days=DAYS_AHEAD),
            )
            .order_by(ProductOrder.slot_start)
            .limit(MAX_EVENTS)
            .options(selectinload(ProductOrder.items))
        )
    )


def build_calendar(db: Session, producer_id: object, name: str) -> str:
    """The whole feed, CRLF line ends, every line folded."""
    now = utc_now()
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        f"PRODID:{PRODID}",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        f"X-WR-CALNAME:{_escape(_no_links(name))}",
        f"X-WR-TIMEZONE:{MARKET.time_zone}",
        "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
        "X-PUBLISHED-TTL:PT1H",
    ]
    for order in _feed_orders(db, producer_id, now):
        lines.extend(_event(order, now))
    lines.append("END:VCALENDAR")
    return "".join(_fold(line) + "\r\n" for line in lines)
