"""
Module:   test_meh4616_agent_gaps
Purpose:  «שאלות שעוזרי AI לא מוצאים להן תשובה»: GET /producers/me/analytics
          returns `agent_gaps`, the common questions the business's AI card
          (mcp_directory.business_card) leaves empty, and reading that card
          for the owner counts nothing as an assistant visit.
Related:  backend/app/services/agent_gaps.py · services/mcp_directory.py.
History:  MEH-4616 (creation).
"""

from __future__ import annotations

from app.services.agent_gaps import GAP_KEYS, gaps_in_card
from tests.conftest import auth_header, make_producer, make_user

URL = "/producers/me/analytics"

FULL_CARD = {
    "opening_hours": "א-ה 8-16",
    "delivery": {"delivers": True},
    "products": [{"name": "גבינה", "price": 40}],
    "kashrut_certificate": "yes",
    "story": "מחלבה משפחתית",
}


def test_full_card_has_no_gaps():
    assert gaps_in_card(FULL_CARD) == []


def test_empty_card_lists_every_gap_but_prices_in_order():
    # With no products there is no price to ask about: «מה אתם מוכרים» covers it.
    expected = [k for k in GAP_KEYS if k != "prices"]
    assert gaps_in_card({"kashrut_certificate": "unknown"}) == expected


def test_prices_only_when_products_lack_them():
    card = {**FULL_CARD, "products": [{"name": "גבינה"}]}
    assert gaps_in_card(card) == ["prices"]
    assert "prices" not in gaps_in_card({**FULL_CARD, "products": []})


def test_place_hours_and_long_description_count_as_answers():
    card = {
        **FULL_CARD,
        "opening_hours": None,
        "places": [{"opening_hours": "ו 8-13"}],
        "story": None,
        "description": "א" * 80,
    }
    assert gaps_in_card(card) == []


def test_analytics_returns_agent_gaps(client, db):
    producer = make_producer(db, name="מאפיית הכפר")
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    db.commit()
    res = client.get(URL, headers=auth_header(owner))
    assert res.status_code == 200
    gaps = res.json()["agent_gaps"]
    assert isinstance(gaps, list)
    assert set(gaps) <= set(GAP_KEYS)
