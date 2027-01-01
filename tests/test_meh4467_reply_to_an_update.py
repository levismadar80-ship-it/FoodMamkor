"""MEH-4467: a customer who writes back to a business's update reached the
site's number, not the business. She is told so once, with the business's page.
"""

from datetime import timedelta

import pytest
from conftest import make_producer, make_user

from app.models import AlertLog, InboundMessage
from app.models.models import OutboundMessage
from app.services import alert_reply
from app.utils.clock import utc_now

from _test_meh3263_order_route__common import (  # noqa: F401
    PHONE_STORED,
    Shop,
    buyer_module,
    flag_on,
)
from tests.test_meh3296_order_notifications import due_order

PHONE = "972501234567"


@pytest.fixture
def answers(db, monkeypatch):
    out = []

    def send_text(to, body, test_cause=False):
        out.append((to, body))
        db.add(OutboundMessage(to_phone=PHONE, kind="text", status="accepted"))
        db.commit()
        return True

    monkeypatch.setattr(alert_reply, "send_text", send_text)
    return out


@pytest.fixture
def update(db):
    shop = make_producer(db, name="מאפיית השבוע", status="approved")
    log = AlertLog(
        user_id=make_user(db, email="asks@example.com").id,
        producer_id=shop.id,
        channel="whatsapp",
        alert_type="new_post",
    )
    db.add(log)
    db.commit()
    _sent(db, "wamid.update", alert_log_id=log.id, ago=timedelta(hours=1))
    return shop


def _sent(db, wamid, *, ago=timedelta(0), **columns):
    db.add(
        OutboundMessage(
            to_phone=PHONE,
            kind="template[x]",
            meta_message_id=wamid,
            created_at=utc_now() - ago,
            **columns,
        )
    )
    db.commit()


def _says(db, words="נשאר עוד?", wamid="wamid.in", **more):
    message = {"from": PHONE, "id": wamid, "type": "text", "text": {"body": words}}
    return alert_reply.point_to_business(db, message | more)


def test_she_is_pointed_to_the_business_once(db, update, answers):
    db.add(InboundMessage(from_phone=PHONE, meta_message_id="wamid.in", body="?"))
    db.commit()
    assert _says(db) == "answered"
    ((to, body),) = answers
    assert to == PHONE
    assert "מאפיית השבוע" in body and str(update.slug or update.id) in body
    db.expire_all()
    assert db.query(InboundMessage).one().bot_replied is True  # no second answer
    assert _says(db, "תודה") == "not_ours"


@pytest.mark.parametrize("words", ["הסר", "stop"])
def test_an_opt_out_gets_only_its_own_answer(db, update, answers, words):
    assert _says(db, words) == "not_ours"
    assert answers == []


def test_a_question_about_something_else_is_left_alone(db, update, answers):
    assert _says(db, context={"id": "wamid.older-order"}) == "not_ours"
    assert _says(db, type="button") == "not_ours"
    _sent(db, "wamid.order")  # an order message came after the update
    assert _says(db) == "not_ours"
    assert answers == []


def test_a_day_later_it_is_no_longer_about_the_update(db, update, answers):
    db.query(OutboundMessage).update(
        {OutboundMessage.created_at: utc_now() - timedelta(hours=30)}
    )
    db.commit()
    assert _says(db) == "not_ours"


def test_a_phone_the_account_keeps_with_a_zero_is_hers_too(db, update, answers):
    db.query(OutboundMessage).update({OutboundMessage.to_phone: "0501234567"})
    db.commit()
    assert _says(db) == "answered"


def test_with_an_open_order_only_a_quoted_update_is_about_the_update(
    db, update, answers
):
    """Order messages leave no row here, so the update looks like the last one."""
    due_order(db, Shop(db), "confirmed")
    db.query(OutboundMessage).update({OutboundMessage.to_phone: PHONE_STORED})
    db.commit()
    assert _says(db, **{"from": PHONE_STORED}) == "not_ours"
    quoted = {"from": PHONE_STORED, "context": {"id": "wamid.update"}}
    assert _says(db, **quoted) == "answered"
    assert len(answers) == 1


def test_an_answer_that_did_not_go_out_leaves_her_to_the_usual_one(
    db, update, monkeypatch
):
    monkeypatch.setattr(alert_reply, "send_text", lambda *a, **k: False)
    db.add(InboundMessage(from_phone=PHONE, meta_message_id="wamid.in", body="?"))
    db.commit()
    assert _says(db) == "failed"
    db.expire_all()
    assert db.query(InboundMessage).one().bot_replied is False
