"""MEH-4467: a decision made on an old list does not undo the first one.

Two admins have the same queue open. The first decides; the second still sees
the row as it was and decides again: a rejected recipe went live, a page that
was hidden came back, and the owner got a second message. Each screen now sends
the status it showed, and a different one is a 409 that writes and sends
nothing. The businesses' approve and reject are in
test_admin_approval_transitions.py.
"""

from __future__ import annotations

import re
from datetime import UTC, datetime
from uuid import uuid4

import app.routers.admin_experiences as experiences_mod
import app.routers.admin_recipes as recipes_mod
import app.services.experience_notifications as notifications_mod
import pytest
from app.main import app
from app.models.models import ProducerReview
from conftest import auth_header, make_producer, make_user
from test_experiences import _make_experience
from test_meh997_admin_recipes_badge import _make_recipe

VERBS = ("approve", "request-changes", "reject")


def _admin(db):
    return auth_header(make_user(db, role="admin", email=f"a{uuid4().hex[:6]}@t.com"))


def _decide(client, url, seen, admin):
    """Approve takes it in the address (it has no body), the others in the body."""
    if url.endswith("/approve"):
        return client.post(url, params={"expected_status": seen}, headers=admin)
    body = {"feedback": "חסרות כמויות", "expected_status": seen}
    return client.post(url, json=body, headers=admin)


def _decided_already(resp) -> bool:
    return (
        resp.status_code == 409
        and resp.json()["detail"]["code"] == "admin_item_status_changed"
    )


@pytest.mark.parametrize("verb", VERBS)
def test_a_recipe_decided_since_is_left_alone(client, db, monkeypatch, verb):
    sent = []
    for name in ("notify_recipe_changes_requested", "notify_recipe_rejected"):
        monkeypatch.setattr(recipes_mod, name, lambda *a, **k: sent.append(a))
    producer = make_producer(db)
    owner = make_user(db, email=f"o{uuid4().hex[:6]}@t.com")
    owner.producer_id = producer.id
    db.commit()
    first = "approved" if verb != "approve" else "rejected"
    recipe = _make_recipe(
        db, producer, moderation_status=first, published=first == "approved"
    )
    url, admin = f"/admin/recipes/{recipe.id}/{verb}", _admin(db)

    assert _decided_already(_decide(client, url, "pending", admin))
    db.refresh(recipe)
    assert (recipe.moderation_status, recipe.published) == (first, first == "approved")
    assert sent == []

    # Control: the same decision by someone who sees the row as it is.
    assert _decide(client, url, first, admin).status_code == 200


@pytest.mark.parametrize("verb", VERBS)
def test_an_experience_decided_since_is_left_alone(client, db, monkeypatch, verb):
    sent = []
    for mod, name in (
        (experiences_mod, "notify_host_changes_requested"),
        (experiences_mod, "notify_host_rejected"),
        (experiences_mod, "notify_host_taken_down"),
        (notifications_mod, "notify_host_approved"),
    ):
        monkeypatch.setattr(mod, name, lambda *a, **k: sent.append(a))
    host = make_user(db, role="consumer", email=f"h{uuid4().hex[:6]}@t.com")
    first = "approved" if verb != "approve" else "rejected"
    ex = _make_experience(db, host, status=first)
    url, admin = f"/admin/experiences/{ex.id}/{verb}", _admin(db)

    assert _decided_already(_decide(client, url, "pending", admin))
    db.refresh(ex)
    assert ex.status == first
    assert sent == []

    assert _decide(client, url, first, admin).status_code == 200
    assert len(sent) == 1


def test_a_second_hide_does_not_put_the_page_back(client, db):
    """The toggle flips whatever it finds: two «השהה» from two lists = live."""
    producer = make_producer(db, status="approved")
    url, admin = f"/admin/producers/{producer.id}/toggle-status", _admin(db)
    seen = {"expected_status": "approved"}
    assert client.post(url, params=seen, headers=admin).status_code == 200
    again = client.post(url, params=seen, headers=admin)
    assert again.status_code == 409, again.text
    assert again.json()["detail"]["code"] == "admin_business_status_changed"
    db.refresh(producer)
    assert producer.status == "inactive"


def test_a_review_edited_since_is_not_published_unread(client, db):
    edited = datetime(2026, 11, 20, 8, 0, tzinfo=UTC)
    review = ProducerReview(
        producer_id=make_producer(db).id,
        user_id=make_user(db, email=f"w{uuid4().hex[:6]}@t.com").id,
        stars=4,
        body="ביקורת שנערכה אחרי שהוסתרה",
        is_hidden=True,
        edited_after_hidden_at=edited,
    )
    db.add(review)
    db.commit()
    url, admin = f"/admin/reviews/{review.id}/unhide", _admin(db)

    # The page loaded before the edit, so it showed none.
    old = client.put(url, params={"seen": ""}, headers=admin)
    assert old.status_code == 409, old.text
    assert old.json()["detail"]["code"] == "review_changed"
    db.refresh(review)
    assert review.is_hidden is True

    read = client.get("/admin/reviews", headers=admin).json()
    seen = next(r for r in read if r["id"] == str(review.id))["edited_after_hidden_at"]
    assert client.put(url, params={"seen": seen}, headers=admin).status_code == 200


# Decisions that need no `expected_status`, each with its reason.
_OTHER_PROTECTION = {
    "/admin/producers/{producer_id}/request-changes": "409 unless pending; a second request is a wanted action",
    "/admin/producers/{producer_id}/video/approve": "compares the video that was reviewed",
    "/admin/producers/{producer_id}/video/reject": "compares the video that was reviewed",
    "/admin/producers/{producer_id}/product-drafts/approve": "names the drafts the list showed",
    "/admin/kashrut/{request_id}/approve": "409 unless pending",
    "/admin/kashrut/{request_id}/reject": "409 unless pending",
    "/admin/product-stamps/{product_id}/approve": "compares the photo that was reviewed",
    "/admin/product-stamps/{product_id}/reject": "refused unless a photo is waiting",
    "/admin/social-posts/{post_id}/approve": "refused unless the post is queued",
    "/admin/holiday-campaigns/{campaign_id}/approve": "refused unless a draft",
    "/admin/review-photos/{photo_id}/hide": "a photo cannot be edited; both ways are free",
    "/admin/review-photos/{photo_id}/unhide": "a photo cannot be edited; both ways are free",
}
_DECISION = re.compile(r"/(approve|reject|request-changes|toggle-status|hide|unhide)$")


def _decisions_without_a_check(spec: dict) -> set[str]:
    """Admin decisions on one row that do not take what the screen showed."""
    missing = set()
    for path, methods in spec["paths"].items():
        if not (path.startswith("/admin/") and _DECISION.search(path)):
            continue
        for operation in (o for m, o in methods.items() if m in ("post", "put")):
            names = {p["name"] for p in operation.get("parameters", [])}
            ref = str(operation.get("requestBody", {}))
            for schema in re.findall(r"#/components/schemas/(\w+)", ref):
                names |= set(spec["components"]["schemas"][schema]["properties"])
            if not names & {"expected_status", "seen"}:
                missing.add(path)
    return missing


def test_every_admin_decision_says_what_the_screen_showed() -> None:
    spec = app.openapi()
    # Control: a route with neither is caught.
    bare = {"paths": {"/admin/x/{id}/approve": {"post": {}}}, "components": {}}
    assert _decisions_without_a_check(bare) == {"/admin/x/{id}/approve"}
    assert _decisions_without_a_check(spec) == set(_OTHER_PROTECTION)


@pytest.mark.parametrize("kind", ["recipes", "experiences"])
def test_an_approval_is_for_the_text_the_admin_read(client, db, kind):
    """MEH-4900: the owner saved again after the admin's list was read."""
    if kind == "recipes":
        producer = make_producer(db)
        row = _make_recipe(db, producer, moderation_status="pending", published=False)
        status = lambda: row.moderation_status  # noqa: E731
    else:
        host = make_user(db, role="consumer", email=f"h{uuid4().hex[:6]}@t.com")
        row = _make_experience(db, host, status="pending")
        status = lambda: row.status  # noqa: E731
    url, admin = f"/admin/{kind}/{row.id}/approve", _admin(db)

    def approve(seen):
        return client.post(
            url,
            params={"expected_status": "pending", "seen_updated_at": seen},
            headers=admin,
        )

    listed = client.get(
        f"/admin/{kind}", params={"status": "pending"}, headers=admin
    ).json()
    items = listed if isinstance(listed, list) else listed["items"]
    seen = items[0]["updated_at"]

    row.updated_at = datetime(2020, 1, 1, tzinfo=UTC)
    db.commit()
    assert _decided_already(approve(seen))
    db.refresh(row)
    assert status() == "pending"
    row.updated_at = datetime.fromisoformat(seen)
    db.commit()
    assert approve(seen).status_code == 200
