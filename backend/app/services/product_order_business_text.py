# guard-ok: backend/pyproject.toml is edit-denied for CC, so this file cannot be added to [tool.mypy].files here; the code came unchanged from product_order_outbox.py (MEH-4467)
"""
Module:   product_order_business_text
Purpose:  What the business is told about an order: for each message kind that
          goes to it, one function with the WhatsApp template, the email
          subject and the email body.
Touches:  Nothing. Pure functions of the order.
Does NOT: choose the kind, address or send it: product_order_outbox's KINDS
          table names the function of each kind, for both order lanes.
Related:  app/services/product_order_outbox.py (KINDS), product_order_copy.py
          (the sentences), product_order_facts.py (day, hours, place, items)
History:  MEH-4467 (taken out of product_order_outbox._business_text: one
          function per kind in place of one chain of ifs; same words)
"""

from collections.abc import Callable
from datetime import datetime

from app.market import MARKET  # MEH-4443
from app.models.product_orders import ProductOrder
from app.services import product_order_gift as gifts  # MEH-4876
from app.services import product_order_runs_out as runs_out  # MEH-4875
from app.services import whatsapp_templates as wt
from app.services.product_order_copy import (
    BUSINESS_ITEMS_HEADING,
    BUYER_CANCELLED_SUBJECT,
    BUYER_CANT_COME_BODY,
    BUYER_CANT_COME_SUBJECT,
    ASKED_ADDRESS,
    ASKED_DAY,
    ASKED_SHIP_ADDRESS,
    CHANGE_ASKED_ADDRESS_LINE,
    CHANGE_ASKED_BODY,
    CHANGE_ASKED_SUBJECT,
    CUSTOM_NEW_BODY,
    CUSTOM_NEW_SUBJECT,
    CUSTOM_WAITING_BODY,
    CUSTOM_WAITING_SUBJECT,
    NEW_ORDER_AUTO_OPENING,
    NEW_ORDER_AUTO_SUBJECT,
    NEW_ORDER_OPENING,
    NEW_ORDER_OPENING_BY,
    NEW_ORDER_SUBJECT,
    NEW_ORDER_SUMMARY,
    FULFILMENT as _FULFILMENT,
    ORDER_NEWS,
    WAITING_SUBJECT,
    _no_links,
)
from app.services.product_order_facts import (
    _coordinating,
    _day,
    _delivery_address_line,
    _fulfilment_text,
    _hhmm,
    _hours_text,
    _phone_text,
    _shipping,
    _when_day,
    business_link,
    items_block,
    wa_param,
)
from app.services.product_order_handover import agreed_end, agreed_start
from app.services.product_order_moved import asked_window
from app.services.product_order_paid import to_pay_agorot
from app.services.product_order_paid import cancelled_by_us
from app.services.product_order_whatsapp_buttons import (
    buyer_cancelled_buttons,
)
from app.utils.money import shekels_text

REMIND_BUSINESS_AFTER_HOURS = 4

# WhatsApp template, email subject, email body.
Text = tuple[wt.WhatsAppTemplate, str, str]
# The order, the pickup point the buyer chose, and how many orders she has
# made here (both used by «new order» only).
BusinessText = Callable[[ProductOrder, str | None, int], Text]


def _email_only(subject: str, body: str) -> Text:
    """A kind owed by email alone; its template slot is never sent."""
    return (
        wt.ProductOrderClosedV1(business_name="", link=business_link()),
        subject,
        body,
    )


def _customer(order: ProductOrder) -> str:
    return _no_links(wa_param(str(order.customer_name))) or "—"


def _deadline(order: ProductOrder) -> str:
    return f"{_day(order.expires_at)} {_hhmm(order.expires_at)}"


def repeat_tag(orders: int) -> str:
    """« (לקוח חוזר · שתי הזמנות)» after the customer's name in the new-order
    email, in the order card's words (he.json orders.card.repeat_count), or
    nothing on a first order. Email only: the WhatsApp template is fixed."""
    if orders < 2:
        return ""
    count = "שתי הזמנות" if orders == 2 else f"{orders} הזמנות"
    return f" (לקוח חוזר · {count})"


def _who_lines(order: ProductOrder, customer: str) -> str:
    """Who ordered; for a gift also whom to deliver it to (MEH-4876)."""
    phone = _phone_text(order)
    if gifts.is_gift(order):
        return gifts.who_lines(order, customer, phone, _no_links)
    return f"לקוח: {customer}\nטלפון: {phone}\n"


def _custom_request(order: ProductOrder) -> Text:
    # MEH-4390: email in request words; WhatsApp on product_order_custom_v1
    # (approved by Meta 8/12/2026).
    customer = _no_links(_customer(order))  # security review: no button from a name
    fulfilment = _FULFILMENT[str(order.fulfilment)]
    day, link = _day(order.slot_start), business_link()
    body = CUSTOM_NEW_BODY.format(
        customer=customer,
        guests=order.guests,
        fulfilment=fulfilment,
        day=day,
        note=_no_links(str(order.note or "")),  # DO NOT drop: MEH-4066 review
        link=link,
    )
    template = wt.ProductOrderCustomV1(
        customer_name=customer,
        guests=str(order.guests),
        fulfilment=fulfilment,
        day=day,
        link=link,
    )
    return template, CUSTOM_NEW_SUBJECT, body


def new_order(order: ProductOrder, place: str | None, repeat: int) -> Text:
    if order.is_custom:
        return _custom_request(order)
    customer, link = _customer(order), business_link()
    total = shekels_text(to_pay_agorot(order))
    template = wt.ProductOrderNewV1(
        customer_name=customer,
        count=str(sum(int(line.qty) for line in order.items)),
        total=total,
        # MEH-4157: which of her pickup places, as confirmed/ready do.
        fulfilment=_fulfilment_text(order, place),
        day=_when_day(order),
        starts=_hhmm(agreed_start(order)),
        ends=_hhmm(agreed_end(order)),
        link=link,
    )
    # Email-structure doc 13/12 (Sapir approved «לבנות»): one opening
    # line, then the facts one per line and the items, which the email
    # frame draws as a details card; the subject carries the sum and day.
    pending = str(order.status) == "pending"
    if pending and isinstance(order.expires_at, datetime):
        opening = NEW_ORDER_OPENING_BY.format(deadline=_deadline(order))
    else:
        opening = NEW_ORDER_OPENING if pending else NEW_ORDER_AUTO_OPENING
    note = _no_links(str(order.note or ""))  # security review: no button
    body = (
        f"{opening}\n"
        + _who_lines(order, f"{customer}{repeat_tag(repeat)}")
        # 13/12 (Sapir left it to me): the buyer's phone, as the owner's
        # order screen shows it, so the business can call or WhatsApp
        # her; an answer to the email reaches us, not her.
        + f"מועד: {_day(order.slot_start)}, {_hours_text(order)}\n"
        f"אופן קבלה: {_fulfilment_text(order, place)}\n"
        f"{_delivery_address_line(order)}"
        f"{items_block(order, BUSINESS_ITEMS_HEADING)}"
        f"לתשלום: {total} {MARKET.currency_symbol}\n"
        + gifts.collect_line(order)
        + (f"הערת הלקוח: {note}\n" if note else "")
        + runs_out.business_line(order)
        + f"\n{'לאישור או לדחייה' if pending else 'לפרטי ההזמנה'}: {link}"
    )
    # MEH-3296: confirmed on its own (the business's auto-confirm): nothing
    # waits for approval, so the email says so, and the WhatsApp template, whose
    # text asks for approval, is not sent (KINDS: asks_approval).
    title = NEW_ORDER_SUBJECT if pending else NEW_ORDER_AUTO_SUBJECT
    summary = NEW_ORDER_SUMMARY.format(
        total=total,
        fulfilment=_FULFILMENT[str(order.fulfilment)],
        day=_day(order.slot_start),
    )
    return template, f"{title} · {summary}", body


def still_waiting(order: ProductOrder, _place: str | None, _repeat: int) -> Text:
    deadline, link = _deadline(order), business_link()
    # 8/12/2026: the approved waiting template fits a custom request too.
    template = wt.ProductOrderWaitingV1(
        hours=str(REMIND_BUSINESS_AFTER_HOURS), deadline=deadline, link=link
    )
    if order.is_custom:
        body = CUSTOM_WAITING_BODY.format(deadline=deadline, link=link)
        return template, CUSTOM_WAITING_SUBJECT, body
    body = (
        f"ההזמנה של {_no_links(_customer(order))} מחכה לתשובה כבר "
        f"{REMIND_BUSINESS_AFTER_HOURS} שעות. "
        f"אם לא תענו עד {deadline}, היא תתבטל.\nלאישור או לדחייה: {link}"
    )
    return template, WAITING_SUBJECT, body


def news(kind: str) -> BusinessText:
    """MEH-4467: a move the business did not make (product_order_news)."""

    def text(order: ProductOrder, _place: str | None, _repeat: int) -> Text:
        subject, body = ORDER_NEWS[kind]["custom" if order.is_custom else "order"]
        # MEH-4867: «שנמסרה ב…» is the day it was handed, not the day planned.
        at = order.handed_at if kind == "buyer_thanks" else None
        customer, day = _no_links(_customer(order)), _day(at or order.slot_start)
        return _email_only(
            subject, body.format(customer=customer, day=day, link=business_link())
        )

    return text


def buyer_cant_come(order: ProductOrder, _place: str | None, _repeat: int) -> Text:
    body = BUYER_CANT_COME_BODY.format(
        customer=_no_links(_customer(order)),
        day=_day(order.slot_start),
        hours=_hours_text(order),
        link=business_link(),
    )
    return _email_only(BUYER_CANT_COME_SUBJECT, body)


def _at(order: ProductOrder, start: datetime, end: datetime) -> str:
    """«יום חמישי 31.12, 10:00–11:00»; a day alone while no hour is agreed."""
    if _shipping(order) or _coordinating(order):
        return _day(start)
    return f"{_day(start)}, {_hhmm(start)}–{_hhmm(end)}"


def change_asked(order: ProductOrder, _place: str | None, _repeat: int) -> Text:
    """MEH-4467: the buyer asks to move an order the business confirmed. The
    new address goes in the email only, as the order's own address does."""
    window, asked = asked_window(order), []
    if window is not None:
        asked.append(ASKED_DAY.format(day=_at(order, *window)))
    if order.asked_address:
        asked.append(ASKED_SHIP_ADDRESS if _shipping(order) else ASKED_ADDRESS)
    customer, link = _customer(order), business_link()
    planned = _at(order, agreed_start(order), agreed_end(order))
    now = f"{planned}, {_FULFILMENT[str(order.fulfilment)]}"
    request = ", ".join(asked)
    template = wt.ProductOrderChangeRequestV1(
        customer_name=customer, order=now, request=request, link=link
    )
    address = _no_links(str(order.asked_address or ""))
    body = CHANGE_ASKED_BODY.format(
        customer=customer,
        order=now,
        request=request,
        address=CHANGE_ASKED_ADDRESS_LINE.format(address=address) if address else "",
        link=link,
    )
    return template, CHANGE_ASKED_SUBJECT, body


def _nameless_details(order: ProductOrder) -> str:
    """Items and sum for an order erased on account deletion (no phone left):
    without them the business cannot tell which order to refund. DO NOT add
    anything she typed here (product_order_privacy.erase_buyer_details)."""
    if order.customer_phone:
        return ""
    total, unit = to_pay_agorot(order), MARKET.currency_symbol
    line = f"סה״כ: {shekels_text(total)} {unit}\n" if total else ""
    return items_block(order, BUSINESS_ITEMS_HEADING) + line


def buyer_cancelled(order: ProductOrder, _place: str | None, _repeat: int) -> Text:
    by = "על ידי צוות מהמקור" if cancelled_by_us(order) else "לבקשת הלקוח"
    body = (
        f"ההזמנה של {_no_links(_customer(order))} ל"
        f"{_day(order.slot_start)} {_hours_text(order)} "
        f"בוטלה {by}.\n{_nameless_details(order)}לפרטי ההזמנה: {business_link()}"
    )
    # By WhatsApp only when the customer cancelled herself: the text says so.
    template = buyer_cancelled_buttons(order, _no_links(_customer(order)))
    return template, BUYER_CANCELLED_SUBJECT, body
