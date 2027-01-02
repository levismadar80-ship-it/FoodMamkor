"""
Module:   test_order_after_hand_over
Purpose:  After the business hands an order over (MEH-4467). A parcel is on its
          way and not in the buyer's hands: she is told, reads the tracking
          number, and is asked «איך היה?» only after it should have arrived. A
          buyer with no email on file is asked by WhatsApp, under the same
          rules as the email. And an edited order says what changed. All of it
          is switched off today: then nothing new goes out, and the emails that
          were there before still do.
Related:  backend/app/services/product_order_parcel.py,
          product_order_handed_message.py, product_order_update_message.py,
          tests/test_meh3624_order_review_email.py (the email),
          tests/test_order_message_matrix.py (which messages each move owes)
History:  MEH-4467 (creation)
"""

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from app.models.engagement import ProducerReview
from app.models.product_orders import (
    ProducerOrderSettings,
    ProductOrder,
    ProductOrderEvent,
    ProductOrderItem,
    ProductOrderNotification,
)
from app.schemas.product_order_buy import TrackingIn
from app.services import product_order_handed_message as handed_message
from app.services import product_order_outbox as outbox
from app.services import product_order_parcel as parcel
from app.services import product_order_update_message as update_message
from app.services import whatsapp
from app.services.product_order_copy import PRICE_CHANGED_NOTE
from app.services.product_order_edit import _put_back
from app.services.product_order_news import still_relevant
from app.services.product_order_state import Actor, apply_transition
from app.services.product_order_views import buyer_view, review_url
from app.utils.clock import utc_now
from tests._test_meh3263_order_route__common import (  # noqa: F401 — fixture
    Shop,
    flag_on,
)
from tests._test_order_messages__common import order_messages_on  # noqa: F401 — fixture
from tests.conftest import make_user
from tests.test_meh3296_order_notifications import (
    Wire,
    due_order,
    outcome_of,
    owe_now,
    owed,
)

CASES = json.loads(
    (Path(__file__).parent / "fixtures/tracking_number_cases.json").read_text("utf-8")
)["cases"]
NUMBER = "RR123456789IL"
ASK = ("review_request", "whatsapp")


@pytest.fixture(autouse=True)
def _switches(request):
    """The messages as they will be once they are on; a test marked `today`
    sees the site as it is, with them off."""
    if "today" not in request.fixturenames:
        request.getfixturevalue("order_messages_on")


@pytest.fixture
def today():
    """The switches as they are in the code."""


def _parcel(db, shop, status="handed", **over):
    return due_order(
        db,
        shop,
        status,
        fulfilment="shipping",
        delivery_city="חיפה",
        delivery_address="הרצל 1",
        **over,
    )


def _url(order, action):
    return f"/producers/me/product-orders/{order.id}/{action}"


def _fresh(db, order) -> ProductOrder:
    db.expire_all()
    return db.get(ProductOrder, order.id)


# --- while the switches are off (today) ------------------------------------------


def test_the_new_messages_are_off_until_sapir_says(today):
    assert handed_message.SHIPPED_MESSAGES_LIVE is False
    assert handed_message.REVIEW_WHATSAPP_LIVE is False
    assert update_message.ORDER_UPDATES_LIVE is False


@pytest.mark.parametrize("account", [False, True], ids=["guest", "account"])
def test_off_a_parcel_that_leaves_sends_nothing_new(db, monkeypatch, today, account):
    wire = Wire(monkeypatch)
    buyer = make_user(db).id if account else None
    order = _parcel(db, Shop(db), "confirmed", user_id=buyer)
    apply_transition(db, order, "handed", Actor("business"))
    db.commit()
    asked = [("review_request", "email")] if account else []
    assert owed(db, order.id) == asked  # the email that was there before
    outbox.dispatch_due(db)
    assert (wire.wa, wire.mail) == ([], [])


@pytest.mark.parametrize(
    ("kind", "email"),
    [("late", "late_email"), ("items_removed", "items_removed"), ("edited", None)],
)
@pytest.mark.parametrize("account", [False, True], ids=["guest", "account"])
def test_off_a_change_owes_only_the_email_it_owed_before(
    db, today, kind, email, account
):
    buyer = make_user(db).id if account else None
    order = due_order(db, Shop(db), "confirmed", user_id=buyer)
    told = update_message.owe_update(db, order, kind)
    db.commit()
    expected = [(email, "email")] if email and account else []
    assert owed(db, order.id) == expected
    assert told is bool(expected)


@pytest.mark.parametrize(
    ("kind", "status", "channel"),
    [
        ("shipped", "handed", "whatsapp"),
        ("shipped", "handed", "email"),
        ("review_request", "handed", "whatsapp"),
        ("edited", "confirmed", "whatsapp"),
        ("edited_email", "confirmed", "email"),
    ],
)
def test_off_a_message_already_waiting_is_not_sent(  # noqa: PLR0913
    db, monkeypatch, today, kind, status, channel
):
    """The switch went off after the row was written."""
    wire = Wire(monkeypatch)
    order = due_order(db, Shop(db), status, user_id=make_user(db).id)
    row = owe_now(db, order, kind, channel)
    outbox.dispatch_due(db)
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("skipped", outbox.SWITCHED_OFF, 0)
    assert (wire.wa, wire.mail) == ([], [])


def test_off_a_waiting_delay_goes_by_the_email_it_had(db, monkeypatch, today):
    wire = Wire(monkeypatch)
    order = due_order(db, Shop(db), "confirmed", user_id=make_user(db).id)
    order.late_from_start = order.slot_start
    order.handover_start = order.slot_start + timedelta(hours=1)
    order.handover_end = order.slot_end + timedelta(hours=1)
    owe_now(db, order, "late", "whatsapp")
    outbox.dispatch_due(db)
    outbox.dispatch_due(db)
    assert wire.wa == [] and len(wire.mail) == 1


# --- the tracking number ------------------------------------------------------


@pytest.mark.parametrize("case", CASES, ids=lambda c: c["typed"][:20] or "empty")
def test_a_number_is_kept_as_the_carrier_wrote_it_or_refused(case):
    if case["ok"]:
        given = TrackingIn.model_validate({"tracking_number": case["typed"]})
        assert given.tracking_number == case["kept"]
    else:
        with pytest.raises(ValueError):
            TrackingIn.model_validate({"tracking_number": case["typed"]})


def test_handing_a_parcel_over_keeps_its_number_and_tells_the_buyer(
    client, db, monkeypatch, flag_on
):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    buyer = make_user(db, email="parcel@example.com")
    order = _parcel(db, shop, "confirmed", user_id=buyer.id)
    res = client.post(
        _url(order, "handed"), json={"tracking_number": NUMBER}, headers=shop.headers
    )
    assert res.status_code == 200, res.text
    assert res.json()["tracking_number"] == NUMBER
    order = _fresh(db, order)
    assert buyer_view(db, order)["tracking_number"] == NUMBER
    outbox.dispatch_due(db)
    ((_, template, _),) = wire.wa
    assert template.name == "product_order_shipped_v1"
    ((to, subject, body, _),) = wire.mail
    assert to == "parcel@example.com" and "יצאה לדרך" in subject
    assert f"מספר מעקב: {NUMBER}" in body


def test_with_no_number_the_email_says_where_it_will_be(db, monkeypatch):
    wire = Wire(monkeypatch)
    order = _parcel(db, Shop(db), user_id=make_user(db).id)
    owe_now(db, order, "shipped", "email")
    outbox.dispatch_due(db)
    body = wire.mail[0][2]
    assert "מספר מעקב: " not in body and "הוא יופיע בעמוד ההזמנה" in body


def test_the_number_is_added_later_corrected_and_taken_off(client, db, flag_on):
    shop = Shop(db)
    order = _parcel(db, shop)
    for typed, kept in ((NUMBER, NUMBER), ("12345", "12345"), ("", None)):
        res = client.put(
            _url(order, "tracking"),
            json={"tracking_number": typed},
            headers=shop.headers,
        )
        assert res.status_code == 200, res.text
        assert _fresh(db, order).tracking_number == kept


def test_another_business_cannot_write_a_number(client, db, flag_on):
    order = _parcel(db, Shop(db))
    res = client.put(
        _url(order, "tracking"),
        json={"tracking_number": NUMBER},
        headers=Shop(db).headers,
    )
    assert res.status_code == 404
    assert _fresh(db, order).tracking_number is None


@pytest.mark.parametrize(
    ("status", "fulfilment"), [("confirmed", "shipping"), ("handed", "pickup")]
)
def test_only_a_parcel_that_left_has_a_number(client, db, flag_on, status, fulfilment):
    shop = Shop(db)
    order = due_order(db, shop, status, fulfilment=fulfilment)
    res = client.put(
        _url(order, "tracking"),
        json={"tracking_number": NUMBER},
        headers=shop.headers,
    )
    assert res.status_code == 409, res.text
    assert res.json()["detail"]["code"] == "order_tracking_not_sent"
    assert _fresh(db, order).tracking_number is None


def test_a_number_on_a_pickup_order_does_not_hand_it_over(client, db, flag_on):
    shop = Shop(db)
    order = due_order(db, shop, "confirmed")
    res = client.post(
        _url(order, "handed"), json={"tracking_number": NUMBER}, headers=shop.headers
    )
    assert res.status_code == 409, res.text
    assert _fresh(db, order).status == "confirmed"


# --- when a parcel is in her hands ----------------------------------------------


def test_the_day_a_parcel_leaves_nobody_is_asked_for_a_review(db):
    shop = Shop(db)
    now = utc_now()
    sent = _parcel(db, shop, handed_at=now)
    collected = due_order(db, shop, "handed", handed_at=now)
    assert review_url(shop.producer, sent) is None
    assert review_url(shop.producer, collected) is not None
    sent.handed_at = now - timedelta(hours=25)
    assert review_url(shop.producer, sent) is not None


@pytest.mark.parametrize(
    ("days", "asked"),
    [
        # Sent on Wednesday 6/1/2027 at 12:00 in Israel. Friday and Saturday are
        # no delivery days; the question comes a day after the last one.
        (1, datetime(2027, 1, 8, 10, tzinfo=UTC)),
        (2, datetime(2027, 1, 11, 10, tzinfo=UTC)),
        (None, datetime(2027, 1, 14, 10, tzinfo=UTC)),
    ],
)
def test_a_parcel_is_asked_about_after_the_days_the_business_gave(db, days, asked):
    shop = Shop(db)
    db.query(ProducerOrderSettings).filter_by(producer_id=shop.producer.id).update(
        {"shipping_transit_days": days}
    )
    order = _parcel(db, shop)
    left = datetime(2027, 1, 6, 10, tzinfo=UTC)
    assert parcel.ask_how_it_was_at(db, order, left) == asked


# --- «איך היה?» to a buyer with no email on file ----------------------------------


def _ask(db, shop, **over):
    return owe_now(db, due_order(db, shop, "handed", **over), *ASK)


def test_a_guest_is_asked_once_per_business(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop, other = Shop(db), Shop(db)
    first = _ask(db, shop)
    outbox.dispatch_due(db)
    again, elsewhere = _ask(db, shop), _ask(db, other)
    outbox.dispatch_due(db)
    assert outcome_of(db, first)[0] == "sent"
    assert outcome_of(db, again) == ("skipped", "asked_before", 0)
    assert outcome_of(db, elsewhere)[0] == "sent"
    names = {template.name for _, template, _ in wire.wa}
    assert names == {"product_order_review_v1"} and len(wire.wa) == 2
    assert "/order/" in wire.wa[0][1].link  # her order page, which has the button


def test_a_guest_who_reviewed_with_an_account_of_the_same_phone_is_not_asked(
    db, monkeypatch
):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    buyer = make_user(db)
    due_order(db, shop, "handed", user_id=buyer.id)
    db.add(ProducerReview(producer_id=shop.producer.id, user_id=buyer.id, stars=5))
    db.commit()
    row = _ask(db, shop)
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("skipped", "already_reviewed", 0)
    assert wire.wa == []


@pytest.mark.parametrize(
    ("change", "code"),
    [
        (lambda shop, buyer: setattr(shop.producer, "status", "pending"), "not_live"),
        (lambda shop, buyer: setattr(buyer, "is_blocked", True), "not_eligible"),
    ],
    ids=["business-not-approved", "buyer-blocked"],
)
def test_no_whatsapp_when_it_should_not_go(db, monkeypatch, change, code):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    buyer = make_user(db)
    buyer.email_verified = False  # so she is asked by WhatsApp
    change(shop, buyer)
    db.commit()
    row = _ask(db, shop, user_id=buyer.id)
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("skipped", code, 0)
    assert wire.wa == []


def test_an_address_asked_after_a_workshop_is_not_asked_by_whatsapp(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop, buyer = Shop(db), make_user(db)
    buyer.email_verified = False
    db.commit()
    monkeypatch.setattr(
        "app.services.product_order_handed_message.asked_after_signup",
        lambda _db, producer_id, *, email, phone: (
            (email, producer_id) == (buyer.email, shop.producer.id)
        ),
    )
    row = _ask(db, shop, user_id=buyer.id)
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("skipped", "asked_before", 0)
    assert wire.wa == []


def test_an_undone_hand_over_tells_nobody_the_parcel_left(db, monkeypatch):
    wire = Wire(monkeypatch)
    order = _parcel(db, Shop(db), "confirmed")
    owe_now(db, order, "shipped", "whatsapp")
    outbox.dispatch_due(db)
    assert wire.wa == []


# --- an order the business edited -------------------------------------------------


def _edited(db, shop, *notes, **over):
    order = due_order(db, shop, "confirmed", pickup_code="7171", **over)
    db.add(
        ProductOrderItem(order_id=order.id, name="חלה", qty=2, unit_price_agorot=2800)
    )
    for hours_ago, note in notes:
        db.add(
            ProductOrderEvent(
                order_id=order.id,
                from_status="confirmed",
                to_status="confirmed",
                actor="business",
                note=note,
                created_at=utc_now() - timedelta(hours=hours_ago),
            )
        )
    db.commit()
    db.refresh(order)
    return order


ITEMS, PRICE = "חלה: כמות 2 במקום 1", f"{PRICE_CHANGED_NOTE} 60 ₪"


@pytest.mark.parametrize(
    ("notes", "said"),
    [
        ([(0, ITEMS)], "רשימת המוצרים השתנתה"),
        ([(0, PRICE)], "המחיר הסופי השתנה"),
        # The price set again a moment after the products: the products say more.
        ([(0.1, ITEMS), (0, PRICE)], "רשימת המוצרים השתנתה"),
        # The products changed yesterday, and she was told then.
        ([(24, ITEMS), (0, PRICE)], "המחיר הסופי השתנה"),
    ],
)
def test_an_edit_says_what_changed(db, monkeypatch, notes, said):
    wire = Wire(monkeypatch)
    order = _edited(db, Shop(db), *notes)
    row = owe_now(db, order, "edited", "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, row)[0] == "sent"
    assert wire.wa[0][1].update.replace("\u200e", "") == f"{said}. הסכום החדש: 56 ₪"


def test_a_paid_order_is_not_asked_for_money_again(db, monkeypatch):
    wire = Wire(monkeypatch)
    order = _edited(db, Shop(db), (0, ITEMS), paid_at=utc_now())
    owe_now(db, order, "edited", "whatsapp")
    outbox.dispatch_due(db)
    assert wire.wa[0][1].update == "רשימת המוצרים השתנתה"


def test_an_edit_the_whatsapp_cannot_deliver_goes_by_email(db, monkeypatch):
    wire = Wire(monkeypatch, wa_outcome=whatsapp.OUTCOME_OPTED_OUT)
    buyer = make_user(db, email="edited@example.com")
    order = _edited(db, Shop(db), (0, ITEMS), user_id=buyer.id)
    owe_now(db, order, "edited", "whatsapp")
    outbox.dispatch_due(db)
    ((to, _, body, _),) = wire.mail
    assert to == "edited@example.com"
    assert "רשימת המוצרים בהזמנה שלכם" in body and "2 × חלה" in body
    # Part of it may be paid already, so it is not asked for.
    assert "הסכום החדש: 56 ₪" in body and "לתשלום" not in body


def test_two_changes_in_a_row_are_one_message_and_a_later_one_is_another(
    db, monkeypatch
):
    wire = Wire(monkeypatch)
    order = _edited(db, Shop(db), (0, ITEMS))

    def change():
        update_message.owe_update(db, order, "edited")
        db.commit()

    change()
    outbox.dispatch_due(db)
    assert wire.wa == []  # it settles first
    change()
    rows = db.query(ProductOrderNotification).filter_by(order_id=order.id)
    assert rows.count() == 1
    outbox.dispatch_due(db, utc_now() + timedelta(minutes=6))
    assert len(wire.wa) == 1
    order = _fresh(db, order)
    change()
    outbox.dispatch_due(db, utc_now() + timedelta(minutes=6))
    assert len(wire.wa) == 2


def test_handing_over_after_an_edit_drops_the_edit(db, monkeypatch):
    wire = Wire(monkeypatch)
    order = _edited(db, Shop(db), (0, ITEMS))
    update_message.owe_update(db, order, "edited")
    apply_transition(db, order, "handed", Actor("business"))
    db.commit()
    outbox.dispatch_due(db, utc_now() + timedelta(minutes=6))
    assert wire.wa == []


def test_a_parcel_that_left_right_after_an_edit_still_tells_what_changed(
    db, monkeypatch
):
    """She does not see it until it arrives."""
    wire = Wire(monkeypatch)
    order = _edited(db, Shop(db), (0, ITEMS), fulfilment="shipping")
    update_message.owe_update(db, order, "edited")
    apply_transition(db, order, "handed", Actor("business"))
    db.commit()
    outbox.dispatch_due(db, utc_now() + timedelta(minutes=6))
    names = {template.name for _, template, _ in wire.wa}
    assert names == {"product_order_shipped_v1", "product_order_updated_v1"}


def test_what_ran_out_last_is_named_first_and_what_is_back_is_not(db, monkeypatch):
    wire = Wire(monkeypatch)

    def gone(*names):
        return [
            {"name": n, "variant_name": None, "qty": 1, "price_unit": "unit"}
            for n in names
        ]

    order = _edited(db, Shop(db), removed_items=gone("עוגה", "פיתה"))
    owe_now(db, order, "items_removed", "whatsapp")
    outbox.dispatch_due(db)
    assert "אזל והוסר מההזמנה: פיתה, עוגה." in wire.wa[0][1].update
    back = ProductOrderItem(name="עוגה", qty=1, unit_price_agorot=100)
    _put_back(order, [back])
    assert [item["name"] for item in order.removed_items] == ["פיתה"]
    _put_back(order, [ProductOrderItem(name="פיתה", qty=1, unit_price_agorot=100)])
    db.commit()
    row = db.query(ProductOrderNotification).filter_by(order_id=order.id).one()
    assert not still_relevant(row, _fresh(db, order), utc_now())
