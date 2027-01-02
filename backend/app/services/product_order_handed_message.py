# guard-ok: backend/pyproject.toml is edit-denied for CC, so this file cannot be added to [tool.mypy].files here
"""
Module:   product_order_handed_message
Purpose:  What the buyer hears once the business handed her order over: that a
          parcel is on its way, and later «איך היה?», once per business.
Touches:  product_order_notifications (owed through product_order_outbox._owe;
          read, for «asked before»); reads users, producer_reviews.
Does NOT: send or commit: product_order_outbox does. Does NOT decide when a
          parcel is taken to have arrived (product_order_parcel).
Related:  app/services/review_asked.py (the same question after a workshop)
History:  MEH-3624 (the email, in product_order_outbox); MEH-4467 (creation:
          moved here; a buyer with no email on file is asked by WhatsApp; the
          parcel)
"""

from __future__ import annotations

from datetime import datetime
from types import ModuleType
from typing import cast

from sqlalchemy.orm import Session

from app.models import Producer, User
from app.models.engagement import ProducerReview
from app.models.product_orders import ProductOrder
from app.services import product_order_facts as facts
from app.services import product_order_outbox as outbox
from app.services import product_order_parcel as parcel
from app.services import whatsapp_templates as wt
from app.services.buyer_language import buyer_locale, buyer_words
from app.services.review_asked import (
    asked_after_another_order,
    asked_after_signup,
    same_buyer,
)
from app.services.review_invite import review_invite_url

# The WhatsApp and the email that a parcel left. Off: new order messages wait
# for Sapir's word. Turn on once Meta approved product_order_shipped_v1, and run
# scripts/shared_constants.py: the screens read it (order_shipped_live).
SHIPPED_MESSAGES_LIVE = False
# «איך היה?» by WhatsApp to a buyer with no proven email. Off: only the email,
# as before. Needs product_order_review_v1 (order_review_whatsapp_live).
REVIEW_WHATSAPP_LIVE = False


def owe_handed(db: Session, order: ProductOrder, now: datetime) -> None:
    buyer = db.get(User, order.user_id) if order.user_id is not None else None
    proven = outbox._buyer_address(buyer) is not None
    if parcel.is_parcel(order) and SHIPPED_MESSAGES_LIVE:
        channels = ("whatsapp", "email") if proven else ("whatsapp",)
        outbox._owe(db, order, "shipped", channels, now)
    at = parcel.ask_how_it_was_at(db, order, now)
    # MEH-3624: by email; MEH-4467: by WhatsApp when there is no proven address.
    if proven or not REVIEW_WHATSAPP_LIVE:
        if order.user_id is not None:  # she may prove her address until then
            outbox._owe(db, order, "review_request", ("email",), at)
        return
    outbox._owe(db, order, "review_request", ("whatsapp",), at)


def shipped_refusal(*_facts: object) -> str | None:
    return None if SHIPPED_MESSAGES_LIVE else outbox.SWITCHED_OFF


def shipped(
    _order: ProductOrder, name: str, link: str, _place: str | None, _words: ModuleType
) -> wt.WhatsAppTemplate:
    return wt.ProductOrderShippedV1(business_name=name, link=link)


def write_shipped(
    _db: Session,
    order: ProductOrder,
    producer: Producer,
    buyer: User | None,
    test: bool,
) -> outbox._Message | str:
    if not SHIPPED_MESSAGES_LIVE:
        return outbox.SWITCHED_OFF
    address, link = outbox._buyer_address(buyer), facts.buyer_link(order)
    if address is None or link is None:
        return "no_address"
    words = buyer_words(order)
    name = facts.wa_param(str(producer.name))
    number = order.tracking_number
    tracking = (
        words.SHIPPED_TRACKING.format(number=number)
        if number
        else words.SHIPPED_NO_TRACKING
    )
    body = words.SHIPPED_BODY.format(business_name=name, tracking=tracking, link=link)
    subject = words.SHIPPED_SUBJECT.format(business_name=name)
    return outbox._buyer_mail(order, address, (subject, body), test, "order_shipped")


# --- «איך היה?» ----------------------------------------------------------------


def _reviewed(db: Session, order: ProductOrder, producer: Producer) -> bool:
    """She already wrote one here, with any account she ordered with."""
    accounts = (
        db.query(ProductOrder.user_id)
        .filter(
            same_buyer(order),
            ProductOrder.producer_id == producer.id,
            ProductOrder.user_id.isnot(None),
        )
        .distinct()
    )
    found = (
        db.query(ProducerReview.id)
        .filter(
            ProducerReview.producer_id == producer.id,
            ProducerReview.user_id.in_(accounts),
        )
        .first()
    )
    return found is not None


def review_refusal(
    db: Session, order: ProductOrder, producer: Producer, buyer: User | None
) -> str | None:
    """The skip code when she is not asked, on either channel; None to ask."""
    if str(order.status) != "handed" or producer.status != "approved":
        return "not_live"  # the review page opens only for a live business
    if buyer is not None and (buyer.is_blocked or buyer.producer_id == producer.id):
        return "not_eligible"  # blocked, or the owner ordering from herself
    # Also an unverified address: this only stops a second «איך היה?».
    email = str(buyer.email) if buyer is not None and buyer.email else None
    phone = cast("str | None", order.customer_phone)
    if asked_after_another_order(db, order) or asked_after_signup(
        db, producer.id, email=email, phone=phone
    ):
        return "asked_before"
    return "already_reviewed" if _reviewed(db, order, producer) else None


def review_whatsapp_refusal(
    db: Session, order: ProductOrder, producer: Producer, buyer: User | None
) -> str | None:
    if not REVIEW_WHATSAPP_LIVE:
        return outbox.SWITCHED_OFF
    return review_refusal(db, order, producer, buyer)


def review(
    order: ProductOrder, name: str, link: str, _place: str | None, words: ModuleType
) -> wt.WhatsAppTemplate:
    day = facts._day(order.slot_start, words)
    return wt.ProductOrderReviewV1(business_name=name, day=day, link=link)


def write_review_request(
    db: Session, order: ProductOrder, producer: Producer, buyer: User | None, test: bool
) -> outbox._Message | str:
    """MEH-3624: the «איך היה?» email, or why there is none."""
    address = outbox._buyer_address(buyer)
    if address is None:
        return "no_address"  # an unverified address may be someone else's
    refused = review_refusal(db, order, producer, buyer)
    if refused is not None:
        return refused
    name = facts.wa_param(str(producer.name))
    words = buyer_words(order)
    subject = words.REVIEW_REQUEST_SUBJECT.format(business_name=name)
    link = review_invite_url(
        producer,
        buyer_locale(order),
        order.handed_at or order.created_at,  # type: ignore[arg-type]  # legacy Column annotation
    )
    body = words.REVIEW_REQUEST_BODY.format(business_name=name, link=link)
    return outbox._buyer_mail(order, address, (subject, body), test, "review_request")
