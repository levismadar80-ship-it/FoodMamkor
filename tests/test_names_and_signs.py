"""One name, several keyboards (MEH-4467, 26/12/2026).

A phone types ’ and ״ where a computer types ' and ", and a pasted name brings
a maqaf: the search read them as other letters and found nothing. A buyer who
wrote her name in Russian or Arabic was told to fill in her name.
Both came from the bug lists of other shops.
"""

import pytest
from pydantic import ValidationError

from app.models import Event, Product
from app.schemas.identity_check import AccessRequestIn
from app.schemas.product_order_buy import OrderCreateIn
from app.services.mcp_activities import _text_match
from app.services.search_service import dropdown_producers
from app.utils import hebrew_search
from app.schemas.identity_check import count_letters
from tests import test_meh3263_order_route as route
from tests.conftest import make_producer
from tests.test_meh3263_order_route import Shop, stored_order

flag_on = route.flag_on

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


# --- the other searches and the other name (27/12, the review of this change) ---


def test_the_best_match_comes_first_whichever_way_the_sign_is_typed(db):
    for name in ("אצל ג'ינג'ר", "ג'ינג'ר הגליל", "ג'ינג'ר"):
        make_producer(db, name=name)
    db.commit()
    rows = dropdown_producers(db, "ג׳ינג׳ר", 10)
    assert [r.name for r in rows] == ["ג'ינג'ר", "ג'ינג'ר הגליל", "אצל ג'ינג'ר"]


@pytest.mark.parametrize("stored, typed", SIGNS)
def test_an_order_is_found_by_the_name_of_the_customer(
    client, db, flag_on, stored, typed
):
    shop = Shop(db)
    order = stored_order(db, shop, customer_name=stored)
    stored_order(db, shop, customer_name="דנה לוי")
    r = client.get(
        "/producers/me/product-orders", params={"q": typed}, headers=shop.headers
    )
    assert [o["id"] for o in r.json()["orders"]] == [str(order.id)]


def test_the_assistant_finds_an_event_whichever_way_its_sign_is_typed(db):
    column = Event.title
    text = str(
        _text_match("ד״ר", column).compile(compile_kwargs={"literal_binds": True})
    )
    assert 'ד"ר' in text and "ד״ר" in text


@pytest.mark.parametrize(
    "name", ["Наташа Иванова", "ليلى حداد", "ד’ר דנה לוי־כהן", "José", "Jose\u0301"]
)
def test_a_request_for_access_carries_her_own_name(name):
    assert AccessRequestIn(name=name, email="a@example.com").name == name


@pytest.mark.parametrize(
    "name", ["evil.com דנה", "http://a", "a@b", "דנה 5", "дом。рф", "א"]
)
def test_a_request_for_access_still_cannot_carry_a_link(name):
    with pytest.raises(ValidationError):
        AccessRequestIn(name=name, email="a@example.com")
