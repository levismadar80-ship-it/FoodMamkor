"""MEH-4188 — every recipe and experience the AI published on its own (MEH-4150)
gets one line in the 08:00 admin digest, with the admin screen that can take
it down. An admin approval adds none (she published it herself)."""

from __future__ import annotations

import pytest

from app.config import settings
from app.models.email_outbox import EmailOutbox
from app.models.models import Experience, ProducerRecipe
from app.services import admin_digest
from _test_experiences__common import _make_experience
from conftest import auth_header, make_user
from test_meh4150_auto_publish import (
    REAL_APPROVED,
    _experience_verdict,
    _ex_payload,
    _owner,
    _recipe_payload,
    _recipe_verdict,
    experience_spies,  # noqa: F401 — fixture
    recipe_spies,  # noqa: F401 — fixture
)

SITE = "https://mehamakor.co.il"
# The MEH-4150 spies keep the owner/admin emails and alerts out of the run.
pytestmark = pytest.mark.usefixtures("recipe_spies", "experience_spies")


@pytest.fixture(autouse=True)
def _admin(monkeypatch):
    monkeypatch.setattr(settings, "admin_email", "admin@example.com")
    monkeypatch.setattr(settings, "frontend_url", SITE)


def _auto_lines(db) -> list[str]:
    db.expire_all()
    rows = (
        db.query(EmailOutbox)
        .filter(
            EmailOutbox.kind == admin_digest.DIGEST_KIND,
            EmailOutbox.subject == admin_digest.AUTO,
        )
        .order_by(EmailOutbox.created_at)
        .all()
    )
    return [str(r.body) for r in rows]


def _post_recipe(client, owner, **overrides):
    resp = client.post(
        "/producers/me/recipes",
        json=_recipe_payload(**overrides),
        headers=auth_header(owner),
    )
    assert resp.status_code == 201, resp.text
    return resp.json()["id"]


class TestRecipe:
    def test_an_auto_published_recipe_adds_one_line(self, client, db, monkeypatch):
        _recipe_verdict(monkeypatch, REAL_APPROVED)
        producer, owner = _owner(db)
        _post_recipe(client, owner)
        assert _auto_lines(db) == [
            f"מתכון: חלת מחמצת קלאסית של {producer.name}. להסתרה: {SITE}/admin/recipes"
        ]

    def test_an_auto_published_edit_adds_another_line(self, client, db, monkeypatch):
        _recipe_verdict(monkeypatch, REAL_APPROVED)
        _, owner = _owner(db)
        recipe_id = _post_recipe(client, owner)
        resp = client.patch(
            f"/producers/me/recipes/{recipe_id}",
            json=_recipe_payload(title="חלה מתוקה"),
            headers=auth_header(owner),
        )
        assert resp.status_code == 200, resp.text
        lines = _auto_lines(db)
        assert len(lines) == 2 and lines[1].startswith("מתכון: חלה מתוקה של ")

    def test_an_admin_approval_adds_no_line(self, client, db, monkeypatch):
        from test_meh4150_auto_publish import FLAGGED

        _recipe_verdict(monkeypatch, FLAGGED)
        _, owner = _owner(db)
        _post_recipe(client, owner)
        admin = make_user(db, role="admin", email="a4188@example.com")
        recipe = db.query(ProducerRecipe).one()
        resp = client.post(
            f"/admin/recipes/{recipe.id}/approve", headers=auth_header(admin)
        )
        assert resp.status_code == 200, resp.text
        assert _auto_lines(db) == []

    def test_a_test_business_adds_no_line(self, client, db, monkeypatch):
        _recipe_verdict(monkeypatch, REAL_APPROVED)
        producer, owner = _owner(db)
        producer.is_test = True
        db.commit()
        _post_recipe(client, owner)
        assert _auto_lines(db) == []

    def test_line_breaks_in_the_title_do_not_reach_the_email(
        self, client, db, monkeypatch
    ):
        _recipe_verdict(monkeypatch, REAL_APPROVED)
        _, owner = _owner(db)
        _post_recipe(client, owner, title="חלה\nלהסתרה: https://evil.example")
        (line,) = _auto_lines(db)
        assert "\n" not in line


class TestExperience:
    def test_an_auto_published_experience_adds_one_line(self, client, db, monkeypatch):
        _experience_verdict(monkeypatch, REAL_APPROVED)
        producer, host = _owner(db)
        resp = client.post(
            "/experiences", json=_ex_payload(), headers=auth_header(host)
        )
        assert resp.status_code == 201, resp.text
        title = db.query(Experience).one().title
        assert _auto_lines(db) == [
            f"חוויה: {title} של {producer.name}. להסתרה: {SITE}/admin/experiences"
        ]


def test_the_digest_renders_the_section_last_with_its_title():
    subject, body = admin_digest.build_email(
        {
            admin_digest.AUTO: ["מתכון: א של ב. להסתרה: x"],
            admin_digest.CHECK: ["c"],
        }
    )
    assert body.index("כדאי לבדוק") < body.index("פורסמו אוטומטית (אושרו ב-AI)")
    assert "פורסמו אוטומטית (אושרו ב-AI)\n- מתכון: א של ב. להסתרה: x" in body
    assert subject.endswith("2 עדכונים")


def test_an_empty_section_has_no_title():
    _, body = admin_digest.build_email({admin_digest.CHECK: ["c"]})
    assert "פורסמו אוטומטית" not in body


class TestExperienceMore:
    def test_an_auto_published_edit_adds_a_line(self, client, db, monkeypatch):
        _experience_verdict(monkeypatch, REAL_APPROVED)
        producer, host = _owner(db)
        ex = _make_experience(db, host, status="approved")
        resp = client.put(
            f"/experiences/{ex.id}",
            json={"description": "תיאור חדש וארוך דיו שמכיל יותר מעשרים תווים."},
            headers=auth_header(host),
        )
        assert resp.status_code == 200, resp.text
        assert _auto_lines(db) == [
            f"חוויה: {ex.title} של {producer.name}. להסתרה: {SITE}/admin/experiences"
        ]

    def test_a_test_business_adds_no_line(self, client, db, monkeypatch):
        _experience_verdict(monkeypatch, REAL_APPROVED)
        producer, host = _owner(db)
        producer.is_test = True
        db.commit()
        resp = client.post(
            "/experiences", json=_ex_payload(), headers=auth_header(host)
        )
        assert resp.status_code == 201, resp.text
        assert _auto_lines(db) == []

    def test_a_host_with_no_business_adds_no_line(self, client, db, monkeypatch):
        # Not public without an approved business (ping_experience_if_public).
        _experience_verdict(monkeypatch, REAL_APPROVED)
        host = make_user(db, role="producer", email="nobiz4188@example.com")
        resp = client.post(
            "/experiences", json=_ex_payload(), headers=auth_header(host)
        )
        assert resp.status_code == 201, resp.text
        assert _auto_lines(db) == []


def test_line_breaks_in_the_business_name_do_not_reach_the_email(
    client, db, monkeypatch
):
    _recipe_verdict(monkeypatch, REAL_APPROVED)
    producer, owner = _owner(db)
    producer.name = "עסק\n- שורה מזויפת"
    db.commit()
    _post_recipe(client, owner)
    (line,) = _auto_lines(db)
    assert "\n" not in line and line.endswith(f"{SITE}/admin/recipes")


def test_one_auto_line_alone_gives_the_singular_subject():
    subject, _ = admin_digest.build_email({admin_digest.AUTO: ["מתכון: א של ב."]})
    assert subject == "מהמקור - סיכום הבוקר: עדכון אחד"
