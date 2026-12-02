"""MEH-3611 (admin half): the admin create form sets a business's logo.

POST /admin/producers used to drop `logo_url` (ProducerAdminCreate had no such
field), so a draft built by the admin, or by the «הוסף למהמקור» extension, never
had a logo, and only the owner could add one later. 192 of 198 businesses had
none on 02/12/2026.
"""

from __future__ import annotations

from app.models import Producer
from conftest import auth_header, make_category, make_user

_LOGO = "https://res.cloudinary.com/test-cloud/image/upload/v1/mehamakor/u/x/logo.jpg"


def _body(db, **overrides) -> dict:
    cat = make_category(db, name=f"קטגוריה-לוגו-{len(overrides)}")
    base = {
        "name": "מאפיית הלוגו",
        "city": "תל אביב",
        "lat": 32.0853,
        "lng": 34.7818,
        "category_ids": [cat.id],
        "phone": "0501234567",
        "as_draft": True,
    }
    return {**base, **overrides}


def _create(client, db, **overrides):
    admin = make_user(db, role="admin", email=f"logo-create-{len(overrides)}@example.com")
    return client.post("/admin/producers", json=_body(db, **overrides), headers=auth_header(admin))


def test_admin_create_stores_the_logo(client, db):
    resp = _create(client, db, logo_url=_LOGO)

    assert resp.status_code == 201, resp.text
    assert resp.json()["logo_url"] == _LOGO
    row = db.get(Producer, resp.json()["id"])
    assert row.logo_url == _LOGO


def test_admin_create_without_a_logo_stores_null(client, db):
    resp = _create(client, db)

    assert resp.status_code == 201, resp.text
    assert db.get(Producer, resp.json()["id"]).logo_url is None


def test_admin_create_refuses_a_non_image_logo_url(client, db):
    # The owner-photo guard (MEH-1222): a bare filename taken for a host.
    resp = _create(client, db, logo_url="https://bread.jpg")

    assert resp.status_code == 422, resp.text
