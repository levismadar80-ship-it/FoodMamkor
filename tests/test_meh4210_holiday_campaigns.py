"""MEH-4210 part C: holiday email campaigns.

Who gets one (proven consent only), what it says («פרסומת:» first), when it
leaves (approved, due, not Shabbat, at most 2 in 30 days, once), and the admin
routes that write and approve it.
"""

from datetime import datetime, timedelta

import pytest

from app.models import NewsletterSubscriber
from app.models.holiday_campaigns import HolidayCampaign
from app.services import holiday_campaigns as svc
from tests.conftest import auth_header, make_user

# Tuesday 05/01/2027 12:00 Israel = 10:00 UTC; Saturday 02/01/2027 12:00 Israel.
WEEKDAY_NOON = datetime(2027, 1, 5, 10, 0)
SHABBAT_NOON = datetime(2027, 1, 2, 10, 0)


@pytest.fixture
def sent(monkeypatch):
    out = []
    monkeypatch.setattr(
        svc,
        "send_email",
        lambda to, subject, body, **k: out.append((to, subject, body, k)),
    )
    return out


def _subscriber(db, email, proven=True):
    row = NewsletterSubscriber(email=email)
    if proven:
        row.consented_at = datetime(2026, 12, 1)
        row.consent_version = "2026-12-footer-v1"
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
        c = _campaign(db)
        counters = svc.send_due(db, now=WEEKDAY_NOON)
        assert counters["sent"] == 1
        assert [s[0] for s in sent] == ["yes@example.com"]
        assert sent[0][1] == "פרסומת: ט״ו בשבט מתקרב"
        assert sent[0][3]["kind"] == "campaign"
        assert "List-Unsubscribe" in sent[0][3]["headers"]
        assert "/newsletter/unsubscribe?token=" in sent[0][2]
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
        c = _campaign(db, send_at=SHABBAT_NOON - timedelta(days=1))
        assert svc.send_due(db, now=SHABBAT_NOON)["sent"] == 0
        db.refresh(c)
        assert c.status == "approved"
        assert svc.send_due(db, now=WEEKDAY_NOON)["sent"] == 1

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
