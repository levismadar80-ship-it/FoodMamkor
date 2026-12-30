"""The two jobs that send without claiming their row run on one server at a time.

During a deploy the old server and the new one run side by side for a few
seconds. The watchdog and the pickup-codes digest read what is due and mark it
only as they send, so two runs at once would send the same message twice. Here
two runs meet on real database sessions of their own; nothing leaves the test.
"""

from __future__ import annotations

import contextlib
import threading
from datetime import timedelta

import pytest
from test_meh2756_rescue_digest import (  # noqa: F401 (fixtures)
    _offer,
    _order,
    gates_on,
    shop,
)

from app import startup
from app.models import InboundMessage
from app.models.models import RescueOffer
from app.services import auto_reply_watchdog, rescue_digest
from app.services.nightly_reported import scan_lock
from app.utils.clock import utc_now


def _second_server_joins(monkeypatch, module, job):
    """The first send lets another server run the same job. Returns the sends."""
    sent: list[str] = []

    def send(to, template, test_cause=False):
        sent.append(to)
        if len(sent) == 1:
            job()
        return True

    monkeypatch.setattr(module, "send_template", send)
    return sent


def _wait_for_the_other(barrier: threading.Barrier) -> None:
    """Both servers reach this line, or the only one running goes on."""
    with contextlib.suppress(threading.BrokenBarrierError):
        barrier.wait(timeout=1)


def test_the_watchdog_answers_a_message_once(db, monkeypatch):
    """Two servers step together: both read the message before either marks it,
    and both are inside the send at the same moment."""
    phone = "+972501112222"
    db.add(
        InboundMessage(
            from_phone=phone,
            body="אפשר להזמין?",
            received_at=utc_now().replace(tzinfo=None) - timedelta(minutes=9),
        )
    )
    db.commit()
    # Closed on every clock, so the answer is always due.
    monkeypatch.setattr(
        auto_reply_watchdog, "is_within_business_hours", lambda now: False
    )
    after_read, in_send = threading.Barrier(2), threading.Barrier(2)
    read_vacation = auto_reply_watchdog.read_vacation_state

    def read_then_wait(session):
        _wait_for_the_other(after_read)
        return read_vacation(session)

    sent: list[str] = []

    def send(to, template):
        sent.append(to)
        _wait_for_the_other(in_send)
        return True

    monkeypatch.setattr(auto_reply_watchdog, "read_vacation_state", read_then_wait)
    monkeypatch.setattr(auto_reply_watchdog, "send_template", send)

    servers = [threading.Thread(target=startup._run_watchdog_job) for _ in range(2)]
    for server in servers:
        server.start()
    for server in servers:
        server.join(timeout=20)

    assert sent == [phone]


def test_the_pickup_codes_go_out_once(db, shop, gates_on, monkeypatch):  # noqa: F811
    offer = _offer(db, shop)
    _order(db, offer, shop)
    sent = _second_server_joins(
        monkeypatch, rescue_digest, startup._run_rescue_digest_job
    )

    startup._run_rescue_digest_job()

    assert sent == [shop["producer"].phone]
    db.expire_all()
    assert db.get(RescueOffer, offer.id).codes_sent_at is not None


@pytest.mark.parametrize(
    ("job", "key", "module", "service"),
    [
        (
            startup._run_watchdog_job,
            startup._WATCHDOG_LOCK_KEY,
            auto_reply_watchdog,
            "run_watchdog",
        ),
        (
            startup._run_rescue_digest_job,
            startup._RESCUE_DIGEST_LOCK_KEY,
            rescue_digest,
            "send_rescue_digests",
        ),
    ],
)
def test_the_next_run_goes_on_once_the_other_server_is_done(
    db, monkeypatch, job, key, module, service
):
    runs: list[int] = []

    def ran(_db):
        runs.append(1)
        return {}

    monkeypatch.setattr(module, service, ran)

    with scan_lock(db, key) as held:
        assert held
        job()
        assert runs == []

    job()
    assert runs == [1]
