"""
Module:   test_meh4254_packaging_stamp
Purpose:  MEH-4254 chunk 1 — products carry the package's kashrut stamp as a
          product fact: the body as printed, the stamp photo, and a review
          status that only admin moves to 'approved'.
Touches:  products (revision e5b7d9f1a3c6).
Cells:    new product → all three NULL · the three statuses store · any
          other status value is refused by the CHECK constraint.
"""

import pytest
from sqlalchemy.exc import IntegrityError

from app.models.models import Product
from conftest import make_producer

BODY = "בד״ץ קהילת חב״ד ליובאוויטש בת חפר"
STAMP = "https://res.cloudinary.com/demo/image/upload/v1/stamp.jpg"


def _product(db, **kw):
    p = Product(producer_id=make_producer(db).id, name="חסה ערבית בשקית", **kw)
    db.add(p)
    db.commit()
    db.refresh(p)
    return p


def test_new_product_has_no_stamp(db):
    p = _product(db)
    assert (
        p.packaging_supervisor,
        p.packaging_stamp_url,
        p.packaging_stamp_status,
    ) == (None, None, None)


@pytest.mark.parametrize("status", ["pending", "approved", "rejected"])
def test_each_review_status_is_stored(db, status):
    p = _product(
        db,
        packaging_supervisor=BODY,
        packaging_stamp_url=STAMP,
        packaging_stamp_status=status,
    )
    assert db.get(Product, p.id).packaging_stamp_status == status
    assert db.get(Product, p.id).packaging_supervisor == BODY


def test_any_other_status_is_refused(db):
    with pytest.raises(IntegrityError, match="products_packaging_stamp_status_check"):
        _product(db, packaging_stamp_status="kosher")
    db.rollback()


# --- Chunk 2: the owner's writes and what each reader sees -----------------

from app.services.image_ownership import owner_key  # noqa: E402
from conftest import auth_header  # noqa: E402
from test_meh2662_product_ingredients_allergens import _create, _owner  # noqa: E402


def _own_stamp(user, name="stamp"):
    return f"https://res.cloudinary.com/demo/image/upload/v1/mehamakor/u/{owner_key(user.id)}/{name}.jpg"


def _put(client, user, pid, **body):
    return client.put(
        f"/producers/me/products/{pid}", json=body, headers=auth_header(user)
    )


def _public_product(client, producer_id, pid):
    r = client.get(f"/producers/{producer_id}")
    assert r.status_code == 200, r.text
    return next(p for p in r.json()["products"] if p["id"] == pid)


def test_create_with_both_fields_is_pending_and_not_public(client, db):
    user, producer = _owner(db)
    r = _create(
        client, user, packaging_supervisor=BODY, packaging_stamp_url=_own_stamp(user)
    )
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["packaging_stamp_status"] == "pending"
    assert body["packaging_supervisor"] == BODY
    assert body["packaging_stamp"] is None
    assert _public_product(client, producer.id, body["id"])["packaging_stamp"] is None
    assert "packaging_supervisor" not in _public_product(
        client, producer.id, body["id"]
    )


def test_name_without_photo_is_not_submitted(client, db):
    user, _ = _owner(db)
    r = _create(client, user, packaging_supervisor=BODY)
    assert r.status_code == 201, r.text
    assert r.json()["packaging_stamp_status"] is None


def test_owner_cannot_set_the_status(client, db):
    user, _ = _owner(db)
    r = _create(
        client,
        user,
        packaging_supervisor=BODY,
        packaging_stamp_url=_own_stamp(user),
        packaging_stamp_status="approved",
    )
    assert r.status_code == 201, r.text
    assert r.json()["packaging_stamp_status"] == "pending"


def test_approved_stamp_is_public_and_survives_an_unrelated_edit(client, db):
    user, producer = _owner(db)
    pid = _create(
        client, user, packaging_supervisor=BODY, packaging_stamp_url=_own_stamp(user)
    ).json()["id"]
    db.get(Product, pid).packaging_stamp_status = "approved"
    db.commit()
    assert _put(client, user, pid, name="חסה ערבית").status_code == 200
    stamp = _public_product(client, producer.id, pid)["packaging_stamp"]
    assert stamp == {"supervisor": BODY, "stamp_url": _own_stamp(user)}


def test_changing_the_name_sends_an_approved_stamp_back_to_review(client, db):
    user, producer = _owner(db)
    pid = _create(
        client, user, packaging_supervisor=BODY, packaging_stamp_url=_own_stamp(user)
    ).json()["id"]
    db.get(Product, pid).packaging_stamp_status = "approved"
    db.commit()
    r = _put(client, user, pid, packaging_supervisor="רבנות מטה יהודה")
    assert r.status_code == 200, r.text
    assert r.json()["packaging_stamp_status"] == "pending"
    assert _public_product(client, producer.id, pid)["packaging_stamp"] is None


def test_clearing_the_photo_takes_the_stamp_off(client, db):
    user, _ = _owner(db)
    pid = _create(
        client, user, packaging_supervisor=BODY, packaging_stamp_url=_own_stamp(user)
    ).json()["id"]
    db.get(Product, pid).packaging_stamp_status = "approved"
    db.commit()
    r = _put(client, user, pid, packaging_stamp_url=None)
    assert r.status_code == 200, r.text
    assert r.json()["packaging_stamp_status"] is None


def test_someone_elses_photo_is_403(client, db):
    user, _ = _owner(db)
    other, _ = _owner(db)
    r = _create(
        client, user, packaging_supervisor=BODY, packaging_stamp_url=_own_stamp(other)
    )
    assert r.status_code == 403, r.text


def test_name_over_120_chars_is_422(client, db):
    user, _ = _owner(db)
    r = _create(
        client,
        user,
        packaging_supervisor="א" * 121,
        packaging_stamp_url=_own_stamp(user),
    )
    assert r.status_code == 422, r.text


def test_markup_in_the_name_is_bleached(client, db):
    user, _ = _owner(db)
    r = _create(
        client,
        user,
        packaging_supervisor="<b>רבנות</b> חיפה",
        packaging_stamp_url=_own_stamp(user),
    )
    assert r.status_code == 201, r.text
    assert r.json()["packaging_supervisor"] == "רבנות חיפה"


# --- Chunk 3: admin review ---------------------------------------------------

from conftest import make_user  # noqa: E402


def _pending(client, db):
    user, producer = _owner(db)
    pid = _create(
        client, user, packaging_supervisor=BODY, packaging_stamp_url=_own_stamp(user)
    ).json()["id"]
    return user, producer, pid


def test_admin_lists_only_pending_stamps(client, db):
    _, producer, pid = _pending(client, db)
    other_user, _ = _owner(db)
    _create(client, other_user, packaging_supervisor=BODY)  # name only → not submitted
    admin = make_user(db, role="admin")
    r = client.get("/admin/product-stamps", headers=auth_header(admin))
    assert r.status_code == 200, r.text
    assert [
        (row["product_id"], row["producer_id"], row["status"]) for row in r.json()
    ] == [(pid, str(producer.id), "pending")]


def test_approve_puts_the_line_on_the_page_with_a_fixed_name(client, db):
    _, producer, pid = _pending(client, db)
    admin = make_user(db, role="admin")
    fixed = "בד״ץ קהילת חב״ד בת חפר"
    r = client.post(
        f"/admin/product-stamps/{pid}/approve",
        json={"supervisor": fixed},
        headers=auth_header(admin),
    )
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "approved"
    assert (
        _public_product(client, producer.id, pid)["packaging_stamp"]["supervisor"]
        == fixed
    )


def test_reject_keeps_it_off_the_page(client, db):
    user, producer, pid = _pending(client, db)
    admin = make_user(db, role="admin")
    r = client.post(f"/admin/product-stamps/{pid}/reject", headers=auth_header(admin))
    assert r.status_code == 200, r.text
    assert _public_product(client, producer.id, pid)["packaging_stamp"] is None
    owner_view = client.get("/producers/me/products", headers=auth_header(user)).json()
    assert [p["packaging_stamp_status"] for p in owner_view if p["id"] == pid] == [
        "rejected"
    ]


def test_approving_twice_or_a_missing_stamp_is_404(client, db):
    _, _, pid = _pending(client, db)
    admin = make_user(db, role="admin")
    assert (
        client.post(
            f"/admin/product-stamps/{pid}/approve", json={}, headers=auth_header(admin)
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/admin/product-stamps/{pid}/approve", json={}, headers=auth_header(admin)
        ).status_code
        == 404
    )


def test_a_business_owner_cannot_approve(client, db):
    user, _, pid = _pending(client, db)
    r = client.post(
        f"/admin/product-stamps/{pid}/approve", json={}, headers=auth_header(user)
    )
    assert r.status_code == 403, r.text
    assert db.get(Product, pid).packaging_stamp_status == "pending"


def test_approval_never_touches_the_business_kashrut_badge(client, db):
    _, producer, pid = _pending(client, db)
    admin = make_user(db, role="admin")
    client.post(
        f"/admin/product-stamps/{pid}/approve", json={}, headers=auth_header(admin)
    )
    db.refresh(producer)
    assert not producer.kashrut_badges
    assert producer.kashrut_verified_at is None
