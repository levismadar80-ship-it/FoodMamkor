"""MEH-4467: an order keeps how it is paid from the moment the business takes
it on, so a business that stopped taking money ahead since does not hide that
the buyer may have paid (Sapir 24/12/2026).
"""

import pytest
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from _test_meh3263_order_route__common import Shop, stored_order
from _test_meh3263_order_route__common import flag_on  # noqa: F401
from _meh4467_alembic_ops import TestOps, load_revision
from app.database import engine
from app.models.product_orders import ProductOrder
from app.services import product_order_actions as actions
from app.services import product_order_create as create_module
from app.services import product_order_outbox as outbox
from app.services.product_order_state import Actor, apply_transition, reopen_no_show

BUSINESS = Actor("business")
CUSTOMER = Actor("customer")
TOKEN = "p" * 43
LINK = "https://www.bitpay.co.il/app/me/ABCDEF"


def _info(timing, link=None):
    return {"methods": ["bit"], "timing": timing, "note": None, "link": link}


COUNTER = _info("on_pickup")


def _taken_on(db, info):
    """An order the business confirmed while it was paid as `info` says."""
    shop = Shop(db)
    shop.producer.payment_info = info
    order = stored_order(
        db, shop, "pending", status_token_hash=create_module.token_hash(TOKEN)
    )
    apply_transition(db, order, "confirmed", BUSINESS)
    db.commit()
    return shop, order


def _pays(db, shop, info):
    shop.producer.payment_info = info
    db.commit()


@pytest.mark.parametrize(
    ("info", "kept"),
    [
        (_info("advance", LINK), "advance"),
        (_info("deposit"), "deposit"),
        (COUNTER, "counter"),
        (None, "counter"),
    ],
)
def test_the_order_keeps_the_terms_it_was_taken_on_under(db, info, kept):
    _shop, order = _taken_on(db, info)
    db.expire_all()
    assert db.get(ProductOrder, order.id).prepay_timing == kept


def test_an_order_not_taken_on_keeps_none(db):
    shop = Shop(db)
    shop.producer.payment_info = _info("advance", LINK)
    order = stored_order(db, shop, "pending")
    apply_transition(db, order, "declined", BUSINESS)
    assert order.prepay_timing is None


@pytest.mark.parametrize("today", [None, COUNTER])
@pytest.mark.parametrize("info", [_info("advance", LINK), _info("deposit")])
def test_the_buyers_page_still_says_whom_to_ask(client, db, flag_on, info, today):  # noqa: F811
    shop, order = _taken_on(db, info)
    _pays(db, shop, today)
    actions.business_simple_move(db, order.id, BUSINESS, "cancelled", None)
    db.commit()
    res = client.post("/product-orders/status", json={"token": TOKEN})
    assert res.status_code == 200, res.text
    assert res.json()["refund_note"] is True


@pytest.mark.parametrize(
    ("info", "line"),
    [
        (_info("advance", LINK), outbox.CUSTOMER_CANCEL_MAYBE),
        (_info("deposit"), outbox.CUSTOMER_CANCEL_DEPOSIT),
    ],
)
def test_the_business_still_reads_what_to_return(db, info, line):
    shop, order = _taken_on(db, info)
    _pays(db, shop, None)
    apply_transition(db, order, "cancelled", CUSTOMER)
    assert outbox.refund_line(db, order, shop.producer) == f"\n{line}"


def test_an_order_always_paid_at_pickup_says_nothing(db):
    shop, order = _taken_on(db, COUNTER)
    apply_transition(db, order, "cancelled", CUSTOMER)
    assert outbox.refund_line(db, order, shop.producer) == ""


def test_money_asked_for_since_counts_on_an_order_agreed_at_the_counter(db):
    # Her page shows the live link, so she may have paid through it.
    shop, order = _taken_on(db, COUNTER)
    _pays(db, shop, _info("advance", LINK))
    apply_transition(db, order, "cancelled", CUSTOMER)
    line = outbox.refund_line(db, order, shop.producer)
    assert line == f"\n{outbox.CUSTOMER_CANCEL_MAYBE}"


def test_an_undone_no_show_keeps_the_terms(db):
    shop, order = _taken_on(db, _info("advance", LINK))
    apply_transition(db, order, "no_show", BUSINESS)
    db.flush()
    _pays(db, shop, COUNTER)
    reopen_no_show(db, order, BUSINESS)
    assert order.prepay_timing == "advance"


def test_an_order_from_before_the_column_reads_todays_settings(db):
    shop, order = _taken_on(db, COUNTER)
    order.prepay_timing = None
    apply_transition(db, order, "cancelled", CUSTOMER)
    assert outbox.refund_line(db, order, shop.producer) == ""
    _pays(db, shop, _info("advance", LINK))
    line = outbox.refund_line(db, order, shop.producer)
    assert line == f"\n{outbox.CUSTOMER_CANCEL_MAYBE}"


def test_a_changed_order_keeps_the_terms_of_the_day_it_was_agreed(db):
    # The buyer is asked to pay only once she accepted the change.
    shop = Shop(db)
    order = stored_order(db, shop, "pending")
    apply_transition(db, order, "change_proposed", BUSINESS)
    assert order.prepay_timing is None
    _pays(db, shop, _info("deposit"))
    apply_transition(db, order, "confirmed", CUSTOMER)
    assert order.prepay_timing == "deposit"


def test_the_revision_builds_the_column_the_model_names(monkeypatch):
    revision = load_revision(
        "20261224_2000_f3b6d9a2c8e5_meh4467_order_prepay_timing.py"
    )

    def built(conn):
        found = inspect(conn)
        (column,) = [
            c
            for c in found.get_columns("product_orders")
            if c["name"] == "prepay_timing"
        ] or [None]
        checks = {
            c["name"]: c["sqltext"]
            for c in found.get_check_constraints("product_orders")
        }
        return (
            column and (str(column["type"]), column["nullable"]),
            checks.get("product_orders_prepay_timing_check"),
        )

    with engine.connect() as conn:
        trans = conn.begin()
        try:
            from_the_model = built(conn)
            monkeypatch.setattr(revision, "op", TestOps(conn))
            revision.downgrade()
            assert built(conn) == (None, None)
            revision.upgrade()
            assert built(conn) == from_the_model
            assert from_the_model[0] == ("VARCHAR(10)", True)
        finally:
            trans.rollback()


def test_the_revision_leaves_the_orders_already_there_alone(db, monkeypatch):
    # Up, down and up again over real rows (review of the migration on #7692).
    revision = load_revision(
        "20261224_2000_f3b6d9a2c8e5_meh4467_order_prepay_timing.py"
    )
    shop = Shop(db)
    shop.producer.payment_info = _info("deposit")
    ids = {}
    for status in ("pending", "confirmed", "cancelled"):
        ids[status] = stored_order(db, shop, status).id
    db.commit()

    def rows(conn):
        found = conn.execute(
            text("SELECT * FROM product_orders WHERE id = ANY(:ids) ORDER BY id"),
            {"ids": list(ids.values())},
        ).mappings()
        return [{k: v for k, v in row.items() if k != "prepay_timing"} for row in found]

    def terms(conn):
        return conn.execute(
            text("SELECT prepay_timing FROM product_orders WHERE id = ANY(:ids)"),
            {"ids": list(ids.values())},
        ).scalars()

    with engine.connect() as conn:
        trans = conn.begin()
        try:
            monkeypatch.setattr(revision, "op", TestOps(conn))
            revision.downgrade()
            before = rows(conn)
            assert len(before) == 3
            assert all(row["estimated_total_agorot"] is not None for row in before)
            revision.upgrade()
            assert rows(conn) == before
            assert list(terms(conn)) == [None, None, None]
            revision.downgrade()
            assert rows(conn) == before
            revision.upgrade()
            assert rows(conn) == before
            with Session(conn, join_transaction_mode="create_savepoint") as session:
                order = session.get(ProductOrder, ids["pending"])
                apply_transition(session, order, "confirmed", BUSINESS)
                session.flush()
                assert order.prepay_timing == "deposit"
                old = session.get(ProductOrder, ids["confirmed"])
                assert old.prepay_timing is None
        finally:
            trans.rollback()


def test_a_link_that_came_and_went_after_the_yes_is_outside_the_guarantee(db):
    # Agreed at the counter, a link added later, then taken down: the order
    # keeps the day it was agreed, not every setting since. Known and accepted;
    # this test is here so that the limit is not mistaken for a promise.
    shop, order = _taken_on(db, COUNTER)
    _pays(db, shop, _info("advance", LINK))
    _pays(db, shop, COUNTER)
    apply_transition(db, order, "cancelled", CUSTOMER)
    assert order.prepay_timing == "counter"
    assert outbox.refund_line(db, order, shop.producer) == ""


def test_the_column_refuses_an_unknown_value(db):
    _shop, order = _taken_on(db, None)
    order.prepay_timing = "on_pickup"
    with pytest.raises(IntegrityError):
        db.flush()
    db.rollback()
