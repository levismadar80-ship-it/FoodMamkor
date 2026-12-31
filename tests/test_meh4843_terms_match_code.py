"""MEH-4843 — the terms say what the code does, and what a business signed.

Two misses of 25/12/2026, each held by a test:
  - capabilities.py closed the surprise bag for a page-only or unpaid business,
    and the terms listed only the group buy and the paid sign-up;
  - the licensing declaration changed in November (DECLARATION_VERSION v3), and
    terms §4 and /about/process kept telling customers about the old one.
"""

import hashlib
import json
from pathlib import Path

import pytest

from app.constants import DECLARATION_VERSION
from app.services import capabilities

HE = json.loads(
    (Path(__file__).resolve().parents[1] / "frontend" / "messages" / "he.json").read_text(
        encoding="utf-8"
    )
)
PRICING = HE["terms_business"]["sections"]["pricing"]

# What the terms call each tool. A tool that gets its first route in
# PAID_TOOL_ROUTES needs its word here and in «unpaid».
TOOL_WORDS = {
    "paid_signup": "הרשמה חדשה בתשלום",
    "group_buy": "קבוצת רכישה חדשה",
    "rescue_bags": "סל הפתעה חדש",
}


# «nochoice» stops every new «הזמנה בתשלום» (MEH-3180, 24/12/2026), so it is its
# list of what a paid booking is that has to name every tool.
BOOKING_WORDS = {
    "paid_signup": "הרשמות בתשלום",
    "group_buy": "הצטרפות לקבוצות רכישה",
    "rescue_bags": "שמירת סלי הפתעה",
    "product_orders": "הזמנות מוצרים",
}


def test_the_paid_bookings_that_stop_without_an_approval_name_every_tool():
    text = PRICING["nochoice"]
    assert "יפסיק לקבל עבורו הזמנות חדשות בתשלום" in text
    assert set(BOOKING_WORDS) == set(capabilities.PAID_TOOL_ROUTES)
    listed = text[text.index("\"הזמנות בתשלום\" בסעיף זה") :]
    assert [t for t, words in BOOKING_WORDS.items() if words not in listed] == []


def test_the_terms_name_every_tool_the_code_closes():
    closed = {tool for tool, routes in capabilities.PAID_TOOL_ROUTES.items() if routes}
    assert closed == set(TOOL_WORDS)
    missing = [t for t in sorted(closed) if TOOL_WORDS[t] not in PRICING["unpaid"]]
    assert missing == []


def _sha(*texts):
    return hashlib.sha256("\n".join(texts).encode()).hexdigest()[:12]


def test_a_new_declaration_is_read_against_the_texts_that_describe_it():
    """Red here = the declaration changed, or a text that describes it did.

    Read the three side by side: the declaration a business signs
    (auth.register.producer.terms.declaration), terms §4 «declared_body» and
    /about/process «absence_body». A changed declaration needs a new
    DECLARATION_VERSION. Then update this row.
    """
    declaration = HE["auth"]["register"]["producer"]["terms"]["declaration"]
    described = (
        HE["terms"]["sections"]["verified"]["declared_body"],
        HE["process"]["badge"]["absence_body"],
    )
    assert (DECLARATION_VERSION, _sha(declaration), _sha(*described)) == (
        "2026-12-v5",
        "a1443e05792e",
        "7be82b895129",
    )
