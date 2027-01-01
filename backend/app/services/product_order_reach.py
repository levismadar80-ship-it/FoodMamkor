# guard-ok: new module, passes mypy --strict; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_reach
Purpose:  Whether the news of an order reached its buyer. A guest has only
          WhatsApp: when it fails for good, or her number asked us to stop,
          nobody tells her that the order was approved or declined, so the
          business's order card says to call her.
Touches:  Reads product_order_notifications. Writes and sends nothing.
Does NOT: change who gets a message: a number that opted out stays without one
          (whatsapp._recipient_opted_out).
Related:  services/product_order_outbox.py (KINDS: which message is the news of
          which status, and the email owed instead),
          services/product_order_views.py (business_view),
          components/dashboard/orders/OrderCard.jsx
History:  MEH-4467 (creation, 27/12/2026)
"""

from collections.abc import Iterable
from datetime import datetime
from typing import Any, cast

from sqlalchemy.orm import Session

from app.models.product_orders import ProductOrder, ProductOrderNotification
from app.models.utc_datetime import as_utc
from app.services.product_order_facts import _ends
from app.services.product_order_outbox import KINDS, UNREACHABLE

# Why a message was dropped and never went out. A test order, another
# environment or news that no longer held are not reasons to call.
_LOST = (*UNREACHABLE, "stale")


def _news_kinds() -> dict[str, set[str]]:
    """Status → the messages that tell the buyer about it, by any channel."""
    out: dict[str, set[str]] = {}
    for name, kind in KINDS.items():
        for status in kind.tells_buyer:
            out.setdefault(status, set()).add(name)
            if kind.email_instead is not None:
                out[status].add(kind.email_instead)
    return out


_NEWS = _news_kinds()


def buyers_not_reached(
    db: Session, orders: Iterable[ProductOrder], now: datetime
) -> set[Any]:
    """The orders whose status their buyer was not told, by any channel, in one
    query. Not while a message is still tried, and not after the hand-over
    time, when there is nothing left to call about."""
    status_of = {
        order.id: str(order.status)
        for order in orders
        if str(order.status) in _NEWS and as_utc(cast(datetime, _ends(order))) > now
    }
    if not status_of:
        return set()
    rows = db.query(
        ProductOrderNotification.order_id,
        ProductOrderNotification.kind,
        ProductOrderNotification.outcome,
        ProductOrderNotification.last_error,
    ).filter(ProductOrderNotification.order_id.in_(status_of))
    lost: set[Any] = set()
    told: set[Any] = set()
    for order_id, name, outcome, why in rows:
        if name not in _NEWS[status_of[order_id]]:
            continue
        if outcome in ("sent", "pending"):
            told.add(order_id)
        elif outcome == "failed" or why in _LOST:
            lost.add(order_id)
    return lost - told
