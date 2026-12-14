"""MEH-4461 (PR D) — order staff (MEH-3526) may hand a surprise bag or a
group-buy code over, and nothing else on those two tools.

Sapir's choice, 09/12/2026: «נמסר» only. «לא הגיע», paid and cancel stay the
owner's. Staff read the codes they need at the counter (today's bag
reservations, the business's group buys, one group's pickup codes); the reads
carry no buyer identity (MEH-1651), the same as the owner's.

Each allow test was red on the old code (owner-only checks → 403); the deny
tests guard that the widening stopped at «נמסר» (PR body has both runs).
"""

# ruff: noqa: F811 — fixtures reused from test_rescue.py are injected by name.
from datetime import timedelta

from conftest import auth_header, make_user

from app.models.models import RescueOrder
from app.models.producer_staff import ProducerStaff
from app.utils.clock import utc_now
from test_group_buys_api import _producer_user
from test_meh3735_group_buy_no_show import _commit, _ended_group
from test_rescue import _seed_offer, rescue_on, shop  # noqa: F401


def _staff(db, producer_id, email, status="active"):
    person = make_user(db, email=email, name="נועה כהן")
    db.add(
        ProducerStaff(
            producer_id=producer_id,
            user_id=person.id,
            invited_email=person.email,
            expires_at=utc_now() + timedelta(days=7),
            status=status,
        )
    )
    db.commit()
    return person


def _bag(db, shop, code="4321"):
    offer = _seed_offer(db, shop["location"])
    buyer = make_user(db, email=f"bag-buyer-{code}@example.com", name="Dana Secret")
    order = RescueOrder(
        offer_id=offer.id, user_id=buyer.id, qty=1, pickup_code=code, status="reserved"
    )
    db.add(order)
    db.commit()
    db.refresh(order)
    return offer, order


class TestSurpriseBag:
    def test_staff_hand_a_bag_over(self, client, db, shop, rescue_on):
        staff = _staff(db, shop["producer"].id, "bag-staff1@example.com")
        _, order = _bag(db, shop)
        r = client.post(f"/rescue/orders/{order.id}/handed", headers=auth_header(staff))
        assert r.status_code == 200, r.text
        assert r.json()["handed_at"] is not None
        assert "user_id" not in r.json()  # codes, never who (MEH-1651)

    def test_staff_read_todays_codes_without_the_buyer(
        self, client, db, shop, rescue_on
    ):
        staff = _staff(db, shop["producer"].id, "bag-staff2@example.com")
        _bag(db, shop, code="7788")
        r = client.get("/producers/me/rescue/orders", headers=auth_header(staff))
        assert r.status_code == 200, r.text
        assert [o["pickup_code"] for o in r.json()] == ["7788"]
        assert "Dana" not in r.text and "bag-buyer" not in r.text

    def test_staff_cannot_mark_a_no_show(self, client, db, shop, rescue_on):
        staff = _staff(db, shop["producer"].id, "bag-staff3@example.com")
        offer, order = _bag(db, shop)
        offer.pickup_start = utc_now() - timedelta(hours=3)
        offer.pickup_end = utc_now() - timedelta(hours=1)
        db.commit()
        r = client.post(
            f"/rescue/orders/{order.id}/no-show", headers=auth_header(staff)
        )
        assert r.status_code == 403
        db.refresh(order)
        assert order.status == "reserved"

    def test_staff_cannot_mark_paid(self, client, db, shop, rescue_on):
        staff = _staff(db, shop["producer"].id, "bag-staff4@example.com")
        _, order = _bag(db, shop)
        r = client.post(
            f"/rescue/orders/{order.id}/paid",
            json={"paid": True},
            headers=auth_header(staff),
        )
        assert r.status_code == 403

    def test_staff_cannot_cancel_the_bag(self, client, db, shop, rescue_on):
        staff = _staff(db, shop["producer"].id, "bag-staff5@example.com")
        offer, _ = _bag(db, shop)
        r = client.post(f"/rescue/offers/{offer.id}/cancel", headers=auth_header(staff))
        assert r.status_code == 403

    def test_staff_of_another_business_cannot_hand_over(
        self, client, db, shop, rescue_on
    ):
        other, _ = _producer_user(db, email="bag-other-owner@example.com")
        staff = _staff(db, other.id, "bag-staff6@example.com")
        _, order = _bag(db, shop)
        r = client.post(f"/rescue/orders/{order.id}/handed", headers=auth_header(staff))
        assert r.status_code == 403
        listed = client.get("/producers/me/rescue/orders", headers=auth_header(staff))
        assert listed.status_code == 200
        assert listed.json() == []

    def test_revoked_staff_are_out(self, client, db, shop, rescue_on):
        staff = _staff(
            db, shop["producer"].id, "bag-staff7@example.com", status="revoked"
        )
        _, order = _bag(db, shop)
        r = client.post(f"/rescue/orders/{order.id}/handed", headers=auth_header(staff))
        assert r.status_code == 403
        listed = client.get("/producers/me/rescue/orders", headers=auth_header(staff))
        assert listed.status_code == 403

    def test_the_owner_still_hands_over_and_reads(self, client, db, shop, rescue_on):
        _, order = _bag(db, shop, code="1212")
        owner = auth_header(shop["owner"])
        listed = client.get("/producers/me/rescue/orders", headers=owner)
        assert [o["pickup_code"] for o in listed.json()] == ["1212"]
        r = client.post(f"/rescue/orders/{order.id}/handed", headers=owner)
        assert r.status_code == 200

    def test_pending_staff_are_not_in_yet(self, client, db, shop, rescue_on):
        staff = _staff(
            db, shop["producer"].id, "bag-staff8@example.com", status="pending"
        )
        _, order = _bag(db, shop)
        r = client.post(f"/rescue/orders/{order.id}/handed", headers=auth_header(staff))
        assert r.status_code == 403
        listed = client.get("/producers/me/rescue/orders", headers=auth_header(staff))
        assert listed.status_code == 403

    def test_staff_of_a_business_with_no_owner_are_out(
        self, client, db, shop, rescue_on
    ):
        staff = _staff(db, shop["producer"].id, "bag-staff9@example.com")
        _, order = _bag(db, shop)
        shop["owner"].producer_id = None
        db.commit()
        r = client.post(f"/rescue/orders/{order.id}/handed", headers=auth_header(staff))
        assert r.status_code == 403

    def test_an_admin_still_hands_over(self, client, db, shop, rescue_on):
        admin = make_user(db, role="admin", email="bag-admin@example.com")
        _, order = _bag(db, shop)
        r = client.post(f"/rescue/orders/{order.id}/handed", headers=auth_header(admin))
        assert r.status_code == 200

    def test_a_producer_without_a_business_keeps_its_403(self, client, db, rescue_on):
        lone = make_user(db, role="producer", email="bag-lone@example.com")
        r = client.get("/producers/me/rescue/orders", headers=auth_header(lone))
        assert r.status_code == 403


class TestGroupBuy:
    def test_staff_hand_a_code_over(self, client, db):
        producer, _ = _producer_user(db, email="gb-owner1@example.com")
        staff = _staff(db, producer.id, "gb-staff1@example.com")
        gb = _ended_group(db, producer)
        commit = _commit(db, gb, make_user(db, email="gb-buyer1@example.com"), "0101")
        r = client.post(
            f"/group-buys/{gb.id}/commits/{commit.id}/handed",
            headers=auth_header(staff),
        )
        assert r.status_code == 200, r.text
        assert r.json()["handed_at"] is not None

    def test_staff_read_the_groups_and_the_codes_without_the_buyer(self, client, db):
        producer, _ = _producer_user(db, email="gb-owner2@example.com")
        staff = _staff(db, producer.id, "gb-staff2@example.com")
        gb = _ended_group(db, producer)
        buyer = make_user(db, email="gb-buyer2@example.com", name="Dana Secret")
        _commit(db, gb, buyer, "0202")
        mine = client.get("/producers/me/group-buys", headers=auth_header(staff))
        assert mine.status_code == 200, mine.text
        assert [row["id"] for row in mine.json()] == [str(gb.id)]
        codes = client.get(
            f"/producers/me/group-buys/{gb.id}/pickups", headers=auth_header(staff)
        )
        assert codes.status_code == 200, codes.text
        assert [p["pickup_code"] for p in codes.json()["pickups"]] == ["0202"]
        for r in (mine, codes):
            assert "Dana" not in r.text and "gb-buyer2" not in r.text

    def test_staff_cannot_mark_a_no_show(self, client, db):
        producer, _ = _producer_user(db, email="gb-owner3@example.com")
        staff = _staff(db, producer.id, "gb-staff3@example.com")
        gb = _ended_group(db, producer)
        commit = _commit(db, gb, make_user(db, email="gb-buyer3@example.com"), "0303")
        r = client.post(
            f"/group-buys/{gb.id}/commits/{commit.id}/no-show",
            headers=auth_header(staff),
        )
        assert r.status_code == 403
        db.refresh(commit)
        assert commit.no_show_at is None

    def test_staff_of_another_business_are_refused(self, client, db):
        producer, _ = _producer_user(db, email="gb-owner4@example.com")
        other, _ = _producer_user(db, email="gb-other4@example.com")
        staff = _staff(db, other.id, "gb-staff4@example.com")
        gb = _ended_group(db, producer)
        commit = _commit(db, gb, make_user(db, email="gb-buyer4@example.com"), "0404")
        handed = client.post(
            f"/group-buys/{gb.id}/commits/{commit.id}/handed",
            headers=auth_header(staff),
        )
        codes = client.get(
            f"/producers/me/group-buys/{gb.id}/pickups", headers=auth_header(staff)
        )
        mine = client.get("/producers/me/group-buys", headers=auth_header(staff))
        assert handed.status_code == 403
        assert codes.status_code == 403
        assert str(gb.id) not in mine.text

    def test_revoked_staff_are_out(self, client, db):
        producer, _ = _producer_user(db, email="gb-owner5@example.com")
        staff = _staff(db, producer.id, "gb-staff5@example.com", status="revoked")
        gb = _ended_group(db, producer)
        commit = _commit(db, gb, make_user(db, email="gb-buyer5@example.com"), "0505")
        handed = client.post(
            f"/group-buys/{gb.id}/commits/{commit.id}/handed",
            headers=auth_header(staff),
        )
        mine = client.get("/producers/me/group-buys", headers=auth_header(staff))
        assert handed.status_code == 403
        assert mine.status_code == 403

    def test_revoked_or_pending_staff_cannot_read_the_codes(self, client, db):
        producer, _ = _producer_user(db, email="gb-owner6@example.com")
        gb = _ended_group(db, producer)
        _commit(db, gb, make_user(db, email="gb-buyer6@example.com"), "0606")
        for i, status in enumerate(("revoked", "pending")):
            staff = _staff(db, producer.id, f"gb-staff6{i}@example.com", status=status)
            codes = client.get(
                f"/producers/me/group-buys/{gb.id}/pickups", headers=auth_header(staff)
            )
            assert codes.status_code == 403, status

    def test_the_owner_still_reads_and_hands_over(self, client, db):
        producer, owner = _producer_user(db, email="gb-owner7@example.com")
        gb = _ended_group(db, producer)
        commit = _commit(db, gb, make_user(db, email="gb-buyer7@example.com"), "0707")
        mine = client.get("/producers/me/group-buys", headers=auth_header(owner))
        assert [row["id"] for row in mine.json()] == [str(gb.id)]
        handed = client.post(
            f"/group-buys/{gb.id}/commits/{commit.id}/handed",
            headers=auth_header(owner),
        )
        assert handed.status_code == 200

    def test_a_producer_without_a_business_keeps_its_403(self, client, db):
        lone = make_user(db, role="producer", email="gb-lone@example.com")
        r = client.get("/producers/me/group-buys", headers=auth_header(lone))
        assert r.status_code == 403
