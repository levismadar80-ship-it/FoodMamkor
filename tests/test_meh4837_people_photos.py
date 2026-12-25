"""MEH-4837: photos of people live in our own R2 bucket and nowhere else.

Held here: which address counts as one, that deleting a photo deletes every
copy, that nobody can use another person's photo, and the nightly move of the
photos stored before (copy, read it back the way a visitor does, only then
change the address). The two upload routes are tested in test_avatar_upload.py
and test_meh3034_review_photos.py.
"""

import io

import pytest
from PIL import Image

from app import cloudinary_utils
from app.models import ProducerReview, ReviewPhoto
from app.services import image_ownership, people_photos, people_photos_move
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
        assert pid.startswith(f"people/{kind}/{image_ownership.owner_key(user.id)}/")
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
    assert people_r2.objects == {}


def test_one_photo_that_fails_does_not_stop_the_other(db, web):
    _before(db)
    web["bad"].add(f"{OLD}/u/k/reviews/a.jpg")
    assert people_photos_move.move_people_photos() == (1, 1)


def test_a_photo_replaced_during_the_copy_is_left_alone(db, web, people_r2, monkeypatch):
    user = _before(db)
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
