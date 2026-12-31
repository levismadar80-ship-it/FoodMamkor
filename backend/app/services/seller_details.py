# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467 PR)
"""
Module:   seller_details
Purpose:  Who sells, for a deal made on the site: the business's name, its
          dealer (or ID) number, its city and the address the owner typed for
          this, before the deal and in the
          email after it (Consumer Protection Law s.14ג). Orders had it
          (MEH-4008); this gives it to a group buy, a rescue bag and a paid
          sign-up too.
Touches:  Reads producer_order_settings, group_buys, rescue_offers, events,
          experiences. No writes.
Does NOT: decide who may see an offer — each route passes the row it already
          found public. Never puts the number in a list or in an offer's own
          payload: for an exempt dealer it is the owner's ID number, so it
          leaves the server only on its own request, for a live paid offer.
          Never reads producers.address or a location's: the owner was told
          that one is not published. Only `seller_address` is.
Related:  routers/{group_buys,rescue,registrations,product_order_offer}.py
          `…/seller` ·
          services/product_order_outbox.py (the order emails) ·
          frontend/components/public/SellerDetails.jsx.
History:  MEH-4467 (creation, decision 9 of 25/12/2026).
"""

from __future__ import annotations

from types import ModuleType
from typing import Any, TypedDict

from fastapi import BackgroundTasks
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.models import Event, Experience, ProducerLocation, RescueOffer
from app.models.models import GroupBuy, Producer, User
from app.schemas.product_orders import ProducerOrderSettingsIn
from app.services import group_buy_capacity as capacity
from app.services.capabilities import SITE_FORM, is_paid_site_signup
from app.services import approved_edit_moderation as moderation
from app.services import product_order_copy
from app.services.producer_owner_update import _test_cause  # MEH-2952, one owner
from app.services.product_order_guards import order_settings
from app.services.product_order_menu import seller_address, seller_id_number
from app.services.whatsapp_templates import flatten_wa_param
from app.utils.clock import israel_today, utc_now


class SellerDetails(TypedDict):
    name: str
    number: str | None
    city: str | None
    address: str | None


def seller_details(db: Session, producer: Any) -> SellerDetails:
    return {
        "name": str(producer.name or ""),
        "number": seller_id_number(db, producer.id),
        "city": str(producer.city) if producer.city else None,
        "address": seller_address(db, producer.id),
    }


def check_seller_address(
    db: Session,
    background_tasks: BackgroundTasks,
    producer: Producer,
    user: User,
    body: ProducerOrderSettingsIn,
) -> None:
    """The AI check of a changed address, before the settings are written: for
    the dashboard and the owner's AI app. As with the gift of the customers'
    card, a business that waits for approval is checked too."""
    fields, surface, label = moderation.ITEM_CHECKS["seller"]
    texts = moderation.changed_texts(
        order_settings(db, producer.id), body.model_dump(include=set(fields)), fields
    )
    if moderation.check_or_reject(texts, surface) == "FLAGGED":
        moderation.fire_content_edit(
            background_tasks, producer, [label], True, _test_cause(producer, user)
        )


def seller_line(
    db: Session, producer: Any, words: ModuleType = product_order_copy
) -> str:
    """The same details as one line, for the email after the deal.
    `words`: product_order_copy_en for a buyer who ordered in English."""
    seller = seller_details(db, producer)
    # One line, as every order message flattens the name (MEH-4443).
    name = flatten_wa_param(seller["name"])
    town = words.town(seller["city"]) if seller["city"] else ""
    address = flatten_wa_param(seller["address"] or "")
    # «הרצל 5, חיפה» already says the city.
    says_city = not town or (seller["city"] or "") in address or town in address
    where = (
        address if address and says_city else ", ".join(filter(None, (address, town)))
    )
    city = f" · {where}" if where else ""
    if seller["number"]:
        line = words.SELLER_LINE.format(name=name, number=seller["number"], city=city)
    else:
        line = words.SELLER_LINE_NO_NUMBER.format(name=name, city=city)
    return str(line)


def sells_a_place(item: Event | Experience) -> bool:
    """A paid sign-up through the site: the only event or workshop with a
    seller. A free one, or one that signs up elsewhere, is no sale here."""
    price = item.price if isinstance(item, Event) else item.price_per_person
    return bool(item.is_active) and is_paid_site_signup(
        price, item.registration_method, on_request=item.price_on_request
    )


def group_buy_on_sale(gb: GroupBuy) -> bool:
    """People may still join. Who joined before has the seller in the
    confirmation email."""
    return capacity.takes_joins(gb)


def needs_seller_number(db: Session, producer_id: Any, host_user_id: Any) -> bool:
    """The business sells something on the site now and saved no number."""
    if seller_id_number(db, producer_id):
        return False
    today = israel_today()
    on_sale = [
        db.query(Event.id).filter(
            Event.producer_id == producer_id,
            Event.is_active.is_(True),
            Event.event_date >= today,
            Event.registration_method == SITE_FORM,
            or_(Event.price_on_request.is_(True), Event.price > 0),
        ),
        db.query(Experience.id).filter(
            Experience.host_user_id == host_user_id,
            Experience.is_active.is_(True),
            Experience.status == "approved",
            or_(Experience.is_recurring.is_(True), Experience.event_date >= today),
            Experience.registration_method == SITE_FORM,
            or_(Experience.price_on_request.is_(True), Experience.price_per_person > 0),
        ),
        db.query(GroupBuy.id).filter(
            GroupBuy.producer_id == producer_id,
            GroupBuy.status.in_(("open", "funded")),
            GroupBuy.deadline > utc_now(),
        ),
        db.query(RescueOffer.id)
        .join(ProducerLocation, RescueOffer.producer_location_id == ProducerLocation.id)
        .filter(
            ProducerLocation.producer_id == producer_id,
            RescueOffer.status == "active",
            RescueOffer.pickup_end > utc_now(),
        ),
    ]
    return any(query.first() is not None for query in on_sale)
