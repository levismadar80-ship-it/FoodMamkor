"""MEH-4467 — a buyer who paid only a deposit on a surprise bag still owes the
balance at pickup. The reminder, her page and the business's list say so.

Before this, «סמן כשולם» on a deposit made the reminder say «ובאיסוף רק
אומרים את הקוד», and a link the business removed since made a buyer who had
paid ahead read the whole price again.
"""

# ruff: noqa: F811 — fixtures reused from test_rescue.py are injected by name.

import pytest

from app.models.models import RescueOrder
from app.services.booking_copy import BAG_PAID
from app.services.rescue_emails import render_reservation_email
from app.services.rescue_reminders import _reminder_card
from app.utils.clock import utc_now
from tests.conftest import auth_header
from tests.test_meh3897_prepay_emails import (  # noqa: F401
    ADVANCE,
    DEPOSIT,
    _pay,
    _reserve,
    outbox,
)
from tests.test_rescue import _seed_offer, rescue_on, shop  # noqa: F401

NO_LINK = {"methods": ["cash"], "timing": "on_pickup", "note": None}
REST = "באיסוף אומרים את הקוד ומשלמים את היתרה."


@pytest.fixture
def bag(client, db, shop, rescue_on, outbox):
    """reserve(info, paid=…, then=…) → (order id, buyer): a bag reserved under
    `info`, marked paid or not, and the business's payment settings changed to
    `then` afterwards."""

    def reserve(info, *, paid=False, then=None):
        _pay(db, shop["producer"].id, info)
        offer = _seed_offer(db, shop["location"])
        buyer, out = _reserve(client, db, offer, "dep4467@example.com")
        if paid:
            r = client.post(
                f"/rescue/orders/{out['id']}/paid",
                json={"paid": True},
                headers=auth_header(shop["owner"]),
            )
            assert r.status_code == 200, r.text
        if then is not None:
            _pay(db, shop["producer"].id, then)
        return out["id"], buyer

    return reserve


def _reminder(db, oid):
    db.expire_all()
    card = _reminder_card(db.get(RescueOrder, oid), utc_now(), "he")
    _s, body, html = render_reservation_email(card, subject="תזכורת")
    return body, html


@pytest.mark.parametrize("then", [None, NO_LINK, ADVANCE])
def test_a_paid_deposit_is_reminded_of_the_balance(db, bag, then):
    # Her own terms count: a link removed or changed since does not hide it.
    oid, _buyer = bag(DEPOSIT, paid=True, then=then)
    for text in _reminder(db, oid):
        assert "המקדמה התקבלה" in text
        assert REST in text
        assert "15" in text  # the bag's price: the deposit's size is not ours
        assert BAG_PAID not in text and "לתשלום" not in text


@pytest.mark.parametrize("then", [None, NO_LINK, DEPOSIT])
def test_a_bag_paid_in_full_still_only_says_the_code(db, bag, then):
    oid, _buyer = bag(ADVANCE, paid=True, then=then)
    for text in _reminder(db, oid):
        assert BAG_PAID in text and "יתרה" not in text and "משלמים" not in text


@pytest.mark.parametrize("info", [ADVANCE, DEPOSIT])
def test_a_link_removed_since_never_asks_for_the_whole_price_again(db, bag, info):
    oid, _buyer = bag(info, then=NO_LINK)
    for text in _reminder(db, oid):
        assert "אומרים אותו באיסוף ומשלמים" not in text
        assert "אם כבר שילמתם, משלמים רק מה שנשאר" in text


def test_before_the_mark_the_reminder_asks_by_her_own_terms(db, bag):
    # Reserved with a deposit; the business now takes the whole price ahead.
    oid, _buyer = bag(DEPOSIT, then=ADVANCE)
    for text in _reminder(db, oid):
        assert "מבקש מקדמה" in text and "לשלם מראש" not in text


def test_an_old_bag_without_terms_marked_paid_reads_the_business_timing(db, bag):
    # Reserved before the column: no terms on the row, and the link is gone.
    oid, _buyer = bag(DEPOSIT, paid=True, then={**DEPOSIT, "link": None})
    db.get(RescueOrder, oid).prepay_timing = None
    db.commit()
    for text in _reminder(db, oid):
        assert "המקדמה התקבלה" in text and REST in text


def test_a_bag_paid_at_the_counter_is_unchanged(db, bag):
    oid, _buyer = bag(NO_LINK)
    body, _html = _reminder(db, oid)
    assert "אומרים אותו באיסוף ומשלמים 15 ₪." in body


@pytest.mark.parametrize(
    ("info", "then", "terms"),
    [
        (DEPOSIT, None, "deposit"),
        (DEPOSIT, NO_LINK, "deposit"),
        (ADVANCE, DEPOSIT, "advance"),
        (NO_LINK, None, None),
        (NO_LINK, DEPOSIT, "deposit"),
    ],
)
def test_both_screens_read_the_reservations_own_terms(
    client, bag, shop, info, then, terms
):
    oid, buyer = bag(info, then=then)
    for url, user in (
        ("/rescue/orders/mine", buyer),
        ("/producers/me/rescue/orders", shop["owner"]),
    ):
        r = client.get(url, headers=auth_header(user))
        assert r.status_code == 200, r.text
        (row,) = [o for o in r.json() if o["id"] == oid]
        assert row["prepay_timing"] == terms, url
