"""«מה הלקוחות מקבלים»: GET /producers/me/product-orders/customer-messages.

The messages a customer gets about an order, rendered from the same template
bodies the sender uses (whatsapp_template_bodies.META_BODIES and
product_order_copy.REVIEW_REQUEST_BODY), filled in with a sample order.

Discrimination: a placeholder left unfilled → the no-«{{» case goes red; a body
copied instead of read from META_BODIES → the source case goes red when the
body is patched; the real review link → the token case goes red; another
business's name → the name case goes red; no ownership check → the no-business
case goes 200.
"""

from app.models.product_orders import ProductOrder
from app.services import (
    product_order_copy,
    product_order_outbox,
    whatsapp_template_bodies,
)
from tests._test_order_messages__common import order_messages_on  # noqa: F401 — fixture
from tests._test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    Shop,
    flag_on,
)
from tests.conftest import auth_header, make_user

URL = "/producers/me/product-orders/customer-messages"


def test_the_owner_sees_every_message_in_order(client, db, flag_on):
    shop = Shop(db)
    res = client.get(URL, headers=shop.headers)
    assert res.status_code == 200
    assert res.headers["cache-control"] == "no-store"
    rows = res.json()["messages"]
    assert [(r["kind"], r["channel"]) for r in rows] == [
        ("received", "whatsapp"),  # MEH-4467: a buyer with no email on file
        ("received", "email"),  # MEH-4066
        ("confirmed", "whatsapp"),
        ("confirmed_email", "email"),  # MEH-4467
        ("day_before", "whatsapp"),
        ("day_of", "whatsapp"),  # MEH-4772
        ("ready", "whatsapp"),  # MEH-4113
        ("change_proposed", "whatsapp"),
        ("closed", "whatsapp"),
        # MEH-4345: ready_email / closed_email are a WhatsApp fallback, not listed
        ("review_request", "email"),
    ]


def test_every_message_is_filled_in_with_this_business(client, db, flag_on):
    shop = Shop(db)
    other = Shop(db)
    rows = client.get(URL, headers=shop.headers).json()["messages"]
    for row in rows:
        assert "{{" not in row["text"], row["kind"]
        assert shop.producer.name in row["text"], row["kind"]
        assert other.producer.name not in row["text"], row["kind"]


def test_the_sample_order_is_tomorrow_ten_to_twelve(client, db, flag_on):
    shop = Shop(db)
    rows = {r["kind"]: r["text"] for r in client.get(URL, headers=shop.headers).json()["messages"]}
    assert "בין השעות 10:00 ל-12:00" in rows["confirmed"]
    assert "120 ₪" in rows["confirmed"]
    assert "בין השעות 10:00 ל-12:00" in rows["day_before"]  # MEH-4343: v2


def test_the_confirmation_email_names_the_cancel_deadline(client, db, flag_on):
    # MEH-4467: the real email carries it, so the preview does too.
    shop = Shop(db)
    rows = {r["kind"]: r["text"] for r in client.get(URL, headers=shop.headers).json()["messages"]}
    assert "אפשר לבטל עד" in rows["confirmed_email"]


def test_the_text_comes_from_the_bodies_the_sender_uses(client, db, flag_on, monkeypatch):
    shop = Shop(db)
    patched = dict(whatsapp_template_bodies.META_BODIES)
    patched["product_order_closed_v1"] = "גוף חדש {{1}} {{2}}"
    monkeypatch.setattr(
        "app.services.product_order_customer_messages.META_BODIES", patched
    )
    rows = {r["kind"]: r["text"] for r in client.get(URL, headers=shop.headers).json()["messages"]}
    assert rows["closed"].startswith(f"גוף חדש {shop.producer.name} ")


def test_the_review_text_comes_from_the_body_the_email_uses(client, db, flag_on, monkeypatch):
    shop = Shop(db)
    monkeypatch.setattr(
        "app.services.product_order_copy.REVIEW_REQUEST_BODY", "מייל חדש {business_name} {link}"
    )
    rows = {r["kind"]: r["text"] for r in client.get(URL, headers=shop.headers).json()["messages"]}
    assert rows["review_request"].startswith(f"מייל חדש {shop.producer.name} ")


def test_the_email_sender_uses_that_same_review_body():
    # The sender takes every buyer text from here; a Hebrew order gets this file.
    assert product_order_outbox.buyer_words(ProductOrder()) is product_order_copy


def test_a_name_with_a_line_break_is_flattened_as_the_sender_does(client, db, flag_on):
    shop = Shop(db)
    shop.producer.name = "מאפיית\nהכפר"
    db.commit()
    rows = {r["kind"]: r["text"] for r in client.get(URL, headers=shop.headers).json()["messages"]}
    assert "מאפיית הכפר" in rows["confirmed"]
    assert "מאפיית\nהכפר" not in rows["confirmed"]


def test_the_review_link_carries_no_invite_token(client, db, flag_on):
    shop = Shop(db)
    rows = {r["kind"]: r["text"] for r in client.get(URL, headers=shop.headers).json()["messages"]}
    assert "לכתיבת ביקורת: " in rows["review_request"]
    assert "rt=" not in rows["review_request"]
    assert "?" not in rows["review_request"].split("לכתיבת ביקורת: ", 1)[1]


def test_a_business_account_with_no_business_gets_404(client, db, flag_on):
    user = make_user(db, role="producer", email="nobiz-msgs@example.com")
    user.is_producer = True
    db.commit()
    res = client.get(URL, headers=auth_header(user))
    assert res.status_code == 404


def test_a_buyer_account_is_refused(client, db, flag_on):
    user = make_user(db, email="buyer-msgs@example.com")
    res = client.get(URL, headers=auth_header(user))
    assert res.status_code == 403


def test_once_they_are_on_the_new_messages_are_listed(client, db, flag_on, order_messages_on):  # noqa: F811
    """MEH-4467: a changed order, a parcel, and a guest asked for a review."""
    new = {"late", "items_removed", "edited", "shipped"}
    shop = Shop(db, shipping_enabled=True, shipping_fee_agorot=0)
    rows = client.get(URL, headers=shop.headers).json()["messages"]
    texts = {r["kind"]: r["text"] for r in rows if r["channel"] == "whatsapp"}
    assert new | {"review_request"} <= set(texts)
    assert "יצאה לדרך" in texts["shipped"]
    # A business that sends no parcels does not see that one.
    rows = client.get(URL, headers=Shop(db).headers).json()["messages"]
    assert new & {r["kind"] for r in rows} == new - {"shipped"}


def test_off_none_of_them_is_listed(client, db, flag_on):
    shop = Shop(db, shipping_enabled=True, shipping_fee_agorot=0)
    rows = client.get(URL, headers=shop.headers).json()["messages"]
    kinds = {(r["kind"], r["channel"]) for r in rows}
    assert not {k for k, _ in kinds} & {"late", "items_removed", "edited", "shipped"}
    assert ("review_request", "whatsapp") not in kinds
