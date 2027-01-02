"""
Module:   product_order_privacy
Purpose:  What happens to a buyer's orders when she deletes her account: the
          open ones are cancelled, and every one of them loses her name,
          phone, address, note and status link; her weekly repeats are deleted,
          and so are the businesses' private notes about her (MEH-4038).
Touches:  DB tables product_orders (the personal columns),
          product_order_repeats and producer_customer_notes (deleted) and, through
          product_order_state, the status and the event log of open orders;
          a count of such an order comes off billable_events (MEH-3180);
          product_order_no_show_tombstones (insert, MEH-4467).
          Does not commit — the account deletion owns the transaction.
Does NOT: delete an order row: the business's record that it handed
          something over (and what a commission was computed on) stays,
          without the person.
          A guest order counts as hers when «ההזמנות שלי» showed it as hers
          (product_order_buyer_scope.own_orders_clause, MEH-4070: placed to
          her verified phone before she verified it). Other guest orders are
          not covered: a guest has no account to delete. They lose the same
          columns two years after they close (retention_purge, MEH-4841).
Related:  app/services/user_deletion.py (the caller),
          app/services/product_order_guards.py (the business side of delete)
History:  MEH-3263 (creation; stage 2b of MEH-3216); MEH-3933 (her weekly
          repeats are deleted); MEH-4038 (owner notes about her are deleted,
          including those on her verified phone at any business); MEH-4070 (guest
          orders shown as hers are released too); MEH-4390 (the photo of a
          custom request); MEH-3684 (the codes sent to her phones, so no device
          remembers them); MEH-4841 (erase_buyer_details, shared with the
          nightly purge); MEH-4876 (the recipient of a gift);
          MEH-4467 (a no-show goes on counting, hashed)
"""

from typing import Any

from sqlalchemy import tuple_
from sqlalchemy.orm import Session

from app.models.models import User
from app.models.product_order_notes import ProducerCustomerNote
from app.models.product_order_repeats import ProductOrderRepeat
from app.models.product_orders import (
    PRODUCT_ORDER_OPEN_STATUSES,
    ProductOrder,
    ProductOrderPhoneCode,
)
from app.services import billing_ledger
from app.services.product_order_actions import clear_proposal
from app.services.product_order_buyer_scope import own_orders_clause
from app.services.product_order_no_show import keep_no_shows
from app.services.product_order_outbox import ACCOUNT_DELETED_NOTE as outbox_note
from app.services.product_order_state import (
    DELETED_BUYER_NAME,
    SYSTEM,
    apply_transition,
)
from app.utils.clock import utc_now
from app.utils.phone import canonical_il_msisdn

# The note the outbox recognises: no message goes to a buyer who left.
ACCOUNT_DELETED_NOTE = outbox_note


def erase_gift_recipient(order: ProductOrder) -> None:
    """MEH-4876: the person a gift was for, where it went, and the greeting.
    The nightly purge calls it a month after the order closed; the buyer's own
    details stay."""
    order.gift_recipient_name = None  # type: ignore[assignment]
    order.gift_recipient_phone = None  # type: ignore[assignment]
    order.gift_message = None  # type: ignore[assignment]
    order.delivery_address = None  # type: ignore[assignment]
    order.asked_address = None  # type: ignore[assignment]  # MEH-4467: legacy Column annotation


def erase_buyer_details(order: ProductOrder) -> None:
    """Strip the person from one order; what was ordered, the sums and the
    payments stay. The one list of an order's personal columns: the account
    deletion here and the nightly purge of old guest orders (MEH-4841,
    retention_purge) both use it."""
    order.customer_name = DELETED_BUYER_NAME  # type: ignore[assignment]
    order.customer_phone = ""  # type: ignore[assignment]
    order.delivery_address = None  # type: ignore[assignment]
    order.note = None  # type: ignore[assignment]
    order.tracking_number = None  # type: ignore[assignment]  # MEH-4467: legacy Column annotation
    erase_gift_recipient(order)  # MEH-4876
    # MEH-4390: the photo she attached to a custom request is hers too.
    order.inspiration_image_url = None  # type: ignore[assignment]
    order.owner_note = None  # type: ignore[assignment]  # MEH-4038
    # MEH-3180: what she told us about the order is hers too.
    order.buyer_answer = None  # type: ignore[assignment]
    order.buyer_answer_at = None  # type: ignore[assignment]
    order.thanked_at = None  # type: ignore[assignment]  # MEH-4867
    for line in order.items:  # MEH-4073: her note on each dish
        line.note = None
    # MEH-4841: what she and the business wrote on a decline, a cancel or a
    # change. A system note stays: fixed wording, and the outbox reads it.
    for event in order.events:
        if event.actor != SYSTEM.kind:
            event.note = None
    order.status_token_hash = None  # type: ignore[assignment]
    order.idempotency_key = None  # type: ignore[assignment]
    order.pickup_code = None  # type: ignore[assignment]
    clear_proposal(order)


def release_buyer_orders(db: Session, user_id: Any) -> int:
    """Cancel the account's open orders and strip the person from all of
    them. Returns how many orders were touched."""
    user = db.get(User, user_id)
    # MEH-4070: the same orders «ההזמנות שלי» showed her, guest ones included.
    scope = (
        own_orders_clause(user) if user is not None else ProductOrder.user_id == user_id
    )
    orders = db.query(ProductOrder).filter(scope).with_for_update().all()
    # MEH-4038: who she was to each business, read before her phone is blanked.
    known = {(o.producer_id, o.customer_phone) for o in orders if o.customer_phone}
    # Before the phone goes: a no-show that counts against it goes on counting.
    keep_no_shows(db, [o.id for o in orders], utc_now())  # type: ignore[misc]
    cancelled: list[ProductOrder] = []
    for order in orders:
        if order.status in PRODUCT_ORDER_OPEN_STATUSES:
            # Logged as the system, with the reason: it was not her tapping
            # «cancel», and a packed (`ready`) order is one she could not
            # cancel herself — her deletion does not wait for the business.
            apply_transition(db, order, "cancelled", SYSTEM, ACCOUNT_DELETED_NOTE)
            cancelled.append(order)
        erase_buyer_details(order)
    # MEH-3180: each one may lock its business's monthly summary, so in one fixed
    # order: two accounts deleted together must not wait for each other.
    for order in sorted(cancelled, key=lambda o: (o.producer_id, o.slot_end, o.id)):
        billing_ledger.take_back(db, "product_order", order.id)
    # MEH-3933: her weekly repeats go with her: they are a promise of future
    # orders, not a record, and they hold her name, phone and address.
    db.query(ProductOrderRepeat).filter(ProductOrderRepeat.user_id == user_id).delete(
        synchronize_session=False
    )
    # MEH-4038: the businesses' private notes about her go too.
    if known:
        pair = tuple_(ProducerCustomerNote.producer_id, ProducerCustomerNote.phone)
        db.query(ProducerCustomerNote).filter(pair.in_(sorted(known))).delete(
            synchronize_session=False
        )
    # MEH-4038 review: a note at a business she ordered from as a guest is
    # keyed by her phone, not her account. Her VERIFIED phone is proved hers,
    # so every note on it goes; an unverified number may be someone else's.
    _delete_notes_on_verified_phone(db, user_id)
    _delete_phone_codes(db, user, {phone for _, phone in known})
    return len(orders)


def _delete_phone_codes(db: Session, user: User | None, phones: set[Any]) -> None:
    """MEH-3684: a spent code row is what a remembered device points at, so
    with the rows gone every device asks for a code again."""
    if user is not None and user.phone_verified:
        phones = phones | {canonical_il_msisdn(str(user.phone))}
    db.query(ProductOrderPhoneCode).filter(
        ProductOrderPhoneCode.phone.in_(sorted(p for p in phones if p))
    ).delete(synchronize_session=False)


def _delete_notes_on_verified_phone(db: Session, user_id: Any) -> None:
    user = db.get(User, user_id)
    if user is None or not user.phone_verified:
        return
    phone = canonical_il_msisdn(str(user.phone))
    if phone:
        db.query(ProducerCustomerNote).filter(
            ProducerCustomerNote.phone == phone
        ).delete(synchronize_session=False)
