"""MEH-4432 (Sapir 08/12): «שליחת הזמנה לדוגמה» — an owner sends one sample
order to a confirmed destination.

Held by behaviour:
- a confirmed email destination gets one mail that says it is a sample and
  carries the way out; WhatsApp goes out on the approved new-order template
  with the sample named in the customer slot;
- an unconfirmed or paused destination gets nothing (409);
- a sample leaves no order, no delivery row, and does not touch the failure
  counter; another business's destination is a 404;
- one sample per address per 10 minutes; a revoked staff member's address
  gets none; a test business's sample is sent as a test; a WhatsApp holder
  who blocked us stops the address for good, as a real copy does.
"""

import uuid

from app.models.order_destinations import (
    ProducerOrderDestination,
    ProductOrderDestinationDelivery,
)
from app.models.product_orders import ProductOrder
from app.rate_limit import limiter
from app.services import order_destination_outbox as lane
from app.services import order_destination_verify as verify
from app.utils.clock import utc_now
from tests.test_meh3263_order_route import Shop
from tests.test_meh4432_order_destination_verify import (  # noqa: F401 — fixture
    DESK_MAIL,
    STAFF_PHONE,
    URL,
    add_whatsapp,
    fresh,
    token_from,
    wire,
)


def confirmed_email(client, db, shop, wire):
    res = client.post(
        URL, json={"channel": "email", "address": DESK_MAIL}, headers=shop.headers
    )
    assert res.status_code == 201, res.text
    dest_id = res.json()["destination"]["id"]
    ok = client.post(verify.VERIFY_PATH, json={"token": token_from(wire["mail"])})
    assert ok.status_code == 200, ok.text
    assert fresh(db, dest_id).verified_at is not None
    return dest_id


def test_a_confirmed_email_gets_one_sample(client, db, wire, monkeypatch):
    sent = []

    def fake_mail(to, subject, body, **kw):
        sent.append((to, subject, body, kw.get("headers")))
        return "sent"

    shop = Shop(db)
    dest_id = confirmed_email(client, db, shop, wire)
    monkeypatch.setattr(lane.owner_lane.email_service, "send_email_result", fake_mail)
    orders_before = db.query(ProductOrder).count()
    res = client.post(f"{URL}/{dest_id}/sample", headers=shop.headers)
    assert res.status_code == 200, res.text
    assert res.json() == {"sent": True}
    assert len(sent) == 1
    to, subject, body, headers = sent[0]
    assert to == DESK_MAIL
    assert "הזמנה לדוגמה" in subject
    assert "לא הזמנה אמיתית" in body
    assert "unsubscribe/order-copies?token=" in body
    assert "List-Unsubscribe" in headers
    # Nothing is stored: no order, no delivery row, the counter untouched.
    assert db.query(ProductOrder).count() == orders_before
    assert db.query(ProductOrderDestinationDelivery).count() == 0
    assert fresh(db, dest_id).failures == 0


def test_a_failed_sample_says_so_and_counts_nothing(client, db, wire, monkeypatch):
    shop = Shop(db)
    dest_id = confirmed_email(client, db, shop, wire)
    monkeypatch.setattr(
        lane.owner_lane.email_service,
        "send_email_result",
        lambda *a, **kw: "failed",
    )
    res = client.post(f"{URL}/{dest_id}/sample", headers=shop.headers)
    assert res.json() == {"sent": False}
    assert fresh(db, dest_id).failures == 0
    assert fresh(db, dest_id).paused_at is None


def test_whatsapp_sample_names_itself_on_the_order_template(client, db, wire, monkeypatch):
    calls = []

    class Ok:
        ok = True
        outcome = "sent"
        http_status = 200

    def fake_template(to, template, test_cause=False):
        calls.append((to, template))
        return Ok()

    shop = Shop(db)
    body = add_whatsapp(client, shop)
    verify.match_inbound(db, STAFF_PHONE, body["verify_code"])
    db.commit()
    monkeypatch.setattr(
        lane.owner_lane.whatsapp, "send_template_result", fake_template
    )
    res = client.post(
        f"{URL}/{body['destination']['id']}/sample", headers=shop.headers
    )
    assert res.json() == {"sent": True}
    [(to, template)] = calls
    assert to == f"+{STAFF_PHONE}"
    assert template.name == "product_order_new_v1"
    assert "לדוגמה" in template.customer_name


def test_no_sample_before_confirmation_or_while_paused(client, db, wire):
    shop = Shop(db)
    dest_id = add_whatsapp(client, shop)["destination"]["id"]
    res = client.post(f"{URL}/{dest_id}/sample", headers=shop.headers)
    assert res.status_code == 409
    assert res.json()["detail"]["code"] == "order_destination_sample_unavailable"
    # Confirmed, then paused: still refused.
    dest = fresh(db, dest_id)
    dest.verified_at = utc_now()
    dest.paused_at = utc_now()
    dest.pause_reason = "failures"
    db.commit()
    limiter._storage.reset()  # the refusals above count toward the cooldown
    res = client.post(f"{URL}/{dest_id}/sample", headers=shop.headers)
    assert res.status_code == 409
    # Control: un-paused, the same destination is accepted.
    dest = fresh(db, dest_id)
    dest.paused_at = None
    dest.pause_reason = None
    db.commit()
    limiter._storage.reset()
    res = client.post(f"{URL}/{dest_id}/sample", headers=shop.headers)
    assert res.status_code == 200, res.text


def test_another_business_destination_is_not_found(client, db, wire):
    mine, theirs = Shop(db), Shop(db)
    their_dest = add_whatsapp(client, theirs)["destination"]["id"]
    res = client.post(f"{URL}/{their_dest}/sample", headers=mine.headers)
    assert res.status_code == 404
    assert db.get(ProducerOrderDestination, uuid.UUID(their_dest)) is not None


class _Result:
    def __init__(self, outcome):
        self.ok = outcome == "sent"
        self.outcome = outcome
        self.http_status = 200 if self.ok else 400


def confirmed_whatsapp(client, db, shop):
    body = add_whatsapp(client, shop)
    verify.match_inbound(db, STAFF_PHONE, body["verify_code"])
    db.commit()
    return body["destination"]["id"]


def test_one_sample_per_address_per_ten_minutes(client, db, wire, monkeypatch):
    calls = []
    monkeypatch.setattr(
        lane.owner_lane.whatsapp,
        "send_template_result",
        lambda to, template, test_cause=False: calls.append(to) or _Result("sent"),
    )
    shop = Shop(db)
    dest_id = confirmed_whatsapp(client, db, shop)
    assert client.post(f"{URL}/{dest_id}/sample", headers=shop.headers).status_code == 200
    again = client.post(f"{URL}/{dest_id}/sample", headers=shop.headers)
    assert again.status_code == 429
    assert len(calls) == 1


def test_a_test_business_sends_its_sample_as_a_test(client, db, wire, monkeypatch):
    seen = []
    monkeypatch.setattr(
        lane.owner_lane.whatsapp,
        "send_template_result",
        lambda to, template, test_cause=False: seen.append(test_cause) or _Result("sent"),
    )
    shop = Shop(db)
    dest_id = confirmed_whatsapp(client, db, shop)
    client.post(f"{URL}/{dest_id}/sample", headers=shop.headers)
    shop.producer.is_test = True
    db.commit()
    limiter._storage.reset()
    client.post(f"{URL}/{dest_id}/sample", headers=shop.headers)
    assert seen == [False, True]


def test_a_holder_who_blocked_us_stops_the_address(client, db, wire, monkeypatch):
    monkeypatch.setattr(
        lane.owner_lane.whatsapp,
        "send_template_result",
        lambda to, template, test_cause=False: _Result(lane.whatsapp.OUTCOME_OPTED_OUT),
    )
    shop = Shop(db)
    dest_id = confirmed_whatsapp(client, db, shop)
    res = client.post(f"{URL}/{dest_id}/sample", headers=shop.headers)
    assert res.json() == {"sent": False}
    assert fresh(db, dest_id).pause_reason == "opted_out"
    assert db.query(ProductOrderDestinationDelivery).count() == 0


def test_a_revoked_staff_members_address_gets_no_sample(client, db, wire, monkeypatch):
    from app.models.producer_staff import ProducerStaff

    shop = Shop(db)
    dest_id = confirmed_whatsapp(client, db, shop)
    staff = ProducerStaff(
        producer_id=shop.producer.id,
        invited_email=f"s{uuid.uuid4().hex[:6]}@example.com",
        expires_at=utc_now(),
        status="revoked",
    )
    db.add(staff)
    db.flush()
    dest = fresh(db, dest_id)
    dest.staff_id = staff.id
    db.commit()
    res = client.post(f"{URL}/{dest_id}/sample", headers=shop.headers)
    assert res.status_code == 409


def test_the_daily_count_of_samples_is_for_the_whole_business(client, db, wire, monkeypatch):
    """MEH-4467: it was counted per address, so every address had its own ten."""
    monkeypatch.setattr(
        lane.owner_lane.whatsapp,
        "send_template_result",
        lambda to, template, test_cause=False: _Result("sent"),
    )
    shop = Shop(db)
    first = confirmed_whatsapp(client, db, shop)
    second = confirmed_email(client, db, shop, wire)
    monkeypatch.setattr(
        lane.owner_lane.email_service, "send_email_result", lambda *a, **kw: "sent"
    )
    codes = []
    for i in range(11):
        # Only the ten-minute wait per address is cleared, not the daily count.
        for key in [k for k in limiter._storage.storage if "destination-sample:" in k]:
            limiter._storage.clear(key)
        dest = second if i % 2 else first
        codes.append(client.post(f"{URL}/{dest}/sample", headers=shop.headers).status_code)
    assert codes == [200] * 10 + [429]


def test_a_press_during_the_wait_does_not_use_up_the_day(client, db, wire, monkeypatch):
    monkeypatch.setattr(
        lane.owner_lane.whatsapp,
        "send_template_result",
        lambda to, template, test_cause=False: _Result("sent"),
    )
    shop = Shop(db)
    first = confirmed_whatsapp(client, db, shop)
    second = confirmed_email(client, db, shop, wire)
    monkeypatch.setattr(
        lane.owner_lane.email_service, "send_email_result", lambda *a, **kw: "sent"
    )
    codes = [
        client.post(f"{URL}/{first}/sample", headers=shop.headers).status_code
        for _ in range(12)
    ]
    assert codes == [200] + [429] * 11
    assert client.post(f"{URL}/{second}/sample", headers=shop.headers).status_code == 200
