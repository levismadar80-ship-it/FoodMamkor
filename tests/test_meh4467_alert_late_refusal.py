"""MEH-4467: Meta takes a WhatsApp alert and refuses it later, through the
webhook (131049: this person got enough marketing messages). The alert goes to
the browser instead, and a person nothing reached is not counted as told.
"""

import uuid
from datetime import timedelta

import pytest
from conftest import make_producer

from app.models import AlertLog, FavoriteAlert
from app.models.models import OutboundMessage
from app.services.alert_sends import _recently_told, fire_alerts
from app.routers.whatsapp_webhook import _process_statuses
from app.schemas.schemas import AlertContent
from app.utils.clock import utc_now

from tests.test_meh4467_updates_reach import _follower

CONTENT = AlertContent(title="עדכון חדש", body="לחם שיפון", url="/shop#section-posts")


@pytest.fixture
def pushed(monkeypatch):
    calls = []
    monkeypatch.setattr(
        "app.services.push.send_push_notification",
        lambda *a, **k: calls.append(k) or "sent",
    )
    return calls


@pytest.fixture
def meta(db, monkeypatch):
    """Meta takes every template; the outbound row is written as in a real send."""
    ids = []

    def send(to, template, test_cause=False, on_accepted=None):
        ids.append(f"wamid.{uuid.uuid4()}")
        db.add(
            OutboundMessage(to_phone=to, kind="template[x]", meta_message_id=ids[-1])
        )
        db.commit()
        on_accepted(ids[-1])
        return True

    monkeypatch.setattr("app.services.alert_sends.send_template", send)
    return ids


def _receipt(db, wamid, status="failed", code=131049):
    counters = {"reconciled": 0, "unknown": 0}
    errors = [{"code": code, "title": "limit"}] if status == "failed" else []
    _process_statuses(db, [{"id": wamid, "status": status, "errors": errors}], counters)
    db.expire_all()


def _shop(db):
    return make_producer(db, name="מאפיית השבוע", status="approved")


def _logs(db):
    db.expire_all()
    return db.query(AlertLog).all()


def test_a_later_refusal_goes_to_the_browser_once(db, meta, pushed):
    shop = _shop(db)
    _follower(db, shop, push=True, whatsapp=True)
    fire_alerts(db, shop.id, "new_post", CONTENT)
    assert pushed == []

    _receipt(db, meta[0])
    _receipt(db, meta[0])  # Meta delivers at least once

    (call,) = pushed
    assert (call["title"], call["body"], call["url"]) == (
        CONTENT.title,
        CONTENT.body,
        CONTENT.url,
    )
    (row,) = _logs(db)
    assert (row.channel, row.push_fallback) == ("push", None)


def test_with_no_browser_the_person_is_not_counted_and_can_hear_again(db, meta, pushed):
    shop = _shop(db)
    user = _follower(db, shop, push=False, whatsapp=True)
    fire_alerts(db, shop.id, "new_post", CONTENT)
    assert _recently_told(db, user.id, shop.id, "new_post")

    _receipt(db, meta[0])

    assert pushed == [] and _logs(db) == []
    assert not _recently_told(db, user.id, shop.id, "new_post")


@pytest.mark.parametrize("outcome", ["failed", "gone", "skipped"])
def test_a_browser_that_fails_too_leaves_nobody_told(db, meta, monkeypatch, outcome):
    monkeypatch.setattr(
        "app.services.push.send_push_notification", lambda *a, **k: outcome
    )
    shop = _shop(db)
    _follower(db, shop, push=True, whatsapp=True)
    fire_alerts(db, shop.id, "new_post", CONTENT)
    _receipt(db, meta[0])
    assert _logs(db) == []


def test_a_delivered_message_stays_whatsapp(db, meta, pushed):
    shop = _shop(db)
    _follower(db, shop, push=True, whatsapp=True)
    fire_alerts(db, shop.id, "new_post", CONTENT)
    _receipt(db, meta[0], status="delivered")
    _receipt(db, meta[0])  # a failed after a delivered changes nothing
    assert pushed == []
    assert [row.channel for row in _logs(db)] == ["whatsapp"]


def test_a_refusal_hours_later_is_not_sent_to_the_browser(db, meta, pushed):
    shop = _shop(db)
    _follower(db, shop, push=True, whatsapp=True)
    fire_alerts(db, shop.id, "new_post", CONTENT)
    db.query(AlertLog).update({AlertLog.sent_at: utc_now() - timedelta(hours=2)})
    db.commit()
    _receipt(db, meta[0])
    assert pushed == [] and _logs(db) == []


def test_a_person_who_switched_the_alert_off_gets_nothing(db, meta, pushed):
    shop = _shop(db)
    _follower(db, shop, push=True, whatsapp=True)
    fire_alerts(db, shop.id, "new_post", CONTENT)
    db.query(FavoriteAlert).update({FavoriteAlert.notify_new_post: False})
    db.commit()
    _receipt(db, meta[0])
    assert pushed == [] and _logs(db) == []


def test_a_refusal_before_the_row_was_written_is_still_seen(db, monkeypatch, pushed):
    """The receipt can come back before the sender wrote its ledger row."""

    def send(to, template, test_cause=False, on_accepted=None):
        wamid = f"wamid.{uuid.uuid4()}"
        db.add(OutboundMessage(to_phone=to, kind="template[x]", meta_message_id=wamid))
        db.commit()
        _receipt(db, wamid)
        on_accepted(wamid)
        return True

    monkeypatch.setattr("app.services.alert_sends.send_template", send)
    shop = _shop(db)
    _follower(db, shop, push=True, whatsapp=True)
    fire_alerts(db, shop.id, "new_post", CONTENT)
    assert len(pushed) == 1
    assert [row.channel for row in _logs(db)] == ["push"]


def test_a_refused_order_message_touches_no_alert(db, meta, pushed):
    shop = _shop(db)
    _follower(db, shop, push=True, whatsapp=True)
    fire_alerts(db, shop.id, "new_post", CONTENT)
    db.add(
        OutboundMessage(
            to_phone="972500000001", kind="template[order]", meta_message_id="wamid.o"
        )
    )
    db.commit()
    _receipt(db, "wamid.o")
    assert pushed == []
    assert [row.channel for row in _logs(db)] == ["whatsapp"]
