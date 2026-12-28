"""MEH-2572: the site shows a filter switch when it counts a business that
matches, and the server decides who matches. The two rules are written in two
languages, and they drifted twice: a «הכל טבעוני» declaration (MEH-4237) and a
lapsed licence or certificate (MEH-2572).

This file holds the server half. It builds businesses around every rule edge,
asks GET /producers which of them each filter returns, and compares the answer
with frontend/__tests__/fixtures/filter-gate-contract.json. The file sits in
frontend/ so that regenerating it also runs the frontend tests in CI. The other
half, frontend/__tests__/FilterGateServerContract.test.js, runs the site's own count
rules on the same rows and must pick the same businesses. A change on either
side alone turns one of them red.

After a deliberate change to a filter:
    UPDATE_FILTER_GATE_CONTRACT=1 pytest tests/test_meh2572_filter_gate_contract.py
"""

import json
import os
from datetime import datetime
from pathlib import Path

from app.models import DeliveryArea, Product, ProducerLocation
from conftest import make_producer

CONTRACT = (
    Path(__file__).parents[1] / "frontend/__tests__/fixtures/filter-gate-contract.json"
)
CHECKED = datetime(2020, 1, 1, 10, 0)
# Far on both sides of today, so the answer never changes with the clock.
LAPSED, VALID = datetime(2020, 6, 1), datetime(2999, 6, 1)

# Switches the site counts by a rule of its own → the filter they stand for.
AXES = {
    "verified": "verified=true",
    "kosher": "kosher=true",
    "no_kashrut_certificate": "no_kashrut_certificate=true",
    "vegan": "vegan=true",
    "vegetarian": "vegetarian=true",
    "gluten_free": "gluten_free=true",
    "lactose_free": "lactose_free=true",
    "no_added_sugar": "no_added_sugar=true",
    "grass_fed": "grass_fed=true",
    "free_delivery": "free_delivery=true",
    "delivery_nationwide": "delivery_nationwide=true",
    "accessible_entrance": "accessible_entrance=true",
    "well_rated": "well_rated=true",
}

# What the site may read off a row to count it. A rule that reads another field
# fails in the frontend half until the field is added here.
FIELDS = (
    "name",
    "verified_at",
    "verification_tier",
    "has_current_kashrut",
    "no_kashrut_certificate",
    "vegan_scope",
    "vegetarian_scope",
    "has_vegan_products",
    "has_vegetarian_products",
    "has_gluten_free_products",
    "has_lactose_free_products",
    "has_no_added_sugar_products",
    "grass_fed",
    "offers_delivery",
    "delivery_nationwide",
    "delivery_fee",
    "free_delivery_above",
    "delivery_areas",
    "locations",
    "avg_rating",
    "reviews_count",
)
# A city row also carries a fresh id and dates: only its terms are compared.
AREA_FIELDS = ("city", "delivery_fee", "free_delivery_above")

BUSINESSES = {
    "plain": {},
    "licence valid": {"verified_at": CHECKED, "license_expires_at": VALID.date()},
    "licence lapsed": {"verified_at": CHECKED, "license_expires_at": LAPSED.date()},
    "licence without a date": {"verified_at": CHECKED},
    "licence date, never verified": {"license_expires_at": VALID.date()},
    "declared only": {"declared_at": CHECKED},
    "kashrut valid": {"kashrut_verified_at": CHECKED, "kashrut_expires_at": VALID},
    "kashrut lapsed": {"kashrut_verified_at": CHECKED, "kashrut_expires_at": LAPSED},
    "kashrut without a date": {"kashrut_verified_at": CHECKED},
    "kashrut typed, never verified": {"kosher": "רבנות"},
    "no certificate": {"kashrut_none_declared_at": CHECKED},
    "no certificate, then verified": {
        "kashrut_none_declared_at": CHECKED,
        "kashrut_verified_at": CHECKED,
        "kashrut_expires_at": VALID,
    },
    "no certificate, verified and lapsed": {
        "kashrut_none_declared_at": CHECKED,
        "kashrut_verified_at": CHECKED,
        "kashrut_expires_at": LAPSED,
    },
    "all vegan": {"vegan_scope": "all"},
    "some vegan": {"vegan_scope": "some"},
    "all vegetarian": {"vegetarian_scope": "all"},
    "some vegetarian": {"vegetarian_scope": "some"},
    "grass fed": {"grass_fed": True},
    "nationwide, fee 0": {
        "offers_delivery": True,
        "delivery_nationwide": True,
        "delivery_fee": 0,
    },
    "nationwide, free from a total": {
        "offers_delivery": True,
        "delivery_nationwide": True,
        "delivery_fee": 30,
        "free_delivery_above": 300,
    },
    "nationwide, paid": {
        "offers_delivery": True,
        "delivery_nationwide": True,
        "delivery_fee": 30,
    },
    "nationwide, no fee stated": {"offers_delivery": True, "delivery_nationwide": True},
    "fee 0, no city": {"offers_delivery": True, "delivery_fee": 0},
    "rated 4.0 as written, 3 reviews": {"avg_rating": 3.95, "reviews_count": 3},
    "rated 3.9, 3 reviews": {"avg_rating": 3.9, "reviews_count": 3},
    "rated 5, 2 reviews": {"avg_rating": 5, "reviews_count": 2},
}
# (the business's terms, its one city row's terms)
CITY_DELIVERY = {
    "city, fee 0": ({"delivery_fee": 30}, {"delivery_fee": 0}),
    "city, free from a total": ({}, {"delivery_fee": 20, "free_delivery_above": 200}),
    "city, paid over a free business": ({"delivery_fee": 0}, {"delivery_fee": 20}),
    "city, the business's fee 0": ({"delivery_fee": 0}, {}),
    "city, the business's total": ({"free_delivery_above": 300}, {"delivery_fee": 20}),
    "city, no fee stated": ({}, {}),
    "city, fee 0, delivery off": ({"offers_delivery": False}, {"delivery_fee": 0}),
}
# (marks, the main place, an exact address) of each place
PLACES = {
    "step-free entrance": [(["dine_in", "accessible_entrance"], True, True)],
    "accessible parking only": [(["accessible_parking"], True, True)],
    "place with no marks": [(None, True, True)],
    "step-free home point": [(["accessible_entrance"], True, False)],
    "step-free, not the main place": [
        (["dine_in"], True, True),
        (["accessible_entrance"], False, True),
    ],
    "step-free, the main place is silent": [
        (None, True, True),
        (["accessible_entrance"], False, True),
    ],
}
PRODUCTS = (
    "is_vegan",
    "is_vegetarian",
    "is_gluten_free",
    "is_lactose_free",
    "is_no_added_sugar",
)


def _seed(db) -> None:
    for name, fields in BUSINESSES.items():
        p = make_producer(db, name=name)
        for field, value in fields.items():
            setattr(p, field, value)
    for name, (own, area) in CITY_DELIVERY.items():
        p = make_producer(db, name=name)
        for field, value in {"offers_delivery": True, **own}.items():
            setattr(p, field, value)
        db.add(DeliveryArea(producer_id=p.id, city="חיפה", **area))
    for name, places in PLACES.items():
        p = make_producer(db, name=name)
        for marks, main, exact in places:
            db.add(
                ProducerLocation(
                    producer_id=p.id,
                    kind="branch",
                    city="חיפה",
                    place_features=marks,
                    is_primary=main,
                    location_precision="exact" if exact else "approximate",
                )
            )
    for flag in PRODUCTS:
        p = make_producer(db, name=f"product {flag}")
        db.add(Product(producer_id=p.id, name="לחם", **{flag: True}))
    db.commit()


def _rows(client, query: str = "") -> list[dict]:
    res = client.get(f"/producers?limit=100&{query}")
    assert res.status_code == 200, res.text
    return res.json()


PLACE_FIELDS = ("place_features", "is_primary", "precision")


def _contract_row(row: dict) -> dict:
    areas = [{f: a[f] for f in AREA_FIELDS} for a in row["delivery_areas"]]
    places = [{f: p[f] for f in PLACE_FIELDS} for p in row["locations"]]
    return {f: row[f] for f in FIELDS} | {"delivery_areas": areas, "locations": places}


def test_the_server_half_of_the_filter_gate_contract(client, db):
    _seed(db)
    rows = sorted(_rows(client), key=lambda r: r["name"])
    assert len(rows) == len(BUSINESSES) + len(CITY_DELIVERY) + len(PLACES) + len(
        PRODUCTS
    )
    matches = {
        axis: sorted(r["name"] for r in _rows(client, query))
        for axis, query in AXES.items()
    }
    # A filter that matched nobody, or everybody, would compare nothing.
    assert all(0 < len(names) < len(rows) for names in matches.values()), matches
    actual = {
        "rows": [_contract_row(r) for r in rows],
        "matches": matches,
    }
    if os.environ.get("UPDATE_FILTER_GATE_CONTRACT"):
        CONTRACT.write_text(
            json.dumps(actual, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
        )
    assert actual == json.loads(CONTRACT.read_text(encoding="utf-8")), (
        "a filter's answer changed. If on purpose, regenerate the file (see the "
        "top of this test) and run FilterGateServerContract.test.js"
    )
