"""
Module:   test_order_silent_alert
Purpose:  The admin gets one email when a business let two requests in a row
          lapse, and none for one, for a third, or when it answered (MEH-4821).
Related:  backend/app/services/product_order_silent_alert.py,
          backend/app/startup.py (_run_product_order_jobs)
History:  MEH-4821 (creation)
"""

from datetime import timedelta

import pytest

from app import startup
from app.models.email_outbox import EmailOutbox
from app.models.product_orders import ProductOrderEvent
from app.services import outbound_guard
from app.services import product_order_silent_alert as silent
from app.services.product_order_sweeper import expire_due
from app.utils.clock import utc_now
from tests.test_meh3263_order_route import PHONE_STORED, Shop
from tests.test_meh3296_order_notifications import Wire, due_order

ADMIN = "admin-silent@example.com"


@pytest.fixture(autouse=True)
def admin(monkeypatch):
    monkeypatch.setattr(silent.settings, "admin_email", ADMIN)


def play(db, shop, story, later=0):
    """One request per word, oldest first: how each one ended."""
    at = utc_now() - timedelta(hours=20 - later)
    for n, end in enumerate(story):
        # a change the business offered and she did not answer is not its silence
        start = "change_proposed" if end == "she was silent" else "pending"
        order = due_order(
            db,
            shop,
            start,
            expires_at=utc_now() - timedelta(minutes=1),
            customer_name="דנה לוי",
        )
        if end in ("lapsed", "she was silent"):
            assert expire_due(db) == 1
        else:
            to, actor = {
                "answered": ("declined", "business"),
                "she cancelled": ("cancelled", "customer"),
            }[end]
            db.add(
                ProductOrderEvent(
                    order_id=order.id,
                    from_status="pending",
                    to_status=to,
                    actor=actor,
                )
            )
            order.status = to
            db.commit()
        db.query(ProductOrderEvent).filter_by(order_id=order.id).update(
            {"created_at": at + timedelta(minutes=n)}
        )
        db.commit()


def queued(db):
    db.expire_all()
    return db.query(EmailOutbox).filter_by(kind=silent.KIND).all()


@pytest.mark.parametrize(
    ("story", "mails"),
    [
        (["lapsed"], 0),
        (["lapsed", "lapsed"], 1),
        (["answered", "lapsed", "lapsed"], 1),
        (["lapsed", "lapsed", "lapsed"], 1),
        (["lapsed", "answered", "lapsed"], 0),
        (["lapsed", "lapsed", "answered"], 0),
        # Hers, so it neither breaks the row nor adds to it.
        (["lapsed", "she cancelled", "lapsed"], 1),
        (["lapsed", "she was silent"], 0),
    ],
)
def test_two_in_a_row_is_one_email(db, story, mails):
    play(db, Shop(db), story)
    assert silent.alert_silent(db) == mails
    assert len(queued(db)) == mails
    assert silent.alert_silent(db) == 0  # the next tick adds none


def test_a_third_lapse_is_not_news_and_a_new_silence_is(db):
    shop = Shop(db)
    told = []
    for story in (["lapsed"], ["lapsed"], ["lapsed"], ["answered"], ["lapsed"] * 2):
        play(db, shop, story, later=len(told))
        told.append(silent.alert_silent(db))
    assert told == [0, 1, 0, 0, 1]


@pytest.mark.parametrize(("production", "mails"), [(True, 1), (False, 0)])
def test_the_order_tick_runs_it_and_staging_stays_quiet(
    db, monkeypatch, production, mails
):
    Wire(monkeypatch)
    play(db, Shop(db), ["lapsed", "lapsed"])
    monkeypatch.setattr(outbound_guard, "is_production", lambda: production)
    startup._run_product_order_jobs()
    assert len(queued(db)) == mails


def test_the_email_names_the_business_and_not_the_customer(db):
    shop = Shop(db)
    play(db, shop, ["lapsed", "lapsed"])
    silent.alert_silent(db)
    [mail] = queued(db)
    assert mail.to_email == ADMIN
    assert str(shop.producer.name) in mail.subject
    assert f"/he/admin/producers/{shop.producer.id}/edit" in mail.body
    for private in ("דנה", PHONE_STORED):
        assert private not in f"{mail.subject}\n{mail.body}"


def test_another_business_is_not_counted_in(db):
    play(db, Shop(db), ["lapsed"])
    play(db, Shop(db), ["lapsed"])
    assert silent.alert_silent(db) == 0


def test_a_test_business_and_a_blocked_send_are_silent(db, monkeypatch):
    shop = Shop(db)
    play(db, shop, ["lapsed", "lapsed"])
    monkeypatch.setattr(silent, "scheduled_send_blocked", lambda: True)
    assert silent.alert_silent(db) == 0
    monkeypatch.undo()
    monkeypatch.setattr(silent.settings, "admin_email", ADMIN)
    shop.owner.is_test = True
    db.commit()
    assert silent.alert_silent(db) == 0
