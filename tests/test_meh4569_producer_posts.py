"""MEH-4569: a business's page updates (producer_posts).

Covers the owner routes (create, list, delete, IDOR), the cap on LIVE posts,
expiry, the AI check (REJECTED → 422 and nothing saved; FLAGGED → saved and
an admin line; fail-open → saved), the public payload (live only, newest
first, none on another business), the follower alert, the admin take-down and
the retention purge.
"""

from datetime import timedelta
from uuid import uuid4

import pytest

import app.services.approved_edit_moderation as moderation
import app.services.producer_posts as posts_svc
from app.limits import MAX_LIVE_POSTS
from app.models.producer_posts import ProducerPost
from app.services import retention_purge
from app.utils.clock import utc_now
from conftest import auth_header, make_producer, make_user
from app.api_errors import detail_text

IMG = "https://example.com/bread.jpg"


def _owner(db, *, status="approved"):
    producer = make_producer(db, name=f"מאפיית בדיקה {uuid4().hex[:6]}", status=status)
    user = make_user(db, role="producer", email=f"o-{uuid4().hex[:8]}@example.com")
    user.producer_id = producer.id
    db.commit()
    db.refresh(user)
    return producer, user


def _verdict(monkeypatch, status):
    calls = []

    def fake(texts, surface):
        calls.append((texts, surface))
        return status

    monkeypatch.setattr(moderation, "moderate", fake)
    return calls


def _seed(db, producer, *, days_left=10, body="עדכון", ago=0):
    now = utc_now()
    post = ProducerPost(
        producer_id=producer.id,
        body=body,
        expires_at=now + timedelta(days=days_left),
        created_at=now - timedelta(minutes=ago),
        updated_at=now,
    )
    db.add(post)
    db.commit()
    return post


@pytest.fixture(autouse=True)
def _no_alert_fanout(monkeypatch):
    sent = []
    monkeypatch.setattr(
        posts_svc,
        "fire_new_post_alert",
        lambda bt, db, producer, post: sent.append(post.id),
    )
    import app.routers.producer_posts as router_mod

    monkeypatch.setattr(
        router_mod,
        "fire_new_post_alert",
        lambda bt, db, producer, post: sent.append(post.id),
    )
    return sent


# ---------- create ----------


def _own_photo(monkeypatch):
    from app.services import image_ownership

    monkeypatch.setattr(image_ownership, "is_own_upload", lambda user, url: url == IMG)


def test_create_saves_text_photo_and_expiry(client, db, monkeypatch):
    _verdict(monkeypatch, "APPROVED")
    _own_photo(monkeypatch)
    producer, user = _owner(db)
    r = client.post(
        "/producers/me/posts",
        json={"body": "  יצאה אפייה של חלות לשבת  ", "image_url": IMG, "days": 7},
        headers=auth_header(user),
    )
    assert r.status_code == 201, r.text
    out = r.json()
    assert out["body"] == "יצאה אפייה של חלות לשבת"
    assert out["image_url"] == IMG
    row = db.query(ProducerPost).filter(ProducerPost.producer_id == producer.id).one()
    span = row.expires_at - row.created_at
    assert timedelta(days=7) - timedelta(seconds=5) < span <= timedelta(days=7)


def test_default_duration_is_30_days(client, db, monkeypatch):
    _verdict(monkeypatch, "APPROVED")
    producer, user = _owner(db)
    r = client.post(
        "/producers/me/posts", json={"body": "עונת התותים"}, headers=auth_header(user)
    )
    assert r.status_code == 201
    row = db.query(ProducerPost).filter(ProducerPost.producer_id == producer.id).one()
    assert (row.expires_at - row.created_at).days == 30


@pytest.mark.parametrize("days", [1, 14, 365])
def test_duration_outside_the_three_choices_is_422(client, db, days):
    _producer, user = _owner(db)
    r = client.post(
        "/producers/me/posts",
        json={"body": "שלום", "days": days},
        headers=auth_header(user),
    )
    assert r.status_code == 422


def test_body_over_300_after_markup_is_stripped_is_422(client, db, monkeypatch):
    _verdict(monkeypatch, "APPROVED")
    _producer, user = _owner(db)
    ok = client.post(
        "/producers/me/posts",
        json={"body": "<b>" + "א" * 300 + "</b>"},
        headers=auth_header(user),
    )
    assert ok.status_code == 201, ok.text
    too_long = client.post(
        "/producers/me/posts", json={"body": "א" * 301}, headers=auth_header(user)
    )
    assert too_long.status_code == 422


def test_markup_only_body_is_422(client, db):
    _producer, user = _owner(db)
    r = client.post(
        "/producers/me/posts", json={"body": "<b></b>"}, headers=auth_header(user)
    )
    assert r.status_code == 422


def test_non_https_image_is_422(client, db):
    _producer, user = _owner(db)
    r = client.post(
        "/producers/me/posts",
        json={"body": "שלום", "image_url": "javascript:alert(1)"},
        headers=auth_header(user),
    )
    assert r.status_code == 422


def test_photo_that_is_not_her_own_upload_is_403(client, db, monkeypatch):
    _verdict(monkeypatch, "APPROVED")
    _own_photo(monkeypatch)
    producer, user = _owner(db)
    r = client.post(
        "/producers/me/posts",
        json={"body": "שלום", "image_url": "https://example.com/someone-else.jpg"},
        headers=auth_header(user),
    )
    assert r.status_code == 403
    assert (
        db.query(ProducerPost).filter(ProducerPost.producer_id == producer.id).count()
        == 0
    )


def test_consumer_cannot_post(client, db):
    user = make_user(db, role="consumer", email=f"c-{uuid4().hex[:8]}@example.com")
    r = client.post(
        "/producers/me/posts", json={"body": "שלום"}, headers=auth_header(user)
    )
    assert r.status_code == 403


def test_event_organizer_cannot_post(client, db, monkeypatch):
    calls = _verdict(monkeypatch, "APPROVED")
    producer, user = _owner(db)
    producer.kind = "organizer"
    db.commit()
    r = client.post(
        "/producers/me/posts", json={"body": "שלום"}, headers=auth_header(user)
    )
    assert r.status_code == 403
    assert r.json()["detail"]["code"] == "post_organizer"
    assert calls == []
    assert db.query(ProducerPost).filter_by(producer_id=producer.id).count() == 0


# ---------- AI check ----------


def test_rejected_text_is_422_and_nothing_is_saved(client, db, monkeypatch):
    calls = _verdict(monkeypatch, "REJECTED")
    producer, user = _owner(db)
    r = client.post(
        "/producers/me/posts", json={"body": "טקסט פסול"}, headers=auth_header(user)
    )
    assert r.status_code == 422
    assert calls and calls[0][1] == "post_content"
    assert (
        db.query(ProducerPost).filter(ProducerPost.producer_id == producer.id).count()
        == 0
    )


def test_flagged_text_is_saved_and_reported(client, db, monkeypatch):
    _verdict(monkeypatch, "FLAGGED")
    reported = []
    monkeypatch.setattr(
        moderation,
        "fire_content_edit",
        lambda bt, producer, changed, flagged, test_cause: reported.append(changed),
    )
    producer, user = _owner(db)
    r = client.post(
        "/producers/me/posts", json={"body": "טקסט גבולי"}, headers=auth_header(user)
    )
    assert r.status_code == 201
    assert reported == [["posts"]]


def test_fail_open_saves(client, db, monkeypatch):
    _verdict(monkeypatch, None)
    producer, user = _owner(db)
    r = client.post(
        "/producers/me/posts", json={"body": "שלום לכולם"}, headers=auth_header(user)
    )
    assert r.status_code == 201


def test_pending_business_is_checked_too_and_sends_no_alert(
    client, db, monkeypatch, _no_alert_fanout
):
    # Its posts go public at approval and nothing checks them then.
    calls = _verdict(monkeypatch, "REJECTED")
    producer, user = _owner(db, status="pending")
    r = client.post(
        "/producers/me/posts", json={"body": "שלום"}, headers=auth_header(user)
    )
    assert r.status_code == 422
    assert len(calls) == 1
    _verdict(monkeypatch, "APPROVED")
    ok = client.post(
        "/producers/me/posts", json={"body": "שלום"}, headers=auth_header(user)
    )
    assert ok.status_code == 201
    assert _no_alert_fanout == []


def test_flagged_post_sends_no_follower_alert(
    client, db, monkeypatch, _no_alert_fanout
):
    _verdict(monkeypatch, "FLAGGED")
    monkeypatch.setattr(moderation, "fire_content_edit", lambda *a, **k: None)
    _producer, user = _owner(db)
    r = client.post(
        "/producers/me/posts", json={"body": "טקסט גבולי"}, headers=auth_header(user)
    )
    assert r.status_code == 201
    assert _no_alert_fanout == []


def test_approved_business_fires_the_follower_alert(
    client, db, monkeypatch, _no_alert_fanout
):
    _verdict(monkeypatch, "APPROVED")
    _producer, user = _owner(db)
    r = client.post(
        "/producers/me/posts", json={"body": "שלום"}, headers=auth_header(user)
    )
    assert r.status_code == 201
    assert [str(x) for x in _no_alert_fanout] == [r.json()["id"]]


# ---------- cap ----------


def test_cap_counts_live_posts_only(client, db, monkeypatch):
    _verdict(monkeypatch, "APPROVED")
    producer, user = _owner(db)
    for _ in range(MAX_LIVE_POSTS):
        _seed(db, producer)
    full = client.post(
        "/producers/me/posts", json={"body": "עוד אחד"}, headers=auth_header(user)
    )
    assert full.status_code == 409
    assert "עדכונים" in detail_text(full.json()["detail"])
    # One expires: a slot opens.
    oldest = (
        db.query(ProducerPost).filter(ProducerPost.producer_id == producer.id).first()
    )
    oldest.expires_at = utc_now() - timedelta(minutes=1)
    db.commit()
    again = client.post(
        "/producers/me/posts", json={"body": "עוד אחד"}, headers=auth_header(user)
    )
    assert again.status_code == 201


# ---------- list / delete ----------


def test_list_is_live_and_newest_first(client, db):
    producer, user = _owner(db)
    _seed(db, producer, body="ישן", ago=60)
    _seed(db, producer, body="חדש", ago=1)
    _seed(db, producer, body="פג", days_left=-1)
    r = client.get("/producers/me/posts", headers=auth_header(user))
    assert r.status_code == 200
    assert [p["body"] for p in r.json()] == ["חדש", "ישן"]


def test_delete_own_post(client, db):
    producer, user = _owner(db)
    post = _seed(db, producer)
    r = client.delete(f"/producers/me/posts/{post.id}", headers=auth_header(user))
    assert r.status_code == 200
    assert db.query(ProducerPost).filter(ProducerPost.id == post.id).count() == 0


def test_cannot_delete_another_business_post(client, db):
    other, _ = _owner(db)
    post = _seed(db, other)
    _mine, user = _owner(db)
    r = client.delete(f"/producers/me/posts/{post.id}", headers=auth_header(user))
    assert r.status_code == 404
    db.expire_all()
    assert db.query(ProducerPost).filter(ProducerPost.id == post.id).count() == 1


# ---------- public page ----------


def test_public_payload_carries_live_posts_newest_first(client, db):
    producer, _ = _owner(db)
    _seed(db, producer, body="ישן", ago=60)
    _seed(db, producer, body="חדש", ago=1)
    _seed(db, producer, body="פג", days_left=-1)
    other, _ = _owner(db)
    _seed(db, other, body="של עסק אחר")
    r = client.get(f"/producers/{producer.id}")
    assert r.status_code == 200
    assert [p["body"] for p in r.json()["posts"]] == ["חדש", "ישן"]


def test_public_payload_without_posts_is_empty_list(client, db):
    producer, _ = _owner(db)
    r = client.get(f"/producers/{producer.id}")
    assert r.json()["posts"] == []


# ---------- admin ----------


def test_admin_lists_and_deletes_any_business_post(client, db):
    producer, _ = _owner(db)
    post = _seed(db, producer)
    admin = make_user(db, role="admin", email=f"a-{uuid4().hex[:8]}@example.com")
    listed = client.get(
        f"/admin/producers/{producer.id}/posts", headers=auth_header(admin)
    )
    assert [p["id"] for p in listed.json()] == [str(post.id)]
    r = client.delete(
        f"/admin/producers/{producer.id}/posts/{post.id}", headers=auth_header(admin)
    )
    assert r.status_code == 200
    assert db.query(ProducerPost).filter(ProducerPost.id == post.id).count() == 0


def test_admin_routes_refuse_an_owner(client, db):
    producer, user = _owner(db)
    post = _seed(db, producer)
    r = client.delete(
        f"/admin/producers/{producer.id}/posts/{post.id}", headers=auth_header(user)
    )
    assert r.status_code == 403


# ---------- retention ----------


def test_purge_deletes_posts_90_days_past_expiry_only(db):
    producer, _ = _owner(db)
    old_id = _seed(db, producer, days_left=-91).id
    recent_id = _seed(db, producer, days_left=-89).id
    retention_purge.run_purge(db)
    db.expire_all()
    ids = {
        p.id
        for p in db.query(ProducerPost).filter(ProducerPost.producer_id == producer.id)
    }
    assert old_id not in ids
    assert recent_id in ids


# ── Migration: a follower with every type off is not opted back in ─────────


def test_migration_keeps_fully_quiet_followers_quiet(db):
    import importlib.util
    import os

    from sqlalchemy import text

    from app.models import FavoriteAlert

    rev_file = os.path.join(
        os.path.dirname(__file__),
        "..",
        "backend",
        "alembic",
        "versions",
        "20261210_2100_f3a8c5e1d7b9_meh4569_producer_posts.py",
    )
    spec = importlib.util.spec_from_file_location("rev_f3a8c5e1d7b9", rev_file)
    rev = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(rev)

    producer = make_producer(db, name=f"עסק התראות {uuid4().hex[:6]}")
    off = {
        "notify_new_product": False,
        "notify_new_event": False,
        "notify_delivery_area": False,
        "notify_new_recipe": False,
        "notify_new_group_buy": False,
        "notify_new_rescue": False,
    }
    rows = {}
    for label, prefs in {
        "all_off": off,
        # The older four read NULL as off; the two newer ones read NULL as ON.
        "older_null_newer_off": off,
        "one_on": {**off, "notify_new_recipe": True},
        "rescue_null": off,
    }.items():
        user = make_user(db, email=f"f-{label}-{uuid4().hex[:6]}@example.com")
        alert = FavoriteAlert(
            user_id=user.id, producer_id=producer.id, notify_new_post=True, **prefs
        )
        db.add(alert)
        rows[label] = alert
    db.commit()
    # The ORM fills a column default for None, so the NULL is written by hand.
    db.execute(
        text("UPDATE favorite_alerts SET notify_new_event = NULL WHERE id = :id"),
        {"id": rows["older_null_newer_off"].id},
    )
    db.execute(
        text("UPDATE favorite_alerts SET notify_new_rescue = NULL WHERE id = :id"),
        {"id": rows["rescue_null"].id},
    )
    db.commit()

    db.execute(text(rev.QUIET_FOLLOWERS_SQL))
    db.commit()

    got = {}
    for label, alert in rows.items():
        db.refresh(alert)
        got[label] = alert.notify_new_post
    assert got == {
        "all_off": False,
        "older_null_newer_off": False,
        "one_on": True,
        "rescue_null": True,
    }
