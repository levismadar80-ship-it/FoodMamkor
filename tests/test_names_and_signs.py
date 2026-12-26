"""One name, several keyboards (MEH-4467, 26/12/2026).

A phone types ’ and ״ where a computer types ' and ", and a pasted name brings
a maqaf: the search read them as other letters and found nothing. A buyer who
wrote her name in Russian or Arabic was told to fill in her name.
Both came from the bug lists of other shops.
"""

import pytest
from pydantic import ValidationError

from app.models import Product
from app.schemas.product_order_buy import OrderCreateIn
from app.utils import hebrew_search
from app.utils.letters import count_letters
from tests.conftest import make_producer

# (stored, typed)
SIGNS = [
    ("ג'ינג'ר ולימון", "ג׳ינג׳ר"),
    ("ג׳ינג׳ר ולימון", "ג'ינג'ר"),
    ("ג’ינג’ר ולימון", "ג'ינג'ר"),
    ('חוות רמב"ם', "רמב״ם"),
    ("חוות רמב״ם", 'רמב"ם'),
    ("בר־כוכבא", "בר-כוכבא"),
    ("בר-כוכבא", "בר־כוכבא"),
    ("ד״ר בר־און", 'ד"ר בר-און'),
]


def _found(client, word):
    resp = client.get("/producers", params={"q": word})
    assert resp.status_code == 200, resp.text
    return {str(row["id"]) for row in resp.json()}


@pytest.mark.parametrize("stored, typed", SIGNS)
def test_a_name_is_found_whichever_way_its_sign_is_typed(client, db, stored, typed):
    by_name = make_producer(db, name=stored)
    by_product = make_producer(db, name="משק הגפן")
    other = make_producer(db, name="מאפיית הדרים")
    db.add(Product(producer_id=by_product.id, name=stored, description=""))
    db.commit()
    found = _found(client, typed)
    assert {str(by_name.id), str(by_product.id)} <= found
    assert str(other.id) not in found


def test_a_sign_is_not_a_wildcard(client, db):
    """«ד"ר» must not find «דור», and a lone sign must not find everything."""
    make_producer(db, name="מאפיית דור")
    db.commit()
    assert _found(client, 'ד"ר') == set()
    for sign in ("'", '"', "׳"):
        assert _found(client, sign) == set(), sign


def test_spellings_start_with_the_typed_one_and_stay_few():
    assert hebrew_search.sign_spellings("גבינה") == ["גבינה"]
    for word in ("ג'ינג'ר", 'ד"ר־כהן', "'\"-'\"-"):
        spellings = hebrew_search.sign_spellings(word)
        assert spellings[0] == word
        assert len(spellings) == len(set(spellings)) <= 17
    assert 'ד"ר-כהן' in hebrew_search.sign_spellings("ד״ר־כהן")


def test_the_like_signs_stay_escaped_in_every_spelling():
    assert all("\\%" in p for p in hebrew_search.token_patterns("ג'%"))


@pytest.mark.parametrize(
    "text, letters",
    [
        ("Наташа", 6),
        ("ليلى", 4),
        ("דנה", 3),
        ("Zoë", 3),
        ("12345", 0),
        ("١٢٣", 0),
        ("???", 0),
        ("ــــ", 0),  # tatweel
        ("👍👍", 0),
        ("", 0),
    ],
)
def test_letters_are_counted_in_any_script(text, letters):
    assert count_letters(text) == letters


def _order(name):
    return OrderCreateIn(
        producer_id="7e57a6f0-0000-4000-8000-000000000007",
        items=[{"product_id": "0a000000-0000-4000-8000-00000000000a", "qty": 1}],
        fulfilment="pickup",
        slot_start="2027-01-05T08:00:00Z",
        customer_name=name,
        phone="0501234567",
        idempotency_key="0c000000-0000-4000-8000-00000000000c",
    )


@pytest.mark.parametrize("name", ["Наташа Иванова", "ليلى حداد", "דנה לוי", "Dana"])
def test_a_buyer_orders_under_her_own_name(name):
    assert _order(name).customer_name == name


@pytest.mark.parametrize("name", ["12345", "??", "ــــ", "א"])
def test_what_is_not_a_name_is_still_refused(name):
    with pytest.raises(ValidationError, match="שם"):
        _order(name)
