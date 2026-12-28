"""Bugs that open-source shops shipped, held here by a test (MEH-4467, 26/12/2026).

Each of these already worked on our side, but nothing would have failed had it
stopped: the list came from the public trackers of Open Food Network and
WooCommerce and from lists of common bugs. The comparison itself is in the
project's Drive (MEH-4467).
"""

import re
import threading
import time
from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy.orm import Query

import test_meh3933_order_repeats as repeats
from _test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    OTHER_PHONE,
    PHONE,
    Shop,
    code_for,
    flag_on,
    sent,
    slot_of,
    stored_order,
    valid_order_payload,
)
from app.database import SessionLocal
from app.models.models import GroupBuyCommit, Product, ProducerReview
from app.models.product_orders import ProducerOrderSettings, ProductOrderItem
from app.schemas.product_order_buy import OrderCreateIn
from app.services import one_time_secret
from app.services import product_daily_stock as ds
from app.services import product_order_create as create_module
from app.services import product_order_repeat as rep
from app.services import product_order_slots as slots
from app.services.email_layout import text_to_html
from app.utils.clock import ISRAEL_TZ, utc_now
from app.utils.phone import canonical_il_msisdn
from test_daily_stock import _booked, _line
from test_group_buys_api import _make_group_buy, _producer_user
from test_meh3933_order_repeats import _a_buyer  # noqa: F401 — fixture
from test_reviews import _contact_click
from tests.conftest import auth_header, make_producer, make_user

# --- two buyers, one unit ----------------------------------------------------


def _two_at_once(client, shop, sent, monkeypatch):
    """Both buyers have counted what is left before either order is written."""
    shop.bread.daily_limit = 1
    slot = slot_of(client, shop)
    orders = []
    for phone in (PHONE, OTHER_PHONE):
        code = code_for(client, shop, sent, phone)
        payload = valid_order_payload(
            shop, slot, code, phone=phone, items=[_line(shop.bread)]
        )
        orders.append(OrderCreateIn(**payload))

    counted = ds.booked

    def slow_count(*args, **kwargs):
        answer = counted(*args, **kwargs)
        time.sleep(0.5)
        return answer

    monkeypatch.setattr(ds, "booked", slow_count)
    results = []

    def buy(body):
        session = SessionLocal()
        try:
            create_module.create_order(session, body, None)
            results.append("sold")
        except Exception as exc:  # the refusal is the answer under test
            results.append(getattr(exc, "status_code", repr(exc)))
        finally:
            session.close()

    threads = [threading.Thread(target=buy, args=(body,)) for body in orders]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(30)
    return sorted(map(str, results))


def test_the_last_unit_is_sold_once_when_two_buy_together(
    client, db, flag_on, sent, monkeypatch
):
    shop = Shop(db)
    shop.bread.daily_limit = 1
    db.commit()
    assert _two_at_once(client, shop, sent, monkeypatch) == ["409", "sold"]


def test_control_without_the_lock_it_is_sold_twice(
    client, db, flag_on, sent, monkeypatch
):
    """Proves the test above can fail: the lock is what holds it."""
    shop = Shop(db)
    shop.bread.daily_limit = 1
    db.commit()
    monkeypatch.setattr(Query, "with_for_update", lambda self, **kwargs: self)
    assert _two_at_once(client, shop, sent, monkeypatch) == ["sold", "sold"]


@pytest.mark.parametrize("qty", [0, -1, 1.5, 10**12])
def test_a_quantity_that_cannot_be_bought_is_refused(client, db, flag_on, sent, qty):
    shop = Shop(db)
    body = {
        "producer_id": shop.id,
        "items": [_line(shop.bread, qty)],
        "fulfilment": "pickup",
    }
    assert client.post("/product-orders/quote", json=body).status_code == 422
    body["items"] = [_line(shop.bread, 1)]  # control: only the quantity is wrong
    assert client.post("/product-orders/quote", json=body).status_code == 200


# --- the day has 23 or 25 hours ----------------------------------------------


@pytest.mark.parametrize(
    "day, hours",
    [(date(2027, 3, 26), 23), (date(2027, 10, 31), 25), (date(2027, 1, 5), 24)],
)
def test_the_daily_limit_counts_the_whole_day_when_the_clock_moves(day, hours):
    lo, hi = ds._utc_bounds(day, day)
    assert hi - lo == timedelta(hours=hours)

    def on_the_day(*at):
        moment = datetime(*at, tzinfo=ISRAEL_TZ).astimezone(UTC)
        return lo <= moment < hi

    after = day + timedelta(days=1)
    before = day - timedelta(days=1)
    assert on_the_day(day.year, day.month, day.day, 0, 0)
    assert on_the_day(day.year, day.month, day.day, 23, 59)
    assert not on_the_day(before.year, before.month, before.day, 23, 59)
    assert not on_the_day(after.year, after.month, after.day, 0, 0)


def test_the_daily_count_takes_the_last_minute_of_a_25_hour_day(db):
    """The counting itself, not only its bounds."""
    shop, day = Shop(db), date(2027, 10, 31)
    for at, qty in ((datetime(2027, 10, 31, 23, 59), 2), (datetime(2027, 11, 1), 4)):
        order = stored_order(
            db, shop, slot_start=at.replace(tzinfo=ISRAEL_TZ).astimezone(UTC),
            slot_end=(at + timedelta(minutes=30)).replace(tzinfo=ISRAEL_TZ).astimezone(UTC),
        )  # fmt: skip
        db.add(
            ProductOrderItem(
                order_id=order.id,
                product_id=shop.bread.id,
                name="חלה",
                unit_price_agorot=2800,
                qty=qty,
            )
        )
    db.commit()
    assert ds.booked(db, shop.producer.id, [day]).product == {(day, shop.bread.id): 2}


# --- the weekly order --------------------------------------------------------


def _due_repeat(client, db, sent, shop):
    assert repeats._order(client, shop, sent).status_code == 201
    [repeat] = repeats._repeats(db, shop)
    repeats._to_due(repeat)
    return repeat.id


def test_a_weekly_order_of_a_deleted_product_is_skipped_and_told(
    client, db, flag_on, sent
):
    shop = Shop(db)
    _due_repeat(client, db, sent, shop)
    db.query(Product).filter(Product.id == shop.bread.id).delete()
    db.commit()

    counters = rep.run_due(db, now=repeats._Clock.now)

    assert (counters.made, counters.skipped, counters.errors) == (0, 1, [])
    assert len(repeats._orders(db, shop)) == 1
    assert len(repeats._mails(db, "order_repeat_skipped_business")) == 1


@pytest.mark.parametrize("keeps_shabbat, made", [(True, 0), (False, 1)])
def test_a_weekly_order_on_a_festival_follows_the_business(
    client, db, flag_on, sent, monkeypatch, keeps_shabbat, made
):
    """The festival comes from the Hebrew calendar, not from the owner; a
    business that works on Shabbat gets its order as usual."""
    shop = Shop(db)
    _due_repeat(client, db, sent, shop)
    # The job itself waits when it runs on Shabbat; this test runs on any day.
    monkeypatch.setattr(create_module, "rest_end_if_inside", lambda now: None)
    db.query(ProducerOrderSettings).update({"shabbat_observant": keeps_shabbat})
    db.commit()
    [repeat] = repeats._repeats(db, shop)
    due = rep.next_slot_start(repeat.last_slot_start).replace(tzinfo=UTC)
    day = due.astimezone(ISRAEL_TZ).replace(tzinfo=None)
    festival = (day - timedelta(hours=20), day + timedelta(hours=20))
    monkeypatch.setattr(slots, "rest_windows", lambda start, end: [festival])

    counters = rep.run_due(db, now=repeats._Clock.now)

    assert (counters.made, counters.skipped, counters.errors) == (made, 1 - made, [])
    assert len(repeats._orders(db, shop)) == 1 + made


def test_one_weekly_order_that_breaks_does_not_stop_the_next(
    client, db, flag_on, sent, monkeypatch
):
    broken, fine = Shop(db), Shop(db)
    broken_id = _due_repeat(client, db, sent, broken)
    _due_repeat(client, db, sent, fine)
    make_week = rep._make_week

    def break_one(session, repeat_id, start):
        if repeat_id == broken_id:
            raise RuntimeError("broken")
        return make_week(session, repeat_id, start)

    monkeypatch.setattr(rep, "_make_week", break_one)

    counters = rep.run_due(db, now=repeats._Clock.now)

    assert (counters.made, len(counters.errors)) == (1, 1)
    assert len(repeats._orders(db, broken)) == 1
    assert len(repeats._orders(db, fine)) == 2


# --- the owner's own order ---------------------------------------------------


def test_an_order_the_owner_takes_by_phone_keeps_the_daily_limit(
    client, db, flag_on, sent
):
    shop = Shop(db)
    shop.bread.daily_limit = 1
    db.commit()
    slot = slot_of(client, shop)
    body = valid_order_payload(shop, slot, "000000", items=[_line(shop.bread)])
    body.pop("code")
    url = "/producers/me/product-orders/manual"
    _booked(db, shop, slot, shop.bread, 1, status="confirmed")
    refused = client.post(url, json=body, headers=shop.headers)
    assert refused.status_code == 409, refused.text

    shop.bread.daily_limit = 2  # control: the limit alone refused it
    db.commit()
    assert client.post(url, json=body, headers=shop.headers).status_code == 201


# --- the mail ----------------------------------------------------------------


def test_a_product_name_in_the_mail_stays_text_and_starts_on_the_right():
    html = text_to_html("הזמנה חדשה", 'מה הוזמן:\n2 × <b>חלה</b> & "קמח" · 24 ₪')
    assert "<b>חלה</b>" not in html
    [cell] = re.findall(r"<td style=\"([^\"]*)\">2\xa0×\xa0&lt;b&gt;חלה", html)
    assert "text-align:right" in cell


# --- a review that was deleted -----------------------------------------------


def test_a_deleted_review_leaves_the_rating_and_she_can_write_again(client, db):
    producer = make_producer(db)
    writer = make_user(db, email="writer@example.com")
    other = make_user(db, email="other@example.com")
    low = ProducerReview(
        producer_id=producer.id, user_id=writer.id, stars=1, body="לא טעים"
    )
    high = ProducerReview(
        producer_id=producer.id, user_id=other.id, stars=5, body="מצוין"
    )
    db.add_all([low, high])
    db.commit()

    res = client.delete(f"/reviews/{low.id}", headers=auth_header(writer))
    assert res.status_code == 200, res.text
    db.refresh(producer)
    assert (producer.avg_rating, producer.reviews_count) == (5.0, 1)

    _contact_click(db, producer, writer)  # only who was in touch may write
    again = client.post(
        f"/producers/{producer.id}/reviews",
        json={"stars": 4, "body": "הפעם היה טעים מאוד"},
        headers=auth_header(writer),
    )
    assert again.status_code in (200, 201), again.text
    assert db.query(ProducerReview).filter_by(user_id=writer.id).count() == 1


# --- one-time links, caps and typed input ------------------------------------


def test_a_reset_link_works_once(client, db):
    user = make_user(db, email="twice@example.com")
    token = "example-reset-link-used-twice"  # noqa: S105 — the test's own token
    user.reset_token = one_time_secret.token_hash(token)
    user.reset_token_expires_at = utc_now() + timedelta(hours=1)
    db.commit()
    codes = [
        client.post(
            "/auth/reset-password", json={"token": token, "new_password": password}
        ).status_code
        for password in ("NewPass1!Long", "OtherPass2!Long")
    ]
    assert codes == [200, 404]


def test_a_group_cannot_be_capped_below_what_people_already_took(client, db):
    producer, owner = _producer_user(db, email="capowner@example.com")
    gb = _make_group_buy(db, producer)
    db.add(GroupBuyCommit(group_buy_id=gb.id, user_id=make_user(db).id, quantity=5))
    db.commit()
    url = f"/group-buys/{gb.id}/settings"
    refused = client.patch(url, json={"max_units": 4}, headers=auth_header(owner))
    assert refused.status_code == 400, refused.text
    exact = client.patch(url, json={"max_units": 5}, headers=auth_header(owner))
    assert exact.status_code == 200, exact.text


def test_a_status_that_does_not_exist_is_refused_not_read_as_all(client, db, flag_on):
    shop = Shop(db)
    url = "/producers/me/product-orders"
    for status, code in (("shipped", 422), ("pending", 200)):
        res = client.get(f"{url}?status={status}", headers=shop.headers)
        assert res.status_code == code, res.text


@pytest.mark.parametrize(
    "typed",
    ["٠٥٠١٢٣٤٥٦٧", "+972 (0)50-123-4567", "050-1234567", "\u202a0501234567\u202c"],
)
def test_one_phone_however_it_was_typed(typed):
    assert canonical_il_msisdn(typed) == "972501234567"
