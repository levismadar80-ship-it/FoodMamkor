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
    """Answers the Graph calls the publisher makes, records them (with the
    bearer token each call carried)."""

    def __init__(
        self, fail: str | None = None, html: str | None = None, drop: str | None = None
    ):
        self.calls: list[tuple[str, str, dict]] = []
        self.urls: list[str] = []
        self.tokens: list[str] = []
        self.fail = fail
        self.html = html
        self.drop = drop

    def _answer(self, method, url, params):
        self.urls.append(url)
        path = url.split("/v26.0/", 1)[1]
        self.calls.append((method, path, dict(params or {})))
        if self.drop and path.endswith(self.drop):
            raise httpx.ReadTimeout("timed out")
        if self.html and path.endswith(self.html):
            return httpx.Response(502, text="<html>Bad gateway</html>")
        if self.fail and path.endswith(self.fail):
            return httpx.Response(400, json={"error": {"message": "nope", "code": 100}})
        if path.endswith("/media"):
            return httpx.Response(200, json={"id": "C1"})
        if path == "C1":
            return httpx.Response(200, json={"status_code": "FINISHED"})
        if path.endswith("/media_publish"):
            return httpx.Response(200, json={"id": "M1"})
        if path == "M1":
            return httpx.Response(
                200, json={"permalink": "https://www.instagram.com/p/M1/"}
            )
        if path == pub.FB_PAGE_ID:
            return httpx.Response(200, json={"access_token": "pagetok"})
        if path.endswith("/photos"):
            return httpx.Response(200, json={"id": "F1", "post_id": "P_F1"})
        return httpx.Response(404, json={"error": {"message": "unknown"}})

    def install(self, monkeypatch):
        def request(method, url, params=None, data=None, headers=None, timeout=None):
            self.tokens.append((headers or {}).get("Authorization", ""))
            return self._answer(method, url, params if method == "GET" else data)

        monkeypatch.setattr(pub.httpx, "request", request)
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


STORY = "https://res.cloudinary.com/demo/image/upload/v1/mehamakor/social-stories/s1.jpg"


def _post(
    db, *, n=1, approved=True, slot=NOON, collab="farm.one", owner=True, story=None
):
    p = make_producer(
        db, name=f"משק {n}", status="approved", images=[IMG], phone_verified=True
    )
    p.slug = f"farm-{n}"
    p.instagram = collab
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
        approved_at=datetime(2026, 12, 9, 9, 0, tzinfo=timezone.utc)
        if approved
        else None,
        story_image_url=story,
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
    assert (
        client.post(f"{LIST}/{row.id}/approve", headers=auth_header(owner)).status_code
        == 403
    )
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
    assert pub.publish_due_posts(db, now=AFTER_NOON) == 1
    got = _read(db, row)
    assert (got.status, got.published_via, got.external_post_id) == (
        "published",
        "meta",
        "M1",
    )
    assert got.post_url == "https://www.instagram.com/p/M1/"
    assert got.error is None
    create = next(d for m, p, d in meta.calls if p.endswith("/media"))
    assert create["image_url"] == IMG
    assert create["caption"] == row.caption
    assert create["collaborators"] == '["farm.one"]'
    photo = next(d for m, p, d in meta.calls if p.endswith("/photos"))
    assert photo["caption"] == row.caption
    assert "message" not in photo  # deprecated on Page Photos
    assert meta.tokens[-1] == "Bearer pagetok"
    [(to, subject, body, _kw)] = mails
    assert to == "owner1@example.com" and "עלה" in subject
    assert "באינסטגרם ובפייסבוק" in body


def test_no_collab_handle_sends_no_collaborators(db, monkeypatch, mails):
    meta = FakeMeta().install(monkeypatch)
    _post(db, collab=None)
    pub.publish_due_posts(db, now=AFTER_NOON)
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
    assert pub.publish_due_posts(db, now=AFTER_NOON) == 0
    assert meta.calls == []
    assert _read(db, row).status == "queued"
    assert mails == []


def test_instagram_refused_fails_the_post_and_tells_the_admin(db, monkeypatch, mails):
    meta = FakeMeta(fail="/media").install(monkeypatch)
    _p, row = _post(db)
    assert pub.publish_due_posts(db, now=AFTER_NOON) == 0
    got = _read(db, row)
    assert got.status == "failed"
    assert "nope" in got.error
    assert not any(p.endswith("/photos") for p in meta.paths())
    [(to, subject, body, _kw)] = mails
    assert to == "admin@example.com"
    assert "לא עלה" in subject and "nope" in body


def test_facebook_refused_after_instagram_is_published_with_a_note(
    db, monkeypatch, mails
):
    FakeMeta(fail="/photos").install(monkeypatch)
    _p, row = _post(db)
    assert pub.publish_due_posts(db, now=AFTER_NOON) == 1
    got = _read(db, row)
    assert got.status == "published"
    assert got.error.startswith("פייסבוק:")
    mail = {to: (subject, body) for to, subject, body, _kw in mails}
    assert set(mail) == {"admin@example.com", "owner1@example.com"}
    assert "עלה רק באינסטגרם" in mail["admin@example.com"][0]
    assert "ובפייסבוק" not in mail["owner1@example.com"][1]


def test_a_business_that_left_is_skipped_never_published(db, monkeypatch, mails):
    meta = FakeMeta().install(monkeypatch)
    p, row = _post(db)
    p.status = "inactive"
    db.commit()
    assert pub.publish_due_posts(db, now=AFTER_NOON) == 0
    assert _read(db, row).status == "skipped"
    assert meta.calls == []


@pytest.mark.parametrize("change", ["consent_off", "test_business", "no_slug"])
def test_a_business_that_changed_after_approval_is_skipped(
    db, monkeypatch, mails, change
):
    meta = FakeMeta().install(monkeypatch)
    p, row = _post(db)
    if change == "consent_off":
        p.social_consent_at = None
        p.social_consent_source = None
    elif change == "test_business":
        p.is_test = True
    else:
        p.slug = None
    db.commit()
    assert pub.publish_due_posts(db, now=AFTER_NOON) == 0
    assert _read(db, row).status == "skipped"
    assert meta.calls == []


def test_the_token_never_rides_in_a_url_or_a_form_field(db, monkeypatch, mails):
    meta = FakeMeta().install(monkeypatch)
    _post(db)
    pub.publish_due_posts(db, now=AFTER_NOON)
    assert meta.calls
    assert not any("tok" in u for u in meta.urls)
    assert not any("access_token" in d for _m, _p, d in meta.calls)
    assert set(meta.tokens) == {"Bearer tok", "Bearer pagetok"}


def test_facebook_answering_html_after_instagram_is_a_note_not_a_resend(
    db, monkeypatch, mails
):
    meta = FakeMeta(html="/photos").install(monkeypatch)
    _p, row = _post(db)
    assert pub.publish_due_posts(db, now=AFTER_NOON) == 1
    assert _read(db, row).status == "published"
    assert pub.publish_due_posts(db, now=AFTER_NOON + timedelta(minutes=15)) == 0
    assert meta.paths().count(f"{pub.IG_USER_ID}/media_publish") == 1


def test_a_dropped_media_publish_fails_with_check_instagram(db, monkeypatch, mails):
    FakeMeta(drop="/media_publish").install(monkeypatch)
    _p, row = _post(db)
    assert pub.publish_due_posts(db, now=AFTER_NOON) == 0
    got = _read(db, row)
    assert got.status == "failed"
    assert pub.UNKNOWN_OUTCOME in got.error


def test_a_200_without_an_id_fails_once_never_retried(db, monkeypatch, mails):
    meta = FakeMeta().install(monkeypatch)
    real = meta._answer

    def no_id(method, url, params):
        r = real(method, url, params)
        return httpx.Response(200, json={}) if url.endswith("/media") else r

    monkeypatch.setattr(meta, "_answer", no_id)
    _p, row = _post(db)
    pub.publish_due_posts(db, now=AFTER_NOON)
    assert _read(db, row).status == "failed"


def test_a_claimed_row_is_never_sent_again(db, monkeypatch, mails):
    """Another process (or one that died mid-send) holds the claim."""
    meta = FakeMeta().install(monkeypatch)
    _p, row = _post(db)
    row.publish_started_at = AFTER_NOON - timedelta(minutes=5)
    db.commit()
    assert pub.publish_due_posts(db, now=AFTER_NOON) == 0
    assert meta.calls == []
    assert _read(db, row).status == "queued"


def test_only_one_claim_wins(db):
    _p, row = _post(db)
    assert pub._claim_post(db, row.id, AFTER_NOON) is True
    assert pub._claim_post(db, row.id, AFTER_NOON) is False


def test_a_claim_that_never_finished_is_closed_as_unknown(db, monkeypatch, mails):
    meta = FakeMeta().install(monkeypatch)
    _p, row = _post(db)
    row.publish_started_at = AFTER_NOON - timedelta(hours=1)
    db.commit()
    pub.publish_due_posts(db, now=AFTER_NOON)
    got = _read(db, row)
    assert got.status == "failed" and got.error == pub.UNKNOWN_OUTCOME
    assert meta.calls == []
    [(to, _s, _b, _kw)] = mails
    assert to == "admin@example.com"


def test_yesterdays_approved_post_is_not_sent_beside_todays(db, monkeypatch, mails):
    meta = FakeMeta().install(monkeypatch)
    _p, row = _post(db, slot=NOON - timedelta(days=1))
    assert pub.publish_due_posts(db, now=AFTER_NOON) == 0
    assert meta.calls == []
    assert _read(db, row).status == "queued"


def test_nothing_goes_out_on_shabbat(db, monkeypatch, mails):
    meta = FakeMeta().install(monkeypatch)
    saturday_noon = datetime(2026, 12, 12, 12, 0, tzinfo=ISRAEL_TZ)
    _post(db, slot=saturday_noon)
    assert pub.publish_due_posts(db, now=saturday_noon + timedelta(minutes=5)) == 0
    assert meta.calls == []


def test_a_moved_approved_post_keeps_its_approval_and_goes_out_once(
    db, monkeypatch, mails
):
    meta = FakeMeta().install(monkeypatch)
    _p, row = _post(db, slot=NOON - timedelta(days=1))
    assert queue.slide_overdue(db, today=TODAY) == 1
    got = _read(db, row)
    assert got.approved_at is not None and got.scheduled_for == NOON
    assert pub.publish_due_posts(db, now=AFTER_NOON) == 1
    assert meta.paths().count(f"{pub.IG_USER_ID}/media_publish") == 1


def test_slide_leaves_a_claimed_post_alone(db):
    _p, row = _post(db, slot=NOON - timedelta(days=1))
    row.publish_started_at = AFTER_NOON - timedelta(days=1)
    db.commit()
    assert queue.slide_overdue(db, today=TODAY) == 0


def test_digest_says_when_an_approved_post_cannot_go_out(db, monkeypatch):
    monkeypatch.setattr(settings, "meta_publish_token", "")
    _post(db, approved=True)
    [line] = queue.todays_post_lines(db, today=TODAY)
    assert "הפרסום האוטומטי כבוי" in line


def test_a_second_run_publishes_nothing_again(db, monkeypatch, mails):
    meta = FakeMeta().install(monkeypatch)
    _post(db)
    assert pub.publish_due_posts(db, now=AFTER_NOON) == 1
    before = len(meta.calls)
    assert pub.publish_due_posts(db, now=AFTER_NOON + timedelta(minutes=15)) == 0
    assert len(meta.calls) == before


def test_the_digest_lists_only_an_unapproved_post(db):
    """With the publisher on, an approved post needs nothing from her."""
    _post(db, n=1, approved=True)
    _post(db, n=2, approved=False, slot=NOON + timedelta(days=4))
    assert queue.todays_post_lines(db, today=TODAY) == []
    lines = queue.todays_post_lines(db, today=TODAY + timedelta(days=4))
    assert len(lines) == 1 and "משק 2" in lines[0]
