# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_gift
Purpose:  MEH-4876 — reads the gift columns of an order: whether it is a gift,
          what the business's view says, and the lines of the emails.
Does NOT: write a phone or a greeting into anything the buyer's token opens,
          and never sends to the recipient.
Related:  schemas/product_order_gift.py, services/product_order_views.py,
          services/product_order_outbox.py, services/order_handover.py;
          erased by services/product_order_privacy.py
History:  MEH-4876 (creation, 26/12/2026)
"""

from collections.abc import Callable
from types import ModuleType
from typing import Any

from app.models.product_orders import ProductOrder
from app.schemas.product_order_gift import GiftIn
from app.services import product_order_copy as hebrew
from app.utils.phone import local_digits

BUSINESS_LINE = "מתנה · למסירה: {name}, {phone}\n"
MESSAGE_LINE = "ברכה: {message}\n"
PAYER_LINE = "הזמנה ותשלום: {name}, {phone}\n"
DO_NOT_COLLECT_LINE = "לא לגבות במסירה\n"


def gift_columns(gift: GiftIn | None) -> dict[str, Any]:
    if gift is None:
        return {}
    return {
        "gift_recipient_name": gift.recipient_name,
        "gift_recipient_phone": gift.recipient_phone,
        "gift_message": gift.message,
    }


def is_gift(order: ProductOrder) -> bool:
    return bool(order.gift_recipient_name)


def gift_view(order: ProductOrder) -> dict[str, Any] | None:
    """The business's view of the gift, None for an ordinary order."""
    if not is_gift(order):
        return None
    return {
        "recipient_name": order.gift_recipient_name,
        "recipient_phone": order.gift_recipient_phone or "",
        "message": order.gift_message,
    }


def phone_as_dialled(phone: str) -> str:
    """«050-123-4567», «04-812-3456»; as stored when it does not parse."""
    local = local_digits(phone)
    if local is None:
        return phone
    head = len(local) - 7
    return f"{local[:head]}-{local[head : head + 3]}-{local[head + 3 :]}"


def buyer_line(
    order: ProductOrder, plain: Callable[[str], str], words: ModuleType = hebrew
) -> str:
    """`plain` strips links from what a person typed (outbox `_no_links`)."""
    if not is_gift(order):
        return ""
    return str(words.GIFT_LINE.format(name=plain(str(order.gift_recipient_name))))


def who_lines(  # the business's email: whom to deliver to, and who pays
    order: ProductOrder, customer: str, phone: str, plain: Callable[[str], str]
) -> str:
    recipient = plain(str(order.gift_recipient_name))
    dialled = phone_as_dialled(str(order.gift_recipient_phone or ""))
    message = plain(str(order.gift_message or ""))
    return (
        BUSINESS_LINE.format(name=recipient, phone=dialled)
        + (MESSAGE_LINE.format(message=message) if message else "")
        + PAYER_LINE.format(name=customer, phone=phone)
    )


def for_recipient(order: ProductOrder, plain: Callable[[str], str]) -> str:
    """« (מתנה עבור נועה)» after the buyer's first name, in the calendar and
    the tomorrow email, which name people by the first name only."""
    names = plain(str(order.gift_recipient_name or "")).split()
    return f" (מתנה עבור {names[0]})" if names else ""


def collect_line(order: ProductOrder) -> str:
    return DO_NOT_COLLECT_LINE if is_gift(order) else ""
