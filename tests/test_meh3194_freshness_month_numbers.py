"""
MEH-3194 point 2: the one monthly owner email (page_freshness, from the 1st)
opens with LAST Israel calendar month — bookings through the site and their
value first, then views and clicks. A zero row is left out; a month of zeros
has no block and keeps the «הכול עדיין נכון?» subject.

Every send passes NOW (tests/test_page_freshness.py: the real clock moved off
Friday/Saturday); seeds sit 5 days inside last month or outside it, built from
its Israel-clock start (.claude/rules/testing.md).
"""

from __future__ import annotations

import itertools
from datetime import timedelta, timezone
from uuid import uuid4

import pytest
from sqlalchemy import text
from test_page_freshness import NOW, _business, _naive

from app.models import (
    BillableEvent,
    ContactClick,
    ProducerPageView,
    ProducerWhatsAppClick,
)
from app.services import freshness_month_numbers as fmn
from app.services import page_freshness as pf
from app.services.billing_summary import Month
from app.services.producer_insights import metric_count, metric_count_between

_seq = itertools.count()
LAST = fmn.israel_month(NOW).previous()
IN_LAST = LAST.start() + timedelta(days=5)
BEFORE_LAST = LAST.start() - timedelta(days=5)
ZERO = {
    "bookings": 0,
    "value_agorot": 0,
    "profile_views": 0,
    "whatsapp_clicks": 0,
    "contact_clicks": 0,
}


def _booking(db, producer, *, base, at=IN_LAST, **overrides):
    values = {
        "kind": "event_registration",
        "quantity": 1,
        "status": "counted",
    } | overrides
    db.add(
        BillableEvent(
            producer_id=producer.id,
            source_id=uuid4(),
            price_list_version=1,
            base_amount_agorot=base,
            fee_agorot=0,
            occurred_at=at,
            **values,
        )
    )
    db.commit()


def _views(db, producer, n, at=IN_LAST):
    for _ in range(n):
        db.add(
            ProducerPageView(
                producer_id=producer.id,
                viewer_ip_hash=f"{next(_seq):064d}",
                created_at=_naive(at),
            )
        )
    db.commit()


@pytest.fixture
def sent(monkeypatch):
    calls = []
    monkeypatch.setattr(
        pf,
        "send_email",
        lambda to, subject, body, **kw: calls.append(
            {"subject": subject, "body": body}
        ),
    )
    monkeypatch.setattr(pf, "freshness_enabled", lambda: True)
    return calls


class TestNumbers:
    def test_counts_last_month_only_and_counted_rows_only(self, db):
        p, _ = _business(db)
        _booking(db, p, base=12000)
        _booking(db, p, base=3050, kind="rescue_bag", quantity=3)
        _booking(db, p, base=99900, at=BEFORE_LAST)
        _booking(db, p, base=50000, status="voided")
        _views(db, p, 4)
        _views(db, p, 7, at=BEFORE_LAST)
        db.add(ProducerWhatsAppClick(producer_id=p.id, clicked_at=_naive(IN_LAST)))
        db.add(
            ContactClick(producer_id=p.id, method="phone", clicked_at=_naive(IN_LAST))
        )
        db.commit()
        # A rescue order counts each collected bag (billing_summary._BOOKINGS).
        assert fmn.month_numbers(db, p.id, LAST) == {
            "bookings": 4,
            "value_agorot": 15050,
            "profile_views": 4,
            "whatsapp_clicks": 1,
            "contact_clicks": 1,
        }

    def test_month_starts_on_the_israel_clock(self, db):
        # LAST's Israel start is 22:00 or 21:00 UTC the day before: a view at
        # that instant is in, one a minute earlier is not.
        p, _ = _business(db)
        start = LAST.start().astimezone(timezone.utc)
        _views(db, p, 1, at=start)
        _views(db, p, 1, at=start - timedelta(minutes=1))
        assert fmn.month_numbers(db, p.id, LAST)["profile_views"] == 1


class TestBetweenMatchesTheDashboard:
    @pytest.mark.parametrize(
        "metric", ["profile_views", "whatsapp_clicks", "contact_clicks"]
    )
    def test_same_span_same_number(self, db, metric):
        # One visitor twice on one Israel day counts once on the dashboard;
        # the span counter must agree on every metric it is asked for.
        p, _ = _business(db)
        _views(db, p, 1)
        db.add(
            ProducerPageView(
                producer_id=p.id, viewer_ip_hash="f" * 64, created_at=_naive(IN_LAST)
            )
        )
        db.add(
            ProducerPageView(
                producer_id=p.id,
                viewer_ip_hash="f" * 64,
                created_at=_naive(IN_LAST + timedelta(hours=1)),
            )
        )
        db.add(ProducerWhatsAppClick(producer_id=p.id, clicked_at=_naive(IN_LAST)))
        db.add(
            ContactClick(producer_id=p.id, method="phone", clicked_at=_naive(IN_LAST))
        )
        db.commit()
        end = _naive(IN_LAST + timedelta(days=3))
        dashboard = metric_count(db, p.id, metric, 30, end)
        assert dashboard > 0
        assert (
            metric_count_between(db, p.id, metric, (end - timedelta(days=30), end))
            == dashboard
        )


class TestCopy:
    OCT = Month(2026, 10)

    def test_all_zero_is_no_block_and_no_subject(self):
        assert fmn.block("גבינות", self.OCT, ZERO) == ""
        assert fmn.subject("גבינות", self.OCT, ZERO) is None

    def test_views_only(self):
        n = ZERO | {"profile_views": 12}
        assert fmn.block("גבינות", self.OCT, n) == (
            "כך נראה אוקטובר בחנות של גבינות במהמקור:\nצפיות בחנות שלכם: 12\n\n"
        )
        assert fmn.subject("גבינות", self.OCT, n) == "גבינות באוקטובר: 12 צפיות בחנות שלכם"
        # MEH-4404: one view alone is a thin month — no subject of its own.
        assert fmn.subject("גבינות", self.OCT, ZERO | {"profile_views": 1}) is None
        one_view_one_click = ZERO | {"profile_views": 1, "whatsapp_clicks": 1}
        assert fmn.subject("גבינות", self.OCT, one_view_one_click) == (
            "גבינות באוקטובר: צפייה אחת בחנות שלכם"
        )

    def test_one_free_booking_has_no_value_row(self):
        n = ZERO | {"bookings": 1}
        out = fmn.block("גבינות", self.OCT, n)
        assert "הזמנות והרשמות דרך האתר: 1" in out
        assert "שווי" not in out
        assert (
            fmn.subject("גבינות", self.OCT, n)
            == "גבינות באוקטובר: הזמנה אחת דרך מהמקור"
        )

    def test_many_bookings_lead_with_count_then_value(self):
        n = ZERO | {"bookings": 12, "value_agorot": 120050, "profile_views": 3}
        lines = fmn.block("גבינות", self.OCT, n).splitlines()
        assert lines[1:4] == [
            "הזמנות והרשמות דרך האתר: 12",
            "שווי ההזמנות: 1200.50 ₪",
            "צפיות בחנות שלכם: 3",
        ]
        assert (
            fmn.subject("גבינות", self.OCT, n)
            == "גבינות באוקטובר: 12 הזמנות דרך מהמקור"
        )


class TestEmail:
    def test_block_sits_after_the_greeting_and_before_the_question(self, db, sent):
        p, _ = _business(db, name="גבינות הגליל")
        _booking(db, p, base=8600)
        assert pf.send_freshness_emails(db, now=NOW)["sent"] == 1
        name = fmn.month_name(LAST)
        assert sent[0]["subject"] == f"גבינות הגליל ב{name}: הזמנה אחת דרך מהמקור"
        assert sent[0]["body"].startswith(
            "היי גבינות הגליל,\n\n"
            f"כך נראה {name} בחנות של גבינות הגליל במהמקור:\n"
            "הזמנות והרשמות דרך האתר: 1\nשווי ההזמנות: 86 ₪\n\n"
            # MEH-4463: the page has no payment method yet, so the customer
            # question line comes after the block, before the question.
            + pf.QUESTION_LINE.replace("{question}", "איך משלמים?")
            + "פעם בחודש אנחנו מוודאים"
        )

    def test_quiet_month_is_the_approved_email(self, db, sent):
        _business(db, name="גבינות הגליל")
        pf.send_freshness_emails(db, now=NOW)
        assert sent[0]["subject"] == "החנות של גבינות הגליל במהמקור: הכול עדיין נכון?"
        assert sent[0]["body"].startswith(
            "היי גבינות הגליל,\n\n"
            + pf.QUESTION_LINE.replace("{question}", "איך משלמים?")  # MEH-4463
            + "פעם בחודש אנחנו מוודאים"
        )

    def test_name_with_placeholders_is_text(self):
        _, body = pf.build_email(
            "x{name}{numbers}{confirm_url}",
            "https://c.example.com",
            "https://d.example.com",
            pf.MonthLead(block="BLOCK\n\n"),
        )
        assert body.startswith("היי x{name}{numbers}{confirm_url},\n\nBLOCK\n\nפעם")
        assert body.count("https://c.example.com") == 1

    def test_numbers_failure_still_sends_the_plain_email(self, db, sent, monkeypatch):
        _business(db, name="גבינות הגליל")

        def boom(*args, **kwargs):
            raise RuntimeError("analytics down")

        monkeypatch.setattr(fmn, "month_numbers", boom)
        assert pf.send_freshness_emails(db, now=NOW)["sent"] == 1
        assert sent[0]["subject"] == "החנות של גבינות הגליל במהמקור: הכול עדיין נכון?"


class TestThinMonth:
    """MEH-4404: no block when the month has fewer than MIN_VIEWS views and
    no booking or click — only measured numbers, and not too few."""

    OCT = Month(2026, 10)

    def test_four_views_alone_is_no_block(self):
        n = ZERO | {"profile_views": fmn.MIN_VIEWS - 1}
        assert fmn.block("גבינות", self.OCT, n) == ""
        assert fmn.subject("גבינות", self.OCT, n) is None

    def test_five_views_alone_is_a_block(self):
        n = ZERO | {"profile_views": fmn.MIN_VIEWS}
        assert fmn.block("גבינות", self.OCT, n).splitlines()[1] == "צפיות בחנות שלכם: 5"

    @pytest.mark.parametrize("key", ["bookings", "whatsapp_clicks", "contact_clicks"])
    def test_one_click_or_booking_shows_few_views(self, key):
        n = ZERO | {"profile_views": 2, key: 1}
        assert "צפיות בחנות שלכם: 2" in fmn.block("גבינות", self.OCT, n)


class TestMonthBefore:
    """MEH-4404: views and WhatsApp rows carry the month before, only when
    both months have at least MIN_COMPARE of that metric."""

    OCT = Month(2026, 10)
    NOW = ZERO | {"profile_views": 40, "whatsapp_clicks": 6, "contact_clicks": 7}
    BEFORE = ZERO | {"profile_views": 25, "whatsapp_clicks": 5, "contact_clicks": 9}

    def test_many_rows_compared(self):
        lines = fmn.block("גבינות", self.OCT, self.NOW, self.BEFORE).splitlines()
        assert lines[1:4] == [
            "צפיות בחנות שלכם: 40 (לעומת 25 בספטמבר)",
            "קליקים בוואטסאפ: 6 (לעומת 5 בספטמבר)",
            # Contact clicks are not compared (card scope).
            "קליקים על טלפון, אתר ועוד: 7",
        ]

    def test_one_row_compared(self):
        n = ZERO | {"profile_views": 12}
        out = fmn.block("גבינות", self.OCT, n, ZERO | {"profile_views": 30})
        assert out.splitlines()[1] == "צפיות בחנות שלכם: 12 (לעומת 30 בספטמבר)"

    @pytest.mark.parametrize("now,then", [(40, 4), (4, 40), (40, 0)])
    def test_too_few_on_either_side_is_not_compared(self, now, then):
        n = ZERO | {"profile_views": now, "whatsapp_clicks": 1}
        before = ZERO | {"profile_views": then}
        out = fmn.block("גבינות", self.OCT, n, before)
        assert f"צפיות בחנות שלכם: {now}\n" in out
        assert "לעומת" not in out

    def test_no_month_before_is_not_compared(self):
        assert "לעומת" not in fmn.block("גבינות", self.OCT, self.NOW, None)

    def test_january_names_december(self):
        out = fmn.block("גבינות", Month(2027, 1), self.NOW, self.BEFORE)
        assert "(לעומת 25 בדצמבר)" in out

    def test_thin_month_hides_the_comparison_too(self):
        n = ZERO | {"profile_views": 3}
        assert fmn.block("גבינות", self.OCT, n, self.BEFORE) == ""


class TestEmailMonthBefore:
    def test_email_compares_with_the_month_before(self, db, sent):
        p, _ = _business(db, name="גבינות הגליל")
        _views(db, p, 6)
        _views(db, p, 8, at=BEFORE_LAST)
        assert pf.send_freshness_emails(db, now=NOW)["sent"] == 1
        before = fmn.month_name(LAST.previous())
        assert f"צפיות בחנות שלכם: 6 (לעומת 8 ב{before})\n" in sent[0]["body"]

    def test_month_before_failure_keeps_the_block(self, db, sent, monkeypatch):
        p, _ = _business(db, name="גבינות הגליל")
        _views(db, p, 6)
        _views(db, p, 8, at=BEFORE_LAST)
        real = fmn.month_numbers
        raised = []

        def flaky(db_, producer_id, month):
            if month == LAST.previous():
                raised.append(month)
                # A real failed statement, so the rollback path is exercised.
                db_.execute(text("SELECT * FROM no_such_table_meh4404"))
            return real(db_, producer_id, month)

        monkeypatch.setattr(fmn, "month_numbers", flaky)
        assert pf.send_freshness_emails(db, now=NOW)["sent"] == 1
        assert raised == [LAST.previous()]
        assert "צפיות בחנות שלכם: 6\n" in sent[0]["body"]
        assert "לעומת" not in sent[0]["body"]
        # The session is usable after the rollback.
        assert db.execute(text("SELECT 1")).scalar() == 1

    def test_thin_month_reads_no_month_before(self, db, sent, monkeypatch):
        _business(db, name="גבינות הגליל")
        real = fmn.month_numbers
        months = []

        def spy(db_, producer_id, month):
            months.append(month)
            return real(db_, producer_id, month)

        monkeypatch.setattr(fmn, "month_numbers", spy)
        pf.send_freshness_emails(db, now=NOW)
        assert months == [LAST]

    def test_thin_month_is_the_plain_email(self, db, sent):
        p, _ = _business(db, name="גבינות הגליל")
        _views(db, p, 2)
        pf.send_freshness_emails(db, now=NOW)
        assert sent[0]["subject"] == "החנות של גבינות הגליל במהמקור: הכול עדיין נכון?"
        assert "צפיות" not in sent[0]["body"]
