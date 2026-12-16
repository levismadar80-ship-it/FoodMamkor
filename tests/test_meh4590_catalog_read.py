"""MEH-4590 — a WhatsApp Business catalog read through «העלאת תפריט».

Names, sections and prices are copied from the catalog of a real business
(«ארוחות קטנות», 17 screenshots, 11/12/2026), not written for the test
(testing.md «A test input is never edited so the test passes»).

- A product the catalog lists under two sections comes back once.
- «משלוח …» / «איסוף עצמי …» rows are not products: they come back apart, with
  their fee, so the owner can set them as delivery areas.
- A row whose name the business already has is marked, so the review screen
  can say so before she publishes (the publish route skipped them silently).
"""

from decimal import Decimal

from app.models import Product
from app.routers import menu_import as route
from app.schemas.menu_import import MenuRow
from app.services import menu_reader
from tests.conftest import auth_header
from tests.test_meh3430_menu_import import JPEG, _files, _item, _owner


# --- to_rows: one product, once ----------------------------------------------


def test_a_product_listed_under_two_sections_comes_back_once():
    rows = menu_reader.to_rows(
        [
            _item(name="מגש - מיני קינוחים לאירוע 40 יחידות", section="מיני קינוחי פירות - מגשים", price_min=950),
            _item(name="מגש מיני פירות- 10 יחידות - מגש רנדומלי", section="מיני קינוחי פירות - מגשים", price_min=250),
            _item(name="מגש - מיני קינוחים לאירוע  40 יחידות", section="מיני קינוחי פירות", price_min=950),
            _item(name="מגש - מיני קינוחים לאירוע 40 יחידות", section="מיני פירות - קראנץ'", price_min=950),
        ]
    )
    assert [r.name for r in rows] == [
        "מגש - מיני קינוחים לאירוע 40 יחידות",
        "מגש מיני פירות- 10 יחידות - מגש רנדומלי",
    ]
    # The first section it appeared under is the one kept.
    assert rows[0].section == "מיני קינוחי פירות - מגשים"


# --- split_delivery: delivery and pickup rows are not products ---------------


def _rows(*pairs):
    return [MenuRow(name=n, price_min=None if p is None else Decimal(p)) for n, p in pairs]


def test_delivery_and_pickup_rows_come_out_of_the_products_with_their_fee():
    rows = _rows(
        ("קינוחי פירות מנגו", "50"),
        ("משלוח לרחובות / יבנה / גן יבנה", "60"),
        ("משלוח לגדרה", "35"),
        ("איסוף עצמי מארוחות קטנות", None),
        ("משלוח למזכרת בתיה / עקרון וישובים בסביבה", "50"),
        ("משלוח נס ציונה", "70"),
        ("משלוח ראשון לציון / באר יעקב והסביבה", "90"),
        ("משלוח ישובי גדרות", "50"),
    )
    products, delivery = menu_reader.split_delivery(rows)
    assert [p.name for p in products] == ["קינוחי פירות מנגו"]
    assert [(d.name, d.fee, d.pickup) for d in delivery] == [
        ("משלוח לרחובות / יבנה / גן יבנה", Decimal("60"), False),
        ("משלוח לגדרה", Decimal("35"), False),
        ("איסוף עצמי מארוחות קטנות", None, True),
        ("משלוח למזכרת בתיה / עקרון וישובים בסביבה", Decimal("50"), False),
        ("משלוח נס ציונה", Decimal("70"), False),
        ("משלוח ראשון לציון / באר יעקב והסביבה", Decimal("90"), False),
        ("משלוח ישובי גדרות", Decimal("50"), False),
    ]


def test_a_product_that_only_mentions_delivery_stays_a_product():
    products, delivery = menu_reader.split_delivery(
        _rows(("מארז פיקניק כולל משלוח", "450"), ("קופסת משלוחים לחג", "120"))
    )
    assert [p.name for p in products] == ["מארז פיקניק כולל משלוח", "קופסת משלוחים לחג"]
    assert delivery == []


# --- read: rows the page already has are marked ------------------------------


def test_read_marks_rows_the_page_already_has_and_returns_delivery_apart(client, db, monkeypatch):
    user, producer = _owner(db)
    db.add(Product(producer_id=producer.id, name="מארז אלי – מארז פיקניק זוגי", price_min=350))
    db.commit()
    monkeypatch.setattr(
        route,
        "read_menu",
        lambda files: _rows(
            ("מארז אלי  – מארז פיקניק זוגי", "350"),
            ("קינוחי פירות - לימון", "45"),
            ("משלוח לגדרה", "35"),
        ),
    )
    r = client.post("/producers/me/menu-import/read", files=_files(JPEG), headers=auth_header(user))
    assert r.status_code == 200, r.text
    body = r.json()
    assert [(row["name"], row["on_page"]) for row in body["rows"]] == [
        ("מארז אלי  – מארז פיקניק זוגי", True),
        ("קינוחי פירות - לימון", False),
    ]
    assert body["delivery"] == [{"name": "משלוח לגדרה", "fee": "35", "pickup": False}]
