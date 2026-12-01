"""
Module:   product_order_buyer_scope
Purpose:  Which product orders belong to a signed-in buyer: the ones she
          placed while signed in, and the ones placed as a guest to the phone
          her account has verified. A buyer who lost the WhatsApp link to a
          guest order finds it in «ההזמנות שלי» once she verifies that phone.
Touches:  nothing (builds a SQLAlchemy filter).
Does NOT: verify a phone — services/user_phone_verify.py does, with a WhatsApp
          code to that number. Nor does it attach a guest order to the account
          (user_id stays NULL): an order placed by someone else to a number
          that later changes hands is matched only while the new owner has
          verified it, and only for the 30 days a closed order stays visible.
          A guest order placed AFTER her verification is not matched: by then
          the number may have passed to someone else (a stamp never expires),
          and the new holder's orders are not hers (MEH-4070 review).
Related:  routers/product_order_buyer.py (list_own_orders, _own_order),
          routers/my_orders_any.py (_has_product_order),
          services/product_order_create.py (customer_phone is stored in the
          canonical form canonical_il_msisdn returns)
History:  MEH-4070 (creation; buyer order journey research 30/11/2026, gap 3)
"""

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import and_, or_

from app.models import ProductOrder, User
from app.services import user_phone_verify
from app.utils.phone import canonical_il_msisdn


def verified_order_phone(user: User) -> str | None:
    """The account phone in the form orders store it, only while verified."""
    if not user_phone_verify.is_verified(user):
        return None
    return canonical_il_msisdn(str(user.phone))


def _verified_at_naive_utc(user: User) -> datetime:
    """phone_verified_at in the naive-UTC shape product_orders.created_at has."""
    stamp: datetime = user.phone_verified_at  # type: ignore[assignment]
    if stamp.tzinfo is not None:
        stamp = stamp.astimezone(timezone.utc).replace(tzinfo=None)
    return stamp


def own_orders_clause(user: User) -> Any:
    """Her orders: placed while signed in, or as a guest to her verified phone
    before she verified it.

    A guest order placed to that phone needed a WhatsApp code sent to it
    (product_order_create._phone_proof), so whoever held the phone then made
    it. She held it when she verified; after that, it may have changed hands.
    """
    mine = ProductOrder.user_id == user.id
    phone = verified_order_phone(user)
    if phone is None:
        return mine
    return or_(
        mine,
        and_(
            ProductOrder.user_id.is_(None),
            ProductOrder.customer_phone == phone,
            ProductOrder.created_at <= _verified_at_naive_utc(user),
        ),
    )
