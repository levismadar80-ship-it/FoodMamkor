# guard-ok: backend/pyproject.toml is edit-denied for CC, so this file cannot be added to [tool.mypy].files here
"""
Module:   product_order_whatsapp_buttons
Purpose:  Put the text with buttons in front of an order's WhatsApp message.
          The message already composed stays behind it as the fallback, so a
          text Meta refuses costs the buttons and never the message.
Touches:  the database, to read (why an order was closed, the pickup's street).
Does NOT: send. product_order_outbox.py and order_destination_outbox.py do.
Related:  whatsapp_button_templates.py (the classes), whatsapp_button_bodies.py
History:  MEH-4467 (creation; Sapir approved the texts 29-30/12/2026)
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass
from types import ModuleType
from typing import Any
from urllib.parse import quote

from sqlalchemy.orm import Session

from app.config import settings
from app.market import MARKET
from app.models import Producer
from app.models.product_orders import ProductOrder, ProductOrderEvent
from app.schemas.payment_link import prepay_link
from app.services import outbound_guard
from app.services import whatsapp_button_templates as bt
from app.services import whatsapp_templates as wt
from app.services.prepay_copy import buyer_refund_line
from app.services.product_order_copy import _no_links  # noqa: PLC2701
from app.services.product_order_facts import (  # noqa: PLC2701
    _day,
    _fulfilment_text,
    _hhmm,
    business_link,
    wa_param,
)
from app.services.product_order_feed import items_text
from app.services.product_order_paid import (
    cancelled_after_paying,
    with_logged_payment,
)

logger = logging.getLogger(__name__)

# Off until one real message was opened on a phone and on a computer: the link
# carries the order's key after a «#», and only a real send shows that Meta
# keeps it (Sapir 30/12/2026).
ORDER_BUTTONS_LIVE = False
# The two pickup reminders mix answer buttons with a link button. Their own
# switch: they go on only if the three buttons show on a computer too.
REMINDER_BUTTONS_LIVE = False
# A map above «ready for pickup», only where the buyer may see the exact street
# (Sapir 30/12/2026). A new order feature: it stays off until the pause Sapir set
# on them ends (3-10/1/2027) and one real message showed the map on an iPhone,
# an Android phone and a computer.
READY_MAP_LIVE = False

NOT_CHARGED = "לא חויבתם"
_REASONS = {
    "declined": "בית העסק לא יכול למלא את ההזמנה",
    "cancelled": "בית העסק ביטל את ההזמנה",
    "expired": "בית העסק לא ענה בזמן",
}
_CHANGE_UNANSWERED = "לא התקבלה תשובה לשינוי שבית העסק הציע"
_PRICE_UNANSWERED = "לא התקבלה תשובה על המחיר שבית העסק הציע"


def _buttons_on() -> bool:
    # A button always opens the live site: Meta keeps its address in the
    # template. From staging it would lead to an order that is not there.
    return ORDER_BUTTONS_LIVE and outbound_guard.is_production()


@dataclass(frozen=True)
class _Ask:
    db: Session
    order: ProductOrder
    producer: Producer
    values: dict[str, str]  # the fields of the message already composed
    # The owner's preview: an order with no status, items or history.
    sample: bool = False


def _button_page(link: str) -> str:
    return link.removeprefix(f"{settings.frontend_url}/")


def _items_line(order: ProductOrder, seller: Any = None) -> str:
    return _no_links(wa_param(items_text(order, seller)))


def _fill_buttons(
    template: type[bt.OrderButtonTemplate], ask: _Ask, **more: str
) -> bt.OrderButtonTemplate:
    """The new text from the old one's fields; `more` are those it lacked."""
    values = {**ask.values, "page": _button_page(ask.values["link"]), **more}
    return template(**{field: values[field] for field in template.model_fields})


# None or empty: this order gets today's text.
Maker = Callable[
    [_Ask], bt.OrderButtonTemplate | tuple[bt.OrderButtonTemplate, ...] | None
]


def _same_facts(template: type[bt.OrderButtonTemplate]) -> Maker:
    return lambda ask: _fill_buttons(template, ask)


def _with_items(template: type[bt.OrderButtonTemplate]) -> Maker:
    """To the business: the items as it wrote them."""
    return lambda ask: _fill_buttons(template, ask, items=_items_line(ask.order))


def _with_items_for_buyer(template: type[bt.OrderButtonTemplate]) -> Maker:
    return lambda ask: _fill_buttons(
        template, ask, items=_items_line(ask.order, ask.producer)
    )


def _custom_received(ask: _Ask) -> bt.OrderButtonTemplate:
    order = ask.order
    return _fill_buttons(
        bt.ProductOrderCustomReceivedV3,
        ask,
        guests=str(order.guests),
        # No address: the buyer sees it once the business said yes.
        fulfilment=_fulfilment_text(order, None),
        day=_day(order.slot_start),
    )


def buyer_cancelled_buttons(
    order: ProductOrder, customer: str
) -> bt.OrderButtonTemplate:
    """To the business, so it stops preparing: the email alone may be read
    hours later. Not made from an older text; there was none."""
    return bt.ProductOrderBuyerCancelledV2(
        customer_name=customer,
        items=_items_line(order),
        day=_day(order.slot_start),
        page=_button_page(business_link()),
    )


def cancelled_channels() -> tuple[str, ...]:
    """How the business hears that the customer cancelled."""
    return ("whatsapp", "email") if _buttons_on() else ("email",)


def received_text(
    order: ProductOrder, name: str, link: str, _place: str | None, _words: ModuleType
) -> wt.WhatsAppTemplate:
    """To a buyer with no proven address: her order reached the business."""
    custom = bool(order.is_custom)  # MEH-4390: no price yet
    of = wt.ProductOrderCustomReceivedV1 if custom else wt.ProductOrderReceivedV1
    return of(business_name=name, link=link)


def change_waiting_buttons(
    order: ProductOrder, name: str, link: str, _place: str | None, words: ModuleType
) -> wt.WhatsAppTemplate:
    """To a buyer who has not answered the change the business proposed. Not
    made from an older text; there was none."""
    until = order.expires_at
    return bt.ProductOrderChangeWaitingV2(
        business_name=name,
        deadline=words.DEADLINE.format(day=_day(until, words), time=_hhmm(until)),
        page=_button_page(link),
    )


def change_reminder_on() -> bool:
    """The reminder has no text without a button, so it waits for the switch."""
    return _buttons_on()


def _confirmed_buttons(ask: _Ask) -> bt.OrderButtonTemplate:
    # Imported here: product_order_views imports product_order_state, which
    # imports the outbox.
    from app.services.product_order_views import pays_all_ahead, prepay_timing

    info = ask.producer.payment_info
    if ask.sample:  # the sample has no status, so pays_all_ahead cannot be asked
        ahead = prepay_link(info) is not None and prepay_timing(info) == "advance"
    else:
        ahead = pays_all_ahead(ask.producer, ask.order)
    of = bt.ProductOrderConfirmedPrepayV2 if ahead else bt.ProductOrderConfirmedV2
    return _fill_buttons(of, ask, items=_items_line(ask.order, ask.producer))


def _ready_buttons(ask: _Ask) -> tuple[bt.OrderButtonTemplate, ...]:
    """With navigation and the pickup number, and behind it the text without
    them. Meta twice filed another text with this number as a login code
    (30/12/2026); if it does so here, the buyer still gets the button."""
    # cycle, as above
    from app.services.product_order_views import _location_text, pickup_place_on_map

    place, code = pickup_place_on_map(ask.db, ask.order), ask.order.pickup_code
    street = _location_text(place)
    plain = _fill_buttons(bt.ProductOrderReadyV3, ask)
    if place is None or not street or not code:
        return (plain,)
    facts = {"pickup_code": str(code), "map_query": quote(street, safe="")}
    pickup = _fill_buttons(bt.ProductOrderReadyPickupV1, ask, **facts)
    if not READY_MAP_LIVE or place.lat is None or place.lng is None:
        return (pickup, plain)
    with_map = _fill_buttons(
        bt.ProductOrderReadyPickupMapV1,
        ask,
        **facts,
        latitude=str(place.lat),
        longitude=str(place.lng),
        address=street,
    )
    return (with_map, pickup, plain)


def _waiting_buttons(ask: _Ask) -> bt.OrderButtonTemplate | None:
    # «לאישור או לדחייה» is wrong for a custom request: it waits for a price.
    return None if ask.order.is_custom else _fill_buttons(bt.ProductOrderWaitingV2, ask)


def _tomorrow_pickup(ask: _Ask) -> bt.OrderButtonTemplate | None:
    if not REMINDER_BUTTONS_LIVE:
        return None
    return _fill_buttons(bt.ProductOrderTomorrowPickupV1, ask)


def _today_buttons(ask: _Ask) -> bt.OrderButtonTemplate | None:
    code = ask.order.pickup_code
    if not REMINDER_BUTTONS_LIVE or not code:
        return None
    return _fill_buttons(bt.ProductOrderTodayV2, ask, pickup_code=str(code))


def closed_reason(db: Session, order: ProductOrder) -> str | None:
    """Why the order was closed, or None when no reason can be named truly
    (the business was taken off the site): that buyer gets the short text."""
    from app.services.product_order_views import business_note  # cycle, as above

    status = str(order.status)
    event = (
        db.query(ProductOrderEvent)
        .filter_by(order_id=order.id, to_status=status)
        .order_by(ProductOrderEvent.created_at.desc())
        .first()
    )
    if event is None:
        return None
    if status == "expired" and event.from_status == "change_proposed":
        return _PRICE_UNANSWERED if order.is_custom else _CHANGE_UNANSWERED
    if status == "cancelled" and event.actor not in ("business", "admin"):
        return None
    reason = _REASONS.get(status)
    note = _no_links(business_note(db, order) or "")
    return f"{reason}. בית העסק כתב: {note}" if reason and note else reason


def _closed_buttons(cls: type[bt.OrderButtonTemplate]) -> Maker:
    def make(ask: _Ask) -> bt.OrderButtonTemplate | None:
        order = ask.order
        reason = _REASONS["cancelled"] if ask.sample else closed_reason(ask.db, order)
        if reason is None:
            return None
        logged = order.id in with_logged_payment(ask.db, [order])
        paid = cancelled_after_paying(order, ask.producer.payment_info, logged)
        maybe_paid = paid or order.confirmed_at is not None
        refund = buyer_refund_line(str(ask.producer.name)).removesuffix(".")
        return _fill_buttons(
            cls,
            ask,
            day=_day(order.slot_start),
            reason=reason,
            payment=refund if maybe_paid else NOT_CHARGED,
        )

    return make


# The text with the link in it → the one with buttons. `type`, not
# isinstance: a parcel's class is not its parent's text.
_WITH_BUTTONS: dict[type[wt.WhatsAppTemplate], Maker] = {
    wt.ProductOrderReceivedV1: _with_items_for_buyer(bt.ProductOrderReceivedV2),
    wt.ProductOrderCustomReceivedV1: _custom_received,
    wt.ProductOrderConfirmedV1: _confirmed_buttons,
    wt.ProductOrderConfirmedParcelV1: _with_items_for_buyer(
        bt.ProductOrderConfirmedParcelV2
    ),
    wt.ProductOrderChangeV2: _same_facts(bt.ProductOrderChangeV3),
    wt.ProductOrderReadyV1: _ready_buttons,
    wt.ProductOrderTomorrowV2: _same_facts(bt.ProductOrderTomorrowV5),
    wt.ProductOrderTomorrowV4: _tomorrow_pickup,
    wt.ProductOrderTodayV1: _today_buttons,
    wt.ProductOrderDeclinedV1: _closed_buttons(bt.ProductOrderDeclinedV2),
    wt.ProductOrderClosedV1: _closed_buttons(bt.ProductOrderClosedV3),
    wt.ProductOrderNewV1: _with_items(bt.ProductOrderNewV2),
    wt.ProductOrderAutoV1: _with_items(bt.ProductOrderAutoV2),
    wt.ProductOrderNewParcelV1: _with_items(bt.ProductOrderNewParcelV2),
    wt.ProductOrderAutoParcelV1: _with_items(bt.ProductOrderAutoParcelV2),
    wt.ProductOrderCustomV1: _same_facts(bt.ProductOrderCustomV2),
    wt.ProductOrderWaitingV1: _waiting_buttons,
}


def with_buttons(
    db: Session,
    order: ProductOrder,
    producer: Producer,
    templates: tuple[wt.WhatsAppTemplate, ...],
    *,
    sample: bool = False,
) -> tuple[wt.WhatsAppTemplate, ...]:
    """`templates` as they are sent, first choice first, with the text that
    has buttons before them when there is one. Hebrew only: Meta holds no
    English version of these."""
    first = templates[0]
    make = _WITH_BUTTONS.get(type(first))
    if (
        not _buttons_on()
        or make is None
        or first.send_language != MARKET.whatsapp_language
    ):
        return templates
    try:
        newer = make(_Ask(db, order, producer, first.model_dump(), sample))
    except Exception:  # noqa: BLE001 — the message matters more than its buttons
        logger.exception("no buttons for %s, sending the usual text", first.name)
        return templates
    if newer is None:
        return templates
    return (*(newer if isinstance(newer, tuple) else (newer,)), *templates)
