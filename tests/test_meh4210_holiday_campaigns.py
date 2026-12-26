"""MEH-4210 part C: holiday email campaigns.

Who gets one (proven consent only), what it says («פרסומת:» first), when it
leaves (approved, due, not Shabbat, at most 2 in 30 days, once), and the admin
routes that write and approve it.
"""

from datetime import UTC, datetime, timedelta

import pytest

from app.models import NewsletterSubscriber
from app.models.holiday_campaigns import HolidayCampaign
from app.routers import admin_holiday_campaigns as routes
from app.services import holiday_campaigns as svc
from tests.conftest import auth_header, make_user

# Tuesday 05/01/2027 12:00 Israel = 10:00 UTC; Saturday 02/01/2027 12:00 Israel.
WEEKDAY_NOON = datetime(2027, 1, 5, 10, 0, tzinfo=UTC)
SHABBAT_NOON = datetime(2027, 1, 2, 10, 0, tzinfo=UTC)
# Thursday 22/04/2027 12:00 Israel (UTC+3) = first day of Passover, not Shabbat.
PASSOVER_NOON = datetime(2027, 4, 22, 9, 0, tzinfo=UTC)
# The admin routes compare send_at with the clock; frozen so the fixed dates
# above never expire (testing.md, MEH-2290).
ROUTES_NOW = datetime(2026, 12, 4, 10, 0, tzinfo=UTC)


@pytest.fixture
def sent(monkeypatch):
    out = []

    def fake(to, subject, body, **k):
        out.append((to, subject, body, k))
        return "sent"

    monkeypatch.setattr(svc, "send_email_result", fake)
    return out


def _subscriber(db, email, proven=True, version="2026-12-footer-v6"):
    row = NewsletterSubscriber(email=email)
    if proven:
        row.consented_at = datetime(2026, 12, 1, tzinfo=UTC)
        row.consent_version = version
    db.add(row)
    db.commit()


def _campaign(db, status="approved", send_at=WEEKDAY_NOON, **kw):
    c = HolidayCampaign(
        holiday_key=kw.get("holiday_key", "tu_bishvat"),
        subject=kw.get("subject", "ט״ו בשבט מתקרב"),
        body=kw.get("body", "פירות יבשים מבתי עסק קרובים.\n\nשורה שנייה."),
        cta_path="/he?from=campaign",
        send_at=send_at,
        status=status,
        sent_at=kw.get("sent_at"),
    )
    db.add(c)
    db.commit()
    return c


class TestSendDue:
    def test_sends_only_to_proven_consent_with_the_advertising_prefix(self, db, sent):
        _subscriber(db, "yes@example.com")
        _subscriber(db, "old@example.com", proven=False)
        # Agreed to «updates», before the form said «פרסומת» (MEH-4467).
        _subscriber(db, "updates@example.com", version="2026-12-footer-v4")
        c = _campaign(db)
        counters = svc.send_due(db, now=WEEKDAY_NOON)
        assert counters["sent"] == 1
        assert [s[0] for s in sent] == ["yes@example.com"]
        assert sent[0][1] == "פרסומת: ט״ו בשבט מתקרב"
        assert sent[0][3]["kind"] == "campaign"
        assert sent[0][3]["reply_to"] == "contact@mehamakor.co.il"
        headers = sent[0][3]["headers"]
        assert (
            "/api/newsletter/unsubscribe/one-click?token="
            in headers["List-Unsubscribe"]
        )
        assert headers["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
        assert "/newsletter/unsubscribe?token=" in sent[0][2]
        assert "/newsletter/unsubscribe?token=" in sent[0][3]["html"]
        assert "לבטל הרשמה" in sent[0][3]["html"]
        assert "utm_campaign=holiday-tu_bishvat" in sent[0][2]
        db.refresh(c)
        assert c.status == "sent" and c.recipients_count == 1
        assert c.sent_at == WEEKDAY_NOON

    def test_a_sent_campaign_is_not_sent_twice(self, db, sent):
        _subscriber(db, "yes@example.com")
        _campaign(db)
        svc.send_due(db, now=WEEKDAY_NOON)
        svc.send_due(db, now=WEEKDAY_NOON + timedelta(hours=1))
        assert len(sent) == 1

    @pytest.mark.parametrize("status", ["draft", "cancelled"])
    def test_only_an_approved_campaign_leaves(self, db, sent, status):
        _subscriber(db, "yes@example.com")
        _campaign(db, status=status)
        assert svc.send_due(db, now=WEEKDAY_NOON)["sent"] == 0
        assert sent == []

    def test_not_before_its_time(self, db, sent):
        _subscriber(db, "yes@example.com")
        _campaign(db, send_at=WEEKDAY_NOON + timedelta(hours=2))
        assert svc.send_due(db, now=WEEKDAY_NOON)["sent"] == 0

    def test_never_on_shabbat_and_it_waits_for_after(self, db, sent):
        _subscriber(db, "yes@example.com")
        c = _campaign(db, send_at=SHABBAT_NOON - timedelta(hours=1))
        assert svc.send_due(db, now=SHABBAT_NOON)["sent"] == 0
        db.refresh(c)
        assert c.status == "approved"
        # Sunday 03/01/2027 12:00 Israel: Shabbat is over, within 48 h.
        assert (
            svc.send_due(db, now=datetime(2027, 1, 3, 10, 0, tzinfo=UTC))["sent"] == 1
        )

    def test_never_on_a_festival_that_is_not_shabbat(self, db, sent):
        _subscriber(db, "yes@example.com")
        _campaign(db, send_at=PASSOVER_NOON - timedelta(hours=1))
        assert svc.send_due(db, now=PASSOVER_NOON)["rest"] == 1
        assert sent == []

    def test_a_second_claim_of_one_campaign_fails(self, db):
        c = _campaign(db)
        assert svc._claim_campaign(db, c.id, WEEKDAY_NOON) is True
        assert svc._claim_campaign(db, c.id, WEEKDAY_NOON) is False

    def test_a_campaign_another_run_is_sending_is_left_alone(self, db, sent):
        _subscriber(db, "yes@example.com")
        c = _campaign(
            db, status="sending", sent_at=WEEKDAY_NOON - timedelta(minutes=10)
        )
        assert svc.send_due(db, now=WEEKDAY_NOON)["sent"] == 0
        assert sent == []
        db.refresh(c)
        assert c.status == "sending"

    def test_a_run_that_died_mid_send_is_closed_not_resent(self, db, sent):
        _subscriber(db, "yes@example.com")
        c = _campaign(db, status="sending", sent_at=WEEKDAY_NOON - timedelta(hours=3))
        assert svc.send_due(db, now=WEEKDAY_NOON)["stuck"] == 1
        assert sent == []
        db.refresh(c)
        assert c.status == "sent" and c.recipients_count is None

    def test_a_campaign_too_late_for_its_holiday_is_cancelled(self, db, sent):
        _subscriber(db, "yes@example.com")
        c = _campaign(db, send_at=WEEKDAY_NOON - timedelta(hours=49))
        assert svc.send_due(db, now=WEEKDAY_NOON)["stale"] == 1
        assert sent == []
        db.refresh(c)
        assert c.status == "cancelled"

    def test_only_accepted_sends_are_counted_and_a_raise_does_not_strand(
        self, db, monkeypatch
    ):
        for e in ("a@example.com", "b@example.com", "c@example.com"):
            _subscriber(db, e)
        outcomes = {"a@example.com": "sent", "b@example.com": "failed"}

        def fake(to, subject, body, **k):
            if to == "c@example.com":
                raise RuntimeError("boom")
            return outcomes[to]

        monkeypatch.setattr(svc, "send_email_result", fake)
        c = _campaign(db)
        assert svc.send_due(db, now=WEEKDAY_NOON)["sent"] == 1
        db.refresh(c)
        assert c.status == "sent" and c.recipients_count == 1

    def test_a_campaign_being_sent_counts_toward_the_cap(self, db, sent):
        _subscriber(db, "yes@example.com")
        _campaign(db, status="sent", sent_at=WEEKDAY_NOON - timedelta(days=5))
        _campaign(db, status="sending", sent_at=WEEKDAY_NOON - timedelta(minutes=5))
        _campaign(db)
        assert svc.send_due(db, now=WEEKDAY_NOON)["capped"] == 1
        assert sent == []

    def test_at_most_two_in_thirty_days(self, db, sent):
        _subscriber(db, "yes@example.com")
        for days in (5, 20):
            _campaign(db, status="sent", sent_at=WEEKDAY_NOON - timedelta(days=days))
        held = _campaign(db)
        assert svc.send_due(db, now=WEEKDAY_NOON)["capped"] == 1
        db.refresh(held)
        assert held.status == "approved"
        assert sent == []

    def test_an_old_send_does_not_count_toward_the_cap(self, db, sent):
        _subscriber(db, "yes@example.com")
        _campaign(db, status="sent", sent_at=WEEKDAY_NOON - timedelta(days=5))
        _campaign(db, status="sent", sent_at=WEEKDAY_NOON - timedelta(days=31))
        _campaign(db)
        assert svc.send_due(db, now=WEEKDAY_NOON)["sent"] == 1

    def test_body_html_is_escaped(self, db):
        c = _campaign(db, body="<script>x</script> שלום עולם")
        _plain, html_body = svc.render(c, "https://example.com/u")
        assert "<script>" not in html_body
        assert "&lt;script&gt;" in html_body


def _payload(**kw):
    base = {
        "holiday_key": "tu_bishvat",
        "subject": "ט״ו בשבט מתקרב",
        "body": "פירות יבשים מבתי עסק קרובים.",
        "cta_path": "/he?from=campaign",
        "send_at": "2027-01-05T10:00:00Z",
    }
    base.update(kw)
    return base


class TestAdminRoutes:
    @pytest.fixture(autouse=True)
    def _frozen_clock(self, monkeypatch):
        monkeypatch.setattr(routes, "utc_now", lambda: ROUTES_NOW)

    def test_consumer_is_refused(self, client, db):
        user = make_user(db, email="c@example.com")
        r = client.post(
            "/admin/holiday-campaigns", json=_payload(), headers=auth_header(user)
        )
        assert r.status_code == 403

    def test_create_approve_cancel(self, client, db):
        admin = make_user(db, email="a@example.com", role="admin")
        h = auth_header(admin)
        r = client.post("/admin/holiday-campaigns", json=_payload(), headers=h)
        assert r.status_code == 201, r.text
        cid = r.json()["id"]
        assert r.json()["status"] == "draft"
        r = client.post(f"/admin/holiday-campaigns/{cid}/approve", headers=h)
        assert r.status_code == 200, r.text
        assert r.json()["status"] == "approved"
        r = client.put(f"/admin/holiday-campaigns/{cid}", json=_payload(), headers=h)
        assert r.status_code == 409
        assert r.json()["detail"]["code"] == "campaign_not_draft"
        r = client.post(f"/admin/holiday-campaigns/{cid}/cancel", headers=h)
        assert r.json()["status"] == "cancelled"

    def test_approve_refuses_shabbat(self, client, db):
        admin = make_user(db, email="a@example.com", role="admin")
        h = auth_header(admin)
        cid = client.post(
            "/admin/holiday-campaigns",
            json=_payload(send_at="2027-01-02T10:00:00Z"),
            headers=h,
        ).json()["id"]
        r = client.post(f"/admin/holiday-campaigns/{cid}/approve", headers=h)
        assert r.status_code == 422
        assert r.json()["detail"]["code"] == "campaign_send_at_rest"

    def test_approve_refuses_the_past(self, client, db):
        admin = make_user(db, email="a@example.com", role="admin")
        h = auth_header(admin)
        cid = client.post(
            "/admin/holiday-campaigns",
            json=_payload(send_at="2020-01-07T10:00:00Z"),
            headers=h,
        ).json()["id"]
        r = client.post(f"/admin/holiday-campaigns/{cid}/approve", headers=h)
        assert r.status_code == 422
        assert r.json()["detail"]["code"] == "campaign_send_at_past"

    def test_a_link_to_another_host_is_refused(self, client, db):
        admin = make_user(db, email="a@example.com", role="admin")
        r = client.post(
            "/admin/holiday-campaigns",
            json=_payload(cta_path="//evil.example.com/x"),
            headers=auth_header(admin),
        )
        assert r.status_code == 422

    def test_audience_counts_proven_and_unproven(self, client, db):
        admin = make_user(db, email="a@example.com", role="admin")
        _subscriber(db, "yes@example.com")
        _subscriber(db, "old@example.com", proven=False)
        r = client.get("/admin/holiday-campaigns/audience", headers=auth_header(admin))
        assert r.json() == {"proven": 1, "unproven": 1}

    def test_subject_with_a_line_break_is_refused(self, client, db):
        admin = make_user(db, email="a@example.com", role="admin")
        r = client.post(
            "/admin/holiday-campaigns",
            json=_payload(subject="שלום\r\nBcc: x@example.com"),
            headers=auth_header(admin),
        )
        assert r.status_code == 422

    def test_cancel_loses_to_a_run_that_claimed_first(self, client, db, monkeypatch):
        """The job claims between the route's read and its write: the write
        must not turn a campaign that is going out into «cancelled»."""
        admin = make_user(db, email="a@example.com", role="admin")
        c = _campaign(db)
        real_get = routes._get

        def read_then_claim(session, campaign_id):
            row = real_get(session, campaign_id)
            svc._claim_campaign(db, c.id, WEEKDAY_NOON)
            return row

        monkeypatch.setattr(routes, "_get", read_then_claim)
        r = client.post(
            f"/admin/holiday-campaigns/{c.id}/cancel", headers=auth_header(admin)
        )
        assert r.status_code == 409
        assert r.json()["detail"]["code"] == "campaign_not_cancellable"
        db.refresh(c)
        assert c.status == "sending"


class TestOneClickUnsubscribe:
    PATH = "/newsletter/unsubscribe/one-click"

    def test_post_removes_the_address(self, client, db):
        from app.routers.marketing import create_unsubscribe_token

        _subscriber(db, "yes@example.com")
        token = create_unsubscribe_token("yes@example.com")
        r = client.post(self.PATH, params={"token": token})
        assert r.status_code == 200
        assert db.query(NewsletterSubscriber).count() == 0

    def test_a_bad_token_is_refused(self, client, db):
        _subscriber(db, "yes@example.com")
        r = client.post(self.PATH, params={"token": "not-a-token"})
        assert r.status_code == 400
        assert db.query(NewsletterSubscriber).count() == 1

    def test_get_changes_nothing_and_lands_on_the_page(self, client, db):
        from app.routers.marketing import create_unsubscribe_token

        _subscriber(db, "yes@example.com")
        token = create_unsubscribe_token("yes@example.com")
        r = client.get(self.PATH, params={"token": token}, follow_redirects=False)
        assert r.status_code == 303
        assert "/newsletter/unsubscribe?token=" in r.headers["location"]
        assert db.query(NewsletterSubscriber).count() == 1
