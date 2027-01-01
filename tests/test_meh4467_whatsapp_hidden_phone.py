"""MEH-4467: WhatsApp usernames. A message can come without the phone number."""

from __future__ import annotations

import logging
from typing import Any

import pytest

from app.models import InboundMessage, User
from app.models.models import OutboundMessage
from app.routers import whatsapp_webhook as webhook
from app.utils.clock import utc_now

PHONE = "972501234599"
OURS = "wamid.hidden_phone_ours"


@pytest.fixture
def sent(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    to: list[str] = []
    monkeypatch.setattr(webhook, "send_text", lambda phone, *_a, **_k: to.append(phone))
    return to


@pytest.fixture
def person(db: Any) -> User:
    user = User(
        email="hidden-phone@example.com",
        name="בדיקה",
        phone="050-1234599",
        whatsapp_consent_at=utc_now(),
    )
    db.add(user)
    db.add(
        OutboundMessage(
            to_phone="0501234599",
            kind="favorite_alert_he_v2",
            meta_message_id=OURS,
            status="delivered",
        )
    )
    db.commit()
    return user


def _take(db: Any, words: str, **extra: Any) -> dict[str, int]:
    """One message as Meta sends it for a person whose number is hidden."""
    message = {
        "id": "wamid.hidden_phone_in",
        "from_user_id": "IL.hidden",
        "type": "text",
        "text": {"body": words},
        **extra,
    }
    return webhook._process_entries(
        db, [{"changes": [{"field": "messages", "value": {"messages": [message]}}]}]
    )


def test_a_stop_under_our_message_stops_without_a_number(db, person, sent):
    counters = _take(db, "הסר", context={"id": OURS})
    db.refresh(person)
    assert counters["persisted"] == 1
    assert person.whatsapp_consent_at is None
    assert sent == [PHONE]
    row = db.query(InboundMessage).filter_by(meta_message_id="wamid.hidden_phone_in")
    assert row.one().from_phone == PHONE


@pytest.mark.parametrize(
    "extra", [{}, {"context": {"id": "wamid.not_ours"}}, {"context": {"id": 7}}]
)
def test_a_stop_we_cannot_place_is_loud_and_stops_nobody(
    db, person, sent, caplog, extra
):
    with caplog.at_level(logging.ERROR):
        counters = _take(db, "הסר", **extra)
    db.refresh(person)
    assert counters["failed"] == 1
    assert person.whatsapp_consent_at is not None
    assert sent == []
    assert "a request to stop came without a phone number" in caplog.text
    assert "IL.hidden" not in caplog.text


def test_another_message_without_a_number_is_not_an_error(db, person, caplog):
    with caplog.at_level(logging.ERROR):
        assert _take(db, "מתי פתוח?")["failed"] == 1
    assert "request to stop" not in caplog.text


def test_a_number_meta_sent_is_never_replaced(db, person, sent):
    _take(db, "הסר", **{"from": "972501234600", "context": {"id": OURS}})
    db.refresh(person)
    assert person.whatsapp_consent_at is not None
    assert sent == []
