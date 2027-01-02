"""MEH-4181 — an ownerless draft's events: the admin builds them before the
business is contacted (no consent box yet), the preview link shows them, every
public read leaves them out, and publishing the page with the business's
consent puts them live with it.

Behaviour only (testing.md MEH-3531): each case calls a route and asserts
what came back or what is in the database.
"""

from datetime import datetime, timedelta, timezone

from joserfc import jwt as jose_jwt
from sqlalchemy.orm import object_session

from conftest import SUBMIT_READY_IMAGE, auth_header, make_producer, make_user

from app.auth import _jwt_key
from app.config import settings
from app.models.admin_ops import AdminAuditLog
from app.models.models import Event
from app.services.draft_preview import DRAFT_PREVIEW_TTL_DAYS
from app.services.share_links import mint_share_code
from app.utils.clock import israel_today


def _admin(db):
    return make_user(db, role="admin", email="admin-4181@example.com")


def _draft(db, **kw):
    kw.setdefault("images", [SUBMIT_READY_IMAGE])
    return make_producer(db, status="draft", **kw)


def _payload(**overrides) -> dict:
    payload = {
        "title": "שוק חמישי במשק",
        "event_date": (israel_today() + timedelta(days=5)).isoformat(),
        "category": "שוק",
        "city": "גבעת עדה",
    }
    payload.update(overrides)
    return payload


def _create(client, admin, producer_id, **overrides):
    return client.post(
        f"/admin/producers/{producer_id}/events",
        json=_payload(**overrides),
        headers=auth_header(admin),
    )


def _event(db, producer_id, *, title="יום שוק", days=7, is_active=True):
    ev = Event(
        producer_id=producer_id,
        title=title,
        event_date=israel_today() + timedelta(days=days),
        category="שוק",
        city="גבעת עדה",
        is_active=is_active,
    )
    db.add(ev)
    db.commit()
    db.refresh(ev)
    return ev


def _audit_details(db, action_prefix):
    return [
        r.details
        for r in db.query(AdminAuditLog).order_by(AdminAuditLog.created_at).all()
        if r.action.startswith(action_prefix)
    ]


def _preview_events(client, producer):
    db = object_session(producer)
    token = mint_share_code(
        db,
        producer_id=producer.id,
        scope="draft_preview",
        ttl_days=DRAFT_PREVIEW_TTL_DAYS,
        created_by=None,
    )[0]
    db.commit()
    return client.get(f"/producer-preview/{token}/events")


# ---------- the consent box ----------


class TestConsentBoxOnADraft:
    def test_ownerless_draft_event_saves_without_the_box(self, client, db):
        draft = _draft(db)
        admin = _admin(db)

        resp = _create(client, admin, draft.id)

        assert resp.status_code == 201, resp.text
        assert db.query(Event).filter(Event.producer_id == draft.id).count() == 1
        assert _audit_details(db, "POST /admin/producers/{producer_id}/events") == [
            {"after": {"draft_pending_consent": True}}
        ]

    def test_ticked_box_on_a_draft_is_still_recorded_as_consent(self, client, db):
        draft = _draft(db)
        admin = _admin(db)

        resp = _create(client, admin, draft.id, owner_consent=True)

        assert resp.status_code == 201, resp.text
        assert _audit_details(db, "POST /admin/producers/{producer_id}/events") == [
            {"after": {"owner_consent": True}}
        ]

    def test_live_business_still_needs_the_box(self, client, db):
        live = make_producer(db, status="approved")
        admin = _admin(db)

        resp = _create(client, admin, live.id)

        assert resp.status_code == 422
        assert resp.json()["detail"]["code"] == "owner_consent_required"
        assert db.query(Event).count() == 0

    def test_pending_business_still_needs_the_box(self, client, db):
        pending = make_producer(db, status="pending", images=[SUBMIT_READY_IMAGE])
        admin = _admin(db)

        resp = _create(client, admin, pending.id)

        assert resp.status_code == 422
        assert resp.json()["detail"]["code"] == "owner_consent_required"
        assert db.query(Event).count() == 0
        # Control: the same call with the box saves.
        assert _create(client, admin, pending.id, owner_consent=True).status_code == 201

    def test_draft_with_an_owner_still_needs_the_box(self, client, db):
        # Her own draft: she is the one who says yes, not a later publish.
        draft = _draft(db)
        owner = make_user(db, role="producer", email="owner-4181@example.com")
        owner.producer_id = draft.id
        db.commit()
        admin = _admin(db)

        resp = _create(client, admin, draft.id)

        assert resp.status_code == 422
        assert resp.json()["detail"]["code"] == "owner_consent_required"
        assert db.query(Event).count() == 0
        assert _create(client, admin, draft.id, owner_consent=True).status_code == 201

    def test_organizer_draft_still_needs_the_box(self, client, db):
        # An organizer row has no business page and is never published as one.
        draft = _draft(db)
        draft.kind = "organizer"
        db.commit()
        admin = _admin(db)

        resp = _create(client, admin, draft.id)

        assert resp.status_code == 422
        assert resp.json()["detail"]["code"] == "owner_consent_required"
        assert db.query(Event).count() == 0

    def test_box_set_to_false_is_refused_even_on_a_draft(self, client, db):
        draft = _draft(db)
        admin = _admin(db)

        resp = _create(client, admin, draft.id, owner_consent=False)

        assert resp.status_code == 422
        assert db.query(Event).count() == 0

    def test_edit_on_a_draft_without_the_box(self, client, db):
        draft = _draft(db)
        ev = _event(db, draft.id)
        admin = _admin(db)

        resp = client.put(
            f"/admin/events/{ev.id}",
            json={"title": "שוק שישי במשק"},
            headers=auth_header(admin),
        )

        assert resp.status_code == 200, resp.text
        db.refresh(ev)
        assert ev.title == "שוק שישי במשק"
        assert _audit_details(db, "PUT /admin/events/{event_id}") == [
            {"after": {"draft_pending_consent": True}}
        ]

    def test_edit_on_a_live_business_without_the_box_changes_nothing(self, client, db):
        live = make_producer(db, status="approved")
        ev = _event(db, live.id)
        admin = _admin(db)

        resp = client.put(
            f"/admin/events/{ev.id}",
            json={"title": "כותרת חדשה"},
            headers=auth_header(admin),
        )

        assert resp.status_code == 422
        assert resp.json()["detail"]["code"] == "owner_consent_required"
        db.refresh(ev)
        assert ev.title == "יום שוק"
        ok = client.put(
            f"/admin/events/{ev.id}",
            json={"title": "כותרת חדשה", "owner_consent": True},
            headers=auth_header(admin),
        )
        assert ok.status_code == 200

    def test_draft_event_fires_no_follower_alert(self, client, db, monkeypatch):
        import app.services.alert_sends as alerts

        fired = []
        monkeypatch.setattr(alerts, "fire_alerts", lambda *a, **k: fired.append(a))
        draft = _draft(db)
        live = make_producer(db, status="approved", name="עסק חי")
        admin = _admin(db)

        assert _create(client, admin, draft.id).status_code == 201
        assert fired == []
        # Control: the same call on a live business does fire one.
        assert _create(client, admin, live.id, owner_consent=True).status_code == 201
        assert len(fired) == 1


# ---------- the preview link ----------


class TestPreviewShowsDraftEvents:
    def test_zero_events(self, client, db):
        draft = _draft(db)
        resp = _preview_events(client, draft)
        assert resp.status_code == 200
        assert resp.json() == []

    def test_one_event(self, client, db):
        draft = _draft(db)
        ev = _event(db, draft.id)
        resp = _preview_events(client, draft)
        assert resp.status_code == 200
        assert [e["id"] for e in resp.json()] == [str(ev.id)]

    def test_many_upcoming_soonest_first_without_past_or_cancelled(self, client, db):
        draft = _draft(db)
        later = _event(db, draft.id, title="שוק מאוחר", days=20)
        sooner = _event(db, draft.id, title="שוק קרוב", days=3)
        today = _event(db, draft.id, title="שוק היום", days=0)
        _event(db, draft.id, title="שוק שעבר", days=-2)
        _event(db, draft.id, title="שוק שבוטל", days=4, is_active=False)

        resp = _preview_events(client, draft)

        assert resp.status_code == 200
        assert [e["id"] for e in resp.json()] == [
            str(today.id),
            str(sooner.id),
            str(later.id),
        ]

    def test_another_business_events_are_not_listed(self, client, db):
        draft = _draft(db)
        other = make_producer(db, status="approved", name="עסק אחר")
        _event(db, other.id)
        assert _preview_events(client, draft).json() == []

    def test_dead_link_is_404(self, client, db):
        assert client.get("/producer-preview/not-a-code/events").status_code == 404

    def test_old_preview_jwt_that_has_not_expired_is_404(self, client, db):
        """MEH-4072: a correctly signed pre-MEH-3896 preview JWT with a future
        `exp` no longer lists the draft's events; a live code still does."""
        draft = _draft(db)
        _event(db, draft.id)
        now = datetime.now(timezone.utc)
        old_jwt = jose_jwt.encode(
            {"alg": settings.algorithm},
            {
                "producer_id": str(draft.id),
                "iat": int(now.timestamp()),
                "exp": now + timedelta(days=1),
                "scope": "producer_draft_preview",
            },
            _jwt_key(),
        )
        assert client.get(f"/producer-preview/{old_jwt}/events").status_code == 404
        # Control: the same draft's events through a live code.
        resp = _preview_events(client, draft)
        assert resp.status_code == 200
        assert len(resp.json()) == 1

    def test_link_of_a_published_page_is_404(self, client, db):
        live = make_producer(db, status="approved")
        _event(db, live.id)
        assert _preview_events(client, live).status_code == 404

    def test_link_of_a_draft_with_an_owner_is_404(self, client, db):
        draft = _draft(db)
        owner = make_user(db, role="producer", email="owner2-4181@example.com")
        owner.producer_id = draft.id
        db.commit()
        _event(db, draft.id)
        assert _preview_events(client, draft).status_code == 404


# ---------- public reads, before and after publish ----------


class TestDraftEventsStayPrivateUntilPublish:
    def test_public_reads_leave_the_draft_event_out(self, client, db):
        draft = _draft(db)
        ev = _event(db, draft.id)
        live = make_producer(db, status="approved", name="עסק חי")
        control = _event(db, live.id, title="אירוע גלוי")

        listed = [e["id"] for e in client.get("/events").json()]
        assert str(control.id) in listed  # control: the feed is not just empty
        assert str(ev.id) not in listed
        by_business = client.get(f"/events?producer_id={draft.id}").json()
        assert by_business == []
        upcoming = [e["id"] for e in client.get("/events/upcoming?limit=20").json()]
        assert str(control.id) in upcoming
        assert str(ev.id) not in upcoming
        assert client.get(f"/events/{ev.id}").status_code == 404
        assert client.get(f"/events/{control.id}").status_code == 200

    def test_publish_with_consent_puts_the_event_live(self, client, db):
        draft = _draft(db)
        ev = _event(db, draft.id)
        admin = _admin(db)

        resp = client.post(
            f"/admin/producers/{draft.id}/publish-with-consent?slug=meshek-4181",
            json={
                "consent_confirmed": True,
                "consent_note": "אישרו עמוד ואירוע בוואטסאפ",
            },
            headers=auth_header(admin),
        )

        assert resp.status_code == 200, resp.text
        listed = [e["id"] for e in client.get("/events").json()]
        assert str(ev.id) in listed
        assert client.get(f"/events/{ev.id}").status_code == 200
