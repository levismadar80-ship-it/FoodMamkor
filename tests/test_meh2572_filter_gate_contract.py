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

from app.models import Product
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
}

# What the site may read off a row to count it. A rule that reads another field
# fails in the frontend half until the field is added here.
FIELDS = (
    "name",
    "verified_at",
    "verification_tier",
    "kashrut_verified_at",
    "kashrut_expires_at",
    "no_kashrut_certificate",
    "vegan_scope",
    "vegetarian_scope",
    "has_vegan_products",
    "has_vegetarian_products",
    "has_gluten_free_products",
    "has_lactose_free_products",
    "has_no_added_sugar_products",
    "grass_fed",
)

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
    for flag in PRODUCTS:
        p = make_producer(db, name=f"product {flag}")
        db.add(Product(producer_id=p.id, name="לחם", **{flag: True}))
    db.commit()


def _rows(client, query: str = "") -> list[dict]:
    res = client.get(f"/producers?limit=100&{query}")
    assert res.status_code == 200, res.text
    return res.json()


def test_the_server_half_of_the_filter_gate_contract(client, db):
    _seed(db)
    rows = sorted(_rows(client), key=lambda r: r["name"])
    assert len(rows) == len(BUSINESSES) + len(PRODUCTS)
    matches = {
        axis: sorted(r["name"] for r in _rows(client, query))
        for axis, query in AXES.items()
    }
    # A filter that matched nobody, or everybody, would compare nothing.
    assert all(0 < len(names) < len(rows) for names in matches.values()), matches
    actual = {
        "rows": [{f: r[f] for f in FIELDS} for r in rows],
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
