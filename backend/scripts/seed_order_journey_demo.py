"""
Module:   seed_order_journey_demo
Purpose:  One business that takes orders on the site, for the buyer-journey
          E2E spec (frontend/e2e/flows/57-order-journey.spec.ts): ordering on,
          pickup every day 08:00-20:00, two priced products on the menu, and an
          owner login. No business in the shared demo data takes orders, so
          without this the whole order flow is invisible to the E2E run.
Touches:  DB tables producers / producer_locations / producer_categories /
          products / producer_order_settings / producer_order_windows / users.
Does NOT: touch production or staging. On any DB host that is not
          localhost it writes nothing and exits 0 (stricter than
          seed_demo_business.py, which also writes to Railway staging). It is
          a step of the shared seed chain (start-local-backend.sh, and
          reset_staging.py's SEED_CHAIN, kept equal by
          tests/test_reset_staging.py), so on staging it must pass, not fail:
          the spec needs the fixed-code test numbers, which only the PR run's
          backend sets. Does NOT change any other demo business or account.
Related:  backend/app/services/product_order_menu.py (takes_orders: what this
          row must satisfy) · scripts/seed_demo_business.py (the golden
          business shape copied here) · docs/features/product-orders.md
History:  MEH-4084 (creation; buyer order journey research 30/11/2026, gap 1).

Run (writes only to a local DB):
    DEMO_OWNER_PASSWORD=... python backend/scripts/seed_order_journey_demo.py
Idempotent: a second run creates nothing and only resets the owner's password.
"""

import os
import sys
from datetime import time

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.auth import hash_password  # noqa: E402  # after the sys.path shim
from app.database import SessionLocal, engine  # noqa: E402
from app.models import Category, Product, Producer, ProducerCategory, User  # noqa: E402
from app.models.product_orders import (  # noqa: E402
    ProducerOrderSettings,
    ProducerOrderWindow,
)

ORDER_SLUG = "order-journey-demo"
OWNER_EMAIL = "order-owner@example.com"
PASSWORD_ENV = "DEMO_OWNER_PASSWORD"
CATEGORY_NAME = "לחמים ואפייה"  # seed_demo_business DEMO_CATEGORY_NAME
# A valid Israeli ID / business number (the check digit holds), not a real one.
BUSINESS_ID_NUMBER = "000000018"
PRODUCTS = [
    {"name": "חלת דמו להזמנה", "price_min": 25},
    {"name": "עוגיות דמו להזמנה", "price_min": 30},
]
OPEN, CLOSE = time(8, 0), time(20, 0)
DEMO_IMAGE = "https://res.cloudinary.com/dfzpscjks/image/upload/v1784235898/mehamakor/demo/ruach-hasadeh-hero.jpg"


def _db_host() -> str:
    # The same read as _otp_test_mode_allowed (routers/producer_me_review.py).
    return (engine.url.host or "").lower()


def _business(db) -> Producer:
    from app.services.producer_queries import create_primary_branch_location

    producer = db.query(Producer).filter(Producer.slug == ORDER_SLUG).first()
    if producer is not None:
        return producer
    category = db.query(Category).filter(Category.name == CATEGORY_NAME).first()
    if category is None:
        sys.exit(
            f"Category '{CATEGORY_NAME}' not found — run backend/seed_data.py first."
        )
    producer = Producer(
        name="מאפיית הזמנות דמו",
        contact_name="בעלת מאפיית הזמנות",
        slug=ORDER_SLUG,
        kind="producer",
        description="עסק דמו לבדיקת ההזמנות באתר. לא עסק אמיתי.",
        short_description="עסק דמו לבדיקת ההזמנות באתר.",
        city="חיפה",
        lat=32.794,
        lng=34.9896,
        phone="0500000084",
        primary_contact_method="whatsapp",
        status="approved",
        admin_notes="MEH-4084: E2E order journey demo (local runs only).",
        images=[DEMO_IMAGE],
        has_physical_location=True,
        offers_delivery=False,
        availability_state="accepting_orders",
    )
    db.add(producer)
    db.flush()
    db.add(ProducerCategory(producer_id=producer.id, category_id=category.id))
    create_primary_branch_location(db, producer)
    for spec in PRODUCTS:
        db.add(Product(producer_id=producer.id, is_orderable=True, **spec))
    db.add(
        ProducerOrderSettings(
            producer_id=producer.id,
            enabled=True,
            auto_confirm=False,
            business_id_number=BUSINESS_ID_NUMBER,
            lead_time_hours=1,
        )
    )
    for weekday in range(7):
        db.add(
            ProducerOrderWindow(
                producer_id=producer.id,
                weekday=weekday,
                start_time=OPEN,
                end_time=CLOSE,
                fulfilment="pickup",
            )
        )
    db.flush()
    return producer


def _owner(db, producer: Producer, password: str) -> None:
    user = db.query(User).filter(User.email == OWNER_EMAIL).first()
    if user is None:
        user = User(email=OWNER_EMAIL, name="בעלת מאפיית הזמנות", role="producer")
        db.add(user)
    user.role = "producer"
    user.password_hash = hash_password(password)
    user.email_verified = True  # login refuses an unverified address
    user.producer_id = producer.id


def seed_order_journey(db, password: str) -> Producer:
    """The business, its menu, windows and settings, and the owner. Commits."""
    producer = _business(db)
    _owner(db, producer, password)
    db.commit()
    return producer


def main() -> None:
    host = _db_host()
    if host not in ("localhost", "127.0.0.1"):
        print(
            f"Order journey demo: skipped, DB host '{host}' is not local (PR E2E runs only)."
        )
        return
    password = os.environ.get(PASSWORD_ENV, "")
    if not password:
        sys.exit(f"{PASSWORD_ENV} is not set — the owner login needs it.")
    db = SessionLocal()
    try:
        seed_order_journey(db, password)
        print(f"Order journey demo: /{ORDER_SLUG} takes orders; owner {OWNER_EMAIL}.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
