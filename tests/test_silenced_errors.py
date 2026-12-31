"""MEH-4467: an error that is caught on purpose leaves a line in the log, and a
failed database read inside it does not break what comes after it.

The database cases run a real failing statement (`SELECT 1/0`): Postgres then
refuses every later statement of that transaction until a rollback, which a
Python exception alone would not show.
"""

import logging

import pytest
from sqlalchemy import text
from sqlalchemy import inspect as sa_inspect
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, object_session
from structlog.testing import capture_logs

from app import auth, cloudinary_utils
from app.models import AlertLog, FavoriteAlert
from app.models.models import RescueOffer, RescueOrder
from app.routers import health
from app.services.alert_sends import fire_alerts
from app.schemas.schemas import AlertContent
from app.services.push import PUSH_SENT
from app.services import (
    credential_probes,
    email as email_service,
    product_order_outbox,
    rescue_notify,
    rescue_payment,
    search_terms,
)
from tests.conftest import auth_header, make_producer, make_user
from tests.test_rescue import _seed_offer, rescue_on, shop  # noqa: F401 — fixtures

ANALYTICS = "/producers/me/analytics"


def _broken_read(*args, **_kwargs):
    """Stands in for a function that reads the database: the read fails on the
    session of its caller (a route's own, never the test's)."""
    for arg in args:
        session = arg if isinstance(arg, Session) else None
        if session is None and sa_inspect(arg, raiseerr=False) is not None:
            session = object_session(arg)
        if session is not None:
            session.execute(text("SELECT 1/0"))
    raise AssertionError("no session among the arguments")


def _broken_mail(*_args, **_kwargs):
    raise RuntimeError("no template")


def _dead_rollback(monkeypatch, db):
    def boom():
        raise OperationalError("ROLLBACK", {}, Exception("connection is gone"))

    monkeypatch.setattr(db, "rollback", boom)


def _owner(db):
    producer = make_producer(db, name="מאפיית הכפר")
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    db.commit()
    return owner


# ── a failed read does not break what comes after it ────────────────────────


@pytest.mark.parametrize(
    ("target", "broken", "field", "empty"),
    [
        ("app.services.mcp_directory.business_card", _broken_read, "agent_gaps", []),
        (
            "app.services.page_payoffs.product_photo_counts",
            _broken_read,
            "page_payoffs",
            [],
        ),
        (
            "app.services.busy_times.unique_views_count",
            lambda _day: text("1/0"),
            "busy_times",
            None,
        ),
    ],
)
def test_one_failed_card_is_logged_and_the_rest_of_the_page_answers(
    client, db, monkeypatch, caplog, target, broken, field, empty
):
    owner = _owner(db)
    monkeypatch.setattr(target, broken)
    with caplog.at_level(logging.WARNING):
        res = client.get(ANALYTICS, headers=auth_header(owner))
    assert res.status_code == 200, res.text
    assert res.json()[field] == empty
    assert f"[INSIGHTS] {field} left out: DataError" in caplog.text


def _reserved(client, db, location, email="buyer@example.com"):
    offer = _seed_offer(db, location)
    buyer = make_user(db, email=email)
    db.commit()
    res = client.post(
        "/rescue/orders",
        json={"offer_id": str(offer.id), "qty": 1},
        headers=auth_header(buyer),
    )
    assert res.status_code == 201, res.text
    order = db.query(RescueOrder).filter(RescueOrder.offer_id == offer.id).one()
    return offer, buyer, order


def test_a_reservation_answers_201_when_its_email_read_fails(
    client, db, shop, rescue_on, monkeypatch
):
    monkeypatch.setattr(
        "app.services.rescue_offer_writes.queue_business_reservation_email", _broken_read
    )
    _reserved(client, db, shop["location"])


@pytest.mark.parametrize("mail", ["queue_cancel_email", "queue_business_refund_email"])
def test_a_buyers_cancel_answers_200_when_its_email_read_fails(
    client, db, shop, rescue_on, monkeypatch, mail
):
    _offer, buyer, order = _reserved(client, db, shop["location"])
    monkeypatch.setattr(f"app.routers.rescue.{mail}", _broken_read)
    res = client.post(f"/rescue/orders/{order.id}/cancel", headers=auth_header(buyer))
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "cancelled"


def test_paid_buyers_are_still_refunded_when_the_cancel_email_fails(
    client, db, shop, rescue_on, monkeypatch
):
    """The refund email to the business reads the database after the cancel
    email: without a rollback it was never sent."""
    offer, _buyer, order = _reserved(client, db, shop["location"])
    refunds = []
    monkeypatch.setattr("app.services.rescue_offer_writes.queue_business_cancel_emails", _broken_read)
    monkeypatch.setattr(
        "app.services.rescue_offer_writes.paid_open_order_ids", lambda *_a: [order.id]
    )
    monkeypatch.setattr(
        "app.services.rescue_offer_writes.queue_paid_refunds",
        lambda _bg, _db, _offers, orders: refunds.extend(o.id for o in orders),
    )
    order_id = order.id
    res = client.post(
        f"/rescue/offers/{offer.id}/cancel", headers=auth_header(shop["owner"])
    )
    assert res.status_code == 200, res.text
    assert refunds == [order_id]
    db.expire_all()
    assert db.get(RescueOffer, offer.id).status == "cancelled"


def test_one_failed_refund_email_does_not_stop_the_next(
    client, db, shop, rescue_on, monkeypatch
):
    offer, _buyer, order = _reserved(client, db, shop["location"])
    seen = []
    orders = [order, order]

    def first_fails(_bg, session, _offer, _order):
        seen.append(1)
        session.execute(text("SELECT 1/0" if len(seen) == 1 else "SELECT 1"))
        seen.append("read")

    monkeypatch.setattr(
        "app.services.rescue_business_emails.queue_business_refund_email", first_fails
    )
    rescue_payment.queue_paid_refunds(None, db, {offer.id: offer}, orders)
    assert seen == [1, 1, "read"]


@pytest.mark.parametrize("broken", [_broken_read, _broken_mail])
def test_a_suspended_business_stays_suspended_when_a_refund_email_fails(
    client, db, shop, rescue_on, monkeypatch, broken
):
    """A delist queues its refund emails before its commit: rolling the session
    back there put the business, the bag and the order live again."""
    offer, _buyer, order = _reserved(client, db, shop["location"])
    order.paid_at = order.created_at
    producer = offer.location.producer
    admin = make_user(db, role="admin", email="admin@example.com")
    db.commit()
    was = producer.status
    monkeypatch.setattr(
        "app.services.rescue_business_emails.queue_business_refund_email", broken
    )
    res = client.post(
        f"/admin/producers/{producer.id}/toggle-status", headers=auth_header(admin)
    )
    assert res.status_code == 200, res.text
    db.expire_all()
    assert was == "approved"
    assert producer.status != "approved"
    assert (offer.status, order.status) == ("cancelled", "cancelled")


def test_the_business_hears_of_a_reservation_when_the_buyers_email_fails(
    client, db, shop, rescue_on, monkeypatch
):
    told = []
    monkeypatch.setattr("app.services.rescue_offer_writes.queue_reservation_email", _broken_read)
    monkeypatch.setattr(
        "app.services.rescue_offer_writes.queue_business_reservation_email",
        lambda *_a, **_k: told.append(1),
    )
    _reserved(client, db, shop["location"])
    assert told == [1]


def test_the_code_email_survives_a_failed_seller_read(
    client, db, shop, rescue_on, monkeypatch
):
    offer = _seed_offer(db, shop["location"])
    monkeypatch.setattr(rescue_notify, "seller_line", _broken_read)
    producer = shop["producer"] if "producer" in shop else offer.producer
    assert rescue_notify.seller_text(producer, "he") == ""
    assert db.execute(text("SELECT 1")).scalar() == 1


def test_a_failed_new_order_push_keeps_the_transaction_of_its_email(
    db, monkeypatch, caplog
):
    from types import SimpleNamespace

    monkeypatch.setattr(
        product_order_outbox.business_push, "push_new_order", _broken_read
    )
    row = SimpleNamespace(
        kind="new_order", channel="email", attempts=0, last_error=None
    )
    with caplog.at_level(logging.WARNING):
        product_order_outbox._push_new_order_once(db, row, None, None)
    assert db.execute(text("SELECT 1")).scalar() == 1
    assert "new-order push failed (non-fatal): DataError" in caplog.text


def _two_fans(db):
    producer = make_producer(db, name="משק")
    for n in (1, 2):
        user = make_user(db, email=f"fan{n}@example.com")
        db.add(
            FavoriteAlert(
                user_id=user.id,
                producer_id=producer.id,
                notify_new_product=True,
                push_subscription={"endpoint": "https://x.example", "keys": {}},
            )
        )
    db.commit()
    return producer


def _tell_fans(db, producer):
    fire_alerts(
        db, producer.id, "new_product", AlertContent(title="א", body="ב", url="/p/1")
    )


def test_one_failed_alert_does_not_stop_the_next_person(db, monkeypatch):
    """The failed write of the first person's log row aborted the transaction,
    and the read of the second person's row then ended the whole fan-out."""
    producer = _two_fans(db)
    sent = []

    def push(*_a, **_k):
        sent.append(1)
        if len(sent) == 1:
            db.execute(text("SELECT 1/0"))
        return PUSH_SENT

    monkeypatch.setattr("app.services.push.send_push_notification", push)
    _tell_fans(db, producer)
    assert len(sent) == 2
    assert db.query(AlertLog).count() == 1


def test_an_unread_daily_cap_skips_one_person_only(db, monkeypatch, caplog):
    producer = _two_fans(db)
    asked, sent = [], []

    def cap(session, *_a):
        asked.append(1)
        if len(asked) == 1:
            session.execute(text("SELECT 1/0"))
        return False

    monkeypatch.setattr("app.services.alert_sends._recently_told", cap)
    monkeypatch.setattr(
        "app.services.push.send_push_notification", lambda *_a, **_k: sent.append(1)
    )
    with caplog.at_level(logging.WARNING):
        _tell_fans(db, producer)
    assert (len(asked), len(sent)) == (2, 1)
    assert "alert failed for user" in caplog.text


# ── a failed rollback, a failed report and a failed probe leave a line ──────


def test_a_failed_rollback_is_logged_at_every_place_that_swallows_it(
    db, monkeypatch, caplog
):
    user = make_user(db)
    user.last_active_at = None
    _dead_rollback(monkeypatch, db)
    monkeypatch.setattr(db, "commit", lambda: _broken_read(db))
    monkeypatch.setattr("app.services.image_refs.referenced_public_ids", _broken_read)
    with caplog.at_level(logging.WARNING), capture_logs():
        auth._maybe_bump_last_active(db, user)
        assert cloudinary_utils._still_referenced(db, {"a"}, "test") is None
    assert "rollback failed [last_active_at]" in caplog.text
    assert "rollback failed [cloudinary test]" in caplog.text


def test_a_search_count_that_failed_is_logged(db, monkeypatch, caplog):
    producer = make_producer(db, name="משק")
    db.commit()
    monkeypatch.setattr(search_terms, "_make_place", _broken_read)
    with caplog.at_level(logging.WARNING):
        search_terms.record_shown(db, [producer.id], "גבינות")
    assert "[SEARCH-TERMS] shown not counted: DataError" in caplog.text
    assert db.execute(text("SELECT 1")).scalar() == 1


def test_a_broken_report_of_a_failed_email_is_itself_logged(monkeypatch, caplog):
    def broken(*_a, **_k):
        raise RuntimeError("transport is down")

    monkeypatch.setattr(email_service, "capture_background_exception", broken)
    with caplog.at_level(logging.WARNING):
        email_service._report(ValueError("x"), to="a@b.co", subject="s", stage="send")
    assert "the report of a failed send broke: RuntimeError" in caplog.text


def test_an_order_email_without_its_photos_is_reported(monkeypatch, caplog):
    def broken(*_a, **_k):
        raise ValueError("layout")

    seen = []
    monkeypatch.setattr(product_order_outbox, "_item_images", broken)
    monkeypatch.setattr(
        product_order_outbox,
        "capture_background_exception",
        lambda exc, *, task: seen.append(task),
    )
    with caplog.at_level(logging.WARNING):
        assert product_order_outbox._order_html("s", "b", None) is None
    assert seen == ["order_email_html"]
    assert "email built without photos: ValueError" in caplog.text


def test_an_unread_revision_is_logged_unless_the_table_is_absent(monkeypatch, caplog):
    """The test database has no alembic_version table: expected, so silent."""
    with caplog.at_level(logging.WARNING):
        assert health._read_alembic_head() is None
    assert "alembic_version" not in caplog.text

    class _Dead:
        def connect(self):
            raise OperationalError("SELECT", {}, Exception("down"))

    monkeypatch.setattr(health, "engine", _Dead())
    with caplog.at_level(logging.WARNING):
        assert health._read_alembic_head() is None
    assert "alembic_version not read: OperationalError" in caplog.text


@pytest.mark.parametrize("body", [[], {"error": "quota"}, {"error": {}}, None])
def test_a_places_error_of_an_unknown_shape_is_code_unknown(monkeypatch, body):
    class _Resp:
        status_code = 403

        def json(self):
            return body

    monkeypatch.setattr(health.settings, "google_places_api_key", "test-key")
    monkeypatch.setattr(health.httpx, "post", lambda *_a, **_k: _Resp())
    assert health._places_probe() == (
        503,
        {"status": "error", "http": 403, "code": "unknown"},
    )
    assert credential_probes.json_dict(_Resp()) == (
        body if isinstance(body, dict) else None
    )
