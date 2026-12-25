"""MEH-3189 — year-to-date income against the exempt-dealer ceiling.

Pins what the admin is SHOWN on /admin/billing:
  - 0 income → 0%, no warning;
  - only the part of a month above the results threshold counts (the same
    rule as the month's «would pay»; a row of twice the threshold brings half
    its fee), January to the asked month, that year only;
  - the warning level is the highest one reached (70, then 90);
  - the ceiling amount and its year come from app/pricing.py.
"""

from datetime import date, datetime, timedelta, timezone
from uuid import uuid4

from app import pricing
from app.models.billing import BillableEvent
from app.pricing import current_price_list
from app.services import billing_summary
from app.services.billing_summary import Month
from conftest import auth_header, make_producer, make_user


def _row(db, producer, at, base, fee):
    db.add(
        BillableEvent(
            producer_id=producer.id,
            source_id=uuid4(),
            price_list_version=1,
            kind="event_registration",
            occurred_at=at,
            quantity=1,
            base_amount_agorot=base,
            fee_agorot=fee,
            status="counted",
        )
    )
    db.commit()


def _at(year, month):
    return datetime(year, month, 14, 10, 0, tzinfo=timezone.utc)


class TestYearToDate:
    def test_no_income_is_zero_with_no_warning(self, db):
        y = billing_summary.year_to_date(db, Month(2026, 11))
        assert (y["income_agorot"], y["percent"], y["alert_percent"]) == (0, 0, 0)
        assert y["ceiling_agorot"] == pricing.EXEMPT_DEALER_CEILINGS_AGOROT[2026]
        assert y["ceiling_year"] == 2026
        assert y["year"] == 2026

    def test_counts_only_months_over_threshold_this_year_up_to_month(self, db):
        threshold = current_price_list().threshold_paid_bookings_agorot
        p = make_producer(db)
        _row(db, p, _at(2026, 3), 2 * threshold, 222)  # over → counts
        _row(db, p, _at(2026, 4), threshold - 1, 222)  # under → not billed
        _row(db, p, _at(2026, 11), 2 * threshold, 666)  # the month itself counts
        _row(db, p, _at(2026, 12), 2 * threshold, 888)  # after the month
        _row(db, p, _at(2025, 6), 2 * threshold, 1110)  # last year
        y = billing_summary.year_to_date(db, Month(2026, 11))
        assert y["income_agorot"] == 111 + 333

    def test_warning_levels(self, db, monkeypatch):
        threshold = current_price_list().threshold_paid_bookings_agorot
        p = make_producer(db)
        _row(db, p, _at(2026, 2), 2 * threshold, 150)
        monkeypatch.setattr(pricing, "EXEMPT_DEALER_CEILINGS_AGOROT", {2026: 100})
        y = billing_summary.year_to_date(db, Month(2026, 2))
        assert (y["percent"], y["alert_percent"]) == (75, 70)
        _row(db, p, _at(2026, 2) + timedelta(days=1), 1, 20)
        y = billing_summary.year_to_date(db, Month(2026, 2))
        assert (y["percent"], y["alert_percent"]) == (95, 90)
        monkeypatch.setattr(pricing, "EXEMPT_DEALER_CEILINGS_AGOROT", {2026: 1000})
        y = billing_summary.year_to_date(db, Month(2026, 2))
        assert (y["percent"], y["alert_percent"]) == (9, 0)

    def test_each_year_is_measured_against_its_own_ceiling(self, db, monkeypatch):
        """MEH-3739: adding the 2027 amount must not re-measure December 2026.
        A year with no amount yet uses the last one before it (the screen says
        it is stale); a year before the table uses the first."""
        monkeypatch.setattr(
            pricing, "EXEMPT_DEALER_CEILINGS_AGOROT", {2026: 100, 2027: 200}
        )
        got = {
            year: (y["ceiling_year"], y["ceiling_agorot"])
            for year in (2025, 2026, 2027, 2028)
            for y in [billing_summary.year_to_date(db, Month(year, 1))]
        }
        assert got == {
            2025: (2026, 100),
            2026: (2026, 100),
            2027: (2027, 200),
            2028: (2027, 200),
        }

    def test_warning_edges_69_70_89_90(self, db, monkeypatch):
        """Exactly at a level warns; one agora short does not (floor %).
        Each case is its own year, so the incomes do not add up."""
        p = make_producer(db)
        monkeypatch.setattr(pricing, "EXEMPT_DEALER_CEILINGS_AGOROT", {2026: 10000})
        cases = {2026: 6999, 2027: 7000, 2028: 8999, 2029: 9000}
        for year, income in cases.items():
            pl = pricing.price_list_on(date(year, 1, 1))
            threshold = pl.threshold_paid_bookings_agorot
            _row(db, p, _at(year, 1), 2 * threshold, 2 * income)
        got = {
            year: (y["percent"], y["alert_percent"])
            for year in cases
            for y in [billing_summary.year_to_date(db, Month(year, 1))]
        }
        assert got == {2026: (69, 0), 2027: (70, 70), 2028: (89, 70), 2029: (90, 90)}

    def test_israel_month_edges(self, db):
        """1/3 00:30 Israel is March; 28/2 23:30 Israel is February."""
        threshold = current_price_list().threshold_paid_bookings_agorot
        p = make_producer(db)
        # Israel is UTC+2 in winter: 22:30 UTC on 28/2 = 00:30 on 1/3 Israel.
        _row(
            db, p, datetime(2026, 2, 28, 22, 30, tzinfo=timezone.utc), 2 * threshold, 14
        )
        # 21:30 UTC on 28/2 = 23:30 on 28/2 Israel.
        _row(
            db, p, datetime(2026, 2, 28, 21, 30, tzinfo=timezone.utc), 2 * threshold, 10
        )
        assert billing_summary.year_to_date(db, Month(2026, 2))["income_agorot"] == 5
        assert billing_summary.year_to_date(db, Month(2026, 3))["income_agorot"] == 12

    def test_the_overview_carries_the_year(self, client, db):
        threshold = current_price_list().threshold_paid_bookings_agorot
        p = make_producer(db)
        _row(db, p, _at(2026, 11), 2 * threshold, 10000)
        admin = make_user(db, role="admin", email="ceiling-admin@example.com")
        db.commit()
        r = client.get(
            "/admin/billing/overview?month=2026-11", headers=auth_header(admin)
        )
        assert r.status_code == 200, r.text
        year = r.json()["year"]
        assert (year["year"], year["income_agorot"]) == (2026, 5000)
        ceiling = pricing.EXEMPT_DEALER_CEILINGS_AGOROT[2026]
        assert (year["ceiling_year"], year["ceiling_agorot"]) == (2026, ceiling)
        assert year["percent"] == 5000 * 100 // ceiling
        assert year["alert_percent"] == 0
