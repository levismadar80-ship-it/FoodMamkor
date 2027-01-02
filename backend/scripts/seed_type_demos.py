"""
Module:   seed_type_demos
Purpose:  One rich fictional business per type of docs/business-types.md
          (T1-T9), so a screen checked on staging or in a PR's E2E run meets a
          farm with pickup points, a market stand, a shop with a long
          catalogue, and not only bakeries. «מאפיית כיכר ושיבולת» (T3) and
          «העוגות של אפרת» (T4) take orders on the site, on staging too; no
          owner account is seeded for them, so nobody answers an order.
Touches:  DB tables producers / producer_locations / producer_categories /
          products / delivery_areas / producer_order_settings / producer_order_windows /
          experiences / users (one workshop host with no known password).
Does NOT: touch production (_assert_not_production). Does NOT seed T10, which
          seed_organizer_demo.py owns. Uploads no photo: it reuses the demo
          photos already in Cloudinary.
Related:  scripts/_seed_type_demos_data.py (the rows) ·
          scripts/reset_staging.py SEED_CHAIN · docs/business-types.md ·
          tests/test_meh4878_type_demos.py (every type has a business)
History:  MEH-4878 (creation; research 26/12/2026: staging businesses were
          thinner than the real ones, and no type besides a bakery was whole).

Run (local, or staging through reset_staging.py):
    python backend/scripts/seed_type_demos.py
Idempotent: a business whose slug exists is left as it is.
"""

import os
import sys
from datetime import date, time, timedelta
from typing import Any

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.config import settings  # noqa: E402  # after the sys.path shim
from app.database import SessionLocal  # noqa: E402
from app.models import Category, Producer, ProducerCategory, Product, User  # noqa: E402
from app.models.catalog import DeliveryArea, ProducerLocation  # noqa: E402
from app.models.events import Experience  # noqa: E402
from app.models.product_orders import (  # noqa: E402
    ProducerOrderSettings,
    ProducerOrderWindow,
)
from app.services.producer_queries import create_primary_branch_location  # noqa: E402
from app.utils.clock import israel_today, utc_now  # noqa: E402
from scripts._seed_type_demos_data import PRODUCT_PHOTOS, TYPE_BUSINESSES  # noqa: E402
from scripts._unused_password import unused_password_hash  # noqa: E402
from scripts.seed_demo_producers import _assert_not_production  # noqa: E402

# check_no_demo_data.py finds a row by «DEMO» in admin_notes.
ADMIN_NOTE = "DEMO BUSINESS — MEH-4878 type demo ({type}). STAGING ONLY."
# A valid Israeli ID / business number (the check digit holds), not a real one.
BUSINESS_ID_NUMBER = "000000018"
# Workshops fall on a Tuesday. The weekly reset always runs on the same weekday,
# so a plain «N days ahead» put every one of them on a Friday evening.
TUESDAY = 1  # date.weekday()
PRODUCT_KEYS = ("name", "description", "price_min", "price_max", "price_unit")


def _photos(spec: dict[str, Any]) -> list[str]:
    """The business's photos, on a database that has Cloudinary (staging).

    A local one gets none, as the demo businesses of seed_demo_producers.py: the
    order of the list is new in every database, so the photos on the first
    cards, and with them the page weight that CI compares, changed by chance.
    """
    return spec["images"] if settings.cloudinary_cloud_name else []


def _producer(spec: dict[str, Any]) -> Producer:
    verified = spec.get("verified", True)
    columns = {
        "primary_contact_method": "whatsapp",
        "has_physical_location": True,
        "offers_delivery": False,
        **spec["fields"],
    }
    return Producer(
        **{
            key: spec[key]
            for key in (
                "slug",
                "name",
                "contact_name",
                "city",
                "address",
                "lat",
                "lng",
                "phone",
                "short_description",
                "description",
            )
        },
        images=_photos(spec),
        **columns,
        kind="producer",
        status="approved",
        availability_state="accepting_orders",
        admin_notes=ADMIN_NOTE.format(type=spec["type"]),
        phone_verified=True,
        verified_at=utc_now() if verified else None,
        verification_doc_type="license" if verified else None,
    )


def _locations(db, producer: Producer, spec: dict[str, Any]) -> None:
    if producer.has_physical_location:
        primary = create_primary_branch_location(db, producer, exact=True)
        if primary is not None:
            primary.location_precision = spec.get("precision", "exact")
            primary.opening_hours = producer.opening_hours
    for row in spec["locations"]:
        db.add(ProducerLocation(producer_id=producer.id, **row))


def _products(db, producer: Producer, spec: dict[str, Any]) -> None:
    for position, (*values, extra) in enumerate(spec["products"]):
        db.add(
            Product(
                producer_id=producer.id,
                position=position,
                image_url=PRODUCT_PHOTOS.get(values[0]),
                **dict(zip(PRODUCT_KEYS, values, strict=True)),
                **extra,
            )
        )


def _orders(db, producer: Producer, spec: dict[str, Any]) -> None:
    orders = dict(spec.get("orders") or {})
    if not orders:
        return
    weekdays = orders.pop("weekdays")
    start, end = (time.fromisoformat(orders.pop(key)) for key in ("start", "end"))
    db.add(
        ProducerOrderSettings(
            producer_id=producer.id,
            enabled=True,
            auto_confirm=False,
            business_id_number=BUSINESS_ID_NUMBER,
            **orders,
        )
    )
    for weekday in weekdays:
        db.add(
            ProducerOrderWindow(
                producer_id=producer.id,
                weekday=weekday,
                start_time=start,
                end_time=end,
                fulfilment="pickup",
            )
        )


def workshop_date(today: date, min_days_ahead: int) -> date:
    """The first Tuesday that is at least `min_days_ahead` days away."""
    first = today + timedelta(days=min_days_ahead)
    return first + timedelta(days=(TUESDAY - first.weekday()) % 7)


def _workshop_host(db, producer: Producer, spec: dict[str, Any]) -> User:
    """The host's account; one left over from a deleted business is reused."""
    email = f"{spec['slug']}-host@example.com"
    host = db.query(User).filter(User.email == email).first()
    if host is None:
        host = User(
            email=email,
            name=spec["contact_name"],
            role="producer",
            email_verified=True,
            password_hash=unused_password_hash(),
        )
        db.add(host)
    host.producer_id = producer.id
    db.flush()
    return host


def _workshops(db, producer: Producer, spec: dict[str, Any]) -> None:
    if not spec.get("workshops"):
        return
    # An experience belongs to a user; the page finds it through the owner.
    host = _workshop_host(db, producer, spec)
    for row in spec["workshops"]:
        columns = dict(row)
        db.add(
            Experience(
                host_user_id=host.id,
                event_date=workshop_date(israel_today(), columns.pop("min_days_ahead")),
                event_time=time.fromisoformat(columns.pop("event_time")),
                image_url=spec["images"][0],
                category="בישול",
                location_type="public",
                city=spec["city"],
                status="approved",
                moderation_status="APPROVED",
                is_active=True,
                **columns,
            )
        )


def seed_type_demos(db) -> list[str]:
    """Insert the businesses that are missing; returns their slugs. Commits."""
    created = []
    for spec in TYPE_BUSINESSES:
        if db.query(Producer.id).filter(Producer.slug == spec["slug"]).first():
            continue
        category = db.query(Category).filter(Category.name == spec["category"]).first()
        if category is None:
            sys.exit(
                f"Category '{spec['category']}' not found: run backend/seed_data.py first."
            )
        producer = _producer(spec)
        db.add(producer)
        db.flush()
        db.add(ProducerCategory(producer_id=producer.id, category_id=category.id))
        _locations(db, producer, spec)
        for area in spec.get("delivery_areas", []):
            db.add(DeliveryArea(producer_id=producer.id, **area))
        _products(db, producer, spec)
        _orders(db, producer, spec)
        _workshops(db, producer, spec)
        created.append(spec["slug"])
    db.commit()
    return created


def main() -> None:
    _assert_not_production()
    db = SessionLocal()
    try:
        created = seed_type_demos(db)
        print(
            f"Type demos: created {len(created)} of {len(TYPE_BUSINESSES)} businesses."
        )
    finally:
        db.close()


if __name__ == "__main__":
    main()
