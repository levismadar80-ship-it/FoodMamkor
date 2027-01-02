"""MEH-2572 (01/01/2027): the words «כשר» and «כשר למהדרין» in a product's name or
description are not shown while the business has no current certificate. The
stored text stays. The first texts are what a live page said on 01/01/2027."""

from __future__ import annotations

from datetime import timedelta
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from app.models import Product
from app.schemas.producer_out import ProducerAdminOut, ProducerOwnerOut
from app.services import chat_business_context
from app.services.kashrut_claim_words import (
    product_description,
    product_name,
    public_offer_name,
)
from app.services.product_order_menu_view import menu_product
from app.utils.clock import utc_now
from app.models.product_orders import ProductOrder, ProductOrderItem
from app.services import product_lead_days, product_order_views
from app.services.owner_tomorrow_email import _order_items_text
from app.services.product_order_facts import order_facts
from _test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    Shop,
    code_for,
    flag_on,
    sent,
    slot_of,
    valid_order_payload,
)
from conftest import make_producer

NAME = "חלבי איטלקי — קייטרינג כשר למהדרין לאירועים"
NAME_SHOWN = "חלבי איטלקי — קייטרינג לאירועים"
TEXT = "חלבי איטלקי בלבד. כשר למהדרין, מינימום 20 סועדים, מחולון לכל הארץ."
TEXT_SHOWN = "חלבי איטלקי בלבד. מינימום 20 סועדים, מחולון לכל הארץ."


@pytest.mark.parametrize(
    "name, shown",
    [
        (NAME, NAME_SHOWN),
        (
            "בשרי שולחן שוק — קייטרינג כשר למהדרין לאירועים",
            "בשרי שולחן שוק — קייטרינג לאירועים",
        ),
        ("עמדות מזון לאירועים — כשר למהדרין", "עמדות מזון לאירועים"),
        ("עמדות קינוחים לאירועים — כשר למהדרין", "עמדות קינוחים לאירועים"),
        ("עוגה (כשר לפסח)", "עוגה"),
        ("עוגה (כשר) גדולה", "עוגה גדולה"),
        ("חלה (500 גרם) כשרה", "חלה (500 גרם)"),
        ("כשר — עוגת שוקולד", "עוגת שוקולד"),
        ("לחם בהשגחת הרבנות", "לחם"),
        ("לחם, בהשגחת הרבנות, 500 גרם", "לחם, 500 גרם"),
        ("כשר", "מוצר"),
        ("עוגה (פרווה, כשר)", "עוגה (פרווה)"),
        ("חלה (כשר, 500 גרם)", "חלה (500 גרם)"),
        ("חלה טרייה וכשרה", "חלה טרייה"),
        ("עוגיות למהדרין", "עוגיות"),
        ('עוגיות כשל"פ', "עוגיות"),
        ("לחם עם תעודת כשרות", "לחם"),
        ("לחם בכשרות מהודרת", "לחם"),
        ("Glatt beef", "beef"),
        ("Kosher-style cake", "cake"),
        ("עוגת גבינה- כשרה", "עוגת גבינה"),
        ("עוגה: כשר", "עוגה"),
        ("עוגה כשרה/פרווה", "עוגה/פרווה"),
        ("מוצרי בד״ץ", "מוצר"),
        # A denial, and words that only look alike, stay.
        ("המבורגר לא כשר", "המבורגר לא כשר"),
        ("סדנת הכשרה", "סדנת הכשרה"),
        ("עוגת גבינה – פירורים", "עוגת גבינה – פירורים"),
    ],
)
def test_a_name_loses_only_the_claim(name, shown):
    assert product_name(name) == shown


@pytest.mark.parametrize(
    "text, shown",
    [
        (TEXT, TEXT_SHOWN),
        (
            "עמדות קינוחים כשר למהדרין: וופל בלגי, צ׳ורוס. מינימום 20.",
            "עמדות קינוחים: וופל בלגי, צ׳ורוס. מינימום 20.",
        ),
        ("עוגות, כשר", "עוגות"),
        ("המוצרים שלנו כשרים. מגיע קר.", "מגיע קר."),
        ("כשר למהדרין", None),
        ("לא כשר, טעים", "לא כשר, טעים"),
        ("האוכל אינו כשר: יש בו שרימפס.", "האוכל אינו כשר: יש בו שרימפס."),
        ("עוגה עם תפוחים: קינמון, אגוזים.", "עוגה עם תפוחים: קינמון, אגוזים."),
        ("אנחנו לא עסק כשר: יש שרימפס.", "אנחנו לא עסק כשר: יש שרימפס."),
        ("אין לנו תעודת כשרות: מטבח ביתי.", "אין לנו תעודת כשרות: מטבח ביתי."),
        ("הבשר אינו מוצר כשר: שרימפס.", "הבשר אינו מוצר כשר: שרימפס."),
        (None, None),
    ],
)
def test_a_description_keeps_the_facts_beside_the_claim(text, shown):
    assert product_description(text) == shown


def _business(db, *, verified=False, days=None):
    p = make_producer(db, name="קייטרינג לבדיקה")
    p.kashrut_verified_at = utc_now() if verified else None
    p.kashrut_expires_at = None if days is None else utc_now() + timedelta(days=days)
    product = Product(
        producer_id=p.id,
        name=NAME,
        description=TEXT,
        price_min=50,
        image_url="https://res.cloudinary.com/x/image/upload/a.jpg",
    )
    db.add(product)
    db.commit()
    p.top_product_id, p.top_product_name = product.id, NAME
    db.commit()
    db.refresh(p)
    return p, product


def _customer_reads(client, p, product):
    """Every place a customer meets the product's words, by its surface."""
    page = client.get(f"/producers/{p.id}").json()
    hits = client.get("/search", params={"q": "איטלקי"}).json()["products"]
    cards = client.get("/search/products", params={"q": "איטלקי"}).json()
    photos = client.get("/search/card-products").json()
    chat = chat_business_context._product(product)
    photo = next(r for r in photos if r["producer_id"] == str(p.id))
    return {
        "page": page["products"][0]["name"],
        "page text": page["products"][0]["description"],
        "top": page["top_product_name"],
        "hit": hits[0]["name"],
        "hit text": hits[0]["description"],
        "card": cards[0]["name"],
        "photo": photo["products"][0]["name"],
        "chat": chat["name"],
        "chat text": chat["description"],
        "order menu": menu_product(product)["name"],
    }


# never checked · lapsed yesterday
@pytest.mark.parametrize("state", [{}, {"verified": True, "days": -1}])
def test_no_customer_surface_says_it_without_a_certificate(client, db, state):
    p, product = _business(db, **state)
    for surface, text in _customer_reads(client, p, product).items():
        want = TEXT_SHOWN if surface.endswith("text") else NAME_SHOWN
        assert text == want, surface
    db.refresh(product)
    assert (product.name, product.description) == (NAME, TEXT)


def test_a_current_certificate_shows_it_everywhere(client, db):
    p, product = _business(db, verified=True, days=3)
    for surface, text in _customer_reads(client, p, product).items():
        assert text == (TEXT if surface.endswith("text") else NAME), surface


@pytest.mark.parametrize("model", [ProducerOwnerOut, ProducerAdminOut])
def test_the_forms_that_save_it_back_get_it_as_written(db, model):
    p, _ = _business(db)
    shown = model.model_validate(p).products[0]
    assert (shown.name, shown.description) == (NAME, TEXT)


def test_a_rescue_item_reads_the_same_way(db):
    p, _ = _business(db)
    offer = SimpleNamespace(item_name=NAME, location=SimpleNamespace(producer=p))
    assert public_offer_name(offer) == NAME_SHOWN
    offer.item_name = None  # a surprise bag has no name
    assert public_offer_name(offer) is None
    p.kashrut_verified_at = utc_now()
    offer.item_name = NAME
    assert public_offer_name(offer) == NAME


def _send_order(client, shop, sent, product):  # noqa: F811
    body = valid_order_payload(
        shop,
        slot_of(client, shop),
        code_for(client, shop, sent),
        items=[{"product_id": str(product.id), "qty": 1}],
    )
    return client.post("/product-orders", json=body)


def test_an_order_line_is_saved_as_written_and_the_buyer_reads_it_without_the_claim(
    client,
    db,
    flag_on,  # noqa: F811
    sent,  # noqa: F811
):
    shop = Shop(db)
    shop.bread.name = NAME
    db.commit()
    res = _send_order(client, shop, sent, shop.bread)
    assert res.status_code == 201, res.text
    assert db.query(ProductOrderItem).one().name == NAME
    order = db.query(ProductOrder).one()
    assert product_order_views.buyer_view(db, order)["items"][0]["name"] == NAME_SHOWN
    assert product_order_views.business_view(db, order)["items"][0]["name"] == NAME
    told = order_facts(order)
    assert NAME_SHOWN in told and NAME not in told
    assert NAME in _order_items_text(order)
    shop.producer.kashrut_verified_at = utc_now()
    db.commit()
    assert product_order_views.buyer_view(db, order)["items"][0]["name"] == NAME


def test_a_refusal_names_the_product_without_the_claim(
    client,
    db,
    flag_on,  # noqa: F811
    sent,  # noqa: F811
):
    shop = Shop(db)
    shop.bread.name, shop.bread.lead_days = NAME, 30
    db.commit()
    start = utc_now() + timedelta(days=1)
    with pytest.raises(HTTPException) as refused:
        product_lead_days.refuse_too_soon(db, [shop.bread.id], start, utc_now())
    assert refused.value.detail == product_lead_days.too_soon_detail(NAME_SHOWN, 30)
