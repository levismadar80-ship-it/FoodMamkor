"""MEH-4467: the contradiction check where it is used: the owner's «מה ממתין
לטיפול», the admin app that builds drafts, and «אין כאן טעות»."""

from datetime import timedelta
from types import SimpleNamespace as NS

import pytest

from app.models.models import Product
from app.services import owner_attention as attention_service
from app.services.dismissed_hints import is_allowed_hint, set_dismissed
from app.utils.clock import israel_today, utc_now
from conftest import make_producer
from test_admin_mcp import admin_on  # noqa: F401 — a fixture of `conn`
from test_admin_mcp_draft_edits import (  # noqa: F401 — fixtures and helpers
    PRODUCT,
    UPDATE_PRODUCT,
    _draft,
    _ok,
    _preview,
    _product,
    conn,
)
from test_admin_mcp_writes import _result
from test_meh2763_registrations import _owner
from test_meh3108_owner_attention import _attention
from tests.conftest import auth_header

LABEL = "מ-₪52"


def _shop(db, email, **fields):
    owner = _owner(db, email=email)
    shop = owner.producer
    for name, value in fields.items():
        setattr(shop, name, value)
    db.commit()
    return owner, shop


def _add(db, shop, name, price):
    db.add(Product(producer_id=shop.id, name=name, price_min=price, price_unit="unit"))
    db.commit()


def test_the_card_gets_the_row_and_the_hide_holds_until_the_price_changes(client, db):
    owner, shop = _shop(db, "pc-1@example.com", price_range=LABEL)
    assert _attention(client, owner)["page_checks"] == []
    _add(db, shop, "זעתר", 15)
    [row] = _attention(client, owner)["page_checks"]
    assert (row["kind"], row["quote"], row["product"], row["price"]) == ("price", LABEL, "זעתר", 15.0)
    r = client.put(
        "/producers/me/dismissed-hints",
        json={"key": row["key"], "dismissed": True},
        headers=auth_header(owner),
    )
    assert r.status_code == 200, r.text
    assert row["key"] in r.json()["dismissed_hints"]
    _add(db, shop, "מלח", 12)
    [again] = _attention(client, owner)["page_checks"]
    assert again["key"] != row["key"]


def test_a_check_that_breaks_leaves_the_rest_of_the_card(client, db, monkeypatch):
    owner, _ = _shop(db, "pc-2@example.com")

    def broken(_producer):
        raise ValueError("bad sentence")

    monkeypatch.setattr(attention_service, "page_contradictions", broken)
    got = _attention(client, owner)
    assert got["page_checks"] == []
    assert got["products"] == 0  # a real count, not the -1 of a failed card


@pytest.mark.parametrize(
    ("days", "verified", "shown"),
    [(30, True, True), (31, True, False), (0, True, True), (-1, True, False), (7, False, False)],
)
def test_kashrut_ends_soon(client, db, days, verified, shown):
    from app.utils.clock import ISRAEL_TZ
    from datetime import datetime, time, timezone

    last = israel_today() + timedelta(days=days)
    end = datetime.combine(last, time(23, 59, 59), tzinfo=ISRAEL_TZ).astimezone(timezone.utc)
    owner, _ = _shop(
        db,
        "pc-3@example.com",
        kashrut_verified_at=utc_now() if verified else None,
        kashrut_expires_at=end,
    )
    assert _attention(client, owner)["kashrut_ends_on"] == (last.isoformat() if shown else None)


@pytest.mark.parametrize(
    "bad",
    [
        "attention:check:price",
        "attention:check:price:",
        "attention:check:price:12345",
        "attention:check:price:1234567g",
        "attention:check:orders:12345678",
        "attention:check:kashrut:12345678",
    ],
)
def test_other_check_keys_are_refused(bad):
    assert not is_allowed_hint(bad)


def test_a_new_hide_of_a_kind_replaces_the_old_one():
    shop = NS(dismissed_hints=["attention:allergens:2"])
    set_dismissed(shop, "attention:check:price:11111111", True)
    set_dismissed(shop, "attention:check:pickup:22222222", True)
    assert set_dismissed(shop, "attention:check:price:33333333", True) == [
        "attention:allergens:2",
        "attention:check:pickup:22222222",
        "attention:check:price:33333333",
    ]


def test_the_admin_app_is_warned_before_it_saves(client, db, conn):  # noqa: F811
    draft = _draft(db)
    draft.price_range = LABEL
    db.commit()
    args = {"business_id": str(draft.id), "name": "זעתר", "price_min_ils": 15}
    assert "\"זעתר\" costs 15 ₪" in _preview(client, conn["token"], PRODUCT, args)["warning"]
    assert "warning" not in _preview(client, conn["token"], PRODUCT, {**args, "price_min_ils": 52})

    product = _product(client, db, conn, draft, price_min_ils=60)
    change = {"business_id": str(draft.id), "product_id": str(product.id), "price_min_ils": 20}
    assert "costs 20 ₪" in _preview(client, conn["token"], UPDATE_PRODUCT, change)["warning"]

    label = {"business_id": str(draft.id), "price_range": "מ-₪90"}
    assert "costs 60 ₪" in _preview(client, conn["token"], "admin_update_draft_business", label)["warning"]


def test_the_admin_app_is_warned_on_a_new_draft(client, conn):  # noqa: F811
    args = {"name": "משק לבדיקה חדש", "description": "ירקות. משלוחים לכל הארץ.", "offers_delivery": False}
    got = _preview(client, conn["token"], "admin_create_draft_business", args)
    assert "offers_delivery is off" in got["warning"]


def test_the_admin_app_reads_them_on_the_business(client, db, conn):  # noqa: F811
    shop = make_producer(db, status="approved")
    args = {"business_id": str(shop.id)}
    [no_hours] = _ok(_result(client, conn["token"], "admin_get_business", args))["page_contradictions"]
    assert "no opening hours" in no_hours
    shop.opening_hours = "ראשון עד חמישי 09:00-17:00"
    db.commit()
    assert _ok(_result(client, conn["token"], "admin_get_business", args))["page_contradictions"] == []
    shop.price_range = LABEL
    _add(db, shop, "זעתר", 15)
    [line] = _ok(_result(client, conn["token"], "admin_get_business", args))["page_contradictions"]
    assert LABEL in line and "זעתר" in line
