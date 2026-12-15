"""
Module:   seed_persona_demos
Purpose:  Two businesses and a buyer for the persona days of MEH-3962 (Sapir
          9/12: test the orders tools «כאילו אתה אופה עוגיות אמיתי», for every
          kind of business): «farm-by-weight-demo», a farm that sells by the
          kilo and by 100 g, and «cake-order-demo», a cake maker that takes
          custom requests («בקשה להזמנה אישית») a few days ahead. The buyers,
          «persona-buyer-NN@example.com», have verified phones, so the specs
          order and send a request without a WhatsApp code (the code route is
          5 sends an hour per IP). One buyer per run of a spec: a verified
          phone orders without a code only 3 times an hour
          (_codeless_orders_left), and a burn-in runs a spec 10 times.
Touches:  DB tables producers / producer_locations / producer_categories /
          products / producer_order_settings / producer_order_windows / users.
Does NOT: touch production or staging. On any DB host that is not localhost
          it writes nothing and exits 0, like seed_order_journey_demo.py (it
          is a step of the same seed chain: start-local-backend.sh and
          reset_staging.SEED_CHAIN). Does NOT change any other business, and
          adds no orders: each spec makes its own.
Related:  backend/scripts/seed_order_journey_demo.py (the shape copied here) ·
          frontend/e2e/flows/75-persona-farm-by-weight.spec.ts ·
          frontend/e2e/flows/76-persona-cake-request.spec.ts
History:  MEH-3962 (creation, 15/12/2026, persona days after spec 74).

Run (writes only to a local DB):
    DEMO_OWNER_PASSWORD=... DEMO_CONSUMER_PASSWORD=... \
        python backend/scripts/seed_persona_demos.py
Idempotent: a second run creates nothing and only resets the passwords.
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
from app.utils.clock import utc_now  # noqa: E402

OWNER_PASSWORD_ENV = "DEMO_OWNER_PASSWORD"
BUYER_PASSWORD_ENV = "DEMO_CONSUMER_PASSWORD"
# A valid Israeli ID / business number (the check digit holds), not a real one.
BUSINESS_ID_NUMBER = "000000018"
OPEN, CLOSE = time(8, 0), time(20, 0)
DEMO_IMAGE = "https://res.cloudinary.com/dfzpscjks/image/upload/mehamakor/demo/ruach-hasadeh-hero"

FARM_SLUG = "farm-by-weight-demo"
FARM_OWNER = "farm-owner@example.com"
FARM_PRODUCTS = [
    # Prices in shekels per price unit: 8 ₪ per 100 g, 9 ₪ a kilo, 32 ₪ a tray.
    {"name": "עגבניות שרי במשקל", "price_min": 8, "price_unit": "100g"},
    {"name": "תפוחי אדמה במשקל", "price_min": 9, "price_unit": "kg"},
    {"name": "תבנית ביצים", "price_min": 32, "price_unit": "unit"},
]

CAKE_SLUG = "cake-order-demo"
CAKE_OWNER = "cake-owner@example.com"
CAKE_LEAD_DAYS = 3
CAKE_PRODUCTS = [
    {"name": "עוגת שכבות בהזמנה", "price_min": 250, "lead_days": CAKE_LEAD_DAYS},
]

# Twenty buyers: specs 75 and 76 take ten each, one per burn-in repeat.
BUYERS = 20


def buyer_email(n: int) -> str:
    return f"persona-buyer-{n:02d}@example.com"


def buyer_phone(n: int) -> str:
    # Not on OTP_TEST_NUMBERS: these phones never ask for a code, they are verified.
    return f"05000001{n:02d}"


BUSINESSES = [
    {
        "slug": FARM_SLUG,
        "owner": FARM_OWNER,
        "name": "משק דמו במשקל",
        "category": "ירקות",  # seed_data.CATEGORIES
        "city": "כפר יהושע",
        "lat": 32.678,
        "lng": 35.159,
        "phone": "0500000086",
        "products": FARM_PRODUCTS,
        "custom_requests": False,
    },
    {
        "slug": CAKE_SLUG,
        "owner": CAKE_OWNER,
        "name": "עוגות דמו בהזמנה",
        "category": "לחמים ואפייה",  # seed_demo_business DEMO_CATEGORY_NAME
        "city": "חיפה",
        "lat": 32.80,
        "lng": 34.99,
        "phone": "0500000087",
        "products": CAKE_PRODUCTS,
        "custom_requests": True,
    },
]


def _db_host() -> str:
    # The same read as _otp_test_mode_allowed (routers/producer_me_review.py).
    return (engine.url.host or "").lower()


def _business(db, spec: dict) -> Producer:
    from app.services.producer_queries import create_primary_branch_location

    producer = db.query(Producer).filter(Producer.slug == spec["slug"]).first()
    if producer is not None:
        return producer
    category = db.query(Category).filter(Category.name == spec["category"]).first()
    if category is None:
        sys.exit(
            f"Category '{spec['category']}' not found — run backend/seed_data.py first."
        )
    producer = Producer(
        name=spec["name"],
        contact_name=f"בעלת {spec['name']}",
        slug=spec["slug"],
        kind="producer",
        description="עסק דמו לבדיקת ההזמנות באתר. לא עסק אמיתי.",
        short_description="עסק דמו לבדיקת ההזמנות באתר.",
        city=spec["city"],
        lat=spec["lat"],
        lng=spec["lng"],
        phone=spec["phone"],
        primary_contact_method="whatsapp",
        status="approved",
        admin_notes="MEH-3962: E2E persona demo (local runs only).",
        images=[DEMO_IMAGE],
        has_physical_location=True,
        offers_delivery=False,
        availability_state="accepting_orders",
    )
    db.add(producer)
    db.flush()
    db.add(ProducerCategory(producer_id=producer.id, category_id=category.id))
    create_primary_branch_location(db, producer)
    for product in spec["products"]:
        db.add(Product(producer_id=producer.id, is_orderable=True, **product))
    db.add(
        ProducerOrderSettings(
            producer_id=producer.id,
            enabled=True,
            auto_confirm=False,
            business_id_number=BUSINESS_ID_NUMBER,
            lead_time_hours=1,
            custom_requests=spec["custom_requests"],
            custom_lead_days=CAKE_LEAD_DAYS,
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


def _user(db, email: str, name: str, role: str, password_hash: str) -> User:
    user = db.query(User).filter(User.email == email).first()
    if user is None:
        user = User(email=email, name=name, role=role)
        db.add(user)
    user.role = role
    user.password_hash = password_hash
    user.email_verified = True  # login refuses an unverified address
    return user


def seed_persona_demos(
    db, owner_password: str, buyer_password: str
) -> tuple[Producer, Producer]:
    """Both businesses, their owners and the buyers. Commits."""
    # bcrypt is slow on purpose: hash each password once, not once per user
    # (22 hashes pushed the staging reset test past its 60 s limit).
    owner_hash = hash_password(owner_password)
    buyer_hash = hash_password(buyer_password)
    found = []
    for spec in BUSINESSES:
        producer = _business(db, spec)
        owner = _user(db, spec["owner"], f"בעלת {spec['name']}", "producer", owner_hash)
        owner.producer_id = producer.id
        found.append(producer)
    for n in range(BUYERS):
        buyer = _user(db, buyer_email(n), "רונית דמו", "consumer", buyer_hash)
        if buyer.phone != buyer_phone(n) or buyer.phone_verified_at is None:
            buyer.phone = buyer_phone(n)
            buyer.phone_verified_at = utc_now()
    db.commit()
    return found[0], found[1]


def main() -> None:
    host = _db_host()
    if host not in ("localhost", "127.0.0.1"):
        print(
            f"Persona demos: skipped, DB host '{host}' is not local (PR E2E runs only)."
        )
        return
    owner_password = os.environ.get(OWNER_PASSWORD_ENV, "")
    buyer_password = os.environ.get(BUYER_PASSWORD_ENV, "")
    if not owner_password or not buyer_password:
        sys.exit(
            f"{OWNER_PASSWORD_ENV} and {BUYER_PASSWORD_ENV} must be set — the logins need them."
        )
    db = SessionLocal()
    try:
        seed_persona_demos(db, owner_password, buyer_password)
        print(
            f"Persona demos: /{FARM_SLUG} and /{CAKE_SLUG} take orders; {BUYERS} buyers."
        )
    finally:
        db.close()


if __name__ == "__main__":
    main()
