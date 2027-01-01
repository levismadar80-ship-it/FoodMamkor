"""MEH-4225: a new photo of a business is stored in our own R2 bucket.

Held here: what is written and where, that every failure falls back to
Cloudinary, that a link and a HEIC leave nothing behind there, that nobody can
use another business's photo, and that a deleted photo is off the site at once
and gone for good only after 30 days. The Worker and the sizes the site asks
for: ImageCacheWorker.test.js, cloudinary.test.js.
"""

import io
import json
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest
from conftest import make_producer, make_user
from fastapi import HTTPException
from PIL import Image, ImageCms

from app import cloudinary_utils
from app.models.social_posts import SocialPost
from app.routers import upload
from app.services import image_upload
from app.services import (
    business_photos,
    business_photos_nightly,
    image_mirror,
    image_ownership,
    kashrut_cert_reader,
    social_post_queue,
)

HOST = "https://img.mehamakor.co.il/"
USER = SimpleNamespace(id=7, role="producer", email="a@example.com")
OLD = "https://res.cloudinary.com/dfzpscjks/image/upload/v17/mehamakor/u/ab/cd.jpg"


def _bytes(size=(800, 500), fmt="JPEG", mode="RGB", color=(90, 140, 60), **save):
    out = io.BytesIO()
    Image.new(mode, size, color).save(out, format=fmt, **save)
    return out.getvalue()


@pytest.fixture
def bucket(people_r2, monkeypatch):
    """R2 in memory, and the sizes rendered at once instead of on a thread."""
    monkeypatch.setattr(
        image_mirror, "_executor", SimpleNamespace(submit=lambda f, *a: f(*a))
    )
    return people_r2


@pytest.fixture
def cloudinary_calls(monkeypatch):
    calls = {"upload": [], "destroy": []}
    answer = {"secure_url": OLD, "public_id": "mehamakor/u/ab/cd"}

    def fake_upload(source, **kw):
        calls["upload"].append(kw)
        faces = {"width": 500, "height": 1000, "faces": [[200, 100, 100, 100]]}
        return {**answer, **faces}

    def fake_destroy(pid, **kw):
        calls["destroy"].append(pid)
        return {"result": "ok"}

    monkeypatch.setattr("cloudinary.uploader.upload", fake_upload)
    monkeypatch.setattr("cloudinary.uploader.destroy", fake_destroy)
    monkeypatch.setattr(image_upload, "schedule_mirror", lambda url: None)
    return calls


def _pid(url):
    pid = business_photos.business_photo_id(url)
    assert pid
    return pid


def test_a_photo_and_all_its_sizes_are_in_our_bucket_only(bucket, cloudinary_calls):
    url = image_upload.store_in_own_folder(_bytes((1600, 1000)), USER)
    pid = _pid(url)
    assert pid.startswith(business_photos.folder_of(image_ownership.owner_key(USER.id)))
    sizes = {k.removeprefix(f"{pid}/") for k in bucket.objects if "/" in k[len(pid) :]}
    assert {
        "4x3-w640.webp",
        "16x9-w1920.webp",
        "og.jpg",
        "post.jpg",
        business_photos.DONE,
    } <= sizes
    assert sizes <= set(business_photos.copy_names())
    assert cloudinary_calls == {"upload": [], "destroy": []}
    post = Image.open(io.BytesIO(bucket.objects[f"{pid}/post.jpg"]["Body"]))
    assert (post.format, post.size) == ("JPEG", business_photos.POST_SIZE)


def test_the_kept_photo_is_upright_small_and_has_no_metadata():
    exif = Image.Exif()
    exif[0x0112] = 6  # lying on its side
    exif[0x010F] = "SecretPhone"
    exif.get_ifd(0x8825)[1] = "N"
    body, ext = business_photos.clean_business_photo(_bytes((3000, 1500), exif=exif))
    kept = Image.open(io.BytesIO(body))
    assert (ext, kept.size) == ("jpg", (1000, 2000))
    assert not kept.getexif() and b"SecretPhone" not in body


def test_a_cut_out_logo_stays_see_through_and_an_opaque_png_does_not():
    body, ext = business_photos.clean_business_photo(
        _bytes(fmt="PNG", mode="RGBA", color=(1, 2, 3, 0))
    )
    assert ext == "png"
    assert Image.open(io.BytesIO(body)).getchannel("A").getextrema() == (0, 0)
    opaque = _bytes(fmt="PNG", mode="RGBA", color=(1, 2, 3, 255))
    assert business_photos.clean_business_photo(opaque)[1] == "jpg"


def test_a_colour_profile_is_applied_before_it_is_dropped(monkeypatch):
    seen = []
    real = ImageCms.profileToProfile
    monkeypatch.setattr(
        ImageCms,
        "profileToProfile",
        lambda *a, **k: seen.append(1) or real(*a, **k),
    )
    icc = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    body, _ = business_photos.clean_business_photo(_bytes(icc_profile=icc))
    assert seen and "icc_profile" not in Image.open(io.BytesIO(body)).info


@pytest.mark.parametrize("source", ["https://shop.example/a.jpg", b"HEIC"])
def test_a_link_and_a_heic_pass_through_cloudinary_and_stay_only_with_us(
    bucket, cloudinary_calls, monkeypatch, source
):
    if isinstance(source, bytes):
        monkeypatch.setattr(upload, "_sniff_image_type", lambda head: "heic")
    got = SimpleNamespace(content=_bytes(), raise_for_status=lambda: None)
    monkeypatch.setattr(image_upload.httpx, "get", lambda url, timeout: got)
    _pid(image_upload.store_in_own_folder(source, USER))
    assert cloudinary_calls["destroy"] == ["mehamakor/u/ab/cd"]


@pytest.mark.parametrize("source", ["https://shop.example/a.jpg", None])
def test_when_our_bucket_fails_the_photo_stays_at_cloudinary(
    bucket, cloudinary_calls, monkeypatch, source
):
    def down(**kw):
        raise ConnectionError

    monkeypatch.setattr(bucket, "put_object", down)
    got = SimpleNamespace(content=_bytes(), raise_for_status=lambda: None)
    monkeypatch.setattr(image_upload.httpx, "get", lambda url, timeout: got)
    assert image_upload.store_in_own_folder(source or _bytes(), USER) == OLD
    assert cloudinary_calls["destroy"] == []


def test_a_tall_photo_asks_where_the_faces_are_and_leaves_nothing_there(
    bucket, cloudinary_calls
):
    pid = _pid(image_upload.store_in_own_folder(_bytes((500, 1000)), USER))
    (sent,) = cloudinary_calls["upload"]
    assert (sent["type"], sent["faces"]) == ("private", True)
    assert cloudinary_calls["destroy"] == [sent["public_id"]]
    assert f"{pid}/{business_photos.DONE}" in bucket.objects


def test_without_a_face_answer_the_sizes_show_and_the_night_asks_again(
    bucket, cloudinary_calls, monkeypatch
):
    real = cloudinary_utils.configure_cloudinary
    down = lambda: (_ for _ in ()).throw(image_mirror.NoFaceAnswer("x"))  # noqa: E731
    monkeypatch.setattr(cloudinary_utils, "configure_cloudinary", down)
    pid = _pid(business_photos.keep_photo(_bytes((500, 1000)), "0" * 20))
    assert f"{pid}/4x3-w640.webp" in bucket.objects
    assert f"{pid}/{business_photos.DONE}" not in bucket.objects
    monkeypatch.setattr(cloudinary_utils, "configure_cloudinary", real)
    business_photos_nightly.nightly()
    assert f"{pid}/{business_photos.DONE}" in bucket.objects


def test_only_her_own_photo_and_only_its_exact_address(bucket, cloudinary_calls):
    url = image_upload.store_in_own_folder(_bytes(), USER)
    other = SimpleNamespace(id=8, role="producer", email="b@example.com")
    allowed = image_ownership.is_allowed_new_url
    assert allowed(USER, url)
    assert not allowed(other, url)
    assert not allowed(USER, url, "praise")  # a field for photos of people
    for spelled in (
        url + "?x=1",
        url.replace("https://img.", "https://img%2E"),
        url.replace("/photos/", "/%70hotos/"),
        url.replace("/photos/", "/x/../photos/"),
        url.upper(),
        url.replace("https:", "http:"),
        url.replace(".jpg", "/og.jpg"),
    ):
        assert not allowed(USER, spelled), spelled
        assert business_photos.business_photo_id(spelled) is None, spelled


def test_a_deleted_photo_is_off_the_site_and_waits_thirty_days(
    bucket, cloudinary_calls
):
    url = image_upload.store_in_own_folder(_bytes(), USER)
    pid = _pid(url)
    assert cloudinary_utils.extract_public_id(url) == pid
    assert business_photos.take_down(pid)
    kept = f"deleted/{pid}.jpg"
    assert list(bucket.objects) == [kept]

    bucket.written[kept] -= timedelta(days=29)
    business_photos_nightly.nightly()
    assert list(bucket.objects) == [kept]  # and it was not brought back
    bucket.written[kept] -= timedelta(days=2)
    business_photos_nightly.nightly()
    assert not bucket.objects


def test_a_photo_that_could_not_be_kept_is_not_deleted(
    bucket, cloudinary_calls, monkeypatch
):
    pid = _pid(image_upload.store_in_own_folder(_bytes(), USER))
    before = set(bucket.objects)

    def down(**kw):
        raise ConnectionError

    monkeypatch.setattr(bucket, "copy_object", down)
    assert business_photos.take_down(pid) is False
    assert set(bucket.objects) == before


def test_destroy_image_deletes_one_that_no_row_uses(db, bucket, cloudinary_calls):
    url = image_upload.store_in_own_folder(_bytes(), USER)
    assert cloudinary_utils.destroy_image(url, context="test", db=db)
    assert all(key.startswith("deleted/") for key in bucket.objects)


def test_one_wrong_night_removes_a_bounded_number(bucket, monkeypatch):
    monkeypatch.setattr(business_photos_nightly, "MAX_FORGOTTEN", 2)
    for i in range(3):
        key = f"deleted/{business_photos.PREFIX}{'0' * 20}/{i:032x}.jpg"
        bucket.put_object(Key=key, Body=b"")
        bucket.written[key] -= timedelta(days=31)
    business_photos_nightly.nightly()
    assert len(bucket.objects) == 1


def test_a_failed_night_is_reported_and_never_raises(bucket, monkeypatch):
    def down(**kw):
        raise ConnectionError

    told = []
    monkeypatch.setattr(bucket, "list_objects_v2", down)
    monkeypatch.setattr(image_mirror, "_report_sweep", told.append)
    business_photos_nightly.nightly()
    assert set(told) == {"business photos: ConnectionError"}


NOTES = f"{business_photos.PREFIX}unused.json"


def _nights_later(bucket, days):
    """A night, and another one `days` after it."""
    business_photos_nightly.nightly()
    if NOTES in bucket.objects:
        notes = json.loads(bucket.objects[NOTES]["Body"])
        then = {
            pid: (datetime.fromisoformat(at) - timedelta(days=days)).isoformat()
            for pid, at in notes.items()
        }
        bucket.objects[NOTES]["Body"] = json.dumps(then).encode()
    for key in bucket.written:
        bucket.written[key] -= timedelta(days=days)
    business_photos_nightly.nightly()


def test_a_photo_no_page_uses_goes_after_thirty_days(db, bucket, cloudinary_calls):
    used = image_upload.store_in_own_folder(_bytes(), USER)
    unused = image_upload.store_in_own_folder(_bytes(color=(1, 2, 3)), USER)
    make_user(db).avatar_url = used  # any image column counts
    db.commit()
    _nights_later(bucket, 29)
    assert unused.removeprefix(HOST) in bucket.objects
    _nights_later(bucket, 31)
    assert unused.removeprefix(HOST) not in bucket.objects
    assert f"deleted/{unused.removeprefix(HOST)}" in bucket.objects  # 30 more days
    assert used.removeprefix(HOST) in bucket.objects


def test_a_photo_only_a_queued_post_shows_is_in_use(db, bucket, cloudinary_calls):
    url = image_upload.store_in_own_folder(_bytes(), USER)
    post = url.replace(".jpg", "/post.jpg")
    make_user(db).avatar_url = post
    db.commit()
    _nights_later(bucket, 31)
    cloudinary_utils.destroy_image(url, context="removed from the gallery", db=db)
    assert {url.removeprefix(HOST), post.removeprefix(HOST)} <= set(bucket.objects)


def test_a_photo_deleted_while_its_sizes_are_made_leaves_nothing(
    bucket, cloudinary_calls
):
    pid = _pid(image_upload.store_in_own_folder(_bytes(), USER))
    assert business_photos.take_down(pid)
    business_photos.render_sizes(pid, _bytes())
    assert list(bucket.objects) == [f"deleted/{pid}.jpg"]


def test_the_night_removes_sizes_whose_photo_is_gone(bucket, cloudinary_calls):
    pid = _pid(image_upload.store_in_own_folder(_bytes(), USER))
    kept = image_upload.store_in_own_folder(_bytes(color=(1, 2, 3)), USER)
    bucket.objects.pop(f"{pid}.jpg")
    business_photos_nightly.nightly()
    assert not [key for key in bucket.objects if key.startswith(pid)]
    assert f"{_pid(kept)}/post.jpg" in bucket.objects


def test_a_photo_sent_again_waits_thirty_days_from_then(db, bucket, cloudinary_calls):
    url = image_upload.store_in_own_folder(_bytes(), USER)
    business_photos_nightly.nightly()
    notes = json.loads(bucket.objects[NOTES]["Body"])
    long_ago = (datetime.now(UTC) - timedelta(days=31)).isoformat()
    bucket.objects[NOTES]["Body"] = json.dumps(dict.fromkeys(notes, long_ago)).encode()
    assert image_upload.store_in_own_folder(_bytes(), USER) == url
    bucket.written[url.removeprefix(HOST)] -= timedelta(days=2)
    business_photos_nightly.nightly()
    assert url.removeprefix(HOST) in bucket.objects


@pytest.mark.parametrize("status,stays", [("queued", True), ("cancelled", False)])
def test_a_past_post_does_not_keep_a_deleted_photo(
    db, bucket, cloudinary_calls, status, stays
):
    url = image_upload.store_in_own_folder(_bytes(), USER)
    db.add(
        SocialPost(
            producer_id=make_producer(db).id,
            image_url=url.replace(".jpg", "/post.jpg"),
            caption="x",
            scheduled_for=datetime(2027, 1, 5, 10, tzinfo=UTC),
            consent_at=datetime.now(UTC),
            status=status,
        )
    )
    db.commit()
    cloudinary_utils.destroy_image(url, context="removed from the gallery", db=db)
    assert (url.removeprefix(HOST) in bucket.objects) is stays


def test_a_page_photo_is_not_a_certificate(bucket, cloudinary_calls):
    url = image_upload.store_in_own_folder(_bytes(), USER)
    image_ownership.assert_own_upload(USER, url)
    with pytest.raises(HTTPException):
        image_ownership.assert_own_certificate(USER, url)


def test_when_most_photos_look_unused_none_goes(
    db, bucket, cloudinary_calls, monkeypatch
):
    told = []
    monkeypatch.setattr(image_mirror, "_report_sweep", told.append)
    monkeypatch.setattr(business_photos_nightly, "SUSPICIOUS", 1)
    for shade in (10, 200):
        image_upload.store_in_own_folder(_bytes(color=(shade, 0, 0)), USER)
    _nights_later(bucket, 31)
    assert not [key for key in bucket.objects if key.startswith("deleted/")]
    assert told == ["2 of 2 business photos look unused, kept all"]


def test_a_lost_database_takes_no_photo_down_even_when_there_are_few(
    db, bucket, cloudinary_calls, monkeypatch
):
    told = []
    monkeypatch.setattr(image_mirror, "_report_sweep", told.append)
    urls = [
        image_upload.store_in_own_folder(_bytes(color=(shade, 0, 0)), USER)
        for shade in range(0, 250, 50)
    ]
    make_user(db).avatar_url = urls[0]  # one of five rows is left
    db.commit()
    _nights_later(bucket, 31)
    assert {url.removeprefix(HOST) for url in urls} <= set(bucket.objects)
    assert told == []  # a few trials look the same: in the log, not an alarm


@pytest.mark.parametrize("status", ["draft", "pending", "rejected", "paused"])
def test_a_photo_of_a_business_that_is_not_shown_stays(
    db, bucket, cloudinary_calls, status
):
    kept = image_upload.store_in_own_folder(_bytes(), USER)
    unused = image_upload.store_in_own_folder(_bytes(color=(1, 2, 3)), USER)
    make_producer(db, status=status, images=[kept])
    others = {"people/a/b.jpg", "map/tiles.bin", "o/w640/v1/c.jpg", "zz.txt"}
    for key in others:
        bucket.put_object(Key=key, Body=b"x")
    _nights_later(bucket, 31)
    assert {kept.removeprefix(HOST), *others} <= set(bucket.objects)
    assert unused.removeprefix(HOST) not in bucket.objects


def test_one_night_takes_down_a_bounded_number(
    db, bucket, cloudinary_calls, monkeypatch
):
    monkeypatch.setattr(business_photos_nightly, "MAX_REMOVED", 1)
    urls = [
        image_upload.store_in_own_folder(_bytes(color=(shade, 0, 0)), USER)
        for shade in range(0, 200, 50)
    ]
    make_producer(db, images=urls[:2])
    _nights_later(bucket, 31)
    down = [k for k in bucket.objects if k.startswith("deleted/")]
    assert len(down) == 1


def test_old_photos_are_only_counted(db, bucket, cloudinary_calls, monkeypatch, caplog):
    make_user(db).avatar_url = OLD
    db.commit()
    cloud = "https://res.cloudinary.com/dfzpscjks/image/upload/v1/"
    listed = [OLD, f"{cloud}drafts/shop/a.jpg", f"{cloud}samples/food/x.jpg"]
    monkeypatch.setattr(image_mirror, "_stored_image_urls", lambda: listed)
    monkeypatch.setattr(cloudinary_utils.settings, "cloudinary_cloud_name", "dfzpscjks")
    with caplog.at_level("INFO", logger="app.business_photos"):
        business_photos_nightly.nightly()
    assert "old photos at Cloudinary: 3, unused 1: {'drafts/shop': 1}" in caplog.text
    assert "unused at Cloudinary: drafts/shop/a" in caplog.text
    assert cloudinary_calls["destroy"] == []


def test_the_places_that_read_a_photo_address_know_this_one(bucket, cloudinary_calls):
    url = image_upload.store_in_own_folder(_bytes(), USER)
    pid = _pid(url)
    host = url.removesuffix(f"{pid}.jpg")
    producer = SimpleNamespace(image=url, images=[url])
    assert image_mirror.r2_image_url(url, "1x1", 640) == f"{host}{pid}/1x1-w640.webp"
    assert social_post_queue.post_image_url(producer) == f"{host}{pid}/post.jpg"
    media, body = kashrut_cert_reader.fetch_cert_image(url)
    assert media == "image/jpeg" and body == bucket.objects[f"{pid}.jpg"]["Body"]


def test_the_same_file_twice_is_one_photo_per_owner(bucket, cloudinary_calls):
    body = _bytes()
    first = image_upload.store_in_own_folder(body, USER)
    before = set(bucket.objects)
    assert image_upload.store_in_own_folder(body, USER) == first
    assert set(bucket.objects) == before
    other = SimpleNamespace(id=8, role="producer", email="b@example.com")
    assert image_upload.store_in_own_folder(body, other) != first
    assert image_upload.store_in_own_folder(_bytes(color=(1, 2, 3)), USER) != first


def test_a_photo_just_sent_again_outlives_a_delete_of_its_first_use(
    bucket, cloudinary_calls
):
    """She adds the photo to a second product and deletes the first before she
    saves: no row shows the second use yet."""
    url = image_upload.store_in_own_folder(_bytes(), USER)
    pid = _pid(url)
    key = f"{pid}.jpg"
    image_upload.store_in_own_folder(_bytes(), USER)
    assert business_photos.take_down(pid) and key in bucket.objects
    bucket.written[key] -= timedelta(days=1, minutes=1)
    assert business_photos.take_down(pid) and key not in bucket.objects


def test_a_deleted_photo_sent_again_is_back_with_its_sizes(bucket, cloudinary_calls):
    url = image_upload.store_in_own_folder(_bytes(), USER)
    pid = _pid(url)
    assert business_photos.take_down(pid)
    assert image_upload.store_in_own_folder(_bytes(), USER) == url
    assert {f"{pid}.jpg", f"{pid}/{business_photos.DONE}"} <= set(bucket.objects)
