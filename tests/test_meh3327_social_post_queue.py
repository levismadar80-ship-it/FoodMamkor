"""MEH-3327: the post on Mehamakor's Instagram/Facebook for a newly approved
business that agreed.

Queued at 12:00 Israel time on the first free day from tomorrow, one a day at
the most, only with a photo and consent; cancelled when the business leaves
the site or turns consent off; the admin records how it went. The Israel
clock is frozen (testing.md «Clock-dependent tests»).
"""

from datetime import date, datetime, timedelta, timezone

import pytest

import app.routers.admin_decisions as admin_decisions
import app.services.social_post_queue as queue
from app.config import settings
from app.models import Producer
from app.models.social_posts import SocialPost
from app.utils.clock import ISRAEL_TZ
from conftest import auth_header, make_producer, make_user

TODAY = date(2026, 12, 10)
IMG = "https://res.cloudinary.com/demo/image/upload/v1/farm.jpg"
CROPPED = (
    "https://res.cloudinary.com/demo/image/upload/"
    "c_fill,g_auto,w_1080,h_1350,f_jpg,q_90/v1/farm.jpg"
)
CONSENT = datetime(2026, 12, 9, 8, 0, tzinfo=timezone.utc)


@pytest.fixture(autouse=True)
def _frozen_today(monkeypatch):
    monkeypatch.setattr(queue, "israel_today", lambda: TODAY)


def _biz(db, *, n=1, status="approved", consent=True, images=(IMG,), **cols):
    p = make_producer(
        db, name=f"משק {n}", status=status, images=list(images), phone_verified=True
    )
    p.slug = f"farm-{n}"
    p.social_consent_at = CONSENT if consent else None
    p.social_consent_source = "register" if consent else None
    for k, v in cols.items():
        setattr(p, k, v)
    db.commit()
    return p


def _rows(db, producer_id=None):
    db.expire_all()
    q = db.query(SocialPost)
    if producer_id is not None:
        q = q.filter(SocialPost.producer_id == producer_id)
    return q.order_by(SocialPost.scheduled_for).all()


def _noon(d):
    return datetime(d.year, d.month, d.day, 12, 0, tzinfo=ISRAEL_TZ)


# --- caption, image, handle ---------------------------------------------------


def test_caption_is_copy_three_word_for_word():
    p = Producer(
        name="משק הגליל",
        city="כרמיאל",
        short_description="ביצים מהחצר",
        slug="meshek-hagalil",
        kind="producer",
    )
    assert queue.build_caption(p) == (
        "בית עסק חדש במהמקור: משק הגליל, כרמיאל\n"
        "ביצים מהחצר\n"
        "העמוד המלא, עם כל הפרטים ודרכי הקשר:\n"
        "mehamakor.co.il/meshek-hagalil\n"
        "#מהמקור"
    )


def test_caption_links_an_organizer_under_organizers():
    p = Producer(name="קטיף עצמי", slug="katif-atzmi", kind="organizer")
    assert "mehamakor.co.il/organizers/katif-atzmi" in queue.build_caption(p).split(
        "\n"
    )


@pytest.mark.parametrize(
    "short, city, first, lines",
    [
        ("", "כרמיאל", "בית עסק חדש במהמקור: משק הגליל, כרמיאל", 4),
        ("   ", "כרמיאל", "בית עסק חדש במהמקור: משק הגליל, כרמיאל", 4),
        (None, None, "בית עסק חדש במהמקור: משק הגליל", 4),
    ],
    ids=["empty-short", "blank-short", "no-city-no-short"],
)
def test_caption_drops_missing_parts(short, city, first, lines):
    cap = queue.build_caption(
        Producer(name="משק הגליל", city=city, short_description=short, slug="x")
    )
    assert cap.split("\n")[0] == first
    assert len(cap.split("\n")) == lines


def test_image_is_the_first_photo_cropped_4_5_jpeg():
    assert queue.post_image_url(Producer(images=[IMG, "https://x/y.jpg"])) == CROPPED


@pytest.mark.parametrize(
    "url",
    [
        "https://x.co/y.jpg",
        "https://evil.example/?res.cloudinary.com/image/upload/x.jpg",
        "https://res.cloudinary.com/demo/image/fetch/https://x.co/y.jpg",
        "https://res.cloudinary.com/another-cloud/image/upload/v1/farm.jpg",
        "https://res.cloudinary.com/demo/image/upload/v1/mehamakor/avatars/user_1.jpg",
        "https://res.cloudinary.com/demo/image/upload/v1/mehamakor/owner/owner_1.jpg",
    ],
    ids=[
        "other-host",
        "marker-in-query",
        "fetch-not-upload",
        "other-cloud",
        "avatar-replaced-in-place",
        "owner-photo-replaced-in-place",
    ],
)
def test_only_an_upload_to_our_cloud_counts_as_a_photo(url, monkeypatch):
    """Meta takes a JPEG only, and the photo must stay the approved one
    (MEH-4899); anything else is no photo."""
    monkeypatch.setattr(settings, "cloudinary_cloud_name", "demo")
    assert queue.post_image_url(Producer(images=[url])) is None


@pytest.mark.parametrize(
    "images", [[], None, ["", "  "]], ids=["empty", "none", "blank"]
)
def test_no_photo_no_image(images):
    assert queue.post_image_url(Producer(images=images)) is None


@pytest.mark.parametrize(
    "raw, handle",
    [
        ("@Erez.Bakery", "erez.bakery"),
        ("https://www.instagram.com/erez_bakery/?hl=he", "erez_bakery"),
        ("instagram.com/p/Cx12", None),  # a post, not a profile ("p" is reserved)
        ("linktr.ee/erez", None),
        ("", None),
        (None, None),
    ],
)
def test_collaborator_handle(raw, handle):
    assert queue.collaborator_handle(Producer(instagram=raw)) == handle


# --- the slot -----------------------------------------------------------------


def test_first_post_is_tomorrow_at_noon_israel(db):
    p = _biz(db, instagram="@farm.one")
    row = queue.queue_for_producer(db, p)
    db.commit()
    assert row is not None
    [got] = _rows(db, p.id)
    assert got.status == "queued"
    assert got.scheduled_for == _noon(TODAY + timedelta(days=1))
    assert got.image_url == CROPPED
    assert got.consent_at == CONSENT
    assert got.collaborator == "farm.one"
    assert got.caption.startswith("בית עסק חדש במהמקור: משק 1, ")


def test_one_a_day_takes_the_next_free_day(db):
    days = []
    for n in range(1, 4):
        row = queue.queue_for_producer(db, _biz(db, n=n))
        db.commit()
        days.append(row.scheduled_for.astimezone(ISRAEL_TZ).date())
    # Thursday 10/12: Friday, then Sunday and Monday. Saturday is skipped.
    assert days == [TODAY + timedelta(days=d) for d in (1, 3, 4)]


def test_shabbat_is_never_a_post_day(db):
    days = set()
    for n in range(1, 9):
        row = queue.queue_for_producer(db, _biz(db, n=n))
        db.commit()
        days.add(row.scheduled_for.astimezone(ISRAEL_TZ).date())
    assert len(days) == 8
    assert all(d.weekday() != 5 for d in days)  # 5 = Saturday


def test_a_festival_day_is_skipped(db, monkeypatch):
    # Wednesday 21/04/2027; Thursday 22/04 is the first day of Pesach.
    monkeypatch.setattr(queue, "israel_today", lambda: date(2027, 4, 21))
    row = queue.queue_for_producer(db, _biz(db, n=1))
    db.commit()
    assert row.scheduled_for.astimezone(ISRAEL_TZ).date() == date(2027, 4, 23)


def test_a_gap_left_by_a_cancelled_post_is_filled(db):
    a, b = _biz(db, n=1), _biz(db, n=2)
    queue.queue_for_producer(db, a)
    queue.queue_for_producer(db, b)
    db.commit()
    queue.cancel_queued(db, a.id)
    db.commit()
    c = queue.queue_for_producer(db, _biz(db, n=3))
    db.commit()
    assert c.scheduled_for.astimezone(ISRAEL_TZ).date() == TODAY + timedelta(days=1)


def test_a_published_post_still_holds_its_day(db):
    a = _biz(db, n=1)
    row = queue.queue_for_producer(db, a)
    row.status = "published"
    row.published_via = "metricool"
    row.published_at = datetime.now(timezone.utc)
    db.commit()
    b = queue.queue_for_producer(db, _biz(db, n=2))
    db.commit()
    # Friday is held by the published post; Saturday is Shabbat.
    assert b.scheduled_for.astimezone(ISRAEL_TZ).date() == TODAY + timedelta(days=3)


def test_a_day_taken_between_read_and_insert_moves_to_the_next(db, monkeypatch):
    """The read misses the row (a parallel request); the unique index catches
    it, the savepoint rolls back and the next day is tried."""
    _biz(db, n=1)
    first = queue.queue_for_producer(
        db, db.query(Producer).filter_by(slug="farm-1").one()
    )
    db.commit()
    monkeypatch.setattr(queue, "_taken_days", lambda *_: set())
    other = _biz(db, n=2)
    row = queue.queue_for_producer(db, other)
    db.commit()
    assert first.scheduled_for.astimezone(ISRAEL_TZ).date() == TODAY + timedelta(days=1)
    # Saturday is skipped before the insert is tried.
    assert row.scheduled_for.astimezone(ISRAEL_TZ).date() == TODAY + timedelta(days=3)
    assert len(_rows(db)) == 2


# --- who gets no post -----------------------------------------------------------


@pytest.mark.parametrize(
    "kw, reason",
    [
        ({"consent": False}, "no consent"),
        ({"status": "pending"}, "status pending"),
        ({"images": ()}, "no photo"),
        ({"is_test": True}, "test business"),
        ({"slug": None}, "no page address"),
    ],
    ids=["no-consent", "pending", "no-photo", "test", "no-slug"],
)
def test_no_post_without_every_condition(db, kw, reason):
    p = _biz(db, **kw)
    assert queue.skip_reason(db, p) == reason
    assert queue.queue_for_producer(db, p) is None
    db.commit()
    assert _rows(db, p.id) == []


def test_test_owner_gets_no_post(db):
    p = _biz(db)
    u = make_user(db, email="t3327@example.com", role="producer")
    u.producer_id = p.id
    u.is_test = True
    db.commit()
    assert queue.skip_reason(db, p) == "test business"


def test_never_two_posts_for_one_business(db):
    p = _biz(db)
    queue.queue_for_producer(db, p)
    db.commit()
    assert queue.queue_for_producer(db, p) is None
    db.commit()
    assert len(_rows(db, p.id)) == 1


# --- the routes that queue ----------------------------------------------------


def _admin(db):
    return make_user(db, email="admin3327@example.com", role="admin")


def test_approval_queues_the_post(client, db, monkeypatch):
    monkeypatch.setattr(
        admin_decisions, "notify_producer_approved", lambda *a, **k: None
    )
    p = _biz(db, status="pending", slug=None)
    r = client.post(
        f"/admin/producers/{p.id}/approve?slug=farm-approved",
        headers=auth_header(_admin(db)),
    )
    assert r.status_code == 200, r.text
    [row] = _rows(db, p.id)
    assert row.status == "queued"
    assert row.scheduled_for == _noon(TODAY + timedelta(days=1))


def test_approval_without_consent_queues_nothing(client, db, monkeypatch):
    monkeypatch.setattr(
        admin_decisions, "notify_producer_approved", lambda *a, **k: None
    )
    p = _biz(db, status="pending", slug=None, consent=False)
    r = client.post(
        f"/admin/producers/{p.id}/approve?slug=farm-approved",
        headers=auth_header(_admin(db)),
    )
    assert r.status_code == 200, r.text
    assert _rows(db, p.id) == []


def test_approval_survives_a_queue_failure(client, db, monkeypatch):
    monkeypatch.setattr(
        admin_decisions, "notify_producer_approved", lambda *a, **k: None
    )

    def boom(*_a, **_k):
        raise RuntimeError("queue down")

    monkeypatch.setattr(queue, "queue_for_producer", boom)
    p = _biz(db, status="pending", slug=None)
    r = client.post(
        f"/admin/producers/{p.id}/approve?slug=farm-approved",
        headers=auth_header(_admin(db)),
    )
    assert r.status_code == 200, r.text
    db.expire_all()
    assert db.get(Producer, p.id).status == "approved"
    assert _rows(db, p.id) == []


def test_pause_cancels_and_unpause_queues_again(client, db):
    p = _biz(db)
    queue.queue_for_producer(db, p)
    db.commit()
    admin = _admin(db)
    r = client.post(
        f"/admin/producers/{p.id}/toggle-status", headers=auth_header(admin)
    )
    assert r.json()["status"] == "inactive"
    assert [x.status for x in _rows(db, p.id)] == ["cancelled"]
    r = client.post(
        f"/admin/producers/{p.id}/toggle-status", headers=auth_header(admin)
    )
    assert r.json()["status"] == "approved"
    assert sorted(x.status for x in _rows(db, p.id)) == ["cancelled", "queued"]


def test_a_published_post_is_not_cancelled_by_a_pause(client, db):
    p = _biz(db)
    row = queue.queue_for_producer(db, p)
    row.status = "published"
    row.published_via = "meta"
    row.published_at = datetime.now(timezone.utc)
    db.commit()
    client.post(
        f"/admin/producers/{p.id}/toggle-status", headers=auth_header(_admin(db))
    )
    assert [x.status for x in _rows(db, p.id)] == ["published"]


def test_consent_on_for_a_live_business_queues(client, db):
    p = _biz(db, consent=False)
    r = client.put(
        f"/admin/producers/{p.id}/social-consent",
        json={"on": True},
        headers=auth_header(_admin(db)),
    )
    assert r.status_code == 200, r.text
    assert r.json()["queued_post"] is True
    assert [x.status for x in _rows(db, p.id)] == ["queued"]


def test_consent_off_cancels(client, db):
    p = _biz(db)
    queue.queue_for_producer(db, p)
    db.commit()
    r = client.put(
        f"/admin/producers/{p.id}/social-consent",
        json={"on": False},
        headers=auth_header(_admin(db)),
    )
    assert r.status_code == 200, r.text
    assert [x.status for x in _rows(db, p.id)] == ["cancelled"]


def test_reject_of_a_live_business_cancels(client, db):
    p = _biz(db)
    queue.queue_for_producer(db, p)
    db.commit()
    r = client.post(
        f"/admin/producers/{p.id}/reject",
        json={"preset": "missing_docs"},
        headers=auth_header(_admin(db)),
    )
    assert r.status_code == 200, r.text
    assert [x.status for x in _rows(db, p.id)] == ["cancelled"]


# --- the admin list and outcomes -------------------------------------------------

LIST = "/admin/social-posts"


def _queued(db, n=1):
    p = _biz(db, n=n)
    row = queue.queue_for_producer(db, p)
    db.commit()
    return p, row


def test_list_open_and_done(client, db):
    admin = _admin(db)
    _p1, r1 = _queued(db, 1)
    _p2, r2 = _queued(db, 2)
    r2.status = "skipped"
    db.commit()
    got = client.get(LIST, headers=auth_header(admin))
    assert got.status_code == 200, got.text
    [only] = got.json()
    assert only["id"] == str(r1.id)
    assert only["producer_name"] == "משק 1"
    assert only["producer_slug"] == "farm-1"
    done = client.get(f"{LIST}?view=done", headers=auth_header(admin)).json()
    assert [d["id"] for d in done] == [str(r2.id)]


def test_list_is_admin_only(client, db):
    owner = make_user(db, email="o3327@example.com", role="producer")
    assert client.get(LIST, headers=auth_header(owner)).status_code == 403
    assert client.get(LIST).status_code == 401


def test_outcome_is_admin_only(client, db):
    _p, row = _queued(db)
    owner = make_user(db, email="o3327b@example.com", role="producer")
    body = {"status": "skipped"}
    url = f"{LIST}/{row.id}/outcome"
    assert client.post(url, json=body, headers=auth_header(owner)).status_code == 403
    assert client.post(url, json=body).status_code == 401
    db.expire_all()
    assert db.get(SocialPost, row.id).status == "queued"


def test_record_published(client, db):
    _p, row = _queued(db)
    r = client.post(
        f"{LIST}/{row.id}/outcome",
        json={
            "status": "published",
            "via": "metricool",
            # MEH-4856: retired input. The publisher writes this column itself.
            "external_post_id": "1789",
            "post_url": "https://www.instagram.com/p/AbC/",
        },
        headers=auth_header(_admin(db)),
    )
    assert r.status_code == 200, r.text
    db.expire_all()
    got = db.get(SocialPost, row.id)
    assert (got.status, got.published_via, got.post_url) == (
        "published",
        "metricool",
        "https://www.instagram.com/p/AbC/",
    )
    assert got.external_post_id is None
    assert got.published_at is not None


@pytest.mark.parametrize(
    "body",
    [
        {"status": "published"},
        {"status": "published", "via": "tiktok"},
        {"status": "published", "via": "meta", "post_url": "https://evil.example/p"},
        {"status": "published", "via": "meta", "post_url": "http://instagram.com/p/x"},
        {"status": "failed"},
        {"status": "failed", "error": "  "},
        {"status": "cancelled"},
    ],
    ids=[
        "no-via",
        "bad-via",
        "foreign-url",
        "http-url",
        "failed-no-error",
        "failed-blank-error",
        "cancelled-not-an-outcome",
    ],
)
def test_bad_outcome_is_422(client, db, body):
    _p, row = _queued(db)
    r = client.post(
        f"{LIST}/{row.id}/outcome", json=body, headers=auth_header(_admin(db))
    )
    assert r.status_code == 422, r.text
    db.expire_all()
    assert db.get(SocialPost, row.id).status == "queued"


def test_record_failed_then_no_second_outcome(client, db):
    _p, row = _queued(db)
    admin = _admin(db)
    r = client.post(
        f"{LIST}/{row.id}/outcome",
        json={"status": "failed", "error": "quota"},
        headers=auth_header(admin),
    )
    assert r.status_code == 200, r.text
    again = client.post(
        f"{LIST}/{row.id}/outcome",
        json={"status": "skipped"},
        headers=auth_header(admin),
    )
    assert again.status_code == 409, again.text


def test_outcome_unknown_post_is_404(client, db):
    import uuid

    r = client.post(
        f"{LIST}/{uuid.uuid4()}/outcome",
        json={"status": "skipped"},
        headers=auth_header(_admin(db)),
    )
    assert r.status_code == 404


# --- review round (MEH-3327, rule 5a) -------------------------------------------


@pytest.mark.parametrize("final", ["skipped", "failed"])
def test_a_skipped_or_failed_post_is_not_made_again(client, db, final):
    p = _biz(db)
    row = queue.queue_for_producer(db, p)
    row.status = final
    if final == "failed":
        row.error = "quota"
    db.commit()
    admin = _admin(db)
    client.post(f"/admin/producers/{p.id}/toggle-status", headers=auth_header(admin))
    client.post(f"/admin/producers/{p.id}/toggle-status", headers=auth_header(admin))
    assert [x.status for x in _rows(db, p.id)] == [final]


def test_saving_consent_on_again_queues_nothing_new(client, db):
    p = _biz(db)  # consent already on, no post (e.g. it was cancelled)
    row = queue.queue_for_producer(db, p)
    row.status = "cancelled"
    db.commit()
    r = client.put(
        f"/admin/producers/{p.id}/social-consent",
        json={"on": True},
        headers=auth_header(_admin(db)),
    )
    assert r.status_code == 200, r.text
    assert [x.status for x in _rows(db, p.id)] == ["cancelled"]


def test_marking_test_cancels_and_unmarking_queues(client, db):
    p = _biz(db)
    queue.queue_for_producer(db, p)
    db.commit()
    admin = _admin(db)
    r = client.put(
        f"/admin/test-businesses/{p.id}",
        json={"hidden": True},
        headers=auth_header(admin),
    )
    assert r.status_code == 200, r.text
    assert [x.status for x in _rows(db, p.id)] == ["cancelled"]
    r = client.put(
        f"/admin/test-businesses/{p.id}",
        json={"hidden": False},
        headers=auth_header(admin),
    )
    assert r.status_code == 200, r.text
    assert sorted(x.status for x in _rows(db, p.id)) == ["cancelled", "queued"]


def test_a_post_that_went_out_before_the_cancel_can_still_be_recorded(client, db):
    _p, row = _queued(db)
    queue.cancel_queued(db, row.producer_id)
    db.commit()
    admin = _admin(db)
    r = client.post(
        f"{LIST}/{row.id}/outcome",
        json={
            "status": "published",
            "via": "meta",
            "post_url": "https://www.instagram.com/p/Z/",
        },
        headers=auth_header(admin),
    )
    assert r.status_code == 200, r.text
    db.expire_all()
    got = db.get(SocialPost, row.id)
    assert got.status == "published"
    assert got.published_at.tzinfo is not None
    # but a cancelled post cannot be "skipped" or "failed" after the fact
    _p2, row2 = _queued(db, 2)
    queue.cancel_queued(db, row2.producer_id)
    db.commit()
    r = client.post(
        f"{LIST}/{row2.id}/outcome",
        json={"status": "skipped"},
        headers=auth_header(admin),
    )
    assert r.status_code == 409


def test_late_publish_on_a_taken_day_is_409_not_500(client, db):
    _p, row = _queued(db)
    queue.cancel_queued(db, row.producer_id)
    db.commit()
    _p2, other = _queued(db, 2)  # takes the same day
    assert other.scheduled_for == row.scheduled_for
    r = client.post(
        f"{LIST}/{row.id}/outcome",
        json={"status": "published", "via": "meta"},
        headers=auth_header(_admin(db)),
    )
    assert r.status_code == 409, r.text
    assert r.json()["detail"]["code"] == "social_post_day_taken"


def test_blank_fields_are_stored_as_null(client, db):
    _p, row = _queued(db)
    r = client.post(
        f"{LIST}/{row.id}/outcome",
        json={
            "status": "published",
            "via": "metricool",
            "post_url": "",
        },
        headers=auth_header(_admin(db)),
    )
    assert r.status_code == 200, r.text
    db.expire_all()
    got = db.get(SocialPost, row.id)
    assert got.post_url is None


def test_draft_published_with_consent_queues(client, db):
    p = _biz(db, status="draft", slug=None)
    r = client.post(
        f"/admin/producers/{p.id}/publish-with-consent",
        params={"slug": "farm-draft"},
        json={"consent_confirmed": True, "consent_note": "בעלת העסק אישרה בוואטסאפ"},
        headers=auth_header(_admin(db)),
    )
    assert r.status_code == 200, r.text
    assert [x.status for x in _rows(db, p.id)] == ["queued"]


# --- the owner mail when the post is live (Sapir 10/12) ---------------------------


@pytest.fixture
def sent(monkeypatch):
    from app.services import content_notifications

    box = []
    monkeypatch.setattr(
        content_notifications,
        "send_email",
        lambda to, subject, body, **kw: box.append((to, subject, body, kw)),
    )
    return box


def _owned(db, n=1, **cols):
    p, row = _queued(db, n)
    for k, v in cols.items():
        setattr(row, k, v)
    owner = make_user(db, email=f"owner{n}@example.com", role="producer")
    owner.producer_id = p.id
    db.commit()
    return p, row, owner


PUBLISHED = {
    "status": "published",
    "via": "metricool",
    "post_url": "https://www.instagram.com/p/AbC/",
}


def test_owner_hears_the_post_is_live(client, db, sent):
    _p, row, _o = _owned(db, collaborator="farm.one")
    r = client.post(
        f"{LIST}/{row.id}/outcome", json=PUBLISHED, headers=auth_header(_admin(db))
    )
    assert r.status_code == 200, r.text
    [(to, subject, body, kw)] = sent
    assert to == "owner1@example.com"
    assert subject == "מהמקור: הפוסט על משק 1 עלה"
    assert "לפוסט: https://www.instagram.com/p/AbC/" in body
    assert "@farm.one" in body
    assert "סטורי" not in body  # Sapir 10/12: no share request
    [page] = [ln for ln in body.splitlines() if ln.startswith("החנות שלכם: ")]
    assert page.endswith("/farm-1")
    assert kw["kind"] == "brand_post_live"
    assert kw["test_cause"] is False


def test_no_collab_line_without_a_collaborator(client, db, sent):
    _p, row, _o = _owned(db, collaborator=None)
    client.post(
        f"{LIST}/{row.id}/outcome", json=PUBLISHED, headers=auth_header(_admin(db))
    )
    [(_to, _s, body, _kw)] = sent
    assert "Collab" not in body
    assert "לפוסט:" in body


@pytest.mark.parametrize(
    "body", [{"status": "skipped"}, {"status": "failed", "error": "Metricool 500"}]
)
def test_no_owner_mail_unless_published(client, db, sent, body):
    _p, row, _o = _owned(db)
    r = client.post(
        f"{LIST}/{row.id}/outcome", json=body, headers=auth_header(_admin(db))
    )
    assert r.status_code == 200, r.text
    assert sent == []


def test_no_owner_mail_on_a_late_publish(client, db, sent):
    p, row, _o = _owned(db)
    queue.cancel_queued(db, p.id)
    db.commit()
    r = client.post(
        f"{LIST}/{row.id}/outcome", json=PUBLISHED, headers=auth_header(_admin(db))
    )
    assert r.status_code == 200, r.text
    assert sent == []


def test_a_test_business_mail_is_marked_test(client, db, sent):
    p, row, _o = _owned(db)
    p.is_test = True
    db.commit()
    client.post(
        f"{LIST}/{row.id}/outcome", json=PUBLISHED, headers=auth_header(_admin(db))
    )
    [(_to, _s, _b, kw)] = sent
    assert kw["test_cause"] is True


# --- Sapir 16/12: event, not a Claude scheduled task ---------------------------
# Today's post goes into her 08:00 digest; a post she never said «כן» to moves
# to the next free day. Nothing publishes on its own.


def _queued_on(db, producer, day):
    row = SocialPost(
        producer_id=producer.id,
        status="queued",
        scheduled_for=_noon(day),
        image_url=CROPPED,
        caption="x",
        consent_at=CONSENT,
    )
    db.add(row)
    db.commit()
    return row


def test_digest_line_names_only_todays_queued_post(db):
    _queued_on(db, _biz(db, n=1), TODAY)
    _queued_on(db, _biz(db, n=2), TODAY + timedelta(days=1))
    lines = queue.todays_post_lines(db, today=TODAY)
    assert len(lines) == 1
    assert "משק 1" in lines[0] and "משק 2" not in lines[0]
    assert lines[0].endswith("/admin/social-posts")


def test_no_post_today_no_digest_line(db):
    _queued_on(db, _biz(db, n=1), TODAY + timedelta(days=1))
    assert queue.todays_post_lines(db, today=TODAY) == []


def test_an_unanswered_post_moves_to_today(db):
    p = _biz(db, n=1)
    _queued_on(db, p, TODAY - timedelta(days=2))
    assert queue.slide_overdue(db, today=TODAY) == 1
    assert [r.scheduled_for for r in _rows(db, p.id)] == [_noon(TODAY)]


def test_a_moved_post_skips_taken_days_and_shabbat(db):
    # TODAY is Thursday 10/12: Thursday and Friday are taken, Saturday is
    # Shabbat, so the late post lands on Sunday 13/12.
    _queued_on(db, _biz(db, n=1), TODAY)
    _queued_on(db, _biz(db, n=2), TODAY + timedelta(days=1))
    late = _biz(db, n=3)
    _queued_on(db, late, TODAY - timedelta(days=1))
    assert queue.slide_overdue(db, today=TODAY) == 1
    assert [r.scheduled_for for r in _rows(db, late.id)] == [_noon(date(2026, 12, 13))]


def test_slide_leaves_published_and_future_posts(db):
    p = _biz(db, n=1)
    row = _queued_on(db, p, TODAY - timedelta(days=3))
    row.status = "published"
    row.published_at = datetime(2026, 12, 7, 10, 0, tzinfo=timezone.utc)
    row.published_via = "metricool"
    db.commit()
    _queued_on(db, _biz(db, n=2), TODAY + timedelta(days=4))
    assert queue.slide_overdue(db, today=TODAY) == 0


def test_morning_job_slides_then_lists_the_post(db, monkeypatch):
    from unittest.mock import patch

    from app.config import settings
    from app.services.admin_pending_reminder import send_admin_pending_reminder

    monkeypatch.setattr(settings, "admin_email", "admin@example.com")
    _queued_on(db, _biz(db, n=1), TODAY - timedelta(days=1))
    with patch("app.services.email.send_email_result", return_value="sent") as send:
        send_admin_pending_reminder(db, now=datetime(2026, 12, 10, 6, 0))
    body = send.call_args.args[2]
    assert "פוסט על משק 1 מתוזמן להיום ב-12:00" in body
