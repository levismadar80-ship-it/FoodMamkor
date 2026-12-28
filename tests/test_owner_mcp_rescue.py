"""Owner MCP: list, publish and cancel the business's rescue bags, preview then
confirm, through the dashboard's own rescue paths (refs MEH-2109; Sapir
13/12/2026 «שבית העסק יוכל לעשות הכל דרך הmcp»)."""

# ruff: noqa: F811 — fixtures reused from test_rescue.py are injected by name.

from datetime import timedelta

from app.models.models import ProducerLocation, RescueOffer, RescueOrder
from app.utils.clock import israel_today, utc_now
from conftest import make_producer, make_user
from test_owner_mcp_oauth import _call, _connect
from test_owner_mcp_orders import _error, _ok
from test_rescue import _seed_offer, rescue_on, shop  # noqa: F401


def _token(client, db, shop):
    shop["owner"].email_verified = True
    db.commit()
    _, tokens = _connect(client, shop["owner"])
    return tokens["access_token"]


def _confirm(client, token, tool, args):
    preview = _ok(_call(client, token, tool, args))
    assert preview["preview"] is True and preview["applied"] is False
    return _call(
        client,
        token,
        tool,
        {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
    )


def _new(shop, **over):
    now = utc_now()
    return {
        "producer_location_id": str(shop["location"].id),
        "date": israel_today().isoformat(),
        "qty_total": 4,
        "price_ils": 15,
        "pickup_start": (now + timedelta(hours=1)).isoformat(),
        "pickup_end": (now + timedelta(hours=3)).isoformat(),
        "cancel_until": (now + timedelta(minutes=30)).isoformat(),
        **over,
    }


def test_list_shows_todays_bags_with_ids_and_no_buyer(client, db, shop, rescue_on):
    offer = _seed_offer(db, shop["location"], qty_total=5, qty_left=2)
    token = _token(client, db, shop)
    out = _ok(_call(client, token, "list_my_rescue_bags", {}))
    [bag] = out["rescue_bags"]
    assert bag["bag_id"] == str(offer.id)
    assert (bag["qty_total"], bag["qty_left"]) == (5, 2)
    assert "user_id" not in str(out) and "pickup_code" not in str(out)


def test_publish_happens_only_after_the_confirm(client, db, shop, rescue_on):
    token = _token(client, db, shop)
    preview = _ok(_call(client, token, "create_rescue_bag", _new(shop)))
    assert preview["before"] == {"bags_listed": 0}
    assert db.query(RescueOffer).count() == 0
    out = _ok(_confirm(client, token, "create_rescue_bag", _new(shop)))
    assert out["applied"] is True and out["status"] == "active"
    offer = db.query(RescueOffer).one()
    assert str(offer.id) == out["bag_id"]
    assert (offer.qty_total, offer.qty_left, offer.price_agorot) == (4, 4, 1500)


def test_shekels_become_agorot_with_the_bag_worth(client, db, shop, rescue_on):
    token = _token(client, db, shop)
    args = _new(shop, price_ils=12.5, value_min_ils=30, value_max_ils=45)
    _ok(_confirm(client, token, "create_rescue_bag", args))
    offer = db.query(RescueOffer).one()
    assert (offer.price_agorot, offer.value_min_agorot, offer.value_max_agorot) == (
        1250,
        3000,
        4500,
    )


def test_the_schema_rules_of_the_dashboard_hold(client, db, shop, rescue_on):
    token = _token(client, db, shop)
    now = utc_now()
    late = _new(shop, cancel_until=(now + timedelta(hours=2)).isoformat())
    assert "ביטול" in _error(_call(client, token, "create_rescue_bag", late))
    assert db.query(RescueOffer).count() == 0


def test_a_point_of_another_business_is_refused(client, db, shop, rescue_on):
    token = _token(client, db, shop)
    other = make_producer(db, name="מאפייה אחרת", city="חיפה")
    theirs = ProducerLocation(
        producer_id=other.id, kind="branch", is_primary=True, city="חיפה"
    )
    db.add(theirs)
    db.commit()
    args = _new(shop, producer_location_id=str(theirs.id))
    preview = _ok(_call(client, token, "create_rescue_bag", args))
    confirmed = {**args, "confirm": True, "confirm_token": preview["confirm_token"]}
    _error(_call(client, token, "create_rescue_bag", confirmed))
    assert db.query(RescueOffer).count() == 0


def test_the_pilot_flag_closes_the_tool(client, db, shop):
    token = _token(client, db, shop)
    msg = _error(_call(client, token, "create_rescue_bag", _new(shop)))
    assert "not open" in msg


def test_unverified_email_is_refused(client, db, shop, rescue_on):
    token = _token(client, db, shop)
    shop["owner"].email_verified = False
    db.commit()
    msg = _error(_call(client, token, "create_rescue_bag", _new(shop)))
    assert "verified" in msg


def test_cancel_takes_open_reservations_with_it(client, db, shop, rescue_on):
    offer = _seed_offer(db, shop["location"])
    buyer = make_user(db, email="buyer-mcp-rescue@example.com")
    db.add(
        RescueOrder(
            offer_id=offer.id,
            user_id=buyer.id,
            qty=1,
            pickup_code="4242",
            status="reserved",
        )
    )
    offer.qty_left = offer.qty_total - 1
    db.commit()
    token = _token(client, db, shop)
    args = {"bag_id": str(offer.id)}
    preview = _ok(_call(client, token, "cancel_rescue_bag", args))
    assert preview["before"] == {"status": "active", "reserved": 1}
    out = _ok(_confirm(client, token, "cancel_rescue_bag", args))
    assert out["status"] == "cancelled"
    db.expire_all()
    assert db.get(RescueOffer, offer.id).status == "cancelled"
    assert {o.status for o in db.query(RescueOrder)} == {"cancelled"}


def test_a_reservation_after_the_preview_stales_the_token(client, db, shop, rescue_on):
    offer = _seed_offer(db, shop["location"])
    token = _token(client, db, shop)
    args = {"bag_id": str(offer.id)}
    preview = _ok(_call(client, token, "cancel_rescue_bag", args))
    _reserve(db, offer, "late-buyer@example.com")
    stale = _call(
        client,
        token,
        "cancel_rescue_bag",
        {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
    )
    _error(stale)
    db.expire_all()
    assert db.get(RescueOffer, offer.id).status == "active"


def test_another_business_bag_cannot_be_cancelled(client, db, shop, rescue_on):
    token = _token(client, db, shop)
    other = make_producer(db, name="מאפייה שנייה", city="חיפה")
    loc = ProducerLocation(producer_id=other.id, kind="branch", city="חיפה")
    db.add(loc)
    db.commit()
    theirs = _seed_offer(db, loc)
    msg = _error(_call(client, token, "cancel_rescue_bag", {"bag_id": str(theirs.id)}))
    assert "No rescue bag" in msg


def _reserve(db, offer, email, status="reserved"):
    buyer = make_user(db, email=email)
    db.add(
        RescueOrder(
            offer_id=offer.id,
            user_id=buyer.id,
            qty=1,
            pickup_code=str(4300 + offer.qty_total - offer.qty_left),
            status=status,
        )
    )
    offer.qty_left -= 1
    db.commit()


def test_a_bag_already_handed_over_is_not_counted_as_reserved(
    client, db, shop, rescue_on
):
    """Only open reservations are cancelled and emailed (fresh review 14/12)."""
    offer = _seed_offer(db, shop["location"])
    _reserve(db, offer, "handed-buyer@example.com", status="handed")
    _reserve(db, offer, "open-buyer@example.com")
    token = _token(client, db, shop)
    preview = _ok(_call(client, token, "cancel_rescue_bag", {"bag_id": str(offer.id)}))
    assert preview["before"] == {"status": "active", "reserved": 1}
    assert "1 reserved" in preview["action"]


def test_the_pilot_flag_closes_the_list_and_the_cancel(client, db, shop):
    offer = _seed_offer(db, shop["location"])
    token = _token(client, db, shop)
    assert "not open" in _error(_call(client, token, "list_my_rescue_bags", {}))
    msg = _error(_call(client, token, "cancel_rescue_bag", {"bag_id": str(offer.id)}))
    assert "not open" in msg
