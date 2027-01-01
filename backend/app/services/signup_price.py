# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   signup_price
Purpose:  What one place in an event or a workshop costs, as an email says it.
Does NOT: price a group buy (group_buy_price_text.py) or an order.
Related:  booking_cancellations.py::_message · registration_emails.py
History:  MEH-4467 (creation; price_text moved here from booking_cancellations)
"""

from types import ModuleType
from typing import Any

from app.market import MARKET
from app.models.models import Event, Experience
from app.services.buyer_language import booking_words


def price_text(price: Any, words: ModuleType) -> str:
    if not price:
        return str(words.FREE)
    number = int(price) if price == int(price) else format(price, ".2f")
    return f"{number} {MARKET.currency_symbol}"


def _listed(item: Event | Experience) -> Any:
    return item.price if isinstance(item, Event) else item.price_per_person


def costs_money(item: Event | Experience) -> bool:
    return bool(item.price_on_request or (_listed(item) or 0) > 0)


def price_each(item: Event | Experience, locale: str) -> str:
    """The price with its currency sign; "" for a free place, and for a price on request, which the
    site does not know."""
    if item.price_on_request or not _listed(item):
        return ""
    return price_text(_listed(item), booking_words(locale))
