"""MEH-4821 (Sapir 01/01/2027): the site's assistant and outside assistants
read one list of facts about a business. Before, a fact added to the MCP server
did not reach the chat; a kashrut certificate was one of them.
"""

import re
from datetime import datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.models import Product
from app.routers import chat
from app.schemas.schemas import ProductOut
from app.services import chat_business_context as ctx
from app.services import chat_business_extras as extras
from app.services import faq_page_check
from app.services import mcp_business_out as out
from app.services.mcp_business_out import product_extra
from app.services.mcp_directory import business_card
from app.utils.clock import utc_now
from tests.conftest import make_producer


def _business(db, **fields):
    p = make_producer(db, name="מאפיית מקור אחד", city="חיפה")
    for key, value in fields.items():
        setattr(p, key, value)
    db.add(Product(producer_id=p.id, name="לחם", price_min=28))
    db.commit()
    db.refresh(p)
    return p


def _also(db, producer):
    data = ctx.facts(producer, "", also_on_page=extras.from_card(db, producer))
    return data["also_on_page"]


# Days from now for each date; read at run time, so the cases never go stale.
@pytest.mark.parametrize(
    ("days", "answer"),
    [
        ({"kashrut_verified_at": 0}, "yes"),
        ({"kashrut_verified_at": -400, "kashrut_expires_at": -1}, "unknown"),
        ({"kashrut_none_declared_at": 0}, "no"),
        ({}, "unknown"),
    ],
)
def test_the_chat_is_told_the_same_kashrut_answer_as_the_mcp_server(db, days, answer):
    now = utc_now()
    fields = {name: now + timedelta(days=offset) for name, offset in days.items()}
    producer = _business(db, **fields)
    assert business_card(db, producer)["kashrut_certificate"] == answer
    assert _also(db, producer)["kashrut_certificate"] == answer


def _undecided(card, said, left_out):
    """Facts in neither list, in both, or in a list but not on the card."""
    return set(card) ^ (said ^ set(left_out))


def test_every_business_fact_is_in_exactly_one_list(db):
    card = business_card(db, _business(db))
    wrong = _undecided(card, extras.CARD_SAID, extras.CARD_ANSWERED_ELSEWHERE)
    assert not wrong, f"Put each in CARD_SAID or CARD_ANSWERED_ELSEWHERE: {wrong}"
    new = {**card, "brand_new": "x"}
    assert _undecided(new, extras.CARD_SAID, extras.CARD_ANSWERED_ELSEWHERE) == {
        "brand_new"
    }


def test_every_product_fact_is_in_exactly_one_list(db):
    row = ProductOut.model_validate(_business(db).products[0])
    lists = extras.PRODUCT_SAID, extras.PRODUCT_ANSWERED_ELSEWHERE
    wrong = _undecided(product_extra(row), *lists)
    assert not wrong, f"Put each in PRODUCT_SAID or PRODUCT_ANSWERED_ELSEWHERE: {wrong}"
    assert _undecided({**product_extra(row), "brand_new": "x"}, *lists) == {"brand_new"}


def test_the_facts_a_business_has_reach_the_chat(db):
    producer = _business(db, established_year=1998, partner_stores=["מכולת הדגמה"])
    card = business_card(db, producer)
    reached = extras.from_card(db, producer)
    stated = {k for k, v in card.items() if v} - {"description"}
    assert stated - set(extras.CARD_ANSWERED_ELSEWHERE) == set(reached)
    assert reached["established_year"] == 1998
    assert reached["sold_in_stores"] == ["מכולת הדגמה"]


def test_a_fact_in_no_list_is_not_said(monkeypatch):
    """The next new field can be a phone number (PR 8739 review)."""
    card = {"brand_new": "0501234567", "established_year": 1998}
    monkeypatch.setattr(extras, "business_card", lambda _db, _p: card)
    assert extras.from_card(None, None) == {"established_year": 1998}
    product = {"brand_new": "0501234567", "kosher_stamp": "בד״ץ"}
    monkeypatch.setattr(extras, "product_extra", lambda _p: product)
    assert extras.product_from_card(object()) == {"kosher_stamp": "בד״ץ"}


def test_a_products_maker_is_a_name_with_no_path(monkeypatch):
    monkeypatch.setattr(
        extras,
        "product_extra",
        lambda _p: {
            "made_by": {"name": "משק הדגמה", "slug": "demo"},
            "diet": ["vegan"],
        },
    )
    assert extras.product_from_card(object()) == {"made_by": "משק הדגמה"}


def test_contact_details_and_links_never_come_with_the_card(db):
    producer = _business(
        db,
        phone="0501234567",
        website="https://secret-site.example",
        instagram="secret_insta",
        reservation_url="https://secret-book.example",
    )
    text = str(_also(db, producer))
    for private in ("0501234567", "secret", producer.slug or "no-slug"):
        assert private not in text


def test_one_gluten_free_product_never_reads_as_a_gluten_free_business(db):
    producer = _business(db)
    producer.products[0].is_gluten_free = True
    db.commit()
    assert business_card(db, producer)["diet"]  # control: the card says it
    assert "gluten" not in str(extras.from_card(db, producer))


def test_the_long_text_comes_only_beside_a_short_one(db):
    producer = _business(db, description="סיפור ארוך על הלחם", short_description=None)
    assert "description" not in extras.from_card(db, producer)
    producer.short_description = "לחם מחמצת"
    db.commit()
    assert extras.from_card(db, producer)["description"] == "סיפור ארוך על הלחם"


def test_a_table_reservation_is_said_without_its_link(db):
    producer = _business(db, reservation_url="https://secret-book.example")
    assert extras.from_card(db, producer)["takes_table_reservations"] is True


def test_a_sale_ends_at_an_israel_hour(db):
    sale = SimpleNamespace(
        price_agorot=1000,
        regular_agorot=2000,
        ends_at=datetime(2027, 1, 4, 22, 0),
        percent=50,
        sizes=[],
    )
    row = ProductOut.model_validate(_business(db).products[0])
    fields = {name: getattr(row, name) for name in ProductOut.model_fields}
    fields["sale"] = sale
    ends_at = product_extra(SimpleNamespace(**fields))["sale"]["ends_at"]
    assert ends_at == "2027-01-05T00:00:00+02:00"


def test_a_failing_card_costs_only_its_own_facts(db, monkeypatch):
    def broken(_db, _producer):
        raise ValueError("a row the card cannot read")

    monkeypatch.setattr(chat.chat_business_extras, "from_card", broken)
    _business(db)
    context = chat._business_context(
        db, [{"role": "user", "content": "מה יש במאפיית מקור אחד?"}]
    )
    assert context is not None
    assert "לחם" in context.prompt


def test_an_expired_certificate_is_not_called_verified_in_the_answers_check():
    producer = SimpleNamespace(
        kashrut_verified_at=utc_now() - timedelta(days=400),
        kashrut_expires_at=utc_now() - timedelta(days=1),
    )
    assert "kashrut" not in faq_page_check.page_facts({}, producer)


# The Markdown twin of a business page (/he/<slug>.md) is the third reader. It
# is short and ends with a pointer to get_business, so a field may stay out of
# it, but only by name: a new field of the page fails here until someone decides.
LIB = Path(__file__).resolve().parents[1] / "frontend" / "lib"
TWIN_SOURCES = (
    "agent-twins.js",
    "business-twin-facts.js",
    "product-diet-keys.js",
    "product-price.js",
    "product-weekdays.js",
)
TWIN_LEFT_TO_GET_BUSINESS = {
    "BUSINESS": {
        "pictures, video and links": (
            "external_order_form images instagram logo_url reservation_url video"
        ),
        "follows from a line the twin has": (
            "availability_state delivers has_gluten_free_products "
            "has_lactose_free_products has_no_added_sugar_products "
            "has_vegan_products has_vegetarian_products offers_pickup "
            "opening_date vacation_until"
        ),
        "changes during the day, a stored copy would be wrong": (
            "has_listed_experience has_open_group_buy has_upcoming_event rescue_today"
        ),
        "detail kept to the full answer": (
            "avg_rating cert_badges cuisine_styles custom_request_lead_days "
            "established_year grass_fed in_season kashrut_dairy kashrut_supervision "
            "lactose_free_facility owner_bio partner_stores reservist_owned "
            "reviews_count sells_on_site takes_site_orders vegan_scope "
            "vegetarian_scope verification_tier"
        ),
    },
    "PRODUCT": {
        "detail kept to the full answer": (
            "ingredients min_order_qty multi_buy order_qty_step packaging_stamp "
            "qty_discounts source_producer storage_info"
        ),
    },
    "AREA": {},
    "PLACE": {"which place is the main one; all are listed": "is_primary"},
}


@pytest.mark.parametrize("kind", sorted(TWIN_LEFT_TO_GET_BUSINESS))
def test_every_field_an_agent_may_see_is_in_the_twin_or_left_out_by_name(kind):
    source = "".join((LIB / name).read_text("utf-8") for name in TWIN_SOURCES)
    source += (LIB / "next-delivery.js").read_text("utf-8") if kind == "AREA" else ""
    # Read through its one owner, lib/availability.js.
    source = source.replace("visitsByArrangement(", "by_arrangement (")
    shown = set(getattr(out, f"{kind}_FIELDS_SHOWN"))
    left = set(" ".join(TWIN_LEFT_TO_GET_BUSINESS[kind].values()).split())
    read = {f for f in shown if re.search(rf"\b{f}\b", source)}
    assert not shown - read - left, f"Nobody decided: {sorted(shown - read - left)}"
    assert not left & read, f"Left out, yet read: {sorted(left & read)}"
    assert not left - shown, (
        f"Left out, yet not shown to agents: {sorted(left - shown)}"
    )
