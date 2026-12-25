"""MEH-4448 — kill the app/services/prepay_refunds.py mutants that survived
once the mutation harness ran for real (8/12/2026): the refund note's text
and fallbacks, how it is sent, and a group buy's per-order amount (with tiers
and «הנחת כמות», MEH-4439). Log text is explained in
backend/mutation-survivors.txt.
"""

from decimal import Decimal
from types import SimpleNamespace

from app.config import settings
from app.services import prepay_refunds as pr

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
    pr.send_mails([("a@example.com", "נושא", "גוף", True), ("b@example.com", "נושא", "גוף", False)])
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
