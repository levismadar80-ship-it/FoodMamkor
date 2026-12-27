"""MEH-4424 (ADR-045 phase 1): a business's extra order destinations.

What is held here, by behaviour:
- a new order is copied to every live destination, step 2 only at the
  reminder and only while the order still waits;
- a pickup point's destination hears only that point's orders;
- a buyer's cancel goes to the email destinations that heard the order;
- three address failures pause a destination, an opt-out pauses it at once,
  and the admin can lift the first and never the second;
- nothing is sent twice, and a business with no destinations is unchanged;
- the admin routes refuse another business's ids, a bad address, the owner's
  own address, a duplicate, and a sixth destination.
"""

import uuid
from datetime import timedelta

import pytest

from app.models.order_destinations import (
    ProducerOrderDestination,
    ProductOrderDestinationDelivery,
)
from app.models.producer_staff import ProducerStaff
from app.models.product_orders import ProductOrder, ProductOrderNotification
from app.services import order_destination_outbox as lane
from app.utils.clock import utc_now
from tests.conftest import auth_header, make_user
from tests import test_meh3263_order_route as route
from tests.test_meh3263_order_route import Shop, send, stored_order
from tests.test_meh3296_order_notifications import Wire
from app.api_errors import detail_text

flag_on = route.flag_on
sent = route.sent

STAFF_PHONE = "972529876543"
DESK_MAIL = "desk@example.com"


def add_destination(db, shop, channel="email", address=DESK_MAIL, **over):
    fields = {
        "producer_id": shop.producer.id,
        "channel": channel,
        "address": address,
        "verified_at": utc_now(),
    }
    fields.update(over)
    dest = ProducerOrderDestination(**fields)
    db.add(dest)
    db.commit()
    return dest


def deliveries(db, order_id=None):
    db.expire_all()
    q = db.query(ProductOrderDestinationDelivery)
    if order_id is not None:
        q = q.filter_by(order_id=order_id)
    return q.all()


def owe_now(db, order, dest, kind="new_order"):
    row = ProductOrderDestinationDelivery(
        order_id=order.id,
        destination_id=dest.id,
        kind=kind,
        send_after=utc_now() - timedelta(minutes=1),
    )
    db.add(row)
    db.commit()
    return row


def fresh(db, model, row_id):
    db.expire_all()
    return db.get(model, row_id)


# --- enqueue -------------------------------------------------------------------


def test_a_new_order_is_owed_to_each_live_destination_and_the_backup_waits(
    client, db, flag_on, sent
):
    shop = Shop(db)
    now_one = add_destination(db, shop)
    backup = add_destination(db, shop, "whatsapp", STAFF_PHONE, step=2)
    add_destination(db, shop, address="paused@example.com", paused_at=utc_now())
    add_destination(db, shop, address="unverified@example.com", verified_at=None)
    add_destination(db, shop, address="gone@example.com", removed_at=utc_now())
    assert send(client, shop, sent).status_code == 201
    order = db.query(ProductOrder).one()
    rows = {r.destination_id: r for r in deliveries(db, order.id)}
    assert set(rows) == {now_one.id, backup.id}
    assert rows[now_one.id].send_after <= utc_now()
    owner_reminder = (
        db.query(ProductOrderNotification)
        .filter_by(order_id=order.id, kind="business_reminder", channel="email")
        .one()
    )
    # The backup hears at the owner's reminder, not before.
    assert abs(rows[backup.id].send_after - owner_reminder.send_after) < timedelta(
        seconds=5
    )


def test_a_business_with_no_destinations_owes_only_the_owner_route(
    client, db, flag_on, sent
):
    shop = Shop(db)
    assert send(client, shop, sent).status_code == 201
    assert deliveries(db) == []
    assert db.query(ProductOrderNotification).filter_by(kind="new_order").count() == 2


def test_a_pickup_point_destination_hears_only_that_points_orders(db):
    from app.models import ProducerLocation

    shop = Shop(db)
    north = ProducerLocation(
        producer_id=shop.producer.id, kind="pickup", city="חיפה", label="צפון"
    )
    south = ProducerLocation(
        producer_id=shop.producer.id, kind="pickup", city="באר שבע", label="דרום"
    )
    db.add_all([north, south])
    db.commit()
    north_desk = add_destination(db, shop, pickup_location_id=north.id)
    everywhere = add_destination(db, shop, address="all@example.com")
    order = stored_order(db, shop, pickup_location_id=south.id)
    lane.owe_born(db, order, utc_now())
    db.commit()
    assert {r.destination_id for r in deliveries(db, order.id)} == {everywhere.id}
    assert north_desk.id not in {r.destination_id for r in deliveries(db)}


def test_a_revoked_staff_members_destination_hears_nothing(db):
    shop = Shop(db)
    staff_user = make_user(db, email=f"s{uuid.uuid4().hex[:6]}@example.com")
    member = ProducerStaff(
        producer_id=shop.producer.id,
        user_id=staff_user.id,
        invited_email=staff_user.email,
        expires_at=utc_now(),
        status="revoked",
    )
    db.add(member)
    db.commit()
    add_destination(db, shop, staff_id=member.id)
    order = stored_order(db, shop)
    lane.owe_born(db, order, utc_now())
    db.commit()
    assert deliveries(db, order.id) == []


def test_a_custom_request_goes_to_email_destinations_only(db):
    shop = Shop(db)
    mail = add_destination(db, shop)
    add_destination(db, shop, "whatsapp", STAFF_PHONE)
    order = stored_order(db, shop, is_custom=True, guests=10)
    lane.owe_born(db, order, utc_now())
    db.commit()
    assert [r.destination_id for r in deliveries(db, order.id)] == [mail.id]


def test_owing_twice_writes_one_row(db):
    shop = Shop(db)
    add_destination(db, shop)
    order = stored_order(db, shop)
    lane.owe_born(db, order, utc_now())
    lane.owe_born(db, order, utc_now())
    db.commit()
    assert len(deliveries(db, order.id)) == 1


def test_a_buyer_cancel_reaches_the_email_destinations_that_heard_the_order(db):
    shop = Shop(db)
    told = add_destination(db, shop)
    untold = add_destination(db, shop, address="late@example.com")
    phone = add_destination(db, shop, "whatsapp", STAFF_PHONE)
    order = stored_order(db, shop)
    for dest, outcome in ((told, "sent"), (untold, "failed"), (phone, "sent")):
        row = owe_now(db, order, dest)
        row.outcome = outcome
    db.commit()
    lane.owe_news(db, order, "buyer_cancelled", utc_now())
    db.commit()
    cancels = [
        r.destination_id
        for r in deliveries(db, order.id)
        if r.kind == "buyer_cancelled"
    ]
    assert cancels == [told.id]


# --- sending -------------------------------------------------------------------


def test_a_due_copy_is_sent_once_to_the_destination_address(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    mail = add_destination(db, shop)
    phone = add_destination(db, shop, "whatsapp", STAFF_PHONE)
    order = stored_order(db, shop)
    rows = [owe_now(db, order, mail), owe_now(db, order, phone)]
    assert lane.dispatch_copies_due(db) == 2
    assert [m[0] for m in wire.mail] == [DESK_MAIL]
    assert shop.producer.name in wire.mail[0][1]
    assert [w[0] for w in wire.wa] == [f"+{STAFF_PHONE}"]
    assert [fresh(db, ProductOrderDestinationDelivery, r.id).outcome for r in rows] == [
        "sent",
        "sent",
    ]
    assert lane.dispatch_copies_due(db) == 0


def test_a_copy_names_the_pickup_place_as_the_owners_own_message_does(db, monkeypatch):
    """MEH-4467: a branch or a worker got «איסוף» with no word on where."""
    wire = Wire(monkeypatch)
    shop = Shop(db)
    mail = add_destination(db, shop)
    phone = add_destination(db, shop, "whatsapp", STAFF_PHONE)
    order = stored_order(db, shop, place_label="שוק הנמל, תל אביב")
    owe_now(db, order, mail)
    owe_now(db, order, phone)
    assert lane.dispatch_copies_due(db) == 2
    assert "שוק הנמל, תל אביב" in wire.mail[0][2]
    assert "שוק הנמל, תל אביב" in str(wire.wa[0][1])


def test_a_delivery_copy_shows_the_address_and_phone_by_mail_only(db, monkeypatch):
    """MEH-4467: the guide for a courier promises exactly this."""
    wire = Wire(monkeypatch)
    shop = Shop(db)
    mail = add_destination(db, shop)
    phone = add_destination(db, shop, "whatsapp", STAFF_PHONE)
    order = stored_order(
        db,
        shop,
        fulfilment="delivery",
        delivery_city="חיפה",
        delivery_address="הנביאים 7",
    )
    owe_now(db, order, mail)
    owe_now(db, order, phone)
    assert lane.dispatch_copies_due(db) == 2
    mailed, sent = " ".join(map(str, wire.mail[0])), str(wire.wa[0])
    local = route.PHONE_STORED.removeprefix("+972").removeprefix("972").lstrip("0")
    digits = "".join(c for c in mailed if c.isdigit())
    assert "הנביאים 7" in mailed
    assert local in digits
    assert "הנביאים 7" not in sent
    assert local not in "".join(c for c in sent if c.isdigit())


def test_a_cancelled_paid_order_tells_the_destination_what_to_return(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    dest = add_destination(db, shop)
    order = stored_order(db, shop, "cancelled")
    order.confirmed_at = order.paid_at = utc_now()
    owe_now(db, order, dest, "buyer_cancelled")
    lane.dispatch_copies_due(db)
    body = wire.mail[0][2]
    assert "סימנתם שהתקבל תשלום. ההחזר הוא באחריותכם" in body


def test_the_backup_is_not_sent_once_the_order_was_answered(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    backup = add_destination(db, shop, step=2)
    order = stored_order(db, shop, "confirmed")
    row = owe_now(db, order, backup)
    lane.dispatch_copies_due(db)
    assert wire.mail == []
    got = fresh(db, ProductOrderDestinationDelivery, row.id)
    assert (got.outcome, got.last_error) == ("skipped", "not_relevant")


def test_a_backup_made_a_copy_sends_what_waits_and_drops_what_was_answered(
    db, monkeypatch
):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    dest = add_destination(db, shop, step=2)
    rows = {}
    for status in ("pending", "confirmed"):
        row = owe_now(db, stored_order(db, shop, status), dest)
        row.send_after = utc_now() + timedelta(hours=3)
        rows[status] = row.id
    db.commit()
    lane.change_step(db, dest, 1, utc_now())
    db.commit()
    lane.dispatch_copies_due(db)
    assert len(wire.mail) == 1
    got = {k: fresh(db, ProductOrderDestinationDelivery, v) for k, v in rows.items()}
    assert got["pending"].outcome == "sent"
    late = got["confirmed"]
    assert (late.outcome, late.last_error) == ("skipped", "not_relevant")


def test_a_copy_made_a_backup_is_not_sent_for_an_answered_order(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    dest = add_destination(db, shop)
    owe_now(db, stored_order(db, shop, "confirmed"), dest)
    lane.change_step(db, dest, 2, utc_now())
    db.commit()
    lane.dispatch_copies_due(db)
    assert wire.mail == []


def test_a_destination_removed_after_the_order_is_not_sent(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    dest = add_destination(db, shop)
    order = stored_order(db, shop)
    row = owe_now(db, order, dest)
    dest.removed_at = utc_now()
    db.commit()
    lane.dispatch_copies_due(db)
    assert wire.mail == []
    assert fresh(db, ProductOrderDestinationDelivery, row.id).last_error == "removed"


def test_three_address_failures_pause_the_destination_and_a_success_resets(
    db, monkeypatch
):
    # A 4xx from Meta (a bad number) is final at once: «refused» → failed.
    def refused():
        Wire(monkeypatch, wa_outcome="failed", http_status=400)

    shop = Shop(db)
    dest = add_destination(db, shop, "whatsapp", STAFF_PHONE)
    refused()
    for _ in range(2):
        owe_now(db, stored_order(db, shop), dest)
        lane.dispatch_copies_due(db)
    got = fresh(db, ProducerOrderDestination, dest.id)
    assert (got.failures, got.paused_at) == (2, None)
    Wire(monkeypatch)
    owe_now(db, stored_order(db, shop), dest)
    lane.dispatch_copies_due(db)
    assert fresh(db, ProducerOrderDestination, dest.id).failures == 0
    refused()
    for _ in range(3):
        owe_now(db, stored_order(db, shop), dest)
        lane.dispatch_copies_due(db)
    got = fresh(db, ProducerOrderDestination, dest.id)
    assert got.paused_at is not None and got.pause_reason == "failures"


def test_a_failure_the_owner_route_shared_does_not_count(db, monkeypatch):
    Wire(monkeypatch, wa_outcome="failed", http_status=400)
    shop = Shop(db)
    dest = add_destination(db, shop, "whatsapp", STAFF_PHONE)
    order = stored_order(db, shop)
    db.add(
        ProductOrderNotification(
            order_id=order.id,
            kind="new_order",
            channel="whatsapp",
            send_after=utc_now(),
            outcome="failed",
        )
    )
    db.commit()
    owe_now(db, order, dest)
    lane.dispatch_copies_due(db)
    assert fresh(db, ProducerOrderDestination, dest.id).failures == 0


def test_an_opt_out_pauses_the_destination_at_once(db, monkeypatch):
    Wire(monkeypatch, wa_outcome="opted_out")
    shop = Shop(db)
    dest = add_destination(db, shop, "whatsapp", STAFF_PHONE)
    owe_now(db, stored_order(db, shop), dest)
    lane.dispatch_copies_due(db)
    got = fresh(db, ProducerOrderDestination, dest.id)
    assert got.pause_reason == "opted_out" and got.paused_at is not None


# --- admin routes --------------------------------------------------------------


@pytest.fixture
def admin(db):
    return auth_header(
        make_user(db, role="admin", email=f"a{uuid.uuid4().hex[:6]}@example.com")
    )


def url(shop, tail=""):
    return f"/admin/producers/{shop.id}/order-destinations{tail}"


def test_admin_adds_lists_and_removes_a_destination(client, db, admin):
    shop = Shop(db)
    res = client.post(
        url(shop),
        json={"channel": "whatsapp", "address": "052-987-6543", "label": "משמרת"},
        headers=admin,
    )
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["address"] == STAFF_PHONE and body["verified_at"] is not None
    assert [d["id"] for d in client.get(url(shop), headers=admin).json()] == [
        body["id"]
    ]
    assert client.delete(url(shop, f"/{body['id']}"), headers=admin).status_code == 204
    # Never received an order: gone for good.
    assert db.query(ProducerOrderDestination).count() == 0


def test_a_destination_that_received_an_order_is_removed_softly(client, db, admin):
    shop = Shop(db)
    dest = add_destination(db, shop)
    owe_now(db, stored_order(db, shop), dest)
    assert client.delete(url(shop, f"/{dest.id}"), headers=admin).status_code == 204
    assert fresh(db, ProducerOrderDestination, dest.id).removed_at is not None
    assert client.get(url(shop), headers=admin).json() == []
    # The address is free again for a new destination.
    again = client.post(
        url(shop), json={"channel": "email", "address": DESK_MAIL}, headers=admin
    )
    assert again.status_code == 201, again.text


@pytest.mark.parametrize(
    ("payload", "want"),
    [
        (
            {"channel": "whatsapp", "address": "03-1234567"},
            (422, "order_destination_bad_phone"),
        ),
        (
            {"channel": "email", "address": "not-an-email"},
            (422, "order_destination_bad_email"),
        ),
        (
            {"channel": "whatsapp", "address": route.PHONE},
            (409, "order_destination_owner_route"),
        ),
    ],
)
def test_admin_add_refuses_a_bad_or_owner_address(client, db, admin, payload, want):
    status, code = want
    shop = Shop(db)
    shop.producer.phone = route.PHONE  # the business number orders go to
    db.commit()
    res = client.post(url(shop), json=payload, headers=admin)
    assert res.status_code == status, res.text
    assert res.json()["detail"]["code"] == code


def test_admin_add_refuses_the_owners_email_and_a_duplicate(client, db, admin):
    shop = Shop(db)
    owner_mail = client.post(
        url(shop),
        json={"channel": "email", "address": shop.owner.email.upper()},
        headers=admin,
    )
    assert owner_mail.json()["detail"]["code"] == "order_destination_owner_route"
    add_destination(db, shop)
    dup = client.post(
        url(shop),
        json={"channel": "email", "address": " Desk@Example.com "},
        headers=admin,
    )
    assert dup.status_code == 409
    assert dup.json()["detail"]["code"] == "order_destination_duplicate"


def test_admin_add_stops_at_the_cap(client, db, admin):
    shop = Shop(db)
    for n in range(5):
        add_destination(db, shop, address=f"d{n}@example.com")
    res = client.post(
        url(shop),
        json={"channel": "email", "address": "six@example.com"},
        headers=admin,
    )
    assert res.status_code == 409
    assert "5" in detail_text(res.json()["detail"])


def test_admin_cannot_reach_another_business_destination_or_pickup_point(
    client, db, admin
):
    from app.models import ProducerLocation

    mine, theirs = Shop(db), Shop(db)
    their_dest = add_destination(db, theirs)
    their_point = ProducerLocation(
        producer_id=theirs.producer.id, kind="pickup", city="חיפה"
    )
    db.add(their_point)
    db.commit()
    assert (
        client.delete(url(mine, f"/{their_dest.id}"), headers=admin).status_code == 404
    )
    assert (
        client.post(url(mine, f"/{their_dest.id}/resume"), headers=admin).status_code
        == 404
    )
    res = client.post(
        url(mine),
        json={
            "channel": "email",
            "address": "x@example.com",
            "pickup_location_id": str(their_point.id),
        },
        headers=admin,
    )
    assert res.status_code == 404


def test_admin_resumes_a_failure_pause_but_never_an_opt_out(client, db, admin):
    shop = Shop(db)
    failing = add_destination(
        db, shop, paused_at=utc_now(), pause_reason="failures", failures=3
    )
    opted = add_destination(
        db, shop, "whatsapp", STAFF_PHONE, paused_at=utc_now(), pause_reason="opted_out"
    )
    ok = client.post(url(shop, f"/{failing.id}/resume"), headers=admin)
    assert ok.status_code == 200 and ok.json()["paused_at"] is None
    assert ok.json()["failures"] == 0
    no = client.post(url(shop, f"/{opted.id}/resume"), headers=admin)
    assert no.status_code == 409
    assert no.json()["detail"]["code"] == "order_destination_opted_out"


def test_a_non_admin_cannot_use_the_routes(client, db):
    shop = Shop(db)
    assert client.get(url(shop), headers=shop.headers).status_code == 403


# --- review fixes (rule 5a, Fable) ------------------------------------------------


def test_a_test_buyers_order_is_sent_as_a_test(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    dest = add_destination(db, shop)
    buyer = make_user(db, email=f"b{uuid.uuid4().hex[:6]}@example.com")
    buyer.is_test = True
    db.commit()
    owe_now(db, stored_order(db, shop, user_id=buyer.id), dest)
    lane.dispatch_copies_due(db)
    assert wire.mail[0][3] is True  # test_cause: never reaches the address


def test_a_staff_member_revoked_after_the_order_hears_nothing(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    staff_user = make_user(db, email=f"s{uuid.uuid4().hex[:6]}@example.com")
    member = ProducerStaff(
        producer_id=shop.producer.id,
        user_id=staff_user.id,
        invited_email=staff_user.email,
        expires_at=utc_now(),
        status="active",
    )
    db.add(member)
    db.commit()
    dest = add_destination(db, shop, staff_id=member.id)
    row = owe_now(db, stored_order(db, shop), dest)
    member.status = "revoked"
    db.commit()
    lane.dispatch_copies_due(db)
    assert wire.mail == []
    assert fresh(db, ProductOrderDestinationDelivery, row.id).last_error == "removed"


def test_an_owner_failure_on_another_channel_does_not_shield_a_destination(
    db, monkeypatch
):
    Wire(monkeypatch, wa_outcome="failed", http_status=400)
    shop = Shop(db)
    dest = add_destination(db, shop, "whatsapp", STAFF_PHONE)
    order = stored_order(db, shop)
    db.add(
        ProductOrderNotification(
            order_id=order.id,
            kind="new_order",
            channel="email",
            send_after=utc_now(),
            outcome="failed",
        )
    )
    db.commit()
    owe_now(db, order, dest)
    lane.dispatch_copies_due(db)
    assert fresh(db, ProducerOrderDestination, dest.id).failures == 1


@pytest.mark.parametrize("status", ["cancelled", "declined", "expired"])
def test_a_closed_orders_copy_is_not_sent(db, monkeypatch, status):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    row = owe_now(db, stored_order(db, shop, status), add_destination(db, shop))
    lane.dispatch_copies_due(db)
    assert wire.mail == []
    assert (
        fresh(db, ProductOrderDestinationDelivery, row.id).last_error == "not_relevant"
    )


def test_a_destination_paused_after_the_order_is_not_sent(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    dest = add_destination(db, shop)
    row = owe_now(db, stored_order(db, shop), dest)
    dest.paused_at = utc_now()
    db.commit()
    lane.dispatch_copies_due(db)
    assert wire.mail == []
    assert fresh(db, ProductOrderDestinationDelivery, row.id).last_error == "paused"


def test_a_buyer_cancel_through_the_status_link_reaches_the_destination(
    client, db, flag_on, sent
):
    shop = Shop(db)
    dest = add_destination(db, shop)
    created = send(client, shop, sent).json()
    row = db.query(ProductOrderDestinationDelivery).one()
    row.outcome = "sent"
    db.commit()
    res = client.post(
        "/product-orders/status/cancel", json={"token": created["status_token"]}
    )
    assert res.status_code == 200, res.text
    kinds = sorted(r.kind for r in deliveries(db) if r.destination_id == dest.id)
    assert kinds == ["buyer_cancelled", "new_order"]


def test_removing_and_re_adding_an_opted_out_address_is_refused(client, db, admin):
    shop = Shop(db)
    dest = add_destination(db, shop, paused_at=utc_now(), pause_reason="opted_out")
    owe_now(db, stored_order(db, shop), dest)
    assert client.delete(url(shop, f"/{dest.id}"), headers=admin).status_code == 204
    again = client.post(
        url(shop), json={"channel": "email", "address": DESK_MAIL}, headers=admin
    )
    assert again.status_code == 409
    assert again.json()["detail"]["code"] == "order_destination_opted_out"


def test_a_non_admin_cannot_write(client, db):
    shop = Shop(db)
    dest = add_destination(db, shop)
    body = {"channel": "email", "address": "x@example.com"}
    assert client.post(url(shop), json=body, headers=shop.headers).status_code == 403
    assert (
        client.delete(url(shop, f"/{dest.id}"), headers=shop.headers).status_code == 403
    )
    assert (
        client.post(url(shop, f"/{dest.id}/resume"), headers=shop.headers).status_code
        == 403
    )


# --- the copy email's unsubscribe link (MEH-4429) ------------------------------

UNSUB = "/order-destinations/unsubscribe"


def mailed_token(wire):
    import re

    found = re.search(r"/unsubscribe/order-copies\?token=(\S+)", wire.mail[-1][2])
    assert found, "the copy email carries no unsubscribe link"
    return found.group(1)


def test_a_copy_email_carries_an_unsubscribe_link_and_one_click_headers(
    db, monkeypatch
):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    dest = add_destination(db, shop)
    owe_now(db, stored_order(db, shop), dest)
    lane.dispatch_copies_due(db)
    token = mailed_token(wire)
    assert lane.destination_from_token(token) == dest.id
    headers = wire.headers[-1]
    assert lane.ONE_CLICK_PATH in headers["List-Unsubscribe"]
    assert headers["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"


def test_the_link_stops_the_destination_for_good_and_twice_is_calm(
    client, db, monkeypatch
):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    dest = add_destination(db, shop, failures=3)
    owe_now(db, stored_order(db, shop), dest)
    lane.dispatch_copies_due(db)
    token = mailed_token(wire)
    for _ in range(2):
        assert client.post(UNSUB, json={"token": token}).status_code == 200
    got = fresh(db, ProducerOrderDestination, dest.id)
    assert got.pause_reason == "opted_out" and got.paused_at is not None


def test_an_opt_out_overrides_a_failure_pause(client, db):
    shop = Shop(db)
    dest = add_destination(
        db, shop, paused_at=utc_now(), pause_reason="failures", failures=3
    )
    token = lane.unsubscribe_token(dest.id)
    assert client.post(UNSUB, json={"token": token}).status_code == 200
    assert fresh(db, ProducerOrderDestination, dest.id).pause_reason == "opted_out"


def test_a_token_of_another_list_or_a_broken_one_is_refused(client, db):
    from app.services.weekly_owner_summary import create_unsubscribe_token

    shop = Shop(db)
    dest = add_destination(db, shop)
    other_scope = create_unsubscribe_token(dest.id)
    for token in (other_scope, "not-a-token"):
        assert client.post(UNSUB, json={"token": token}).status_code == 400
    assert fresh(db, ProducerOrderDestination, dest.id).paused_at is None


def test_one_click_post_stops_and_a_get_only_redirects(client, db):
    shop = Shop(db)
    dest = add_destination(db, shop)
    token = lane.unsubscribe_token(dest.id)
    path = lane.ONE_CLICK_PATH
    got = client.get(path, params={"token": token}, follow_redirects=False)
    assert got.status_code == 303
    assert "/unsubscribe/order-copies?token=" in got.headers["location"]
    assert fresh(db, ProducerOrderDestination, dest.id).paused_at is None
    assert client.post(path, params={"token": token}).status_code == 200
    assert fresh(db, ProducerOrderDestination, dest.id).pause_reason == "opted_out"
