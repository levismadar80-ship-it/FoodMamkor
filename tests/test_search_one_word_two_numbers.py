"""A word finds the same businesses in singular and in plural (24/12/2026).

Measured on the live site with real words: «חלות» missed the business whose
product is «חלה», «סבון» found nothing while «סבונים» did, «לחמים» missed two
bakeries «לחם» finds, and «ראשל"צ» or «פ"ת» found no business at all.
"""

import pytest

from app.models import Product
from app.services.chat_business_context import asked_city
from app.services.natural_search import parse_query
from app.utils.hebrew_search import token_variants
from conftest import make_producer

PAIRS = [
    ("חלות", "חלה"),
    ("לחמים", "לחם"),
    ("כריכים", "כריך"),
    ("סבונים", "סבון"),
    ("יינות", "יין"),
    ("עופות", "עוף"),
    ("עגבניות", "עגבנייה"),
    ("לימונים", "לימון"),
]


def _found(client, word):
    resp = client.get("/producers", params={"q": word})
    assert resp.status_code == 200, resp.text
    # A corrected search answers for another word, so it is not a hit.
    assert "X-Corrected-Query" not in resp.headers, word
    return {row["slug"] for row in resp.json()}


@pytest.mark.parametrize("plural, singular", PAIRS)
def test_either_number_finds_a_product_named_in_the_other(
    client, db, plural, singular
):
    one = make_producer(db, name="מאפיית הדרים")
    many = make_producer(db, name="משק הגפן")
    db.add(Product(producer_id=one.id, name=singular, description=""))
    db.add(Product(producer_id=many.id, name=plural, description=""))
    db.commit()
    assert _found(client, singular) == {one.slug, many.slug}
    assert _found(client, plural) == {one.slug, many.slug}


@pytest.mark.parametrize(
    "word, never",
    [
        ("חנות", "חנה"),  # «פרדס חנה»
        ("מתנות", "מתן"),  # a person's name
        ("כריכים", "ריך"),  # inside «צריך»
        ("מים", "מימים"),
        ("כריך", "ריכים"),  # inside «צריכים»
        ("לימון", "ימונים"),  # inside «אימונים»
        ("מלון", "לונים"),  # inside «בלונים»
        ("שום", "שומים"),  # inside «רשומים»
    ],
)
def test_a_form_that_would_match_something_else_is_not_tried(word, never):
    assert never not in token_variants(word)


@pytest.mark.parametrize(
    "typed, city",
    [
        ('ראשל"צ', "ראשון לציון"),
        ("ראשל״צ", "ראשון לציון"),
        ("ראשלצ", "ראשון לציון"),
        ('פ"ת', "פתח תקווה"),
        ('בפ"ת', "פתח תקווה"),
        ('ב"ש', "באר שבע"),
        ('כ"ס', "כפר סבא"),
        ('ר"ג', "רמת גן"),
        ('רמה"ש', "רמת השרון"),
    ],
)
def test_a_short_city_name_is_a_city(typed, city):
    assert parse_query(f"חלה {typed}").city == city


@pytest.mark.parametrize(
    "question, city",
    [
        ('יש משלוח לפ"ת?', "פתח תקווה"),
        ("יש משלוח לפ״ת?", "פתח תקווה"),
        ("יש משלוח לת״א?", "תל אביב-יפו"),
        ("יש לכם לפת?", None),
        ("יש לכם פת לחם?", None),
        ("כמה המכס?", None),
        ("מה אפשר ללבש?", None),
    ],
)
def test_the_chat_reads_a_short_city_name_only_with_its_quotes(question, city):
    assert asked_city(question) == city
