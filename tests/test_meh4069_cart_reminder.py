"""Refs MEH-4069: the server copy of a signed-in buyer's cart and the one
reminder email about a cart she left.

Who gets one (consent row, verified address, quiet 3 h, under 48 h, never
reminded, none in the last week), what it says («פרסומת:» first, the items,
a `?cart=` link, a way out), when it does not leave (Shabbat, an order sent
since, the business stopped taking orders, nothing still orderable), and the
routes that write the cart, the consent and the unsubscribe.
"""

import uuid
from datetime import datetime, time, timedelta

import pytest

from app.config import settings
from app.models.catalog import Product
from app.models.product_orders import (
    ProducerOrderSettings,
    ProducerOrderWindow,
)
from app.models.saved_carts import CartReminderConsent, SavedCart
from app.services import cart_reminder as svc
from tests.conftest import auth_header, make_producer, make_user

# Tuesday 05/01/2027 12:00 Israel = 10:00 UTC; Saturday 02/01/2027 12:00 Israel.
WEEKDAY_NOON = datetime(2027, 1, 5, 10, 0)
SHABBAT_NOON = datetime(2027, 1, 2, 10, 0)


@pytest.fixture(autouse=True)
def _orders_on(monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)


@pytest.fixture
def sent(monkeypatch):
    out = []

    def fake(to, subject, body, **k):
        out.append((to, subject, body, k))
        return "sent"

    monkeypatch.setattr(svc, "send_email_result", fake)
    return out


def _business(db, n_products=1, *, enabled=True):
    """A business that takes site orders, with n products on its menu
    (shape of tests/test_meh4000_site_orders_filter.py::_business)."""
    producer = make_producer(db, name=f"מאפיית הגבעה {uuid.uuid4().hex[:4]}")
    producer.offers_delivery = True
    producer.delivery_fee = 20
    producer.delivery_nationwide = True
    db.add(
        ProducerOrderSettings(
            producer_id=producer.id, enabled=enabled, business_id_number="512345678"
        )
    )
    db.add(
        ProducerOrderWindow(
            producer_id=producer.id,
            weekday=0,
            start_time=time(10, 0),
            end_time=time(12, 0),
            fulfilment="delivery",
        )
    )
    products = [
        Product(producer_id=producer.id, name=f"לחם {i}", price_min=20)
        for i in range(n_products)
    ]
    db.add_all(products)
    db.commit()
    return producer, products


def _cart(db, user, producer, products, *, age=timedelta(hours=4), qty=1, **kw):  # noqa: PLR0913
    row = SavedCart(
        user_id=user.id,
        producer_id=producer.id,
        picks={str(p.id): qty for p in products},
        created_at=WEEKDAY_NOON - age - timedelta(minutes=30),
        updated_at=WEEKDAY_NOON - age,
        reminded_at=kw.get("reminded_at"),
    )
    db.add(row)
    db.commit()
    return row


def _buyer(db, *, consent=True, verified=True):
    user = make_user(
        db, email=f"b{uuid.uuid4().hex[:6]}@example.com", email_verified=verified
    )
    if consent:
        svc.give_consent(db, user.id)
    return user


class TestWhoIsDue:
    def test_sends_one_with_the_advertising_prefix_link_and_way_out(self, db, sent):
        user = _buyer(db)
        producer, products = _business(db)
        _cart(db, user, producer, products, qty=2)
        counters = svc.send_due_reminders(db, now=WEEKDAY_NOON)
        assert counters == {"sent": 1}
        to, subject, body, k = sent[0]
        assert to == user.email
        assert subject.startswith("פרסומת: ")
        assert producer.name in subject
        assert "לחם 0 ×2" in body
        assert f"/producer/{producer.id}?cart={str(products[0].id)}:2" in body
        assert "/unsubscribe/cart-reminders?token=" in body
        # s. 30A: the advertiser and a way to refuse by email, not only the link.
        assert "נשלח מאת מהמקור" in body
        assert k["kind"] == "cart_reminder"
        assert (
            "/api/cart-reminders/unsubscribe/one-click?token="
            in k["headers"]["List-Unsubscribe"]
        )
        assert k["headers"]["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
        assert db.query(SavedCart).one().reminded_at == WEEKDAY_NOON

    def test_a_second_run_sends_nothing(self, db, sent):
        user = _buyer(db)
        producer, products = _business(db)
        _cart(db, user, producer, products)
        svc.send_due_reminders(db, now=WEEKDAY_NOON)
        assert svc.send_due_reminders(db, now=WEEKDAY_NOON + timedelta(hours=1)) == {}
        assert len(sent) == 1

    @pytest.mark.parametrize(
        "age", [timedelta(hours=2), timedelta(hours=49)], ids=["too-fresh", "too-old"]
    )
    def test_only_between_three_hours_and_two_days(self, db, sent, age):
        user = _buyer(db)
        producer, products = _business(db)
        _cart(db, user, producer, products, age=age)
        assert svc.send_due_reminders(db, now=WEEKDAY_NOON) == {}
        assert sent == []

    def test_no_consent_no_email(self, db, sent):
        user = _buyer(db, consent=False)
        producer, products = _business(db)
        _cart(db, user, producer, products)
        assert svc.send_due_reminders(db, now=WEEKDAY_NOON) == {}

    def test_unverified_address_no_email(self, db, sent):
        user = _buyer(db, verified=False)
        producer, products = _business(db)
        _cart(db, user, producer, products)
        assert svc.send_due_reminders(db, now=WEEKDAY_NOON) == {}

    def test_nothing_on_shabbat(self, db, sent):
        user = _buyer(db)
        producer, products = _business(db)
        row = _cart(db, user, producer, products)
        row.updated_at = SHABBAT_NOON - timedelta(hours=4)
        db.commit()
        assert svc.send_due_reminders(db, now=SHABBAT_NOON) == {"rest": 1}
        assert sent == []

    def test_one_per_account_per_week(self, db, sent):
        user = _buyer(db)
        a, pa = _business(db)
        b, pb = _business(db)
        _cart(
            db,
            user,
            a,
            pa,
            reminded_at=WEEKDAY_NOON - timedelta(days=2),
            age=timedelta(hours=30),
        )
        _cart(db, user, b, pb)
        assert svc.send_due_reminders(db, now=WEEKDAY_NOON) == {"lately": 1}
        assert sent == []

    def test_business_that_stopped_taking_orders(self, db, sent):
        user = _buyer(db)
        producer, products = _business(db, enabled=False)
        _cart(db, user, producer, products)
        assert svc.send_due_reminders(db, now=WEEKDAY_NOON) == {"closed": 1}

    def test_nothing_left_on_the_menu(self, db, sent):
        user = _buyer(db)
        producer, _ = _business(db)
        gone = Product(
            producer_id=producer.id, name="נמחק", price_min=20, is_draft=True
        )
        db.add(gone)
        db.commit()
        _cart(db, user, producer, [gone])
        assert svc.send_due_reminders(db, now=WEEKDAY_NOON) == {"empty": 1}


class TestItemsLine:
    @pytest.mark.parametrize(
        ("n", "expected"),
        [
            (1, "לחם 0"),
            (3, "לחם 0, לחם 1, לחם 2"),
            (5, "לחם 0, לחם 1, לחם 2 ועוד 2"),
        ],
        ids=["one", "three", "many"],
    )
    def test_names_up_to_three(self, n, expected):
        lines = [(f"k{i}", f"לחם {i}", 1) for i in range(n)]
        assert svc._items_text(lines) == expected

    def test_option_lines_stay_out_of_the_link(self, db):
        producer, products = _business(db)
        key = f"{products[0].id}~{uuid.uuid4()}~opt"
        link = svc.page_link(producer, [(key, "לחם", 1)])
        assert link.endswith(f"/producer/{producer.id}")


class TestRoutes:
    def test_put_and_delete_cart(self, client, db):
        user = _buyer(db, consent=False)
        producer, products = _business(db)
        h = auth_header(user)
        url = f"/users/me/saved-carts/{producer.id}"
        r = client.put(url, json={"picks": {str(products[0].id): 2}}, headers=h)
        assert r.status_code == 204
        assert db.query(SavedCart).one().picks == {str(products[0].id): 2}
        assert client.delete(url, headers=h).status_code == 204
        db.expire_all()
        assert db.query(SavedCart).count() == 0

    def test_put_unknown_business_404(self, client, db):
        user = _buyer(db, consent=False)
        r = client.put(
            f"/users/me/saved-carts/{uuid.uuid4()}",
            json={"picks": {str(uuid.uuid4()): 1}},
            headers=auth_header(user),
        )
        assert r.status_code == 404

    def test_cap_409(self, client, db, monkeypatch):
        monkeypatch.setattr(svc, "MAX_SAVED_CARTS_PER_USER", 1)
        user = _buyer(db, consent=False)
        a, pa = _business(db)
        b, pb = _business(db)
        h = auth_header(user)
        assert (
            client.put(
                f"/users/me/saved-carts/{a.id}",
                json={"picks": {str(pa[0].id): 1}},
                headers=h,
            ).status_code
            == 204
        )
        r = client.put(
            f"/users/me/saved-carts/{b.id}",
            json={"picks": {str(pb[0].id): 1}},
            headers=h,
        )
        assert r.status_code == 409

    def test_cart_needs_login(self, client, db):
        producer, products = _business(db)
        r = client.put(
            f"/users/me/saved-carts/{producer.id}",
            json={"picks": {str(products[0].id): 1}},
        )
        assert r.status_code == 401

    def test_consent_on_and_off(self, client, db):
        user = _buyer(db, consent=False)
        h = auth_header(user)
        assert client.get("/users/me/cart-reminder", headers=h).json() == {"on": False}
        assert client.put("/users/me/cart-reminder", headers=h).json() == {"on": True}
        assert db.query(CartReminderConsent).count() == 1
        assert client.delete("/users/me/cart-reminder", headers=h).json() == {
            "on": False
        }
        db.expire_all()
        assert db.query(CartReminderConsent).count() == 0

    def test_consent_needs_verified_email(self, client, db):
        user = _buyer(db, consent=False, verified=False)
        r = client.put("/users/me/cart-reminder", headers=auth_header(user))
        assert r.status_code == 403
        assert db.query(CartReminderConsent).count() == 0

    def test_unsubscribe_by_token_and_one_click(self, client, db):
        user = _buyer(db)
        token = svc.reminder_stop_token(user.id)
        assert (
            client.post(
                "/cart-reminders/unsubscribe", json={"token": token}
            ).status_code
            == 200
        )
        db.expire_all()
        assert db.query(CartReminderConsent).count() == 0
        svc.give_consent(db, user.id)
        r = client.post(f"/cart-reminders/unsubscribe/one-click?token={token}")
        assert r.status_code == 200
        db.expire_all()
        assert db.query(CartReminderConsent).count() == 0

    def test_bad_token_400(self, client):
        r = client.post("/cart-reminders/unsubscribe", json={"token": "nope"})
        assert r.status_code == 400
