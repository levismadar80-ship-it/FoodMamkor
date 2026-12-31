"""MEH-4467 — a customer who pays ahead and then orders less, or leaves the
site, is owed money by the business. The business hears about it.

1. She lowers her quantity in a group buy (PATCH /group-buys/{id}/commit).
2. She deletes her account while she is in a group buy or holds a bag.
"""

# ruff: noqa: F811 — fixtures reused from test_rescue.py are injected by name.

from datetime import timedelta
from decimal import Decimal

import pytest

from app.models.models import GroupBuyCommit, RescueOrder
from app.utils.clock import utc_now
from tests.conftest import auth_header
from tests.test_meh3897_prepay_emails import (  # noqa: F401
    ADVANCE,
    DEPOSIT,
    _group,
    _pay,
    _reserve,
    notes,
    outbox,
)
from tests.test_rescue import _seed_offer, rescue_on, shop  # noqa: F401

ON_PICKUP = {"methods": ["cash"], "timing": "on_pickup", "note": None}
DELETE = {"password": "Zx7Yp9Mq2Lr4"}


def _commit(db, gb, user):
    db.expire_all()
    return db.query(GroupBuyCommit).filter_by(group_buy_id=gb.id, user_id=user.id).one()


def _lower(client, db, gb, user, quantity, have=3):
    row = _commit(db, gb, user)
    row.quantity = have
    db.commit()
    return client.patch(
        f"/group-buys/{gb.id}/commit",
        json={"quantity": quantity},
        headers=auth_header(user),
    )


# --- 1. a lower quantity in a group buy ----------------------------------------


def test_lowering_after_paying_ahead_tells_the_business_the_difference(
    client, db, notes
):
    gb, _owner, (_a, b) = _group(db)
    r = _lower(client, db, gb, b, 1)
    assert r.status_code == 200, r.text
    assert _commit(db, gb, b).quantity == 1
    ((to, subject, body),) = notes
    assert to == "gbowner3897@example.com"
    assert "רכש קמח מלא" in subject
    assert "מ-3 ל-1" in body and "1001" in body
    assert "180 ₪" in body  # 3 × 90 less 1 × 90
    assert "270" not in body  # never the whole payment: she is still in
    # She may have paid before she raised it, so «ההפרש ששולם» would be a guess.
    assert "אם התשלום מראש על 3 כבר התקבל, ההפרש הוא 180 ₪." in body


def test_a_deposit_names_no_amount(client, db, notes):
    gb, _owner, (_a, b) = _group(db, info=DEPOSIT)
    assert _lower(client, db, gb, b, 1).status_code == 200
    ((_to, _s, body),) = notes
    assert "מקדמה" in body
    assert "₪" not in body  # a deposit's size is the business's


@pytest.mark.parametrize("quantity", [3, 4])
def test_the_same_or_a_higher_quantity_sends_nothing(client, db, notes, quantity):
    gb, _owner, (_a, b) = _group(db)
    assert _lower(client, db, gb, b, quantity).status_code == 200
    assert notes == []


def test_a_group_never_funded_sends_nothing(client, db, notes):
    gb, _owner, (_a, b) = _group(db, funded=False)
    assert _lower(client, db, gb, b, 1).status_code == 200
    assert notes == []


def test_a_group_paid_at_pickup_sends_nothing(client, db, notes):
    gb, _owner, (_a, b) = _group(db, info=ON_PICKUP)
    assert _lower(client, db, gb, b, 1).status_code == 200
    assert notes == []


def test_a_group_that_was_funded_and_fell_back_still_counts(client, db, notes):
    gb, _owner, (_a, b) = _group(db)
    gb.status = "open"
    db.commit()
    assert _lower(client, db, gb, b, 2).status_code == 200
    ((_to, _s, body),) = notes
    assert "90 ₪" in body


def test_a_group_whose_price_is_still_open_sends_nothing(client, db, notes):
    # Tiers or a big-buyer price: nobody is shown the link before the freeze.
    gb, _owner, (_a, b) = _group(db)
    gb.bulk_min_units, gb.bulk_price_per_unit = 10, Decimal("80")
    db.commit()
    assert _lower(client, db, gb, b, 1).status_code == 200
    assert notes == []


def test_a_broken_note_never_fails_the_change(client, db, notes, monkeypatch):
    import app.services.prepay_refunds as refunds
    from sqlalchemy import text

    gb, _owner, (_a, b) = _group(db)
    monkeypatch.setattr(
        refunds, "owner_emails", lambda d, *_a: d.execute(text("select 1/0"))
    )
    assert _lower(client, db, gb, b, 1).status_code == 200
    assert notes == []
    assert _commit(db, gb, b).quantity == 1


# --- 2. an account that is deleted ----------------------------------------------


def _delete_account(client, user):
    r = client.post("/auth/me/delete", json=DELETE, headers=auth_header(user))
    assert r.status_code == 200, r.text


@pytest.mark.parametrize("status", ["funded", "open"])
def test_deleting_the_account_tells_the_group_business(client, db, notes, status):
    gb, _owner, (_a, b) = _group(db)
    gb.status = status  # «open»: funded once, then fell back
    db.commit()
    _delete_account(client, b)
    ((to, _s, body),) = notes
    assert to == "gbowner3897@example.com"
    assert "1001" in body and "180 ₪" in body
    assert "m1-3897" not in body  # the account is gone; the code is enough


def _past_deadline(db, gb, *, pickup_over=False):
    now = utc_now()
    gb.deadline = now - timedelta(hours=2)
    gb.pickup_starts_at = now - timedelta(hours=1)
    gb.pickup_ends_at = now + timedelta(hours=-0.5 if pickup_over else 1)
    db.commit()


@pytest.mark.parametrize("info", [ADVANCE, DEPOSIT])
def test_after_the_deadline_the_business_decides_what_it_returns(
    client, db, notes, info
):
    # By then the buyer's own leave is refused, so nothing is owed for sure.
    gb, _owner, (_a, b) = _group(db, info=info)
    _past_deadline(db, gb)
    _delete_account(client, b)
    ((_to, _s, body),) = notes
    assert "בוטלה עכשיו, אחרי המועד האחרון (קוד האיסוף 1001)." in body
    assert "ההחזר הוא באחריותכם, לפי תנאי הביטול שלכם ולפי החוק." in body
    assert "צריך להחזיר" not in body
    assert ("180 ₪" in body) == (info is ADVANCE)


def test_after_the_pickup_is_over_nothing_is_sent(client, db, notes):
    gb, _owner, (_a, b) = _group(db)
    _past_deadline(db, gb, pickup_over=True)
    _delete_account(client, b)
    assert notes == []


def test_deleting_the_account_in_a_group_nobody_paid_sends_nothing(client, db, notes):
    gb, _owner, (_a, b) = _group(db, funded=False)
    _delete_account(client, b)
    assert notes == []


def test_deleting_the_account_after_the_group_closed_sends_nothing(client, db, notes):
    gb, _owner, (_a, b) = _group(db)
    gb.status = "fulfilled"
    db.commit()
    _delete_account(client, b)
    assert notes == []


def test_deleting_the_account_tells_the_bag_business(
    client, db, shop, rescue_on, outbox
):
    _pay(db, shop["producer"].id, ADVANCE)
    offer = _seed_offer(db, shop["location"])
    buyer, out = _reserve(client, db, offer, "gone4467@example.com", qty=2)
    outbox.clear()
    _delete_account(client, buyer)
    ((to, _s, body),) = [m for m in outbox if m[0] == "owner@example.com"]
    assert out["pickup_code"] in body and "30 ₪" in body
    assert "gone4467" not in body


def _late(db, offer, *, over=False, paid=False):
    now = utc_now()
    offer.cancel_until = now - timedelta(hours=2)
    offer.pickup_start = now - timedelta(hours=1)
    offer.pickup_end = now + timedelta(hours=-0.5 if over else 1)
    if paid:
        db.query(RescueOrder).filter_by(offer_id=offer.id).update({"paid_at": now})
    db.commit()


@pytest.mark.parametrize(
    ("info", "paid", "line"),
    [
        (ADVANCE, False, "אם התשלום מראש כבר התקבל, "),
        (DEPOSIT, False, "אם המקדמה כבר התקבלה, "),
        (ADVANCE, True, "סימנתם שהתשלום מראש התקבל. "),
        (DEPOSIT, True, "סימנתם שהמקדמה התקבלה. "),
    ],
)
def test_a_bag_past_its_free_cancel_leaves_the_refund_to_the_business(
    client, db, shop, rescue_on, outbox, info, paid, line
):
    _pay(db, shop["producer"].id, info)
    offer = _seed_offer(db, shop["location"])
    buyer, out = _reserve(client, db, offer, "late4467@example.com")
    _late(db, offer, paid=paid)
    outbox.clear()
    _delete_account(client, buyer)
    ((_to, _s, body),) = [m for m in outbox if m[0] == "owner@example.com"]
    assert (
        "שריון של סל אחד בוטל עכשיו, אחרי מועד הביטול החינמי "
        f"(קוד האיסוף {out['pickup_code']})."
    ) in body
    assert line + "ההחזר הוא באחריותכם, לפי תנאי הביטול שלכם ולפי החוק." in body
    assert "צריך להחזיר" not in body


def test_a_bag_whose_pickup_is_over_sends_nothing(client, db, shop, rescue_on, outbox):
    # Collected or a no-show: there is nothing left to return.
    _pay(db, shop["producer"].id, ADVANCE)
    offer = _seed_offer(db, shop["location"])
    buyer, _out = _reserve(client, db, offer, "over4467@example.com")
    _late(db, offer, over=True, paid=True)
    outbox.clear()
    _delete_account(client, buyer)
    assert [m for m in outbox if m[0] == "owner@example.com"] == []


def test_deleting_the_account_with_a_counter_bag_says_no_word_of_a_refund(
    client, db, shop, rescue_on, outbox
):
    offer = _seed_offer(db, shop["location"])
    buyer, _out = _reserve(client, db, offer, "counter4467@example.com")
    outbox.clear()
    _delete_account(client, buyer)
    [news] = [m for m in outbox if m[0] == "owner@example.com"]
    assert "אין צורך לשמור" in news[2]  # the bag is free again
    assert "החזר" not in news[2] and "תשלום" not in news[2]


def test_a_broken_bag_note_never_blocks_the_deletion(
    client, db, shop, rescue_on, outbox, monkeypatch
):
    import app.services.rescue_business_emails as mod
    from sqlalchemy import text

    from app.models.models import User

    _pay(db, shop["producer"].id, ADVANCE)
    offer = _seed_offer(db, shop["location"])
    buyer, _out = _reserve(client, db, offer, "broken4467@example.com")
    monkeypatch.setattr(
        mod, "owner_emails", lambda d, *_a: d.execute(text("select 1/0"))
    )
    _delete_account(client, buyer)
    db.expire_all()
    assert db.query(User).filter_by(email="broken4467@example.com").count() == 0
