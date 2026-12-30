"""«הזמנת ניסיון» (MEH-4882): the owner sends an order to her own business
from the preview, walks it to the end, and nothing is kept, billed or sent.

The promise under test is the banner's: «היא לא נשמרת, ושום הודעה לא נשלחת».
"""

import uuid

import pytest
from fastapi import HTTPException

from app.models.models import Producer, Product
from app.models.product_orders import (
    ProducerOrderSettings,
    ProducerOrderWindow,
    ProductOrder,
)
from app.rate_limit import limiter
from app.services import product_order_practice as check
from tests._test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    Shop,
    flag_on,
    slot_of,
    valid_order_payload,
)
from tests.conftest import auth_header, make_user

URL = "/producers/me/product-orders/practice"


@pytest.fixture(autouse=True)
def _fresh_limits(flag_on):  # noqa: F811
    limiter.reset()


def table_counts(db) -> dict[str, int]:
    """Every table in the database, so a new side effect is caught too."""
    from sqlalchemy import func, select

    from app.database import Base

    db.expire_all()
    db.rollback()
    return {
        t.name: db.execute(select(func.count()).select_from(t)).scalar_one()
        for t in Base.metadata.sorted_tables
    }


def practice(client, shop, steps=(), slot=None, headers=None, **over):
    order = valid_order_payload(shop, slot or slot_of(client, shop), None, **over)
    order.pop("code")
    return client.post(
        URL,
        json={"order": order, "steps": list(steps)},
        headers=headers or shop.headers,
    )


CONFIRM = {"action": "confirm"}
READY = {"action": "ready"}
HANDED = {"action": "handed"}


def test_the_whole_walk_leaves_no_row_in_any_table(client, db):
    shop = Shop(db)
    slot = slot_of(client, shop)
    key = str(uuid.uuid4())
    before = table_counts(db)

    seen = []
    ids = set()
    for steps in ([], [CONFIRM], [CONFIRM, READY], [CONFIRM, READY, HANDED]):
        res = practice(client, shop, steps, slot=slot, idempotency_key=key)
        assert res.status_code == 200, res.text
        assert res.headers["cache-control"] == "no-store"
        body = res.json()
        assert body["business"]["status"] == body["buyer"]["status"]
        seen.append(body["business"]["status"])
        ids |= {body["business"]["id"], body["buyer"]["id"]}

    assert seen == ["pending", "confirmed", "ready", "handed"]
    assert len(ids) == 1, "one practice order keeps one id through its steps"
    assert table_counts(db) == before


def test_no_review_or_payment_link_and_no_sold_out_offer(client, db):
    shop = Shop(db)
    body = practice(client, shop, [CONFIRM, READY, HANDED]).json()
    assert body["buyer"]["review_url"] is None
    assert body["buyer"]["prepay_link"] is None
    assert body["business"]["can_mark_sold_out"] is False


def test_the_pickup_code_stays_the_same_and_is_checked(client, db):
    shop = Shop(db)
    slot = slot_of(client, shop)
    key = str(uuid.uuid4())

    def run(*steps):
        return practice(client, shop, steps, slot=slot, idempotency_key=key)

    code = run(CONFIRM).json()["buyer"]["pickup_code"]
    assert run(CONFIRM, READY).json()["buyer"]["pickup_code"] == code
    wrong = f"{(int(code) + 1) % 10000:04d}"
    assert run(CONFIRM, READY, {**HANDED, "pickup_code": wrong}).status_code == 409
    assert run(CONFIRM, READY, {**HANDED, "pickup_code": code}).status_code == 200


def test_a_decline_does_not_mark_a_product_sold_out(client, db):
    shop = Shop(db)

    def bread_row():
        db.expire_all()
        return {c.name: getattr(shop.bread, c.name) for c in Product.__table__.columns}

    before = bread_row()
    res = practice(client, shop, [{"action": "decline", "note": "אזל המלאי"}])
    assert res.json()["buyer"]["status"] == "declined"
    named = practice(
        client,
        shop,
        [{"action": "decline", "sold_out_product_ids": [str(shop.bread.id)]}],
    )
    assert named.status_code == 422
    assert bread_row() == before


@pytest.mark.parametrize("state", ["pending", "ordering_off"])
def test_it_works_before_the_business_is_open(client, db, state):
    shop = Shop(db)
    slot = slot_of(client, shop)
    if state == "pending":
        shop.producer.status = "pending"
    else:
        db.query(ProducerOrderSettings).filter_by(producer_id=shop.producer.id).update(
            {"enabled": False}
        )
    db.commit()
    assert client.get(f"/producers/{shop.id}/order-menu").status_code == 404
    assert practice(client, shop, [CONFIRM], slot=slot).status_code == 200


def test_the_customers_own_refusals_are_shown(client, db):
    shop = Shop(db, min_order_agorot=100_000)
    slot_of(client, shop)
    before = table_counts(db)
    small = practice(client, shop)
    assert small.status_code in (409, 422)
    assert small.json()["detail"]["code"] == "order_below_minimum"
    assert table_counts(db) == before

    other = Shop(db)
    gone = practice(client, other, slot="2020-01-05T08:00:00+00:00")
    assert gone.status_code == 409, "a practice screen left open past its slot"


def test_another_business_is_not_found(client, db):
    mine, theirs = Shop(db), Shop(db)
    res = practice(client, theirs, headers=mine.headers)
    assert res.status_code == 404


def test_a_customer_or_a_guest_cannot_practice(client, db):
    shop = Shop(db)
    buyer = make_user(db, email=f"b{uuid.uuid4().hex[:8]}@example.com")
    assert practice(client, shop, headers=auth_header(buyer)).status_code == 403
    order = valid_order_payload(shop, slot_of(client, shop), None)
    order.pop("code")
    res = client.post(URL, json={"order": order, "steps": []})
    assert res.status_code == 401


def test_a_step_out_of_order_is_refused_like_the_real_button(client, db):
    shop = Shop(db)
    slot = slot_of(client, shop)
    before = table_counts(db)
    assert practice(client, shop, [HANDED], slot=slot).status_code == 409
    # The order was already created when the step failed: it goes too.
    assert table_counts(db) == before


def test_a_real_order_key_never_opens_the_real_order(client, db):
    """The key only names the practice order; it is not looked up."""
    from tests._test_meh3263_order_route__common import stored_order

    shop = Shop(db)
    real = stored_order(db, shop, idempotency_key=str(uuid.uuid4()))
    res = practice(client, shop, idempotency_key=str(real.idempotency_key))
    assert res.status_code == 200, res.text
    assert res.json()["business"]["id"] != str(real.id)
    db.expire_all()
    assert db.get(ProductOrder, real.id).status == "pending"


def test_a_business_that_confirms_by_itself_starts_at_confirmed(client, db):
    shop = Shop(db, auto_confirm=True, auto_confirm_slot_cap=5)
    body = practice(client, shop).json()
    assert body["business"]["status"] == "confirmed"
    assert len(body["buyer"]["pickup_code"]) == 4


def test_only_the_practice_service_may_skip_the_phone_proof():
    """`practice=True` drops the phone proof, so one caller only: the one that
    always rolls back."""
    from pathlib import Path

    app = Path(__file__).resolve().parents[1] / "backend" / "app"
    callers = [p.name for p in app.rglob("*.py") if "practice=True" in p.read_text()]
    # The router asks for a price only (quote_order writes nothing).
    assert [p for p in callers if p != "product_order_practice.py"] == []


def test_the_quote_is_the_buyers_and_works_while_ordering_is_off(client, db):
    shop = Shop(db, enabled=False, min_order_agorot=5_000)

    def quote(qty, who=shop):
        body = {
            "producer_id": who.id,
            "items": [{"product_id": str(shop.bread.id), "qty": qty}],
            "fulfilment": "pickup",
        }
        return client.post(f"{URL}/quote", json=body, headers=shop.headers)

    assert quote(2).json()["total_agorot"] == 5_600
    assert quote(1).status_code == 409, "her own minimum, as a customer meets it"
    assert quote(2, Shop(db)).status_code == 404


# MEH-4467: the hourly check of the live site, on the hidden test business.


def _hidden_shop(db, **settings):
    db.query(Producer).filter(Producer.is_test.is_(True)).update({"is_test": False})
    shop = Shop(db, **settings)
    shop.producer.is_test = True
    db.commit()
    return shop


@pytest.mark.parametrize("auto_confirm", [False, True])
def test_the_hourly_check_walks_a_whole_order_and_keeps_nothing(db, auto_confirm):
    _hidden_shop(db, auto_confirm=auto_confirm)
    before = table_counts(db)
    assert check.check_test_business(db) == "ok"
    assert table_counts(db) == before


def test_the_hourly_check_skips_a_shop_that_is_not_set_up(db):
    empty = _hidden_shop(db)
    db.query(ProducerOrderWindow).filter_by(producer_id=empty.producer.id).delete()
    db.commit()
    missing = "no test business has a product and a pickup time to order"
    assert check.check_test_business(db) == missing
    ready = Shop(db)
    ready.producer.is_test = True
    db.commit()
    assert check.check_test_business(db) == "ok"


def test_the_hourly_check_names_a_side_that_shows_another_status(db, monkeypatch):
    _hidden_shop(db)
    real = check.buyer_view
    monkeypatch.setattr(
        check, "buyer_view", lambda db, order: {**real(db, order), "status": "pending"}
    )
    assert check.check_test_business(db) == "after handed: business handed, buyer pending"


def test_the_hourly_check_reports_a_fault_and_a_crash(db, monkeypatch):
    alerts, crashes = [], []
    monkeypatch.setattr(check, "report_ops_alert", lambda *a: alerts.append(a))
    monkeypatch.setattr(
        check, "capture_background_exception", lambda exc, task: crashes.append(task)
    )
    monkeypatch.setattr(check, "check_test_business", lambda db: "ok")
    check.run_order_check()
    assert (alerts, crashes) == ([], [])

    monkeypatch.setattr(check, "check_test_business", lambda db: "no product")
    check.run_order_check()
    assert alerts[0][3] == {"result": "no product"}

    def refused(db):
        raise HTTPException(status_code=409, detail="x")

    monkeypatch.setattr(check, "check_test_business", refused)
    check.run_order_check()
    assert crashes == ["order_check"]


@pytest.mark.parametrize(("live", "ordering", "added"), [(1, 1, 1), (0, 1, 0), (1, 0, 0)])
def test_the_hourly_check_runs_only_on_the_live_site(monkeypatch, live, ordering, added):
    monkeypatch.setattr("app.services.outbound_guard.is_production", lambda: bool(live))
    monkeypatch.setattr(
        "app.services.product_order_guards.product_orders_enabled", lambda: bool(ordering)
    )
    jobs = []

    class Scheduler:
        def add_job(self, func, *_a, **kw):
            jobs.append(kw["id"])

    assert check.register_order_check(Scheduler()) is bool(added)
    assert len(jobs) == added
