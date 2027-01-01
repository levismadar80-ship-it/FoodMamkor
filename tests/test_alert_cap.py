"""MEH-1338 — fire_alerts frequency cap.

At most one message per (user, producer) in a rolling 24h window, on whatever
channel (MEH-4467), backed by the AlertLog ledger. Blocked alerts are dropped
(no digest in v1). The cap is isolated per (user, producer).
"""

from datetime import timedelta

from conftest import make_producer, make_user, verify_phone

from app.models import AlertLog, FavoriteAlert
from app.services.alert_sends import fire_alerts
from app.schemas.schemas import AlertContent
from app.utils.clock import utc_now

_SUB = {"endpoint": "https://fcm.googleapis.com/fcm/send/x", "keys": {"p256dh": "a", "auth": "b"}}


def _content():
    return AlertContent(title="עדכון", body="גוף", url="/p/1")


def _alert(db, user, producer, **flags):
    a = FavoriteAlert(
        user_id=user.id,
        producer_id=producer.id,
        notify_new_product=flags.get("notify_new_product", True),
        notify_new_event=flags.get("notify_new_event", True),
        notify_delivery_area=flags.get("notify_delivery_area", True),
        whatsapp_opt_in=flags.get("whatsapp_opt_in", False),
        push_subscription=flags.get("push_subscription"),
    )
    db.add(a)
    db.commit()
    db.refresh(a)
    return a


def _seed_log(db, user, producer, channel, *, sent_at=None):
    row = AlertLog(
        user_id=user.id,
        producer_id=producer.id,
        channel=channel,
        alert_type="new_product",
    )
    if sent_at is not None:
        row.sent_at = sent_at
    db.add(row)
    db.commit()


def _count(db, channel=None):
    q = db.query(AlertLog)
    if channel:
        q = q.filter(AlertLog.channel == channel)
    return q.count()


def _patch(monkeypatch):
    push, wa = [], []
    monkeypatch.setattr(
        "app.services.push.send_push_notification", lambda *a, **k: push.append(1) or "sent"
    )
    monkeypatch.setattr(
        "app.services.alert_sends.send_template", lambda *a, **k: wa.append(1) or True
    )
    return push, wa


class TestFrequencyCap:
    def test_one_message_per_person_and_the_second_is_capped(self, db, monkeypatch):
        push, wa = _patch(monkeypatch)
        producer = make_producer(db, name="Cap Farm")
        user = make_user(db, email="cap@example.com")
        user.phone = "0501234567"
        verify_phone(user)  # MEH-3302
        db.commit()
        _alert(
            db,
            user,
            producer,
            notify_new_product=True,
            whatsapp_opt_in=True,
            push_subscription=_SUB,
        )

        fire_alerts(db, producer.id, "new_product", _content())
        fire_alerts(db, producer.id, "new_product", _content())

        # MEH-4467: both channels on, one message: WhatsApp, not the browser too
        assert push == []
        assert wa == [1]  # delivered once, 2nd capped
        assert _count(db, "push") == 0
        assert _count(db, "whatsapp") == 1

    def test_a_message_on_one_channel_caps_the_other(self, db, monkeypatch):
        push, wa = _patch(monkeypatch)
        producer = make_producer(db, name="Chan Farm")
        user = make_user(db, email="chan@example.com")
        user.phone = "0502223344"
        verify_phone(user)  # MEH-3302
        db.commit()
        _alert(db, user, producer, whatsapp_opt_in=True, push_subscription=_SUB)
        _seed_log(db, user, producer, "push")  # push already sent in-window

        fire_alerts(db, producer.id, "new_product", _content())

        assert push == []
        assert wa == []  # already heard in the browser today

    def test_allowed_after_24h(self, db, monkeypatch):
        push, wa = _patch(monkeypatch)
        producer = make_producer(db, name="Old Farm")
        user = make_user(db, email="old@example.com")
        db.commit()
        _alert(db, user, producer, push_subscription=_SUB)
        _seed_log(
            db,
            user,
            producer,
            "push",
            sent_at=utc_now() - timedelta(hours=25),
        )

        fire_alerts(db, producer.id, "new_product", _content())

        assert push == [1]  # prior send was >24h ago → not capped

    def test_cap_isolated_per_user_and_producer(self, db, monkeypatch):
        push, _wa = _patch(monkeypatch)
        p1 = make_producer(db, name="P1")
        p2 = make_producer(db, name="P2")
        u1 = make_user(db, email="u1cap@example.com")
        u2 = make_user(db, email="u2cap@example.com")
        db.commit()
        _alert(db, u1, p1, push_subscription={"e": 1})
        _alert(db, u2, p1, push_subscription={"e": 2})
        _alert(db, u1, p2, push_subscription={"e": 3})
        _seed_log(db, u1, p1, "push")  # cap only (u1, p1, push)

        fire_alerts(db, p1.id, "new_product", _content())
        assert push == [1]  # u1@p1 capped; u2@p1 fires

        push.clear()
        fire_alerts(db, p2.id, "new_product", _content())
        assert push == [1]  # u1@p2 not capped (different producer)

    def test_failed_send_is_not_recorded(self, db, monkeypatch):
        # A raising channel must NOT write an AlertLog row — otherwise a
        # transient failure would suppress the next (real) attempt.
        push = []

        def boom(*a, **k):
            push.append(1)
            raise RuntimeError("boom")

        monkeypatch.setattr("app.services.push.send_push_notification", boom)
        monkeypatch.setattr("app.services.alert_sends.send_template", lambda *a, **k: True)

        producer = make_producer(db, name="Fail Farm")
        user = make_user(db, email="fail@example.com")
        db.commit()
        _alert(db, user, producer, push_subscription=_SUB)

        fire_alerts(db, producer.id, "new_product", _content())

        assert push == [1]  # attempted
        assert _count(db, "push") == 0  # but not recorded → retryable
