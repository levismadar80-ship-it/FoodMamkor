"""MEH-4467: a branch, or a courier, gets only its own orders.

One rule (services/order_scope.py) is used by the order list, every action on
an order, the new-order alert, «מה להכין», the counter hand-over and the
WhatsApp / email copies. Each is reached here the way a person reaches it.
"""

from datetime import timedelta
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.routing import APIRoute
from sqlalchemy import inspect

from app.database import engine
from app.main import app
from app.models import ProducerLocation
from app.models.order_destinations import (
    ProducerOrderDestination,
    ProductOrderDestinationDelivery,
)
from app.models.producer_staff import ORDER_SCOPES, ProducerStaff
from app.models.product_orders import ProductOrder, ProductOrderItem
from app.services import business_push
from app.services import order_destination_outbox as copies
from app.services import product_daily_stock
from app.services.order_access import require_order_access
from app.services.order_scope import OrderScope
from app.utils.clock import utc_now
from _meh4467_alembic_ops import TestOps, load_revision
from tests._test_meh3263_order_route__common import (  # noqa: F401
    Shop,
    flag_on,
    slot_of,
    stored_order,
    valid_order_payload,
)
from tests.conftest import auth_header, make_user

STAFF = "/producers/me/staff"
ORDERS = "/producers/me/product-orders"
DESTINATIONS = "/producers/me/order-destinations"


class Branches:
    """A shop with two pickup points and one order of each kind."""

    def __init__(self, db):
        self.shop = Shop(db)
        self.north, self.south = (
            ProducerLocation(
                producer_id=self.shop.producer.id, kind="pickup", city=city, label=name
            )
            for city, name in (("חיפה", "צפון"), ("באר שבע", "דרום"))
        )
        db.add_all([self.north, self.south])
        db.commit()
        self.orders = {
            "main": stored_order(db, self.shop),
            "north": stored_order(db, self.shop, pickup_location_id=self.north.id),
            # Another customer: a helper may mark the punch gift of her own.
            "south": stored_order(
                db,
                self.shop,
                pickup_location_id=self.south.id,
                customer_phone="0529999999",
            ),
            "delivery": stored_order(db, self.shop, fulfilment="delivery"),
            "shipping": stored_order(db, self.shop, fulfilment="shipping"),
        }
        for order in self.orders.values():
            db.add(
                ProductOrderItem(
                    order_id=order.id,
                    product_id=self.shop.bread.id,
                    name="חלה",
                    unit_price_agorot=2800,
                    price_unit="unit",
                    qty=1,
                )
            )
        db.commit()

    def names(self, ids):
        by_id = {str(o.id): name for name, o in self.orders.items()}
        return {by_id[str(i)] for i in ids}

    def staff(self, db, scope="all", point=None):
        person = make_user(db, email=f"{scope}-{self.shop.id[:8]}@example.com")
        row = ProducerStaff(
            producer_id=self.shop.producer.id,
            user_id=person.id,
            invited_email=person.email,
            expires_at=utc_now() + timedelta(days=7),
            status="active",
            orders_scope=scope,
            pickup_location_id=point,
        )
        db.add(row)
        db.commit()
        return person, row


@pytest.fixture
def branches(db, flag_on):  # noqa: F811
    return Branches(db)


EVERY = {"main", "north", "south", "delivery", "shipping"}
SEEN = [
    ("all", False, EVERY),
    ("point", True, {"north"}),
    # Her point was deleted: nothing, never every order.
    ("point", False, set()),
    ("deliveries", False, {"delivery", "shipping"}),
]


@pytest.mark.parametrize("kind, with_point, seen", SEEN)
def test_the_rule_reads_the_same_in_python_and_in_sql(
    db, branches, kind, with_point, seen
):
    scope = OrderScope(kind, branches.north.id if with_point else None)
    mine = db.query(ProductOrder).filter(
        ProductOrder.producer_id == branches.shop.producer.id
    )
    assert branches.names(o.id for o in scope.narrow(mine)) == seen
    assert branches.names(o.id for o in mine if scope.covers_order(o)) == seen


@pytest.mark.parametrize(
    ("scope", "status"), [("all", 201), ("deliveries", 403), ("point", 403)]
)
def test_staff_add_only_orders_they_would_see(client, db, branches, scope, status):
    """MEH-4900: a collected order at the main address."""
    point = branches.north.id if scope == "point" else None
    person, _ = branches.staff(db, scope, point)
    body = valid_order_payload(branches.shop, slot_of(client, branches.shop), None)
    body.pop("code")
    got = client.post(f"{ORDERS}/manual", json=body, headers=auth_header(person))
    assert got.status_code == status, got.text


def test_the_only_pickup_point_needs_no_id_from_the_form(
    client, db, branches, monkeypatch
):
    """The form sends a point only when there are two: the slot's own counts."""
    from app.services import product_order_create as create  # noqa: PLC0415

    real = create.order_places.order_place
    monkeypatch.setattr(
        create.order_places,
        "order_place",
        lambda *a, **k: {**real(*a, **k), "pickup_location_id": branches.north.id},
    )
    person, _ = branches.staff(db, "point", branches.north.id)
    body = valid_order_payload(branches.shop, slot_of(client, branches.shop), None)
    body.pop("code")
    assert "pickup_location_id" not in body
    got = client.post(f"{ORDERS}/manual", json=body, headers=auth_header(person))
    assert got.status_code == 201, got.text


@pytest.mark.parametrize("kind, with_point, seen", SEEN)
def test_staff_see_only_their_orders(client, db, branches, kind, with_point, seen):
    person, _ = branches.staff(db, kind, branches.north.id if with_point else None)
    headers = auth_header(person)
    for path in (ORDERS, f"{ORDERS}/board"):
        got = client.get(path, headers=headers)
        assert got.status_code == 200, got.text
        assert branches.names(o["id"] for o in got.json()["orders"]) == seen
    # The owner is never narrowed.
    own = client.get(ORDERS, headers=branches.shop.headers).json()["orders"]
    assert branches.names(o["id"] for o in own) == EVERY


def test_staff_cannot_touch_another_branchs_order(client, db, branches):
    person, _ = branches.staff(db, "point", branches.north.id)
    south, north = branches.orders["south"], branches.orders["north"]
    headers = auth_header(person)
    refused = client.post(f"{ORDERS}/{south.id}/confirm", json={}, headers=headers)
    assert refused.status_code == 404
    db.refresh(south)
    assert south.status == "pending"
    done = client.post(f"{ORDERS}/{north.id}/confirm", json={}, headers=headers)
    assert done.status_code == 200, done.text


def _order_routes():
    """Every route order staff reach that names one order, from the app itself:
    a new one that forgets the scope fails here without anyone listing it."""

    def walk(routes):
        for route in routes:
            if hasattr(route, "original_router"):
                yield from walk(route.original_router.routes)
            elif isinstance(route, APIRoute):
                yield route

    def uses(dependant):
        return any(
            d.call is require_order_access or uses(d) for d in dependant.dependencies
        )

    return [
        (method, route.path)
        for route in walk(app.routes)
        if "{order_id}" in route.path and uses(route.dependant)
        for method in route.methods
    ]


# What a route needs beyond {} to get past its own body check.
BODIES = {
    "propose-change": {"note": "קודם", "total_agorot": 100},
    "paid": {"paid": True},
    "payments": {"amount_agorot": 100, "method": "cash"},
    "lines": {"seen": [], "keep": []},
    "late": {"starts": "23:55"},
    "tracking": {"tracking_number": None},
    "answer": {"accept": True, "asked_at": "2026-11-18T10:00:00Z"},
}


def test_no_order_route_opens_another_branchs_order(client, db, branches):
    person, _ = branches.staff(db, "point", branches.north.id)
    south = branches.orders["south"].id
    routes = _order_routes()
    assert len(routes) >= 13
    for method, path in routes:
        url = path.replace("{order_id}", str(south)).replace(
            "{payment_id}", str(uuid4())
        )
        body = BODIES.get(path.rsplit("/", 1)[-1], {})
        kwargs = {} if method in ("GET", "DELETE") else {"json": body}
        got = client.request(method, url, headers=auth_header(person), **kwargs)
        assert got.status_code == 404, (method, path, got.status_code, got.text)
    bulk = client.post(
        f"{ORDERS}/bulk",
        json={"action": "confirm", "order_ids": [str(south)]},
        headers=auth_header(person),
    )
    assert bulk.status_code == 200, bulk.text
    assert bulk.json() == {"orders": [], "skipped": 1}
    db.refresh(branches.orders["south"])
    assert branches.orders["south"].status == "pending"


def test_a_branch_marks_the_punch_gift_of_its_own_customer_only(client, db, branches):
    """The order that filled the card may be another branch's: an order of the
    same customer at her branch lets her hand the gift, another's does not."""
    person, _ = branches.staff(db, "point", branches.north.id)
    south, north = branches.orders["south"], branches.orders["north"]

    def mark():
        return client.post(
            f"{ORDERS}/{south.id}/punch-gift",
            json={"given": True},
            headers=auth_header(person),
        )

    assert mark().status_code == 404
    south.customer_phone = north.customer_phone
    db.commit()
    got = mark()
    # Past the scope: the card itself is not full.
    assert got.status_code == 409, got.text
    assert "punch_card_not_filled" in got.text


def test_sold_out_by_a_branch_leaves_the_other_branches_alone(client, db, branches):
    person, _ = branches.staff(db, "point", branches.north.id)
    north = branches.orders["north"]
    day = product_daily_stock.israel_day(north.slot_start)
    got = client.post(
        f"{ORDERS}/sold-out",
        json={"product_id": str(branches.shop.bread.id), "day": str(day)},
        headers=auth_header(person),
    )
    assert got.status_code == 200, got.text
    touched = [o["id"] for o in got.json()["changed"] + got.json()["closed"]]
    assert branches.names(touched) == {"north"}
    db.refresh(branches.orders["south"])
    assert branches.orders["south"].status == "pending"


def test_what_to_prepare_counts_only_her_orders(client, db, branches):
    day = product_daily_stock.israel_day(branches.orders["north"].slot_start)

    def waiting(scope):
        days = product_daily_stock.prep_list(db, branches.shop.producer.id, day, scope)
        return sum(line["waiting"] for d in days for line in d["lines"])

    assert waiting(OrderScope()) == 5
    assert waiting(OrderScope("point", branches.north.id)) == 1
    assert waiting(OrderScope("deliveries")) == 2


def test_a_new_order_alerts_only_the_people_who_handle_it(db, branches, monkeypatch):
    from tests.test_meh4650_order_push import add_device, sub_json

    heard: list[tuple[str, int]] = []
    monkeypatch.setattr(
        "app.services.push.send_push_notification",
        lambda sub, **kw: heard.append((sub["endpoint"], kw["app_badge"])),
    )
    shop = branches.shop
    add_device(db, shop, n=1)  # the owner
    add_device(db, shop, branches.staff(db, "point", branches.north.id)[0], n=2)
    add_device(db, shop, branches.staff(db, "deliveries")[0], n=3)

    def alerted(name):
        heard.clear()
        business_push.push_new_order(db, branches.orders[name], shop.producer)
        return sorted(heard)

    one, two, three = (sub_json(n)["endpoint"] for n in (1, 2, 3))
    # The number on the app icon counts what that person can open.
    assert alerted("north") == [(one, 5), (two, 1)]
    assert alerted("south") == [(one, 5)]
    assert alerted("delivery") == [(one, 5), (three, 2)]


def test_a_courier_address_gets_deliveries_only(db, branches):
    dest = ProducerOrderDestination(
        producer_id=branches.shop.producer.id,
        channel="email",
        address="courier@example.com",
        orders_scope="deliveries",
        verified_at=utc_now(),
    )
    db.add(dest)
    db.commit()
    heard = {
        name
        for name, order in branches.orders.items()
        if copies._live_destinations(db, order)
    }
    assert heard == {"delivery", "shipping"}


def test_a_waiting_copy_is_dropped_when_its_address_is_narrowed(db, branches):
    """Owed while it got every order, sent after the owner chose one branch."""
    dest = ProducerOrderDestination(
        producer_id=branches.shop.producer.id,
        channel="email",
        address="later@example.com",
        step=2,
        verified_at=utc_now(),
    )
    db.add(dest)
    db.commit()
    south = branches.orders["south"]

    def skipped(kind):
        row = ProductOrderDestinationDelivery(
            order_id=south.id, destination_id=dest.id, kind=kind
        )
        return copies._skip_code(db, row, dest, south)

    assert skipped("new_order") is None
    dest.orders_scope, dest.pickup_location_id = "point", branches.north.id
    db.commit()
    assert skipped("new_order") == "not_relevant"
    # An order it did get: the cancel still reaches it.
    south.status = "cancelled"
    assert skipped("buyer_cancelled") is None


def test_someone_removed_a_moment_ago_is_not_treated_as_the_owner(db, branches):
    person, row = branches.staff(db)
    row.status = "revoked"
    db.commit()
    producer_id = branches.shop.producer.id
    assert business_push._device_scope(db, person.id, producer_id) is None


def test_the_counter_lists_follow_the_branch(client, db, branches):
    from tests.test_meh3735_group_buy_no_show import _commit, _ended_group

    group = _ended_group(db, branches.shop.producer)
    group.pickup_location_id = branches.south.id
    commit = _commit(db, group, make_user(db, email="gb-scope@example.com"), "0101")
    db.commit()
    north, _ = branches.staff(db, "point", branches.north.id)
    url = f"/group-buys/{group.id}/commits/{commit.id}/handed"
    listed = client.get("/producers/me/group-buys", headers=auth_header(north))
    assert listed.json() == []
    assert client.post(url, headers=auth_header(north)).status_code == 403
    row = db.query(ProducerStaff).filter_by(user_id=north.id).one()
    row.pickup_location_id = branches.south.id
    db.commit()
    assert client.post(url, headers=auth_header(north)).status_code == 200


def test_todays_bag_codes_follow_the_branch(client, db, branches, monkeypatch):
    from app.models.rescue import RescueOrder
    from tests.test_meh4461_staff_hand_over import _seed_offer

    monkeypatch.setattr("app.services.rescue_reads.settings.rescue_bags_enabled", True)
    offer = _seed_offer(db, branches.south)
    buyer = make_user(db, email="bag-scope@example.com")
    bag = RescueOrder(
        offer_id=offer.id,
        user_id=buyer.id,
        qty=1,
        pickup_code="4321",
        status="reserved",
    )
    db.add(bag)
    person, row = branches.staff(db, "point", branches.north.id)
    headers, codes = auth_header(person), "/producers/me/rescue/orders"
    handed = f"/rescue/orders/{bag.id}/handed"
    assert client.get(codes, headers=headers).json() == []
    assert client.post(handed, headers=headers).status_code in (403, 404)
    row.pickup_location_id = branches.south.id
    db.commit()
    assert len(client.get(codes, headers=headers).json()) == 1
    assert client.post(handed, headers=headers).status_code == 200


# --- the owner's choice ---------------------------------------------------------


def test_the_owner_changes_which_orders_a_member_gets(client, db, branches):
    _, row = branches.staff(db)
    url, headers = f"{STAFF}/{row.id}", branches.shop.headers
    point = {"orders_scope": "point", "pickup_location_id": str(branches.north.id)}
    got = client.patch(url, json=point, headers=headers)
    assert got.status_code == 200, got.text
    assert got.json()["orders_scope"] == "point"
    assert got.json()["pickup_location_id"] == str(branches.north.id)
    # Back to deliveries: the point does not stay behind and win.
    got = client.patch(url, json={"orders_scope": "deliveries"}, headers=headers)
    assert (got.json()["orders_scope"], got.json()["pickup_location_id"]) == (
        "deliveries",
        None,
    )


def test_an_invite_carries_the_choice_and_a_resend_keeps_it(
    client, db, branches, monkeypatch
):
    monkeypatch.setattr(
        "app.routers.producer_staff.send_staff_invite_email", lambda *a, **k: None
    )
    headers = branches.shop.headers
    body = {"email": "new-branch@example.com", "orders_scope": "deliveries"}
    assert client.post(STAFF, json=body, headers=headers).status_code == 200
    again = client.post(STAFF, json={"email": body["email"]}, headers=headers)
    assert again.json()["orders_scope"] == "deliveries"


def test_a_point_or_a_member_of_another_business_is_refused(client, db, branches):
    other = Branches(db)
    _, mine = branches.staff(db)
    _, theirs = other.staff(db)
    headers = branches.shop.headers
    foreign = {"orders_scope": "point", "pickup_location_id": str(other.north.id)}
    for body in (foreign, {"orders_scope": "point"}):
        got = client.patch(f"{STAFF}/{mine.id}", json=body, headers=headers)
        assert got.status_code == 404
    got = client.patch(
        f"{STAFF}/{theirs.id}", json={"orders_scope": "deliveries"}, headers=headers
    )
    assert got.status_code == 404
    db.refresh(theirs)
    assert theirs.orders_scope == "all"


def test_an_empty_change_is_refused_and_keeps_the_choice(client, db, branches):
    _, row = branches.staff(db, "deliveries")
    got = client.patch(f"{STAFF}/{row.id}", json={}, headers=branches.shop.headers)
    assert got.status_code == 422
    db.refresh(row)
    assert row.orders_scope == "deliveries"


def test_staff_cannot_widen_their_own_scope(client, db, branches):
    person, row = branches.staff(db, "point", branches.north.id)
    got = client.patch(
        f"{STAFF}/{row.id}", json={"orders_scope": "all"}, headers=auth_header(person)
    )
    assert got.status_code == 403


def test_an_address_changes_without_confirming_again(client, db, branches):
    dest = ProducerOrderDestination(
        producer_id=branches.shop.producer.id,
        channel="email",
        address="desk@example.com",
        verified_at=utc_now(),
    )
    db.add(dest)
    db.commit()
    url = f"{DESTINATIONS}/{dest.id}"
    body = {"pickup_location_id": str(branches.south.id)}
    got = client.patch(url, json=body, headers=branches.shop.headers)
    assert got.status_code == 200, got.text
    assert got.json()["orders_scope"] == "point"
    assert got.json()["verified_at"] is not None
    stranger = Shop(db)
    got = client.patch(url, json={"orders_scope": "all"}, headers=stranger.headers)
    assert got.status_code == 404


def test_making_an_address_a_backup_keeps_which_orders_it_gets(client, db, branches):
    dest = ProducerOrderDestination(
        producer_id=branches.shop.producer.id,
        channel="email",
        address="desk@example.com",
        verified_at=utc_now(),
        orders_scope="deliveries",
    )
    db.add(dest)
    db.commit()
    url, headers = f"{DESTINATIONS}/{dest.id}", branches.shop.headers
    for body in ({"step": 2}, {"step": 2, "orders_scope": None}):
        got = client.patch(url, json=body, headers=headers)
        assert got.status_code == 200, got.text
        assert (got.json()["step"], got.json()["orders_scope"]) == (2, "deliveries")
        assert got.json()["verified_at"] is not None
    # And the other way: the scope alone keeps the backup a backup.
    got = client.patch(url, json={"orders_scope": "all"}, headers=headers)
    assert (got.json()["step"], got.json()["orders_scope"]) == (2, "all")
    assert client.patch(url, json={}, headers=headers).status_code == 422
    assert client.patch(url, json={"step": 3}, headers=headers).status_code == 422


def test_deleting_the_point_keeps_the_person_with_no_orders(client, db, branches):
    person, row = branches.staff(db, "point", branches.north.id)
    db.delete(db.get(ProducerLocation, branches.north.id))
    db.commit()
    db.refresh(row)
    assert (row.status, row.orders_scope, row.pickup_location_id) == (
        "active",
        "point",
        None,
    )
    got = client.get(ORDERS, headers=auth_header(person))
    assert (got.status_code, got.json()["orders"]) == (200, [])


# --- the migration ----------------------------------------------------------------


def test_the_columns_go_down_and_up_again(db, monkeypatch):
    versions = Path(__file__).resolve().parents[1] / "backend" / "alembic" / "versions"
    (path,) = versions.glob("*_f2d6b9e4a1c7_*.py")
    revision = load_revision(path.name)
    db.rollback()

    def shape(conn):
        look = inspect(conn)
        return {
            table: (
                {c["name"]: str(c["type"]) for c in look.get_columns(table)},
                {c["name"]: c["sqltext"] for c in look.get_check_constraints(table)},
                {i["name"] for i in look.get_indexes(table)},
                {f["name"]: f["options"] for f in look.get_foreign_keys(table)},
            )
            for table in revision.TABLES
        }

    with engine.connect() as conn:
        trans = conn.begin()
        try:
            before = shape(conn)
            # The index is built CONCURRENTLY in an autocommit block; TestOps
            # runs the same steps inside this transaction so it rolls back.
            monkeypatch.setattr(revision, "op", TestOps(conn))
            revision.downgrade()
            gone = shape(conn)
            assert all("orders_scope" not in gone[t][0] for t in revision.TABLES)
            revision.upgrade()
            assert shape(conn) == before
        finally:
            trans.rollback()
    assert {"all", "point", "deliveries"} == set(ORDER_SCOPES)


@pytest.mark.parametrize("scope", ["point", "all"])  # "all": set by an admin before
def test_deleting_the_point_keeps_the_address_and_its_opt_out(
    client, db, branches, scope
):
    """The row says who asked us to stop: gone with the point, the owner could
    add the address again."""
    dest = ProducerOrderDestination(
        producer_id=branches.shop.producer.id,
        channel="email",
        address="desk@example.com",
        orders_scope=scope,
        pickup_location_id=branches.north.id,
        verified_at=utc_now(),
        paused_at=utc_now(),
        pause_reason="opted_out",
    )
    db.add(dest)
    db.commit()
    got = client.delete(
        f"/producers/me/locations/{branches.north.id}", headers=branches.shop.headers
    )
    assert got.status_code in (200, 204), got.text
    db.expire_all()
    kept = db.query(ProducerOrderDestination).one()
    assert (kept.orders_scope, kept.pickup_location_id) == ("point", None)
    again = {"channel": "email", "address": "desk@example.com"}
    client.delete(f"{DESTINATIONS}/{kept.id}", headers=branches.shop.headers)
    got = client.post(DESTINATIONS, json=again, headers=branches.shop.headers)
    assert got.status_code == 409, got.text
    assert got.json()["detail"]["code"] == "order_destination_opted_out"


def test_an_address_that_asked_to_stop_is_not_changed(client, db, branches):
    dest = ProducerOrderDestination(
        producer_id=branches.shop.producer.id,
        channel="email",
        address="desk@example.com",
        verified_at=utc_now(),
        paused_at=utc_now(),
        pause_reason="opted_out",
    )
    db.add(dest)
    db.commit()
    got = client.patch(
        f"{DESTINATIONS}/{dest.id}",
        json={"orders_scope": "deliveries"},
        headers=branches.shop.headers,
    )
    assert got.status_code == 409, got.text
