"""
The one builder of a business that signs up (MEH-3531 step 5).

Kept in its own file so identity-check-guard.sh can hold exactly this file to
the signup route's identity check: a new Producer( built anywhere else is
still seen by the guard as an unregistered builder.
"""

from datetime import datetime, timezone
from typing import Any

from sqlalchemy.orm import Session

from app.constants import DECLARATION_VERSION
from app.models import Category, Producer, ProducerCategory
from app.schemas.schemas import DeliveryAreaCreate
from app.services.import_consent import import_consent_columns
from app.services.producer_queries import (
    create_market_stand_locations,
    create_primary_branch_location,
    persist_registration_delivery_areas,
)
from app.services.social_consent import consent_columns
from app.utils.clock import utc_now


def create_registered_producer(
    db: Session, data: Any, method: str, farmer_stamp: dict[str, Any]
) -> Producer:
    """MEH-3531 step 5: the one builder of a business that signs up.

    `POST /auth/register/producer` creates a business on two branches: a
    signed-in account that upgrades (every OAuth signup lands there) and a
    new email. Each built its own rows, so every fix had to land twice
    (MEH-1921 delivery areas, MEH-1939 the primary location, MEH-2100 the
    draft status). `data` is a `ProducerRegister` (typed `Any`: the router
    owns that schema's import). Writes the Producer (flushed, so it has an
    id), its categories in payload order, its delivery areas and its
    locations. The caller links the user, runs queue_identity_alerts
    (identity-check-guard.sh holds this file to that route) and commits.

    Status is "draft" (MEH-2100): the business reaches the admin review
    queue only when the owner presses «שליחה לבדיקה»
    (POST /producers/me/submit-for-review), where the SLA starts too.
    """
    producer = Producer(
        name=data.producer_name,
        description=data.description,
        short_description=data.short_description,
        city=data.city,
        address=data.address,
        lat=data.lat,
        lng=data.lng,
        phone=data.phone,
        instagram=data.instagram,
        website=data.website,
        external_order_form=data.external_order_form,  # MEH-2938
        primary_contact_method=method,
        contact_email=data.contact_email,
        producer_license_number=data.producer_license_number,
        # MEH-1471: self-reported attribution, schema-validated, stored as sent.
        referral_source=data.referral_source,
        referral_source_other=data.referral_source_other,
        # MEH-759 (ADR-022 gate 2): the binding declaration; the route has
        # already refused a payload without declaration_accepted.
        declared_at=datetime.now(timezone.utc),
        declaration_version=DECLARATION_VERSION,
        **farmer_stamp,  # MEH-2923: grower declaration, its own record
        # MEH-3326: the optional «אפשר לפרסם…» box, unticked by default.
        **consent_columns(data.social_consent, "register"),
        # MEH-3457: the ownership box of an import made before signup.
        **import_consent_columns(
            data.import_consented_at, data.import_source_url, utc_now()
        ),
        status="draft",  # MEH-2100, see the docstring
        # MEH-1838 chunk A / MEH-2460: delivery shape and organizer vs business
        # (ADR-036). delivery_cities is not a column: it is folded into the
        # delivery_areas rows below.
        kind=data.kind,
        has_physical_location=data.has_physical_location,
        offers_delivery=data.offers_delivery,
        by_arrangement=data.by_arrangement,  # MEH-2447
        delivery_nationwide=data.delivery_nationwide,
        sells_at_markets=data.sells_at_markets,  # MEH-4423
        partner_stores=data.partner_stores,  # MEH-4467
    )
    db.add(producer)
    db.flush()
    # MEH-1297: payload order = stored order; position advances only on a
    # valid category so it stays contiguous when an invalid id is skipped.
    position = 0
    for cid in data.category_ids:
        if db.query(Category).filter(Category.id == cid).first():
            db.add(
                ProducerCategory(
                    producer_id=producer.id, category_id=cid, position=position
                )
            )
            position += 1
    # MEH-1921 / MEH-1838 chunk A: the areas and the offers_delivery flag have
    # one writer; a flat city list becomes bare DeliveryAreaCreate(city=...)
    # rows, the shape _apply_delivery_cities builds for the same input.
    delivery_areas = list(data.delivery_areas) + [
        DeliveryAreaCreate(city=c) for c in data.delivery_cities if c and c.strip()
    ]
    persist_registration_delivery_areas(db, producer, delivery_areas)
    create_primary_branch_location(db, producer)  # MEH-1939
    create_market_stand_locations(db, producer, data.market_stands)  # MEH-4423
    return producer
