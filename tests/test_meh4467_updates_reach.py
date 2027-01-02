"""MEH-4467 (Sapir 30/12): the update of a business reaches a person at most
once a week, the owner sees who it would reach now, and afterwards how many it
went to and how many of them ordered.

The number before publishing is held to the real fan-out: the same seed goes
through `fire_alerts` with the send functions patched.
"""

from datetime import datetime, timedelta, timezone

import pytest
from conftest import auth_header, make_producer, make_user, verify_phone
from fastapi import BackgroundTasks

from app.models import AlertLog, FavoriteAlert, InboundMessage
from app.models.producer_posts import ProducerPost
from app.models.product_orders import ProductOrder, ProductOrderEvent
from app.services import alert_sends
from app.services.alert_sends import (
    alert_reach,
    fire_alerts,
    resume_from_tap,
    stop_from_tap,
)
from app.schemas.schemas import AlertContent
from app.services import producer_posts as posts_svc
from app.services import rescue_digest
from app.services.producer_posts import (
    alert_hold_until,
    fire_new_post_alert,
    send_held_alerts,
)
from app.utils.clock import ISRAEL_TZ, utc_now

from tests import test_meh_509_pr2c_webhook as hook
from tests.test_pickup_arrival_confirm import _post as _meta_posts

PUSH = {"endpoint": "https://push.example/u", "keys": {"p256dh": "a", "auth": "b"}}
CONTENT = AlertContent(title="t", body="b", url="/x")


@pytest.fixture
def shop(db):
    producer = make_producer(db, name="מאפיית השבוע", status="approved")
    owner = make_user(db, role="producer", email="owner-reach@example.com")
    owner.producer_id = producer.id
    db.commit()
    return producer, auth_header(owner)


@pytest.fixture(autouse=True)
def working_hours(monkeypatch):
    """An update is announced at once. By the real clock a run from Friday
    14:00 counted the people of Sunday morning, and the send is today's.
    `night` is the case that waits."""
    monkeypatch.setattr(posts_svc, "alert_hold_until", lambda now: None)


@pytest.fixture
def sent(monkeypatch):
    calls = []
    monkeypatch.setattr(
        "app.services.push.send_push_notification",
        lambda *a, **k: calls.append("push") or "sent",
    )
    monkeypatch.setattr(
        "app.services.alert_sends._send_whatsapp_alert",
        lambda *a, **k: calls.append("wa") or True,
    )
    return calls


_COUNTER = iter(range(10_000))


def _follower(db, producer, *, push=True, whatsapp=False, wants=True):
    n = next(_COUNTER)
    user = make_user(db, email=f"reach-{n}@example.com")
    if whatsapp:
        user.phone = f"050{n:07d}"
        verify_phone(user)
    db.add(
        FavoriteAlert(
            user_id=user.id,
            producer_id=producer.id,
            notify_new_post=wants,
            push_subscription=PUSH if push else None,
            whatsapp_opt_in=whatsapp,
        )
    )
    db.commit()
    return user


def _heard(  # noqa: PLR0913 — one argument per ledger column
    db, user, producer, *, alert_type="new_post", channel="push", ago, post=None
):
    db.add(
        AlertLog(
            user_id=user.id,
            producer_id=producer.id,
            channel=channel,
            alert_type=alert_type,
            sent_at=utc_now() - ago,
            post_id=post.id if post else None,
        )
    )
    db.commit()


def _fire(db, producer):
    fire_alerts(db, producer.id, "new_post", CONTENT)


def _publish_alert(db, producer, post):
    """The alert of a post, through the function the create route calls."""
    tasks = BackgroundTasks()
    fire_new_post_alert(tasks, db, producer, post)
    for task in tasks.tasks:
        task.func(*task.args, **task.kwargs)


def _reach(client, headers):
    out = client.get("/producers/me/alert-reach", headers=headers).json()
    return out["new_post"], out["new_post_now"]


# ---------- once a week ----------


@pytest.mark.parametrize(("days", "goes_out"), [(3, False), (6, False), (8, True)])
def test_an_update_goes_to_a_person_once_a_week(db, shop, sent, days, goes_out):
    producer, _ = shop
    _heard(db, _follower(db, producer), producer, ago=timedelta(days=days))
    _fire(db, producer)
    assert bool(sent) is goes_out


@pytest.mark.parametrize("clock_moved", [timedelta(0), timedelta(hours=1)])
def test_last_weeks_morning_alert_does_not_hold_this_weeks_back(
    db, shop, sent, clock_moved
):
    """Last Monday's alert went out some seconds after 08:00, and this Monday's
    is sent at 08:00 sharp: less than seven days apart, and an hour less when
    summer time began in between."""
    producer, _ = shop
    _heard(
        db,
        _follower(db, producer),
        producer,
        ago=timedelta(days=7) - timedelta(seconds=40) - clock_moved,
    )
    _fire(db, producer)
    assert sent == ["push"]


def test_a_new_product_three_days_ago_does_not_hold_an_update_back(db, shop, sent):
    producer, _ = shop
    user = _follower(db, producer)
    _heard(db, user, producer, alert_type="new_product", ago=timedelta(days=3))
    _fire(db, producer)
    assert sent == ["push"]


def test_the_owners_codes_digest_does_not_hold_an_update_back(client, db, shop, sent):
    """An owner who follows her own business: the digest is not an alert."""
    producer, headers = shop
    user = _follower(db, producer)
    _heard(
        db, user, producer, alert_type=rescue_digest.ALERT_TYPE,
        channel=rescue_digest.CHANNEL_DIGEST, ago=timedelta(hours=1),
    )  # fmt: skip
    assert _reach(client, headers) == (1, 1)
    _fire(db, producer)
    assert sent == ["push"]


# ---------- what the owner sees before publishing ----------


def test_nobody_signed_up(client, shop):
    assert _reach(client, shop[1]) == (0, 0)


def test_the_number_now_is_who_the_fan_out_sends_to(
    client, db, shop, sent, monkeypatch
):
    # As by day: at night the number is for the morning, and the send is now.
    monkeypatch.setattr(posts_svc, "alert_hold_until", lambda now: None)
    producer, headers = shop
    other = make_producer(db, name="עסק אחר", status="approved")
    day, week = timedelta(days=1), timedelta(days=7)
    _follower(db, producer)  # free
    _follower(db, producer, wants=False)  # never asked for updates
    _follower(db, producer, push=False)  # no channel
    _heard(db, _follower(db, producer), producer, ago=3 * day)  # this week's update
    _heard(db, _follower(db, producer), producer, ago=week + day)  # last week's
    _heard(  # a product message this morning caps every type
        db, _follower(db, producer), producer, alert_type="new_product", ago=day / 4
    )
    _heard(  # an older product message caps nothing
        db, _follower(db, producer), producer, alert_type="new_product", ago=3 * day
    )
    both = _follower(
        db, producer, whatsapp=True
    )  # heard in the browser: WhatsApp waits too
    _heard(db, both, producer, ago=3 * day)
    _heard(db, _follower(db, producer), other, ago=3 * day)  # another business's

    total, now = _reach(client, headers)
    before = {row.id for row in db.query(AlertLog)}
    _fire(db, producer)
    went_to = {r.user_id for r in db.query(AlertLog) if r.id not in before}

    assert total == 7
    assert now == len(went_to) == 4
    assert _reach(client, headers) == (7, 0)


# ---------- what the owner sees after ----------


def _post(db, producer, ago=timedelta(days=2)):
    now = utc_now()
    post = ProducerPost(
        producer_id=producer.id,
        body="לחם חדש",
        created_at=now - ago,
        updated_at=now,
        expires_at=now + timedelta(days=20),
    )
    db.add(post)
    db.commit()
    return post


def _order(db, producer, user, *, ago=timedelta(days=1), made_by="customer", **over):
    slot = datetime.now(timezone.utc) + timedelta(days=5)
    fields = {
        "customer_name": "דנה",
        "customer_phone": "0501234567",
        "fulfilment": "pickup",
        "status": "confirmed",
        "source": "site",
        "estimated_total_agorot": 1000,
        "delivery_fee_agorot": 0,
        "slot_start": slot,
        "slot_end": slot + timedelta(hours=1),
        "created_at": utc_now() - ago,
    } | over
    order = ProductOrder(producer_id=producer.id, user_id=user.id, **fields)
    db.add(order)
    db.flush()
    db.add(
        ProductOrderEvent(
            order_id=order.id, from_status=None, to_status="pending", actor=made_by
        )
    )
    db.commit()


def _listed(client, headers):
    r = client.get("/producers/me/posts", headers=headers)
    assert r.status_code == 200, r.text
    return [(p["alerted"], p["ordered_after"]) for p in r.json()]


def test_an_update_nobody_was_told_about_has_no_numbers(client, db, shop):
    _post(db, shop[0])
    assert _listed(client, shop[1]) == [(None, None)]


def _refuse_push(monkeypatch):
    monkeypatch.setattr(
        "app.services.push.send_push_notification", lambda *a, **k: "failed"
    )


def _break_the_read(monkeypatch):
    def down(*a, **k):
        raise RuntimeError("database down")

    monkeypatch.setattr(alert_sends, "opted_in_alerts", down)


@pytest.mark.parametrize(
    ("follows", "breaks", "alerted"),
    [
        (False, None, 0),  # nobody to tell: certain
        (True, None, 1),
        (True, _refuse_push, None),  # tried, and maybe it arrived
        (True, _break_the_read, None),  # who follows was never read
    ],
)
@pytest.mark.parametrize("held", [False, True])
def test_nobody_was_told_is_said_only_when_certain(  # noqa: PLR0913
    client, db, shop, sent, monkeypatch, held, follows, breaks, alerted
):
    producer, headers = shop
    if follows:
        _follower(db, producer)
    post = _post(db, producer)
    if held:
        post.alert_due_at = utc_now()
        db.commit()
    with monkeypatch.context() as broken:
        if breaks:
            breaks(broken)
        if held:
            assert send_held_alerts(db) == 1
        else:
            _publish_alert(db, producer, post)
    assert _listed(client, headers) == [(alerted, None)]


def test_a_morning_send_that_was_cut_short_is_not_called_nobody(
    client, db, shop, sent, monkeypatch
):
    """The server stops after the update was taken. It is not sent again, since
    some may have it, and the owner is not told that nobody got it."""
    producer, headers = shop
    _follower(db, producer)
    post = _post(db, producer)
    post.alert_due_at = utc_now()
    db.commit()

    def stop(*a, **k):
        raise RuntimeError("server stopped")

    with monkeypatch.context() as broken:
        broken.setattr("app.services.alert_sends.fire_alerts", stop)
        with pytest.raises(RuntimeError):
            send_held_alerts(db)

    assert send_held_alerts(db) == 0
    assert sent == []
    assert _listed(client, headers) == [(None, None)]


def test_an_update_past_its_end_is_not_announced(db, shop, sent):
    """A server that was down for days must not announce what left the page."""
    producer, _ = shop
    _follower(db, producer)
    post = _post(db, producer)
    post.alert_due_at = utc_now() - timedelta(days=8)
    post.expires_at = utc_now() - timedelta(minutes=1)
    db.commit()
    assert send_held_alerts(db) == 0
    assert sent == []


def test_under_five_orders_are_not_counted_to_the_owner(client, db, shop):
    """She sees who orders, so a small count names a follower."""
    producer, headers = shop
    post = _post(db, producer, ago=timedelta(days=8))
    people = [_follower(db, producer) for _ in range(6)]
    for user in people:
        _heard(db, user, producer, ago=timedelta(days=8), post=post)
    for user in people[:4]:
        _order(db, producer, user, ago=timedelta(days=3))
    assert _listed(client, headers) == [(6, None)]
    _order(db, producer, people[4], ago=timedelta(days=3))
    assert _listed(client, headers) == [(6, 5)]


@pytest.mark.parametrize(("last_told", "shown"), [(6, None), (8, 5)])
def test_orders_are_counted_once_the_whole_week_is_over(
    client, db, shop, last_told, shown
):
    """A count that grows while people order names the one who just did."""
    producer, headers = shop
    post = _post(db, producer, ago=timedelta(days=8))
    people = [_follower(db, producer) for _ in range(6)]
    for user in people[:5]:
        _heard(db, user, producer, ago=timedelta(days=8), post=post)
        _order(db, producer, user, ago=timedelta(days=3))
    _heard(db, people[5], producer, ago=timedelta(days=last_told), post=post)
    assert _listed(client, headers) == [(6, shown)]


def test_counts_people_once_and_only_real_orders_of_that_week(client, db, shop):
    producer, headers = shop
    other = make_producer(db, name="עסק שכן", status="approved")
    sent_ago = timedelta(days=9) - timedelta(minutes=1)
    post = _post(db, producer, ago=timedelta(days=9))
    people = [_follower(db, producer) for _ in range(11)]
    for user in people:
        _heard(db, user, producer, ago=sent_ago, post=post)
    _heard(db, people[0], producer, channel="whatsapp", ago=sent_ago, post=post)
    in_week = timedelta(days=5)
    for user in people[:5]:
        _order(db, producer, user, ago=in_week)
    _order(db, producer, people[0], ago=in_week)  # the same person again
    _order(db, producer, people[5], ago=timedelta(days=1))  # after the week
    _order(db, producer, people[6], ago=timedelta(days=12))  # before it
    _order(db, producer, people[7], ago=in_week, status="cancelled")
    _order(db, other, people[8], ago=in_week)
    _order(db, producer, people[9], ago=in_week, source="owner")
    _order(db, producer, people[10], ago=in_week, made_by="system")  # weekly job
    assert _listed(client, headers) == [(11, 5)]


def test_two_updates_minutes_apart_keep_their_own_numbers(client, db, shop, sent):
    """The first went to nobody, the second to one person, 20 minutes later:
    the time of a message does not say which update it told about."""
    producer, headers = shop
    _post(db, producer, ago=timedelta(minutes=20))
    second = _post(db, producer, ago=timedelta(minutes=1))
    _follower(db, producer)
    _publish_alert(db, producer, second)
    assert sent == ["push"]
    assert _listed(client, headers) == [(1, None), (None, None)]


def test_a_message_that_names_no_update_is_not_guessed(client, db, shop):
    """Ledger rows from before the column."""
    producer, headers = shop
    _post(db, producer)
    _heard(db, _follower(db, producer), producer, ago=timedelta(days=2))
    assert _listed(client, headers) == [(None, None)]


@pytest.mark.parametrize("first, second", [("push", "whatsapp"), ("whatsapp", "push")])
def test_the_week_starts_at_the_first_message(client, db, shop, first, second):
    """Two channels, two hours apart: an order between them counts, whichever
    row the database hands over first."""
    producer, headers = shop
    post = _post(db, producer, ago=timedelta(days=9))
    people = [_follower(db, producer) for _ in range(5)]
    for user in people:
        _heard(db, user, producer, channel=second, ago=timedelta(hours=200), post=post)
        _heard(db, user, producer, channel=first, ago=timedelta(hours=202), post=post)
        _order(db, producer, user, ago=timedelta(hours=201))
    assert _listed(client, headers) == [(5, 5)]


def test_the_public_page_never_carries_the_numbers(client, db, shop):
    producer, _ = shop
    _post(db, producer)
    _heard(db, _follower(db, producer), producer, ago=timedelta(days=2))
    posts = client.get(f"/producers/{producer.id}").json()["posts"]
    assert len(posts) == 1
    assert not {"alerted", "ordered_after"} & posts[0].keys()


# A message that did not go out is not a message the customer got: it must not
# use up the cap, and the owner must not be told that it arrived.


@pytest.mark.parametrize("outcome", ["skipped", "failed", "gone"])
def test_a_push_that_did_not_go_out_is_not_recorded(db, shop, monkeypatch, outcome):
    producer, _ = shop
    _follower(db, producer)
    monkeypatch.setattr(
        "app.services.push.send_push_notification", lambda *a, **k: outcome
    )

    fire_alerts(db, producer.id, "new_post", CONTENT)

    assert db.query(AlertLog).count() == 0


@pytest.mark.parametrize("outcome, kept", [("gone", False), ("failed", True)])
def test_only_a_browser_that_is_gone_is_forgotten(db, shop, monkeypatch, outcome, kept):
    producer, _ = shop
    _follower(db, producer)
    monkeypatch.setattr(
        "app.services.push.send_push_notification", lambda *a, **k: outcome
    )

    fire_alerts(db, producer.id, "new_post", CONTENT)

    db.expire_all()
    assert bool(db.query(FavoriteAlert).one().push_subscription) is kept
    assert alert_reach(db, producer.id, "new_post") == int(kept)


def test_a_whatsapp_meta_did_not_take_is_not_recorded(db, shop, monkeypatch):
    producer, _ = shop
    _follower(db, producer, push=False, whatsapp=True)
    monkeypatch.setattr("app.services.alert_sends.send_template", lambda *a, **k: False)

    fire_alerts(db, producer.id, "new_post", CONTENT)

    assert db.query(AlertLog).count() == 0


def _refused(*a, **k):
    return False


def _down(*a, **k):
    raise RuntimeError("down")


@pytest.mark.parametrize(
    "whatsapp, channel",
    [(lambda *a, **k: True, "whatsapp"), (_refused, "push"), (_down, "push")],
    ids=["whatsapp took it", "whatsapp refused", "whatsapp is down"],
)
def test_a_person_with_both_channels_gets_one_message(
    db, shop, sent, monkeypatch, whatsapp, channel
):
    producer, _ = shop
    monkeypatch.setattr("app.services.alert_sends._send_whatsapp_alert", whatsapp)
    _follower(db, producer, whatsapp=True)

    fire_alerts(db, producer.id, "new_post", CONTENT)

    assert [row.channel for row in db.query(AlertLog)] == [channel]
    assert sent == (["push"] if channel == "push" else [])


@pytest.mark.parametrize(
    "alert_type, waits", [("new_post", True), ("new_rescue", False)]
)
def test_only_a_rescue_alert_is_never_delivered_late(
    db, shop, monkeypatch, alert_type, waits
):
    producer, _ = shop
    _follower(db, producer)
    ttls = []
    monkeypatch.setattr(
        "app.services.push.send_push_notification",
        lambda *a, ttl, **k: ttls.append(ttl) or "sent",
    )

    fire_alerts(db, producer.id, alert_type, CONTENT)

    assert [ttl > 0 for ttl in ttls] == [waits]


def test_a_failed_write_does_not_silence_the_people_after_it(
    db, shop, sent, monkeypatch
):
    producer, _ = shop
    for _ in range(3):
        _follower(db, producer)
    record, tries = alert_sends._record_alert_send, []

    def first_fails(*args):
        tries.append(args)
        if len(tries) == 1:
            db.add(AlertLog())  # no user: the database refuses the row
            db.commit()
        record(*args)

    monkeypatch.setattr(alert_sends, "_record_alert_send", first_fails)

    fire_alerts(db, producer.id, "new_post", CONTENT)

    assert len(sent) == 3
    assert db.query(AlertLog).count() == 2


# ---------- not at night, on Shabbat or on a holiday ----------


def _il(*parts):
    return datetime(*parts, tzinfo=ISRAEL_TZ)


@pytest.mark.parametrize(
    "posted, told",
    [
        (_il(2026, 12, 29, 8, 0), None),  # Tuesday
        (_il(2026, 12, 29, 20, 59), None),
        (_il(2026, 12, 29, 21, 0), _il(2026, 12, 30, 8, 0)),
        (
            _il(2026, 12, 30, 2, 0),
            _il(2026, 12, 30, 8, 0),
        ),  # after midnight: the same day
        (_il(2027, 1, 1, 10, 0), None),  # Friday morning
        (_il(2027, 1, 1, 17, 0), _il(2027, 1, 3, 8, 0)),  # Shabbat came in
        (
            _il(2027, 1, 1, 22, 0),
            _il(2027, 1, 3, 8, 0),
        ),  # Friday night waits for Sunday
        (_il(2027, 1, 2, 12, 0), _il(2027, 1, 3, 8, 0)),  # Shabbat noon
        (_il(2027, 1, 2, 23, 0), _il(2027, 1, 3, 8, 0)),
        (_il(2027, 10, 2, 12, 0), _il(2027, 10, 4, 8, 0)),  # Rosh Hashana, two days
        (
            _il(2027, 3, 25, 22, 0),
            _il(2027, 3, 26, 8, 0),
        ),  # the clock changes that night
    ],
)
def test_when_the_alert_of_an_update_goes_out(posted, told):
    assert alert_hold_until(posted) == told


@pytest.fixture
def night(monkeypatch):
    """An update posted now is announced ten hours from now."""
    at = utc_now() + timedelta(hours=10)
    monkeypatch.setattr(posts_svc, "alert_hold_until", lambda now: at)
    monkeypatch.setattr(
        "app.services.approved_edit_moderation.moderate", lambda *a, **k: "APPROVED"
    )
    return at


def _publish(client, headers, body="לחם חדש"):
    r = client.post("/producers/me/posts", json={"body": body}, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()


def test_an_update_posted_at_night_tells_once_in_the_morning(
    client, db, shop, sent, night
):
    producer, headers = shop
    _follower(db, producer)
    out = _publish(client, headers)

    assert datetime.fromisoformat(out["alert_at"]) == night
    assert sent == []  # nothing at night
    assert send_held_alerts(db, night - timedelta(minutes=1)) == 0
    assert send_held_alerts(db, night) == 1
    assert sent == ["push"]
    assert send_held_alerts(db, night + timedelta(minutes=30)) == 0  # never twice

    listed = client.get("/producers/me/posts", headers=headers).json()[0]
    assert (listed["alert_at"], listed["alerted"]) == (None, 1)


def test_an_update_deleted_before_the_morning_tells_nobody(
    client, db, shop, sent, night
):
    producer, headers = shop
    _follower(db, producer)
    post_id = _publish(client, headers)["id"]
    assert (
        client.delete(f"/producers/me/posts/{post_id}", headers=headers).status_code
        == 200
    )

    assert send_held_alerts(db, night) == 0
    assert sent == []


def test_an_update_posted_by_day_is_told_at_once(
    client, db, shop, sent, night, monkeypatch
):
    monkeypatch.setattr(posts_svc, "alert_hold_until", lambda now: None)
    producer, headers = shop
    _follower(db, producer)

    assert _publish(client, headers)["alert_at"] is None
    assert sent == ["push"]
    assert send_held_alerts(db, night) == 0


def test_a_borderline_update_is_not_promised_an_alert(
    client, db, shop, sent, night, monkeypatch
):
    monkeypatch.setattr(
        "app.services.approved_edit_moderation.moderate", lambda *a, **k: "FLAGGED"
    )
    _follower(db, shop[0])
    assert _publish(client, shop[1])["alert_at"] is None
    assert send_held_alerts(db, night) == 0
    assert sent == []


def _alert_ats(client, headers):
    """Newest first, as the owner's list."""
    rows = client.get("/producers/me/posts", headers=headers).json()
    return [bool(row["alert_at"]) for row in rows]


def test_of_two_updates_in_one_night_only_the_first_is_promised_an_alert(
    client, db, shop, sent, night
):
    producer, headers = shop
    _follower(db, producer)
    first = _publish(client, headers)
    reach = client.get("/producers/me/alert-reach", headers=headers).json()
    assert (reach["new_post_now"], reach["new_post_waiting"]) == (0, True)

    assert _publish(client, headers, "עוגה חדשה")["alert_at"] is None
    assert _alert_ats(client, headers) == [False, True]
    # Without the first, the second is the one that goes out.
    client.delete(f"/producers/me/posts/{first['id']}", headers=headers)
    assert _alert_ats(client, headers) == [True]
    assert send_held_alerts(db, night) == 1
    assert sent == ["push"]


def test_no_morning_is_promised_when_nobody_would_hear(client, db, shop, night):
    producer, headers = shop
    _heard(db, _follower(db, producer), producer, ago=timedelta(days=2))
    assert _publish(client, headers)["alert_at"] is None
    reach = client.get("/producers/me/alert-reach", headers=headers).json()
    assert (reach["new_post_now"], reach["new_post_waiting"]) == (0, False)


def test_an_overdue_alert_does_not_silence_an_update_by_day(
    client, db, shop, night, monkeypatch
):
    """The morning runs were missed: an update posted now tells at once, and
    the one that still waits promises no hour that has passed."""
    producer, headers = shop
    _follower(db, producer)
    waits = _post(db, producer)
    waits.alert_due_at = utc_now() - timedelta(hours=5)
    db.commit()
    monkeypatch.setattr(posts_svc, "alert_hold_until", lambda now: None)
    reach = client.get("/producers/me/alert-reach", headers=headers).json()
    assert (reach["new_post_now"], reach["new_post_waiting"]) == (1, False)
    assert _alert_ats(client, headers) == [False]


def test_the_number_at_night_is_for_the_morning(client, db, shop, night):
    """Heard 6 days and 20 hours ago: capped now, not ten hours from now."""
    producer, headers = shop
    ago = timedelta(days=6, hours=20)
    _heard(db, _follower(db, producer), producer, ago=ago)
    assert _reach(client, headers) == (1, 1)


def test_a_business_suspended_before_the_morning_tells_nobody(
    client, db, shop, sent, night
):
    producer, headers = shop
    _follower(db, producer)
    _publish(client, headers)
    producer.status = "suspended"
    db.commit()
    assert send_held_alerts(db, night) == 0
    assert sent == []


def test_a_claim_hidden_before_the_morning_is_not_announced(
    client, db, shop, sent, night, monkeypatch
):
    """The certificate ran out overnight, so the page hides the update."""
    producer, headers = shop
    _follower(db, producer)
    _publish(client, headers)
    monkeypatch.setattr(posts_svc, "_hidden_claim", lambda *a: True)
    assert send_held_alerts(db, night) == 0
    assert sent == []


def test_the_form_says_when_an_update_posted_now_is_told(client, shop, monkeypatch):
    at = _il(2027, 1, 3, 8, 0)
    monkeypatch.setattr(posts_svc, "alert_hold_until", lambda now: at)
    out = client.get("/producers/me/alert-reach", headers=shop[1]).json()
    assert datetime.fromisoformat(out["new_post_at"]) == at


@pytest.mark.parametrize("resting, runs", [(True, 0), (False, 1)])
def test_the_morning_run_itself_keeps_shabbat(monkeypatch, resting, runs):
    """A server down on Friday morning must not send on Shabbat at 08:00."""
    ran = []
    monkeypatch.setattr(
        posts_svc, "alert_hold_until", lambda now: now if resting else None
    )
    monkeypatch.setattr(posts_svc, "send_held_alerts", lambda db: ran.append(1) or 0)
    posts_svc.run_held_post_alerts()
    assert len(ran) == runs


# ---------- the button that stops one business ----------


@pytest.fixture
def replies(monkeypatch):
    out = []
    monkeypatch.setattr(
        "app.services.alert_sends.send_text",
        lambda to, body, test_cause=False, reply_button=None: (
            out.append((to, body, reply_button)) or True
        ),
    )
    return out


def _row(db, user, producer):
    return db.query(FavoriteAlert).filter_by(user_id=user.id, producer_id=producer.id)


def _stop_tap(user, payload, *, phone=None, message_id="wamid.stop01"):
    return {
        "from": phone or f"972{user.phone[1:]}",
        "id": message_id,
        "timestamp": "1716381000",
        "type": "button",
        "button": {"payload": payload, "text": "הפסקת עדכונים מבית העסק"},
    }


def test_a_tap_stops_that_business_and_no_other(db, shop, sent, replies):
    producer, _ = shop
    other = make_producer(db, name="עסק אחר", status="approved")
    user = _follower(db, producer, whatsapp=True)
    db.add(FavoriteAlert(user_id=user.id, producer_id=other.id, whatsapp_opt_in=True))
    db.commit()
    alert = _row(db, user, producer).one()

    assert stop_from_tap(db, _stop_tap(user, f"stop-updates:{alert.id}")) == "stopped"
    ((_, body, button),) = replies
    assert "מאפיית השבוע" in body
    assert button == (f"resume-updates:{alert.id}", "להחזיר את העדכונים")

    _fire(db, producer)
    assert sent == []  # neither WhatsApp nor the browser in its place
    _fire(db, other)
    assert sent == ["wa"]


def test_a_tap_stops_both_accounts_of_one_phone(db, shop, sent, replies):
    producer, _ = shop
    user = _follower(db, producer, whatsapp=True)
    same_phone = _follower(db, producer, whatsapp=True)
    same_phone.phone = f"+972{user.phone[1:]}"
    someone_else = _follower(db, producer, whatsapp=True)
    db.commit()
    payload = f"stop-updates:{_row(db, user, producer).one().id}"
    assert stop_from_tap(db, _stop_tap(user, payload)) == "stopped"
    assert _row(db, same_phone, producer).one().whatsapp_opt_in is False
    assert _row(db, someone_else, producer).one().whatsapp_opt_in is True


def test_a_tap_from_another_phone_or_a_foreign_payload_stops_nothing(
    db, shop, sent, replies
):
    producer, _ = shop
    user = _follower(db, producer, whatsapp=True)
    payload = f"stop-updates:{_row(db, user, producer).one().id}"
    tap = _stop_tap(user, payload, phone="972509999999")
    assert stop_from_tap(db, tap) == "wrong_phone"
    assert stop_from_tap(db, _stop_tap(user, "arrive:x")) == "not_ours"
    assert stop_from_tap(db, _stop_tap(user, "stop-updates:x")) == "not_ours"
    gone = "stop-updates:00000000-0000-0000-0000-000000000000"
    assert stop_from_tap(db, _stop_tap(user, gone)) == "unknown"
    assert replies == []
    _fire(db, producer)
    assert sent == ["wa"]


def test_a_signed_tap_through_the_webhook_stops_it(
    client, db, shop, replies, monkeypatch
):
    from app.routers import whatsapp_webhook

    monkeypatch.setattr(
        whatsapp_webhook.settings, "whatsapp_app_secret", hook.FAKE_APP_SECRET
    )
    producer, _ = shop
    user = _follower(db, producer, whatsapp=True)
    payload = f"stop-updates:{_row(db, user, producer).one().id}"
    assert _meta_posts(client, _stop_tap(user, payload)).status_code == 200
    db.expire_all()
    alert = _row(db, user, producer).one()
    assert (alert.whatsapp_opt_in, alert.push_subscription) == (False, None)
    inbound = db.query(InboundMessage).filter_by(meta_message_id="wamid.stop01").one()
    assert inbound.bot_replied is True  # the after-hours reply skips a tap
    assert len(replies) == 1


# ---------- a stop pressed by mistake ----------


def _resume_tap(user, alert, *, phone=None, message_id="wamid.resume01"):
    return {
        "from": phone or f"972{user.phone[1:]}",
        "id": message_id,
        "timestamp": "1716381005",
        "type": "interactive",
        "interactive": {
            "type": "button_reply",
            "button_reply": {
                "id": f"resume-updates:{alert.id}",
                "title": "להחזיר את העדכונים",
            },
        },
    }


def test_a_tap_brings_the_updates_back_to_that_account_only(db, shop, sent, replies):
    producer, _ = shop
    user = _follower(db, producer, whatsapp=True)
    same_phone = _follower(db, producer, whatsapp=True)
    same_phone.phone = f"+972{user.phone[1:]}"
    db.commit()
    alert = _row(db, user, producer).one()
    stop_from_tap(db, _stop_tap(user, f"stop-updates:{alert.id}"))
    assert resume_from_tap(db, _resume_tap(user, alert)) == "resumed"
    assert _row(db, same_phone, producer).one().whatsapp_opt_in is False
    assert replies[-1][1:] == ("העדכונים ממאפיית השבוע חזרו.", None)
    _fire(db, producer)
    assert sent == ["wa"]


def test_a_foreign_phone_brings_nothing_back(db, shop, sent, replies):
    producer, _ = shop
    user = _follower(db, producer, whatsapp=True)
    alert = _row(db, user, producer).one()
    stop_from_tap(db, _stop_tap(user, f"stop-updates:{alert.id}"))
    tap = _resume_tap(user, alert, phone="972509999999")
    assert resume_from_tap(db, tap) == "wrong_phone"
    assert alert.whatsapp_opt_in is False
    assert len(replies) == 1


def test_an_old_button_does_not_take_back_a_later_opt_out(
    client, db, shop, replies, monkeypatch
):
    """Stop, then «הסר», then the button of the first answer."""
    from app.routers import whatsapp_webhook
    from app.services.user_phone_verify import is_opted_out

    monkeypatch.setattr(
        whatsapp_webhook.settings, "whatsapp_app_secret", hook.FAKE_APP_SECRET
    )
    monkeypatch.setattr(whatsapp_webhook, "send_text", lambda *a, **k: True)
    producer, _ = shop
    user = _follower(db, producer, whatsapp=True)
    alert = _row(db, user, producer).one()
    phone = f"972{user.phone[1:]}"
    _meta_posts(client, _stop_tap(user, f"stop-updates:{alert.id}"))
    _meta_posts(
        client,
        {
            "from": phone,
            "id": "wamid.optout01",
            "timestamp": "1716381002",
            "type": "text",
            "text": {"body": "הסר"},
        },
    )
    assert _meta_posts(client, _resume_tap(user, alert)).status_code == 200
    db.expire_all()
    assert _row(db, user, producer).one().whatsapp_opt_in is False
    assert is_opted_out(db, phone) is True
    assert "לא חזרו" in replies[-1][1]


@pytest.mark.parametrize(
    ("live", "name"), [(False, "favorite_alert_he_v1"), (True, "favorite_alert_he_v2")]
)
def test_the_button_goes_out_only_once_it_is_live(db, shop, monkeypatch, live, name):
    """The WhatsApp also carries the update's own words, not only that there is one."""
    producer, _ = shop
    out = []
    monkeypatch.setattr("app.services.alert_sends.FAVORITE_STOP_LIVE", live)
    monkeypatch.setattr(
        "app.services.alert_sends.send_template",
        lambda to, template, **kw: out.append(template) or True,
    )
    user = _follower(db, producer, push=False, whatsapp=True)
    post = ProducerPost(producer_id=producer.id, body="לחם שיפון חדש")
    fire_alerts(db, producer.id, "new_post", posts_svc._alert_content(producer, post))
    (template,) = out
    assert template.name == name
    assert template.update_line == "לחם שיפון חדש"
    if live:
        alert_id = _row(db, user, producer).one().id
        assert template.payload == f"stop-updates:{alert_id}"
        link, stop = template.to_components()[1:]
        assert (link["sub_type"], link["index"]) == ("url", 0)
        assert stop == {
            "type": "button",
            "sub_type": "quick_reply",
            "index": 1,
            "parameters": [{"type": "payload", "payload": template.payload}],
        }


def test_an_update_whose_first_line_is_only_emoji_still_goes_out(db, shop, monkeypatch):
    producer, _ = shop
    out = []
    monkeypatch.setattr(
        "app.services.alert_sends.send_template",
        lambda to, template, **kw: out.append(template) or True,
    )
    _follower(db, producer, push=False, whatsapp=True)
    post = ProducerPost(producer_id=producer.id, body="🍞🍞\nלחם שיפון")
    fire_alerts(db, producer.id, "new_post", posts_svc._alert_content(producer, post))
    (template,) = out
    assert template.update_line == "עדכון חדש ממאפיית השבוע"


@pytest.mark.parametrize(
    ("stop_button", "name"),
    [(False, "favorite_alert_he_v1"), (True, "favorite_alert_he_v2")],
)
def test_the_whatsapp_line_of_an_update_is_the_one_on_the_page(  # noqa: PLR0913
    client, db, shop, monkeypatch, stop_button, name
):
    producer, headers = shop
    _follower(db, producer, push=False, whatsapp=True)
    templates = []
    monkeypatch.setattr(alert_sends, "FAVORITE_STOP_LIVE", stop_button)
    monkeypatch.setattr(
        alert_sends,
        "send_template",
        lambda _to, template, **_: templates.append(template) or True,
    )
    body = "ביום שישי פתוחים עד 13:00, לחם שיפון ב־28 ₪\nפרטים בהמשך"
    made = client.post("/producers/me/posts", json={"body": body}, headers=headers)
    assert made.status_code == 201, made.text
    page = client.get(f"/producers/{producer.id}")
    assert page.status_code == 200, page.text
    (post,) = page.json()["posts"]
    (said,) = templates
    assert (said.name, said.producer_name) == (name, page.json()["name"])
    assert said.update_line == post["body"].splitlines()[0]
