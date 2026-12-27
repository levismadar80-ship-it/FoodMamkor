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

from app.config import settings
from app.models.models import Product
from app.services import packaging_stamp_auto as auto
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
    assert _put(client, user, pid, price="12").status_code == 200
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


def test_a_new_product_name_waits_for_the_admin(client, db, monkeypatch):
    # The admin approved the stamp for the product she saw, and the photo does
    # not say which product it is on, so nothing approves it by itself.
    read = []
    monkeypatch.setattr(
        "app.services.owner_page_writes.auto_review_stamp",
        lambda *args: read.append(args),
    )
    user, producer = _owner(db)
    pid = _create(
        client, user, packaging_supervisor=BODY, packaging_stamp_url=_own_stamp(user)
    ).json()["id"]
    assert len(read) == 1
    db.get(Product, pid).packaging_stamp_status = "approved"
    db.commit()
    r = _put(client, user, pid, name="נקניקיות")
    assert r.status_code == 200, r.text
    assert r.json()["packaging_stamp_status"] == "pending"
    assert _public_product(client, producer.id, pid)["packaging_stamp"] is None
    assert len(read) == 1


def test_a_new_name_does_not_send_a_rejected_stamp_again(client, db):
    user, _ = _owner(db)
    pid = _create(
        client, user, packaging_supervisor=BODY, packaging_stamp_url=_own_stamp(user)
    ).json()["id"]
    db.get(Product, pid).packaging_stamp_status = "rejected"
    db.commit()
    r = _put(client, user, pid, name="חסה ערבית")
    assert r.json()["packaging_stamp_status"] == "rejected"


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


def _seen(user, supervisor=BODY):
    """The approve body: what admin looked at (schema-valid, rule 6)."""
    return {
        "supervisor": supervisor,
        "stamp_url": _own_stamp(user),
        "product_name": "לחם מחמצת כוסמין",  # what _create saves
    }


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
    user, producer, pid = _pending(client, db)
    admin = make_user(db, role="admin")
    fixed = "בד״ץ קהילת חב״ד בת חפר"
    r = client.post(
        f"/admin/product-stamps/{pid}/approve",
        json=_seen(user, fixed),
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
    user, _, pid = _pending(client, db)
    admin = make_user(db, role="admin")
    assert (
        client.post(
            f"/admin/product-stamps/{pid}/approve",
            json=_seen(user),
            headers=auth_header(admin),
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/admin/product-stamps/{pid}/approve",
            json=_seen(user),
            headers=auth_header(admin),
        ).status_code
        == 404
    )


def test_a_business_owner_cannot_approve(client, db):
    user, _, pid = _pending(client, db)
    r = client.post(
        f"/admin/product-stamps/{pid}/approve",
        json=_seen(user),
        headers=auth_header(user),
    )
    assert r.status_code == 403, r.text
    assert db.get(Product, pid).packaging_stamp_status == "pending"


def test_a_business_owner_cannot_list_or_reject(client, db):
    user, _, pid = _pending(client, db)
    r = client.get("/admin/product-stamps", headers=auth_header(user))
    assert r.status_code == 403, r.text
    r = client.post(f"/admin/product-stamps/{pid}/reject", headers=auth_header(user))
    assert r.status_code == 403, r.text
    assert db.get(Product, pid).packaging_stamp_status == "pending"
    assert client.get("/admin/product-stamps").status_code == 401


def test_approval_never_touches_the_business_kashrut_badge(client, db):
    user, producer, pid = _pending(client, db)
    admin = make_user(db, role="admin")
    client.post(
        f"/admin/product-stamps/{pid}/approve",
        json=_seen(user),
        headers=auth_header(admin),
    )
    db.refresh(producer)
    assert not producer.kashrut_badges
    assert producer.kashrut_verified_at is None


# ── Rule-5a findings (Fable review) ─────────────────────────────────────────


@pytest.mark.parametrize(
    "url",
    [
        "https://evil.example.com/stamp.jpg",  # a host she controls: bytes can change after approval
        "http://evil.example.com/a.jpg",
        "https://res.cloudinary.com/demo/image/upload/v1/other/stamp.jpg",  # outside our namespace
    ],
)
def test_a_photo_that_is_not_her_own_upload_is_403(client, db, url):
    user, _ = _owner(db)
    r = _create(client, user, packaging_supervisor=BODY, packaging_stamp_url=url)
    assert r.status_code == 403, r.text


def test_a_photo_on_another_cloud_is_403_when_our_cloud_is_set(client, db, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "cloudinary_cloud_name", "ourcloud")
    user, _ = _owner(db)
    r = _create(
        client, user, packaging_supervisor=BODY, packaging_stamp_url=_own_stamp(user)
    )
    assert r.status_code == 403, r.text  # _own_stamp is on cloud "demo"
    ours = _own_stamp(user).replace("/demo/", "/ourcloud/")
    r = _create(client, user, packaging_supervisor=BODY, packaging_stamp_url=ours)
    assert r.status_code == 201, r.text


def test_approve_refuses_a_photo_swapped_after_admin_looked(client, db):
    user, producer, pid = _pending(client, db)
    seen = _seen(user)
    assert (
        _put(
            client, user, pid, packaging_stamp_url=_own_stamp(user, "swapped")
        ).status_code
        == 200
    )
    admin = make_user(db, role="admin")
    r = client.post(
        f"/admin/product-stamps/{pid}/approve", json=seen, headers=auth_header(admin)
    )
    assert r.status_code == 409, r.text
    assert r.json()["detail"]["code"] == "product_stamp_changed"
    db.expire_all()
    assert db.get(Product, pid).packaging_stamp_status == "pending"
    assert _public_product(client, producer.id, pid)["packaging_stamp"] is None


def test_approve_refuses_a_product_renamed_after_admin_looked(client, db):
    """MEH-4900: the list was loaded, the owner saved a new name, then the
    admin pressed approve. An old open page, which sends no name, reloads too."""
    user, producer, pid = _pending(client, db)
    seen = _seen(user)
    assert _put(client, user, pid, name="נקניקיות").status_code == 200
    admin = make_user(db, role="admin")

    def approve(body):
        return client.post(
            f"/admin/product-stamps/{pid}/approve",
            json=body,
            headers=auth_header(admin),
        )

    no_name = {k: v for k, v in seen.items() if k != "product_name"}
    for body in (seen, no_name):
        r = approve(body)
        assert r.status_code == 409, r.text
        assert r.json()["detail"]["code"] == "product_stamp_changed"
    assert _public_product(client, producer.id, pid)["packaging_stamp"] is None
    # control: after a reload she approves what is there now
    assert approve({**seen, "product_name": "נקניקיות"}).status_code == 200


@pytest.mark.parametrize(
    "name", ["כשר למהדרין", "בד״ץ כשר", "Kosher Supervision", "כשרה"]
)
def test_the_word_kosher_is_refused_in_the_body_name(client, db, name):
    user, _ = _owner(db)
    r = _create(
        client, user, packaging_supervisor=name, packaging_stamp_url=_own_stamp(user)
    )
    assert r.status_code == 422, r.text


@pytest.mark.parametrize("name", ["ועד הכשרות ירושלים", "בד״ץ העדה החרדית", "OU"])
def test_a_body_name_that_only_contains_kashrut_is_accepted(client, db, name):
    user, _ = _owner(db)
    r = _create(
        client, user, packaging_supervisor=name, packaging_stamp_url=_own_stamp(user)
    )
    assert r.status_code == 201, r.text


def test_admin_cannot_approve_a_correction_that_says_kosher(client, db):
    user, _, pid = _pending(client, db)
    admin = make_user(db, role="admin")
    r = client.post(
        f"/admin/product-stamps/{pid}/approve",
        json=_seen(user, "כשר בהשגחת הרב"),
        headers=auth_header(admin),
    )
    assert r.status_code == 422, r.text
    assert db.get(Product, pid).packaging_stamp_status == "pending"


def test_a_waiting_stamp_whose_photo_can_be_replaced_is_not_approved(
    client, db, monkeypatch
):
    """MEH-4899: saved before the owner's avatar stopped counting as evidence."""
    user, producer, pid = _pending(client, db)
    avatar = _own_stamp(user).split("/u/")[0] + f"/avatars/user_{user.id}.jpg"
    db.get(Product, pid).packaging_stamp_url = avatar
    db.commit()
    admin = make_user(db, role="admin")
    r = client.post(
        f"/admin/product-stamps/{pid}/approve",
        json={**_seen(user), "stamp_url": avatar},
        headers=auth_header(admin),
    )
    assert r.status_code == 400, r.text
    assert r.json()["detail"]["code"] == "badge_approval_needs_photo"
    # The automatic review, which runs when the body's name changes, does not
    # read it either; her own upload is read (control).
    read = []
    monkeypatch.setattr(settings, "anthropic_api_key", "test-key")
    monkeypatch.setattr(auto, "fetch_cert_image", read.append)
    assert _put(client, user, pid, packaging_supervisor="OU").status_code == 200
    assert read == []
    own = _own_stamp(user)
    assert _put(client, user, pid, packaging_stamp_url=own).status_code == 200
    assert read == [own]
    assert _public_product(client, producer.id, pid)["packaging_stamp"] is None
