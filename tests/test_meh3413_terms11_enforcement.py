"""MEH-3413 — business terms §4 (pricing and payment for businesses) is kept by code.

Every paragraph of «terms_business.sections.pricing» in he.json is classified here:
either a test that keeps it, or a SWITCH_ON_BLOCKERS line that keeps billing
off until it is built. A new paragraph, or a blocker removed without building
it, turns this file red.

Also here:
  - price list 1 is frozen (a business may already have agreed to it);
  - a business whose paid tools are closed still has its free page;
  - the monthly «הגיע הזמן» email: 0 / 1 / many qualifying businesses.
"""

import json
from dataclasses import asdict
from datetime import date, datetime, timezone
from pathlib import Path
from uuid import uuid4

import pytest

from app import pricing
from app.constants import TERMS_VERSION
from app.models.billing import BillableEvent, BusinessBilling
from app.services import billing_start_signal
from app.services.billing_unmarked_orders import HOURS_TO_MARK
from app.services.billing_summary import START_BILLING_BUSINESSES, Month
from conftest import make_producer

ROOT = Path(__file__).resolve().parents[1]
HE = ROOT / "frontend" / "messages" / "he.json"

# Paragraph key → what keeps it. Each entry is a list of
# ("test", "<file>::<test name>"), ("blocker", "<SWITCH_ON_BLOCKERS id>") or
# ("copy", "<why no code can keep it>").
_FILE = "test_meh3413_terms11_enforcement.py"
_SUMMARY = "test_meh3181_billing_summary.py"
_LEDGER = "test_meh3179_billing_ledger.py"
_NOTICE = "test_meh3180_billing_notice.py"
_MONTH = "test_meh3180_monthly_summary.py"
_CHANGE = "test_meh3180_price_change.py"
_RECEIPT = "test_meh3180_receipt_details.py"
_UNMARKED = "test_meh3180_unmarked_orders.py"
_UNMARKED_MORE = "test_meh3180_unmarked_bags_groups.py"
_STATEMENT = "test_meh3180_monthly_statement.py"
_STOPPED = "test_meh3180_orders_stopped.py"
TERMS11 = {
    "free": [("test", f"{_FILE}::test_a_closed_business_keeps_its_free_page")],
    "launch": [
        (
            "test",
            "test_meh3180_notice_reach.py::test_every_live_business_is_listed_with_or_without_a_booking",
        ),
        ("test", "test_meh3180_billing_state.py::test_the_shipped_switch_is_off"),
        (
            "test",
            f"{_NOTICE}::test_the_notice_records_sixty_whole_days_after_the_day_it_left",
        ),
        ("test", f"{_FILE}::test_a_closed_business_keeps_its_free_page"),
        ("test", f"{_NOTICE}::test_no_answer_by_the_last_day_is_not_charged"),
    ],
    "scope": [
        ("test", f"{_LEDGER}::test_paid_event_signup_is_counted_with_five_percent"),
        ("test", f"{_LEDGER}::test_a_host_with_no_business_is_not_counted"),
    ],
    "dispute": [
        ("test", f"{_MONTH}::test_the_summary_is_emailed_before_anything_is_due"),
        (
            "test",
            f"{_MONTH}::test_a_reported_booking_holds_the_charge_until_it_is_answered",
        ),
        ("test", f"{_MONTH}::test_an_accepted_report_takes_the_booking_off"),
    ],
    # Shown only while BILLING_NOTICES_OPEN / UNMARKED_ORDERS_COUNT are True.
    "extra": [("copy", "a duty of the business towards its customer (MEH-3180)")],
    "unmarked": [
        (
            "test",
            f"{_FILE}::test_the_unmarked_paragraph_names_the_hours_the_code_waits",
        ),
        ("test", f"{_UNMARKED}::test_reminded_first_and_counted_two_days_later"),
        ("test", f"{_UNMARKED}::test_shabbat_does_not_eat_the_two_days"),
        (
            "test",
            f"{_UNMARKED_MORE}::test_a_bag_is_reminded_then_counted_with_the_fixed_fee",
        ),
        (
            "test",
            f"{_UNMARKED_MORE}::test_a_group_is_reminded_once_then_each_order_counts",
        ),
        (
            "test",
            f"{_UNMARKED_MORE}::test_a_bag_no_show_marked_late_takes_the_count_back",
        ),
        ("test", f"{_UNMARKED}::test_a_no_show_marked_late_takes_the_count_back"),
        ("test", f"{_UNMARKED}::test_a_late_cancel_takes_the_count_back"),
        (
            "test",
            f"{_UNMARKED}::test_a_mark_after_the_month_closed_does_not_open_a_second_charge",
        ),
    ],
    "early": [
        (
            "test",
            f"{_NOTICE}::test_the_joiner_is_told_once_when_its_months_were_all_charged",
        ),
        ("test", f"{_MONTH}::test_the_reduced_rate_does_not_end_without_a_notice"),
        (
            "test",
            f"{_STATEMENT}::test_a_month_under_the_smallest_charge_does_not_use_a_joiner_month",
        ),
        ("blocker", "terms11-launch-end-published"),
        (
            "test",
            f"{_NOTICE}::test_a_launch_joiner_is_charged_only_after_it_approved_the_terms",
        ),
        (
            "test",
            f"{_NOTICE}::test_a_launch_joiner_who_approves_late_still_gets_the_reduced_rate",
        ),
        (
            "test",
            f"{_NOTICE}::test_the_end_of_the_reduced_months_without_an_answer_closes_the_track",
        ),
    ],
    "change": [
        ("test", f"{_FILE}::test_price_list_1_is_what_was_published"),
        (
            "test",
            f"{_CHANGE}::test_the_new_prices_apply_sixty_whole_days_after_the_email",
        ),
        ("test", f"{_CHANGE}::test_a_business_that_was_not_told_keeps_its_prices"),
        ("test", f"{_CHANGE}::test_a_yearly_plan_keeps_the_prices_it_was_bought_at"),
        ("test", f"{_CHANGE}::test_a_list_that_raises_a_price_is_never_sent"),
    ],
    "several_pages": [("copy", "may, not must: an admin adds the pages up by hand")],
    "small": [
        (
            "test",
            "test_meh3180_running_account.py::test_a_small_month_waits_and_joins_the_next",
        ),
        (
            "test",
            "test_meh3180_closing.py::test_a_business_that_leaves_under_the_smallest_charge_is_sent_nothing",
        ),
    ],
    "refunded": [
        (
            "test",
            "test_meh3180_refund_report.py::test_an_accepted_refund_lowers_the_commission_by_its_own_part",
        ),
        ("blocker", "terms11-refund-lowers-the-commission"),
    ],
    "threshold": [
        (
            "test",
            f"{_STATEMENT}::test_the_commission_is_only_on_the_part_above_the_threshold_and_has_no_cap",
        ),
        (
            "test",
            f"{_STATEMENT}::test_a_bag_is_never_split_and_the_one_that_crosses_pays_nothing",
        ),
        (
            "test",
            f"{_STATEMENT}::test_the_order_they_were_counted_in_decides_not_the_order_given",
        ),
        (
            "test",
            f"{_SUMMARY}::test_the_threshold_is_an_amount_reached_at_exactly_its_value",
        ),
        ("test", f"{_SUMMARY}::test_free_sign_ups_never_reach_the_threshold"),
        ("test", f"{_SUMMARY}::test_the_month_edge_is_on_the_israel_clock"),
    ],
    # MEH-4467: «nochoice» opens by defining a track and the notice period,
    # and how written notice is given (services/billing_notice.py).
    "nochoice": [
        (
            "test",
            f"{_NOTICE}::test_the_notice_records_sixty_whole_days_after_the_day_it_left",
        ),
        ("test", f"{_NOTICE}::test_an_email_that_did_not_leave_is_not_a_notice"),
        ("test", f"{_NOTICE}::test_no_answer_by_the_last_day_is_not_charged"),
        ("test", f"{_NOTICE}::test_a_track_without_the_tick_is_refused"),
        (
            "test",
            f"{_NOTICE}::test_the_approval_is_kept_with_its_day_and_the_version_of_the_terms",
        ),
        (
            "test",
            f"{_NOTICE}::test_a_late_approval_starts_the_same_day_and_opens_orders",
        ),
        ("test", f"{_STOPPED}::test_a_product_order"),
        ("test", f"{_STOPPED}::test_a_paid_sign_up"),
        ("test", f"{_STOPPED}::test_joining_a_group"),
        ("test", f"{_STOPPED}::test_a_surprise_bag"),
        (
            "test",
            f"{_STOPPED}::test_an_order_sent_before_the_approval_is_kept_out_of_the_charged_days",
        ),
        ("test", f"{_NOTICE}::test_paid_orders_stop_at_midnight_not_at_the_daily_run"),
        ("test", f"{_MONTH}::test_days_with_no_approved_track_are_in_no_sum"),
        (
            "test",
            "test_meh3180_billing_state.py::test_a_closed_state_cannot_open_a_new_paid_booking",
        ),
        (
            "test",
            "test_meh3180_billing_state.py::test_a_running_paid_event_can_still_be_cancelled",
        ),
    ],
    "trial": [
        (
            "test",
            "test_meh3180_joined_day.py::test_a_later_joiner_pays_nothing_for_its_trial_days",
        )
    ],
    "cancel": [("blocker", "terms11-cancel-and-refund")],
    # MEH-4467: the reminder, constants.UNPAID_SETTLE_DAYS and the good-faith
    # dispute are all unbuilt; the one blocker covers them.
    "unpaid": [
        ("blocker", "terms11-unpaid-reminder"),
        (
            "test",
            "test_meh3180_billing_state.py::test_a_closed_state_cannot_open_a_new_paid_booking",
        ),
    ],
    "receipts": [
        ("blocker", "terms11-receipt-after-every-payment"),
        (
            "test",
            f"{_RECEIPT}::test_saving_records_who_agreed_when_and_to_which_words",
        ),
    ],
    # A statement about the shown prices (the operator is עוסק פטור); there is
    # no behaviour behind it.
    "vat": [("copy", "statement about shown prices")],
}


def _keepers(kind):
    return [ident for entries in TERMS11.values() for k, ident in entries if k == kind]


# Price list 1 as published on 14/11/2026. DO NOT edit to make this pass —
# add version 2 to PRICE_LISTS instead (business terms §4 «change»).
PRICE_LIST_1 = {
    "version": 1,
    "effective_from": "2026-11-14",
    "published_on": None,
    "subscription_monthly_agorot": 4900,
    "subscription_yearly_agorot": 49000,
    "paid_booking_percent": 5,
    "rescue_bag_fee_agorot": 200,
    "subscriber_booking_percent": 2,
    "subscriber_bag_fee_agorot": 100,
    "threshold_paid_bookings_agorot": 100000,
    # Added to every list on 25/12/2026, before any business had agreed to one:
    # it only puts off a small charge.
    "min_charge_agorot": 2000,
    "notice_days": 60,
    "launch_joiner_months": 12,
    "dispute_days": 14,
    "price_change_notice_days": 60,
    "trial_days": 90,
}


def _terms11_keys():
    pricing_section = json.loads(HE.read_text(encoding="utf-8"))["terms_business"][
        "sections"
    ]["pricing"]
    return set(pricing_section) - {"title"}


# ---------- every promise has a keeper ----------


def test_every_terms11_paragraph_is_classified():
    assert _terms11_keys() == set(TERMS11)


def test_every_unbuilt_promise_is_a_switch_blocker():
    # A promise about subscriptions waits in the list that refuses their sale.
    waiting = {*pricing.SWITCH_ON_BLOCKERS, *pricing.SUBSCRIPTION_BLOCKERS}
    missing = [i for i in _keepers("blocker") if i not in waiting]
    assert missing == []


def test_every_terms11_blocker_belongs_to_a_paragraph():
    waiting = (*pricing.SWITCH_ON_BLOCKERS, *pricing.SUBSCRIPTION_BLOCKERS)
    listed = {b for b in waiting if b.startswith("terms11-")}
    assert listed == set(_keepers("blocker"))


def test_every_named_keeper_test_exists():
    for ident in _keepers("test"):
        file_name, _, test_name = ident.partition("::")
        path = Path(__file__).parent / file_name
        assert path.is_file(), ident
        assert test_name, ident
        assert f"def {test_name}(" in path.read_text(encoding="utf-8"), ident


def test_the_unmarked_paragraph_names_the_hours_the_code_waits():
    text = json.loads(HE.read_text(encoding="utf-8"))["terms_business"]["sections"][
        "pricing"
    ]
    assert f"בתוך {HOURS_TO_MARK} שעות" in text["unmarked"]


# «extra», «receipts» and «unmarked» are added to §4 by a switch, not by a text edit, so
# nothing else reminds whoever opens it to stamp a new TERMS_VERSION. Each row is
# the last version WITHOUT the paragraph. A version bumped while the switch is
# closed moves the row too; once the switch opens, the row stays where it is.
LAST_VERSION_WITHOUT = {
    "BILLING_NOTICES_OPEN": "2026-12v18",
    "UNMARKED_ORDERS_COUNT": "2026-12v18",
}


def _versions_that_hide_a_paragraph(switches, version):
    return [
        name
        for name, last_without in LAST_VERSION_WITHOUT.items()
        if switches[name] == (version == last_without)
    ]


def test_a_new_terms_paragraph_goes_live_with_a_new_version():
    now = {name: getattr(pricing, name) for name in LAST_VERSION_WITHOUT}
    assert _versions_that_hide_a_paragraph(now, TERMS_VERSION) == []


def test_the_version_check_sees_each_switch_on_its_own():
    one_open = {"BILLING_NOTICES_OPEN": True, "UNMARKED_ORDERS_COUNT": False}
    check = _versions_that_hide_a_paragraph
    last_without = LAST_VERSION_WITHOUT["BILLING_NOTICES_OPEN"]
    assert check(one_open, last_without) == ["BILLING_NOTICES_OPEN"]
    # An unrelated bump while the other switch is closed must move its row.
    assert check(one_open, "2027-01-v1") == ["UNMARKED_ORDERS_COUNT"]


def test_the_unmarked_text_never_shows_before_the_count_can_run():
    """The daily run stops while BILLING_NOTICES_OPEN is off (billing_month.py),
    so the paragraph about the reminder and the count would not be true."""
    assert pricing.BILLING_NOTICES_OPEN or not pricing.UNMARKED_ORDERS_COUNT


# ---------- price list 1 is frozen ----------


def test_price_list_1_is_what_was_published():
    assert asdict(pricing.PRICE_LISTS[1]) == PRICE_LIST_1


def test_price_list_versions_are_contiguous_and_dated_in_order():
    versions = sorted(pricing.PRICE_LISTS)
    assert versions == list(range(1, len(versions) + 1))
    lists = [pricing.PRICE_LISTS[v] for v in versions]
    assert [pl.version for pl in lists] == versions
    # A newer version takes effect later, or price_list_on() could skip it.
    starts = [date.fromisoformat(pl.effective_from) for pl in lists]
    assert all(a < b for a, b in zip(starts, starts[1:]))
    # The threshold is judged by the 1st of the month, so a change on another
    # day would show a threshold on the site that is not in force yet.
    assert [d for d in starts[1:] if d.day != 1] == []
    for pl in lists:
        # The subscription must lower the commission, or it has no point and
        # the site's break-even sentence divides by zero.
        assert 0 <= pl.subscriber_booking_percent < pl.paid_booking_percent
        assert 0 <= pl.subscriber_bag_fee_agorot < pl.rescue_bag_fee_agorot


# ---------- the page stays free (business terms §4 «free», «launch», «nochoice») ----------


@pytest.mark.parametrize("state", ["page_only", "unpaid"])
def test_a_closed_business_keeps_its_free_page(client, db, monkeypatch, state):
    monkeypatch.setattr(pricing, "BILLING_PHASE", "billing")
    producer = make_producer(db, name="רק עמוד")
    db.add(BusinessBilling(producer_id=producer.id, state=state))
    db.commit()

    listed = [p["name"] for p in client.get("/producers").json()]
    assert "רק עמוד" in listed
    page = client.get(f"/producers/{producer.id}")
    assert page.status_code == 200
    assert page.json()["name"] == "רק עמוד"


# ---------- the monthly «הגיע הזמן» email ----------

OCT, NOV = Month(2026, 10), Month(2026, 11)
OVER = pricing.PRICE_LISTS[1].threshold_paid_bookings_agorot


def _over_in(db, producer, month):
    db.add(
        BillableEvent(
            producer_id=producer.id,
            source_id=uuid4(),
            price_list_version=1,
            kind="event_registration",
            occurred_at=datetime(month.year, month.month, 10, 10, tzinfo=timezone.utc),
            quantity=1,
            # Above the free amount, so the month also brings in a commission.
            base_amount_agorot=3 * OVER,
            fee_agorot=3 * OVER * 5 // 100,
            status="counted",
        )
    )
    db.commit()


def _qualifying(db, count):
    for i in range(count):
        producer = make_producer(db, name=f"עסק {i}")
        _over_in(db, producer, OCT)
        _over_in(db, producer, NOV)


@pytest.fixture
def sent(monkeypatch):
    outbox: list[tuple[str, str, str]] = []
    monkeypatch.setattr(billing_start_signal, "_sent_months", set())
    monkeypatch.setattr(
        billing_start_signal,
        "send_email",
        lambda to, subject, body, kind=None: outbox.append((to, subject, body)),
    )
    monkeypatch.setattr(
        billing_start_signal.settings, "admin_email", "admin@example.com"
    )
    return outbox


@pytest.mark.parametrize("count", [0, 1, START_BILLING_BUSINESSES - 1])
def test_below_the_signal_no_email(db, sent, count):
    _qualifying(db, count)
    assert billing_start_signal.send_billing_start_signal(db, month=NOV) is False
    assert sent == []


def test_at_the_signal_one_email_to_the_admin(db, sent):
    _qualifying(db, START_BILLING_BUSINESSES)
    assert billing_start_signal.send_billing_start_signal(db, month=NOV) is True
    assert len(sent) == 1
    to, subject, body = sent[0]
    assert to == "admin@example.com"
    assert "הגיע הזמן" in subject
    assert f"{START_BILLING_BUSINESSES} בתי עסק" in body
    assert "/admin/billing" in body


def test_test_businesses_never_raise_the_signal(db, sent):
    for i in range(START_BILLING_BUSINESSES):
        producer = make_producer(db, name=f"בדיקה {i}")
        producer.is_test = True
        db.commit()
        _over_in(db, producer, OCT)
        _over_in(db, producer, NOV)
    assert billing_start_signal.send_billing_start_signal(db, month=NOV) is False
    assert sent == []


def test_a_month_is_reported_once_across_the_three_mornings(db, sent):
    _qualifying(db, START_BILLING_BUSINESSES)
    assert billing_start_signal.send_billing_start_signal(db, month=NOV) is True
    assert billing_start_signal.send_billing_start_signal(db, month=NOV) is False
    assert len(sent) == 1


def test_one_month_over_is_not_two(db, sent):
    for i in range(START_BILLING_BUSINESSES):
        _over_in(db, make_producer(db, name=f"חודש אחד {i}"), NOV)
    assert billing_start_signal.send_billing_start_signal(db, month=NOV) is False
    assert sent == []


def test_once_billing_is_on_the_signal_is_silent(db, sent, monkeypatch):
    _qualifying(db, START_BILLING_BUSINESSES)
    monkeypatch.setattr(pricing, "BILLING_PHASE", "billing")
    assert billing_start_signal.send_billing_start_signal(db, month=NOV) is False
    assert sent == []


@pytest.mark.parametrize(
    ("israel_day", "expected"),
    [((2026, 12, 1), "2026-11"), ((2027, 1, 3), "2026-12")],
)
def test_default_month_is_the_one_that_just_ended(
    db, sent, monkeypatch, israel_day, expected
):
    from datetime import date

    from app.services import billing_summary

    seen: list[str] = []
    real = billing_summary.overview

    def spy(db_, month):
        seen.append(month.label())
        return real(db_, month)

    monkeypatch.setattr(billing_summary, "overview", spy)
    monkeypatch.setattr(billing_summary, "israel_today", lambda: date(*israel_day))
    billing_start_signal.send_billing_start_signal(db)
    assert seen == [expected]
