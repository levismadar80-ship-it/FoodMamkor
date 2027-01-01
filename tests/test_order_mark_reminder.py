"""One email to a business about an order it never marked, a day after its time
(Sapir's card, 31/12/2026; Refs MEH-4467). services/order_mark_reminder.py.
"""

from datetime import UTC, datetime, timedelta

import pytest

from app import pricing
from app.models.billing import BusinessBilling
from app.models.email_outbox import EmailOutbox
from app.services import email_still_true
from app.services import order_mark_reminder as reminder
from app.services import owner_email_prefs as prefs
from app.services.email_layout import text_to_html
from tests._test_meh3263_order_route__common import Shop, stored_order

NOW = datetime(2027, 1, 12, 10, tzinfo=UTC)  # a Tuesday, the daily tick's hour
SATURDAY = datetime(2027, 1, 16, 10, tzinfo=UTC)


def _order(db, shop, status="confirmed", ended=timedelta(hours=30), **over):
    end = NOW - ended
    return stored_order(
        db, shop, status, slot_start=end - timedelta(hours=1), slot_end=end, **over
    )


def _run(db, now=NOW):
    """Queue, and stamp the new rows with the run's own time."""
    before = {row.id for row in db.query(EmailOutbox.id)}
    count = reminder.send_mark_reminders(db, now)
    for mail in db.query(EmailOutbox).all():
        if mail.id not in before:
            mail.created_at = now
    db.commit()
    return count


def _mails(db):
    return db.query(EmailOutbox).filter_by(kind="order_mark_reminder").all()


def test_the_switch_stops_it(db, monkeypatch):
    monkeypatch.setattr(reminder, "OPEN", False)
    _order(db, Shop(db))
    assert _run(db) == 0


def test_one_that_waited_is_dropped_once_the_order_is_marked(db):
    order = _order(db, Shop(db))
    _run(db)
    (mail,) = _mails(db)
    assert email_still_true.still_true(db, mail, NOW) is True
    order.status = "handed"
    db.commit()
    assert email_still_true.still_true(db, mail, NOW) is False


def test_the_owner_gets_the_approved_words_and_a_stop_link(db):
    shop = Shop(db)
    _order(db, shop)
    assert _run(db) == 1
    (mail,) = _mails(db)
    assert mail.to_email == shop.owner.email
    assert mail.subject == "ההזמנה של דנה לוי נמסרה?"
    assert mail.body.startswith(
        "ההזמנה נקבעה ליום שני 11.1, ועדיין לא סומן אם נמסרה.\n"
        'סמנו "נמסרה ללקוח" או "הלקוח לא הגיע", וההזמנה תיסגר.\n'
        "אחרי שתסמנו שנמסרה, נזמין לקוחות עם חשבון לכתוב עליכם ביקורת.\n"
        "לסימון ההזמנה: http"
    )
    last = mail.body.splitlines()[-1]
    assert last.startswith(prefs.STOP_LINE[prefs.ORDER_REMINDERS])
    token = last.split("token=", 1)[1].split("&")[0]
    assert prefs.decode_token(token) == (shop.producer.id, prefs.ORDER_REMINDERS)
    assert "/producer/dashboard/orders" in text_to_html(mail.subject, mail.body)


@pytest.mark.parametrize("status", ["pending", "handed", "no_show", "cancelled"])
def test_only_an_order_that_is_still_open_is_asked_about(db, status):
    _order(db, Shop(db), status)
    assert _run(db) == 0


@pytest.mark.parametrize(
    ("over", "asked"),
    [
        ({"ended": timedelta(hours=23)}, 0),
        ({"ended": timedelta(hours=25)}, 1),
        ({"ended": timedelta(days=8)}, 0),
        ({"handover_end": NOW - timedelta(hours=2)}, 0),  # the agreed hour wins
        ({"source": "owner"}, 0),
        ({"fulfilment": "shipping"}, 0),
        ({"fulfilment": "delivery"}, 1),
    ],
)
def test_which_orders_it_asks_about(db, over, asked):
    over = dict(over)
    if "handover_end" in over:
        over["handover_start"] = over["handover_end"] - timedelta(hours=1)
    _order(db, Shop(db), **over)
    assert _run(db) == asked


def test_each_order_once_and_one_email_a_day(db):
    shop = Shop(db)
    first = _order(db, shop, ended=timedelta(hours=40))
    second = _order(db, shop, ended=timedelta(hours=30))
    assert _run(db) == 1
    assert _run(db) == 0  # the same day
    first.status = "handed"  # marked since: its email still counts for the day
    db.commit()
    assert _run(db, NOW + timedelta(hours=1)) == 0
    assert _run(db, NOW + timedelta(days=1)) == 1
    assert _run(db, NOW + timedelta(days=2)) == 0
    ids = {m.id for m in _mails(db)}
    assert ids == {reminder.row_id(first.id), reminder.row_id(second.id)}


def test_a_stopped_category_another_email_today_or_shabbat_send_nothing(db):
    shop = Shop(db)
    _order(db, shop)
    shop.producer.email_opt_outs = [prefs.ORDER_REMINDERS]
    db.commit()
    assert _run(db) == 0
    shop.producer.email_opt_outs = [prefs.TIPS]  # another category: no matter
    shop.producer.weekly_summary_sent_at = NOW - timedelta(hours=2)
    db.commit()
    assert _run(db) == 0
    shop.producer.weekly_summary_sent_at = None
    db.commit()
    assert _run(db) == 1


def test_nothing_goes_out_on_shabbat(db):
    _order(db, Shop(db), ended=NOW - SATURDAY + timedelta(hours=30))
    assert _run(db, SATURDAY) == 0
    assert _run(db, SATURDAY + timedelta(days=1)) == 1


def test_a_test_business_gets_nothing(db):
    shop = Shop(db)
    shop.producer.is_test = True
    db.commit()
    _order(db, shop)
    assert _run(db) == 0


def test_a_charged_business_gets_the_billing_reminder_instead(db, monkeypatch):
    shop = Shop(db)
    _order(db, shop)
    db.add(BusinessBilling(producer_id=shop.producer.id, state="active"))
    db.commit()
    monkeypatch.setattr(pricing, "UNMARKED_ORDERS_COUNT", True)
    assert _run(db) == 0
    monkeypatch.setattr(pricing, "UNMARKED_ORDERS_COUNT", False)
    assert _run(db) == 1


@pytest.mark.parametrize(
    ("status", "stopped", "goes"),
    [
        ("confirmed", False, True),
        ("handed", False, False),
        ("no_show", False, False),
        ("confirmed", True, False),
    ],
)
def test_an_email_that_waited_goes_only_while_it_is_true(db, status, stopped, goes):
    shop = Shop(db)
    order = _order(db, shop)
    assert _run(db) == 1
    (mail,) = _mails(db)
    order.status = status
    if stopped:
        prefs.opt_out(shop.producer, prefs.ORDER_REMINDERS)
    db.commit()
    assert email_still_true.still_true(db, mail, NOW) is goes
