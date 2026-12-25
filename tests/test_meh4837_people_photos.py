"""MEH-4837: photos of people live in our own R2 bucket and nowhere else.

Held here: which address counts as one, that deleting a photo deletes every
copy, that nobody can use another person's photo, and the nightly move of the
photos stored before (copy, read it back the way a visitor does, only then
change the address), and the nightly cleanup of photos no row uses. The two
upload routes are tested in test_avatar_upload.py
and test_meh3034_review_photos.py.
"""

import io
from datetime import timedelta

import pytest
from PIL import Image

from app import cloudinary_utils
from app.models import ProducerReview, ReviewPhoto
from app.services import (
    image_mirror,
    image_ownership,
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


def test_her_own_photo_is_allowed_only_as_a_profile_photo(db):
    me = make_user(db)
    assert image_ownership.is_allowed_new_url(me, _url(me))
    assert not image_ownership.is_allowed_new_url(me, _url(me, "reviews"))


# --- the nightly move -------------------------------------------------------


class _Answer:
    def __init__(self, content):
        self.content = content

    def raise_for_status(self):
        if self.content is None:
            raise RuntimeError("404")


@pytest.fixture
def web(monkeypatch, people_r2):
    """Cloudinary answers with a photo; our address with what is in the bucket."""
    state = {"worker": True, "bad": set(), "asked": []}

    def get(url, timeout):
        state["asked"].append(url)
        if url in state["bad"]:
            return _Answer(None)
        if "res.cloudinary.com" in url:
            return _Answer(_jpeg())
        key = url.split(".co.il/", 1)[1]
        held = people_r2.objects.get(key)
        return _Answer(held["Body"] if held and state["worker"] else None)

    monkeypatch.setattr(people_photos_move.httpx, "get", get)
    monkeypatch.setattr(
        cloudinary_utils.settings, "cloudinary_cloud_name", "dfzpscjks"
    )
    monkeypatch.setattr(people_photos_move.image_mirror, "_report_sweep", lambda m: None)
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
        assert pid.startswith(f"people/test/{kind}/{image_ownership.owner_key(user.id)}/")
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
        lambda url, timeout: _Answer(b"other")
        if "/people/" in url
        else answer(url, timeout),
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


def test_the_move_gives_up_when_a_service_is_down(db, web, monkeypatch):
    user = _before(db)
    rows = [("avatars", f"{OLD}/{n}.jpg", user.id) for n in range(12)]
    web["bad"].update(url for _, url, _ in rows)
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


def _stored(bucket, owner=OWNER, *, days=3, kind="reviews", original=None):
    pid = people_photos.new_id(kind, owner)
    url = people_photos.store(pid, _jpeg(), original=original)
    for key in people_photos.keys_of(pid):
        bucket.written[key] -= timedelta(days=days)
    return url


def test_cleanup_deletes_only_old_photos_no_row_uses(db, people_r2):
    user = make_user(db)
    used = _stored(people_r2, kind="avatars")
    fresh = _stored(people_r2, days=1)
    _stored(people_r2)
    user.avatar_url = used
    db.commit()
    for other in ("tiles/v1/a.pmtiles", f"people/reviews/{OWNER}/{'a' * 32}.jpg"):
        people_r2.put_object(Key=other, Body=b"", Metadata={})
        people_r2.written[other] -= timedelta(days=9)
    assert people_photos_cleanup.delete_unused_people_photos() == 1
    kept = {people_photos.photo_id(u) for u in (used, fresh)}
    left = {people_photos.id_of_key(k) for k in people_r2.objects}
    assert left == kept | {None}  # None: the map file and production's photo
    assert len(people_r2.objects) == 5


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
    _stored(people_r2, original=user.avatar_url)
    assert people_photos_cleanup.delete_unused_people_photos() == 1
    assert people_r2.objects == {}
    assert sent == []


def test_cleanup_refuses_when_most_photos_look_unused(db, people_r2, monkeypatch):
    said = []
    monkeypatch.setattr(image_mirror, "_report_sweep", said.append)
    for _ in range(people_photos_cleanup.SUSPICIOUS + 1):
        _stored(people_r2, kind="avatars")
    assert people_photos_cleanup.delete_unused_people_photos() == 0
    assert people_r2.deleted == []
    assert len(said) == 1


@pytest.mark.parametrize("broken", ["list_objects_v2", "delete_objects"])
def test_cleanup_reports_a_failure_and_never_raises(db, people_r2, monkeypatch, broken):
    said = []
    monkeypatch.setattr(image_mirror, "_report_sweep", said.append)
    _stored(people_r2)
    answers = {"Errors": [{"Key": "k"}]} if broken == "delete_objects" else None
    monkeypatch.setattr(people_r2, broken, lambda **k: answers)
    assert people_photos_cleanup.delete_unused_people_photos() == 0
    assert len(said) == 1


def test_one_photo_that_fails_does_not_stop_the_other(db, web):
    _before(db)
    web["bad"].add(f"{OLD}/u/k/reviews/a.jpg")
    assert people_photos_move.move_people_photos() == (1, 1)


def test_a_photo_replaced_during_the_copy_is_left_alone(db, web, people_r2, monkeypatch):
    user = _before(db)
    monkeypatch.setattr("cloudinary.uploader.destroy", lambda pid, **k: {"result": "ok"})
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
