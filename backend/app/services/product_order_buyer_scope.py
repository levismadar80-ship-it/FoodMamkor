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
          verified it, and only for the 30 days a closed order stays visible
          to anyone but its account (`listed_clause`, MEH-4122).
          A guest order placed AFTER her verification is not matched: by then
          the number may have passed to someone else (a stamp never expires),
          and the new holder's orders are not hers (MEH-4070 review).
Related:  routers/product_order_buyer.py (list_own_orders, _own_order),
          routers/my_orders_any.py (_has_product_order),
          services/product_order_create.py (customer_phone is stored in the
          canonical form canonical_il_msisdn returns)
History:  MEH-4070 (creation; buyer order journey research 30/11/2026, gap 3);
          MEH-4122 (`listed_clause`: her own account orders stay listed for
          good, like Wolt's and Amazon's order history).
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
    stamp = user.phone_verified_at
    if stamp is None:  # the caller asked verified_order_phone first
        raise ValueError("the phone of this account is not verified")
    if stamp.tzinfo is not None:
        stamp = stamp.astimezone(timezone.utc)
    return stamp


def own_orders_clause(user: User) -> Any:
    """Her orders: placed while signed in, or as a guest to her verified phone
    before she verified it.

    A guest order placed to that phone needed a WhatsApp code sent to it, with
    the order or up to 30 days before it from the same browser (MEH-3684,
    product_order_create._phone_proof), so whoever held the phone then made
    it. She held it when she verified; after that, it may have changed hands.
    An order a business added (MEH-4200, source='owner') proved no phone, so
    it is never hers by phone: a mistyped number would show a stranger's order.
    """
    mine = ProductOrder.user_id == user.id
    phone = verified_order_phone(user)
    if phone is None:
        return mine
    return or_(
        mine,
        and_(
            ProductOrder.user_id.is_(None),
            ProductOrder.source == "site",
            ProductOrder.customer_phone == phone,
            ProductOrder.created_at <= _verified_at_naive_utc(user),
        ),
    )


def listed_clause(user: User, shown_since: datetime) -> Any:
    """MEH-4122: the orders «ההזמנות שלי» lists. An order she placed signed in
    is hers for good, the way Wolt and Amazon keep the whole history. A guest
    order matched by phone keeps the 30-day window (`shown_since`): it carries
    no account, and the number may have changed hands since."""
    recent = ProductOrder.closed_at.is_(None) | (ProductOrder.closed_at >= shown_since)
    return and_(own_orders_clause(user), or_(ProductOrder.user_id == user.id, recent))


def visible_after_close(order: ProductOrder, user: User | None, by_token: bool) -> bool:
    """MEH-4122: whether the order page still answers for this caller once the
    closed-order window passed — only for her own account, reading by id. A
    token is a link that may have been forwarded, so it keeps the window."""
    return (
        not by_token
        and user is not None
        and order.user_id is not None
        and order.user_id == user.id
    )
