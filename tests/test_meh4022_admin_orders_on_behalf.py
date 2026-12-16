"""
Module:   test_meh4022_admin_orders_on_behalf
Purpose:  An admin switches a business's site orders on for it, with the
          owner's consent ticked: the switch, the pickup week and the priced
          products land in one save, and the public order menu then opens.
Touches:  producer_order_settings / producer_order_windows / products /
          admin_audit_log rows through the real routes.
Related:  backend/app/routers/admin_order_on_behalf.py
History:  MEH-4022 (creation)

Behaviour only (testing.md MEH-3531): each case calls the route and asserts
what came back or what is in the database afterwards.
"""

import uuid
from datetime import time

import pytest

import app.routers.product_orders as orders_module
from app.models.admin_ops import AdminAuditLog
from app.models.models import Product
from app.models.product_orders import ProducerOrderSettings, ProducerOrderWindow
from conftest import add_main_address, auth_header, make_producer, make_user

SUN_TO_THU = [
    {"weekday": d, "start_time": "09:00", "end_time": "20:00", "fulfilment": "pickup"}
    for d in range(5)
]


@pytest.fixture
def flag_on(monkeypatch):
    monkeypatch.setattr(orders_module, "product_orders_enabled", lambda: True)


def _admin(db):
    return make_user(db, role="admin", email=f"a{uuid.uuid4().hex[:8]}@example.com")


def _shop(db, *, business_id: str | None = "512345678", priced=2, unpriced=1):
    producer = make_producer(db, name=f"עוגות {uuid.uuid4().hex[:6]}")
    if business_id is not None:
        db.add(ProducerOrderSettings(producer_id=producer.id, business_id_number=business_id))
    for i in range(priced):
        # Closed on purpose: a new product is orderable by default (catalog.py
        # is_orderable server_default true), so a closed one is what the
        # owner switched off, and what the admin's «open» has to undo.
        db.add(Product(producer_id=producer.id, name=f"עוגה {i}", price_min=100 + i, is_orderable=False))
    for i in range(unpriced):
        db.add(Product(producer_id=producer.id, name=f"סדנה {i}", is_orderable=False))
    add_main_address(db, producer, commit=False)  # MEH-4561: where pickup happens
    db.commit()
    return producer


def _put(client, producer, admin, **body):
    payload = {"enabled": True, "owner_consent": True, **body}
    return client.put(
        f"/admin/producers/{producer.id}/orders-on-behalf",
        json=payload,
        headers=auth_header(admin),
    )


def _orderable(db, producer) -> dict[str, bool]:
    db.expire_all()
    rows = db.query(Product).filter(Product.producer_id == producer.id).all()
    return {p.name: bool(p.is_orderable) for p in rows}


class TestTurnOn:
    def test_one_save_opens_the_public_order_menu(self, client, db, flag_on):
        producer = _shop(db)
        admin = _admin(db)
        assert client.get(f"/producers/{producer.id}/order-menu").status_code == 404

        resp = _put(client, producer, admin, week={"windows": SUN_TO_THU}, open_priced_products=True)

        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["enabled"] is True
        assert [w["weekday"] for w in body["windows"]] == [0, 1, 2, 3, 4]
        assert (body["priced_products"], body["unpriced_products"], body["open_products"]) == (2, 1, 2)
        menu = client.get(f"/producers/{producer.id}/order-menu")
        assert menu.status_code == 200, menu.text
        assert sorted(p["name"] for p in menu.json()["products"]) == ["עוגה 0", "עוגה 1"]
        assert menu.json()["slots"], "Sun–Thu pickup windows must offer slots"

    def test_a_product_without_a_price_stays_closed(self, client, db, flag_on):
        producer = _shop(db, priced=1, unpriced=2)

        _put(client, producer, _admin(db), open_priced_products=True)

        assert _orderable(db, producer) == {"עוגה 0": True, "סדנה 0": False, "סדנה 1": False}

    def test_a_draft_is_not_opened(self, client, db, flag_on):
        producer = _shop(db, priced=1, unpriced=0)
        db.add(Product(producer_id=producer.id, name="טיוטה", price_min=50, is_draft=True, is_orderable=False))
        db.commit()

        resp = _put(client, producer, _admin(db), open_priced_products=True)

        assert resp.json()["open_products"] == 1
        assert _orderable(db, producer)["טיוטה"] is False

    def test_without_open_priced_products_no_product_changes(self, client, db, flag_on):
        producer = _shop(db)

        _put(client, producer, _admin(db))

        assert set(_orderable(db, producer).values()) == {False}

    def test_week_left_out_keeps_the_saved_week(self, client, db, flag_on):
        producer = _shop(db)
        admin = _admin(db)
        _put(client, producer, admin, week={"windows": SUN_TO_THU[:1]})

        resp = _put(client, producer, admin, enabled=False)

        assert [w["weekday"] for w in resp.json()["windows"]] == [0]
        assert resp.json()["enabled"] is False

    def test_week_replaces_the_whole_week(self, client, db, flag_on):
        producer = _shop(db)
        admin = _admin(db)
        _put(client, producer, admin, week={"windows": SUN_TO_THU})

        _put(client, producer, admin, week={"windows": SUN_TO_THU[2:3]})

        rows = db.query(ProducerOrderWindow).filter(ProducerOrderWindow.producer_id == producer.id).all()
        assert [r.weekday for r in rows] == [2]


class TestRefusals:
    def test_no_business_number_is_409_and_writes_nothing(self, client, db, flag_on):
        producer = _shop(db, business_id=None)

        resp = _put(client, producer, _admin(db), week={"windows": SUN_TO_THU}, open_priced_products=True)

        assert resp.status_code == 409
        assert "מספר עוסק" in resp.json()["detail"]["message"]
        assert set(_orderable(db, producer).values()) == {False}
        assert db.query(ProducerOrderWindow).filter(ProducerOrderWindow.producer_id == producer.id).count() == 0
        assert db.query(ProducerOrderSettings).filter(ProducerOrderSettings.producer_id == producer.id).count() == 0

    def test_saved_settings_without_a_number_is_409_and_keeps_week_and_products(self, client, db, flag_on):
        # The owner saved the form once but never typed her number.
        producer = _shop(db, business_id=None)
        db.add(ProducerOrderSettings(producer_id=producer.id, enabled=False, business_id_number=None))
        db.add(ProducerOrderWindow(producer_id=producer.id, weekday=5, start_time=time(8), end_time=time(12), fulfilment="delivery"))
        db.commit()

        resp = _put(client, producer, _admin(db), week={"windows": SUN_TO_THU}, open_priced_products=True)

        assert resp.status_code == 409
        db.expire_all()
        rows = db.query(ProducerOrderWindow).filter(ProducerOrderWindow.producer_id == producer.id).all()
        assert [(r.weekday, r.fulfilment) for r in rows] == [(5, "delivery")]
        assert set(_orderable(db, producer).values()) == {False}
        assert db.get(ProducerOrderSettings, producer.id).enabled is False

    def test_an_overlapping_week_is_422_and_writes_nothing(self, client, db, flag_on):
        producer = _shop(db)
        clash = [
            {"weekday": 0, "start_time": "09:00", "end_time": "12:00", "fulfilment": "pickup"},
            {"weekday": 0, "start_time": "11:00", "end_time": "14:00", "fulfilment": "pickup"},
        ]

        resp = _put(client, producer, _admin(db), week={"windows": clash}, open_priced_products=True)

        assert resp.status_code == 422
        db.expire_all()
        assert db.get(ProducerOrderSettings, producer.id).enabled is False
        assert set(_orderable(db, producer).values()) == {False}

    @pytest.mark.parametrize("consent", [False, None, "yes"])
    def test_consent_must_be_true(self, client, db, flag_on, consent):
        producer = _shop(db)
        body = {"enabled": True, "owner_consent": consent}
        if consent is None:
            del body["owner_consent"]

        resp = client.put(
            f"/admin/producers/{producer.id}/orders-on-behalf",
            json=body,
            headers=auth_header(_admin(db)),
        )

        assert resp.status_code == 422
        db.expire_all()
        assert db.get(ProducerOrderSettings, producer.id).enabled is False

    def test_the_owner_and_a_consumer_are_refused(self, client, db, flag_on):
        producer = _shop(db)
        owner = make_user(db, role="producer", email=f"o{uuid.uuid4().hex[:8]}@example.com")
        owner.producer_id = producer.id
        consumer = make_user(db, role="consumer", email=f"c{uuid.uuid4().hex[:8]}@example.com")
        db.commit()

        for user in (owner, consumer):
            assert _put(client, producer, user).status_code == 403
            got = client.get(f"/admin/producers/{producer.id}/orders-on-behalf", headers=auth_header(user))
            assert got.status_code == 403

    def test_unknown_business_is_404(self, client, db, flag_on):
        resp = _put(client, type("P", (), {"id": uuid.uuid4()}), _admin(db))
        assert resp.status_code == 404

    def test_404_while_site_orders_are_off(self, client, db):
        producer = _shop(db)
        admin = _admin(db)
        assert _put(client, producer, admin).status_code == 404
        got = client.get(f"/admin/producers/{producer.id}/orders-on-behalf", headers=auth_header(admin))
        assert got.status_code == 404


class TestRecord:
    def test_the_audit_row_holds_the_consent(self, client, db, flag_on):
        producer = _shop(db)
        admin = _admin(db)

        _put(client, producer, admin, open_priced_products=True)

        rows = [
            r
            for r in db.query(AdminAuditLog).all()
            if r.action.startswith("PUT /admin/producers/{producer_id}/orders-on-behalf")
        ]
        assert len(rows) == 1
        assert rows[0].actor_id == admin.id
        assert rows[0].target_id == str(producer.id)
        assert rows[0].details == {
            "after": {
                "owner_consent": True,
                "enabled": True,
                "opened_products": 2,
                "business_id_set": False,
            }
        }

    def test_get_reads_the_state_and_creates_no_row(self, client, db, flag_on):
        producer = _shop(db, business_id=None, priced=0, unpriced=0)

        resp = client.get(
            f"/admin/producers/{producer.id}/orders-on-behalf", headers=auth_header(_admin(db))
        )

        assert resp.status_code == 200
        assert resp.json() == {
            "enabled": False,
            "has_business_id_number": False,
            "windows": [],
            "priced_products": 0,
            "unpriced_products": 0,
            "open_products": 0,
        }
        assert db.query(ProducerOrderSettings).filter(ProducerOrderSettings.producer_id == producer.id).count() == 0
