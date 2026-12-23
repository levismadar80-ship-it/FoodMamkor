"""A business hidden with «עסק בדיקה» takes a real order from an admin only
(Sapir's card, 23/12/2026, refs MEH-4467): the live site can be checked end to
end, while no customer can see the business or order from it.
"""

import uuid

import pytest

from app.config import settings
from app.models.product_orders import ProductOrder
from app.services import product_order_outbox as outbox
from tests import test_meh3263_order_route as route
from tests.conftest import auth_header, make_user
from tests.test_meh3263_order_route import PHONE, Shop, valid_order_payload
from tests.test_meh3296_order_notifications import Wire, due_order, owe_now

sent = route.sent


@pytest.fixture
def flag_on(monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)


def _user(db, role):
    return make_user(db, role=role, email=f"{role}{uuid.uuid4().hex[:8]}@example.com")


@pytest.fixture
def shop(db):
    shop = Shop(db)
    shop.producer.is_test = True
    shop.producer.slug = f"test-{uuid.uuid4().hex[:8]}"
    db.commit()
    return shop


def _quote(client, shop, headers):
    return client.post(
        "/product-orders/quote",
        json={
            "producer_id": shop.id,
            "items": [{"product_id": str(shop.bread.id), "qty": 2}],
            "fulfilment": "pickup",
        },
        headers=headers,
    )


def test_an_admin_orders_from_a_hidden_test_business(client, db, flag_on, sent, shop):
    headers = auth_header(_user(db, "admin"))
    page = client.get(f"/producers/{shop.id}", headers=headers)
    assert page.json()["takes_site_orders"] is True
    menu = client.get(f"/producers/{shop.id}/order-menu", headers=headers)
    assert menu.status_code == 200, menu.text
    pickup = [s for s in menu.json()["slots"] if s["fulfilment"] == "pickup"]
    assert _quote(client, shop, headers).json()["total_agorot"] == 5600
    code = client.post(
        "/product-orders/phone-code",
        json={"producer_id": shop.id, "phone": PHONE},
        headers=headers,
    )
    assert code.status_code == 200, code.text
    body = valid_order_payload(shop, pickup[1]["start"], sent[-1][1])
    # The control: the very same body is refused to a guest.
    assert client.post("/product-orders", json=body).status_code == 404
    res = client.post("/product-orders", json=body, headers=headers)
    assert res.status_code == 201, res.text
    assert db.query(ProductOrder).filter_by(producer_id=shop.producer.id).count() == 1


@pytest.mark.parametrize("who", ["guest", "consumer", "producer", "its_owner"])
def test_nobody_else_can(client, db, flag_on, sent, shop, who):
    if who == "guest":
        headers = {}
    elif who == "its_owner":
        headers = shop.headers
    else:
        headers = auth_header(_user(db, who))
    assert (
        client.get(f"/producers/{shop.id}/order-menu", headers=headers).status_code
        == 404
    )
    assert _quote(client, shop, headers).status_code == 404
    code = client.post(
        "/product-orders/phone-code",
        json={"producer_id": shop.id, "phone": PHONE},
        headers=headers,
    )
    assert code.status_code == 404 and sent == []
    # The page the public opens says "no orders", and the lists leave it out.
    page = client.get(f"/producers/by-slug/{shop.producer.slug}", headers=headers)
    assert page.status_code == 200 and page.json()["takes_site_orders"] is False
    assert shop.producer.name not in client.get("/producers", headers=headers).text


@pytest.mark.parametrize("status", ["draft", "pending", "rejected"])
def test_an_admin_cannot_order_before_the_business_is_approved(
    client, db, flag_on, shop, status
):
    shop.producer.status = status
    db.commit()
    res = client.get(
        f"/producers/{shop.id}/order-menu", headers=auth_header(_user(db, "admin"))
    )
    assert res.status_code == 404


@pytest.mark.parametrize(("role", "dropped"), [("admin", False), ("consumer", True)])
def test_the_messages_of_an_admins_test_order_go_out(
    db, monkeypatch, shop, role, dropped
):
    wire = Wire(monkeypatch)
    order = due_order(db, shop, user_id=_user(db, role).id)
    owe_now(db, order, "new_order", "email")
    outbox.dispatch_due(db)
    assert [m[3] for m in wire.mail] == [dropped]


def test_a_test_account_as_owner_still_gets_no_message(db, monkeypatch, shop):
    wire = Wire(monkeypatch)
    shop.owner.is_test = True
    order = due_order(db, shop, user_id=_user(db, "admin").id)
    owe_now(db, order, "new_order", "email")
    outbox.dispatch_due(db)
    assert [m[3] for m in wire.mail] == [True]
