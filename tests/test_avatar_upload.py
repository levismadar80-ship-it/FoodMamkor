"""
Tests for POST /upload/avatar (MEH-221, MEH-4837).

Held here: the photo is stored in our own R2 bucket as a 400px square with no
metadata and nowhere else, the photo it replaces is deleted, a failed store
keeps the old photo, and a file we cannot open ourselves is refused.
"""

import io
from unittest.mock import patch

import pytest
from PIL import Image

from conftest import auth_header, make_user
from app.api_errors import detail_text
from app.services import image_ownership, people_photos


def _photo(fmt="JPEG", size=(900, 600), mode="RGB", color=(200, 30, 30)):
    out = io.BytesIO()
    Image.new(mode, size, color).save(out, format=fmt)
    return out.getvalue()


# MEH-1152: ISO-BMFF `ftyp` box (4-byte size + "ftyp" + brand) — iPhone HEIC,
# and the `mif1` still-image brand (also emitted by iOS / Android).
HEIC_HEADER = b"\x00\x00\x00\x18ftypheic" + b"\x00" * 20
HEIF_MIF1_HEADER = b"\x00\x00\x00\x18ftypmif1" + b"\x00" * 20
NOT_IMAGE = b"hello, this is not an image at all"


def _upload(
    client, headers, data=None, filename="photo.jpg", content_type="image/jpeg"
):
    return client.post(
        "/upload/avatar",
        files={
            "file": (
                filename,
                io.BytesIO(_photo() if data is None else data),
                content_type,
            )
        },
        headers=headers,
    )


class TestAvatarUpload:
    def test_dev_without_storage_returns_a_placeholder_and_saves_it(self, client, db):
        user = make_user(db)
        resp = _upload(client, auth_header(user))
        assert resp.status_code == 200
        assert resp.json()["url"].startswith("/placeholder-image.png?avatars=")
        db.refresh(user)
        assert user.avatar_url == resp.json()["url"]

    @pytest.mark.parametrize("fmt", ["JPEG", "PNG", "WEBP", "GIF"])
    def test_stored_in_r2_as_a_400_square_under_her_key(
        self, client, db, people_r2, fmt
    ):
        user = make_user(db)
        with patch("cloudinary.uploader.upload") as to_cloudinary:
            resp = _upload(client, auth_header(user), data=_photo(fmt))
        assert resp.status_code == 200, resp.text
        to_cloudinary.assert_not_called()
        url = resp.json()["url"]
        pid = people_photos.photo_id(url)
        assert pid is not None
        assert pid.startswith(
            f"people/test/avatars/{image_ownership.owner_key(user.id)}/"
        )
        assert list(people_r2.objects) == [f"{pid}.jpg"]
        put = people_r2.objects[f"{pid}.jpg"]
        with Image.open(io.BytesIO(put["Body"])) as img:
            assert (img.format, img.size, len(img.getexif())) == ("JPEG", (400, 400), 0)
        db.refresh(user)
        assert user.avatar_url == url

    def test_a_transparent_photo_gets_a_white_ground(self, client, db, people_r2):
        resp = _upload(
            client,
            auth_header(make_user(db)),
            data=_photo("PNG", mode="RGBA", color=(0, 0, 0, 0)),
        )
        assert resp.status_code == 200, resp.text
        [put] = people_r2.objects.values()
        with Image.open(io.BytesIO(put["Body"])) as img:
            assert min(img.getpixel((200, 200))) > 250

    def test_a_new_photo_deletes_the_one_before(self, client, db, people_r2):
        user = make_user(db)
        first = _upload(client, auth_header(user)).json()["url"]
        second = _upload(client, auth_header(user)).json()["url"]
        assert first != second
        assert people_r2.deleted == [f"{people_photos.photo_id(first)}.jpg"]

    def test_a_failed_store_is_an_error_and_keeps_the_old_photo(
        self, client, db, people_r2
    ):
        user = make_user(db)
        old = _upload(client, auth_header(user)).json()["url"]
        with (
            patch.object(people_r2, "put_object", side_effect=RuntimeError("R2 down")),
            patch("cloudinary.uploader.upload") as to_cloudinary,
        ):
            resp = _upload(client, auth_header(user))
        assert resp.status_code == 500
        to_cloudinary.assert_not_called()
        assert people_r2.deleted == []
        db.refresh(user)
        assert user.avatar_url == old

    def test_no_r2_on_a_server_with_cloudinary_fails_instead_of_falling_back(
        self, client, db, monkeypatch
    ):
        monkeypatch.setattr("app.routers.upload.settings.cloudinary_cloud_name", "demo")
        with patch("cloudinary.uploader.upload") as to_cloudinary:
            resp = _upload(client, auth_header(make_user(db)))
        assert resp.status_code == 500
        to_cloudinary.assert_not_called()

    @pytest.mark.parametrize(
        "data", [HEIC_HEADER, HEIF_MIF1_HEADER, b"\xff\xd8\xff\xe0" + b"\x00" * 20]
    )
    def test_a_file_we_cannot_open_is_refused(self, client, db, people_r2, data):
        resp = _upload(client, auth_header(make_user(db)), data=data)
        assert resp.status_code == 400
        assert resp.json()["detail"]["code"] == "person_photo_format"
        assert people_r2.objects == {}

    def test_non_image_rejected_400(self, client, db):
        user = make_user(db)
        resp = _upload(
            client,
            auth_header(user),
            data=NOT_IMAGE,
            filename="evil.txt",
            content_type="text/plain",
        )
        assert resp.status_code == 400
        assert "JPG" in detail_text(resp.json()["detail"]) or "PNG" in detail_text(
            resp.json()["detail"]
        )

    def test_empty_file_rejected_400(self, client, db):
        user = make_user(db)
        resp = _upload(client, auth_header(user), data=b"", filename="empty.jpg")
        assert resp.status_code == 400

    def test_unauthenticated_rejected_401(self, client):
        resp = _upload(client, headers={})
        assert resp.status_code == 401
