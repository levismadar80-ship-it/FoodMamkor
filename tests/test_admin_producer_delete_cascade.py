"""MEH-4224: what DELETE /admin/producers/{id} does to Cloudinary.

The business's own images (gallery, product images, story card, logo) are
KEPT: the database rows come back from the daily R2 backup, the images have
no backup, so destroying them made a mistaken delete unrecoverable. The
owner photo is personal data (MEH-1335) and is still destroyed, after the
commit, with the default reject list (mehamakor/owner/* is not reserved).

Before MEH-4224 this file asserted the opposite for the story card (MEH-510).

Pattern: monkeypatch `app.cloudinary_utils.destroy_image` to a recorder.
admin.py imports destroy_image lazily inside the handler, so patching the
source-module attribute is what the lazy import resolves.
"""

from tests.conftest import auth_header, make_producer, make_user
from app.models import Product

_BASE = "https://res.cloudinary.com/mehamakor/image/upload/v1/mehamakor/"
_STORY_CARD_URL = _BASE + "producers/abc-uuid/story-card.jpg"
_GALLERY_URLS = [_BASE + "gallery/one.jpg", _BASE + "gallery/two.jpg"]
_PRODUCT_URL = _BASE + "products/p1.jpg"
_LOGO_URL = _BASE + "logos/logo.png"
_OWNER_PHOTO_URL = _BASE + "owner/owner_abc-uuid.jpg"


def _record_destroys(monkeypatch) -> list[dict]:
    calls: list[dict] = []

    def fake_destroy(url, bypass_reserved=False, context="", db=None):
        calls.append({"url": url, "bypass_reserved": bypass_reserved})
        return True

    from app import cloudinary_utils

    monkeypatch.setattr(cloudinary_utils, "destroy_image", fake_destroy)
    return calls


def test_admin_delete_keeps_every_business_image(client, db, monkeypatch):
    admin = make_user(db, role="admin")
    producer = make_producer(db)
    producer.images = list(_GALLERY_URLS)
    producer.story_card_url = _STORY_CARD_URL
    producer.logo_url = _LOGO_URL
    producer.owner_photo_url = _OWNER_PHOTO_URL
    db.add(Product(producer_id=producer.id, name="לחם שאור", image_url=_PRODUCT_URL))
    db.commit()
    producer_id = str(producer.id)

    calls = _record_destroys(monkeypatch)
    resp = client.delete(f"/admin/producers/{producer_id}", headers=auth_header(admin))

    assert resp.status_code == 200
    assert resp.json() == {"detail": "Producer deleted"}
    destroyed = [c["url"] for c in calls]
    kept = [*_GALLERY_URLS, _PRODUCT_URL, _STORY_CARD_URL, _LOGO_URL]
    assert not set(destroyed) & set(kept), f"business images destroyed: {destroyed}"
    assert destroyed == [_OWNER_PHOTO_URL]


def test_admin_delete_destroys_owner_photo_without_bypass(client, db, monkeypatch):
    admin = make_user(db, role="admin")
    producer = make_producer(db)
    producer.owner_photo_url = _OWNER_PHOTO_URL
    db.commit()
    producer_id = str(producer.id)

    calls = _record_destroys(monkeypatch)
    resp = client.delete(f"/admin/producers/{producer_id}", headers=auth_header(admin))

    assert resp.status_code == 200
    assert calls == [{"url": _OWNER_PHOTO_URL, "bypass_reserved": False}]
