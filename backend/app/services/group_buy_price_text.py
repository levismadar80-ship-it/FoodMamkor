# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   group_buy_price_text
Purpose:  What a group buy costs one participant, as a line of her email: the
          price of a unit when the group reaches its goal, and her own order
          before the pickup.
Touches:  reads the group's joins.
Does NOT: decide a price (group_buy_pricing.py) or send.
Related:  group_buy_notifications.py (the emails) · booking_copy*.py (the words)
History:  MEH-4467 (creation)
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from app.models.models import GroupBuy, GroupBuyCommit, User
from app.services.buyer_language import Worded, booking_words, in_every_language
from app.services.group_buy_pricing import (
    committed_units,
    participant_unit_price,
    payment_open,
    priced_at_close,
)
from app.utils.money import format_price

# email → her line
Lines = dict[str, Worded]


def _units_by_email(db: Session, gb: GroupBuy) -> dict[str, int]:
    rows = (
        db.query(User.email, GroupBuyCommit.quantity)
        .join(GroupBuyCommit, GroupBuyCommit.user_id == User.id)
        .filter(GroupBuyCommit.group_buy_id == gb.id)
    )
    return {str(email): max(quantity or 1, 1) for email, quantity in rows if email}


def _joined_units(db: Session, gb: GroupBuy) -> int:
    # A query, not gb.commits: the join that set the email off may be missing
    # from a relationship read earlier in the request.
    joins = db.query(GroupBuyCommit).filter(GroupBuyCommit.group_buy_id == gb.id)
    return committed_units(joins.all())


def unit_price_lines(db: Session, gb: GroupBuy) -> Lines:
    """«המחיר ליחידה: 45» and the currency sign. A price that can still move until the group closes
    says so, and the final-price email follows."""
    units = _joined_units(db, gb)
    moves = priced_at_close(gb) and gb.final_price_per_unit is None

    def line(quantity: int, locale: str) -> str:
        words = booking_words(locale)
        text = words.GROUP_UNIT_PRICE_NOW if moves else words.GROUP_UNIT_PRICE
        price = format_price(participant_unit_price(gb, units, quantity))
        return str(text.format(price=price))

    return {
        email: in_every_language(lambda at, q=quantity: line(q, at))  # type: ignore[misc]
        for email, quantity in _units_by_email(db, gb).items()
    }


def own_order_lines(db: Session, gb: GroupBuy) -> Lines:
    """«ההזמנה שלכם: 2 יחידות, 90» with the sign. With no sum while the price can still move."""
    units = _joined_units(db, gb)

    def line(quantity: int, locale: str) -> str:
        words = booking_words(locale)
        order = (
            words.GROUP_ONE_UNIT
            if quantity == 1
            else words.GROUP_UNITS.format(count=quantity)
        )
        if payment_open(gb):
            total = participant_unit_price(gb, units, quantity) * quantity
            order = f"{order}, {format_price(total)}"
        return str(words.GROUP_YOUR_ORDER.format(order=order))

    return {
        email: in_every_language(lambda at, q=quantity: line(q, at))  # type: ignore[misc]
        for email, quantity in _units_by_email(db, gb).items()
    }
