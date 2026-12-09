"""«מחר אצלכם» — the evening-before email to each business with orders
tomorrow (Refs MEH-3962, after Cake it's reminder to the baker).

Pure parts (the weekday hour, the email text) and the run against the
database: who gets one, what is listed, once a day.
"""

from datetime import date, datetime, timedelta, timezone

from app.models.email_outbox import EmailOutbox
from app.models.product_orders import ProductOrderItem
from app.services import owner_tomorrow_email as tomorrow
from app.utils.clock import ISRAEL_TZ
from tests import test_meh3263_order_route as route
from tests._test_meh3263_order_route__common import Shop, stored_order

flag_on = route.flag_on

# Wednesday 9/12/2026 18:00 Israel = 16:00 UTC (winter, +2).
WED_18 = datetime(2026, 12, 9, 16, 0)
THU = date(2026, 12, 10)


def _israel(day: date, hour: int) -> datetime:
    """Naive UTC for an hour of an Israel day."""
    local = datetime(day.year, day.month, day.day, hour, tzinfo=ISRAEL_TZ)
    return local.astimezone(timezone.utc).replace(tzinfo=None)


def test_no_email_goes_out_on_shabbat():
    friday = datetime(2026, 12, 11, 12, tzinfo=ISRAEL_TZ)
    saturday = datetime(2026, 12, 12, 21, tzinfo=ISRAEL_TZ)
    assert tomorrow.due(friday) and not tomorrow.due(friday.replace(hour=18))
    assert tomorrow.due(saturday)
    assert not tomorrow.due(saturday.replace(hour=12))
    assert not tomorrow.due(saturday.replace(hour=18))
    weekday = datetime(2026, 12, 9, 18, tzinfo=ISRAEL_TZ)
    assert tomorrow.due(weekday) and not tomorrow.due(weekday.replace(hour=21))


def test_a_run_outside_the_hour_does_nothing(db):
    # 21:00 Israel on a Wednesday: not its hour, nothing is read or queued.
    assert tomorrow.send_tomorrow_emails(db, now=WED_18 + timedelta(hours=3)) == 0


def _line(db, order, name, qty):
    db.add(
        ProductOrderItem(
            order_id=order.id,
            name=name,
            qty=qty,
            unit_price_agorot=1000,
            price_unit="unit",
            price_is_estimate=False,
        )
    )
    db.commit()


def test_tomorrows_orders_are_listed_once(client, db, flag_on):
    shop = Shop(db)
    first = stored_order(
        db,
        shop,
        "confirmed",
        customer_name="דנה לוי",
        slot_start=_israel(THU, 9),
        slot_end=_israel(THU, 10),
        estimated_total_agorot=12000,
    )
    _line(db, first, "חלה", 2)
    stored_order(
        db,
        shop,
        "ready",
        customer_name="רונית",
        slot_start=_israel(THU, 8),
        slot_end=_israel(THU, 9),
        estimated_total_agorot=5000,
        paid_at=WED_18,
    )
    stored_order(
        db, shop, "pending", slot_start=_israel(THU, 11), slot_end=_israel(THU, 12)
    )
    stored_order(
        db, shop, "declined", slot_start=_israel(THU, 11), slot_end=_israel(THU, 12)
    )
    stored_order(  # the day after: not in tomorrow's email
        db,
        shop,
        "confirmed",
        slot_start=_israel(THU + timedelta(days=1), 9),
        slot_end=_israel(THU + timedelta(days=1), 10),
    )
    other = Shop(db)  # orders only the day after tomorrow: no email
    stored_order(
        db,
        other,
        "confirmed",
        slot_start=_israel(THU + timedelta(days=1), 9),
        slot_end=_israel(THU + timedelta(days=1), 10),
    )

    assert tomorrow.send_tomorrow_emails(db, now=WED_18) == 1
    (row,) = db.query(EmailOutbox).filter(EmailOutbox.kind == tomorrow.KIND).all()
    assert row.to_email == shop.owner.email
    assert row.subject == "מחר אצלכם: 2 הזמנות"
    body = str(row.body)
    assert "יום חמישי 10.12" in body
    # Sorted by hour; first names only; no phone.
    assert body.index("· רונית ·") < body.index("· דנה · 2 × חלה")
    assert "לוי" not in body and "972" not in body
    assert "סכום ההזמנות: 170 ₪" in body
    assert "מתוכם עוד לא שולמו: 120 ₪" in body
    assert "הזמנה אחת למחר עוד מחכה לאישור שלכם." in body
    assert "/producer/dashboard/orders/day?d=2026-12-10" in body

    # A second run the same evening (a rerun, another replica) queues nothing.
    assert tomorrow.send_tomorrow_emails(db, now=WED_18 + timedelta(minutes=5)) == 0
    assert db.query(EmailOutbox).filter(EmailOutbox.kind == tomorrow.KIND).count() == 1


def test_only_waiting_orders_still_get_a_nudge(client, db, flag_on):
    shop = Shop(db)
    stored_order(
        db, shop, "pending", slot_start=_israel(THU, 9), slot_end=_israel(THU, 10)
    )
    stored_order(
        db,
        shop,
        "change_proposed",
        slot_start=_israel(THU, 9),
        slot_end=_israel(THU, 10),
    )
    assert tomorrow.send_tomorrow_emails(db, now=WED_18) == 1
    row = db.query(EmailOutbox).filter(EmailOutbox.kind == tomorrow.KIND).one()
    assert row.subject == "מחר: 2 הזמנות מחכות לאישור שלכם"
    assert "2 הזמנות למחר עוד מחכות לאישור שלכם." in str(row.body)
    assert "סכום ההזמנות" not in str(row.body)


def test_a_quiet_tomorrow_sends_nothing(client, db, flag_on):
    Shop(db)
    assert tomorrow.send_tomorrow_emails(db, now=WED_18) == 0
    assert db.query(EmailOutbox).count() == 0
