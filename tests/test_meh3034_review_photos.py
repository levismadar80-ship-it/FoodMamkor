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

from PIL import Image

from conftest import auth_header, make_producer, make_user
from app.models.models import ProducerReview, ProducerWhatsAppClick, ReviewPhoto
from app.services import image_ownership, review_photos

BODY = "הלחם עדיין היה חם כשאספתי, נחזור."


def _photo_url(user, folder="reviews"):
    key = image_ownership.owner_key(user.id)
    sub = f"{folder}/" if folder else ""
    return f"https://res.cloudinary.com/demo/image/upload/v1/mehamakor/u/{key}/{sub}{uuid.uuid4().hex}.jpg"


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
    cleaned = review_photos.strip_metadata(raw)
    assert cleaned is not None
    with Image.open(io.BytesIO(cleaned)) as after:
        assert len(after.getexif()) == 0
        assert "exif" not in after.info
        assert after.size == (20, 40)  # turned upright, not left sideways


def test_strip_metadata_returns_none_for_heic():
    # A HEIC header passes the sniff; Pillow cannot open it, Cloudinary
    # transcodes it instead (upload.py format="jpg").
    heic = b"\x00\x00\x00\x18ftypheic" + b"\x00" * 64
    assert review_photos.strip_metadata(heic) is None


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


def test_upload_rejected_by_ai_stores_nothing(client, db, monkeypatch):
    from app.routers import upload

    stored = []

    async def _store(contents, user):
        stored.append(contents)
        return "https://example.invalid/x.jpg"

    monkeypatch.setattr(upload, "_store_review_photo", _store)
    monkeypatch.setattr(review_photos, "moderate_photo", lambda *a: "REJECTED")
    user = make_user(db, email="up1@example.com")
    r = _upload(client, user)
    assert r.status_code == 422, r.text
    assert r.json()["detail"]["code"] == "review_photo_rejected"
    assert stored == []


def test_upload_fail_open_stores_cleaned_jpeg(client, db, monkeypatch):
    from app.routers import upload

    stored = []

    async def _store(contents, user):
        stored.append(contents)
        return "https://example.invalid/x.jpg"

    monkeypatch.setattr(upload, "_store_review_photo", _store)
    monkeypatch.setattr(review_photos, "moderate_photo", lambda *a: None)
    user = make_user(db, email="up2@example.com")
    r = _upload(client, user)
    assert r.status_code == 200, r.text
    assert len(stored) == 1 and stored[0][:3] == b"\xff\xd8\xff"  # re-encoded JPEG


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


def test_photo_outside_reviews_folder_is_refused_and_text_not_saved(client, db):
    # Her own upload, but through /upload/image: never cleaned, never checked.
    author, producer = _reviewer(db, email="other-folder@example.com")
    r = _post(client, producer, author, photo_urls=[_photo_url(author, folder="")])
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
