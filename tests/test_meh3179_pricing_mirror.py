"""MEH-3179 — the server's price list equals the document's.

`backend/app/pricing.py` is the one owner of the numbers (what the ledger
computes with). The site reads them from frontend/lib/server-constants.json,
generated from it (03/12/2026; test_shared_constants.py fails on a stale copy),
so no site copy is compared here any more. `docs/PRICING.md` is what people
read: `PricingCopyGuard.test.js` holds it equal to the site, and this holds it
equal to the server.

The document describes the NEWEST price list, not today's (MEH-3180): the PR
that adds a version rewrites the document with it, and nothing turns red on
the day the version takes effect.
"""

import re
from pathlib import Path

from app.pricing import AGOROT_PER_SHEKEL, PRICE_LISTS, booking_fee_agorot

ROOT = Path(__file__).resolve().parents[1]
JS = (ROOT / "frontend" / "lib" / "pricing.js").read_text(encoding="utf-8")
DOC = (ROOT / "docs" / "PRICING.md").read_text(encoding="utf-8")


NEWEST = PRICE_LISTS[max(PRICE_LISTS)]


def _js_number(key: str, text: str = JS) -> int:
    found = re.findall(rf"\b{key}:\s*(\d+)", text)
    assert len(found) == 1, f"{key}: expected one value, got {found}"
    return int(found[0])


def test_the_reader_finds_the_number_it_is_asked_for():
    """Control: the regex reads a real value, so the example check means something."""
    assert _js_number("exampleBookingPrice") > 0


def test_backend_price_list_equals_the_document():
    pl = NEWEST
    monthly = pl.subscription_monthly_agorot // AGOROT_PER_SHEKEL
    yearly = pl.subscription_yearly_agorot // AGOROT_PER_SHEKEL
    bag = pl.rescue_bag_fee_agorot // AGOROT_PER_SHEKEL
    assert f"| חודשי | {monthly} ₪ לחודש |" in DOC
    assert f"| שנתי | {yearly} ₪ לשנה" in DOC
    assert f"| הרשמה לאירוע בתשלום | {pl.paid_booking_percent}% ממחיר ההרשמה |" in DOC
    assert f"| שקית הצלה שנאספה | {bag} ₪ לשקית |" in DOC
    sub_bag = pl.subscriber_bag_fee_agorot // AGOROT_PER_SHEKEL
    assert (
        f"מנוי משלם עמלה מופחתת: {pl.subscriber_booking_percent}% במקום "
        f"{pl.paid_booking_percent}%" in DOC
    )
    assert f"ו-{sub_bag} ₪ לשקית במקום {bag} ₪" in DOC
    threshold = pl.threshold_paid_bookings_agorot // AGOROT_PER_SHEKEL
    assert f"על {threshold} ₪ הראשונים בכל חודש אין עמלה" in DOC
    smallest = pl.min_charge_agorot // AGOROT_PER_SHEKEL
    assert f"חיוב נמוך מ-{smallest} ₪ לא נגבה" in DOC
    assert f"עמלה ב-{pl.trial_days} הימים הראשונים" in DOC
    assert f"{pl.notice_days} יום בכתב" in DOC
    assert f"ב-{pl.launch_joiner_months} החודשים הראשונים של החיוב" in DOC
    assert f"**ערעור על ספירה:** {pl.dispute_days} יום" in DOC
    assert f"**שינוי במחירון:** {pl.price_change_notice_days} יום" in DOC


def test_the_worked_example_on_the_price_list_is_what_the_ledger_computes():
    """The page shows exampleFee = price x percent / 100 (pricing.js); the
    ledger must reach the same figure from the same two numbers."""
    example = _js_number("exampleBookingPrice")
    percent = NEWEST.paid_booking_percent
    shown_fee_agorot = example * percent  # (price * percent / 100) shekels, in agorot
    assert shown_fee_agorot > 0
    assert booking_fee_agorot(example * AGOROT_PER_SHEKEL, NEWEST) == shown_fee_agorot


def test_rounding_is_half_up_to_a_whole_agora():
    v1 = PRICE_LISTS[1]
    assert booking_fee_agorot(1990, v1) == 100  # 99.5 → 100
    assert booking_fee_agorot(1980, v1) == 99
    assert booking_fee_agorot(0, v1) == 0
