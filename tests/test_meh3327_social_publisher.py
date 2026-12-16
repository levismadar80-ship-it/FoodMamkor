"""MEH-3327 (Sapir 16/12, «כמו הגדולים: כפתור אישור ו-Meta»): Sapir approves a
queued post on /admin/social-posts, and the site publishes it at its slot
through the Meta Graph API. Meta is faked at the httpx layer; nothing here
leaves the process.

Cells: approve (admin only, queued only, idempotent) × publish (not enabled,
not approved, not due, due → IG + FB, IG refused → failed + admin mail, FB
refused → published with the note, business gone → skipped, two runs → one
publish).
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

import httpx
import pytest

import app.services.social_post_queue as queue
import app.services.social_publisher as pub
from app.config import settings
from app.models.social_posts import SocialPost
from app.utils.clock import ISRAEL_TZ
from conftest import auth_header, make_producer, make_user

TODAY = date(2026, 12, 10)
NOON = datetime(2026, 12, 10, 12, 0, tzinfo=ISRAEL_TZ)
IMG = "https://res.cloudinary.com/demo/image/upload/v1/farm.jpg"
CONSENT = datetime(2026, 12, 9, 8, 0, tzinfo=timezone.utc)
LIST = "/admin/social-posts"


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    monkeypatch.setattr(queue, "israel_today", lambda: TODAY - timedelta(days=1))
    monkeypatch.setattr(settings, "meta_publish_token", "tok")
    monkeypatch.setattr(settings, "admin_email", "admin@example.com")
    monkeypatch.setattr(pub.time, "sleep", lambda s: None)


class FakeMeta:
    """Answers the Graph calls the publisher makes, records them."""

    def __init__(self, fail: str | None = None):
        self.calls: list[tuple[str, str, dict]] = []
        self.fail = fail

    def _answer(self, method, url, params):
        path = url.split("/v21.0/", 1)[1]
        self.calls.append((method, path, dict(params or {})))
        if self.fail and path.endswith(self.fail):
            return httpx.Response(400, json={"error": {"message": "nope", "code": 100}})
        if path.endswith("/media"):
            return httpx.Response(200, json={"id": "C1"})
        if path == "C1":
            return httpx.Response(200, json={"status_code": "FINISHED"})
        if path.endswith("/media_publish"):
            return httpx.Response(200, json={"id": "M1"})
        if path == "M1":
            return httpx.Response(200, json={"permalink": "https://www.instagram.com/p/M1/"})
        if path == pub.FB_PAGE_ID:
            return httpx.Response(200, json={"access_token": "pagetok"})
        if path.endswith("/photos"):
            return httpx.Response(200, json={"id": "F1", "post_id": "P_F1"})
        return httpx.Response(404, json={"error": {"message": "unknown"}})

    def install(self, monkeypatch):
        def request(method, url, params=None, data=None, timeout=None):
            return self._answer(method, url, params if method == "GET" else data)

        def post(url, data=None, timeout=None):
            return self._answer("POST", url, data)

        monkeypatch.setattr(pub.httpx, "request", request)
        monkeypatch.setattr(pub.httpx, "post", post)
        return self

    def paths(self):
        return [p for _m, p, _d in self.calls]


@pytest.fixture
def mails(monkeypatch):
    from app.services import content_notifications

    box = []
    monkeypatch.setattr(
        content_notifications,
        "send_email",
        lambda to, subject, body, **kw: box.append((to, subject, body, kw)),
    )
    return box


def _post(db, *, n=1, approved=True, slot=NOON, collab="farm.one", owner=True):
    p = make_producer(db, name=f"משק {n}", status="approved", images=[IMG], phone_verified=True)
    p.slug = f"farm-{n}"
    p.social_consent_at = CONSENT
    p.social_consent_source = "register"
    db.commit()
    if owner:
        u = make_user(db, email=f"owner{n}@example.com", role="producer")
        u.producer_id = p.id
    row = SocialPost(
        producer_id=p.id,
        status="queued",
        scheduled_for=slot,
        image_url=IMG,
        caption="בית עסק חדש במהמקור: משק\n#מהמקור",
        consent_at=CONSENT,
        collaborator=collab,
        approved_at=datetime(2026, 12, 9, 9, 0, tzinfo=timezone.utc) if approved else None,
    )
    db.add(row)
    db.commit()
    return p, row


def _read(db, row):
    db.expire_all()
    return db.query(SocialPost).filter(SocialPost.id == row.id).one()


AFTER_NOON = datetime(2026, 12, 10, 10, 5, tzinfo=timezone.utc)  # 12:05 Israel


# --- approve -------------------------------------------------------------------


def test_approve_sets_approved_at_once(client, db):
    admin = make_user(db, email="admin@example.com", role="admin")
    _p, row = _post(db, approved=False)
    r = client.post(f"{LIST}/{row.id}/approve", headers=auth_header(admin))
    assert r.status_code == 200, r.text
    first = r.json()["approved_at"]
    assert first
    again = client.post(f"{LIST}/{row.id}/approve", headers=auth_header(admin))
    assert again.json()["approved_at"] == first


def test_approve_is_admin_only(client, db):
    _p, row = _post(db, approved=False)
    owner = make_user(db, email="x@example.com", role="producer")
    assert client.post(f"{LIST}/{row.id}/approve", headers=auth_header(owner)).status_code == 403
    assert client.post(f"{LIST}/{row.id}/approve").status_code == 401
    assert _read(db, row).approved_at is None


def test_approve_refuses_a_post_no_longer_queued(client, db):
    admin = make_user(db, email="admin@example.com", role="admin")
    _p, row = _post(db, approved=False)
    row.status = "cancelled"
    db.commit()
    r = client.post(f"{LIST}/{row.id}/approve", headers=auth_header(admin))
    assert r.status_code == 409
    assert _read(db, row).approved_at is None


# --- publish -------------------------------------------------------------------


def test_due_approved_post_goes_to_instagram_then_facebook(db, monkeypatch, mails):
    meta = FakeMeta().install(monkeypatch)
    _p, row = _post(db)
    assert pub.publish_due(db, now=AFTER_NOON) == 1
    got = _read(db, row)
    assert (got.status, got.published_via, got.external_post_id) == ("published", "meta", "M1")
    assert got.post_url == "https://www.instagram.com/p/M1/"
    assert got.error is None
    create = next(d for m, p, d in meta.calls if p.endswith("/media"))
    assert create["image_url"] == IMG
    assert create["caption"] == row.caption
    assert create["collaborators"] == '["farm.one"]'
    photo = next(d for m, p, d in meta.calls if p.endswith("/photos"))
    assert photo["access_token"] == "pagetok"
    assert photo["message"] == row.caption
    [(to, subject, _body, _kw)] = mails
    assert to == "owner1@example.com" and "עלה" in subject


def test_no_collab_handle_sends_no_collaborators(db, monkeypatch, mails):
    meta = FakeMeta().install(monkeypatch)
    _post(db, collab=None)
    pub.publish_due(db, now=AFTER_NOON)
    create = next(d for m, p, d in meta.calls if p.endswith("/media"))
    assert "collaborators" not in create


@pytest.mark.parametrize(
    "setup",
    ["not_approved", "not_due", "no_token", "staging"],
)
def test_nothing_goes_out(db, monkeypatch, mails, setup):
    meta = FakeMeta().install(monkeypatch)
    if setup == "no_token":
        monkeypatch.setattr(settings, "meta_publish_token", "")
    if setup == "staging":
        from app.services import outbound_guard

        monkeypatch.setattr(outbound_guard, "is_production", lambda: False)
    _p, row = _post(
        db,
        approved=setup != "not_approved",
        slot=NOON + timedelta(days=1) if setup == "not_due" else NOON,
    )
    assert pub.publish_due(db, now=AFTER_NOON) == 0
    assert meta.calls == []
    assert _read(db, row).status == "queued"
    assert mails == []


def test_instagram_refused_fails_the_post_and_tells_the_admin(db, monkeypatch, mails):
    meta = FakeMeta(fail="/media").install(monkeypatch)
    _p, row = _post(db)
    assert pub.publish_due(db, now=AFTER_NOON) == 0
    got = _read(db, row)
    assert got.status == "failed"
    assert "nope" in got.error
    assert not any(p.endswith("/photos") for p in meta.paths())
    [(to, subject, body, _kw)] = mails
    assert to == "admin@example.com"
    assert "לא עלה" in subject and "nope" in body


def test_facebook_refused_after_instagram_is_published_with_a_note(db, monkeypatch, mails):
    FakeMeta(fail="/photos").install(monkeypatch)
    _p, row = _post(db)
    assert pub.publish_due(db, now=AFTER_NOON) == 1
    got = _read(db, row)
    assert got.status == "published"
    assert got.error.startswith("פייסבוק:")
    assert sorted(to for to, *_ in mails) == ["admin@example.com", "owner1@example.com"]


def test_a_business_that_left_is_skipped_never_published(db, monkeypatch, mails):
    meta = FakeMeta().install(monkeypatch)
    p, row = _post(db)
    p.status = "inactive"
    db.commit()
    assert pub.publish_due(db, now=AFTER_NOON) == 0
    assert _read(db, row).status == "skipped"
    assert meta.calls == []


def test_a_second_run_publishes_nothing_again(db, monkeypatch, mails):
    meta = FakeMeta().install(monkeypatch)
    _post(db)
    assert pub.publish_due(db, now=AFTER_NOON) == 1
    before = len(meta.calls)
    assert pub.publish_due(db, now=AFTER_NOON + timedelta(minutes=15)) == 0
    assert len(meta.calls) == before


def test_the_digest_lists_only_an_unapproved_post(db):
    _post(db, n=1, approved=True)
    _post(db, n=2, approved=False, slot=NOON + timedelta(days=4))
    assert queue.todays_post_lines(db, today=TODAY) == []
    lines = queue.todays_post_lines(db, today=TODAY + timedelta(days=4))
    assert len(lines) == 1 and "משק 2" in lines[0]
