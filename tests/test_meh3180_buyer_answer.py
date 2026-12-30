"""MEH-3180: what the customer says happened with an order.

Sapir, 24/12/2026: a customer marked «לא הגיע» is told, can say it is wrong,
and a mark she contests does not count towards the phone block. Each test is
that promise, or a way an answer could hurt someone it should not.
"""

import uuid
from datetime import timedelta

import pytest

from app import pricing
from app.models.product_orders import (
    PRODUCT_ORDER_BUYER_ANSWERS,
    ProductOrder,
    ProductOrderEvent,
    ProductOrderNotification,
)
from app.services import product_order_actions as actions
from app.services import product_order_buyer_answer as buyer_answer
from app.services import product_order_create as create_module
from app.services import product_order_outbox as outbox
from app.services import product_order_privacy
from app.services.product_order_create import status_token_for
from app.services.product_order_state import Actor
from app.utils.clock import utc_now
from tests._test_meh3263_order_route__common import owner_no_show
from tests.conftest import make_user
from tests import test_meh3263_order_route as route
from tests.test_meh3263_order_route import PHONE_STORED, Shop, stored_order
from tests.test_meh3296_order_notifications import Wire

flag_on = route.flag_on
SHIPPED = pricing.BUYER_REPORTS_OPEN  # before the fixture turns it on
BUSINESS = Actor("business")
STATUS = "/product-orders/status"
OPTIONS = {
    "no_show": ["received", "came"],
    "after": ["received", "not_received", "paid_more"],
}


@pytest.fixture(autouse=True)
def switched_on(monkeypatch):
    monkeypatch.setattr(pricing, "BUYER_REPORTS_OPEN", True)


@pytest.fixture
def regular_user(db):
    return make_user(db, email=f"b{uuid.uuid4().hex[:8]}@example.com")


def ended_order(db, shop, status="no_show", hours=3, **over):
    """An order whose time ended `hours` ago, reached through her link."""
    end = utc_now() - timedelta(hours=hours)
    key = str(uuid.uuid4())
    fields = {
        "slot_start": end - timedelta(hours=1),
        "slot_end": end,
        "idempotency_key": key,
        "status_token_hash": buyer_token_hash(key),
        "confirmed_at": end - timedelta(days=1),
    }
    return stored_order(db, shop, status, **{**fields, **over})


def buyer_token_hash(key):
    from app.services.one_time_secret import token_hash

    return token_hash(status_token_for(key))


def ref(order):
    return {"token": status_token_for(str(order.idempotency_key))}


def read(client, order):
    res = client.post(STATUS, json=ref(order))
    assert res.status_code == 200, res.text
    return res.json()


def say(client, order, answer):
    return client.post(f"{STATUS}/report", json={**ref(order), "answer": answer})


def row_of(db, order):
    db.expire_all()
    return db.get(ProductOrder, order.id)


def test_it_ships_closed():
    assert SHIPPED is False


def test_closed_it_offers_nothing_and_takes_nothing(client, db, flag_on, monkeypatch):
    monkeypatch.setattr(pricing, "BUYER_REPORTS_OPEN", False)
    order = ended_order(db, Shop(db))
    assert read(client, order)["answer_options"] == []
    assert say(client, order, "came").status_code == 404
    assert row_of(db, order).buyer_answer is None


# --- which answers an order takes ---------------------------------------------


@pytest.mark.parametrize(
    ("status", "over", "options"),
    [
        ("no_show", {}, OPTIONS["no_show"]),
        ("handed", {}, OPTIONS["after"]),
        ("confirmed", {}, OPTIONS["after"]),  # never marked, its time has passed
        ("ready", {}, OPTIONS["after"]),
        ("confirmed", {"hours": -3}, []),  # its time is still ahead
        ("pending", {}, []),
        ("declined", {}, []),
        ("expired", {}, []),
        ("cancelled", {"confirmed_at": None}, []),
        ("handed", {"source": "owner"}, []),  # the business wrote it in itself
    ],
)
def test_the_answers_fit_the_order(client, db, flag_on, status, over, options):
    order = ended_order(db, Shop(db), status, **over)
    assert read(client, order)["answer_options"] == options
    refused = set(PRODUCT_ORDER_BUYER_ANSWERS) - set(options)
    for answer in refused:
        res = say(client, order, answer)
        assert res.status_code == 409
        assert res.json()["detail"] == buyer_answer.ANSWER_CLOSED_DETAIL
    assert row_of(db, order).buyer_answer is None


def test_an_order_the_business_cancelled_after_accepting_asks_if_she_got_it(
    client, db, flag_on
):
    shop = Shop(db)
    order = ended_order(db, shop, "confirmed")
    url = f"/producers/me/product-orders/{order.id}/cancel"
    res = client.post(url, json={"note": "נגמר הקמח"}, headers=shop.headers)
    assert res.status_code == 200, res.text
    assert read(client, order)["answer_options"] == ["received"]
    res = say(client, order, "received")
    assert (res.status_code, res.json()["buyer_answer"]) == (200, "received")


def test_an_order_she_cancelled_herself_asks_nothing(client, db, flag_on):
    order = ended_order(db, Shop(db), "confirmed", hours=-72)
    res = client.post(f"{STATUS}/cancel", json=ref(order))
    assert res.status_code == 200, res.text
    assert res.json()["answer_options"] == []


def test_only_this_orders_own_cancel_is_asked_about(client, db, flag_on):
    """Another order the business cancelled later says nothing about hers."""
    shop = Shop(db)
    hers = ended_order(db, shop, "confirmed", hours=-72)
    assert client.post(f"{STATUS}/cancel", json=ref(hers)).status_code == 200
    other = ended_order(db, shop, "confirmed")
    actions.business_simple_move(db, other.id, BUSINESS, "cancelled", "נגמר הקמח")
    db.commit()
    assert say(client, hers, "received").status_code == 409
    assert say(client, other, "received").status_code == 200


@pytest.mark.parametrize(
    "status, accepted",
    [("cancelled", False), ("declined", True), ("expired", True)],
)
def test_an_order_that_never_was_due_asks_nothing(db, status, accepted):
    order = ended_order(db, Shop(db), status)
    if not accepted:
        order.confirmed_at = None
    closing = ProductOrderEvent(to_status=status, actor="business")
    assert buyer_answer.answer_options(order, closing, utc_now()) == ()


def test_a_new_answer_replaces_the_old_one(client, db, flag_on):
    order = ended_order(db, Shop(db), "handed")
    assert say(client, order, "not_received").json()["buyer_answer"] == "not_received"
    assert say(client, order, "received").json()["buyer_answer"] == "received"
    kept = row_of(db, order)
    assert kept.buyer_answer == "received" and kept.buyer_answer_at is not None


def test_an_answer_outside_the_list_is_refused(client, db, flag_on):
    order = ended_order(db, Shop(db))
    assert say(client, order, "refund").status_code == 422


def test_a_strangers_token_answers_nothing(client, db, flag_on):
    order = ended_order(db, Shop(db))
    body = {"token": status_token_for(str(uuid.uuid4())), "answer": "came"}
    assert client.post(f"{STATUS}/report", json=body).status_code == 404
    assert row_of(db, order).buyer_answer is None


# --- the phone block ------------------------------------------------------------


@pytest.mark.parametrize(
    ("answers", "blocked"),
    [
        ([None, None], True),
        ([None, "came"], False),
        ([None, "received"], False),
        ([None, None, "came"], True),  # two marks nobody contests are enough
        # Said before the mark, about something else: it contests nothing.
        ([None, "not_received"], True),
    ],
)
def test_a_contested_mark_does_not_count(db, answers, blocked):
    shop = Shop(db)
    recent = utc_now() - timedelta(days=1)
    for answer in answers:
        at = recent if answer else None
        # The owner's own mark: a staff mark never counts against a phone.
        said = {"buyer_answer": answer, "buyer_answer_at": at}
        owner_no_show(db, shop, closed_at=recent, **said)
    now = utc_now()
    if not blocked:
        create_module._check_phone_standing(db, PHONE_STORED, now)
        return
    with pytest.raises(create_module.HTTPException) as refused:
        create_module._check_phone_standing(db, PHONE_STORED, now)
    assert refused.value.detail == create_module.PHONE_BLOCKED_DETAIL


# --- the business ---------------------------------------------------------------


def business_order(client, shop, order):
    res = client.get("/producers/me/product-orders?limit=50", headers=shop.headers)
    assert res.status_code == 200, res.text
    return {o["id"]: o for o in res.json()["orders"]}[str(order.id)]


def test_the_business_sees_only_that_she_says_she_came(client, db, flag_on):
    shop = Shop(db)
    marked = ended_order(db, shop)
    handed = ended_order(db, shop, "handed")
    assert say(client, marked, "came").status_code == 200
    assert say(client, handed, "paid_more").status_code == 200
    seen = business_order(client, shop, marked)
    assert seen["buyer_says_came"] is True
    private = business_order(client, shop, handed)
    assert private["buyer_says_came"] is False
    for row in (seen, private):
        assert "buyer_answer" not in row and "paid_more" not in str(row)


@pytest.mark.parametrize(("answer", "kept"), [("came", None), ("received", "received")])
def test_undoing_the_mark_clears_only_what_answered_it(
    client, db, flag_on, answer, kept
):
    shop = Shop(db)
    order = ended_order(db, shop, "confirmed")
    actions.business_no_show(db, order.id, BUSINESS)
    db.commit()
    assert say(client, order, answer).status_code == 200
    url = f"/producers/me/product-orders/{order.id}/undo-no-show"
    res = client.post(url, headers=shop.headers)
    assert res.status_code == 200, res.text
    assert res.json()["buyer_says_came"] is False
    row = row_of(db, order)
    assert row.buyer_answer == kept
    assert (row.buyer_answer_at is None) is (kept is None)


def test_a_deleted_account_takes_its_answer_with_it(db, regular_user):
    order = ended_order(
        db,
        Shop(db),
        user_id=regular_user.id,
        buyer_answer="paid_more",
        buyer_answer_at=utc_now(),
    )
    product_order_privacy.release_buyer_orders(db, regular_user.id)
    db.commit()
    row = row_of(db, order)
    assert (row.buyer_answer, row.buyer_answer_at) == (None, None)


# --- the email ------------------------------------------------------------------


def marked(db, user, mark=True, **over):
    shop = Shop(db)
    order = ended_order(db, shop, "confirmed", user_id=user.id if user else None, **over)
    if mark:
        actions.business_no_show(db, order.id, BUSINESS)
        db.commit()
    return order


def notices(db, order):
    return (
        db.query(ProductOrderNotification)
        .filter_by(order_id=order.id, kind="no_show_email")
        .all()
    )


def make_due(db, order):
    for other in db.query(ProductOrderNotification).filter(
        ProductOrderNotification.kind != "no_show_email"
    ):
        other.outcome = "sent"
    (row,) = notices(db, order)
    row.send_after = utc_now() - timedelta(minutes=1)
    db.commit()
    return row


def test_she_gets_one_email_an_hour_after_the_mark(db, regular_user, monkeypatch):
    wire = Wire(monkeypatch)
    order = marked(db, regular_user)
    (row,) = notices(db, order)
    wait = row.send_after - utc_now()
    assert timedelta(minutes=55) < wait <= timedelta(hours=1)
    make_due(db, order)
    assert outbox.dispatch_due(db) == 1
    ((to, subject, body, _test),) = wire.mail
    assert to == regular_user.email
    assert "לא הגעתם לקבל את ההזמנה" in subject
    assert f"#t={status_token_for(str(order.idempotency_key))}" in body
    assert "אחרי פעמיים שלא מגיעים בתוך 90 יום" in body
    assert "{" not in body


def test_a_delivery_is_not_said_to_have_been_missed_by_her(
    db, regular_user, monkeypatch
):
    """MEH-4467: the business comes to her, so she did not «not come»."""
    wire = Wire(monkeypatch)
    make_due(db, marked(db, regular_user, fulfilment="delivery"))
    assert outbox.dispatch_due(db) == 1
    ((_to, subject, body, _test),) = wire.mail
    assert "לא נמסרה לכם" in subject
    assert "אחרי פעמיים כאלה בתוך 90 יום" in body
    assert "הגעתם" not in subject + body
    assert "{" not in body


def test_a_guest_or_a_closed_switch_owes_no_email(db, regular_user, monkeypatch):
    assert notices(db, marked(db, None)) == []
    monkeypatch.setattr(pricing, "BUYER_REPORTS_OPEN", False)
    assert notices(db, marked(db, regular_user)) == []


def test_an_undone_mark_owes_no_email_and_a_later_mark_owes_its_own(db, regular_user):
    order = marked(db, regular_user)
    # The first one was already skipped when the business marks again.
    make_due(db, order).outcome = "skipped"
    db.commit()
    actions.business_undo_no_show(db, order.id, BUSINESS)
    db.commit()
    assert notices(db, order) == []
    actions.business_no_show(db, order.id, BUSINESS)
    db.commit()
    (row,) = notices(db, order)
    assert row.outcome == "pending" and row.send_after > utc_now()


def test_an_email_already_sent_is_not_sent_again(db, regular_user):
    order = marked(db, regular_user)
    row = make_due(db, order)
    row.outcome, row.sent_at = "sent", utc_now()
    db.commit()
    actions.business_undo_no_show(db, order.id, BUSINESS)
    db.commit()
    actions.business_no_show(db, order.id, BUSINESS)
    db.commit()
    assert [n.outcome for n in notices(db, order)] == ["sent"]


@pytest.mark.parametrize("why", ["contested", "switched off"])
def test_no_email_about_a_mark_already_answered(db, regular_user, monkeypatch, why):
    wire = Wire(monkeypatch)
    order = marked(db, regular_user)
    if why == "contested":
        buyer_answer.record_answer(db, order.id, "came")
    else:
        monkeypatch.setattr(pricing, "BUYER_REPORTS_OPEN", False)
    make_due(db, order)
    outbox.dispatch_due(db)
    assert wire.mail == []


@pytest.mark.parametrize("answer", OPTIONS["after"])
def test_an_answer_given_before_the_mark_stays_private(client, db, flag_on, answer):
    """The page promised «בית העסק לא רואה את התשובה»; a business must not
    learn it by marking «לא הגיע»."""
    shop = Shop(db)
    order = ended_order(db, shop, "confirmed")
    assert say(client, order, answer).status_code == 200
    actions.business_no_show(db, order.id, BUSINESS)
    db.commit()
    assert business_order(client, shop, order)["buyer_says_came"] is False
    counted = db.query(ProductOrder).filter(
        ProductOrder.id == order.id, buyer_answer.uncontested()
    )
    assert counted.count() == 1
    assert read(client, order)["buyer_answer"] is None  # she is asked again
    assert say(client, order, "came").status_code == 200
    assert business_order(client, shop, order)["buyer_says_came"] is True


@pytest.mark.parametrize("answer", ["received", "not_received"])
def test_what_she_said_before_the_mark_does_not_silence_it(
    db, regular_user, monkeypatch, answer
):
    wire = Wire(monkeypatch)
    order = marked(db, regular_user, mark=False)
    buyer_answer.record_answer(db, order.id, answer)
    actions.business_no_show(db, order.id, BUSINESS)
    make_due(db, order)
    outbox.dispatch_due(db)
    assert len(wire.mail) == 1
