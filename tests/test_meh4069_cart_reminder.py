"""Refs MEH-4069: the server copy of a signed-in buyer's cart and the one
reminder email about a cart she left.

Who gets one (consent on, verified address, not blocked, quiet 3 h, under
48 h, never reminded, none to the account in the last week, kept on the
consent row so an order that deletes the cart does not reset it), what it says («פרסומת:» first, the items,
a `?cart=` link, a way out), when it does not leave (Shabbat, an order sent
since, the business stopped taking orders, nothing still orderable), and the
routes that write the cart, the consent and the unsubscribe.
"""

import re
import uuid
from datetime import datetime, time, timedelta

import pytest

from app.config import settings
from app.models.catalog import Product
from app.models.product_orders import (
    ProducerOrderSettings,
    ProducerOrderWindow,
    ProductOrder,
    ProductOrderNotification,
)
from app.models.saved_carts import (
    CART_REMINDER_CONSENT_VERSIONS,
    CART_REMINDER_STILL_HOLD,
    CartReminderConsent,
    CartReminderPastConsent,
    SavedCart,
)
from app.services import cart_reminder as svc
from app.services import email_link_token
from app.utils.clock import utc_now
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


def _consent_url(source):
    """The write the page sends: the key of the wording it shows."""
    return f"/users/me/cart-reminder?wording={CART_REMINDER_CONSENT_VERSIONS[source]}"


def _business(db, n_products=1, *, enabled=True):
    """A business that takes site orders, with n products on its menu
    (shape of tests/test_meh4000_site_orders_filter.py::_business)."""
    producer = make_producer(db, name=f"מאפיית הגבעה {uuid.uuid4().hex[:4]}")
    producer.offers_delivery = True
    producer.delivery_fee = 20
    producer.delivery_nationwide = True
    db.add(
        ProducerOrderSettings(
            producer_id=producer.id, enabled=enabled, business_id_number="512345679"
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
        assert "2 × לחם 0" in body
        assert f"/producer/{producer.id}?cart={str(products[0].id)}:2" in body
        assert "/unsubscribe/cart-reminders?token=" in body
        assert k["kind"] == "cart_reminder"
        assert (
            "/api/cart-reminders/unsubscribe/one-click?token="
            in k["headers"]["List-Unsubscribe"]
        )
        assert k["headers"]["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
        # «ליצירת קשר ולהסרה»: an answer reaches a mailbox someone reads.
        assert k["reply_to"].startswith("contact@")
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
        db.get(CartReminderConsent, user.id).last_reminded_at = (
            WEEKDAY_NOON - timedelta(days=2)
        )
        db.commit()
        b, pb = _business(db)
        _cart(db, user, b, pb)
        assert svc.send_due_reminders(db, now=WEEKDAY_NOON) == {}
        assert sent == []

    def test_two_carts_due_at_once_get_one_email(self, db, sent):
        user = _buyer(db)
        a, pa = _business(db)
        b, pb = _business(db)
        _cart(db, user, a, pa)
        _cart(db, user, b, pb)
        assert svc.send_due_reminders(db, now=WEEKDAY_NOON) == {"sent": 1, "taken": 1}
        assert len(sent) == 1

    def test_the_week_holds_after_an_order_deletes_the_reminded_cart(self, db, sent):
        """Reviewer finding 1: reminded Monday, ordered, new cart Tuesday."""
        user = _buyer(db)
        a, pa = _business(db)
        _cart(db, user, a, pa)
        assert svc.send_due_reminders(db, now=WEEKDAY_NOON) == {"sent": 1}
        svc.forget(db, user.id, a.id)  # the order was sent: the page clears it
        b, pb = _business(db)
        tomorrow = WEEKDAY_NOON + timedelta(days=1)
        row = _cart(db, user, b, pb)
        row.updated_at = tomorrow - timedelta(hours=4)
        db.commit()
        assert svc.send_due_reminders(db, now=tomorrow) == {}
        assert len(sent) == 1

    def test_a_failed_send_gives_the_cart_and_the_week_back(self, db, monkeypatch):
        user = _buyer(db)
        producer, products = _business(db)
        _cart(db, user, producer, products)
        answers = iter(["failed", "sent"])
        monkeypatch.setattr(svc, "send_email_result", lambda *a, **k: next(answers))
        assert svc.send_due_reminders(db, now=WEEKDAY_NOON) == {"failed": 1}
        db.expire_all()
        assert db.query(SavedCart).one().reminded_at is None
        # The claim and the release keep the buyer's own last change.
        assert db.query(SavedCart).one().updated_at == WEEKDAY_NOON - timedelta(hours=4)
        assert db.get(CartReminderConsent, user.id).last_reminded_at is None
        later = WEEKDAY_NOON + timedelta(hours=1)
        assert svc.send_due_reminders(db, now=later) == {"sent": 1}

    def test_blocked_account_no_email(self, db, sent):
        user = _buyer(db)
        user.is_blocked = True
        db.commit()
        producer, products = _business(db)
        _cart(db, user, producer, products)
        assert svc.send_due_reminders(db, now=WEEKDAY_NOON) == {}

    def test_a_test_account_is_marked_as_a_test_send(self, db, sent):
        user = _buyer(db)
        user.is_test = True
        db.commit()
        producer, products = _business(db)
        _cart(db, user, producer, products)
        svc.send_due_reminders(db, now=WEEKDAY_NOON)
        assert sent[0][3]["test_cause"] is True

    def test_an_order_sent_since_forgets_the_cart(self, db, sent, monkeypatch):
        user = _buyer(db)
        producer, products = _business(db)
        _cart(db, user, producer, products)
        monkeypatch.setattr(svc, "_ordered_since", lambda db, cart: True)
        assert svc.send_due_reminders(db, now=WEEKDAY_NOON) == {"ordered": 1}
        assert db.query(SavedCart).count() == 0
        assert sent == []

    @pytest.mark.parametrize(
        ("hours", "row_outcome", "expected"),
        [
            (2, "pending", "later"),  # still to go out today
            (13, "pending", "sent"),  # tomorrow's
            (-2, "skipped", "sent"),  # that email never left
        ],
    )
    def test_a_review_request_due_today_goes_first(  # noqa: PLR0913
        self, db, sent, hours, row_outcome, expected
    ):
        """One email that can wait a day (MEH-4069): «איך היה?» about an
        earlier order goes before the cart."""
        user = _buyer(db)
        producer, products = _business(db)
        cart = _cart(db, user, producer, products)
        order = ProductOrder(
            producer_id=producer.id,
            user_id=user.id,
            customer_name="דנה",
            customer_phone="972501234567",
            fulfilment="pickup",
            slot_start=WEEKDAY_NOON - timedelta(days=1),
            slot_end=WEEKDAY_NOON - timedelta(hours=23),
            estimated_total_agorot=2000,
            status="handed",
            source="site",
            created_at=cart.created_at - timedelta(days=2),
        )
        db.add(order)
        db.flush()
        db.add(
            ProductOrderNotification(
                order_id=order.id,
                kind="review_request",
                channel="email",
                outcome=row_outcome,
                send_after=WEEKDAY_NOON + timedelta(hours=hours),
            )
        )
        db.commit()
        assert svc.send_due_reminders(db, now=WEEKDAY_NOON) == {expected: 1}
        if expected == "later":
            assert sent == []

    @pytest.mark.parametrize(
        ("case", "outcome", "carts"),
        [
            ("signed in", "ordered", 0),
            # A phone match is a guess: no reminder, and her cart stays.
            ("signed out, her verified phone", "ordered", 1),
            ("signed out, her phone not verified", "sent", 1),
            ("signed out, another phone", "sent", 1),
            ("signed out, before the cart", "sent", 1),
            ("signed out, another business", "sent", 1),
            # The business typed the number: it proves nothing about her.
            ("written down by the business", "sent", 1),
        ],
    )
    def test_which_orders_hold_the_reminder_back(self, db, sent, case, outcome, carts):
        """The page clears the account's cart only for an order sent signed
        in, so a real order row is read here, not a stand-in."""
        user = _buyer(db)
        user.phone = "0501234567"
        if "not verified" not in case:
            user.phone_verified_at = WEEKDAY_NOON - timedelta(days=30)
        producer, products = _business(db)
        other, _ = _business(db)
        cart = _cart(db, user, producer, products)
        db.add(
            ProductOrder(
                producer_id=other.id if "another business" in case else producer.id,
                user_id=user.id if case == "signed in" else None,
                customer_name="דנה",
                customer_phone="972529876543"
                if "another phone" in case
                else "972501234567",
                fulfilment="pickup",
                slot_start=WEEKDAY_NOON + timedelta(days=1),
                slot_end=WEEKDAY_NOON + timedelta(days=1, hours=1),
                estimated_total_agorot=2000,
                status="pending",
                source="owner" if "by the business" in case else "site",
                created_at=cart.created_at
                + timedelta(hours=-1 if "before" in case else 1),
            )
        )
        db.commit()
        assert svc.send_due_reminders(db, now=WEEKDAY_NOON) == {outcome: 1}
        assert len(sent) == (1 if outcome == "sent" else 0)
        assert db.query(SavedCart).count() == carts

    def test_withdrawn_consent_no_email_and_carts_go(self, db, sent):
        user = _buyer(db)
        producer, products = _business(db)
        _cart(db, user, producer, products)
        svc.withdraw_consent(db, user.id)
        db.expire_all()
        assert db.query(SavedCart).count() == 0
        row = db.get(CartReminderConsent, user.id)
        assert row.withdrawn_at is not None  # the record of what she agreed to
        assert svc.has_consent(db, user.id) is False
        svc.give_consent(db, user.id, "order_sheet")
        db.expire_all()
        row = db.get(CartReminderConsent, user.id)
        assert row.withdrawn_at is None
        assert row.consent_version == CART_REMINDER_CONSENT_VERSIONS["order_sheet"]

    def test_a_consent_to_the_old_wording_is_asked_again(self, db, sent):
        """MEH-4467: until 24/12 the box said «מייל», not «פרסומת»."""
        user = _buyer(db)
        row = db.get(CartReminderConsent, user.id)
        row.consent_version = "2026-12-order-sheet-v2"
        db.commit()
        producer, products = _business(db)
        _cart(db, user, producer, products)
        assert svc.has_consent(db, user.id) is False
        assert svc.send_due_reminders(db, now=WEEKDAY_NOON) == {}
        svc.give_consent(db, user.id, "order_sheet")
        db.expire_all()
        assert svc.has_consent(db, user.id) is True
        # No reminder went out under the old one: nothing to prove.
        assert db.query(CartReminderPastConsent).count() == 0
        # The cart kept under the old wording may be stale: it goes, and only
        # one saved from now on is mailed.
        assert db.query(SavedCart).count() == 0
        _cart(db, user, producer, products)
        assert svc.send_due_reminders(db, now=WEEKDAY_NOON) == {"sent": 1}

    @pytest.mark.parametrize("wording", CART_REMINDER_STILL_HOLD)
    def test_a_consent_to_the_longer_words_still_holds(self, db, sent, wording):
        """27/12: the words were shortened and ask for the same thing."""
        user = _buyer(db)
        db.get(CartReminderConsent, user.id).consent_version = wording
        db.commit()
        producer, products = _business(db)
        _cart(db, user, producer, products)
        assert svc.send_due_reminders(db, now=WEEKDAY_NOON) == {"sent": 1}
        svc.give_consent(db, user.id, "order_sheet")
        db.expire_all()
        # What she saw is what stays on record.
        assert db.get(CartReminderConsent, user.id).consent_version == wording

    def test_the_consent_behind_a_sent_reminder_survives_a_new_one(self, db):
        user = _buyer(db)
        row = db.get(CartReminderConsent, user.id)
        given = row.created_at
        row.last_reminded_at = given
        db.commit()
        svc.withdraw_consent(db, user.id)
        db.expire_all()
        ended = db.get(CartReminderConsent, user.id).withdrawn_at
        svc.give_consent(db, user.id, "order_sheet")
        svc.give_consent(db, user.id, "order_sheet")  # a second tap adds nothing
        past = db.query(CartReminderPastConsent).one()
        assert (past.given_at, past.ended_at) == (given, ended)
        assert past.consent_version == CART_REMINDER_CONSENT_VERSIONS["settings"]
        # Off and on again with no reminder in between: nothing new to keep.
        svc.withdraw_consent(db, user.id)
        svc.give_consent(db, user.id)
        assert db.query(CartReminderPastConsent).count() == 1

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
            (1, "1 × לחם 0"),
            (3, "1 × לחם 0, 1 × לחם 1, 1 × לחם 2"),
            (5, "1 × לחם 0, 1 × לחם 1, 1 × לחם 2 ועוד 2"),
        ],
        ids=["one", "three", "many"],
    )
    def test_names_up_to_three(self, n, expected):
        lines = [(f"k{i}", f"1 × לחם {i}", 1) for i in range(n)]
        assert svc._items_text(lines) == expected

    def test_option_lines_go_in_the_link_and_a_broken_key_stays_out(self, db):
        # MEH-4467 (handover bug 11): a dish with add-ons is in the link too.
        producer, products = _business(db)
        opt = uuid.uuid4()
        key = f"{products[0].id}~~{opt}"
        link = svc.page_link(producer, [(key, "לחם", 1)])
        assert link.endswith(f"/producer/{producer.id}?cart={key}:1&from=cart-reminder")
        broken = f"{products[0].id}~{uuid.uuid4()}~opt"
        link = svc.page_link(producer, [(broken, "לחם", 1)])
        assert link.endswith(f"/producer/{producer.id}?from=cart-reminder")


class TestRoutes:
    def test_put_and_delete_cart(self, client, db):
        user = _buyer(db)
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

    def test_without_consent_nothing_is_kept(self, client, db):
        user = _buyer(db, consent=False)
        producer, products = _business(db)
        r = client.put(
            f"/users/me/saved-carts/{producer.id}",
            json={"picks": {str(products[0].id): 1}},
            headers=auth_header(user),
        )
        assert r.status_code == 204
        assert db.query(SavedCart).count() == 0

    @pytest.mark.parametrize("shape", ["pending", "not-taking-orders"])
    def test_put_for_a_business_not_open_to_orders_404(self, client, db, shape):
        user = _buyer(db)
        producer, products = _business(db, enabled=shape != "not-taking-orders")
        if shape == "pending":
            producer.status = "pending"
            db.commit()
        r = client.put(
            f"/users/me/saved-carts/{producer.id}",
            json={"picks": {str(products[0].id): 1}},
            headers=auth_header(user),
        )
        assert r.status_code == 404
        assert r.json()["detail"]["code"] == "saved_cart_business_closed"
        assert db.query(SavedCart).count() == 0

    def test_too_many_lines_422(self, client, db):
        user = _buyer(db)
        producer, _ = _business(db)
        picks = {str(uuid.uuid4()): 1 for _ in range(200)}
        r = client.put(
            f"/users/me/saved-carts/{producer.id}",
            json={"picks": picks},
            headers=auth_header(user),
        )
        assert r.status_code == 422

    def test_cap_409(self, client, db, monkeypatch):
        monkeypatch.setattr(svc, "MAX_SAVED_CARTS_PER_USER", 1)
        user = _buyer(db)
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
        assert r.json()["detail"]["code"] == "saved_carts_cap"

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
        assert client.put(_consent_url("settings"), headers=h).json() == {"on": True}
        assert db.query(CartReminderConsent).count() == 1
        assert client.delete("/users/me/cart-reminder", headers=h).json() == {
            "on": False
        }
        db.expire_all()
        assert db.get(CartReminderConsent, user.id).withdrawn_at is not None
        assert client.get("/users/me/cart-reminder", headers=h).json() == {"on": False}

    def test_consent_records_where_she_agreed(self, client, db):
        user = _buyer(db, consent=False)
        r = client.put(_consent_url("order_sheet"), headers=auth_header(user))
        assert r.json() == {"on": True}
        assert (
            db.get(CartReminderConsent, user.id).consent_version
            == CART_REMINDER_CONSENT_VERSIONS["order_sheet"]
        )

    def test_a_wording_she_did_not_see_is_not_recorded(self, client, db):
        # A tab opened before the wording changed sends the key it was built with.
        user = _buyer(db, consent=False)
        r = client.put(
            "/users/me/cart-reminder?wording=2026-12-order-sheet-v2",
            headers=auth_header(user),
        )
        assert r.status_code == 409
        assert r.json()["detail"]["code"] == "consent_wording_changed"
        assert (
            client.put("/users/me/cart-reminder", headers=auth_header(user)).status_code
            == 422
        )
        assert db.query(CartReminderConsent).count() == 0

    def test_consent_needs_verified_email(self, client, db):
        user = _buyer(db, consent=False, verified=False)
        r = client.put(_consent_url("settings"), headers=auth_header(user))
        assert r.status_code == 403
        assert db.query(CartReminderConsent).count() == 0

    def test_unsubscribe_by_token_and_one_click(self, client, db):
        user = _buyer(db)
        token = svc.reminder_unsubscribe_token(user.id)
        assert (
            client.post(
                "/cart-reminders/unsubscribe", json={"token": token}
            ).status_code
            == 200
        )
        db.expire_all()
        assert svc.has_consent(db, user.id) is False
        svc.give_consent(db, user.id)
        r = client.post(f"/cart-reminders/unsubscribe/one-click?token={token}")
        assert r.status_code == 200
        db.expire_all()
        assert svc.has_consent(db, user.id) is False

    def test_one_click_get_lands_on_the_page_and_changes_nothing(self, client, db):
        user = _buyer(db)
        token = svc.reminder_unsubscribe_token(user.id)
        r = client.get(
            f"/cart-reminders/unsubscribe/one-click?token={token}",
            follow_redirects=False,
        )
        assert r.status_code == 303
        assert "/unsubscribe/cart-reminders?token=" in r.headers["location"]
        assert svc.has_consent(db, user.id) is True

    def test_a_token_of_another_scope_400(self, client, db):
        user = _buyer(db)
        token = email_link_token.sign_link("weekly_summary_unsubscribe", str(user.id))
        r = client.post("/cart-reminders/unsubscribe", json={"token": token})
        assert r.status_code == 400
        assert svc.has_consent(db, user.id) is True

    def test_bad_token_400(self, client):
        r = client.post("/cart-reminders/unsubscribe", json={"token": "nope"})
        assert r.status_code == 400


@pytest.mark.parametrize(
    "until,outcome",
    [
        (None, "closed"),
        (timedelta(days=90), "closed"),
        (timedelta(days=3), "sent"),
        (timedelta(days=-1), "sent"),
    ],
    ids=["no-return-date", "no-date-to-order", "back-within-the-menu", "over"],
)
def test_a_vacation_holds_the_reminder_only_while_nothing_can_be_ordered(
    db, sent, until, outcome
):
    user = _buyer(db)
    producer, products = _business(db)
    _cart(db, user, producer, products)
    producer.availability_state = "on_vacation"
    producer.vacation_until = None if until is None else WEEKDAY_NOON.date() + until
    db.commit()
    assert svc.send_due_reminders(db, now=WEEKDAY_NOON) == {outcome: 1}
    assert len(sent) == (1 if outcome == "sent" else 0)
    # Held, not spent: the cart and her week are free for a later run.
    assert (db.query(SavedCart).one().reminded_at is None) is (outcome == "closed")


def test_a_held_cart_is_reminded_once_the_business_is_back(db, sent):
    user = _buyer(db)
    producer, products = _business(db)
    _cart(db, user, producer, products)
    producer.availability_state = "on_vacation"
    db.commit()
    assert svc.send_due_reminders(db, now=WEEKDAY_NOON) == {"closed": 1}
    producer.availability_state = "accepting_orders"
    db.commit()
    later = WEEKDAY_NOON + timedelta(hours=1)
    assert svc.send_due_reminders(db, now=later) == {"sent": 1}


def test_the_reminder_names_what_the_order_page_still_sells_and_no_price(
    client, db, sent
):
    """A sale and a sold-out line: the items are the page's, no sum is quoted."""
    user = _buyer(db)
    producer, products = _business(db, n_products=3)
    on_sale, gone, _ = products
    on_sale.sale_price_agorot = 1500
    on_sale.sale_started_at = utc_now() - timedelta(days=1)
    on_sale.sale_ends_at = utc_now() + timedelta(days=5)
    gone.in_stock = False
    db.commit()
    _cart(db, user, producer, products, qty=2)
    menu = client.get(f"/producers/{producer.id}/order-menu")
    assert menu.status_code == 200, menu.text
    rows = menu.json()["products"]
    sells = {row["name"] for row in rows if row["in_stock"]}
    assert len(sells) == 2
    assert svc.send_due_reminders(db, now=WEEKDAY_NOON) == {"sent": 1}
    _, subject, body, k = sent[0]
    assert set(re.findall(r"2 × (לחם \d)", body)) == sells
    assert "₪" not in subject + body + k["html"]
