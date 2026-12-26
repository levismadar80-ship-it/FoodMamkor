"""MEH-4448 — kill the app/services/billing_summary.py mutants that survived
once the mutation harness ran for real (8/12/2026). Each test names what it
kills. The equivalent ones (SQL COALESCE over NOT NULL columns, a join SQLAlchemy
infers anyway, a default no row can reach) are explained in
backend/mutation-survivors.txt.
"""

from dataclasses import replace
from datetime import date, datetime, timedelta
from uuid import uuid4

import pytest

from app import pricing
from app.models.billing import BillableEvent, BusinessBilling
from app.models.billing_accounts import BillingNotice
from app.pricing import PRICE_LISTS
from app.services import billing_summary
from app.services.billing_summary import Month
from app.utils.clock import ISRAEL_TZ
from conftest import make_producer

THRESHOLD = PRICE_LISTS[1].threshold_paid_bookings_agorot
NOV = Month(2026, 11)


def _row(
    db, producer, at, *, base=20000, fee=1000, kind="event_registration", quantity=1
):
    db.add(
        BillableEvent(
            producer_id=producer.id,
            source_id=uuid4(),
            price_list_version=1,
            kind=kind,
            occurred_at=at,
            quantity=quantity,
            base_amount_agorot=base,
            fee_agorot=fee,
            status="counted",
        )
    )
    db.commit()


# ── Month.parse ──────────────────────────────────────────────────────────────


@pytest.mark.parametrize("text", ["2026-1", "202-11", "2026-١١", "١٢٣٤-11"])
def test_parse_refuses_a_short_part_or_non_ascii_digits_and_names_the_input(text):
    # Kills `or → and` on the lengths, `and → or` on isascii, and
    # `ValueError(text) → ValueError(None)`.
    with pytest.raises(ValueError) as e:
        Month.parse(text)
    assert str(e.value) == text


def test_parse_names_the_input_when_the_year_is_out_of_range():
    with pytest.raises(ValueError) as e:
        Month.parse("2019-12")
    assert str(e.value) == "2019-12"


def test_parse_accepts_the_first_and_last_allowed_years():
    # Kills `MIN_YEAR <= → <` and `<= MAX_YEAR → <`.
    assert Month.parse(f"{billing_summary.MIN_YEAR}-01") == Month(
        billing_summary.MIN_YEAR, 1
    )
    assert Month.parse(f"{billing_summary.MAX_YEAR}-12") == Month(
        billing_summary.MAX_YEAR, 12
    )


# ── the month edges, to the instant ─────────────────────────────────────────


def test_a_row_at_the_first_instant_counts_and_one_at_the_next_month_does_not(db):
    # Kills `>= start → > start` and `< next → <= next`.
    producer = make_producer(db)
    _row(db, producer, NOV.start())
    _row(db, producer, NOV.next().start(), base=7000)
    s = billing_summary.summarize(db, producer.id, NOV)
    assert (s["bookings"], s["value_agorot"]) == (1, 20000)
    assert (
        billing_summary.summarize(db, producer.id, NOV.next())["value_agorot"] == 7000
    )


# ── the threshold, reached at exactly its value ─────────────────────────────


def test_a_month_at_exactly_the_threshold_reached_it_and_pays_nothing(db):
    # Kills `value >= threshold → >` in the history's count, and a commission
    # that starts at the threshold and not above it.
    producer = make_producer(db)
    _row(db, producer, NOV.start() + timedelta(days=3), base=THRESHOLD, fee=500)
    o = billing_summary.overview(db, NOV)
    nov = o["history"][0]
    assert nov["month"] == "2026-11"
    assert nov["businesses_over_threshold"] == 1
    assert nov["would_pay_total_agorot"] == 0
    assert o["year"]["income_agorot"] == 0


def test_two_months_in_a_row_at_the_threshold_count_as_two_months(db):
    # Kills `months_over_in_a_row >= START_BILLING_MONTHS → >`.
    producer = make_producer(db)
    _row(db, producer, NOV.start() + timedelta(days=3), base=THRESHOLD)
    _row(db, producer, NOV.previous().start() + timedelta(days=3), base=THRESHOLD)
    o = billing_summary.overview(db, NOV)
    (row,) = o["rows"]
    assert row["months_over_in_a_row"] == billing_summary.START_BILLING_MONTHS == 2
    assert o["businesses_over_two_months"] == 1


# ── year to date ────────────────────────────────────────────────────────────


def test_year_to_date_reads_each_month_once(db, monkeypatch):
    # Kills overview passing `known=None` (or nothing), `known or {} → and`,
    # `counts = None` and `known.get(None)`: months overview() already read
    # are never read again.
    calls = []
    real = billing_summary._bookings_by_business

    def counting(db_, month, told):
        calls.append(month.label())
        return real(db_, month, told)

    monkeypatch.setattr(billing_summary, "_bookings_by_business", counting)
    billing_summary.overview(db, NOV)
    assert sorted(calls) == sorted(set(calls))  # no month read twice
    assert len(calls) == 11  # Jun–Nov for the history, Jan–May for the year


def test_year_to_date_adds_every_month_from_january(db):
    # Kills `income = 1`, `range(2, …)`, `range(…, month - 1)`,
    # `income = …` and `income -= …`.
    assert billing_summary.year_to_date(db, NOV)["income_agorot"] == 0
    producer = make_producer(db)
    for m in (Month(2026, 1), Month(2026, 10), NOV):
        _row(db, producer, m.start() + timedelta(days=2), base=2 * THRESHOLD, fee=600)
    _row(
        db, producer, Month(2026, 12).start() + timedelta(days=2), base=THRESHOLD, fee=7
    )
    y = billing_summary.year_to_date(db, NOV)
    assert y["income_agorot"] == 900
    assert y["alert_percent"] == 0  # kills `else 0 → else 1`


def test_year_to_date_for_december_reads_twelve_months(db):
    # Kills `range(1, month + 2)` (Month(…, 13) has no start).
    assert billing_summary.year_to_date(db, Month(2026, 12))["income_agorot"] == 0


def test_the_percent_and_the_highest_alert_reached(db, monkeypatch):
    # Kills `* 100 → / 100` and `* 101`, `>= p → > p`, `passed = None`,
    # `passed[-1] → [+1] / [-2]` and `if passed and False`.
    monkeypatch.setattr(pricing, "EXEMPT_DEALER_CEILINGS_AGOROT", {2026: 10_000})
    # Three levels, so the last one passed differs from [+1] and [-2].
    monkeypatch.setattr(pricing, "EXEMPT_DEALER_ALERT_PERCENTS", (50, 70, 90))
    producer = make_producer(db)
    _row(db, producer, NOV.start() + timedelta(days=2), base=2 * THRESHOLD, fee=18_000)
    y = billing_summary.year_to_date(db, NOV)
    assert (y["percent"], y["alert_percent"]) == (90, 90)  # all three passed: the last
    _row(db, producer, NOV.start() + timedelta(days=3), base=THRESHOLD, fee=901)
    y = billing_summary.year_to_date(db, NOV)
    assert y["percent"] == 99  # 9,901 × 100 // 10,000; ×101 would give 100
    monkeypatch.setattr(pricing, "EXEMPT_DEALER_ALERT_PERCENTS", (70,))
    assert billing_summary.year_to_date(db, NOV)["alert_percent"] == 70


def test_the_subscriber_fee_uses_the_list_each_row_was_recorded_under(db, monkeypatch):
    # Kills `subscriber_bag_fee_agorot(quantity, pl) → (quantity, None)` and
    # `subscriber_booking_fee_agorot(base, pl) → (base, None)` (and the dropped
    # argument). With None the fee comes from pricing's own current list; here
    # the rows carry another list (MEH-3180), so the two give different fees.
    # Its far date keeps it out of price_list_on() for the month itself.
    cur = PRICE_LISTS[1]
    other = replace(
        cur,
        version=cur.version + 1000,
        effective_from="2099-01-01",
        subscriber_booking_percent=cur.subscriber_booking_percent + 7,
        subscriber_bag_fee_agorot=cur.subscriber_bag_fee_agorot + 111,
    )
    monkeypatch.setitem(PRICE_LISTS, other.version, other)
    producer = make_producer(db)
    _row(db, producer, NOV.start(), base=THRESHOLD)  # carries no commission
    later = NOV.start() + timedelta(days=1)
    _row(db, producer, later, base=20000)
    _row(db, producer, later, base=0, fee=0, kind="rescue_bag", quantity=3)
    db.query(BillableEvent).update({"price_list_version": other.version})
    db.commit()
    s = billing_summary.summarize(db, producer.id, NOV)
    want = (
        cur.subscription_monthly_agorot
        + (20000 * other.subscriber_booking_percent + 50) // 100
        + 3 * other.subscriber_bag_fee_agorot
    )
    assert s["fee_with_subscription_agorot"] == want


# MEH-3180: a price change on 15/3/2027, with a fractional percent.
@pytest.fixture
def version_2(monkeypatch):
    v2 = replace(
        pricing.PRICE_LISTS[1],
        version=2,
        effective_from="2027-03-15",
        paid_booking_percent=4.5,
        threshold_paid_bookings_agorot=150000,
    )
    monkeypatch.setitem(pricing.PRICE_LISTS, 2, v2)
    return v2


def test_the_admin_view_judges_each_month_by_its_own_threshold(db, version_2):
    # The threshold is 1,000 in March and 1,500 from April.
    producer = make_producer(db, name="עסק שעבר את הסף")
    for month, shekels in ((3, 1200), (4, 1600), (5, 1200)):
        base = shekels * 100
        db.add(
            BillableEvent(
                producer_id=producer.id,
                source_id=uuid4(),
                kind="event_registration",
                occurred_at=datetime(2027, month, 10, 12, tzinfo=ISRAEL_TZ),
                quantity=1,
                base_amount_agorot=base,
                fee_agorot=base * 5 // 100,
                price_list_version=1 if month == 3 else 2,
                status="counted",
            )
        )
    db.commit()

    april = billing_summary.overview(db, Month(2027, 4))
    assert april["threshold_agorot"] == 150000
    assert april["rows"][0]["months_over_in_a_row"] == 2
    may = billing_summary.overview(db, Month(2027, 5))
    assert may["rows"][0]["over_threshold"] is False
    over = {h["month"]: h["businesses_over_threshold"] for h in may["history"]}
    assert (over["2027-03"], over["2027-04"], over["2027-05"]) == (1, 1, 0)
    pay = {h["month"]: h["would_pay_total_agorot"] for h in may["history"]}
    assert (pay["2027-03"], pay["2027-05"]) == (1000, 0)
    assert may["year"]["income_agorot"] == 1000 + 500


# ── the notice each business got (MEH-3180) ─────────────────────────────────


def test_the_overview_says_which_state_and_which_last_day_each_business_has(
    db, monkeypatch
):
    # Kills every mutant of _notices and _notice_facts, and of the lines that
    # call them in overview (24/12/2026, 25 new survivors): the wrong business,
    # the wrong kind of notice, a missing column, a renamed key.
    notified, other_notice, no_notice, untouched = (
        make_producer(db, name=name) for name in ("א", "ב", "ג", "ד")
    )
    for producer in (notified, other_notice, no_notice, untouched):
        _row(db, producer, datetime(2026, 11, 10, 12, tzinfo=ISRAEL_TZ))
    last_day, other_day = date(2027, 5, 1), date(2027, 6, 1)
    for producer, state in (
        (notified, "notice"),
        (other_notice, "active"),
        (no_notice, "page_only"),
    ):
        db.add(BusinessBilling(producer_id=producer.id, state=state))
    for producer, kind, ends_on in (
        (notified, "start", last_day),
        (notified, "price_change", other_day),
        (other_notice, "price_change", other_day),
    ):
        db.add(
            BillingNotice(
                producer_id=producer.id,
                kind=kind,
                sent_at=datetime(2027, 3, 2, tzinfo=ISRAEL_TZ),
                ends_on=ends_on,
                price_list_version=1,
            )
        )
    db.commit()
    monkeypatch.setattr(pricing, "BILLING_NOTICES_OPEN", True)
    seen = billing_summary.overview(db, NOV)
    assert seen["notices_open"] is True
    assert sorted(
        (r["name"], r["billing_state"], r["notice_ends_on"]) for r in seen["rows"]
    ) == [
        ("א", "notice", last_day),
        ("ב", "active", None),
        ("ג", "page_only", None),
        ("ד", "launch", None),
    ]
