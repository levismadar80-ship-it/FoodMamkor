"""
Module:   test_self_request_demo
Purpose:  A business asks for a sample page of its own (`own_business: true` on
          POST /business-suggestions): the lead lands as source
          `self_request`, a WhatsApp number is required, and the admin outreach
          list shows the draft page that matches each open lead.
Touches:  Postgres test DB via TestClient; the admin digest is stubbed.
Does NOT: cover the community path (tests/test_business_suggestions.py) or the
          /v/ preview link itself (tests for producer_draft_preview).
Related:  backend/app/routers/business_suggestions.py ·
          backend/app/routers/admin_outreach.py list_leads ·
          backend/app/services/business_identity.py identity_matches_many.
"""

from unittest.mock import MagicMock

import pytest

from app.models.models import OutreachLead
from conftest import auth_header, make_producer, make_user

ENDPOINT = "/business-suggestions"


def _own(**overrides) -> dict:
    body = {
        "name": "המאפייה של רותי",
        "city": "חיפה",
        "instagram": "ruti.bakes",
        "phone": "0521234567",
        "own_business": True,
    }
    body.update(overrides)
    return body


def _stub_notify(monkeypatch) -> MagicMock:
    import app.routers.business_suggestions as mod

    mock = MagicMock()
    monkeypatch.setattr(mod, "notify_admin_new_business_suggestion", mock)
    return mock


def _admin(db) -> dict:
    return auth_header(make_user(db, role="admin"))


class TestOwnBusinessSubmit:
    def test_own_business_lands_as_self_request(self, client, db, monkeypatch):
        notify = _stub_notify(monkeypatch)
        r = client.post(ENDPOINT, json=_own())
        assert r.status_code == 201
        assert r.json() == {"ok": True}
        lead = db.query(OutreachLead).one()
        assert lead.source == "self_request"
        assert lead.status == "new"
        assert lead.phone == "0521234567"
        assert lead.instagram == "ruti.bakes"
        # The business is not a suggester: nothing of the community fields.
        assert lead.suggested_by_email is None
        assert lead.suggester_wants_update is False
        assert notify.call_args.kwargs.get("own_business") is True

    def test_community_suggestion_is_unchanged(self, client, db, monkeypatch):
        notify = _stub_notify(monkeypatch)
        r = client.post(ENDPOINT, json=_own(own_business=False, phone=None))
        assert r.status_code == 201
        assert db.query(OutreachLead).one().source == "community"
        assert notify.call_args.kwargs.get("own_business") is False

    def test_own_business_needs_a_phone(self, client, db, monkeypatch):
        _stub_notify(monkeypatch)
        r = client.post(ENDPOINT, json=_own(phone=None))
        assert r.status_code == 422
        assert "וואטסאפ" in r.text
        assert db.query(OutreachLead).count() == 0

    def test_own_business_ignores_suggester_fields(self, client, db, monkeypatch):
        _stub_notify(monkeypatch)
        headers = auth_header(make_user(db, email="someone@example-x.co.il"))
        r = client.post(
            ENDPOINT,
            json=_own(suggester_name="דנה", reason="טעים", wants_update=True),
            headers=headers,
        )
        assert r.status_code == 201
        lead = db.query(OutreachLead).one()
        assert lead.suggested_by_name is None
        assert lead.suggested_by_email is None
        assert lead.suggestion_reason is None
        assert lead.suggester_wants_update is False

    def test_repeat_on_existing_lead_moves_it_to_self_request(
        self, client, db, monkeypatch
    ):
        _stub_notify(monkeypatch)
        client.post(ENDPOINT, json=_own(own_business=False, phone=None))
        r = client.post(ENDPOINT, json=_own())
        assert r.status_code == 201
        assert r.json() == {"ok": True}
        lead = db.query(OutreachLead).one()
        assert lead.source == "self_request"
        assert "ביקשו עמוד" in (lead.notes or "")
        # MEH-4900: anyone can send this form, so the phone waits in the note
        # for the admin and never becomes the lead's own by itself.
        assert lead.phone is None
        assert "0521234567" in lead.notes

    def test_repeat_does_not_overwrite_an_existing_phone(self, client, db, monkeypatch):
        _stub_notify(monkeypatch)
        client.post(ENDPOINT, json=_own(phone="0501111111", own_business=False))
        client.post(ENDPOINT, json=_own(phone="0522222222"))
        lead = db.query(OutreachLead).one()
        assert lead.phone == "0501111111"
        assert "0522222222" in (lead.notes or "")

    def test_repeat_with_the_same_phone_written_otherwise_is_not_a_second_phone(
        self, client, db, monkeypatch
    ):
        _stub_notify(monkeypatch)
        client.post(ENDPOINT, json=_own(phone="0501111111", own_business=False))
        client.post(ENDPOINT, json=_own(phone="+972-50-111-1111"))
        lead = db.query(OutreachLead).one()
        assert lead.phone == "0501111111"
        assert "50" not in (lead.notes or "")

    def test_extra_links_land_in_the_note(self, client, db, monkeypatch):
        _stub_notify(monkeypatch)
        links = "https://facebook.com/ruti.bakes\n\n  https://maps.app.goo.gl/abc  \n"
        r = client.post(ENDPOINT, json=_own(extra_links=links))
        assert r.status_code == 201
        notes = db.query(OutreachLead).one().notes or ""
        assert "https://facebook.com/ruti.bakes\nhttps://maps.app.goo.gl/abc" in notes

    def test_extra_links_on_existing_lead_are_appended(self, client, db, monkeypatch):
        _stub_notify(monkeypatch)
        client.post(ENDPOINT, json=_own(own_business=False, phone=None))
        client.post(ENDPOINT, json=_own(extra_links="https://wolt.com/ruti"))
        assert "https://wolt.com/ruti" in (db.query(OutreachLead).one().notes or "")

    def test_email_and_facebook_land_in_the_note(self, client, db, monkeypatch):
        _stub_notify(monkeypatch)
        r = client.post(
            ENDPOINT,
            json=_own(
                contact_email=" Ruti@Example.co.il ",
                facebook="https://facebook.com/ruti.bakes",
                extra_links="https://wolt.com/ruti",
            ),
        )
        assert r.status_code == 201
        notes = db.query(OutreachLead).one().notes or ""
        assert "מייל: Ruti@example.co.il" in notes
        # Each URL on a line of its own, so the admin list links it.
        assert "https://facebook.com/ruti.bakes\nhttps://wolt.com/ruti" in notes

    def test_bad_email_is_422(self, client, db, monkeypatch):
        _stub_notify(monkeypatch)
        r = client.post(ENDPOINT, json=_own(contact_email="not-an-email"))
        assert r.status_code == 422
        assert db.query(OutreachLead).count() == 0

    def test_too_many_extra_links_is_422(self, client, db, monkeypatch):
        _stub_notify(monkeypatch)
        many = "\n".join(f"https://example.com/{i}" for i in range(11))
        r = client.post(ENDPOINT, json=_own(extra_links=many))
        assert r.status_code == 422
        assert db.query(OutreachLead).count() == 0

    def test_declined_lead_that_asks_again_waits_for_the_admin(
        self, client, db, monkeypatch
    ):
        _stub_notify(monkeypatch)
        client.post(ENDPOINT, json=_own(own_business=False, phone=None))
        lead = db.query(OutreachLead).one()
        lead.status = "declined"
        db.commit()
        client.post(ENDPOINT, json=_own())
        db.refresh(lead)
        # MEH-4900: a lead that said no is reopened by the admin, not by a form.
        assert lead.status == "declined"
        assert lead.source == "self_request"
        assert "ביקשו עמוד" in lead.notes

    def test_honeypot_stores_nothing(self, client, db, monkeypatch):
        notify = _stub_notify(monkeypatch)
        r = client.post(ENDPOINT, json=_own(company="Acme"))
        assert r.status_code == 201
        assert db.query(OutreachLead).count() == 0
        notify.assert_not_called()


class TestAdminListMatchingDraft:
    def test_source_filter_accepts_self_request(self, client, db, monkeypatch):
        _stub_notify(monkeypatch)
        client.post(ENDPOINT, json=_own())
        client.post(ENDPOINT, json=_own(name="אחר", own_business=False, phone=None))
        r = client.get("/admin/outreach?source=self_request", headers=_admin(db))
        assert r.status_code == 200
        assert [row["name"] for row in r.json()] == ["המאפייה של רותי"]

    def test_summary_counts_self_requests(self, client, db, monkeypatch):
        _stub_notify(monkeypatch)
        client.post(ENDPOINT, json=_own())
        client.post(ENDPOINT, json=_own(name="אחר", own_business=False, phone=None))
        r = client.get("/admin/outreach/metrics/summary", headers=_admin(db))
        assert r.status_code == 200
        assert r.json()["self_request"] == 1
        assert r.json()["community"] == 1

    def test_no_draft_yet_is_null(self, client, db, monkeypatch):
        _stub_notify(monkeypatch)
        client.post(ENDPOINT, json=_own())
        rows = client.get("/admin/outreach", headers=_admin(db)).json()
        assert len(rows) == 1
        assert rows[0]["matching_draft"] is None

    @pytest.mark.parametrize("phone, sendable", [(None, False), ("0529999999", True)])
    def test_draft_with_same_instagram_is_shown(
        self, client, db, monkeypatch, phone, sendable
    ):
        """MEH-4900: the link alone shows the draft; the phone lets it be sent."""
        _stub_notify(monkeypatch)
        client.post(ENDPOINT, json=_own(phone="0529999999"))
        draft = make_producer(db, name="רותי אופה", status="draft")
        draft.instagram = "https://instagram.com/Ruti.Bakes/"
        draft.phone = phone
        db.commit()
        rows = client.get("/admin/outreach", headers=_admin(db)).json()
        assert rows[0]["matching_draft"] == {
            "id": str(draft.id),
            "name": "רותי אופה",
            "status": "draft",
            "sendable": sendable,
        }

    def test_many_leads_each_get_their_own_match(self, client, db, monkeypatch):
        _stub_notify(monkeypatch)
        client.post(ENDPOINT, json=_own())
        client.post(
            ENDPOINT,
            json=_own(name="דבש הגליל", instagram="galil.honey", phone="0534567890"),
        )
        honey = make_producer(db, name="דבש הגליל", status="draft")
        honey.phone = "053-456-7890"
        db.commit()
        rows = {
            r["name"]: r
            for r in client.get("/admin/outreach", headers=_admin(db)).json()
        }
        assert rows["דבש הגליל"]["matching_draft"]["id"] == str(honey.id)
        assert rows["המאפייה של רותי"]["matching_draft"] is None

    def test_ownerless_draft_wins_over_a_live_page(self, client, db, monkeypatch):
        """Review of MEH-4399: found[0] could be a live page that shares the
        phone, whose /v/ mint answers 409. The ownerless draft is preferred,
        whatever the sort order puts first."""
        _stub_notify(monkeypatch)
        client.post(ENDPOINT, json=_own(phone="0529999999"))
        live = make_producer(db, name="א רותי בחנות", status="approved")
        live.instagram = "ruti.bakes"
        live.phone = "052-999-9999"  # two signals: sorts first
        draft = make_producer(db, name="ת רותי טיוטה", status="draft")
        draft.instagram = "ruti.bakes"
        draft.phone = "0529999999"
        db.commit()
        match = client.get("/admin/outreach", headers=_admin(db)).json()[0][
            "matching_draft"
        ]
        assert match["id"] == str(draft.id)
        assert match["sendable"] is True

    def test_only_a_live_page_is_shown_but_not_sendable(self, client, db, monkeypatch):
        _stub_notify(monkeypatch)
        client.post(ENDPOINT, json=_own())
        live = make_producer(db, name="רותי", status="approved")
        live.instagram = "ruti.bakes"
        db.commit()
        match = client.get("/admin/outreach", headers=_admin(db)).json()[0][
            "matching_draft"
        ]
        assert match["id"] == str(live.id)
        assert match["sendable"] is False

    def test_draft_with_an_owner_is_not_sendable(self, client, db, monkeypatch):
        _stub_notify(monkeypatch)
        client.post(ENDPOINT, json=_own())
        draft = make_producer(db, name="רותי", status="draft")
        draft.instagram = "ruti.bakes"
        owner = make_user(db, email="ruti-owner@example-x.co.il")
        owner.producer_id = draft.id
        db.commit()
        match = client.get("/admin/outreach", headers=_admin(db)).json()[0][
            "matching_draft"
        ]
        assert match["sendable"] is False

    def test_contacted_and_replied_leads_still_get_a_match(
        self, client, db, monkeypatch
    ):
        _stub_notify(monkeypatch)
        client.post(ENDPOINT, json=_own())
        draft = make_producer(db, name="רותי", status="draft")
        draft.instagram = "ruti.bakes"
        db.commit()
        lead = db.query(OutreachLead).one()
        for st in ("contacted", "replied"):
            lead.status = st
            db.commit()
            rows = client.get("/admin/outreach", headers=_admin(db)).json()
            assert rows[0]["matching_draft"]["id"] == str(draft.id), st

    def test_matching_is_not_one_query_per_lead(self, client, db, monkeypatch):
        """identity_matches_many reads the businesses once for the whole list:
        the statement count is the same for 1 lead and for 6."""
        from sqlalchemy import event

        _stub_notify(monkeypatch)
        headers = _admin(db)
        draft = make_producer(db, name="רותי", status="draft")
        draft.instagram = "ruti.bakes"
        db.commit()
        engine = db.get_bind()

        def count() -> int:
            seen: list[str] = []

            def on_exec(*args: object) -> None:
                seen.append("x")

            event.listen(engine, "before_cursor_execute", on_exec)
            try:
                assert client.get("/admin/outreach", headers=headers).status_code == 200
            finally:
                event.remove(engine, "before_cursor_execute", on_exec)
            return len(seen)

        client.post(ENDPOINT, json=_own())
        count()  # warm-up: the first request also fills per-process caches
        one = count()
        for i in range(5):
            client.post(ENDPOINT, json=_own(name=f"עסק {i}", phone=f"05300000{i:02d}"))
        assert count() == one

    def test_closed_lead_gets_no_match(self, client, db, monkeypatch):
        _stub_notify(monkeypatch)
        client.post(ENDPOINT, json=_own())
        lead = db.query(OutreachLead).one()
        lead.status = "registered"
        draft = make_producer(db, name="רותי", status="draft")
        draft.instagram = "ruti.bakes"
        db.commit()
        rows = client.get("/admin/outreach", headers=_admin(db)).json()
        assert rows[0]["matching_draft"] is None


def test_null_source_row_is_served_as_manual(client, db):
    """A raw-SQL row with NULL source/status used to 500 the whole list
    (OutreachLeadOut had a default, not a None coercion)."""
    from sqlalchemy import text

    db.execute(
        text(
            "INSERT INTO outreach_leads (id, name, source, status, created_at, updated_at) "
            "VALUES (gen_random_uuid(), 'שורה ישנה', NULL, NULL, now(), now())"
        )
    )
    db.commit()
    r = client.get("/admin/outreach", headers=_admin(db))
    assert r.status_code == 200
    assert r.json()[0]["source"] == "manual"
    assert r.json()[0]["status"] == "new"
