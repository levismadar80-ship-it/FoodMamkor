"""MEH-4867: the customer's private thank-you for an order she received.

One tap, one email to the business, one line on its card; only on an order
that was handed over and came through the site. Never a public review.
"""

import uuid
from datetime import timedelta

import pytest

from app.services import product_order_copy as copy
from app.services import product_order_facts as facts
from app.services import product_order_outbox as outbox
from app.services import product_order_privacy
from tests import test_meh3263_order_route as route
from tests.conftest import auth_header, make_user
from tests.test_meh3180_buyer_answer import ended_order, read, ref, row_of
from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import Wire, owed

flag_on = route.flag_on
THANK = "/product-orders/status/thank"
EMAIL = ("buyer_thanks", "email")


def thank(client, order):
    return client.post(THANK, json=ref(order))


def test_one_tap_is_kept_and_owes_one_email(client, db, flag_on):
    shop = Shop(db)
    order = ended_order(db, shop, "handed")
    before = read(client, order)
    assert (before["can_thank"], before["thanked"]) == (True, False)
    first = thank(client, order)
    assert first.status_code == 200, first.text
    assert (first.json()["can_thank"], first.json()["thanked"]) == (False, True)
    assert first.headers["cache-control"] == "no-store"
    stamped = row_of(db, order).thanked_at
    assert stamped is not None

    assert thank(client, order).status_code == 200  # a second tap: no error
    assert row_of(db, order).thanked_at == stamped
    assert owed(db, order.id).count(EMAIL) == 1

    board = client.get("/producers/me/product-orders", headers=shop.headers).json()
    (card,) = [o for o in board["orders"] if o["id"] == str(order.id)]
    assert card["thanked_at"] is not None


@pytest.mark.parametrize(
    ("status", "over"),
    [
        ("pending", {}),
        ("confirmed", {}),
        ("ready", {}),
        ("cancelled", {}),
        ("no_show", {}),
        ("handed", {"source": "owner"}),  # the business wrote it in itself
    ],
)
def test_an_order_she_did_not_receive_through_the_site_is_refused(
    client, db, flag_on, status, over
):
    order = ended_order(db, Shop(db), status, **over)
    assert read(client, order)["can_thank"] is False
    res = thank(client, order)
    assert res.status_code == 409
    assert res.json()["detail"]["code"] == "order_thanks_closed"
    assert row_of(db, order).thanked_at is None
    assert EMAIL not in owed(db, order.id)


def test_a_wrong_token_thanks_nobody(client, db, flag_on):
    order = ended_order(db, Shop(db), "handed")
    res = client.post(THANK, json={"token": uuid.uuid4().hex * 2})
    assert res.status_code == 404
    assert row_of(db, order).thanked_at is None


def test_logged_in_only_her_own_order_is_thanked_by_id(client, db, flag_on):
    buyer = make_user(db, email="thanks-own@example.com")
    other = make_user(db, email="thanks-other@example.com")
    order = ended_order(db, Shop(db), "handed", user_id=buyer.id)
    body = {"order_id": str(order.id)}
    assert client.post(THANK, json=body).status_code == 404
    refused = client.post(THANK, json=body, headers=auth_header(other))
    assert refused.status_code == 404
    assert row_of(db, order).thanked_at is None
    res = client.post(THANK, json=body, headers=auth_header(buyer))
    assert res.status_code == 200, res.text
    assert row_of(db, order).thanked_at is not None


def test_the_business_reads_the_approved_words(client, db, flag_on, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    order = ended_order(
        db, shop, "handed", hours=72, customer_name="נועה כהן https://evil.example"
    )
    # Picked up a day late: the email names the day it was handed.
    order.handed_at = order.slot_end + timedelta(days=1)
    db.commit()
    assert thank(client, order).status_code == 200
    db.expire_all()  # the tap was another session's; the sweeper's reads fresh
    outbox.dispatch_due(db)
    (mail,) = [m for m in wire.mail if m[0] == shop.owner.email]
    subject, text = copy.ORDER_NEWS["buyer_thanks"]["order"]
    assert mail[1] == f"{shop.producer.name}: {subject}"
    assert mail[2] == text.format(
        customer="נועה כהן",
        day=outbox._day(row_of(db, order).handed_at),
        link=facts.business_link(),
    )


def test_deleting_the_account_clears_it(client, db, flag_on):
    order = ended_order(db, Shop(db), "handed")
    assert thank(client, order).status_code == 200
    row = row_of(db, order)
    product_order_privacy.erase_buyer_details(row)
    assert row.thanked_at is None


def test_a_thank_you_erased_before_the_send_is_not_emailed(
    client, db, flag_on, monkeypatch
):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    order = ended_order(db, shop, "handed")
    assert thank(client, order).status_code == 200
    product_order_privacy.erase_buyer_details(row_of(db, order))
    db.commit()
    outbox.dispatch_due(db)
    assert [m for m in wire.mail if m[0] == shop.owner.email] == []
