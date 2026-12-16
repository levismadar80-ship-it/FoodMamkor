"""MEH-4271 — customer-praise screenshots a business uploads.

What must hold: only an admin-approved screenshot is ever public; the owner
reaches only her own business's screenshots; the cap refuses in Hebrew; the
upload checks magic bytes; nothing here touches the rating or the reviews.
Bodies are schema-valid in every guard test (Regression rule 6).
"""

import io
import uuid

from app import limits
from app.models import Producer
from tests.conftest import auth_header, make_producer, make_user

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


def _owner(db):
    producer = make_producer(db)
    user = make_user(db, role="producer", email=f"t{uuid.uuid4().hex[:8]}@example.com")
    user.producer_id = producer.id
    user.is_producer = True
    db.commit()
    db.refresh(user)
    return user, producer


def _admin(db):
    return make_user(db, role="admin", email=f"a{uuid.uuid4().hex[:8]}@example.com")


def _upload(client, user, data=PNG, name="shot.png"):
    return client.post(
        "/producers/me/testimonials",
        files={"file": (name, io.BytesIO(data), "image/png")},
        headers=auth_header(user),
    )


def _public(client, producer):
    r = client.get(f"/producers/{producer.id}")
    assert r.status_code == 200, r.text
    return r.json()


def _set(client, admin, producer, tid, status):
    return client.put(
        f"/admin/producers/{producer.id}/testimonials/{tid}",
        json={"status": status},
        headers=auth_header(admin),
    )


# --- 0 / 1 / many on the public payload ---------------------------------------


def test_zero_screenshots_public_payload_is_empty_list(client, db):
    _, producer = _owner(db)
    assert _public(client, producer)["testimonial_images"] == []


def test_upload_is_pending_and_not_public_until_approved(client, db):
    user, producer = _owner(db)
    r = _upload(client, user)
    assert r.status_code == 201, r.text
    item = r.json()
    assert item["status"] == "pending"
    assert _public(client, producer)["testimonial_images"] == []

    admin = _admin(db)
    assert _set(client, admin, producer, item["id"], "approved").status_code == 200
    assert _public(client, producer)["testimonial_images"] == [item["url"]]


def test_many_public_shows_only_approved_in_upload_order(client, db):
    user, producer = _owner(db)
    admin = _admin(db)
    ids = [_upload(client, user).json() for _ in range(3)]
    _set(client, admin, producer, ids[0]["id"], "approved")
    _set(client, admin, producer, ids[1]["id"], "rejected")
    _set(client, admin, producer, ids[2]["id"], "approved")
    assert _public(client, producer)["testimonial_images"] == [
        ids[0]["url"],
        ids[2]["url"],
    ]
    mine = client.get("/producers/me/testimonials", headers=auth_header(user)).json()
    assert [m["status"] for m in mine] == ["approved", "rejected", "approved"]


def test_rating_and_review_count_untouched(client, db):
    user, producer = _owner(db)
    admin = _admin(db)
    before = _public(client, producer)
    tid = _upload(client, user).json()["id"]
    _set(client, admin, producer, tid, "approved")
    after = _public(client, producer)
    assert after["avg_rating"] == before["avg_rating"]
    assert after["reviews_count"] == before["reviews_count"]


# --- guards -------------------------------------------------------------------


def test_upload_refuses_non_image_by_magic_bytes(client, db):
    user, producer = _owner(db)
    r = _upload(client, user, data=b"<html>not an image</html>" * 4, name="x.png")
    assert r.status_code == 400
    db.refresh(producer)
    assert not producer.testimonial_images


def test_cap_refuses_in_hebrew_and_delete_frees_a_slot(client, db):
    user, producer = _owner(db)
    for _ in range(limits.MAX_TESTIMONIAL_IMAGES):
        assert _upload(client, user).status_code == 201
    r = _upload(client, user)
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "testimonial_cap"
    assert "צילומי" in r.json()["detail"]["message"]

    first = client.get("/producers/me/testimonials", headers=auth_header(user)).json()[
        0
    ]
    d = client.delete(
        f"/producers/me/testimonials/{first['id']}", headers=auth_header(user)
    )
    assert d.status_code == 204
    assert _upload(client, user).status_code == 201


def test_owner_cannot_delete_another_business_screenshot(client, db):
    user_a, _ = _owner(db)
    user_b, producer_b = _owner(db)
    tid = _upload(client, user_b).json()["id"]
    r = client.delete(f"/producers/me/testimonials/{tid}", headers=auth_header(user_a))
    assert r.status_code == 404
    db.refresh(producer_b)
    assert len(producer_b.testimonial_images) == 1


def test_owner_cannot_approve_her_own(client, db):
    user, producer = _owner(db)
    tid = _upload(client, user).json()["id"]
    r = _set(client, user, producer, tid, "approved")
    assert r.status_code == 403
    assert _public(client, producer)["testimonial_images"] == []


def test_consumer_cannot_upload(client, db):
    consumer = make_user(
        db, role="consumer", email=f"c{uuid.uuid4().hex[:8]}@example.com"
    )
    assert _upload(client, consumer).status_code == 403


def test_admin_status_must_be_approved_or_rejected(client, db):
    user, producer = _owner(db)
    admin = _admin(db)
    tid = _upload(client, user).json()["id"]
    assert _set(client, admin, producer, tid, "pending").status_code == 422
    assert (
        _set(client, admin, producer, str(uuid.uuid4()), "approved").status_code == 404
    )


def test_admin_queue_lists_only_businesses_with_pending(client, db):
    user, producer = _owner(db)
    _, quiet = _owner(db)
    admin = _admin(db)
    tid = _upload(client, user).json()["id"]
    q = client.get("/admin/testimonials", headers=auth_header(admin)).json()
    ids = {row["producer_id"] for row in q}
    assert str(producer.id) in ids and str(quiet.id) not in ids
    row = next(r for r in q if r["producer_id"] == str(producer.id))
    assert [p["id"] for p in row["items"]] == [tid]

    _set(client, admin, producer, tid, "approved")
    q = client.get("/admin/testimonials", headers=auth_header(admin)).json()
    assert str(producer.id) not in {row["producer_id"] for row in q}


def test_admin_queue_is_admin_only(client, db):
    user, _ = _owner(db)
    assert (
        client.get("/admin/testimonials", headers=auth_header(user)).status_code == 403
    )


def test_stored_shape_is_the_documented_one(client, db):
    user, producer = _owner(db)
    _upload(client, user)
    row = db.query(Producer).filter(Producer.id == producer.id).one()
    (entry,) = row.testimonial_images
    assert set(entry) == {"id", "url", "status", "created_at"}


def test_admin_dashboard_counts_businesses_waiting(client, db):
    admin = _admin(db)

    def count():
        r = client.get("/admin/dashboard", headers=auth_header(admin))
        return r.json()["stats"]["pending_testimonials"]

    assert count() == 0
    user, producer = _owner(db)
    first = _upload(client, user).json()["id"]
    second = _upload(client, user).json()["id"]
    assert count() == 1  # one business, two screenshots
    _set(client, admin, producer, first, "approved")
    assert count() == 1
    _set(client, admin, producer, second, "rejected")
    assert count() == 0


def test_admin_can_list_approved_and_take_one_down(client, db):
    user, producer = _owner(db)
    admin = _admin(db)
    tid = _upload(client, user).json()["id"]
    _set(client, admin, producer, tid, "approved")
    live = client.get(
        "/admin/testimonials", params={"status": "approved"}, headers=auth_header(admin)
    ).json()
    row = next(r for r in live if r["producer_id"] == str(producer.id))
    assert [i["id"] for i in row["items"]] == [tid]

    assert _set(client, admin, producer, tid, "rejected").status_code == 200
    assert _public(client, producer)["testimonial_images"] == []
    live = client.get(
        "/admin/testimonials", params={"status": "approved"}, headers=auth_header(admin)
    ).json()
    assert str(producer.id) not in {r["producer_id"] for r in live}


def test_delete_destroys_the_asset_after_the_commit(client, db, monkeypatch):
    from app.routers import testimonials as router_mod

    destroyed = []
    monkeypatch.setattr(
        router_mod, "destroy_image", lambda url, **kw: destroyed.append(url) or True
    )
    user, producer = _owner(db)
    item = _upload(client, user).json()
    r = client.delete(
        f"/producers/me/testimonials/{item['id']}", headers=auth_header(user)
    )
    assert r.status_code == 204
    assert destroyed == [item["url"]]


def test_losing_the_last_slot_race_destroys_the_new_asset(client, db, monkeypatch):
    """check_room passed before the upload; add() refuses under the lock."""
    from app.routers import testimonials as router_mod
    from app.services import testimonials as svc_mod

    destroyed = []
    monkeypatch.setattr(
        router_mod, "destroy_image", lambda url, **kw: destroyed.append(url) or True
    )
    user, producer = _owner(db)
    for _ in range(limits.MAX_TESTIMONIAL_IMAGES):
        _upload(client, user)
    real = svc_mod.check_room
    calls = []

    def first_passes(producer):  # the early check sees a free slot
        calls.append(1)
        if len(calls) > 1:
            real(producer)

    monkeypatch.setattr(svc_mod, "check_room", first_passes)
    r = _upload(client, user)
    assert r.status_code == 409
    assert len(destroyed) == 1
    db.refresh(producer)
    assert len(producer.testimonial_images) == limits.MAX_TESTIMONIAL_IMAGES


def test_orphan_sweep_keeps_screenshots_in_every_status(client, db):
    """The sweep's referenced set includes every stored screenshot: a pending
    or rejected one is still the owner's, not an orphan (MEH-3247 registry)."""
    from scripts.cleanup_cloudinary_orphans import build_referenced_url_set

    user, producer = _owner(db)
    admin = _admin(db)
    items = [_upload(client, user).json() for _ in range(3)]
    _set(client, admin, producer, items[1]["id"], "approved")
    _set(client, admin, producer, items[2]["id"], "rejected")
    referenced = build_referenced_url_set(db)
    assert {i["url"] for i in items} <= referenced


# --- account deletion ---------------------------------------------------------


def test_account_deletion_captures_every_screenshot_for_destroy(db):
    """Every status goes: a rejected one is the likeliest to show a customer."""
    from app.services.user_deletion import _capture_image_urls

    user, producer = _owner(db)
    shots = [
        {"id": str(uuid.uuid4()), "url": f"https://res.cloudinary.com/x/image/upload/t{s}.png",
         "status": s, "created_at": "2026-12-09T00:00:00Z"}
        for s in ("pending", "approved", "rejected")
    ]  # fmt: skip
    producer.testimonial_images = shots
    db.commit()
    urls, _ = _capture_image_urls(db, user, producer.id)
    assert {s["url"] for s in shots} <= set(urls)
