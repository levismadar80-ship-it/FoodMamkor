"""
Module:   test_admin_draft_products
Purpose:  MEH-2326 (MEH-2321 chunk D) — the admin adds and deletes products on
          an OWNERLESS draft. MEH-4286: also on an OWNERLESS live (approved)
          page, plus a rename; a page with an owner, and a pending, hidden or
          rejected page, stay locked. One guard per test.
Touches:  POST /admin/producers/{id}/products ·
          PATCH + DELETE /admin/producers/{id}/products/{product_id}
Related:  backend/app/routers/producer_claim.py (_admin_products_editable) ·
          tests/test_producer_claim.py (the claim side of the same rule).
"""

import threading
import uuid
from datetime import datetime, timezone
from decimal import Decimal

from conftest import auth_header, make_producer, make_user
from test_producer_claim import _wait_until_a_backend_queues_on_a_lock
from app.models import Producer, Product, User

_DIET_FLAGS = (
    "is_gluten_free",
    "is_vegan",
    "is_vegetarian",
    "is_lactose_free",
    "is_no_added_sugar",
    "is_low_carb",
)


def _url(pid):
    return f"/admin/producers/{pid}/products"


def _payload(**over):
    return {"name": "לחם מחמצת כוסמין", "price_min": "32", **over}


def _draft(db):
    return make_producer(db, status="draft")


def _product(db, producer, name="עוגיות שיבולת שועל"):
    p = Product(producer_id=producer.id, name=name, price_min=Decimal("20"))
    db.add(p)
    db.commit()
    db.refresh(p)
    return p


def _admin(db):
    return auth_header(make_user(db, role="admin"))


def _owned(db, status):
    page = make_producer(db, status=status)
    owner = make_user(db, role="producer")
    owner.producer_id = page.id
    db.commit()
    return page


# MEH-4286: every status but draft / approved / inactive stays locked, owner
# or not.
_LOCKED_STATUSES = ("pending", "rejected")


class TestCreate:
    def test_admin_adds_a_product_to_an_ownerless_draft(self, client, db):
        draft = _draft(db)
        r = client.post(_url(draft.id), json=_payload(), headers=_admin(db))
        assert r.status_code == 201, r.text
        assert r.json()["name"] == "לחם מחמצת כוסמין"
        db.expire_all()
        rows = db.query(Product).filter(Product.producer_id == draft.id).all()
        assert [p.name for p in rows] == ["לחם מחמצת כוסמין"]

    def test_draft_that_has_an_owner_is_409_and_nothing_is_written(self, client, db):
        draft = _draft(db)
        owner = make_user(db, role="producer")
        owner.producer_id = draft.id
        db.commit()
        r = client.post(_url(draft.id), json=_payload(), headers=_admin(db))
        assert r.status_code == 409, r.text
        assert db.query(Product).filter(Product.producer_id == draft.id).count() == 0

    def test_admin_adds_a_product_without_price_to_an_ownerless_live_page(
        self, client, db
    ):
        """MEH-4286: published with consent, no owner yet (Ein Harod, 04/12)."""
        live = make_producer(db, status="approved")
        r = client.post(
            _url(live.id), json={"name": "שקדים אורגניים"}, headers=_admin(db)
        )
        assert r.status_code == 201, r.text
        db.expire_all()
        row = db.query(Product).filter(Product.producer_id == live.id).one()
        assert (row.name, row.price_min, row.price_max) == (
            "שקדים אורגניים",
            None,
            None,
        )

    def test_live_page_that_has_an_owner_is_409_and_nothing_is_written(
        self, client, db
    ):
        live = _owned(db, "approved")
        r = client.post(_url(live.id), json=_payload(), headers=_admin(db))
        assert r.status_code == 409, r.text
        assert db.query(Product).filter(Product.producer_id == live.id).count() == 0

    def test_admin_adds_a_product_to_an_ownerless_hidden_page(self, client, db):
        """MEH-4286: a hidden page with no owner is where the owner invite
        starts; the admin builds its catalogue there too (Sapir 04/12)."""
        hidden = make_producer(db, status="inactive")
        r = client.post(_url(hidden.id), json=_payload(), headers=_admin(db))
        assert r.status_code == 201, r.text
        assert db.query(Product).filter(Product.producer_id == hidden.id).count() == 1

    def test_hidden_page_that_has_an_owner_is_409(self, client, db):
        hidden = _owned(db, "inactive")
        r = client.post(_url(hidden.id), json=_payload(), headers=_admin(db))
        assert r.status_code == 409, r.text
        assert db.query(Product).filter(Product.producer_id == hidden.id).count() == 0

    def test_pending_rejected_ownerless_pages_are_409(self, client, db):
        ran = []
        for status in _LOCKED_STATUSES:
            page = make_producer(db, status=status)
            r = client.post(_url(page.id), json=_payload(), headers=_admin(db))
            assert r.status_code == 409, (status, r.text)
            assert db.query(Product).filter(Product.producer_id == page.id).count() == 0
            ran.append(status)
        assert ran == list(_LOCKED_STATUSES)

    def test_no_new_product_alert_on_a_live_page(self, client, db, monkeypatch):
        """MEH-4286: a live page can have followers (a draft could not). The
        admin filling in a catalogue does not announce it. The owner's create
        imports fire_alerts at call time (producer_me), so a copy of that
        line here would call this spy."""
        calls = []
        monkeypatch.setattr(
            "app.services.alert_sends.fire_alerts", lambda *a, **k: calls.append(a)
        )
        live = make_producer(db, status="approved")
        r = client.post(_url(live.id), json=_payload(), headers=_admin(db))
        assert r.status_code == 201, r.text
        assert calls == []

    def test_the_product_cap_applies(self, client, db, monkeypatch):
        """MEH-3022: same cap as the owner's create, counted before the insert."""
        import app.limits as limits

        monkeypatch.setitem(limits.CAPS, "products", 1)
        # A draft, so the 409 can only come from the cap (a live page was a
        # 409 before MEH-4286 for another reason).
        draft = _draft(db)
        _product(db, draft)
        r = client.post(_url(draft.id), json=_payload(), headers=_admin(db))
        assert r.status_code == 409, r.text
        assert db.query(Product).filter(Product.producer_id == draft.id).count() == 1

    def test_non_admin_is_403(self, client, db):
        draft = _draft(db)
        consumer = make_user(db)
        r = client.post(_url(draft.id), json=_payload(), headers=auth_header(consumer))
        assert r.status_code == 403, r.text
        assert db.query(Product).filter(Product.producer_id == draft.id).count() == 0

    def test_anonymous_is_401(self, client, db):
        draft = _draft(db)
        r = client.post(_url(draft.id), json=_payload())
        assert r.status_code == 401, r.text

    def test_unknown_producer_is_404(self, client, db):
        r = client.post(_url(uuid.uuid4()), json=_payload(), headers=_admin(db))
        assert r.status_code == 404, r.text

    def test_diet_flags_are_never_set_by_the_admin(self, client, db):
        """They are the owner's declaration (labels.md: self-declared)."""
        draft = _draft(db)
        r = client.post(
            _url(draft.id),
            json=_payload(**{flag: True for flag in _DIET_FLAGS}),
            headers=_admin(db),
        )
        assert r.status_code == 201, r.text
        db.expire_all()
        row = db.query(Product).filter(Product.producer_id == draft.id).one()
        assert {flag: getattr(row, flag) for flag in _DIET_FLAGS} == {
            flag: False for flag in _DIET_FLAGS
        }

    def test_claim_in_flight_then_admin_add_is_409(self, client, db):
        """The claim holds the producer row (not committed yet) when the admin
        adds a product. Without FOR UPDATE in _admin_products_editable the admin read
        sees no owner and writes a product onto a page that is already hers."""
        draft = _draft(db)
        owner = make_user(db)
        admin = make_user(db, role="admin")
        # get_current_user's last-active write would commit on its own and
        # hide the race (same reason as in test_producer_claim).
        admin.last_active_at = datetime.now(timezone.utc).replace(tzinfo=None)
        db.commit()
        pid, owner_id, headers = draft.id, owner.id, auth_header(admin)

        held = db.query(Producer).filter(Producer.id == pid).with_for_update().one()
        held.declared_at = datetime.now(timezone.utc)
        db.get(User, owner_id).producer_id = pid
        db.flush()

        out = {}
        worker = threading.Thread(
            target=lambda: out.update(
                r=client.post(_url(pid), json=_payload(), headers=headers)
            )
        )
        worker.start()
        queued = _wait_until_a_backend_queues_on_a_lock()
        db.commit()
        worker.join(timeout=30)
        assert not worker.is_alive(), "the admin request never returned"
        assert queued, "construction void: the admin request never queued on the lock"

        assert out["r"].status_code == 409, out["r"].text
        db.expire_all()
        assert db.query(Product).filter(Product.producer_id == pid).count() == 0


class TestDelete:
    def test_admin_deletes_a_product_of_an_ownerless_draft(self, client, db):
        draft = _draft(db)
        prod_id = _product(db, draft).id
        r = client.delete(f"{_url(draft.id)}/{prod_id}", headers=_admin(db))
        assert r.status_code == 204, r.text
        db.expire_all()
        assert db.get(Product, prod_id) is None

    def test_product_of_another_business_is_404_and_survives(self, client, db):
        draft = _draft(db)
        other = _draft(db)
        theirs = _product(db, other)
        r = client.delete(f"{_url(draft.id)}/{theirs.id}", headers=_admin(db))
        assert r.status_code == 404, r.text
        db.expire_all()
        assert db.get(Product, theirs.id) is not None

    def test_claimed_draft_is_409_and_the_product_survives(self, client, db):
        draft = _draft(db)
        prod = _product(db, draft)
        owner = make_user(db, role="producer")
        owner.producer_id = draft.id
        db.commit()
        r = client.delete(f"{_url(draft.id)}/{prod.id}", headers=_admin(db))
        assert r.status_code == 409, r.text
        db.expire_all()
        assert db.get(Product, prod.id) is not None

    def test_non_admin_is_403_and_the_product_survives(self, client, db):
        draft = _draft(db)
        prod = _product(db, draft)
        r = client.delete(
            f"{_url(draft.id)}/{prod.id}", headers=auth_header(make_user(db))
        )
        assert r.status_code == 403, r.text
        db.expire_all()
        assert db.get(Product, prod.id) is not None

    def test_admin_deletes_a_product_of_an_ownerless_live_page(self, client, db):
        live = make_producer(db, status="approved")
        prod_id = _product(db, live).id
        r = client.delete(f"{_url(live.id)}/{prod_id}", headers=_admin(db))
        assert r.status_code == 204, r.text
        db.expire_all()
        assert db.get(Product, prod_id) is None

    def test_live_page_that_has_an_owner_is_409_and_the_product_survives(
        self, client, db
    ):
        live = _owned(db, "approved")
        prod = _product(db, live)
        r = client.delete(f"{_url(live.id)}/{prod.id}", headers=_admin(db))
        assert r.status_code == 409, r.text
        db.expire_all()
        assert db.get(Product, prod.id) is not None

    def test_locked_ownerless_pages_are_409_and_the_product_survives(self, client, db):
        ran = []
        for status in _LOCKED_STATUSES:
            page = make_producer(db, status=status)
            prod = _product(db, page)
            r = client.delete(f"{_url(page.id)}/{prod.id}", headers=_admin(db))
            assert r.status_code == 409, (status, r.text)
            db.expire_all()
            assert db.get(Product, prod.id) is not None
            ran.append(status)
        assert ran == list(_LOCKED_STATUSES)

    def test_unknown_producer_is_404(self, client, db):
        r = client.delete(f"{_url(uuid.uuid4())}/{uuid.uuid4()}", headers=_admin(db))
        assert r.status_code == 404, r.text

    def test_anonymous_is_401_and_the_product_survives(self, client, db):
        draft = _draft(db)
        prod = _product(db, draft)
        r = client.delete(f"{_url(draft.id)}/{prod.id}")
        assert r.status_code == 401, r.text
        db.expire_all()
        assert db.get(Product, prod.id) is not None

    def test_the_image_is_destroyed_once_after_the_delete(
        self, client, db, monkeypatch
    ):
        import app.cloudinary_utils as cu

        calls = []
        monkeypatch.setattr(cu, "destroy_image", lambda url, **kw: calls.append(url))
        draft = _draft(db)
        prod = _product(db, draft)
        prod.image_url = "https://res.cloudinary.com/demo/image/upload/v1/p.jpg"
        db.commit()
        r = client.delete(f"{_url(draft.id)}/{prod.id}", headers=_admin(db))
        assert r.status_code == 204, r.text
        assert calls == ["https://res.cloudinary.com/demo/image/upload/v1/p.jpg"]


class TestRename:
    """MEH-4286: «שמן זית» → «שמן זית אורגני» without losing photo or price."""

    def _patch(self, client, page, prod, headers, body=None):
        return client.patch(
            f"{_url(page.id)}/{prod.id}",
            json=body or {"name": "שמן זית אורגני"},
            headers=headers,
        )

    def test_rename_on_an_ownerless_live_page_keeps_photo_and_price(self, client, db):
        live = make_producer(db, status="approved")
        prod = _product(db, live, name="שמן זית")
        prod.image_url = "https://res.cloudinary.com/demo/image/upload/v1/o.jpg"
        prod.description = "כבישה קרה"
        db.commit()
        r = self._patch(client, live, prod, _admin(db))
        assert r.status_code == 200, r.text
        db.expire_all()
        row = db.get(Product, prod.id)
        assert (row.name, row.price_min, row.image_url, row.description) == (
            "שמן זית אורגני",
            Decimal("20"),
            "https://res.cloudinary.com/demo/image/upload/v1/o.jpg",
            "כבישה קרה",
        )

    def test_rename_on_an_ownerless_draft(self, client, db):
        draft = _draft(db)
        prod = _product(db, draft, name="שמן זית")
        r = self._patch(client, draft, prod, _admin(db))
        assert r.status_code == 200, r.text
        assert r.json()["name"] == "שמן זית אורגני"

    def test_description_null_clears_it(self, client, db):
        live = make_producer(db, status="approved")
        prod = _product(db, live, name="שמן זית")
        prod.description = "כבישה קרה"
        db.commit()
        r = self._patch(
            client, live, prod, _admin(db), {"name": "שמן זית", "description": None}
        )
        assert r.status_code == 200, r.text
        db.expire_all()
        assert db.get(Product, prod.id).description is None

    def test_owned_live_page_is_409_and_the_name_stays(self, client, db):
        live = _owned(db, "approved")
        prod = _product(db, live, name="שמן זית")
        r = self._patch(client, live, prod, _admin(db))
        assert r.status_code == 409, r.text
        db.expire_all()
        assert db.get(Product, prod.id).name == "שמן זית"

    def test_owned_draft_is_409_and_the_name_stays(self, client, db):
        draft = _owned(db, "draft")
        prod = _product(db, draft, name="שמן זית")
        r = self._patch(client, draft, prod, _admin(db))
        assert r.status_code == 409, r.text
        db.expire_all()
        assert db.get(Product, prod.id).name == "שמן זית"

    def test_locked_statuses_are_409(self, client, db):
        ran = []
        for status in _LOCKED_STATUSES:
            page = make_producer(db, status=status)
            prod = _product(db, page, name="שמן זית")
            r = self._patch(client, page, prod, _admin(db))
            assert r.status_code == 409, (status, r.text)
            db.expire_all()
            assert db.get(Product, prod.id).name == "שמן זית"
            ran.append(status)
        assert ran == list(_LOCKED_STATUSES)

    def test_product_of_another_business_is_404_and_the_name_stays(self, client, db):
        live = make_producer(db, status="approved")
        other = make_producer(db, status="approved")
        theirs = _product(db, other, name="שמן זית")
        r = self._patch(client, live, theirs, _admin(db))
        assert r.status_code == 404, r.text
        db.expire_all()
        assert db.get(Product, theirs.id).name == "שמן זית"

    def test_non_admin_is_403_and_the_name_stays(self, client, db):
        live = make_producer(db, status="approved")
        prod = _product(db, live, name="שמן זית")
        r = self._patch(client, live, prod, auth_header(make_user(db)))
        assert r.status_code == 403, r.text
        db.expire_all()
        assert db.get(Product, prod.id).name == "שמן זית"

    def test_unknown_producer_is_404(self, client, db):
        r = client.patch(
            f"{_url(uuid.uuid4())}/{uuid.uuid4()}",
            json={"name": "שמן זית אורגני"},
            headers=_admin(db),
        )
        assert r.status_code == 404, r.text

    def test_a_blank_or_emoji_name_is_422_and_the_name_stays(self, client, db):
        live = make_producer(db, status="approved")
        prod = _product(db, live, name="שמן זית")
        ran = []
        for bad in ("", "   ", "🫒🫒🫒", None):
            r = self._patch(client, live, prod, _admin(db), {"name": bad})
            assert r.status_code == 422, (bad, r.text)
            ran.append(bad)
        assert len(ran) == 4
        db.expire_all()
        assert db.get(Product, prod.id).name == "שמן זית"

    def test_anonymous_is_401(self, client, db):
        live = make_producer(db, status="approved")
        prod = _product(db, live, name="שמן זית")
        r = client.patch(f"{_url(live.id)}/{prod.id}", json={"name": "שמן זית אורגני"})
        assert r.status_code == 401, r.text
