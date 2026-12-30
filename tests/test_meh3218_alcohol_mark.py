"""
Module:   test_meh3218_alcohol_mark
Purpose:  An alcoholic drink is marked however the product got in: what the name
          says (cases shared with the browser), the owner's own answer winning
          over it, a rename, and the mark on the public page and in orders.
Related:  backend/app/alcohol_names.py · backend/app/models/product_alcohol.py
          (_mark_alcohol) · frontend/__tests__/AlcoholName.test.js.
"""

import json
from pathlib import Path

import pytest
from app.alcohol_names import is_alcoholic_name, is_strong_name
from app.models import Product
from app.services.mcp_owner_page_writes import _product_after
from app.services.product_order_menu import menu_product_clause
from conftest import auth_header, make_producer
from test_meh2763_registrations import _owner

CASES = json.loads(
    (Path(__file__).parent / "fixtures/alcohol_name_cases.json").read_text("utf-8")
)["cases"]
URL = "/producers/me/products"


@pytest.mark.parametrize(("name", "drink", "strong"), CASES)
def test_the_name_says_whether_it_is_a_drink(name, drink, strong):
    assert (is_alcoholic_name(name), is_strong_name(name)) == (drink, strong)


def _stored(db, producer_id, **kw):
    """A product written straight to the table, as every import does."""
    row = Product(producer_id=producer_id, **kw)
    db.add(row)
    db.commit()
    return row


def _marks(row):
    return row["contains_alcohol"], row["alcohol_strong"]


def test_any_writer_that_says_nothing_gets_the_mark_by_name(db):
    pid = make_producer(db).id
    wine = _stored(db, pid, name="יין אדום יבש")
    arak = _stored(db, pid, name="ערק")
    jam = _stored(db, pid, name="ריבת תאנים ביין")
    assert (wine.contains_alcohol, wine.alcohol_strong) == (True, False)
    assert (arak.contains_alcohol, arak.alcohol_strong) == (True, True)
    assert (jam.contains_alcohol, jam.alcohol_strong) == (False, False)


def test_an_answer_is_never_overwritten_by_the_name(db):
    pid = make_producer(db).id
    said_no = _stored(db, pid, name="יין לבן", contains_alcohol=False)
    said_yes = _stored(db, pid, name="הסוד של סבתא", contains_alcohol=True)
    assert said_no.contains_alcohol is False
    assert (said_yes.contains_alcohol, said_yes.alcohol_strong) == (True, False)


def test_the_owner_form_marks_corrects_and_keeps_her_answer(client, db):
    owner = _owner(db, email="alc-form@example.com")
    head = auth_header(owner)
    made = client.post(URL, json={"name": "יין אדום"}, headers=head)
    assert made.status_code in (200, 201), made.text
    assert _marks(made.json()) == (True, False)
    one = f"{URL}/{made.json()['id']}"

    strong = client.put(one, json={"alcohol_strong": True}, headers=head).json()
    assert _marks(strong) == (True, True)
    # Not a drink: the strength goes with it.
    off = client.put(one, json={"contains_alcohol": False}, headers=head).json()
    assert _marks(off) == (False, False)
    # Null is «no answer», never a NULL into the column.
    null = client.put(
        one, json={"contains_alcohol": None, "alcohol_strong": None}, headers=head
    )
    assert null.status_code == 200 and _marks(null.json()) == (False, False)
    # Her «no» outlives an edit of something else.
    kept = client.put(one, json={"description": "מהכרם"}, headers=head).json()
    assert _marks(kept) == (False, False)


def test_a_rename_into_a_drink_marks_it_unless_she_answered(client, db):
    owner = _owner(db, email="alc-rename@example.com")
    head = auth_header(owner)
    jam = _stored(db, owner.producer_id, name="ריבת ענבים")
    syrup = _stored(db, owner.producer_id, name="סירופ")
    renamed = client.put(f"{URL}/{jam.id}", json={"name": "ליקר ענבים"}, headers=head)
    assert _marks(renamed.json()) == (True, True)
    answered = client.put(
        f"{URL}/{syrup.id}",
        json={"name": "יין לבישול", "contains_alcohol": False},
        headers=head,
    )
    assert _marks(answered.json()) == (False, False)


def test_an_unlicensed_business_does_not_sell_a_drink_marked_by_name(db):
    pid = make_producer(db).id
    for name in ("יין אדום", "לחם"):
        _stored(db, pid, name=name, price_min=40, price_max=40)

    def on_menu(licensed):
        rows = db.query(Product.name).filter(
            Product.producer_id == pid, menu_product_clause(licensed)
        )
        return {name for (name,) in rows}

    assert on_menu(False) == {"לחם"}
    assert on_menu(True) == {"לחם", "יין אדום"}


def test_the_public_page_carries_the_mark(client, db):
    producer = make_producer(db)
    _stored(db, producer.id, name="ערק", price_min=90, price_max=90)
    page = client.get(f"/producers/{producer.id}")
    assert page.status_code == 200
    assert [_marks(p) for p in page.json()["products"]] == [(True, True)]


def test_a_strong_name_gets_the_strong_warning_whichever_way_it_came(client, db):
    owner = _owner(db, email="alc-strong@example.com")
    head = auth_header(owner)
    vodka = _stored(db, owner.producer_id, name="וודקה", contains_alcohol=False)
    # Marked with no word about the strength: the name says it.
    marked = client.put(
        f"{URL}/{vodka.id}", json={"contains_alcohol": True}, headers=head
    )
    assert _marks(marked.json()) == (True, True)
    # A wine that became an arak, written straight to the row (admin, import).
    wine = _stored(db, owner.producer_id, name="יין")
    wine.name = "ערק"
    db.commit()
    assert (wine.contains_alcohol, wine.alcohol_strong) == (True, True)
    # Her own answer about the strength outlives the rename it came with.
    jam = _stored(db, owner.producer_id, name="ריבה")
    light = client.put(
        f"{URL}/{jam.id}",
        json={"name": "ליקר תותים", "alcohol_strong": False},
        headers=head,
    )
    assert _marks(light.json()) == (True, False)


def test_the_assistant_preview_shows_the_mark_the_save_will_make(db):
    bread = _stored(db, make_producer(db).id, name="לחם")
    after = _product_after(bread, {"name": "יין הבית"}, None, ["name"])
    assert after == {
        "name": "יין הבית",
        "contains_alcohol": True,
    }
    assert bread.contains_alcohol is False
