"""
Module:   seed_order_journey_demo
Purpose:  One business that takes orders on the site, for the buyer-journey
          E2E spec (frontend/e2e/flows/57-order-journey.spec.ts): ordering on,
          pickup every day 08:00-20:00, two priced products on the menu, and an
          owner login. No business in the shared demo data takes orders, so
          without this the whole order flow is invisible to the E2E run.
          And a second one, hidden with «עסק בדיקה» (is_test), that only an
          admin can order from: the test site's «סיון» (MEH-4467), so a whole
          order can run there after a landing. Its owner is a test account
          too, so none of its orders sends a message to anyone.
Touches:  DB tables producers / producer_locations / producer_categories /
          products / producer_order_settings / producer_order_windows / users.
Does NOT: touch production. On Railway staging it writes the hidden
          business only; on any other DB host that is not localhost it writes
          nothing and exits 0. The open one stays local: staging's visitors
          (testers) would order from it, and it needs the fixed-code test
          numbers. It is
          a step of the shared seed chain (start-local-backend.sh, and
          reset_staging.py's SEED_CHAIN, kept equal by
          tests/test_reset_staging.py), so on staging it must pass, not fail.
          Does NOT change any other demo business; it gives the QA admin a
          verified phone when it has none, so its orders need no code.
Related:  backend/app/services/product_order_menu.py (takes_orders: what this
          row must satisfy) · scripts/seed_demo_business.py (the golden
          business shape copied here) · docs/features/product-orders.md
History:  MEH-4084 (creation; buyer order journey research 30/11/2026, gap 1).

Run (local DB; on staging from Railway → backend service → Console):
    DEMO_OWNER_PASSWORD=... python backend/scripts/seed_order_journey_demo.py
Idempotent: a second run creates nothing and only resets the owner's password.
"""

import os
import sys
import uuid
from datetime import time

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.auth import hash_password  # noqa: E402  # after the sys.path shim
from app.database import SessionLocal, engine  # noqa: E402
from app.models import Category, Product, Producer, ProducerCategory, User  # noqa: E402
from app.models.product_orders import (  # noqa: E402
    ProducerOrderSettings,
    ProducerOrderWindow,
)
from app.utils.clock import utc_now  # noqa: E402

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
# The hidden one. A fixed id: a hidden business opens by id, never by its slug.
HIDDEN_ID = uuid.UUID("5e0a4467-0000-4000-8000-000000000001")
HIDDEN_SLUG = "hidden-order-demo"
HIDDEN_OWNER_EMAIL = "hidden-order-owner@example.com"
BUYER_EMAIL = "demo-admin@example.com"  # seed_demo_business DEMO_ADMIN_EMAIL
BUYER_PHONE = "0500000096"
OPEN, CLOSE = time(8, 0), time(20, 0)
DEMO_IMAGE = "https://res.cloudinary.com/dfzpscjks/image/upload/v1784235898/mehamakor/demo/ruach-hasadeh-hero.jpg"


def _db_host() -> str:
    # The same read as _otp_test_mode_allowed (routers/producer_me_review.py).
    return (engine.url.host or "").lower()


def _business(db, *, hidden: bool = False) -> Producer:
    from app.services.producer_queries import create_primary_branch_location

    slug = HIDDEN_SLUG if hidden else ORDER_SLUG
    producer = db.query(Producer).filter(Producer.slug == slug).first()
    if producer is not None:
        return producer
    category = db.query(Category).filter(Category.name == CATEGORY_NAME).first()
    if category is None:
        sys.exit(
            f"Category '{CATEGORY_NAME}' not found — run backend/seed_data.py first."
        )
    producer = Producer(
        id=HIDDEN_ID if hidden else uuid.uuid4(),
        is_test=hidden,
        name="עסק בדיקה להזמנות" if hidden else "מאפיית הזמנות דמו",
        contact_name="בעלת מאפיית הזמנות",
        slug=slug,
        kind="producer",
        description="עסק דמו לבדיקת ההזמנות באתר. לא עסק אמיתי.",
        short_description="עסק דמו לבדיקת ההזמנות באתר.",
        city="חיפה",
        lat=32.794,
        lng=34.9896,
        phone="0500000084",
        primary_contact_method="whatsapp",
        status="approved",
        admin_notes="MEH-4467: hidden test business, orders by an admin only."
        if hidden
        else "MEH-4084: E2E order journey demo (local runs only).",
        images=[DEMO_IMAGE],
        has_physical_location=True,
        offers_delivery=False,
        availability_state="accepting_orders",
    )
    db.add(producer)
    db.flush()
    db.add(ProducerCategory(producer_id=producer.id, category_id=category.id))
    create_primary_branch_location(db, producer, exact=True)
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


def _owner(db, producer: Producer, password: str, email: str = OWNER_EMAIL) -> None:
    user = db.query(User).filter(User.email == email).first()
    if user is None:
        user = User(email=email, name="בעלת מאפיית הזמנות", role="producer")
        db.add(user)
    user.is_test = bool(producer.is_test)  # a test owner's orders message nobody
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


def seed_hidden_order_business(db, password: str) -> Producer:
    """The hidden business, its test owner, and a verified phone for the QA
    admin who buys from it. Commits."""
    producer = _business(db, hidden=True)
    _owner(db, producer, password, HIDDEN_OWNER_EMAIL)
    buyer = db.query(User).filter(User.email == BUYER_EMAIL).first()
    if buyer is not None and not buyer.phone_verified:
        buyer.phone = BUYER_PHONE
        buyer.phone_verified_at = utc_now()
    db.commit()
    return producer


def main() -> None:
    host = _db_host()
    local = host in ("localhost", "127.0.0.1")
    if not local and os.environ.get("RAILWAY_ENVIRONMENT", "").lower() != "staging":
        print(
            f"Order journey demo: skipped, DB host '{host}' is not local and not staging."
        )
        return
    password = os.environ.get(PASSWORD_ENV, "")
    if not password:
        sys.exit(f"{PASSWORD_ENV} is not set — the owner login needs it.")
    db = SessionLocal()
    try:
        if local:
            seed_order_journey(db, password)
            print(
                f"Order journey demo: /{ORDER_SLUG} takes orders; owner {OWNER_EMAIL}."
            )
        seed_hidden_order_business(db, password)
        print(f"Hidden test business: /producer/{HIDDEN_ID}, orders by an admin only.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
