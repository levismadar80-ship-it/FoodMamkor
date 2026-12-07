"""MEH-4229: one gallery cap for the owner and the admin.

Until 03/12/2026 an owner on the free plan could keep at most 3 gallery
photos (MEH-3220, a 403 on PUT /producers/me), while the admin could save up
to MAX_GALLERY_IMAGES. Every business is on the free plan and ADR-042 §1 puts
photos in the free page, so 10 of 26 live owners could not add a photo to a
gallery the admin had built. Now both write paths share MAX_GALLERY_IMAGES.
"""

from conftest import auth_header, make_producer, make_user

from app.limits import MAX_GALLERY_IMAGES


def _url(i: int) -> str:
    return f"https://res.cloudinary.com/demo/image/upload/v1/g{i}.jpg"


def _free_owner(db, n_images: int):
    producer = make_producer(db, images=[_url(i) for i in range(n_images)])
    producer.plan = "free"
    user = make_user(db, role="producer", email=f"gal{n_images}@example.com")
    user.producer_id = producer.id
    db.commit()
    return user, producer


def test_free_owner_adds_a_fourth_photo(client, db):
    """Red under MEH-3220's cap: 3 → 4 on the free plan was a 403."""
    user, producer = _free_owner(db, 3)
    resp = client.put(
        "/producers/me",
        json={"images": [_url(i) for i in range(4)]},
        headers=auth_header(user),
    )
    assert resp.status_code == 200, resp.text
    db.refresh(producer)
    assert len(producer.images) == 4


def test_free_owner_fills_the_gallery_to_the_cap(client, db):
    user, producer = _free_owner(db, 12)
    resp = client.put(
        "/producers/me",
        json={"images": [_url(i) for i in range(MAX_GALLERY_IMAGES)]},
        headers=auth_header(user),
    )
    assert resp.status_code == 200, resp.text
    db.refresh(producer)
    assert len(producer.images) == MAX_GALLERY_IMAGES


def test_one_past_the_cap_is_refused_in_hebrew(client, db):
    user, producer = _free_owner(db, MAX_GALLERY_IMAGES)
    resp = client.put(
        "/producers/me",
        json={"images": [_url(i) for i in range(MAX_GALLERY_IMAGES + 1)]},
        headers=auth_header(user),
    )
    assert resp.status_code == 422, resp.text
    assert f"עד {MAX_GALLERY_IMAGES} תמונות" in resp.text
    db.refresh(producer)
    assert len(producer.images) == MAX_GALLERY_IMAGES
