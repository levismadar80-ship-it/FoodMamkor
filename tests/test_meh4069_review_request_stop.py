"""MEH-4069 — the way out of the «איך היה?» email (Sapir 31/12/2026): its link
and one-click header stop it for that address, from every business, and it goes
out only in the daytime."""

from datetime import datetime, time, timedelta
from urllib.parse import parse_qs, urlparse

import pytest

from app.models.engagement import ReviewRequestStop
from app.models.product_orders import ProductOrderNotification
from app.services import email_stops, product_order_outbox as outbox
from app.services import review_request_stop as stop
from app.services.email_layout import text_to_html
from app.utils.clock import ISRAEL_TZ, utc_now
from tests.conftest import auth_header, make_user
from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import Wire, due_order, outcome_of, owe_now

REVIEW = ("review_request", "email")
PASSWORD = "Zx7Yp9Mq2Lr4"  # guard-ok: make_user's default, not a credential
PAGE = "/review-requests/unsubscribe"


def _send_one(db, monkeypatch, address="dana@example.com", **order):
    """One review request to a new buyer: what left, and its row."""
    wire = Wire(monkeypatch)
    buyer = make_user(db, email=address)
    row = owe_now(
        db, due_order(db, Shop(db), "handed", user_id=buyer.id, **order), *REVIEW
    )
    outbox.dispatch_due(db)
    return wire, buyer, row


def _stop_line(body):
    label, _, url = body.strip().rsplit("\n", 1)[-1].partition(": ")
    return label, url


@pytest.mark.parametrize(
    "locale, label, path",
    [
        ("he", "להפסקת מיילים שמבקשים ביקורת", "/unsubscribe/review-requests"),
        ("en", "Stop emails that ask for a review", "/en/unsubscribe/review-requests"),
    ],
)
def test_the_email_ends_with_a_quiet_way_out(db, monkeypatch, locale, label, path):
    wire, _, _ = _send_one(db, monkeypatch, buyer_locale=locale)
    _, subject, body, *_ = wire.mail[0]
    said, url = _stop_line(body)
    assert said == label
    assert urlparse(url).path.removeprefix("/he") == path
    html = text_to_html(subject, body, lang=locale)
    # One filled button, the review; the stop is small print under the card.
    before, _, after = html.partition(label)
    assert "mso-padding-alt" in before and "mso-padding-alt" not in after
    assert before.count("mso-padding-alt") == 1
    headers = wire.headers[0]
    assert headers["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    assert (
        "/api/review-requests/unsubscribe/one-click?token="
        in (headers["List-Unsubscribe"])
    )


def test_a_press_stops_it_from_every_business_and_twice_is_once(
    db, client, monkeypatch
):
    wire, buyer, _ = _send_one(db, monkeypatch, address="Dana@Example.com")
    token = parse_qs(urlparse(_stop_line(wire.mail[0][2])[1]).query)["token"][0]
    assert client.post(PAGE, json={"token": token}).status_code == 200
    first = db.query(ReviewRequestStop).one().created_at
    assert client.post(PAGE, json={"token": token}).status_code == 200
    db.expire_all()
    kept = db.query(ReviewRequestStop).one()
    assert (kept.email, kept.created_at) == ("dana@example.com", first)

    wire.mail.clear()
    other = Shop(db)
    row = owe_now(db, due_order(db, other, "handed", user_id=buyer.id), *REVIEW)
    # What she waits for still arrives.
    ready = owe_now(
        db, due_order(db, other, "ready", user_id=buyer.id), "ready", "email"
    )
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("skipped", "stopped", 0)
    assert outcome_of(db, ready)[0] == "sent"


def test_another_customer_still_gets_hers(db, client, monkeypatch):
    client.post(PAGE, json={"token": stop.stop_token("noa@example.com")})
    _, _, row = _send_one(db, monkeypatch)
    assert outcome_of(db, row)[0] == "sent"


def test_only_a_post_with_a_token_of_this_list_changes_anything(db, client):
    from app.services.email_link_token import sign_link

    one_click = f"{PAGE}/one-click"
    good = stop.stop_token("dana@example.com")
    opened = client.get(one_click, params={"token": good}, follow_redirects=False)
    assert opened.status_code == 303
    assert "/unsubscribe/review-requests?token=" in opened.headers["location"]
    for bad in ("x", good[:-3], sign_link("newsletter_unsubscribe", "a@example.com")):
        refused = client.post(PAGE, json={"token": bad})
        assert refused.status_code == 400
        assert refused.json()["detail"]["code"] == "unsubscribe_link_invalid"
        assert client.post(one_click, params={"token": bad}).status_code == 400
    assert db.query(ReviewRequestStop).count() == 0
    assert client.post(one_click, params={"token": good}).status_code == 200
    assert stop.is_stopped(db, " DANA@example.com ")


def test_the_stop_follows_an_address_change_and_keeps_its_time(db):
    long_ago = utc_now() - timedelta(days=90)
    db.add(ReviewRequestStop(email="old@example.com", created_at=long_ago))
    db.commit()
    stop.follow(db, "Old@example.com", "New@example.com", old_is_hers=True)
    stop.follow(db, "nobody@example.com", "else@example.com", old_is_hers=True)
    db.commit()
    kept = db.query(ReviewRequestStop).one()
    assert (kept.email, kept.created_at) == ("new@example.com", long_ago)
    # An old stop is not a new one in the admin's 30 days.
    assert _counted(db) == 0
    stop.erase(db, "new@example.com")
    assert not stop.is_stopped(db, "new@example.com")


@pytest.mark.parametrize(
    "proved, stopped",
    [(True, {"new@example.com"}), (False, {"old@example.com", "new@example.com"})],
)
def test_changing_the_address_in_the_account(db, client, proved, stopped):
    """It follows her also from an address she never proved (a typo, fixed by a
    second change). That one may be a stranger's: its own stop stays put."""
    user = make_user(db, email="old@example.com", email_verified=proved)
    stop.stop_by_token(db, stop.stop_token("old@example.com"))
    changed = client.patch(
        "/users/me",
        json={"email": "new@example.com", "current_password": PASSWORD},
        headers=auth_header(user),
    )
    assert changed.status_code == 200, changed.text
    assert {row.email for row in db.query(ReviewRequestStop)} == stopped


def test_deleting_the_account_deletes_the_stop(db, client):
    user = make_user(db, email="dana@example.com", email_verified=True)
    for address in ("dana@example.com", "noa@example.com"):
        stop.stop_by_token(db, stop.stop_token(address))
    gone = client.post(
        "/auth/me/delete", json={"password": PASSWORD}, headers=auth_header(user)
    )
    assert gone.status_code in (200, 204), gone.text
    assert [row.email for row in db.query(ReviewRequestStop)] == ["noa@example.com"]


def test_the_admin_sees_how_many_stopped(db):
    assert _counted(db) == 0
    stop.stop_by_token(db, stop.stop_token("dana@example.com"))
    assert _counted(db) == 1


def _counted(db):
    lines = email_stops.summary(db, utc_now())
    return next(x["stopped"] for x in lines if x["kind"] == "review_request")


@pytest.fixture
def real_hours(monkeypatch):
    """conftest opens the hours for the rest of the suite."""
    monkeypatch.setattr(outbox, "REVIEW_REQUEST_HOURS", (time(9), time(20)))
    monkeypatch.setattr(outbox, "REVIEW_REQUEST_RESTS", True)


def _il(month, day, hour, minute=0):
    return datetime(2027, month, day, hour, minute, tzinfo=ISRAEL_TZ)


@pytest.mark.parametrize(
    "handed, due",
    [
        (_il(1, 10, 12), _il(1, 11, 12)),
        (_il(1, 10, 9), _il(1, 11, 9)),
        (_il(1, 10, 19, 59), _il(1, 11, 19, 59)),
        (_il(1, 10, 20), _il(1, 12, 9)),
        (_il(1, 10, 23, 50), _il(1, 12, 9)),
        (_il(1, 10, 3), _il(1, 11, 9)),
        # The night the clock moves forward (26/3/2027): still nine on the wall.
        (_il(3, 25, 2), _il(3, 26, 9)),
        # Friday is open until 14:00; from there to the end of Shabbat, Sunday.
        (_il(1, 14, 13, 59), _il(1, 15, 13, 59)),
        (_il(1, 14, 14), _il(1, 17, 9)),
        (_il(1, 15, 12), _il(1, 17, 9)),
        # Pesach, Thursday 22/4/2027.
        (_il(4, 21, 11), _il(4, 23, 9)),
    ],
)
def test_it_goes_out_in_the_daytime(real_hours, handed, due):
    assert outbox._in_review_hours(handed + outbox.REVIEW_REQUEST_AFTER) == due


def test_the_hour_is_the_one_written_on_the_row(db, monkeypatch):
    from app.services.product_order_state import Actor, apply_transition

    monkeypatch.setattr(outbox, "_in_review_hours", lambda at: at + timedelta(hours=9))
    buyer = make_user(db, email="dana@example.com")
    order = due_order(db, Shop(db), "ready", user_id=buyer.id)
    before = utc_now()
    apply_transition(db, order, "handed", Actor("business"))
    db.commit()
    row = db.query(ProductOrderNotification).filter_by(order_id=order.id).one()
    assert row.send_after >= before + outbox.REVIEW_REQUEST_AFTER + timedelta(hours=9)


def _owed_at(db, at, **shop):
    buyer = make_user(db, email="dana@example.com")
    order = due_order(db, Shop(db, **shop), "handed", user_id=buyer.id)
    row = owe_now(db, order, *REVIEW)
    row.send_after = at
    db.commit()
    return row


def test_one_that_comes_up_at_night_waits_for_the_morning(db, monkeypatch, real_hours):
    """A retry after 20:00, or a day's wait that ends before 9:00."""
    wire = Wire(monkeypatch)
    row = _owed_at(db, _il(1, 11, 19, 59))
    for now, moved_to in [
        (_il(1, 11, 20, 5), _il(1, 12, 9)),
        (_il(1, 12, 8, 30), None),
    ]:
        outbox.dispatch_due(db, now=now)
        assert outcome_of(db, row) == ("pending", None, 0)
        assert row.send_after == (moved_to or _il(1, 12, 9))
    assert wire.mail == []
    outbox.dispatch_due(db, now=_il(1, 12, 9, 1))
    assert outcome_of(db, row)[0] == "sent"


@pytest.mark.parametrize("observant", [True, False])
def test_after_shabbat_it_waits_for_sunday_morning(
    db, monkeypatch, real_hours, observant
):
    """The rest ends at 21:00 on Saturday, 16/1/2027, for every business."""
    wire = Wire(monkeypatch)
    row = _owed_at(db, _il(1, 16, 10), shabbat_observant=observant)
    outbox.dispatch_due(db, now=_il(1, 16, 10, 1))
    outbox.dispatch_due(db, now=_il(1, 16, 21, 1))
    assert outcome_of(db, row) == ("pending", None, 0)
    assert (row.send_after, wire.mail) == (_il(1, 17, 9), [])
