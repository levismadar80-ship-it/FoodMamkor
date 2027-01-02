"""
Module:   seed_delivery_days_demo
Purpose:  Two businesses that take orders on delivery days, for the role
          specs of MEH-4186 (frontend/e2e/flows/60-63-delivery-days-*.spec.ts):
          «delivery-days-demo» with two pickup points, each with its own
          hours, and two delivery zones (one at the shared delivery hours, one
          with hours of its own); and
          «delivery-one-point-demo» with a single pickup point. The zero-place
          business is seed_order_journey_demo's, unchanged.
Touches:  DB tables producers / producer_locations / producer_categories /
          products / delivery_areas / producer_order_settings /
          producer_order_windows / users.
Does NOT: touch production or staging. On any DB host that is not localhost
          it writes nothing and exits 0, like seed_order_journey_demo.py (it
          is a step of the same seed chain: start-local-backend.sh and
          reset_staging.SEED_CHAIN). Does NOT change any other business.
Related:  backend/scripts/seed_order_journey_demo.py (the shape copied here) ·
          backend/app/services/order_places.py (ORDER_POINT_KINDS) ·
          backend/app/services/delivery_zones.py (sync: the zone writer)
History:  MEH-4186 (creation) · MEH-4233 (the two orders flows/61 reads, so its
          burn-in stays under the add route's 60 an hour per IP).

Run (writes only to a local DB):
    DEMO_OWNER_PASSWORD=... python backend/scripts/seed_delivery_days_demo.py
Idempotent: a second run on the same Israel day creates nothing and only
resets the owners' passwords.
"""

import os
import sys
import uuid
from datetime import datetime, time, timedelta

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.auth import hash_password  # noqa: E402  # after the sys.path shim
from app.database import SessionLocal, engine  # noqa: E402
from app.models import Category, Product, Producer, ProducerCategory, User  # noqa: E402
from app.models.catalog import ProducerLocation  # noqa: E402
from app.models.product_orders import (  # noqa: E402
    ProducerOrderSettings,
    ProducerOrderWindow,
)
from app.schemas.catalog import DeliveryZoneIn  # noqa: E402
from app.schemas.product_order_buy import OrderCreateIn  # noqa: E402
from app.services.product_order_create import create_order  # noqa: E402
from app.services.product_order_state import Actor  # noqa: E402
from app.services.producer_me_writes import _sync_delivery_areas  # noqa: E402
from app.utils.clock import ISRAEL_TZ, israel_today  # noqa: E402

PASSWORD_ENV = "DEMO_OWNER_PASSWORD"
CATEGORY_NAME = "לחמים ואפייה"  # seed_demo_business DEMO_CATEGORY_NAME
BUSINESS_ID_NUMBER = "000000018"  # check digit holds; not a real one
DEMO_IMAGE = "https://res.cloudinary.com/dfzpscjks/image/upload/v1784235898/mehamakor/demo/ruach-hasadeh-hero.jpg"
PRODUCTS = [
    {"name": "לחם כפרי לימי משלוח", "price_min": 28},
    {"name": "עוגת שמרים לימי משלוח", "price_min": 45},
]

MANY_SLUG = "delivery-days-demo"
MANY_OWNER = "days-owner@example.com"
ONE_SLUG = "delivery-one-point-demo"
ONE_OWNER = "one-point-owner@example.com"

# Every day of the week, so the specs never depend on today's weekday. Each
# place has hours of its own that no other place shares: the specs tell the
# places apart by the hours offered.
POINTS = [
    {
        "label": "מרכז קהילתי נווה שאנן",
        "city": "חיפה",
        "address": "תרצה 10",
        "lat": 32.785,
        "lng": 35.02,
        "start": time(8, 0),
        "end": time(11, 0),
    },
    {
        "label": "צרכניית כרמל",
        "city": "חיפה",
        "address": "חורב 5",
        "lat": 32.79,
        "lng": 34.99,
        "start": time(16, 0),
        "end": time(19, 0),
    },
]
# «הכרמל» delivers at the business's shared delivery hours (what the owner's
# hours card writes); «הקריות» has hours of its own (MEH-4207), which the
# card writes too since MEH-4233 («שעות אחרות לאזור הזה»). A buyer in a zone with its own hours sees only those.
SHARED_DELIVERY = {"start": time(12, 0), "end": time(14, 0)}
ZONES = [
    {"name": "הכרמל", "cities": ["חיפה"], "fee": 20, "own": None},
    {
        "name": "הקריות",
        "cities": ["קריית ביאליק"],
        "fee": 30,
        "own": {"start": time(20, 0), "end": time(22, 0)},
    },
]
ONE_POINT = {
    "label": "גינת המושבה",
    "city": "זכרון יעקב",
    "address": "המייסדים 3",
    "lat": 32.572,
    "lng": 34.952,
    "start": time(9, 0),
    "end": time(12, 0),
}
WEEK = range(7)
# Orders the specs read instead of adding them, all two Israel days ahead:
# a pickup at each point, a delivery at the shared hours («הכרמל») and one in
# «הקריות», at its own hours. The owner's add route allows 60 an hour per IP,
# and a burn-in runs a spec 20 times from one IP: flows/61 adds two orders a
# run (point B and «הקריות», through the screen) and reads the first two;
# flows/62 adds none and reads all four. The day is in the name, so a local
# DB that outlives a day gets a new set rather than a second order of the
# same name.
SEEDED_ORDERS_AHEAD = 2
SEEDED_PICKUP = "נקודה א מוכנה {day}"
SEEDED_DELIVERY = "משלוח כרמל מוכן {day}"
SEEDED_PICKUP_B = "נקודה ב מוכנה {day}"
SEEDED_KRAYOT = "משלוח קריות מוכן {day}"


def _db_host() -> str:
    # The same read as _otp_test_mode_allowed (routers/producer_me_review.py).
    return (engine.url.host or "").lower()


def _category(db) -> Category:
    category = db.query(Category).filter(Category.name == CATEGORY_NAME).first()
    if category is None:
        sys.exit(
            f"Category '{CATEGORY_NAME}' not found — run backend/seed_data.py first."
        )
    return category


def _point(db, producer: Producer, spec: dict) -> ProducerLocation:
    point = ProducerLocation(
        producer_id=producer.id,
        kind="pickup",
        label=spec["label"],
        city=spec["city"],
        address=spec["address"],
        lat=spec["lat"],
        lng=spec["lng"],
        location_precision="exact",
    )
    db.add(point)
    db.flush()
    return point


def _window(db, producer: Producer, spec: dict, **place) -> None:
    for weekday in WEEK:
        db.add(
            ProducerOrderWindow(
                producer_id=producer.id,
                weekday=weekday,
                start_time=spec["start"],
                end_time=spec["end"],
                **place,
            )
        )


def _business(
    db, slug: str, name: str, city: str, delivers: bool
) -> tuple[Producer, bool]:
    from app.services.producer_queries import create_primary_branch_location

    producer = db.query(Producer).filter(Producer.slug == slug).first()
    if producer is not None:
        return producer, False
    producer = Producer(
        name=name,
        contact_name=f"בעלת {name}",
        slug=slug,
        kind="producer",
        description="עסק דמו לבדיקת ימי משלוח ונקודות איסוף. לא עסק אמיתי.",
        short_description="עסק דמו לבדיקת ימי משלוח.",
        city=city,
        lat=POINTS[0]["lat"],
        lng=POINTS[0]["lng"],
        phone="0500000085",
        primary_contact_method="whatsapp",
        status="approved",
        admin_notes="MEH-4186: E2E delivery-days demo (local runs only).",
        images=[DEMO_IMAGE],
        has_physical_location=True,
        offers_delivery=delivers,
        availability_state="accepting_orders",
    )
    db.add(producer)
    db.flush()
    db.add(ProducerCategory(producer_id=producer.id, category_id=_category(db).id))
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
    db.flush()
    return producer, True


def _many(db) -> Producer:
    producer, created = _business(
        db, MANY_SLUG, "מאפיית ימי משלוח", "חיפה", delivers=True
    )
    if not created:
        return producer
    for spec in POINTS:
        point = _point(db, producer, spec)
        _window(db, producer, spec, fulfilment="pickup", location_id=point.id)
    zones = [
        DeliveryZoneIn(name=z["name"], cities=z["cities"], delivery_fee=z["fee"])
        for z in ZONES
    ]
    cities = [c for z in ZONES for c in z["cities"]]
    _sync_delivery_areas(db, producer, None, cities, zones=zones)
    _window(db, producer, SHARED_DELIVERY, fulfilment="delivery")
    for spec in ZONES:
        if spec["own"]:
            _window(
                db, producer, spec["own"], fulfilment="delivery", zone_name=spec["name"]
            )
    db.flush()
    return producer


def _one(db) -> Producer:
    producer, created = _business(
        db, ONE_SLUG, "מאפיית נקודה אחת", "זכרון יעקב", delivers=False
    )
    if created:
        # Her week is the shared one (what her hours card writes with a single
        # point: point rows show only from two points); the menu applies it to
        # the point (order_places.expand_to_points).
        _point(db, producer, ONE_POINT)
        _window(db, producer, ONE_POINT, fulfilment="pickup")
        db.flush()
    return producer


def _owner(db, email: str, producer: Producer, password: str) -> None:
    user = db.query(User).filter(User.email == email).first()
    if user is None:
        user = User(email=email, name=producer.contact_name, role="producer")
        db.add(user)
    user.role = "producer"
    user.password_hash = hash_password(password)
    user.email_verified = True  # login refuses an unverified address
    user.producer_id = producer.id


def _seeded_orders(db, producer: Producer) -> None:
    """The four orders flows/61 and flows/62 read (SEEDED_*), added as the
    owner adds an order (create_order with the business as actor: born
    confirmed, nothing sent to the buyer). Skipped when the day's set is
    already there; a set an older seed left half made is completed."""
    from app.models.product_orders import ProductOrder

    day = israel_today() + timedelta(days=SEEDED_ORDERS_AHEAD)
    names = tuple(
        n.format(day=day)
        for n in (SEEDED_PICKUP, SEEDED_DELIVERY, SEEDED_PICKUP_B, SEEDED_KRAYOT)
    )
    there = {
        name
        for (name,) in db.query(ProductOrder.customer_name).filter(
            ProductOrder.producer_id == producer.id,
            ProductOrder.customer_name.in_(names),
        )
    }
    if there == set(names):
        return
    owner = db.query(User).filter(User.email == MANY_OWNER).one()
    point = {
        p.label: p.id
        for p in db.query(ProducerLocation).filter_by(producer_id=producer.id)
    }
    product = (
        db.query(Product)
        .filter_by(producer_id=producer.id, name=PRODUCTS[0]["name"])
        .one()
    )

    def at(clock: time) -> datetime:
        return datetime.combine(day, clock, tzinfo=ISRAEL_TZ)

    common = {
        "producer_id": producer.id,
        "items": [{"product_id": product.id, "qty": 1}],
        "phone": "0501234567",
    }
    for extra in (
        {
            "fulfilment": "pickup",
            "slot_start": at(POINTS[0]["start"]),
            "pickup_location_id": point[POINTS[0]["label"]],
            "customer_name": names[0],
        },
        {
            "fulfilment": "pickup",
            "slot_start": at(POINTS[1]["start"]),
            "pickup_location_id": point[POINTS[1]["label"]],
            "customer_name": names[2],
        },
        {
            "fulfilment": "delivery",
            "slot_start": at(SHARED_DELIVERY["start"]),
            "customer_name": names[1],
            "delivery_city": ZONES[0]["cities"][0],
            "delivery_address": "הנביאים 3",
        },
        {
            "fulfilment": "delivery",
            "slot_start": at(ZONES[1]["own"]["start"]),
            "delivery_zone_name": ZONES[1]["name"],
            "customer_name": names[3],
            "delivery_city": ZONES[1]["cities"][0],
            "delivery_address": "העצמאות 7",
        },
    ):
        if extra["customer_name"] in there:
            continue
        body = OrderCreateIn(**common, **extra, idempotency_key=uuid.uuid4())
        create_order(db, body, owner, owner=Actor("business", owner.id))
    db.commit()


def seed_delivery_days(db, password: str) -> tuple[Producer, Producer]:
    """Both businesses, their owners and the orders flows/61 and 62 read.
    Commits."""
    many, one = _many(db), _one(db)
    _owner(db, MANY_OWNER, many, password)
    _owner(db, ONE_OWNER, one, password)
    db.commit()
    _seeded_orders(db, many)
    return many, one


def main() -> None:
    host = _db_host()
    if host not in ("localhost", "127.0.0.1"):
        print(
            f"Delivery days demo: skipped, DB host '{host}' is not local (PR E2E runs only)."
        )
        return
    password = os.environ.get(PASSWORD_ENV, "")
    if not password:
        sys.exit(f"{PASSWORD_ENV} is not set — the owner logins need it.")
    db = SessionLocal()
    try:
        seed_delivery_days(db, password)
        print(
            f"Delivery days demo: /{MANY_SLUG} (2 points, 2 zones), /{ONE_SLUG} (1 point)."
        )
    finally:
        db.close()


if __name__ == "__main__":
    main()
