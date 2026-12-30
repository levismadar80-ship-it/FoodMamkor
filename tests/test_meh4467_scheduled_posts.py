"""MEH-4467: an update that goes up at a time the owner chose.

Before its time only the owner and the admin see it; the job puts it on the
page once, counts its days from then and alerts then; an update the AI check
was unsure about, or one of a business that is not on the site, goes up with
no alert.
"""

from datetime import timedelta
from uuid import uuid4

import pytest

import app.routers.alerts as alerts
import app.services.approved_edit_moderation as moderation
from app.limits import MAX_LIVE_POSTS
from app.models.producer_posts import ProducerPost
from app.services.producer_posts import public_posts
from app.services.producer_posts_job import publish_due_updates
from app.utils.clock import utc_now
from tests.conftest import auth_header, make_producer, make_user


@pytest.fixture(autouse=True)
def sent(monkeypatch):
    calls = []
    monkeypatch.setattr(
        alerts, "fire_alerts", lambda db, pid, kind, content: calls.append(content)
    )
    monkeypatch.setattr(moderation, "moderate", lambda texts, surface: None)
    return calls


@pytest.fixture
def owner(db):
    producer = make_producer(db, name="מאפיית הזמן", status="approved")
    user = make_user(db, role="producer", email=f"{uuid4().hex}@example.com")
    user.producer_id = producer.id
    db.commit()
    return producer, user


def _post(client, user, at, **more):
    body = {"body": "חלות לשבת", "days": 7, "publish_at": at and at.isoformat()}
    return client.post(
        "/producers/me/posts", json={**body, **more}, headers=auth_header(user)
    )


def _due(db, producer, *, late=timedelta(minutes=3), **more):
    at = utc_now() - late
    post = ProducerPost(
        producer_id=producer.id,
        body="חלות לשבת",
        publish_at=at,
        expires_at=at + timedelta(days=7),
        created_at=at - timedelta(days=2),
        **more,
    )
    db.add(post)
    db.commit()
    return post


def test_it_waits_seen_by_the_owner_and_not_on_the_page(client, db, owner, sent):
    producer, user = owner
    at = utc_now() + timedelta(hours=5)
    answer = _post(client, user, at)
    assert answer.status_code == 201, answer.text
    assert answer.json()["publish_at"]
    assert public_posts(db, producer.id) == []
    assert client.get(f"/producers/{producer.id}").json()["posts"] == []
    mine = client.get("/producers/me/posts", headers=auth_header(user)).json()
    assert [bool(p["publish_at"]) for p in mine] == [True]
    row = db.query(ProducerPost).one()
    assert row.expires_at - row.publish_at == timedelta(days=7)
    assert publish_due_updates(db) == 0
    assert sent == []


def test_no_time_goes_up_at_once_as_before(client, db, owner, sent):
    producer, user = owner
    assert _post(client, user, None).json()["publish_at"] is None
    assert len(public_posts(db, producer.id)) == 1
    assert len(sent) == 1


def test_the_job_publishes_once_and_alerts_once(db, owner, sent):
    producer, _ = owner
    post = _due(db, producer, late=timedelta(hours=6))
    assert publish_due_updates(db) == 1
    assert publish_due_updates(db) == 0
    db.refresh(post)
    assert post.publish_at is None
    # Six hours late: it still stays its seven days, and it is new today.
    assert post.expires_at - post.created_at == timedelta(days=7)
    assert utc_now() - post.created_at < timedelta(minutes=1)
    assert [p.id for p in public_posts(db, producer.id)] == [post.id]
    assert [c.post_id for c in sent] == [post.id]


def test_an_unsure_text_waits_and_goes_up_with_no_alert(
    client, db, owner, sent, monkeypatch
):
    producer, user = owner
    monkeypatch.setattr(moderation, "moderate", lambda texts, surface: "FLAGGED")
    assert _post(client, user, utc_now() + timedelta(hours=1)).status_code == 201
    row = db.query(ProducerPost).one()
    assert row.alert_held is True
    row.publish_at = utc_now() - timedelta(minutes=1)
    db.commit()
    assert publish_due_updates(db) == 1
    assert sent == []


def test_a_business_off_the_site_alerts_nobody(db, owner, sent):
    producer, _ = owner
    producer.status = "suspended"
    _due(db, producer)
    assert publish_due_updates(db) == 1
    assert sent == []


@pytest.mark.parametrize("ahead", [timedelta(minutes=-1), timedelta(days=91)])
def test_a_time_that_passed_or_is_too_far_is_refused(client, db, owner, ahead):
    _, user = owner
    assert _post(client, user, utc_now() + ahead).status_code == 422
    assert db.query(ProducerPost).count() == 0


def test_a_waiting_update_holds_a_place_and_can_be_deleted(client, db, owner):
    producer, user = owner
    waiting = [
        _due(db, producer, late=timedelta(days=-1)) for _ in range(MAX_LIVE_POSTS)
    ]
    assert _post(client, user, None).status_code == 409
    gone = client.delete(
        f"/producers/me/posts/{waiting[0].id}", headers=auth_header(user)
    )
    assert gone.status_code == 200
    assert _post(client, user, None).status_code == 201


def test_one_that_fails_does_not_hold_back_the_next(db, owner, sent, monkeypatch):
    producer, _ = owner
    _due(db, producer, late=timedelta(minutes=9))
    _due(db, producer)
    fires = []

    def fire(db, pid, kind, content):
        fires.append(content)
        if len(fires) == 1:
            raise RuntimeError("deleted this moment")

    monkeypatch.setattr(alerts, "fire_alerts", fire)
    assert publish_due_updates(db) == 2
    assert len(fires) == 2
