"""«מחר אצלכם» — the evening-before email to each business with orders
tomorrow (Refs MEH-3962, after Cake it's reminder to the baker).

Pure parts (the weekday hour, the email text) and the run against the
database: who gets one, what is listed, once a day.
"""

from datetime import date, datetime, timedelta, timezone

from app.models.email_outbox import EmailOutbox
from app.models.product_order_payments import ProductOrderPayment
from app.models.product_orders import ProductOrderItem
from app.services import owner_tomorrow_email as tomorrow
from app.utils.clock import ISRAEL_TZ
from tests import test_meh3263_order_route as route
from tests._test_meh3263_order_route__common import PHONE_STORED, Shop, stored_order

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


def test_no_email_goes_out_on_a_festival():
    # MEH-4467. Shavuot 2027 is Friday 11/6: its eve is a Thursday.
    eve = datetime(2027, 6, 10, 12, tzinfo=ISRAEL_TZ)
    assert tomorrow.due(eve) and not tomorrow.due(eve.replace(hour=18))
    shavuot = eve + timedelta(days=1)
    assert not tomorrow.due(shavuot) and not tomorrow.due(shavuot.replace(hour=18))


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
    assert row.subject == "מחר אצלכם: שתי הזמנות"
    body = str(row.body)
    assert "יום חמישי 10.12" in body
    # Sorted by hour; first names only; no phone.
    assert body.index("· רונית ·") < body.index("· דנה · 2 × חלה")
    # The phone's local digits, not a bare "972": the shop's random hex suffix
    # («מאפייה 5972dc») can contain 972 (MEH-4365, red on #6354).
    assert "לוי" not in body
    assert PHONE_STORED[3:] not in body
    assert "סכום ההזמנות: 170 ₪" in body
    assert "עוד לא שולם: 120 ₪" in body
    assert "הזמנה אחת למחר עוד מחכה לאישור שלכם." in body
    assert "/producer/dashboard/orders/day?d=2026-12-10" in body

    # A second run the same evening (a rerun, another replica) queues nothing.
    assert tomorrow.send_tomorrow_emails(db, now=WED_18 + timedelta(minutes=5)) == 0
    assert db.query(EmailOutbox).filter(EmailOutbox.kind == tomorrow.KIND).count() == 1


def test_a_logged_deposit_comes_off_what_is_still_owed(client, db, flag_on):
    """MEH-4467: 320 ₪ with 100 ₪ logged. The order card says 220 ₪ is left;
    the email said 320."""
    shop = Shop(db)
    slot = {"slot_start": _israel(THU, 9), "slot_end": _israel(THU, 10)}
    order = stored_order(db, shop, "confirmed", estimated_total_agorot=32000, **slot)
    db.add(
        ProductOrderPayment(
            order_id=order.id,
            amount_agorot=10000,
            method="cash",
            paid_on=date(2026, 12, 8),
        )
    )
    db.commit()
    assert tomorrow.send_tomorrow_emails(db, now=WED_18) == 1
    (row,) = db.query(EmailOutbox).filter(EmailOutbox.kind == tomorrow.KIND).all()
    assert "סכום ההזמנות: 320 ₪" in row.body
    assert "עוד לא שולם: 220 ₪" in row.body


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
    assert row.subject == "מחר: שתי הזמנות מחכות לאישור שלכם"
    assert "שתי הזמנות למחר עוד מחכות לאישור שלכם." in str(row.body)
    assert "סכום ההזמנות" not in str(row.body)


def test_a_quiet_tomorrow_sends_nothing(client, db, flag_on):
    Shop(db)
    assert tomorrow.send_tomorrow_emails(db, now=WED_18) == 0
    assert db.query(EmailOutbox).count() == 0


def test_one_paid_order_has_no_owed_line(client, db, flag_on):
    shop = Shop(db)
    stored_order(
        db,
        shop,
        "confirmed",
        slot_start=_israel(THU, 9),
        slot_end=_israel(THU, 10),
        estimated_total_agorot=5000,
        paid_at=WED_18,
    )
    assert tomorrow.send_tomorrow_emails(db, now=WED_18) == 1
    row = db.query(EmailOutbox).filter(EmailOutbox.kind == tomorrow.KIND).one()
    assert row.subject == "מחר אצלכם: הזמנה אחת"
    body = str(row.body)
    assert "סכום ההזמנות: 50 ₪" in body
    assert "עוד לא שולמו" not in body
    assert "מחכה לאישור" not in body


def test_an_unverified_owner_gets_nothing(client, db, flag_on):
    shop = Shop(db)
    shop.owner.email_verified = False
    db.commit()
    stored_order(
        db, shop, "confirmed", slot_start=_israel(THU, 9), slot_end=_israel(THU, 10)
    )
    assert tomorrow.send_tomorrow_emails(db, now=WED_18) == 0


def test_the_day_is_the_israel_day_across_the_clock_change(client, db, flag_on):
    # Sunday 25/10/2026 is 25 hours long in Israel (summer time ends at 02:00).
    # Run on Saturday 24/10 at 21:00 Israel (18:00 UTC, still +3).
    saturday_21 = datetime(2026, 10, 24, 18, 0)
    sunday = date(2026, 10, 25)
    shop = Shop(db)
    for hour, name in ((0, "בוקר מוקדם"), (23, "לילה")):
        stored_order(
            db,
            shop,
            "confirmed",
            customer_name=name,
            slot_start=_israel(sunday, hour),
            slot_end=_israel(sunday, hour) + timedelta(minutes=30),
        )
    stored_order(  # 00:00 Monday Israel: the next day, not listed
        db,
        shop,
        "confirmed",
        customer_name="שני",
        slot_start=_israel(sunday + timedelta(days=1), 0),
        slot_end=_israel(sunday + timedelta(days=1), 1),
    )
    assert tomorrow.send_tomorrow_emails(db, now=saturday_21) == 1
    row = db.query(EmailOutbox).filter(EmailOutbox.kind == tomorrow.KIND).one()
    assert row.subject == "מחר אצלכם: שתי הזמנות"
    body = str(row.body)
    assert "בוקר" in body and "לילה" in body and "שני" not in body
