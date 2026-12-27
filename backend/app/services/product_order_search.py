"""
Module:   product_order_search
Purpose:  Narrow the business's order list to the orders whose customer name or
          phone matches what the owner typed, closed orders included.
Does NOT: decide who sees which order (services/order_access.visible_orders
          runs first) or page the result (routers/product_order_business.py).
Related:  backend/app/utils/phone.py (the stored phone is the calling code + 9 digits,
          services/product_order_phone.canonical_phone).
History:  MEH-4518 (creation: order search, Sapir 09/12, from the
          mysweetorders.app comparison).
"""

from __future__ import annotations

import re
from typing import Any

from sqlalchemy import false

from app.market import MARKET
from app.models.product_orders import ProductOrder
from app.utils.pasted_text import search_text
from app.utils.sql import LIKE_ESCAPE, escape_like

SEARCH_MIN = 2
SEARCH_MAX = 60
# Fewer digits than this match too many numbers to be a phone search.
PHONE_MIN_DIGITS = 3

_NON_DIGIT = re.compile(r"\D")
# A dash of any kind: a number copied from a contact card or a document.
_NOT_PHONE = re.compile(r"[^\d\s+()\-\u05be\u2010-\u2015\u2212]")


def _phone_digits(raw: str) -> str | None:
    """The digits to look for in the stored phone, or None for a name search.

    A local number ("054…") is stored without its trunk 0, after the
    market's calling code (MEH-4444: `app.market`).
    """
    code = MARKET.phone_country_code
    if _NOT_PHONE.search(raw):
        return None
    digits = _NON_DIGIT.sub("", raw)
    if len(digits) < PHONE_MIN_DIGITS:
        return None
    if digits.startswith("0"):
        return code + digits[1:]
    if digits.startswith(code + "0"):
        # "+<code> 054…": the country code and the trunk 0 together.
        return code + digits[len(code) + 1 :]
    return digits


def matching_orders(query: Any, raw: str) -> Any:
    """`query` narrowed to orders whose name or phone holds `raw`."""
    text = search_text(raw)
    if len(text) < SEARCH_MIN:
        # Blank padding would make "%%", every order: a search for nothing finds nothing.
        return query.filter(false())
    digits = _phone_digits(text)
    if digits is not None:
        # REUSES: backend/app/utils/sql.py:20 — escape_like + LIKE_ESCAPE.
        return query.filter(ProductOrder.customer_phone.like(f"%{digits}%"))
    return query.filter(
        ProductOrder.customer_name.ilike(f"%{escape_like(text)}%", escape=LIKE_ESCAPE)
    )
