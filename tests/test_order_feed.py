"""MEH-3962 — the owner's private calendar link (an iCalendar feed).

The owner makes a link, pastes it in Google Calendar or on her iPhone, and her
confirmed orders show up: the time, the buyer's first name, what was ordered.
No phone, no address, no note, no price. Only the hash of the token is kept.
"""

from datetime import timedelta

from app.models.product_order_feeds import ProducerOrderFeed
from app.models.product_orders import ProductOrderItem
from app.services import product_order_feed as feed
from app.services.one_time_secret import token_hash
from app.utils.clock import utc_now
from tests import test_meh3263_order_route as route
from tests._test_meh3263_order_route__common import PHONE_STORED, Shop, stored_order

flag_on = route.flag_on

ME = "/producers/me/orders-calendar"


def _token(url: str) -> str:
    return url.rsplit("/", 1)[1].removesuffix(".ics")


def _make(client, shop) -> str:
    res = client.post(ME, headers=shop.headers)
    assert res.status_code == 200, res.text
    return _token(res.json()["url"])


def _line(db, order, name="עוגיות", qty=2, variant=None):
    db.add(
        ProductOrderItem(
            order_id=order.id,
            name=name,
            unit_price_agorot=1000,
            qty=qty,
            variant_name=variant,
        )
    )
    db.commit()


def _unfold(body: str) -> str:
    return body.replace("\r\n ", "")


# --- the format, without a database ------------------------------------------


def test_a_long_hebrew_line_folds_at_75_octets_without_cutting_a_letter():
    line = "SUMMARY:" + "עוגת גבינה, " * 12
    folded = feed._fold(line)
    for part in folded.split("\r\n"):
        assert len(part.encode("utf-8")) <= 75
        part.encode("utf-8").decode("utf-8")  # no half letter
    assert folded.replace("\r\n ", "") == line


def test_commas_semicolons_and_line_breaks_are_escaped():
    assert feed._escape("א,ב;ג\\ד\nה") == "א\\,ב\\;ג\\\\ד\\nה"


# --- the link -------------------------------------------------------------------


def test_the_link_is_shown_once_and_only_its_hash_is_kept(client, db, flag_on):
    shop = Shop(db)
    raw = _make(client, shop)
    row = db.get(ProducerOrderFeed, shop.producer.id)
    assert row.token_hash == token_hash(raw)
    assert raw not in row.token_hash
    state = client.get(ME, headers=shop.headers).json()
    assert state["active"] is True
    assert raw not in str(state)


def test_a_new_link_turns_the_old_one_off(client, db, flag_on):
    shop = Shop(db)
    old = _make(client, shop)
    new = _make(client, shop)
    assert client.get(f"/calendar/orders/{old}.ics").status_code == 404
    assert client.get(f"/calendar/orders/{new}.ics").status_code == 200


def test_turning_the_link_off_closes_the_feed(client, db, flag_on):
    shop = Shop(db)
    raw = _make(client, shop)
    assert client.delete(ME, headers=shop.headers).status_code == 204
    assert client.get(f"/calendar/orders/{raw}.ics").status_code == 404
    assert client.get(ME, headers=shop.headers).json()["active"] is False


def test_the_stored_hash_does_not_open_the_feed(client, db, flag_on):
    shop = Shop(db)
    _make(client, shop)
    stored = db.get(ProducerOrderFeed, shop.producer.id).token_hash
    assert client.get(f"/calendar/orders/{stored}.ics").status_code == 404


def test_a_calendar_app_may_check_the_link_with_head(client, db, flag_on):
    shop = Shop(db)
    raw = _make(client, shop)
    res = client.head(f"/calendar/orders/{raw}.ics")
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("text/calendar")
    assert client.head("/calendar/orders/nope.ics").status_code == 404


def test_order_staff_cannot_make_the_link(client, db, flag_on):
    from app.models.producer_staff import ProducerStaff
    from tests.conftest import auth_header, make_user

    shop = Shop(db)
    person = make_user(db, email="staff-feed@example.com", name="נועה כהן")
    db.add(
        ProducerStaff(
            producer_id=shop.producer.id,
            user_id=person.id,
            invited_email=person.email,
            expires_at=utc_now() + timedelta(days=7),
            status="active",
        )
    )
    db.commit()
    assert client.post(ME, headers=auth_header(person)).status_code == 403


def test_no_one_signed_out_makes_a_link(client, db, flag_on):
    assert client.post(ME).status_code in (401, 403)


def test_the_feed_is_dark_while_ordering_is_off(client, db):
    shop = Shop(db)
    raw = feed.make_feed(db, shop.producer.id)
    assert client.get(f"/calendar/orders/{raw}.ics").status_code == 404


# --- what the feed holds ------------------------------------------------------


def test_the_feed_holds_time_first_name_and_items_only(client, db, flag_on):
    shop = Shop(db)
    start = utc_now().replace(microsecond=0) + timedelta(days=2)
    order = stored_order(
        db,
        shop,
        "confirmed",
        slot_start=start,
        slot_end=start + timedelta(hours=1),
        customer_name="שירן לוי",
        note="קוד בניין סודי",
        delivery_address="הרצל 5 תל אביב",
        fulfilment="delivery",
    )
    _line(db, order, "עוגת גבינה", 2)
    _line(db, order, "חלה", 1, variant="גדולה")
    raw = _make(client, shop)
    res = client.get(f"/calendar/orders/{raw}.ics")
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("text/calendar")
    assert res.headers["Cache-Control"] == "private, no-store"
    body = _unfold(res.text)
    assert "\r\n" in res.text and body.startswith("BEGIN:VCALENDAR\r\n")
    assert f"UID:{order.id}@mehamakor" in body
    assert f"DTSTART:{start:%Y%m%dT%H%M%S}Z" in body
    assert "SUMMARY:שירן · 2 × עוגת גבינה\\, 1 × חלה · גדולה" in body
    for private in ("לוי", "סודי", "הרצל", PHONE_STORED):
        assert private not in body, private
    event = body.split("BEGIN:VEVENT\r\n")[1].split("\r\nEND:VEVENT")[0]
    keys = {line.split(":", 1)[0] for line in event.split("\r\n")}
    assert keys == {"UID", "DTSTAMP", "DTSTART", "DTEND", "SUMMARY"}


def test_only_orders_she_is_handing_over_reach_the_feed(client, db, flag_on):
    shop = Shop(db)
    start = utc_now() + timedelta(days=1)
    kept = {
        s: stored_order(
            db, shop, s, slot_start=start, slot_end=start + timedelta(hours=1)
        )
        for s in ("confirmed", "ready", "handed")
    }
    left = {
        s: stored_order(
            db, shop, s, slot_start=start, slot_end=start + timedelta(hours=1)
        )
        for s in (
            "pending",
            "change_proposed",
            "declined",
            "cancelled",
            "expired",
            "no_show",
        )
    }
    body = client.get(f"/calendar/orders/{_make(client, shop)}.ics").text
    for order in kept.values():
        assert str(order.id) in body
    for status, order in left.items():
        assert str(order.id) not in body, status


def test_an_agreed_hour_is_the_event_time(client, db, flag_on):
    shop = Shop(db)
    day = utc_now().replace(microsecond=0) + timedelta(days=3)
    hour = day + timedelta(hours=5)
    stored_order(
        db,
        shop,
        "confirmed",
        slot_start=day,
        slot_end=day + timedelta(hours=10),
        time_coordinated=True,
        handover_start=hour,
        handover_end=hour + timedelta(minutes=30),
    )
    body = _unfold(client.get(f"/calendar/orders/{_make(client, shop)}.ics").text)
    assert f"DTSTART:{hour:%Y%m%dT%H%M%S}Z" in body


def test_a_parcel_is_a_whole_day_not_twelve_hours(client, db, flag_on):
    # MEH-4293: its slot is the working day, 08:00-20:00, and it has no hour.
    # 22:30 UTC is already the next day in Israel, summer and winter.
    shop = Shop(db)
    start = (utc_now() + timedelta(days=3)).replace(
        hour=22, minute=30, second=0, microsecond=0
    )
    stored_order(
        db,
        shop,
        "confirmed",
        fulfilment="shipping",
        slot_start=start,
        slot_end=start + timedelta(hours=1),
    )
    body = _unfold(client.get(f"/calendar/orders/{_make(client, shop)}.ics").text)
    day = start + timedelta(days=1)
    assert f"DTSTART;VALUE=DATE:{day:%Y%m%d}\r\n" in body
    assert f"DTEND;VALUE=DATE:{day + timedelta(days=1):%Y%m%d}\r\n" in body
    assert "DTSTART:" not in body


def test_another_business_and_old_orders_stay_out(client, db, flag_on):
    shop, other = Shop(db), Shop(db)
    soon = utc_now() + timedelta(days=1)
    gone = utc_now() - timedelta(days=feed.DAYS_BACK + 1)
    theirs = stored_order(
        db, other, "confirmed", slot_start=soon, slot_end=soon + timedelta(hours=1)
    )
    old = stored_order(
        db, shop, "handed", slot_start=gone, slot_end=gone + timedelta(hours=1)
    )
    body = client.get(f"/calendar/orders/{_make(client, shop)}.ics").text
    assert str(theirs.id) not in body
    assert str(old.id) not in body


def test_a_custom_request_reads_as_one(client, db, flag_on):
    shop = Shop(db)
    soon = utc_now() + timedelta(days=1)
    stored_order(
        db, shop, "confirmed", slot_start=soon, slot_end=soon + timedelta(hours=1)
    )
    body = _unfold(client.get(f"/calendar/orders/{_make(client, shop)}.ics").text)
    assert "SUMMARY:דנה · בקשה אישית" in body


def test_a_link_in_a_buyer_name_does_not_reach_the_calendar(client, db, flag_on):
    shop = Shop(db)
    soon = utc_now() + timedelta(days=1)
    stored_order(
        db,
        shop,
        "confirmed",
        slot_start=soon,
        slot_end=soon + timedelta(hours=1),
        customer_name="https://evil.example.com דנה",
    )
    body = client.get(f"/calendar/orders/{_make(client, shop)}.ics").text
    assert "evil.example.com" not in body


def test_stopping_the_link_does_not_spend_the_budget_for_making_one(
    client, db, flag_on
):
    """«make» and «stop» each keep their own 10/hour (spec 74's burn-in).

    The limiter keys by path, so before per_method the two routes on
    /producers/me/orders-calendar shared one counter: five makes and five
    stops, and the sixth make was refused with 429.
    """
    shop = Shop(db)
    for _ in range(5):
        _make(client, shop)
        assert client.delete(ME, headers=shop.headers).status_code == 204
    statuses = [client.post(ME, headers=shop.headers).status_code for _ in range(6)]
    assert statuses[:5] == [200] * 5
    # Its own cap still holds: the 11th make within the hour is refused.
    assert statuses[5] == 429
