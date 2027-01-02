"""MEH-4467: one marketing WhatsApp a day to a phone, from all businesses
together. Every message comes from the site's one number; the alerts that find
the day taken go to the browser or wait for a free morning.
"""

from datetime import timedelta

import pytest
from conftest import make_producer

from app.models import AlertLog, FavoriteAlert
from app.models.alert_waiting import MarketingWhatsappDay, WaitingAlert
from app.models.events import Event, GroupBuy
from app.models.producer_posts import ProducerPost
from app.services.alert_sends import fire_alerts
from app.schemas.schemas import AlertContent
from app.services import marketing_whatsapp
from app.services.alert_waiting import send_waiting
from app.services.retention_purge import run_purge
from app.utils.clock import israel_today, utc_now

from tests.test_meh4467_updates_reach import PUSH, _follower


@pytest.fixture
def sent(monkeypatch):
    calls = []
    monkeypatch.setattr(
        "app.services.push.send_push_notification",
        lambda *a, **k: calls.append(("push", k["body"])) or "sent",
    )
    monkeypatch.setattr(
        "app.services.alert_sends._send_whatsapp_alert",
        lambda to, name, content, **k: calls.append(("wa", name)) or True,
    )
    return calls


@pytest.fixture
def shops(db):
    return [make_producer(db, name=f"עסק {n}", status="approved") for n in "אבג"]


def _fire(db, shop, alert_type="new_post", post_id=None):
    content = AlertContent(title="חדש", body=f"חדש {shop.name}", post_id=post_id)
    return fire_alerts(db, shop.id, alert_type, content)


def _follow(db, user, *shops, push=False):
    for shop in shops:
        db.add(
            FavoriteAlert(
                user_id=user.id,
                producer_id=shop.id,
                whatsapp_opt_in=True,
                push_subscription=PUSH if push else None,
            )
        )
    db.commit()


def _customer(db, shops, *, push=False):
    user = _follower(db, shops[0], push=push, whatsapp=True)
    _follow(db, user, *shops[1:], push=push)
    return user


def _next_morning(db):
    """The day is free again; the week of each business is not."""
    db.query(MarketingWhatsappDay).delete()
    db.commit()


def _waiting(db):
    db.expire_all()
    return db.query(WaitingAlert).count()


def test_the_second_business_waits_and_each_gets_its_morning(db, shops, sent):
    _customer(db, shops)
    for shop in shops:
        # Someone will be told: the owner never reads «nobody».
        assert _fire(db, shop) is False
    assert sent == [("wa", "עסק א")]
    assert _waiting(db) == 2
    # Not counted to the owner before it went out.
    assert db.query(AlertLog).count() == 1

    assert send_waiting(db) == 0  # the same day
    _next_morning(db)
    assert send_waiting(db) == 1
    assert send_waiting(db) == 0  # the later runs of the same morning
    _next_morning(db)
    assert send_waiting(db) == 1
    assert sorted(sent) == [("wa", "עסק א"), ("wa", "עסק ב"), ("wa", "עסק ג")]
    assert _waiting(db) == 0


def test_with_a_browser_nothing_waits(db, shops, sent):
    _customer(db, shops, push=True)
    _fire(db, shops[0])
    _fire(db, shops[1])
    assert sent == [("wa", "עסק א"), ("push", "חדש עסק ב")]
    assert _waiting(db) == 0


def test_the_cap_covers_every_kind_of_alert_and_a_rescue_bag_never_waits(
    db, shops, sent
):
    _customer(db, shops)
    _fire(db, shops[0], "new_event")
    _fire(db, shops[1], "new_product")
    _fire(db, shops[2], "new_rescue")
    assert sent == [("wa", "עסק א")]
    assert [w.alert_type for w in db.query(WaitingAlert)] == ["new_product"]


def test_two_accounts_of_one_phone_share_the_day(db, shops, sent):
    first = _follower(db, shops[0], push=False, whatsapp=True)
    second = _follower(db, shops[1], push=False, whatsapp=True)
    second.phone = f"+972{first.phone[1:]}"
    db.commit()
    _fire(db, shops[0])
    _fire(db, shops[1])
    assert sent == [("wa", "עסק א")]


def test_other_customers_are_not_held_back(db, shops, sent):
    _customer(db, shops)
    _follower(db, shops[1], push=False, whatsapp=True)
    _fire(db, shops[0])
    _fire(db, shops[1])
    assert sent == [("wa", "עסק א"), ("wa", "עסק ב")]


def test_the_business_heard_longest_ago_goes_first(db, shops, sent):
    user = _customer(db, shops)
    db.add(
        AlertLog(
            user_id=user.id,
            producer_id=shops[1].id,
            channel="whatsapp",
            alert_type="new_post",
            sent_at=utc_now() - timedelta(days=8),
        )
    )
    db.commit()
    marketing_whatsapp.take_marketing_day(db, user.phone, "cart_reminder")
    _fire(db, shops[1])
    _fire(db, shops[2])  # waits after, never heard
    assert sent == []
    _next_morning(db)
    send_waiting(db)
    assert sent == [("wa", "עסק ג")]


def test_what_is_no_longer_wanted_or_true_is_dropped(db, shops, sent):
    user = _customer(db, shops)
    post = ProducerPost(
        producer_id=shops[1].id, body="לחם", expires_at=utc_now() + timedelta(days=1)
    )
    db.add(post)
    db.commit()
    marketing_whatsapp.take_marketing_day(db, user.phone, "cart_reminder")
    _fire(db, shops[0])
    _fire(db, shops[1], post_id=post.id)
    _fire(db, shops[2])
    assert _waiting(db) == 3

    db.query(FavoriteAlert).filter_by(producer_id=shops[0].id).delete()  # unfollowed
    shops[2].status = "suspended"
    post.expires_at = utc_now()
    db.commit()
    _next_morning(db)
    assert send_waiting(db) == 0
    assert (sent, _waiting(db)) == ([], 0)


def test_a_deleted_update_or_an_old_one_stops_waiting(db, shops, sent):
    user = _customer(db, shops)
    post = ProducerPost(
        producer_id=shops[0].id, body="לחם", expires_at=utc_now() + timedelta(days=9)
    )
    db.add(post)
    db.commit()
    marketing_whatsapp.take_marketing_day(db, user.phone, "cart_reminder")
    _fire(db, shops[0], post_id=post.id)
    _fire(db, shops[1])
    db.delete(post)
    db.commit()
    assert _waiting(db) == 1
    _next_morning(db)
    assert send_waiting(db, utc_now() + timedelta(days=5)) == 0
    assert (sent, _waiting(db)) == ([], 0)


def test_newer_news_of_one_business_replaces_the_older(db, shops, sent):
    user = _customer(db, shops)
    marketing_whatsapp.take_marketing_day(db, user.phone, "cart_reminder")
    _fire(db, shops[0], "new_event")
    _fire(db, shops[0], "new_product")
    assert [w.alert_type for w in db.query(WaitingAlert)] == ["new_product"]


def test_a_message_that_did_not_go_out_frees_the_day(db, shops, sent, monkeypatch):
    _customer(db, shops)
    with monkeypatch.context() as m:
        m.setattr("app.services.alert_sends._send_whatsapp_alert", lambda *a, **k: False)
        _fire(db, shops[0])
    _fire(db, shops[1])
    assert sent == [("wa", "עסק ב")]


def test_what_did_not_go_out_in_the_morning_waits_for_the_next_run(
    db, shops, sent, monkeypatch
):
    user = _customer(db, shops)
    marketing_whatsapp.take_marketing_day(db, user.phone, "cart_reminder")
    _fire(db, shops[0])
    _fire(db, shops[1])
    ages = {w.producer_id: w.created_at for w in db.query(WaitingAlert)}
    _next_morning(db)
    with monkeypatch.context() as m:
        m.setattr("app.services.alert_sends._send_whatsapp_alert", lambda *a, **k: False)
        assert send_waiting(db) == 0
    db.expire_all()
    # Both are still there, as old as they were.
    assert {w.producer_id: w.created_at for w in db.query(WaitingAlert)} == ages
    assert send_waiting(db) == 1


def test_an_older_update_gives_way_to_the_one_held_for_this_morning(db, shops, sent):
    user = _customer(db, shops)
    older, newer = (
        ProducerPost(
            producer_id=shops[0].id,
            body=body,
            created_at=utc_now() - timedelta(hours=ago),
            expires_at=utc_now() + timedelta(days=1),
        )
        for body, ago in (("לחם", 9), ("חלה", 2))
    )
    newer.alert_due_at = utc_now() - timedelta(minutes=1)
    db.add_all([older, newer])
    db.commit()
    marketing_whatsapp.take_marketing_day(db, user.phone, "cart_reminder")
    _fire(db, shops[0], post_id=older.id)
    _next_morning(db)
    assert send_waiting(db) == 0
    assert _waiting(db) == 0


def test_a_day_is_taken_once_and_forgotten_with_the_account(db):
    assert (
        marketing_whatsapp.take_marketing_day(db, "050-1234567", "cart_reminder")
        is True
    )
    assert (
        marketing_whatsapp.take_marketing_day(db, "+972501234567", "new_post") is False
    )
    assert (
        marketing_whatsapp.take_marketing_day(db, "+44 7700 900123", "new_post") is True
    )
    assert marketing_whatsapp.take_marketing_day(db, None, "new_post") is False
    marketing_whatsapp.forget_marketing_days(db, {"0501234567"})
    db.commit()
    assert marketing_whatsapp.is_taken(db, "0501234567") is False
    marketing_whatsapp.purge_old(db, israel_today() + timedelta(days=2))
    assert db.query(MarketingWhatsappDay).count() == 0


@pytest.mark.parametrize("over", ["passed", "cancelled", None])
@pytest.mark.parametrize("kind", ["events", "group-buys"])
def test_an_event_or_group_buy_that_ended_is_not_announced(db, shops, sent, kind, over):
    _customer(db, shops)
    _fire(db, shops[0])
    if kind == "events":
        item = Event(
            producer_id=shops[1].id,
            title="סדנה",
            event_date=israel_today() + timedelta(days=-1 if over == "passed" else 1),
            category="workshop",
            is_active=over != "cancelled",
        )
    else:
        item = GroupBuy(
            producer_id=shops[1].id,
            title="קמח",
            product_name="קמח",
            price_per_unit_regular=10,
            price_per_unit_group=8,
            min_participants=2,
            deadline=utc_now() + timedelta(days=-1 if over == "passed" else 1),
            status="cancelled" if over == "cancelled" else "open",
        )
    db.add(item)
    db.commit()
    content = AlertContent(title="חדש", body="חדש", url=f"/{kind}/{item.id}")
    alert_type = "new_event" if kind == "events" else "new_group_buy"
    fire_alerts(db, shops[1].id, alert_type, content)
    assert _waiting(db) == 1
    _next_morning(db)
    assert send_waiting(db) == (0 if over else 1)
    assert _waiting(db) == 0


def test_what_waited_too_long_goes_at_night_too(db, shops, sent):
    _customer(db, shops)
    _fire(db, shops[0])
    _fire(db, shops[1])
    db.query(WaitingAlert).update({"created_at": utc_now() - timedelta(days=5)})
    db.commit()
    run_purge(db)
    assert _waiting(db) == 0
