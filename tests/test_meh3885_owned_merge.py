"""MEH-3885 — two pages of one business, each with its own account.

The Farmerim case (26/11): a page owned by the shop's account, and a second
page a staff member registered with her own Gmail. The admin merges the second
(never public) page into the first:
1. what wins (the kept page; the other fills only blanks),
2. what happens to the other account (unlinked, told by email, not made staff),
3. every refusal happens before the first write,
4. the list on the edit page says which page may be merged, and why not.
"""

from datetime import timedelta

import pytest

from app.models import DeliveryArea, Producer, ProducerLocation, Product, User
from app.models.admin_passkeys import AdminPasskey
from app.models.producer_staff import ProducerStaff
from conftest import auth_header, make_submit_ready_producer, make_user

SHOP = "order@farmerim-example.com"
STAFF = "farmerimservice@example.com"


@pytest.fixture
def emails(monkeypatch):
    sent = []
    monkeypatch.setattr(
        "app.routers.admin_owned_merge.send_other_owner_merged",
        lambda email, name, page, test_cause=False: sent.append(
            (
                "other",
                email,
                page.name,
                page.other_account,
                page.content_moved,
                test_cause,
            )
        ),
    )
    monkeypatch.setattr(
        "app.routers.admin_owned_merge.send_keep_owner_merged",
        lambda email, name, page, test_cause=False: sent.append(
            (
                "keep",
                email,
                page.name,
                page.other_account,
                page.content_moved,
                test_cause,
            )
        ),
    )
    return sent


def _pair(db, *, keep_status="draft", other_status="pending"):
    """The shop's page (kept) and the staff member's page, same phone."""
    keep, keep_owner = make_submit_ready_producer(db, status=keep_status, name="פרמרים")
    keep_owner.email = SHOP
    other, other_owner = make_submit_ready_producer(
        db, status=other_status, name="פרמרים שירות"
    )
    other_owner.email = STAFF
    keep.phone = other.phone = "0527654321"
    db.commit()
    return keep, keep_owner, other, other_owner


def _order(producer, fan, status="handed"):
    """A finished order: not open, but only a public page collects one."""
    from app.models import ProductOrder
    from app.utils.clock import utc_now

    now = utc_now()
    return ProductOrder(
        producer_id=producer.id,
        customer_name="דנה לוי",
        customer_phone="+972501234567",
        fulfilment="pickup",
        slot_start=now - timedelta(days=2),
        slot_end=now - timedelta(days=2, hours=-2),
        estimated_total_agorot=8600,
        status=status,
    )


def _merge(client, admin, keep, other):
    return client.post(
        f"/admin/producers/{keep.id}/merge-owned",
        json={"other_producer_id": str(other.id)},
        headers=auth_header(admin),
    )


def test_the_owner_who_lost_the_page_loses_the_passkeys(client, db, emails):
    admin = make_user(db, role="admin")
    keep, keep_owner, other, other_owner = _pair(db)
    for owner in (keep_owner, other_owner):
        db.add(
            AdminPasskey(
                user_id=owner.id, credential_id=owner.id.bytes, public_key=b"k"
            )
        )
    db.commit()
    keep_owner_id = keep_owner.id
    r = _merge(client, admin, keep, other)
    assert r.status_code == 200, r.text
    assert [p.user_id for p in db.query(AdminPasskey)] == [keep_owner_id]


class TestMerge:
    def test_the_farmerim_pair_merges_into_the_shops_page(self, client, db, emails):
        admin = make_user(db, role="admin")
        keep, keep_owner, other, other_owner = _pair(db)
        keep.description = "מה שהחנות כתבה"
        keep.instagram = None
        other.description = "מה שהעובדת כתבה"
        other.instagram = "farmerim"
        db.add(Product(producer_id=other.id, name="סל ירקות"))
        db.commit()
        keep_id, other_id, staff_id, shop_id = (
            keep.id,
            other.id,
            other_owner.id,
            keep_owner.id,
        )

        r = _merge(client, admin, keep, other)
        assert r.status_code == 200, r.text
        assert r.json()["accounts_unlinked"] == 1

        db.expire_all()
        assert db.get(Producer, other_id) is None
        merged = db.get(Producer, keep_id)
        assert merged.name == "פרמרים", "the kept page's name stays"
        assert merged.description == "מה שהחנות כתבה", "the kept page's text wins"
        assert merged.instagram == "farmerim", "a blank is filled from the other page"
        names = sorted(
            p.name for p in db.query(Product).filter(Product.producer_id == keep_id)
        )
        assert "סל ירקות" in names
        staff = db.get(User, staff_id)
        assert staff.producer_id is None and staff.role == "consumer"
        assert db.get(User, shop_id).producer_id == keep_id
        assert (
            db.query(ProducerStaff).filter(ProducerStaff.user_id == staff_id).count()
            == 0
        ), "the other account is not made staff (D3)"
        assert (
            "other",
            STAFF,
            "פרמרים שירות",
            "o***@farmerim-example.com",
            True,
            False,
        ) in emails
        assert ("keep", SHOP, "פרמרים", "f***@example.com", True, False) in emails

    def test_a_same_name_product_keeps_the_kept_pages_one(self, client, db, emails):
        admin = make_user(db, role="admin")
        keep, _, other, _ = _pair(db)
        own = db.query(Product).filter(Product.producer_id == keep.id).first()
        db.add(Product(producer_id=other.id, name=own.name, description="של העובדת"))
        db.commit()
        keep_id, own_id = keep.id, own.id
        assert _merge(client, admin, keep, other).status_code == 200
        db.expire_all()
        rows = (
            db.query(Product)
            .filter(Product.producer_id == keep_id, Product.name == own.name)
            .all()
        )
        assert [p.id for p in rows] == [own_id]

    def test_pickup_points_stay_when_the_kept_page_has_some(self, client, db, emails):
        admin = make_user(db, role="admin")
        keep, _, other, _ = _pair(db)
        keep_id = keep.id
        before = {
            loc.id
            for loc in db.query(ProducerLocation).filter(
                ProducerLocation.producer_id == keep_id
            )
        }
        assert before, "control: the kept page has a pickup point"
        assert _merge(client, admin, keep, other).status_code == 200
        db.expire_all()
        after = {
            loc.id
            for loc in db.query(ProducerLocation).filter(
                ProducerLocation.producer_id == keep_id
            )
        }
        assert after == before

    def test_a_kept_draft_stays_a_draft_even_when_the_other_was_sent(
        self, client, db, emails
    ):
        # Her page is sent for review by her own click, not by the other
        # account's (Fable review: D5 dropped).
        admin = make_user(db, role="admin")
        keep, _, other, _ = _pair(db, keep_status="draft", other_status="pending")
        r = _merge(client, admin, keep, other)
        assert r.status_code == 200
        assert r.json()["status"] == "draft"

    def test_an_approved_kept_page_takes_nothing_and_only_loses_the_duplicate(
        self, client, db, emails
    ):
        admin = make_user(db, role="admin")
        keep, _, other, other_owner = _pair(
            db, keep_status="approved", other_status="pending"
        )
        keep.website = None
        other.website = "https://other-route.example.com"
        other.phone = keep.phone
        db.add(Product(producer_id=other.id, name="מוצר שלא נבדק"))
        db.commit()
        keep_id, other_id, staff_id = keep.id, other.id, other_owner.id
        before = sorted(
            p.name for p in db.query(Product).filter(Product.producer_id == keep_id)
        )

        r = _merge(client, admin, keep, other)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["status"] == "approved"
        assert body["content_moved"] is False and body["products_moved"] == 0
        db.expire_all()
        assert db.get(Producer, other_id) is None
        kept = db.get(Producer, keep_id)
        assert kept.website is None, "no unreviewed contact route on a live page"
        after = sorted(
            p.name for p in db.query(Product).filter(Product.producer_id == keep_id)
        )
        assert after == before
        assert db.get(User, staff_id).producer_id is None
        assert {e[0]: e[4] for e in emails} == {"other": False, "keep": False}

    def test_the_other_pages_staff_invites_do_not_move(self, client, db, emails):
        # A team member of the other page never gets access to the kept page's
        # orders: that is the kept owner's grant (D3 / Fable must-fix 4).
        from app.utils.clock import utc_now

        admin = make_user(db, role="admin")
        keep, _, other, _ = _pair(db)
        db.add(
            ProducerStaff(
                producer_id=other.id,
                invited_email="helper@example.com",
                expires_at=utc_now() + timedelta(days=3),
                status="pending",
            )
        )
        db.commit()
        keep_id = keep.id
        assert _merge(client, admin, keep, other).status_code == 200
        db.expire_all()
        assert (
            db.query(ProducerStaff).filter(ProducerStaff.producer_id == keep_id).count()
            == 0
        )
        assert db.query(ProducerStaff).count() == 0, "it died with the other row"

    def test_the_other_owner_gets_no_business_deleted_email(
        self, client, db, emails, monkeypatch
    ):
        calls = []
        monkeypatch.setattr(
            "app.services.booking_cancellations.queue_owner_delisted",
            lambda _bt, owners, *a, **kw: calls.append(list(owners)),
        )
        admin = make_user(db, role="admin")
        keep, _, other, _ = _pair(db)
        assert _merge(client, admin, keep, other).status_code == 200
        assert calls == [[]], "unlinked before the delete: no \"deleted\" email"

    def test_another_shops_product_sourced_from_the_other_page_points_to_the_kept_one(
        self, client, db, emails
    ):
        admin = make_user(db, role="admin")
        keep, _, other, _ = _pair(db)
        shop, _ = make_submit_ready_producer(db, status="approved", name="מכולת")
        sold = Product(
            producer_id=shop.id, name="ירקות של פרמרים", source_producer_id=other.id
        )
        db.add(sold)
        db.commit()
        sold_id, keep_id = sold.id, keep.id
        assert _merge(client, admin, keep, other).status_code == 200
        db.expire_all()
        assert db.get(Product, sold_id).source_producer_id == keep_id

    def test_kept_delivery_and_pickup_switches_are_never_overwritten(
        self, client, db, emails
    ):
        # Fable review: the kept page turned delivery and pickup on but has no
        # area or point saved yet; the other page's set-up must not replace it.
        admin = make_user(db, role="admin")
        keep, _, other, _ = _pair(db)
        db.query(ProducerLocation).filter(ProducerLocation.producer_id == keep.id).delete()
        keep.has_physical_location = True
        keep.by_arrangement = False
        keep.offers_delivery = True
        keep.delivery_fee = 25
        keep.delivery_min_order = 100
        other.offers_delivery = True
        other.delivery_fee = 99
        other.by_arrangement = True
        db.add(DeliveryArea(producer_id=other.id, city="חיפה", delivery_fee=99))
        db.commit()
        keep_id = keep.id
        assert _merge(client, admin, keep, other).status_code == 200
        db.expire_all()
        kept = db.get(Producer, keep_id)
        assert (kept.has_physical_location, kept.by_arrangement) == (True, False)
        assert (kept.delivery_fee, kept.delivery_min_order) == (25, 100)
        # Round 2: the rows still move (the kept page had none), its settings stay.
        assert db.query(DeliveryArea).filter(DeliveryArea.producer_id == keep_id).count() == 1
        assert db.query(ProducerLocation).filter(ProducerLocation.producer_id == keep_id).count() >= 1

    def test_a_kept_page_with_default_flags_and_no_point_gets_the_other_point(
        self, client, db, emails
    ):
        # Fable round 2: has_physical_location defaults to True; the other
        # page's pickup point must not be deleted with it (map pin lost).
        admin = make_user(db, role="admin")
        keep, _, other, _ = _pair(db)
        db.query(ProducerLocation).filter(ProducerLocation.producer_id == keep.id).delete()
        db.commit()
        keep_id = keep.id
        other_points = {
            (loc.city, loc.lat, loc.lng)
            for loc in db.query(ProducerLocation).filter(ProducerLocation.producer_id == other.id)
        }
        assert other_points, "control: the other page has a pickup point"
        assert _merge(client, admin, keep, other).status_code == 200
        db.expire_all()
        after = {
            (loc.city, loc.lat, loc.lng)
            for loc in db.query(ProducerLocation).filter(ProducerLocation.producer_id == keep_id)
        }
        assert after == other_points

    def test_delivery_and_pickup_move_when_the_kept_page_has_none(
        self, client, db, emails
    ):
        admin = make_user(db, role="admin")
        keep, _, other, _ = _pair(db)
        db.query(ProducerLocation).filter(ProducerLocation.producer_id == keep.id).delete()
        keep.has_physical_location = False
        keep.by_arrangement = False
        keep.pickup_points = False
        keep.offers_delivery = keep.has_delivery = keep.delivery_nationwide = False
        keep.partner_stores = ["פארמרים"]  # the location-mode CHECK
        other.offers_delivery = True
        other.delivery_fee = 30
        db.add(DeliveryArea(producer_id=other.id, city="חיפה", delivery_fee=30))
        db.commit()
        keep_id = keep.id
        other_points = db.query(ProducerLocation).filter(
            ProducerLocation.producer_id == other.id
        ).count()
        assert other_points, "control: the other page has a pickup point"
        assert _merge(client, admin, keep, other).status_code == 200
        db.expire_all()
        kept = db.get(Producer, keep_id)
        assert kept.offers_delivery is True and kept.delivery_fee == 30
        assert kept.has_physical_location is True
        assert db.query(DeliveryArea).filter(DeliveryArea.producer_id == keep_id).count() == 1
        assert (
            db.query(ProducerLocation).filter(ProducerLocation.producer_id == keep_id).count()
            == other_points
        )

    def test_moved_images_are_not_destroyed_with_the_other_page(
        self, client, db, emails, monkeypatch
    ):
        destroyed = []
        monkeypatch.setattr(
            "app.cloudinary_utils.destroy_image",
            lambda url, **kw: destroyed.append(url),
        )
        admin = make_user(db, role="admin")
        keep, _, other, _ = _pair(db)
        keep.logo_url = None
        other.logo_url = "https://res.cloudinary.com/x/image/upload/mehamakor/logo-other.jpg"
        other.images = ["https://res.cloudinary.com/x/image/upload/mehamakor/g-other.jpg"]
        db.add(
            Product(
                producer_id=other.id,
                name="לחם",
                image_url="https://res.cloudinary.com/x/image/upload/mehamakor/p-other.jpg",
            )
        )
        db.commit()
        keep_id = keep.id
        assert _merge(client, admin, keep, other).status_code == 200
        db.expire_all()
        kept = db.get(Producer, keep_id)
        assert kept.logo_url.endswith("logo-other.jpg")
        assert any(u.endswith("g-other.jpg") for u in kept.images)
        assert not [u for u in destroyed if u and "other" in u], destroyed

    def test_every_account_of_the_kept_page_is_told(self, client, db, emails):
        admin = make_user(db, role="admin")
        keep, _, other, _ = _pair(db)
        second = make_user(db, email="partner@farmerim-example.com")
        second.producer_id = keep.id
        db.commit()
        assert _merge(client, admin, keep, other).status_code == 200
        told = {e[1] for e in emails if e[0] == "keep"}
        assert told == {SHOP, "partner@farmerim-example.com"}

    def test_a_test_pair_sends_with_the_test_cause(self, client, db, emails):
        admin = make_user(db, role="admin")
        keep, _, other, _ = _pair(db)
        keep.is_test = True
        other.is_test = True
        db.commit()
        assert _merge(client, admin, keep, other).status_code == 200
        assert emails and all(e[5] is True for e in emails)


class TestRefusals:
    def _assert_untouched(self, db, keep_id, other_id, other_owner_id):
        db.expire_all()
        assert db.get(Producer, other_id) is not None
        assert db.get(User, other_owner_id).producer_id == other_id
        assert db.get(Producer, keep_id) is not None

    def test_non_admin_is_refused(self, client, db, emails):
        keep, keep_owner, other, _ = _pair(db)
        r = client.post(
            f"/admin/producers/{keep.id}/merge-owned",
            json={"other_producer_id": str(other.id)},
            headers=auth_header(keep_owner),
        )
        assert r.status_code == 403

    @pytest.mark.parametrize("status", ["approved", "inactive", "rejected"])
    def test_a_page_that_was_public_never_goes(self, client, db, emails, status):
        admin = make_user(db, role="admin")
        keep, _, other, other_owner = _pair(db, other_status=status)
        ids = (keep.id, other.id, other_owner.id)
        r = _merge(client, admin, keep, other)
        assert r.status_code == 409
        assert r.json()["detail"]["code"] == "merge_other_public"
        self._assert_untouched(db, *ids)
        assert emails == []

    def test_a_pending_page_that_was_live_before_never_goes(self, client, db, emails):
        # approved → rejected → sent again: pending, but it had a public URL.
        admin = make_user(db, role="admin")
        keep, _, other, other_owner = _pair(db)
        other.resubmission_count = 1
        db.commit()
        ids = (keep.id, other.id, other_owner.id)
        r = _merge(client, admin, keep, other)
        assert r.status_code == 409
        assert r.json()["detail"]["code"] == "merge_other_was_live"
        self._assert_untouched(db, *ids)

    def test_a_page_with_a_favourite_never_goes(self, client, db, emails):
        from app.models import Favorite

        admin = make_user(db, role="admin")
        keep, _, other, _ = _pair(db)
        fan = make_user(db)
        db.add(Favorite(user_id=fan.id, producer_id=other.id))
        db.commit()
        r = _merge(client, admin, keep, other)
        assert r.status_code == 409
        assert r.json()["detail"]["code"] == "merge_other_was_live"

    def test_an_ownerless_other_page_goes_to_the_draft_merge(self, client, db, emails):
        admin = make_user(db, role="admin")
        keep, _, other, other_owner = _pair(db)
        other_owner.producer_id = None
        db.commit()
        r = _merge(client, admin, keep, other)
        assert r.status_code == 409
        assert r.json()["detail"]["code"] == "merge_other_no_owner"

    def test_an_ownerless_kept_page_is_refused(self, client, db, emails):
        admin = make_user(db, role="admin")
        keep, keep_owner, other, _ = _pair(db)
        keep_owner.producer_id = None
        db.commit()
        r = _merge(client, admin, keep, other)
        assert r.status_code == 409
        assert r.json()["detail"]["code"] == "merge_keep_no_owner"

    def test_merging_a_page_into_itself_is_refused(self, client, db, emails):
        admin = make_user(db, role="admin")
        keep, _, _, _ = _pair(db)
        r = _merge(client, admin, keep, keep)
        assert r.status_code == 409
        assert r.json()["detail"]["code"] == "merge_same_page"

    def test_a_test_page_never_merges_into_a_real_one(self, client, db, emails):
        admin = make_user(db, role="admin")
        keep, _, other, _ = _pair(db)
        other.is_test = True
        db.commit()
        r = _merge(client, admin, keep, other)
        assert r.status_code == 409
        assert r.json()["detail"]["code"] == "merge_kind_mismatch"

    def test_an_open_order_on_the_other_page_blocks_before_any_write(
        self, client, db, emails
    ):
        from app.models import ProductOrder
        from app.utils.clock import utc_now

        admin = make_user(db, role="admin")
        keep, _, other, other_owner = _pair(db)
        now = utc_now()
        db.add(
            ProductOrder(
                producer_id=other.id,
                customer_name="דנה לוי",
                customer_phone="+972501234567",
                fulfilment="pickup",
                slot_start=now + timedelta(days=1),
                slot_end=now + timedelta(days=1, hours=2),
                estimated_total_agorot=8600,
                status="pending",
            )
        )
        db.commit()
        ids = (keep.id, other.id, other_owner.id)
        r = _merge(client, admin, keep, other)
        assert r.status_code == 409
        assert r.json()["detail"]["code"] == "merge_open_orders"
        self._assert_untouched(db, *ids)
        assert emails == []

    def test_an_unrelated_page_is_refused(self, client, db, emails):
        # Fable review: only a page the identity check pairs with this one.
        admin = make_user(db, role="admin")
        keep, _, other, other_owner = _pair(db)
        other.phone = "0541112233"
        for name in ("instagram", "website", "facebook", "contact_email"):
            setattr(other, name, None)
        db.commit()
        ids = (keep.id, other.id, other_owner.id)
        r = _merge(client, admin, keep, other)
        assert r.status_code == 409, r.text
        assert r.json()["detail"]["code"] == "merge_not_a_match"
        self._assert_untouched(db, *ids)

    def test_an_admin_linked_to_the_other_page_is_refused(self, client, db, emails):
        admin = make_user(db, role="admin")
        keep, _, other, other_owner = _pair(db)
        other_owner.role = "admin"
        db.commit()
        ids = (keep.id, other.id, other_owner.id)
        r = _merge(client, admin, keep, other)
        assert r.status_code == 409
        assert r.json()["detail"]["code"] == "merge_other_admin"
        self._assert_untouched(db, *ids)
        db.expire_all()
        assert db.get(User, ids[2]).role == "admin"

    @pytest.mark.parametrize(
        "live", ["rejection_reason", "resubmitted_at", "review", "order"]
    )
    def test_other_signs_of_a_public_past_refuse(self, client, db, emails, live):
        from app.models import ProducerReview

        admin = make_user(db, role="admin")
        keep, _, other, _ = _pair(db)
        fan = make_user(db)
        if live == "rejection_reason":
            other.rejection_reason = "חסרה תמונה"
        elif live == "resubmitted_at":
            from app.utils.clock import utc_now

            other.resubmitted_at = utc_now()
        elif live == "review":
            db.add(ProducerReview(producer_id=other.id, user_id=fan.id, stars=5, body="טעים מאוד"))
        else:
            db.add(_order(other, fan))
        db.commit()
        r = _merge(client, admin, keep, other)
        assert r.status_code == 409
        assert r.json()["detail"]["code"] == "merge_other_was_live"

    def test_too_many_recipes_is_refused(self, client, db, emails, monkeypatch):
        # A cap of -1 makes the (empty) count already over it: the check runs.
        monkeypatch.setattr(
            "app.services.owned_merge_policy.CAPPED", {"producer_recipes": -1}
        )
        admin = make_user(db, role="admin")
        keep, _, other, _ = _pair(db)
        r = _merge(client, admin, keep, other)
        assert r.status_code == 409
        assert r.json()["detail"]["code"] == "merge_too_many_rows"

    def test_too_many_products_is_refused(self, client, db, emails, monkeypatch):
        monkeypatch.setattr("app.routers.admin_owned_merge.MAX_PRODUCTS", 1)
        admin = make_user(db, role="admin")
        keep, _, other, _ = _pair(db)
        db.add(Product(producer_id=other.id, name="מוצר נוסף"))
        db.commit()
        r = _merge(client, admin, keep, other)
        assert r.status_code == 409
        assert r.json()["detail"]["code"] == "merge_too_many_products"


class TestList:
    def _get(self, client, admin, producer):
        return client.get(
            f"/admin/producers/{producer.id}/identity-matches",
            headers=auth_header(admin),
        )

    def test_the_other_page_is_listed_as_mergeable_with_its_reason(self, client, db):
        admin = make_user(db, role="admin")
        keep, _, other, _ = _pair(db)
        r = self._get(client, admin, keep)
        assert r.status_code == 200, r.text
        matches = r.json()["matches"]
        assert len(matches) == 1
        m = matches[0]
        assert m["producer_id"] == str(other.id)
        assert "phone" in m["reasons"]
        assert m["owner_email"] == STAFF
        assert m["can_merge"] is True and m["merge_blocked"] is None

    def test_from_the_other_side_an_approved_page_is_listed_but_not_mergeable(
        self, client, db
    ):
        admin = make_user(db, role="admin")
        keep, _, other, _ = _pair(db, keep_status="approved")
        m = self._get(client, admin, other).json()["matches"][0]
        assert m["producer_id"] == str(keep.id)
        assert m["can_merge"] is False
        assert "טיוטה" in m["merge_blocked"]

    def test_no_match_lists_nothing(self, client, db):
        admin = make_user(db, role="admin")
        keep, _ = make_submit_ready_producer(db)
        assert self._get(client, admin, keep).json() == {"matches": []}

    def test_non_admin_is_refused(self, client, db):
        keep, keep_owner, _, _ = _pair(db)
        assert self._get(client, keep_owner, keep).status_code == 403


class TestPolicyNames:
    """Every name the policy moves is a real column / child table, so a rename
    cannot turn a rule into a silent no-op."""

    def test_every_filled_column_exists(self):
        from app.services import owned_merge_policy as pol

        named = [*pol.FILL_FROM_OTHER, *pol.SECOND_PHONE, *pol.PLACE]
        columns = {c.name for c in Producer.__table__.columns}
        assert set(named) - columns == set()
        assert len(named) == len(set(named))

    def test_every_moved_table_is_a_child_table(self):
        from app.services import draft_merge_policy as base
        from app.services import owned_merge_policy as pol

        tables = set(base.producer_child_tables())
        assert len(tables) > 20, "control: the metadata walk found the child tables"
        assert pol.APPEND_MOVED - tables == set()
        assert set(pol.CAPPED) <= pol.APPEND_MOVED
