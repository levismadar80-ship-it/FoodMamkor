"""MEH-4448 — kill the app/services/prepay_refunds.py mutants that survived
once the mutation harness ran for real (8/12/2026): the refund note's text
and fallbacks, how it is sent, and a group buy's per-order amount (with tiers
and «הנחת כמות», MEH-4439). Log text is explained in
backend/mutation-survivors.txt.
"""

from contextlib import nullcontext
from datetime import timedelta
from decimal import Decimal
from types import SimpleNamespace

import pytest

from app.config import settings
from app.models.models import GroupBuyCommit
from app.services import prepay_refunds as pr
from app.utils.clock import utc_now
from tests.test_meh3897_prepay_emails import DEPOSIT, _group

PATH = "/producer/dashboard/group-buys"
ASK_DEPOSIT = "אם המקדמה כבר התקבלה, צריך להחזיר אותה באותה דרך שבה שולמה."
ASK_PAID = "אם התשלום מראש כבר התקבל, צריך להחזיר אותו באותה דרך שבה שולם."


# ── the note to the business ────────────────────────────────────────────────


def test_an_all_deposit_note_names_codes_only_and_asks_for_the_deposit():
    body = pr._refund_body("פתיחה.", [("A1", 5000, True), (None, 5000, True)], PATH)
    assert body == (
        "שלום,\n\n"
        f"פתיחה.\n{ASK_DEPOSIT}\n\n"
        "• קוד A1\n"
        "• הצטרפות בלי קוד איסוף"
        f"\n\nאפשר לראות הכל בלוח הבקרה:\n{settings.frontend_url}{PATH}\n\n"
        "צוות מהמקור"
    )


def test_a_note_with_a_payment_asks_for_the_payment_back():
    body = pr._refund_body("פתיחה.", [("B2", 4500, False), (None, 0, True)], PATH)
    assert f"\n{ASK_PAID}\n" in body
    assert "• קוד B2: 45 ₪" in body
    assert "• הצטרפות בלי קוד איסוף: מקדמה" in body


def test_a_leave_note_leaves_the_refund_to_the_business_terms():
    terms = "ההחזר הוא באחריותכם, לפי תנאי הביטול שלכם ולפי החוק."
    paid = pr._refund_body("פתיחה.", [("A1", 5000, False)], PATH, by_customer=True)
    deposit = pr._refund_body("פתיחה.", [("A1", 5000, True)], PATH, by_customer=True)
    assert f"\nאם התשלום מראש כבר התקבל, {terms}\n" in paid
    assert f"\nאם המקדמה כבר התקבלה, {terms}\n" in deposit
    assert "צריך להחזיר" not in paid + deposit


def test_a_row_without_a_business_reads_its_own_terms():
    # Kills `producer.payment_info if producer or True` (None has no payment_info).
    assert pr._timing(SimpleNamespace(prepay_timing="deposit"), None) == "deposit"


def test_each_note_is_sent_as_a_prepay_refund_with_its_test_flag(monkeypatch):
    sent = []
    monkeypatch.setattr(pr, "send_email", lambda *a, **kw: sent.append((a, kw)))
    pr.send_mails(
        [
            ("a@example.com", "נושא", "גוף", True),
            ("b@example.com", "נושא", "גוף", False),
        ]
    )
    assert [kw for _, kw in sent] == [
        {"test_cause": True, "kind": "prepay_refund"},
        {"test_cause": False, "kind": "prepay_refund"},
    ]


# ── a group buy's amounts ───────────────────────────────────────────────────


def _gb(**kw):
    values = dict(
        price_per_unit_group=Decimal("12.00"),
        price_tiers=None,
        final_price_per_unit=None,
        bulk_min_units=None,
        bulk_price_per_unit=None,
        max_units=None,
        status="funded",
        funded_notified_at=None,
        producer=SimpleNamespace(payment_info=None),
        commits=[],
    )
    values.update(kw)
    return SimpleNamespace(**values)


def _commit(quantity, code="C1"):
    return SimpleNamespace(quantity=quantity, pickup_code=code, prepay_timing="advance")


def test_a_join_without_a_quantity_owes_one_unit_at_the_group_price():
    # Kills `quantity or 1 → or 2` in both places of _gb_agorot: with a
    # «הנחת כמות» from 2 units, a one-unit order must not get it.
    gb = _gb(bulk_min_units=2, bulk_price_per_unit=Decimal("9.00"))
    assert pr._gb_agorot(gb, _commit(None), 1) == 1200


def test_the_group_units_decide_the_tier_of_each_order():
    # Kills `group_units → None` in _gb_agorot and _gb_items, and
    # `committed_units(gb.commits or commits)` mutated: the tier is reached by
    # the whole group (10 + 20), not by the leaving order alone.
    mine, other = _commit(10, "M1"), _commit(20, "O1")
    gb = _gb(price_tiers=[{"min_units": 30, "price": "10.00"}], commits=[mine, other])
    assert pr._gb_items(gb, [mine]) == [("M1", 10 * 1000, False)]


def test_a_funded_group_could_have_been_paid_before_the_funded_mail_went_out():
    # Kills `status == "funded"` mutated.
    assert pr._gb_could_be_paid(_gb(status="funded", funded_notified_at=None)) is True
    assert pr._gb_could_be_paid(_gb(status="open", funded_notified_at=None)) is False


# ── MEH-4467: a lower quantity, a late leave, a deleted account ─────────────

TERMS = "ההחזר הוא באחריותכם, לפי תנאי הביטול שלכם ולפי החוק."
FOOT = f"\n\nאפשר לראות הכל בלוח הבקרה:\n{settings.frontend_url}{PATH}\n\nצוות מהמקור"


@pytest.fixture
def one_owner(monkeypatch):
    seen = []

    def emails(db, producer):
        seen.append((db, producer))
        return ["owner@example.com"]

    monkeypatch.setattr(pr, "owner_emails", emails)
    return seen


FAKE_DB = SimpleNamespace(begin_nested=nullcontext)


def _named_gb(**kw):
    values = dict(
        title="קמח  מלא\nכפרי",
        producer=SimpleNamespace(payment_info=None, is_test=False),
    )
    values.update(kw)
    return _gb(**values)


def _lowered(gb, mine, before):
    return pr.group_buy_lowered_mails(FAKE_DB, gb, mine, before)


def test_the_lowered_note_word_for_word(one_owner):
    mine = _commit(1)
    gb = _named_gb(commits=[mine, _commit(5, "O1")])
    assert _lowered(gb, mine, 3) == [
        (
            "owner@example.com",
            'הכמות ירדה בהצטרפות לקבוצה "קמח מלא כפרי"',
            "שלום,\n\n"
            'הכמות בהצטרפות אחת לקבוצה "קמח מלא כפרי" (קוד האיסוף C1) ירדה מ-3 ל-1.\n'
            f"אם התשלום מראש על 3 כבר התקבל, ההפרש הוא 24 ₪. {TERMS}" + FOOT,
            False,
        )
    ]
    assert one_owner == [(FAKE_DB, gb.producer)]


def test_the_lowered_note_on_a_deposit_without_a_code_or_a_title(one_owner):
    mine = SimpleNamespace(quantity=2, pickup_code=None, prepay_timing="deposit")
    ((_to, subject, body, _t),) = _lowered(
        _named_gb(title=None, commits=[mine]), mine, 3
    )
    assert subject == 'הכמות ירדה בהצטרפות לקבוצה ""'
    assert body == (
        "שלום,\n\n"
        'הכמות בהצטרפות אחת לקבוצה "" ירדה מ-3 ל-2.\n'
        f"אם המקדמה כבר התקבלה, ייתכן שצריך להחזיר חלק ממנה. {TERMS}" + FOOT
    )


def test_an_order_without_a_quantity_was_lowered_to_one_unit(one_owner):
    mine = _commit(None)
    ((_to, _s, body, _t),) = _lowered(_named_gb(commits=[mine]), mine, 3)
    assert "ירדה מ-3 ל-1." in body and "ההפרש הוא 24 ₪." in body


def test_the_difference_uses_the_frozen_price(one_owner):
    mine = _commit(5)
    gb = _named_gb(
        price_tiers=[{"min_units": 32, "price": "10.00"}],
        final_price_per_unit=Decimal("10.00"),
        commits=[mine, _commit(20, "O1")],
    )
    ((_to, _s, body, _t),) = _lowered(gb, mine, 12)
    assert "ההפרש הוא 70 ₪." in body  # 7 × 10, though 25 units miss the tier


def test_the_big_buyer_price_goes_by_her_own_quantity(one_owner):
    gb = _named_gb(
        bulk_min_units=10,
        bulk_price_per_unit=Decimal("9.00"),
        final_price_per_unit=Decimal("12.00"),
    )
    mine = _commit(4)
    gb.commits = [mine]
    ((_to, _s, body, _t),) = _lowered(gb, mine, 10)
    assert "ההפרש הוא 42 ₪." in body  # 10 × 9 less 4 × 12


@pytest.mark.parametrize("quantity, before", [(9, 12), (8, 12)])
def test_no_note_when_her_total_did_not_go_down(one_owner, quantity, before):
    # 12 × 9 = 108: nine units at 12 ₪ cost the same, and more in the second.
    price = {9: "12.00", 8: "14.00"}[quantity]
    mine = _commit(quantity)
    gb = _named_gb(
        price_per_unit_group=Decimal(price),
        bulk_min_units=12,
        bulk_price_per_unit=Decimal("9.00"),
        final_price_per_unit=Decimal(price),
        commits=[mine],
    )
    assert _lowered(gb, mine, before) == []


def test_a_difference_under_one_shekel_is_still_told(one_owner):
    mine = _commit(1)
    gb = _named_gb(price_per_unit_group=Decimal("0.50"), commits=[mine])
    ((_to, _s, body, _t),) = _lowered(gb, mine, 2)
    assert "ההפרש הוא 0.5" in body


def test_no_note_for_a_group_nobody_was_asked_to_pay(one_owner):
    mine = _commit(1)
    assert _lowered(_named_gb(status="open", commits=[mine]), mine, 3) == []
    at_pickup = SimpleNamespace(quantity=1, pickup_code="C1", prepay_timing="on_pickup")
    assert _lowered(_named_gb(commits=[at_pickup]), at_pickup, 3) == []


def test_the_late_leave_note_word_for_word(one_owner):
    mine = _commit(2)
    gb = _named_gb(commits=[mine])
    assert pr.group_buy_leave_mails(FAKE_DB, gb, mine, late=True) == [
        (
            "owner@example.com",
            'בוטלה הצטרפות לקבוצה "קמח מלא כפרי"',
            "שלום,\n\n"
            'הצטרפות לקבוצה "קמח מלא כפרי" בוטלה עכשיו, אחרי המועד האחרון (קוד האיסוף C1).\n'
            f"אם התשלום מראש כבר התקבל (24 ₪), {TERMS}" + FOOT,
            False,
        )
    ]


def test_the_late_leave_note_on_a_deposit_without_a_code(one_owner):
    mine = SimpleNamespace(quantity=2, pickup_code=None, prepay_timing="deposit")
    ((_to, _s, body, _t),) = pr.group_buy_leave_mails(
        FAKE_DB, _named_gb(commits=[mine]), mine, late=True
    )
    assert "אחרי המועד האחרון.\n" + f"אם המקדמה כבר התקבלה, {TERMS}" in body


def test_a_leave_in_time_keeps_the_usual_note(one_owner):
    mine = _commit(2)
    ((_to, _s, body, _t),) = pr.group_buy_leave_mails(
        FAKE_DB, _named_gb(commits=[mine]), mine
    )
    assert body == pr._refund_body(
        'הצטרפות לקבוצה "קמח מלא כפרי" בוטלה עכשיו (קוד האיסוף C1).',
        [("C1", 2400, False)],
        PATH,
        by_customer=True,
    )


def _leaving(db, monkeypatch, *, deadline, pickup_ends, status="funded", info=None):
    now = utc_now()
    gb, _owner, (a, b) = _group(db, **({"info": info} if info else {}))
    gb.status = status
    gb.deadline = now + timedelta(minutes=deadline)
    gb.pickup_starts_at = None if pickup_ends is None else now - timedelta(hours=9)
    gb.pickup_ends_at = (
        None if pickup_ends is None else now + timedelta(minutes=pickup_ends)
    )
    db.commit()
    monkeypatch.setattr(pr, "utc_now", lambda: now)
    return pr.user_leaving_mails(db, b.id)


LATE = "אחרי המועד האחרון"


@pytest.mark.parametrize(
    "deadline, pickup_ends, late",
    [(60, 120, False), (0, 120, False), (-1, 120, True), (60, None, False)],
)
def test_a_deleted_account_tells_the_business_once(
    db, monkeypatch, deadline, pickup_ends, late
):
    mails = _leaving(db, monkeypatch, deadline=deadline, pickup_ends=pickup_ends)
    ((to, _s, body, _t),) = mails  # the other member's order is not in it
    assert to == "gbowner3897@example.com"
    assert "1001" in body and "1000" not in body
    assert (LATE in body) is late


def test_a_deleted_account_in_a_group_that_fell_back_to_open(db, monkeypatch):
    mails = _leaving(
        db, monkeypatch, deadline=60, pickup_ends=120, status="open", info=DEPOSIT
    )
    assert len(mails) == 1 and "מקדמה" in mails[0][2]


@pytest.mark.parametrize(
    "pickup_ends, status", [(0, "funded"), (-1, "funded"), (120, "fulfilled")]
)
def test_a_deleted_account_after_the_group_is_over_says_nothing(
    db, monkeypatch, pickup_ends, status
):
    # Closed groups are a record; at the end of the pickup nothing is returned.
    gone = _leaving(
        db, monkeypatch, deadline=-60, pickup_ends=pickup_ends, status=status
    )
    assert gone == []
    assert db.query(GroupBuyCommit).count() == 2
