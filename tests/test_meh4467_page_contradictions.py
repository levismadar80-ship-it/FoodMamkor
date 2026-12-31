"""MEH-4467: where a business page contradicts itself (services/page_contradictions.py).

The labels, units and sentences are the shapes found on the live site on
24/12/2026, without the businesses' names.
"""

from types import SimpleNamespace as NS

import pytest

from app.models.catalog import ProductVariant
from app.services.page_contradictions import admin_warning, missing_hours, page_contradictions


def _p(name, price, unit="unit", **more):
    return NS(name=name, price_min=price, price_unit=unit, **more)


def _shop(**fields):
    base = {
        "kind": "producer",
        "price_range": None,
        "products": [],
        "description": None,
        "short_description": None,
        "offers_delivery": False,
        "locations": [],
    }
    return NS(**{**base, **fields})


def _kinds(**fields):
    return [c["kind"] for c in page_contradictions(_shop(**fields))]


@pytest.mark.parametrize(
    ("label", "product"),
    [
        ("מ-₪52", _p("בקבוק מזיגה", 15)),
        ("מ200", _p("מאפה ממולא", 100)),
        ("מ-29 ₪", _p("דבש 250 גרם", 25)),
        ("החל מ-1,200 ₪", _p("מגש", 900)),
        ("90", _p("ריבועים", 40, "pack")),
        ("35-60", _p("עוגיות", 20)),
        ("מ-₪99.9 לק״ג", _p("עצמות לציר", 39.9, "kg")),
        ('מ-₪99.9 / ק"ג', _p("עצמות לציר", 39.9, "kg")),
        ("מ-₪5/100 גרם", _p("גרעינים", 2.9, "100g")),
    ],
)
def test_a_cheaper_product_than_the_starting_price(label, product):
    [found] = page_contradictions(_shop(price_range=label, products=[product, _p("יקר", 5000)]))
    assert found["kind"] == "price"
    assert found["quote"] == label
    assert found["product"] == product.name
    assert found["price"] == float(product.price_min)


@pytest.mark.parametrize(
    ("label", "product"),
    [
        (None, _p("א", 10)),
        ("", _p("א", 10)),
        ("₪₪", _p("א", 10)),
        ("מחיר בפנייה", _p("א", 10)),
        ("מ-₪35", _p("שווה", 35)),
        ("מ-₪52", _p("עיגול", 51.9)),
        ("35-60", _p("בטווח", 45)),
        ("מ-30 ₪", _p("יקר יותר", 150, "pack")),
        # Another unit is another price.
        ("מ-₪99.9 לק״ג", _p("מארז", 40, "pack")),
        ("מ-₪52", _p("במשקל", 8, "kg")),
        ("מ-₪29", _p("ל-100 גרם", 4, "100g")),
        ("מ-₪28 לתריסר", _p("ביצה", 3)),
        ("מ-₪40 ל-40 גרם", _p("שקית קטנה", 12)),
        ("₪50 לקטיף", _p("סלסלה", 10)),
        # Not something one can buy alone, or see.
        ("מ-₪18", _p("תוספת ללחם", 5)),
        ("מ-₪18", _p("שקית נשיאה", 1)),
        ("מ-₪50", _p("משלוח לאזור המרכז", 30)),
        ("מ-₪18", _p("טיוטה", 5, is_draft=True)),
        ("מ-₪18", _p("בלי מחיר", None)),
        ("מ-₪18", _p("אפס", 0)),
    ],
)
def test_no_price_alarm(label, product):
    assert _kinds(price_range=label, products=[product]) == []


def _sizes(*agorot):
    return [ProductVariant(name=str(i), price_agorot=a) for i, a in enumerate(agorot)]


@pytest.mark.parametrize(
    ("own", "sizes", "lowest"),
    [
        (60, (6000, None, 2250), 22.5),
        (None, (6000, 2200), 22),
        (30, (6000, None), 30),  # a size with no price is sold at the product's
        (30, (6000, 5000), None),  # all sizes priced: 30 cannot be bought
    ],
)
def test_a_cheaper_size_counts(own, sizes, lowest):
    product = _p("קופסה", own, variants=_sizes(*sizes))
    found = page_contradictions(_shop(price_range="מ-₪50", products=[product]))
    assert [c["price"] for c in found] == ([] if lowest is None else [lowest])


@pytest.mark.parametrize(
    "text",
    [
        "משק קטן. משלוחים לכל הארץ.",
        "יש משלוחים",
        "פירות טריים\nעושים גם משלוחים בימי שלישי",
        "מאפים טריים, ומשלוח עד הבית.",
    ],
)
def test_delivery_promised_and_not_marked(text):
    assert _kinds(description=text) == ["delivery_on"]
    assert _kinds(short_description=text) == ["delivery_on"]
    assert _kinds(description=text, offers_delivery=True) == []


@pytest.mark.parametrize(
    "text",
    [
        "אין משלוחים.",
        "יש גם משלוחים דרך וולט באזורים מסוימים, כדאי לברר מראש.",
        "כל נתח נשקל לפני המשלוח.",
        "לא עושים משלוחים לכל הארץ.",
        "משלוחים לכל הארץ: חנות אחת, וחנות אחרת (נתניה)",
        "נמכר גם ברשת טבע, שעושים משלוחים לכל הארץ",
        "המוצרים נמצאים בחנויות, שם יש משלוחים לכל הארץ",
        "משלוח עד הבית לא אפשרי כרגע",
        "משלוחים לבתים פרטיים אנחנו לא עושים",
        "יש משלוחים? לא, רק איסוף מהמשק",
        "לקוחות שואלים אם יש משלוחים: לא",
        "בעבר היו משלוחים לכל הארץ, היום רק איסוף",
        "בקרוב משלוחים לכל הארץ",
        None,
    ],
)
def test_no_delivery_alarm_when_not_marked(text):
    assert _kinds(description=text) == []


@pytest.mark.parametrize("text", ["אין משלוחים.", "• כרגע אין משלוחים", "לא עושים משלוחים, רק איסוף"])
def test_denied_and_marked(text):
    assert _kinds(description=text, offers_delivery=True, locations=[NS()]) == ["delivery_off"]


@pytest.mark.parametrize(
    "text",
    [
        "אין משלוחים לאילת.",
        "אין משלוחים בשבת.",
        "משלוח ללא עלות",
        "ביום שישי אין משלוחים",
        "בשבת ובחגים אין משלוחים.",
        "למוצרי הקפואים אין משלוח.",
        "הזמנה מתחת ל-100 ₪: אין משלוח.",
        "המחירים ללא משלוח.",
        "אין משלוחים, חוץ מאזור השרון",
        "אין משלוחים ורק לקוחות קבועים מקבלים עד הבית",
        "דמי משלוח 29₪, ו-15₪ בהזמנה מעל 350₪.",
    ],
)
def test_a_limit_is_not_a_denial(text):
    assert _kinds(description=text, offers_delivery=True) == []


def test_pickup_in_the_text_with_no_place():
    text = "איסוף עצמי ברעננה."
    assert _kinds(description=text) == ["pickup"]
    assert _kinds(description=text, locations=[NS(kind="branch")]) == []
    for unsure in (
        "אין איסוף עצמי.",
        "איסוף עצמי לא אפשרי",
        "האיסוף העצמי בוטל",
        "איסוף עצמי? רק במקרים מיוחדים",
        "איסוף עצמי ברעננה בתיאום מראש",
    ):
        assert _kinds(description=unsure) == []
    assert _kinds(description="קטיף עצמי: 50 ₪ למשתתף") == []


def test_none_one_and_many_and_an_organizer():
    many = {
        "price_range": "מ-₪52",
        "products": [_p("זעתר", 15)],
        "description": "משלוחים לכל הארץ. איסוף עצמי ברעננה.",
    }
    assert _kinds() == []
    assert _kinds(**many) == ["price", "delivery_on", "pickup"]
    assert _kinds(**many, kind="organizer") == []


def test_shops_that_sell_for_the_business_may_be_the_ones_delivering():
    text = "משלוחים לכל הארץ"
    assert _kinds(description=text, partner_stores=[]) == ["delivery_on"]
    assert _kinds(description=text, partner_stores=["חנות"]) == []


def test_the_key_changes_with_the_values_only():
    def key(label, price):
        [c] = page_contradictions(_shop(price_range=label, products=[_p("א", price)]))
        return c["key"]

    assert key("מ-₪52", 15) == key("מ-₪52", 15.0)
    assert key("מ-₪52", 15) != key("מ-₪52", 14)
    assert key("מ-₪52", 15) != key("מ-₪51", 15)


def test_a_long_sentence_is_cut_at_a_word():
    [c] = page_contradictions(_shop(description="יש משלוחים " + "לכל מקום " * 30))
    assert len(c["quote"]) <= 81
    assert c["quote"].endswith("…")


def test_changes_about_to_be_saved_are_read_over_the_stored_ones():
    shop = _shop(price_range="מ-₪10", products=[_p("א", 15)])
    assert page_contradictions(shop) == []
    [c] = page_contradictions(shop, changes={"price_range": "מ-₪20"})
    assert c["kind"] == "price"
    assert page_contradictions(shop, products=[]) == []
    [c] = page_contradictions(shop, products=[_p("ב", 5)])
    assert c["product"] == "ב"


def test_the_admin_warning_names_both_sides():
    found = page_contradictions(_shop(price_range="מ-₪52", products=[_p("זעתר", 15.5)]))
    text = admin_warning(found)
    assert "\"מ-₪52\"" in text and "\"זעתר\" costs 15.5 ₪" in text
    assert admin_warning([]) is None


@pytest.mark.parametrize(
    ("fields", "lines"),
    [
        ({"has_physical_location": True}, 1),
        ({"has_physical_location": True, "opening_hours": " "}, 1),
        # The hours of a second branch are not the hours of the main one.
        ({"has_physical_location": True, "locations": [NS(is_primary=False, opening_hours="Sun 8:00-10:00")]}, 1),
        ({"has_physical_location": True, "locations": [NS(is_primary=True, opening_hours="Sun 8:00-10:00")]}, 0),
        ({"has_physical_location": True, "opening_hours": "Sun 8:00-10:00"}, 0),
        ({"has_physical_location": True, "by_arrangement": True}, 0),
        ({"has_physical_location": True, "kind": "organizer"}, 0),
        ({"has_physical_location": False}, 0),
        ({}, 0),
    ],
)
def test_a_place_to_visit_with_no_hours_is_told_to_the_page_builder(fields, lines):
    assert len(missing_hours(_shop(**fields))) == lines
    assert page_contradictions(_shop(**fields)) == []
