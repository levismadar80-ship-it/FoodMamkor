# guard-ok: backend/pyproject.toml is edit-denied for CC, so this file cannot be added to [tool.mypy].files here; the code came unchanged from product_order_outbox.py (MEH-4467)
"""
Module:   product_order_facts
Purpose:  How one order reads in a message: its day, hours, fulfilment, place,
          items, sum and links, as text. One owner, so every message kind and
          both order lanes word the same fact the same way.
Touches:  Nothing is written. pickup_place reads the business's location.
Does NOT: choose which message goes out or its sentences (product_order_outbox's
          KINDS table, product_order_business_text, product_order_copy).
Related:  app/services/product_order_outbox.py, order_destination_outbox.py,
          product_order_business_text.py
History:  MEH-4467 (moved out of product_order_outbox, unchanged)
"""

from collections import Counter
from datetime import datetime
from types import ModuleType
from typing import Any, cast

from sqlalchemy.orm import Session

from app.config import settings
from app.models.product_orders import ProductOrder
from app.models.utc_datetime import as_utc
from app.services import product_multi_buy  # «3 ב-100»: the one line sum
from app.services import whatsapp_templates as wt
from app.services.address_line import address_line, place_once
from app.services import product_order_gift as gifts  # MEH-4876
from app.services import product_order_copy as hebrew
from app.services.buyer_language import buyer_locale
from app.services.product_order_copy import (
    _no_links,
    order_item_text,
)
from app.services.product_order_handover import agreed_end, agreed_start, hour_agreed
from app.services.product_order_paid import left_agorot, logged_sum, to_pay_agorot
from app.utils.clock import ISRAEL_TZ
from app.utils.money import shekels_text
from app.utils.phone import local_digits

_WA_PARAM_MAX_LEN = 200
# MEH-4012: a day order before its hour is agreed («יום שלם, השעה בתיאום»).
COORDINATED_HOURS = hebrew.HOUR_OPEN


def wa_param(text: str) -> str:
    """One line, no tabs, bounded: what Meta accepts as a parameter.
    MEH-4443: the owner is `whatsapp_templates.flatten_wa_param`."""
    return wt.flatten_wa_param(text, _WA_PARAM_MAX_LEN)


def pickup_place(db: Session, order: ProductOrder) -> str | None:
    """MEH-4337: where a confirmed or ready pickup is collected, or None."""
    from app.services.product_order_views import pickup_address  # import cycle

    return one_line(pickup_address(db, order))


def business_pickup_place(order: ProductOrder) -> str | None:
    """MEH-4157: the pickup point or stall the buyer chose, for the business's
    «new order» (order_places wrote its text into place_label when the order
    was made). None for a pickup at the business's own address, which she
    knows. Not gated on status like pickup_place: the place is her own, so the
    buyer-side privacy rule does not apply."""
    if order.fulfilment != "pickup" or not order.place_label:
        return None
    return one_line(place_once(str(order.place_label)))  # MEH-4467


def one_line(place: str | None) -> str | None:
    """One line, not capped here: _fulfilment_text caps the whole parameter once."""
    return " ".join(place.split()) if place else None


def _fulfilment_text(
    order: ProductOrder, place: str | None, words: ModuleType = hebrew
) -> str:
    """«איסוף מהכתובת …» for a pickup with a known place, else the bare word."""
    if place and str(order.fulfilment) == "pickup":
        return wa_param(words.PICKUP_AT.format(address=words.town(place)))
    return str(words.FULFILMENT[str(order.fulfilment)])


def address_line_for(
    order: ProductOrder, place: str | None, words: ModuleType = hebrew
) -> str:
    """The email line naming the pickup place; "" when there is none."""
    if place and str(order.fulfilment) == "pickup":
        return str(words.ADDRESS_LINE.format(address=words.town(place)))
    return ""


def _fee_line(order: ProductOrder, words: ModuleType) -> str:
    """The delivery fee under the items, so they add up to the sum
    (real-screens check 23/12: 40 + 40 read as «לתשלום: 109»); "" when free."""
    fee = int(order.delivery_fee_agorot or 0)
    return words.FEE_LINE.format(fee=shekels_text(fee)) if fee else ""


def _delivery_address_line(order: ProductOrder, words: ModuleType = hebrew) -> str:
    """Where to deliver, for the business and for the buyer to check; "" for a
    pickup. The buyer typed it, so a link in it never becomes a button (_no_links)."""
    if str(order.fulfilment) == "pickup":
        return ""
    # A street that ends with its city is not given the city twice; one named
    # after a city («דרך חיפה 10») still gets it.
    city = " ".join(str(order.delivery_city or "").split())
    address = _no_links(
        words.town(address_line(str(order.delivery_address or ""), city))
    )
    return words.DELIVERY_ADDRESS_LINE.format(address=address) if address else ""


def _phone_text(order: ProductOrder) -> str:
    """The buyer's phone as the owner's board shows it («050-123-4567»,
    localPhone in frontend/lib/product-orders.js), as stored when abroad."""
    phone = str(order.customer_phone)
    local = local_digits(phone)
    if local is None:
        return _no_links(phone)
    return f"{local[:3]}-{local[3:6]}-{local[6:]}" if len(local) == 10 else local


def _local(at: datetime) -> datetime:
    return as_utc(at).astimezone(ISRAEL_TZ)


def _day(at: object, words: ModuleType = hebrew) -> str:
    assert isinstance(at, datetime)
    local = _local(at)
    name = words.DAYS[local.weekday()]
    return str(words.DAY_TEXT.format(name=name, day=local.day, month=local.month))


def _hhmm(at: object) -> str:
    assert isinstance(at, datetime)
    return _local(at).strftime("%H:%M")


def ran_out(order: ProductOrder) -> list[dict[str, Any]]:
    """What came off because it ran out and is still off: what the business put
    back by editing the order is on it again, and one loaf of three put back
    leaves two off (MEH-4821)."""
    back: Counter[tuple[Any, Any]] = Counter()
    for line in order.items:
        back[(line.name, line.variant_name)] += line.qty
    off = []
    for item in cast("list[dict[str, Any]]", order.removed_items or []):
        key = (item["name"], item.get("variant_name"))
        returned = min(back[key], item["qty"])
        back[key] -= returned
        if item["qty"] > returned:
            off.append({**item, "qty": item["qty"] - returned})
    return off


def _coordinating(order: ProductOrder) -> bool:
    return bool(order.time_coordinated) and not hour_agreed(order)


def _shipping(order: ProductOrder) -> bool:
    return str(order.fulfilment) == "shipping"


def _hours_text(order: ProductOrder, words: ModuleType = hebrew) -> str:
    """«HH:MM–HH:MM» for an email, or «השעה בתיאום» while it is open."""
    if _shipping(order):
        return str(words.SHIPPING_DAY)
    if _coordinating(order):
        return str(words.HOUR_OPEN)
    return f"{_hhmm(agreed_start(order))}–{_hhmm(agreed_end(order))}"


def _when_day(order: ProductOrder, words: ModuleType = hebrew) -> str:
    """The day for a WhatsApp template. Its hours are fixed fields, so while
    the hour is open the day says so and the fields carry the day's span."""
    day = _day(order.slot_start, words)
    if _shipping(order):
        return f"{day} {words.SHIPPING_DAY}"
    return f"{day} ({words.HOUR_OPEN})" if _coordinating(order) else day


def buyer_link(order: ProductOrder) -> str | None:
    """The buyer's page. The token rides after `#`, which a browser never
    sends to a server, so it is in no access log. Derived again from the
    idempotency key: an order whose key was cleared (account deleted) has no
    link. On the site she ordered on, in every message (MEH-4467)."""
    if not order.idempotency_key:
        return None
    from app.services.product_order_create import status_token_for

    token = status_token_for(str(order.idempotency_key))
    return f"{settings.frontend_url}/{buyer_locale(order)}/order/{order.id}#t={token}"


def deadline_sentence(order: ProductOrder, sentence: str, words: ModuleType) -> str:
    """`sentence` with the hour the business has to answer by; "" without one."""
    if not isinstance(order.expires_at, datetime):
        return ""
    at = as_utc(order.expires_at)
    by = words.DEADLINE.format(day=_day(at, words), time=_hhmm(at))
    return sentence.format(deadline=by)


def business_link() -> str:
    return f"{settings.frontend_url}/he/producer/dashboard/orders"


def items_block(
    order: ProductOrder,
    heading: str | None = None,
    words: ModuleType = hebrew,
    seller: Any = None,
) -> str:
    """MEH-4066: «מה הזמנתם:» and one line per item, as the order page shows
    them («2 × חלה · קופסה של 12»), then the delivery fee; empty when the order
    has neither. `seller` as in order_item_text, for a buyer's message."""
    lines = []
    for item in order.items:
        text = order_item_text(item, words, seller, with_note=True)
        line = text + words.ITEM_PRICE.format(
            approx=words.ITEM_APPROX if item.price_is_estimate else "",
            price=shekels_text(product_multi_buy.line_total_agorot(item)),
        )
        lines.append(line)
    items = "\n".join([heading or words.ITEMS_HEADING, *lines]) + "\n" if lines else ""
    return items + _fee_line(order, words)


def pickup_facts(db: Session, order: ProductOrder, words: ModuleType = hebrew) -> str:
    """MEH-3593: order_facts with the place and its «הוראות איסוף», and for
    a live pickup order the number to say."""
    # import cycle
    from app.services.product_order_views import (
        _picks_up,
        order_pickup_note,
        order_private_pickup_address,
    )

    # MEH-4467 (Sapir's card 02/01/2027): a home business's own address in
    # place of the town, once she confirmed; emails only, never WhatsApp.
    private = order_private_pickup_address(db, order)
    place = private or pickup_place(db, order)
    note = order_pickup_note(db, order) if place else None
    # MEH-4467: the number she says at the counter, so she need not open the
    # order page there. First: it is what she looks for when she arrives.
    code = (
        words.PICKUP_CODE_LINE.format(code=order.pickup_code)
        if _picks_up(order) and order.pickup_code
        else ""
    )
    return code + order_facts(order, place, _no_links(note) if note else None, words)


def order_facts(
    order: ProductOrder,
    place: str | None = None,
    note: str | None = None,
    words: ModuleType = hebrew,
    total_line: str | None = None,
) -> str:
    """The order as one fact per line: day, hour, pickup or delivery, the
    pickup address when `place` is given, the items, the sum. A fact the order
    does not have gets no line. A shipped order has no hour: its day line says
    it is the day the parcel leaves."""
    hours = ""
    if not _shipping(order):
        value = (
            words.HOURS_COORDINATED
            if _coordinating(order)
            else _hours_text(order, words)
        )
        hours = words.HOURS_LINE.format(hours=value)
    day = _when_day(order, words) if _shipping(order) else _day(order.slot_start, words)
    # No sum once the business marked the order paid (MEH-3962 lets it from
    # «אושרה» on): «לתשלום» would ask for money already taken. A deposit it
    # logged is taken off for the same reason (MEH-4821); `total_line` names
    # the order's whole sum.
    total = ""
    if order.paid_at is None:
        line, sum_ = total_line, to_pay_agorot(order)
        if line is None:
            line, sum_ = words.TOTAL_LINE, left_agorot(order, logged_sum(order))
        total = line.format(total=shekels_text(sum_))
    return str(
        words.DAY_LINE.format(day=day)
        + hours
        + words.FULFILMENT_LINE.format(
            fulfilment=words.FULFILMENT[str(order.fulfilment)]
        )
        + address_line_for(order, place, words)
        + (words.PICKUP_NOTE_LINE.format(note=note) if note and place else "")
        + gifts.buyer_line(order, _no_links, words)  # MEH-4876
        + _delivery_address_line(order, words)
        + items_block(order, words=words, seller=getattr(order, "producer", None))
        + total
    )
