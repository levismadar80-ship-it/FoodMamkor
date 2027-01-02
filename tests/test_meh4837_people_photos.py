"""MEH-4837: photos of people live in our own R2 bucket and nowhere else.

Held here: which address counts as one, that deleting a photo deletes every
copy, that nobody can use another person's photo, and the nightly move of the
photos stored before (copy, read it back the way a visitor does, only then
change the address), and the nightly cleanup of photos no row uses. The two
upload routes are tested in test_avatar_upload.py
and test_meh3034_review_photos.py.
"""

import io
import json
from datetime import datetime, timedelta
from urllib.parse import urlsplit

import pytest
from PIL import Image

from app import cloudinary_utils
from app.models import ProducerReview, ReviewPhoto
from app.services import (
    image_mirror,
    image_ownership,
    people_photo_columns,
    people_photos,
    people_photos_cleanup,
    people_photos_move,
)
from conftest import auth_header, make_producer, make_user

OLD = "https://res.cloudinary.com/dfzpscjks/image/upload/v17/mehamakor"
OWNER = "0123456789abcdef0123"


def _jpeg(size=(800, 500)):
    out = io.BytesIO()
    Image.new("RGB", size, (90, 140, 60)).save(out, format="JPEG")
    return out.getvalue()


def _url(user, kind="avatars"):
    return people_photos.url_of(
        people_photos.new_id(kind, image_ownership.owner_key(user.id))
    )


@pytest.mark.parametrize(
    "change",
    [
        lambda u: u.replace("https://img.", "https://img.evil-"),
        lambda u: u.replace("https:", "http:"),
        lambda u: u.replace("/people/", "/people/../people/"),
        lambda u: u.replace(".jpg", "-320.jpg"),
        lambda u: u + "\n",
        lambda u: u + "?a=1",
        lambda u: u.replace("/people/test/", "/people/"),  # production's photo
        lambda u: None,
    ],
)
def test_only_the_exact_address_is_a_photo_of_a_person(change):
    good = people_photos.url_of(people_photos.new_id("reviews", OWNER))
    assert people_photos.photo_id(good)
    assert people_photos.photo_id(change(good)) is None


# --- deleting ---------------------------------------------------------------


def test_delete_takes_the_small_copy_and_the_cloudinary_original(
    people_r2, monkeypatch
):
    sent = []
    monkeypatch.setattr(cloudinary_utils.settings, "cloudinary_cloud_name", "demo")
    monkeypatch.setattr(
        "cloudinary.uploader.destroy",
        lambda pid, **k: sent.append(pid) or {"result": "ok"},
    )
    monkeypatch.setattr("app.services.image_mirror.drop_copies", lambda url: None)
    pid = people_photos.new_id("reviews", OWNER)
    url = people_photos.store(pid, _jpeg(), original=f"{OLD}/u/k/reviews/a.jpg")
    assert len(people_r2.objects) == 2
    assert cloudinary_utils.destroy_image(url) is True
    assert people_r2.objects == {}
    assert sent == ["mehamakor/u/k/reviews/a"]


def test_original_that_was_not_deleted_keeps_the_photo_for_another_try(
    people_r2, monkeypatch
):
    monkeypatch.setattr(cloudinary_utils.settings, "cloudinary_cloud_name", "demo")

    def down(*a, **k):
        raise RuntimeError("Cloudinary down")

    monkeypatch.setattr("cloudinary.uploader.destroy", down)
    pid = people_photos.new_id("avatars", OWNER)
    url = people_photos.store(pid, _jpeg(), original=f"{OLD}/avatars/user_1.jpg")
    assert cloudinary_utils.destroy_image(url) is False
    assert list(people_r2.objects) == [f"{pid}.jpg"]


def test_r2_error_on_delete_is_false_and_never_raises(people_r2, monkeypatch):
    def down(**k):
        raise RuntimeError("R2 down")

    monkeypatch.setattr(people_r2, "delete_objects", down)
    url = people_photos.store(people_photos.new_id("avatars", OWNER), _jpeg())
    assert cloudinary_utils.destroy_image(url) is False


def test_a_photo_another_row_still_shows_is_not_deleted(db, people_r2):
    user = make_user(db)
    url = people_photos.store(people_photos.photo_id(_url(user)), _jpeg())
    user.avatar_url = url
    db.commit()
    assert cloudinary_utils.destroy_image(url, db=db) is True
    assert len(people_r2.objects) == 1


# --- whose photo ------------------------------------------------------------


@pytest.mark.parametrize(
    "spell",
    [
        lambda u: u,
        lambda u: u.replace("img.", "IMG."),
        lambda u: u.replace("/people/", "/%70eople/"),
        lambda u: u.replace("img.", "img\u3002"),
        lambda u: u.replace("img.", "i\tmg."),
        lambda u: u.replace("img.", "img.\u034f"),
        lambda u: u + "?x=1",
        lambda u: u.replace("avatars", "reviews"),
    ],
)
def test_a_profile_never_takes_another_persons_photo(client, db, spell):
    me = make_user(db, email="me4837@example.com")
    other = make_user(db, email="other4837@example.com")
    r = client.patch(
        "/users/me", json={"avatar_url": spell(_url(other))}, headers=auth_header(me)
    )
    assert r.status_code in (403, 422), r.text
    db.refresh(me)
    assert me.avatar_url is None


def test_her_own_photo_is_allowed_only_in_the_field_of_its_kind(db):
    me = make_user(db)
    for kind in people_photos.KINDS:
        url = _url(me, kind)
        assert image_ownership.is_allowed_new_url(me, url, kind)
        assert not image_ownership.is_allowed_new_url(me, url)  # a gallery
        other = "reviews" if kind != "reviews" else "avatars"
        assert not image_ownership.is_allowed_new_url(me, url, other)
        # Her own upload, but on Cloudinary: a new photo of a person never is.
        old = f"{OLD}/u/{image_ownership.owner_key(me.id)}/a.jpg"
        assert image_ownership.is_allowed_new_url(me, old)
        assert not image_ownership.is_allowed_new_url(me, old, kind)


# --- the nightly move -------------------------------------------------------


class _Answer:
    def __init__(self, content, status_code=200):
        self.content = content
        self.status_code = status_code if content is not None else 502

    def raise_for_status(self):
        if self.content is None:
            raise RuntimeError(str(self.status_code))


@pytest.fixture
def web(monkeypatch, people_r2):
    """Cloudinary answers with a photo; our address with what is in the bucket."""
    state = {"worker": True, "bad": set(), "gone": set(), "asked": []}

    def get(url, timeout):
        state["asked"].append(url)
        if url in state["bad"]:
            return _Answer(None)
        if url in state["gone"]:
            return _Answer(b"not found", 404)
        if urlsplit(url).hostname == "res.cloudinary.com":
            return _Answer(_jpeg())
        key = url.split(".co.il/", 1)[1]
        held = people_r2.objects.get(key)
        return _Answer(held["Body"] if held and state["worker"] else None)

    monkeypatch.setattr(people_photos_move.httpx, "get", get)
    monkeypatch.setattr(cloudinary_utils.settings, "cloudinary_cloud_name", "dfzpscjks")
    monkeypatch.setattr(
        people_photos_move.image_mirror, "_report_sweep", lambda m: None
    )
    return state


def _before(db):
    """A profile photo and one review photo, hidden, both on Cloudinary."""
    user = make_user(db, email="moved@example.com")
    user.avatar_url = f"{OLD}/avatars/user_7.heic"
    review = ProducerReview(
        producer_id=make_producer(db).id, user_id=user.id, stars=5, body="טעים מאוד"
    )
    review.photos.append(
        ReviewPhoto(url=f"{OLD}/u/k/reviews/a.jpg", position=0, is_hidden=True)
    )
    db.add(review)
    db.commit()
    return user


def test_the_move_changes_both_addresses_and_deletes_nothing(db, web, people_r2):
    user = _before(db)
    old = user.avatar_url
    assert people_photos_move.move_people_photos() == (2, 0)
    db.expire_all()
    photo = db.query(ReviewPhoto).one()
    for url, kind in ((user.avatar_url, "avatars"), (photo.url, "reviews")):
        pid = people_photos.photo_id(url)
        assert pid.startswith(
            f"people/test/{kind}/{image_ownership.owner_key(user.id)}/"
        )
    assert photo.is_hidden is True
    avatar = people_r2.objects[f"{people_photos.photo_id(user.avatar_url)}.jpg"]
    assert avatar["Metadata"] == {"original": old}
    assert people_r2.deleted == []
    # A second night: nothing to do, nothing asked.
    web["asked"].clear()
    assert people_photos_move.move_people_photos() == (0, 0)
    assert web["asked"] == []


def test_the_move_stops_while_our_address_does_not_answer(db, web, people_r2):
    user = _before(db)
    old = user.avatar_url
    web["worker"] = False
    assert people_photos_move.move_people_photos() == (0, 2)
    db.expire_all()
    assert user.avatar_url == old
    # The next night writes the same addresses: no second copy of anyone.
    first = set(people_r2.objects)
    web["worker"] = True
    assert people_photos_move.move_people_photos() == (2, 0)
    assert set(people_r2.objects) == first


def test_the_move_stops_when_the_copy_reads_back_different(db, web, monkeypatch):
    user = _before(db)
    old = user.avatar_url
    answer = people_photos_move.httpx.get
    monkeypatch.setattr(
        people_photos_move.httpx,
        "get",
        lambda url, timeout: (
            _Answer(b"other") if "/people/" in url else answer(url, timeout)
        ),
    )
    assert people_photos_move.move_people_photos() == (0, 2)
    db.expire_all()
    assert user.avatar_url == old


def test_a_lost_answer_to_the_commit_never_deletes_a_photo_in_use(
    db, web, people_r2, monkeypatch
):
    user = _before(db)
    real = people_photos_move._point_at

    def committed_then_dropped(*a):
        real(*a)
        raise RuntimeError("connection dropped")

    monkeypatch.setattr(people_photos_move, "_point_at", committed_then_dropped)
    people_photos_move.move_people_photos()
    db.expire_all()
    assert f"{people_photos.photo_id(user.avatar_url)}.jpg" in people_r2.objects


def test_a_photo_cloudinary_no_longer_has_is_not_a_failure(db, web, monkeypatch):
    """One missing picture was an error every night, for good."""
    user = _before(db)
    old = user.avatar_url
    told = []
    monkeypatch.setattr(people_photos_move.image_mirror, "_report_sweep", told.append)
    web["gone"].add(people_photos_move.image_mirror.source_url(old))
    assert people_photos_move.move_people_photos() == (1, 0)
    db.expire_all()
    assert user.avatar_url == old
    assert told == []


def test_many_missing_photos_are_reported(db, web, monkeypatch):
    user = _before(db)
    source = people_photo_columns.PEOPLE[1]
    rows = [
        people_photos_move.Move(source, user.id, f"{OLD}/{n}.jpg", user.id)
        for n in range(people_photos_move.STOP_AFTER)
    ]
    told = []
    monkeypatch.setattr(people_photos_move.image_mirror, "_report_sweep", told.append)
    monkeypatch.setattr(people_photos_move, "_to_move", lambda: rows)
    web["gone"].update(move.url for move in rows)
    assert people_photos_move.move_people_photos() == (0, 0)
    assert len(told) == 1


def test_the_move_gives_up_when_a_service_is_down(db, web, monkeypatch):
    user = _before(db)
    source = people_photo_columns.PEOPLE[1]
    rows = [
        people_photos_move.Move(source, user.id, f"{OLD}/{n}.jpg", user.id)
        for n in range(12)
    ]
    web["bad"].update(move.url for move in rows)
    monkeypatch.setattr(people_photos_move, "_to_move", lambda: rows)
    failed = people_photos_move.STOP_AFTER
    assert people_photos_move.move_people_photos() == (0, failed)


def test_the_nightly_job_moves_first_and_then_cleans_up(monkeypatch):
    ran = []
    for target in (
        "people_photos_move.move_people_photos",
        "people_photos_cleanup.delete_unused_people_photos",
        "image_mirror.sweep_missing",
        "cloudinary_strict.allow_site_transformations",
    ):
        monkeypatch.setattr(
            f"app.services.{target}", lambda name=target: ran.append(name)
        )
    image_mirror.run_image_mirror_sweep.__wrapped__()
    assert ran[:2] == [
        "people_photos_move.move_people_photos",
        "people_photos_cleanup.delete_unused_people_photos",
    ]
    assert len(ran) == 4


# --- the nightly cleanup ----------------------------------------------------


NOTES = f"{people_photos.PREFIX}unused.json"


def _stored(owner=OWNER, *, kind="reviews", original=None):
    pid = people_photos.new_id(kind, owner)
    return people_photos.store(pid, _jpeg(), original=original)


def _clean_after(bucket, days=8):
    """Tonight's cleanup, and the one `days` later: how many the second one took."""
    assert people_photos_cleanup.delete_unused_people_photos() == 0
    if NOTES in bucket.objects:
        notes = json.loads(bucket.objects[NOTES]["Body"])
        then = {
            pid: (datetime.fromisoformat(at) - timedelta(days=days)).isoformat()
            for pid, at in notes.items()
        }
        bucket.objects[NOTES]["Body"] = json.dumps(then).encode()
    return people_photos_cleanup.delete_unused_people_photos()


def _photos(bucket):
    return {k for k in bucket.objects if k != NOTES}


def test_cleanup_deletes_only_photos_no_row_uses(db, people_r2):
    user = make_user(db)
    used = _stored(kind="avatars")
    _stored()
    user.avatar_url = used
    db.commit()
    others = {"tiles/v1/a.pmtiles", f"people/reviews/{OWNER}/{'a' * 32}.jpg"}
    for other in others:  # the map file and production's photo
        people_r2.put_object(Key=other, Body=b"", Metadata={})
    assert _clean_after(people_r2) == 1
    kept = set(people_photos.keys_of(people_photos.photo_id(used)))
    assert _photos(people_r2) == kept | others


def test_a_deleted_page_that_comes_back_in_a_week_finds_its_photos(db, people_r2):
    """The wait counts from the first night with no row, not from the upload,
    and starts over once a row uses the photo again."""
    user = make_user(db)
    url = _stored(kind="avatars")
    for key in people_r2.written:
        people_r2.written[key] -= timedelta(days=400)
    assert _clean_after(people_r2, days=6) == 0
    user.avatar_url = url  # restored from a backup
    db.commit()
    assert people_photos_cleanup.delete_unused_people_photos() == 0
    user.avatar_url = None
    db.commit()
    assert _clean_after(people_r2, days=6) == 0
    assert set(people_photos.keys_of(people_photos.photo_id(url))) == _photos(people_r2)


def test_cleanup_keeps_the_original_a_row_still_shows(db, people_r2, monkeypatch):
    """A review saved during the move put the old address back: the copy goes,
    the original stays."""
    sent = []
    monkeypatch.setattr(cloudinary_utils.settings, "cloudinary_cloud_name", "demo")
    monkeypatch.setattr(
        "cloudinary.uploader.destroy", lambda pid, **k: sent.append(pid)
    )
    user = make_user(db)
    user.avatar_url = f"{OLD}/avatars/user_1.jpg"
    db.commit()
    _stored(original=user.avatar_url)
    assert _clean_after(people_r2) == 1
    assert _photos(people_r2) == set()
    assert sent == []


def test_cleanup_refuses_when_most_photos_look_unused(db, people_r2, monkeypatch):
    said = []
    monkeypatch.setattr(image_mirror, "_report_sweep", said.append)
    for _ in range(people_photos_cleanup.SUSPICIOUS + 1):
        _stored(kind="avatars")
    assert _clean_after(people_r2) == 0
    assert people_r2.deleted == []
    assert len(said) == 1


@pytest.mark.parametrize("broken", ["list_objects_v2", "get_object", "delete_objects"])
def test_cleanup_reports_a_failure_and_never_raises(db, people_r2, monkeypatch, broken):
    said = []
    monkeypatch.setattr(image_mirror, "_report_sweep", said.append)
    _stored()
    monkeypatch.setattr(people_photos_cleanup, "GRACE", timedelta(0))
    delete, people_r2.delete_objects = people_r2.delete_objects, lambda **k: {}
    people_photos_cleanup.delete_unused_people_photos()  # writes the notes
    people_r2.delete_objects = delete
    answers = {"Errors": [{"Key": "k"}]} if broken == "delete_objects" else None
    monkeypatch.setattr(people_r2, broken, lambda **k: answers)
    assert people_photos_cleanup.delete_unused_people_photos() == 0
    assert people_r2.deleted == []
    assert len(said) == 1


def test_one_photo_that_fails_does_not_stop_the_other(db, web):
    _before(db)
    web["bad"].add(f"{OLD}/u/k/reviews/a.jpg")
    assert people_photos_move.move_people_photos() == (1, 1)


def test_a_photo_replaced_during_the_copy_is_left_alone(
    db, web, people_r2, monkeypatch
):
    user = _before(db)
    monkeypatch.setattr(
        "cloudinary.uploader.destroy", lambda pid, **k: {"result": "ok"}
    )
    rows = people_photos_move._to_move()
    user.avatar_url = "https://example.com/new.jpg"
    db.query(ReviewPhoto).delete()
    db.commit()
    monkeypatch.setattr(people_photos_move, "_to_move", lambda: rows)
    assert people_photos_move.move_people_photos() == (0, 0)
    db.expire_all()
    assert user.avatar_url == "https://example.com/new.jpg"
    assert people_r2.objects == {}


def test_an_outside_photo_is_not_moved(db, web):
    user = make_user(db)
    user.avatar_url = "https://lh3.googleusercontent.com/a.jpg"
    db.commit()
    assert people_photos_move.move_people_photos() == (0, 0)
    assert web["asked"] == []


def test_a_photo_with_an_odd_address_is_reported_and_stays(db, web, monkeypatch):
    said = []
    monkeypatch.setattr(image_mirror, "_report_sweep", said.append)
    user = make_user(db)
    user.avatar_url = f"{OLD}/avatars//user_7.jpg"
    db.commit()
    assert people_photos_move.move_people_photos() == (0, 0)
    assert len(said) == 1 and said[0].startswith("1 photos")


# --- the other four kinds (MEH-4839) ----------------------------------------


def _business(db):
    """A business whose three photos of people are still on Cloudinary, and a
    custom order with the buyer's photo."""
    shop = make_producer(db)
    shop.owner_photo_url = f"{OLD}/owner/owner_1.jpg"
    shop.consent_screenshot_url = f"{OLD}/u/admin/shot.png"
    shop.testimonial_images = [
        {"id": "1", "url": f"{OLD}/u/k/one.png", "status": "approved"},
        {"id": "2", "url": f"{OLD}/u/k/two.png", "status": "pending"},
    ]
    shop.images = [f"{OLD}/u/k/bread.jpg"]
    db.commit()
    return shop


def test_the_move_takes_every_photo_of_a_person_and_leaves_the_gallery(
    db, web, people_r2
):
    shop = _business(db)
    before = shop.updated_at
    assert people_photos_move.move_people_photos() == (4, 0)
    db.expire_all()
    folder = image_ownership.owner_key(shop.id)
    urls = {
        "owners": [shop.owner_photo_url],
        "consent": [shop.consent_screenshot_url],
        "praise": [e["url"] for e in shop.testimonial_images],
    }
    for kind, moved in urls.items():
        for url in moved:
            pid = people_photos.photo_id(url)
            assert pid.startswith(f"people/test/{kind}/{folder}/")
            assert set(people_photos.keys_of(pid)) <= set(people_r2.objects)
    assert [(e["id"], e["status"]) for e in shop.testimonial_images] == [
        ("1", "approved"),
        ("2", "pending"),
    ]
    assert shop.images == [f"{OLD}/u/k/bread.jpg"]
    assert shop.updated_at == before  # nobody edited the page
    assert people_r2.deleted == []
    # All of them count as used, whatever column they are in.
    assert _clean_after(people_r2) == 0
    assert NOTES not in people_r2.objects
    assert people_photos_move.move_people_photos() == (0, 0)


def test_a_screenshot_deleted_during_the_copy_does_not_come_back(
    db, web, people_r2, monkeypatch
):
    monkeypatch.setattr(
        "cloudinary.uploader.destroy", lambda pid, **k: {"result": "ok"}
    )
    shop = _business(db)
    rows = [m for m in people_photos_move._to_move() if m.source.kind == "praise"]
    shop.testimonial_images = [e for e in shop.testimonial_images if e["id"] == "2"]
    db.commit()
    monkeypatch.setattr(people_photos_move, "_to_move", lambda: rows)
    assert people_photos_move.move_people_photos() == (1, 0)
    db.expire_all()
    assert [e["id"] for e in shop.testimonial_images] == ["2"]
    assert len(people_r2.objects) == 2  # one photo: full and small


def test_a_tall_screenshot_stays_wide_enough_to_read(people_r2):
    out = io.BytesIO()
    Image.new("RGB", (1080, 2400), "white").save(out, format="PNG")
    jpeg = people_photos.clean_photo(out.getvalue(), "png", people_photos.PRAISE)
    people_photos.store(people_photos.new_id("praise", OWNER), jpeg)
    sizes = sorted(
        Image.open(io.BytesIO(o["Body"])).size for o in people_r2.objects.values()
    )
    assert sizes == [(320, 711), (1080, 2400)]


def _send(client, path, user, size=(900, 600)):
    return client.post(
        path,
        files={"file": ("a.jpg", _jpeg(size), "image/jpeg")},
        headers=auth_header(user),
    )


def test_an_owner_photo_replaces_the_one_before(client, db, people_r2):
    shop = make_producer(db)
    owner = make_user(db, role="producer", email="owner4839@example.com")
    owner.producer_id = shop.id
    db.commit()
    first = _send(client, "/upload/owner-photo", owner)
    assert first.status_code == 200, first.text
    second = _send(client, "/upload/owner-photo", owner).json()["url"]
    db.expire_all()
    assert shop.owner_photo_url == second != first.json()["url"]
    assert list(people_r2.objects) == [f"{people_photos.photo_id(second)}.jpg"]
    body = people_r2.objects[f"{people_photos.photo_id(second)}.jpg"]["Body"]
    assert Image.open(io.BytesIO(body)).size == (400, 400)


@pytest.mark.parametrize("path", ["/producers/me", "/admin/producers/{id}"])
def test_removing_the_owner_photo_deletes_it(client, db, people_r2, path):
    shop = make_producer(db)
    owner = make_user(db, role="producer", email="owner4839@example.com")
    owner.producer_id = shop.id
    admin = make_user(db, role="admin", email="admin4839@example.com")
    db.commit()
    assert _send(client, "/upload/owner-photo", owner).status_code == 200
    assert people_r2.objects
    who = admin if "admin" in path else owner
    r = client.put(
        path.format(id=shop.id),
        json={"owner_photo_url": None},
        headers=auth_header(who),
    )
    assert r.status_code == 200, r.text
    assert people_r2.objects == {}


def test_a_new_owner_photo_on_cloudinary_is_refused(client, db):
    shop = make_producer(db)
    owner = make_user(db, role="producer", email="owner4839@example.com")
    owner.producer_id = shop.id
    db.commit()
    url = f"{OLD}/u/{image_ownership.owner_key(owner.id)}/a.jpg"
    r = client.put(
        "/producers/me", json={"owner_photo_url": url}, headers=auth_header(owner)
    )
    assert r.status_code == 403, r.text


def test_an_order_photo_is_stored_under_the_buyer(client, db, people_r2):
    buyer = make_user(db)
    r = _send(client, "/upload/person-photo/orders", buyer)
    assert r.status_code == 200, r.text
    assert image_ownership.is_own_person_photo(buyer, r.json()["url"], "orders")
    assert len(people_r2.objects) == 2


@pytest.mark.parametrize(
    ("kind", "role", "status"),
    [
        ("consent", "consumer", 403),
        ("consent", "admin", 200),
        ("reviews", "admin", 404),  # has a route of its own, with the AI check
    ],
)
def test_who_may_upload_which_kind(client, db, people_r2, kind, role, status):
    user = make_user(db, role=role)
    assert _send(client, f"/upload/person-photo/{kind}", user).status_code == status
    assert bool(people_r2.objects) is (status == 200)


def test_a_photo_upload_needs_a_signed_in_person(client, people_r2):
    r = client.post(
        "/upload/person-photo/orders",
        files={"file": ("a.jpg", _jpeg(), "image/jpeg")},
    )
    assert r.status_code == 401
    assert people_r2.objects == {}
