"""A weekly order whose price changed is never approved by itself (Sapir
24/12/2026, Refs MEH-4467).

The cells: the first order and a week at the same price are approved by
themselves, as before · a changed unit price, option price or delivery fee
waits for the business · a changed week that expired does not become the new
normal · a changed week the business approved does · a line taken off last week
(sold out) is not a changed price · both sides' emails say the old and the new
sum, and nothing when the price is the same.
And the WhatsApp to the business about an order that was approved by itself:
sent only when the site approved it, never when the business did by hand, and
only once Meta's approval switched it on.
"""

import uuid

import pytest

from app.models.product_orders import (
    ProducerOrderSettings,
    ProductOrderEvent,
    ProductOrderNotification,
)
from app.services import order_destination_outbox as copies
from app.services import product_order_outbox as outbox
from app.services import product_order_repeat as rep
from app.services import whatsapp_templates as wt
from app.services.product_order_state import Actor, apply_transition
from app.services.whatsapp_template_bodies import META_BODIES
from _test_meh3263_order_route__common import Shop, flag_on, sent  # noqa: F401
from test_meh3296_order_notifications import Wire, due_order, outcome_of, owe_now
from test_meh3933_order_repeats import (  # noqa: F401 — autouse fixtures
    _a_buyer,
    _Buyer,
    _Clock,
    _one_clock,
    _order,
    _orders,
    _repeats,
    _to_due,
)


def _auto_shop(db, auto=True):
    return Shop(db, auto_confirm=auto, auto_confirm_slot_cap=5)


def _price(db, product, shekels):
    product.price_min = product.price_max = shekels
    db.commit()


def _next_week(db, shop):
    """Run the job for the next week and return the order it made."""
    [repeat] = _repeats(db, shop)
    start = _to_due(repeat)
    assert rep.run_due(db, now=_Clock.now).made == 1
    order = _orders(db, shop)[-1]
    assert order.slot_start == start
    return order


def _started(client, db, shop, sent):  # noqa: F811
    res = _order(client, shop, sent)
    assert res.status_code == 201, res.text
    return _orders(db, shop)[0]


# --- who approves -----------------------------------------------------------------


def test_the_first_order_and_a_same_price_week_are_approved(client, db, flag_on, sent):  # noqa: F811
    shop = _auto_shop(db)
    assert _started(client, db, shop, sent).status == "confirmed"
    made = _next_week(db, shop)
    assert made.status == "confirmed"
    assert rep.price_change(db, made) is None


@pytest.mark.parametrize("new_price", [30, 25], ids=["dearer", "cheaper"])
def test_a_changed_price_waits_for_the_business(client, db, flag_on, sent, new_price):  # noqa: F811
    shop = _auto_shop(db)
    _started(client, db, shop, sent)  # 2 × 28
    _price(db, shop.bread, new_price)
    made = _next_week(db, shop)
    assert made.status == "pending"
    change = rep.price_change(db, made)
    assert (change.before, change.after) == (5600, new_price * 200)


def test_a_changed_week_that_expired_is_not_the_new_normal(client, db, flag_on, sent):  # noqa: F811
    shop = _auto_shop(db)
    _started(client, db, shop, sent)
    _price(db, shop.bread, 30)
    waited = _next_week(db, shop)
    apply_transition(db, waited, "expired", Actor("system"))
    db.commit()
    again = _next_week(db, shop)
    assert again.status == "pending"
    assert rep.price_change(db, again).before == 5600


def test_once_the_business_approved_the_new_price_weeks_go_on(client, db, flag_on, sent):  # noqa: F811
    shop = _auto_shop(db)
    _started(client, db, shop, sent)
    _price(db, shop.bread, 30)
    apply_transition(db, _next_week(db, shop), "confirmed", Actor("business"))
    db.commit()
    assert _next_week(db, shop).status == "confirmed"


def test_an_agreed_discount_does_not_teach_the_new_price(client, db, flag_on, sent):  # noqa: F811
    """The buyer said yes to 56 once, not to 60 every week after it."""
    shop = _auto_shop(db)
    _started(client, db, shop, sent)
    _price(db, shop.bread, 30)
    week = _next_week(db, shop)
    apply_transition(db, week, "confirmed", Actor("business"))
    _changed(db, week, final_total_agorot=5600)
    after = _next_week(db, shop)
    assert after.status == "pending"
    change = rep.price_change(db, after)
    assert (change.before, change.after) == (5600, 6000)


def test_a_first_order_at_an_agreed_sum_leaves_no_known_price(client, db, flag_on, sent):  # noqa: F811
    shop = _auto_shop(db)
    _changed(db, _started(client, db, shop, sent), final_total_agorot=5000)
    made = _next_week(db, shop)
    assert made.status == "pending"
    assert rep.price_change(db, made).before is None


def _changed(db, order, **over):
    for key, value in over.items():
        setattr(order, key, value)
    db.commit()


def test_a_changed_delivery_fee_or_option_price_counts(client, db, flag_on, sent):  # noqa: F811
    shop = _auto_shop(db)
    first = _started(client, db, shop, sent)
    made = _next_week(db, shop)
    # The fee alone.
    _changed(db, made, delivery_fee_agorot=1500)
    change = rep.price_change(db, made)
    assert (change.before, change.after) == (5600, 7100)
    # The same picks, one of them dearer: the same line, not a new one.
    _changed(db, made, delivery_fee_agorot=0)
    pick = {"group": "תוספות", "name": "שומשום", "qty": 1}
    first.items[0].options = [{**pick, "price_agorot": 0}]
    made.items[0].options = [{**pick, "price_agorot": 200}]
    made.items[0].unit_price_agorot = 3000
    db.commit()
    change = rep.price_change(db, made)
    assert (change.before, change.after) == (5600, 6000)


def test_a_line_taken_off_last_week_is_not_a_changed_price(client, db, flag_on, sent):  # noqa: F811
    shop = _auto_shop(db)
    _price(db, shop.cheese, 40)
    shop.cheese.price_unit = "unit"
    db.commit()
    items = [
        {"product_id": str(shop.bread.id), "qty": 2},
        {"product_id": str(shop.cheese.id), "qty": 1},
    ]
    assert _order(client, shop, sent, items=items).status_code == 201
    second = _next_week(db, shop)
    second.items.remove(next(i for i in second.items if i.product_id == shop.cheese.id))
    second.estimated_total_agorot = second.final_total_agorot = 5600
    db.commit()
    assert _next_week(db, shop).status == "confirmed"


def test_a_line_with_no_earlier_price_waits_without_a_sum(client, db, flag_on, sent, monkeypatch):  # noqa: F811
    shop = _auto_shop(db)
    first = _started(client, db, shop, sent)
    made = _next_week(db, shop)
    first.items[0].options = [{"group": "ג", "name": "אחר", "price_agorot": 0, "qty": 1}]
    db.commit()
    assert rep.price_change(db, made).before is None
    assert rep.with_price_line(db, made, "א\nב", "buyer") == "א\nב"


# --- both sides are told -----------------------------------------------------------


def _mails(db, monkeypatch, order):
    """{subject: body} of the emails this order (and no earlier one) sent."""
    _only(db, order)
    wire = Wire(monkeypatch)
    outbox.dispatch_due(db)
    return {subject: body for _to, subject, body, _test in wire.mail}


def _only(db, order):
    db.query(ProductOrderNotification).filter(
        ProductOrderNotification.order_id != order.id
    ).delete()
    db.commit()


def _one(mails, words):
    [body] = [body for subject, body in mails.items() if words in subject]
    return body


def _verified(db):
    _Buyer.user.email_verified = True
    db.commit()


@pytest.mark.parametrize("auto", [True, False], ids=["auto", "by-hand"])
def test_both_emails_name_the_old_and_the_new_sum(client, db, flag_on, sent, monkeypatch, auto):  # noqa: F811
    _verified(db)
    shop = _auto_shop(db, auto)
    first = _started(client, db, shop, sent)
    if not auto:
        apply_transition(db, first, "confirmed", Actor("business"))
        db.commit()
    _price(db, shop.bread, 30)
    made = _next_week(db, shop)
    assert made.status == "pending"
    mails = _mails(db, monkeypatch, made)
    changed = "השתנה מ-56 ₪ ל-60 ₪."
    received, business = _one(mails, "נשלחה"), _one(mails, "הזמנה חדשה")
    assert changed in received and "אפשר לבטל" in received
    assert changed in business
    # Why it waits is news only to a business that approves automatically.
    assert ("גם כשהאישור האוטומטי פעיל" in business) is auto


def test_an_unchanged_week_says_nothing_about_the_price(client, db, flag_on, sent, monkeypatch):  # noqa: F811
    _verified(db)
    shop = _auto_shop(db, auto=False)
    _started(client, db, shop, sent)
    mails = _mails(db, monkeypatch, _next_week(db, shop))
    assert len(mails) == 2
    assert all("השתנה" not in body for body in mails.values())


def test_approved_before_the_first_email_still_tells_the_buyer(client, db, flag_on, sent, monkeypatch):  # noqa: F811
    """«נשלחה» is dropped once the order is answered, so «אושרה» says it."""
    _verified(db)
    shop = _auto_shop(db)
    _started(client, db, shop, sent)
    _price(db, shop.bread, 30)
    made = _next_week(db, shop)
    apply_transition(db, made, "confirmed", Actor("business"))
    db.commit()
    mails = _mails(db, monkeypatch, made)
    assert not any("נשלחה" in subject for subject in mails)
    assert "השתנה מ-56 ₪ ל-60 ₪." in _one(mails, "ההזמנה אושרה")


@pytest.mark.parametrize(
    ("over", "hours", "told", "offered"),
    [({}, 168, True, False), ({"final_total_agorot": 5600}, 0, False, False)],
    ids=["too-late-to-cancel", "agreed-at-the-old-sum"],
)
def test_the_approved_email_says_only_what_holds(  # noqa: PLR0913
    client, db, flag_on, sent, monkeypatch, over, hours, told, offered  # noqa: F811
):
    _verified(db)
    shop = _auto_shop(db)
    _started(client, db, shop, sent)
    _price(db, shop.bread, 30)
    made = _next_week(db, shop)
    apply_transition(db, made, "confirmed", Actor("business"))
    # The hours she saw when the order was sent, and still the business's own:
    # a later, stricter setting alone takes nothing from her (MEH-4900).
    db.get(ProducerOrderSettings, shop.producer.id).cancel_cutoff_hours = hours
    _changed(db, made, cancel_cutoff_hours=hours, **over)
    body = _one(_mails(db, monkeypatch, made), "ההזמנה אושרה")
    assert ("השתנה מ-56 ₪ ל-60 ₪." in body) is told
    assert ("אפשר לבטל בעמוד ההזמנה" in body) is offered


def test_the_buyer_is_told_once(client, db, flag_on, sent, monkeypatch):  # noqa: F811
    _verified(db)
    shop = _auto_shop(db)
    _started(client, db, shop, sent)
    _price(db, shop.bread, 30)
    made = _next_week(db, shop)
    assert "השתנה" in _one(_mails(db, monkeypatch, made), "נשלחה")
    apply_transition(db, made, "confirmed", Actor("business"))
    db.commit()
    assert "השתנה" not in _one(_mails(db, monkeypatch, made), "ההזמנה אושרה")


# --- the WhatsApp about an order that was approved by itself ------------------------


def test_a_sent_whatsapp_does_not_count_as_told(client, db, flag_on, sent, monkeypatch):  # noqa: F811
    """The «נשלחה» WhatsApp carries no price line (MEH-4467), so a buyer who
    verified her email after it still reads the change in «אושרה»."""
    shop = _auto_shop(db)
    _started(client, db, shop, sent)
    _price(db, shop.bread, 30)
    _Buyer.user.email_verified = False
    db.commit()
    made = _next_week(db, shop)
    row = (
        db.query(ProductOrderNotification)
        .filter_by(order_id=made.id, kind="received", channel="whatsapp")
        .one()
    )
    row.outcome = "sent"
    _verified(db)
    apply_transition(db, made, "confirmed", Actor("business"))
    db.commit()
    assert "השתנה מ-56 ₪ ל-60 ₪." in _one(_mails(db, monkeypatch, made), "ההזמנה אושרה")


def _log(db, order, actor):
    db.add(
        ProductOrderEvent(
            order_id=order.id, from_status="pending", to_status="confirmed", actor=actor
        )
    )
    db.commit()


def _new_order_whatsapp(db, monkeypatch, live, actor="system"):
    monkeypatch.setattr(copies, "AUTO_APPROVED_LIVE", live)
    wire = Wire(monkeypatch)
    shop = Shop(db)
    shop.producer.phone = "0501234567"
    order = due_order(db, shop, "confirmed")
    _log(db, order, actor)
    row = owe_now(db, order, "new_order", "whatsapp")
    outbox.dispatch_due(db)
    return wire, row


def test_an_auto_approved_order_reaches_the_business_by_whatsapp(db, monkeypatch):
    wire, row = _new_order_whatsapp(db, monkeypatch, live=True)
    assert outcome_of(db, row) == ("sent", None, 0)
    [(to, template, _test)] = wire.wa
    assert to == "+972501234567"
    assert isinstance(template, wt.ProductOrderAutoV1)
    body = META_BODIES[template.name]
    assert "אין צורך לאשר" in body and "כדי לאשר" not in body


@pytest.mark.parametrize(
    ("live", "actor"), [(False, "system"), (True, "business")], ids=["not-live", "by-hand"]
)
def test_no_whatsapp_before_meta_or_when_approved_by_hand(db, monkeypatch, live, actor):
    wire, row = _new_order_whatsapp(db, monkeypatch, live, actor)
    assert outcome_of(db, row) == ("skipped", "auto_confirmed", 0)
    assert wire.wa == []


def test_an_extra_destination_hears_it_too(db, monkeypatch):
    from types import SimpleNamespace

    monkeypatch.setattr(copies, "AUTO_APPROVED_LIVE", True)
    wire = Wire(monkeypatch)
    shop = Shop(db)
    order = due_order(db, shop, "confirmed")
    _log(db, order, "system")
    row = SimpleNamespace(kind="new_order")
    destination = SimpleNamespace(
        id=uuid.uuid4(), channel="whatsapp", address="972521112233", step=1
    )
    message = copies._compose_copy(db, row, destination, order, _Clock.now)
    assert message.send() == "sent"
    [(to, template, _test)] = wire.wa
    assert to == "+972521112233" and isinstance(template, wt.ProductOrderAutoV1)
