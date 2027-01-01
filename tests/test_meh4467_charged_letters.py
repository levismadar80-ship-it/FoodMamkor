"""MEH-4467: every letter about the charge, word for word.

The letters are kept in fixtures/billing_letters.txt as a business reads them.
A planted fault (mutmut) could put another date, rate or business name in most
of them and every test stayed green: they looked for one phrase each.

When a letter changes on purpose: `UPDATE_BILLING_LETTERS=1 pytest <this file>`,
and read the diff of the .txt before it is committed.
"""

import os
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest

from app import pricing
from app.services import (
    billing_notice,
    billing_price_change,
    billing_start_signal,
    billing_unmarked_orders,
)
from app.services.billing_price_change import changed_lines
from app.services.billing_unmarked_orders import _Open
from test_meh3180_price_change import NEW

KEPT = Path(__file__).parent / "fixtures" / "billing_letters.txt"
SHOP = "משק הדגן"
LAST_DAY = date(2027, 5, 31)  # so a day before and a day after look different
OLD = pricing.PRICE_LISTS[2]
MARK_BY = datetime(2027, 4, 14, 6, 20, tzinfo=timezone.utc)


def _waiting(kind, day, **row):
    ended = datetime(2027, 4, day, 13, tzinfo=timezone.utc)
    return _Open(kind, SimpleNamespace(**row), ended, ended, lambda db: True)


def _notices():
    for joiner in (True, False):
        yield (
            f"notice, joiner={joiner}",
            billing_notice.build_notice_email(SHOP, LAST_DAY, OLD, joiner=joiner),
        )
    yield (
        "the reduced rate ends",
        billing_notice.build_joiner_end_email(SHOP, LAST_DAY, NEW, 12, OLD),
    )
    for chosen, joiner, ends in (
        ("commission", True, False),
        (None, True, False),
        ("commission", False, False),
        ("monthly", False, False),
        ("yearly", False, True),
        (None, False, False),
        (None, False, True),
    ):
        yield (
            f"reminder, chosen={chosen} joiner={joiner} reduced_ends={ends}",
            billing_notice.build_reminder_email(
                SHOP, LAST_DAY, chosen, OLD, joiner=joiner, reduced_ends=ends
            ),
        )
    for track, joiner, until in (
        ("commission", True, None),
        ("commission", False, LAST_DAY),
        ("monthly", False, LAST_DAY),
        ("yearly", False, None),
    ):
        yield (
            f"approval, track={track} joiner={joiner} until={until}",
            billing_notice.build_track_email(
                SHOP,
                track,
                LAST_DAY + timedelta(days=1),
                OLD,
                joiner=joiner,
                approved_on=date(2027, 4, 20),
                change_until=until,
            ),
        )
    for ended in (False, True):
        yield (
            f"stopped, reduced_ended={ended}",
            billing_notice.build_stopped_email(
                SHOP, date(2027, 6, 1), reduced_ended=ended
            ),
        )


def _price_changes():
    lines = changed_lines(OLD, NEW)
    for own in ("", "אצלכם: אתם בלי מנוי."):
        yield (
            f"price change, own={bool(own)}",
            billing_price_change.build_price_change_email(
                SHOP, date(2028, 7, 1), lines, own
            ),
        )


def _unmarked():
    for days in (
        Counter({date(2027, 4, 11): 1}),
        Counter({date(2027, 4, 12): 3, date(2027, 4, 11): 2}),
    ):
        yield (
            f"unmarked orders, {sum(days.values())}",
            billing_unmarked_orders.build_unmarked_orders_email(
                SHOP, days, MARK_BY, 14
            ),
        )
    orders = [_waiting("product_order", d) for d in (9, 10, 10, 11, 11, 11)]
    bags = [
        _waiting("rescue_bag", day, qty=qty)
        for day, qty in ((9, 1), (10, 1), (10, 1), (11, 3), (12, None))
    ]
    group = _waiting(
        "group_buy_order", 11, title="שמן זית", deadline=datetime(2027, 4, 6, 9)
    )
    yield (
        "unmarked, all three",
        billing_unmarked_orders._email_of(SHOP, [*orders, *bags, group], MARK_BY, 14),
    )
    yield (
        "unmarked, only orders",
        billing_unmarked_orders._email_of(SHOP, orders, MARK_BY, 14),
    )


def _to_the_admin():
    view = {
        "month": "2027-03",
        "businesses_over_two_months": 7,
        "threshold_agorot": 100_000,
        "expected_commission_agorot": 2_050,
        "start_billing_months": 2,
        "start_billing_businesses": 5,
    }
    yield "to the admin: time to start", billing_start_signal.build_email(view)


def _written():
    return "\n\n".join(
        f"=== {name}\n--- {subject}\n{body}"
        for name, (subject, body) in (
            *_notices(),
            *_price_changes(),
            *_unmarked(),
            *_to_the_admin(),
        )
    )


@pytest.fixture(autouse=True)
def fixed(monkeypatch):
    monkeypatch.setattr("app.config.settings.frontend_url", "https://site.test")
    monkeypatch.setattr(pricing, "SUBSCRIPTION_BLOCKERS", ())


def test_every_letter_is_word_for_word_as_it_was_kept():
    written = _written()
    if os.environ.get("UPDATE_BILLING_LETTERS"):
        KEPT.write_text(written + "\n", encoding="utf-8")
    kept = KEPT.read_text(encoding="utf-8").split("\n\n=== ")
    for ours, theirs in zip((written + "\n").split("\n\n=== "), kept, strict=True):
        assert ours == theirs


def test_while_no_subscription_is_sold_the_letters_offer_one_track(monkeypatch):
    monkeypatch.setattr(pricing, "SUBSCRIPTION_BLOCKERS", ("x",))
    for _, (_, body) in _notices():
        if "אלה המסלולים" in body or "אלה האפשרויות" in body:
            assert body.count("\n- ") == 1
