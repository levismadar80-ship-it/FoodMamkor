"""«טוב שנשאר» (Sapir 13/12) — a follower gets at most one rescue alert
(bag or single item, alert type new_rescue) per business per week, per
channel, on top of the 24h cap of every alert type (MEH-1338).

Drives the real fire_alerts with the channels mocked, like test_alert_cap.py.
"""

from datetime import timedelta

from conftest import make_producer, make_user, verify_phone

from app.models import AlertLog, FavoriteAlert
from app.services.alert_sends import fire_alerts
from app.schemas.schemas import AlertContent
from app.utils.clock import utc_now

_SUB = {"endpoint": "https://push.example/w", "keys": {"p256dh": "a", "auth": "b"}}


def _content():
    return AlertContent(title="טוב שנשאר היום", body="עוגה", url="/rescue")


def _follower(db, producer):
    user = make_user(db, email=f"wk-{producer.name}@example.com")
    db.add(
        FavoriteAlert(
            user_id=user.id,
            producer_id=producer.id,
            notify_new_rescue=True,
            notify_new_product=True,
            push_subscription=_SUB,
        )
    )
    db.commit()
    return user


def _seed(db, user, producer, alert_type, days_ago):
    db.add(
        AlertLog(
            user_id=user.id,
            producer_id=producer.id,
            channel="push",
            alert_type=alert_type,
            sent_at=utc_now() - timedelta(days=days_ago),
        )
    )
    db.commit()


def _pushes(monkeypatch):
    sent = []
    monkeypatch.setattr(
        "app.services.push.send_push_notification",
        lambda *a, **k: sent.append(1) or "sent",
    )
    return sent


def test_a_rescue_alert_three_days_ago_blocks_the_next_one(db, monkeypatch):
    sent = _pushes(monkeypatch)
    producer = make_producer(db, name="weekA")
    user = _follower(db, producer)
    _seed(db, user, producer, "new_rescue", days_ago=3)

    fire_alerts(db, producer.id, "new_rescue", _content())

    assert sent == []


def test_a_rescue_alert_eight_days_ago_lets_the_next_one_through(db, monkeypatch):
    sent = _pushes(monkeypatch)
    producer = make_producer(db, name="weekB")
    user = _follower(db, producer)
    _seed(db, user, producer, "new_rescue", days_ago=8)

    fire_alerts(db, producer.id, "new_rescue", _content())

    assert sent == [1]


def test_another_alert_type_three_days_ago_does_not_block_rescue(db, monkeypatch):
    sent = _pushes(monkeypatch)
    producer = make_producer(db, name="weekC")
    user = _follower(db, producer)
    _seed(db, user, producer, "new_product", days_ago=3)

    fire_alerts(db, producer.id, "new_rescue", _content())

    assert sent == [1]


def test_a_rescue_alert_three_days_ago_does_not_block_a_new_product(db, monkeypatch):
    sent = _pushes(monkeypatch)
    producer = make_producer(db, name="weekD")
    user = _follower(db, producer)
    _seed(db, user, producer, "new_rescue", days_ago=3)

    fire_alerts(db, producer.id, "new_product", _content())

    assert sent == [1]


def test_the_week_is_per_business(db, monkeypatch):
    sent = _pushes(monkeypatch)
    first = make_producer(db, name="weekE")
    second = make_producer(db, name="weekF")
    user = _follower(db, first)
    db.add(
        FavoriteAlert(
            user_id=user.id,
            producer_id=second.id,
            notify_new_rescue=True,
            push_subscription=_SUB,
        )
    )
    db.commit()
    _seed(db, user, first, "new_rescue", days_ago=3)

    fire_alerts(db, second.id, "new_rescue", _content())

    assert sent == [1]


def test_the_week_holds_on_whatsapp_too(db, monkeypatch):
    sent = []
    monkeypatch.setattr(
        "app.services.alert_sends.send_template", lambda *a, **k: sent.append(1) or True
    )
    producer = make_producer(db, name="weekG")
    user = make_user(db, email="wk-wa@example.com")
    user.phone = "0501234567"
    verify_phone(user)
    db.add(
        FavoriteAlert(
            user_id=user.id,
            producer_id=producer.id,
            notify_new_rescue=True,
            whatsapp_opt_in=True,
        )
    )
    db.add(
        AlertLog(
            user_id=user.id,
            producer_id=producer.id,
            channel="whatsapp",
            alert_type="new_rescue",
            sent_at=utc_now() - timedelta(days=3),
        )
    )
    db.commit()

    fire_alerts(db, producer.id, "new_rescue", _content())
    assert sent == []

    # Control: the same follower is reachable once the week is over.
    db.query(AlertLog).update({AlertLog.sent_at: utc_now() - timedelta(days=8)})
    db.commit()
    fire_alerts(db, producer.id, "new_rescue", _content())
    assert sent == [1]
