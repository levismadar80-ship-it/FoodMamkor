"""The buyer's order emails give one fact per line, so the email frame draws
them as a details card (screen survey 23/12, topic 9). Before, the day, the
hour and the sum sat inside one paragraph.

Each case sends the real email through the outbox and reads what went out.
"""

import re

import pytest

from app.models.product_orders import ProductOrderItem
from app.services import product_order_outbox as outbox
from app.services.email_layout import text_to_html
from app.utils.clock import utc_now
from tests.conftest import make_user
from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import Wire, due_order, owe_now

PLACE = "דרום, הגפן 2, חדרה"
STATUS = {"received": "pending", "confirmed": "confirmed", "ready_email": "ready"}


def _send(db, monkeypatch, kind, *, items=True, **over):
    wire = Wire(monkeypatch)
    buyer = make_user(db, email="facts@example.com")
    order = due_order(db, Shop(db), STATUS[kind], user_id=buyer.id, **over)
    if items:
        db.add(
            ProductOrderItem(
                order_id=order.id, name="חלה", qty=2, unit_price_agorot=2800
            )
        )
        db.commit()
        db.refresh(order)
    owe_now(db, order, kind, "email")
    outbox.dispatch_due(db)
    ((_, subject, body, _),) = wire.mail
    return subject, body


def _facts(body):
    """The lines between the opening sentence and the order link, or the
    «cancel until» line that stands before that link."""
    return re.split("\n(?:אפשר לבטל עד |לפרטי ההזמנה: )", body)[0].split("\n")[1:]


def _labels(body):
    return [line.split(":")[0] for line in _facts(body) if ": " in line]


@pytest.mark.parametrize("kind", ["confirmed", "ready_email"])
def test_a_pickup_names_day_hour_place_and_sum_on_their_own_lines(
    db, monkeypatch, kind
):
    _, body = _send(db, monkeypatch, kind, place_label=PLACE, pickup_code="0427")
    code, day, hour, how, place, heading, item, total = _facts(body)
    assert code == "המספר שאומרים באיסוף: 0427"
    assert re.fullmatch(r"תאריך: יום \S+ \d{1,2}\.\d{1,2}", day)
    assert re.fullmatch(r"שעה: \d\d:\d\d–\d\d:\d\d", hour)
    assert how == "אופן קבלה: איסוף"
    assert place == f"כתובת לאיסוף: {PLACE}"
    assert heading == "מה הזמנתם:" and item.startswith("2 × חלה · ")
    assert total == "לתשלום: 56 ₪"


@pytest.mark.parametrize(
    ("kind", "over"),
    [
        (
            "received",
            {"pickup_code": "0427"},
        ),  # not approved yet: the order page hides it too
        ("confirmed", {"fulfilment": "delivery", "pickup_code": "0427"}),
        ("confirmed", {"pickup_code": None}),
    ],
)
def test_no_number_where_nobody_asks_for_it(db, monkeypatch, kind, over):
    _, body = _send(db, monkeypatch, kind, **over)
    assert "המספר שאומרים" not in body


def test_the_received_email_does_not_name_the_address_yet(db, monkeypatch):
    """The buyer sees the pickup address once the business confirmed."""
    _, body = _send(db, monkeypatch, "received", place_label=PLACE)
    assert PLACE not in body and "כתובת" not in body
    assert _labels(body) == ["תאריך", "שעה", "אופן קבלה", "לתשלום"]


def test_a_delivery_has_no_pickup_address_line(db, monkeypatch):
    _, body = _send(db, monkeypatch, "confirmed", fulfilment="delivery")
    assert _labels(body) == ["תאריך", "שעה", "אופן קבלה", "לתשלום"]
    assert "אופן קבלה: משלוח" in body


def test_a_shipped_order_has_a_day_and_no_hour(db, monkeypatch):
    _, body = _send(db, monkeypatch, "confirmed", fulfilment="shipping")
    assert _labels(body) == ["תאריך", "אופן קבלה", "לתשלום"]
    assert _facts(body)[0].endswith("(יום יציאת החבילה)")


def test_an_hour_still_open_says_so_once(db, monkeypatch):
    _, body = _send(db, monkeypatch, "confirmed", time_coordinated=True)
    assert "\nשעה: בתיאום\n" in body


@pytest.mark.parametrize("kind", ["confirmed", "ready_email"])
def test_a_paid_order_has_no_sum_line(db, monkeypatch, kind):
    _, body = _send(db, monkeypatch, kind, paid_at=utc_now())
    assert "לתשלום" not in body


@pytest.mark.parametrize("kind", ["received", "confirmed", "ready_email"])
@pytest.mark.parametrize("items", [True, False], ids=["items", "no-items"])
def test_the_facts_are_one_card_with_the_sum_as_its_total(db, monkeypatch, kind, items):
    subject, body = _send(db, monkeypatch, kind, items=items)
    html = text_to_html(subject, body)
    assert html.count("background:#faf7f2") == 1  # one card, not split
    card = html.split("background:#faf7f2")[1].split("</table>\n")[0]
    for label in ("תאריך", "שעה", "אופן קבלה", "לתשלום"):
        assert f">{label}</td>" in card, label
    assert re.search(r"font-weight:bold;[^>]*>[\d.,]+\u00a0₪</td>", card)
    assert "\n\n\n" not in body and ": \n" not in body
