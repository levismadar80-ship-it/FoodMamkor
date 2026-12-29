"""MEH-4467 (Sapir 29/12, «אז תוסיף»): a brand post she approves also goes up as
an Instagram story that tags the business. The story image travels with the
approval; the publisher sends it once, after the post is live.

Cells: approve (with a story, without a body, no handle to tag, twice, not a
JPEG, too big, Cloudinary refuses) × publish (story up, no story image, story
refused, story outcome unknown, story and Facebook both refused, post refused)
× the owner mail (the story sentence only when Instagram confirmed it).
Meta and Cloudinary are faked; nothing leaves the process.
"""

from __future__ import annotations

import base64
import json
from datetime import datetime, timezone

import httpx
import pytest

import app.routers.admin_social_posts as route
import app.services.social_publisher as pub
from app.config import settings
from app.models.models import Producer
from app.models.social_posts import STORY_TAG
from app.schemas.social_posts import STORY_IMAGE_MAX_CHARS
from app.services.image_refs import referenced_public_ids
from conftest import auth_header, make_user
from test_meh3327_social_publisher import (  # noqa: F401 — fixtures by name
    AFTER_NOON,
    LIST,
    STORY,
    FakeMeta,
    _env,
    _post,
    _read,
    mails,
)

JPEG = b"\xff\xd8\xff\xe0" + b"0" * 32
DATA_URI = "data:image/jpeg;base64," + base64.b64encode(JPEG).decode()
SENTENCE = (
    "תייגנו אתכם גם בסטורי, ואפשר להעלות את הסטורי גם אצלכם. הסטורי נעלם אחרי 24 שעות."
)


@pytest.fixture
def cloud(monkeypatch):
    import cloudinary.uploader

    sent = []

    def upload(raw, **kw):
        sent.append((raw, kw))
        return {"secure_url": STORY.replace("s1", f"s{len(sent)}")}

    monkeypatch.setattr(settings, "cloudinary_cloud_name", "demo")
    monkeypatch.setattr(cloudinary.uploader, "upload", upload)
    monkeypatch.setattr(route, "schedule_mirror", lambda url: None)
    return sent


@pytest.fixture
def approve(client, db):
    admin = make_user(db, email="admin@example.com", role="admin")

    def call(row, body=None):
        return client.post(
            f"{LIST}/{row.id}/approve", json=body, headers=auth_header(admin)
        )

    return call


class StoryMeta(FakeMeta):
    """Tells the story's container (C2) and media (M2) from the post's;
    `story` = "refused" | "dropped" at the story's own media_publish."""

    def __init__(self, story: str | None = None, **kw):
        super().__init__(**kw)
        self.story = story

    def _answer(self, method, url, params):
        params = dict(params or {})
        if params.get("media_type") == "STORIES":
            super()._answer(method, url, params)
            return httpx.Response(200, json={"id": "C2"})
        if url.endswith("/C2"):
            return httpx.Response(200, json={"status_code": "FINISHED"})
        if params.get("creation_id") == "C2":
            super()._answer(method, url, params)
            if self.story == "dropped":
                raise httpx.ReadTimeout("timed out")
            if self.story == "refused":
                return httpx.Response(
                    400, json={"error": {"message": "cannot tag", "code": 100}}
                )
            return httpx.Response(200, json={"id": "M2"})
        return super()._answer(method, url, params)

    def stories(self):
        return [d for _m, _p, d in self.calls if d.get("media_type") == "STORIES"]


# --- approve -------------------------------------------------------------------


def test_the_story_she_saw_is_saved_with_the_approval(db, cloud, approve):
    _p, row = _post(db, approved=False)
    r = approve(row, {"story_image": DATA_URI})
    assert r.status_code == 200, r.text
    assert r.json()["approved_at"] and r.json()["story_image_url"] == STORY
    [(raw, _kw)] = cloud
    assert raw == JPEG


def test_the_saved_story_is_not_an_orphan(db, cloud, approve):
    _p, row = _post(db, approved=False)
    approve(row, {"story_image": DATA_URI})
    pid = "mehamakor/social-stories/s1"
    assert referenced_public_ids(db, [pid]) == {pid}


@pytest.mark.parametrize("body", [None, {}, {"story_image": None}])
def test_approving_without_a_picture_approves_the_post_alone(db, cloud, approve, body):
    _p, row = _post(db, approved=False)
    r = approve(row, body)
    assert r.status_code == 200
    assert r.json()["approved_at"] and r.json()["story_image_url"] is None
    assert cloud == []


def test_no_handle_to_tag_means_no_story(db, cloud, approve):
    _p, row = _post(db, approved=False, collab=None)
    r = approve(row, {"story_image": DATA_URI})
    assert r.json()["approved_at"] and r.json()["story_image_url"] is None
    assert cloud == []


def test_approving_twice_keeps_the_first_story(db, cloud, approve):
    _p, row = _post(db, approved=False)
    approve(row, {"story_image": DATA_URI})
    again = approve(row, {"story_image": DATA_URI})
    assert again.json()["story_image_url"] == STORY
    assert len(cloud) == 1


@pytest.mark.parametrize(
    "image",
    ["not base64 !", "data:image/png;base64," + base64.b64encode(b"\x89PNG").decode()],
)
def test_a_picture_that_is_not_a_jpeg_is_refused(db, cloud, approve, image):
    _p, row = _post(db, approved=False)
    assert approve(row, {"story_image": image}).status_code == 400
    assert _read(db, row).approved_at is None
    assert cloud == []


def test_a_picture_that_is_too_big_is_refused(db, cloud, approve):
    _p, row = _post(db, approved=False)
    r = approve(row, {"story_image": "A" * (STORY_IMAGE_MAX_CHARS + 1)})
    assert r.status_code == 422
    assert _read(db, row).approved_at is None


def test_a_failed_upload_approves_nothing(db, monkeypatch, cloud, approve):
    import cloudinary.uploader

    def broken(*_a, **_kw):
        raise RuntimeError("cloudinary says secret-detail")

    monkeypatch.setattr(cloudinary.uploader, "upload", broken)
    _p, row = _post(db, approved=False)
    r = approve(row, {"story_image": DATA_URI})
    assert r.status_code == 500 and "secret-detail" not in r.text
    assert _read(db, row).approved_at is None


def test_a_post_no_longer_queued_uploads_nothing(db, cloud, approve):
    _p, row = _post(db, approved=False)
    row.status = "cancelled"
    db.commit()
    assert approve(row, {"story_image": DATA_URI}).status_code == 409
    assert cloud == []


def test_the_list_carries_what_the_story_card_prints(client, db, approve):
    p, _row = _post(db, approved=False)
    p.city = "כרמיאל"
    db.commit()
    admin = make_user(db, email="admin2@example.com", role="admin")
    [item] = client.get(LIST, headers=auth_header(admin)).json()
    assert item["producer_city"] == "כרמיאל"
    assert item["producer_categories"] == [c.name for c in p.categories]


@pytest.mark.parametrize(
    "scope, words, vegan",
    [
        ("all", "גבינות", True),
        ("unknown", "מחלבה טבעונית", True),
        ("unknown", "גבינות עיזים", False),
        ("unknown", None, False),
        ("some", "גם מוצרים טבעוניים", False),
    ],
)
def test_a_vegan_business_is_marked_for_the_story_card(scope, words, vegan):
    producer = Producer(name="מחלבה", short_description=words, vegan_scope=scope)
    assert route._is_vegan(producer) is vegan


# --- publish -------------------------------------------------------------------


def test_the_story_goes_up_after_the_post_and_tags_the_business(db, monkeypatch, mails):  # noqa: F811
    meta = StoryMeta().install(monkeypatch)
    _p, row = _post(db, story=STORY)
    assert pub.publish_due_posts(db, now=AFTER_NOON) == 1
    [story] = meta.stories()
    assert story["image_url"] == STORY
    assert json.loads(story["user_tags"]) == [{"username": "farm.one", **STORY_TAG}]
    assert "caption" not in story and "collaborators" not in story
    # After the post and Facebook, never before.
    assert meta.paths().index(f"{pub.FB_PAGE_ID}/photos") < next(
        i for i, c in enumerate(meta.calls) if c[2] == story
    )
    got = _read(db, row)
    assert got.status == "published" and got.error is None
    assert got.external_post_id == "M1" and got.story_published_at
    [(to, _s, body, _kw)] = mails
    assert to == "owner1@example.com" and SENTENCE in body
    # A second run sends neither again.
    assert pub.publish_due_posts(db, now=AFTER_NOON) == 0
    assert len(meta.stories()) == 1


@pytest.mark.parametrize("over", [{"story": None}, {"story": STORY, "collab": None}])
def test_no_story_image_or_no_handle_sends_the_post_alone(db, monkeypatch, mails, over):  # noqa: F811
    meta = StoryMeta().install(monkeypatch)
    _p, row = _post(db, **over)
    assert pub.publish_due_posts(db, now=AFTER_NOON) == 1
    assert meta.stories() == []
    got = _read(db, row)
    assert got.story_published_at is None and got.error is None
    [(_to, _s, body, _kw)] = mails
    assert "סטורי" not in body


@pytest.mark.parametrize(
    ("how", "says"), [("refused", "cannot tag"), ("dropped", pub.STORY_UNKNOWN)]
)
def test_a_story_that_did_not_go_up_never_touches_the_post(
    db,
    monkeypatch,
    mails,  # noqa: F811
    how,
    says,
):
    StoryMeta(story=how).install(monkeypatch)
    _p, row = _post(db, story=STORY)
    assert pub.publish_due_posts(db, now=AFTER_NOON) == 1
    got = _read(db, row)
    assert got.status == "published" and got.story_published_at is None
    assert got.error.startswith("סטורי:") and says in got.error
    mail = {to: (subject, body) for to, subject, body, _kw in mails}
    assert "סטורי" not in mail["owner1@example.com"][1]
    subject, body = mail["admin@example.com"]
    assert says in body
    assert ("לא ידוע אם הסטורי" in subject) == (how == "dropped")
    assert "עלה באינסטגרם ובפייסבוק" in body


def test_facebook_and_the_story_both_refused_is_one_admin_mail(db, monkeypatch, mails):  # noqa: F811
    StoryMeta(story="refused", fail="/photos").install(monkeypatch)
    _p, row = _post(db, story=STORY)
    pub.publish_due_posts(db, now=AFTER_NOON)
    got = _read(db, row)
    assert "פייסבוק: " in got.error and "סטורי: " in got.error
    [(_s, body)] = [(s, b) for to, s, b, _kw in mails if to == "admin@example.com"]
    assert "לא בפייסבוק" in body and "גם הסטורי לא עלה" in body
    assert "nope" in body and "cannot tag" in body


def test_a_refused_post_sends_no_story(db, monkeypatch, mails):  # noqa: F811
    meta = StoryMeta(fail="/media").install(monkeypatch)
    _post(db, story=STORY)
    assert pub.publish_due_posts(db, now=AFTER_NOON) == 0
    assert meta.stories() == []


@pytest.mark.parametrize("change", ["handle", "no handle", "consent"])
def test_a_business_that_changed_after_the_approval_is_not_tagged(
    db,
    monkeypatch,
    mails,  # noqa: F811
    change,
):
    """The handle is read again once the post is up: a corrected or removed one
    is never tagged by the picture of the old one."""
    meta = StoryMeta().install(monkeypatch)
    p, row = _post(db, story=STORY)
    real = pub.publish_to_meta

    def changed_meanwhile(sent):
        out = real(sent)
        p.instagram = {"handle": "farm.two", "no handle": None}.get(change, p.instagram)
        if change == "consent":
            p.social_consent_at = p.social_consent_source = None
        db.commit()
        return out

    monkeypatch.setattr(pub, "publish_to_meta", changed_meanwhile)
    assert pub.publish_due_posts(db, now=AFTER_NOON) == 1
    assert meta.stories() == []
    got = _read(db, row)
    assert got.status == "published" and pub.STORY_STALE in got.error


def test_a_restart_before_the_story_is_said_once_and_not_sent_again(
    db,
    monkeypatch,
    mails,  # noqa: F811
):
    meta = StoryMeta().install(monkeypatch)
    _p, row = _post(db, story=STORY)
    row.status, row.published_via = "published", "meta"
    row.published_at = row.publish_started_at = AFTER_NOON - pub.STUCK_AFTER * 2
    db.commit()
    pub.publish_due_posts(db, now=AFTER_NOON)
    pub.publish_due_posts(db, now=AFTER_NOON)
    assert meta.calls == []
    assert pub.STORY_UNKNOWN in _read(db, row).error
    assert sorted(to for to, *_ in mails) == ["admin@example.com", "owner1@example.com"]
    assert all(SENTENCE not in body for _to, _s, body, _kw in mails)


def test_a_story_whose_record_fails_still_sends_the_mails(db, monkeypatch, mails):  # noqa: F811
    StoryMeta().install(monkeypatch)
    _post(db, story=STORY)

    def broken(_row):
        raise RuntimeError("db gone")

    monkeypatch.setattr(pub, "publish_story", broken)
    assert pub.publish_due_posts(db, now=AFTER_NOON) == 1
    assert len(mails) == 2
    later = datetime.now(timezone.utc) + pub.STUCK_AFTER * 2
    assert pub.close_lost_stories(db, now=later) == 0
    assert len(mails) == 2


@pytest.mark.parametrize("started", [False, True])
def test_a_post_recorded_by_hand_is_not_taken_for_a_lost_story(
    client,
    db,
    mails,  # noqa: F811
    started,
):
    """Started: the publisher stopped on it, and the admin found it live."""
    admin = make_user(db, email="admin@example.com", role="admin")
    _p, row = _post(db, story=STORY)
    if started:
        row.publish_started_at = AFTER_NOON
        db.commit()
    r = client.post(
        f"{LIST}/{row.id}/outcome",
        json={"status": "published", "via": "meta"},
        headers=auth_header(admin),
    )
    assert r.status_code == 200
    later = datetime.now(timezone.utc) + pub.STUCK_AFTER * 2
    assert pub.close_lost_stories(db, now=later) == 0
    assert len(mails) == 1
    assert _read(db, row).error is None


def test_a_post_recorded_by_hand_never_mentions_a_story(client, db, mails):  # noqa: F811
    admin = make_user(db, email="admin@example.com", role="admin")
    _p, row = _post(db, story=STORY)
    r = client.post(
        f"{LIST}/{row.id}/outcome",
        json={"status": "published", "via": "metricool"},
        headers=auth_header(admin),
    )
    assert r.status_code == 200
    [(_to, _s, body, _kw)] = mails
    assert "סטורי" not in body
