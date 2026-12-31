"""
Module:   test_meh4150_auto_publish
Purpose:  MEH-4150 — a recipe or an experience the AI really approved goes up
          on the site at once; anything short of that (FLAGGED, or the
          fail-open APPROVED of a missing / failing AI) waits for the admin.
Touches:  Postgres test DB via TestClient; moderation, emails and alerts are
          mocked — nothing is sent.
Does NOT: cover the AI check itself (test_*_moderation_unit.py) or the admin
          queue flows (test_meh1000, test_experiences).
Related:  backend/app/services/content_publish.py;
          backend/app/services/moderation_common.py auto_publishable;
          backend/app/routers/producer_recipes.py; backend/app/routers/experiences.py.
History:  MEH-4150 (creation, 02/12/2026).
"""

from unittest.mock import MagicMock
from uuid import uuid4

import pytest

from app.models.models import Experience, ProducerRecipe
from app.services.moderation_common import approved, auto_publishable
from conftest import auth_header, make_producer, make_user
from _test_experiences__common import _make_experience, _payload as _ex_payload
from test_meh3873_admin_business_content import _admin, _experience_payload, _owner_of

# ---------- helpers ----------


def _recipe_payload(**overrides) -> dict:
    # REUSES: tests/test_meh1000_recipe_admin_notification.py _payload
    base = {
        "title": "חלת מחמצת קלאסית",
        "description": "מתכון פשוט לחלה",
        "ingredients": "קמח, מים, מלח, מחמצת",
        "instructions": "לערבב, ללוש, להתפיח ולאפות ב-220 מעלות.",
        "prep_time_min": 30,
        "cook_time_min": 35,
        "servings": 8,
        "product_ids": [],
    }
    base.update(overrides)
    return base


def _owner(db):
    producer = make_producer(db, name=f"עסק {uuid4().hex[:6]}")
    user = make_user(db, role="producer", email=f"o{uuid4().hex[:8]}@example.com")
    user.producer_id = producer.id
    db.commit()
    db.refresh(user)
    return producer, user


REAL_APPROVED = {"status": "APPROVED", "reason": None, "suggestion": None}
FLAGGED = {"status": "FLAGGED", "reason": "לא ברור", "suggestion": None}


def _recipe_verdict(monkeypatch, verdict):
    import app.routers.producer_recipes as router_mod

    monkeypatch.setattr(router_mod, "validate_producer_recipe", lambda _: verdict)


def _experience_verdict(monkeypatch, verdict):
    import app.services.experience_writes as router_mod

    monkeypatch.setattr(router_mod, "validate_experience", lambda _: verdict)


@pytest.fixture
def recipe_spies(monkeypatch):
    import app.routers.producer_recipes as router_mod
    import app.services.content_notifications as cn

    spies = {"admin": MagicMock(), "owner": MagicMock(), "alert": MagicMock()}
    monkeypatch.setattr(router_mod, "notify_admin_new_recipe", spies["admin"])
    monkeypatch.setattr(cn, "notify_recipe_approved", spies["owner"])
    monkeypatch.setattr(
        "app.services.content_publish._fire_new_recipe_alert", spies["alert"]
    )
    return spies


@pytest.fixture
def experience_spies(monkeypatch):
    import app.services.experience_writes as router_mod
    import app.services.experience_notifications as en

    spies = {"admin": MagicMock(), "host": MagicMock()}
    monkeypatch.setattr(router_mod, "notify_admin_new_submission", spies["admin"])
    monkeypatch.setattr(en, "notify_host_approved", spies["host"])
    return spies


# ---------- auto_publishable ----------


@pytest.mark.parametrize(
    ("verdict", "expected"),
    [
        (REAL_APPROVED, True),
        (approved(), False),  # fail-open: the AI never looked
        (FLAGGED, False),
        ({"status": "REJECTED", "reason": "x", "suggestion": None}, False),
        ({}, False),
    ],
    ids=["real-approved", "fail-open", "flagged", "rejected", "empty"],
)
def test_auto_publishable(verdict, expected):
    assert auto_publishable(verdict) is expected


# ---------- recipes ----------


class TestRecipeCreate:
    def test_real_approved_publishes_with_no_admin_line(
        self, client, db, monkeypatch, recipe_spies
    ):
        _recipe_verdict(monkeypatch, REAL_APPROVED)
        _, owner = _owner(db)
        resp = client.post(
            "/producers/me/recipes", json=_recipe_payload(), headers=auth_header(owner)
        )
        assert resp.status_code == 201, resp.text
        assert resp.json()["moderation_status"] == "approved"
        row = db.query(ProducerRecipe).one()
        assert row.moderation_status == "approved"
        assert row.published is True
        recipe_spies["admin"].assert_not_called()
        recipe_spies["owner"].assert_not_called()  # she sees it on screen
        recipe_spies["alert"].assert_called_once()  # favourites hear of it

    @pytest.mark.parametrize(
        "verdict", [approved(), FLAGGED], ids=["fail-open", "flagged"]
    )
    def test_short_of_real_approved_waits_for_admin(
        self, client, db, monkeypatch, recipe_spies, verdict
    ):
        _recipe_verdict(monkeypatch, verdict)
        _, owner = _owner(db)
        resp = client.post(
            "/producers/me/recipes", json=_recipe_payload(), headers=auth_header(owner)
        )
        assert resp.status_code == 201, resp.text
        row = db.query(ProducerRecipe).one()
        assert row.moderation_status == "pending"
        assert row.published is False
        recipe_spies["admin"].assert_called_once()
        recipe_spies["alert"].assert_not_called()


class TestRecipeEdit:
    def _published(self, client, db, monkeypatch, owner):
        _recipe_verdict(monkeypatch, REAL_APPROVED)
        resp = client.post(
            "/producers/me/recipes", json=_recipe_payload(), headers=auth_header(owner)
        )
        return resp.json()["id"]

    def test_content_edit_really_approved_stays_published(
        self, client, db, monkeypatch, recipe_spies
    ):
        _, owner = _owner(db)
        recipe_id = self._published(client, db, monkeypatch, owner)
        recipe_spies["alert"].reset_mock()
        resp = client.patch(
            f"/producers/me/recipes/{recipe_id}",
            json={"instructions": "גרסה חדשה: ללוש 15 דקות ולאפות."},
            headers=auth_header(owner),
        )
        assert resp.status_code == 200, resp.text
        db.expire_all()
        row = db.get(ProducerRecipe, recipe_id)
        assert row.moderation_status == "approved"
        assert row.published is True
        recipe_spies["admin"].assert_not_called()
        # Already public before the edit: no second «מתכון חדש» alert.
        recipe_spies["alert"].assert_not_called()

    def test_content_edit_flagged_goes_back_to_the_queue(
        self, client, db, monkeypatch, recipe_spies
    ):
        _, owner = _owner(db)
        recipe_id = self._published(client, db, monkeypatch, owner)
        _recipe_verdict(monkeypatch, FLAGGED)
        resp = client.patch(
            f"/producers/me/recipes/{recipe_id}",
            json={"instructions": "גרסה חדשה: ללוש 15 דקות ולאפות."},
            headers=auth_header(owner),
        )
        assert resp.status_code == 200, resp.text
        db.expire_all()
        row = db.get(ProducerRecipe, recipe_id)
        assert row.moderation_status == "pending"
        assert row.published is False
        recipe_spies["admin"].assert_called_once()


@pytest.mark.parametrize("admin_action", ["request-changes", "reject"])
def test_an_edit_never_lifts_an_admin_decision(
    client, db, monkeypatch, recipe_spies, admin_action
):
    """Security review finding: the owner must not be able to undo the
    admin's «נדרשים שינויים» or rejection by editing until the model says
    APPROVED. Only a recipe that was already up goes straight back up."""
    _recipe_verdict(monkeypatch, FLAGGED)
    _, owner = _owner(db)
    admin = make_user(db, role="admin", email=f"adm-{admin_action}@example.com")
    recipe_id = client.post(
        "/producers/me/recipes", json=_recipe_payload(), headers=auth_header(owner)
    ).json()["id"]
    body = {"feedback": "נא לפרט כמויות"} if admin_action == "request-changes" else {
        "reason": "התוכן לא מתאים לפלטפורמה"
    }
    resp = client.post(
        f"/admin/recipes/{recipe_id}/{admin_action}", json=body, headers=auth_header(admin)
    )
    assert resp.status_code == 200, resp.text
    _recipe_verdict(monkeypatch, REAL_APPROVED)
    resp = client.patch(
        f"/producers/me/recipes/{recipe_id}",
        json={"instructions": "גרסה חדשה: ללוש 15 דקות ולאפות."},
        headers=auth_header(owner),
    )
    assert resp.status_code == 200, resp.text
    db.expire_all()
    row = db.get(ProducerRecipe, recipe_id)
    assert row.moderation_status == "pending"
    assert row.published is False


def test_admin_approve_still_emails_the_owner(client, db, monkeypatch, recipe_spies):
    _recipe_verdict(monkeypatch, FLAGGED)
    _, owner = _owner(db)
    admin = make_user(db, role="admin", email="adm4150@example.com")
    recipe_id = client.post(
        "/producers/me/recipes", json=_recipe_payload(), headers=auth_header(owner)
    ).json()["id"]
    resp = client.post(f"/admin/recipes/{recipe_id}/approve", headers=auth_header(admin))
    assert resp.status_code == 200, resp.text
    recipe_spies["owner"].assert_called_once()
    recipe_spies["alert"].assert_called_once()


# ---------- experiences ----------


class TestExperienceCreate:
    def test_real_approved_publishes_with_no_admin_line(
        self, client, db, monkeypatch, experience_spies
    ):
        _experience_verdict(monkeypatch, REAL_APPROVED)
        user = make_user(db, role="producer", email="h4150@example.com")
        resp = client.post("/experiences", json=_ex_payload(), headers=auth_header(user))
        assert resp.status_code == 201, resp.text
        assert resp.json()["status"] == "approved"
        assert db.query(Experience).one().status == "approved"
        experience_spies["admin"].assert_not_called()
        experience_spies["host"].assert_not_called()

    @pytest.mark.parametrize(
        "verdict", [approved(), FLAGGED], ids=["fail-open", "flagged"]
    )
    def test_short_of_real_approved_waits_for_admin(
        self, client, db, monkeypatch, experience_spies, verdict
    ):
        _experience_verdict(monkeypatch, verdict)
        user = make_user(db, role="producer", email="h4150b@example.com")
        resp = client.post("/experiences", json=_ex_payload(), headers=auth_header(user))
        assert resp.status_code == 201, resp.text
        assert db.query(Experience).one().status == "pending"
        experience_spies["admin"].assert_called_once()


class TestExperienceEdit:
    def test_content_edit_really_approved_stays_up(
        self, client, db, monkeypatch, experience_spies
    ):
        _experience_verdict(monkeypatch, REAL_APPROVED)
        host = make_user(db, role="producer", email="h4150c@example.com")
        ex = _make_experience(db, host, status="approved")
        resp = client.put(
            f"/experiences/{ex.id}",
            json={"description": "תיאור חדש וארוך דיו שמכיל יותר מעשרים תווים."},
            headers=auth_header(host),
        )
        assert resp.status_code == 200, resp.text
        db.refresh(ex)
        assert ex.status == "approved"
        experience_spies["host"].assert_not_called()

    def test_content_edit_fail_open_goes_back_to_pending(
        self, client, db, monkeypatch, experience_spies
    ):
        _experience_verdict(monkeypatch, approved())
        host = make_user(db, role="producer", email="h4150d@example.com")
        ex = _make_experience(db, host, status="approved")
        resp = client.put(
            f"/experiences/{ex.id}",
            json={"description": "תיאור חדש וארוך דיו שמכיל יותר מעשרים תווים."},
            headers=auth_header(host),
        )
        assert resp.status_code == 200, resp.text
        db.refresh(ex)
        assert ex.status == "pending"


@pytest.mark.parametrize("status", ["changes_requested", "rejected"])
def test_an_experience_edit_never_lifts_an_admin_decision(
    client, db, monkeypatch, experience_spies, status
):
    _experience_verdict(monkeypatch, REAL_APPROVED)
    host = make_user(db, role="producer", email=f"h4150-{status}@example.com")
    ex = _make_experience(db, host, status=status)
    resp = client.put(
        f"/experiences/{ex.id}",
        json={"description": "תיאור חדש וארוך דיו שמכיל יותר מעשרים תווים."},
        headers=auth_header(host),
    )
    assert resp.status_code == 200, resp.text
    db.refresh(ex)
    assert ex.status == "pending"


def test_the_text_the_page_shows_reaches_the_model(client, db, monkeypatch):
    """Security review finding: requirements, schedule and address are on
    the page, so a verdict that publishes must have read them."""
    seen = []
    import app.services.experience_writes as router_mod

    monkeypatch.setattr(
        router_mod, "validate_experience", lambda p: seen.append(p) or REAL_APPROVED
    )
    host = make_user(db, role="producer", email="h4150-text@example.com")
    ex = _make_experience(db, host, status="approved")
    resp = client.put(
        f"/experiences/{ex.id}",
        json={
            "requirements": "להביא סינר",
            "included": "כל חומרי הגלם",
            "recurring_schedule": "כל שישי 9:00",
        },
        headers=auth_header(host),
    )
    assert resp.status_code == 200, resp.text
    assert seen[-1]["requirements"] == "להביא סינר"
    assert seen[-1]["included"] == "כל חומרי הגלם"
    assert seen[-1]["recurring_schedule"] == "כל שישי 9:00"
    assert "address" in seen[-1]


def test_build_prompt_carries_the_page_text():
    from app.services.experience_moderation import _build_prompt

    _, user = _build_prompt(
        {
            "title": "סדנה",
            "requirements": "להביא סינר",
            "included": "קפה ועוגה",
            "recurring_schedule": "כל שישי",
            "address": "רחוב הזית 3",
        }
    )
    for text in ("להביא סינר", "קפה ועוגה", "כל שישי", "רחוב הזית 3"):
        assert text in user


def test_admin_created_experience_really_approved_is_published(
    client, db, monkeypatch, experience_spies
):
    _experience_verdict(monkeypatch, REAL_APPROVED)
    producer = make_producer(db, status="approved")
    _owner_of(db, producer, email="host-4150@example.com")
    resp = client.post(
        f"/admin/producers/{producer.id}/experiences",
        json=_experience_payload(),
        headers=auth_header(_admin(db)),
    )
    assert resp.status_code == 201, resp.text
    assert db.query(Experience).one().status == "approved"
    experience_spies["host"].assert_not_called()


def test_admin_approve_still_emails_the_host(client, db, experience_spies):
    host = make_user(db, role="producer", email="h4150e@example.com")
    admin = make_user(db, role="admin", email="adm4150e@example.com")
    ex = _make_experience(db, host, status="pending")
    resp = client.post(f"/admin/experiences/{ex.id}/approve", headers=auth_header(admin))
    assert resp.status_code == 200, resp.text
    experience_spies["host"].assert_called_once()
