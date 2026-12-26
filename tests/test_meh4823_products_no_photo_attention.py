"""MEH-4823: «מה ממתין לטיפול» counts the products the public sees with no photo.

Cells: 0 products → 0 · blank and NULL count · a photo, a draft, an
admin-hidden product and another business's product do not."""

from app.utils.clock import utc_now
from conftest import make_producer
from test_meh2763_registrations import _owner
from test_meh3108_owner_attention import _attention
from test_meh3445_allergen_reminder import _add


def test_only_public_products_without_a_photo_count(client, db):
    owner = _owner(db, email="photo-att@example.com")
    pid = owner.producer_id
    assert _attention(client, owner)["products_no_photo"] == 0
    _add(db, pid, name="בלי")
    _add(db, pid, name="ריק", image_url="  ")
    _add(db, pid, name="עם", image_url="https://res.cloudinary.com/x/a.jpg")
    _add(db, pid, name="טיוטה", is_draft=True)
    _add(db, pid, name="מוסתר", hidden_by_admin_at=utc_now())
    _add(db, make_producer(db).id, name="של אחרת")
    assert _attention(client, owner)["products_no_photo"] == 2
