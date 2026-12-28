"""MEH-3034 — photos on a customer review.

What is held here:
- the upload cleans a photo: no EXIF, no GPS, and the pixels turned upright;
- the AI check runs before the photo is stored: REJECTED stores nothing,
  no verdict (fail-open) stores it;
- a review accepts only the author's own review uploads, at most 3, and a
  refused photo leaves the text unsaved;
- the admin hides one photo, the review stays, and an author edit cannot
  bring the hidden photo back.
"""

import io
import uuid

import pytest
from PIL import Image

from conftest import auth_header, make_producer, make_user
from app.models.models import ProducerReview, ProducerWhatsAppClick, ReviewPhoto
from app.services import (
    image_ownership,
    people_photos,
    review_photos,
)

BODY = "הלחם עדיין היה חם כשאספתי, נחזור."


def _photo_url(user, kind="reviews"):
    return people_photos.url_of(
        people_photos.new_id(kind, image_ownership.owner_key(user.id))
    )


def _old_photo(client, db, producer, author):
    """A photo from before MEH-4837: its row still has a Cloudinary address."""
    key = image_ownership.owner_key(author.id)
    url = f"https://res.cloudinary.com/demo/image/upload/v1/mehamakor/u/{key}/reviews/{uuid.uuid4().hex}.jpg"
    _post(client, producer, author, photo_urls=[_photo_url(author)])
    db.query(ReviewPhoto).update({"url": url})
    db.commit()
    return url


def _reviewer(db, email="photos@example.com"):
    author = make_user(db, email=email)
    producer = make_producer(db)
    db.add(ProducerWhatsAppClick(producer_id=producer.id, user_id=author.id))
    db.commit()
    return author, producer


def _post(client, producer, author, **extra):
    return client.post(
        f"/producers/{producer.id}/reviews",
        json={"stars": 5, "body": BODY, **extra},
        headers=auth_header(author),
    )


# --- cleaning -------------------------------------------------------------


def _jpeg_with_gps_and_rotation() -> bytes:
    img = Image.new("RGB", (40, 20), (200, 30, 30))  # wide
    exif = Image.Exif()
    exif[0x0112] = 6  # Orientation: rotate 90 CW to display
    exif[0x010F] = "PhoneMaker"  # Make
    gps = {1: "N", 2: (32.0, 4.0, 0.0), 3: "E", 4: (34.0, 46.0, 0.0)}
    exif[0x8825] = gps  # GPSInfo
    out = io.BytesIO()
    img.save(out, format="JPEG", exif=exif.tobytes())
    return out.getvalue()


def test_strip_metadata_drops_exif_and_gps_and_keeps_orientation():
    raw = _jpeg_with_gps_and_rotation()
    with Image.open(io.BytesIO(raw)) as before:  # control: the fixture HAS them
        assert before.getexif().get(0x8825) is not None
        assert before.getexif().get(0x010F) == "PhoneMaker"
    cleaned = review_photos.strip_metadata(raw, "jpeg")
    assert cleaned is not None
    with Image.open(io.BytesIO(cleaned)) as after:
        assert len(after.getexif()) == 0
        assert "exif" not in after.info
        assert after.size == (20, 40)  # turned upright, not left sideways


def test_strip_metadata_returns_none_for_heic():
    # A HEIC header passes the sniff; Pillow cannot open it; the caller
    # decides (a photo of a person is refused, MEH-4837).
    heic = b"\x00\x00\x00\x18ftypheic" + b"\x00" * 64
    assert review_photos.strip_metadata(heic, "heic") is None


def test_a_broken_non_heic_file_is_unreadable_not_sent_to_cloudinary():
    # Only a sniffed HEIC takes the Cloudinary path; a PNG header with
    # garbage after it is refused (400), never stored uncleaned.
    broken = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
    try:
        review_photos.strip_metadata(broken, "png")
    except review_photos.Unreadable:
        return
    raise AssertionError("a broken PNG was not refused")


def test_too_many_pixels_is_refused_before_decoding():
    out = io.BytesIO()
    Image.new("1", (6000, 5000)).save(out, format="PNG")  # 30MP, tiny file
    try:
        review_photos.strip_metadata(out.getvalue(), "png")
    except review_photos.Unreadable:
        return
    raise AssertionError("a 30MP image was decoded")


# --- upload route ---------------------------------------------------------


def _png() -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (30, 30), (10, 120, 60)).save(out, format="PNG")
    return out.getvalue()


def _upload(client, user):
    return client.post(
        "/upload/review-photo",
        files={"file": ("p.png", _png(), "image/png")},
        headers=auth_header(user),
    )


def test_upload_rejected_by_ai_stores_nothing(client, db, monkeypatch, people_r2):
    monkeypatch.setattr(review_photos, "moderate_photo", lambda *a: "REJECTED")
    r = _upload(client, make_user(db, email="up1@example.com"))
    assert r.status_code == 422, r.text
    assert r.json()["detail"]["code"] == "review_photo_rejected"
    assert people_r2.objects == {}


def test_upload_fail_open_stores_a_clean_photo_and_its_small_copy(
    client, db, monkeypatch, people_r2
):
    monkeypatch.setattr(review_photos, "moderate_photo", lambda *a: None)
    user = make_user(db, email="up2@example.com")
    big = io.BytesIO()
    Image.new("RGB", (900, 600), (10, 120, 60)).save(big, format="PNG")
    r = client.post(
        "/upload/review-photo",
        files={"file": ("p.png", big.getvalue(), "image/png")},
        headers=auth_header(user),
    )
    assert r.status_code == 200, r.text
    pid = people_photos.photo_id(r.json()["url"])
    assert pid is not None
    assert pid.startswith(f"people/test/reviews/{image_ownership.owner_key(user.id)}/")
    # The photo itself last: nothing answers under its address before all is in.
    assert list(people_r2.objects) == [f"{pid}-320.jpg", f"{pid}.jpg"]
    sizes = [Image.open(io.BytesIO(p["Body"])).size for p in people_r2.objects.values()]
    assert sizes == [(320, 213), (900, 600)]
    assert {p["CacheControl"] for p in people_r2.objects.values()} == {
        "public, max-age=86400"
    }


def test_a_heic_is_refused_and_never_leaves_our_server(
    client, db, monkeypatch, people_r2
):
    asked = []
    monkeypatch.setattr(review_photos, "moderate_photo", lambda *a: asked.append(a))
    monkeypatch.setattr("app.routers.upload.settings.cloudinary_cloud_name", "demo")
    monkeypatch.setattr("cloudinary.uploader.upload", lambda *a, **k: asked.append(a))
    heic = b"\x00\x00\x00\x18ftypheic" + b"\x00" * 64
    r = client.post(
        "/upload/review-photo",
        files={"file": ("p.heic", heic, "image/heic")},
        headers=auth_header(make_user(db, email="heic1@example.com")),
    )
    assert r.status_code == 400, r.text
    assert r.json()["detail"]["code"] == "person_photo_format"
    assert asked == [] and people_r2.objects == {}


def test_upload_requires_login(client):
    r = client.post(
        "/upload/review-photo", files={"file": ("p.png", _png(), "image/png")}
    )
    assert r.status_code == 401


# --- attaching to a review ------------------------------------------------


def test_review_with_own_photos_shows_them_in_order(client, db):
    author, producer = _reviewer(db)
    urls = [_photo_url(author), _photo_url(author)]
    r = _post(client, producer, author, photo_urls=urls)
    assert r.status_code == 201, r.text
    assert r.json()["photos"] == urls
    public = client.get(f"/producers/{producer.id}/reviews").json()["reviews"]
    assert public[0]["photos"] == urls


def test_a_photo_that_is_not_a_review_upload_is_refused_and_text_not_saved(client, db):
    # Her own upload, but through /upload/image: never cleaned, never checked.
    author, producer = _reviewer(db, email="other-folder@example.com")
    r = _post(client, producer, author, photo_urls=[_photo_url(author, "avatars")])
    assert r.status_code == 403, r.text
    assert db.query(ProducerReview).filter_by(user_id=author.id).count() == 0


def test_someone_elses_photo_is_refused(client, db):
    author, producer = _reviewer(db, email="a3@example.com")
    stranger = make_user(db, email="stranger@example.com")
    r = _post(client, producer, author, photo_urls=[_photo_url(stranger)])
    assert r.status_code == 403, r.text


def test_four_photos_is_422(client, db):
    author, producer = _reviewer(db, email="a4@example.com")
    r = _post(
        client, producer, author, photo_urls=[_photo_url(author) for _ in range(4)]
    )
    assert r.status_code == 422, r.text


def test_edit_without_photo_urls_keeps_photos_and_empty_list_removes(client, db):
    author, producer = _reviewer(db, email="a5@example.com")
    url = _photo_url(author)
    _post(client, producer, author, photo_urls=[url])
    r = _post(client, producer, author)  # an old client: no photo_urls key
    assert r.json()["photos"] == [url]
    r = _post(client, producer, author, photo_urls=[])
    assert r.json()["photos"] == []
    assert db.query(ReviewPhoto).count() == 0


def test_admin_hides_one_photo_and_author_cannot_bring_it_back(client, db):
    author, producer = _reviewer(db, email="a6@example.com")
    first, second = _photo_url(author), _photo_url(author)
    _post(client, producer, author, photo_urls=[first, second])
    photo = db.query(ReviewPhoto).filter_by(url=first).one()
    admin = make_user(db, role="admin", email="admin-photos@example.com")

    r = client.put(f"/admin/review-photos/{photo.id}/hide", headers=auth_header(admin))
    assert r.status_code == 200, r.text
    public = client.get(f"/producers/{producer.id}/reviews").json()["reviews"]
    assert public[0]["photos"] == [second]  # the review itself stays up

    # The author re-sends the hidden URL in an edit: it does not come back.
    r = _post(client, producer, author, photo_urls=[first, second])
    assert r.status_code == 201, r.text
    assert r.json()["photos"] == [second]
    assert db.query(ReviewPhoto).filter_by(url=first, is_hidden=True).count() == 1

    listed = client.get("/admin/reviews", headers=auth_header(admin)).json()
    mine = next(x for x in listed if x["producer_id"] == str(producer.id))
    assert {(p["url"], p["is_hidden"]) for p in mine["photos"]} == {
        (first, True),
        (second, False),
    }

    r = client.put(
        f"/admin/review-photos/{photo.id}/unhide", headers=auth_header(admin)
    )
    assert r.status_code == 200, r.text
    public = client.get(f"/producers/{producer.id}/reviews").json()["reviews"]
    assert first in public[0]["photos"]


def test_photo_hide_requires_admin(client, db):
    author, producer = _reviewer(db, email="a7@example.com")
    _post(client, producer, author, photo_urls=[_photo_url(author)])
    photo = db.query(ReviewPhoto).one()
    r = client.put(f"/admin/review-photos/{photo.id}/hide", headers=auth_header(author))
    assert r.status_code == 403, r.text


def test_deleting_the_review_deletes_its_photos(client, db):
    author, producer = _reviewer(db, email="a8@example.com")
    _post(client, producer, author, photo_urls=[_photo_url(author)])
    review = db.query(ProducerReview).filter_by(user_id=author.id).one()
    r = client.delete(f"/reviews/{review.id}", headers=auth_header(author))
    assert r.status_code == 200, r.text
    assert db.query(ReviewPhoto).count() == 0


def _hide(client, db, url):
    photo = db.query(ReviewPhoto).filter_by(url=url).one()
    admin = make_user(db, role="admin", email=f"adm-{uuid.uuid4().hex[:6]}@example.com")
    r = client.put(f"/admin/review-photos/{photo.id}/hide", headers=auth_header(admin))
    assert r.status_code == 200, r.text
    return admin


def test_hidden_photo_does_not_come_back_under_another_url_spelling(client, db):
    author, producer = _reviewer(db, email="spell@example.com")
    url = _old_photo(client, db, producer, author)
    _hide(client, db, url)
    # Same asset: another version segment and another extension.
    respelled = url.replace("/v1/", "/v2/").replace(".jpg", ".png")
    assert respelled != url
    r = _post(client, producer, author, photo_urls=[respelled])
    assert r.status_code == 201, r.text
    assert r.json()["photos"] == []


def test_hidden_photo_cannot_go_on_her_review_of_another_business(client, db):
    author, producer = _reviewer(db, email="cross@example.com")
    url = _photo_url(author)
    _post(client, producer, author, photo_urls=[url])
    _hide(client, db, url)
    other = make_producer(db)
    db.add(ProducerWhatsAppClick(producer_id=other.id, user_id=author.id))
    db.commit()
    r = _post(client, other, author, photo_urls=[url])
    assert r.status_code == 201, r.text
    assert r.json()["photos"] == []


def test_a_hidden_photo_does_not_take_one_of_her_three_places(client, db):
    author, producer = _reviewer(db, email="slots@example.com")
    urls = [_photo_url(author) for _ in range(3)]
    _post(client, producer, author, photo_urls=urls)
    _hide(client, db, urls[0])
    fresh = [urls[1], urls[2], _photo_url(author)]
    r = _post(client, producer, author, photo_urls=fresh)
    assert r.status_code == 201, r.text
    assert r.json()["photos"] == fresh  # all three, none dropped


def test_author_cannot_delete_a_review_with_a_hidden_photo(client, db):
    author, producer = _reviewer(db, email="nodel@example.com")
    url = _photo_url(author)
    _post(client, producer, author, photo_urls=[url])
    admin = _hide(client, db, url)
    review = db.query(ProducerReview).filter_by(user_id=author.id).one()
    r = client.delete(f"/reviews/{review.id}", headers=auth_header(author))
    assert r.status_code == 404, r.text
    r = client.delete(f"/reviews/{review.id}", headers=auth_header(admin))
    assert r.status_code == 200, r.text


def test_removed_and_deleted_photos_are_freed_after_the_commit(client, db, monkeypatch):
    from app.routers import reviews

    freed = []
    monkeypatch.setattr(
        reviews,
        "destroy_removed_images",
        lambda old, new, **k: freed.extend(u for u in old if u not in new),
    )
    monkeypatch.setattr(reviews, "destroy_image", lambda url, **k: freed.append(url))
    author, producer = _reviewer(db, email="free@example.com")
    first, second = _photo_url(author), _photo_url(author)
    _post(client, producer, author, photo_urls=[first, second])
    _post(client, producer, author, photo_urls=[second])
    assert freed == [first]
    review = db.query(ProducerReview).filter_by(user_id=author.id).one()
    client.delete(f"/reviews/{review.id}", headers=auth_header(author))
    assert freed == [first, second]


def test_photo_change_on_a_hidden_review_is_stamped_for_the_admin(client, db):
    author, producer = _reviewer(db, email="stamp@example.com")
    _post(client, producer, author, photo_urls=[_photo_url(author)])
    review = db.query(ProducerReview).filter_by(user_id=author.id).one()
    review.is_hidden = True
    db.commit()
    _post(client, producer, author, photo_urls=[_photo_url(author)])
    db.refresh(review)
    assert review.edited_after_hidden_at is not None


def test_account_deletion_frees_her_review_photos(client, db):
    from app.services.user_deletion import _capture_image_urls

    author, producer = _reviewer(db, email="gone@example.com")
    url = _photo_url(author)
    _post(client, producer, author, photo_urls=[url])
    captured, _ = _capture_image_urls(db, author, None)
    assert url in captured


# --- round 2 ----------------------------------------------------------------


def test_jpeg_and_gif_comments_do_not_survive():
    secret = b"Owner: Dana 052-0000000"
    for fmt in ("JPEG", "GIF"):
        out = io.BytesIO()
        Image.new("RGB", (20, 20), (1, 2, 3)).save(out, format=fmt, comment=secret)
        raw = out.getvalue()
        assert secret in raw  # control: the fixture carries it
        cleaned = review_photos.strip_metadata(raw, fmt.lower())
        assert cleaned is not None and secret not in cleaned, fmt


def test_a_corrupt_exif_block_keeps_the_photo():
    from PIL import ImageOps

    raw = _jpeg_with_gps_and_rotation()
    real = ImageOps.exif_transpose

    def broken(img, **k):
        raise SyntaxError("bad exif")

    ImageOps.exif_transpose = broken
    try:
        assert review_photos.strip_metadata(raw, "jpeg") is not None
    finally:
        ImageOps.exif_transpose = real


class _Msg:
    def __init__(self, text="", stop="end_turn"):
        self.stop_reason = stop
        self.content = [type("B", (), {"type": "text", "text": text})()] if text else []


class _Client:
    def __init__(self, msg=None, exc=None):
        self.sent = []
        self._msg, self._exc = msg, exc
        self.messages = self

    def create(self, **kw):
        self.sent.append(kw)
        if self._exc:
            raise self._exc
        return self._msg


def test_moderate_photo_reads_every_answer_shape():
    jpeg = b"\xff\xd8\xff" + b"0" * 10
    ok = _Client(_Msg('```json\n{"status": "rejected", "reason": "x"}\n```'))
    assert review_photos.moderate_photo(ok, jpeg) == "REJECTED"
    image = ok.sent[0]["messages"][0]["content"][0]
    assert image["source"]["type"] == "base64"
    assert (
        review_photos.moderate_photo(_Client(_Msg(stop="refusal")), jpeg) == "REJECTED"
    )
    assert (
        review_photos.moderate_photo(_Client(_Msg('{"status": "maybe"}')), jpeg) is None
    )
    assert review_photos.moderate_photo(_Client(exc=RuntimeError("down")), jpeg) is None
    assert review_photos.moderate_photo(None, jpeg) is None


def test_a_review_takes_her_own_r2_photo_and_nobody_elses(client, db):
    author, producer = _reviewer(db, email="r2own@example.com")
    other = make_user(db, email="r2other@example.com")
    for bad in (
        _photo_url(other),
        _photo_url(author, "avatars"),  # not checked by the AI
        _photo_url(author) + "?x=1",
        _photo_url(author).replace(".jpg", "-320.jpg"),
        _photo_url(author).replace("img.", "IMG."),
        _photo_url(author).replace(
            people_photos.url_of("x")[:-5], "https://a.example/"
        ),
        # Her own upload from before: a hidden photo that moved must not
        # come back under its old address.
        "https://res.cloudinary.com/demo/image/upload/v1/mehamakor/u/"
        f"{image_ownership.owner_key(author.id)}/reviews/{'a' * 32}.jpg",
    ):
        r = _post(client, producer, author, photo_urls=[bad])
        assert r.status_code in (403, 422), (bad, r.text)
    mine = _photo_url(author)
    r = _post(client, producer, author, photo_urls=[mine])
    assert r.status_code in (200, 201), r.text
    assert [p.url for p in db.query(ReviewPhoto).all()] == [mine]


def test_a_removed_r2_photo_is_deleted_with_its_small_copy(client, db, people_r2):
    author, producer = _reviewer(db, email="r2gone@example.com")
    url = _photo_url(author)
    _post(client, producer, author, photo_urls=[url])
    r = _post(client, producer, author, photo_urls=[])
    assert r.status_code in (200, 201), r.text
    pid = people_photos.photo_id(url)
    assert people_r2.deleted == [f"{pid}.jpg", f"{pid}-320.jpg"]


def test_hiding_a_photo_hides_it_on_her_other_review_too(client, db):
    author, producer = _reviewer(db, email="both@example.com")
    other = make_producer(db)
    db.add(ProducerWhatsAppClick(producer_id=other.id, user_id=author.id))
    db.commit()
    url = _photo_url(author)
    _post(client, producer, author, photo_urls=[url])
    _post(client, other, author, photo_urls=[url])
    first = (
        db.query(ReviewPhoto)
        .join(ProducerReview)
        .filter(ProducerReview.producer_id == producer.id)
        .one()
    )
    admin = make_user(db, role="admin", email="adm-both@example.com")
    r = client.put(f"/admin/review-photos/{first.id}/hide", headers=auth_header(admin))
    assert r.status_code == 200, r.text
    public = client.get(f"/producers/{other.id}/reviews").json()["reviews"]
    assert public[0]["photos"] == []


def test_unhide_refuses_a_fourth_visible_photo(client, db):
    author, producer = _reviewer(db, email="full@example.com")
    urls = [_photo_url(author) for _ in range(3)]
    _post(client, producer, author, photo_urls=urls)
    admin = _hide(client, db, urls[0])
    _post(client, producer, author, photo_urls=[urls[1], urls[2], _photo_url(author)])
    hidden = db.query(ReviewPhoto).filter_by(url=urls[0]).one()
    r = client.put(
        f"/admin/review-photos/{hidden.id}/unhide", headers=auth_header(admin)
    )
    assert r.status_code == 409, r.text
    assert r.json()["detail"]["code"] == "review_photo_unhide_full"
    public = client.get(f"/producers/{producer.id}/reviews").json()["reviews"]
    assert len(public[0]["photos"]) == 3


def test_deleting_the_business_frees_its_customers_review_photos(
    client, db, monkeypatch
):
    from app import cloudinary_utils

    freed = []
    monkeypatch.setattr(
        cloudinary_utils, "destroy_image", lambda url, **k: freed.append(url) or True
    )
    author, producer = _reviewer(db, email="biz-gone@example.com")
    url = _photo_url(author)
    _post(client, producer, author, photo_urls=[url])
    admin = make_user(db, role="admin", email="adm-biz@example.com")
    r = client.delete(f"/admin/producers/{producer.id}", headers=auth_header(admin))
    assert r.status_code == 200, r.text
    assert url in freed


def test_a_kept_photo_is_stored_under_our_url_not_the_one_sent(client, db):
    # Same asset id, but another cloud, or a transformation segment that
    # could overlay any other asset: the stored URL must stay ours.
    author, producer = _reviewer(db, email="swap@example.com")
    url = _old_photo(client, db, producer, author)
    foreign = url.replace("/demo/", "/attacker-cloud/")
    overlay = url.replace("/upload/", "/upload/l_mehamakor:other,w_1600/")
    for sent in (foreign, overlay):
        assert sent != url
        r = _post(client, producer, author, photo_urls=[sent])
        assert r.status_code == 201, r.text
        assert r.json()["photos"] == [url]
    assert db.query(ReviewPhoto).one().url == url


def test_only_the_four_sniffed_decoders_open_an_upload():
    # A TIFF (or EPS, FlashPix, JPEG 2000) never reaches its Pillow decoder,
    # whatever the caller was told it is.
    out = io.BytesIO()
    Image.new("RGB", (10, 10)).save(out, format="TIFF")
    try:
        review_photos.strip_metadata(out.getvalue(), "png")
    except review_photos.Unreadable:
        return
    raise AssertionError("a TIFF was decoded")
