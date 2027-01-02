"""
Module:   test_meh339_producer_video
Purpose:  The business video (MEH-339): link parsing, that an owner's link is
          on the page at once with one digest line for the admin (Sapir
          30/12/2026), the review of links sent before that, and that the
          public page never shows a broken video.
"""

import pytest

from app.models.email_outbox import EmailOutbox
from app.services import admin_digest
from app.services.producer_video import parse_video_url
from app.utils.video_link import canonical_url
from app.utils.clock import utc_now
from tests.conftest import auth_header, make_producer, make_user

# ---------- parser: every link shape named after the input it covers ----------

ACCEPTED = [
    ("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "youtube", "dQw4w9WgXcQ"),
    ("https://youtu.be/dQw4w9WgXcQ?si=abc", "youtube", "dQw4w9WgXcQ"),
    ("youtube.com/shorts/dQw4w9WgXcQ", "youtube", "dQw4w9WgXcQ"),
    ("https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=10s", "youtube", "dQw4w9WgXcQ"),
    ("https://www.youtube.com/embed/dQw4w9WgXcQ", "youtube", "dQw4w9WgXcQ"),
    ("https://www.youtube.com/live/dQw4w9WgXcQ", "youtube", "dQw4w9WgXcQ"),
    (
        "https://www.instagram.com/reel/C1a2B3c4D5e/?igsh=xyz",
        "instagram",
        "reel/C1a2B3c4D5e",
    ),
    ("https://instagram.com/reels/C1a2B3c4D5e", "instagram", "reel/C1a2B3c4D5e"),
    ("https://www.instagram.com/p/C1a2B3c4D5e/", "instagram", "p/C1a2B3c4D5e"),
    (
        "https://www.instagram.com/bakery.il/reel/C1a2B3c4D5e/",
        "instagram",
        "reel/C1a2B3c4D5e",
    ),
    (
        "https://www.instagram.com/share/reel/BAabc123XY",
        "instagram",
        "share/reel/BAabc123XY",
    ),
    ("https://www.facebook.com/reel/1234567890123", "facebook", "v/1234567890123"),
    ("https://www.facebook.com/watch/?v=1234567890123", "facebook", "v/1234567890123"),
    (
        "https://www.facebook.com/bakery/videos/1234567890123/",
        "facebook",
        "v/1234567890123",
    ),
    ("https://fb.watch/abCD12ef/", "facebook", "fbw/abCD12ef"),
    ("https://www.facebook.com/share/v/1AbCdEfGh/", "facebook", "share/v/1AbCdEfGh"),
    ("https://www.facebook.com/share/r/1AbCdEfGh/", "facebook", "share/r/1AbCdEfGh"),
]

REJECTED = [
    "",
    "   ",
    "not a link",
    "https://www.youtube.com/@bakery",  # a channel, not a video
    "https://www.youtube.com/playlist?list=PL123",
    "https://www.youtube.com/watch?v=short",  # id shape
    "https://www.instagram.com/bakery.il/",  # a profile
    "https://www.facebook.com/bakery",  # a page
    "https://evil.example/youtube.com/watch?v=dQw4w9WgXcQ",
    "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
    "https://user@www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://www.youtube.com:8443/watch?v=dQw4w9WgXcQ",
    "javascript:alert(1)//youtube.com/watch?v=dQw4w9WgXcQ",
    "ftp://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://vimeo.com/123456",
    "https://www.tiktok.com/@a/video/1234567890",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ" + "&x=" + "a" * 500,
]


@pytest.mark.parametrize("raw,provider,key", ACCEPTED)
def test_parse_accepts(raw, provider, key):
    parsed = parse_video_url(raw)
    assert parsed is not None, raw
    assert (parsed.provider, parsed.key) == (provider, key)


@pytest.mark.parametrize("raw", REJECTED)
def test_parse_rejects(raw):
    assert parse_video_url(raw) is None


@pytest.mark.parametrize("raw,provider,key", ACCEPTED)
def test_canonical_url_parses_back_to_itself(raw, provider, key):
    """The stored URL is a fixed point: parsing it gives the same video."""
    again = parse_video_url(canonical_url(provider, key))
    assert again is not None and (again.provider, again.key) == (provider, key)


# ---------- the owner's link ----------

YT = "https://youtu.be/dQw4w9WgXcQ"
YT2 = "https://www.youtube.com/watch?v=aaaaaaaaaaa"
IG = "https://www.instagram.com/reel/C1a2B3c4D5e/"


def _owner(db):
    p = make_producer(db)
    u = make_user(db, role="producer")
    u.producer_id = p.id
    db.commit()
    return p, u


def _waiting(db, p, url):
    """A link sent before 30/12/2026, when a new one waited for the admin."""
    parsed = parse_video_url(url)
    p.video_pending_provider, p.video_pending_id = parsed.provider, parsed.key
    p.video_pending_at = utc_now()
    db.commit()


def _digest_lines(db):
    rows = db.query(EmailOutbox).filter(EmailOutbox.kind == admin_digest.DIGEST_KIND)
    return [(row.subject, row.body) for row in rows]


def _public_video(client, p):
    r = client.get(f"/producers/{p.id}")
    assert r.status_code == 200, r.text
    return r.json()["video"]


def test_owner_link_is_on_the_page_at_once(client, db):
    p, u = _owner(db)
    r = client.put("/producers/me/video", json={"url": YT}, headers=auth_header(u))
    assert r.status_code == 200, r.text
    assert r.json()["pending"] is None
    assert r.json()["live"]["url"] == "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
    assert _public_video(client, p)["id"] == "dQw4w9WgXcQ"


def test_a_new_link_replaces_the_live_one_and_drops_a_waiting_one(client, db):
    p, u = _owner(db)
    client.put("/producers/me/video", json={"url": YT}, headers=auth_header(u))
    _waiting(db, p, IG)
    r = client.put("/producers/me/video", json={"url": YT2}, headers=auth_header(u))
    assert r.json()["pending"] is None
    assert _public_video(client, p)["id"] == "aaaaaaaaaaa"


@pytest.fixture
def admin_mail(monkeypatch):
    monkeypatch.setattr(admin_digest.settings, "admin_email", "admin@example.com")


def test_each_new_video_is_one_digest_line_with_the_way_to_remove_it(
    client, db, admin_mail
):
    p, u = _owner(db)
    p.name = "מאפיית\nהכפר"
    db.commit()
    for _ in range(2):  # the same link again is no news
        client.put("/producers/me/video", json={"url": YT}, headers=auth_header(u))
    ((section, line),) = _digest_lines(db)
    assert section == admin_digest.CHECK
    assert line.startswith("סרטון חדש: מאפיית הכפר. להסרה: http")
    assert line.endswith(f"/admin/producers/{p.id}/edit")


def test_a_paused_page_gets_its_line_before_it_is_back(client, db, admin_mail):
    p, u = _owner(db)
    p.status = "inactive"
    db.commit()
    client.put("/producers/me/video", json={"url": YT}, headers=auth_header(u))
    assert len(_digest_lines(db)) == 1


@pytest.mark.parametrize("change", [{"status": "pending"}, {"is_test": True}])
def test_a_page_that_is_not_public_adds_no_digest_line(client, db, admin_mail, change):
    p, u = _owner(db)
    for field, value in change.items():
        setattr(p, field, value)
    db.commit()
    r = client.put("/producers/me/video", json={"url": YT}, headers=auth_header(u))
    assert r.json()["live"]["id"] == "dQw4w9WgXcQ"
    assert _digest_lines(db) == []


def test_unsupported_link_is_422_with_code(client, db):
    _, u = _owner(db)
    r = client.put(
        "/producers/me/video",
        json={"url": "https://vimeo.com/1"},
        headers=auth_header(u),
    )
    assert r.status_code == 422
    assert r.json()["detail"]["code"] == "video_link_unsupported"


def test_admin_approve_makes_it_public(client, db):
    p, _ = _owner(db)
    admin = make_user(db, role="admin")
    _waiting(db, p, IG)
    queue = client.get("/admin/videos/pending", headers=auth_header(admin)).json()
    assert [row["producer_id"] for row in queue] == [str(p.id)]
    r = client.post(
        f"/admin/producers/{p.id}/video/approve",
        json=_rev(IG),
        headers=auth_header(admin),
    )
    assert r.status_code == 200, r.text
    video = _public_video(client, p)
    assert video == {
        "provider": "instagram",
        "id": "reel/C1a2B3c4D5e",
        "url": "https://www.instagram.com/reel/C1a2B3c4D5e/",
        "plays_in_page": False,
    }
    assert client.get("/admin/videos/pending", headers=auth_header(admin)).json() == []


def test_live_video_stays_while_new_link_waits(client, db):
    p, u = _owner(db)
    admin = make_user(db, role="admin")
    client.put("/producers/me/video", json={"url": YT}, headers=auth_header(u))
    _waiting(db, p, YT2)
    assert _public_video(client, p)["id"] == "dQw4w9WgXcQ"
    r = client.post(
        f"/admin/producers/{p.id}/video/reject",
        json={**_rev(YT2), "reason": "הסרטון לא של בית העסק"},
        headers=auth_header(admin),
    )
    assert r.status_code == 200
    assert r.json()["rejection_reason"] == "הסרטון לא של בית העסק"
    assert r.json()["pending"] is None
    assert _public_video(client, p)["id"] == "dQw4w9WgXcQ"


def test_resubmitting_the_live_link_clears_pending(client, db):
    p, u = _owner(db)
    client.put("/producers/me/video", json={"url": YT}, headers=auth_header(u))
    _waiting(db, p, YT2)
    r = client.put("/producers/me/video", json={"url": YT}, headers=auth_header(u))
    assert r.json()["pending"] is None
    assert r.json()["live"]["id"] == "dQw4w9WgXcQ"


def test_owner_remove_takes_it_off_at_once(client, db):
    p, u = _owner(db)
    client.put("/producers/me/video", json={"url": YT}, headers=auth_header(u))
    r = client.delete("/producers/me/video", headers=auth_header(u))
    assert r.status_code == 200
    assert _public_video(client, p) is None


def test_broken_video_is_hidden(client, db):
    p, u = _owner(db)
    client.put("/producers/me/video", json={"url": YT}, headers=auth_header(u))
    assert _public_video(client, p)["plays_in_page"] is True
    db.refresh(p)
    p.video_status = "broken"
    db.commit()
    assert _public_video(client, p) is None


def test_approve_with_nothing_pending_is_409(client, db):
    p, _ = _owner(db)
    admin = make_user(db, role="admin")
    r = client.post(
        f"/admin/producers/{p.id}/video/approve",
        json=_rev(YT),
        headers=auth_header(admin),
    )
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "video_nothing_pending"


def test_owner_cannot_use_admin_routes(client, db):
    p, u = _owner(db)
    _waiting(db, p, YT)
    r = client.post(
        f"/admin/producers/{p.id}/video/approve", json=_rev(YT), headers=auth_header(u)
    )
    assert r.status_code == 403
    r = client.delete(f"/admin/producers/{p.id}/video", headers=auth_header(u))
    assert r.status_code == 403


def test_consumer_cannot_set_a_video(client, db):
    u = make_user(db, role="consumer")
    r = client.put("/producers/me/video", json={"url": YT}, headers=auth_header(u))
    assert r.status_code == 403


def test_admin_dashboard_counts_pending_videos(client, db):
    """The «סרטונים» queue shows in the admin sidebar only while this is > 0."""
    p, _ = _owner(db)
    admin = make_user(db, role="admin")
    stats = lambda: client.get("/admin/dashboard", headers=auth_header(admin)).json()[
        "stats"
    ]  # noqa: E731
    before = stats()["pending_videos"]
    _waiting(db, p, YT)
    assert stats()["pending_videos"] == before + 1


def _rev(url):
    """The body the admin queue sends: the video she reviewed."""
    parsed = parse_video_url(url)
    return {"provider": parsed.provider, "id": parsed.key}


def test_approve_refuses_a_link_swapped_after_review(client, db):
    """MEH-4251 review: the owner swaps A for B while the admin looks at A."""
    p, _ = _owner(db)
    admin = make_user(db, role="admin")
    _waiting(db, p, YT2)
    r = client.post(
        f"/admin/producers/{p.id}/video/approve",
        json=_rev(YT),
        headers=auth_header(admin),
    )
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "video_pending_changed"
    assert _public_video(client, p) is None
    r = client.post(
        f"/admin/producers/{p.id}/video/reject",
        json={**_rev(YT), "reason": "לא מתאים"},
        headers=auth_header(admin),
    )
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "video_pending_changed"


def test_resending_the_waiting_link_puts_it_on_the_page(client, db):
    p, u = _owner(db)
    _waiting(db, p, YT)
    r = client.put("/producers/me/video", json={"url": YT}, headers=auth_header(u))
    assert (r.json()["pending"], r.json()["pending_at"]) == (None, None)
    assert _public_video(client, p)["id"] == "dQw4w9WgXcQ"


def test_admin_remove_clears_a_rejection(client, db):
    p, _ = _owner(db)
    admin = make_user(db, role="admin")
    _waiting(db, p, YT)
    r = client.post(
        f"/admin/producers/{p.id}/video/reject",
        json={**_rev(YT), "reason": "לא מתאים"},
        headers=auth_header(admin),
    )
    assert r.json()["rejection_reason"] == "לא מתאים"
    r = client.delete(f"/admin/producers/{p.id}/video", headers=auth_header(admin))
    assert r.json()["rejection_reason"] is None


@pytest.mark.parametrize(
    "url",
    [
        "https://www.instagram.com/reels/audio/1234567890/",
        "https://www.instagram.com/tv/reels/",
    ],
)
def test_instagram_non_video_paths_are_rejected(url):
    assert parse_video_url(url) is None
