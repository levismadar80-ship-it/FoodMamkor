"""MEH-4467: which bookings are counted, asked about, or shown to the admin.

Each test here fails on a planted fault (mutmut) that every other billing test
let through. The rules: a neighbour's booking, a test business and a booking
outside the window change nothing, a day at the edge of the window is in it,
and one thing that is skipped does not end the list.
"""

from datetime import UTC, date, datetime, time, timedelta
from types import SimpleNamespace
from uuid import UUID, uuid4

import pytest
from sqlalchemy import update

from app import pricing
from app.models.billing import BillableEvent
from app.models.billing_accounts import BillingNotice, BillingTrack
from app.models.email_outbox import EmailOutbox
from app.services import (
    billing_ledger,
    billing_price_change,
    billing_signals,
    billing_summary,
    billing_track,
)
from app.services import billing_unmarked_orders as unmarked
from app.utils.clock import ISRAEL_TZ, israel_today
from conftest import make_producer
from test_meh2763_registrations import _experience, _owner
from test_meh3180_only_this_booking import WORKSHOP, booking, row, signup
from test_meh3180_price_change import (  # noqa: F401 — fixtures
    BASE,
    NEW,
    STARTS,
    TODAY,
    announced,
    charged,
    clock,
    mail,
    tell,
)
from test_meh3180_unmarked_bags_groups import COUNT_DAY, bag, group
from test_meh3180_unmarked_orders import (
    ENDED,
    RUN,
    charged_shop,
    counted,
    past_order,
)
from tests.test_meh3263_order_route import Shop, stored_order

DAY = timedelta(days=1)


# ---------- the ledger ----------


def test_a_booking_is_written_with_its_business_and_its_moment(db, monkeypatch):
    now = datetime(2027, 4, 11, 9, tzinfo=UTC)
    monkeypatch.setattr(billing_ledger, "utc_now", lambda: now)
    producer = make_producer(db)
    db.commit()
    billing_ledger._record(db, booking(producer, uuid4()))
    db.commit()
    kept = db.query(BillableEvent).one()
    assert (kept.producer_ref, kept.created_at) == (producer.id, now)


def test_one_guest_at_two_workshops_or_two_hours_is_two_bookings(db):
    host = _owner(db)
    producer = SimpleNamespace(id=host.producer_id)
    baking, cheese = _experience(db, host), _experience(db, host)
    day = israel_today() + 3 * DAY

    def join(item, at):
        found = signup(
            db,
            experience_id=item.id,
            session_date=day,
            session_time=at,
            email="dana@example.com",
        )
        billing_ledger._record(
            db, booking(producer, found.id, kind=WORKSHOP, signup=found, item_date=day)
        )
        db.commit()

    join(baking, time(10))
    join(baking, time(10))  # she cancelled and came back: still one
    assert db.query(BillableEvent).count() == 1
    join(baking, time(18))
    join(cheese, time(10))
    assert db.query(BillableEvent).count() == 3


def test_a_booking_cancelled_before_the_move_keeps_the_day_it_was_cancelled(db):
    host = _owner(db)
    producer = SimpleNamespace(id=host.producer_id)
    item = _experience(db, host)
    was, earlier = israel_today(), datetime(2027, 4, 1, 9, tzinfo=UTC)
    gone = signup(db, experience_id=item.id, status="cancelled")
    kept = row(
        db,
        producer,
        was,
        source_id=gone.id,
        kind=WORKSHOP,
        status="voided",
        voided_at=earlier,
    )
    billing_ledger.item_moved(db, item, kind=WORKSHOP, was=was)
    db.commit()
    db.refresh(kept)
    assert (kept.voided_at, kept.item_date) == (earlier, item.event_date)


def test_a_new_hour_before_the_old_one_came_holds_no_booking(db, monkeypatch):
    host = _owner(db)
    producer = SimpleNamespace(id=host.producer_id)
    item = _experience(db, host)
    day = israel_today()  # today, and its hour did not come yet
    monkeypatch.setattr(billing_ledger, "has_started", lambda *_: False)
    item.event_date, item.event_time = day, time(18)
    ours = signup(db, experience_id=item.id)
    kept = row(db, producer, day, source_id=ours.id, kind=WORKSHOP)
    billing_ledger.item_edited(db, item, day, time(10), under_way=False)
    db.commit()
    db.refresh(kept)
    assert (kept.held_at, kept.item_date) == (None, day)


def test_a_session_later_today_did_not_start(monkeypatch):
    from app.services import date_rules

    day = date(2027, 4, 11)
    noon = datetime(2027, 4, 11, 12, tzinfo=ISRAEL_TZ)
    monkeypatch.setattr(date_rules, "israel_today", lambda: day)
    monkeypatch.setattr(date_rules, "israel_now", lambda: noon)
    no_day = SimpleNamespace(event_date=None, event_time=None)

    def session(at):
        return SimpleNamespace(session_date=day, session_time=at)

    assert billing_ledger.occasion_started(session(time(11)), no_day) is True
    assert billing_ledger.occasion_started(session(time(13)), no_day) is False
    by_itself = SimpleNamespace(session_date=None, session_time=None)
    assert billing_ledger.occasion_started(by_itself, no_day) is False
    ahead = SimpleNamespace(event_date=day + DAY, event_time=None)
    assert billing_ledger.occasion_started(by_itself, ahead) is False


# ---------- what the business never marked ----------


@pytest.fixture
def counting(monkeypatch):
    monkeypatch.setattr(pricing, "UNMARKED_ORDERS_COUNT", True)
    monkeypatch.setattr(pricing, "CHARGING_FROM", date(2020, 1, 1))


@pytest.fixture
def shop(db, counting):
    return charged_shop(db)


def raised(exc, *, task):
    raise exc


@pytest.fixture
def run(db, monkeypatch):
    def at_time(at=RUN):
        monkeypatch.setattr(unmarked, "utc_now", lambda: at)
        # A business that fails is skipped in silence; here it must be seen.
        monkeypatch.setattr(unmarked, "capture_background_exception", raised)
        result = unmarked.follow_up_unmarked_orders(db)
        db.execute(
            update(EmailOutbox)
            .where(EmailOutbox.outcome != "sent")
            .values(outcome="sent", sent_at=at)
        )
        db.commit()
        return result

    return at_time


def written(db):
    return db.query(EmailOutbox).filter_by(kind=unmarked.KIND)


def test_only_this_businesss_bags_and_groups_are_asked_about(db, shop, run):
    neighbour = charged_shop(db, state="page_only")
    bag(db, neighbour)
    group(db, neighbour)
    assert run() == (0, 0)
    assert unmarked._open_all(db, shop.producer, RUN) == []


def test_the_letter_names_the_business_and_its_own_days_to_correct(
    db, shop, run, monkeypatch
):
    from dataclasses import replace

    longer = replace(BASE, version=3, dispute_days=21, effective_from="2030-01-01")
    monkeypatch.setitem(pricing.PRICE_LISTS, 3, longer)
    db.query(BillingNotice).one().price_list_version = 3
    past_order(db, shop)
    assert run() == (1, 0)
    one = written(db).one()
    assert one.body.startswith(f"שלום {shop.producer.name},\n")
    assert "21 ימים אחרי שהוא נשלח" in one.body
    bag(db, shop, ended=RUN + timedelta(hours=1))
    assert run(RUN + DAY) == (1, 0)
    two = written(db).filter(EmailOutbox.id != one.id).one()
    assert two.body.startswith(f"שלום {shop.producer.name},\n")
    assert "21 ימים אחרי שהוא נשלח" in two.body


def test_one_reminder_a_day_also_for_what_was_opened_since(db, shop, run):
    past_order(db, shop)
    assert run() == (1, 0)
    past_order(db, shop, ended=RUN + timedelta(minutes=30))
    assert run(RUN + timedelta(hours=1)) == (0, 0)
    assert written(db).count() == 1


@pytest.mark.parametrize("test_row", ["business", "owner"])
def test_a_test_business_is_not_reminded(db, shop, run, test_row):
    (shop.producer if test_row == "business" else shop.owner).is_test = True
    past_order(db, shop)
    assert run() == (0, 0)
    assert written(db).count() == 0


def test_the_first_charged_day_starts_at_midnight_in_israel(db, shop):
    """Ordered at 00:05 and collected at 00:30 of the first day: 22:30 UTC."""
    first = datetime(2027, 4, 5, 0, 30, tzinfo=ISRAEL_TZ)
    db.query(BillingTrack).one().starts_on = first.date()
    db.query(BillingNotice).one().ends_on = first.date() - DAY
    ordered = first - timedelta(minutes=25)
    order = past_order(db, shop, ended=first, created_at=ordered)
    found = unmarked._open_all(db, shop.producer, RUN)
    assert [i.row.id for i in found] == [order.id]


def test_a_bag_is_asked_about_from_its_end_and_for_three_weeks(db, shop):
    since = RUN - 21 * DAY
    edges = [bag(db, shop, ended=since), bag(db, shop, ended=RUN)]
    for outside in (since - timedelta(minutes=1), RUN + timedelta(minutes=1)):
        bag(db, shop, ended=outside)
    found = list(unmarked._open_bags(db, shop.producer, since, RUN))
    assert [i.row.id for i in found] == [b.id for b in edges]


def test_a_bag_that_needs_no_answer_does_not_hide_the_next(db, shop):
    handed = bag(db, shop, ended=ENDED - 3 * DAY)
    billing_ledger.record_bag(db, handed)
    bag(db, shop, ended=ENDED - 2 * DAY, created=datetime(2027, 2, 1, tzinfo=UTC))
    waiting = bag(db, shop)
    found = list(unmarked._open_bags(db, shop.producer, RUN - 21 * DAY, RUN))
    assert [i.row.id for i in found] == [waiting.id]


def test_bags_are_asked_about_in_the_order_they_ended(db, shop):
    days = [ENDED - n * DAY for n in (1, 4, 2, 5, 3)]
    for ended in days:
        bag(db, shop, ended=ended)
    found = unmarked._open_bags(db, shop.producer, RUN - 21 * DAY, RUN)
    assert [i.ended for i in found] == sorted(days)


def test_the_bags_of_one_day_are_one_line_with_their_sum(db, shop):
    for qty in (2, 1):
        bag(db, shop, qty=qty)
    lines = unmarked._open_lines(unmarked._open_all(db, shop.producer, RUN))
    assert [line.split(": ")[1] for line in lines] == ["3 סלי הפתעה"]


def test_the_first_reminder_that_named_a_thing_is_the_one_that_counts(db, shop):
    for n in (1, 3, 2):  # written out of order
        at = RUN - n * DAY
        db.add(
            EmailOutbox(
                id=unmarked._row_id(shop.producer.id, unmarked.israel_day(at)),
                kind=unmarked.KIND,
                to_email="o@example.com",
                subject="x",
                body="x",
                outcome="sent",
                created_at=at,
            )
        )
    db.commit()
    told = unmarked._reminders(db, shop.producer.id, RUN)
    assert [r.created_at for r in told] == [RUN - n * DAY for n in (3, 2, 1)]


def test_groups_are_asked_about_in_the_order_they_ended(db, shop):
    since = RUN - 21 * DAY
    late = group(db, shop, title="שנייה", pickup_ends_at=RUN)
    group(db, shop, title="ישנה", pickup_ends_at=since - timedelta(minutes=1))
    early = group(db, shop, title="ראשונה", pickup_ends_at=since)
    found = list(unmarked._open_groups(db, shop.producer, since, RUN))
    assert [(i.row.id, i.ended, i.since) for i in found] == [
        (early.id, since, since),
        (late.id, RUN, RUN),
    ]


@pytest.mark.parametrize(
    "notes", [("מהמשק", "לחיפה", None), (None, "לחיפה", "איסוף מהמשק")]
)
def test_a_group_people_come_to_collect_ends_with_the_pickup(notes):
    pickup, delivery, both = notes
    ended = datetime(2027, 4, 11, 13, tzinfo=UTC)
    row = SimpleNamespace(
        pickup_ends_at=ended,
        pickup_note=pickup,
        delivery_note=delivery,
        fulfillment_note=both,
        deadline=ended - 5 * DAY,
    )
    assert unmarked.group_ended(row) == ended


def test_a_reminder_at_the_edge_of_the_window_still_counts(db, shop):
    edge = RUN - unmarked.LOOKBACK_DAYS * DAY
    db.add(
        EmailOutbox(
            id=unmarked._row_id(shop.producer.id, unmarked.israel_day(edge)),
            kind=unmarked.KIND,
            to_email="o@example.com",
            subject="x",
            body="x",
            outcome="sent",
            created_at=edge,
        )
    )
    db.commit()
    (told,) = unmarked._reminders(db, shop.producer.id, RUN)
    item = SimpleNamespace(since=edge)  # it opened at the very moment of the read
    assert unmarked._reminder_of(item, [told]) is told


def test_what_was_marked_meanwhile_is_not_counted(db, shop):
    order = past_order(db, shop, status="handed")
    kept = bag(db, shop, status="handed")
    done = group(db, shop, status="fulfilled")
    for count, row_id in (
        (unmarked._count_order, order.id),
        (unmarked._count_bag, kept.id),
        (unmarked._count_group, done.id),
    ):
        assert count(db, row_id) is False
        assert count(db, uuid4()) is False
    assert counted(db) == set()


def test_all_three_kinds_count_after_their_two_days(db, shop, run):
    order, kept, bought = past_order(db, shop), bag(db, shop), group(db, shop)
    assert run() == (1, 0)
    assert run(COUNT_DAY) == (0, 3)
    assert counted(db) == {order.id, kept.id, *(c.id for c in bought.commits)}


# ---------- a price change ----------


def told_of(db, **about):
    """A business that pays, told of list 2, changed in one thing."""
    kind = about.pop("kind", None)
    who = charged(db, name="משק אחר", email="other@farm.co.il", **about)
    if kind:
        db.query(BillingNotice).filter_by(producer_id=who.producer_id).one().kind = kind
        db.commit()
    return who


def test_everyone_who_pays_is_told_by_name(db, announced, mail):  # noqa: F811
    charged(db)
    told_of(db)
    assert tell(db) == 2
    assert sorted(body.split("\n", 1)[0] for _, _, body in mail["sent"]) == [
        "שלום משק אחר,",
        "שלום משק הדגן,",
    ]


@pytest.mark.parametrize(
    "why", ["stopped", "test", "never told of a start", "a start that never left"]
)
def test_who_is_not_told_of_a_price_change(db, announced, mail, why):  # noqa: F811
    charged(db)
    if why == "stopped":
        told_of(db, state="page_only")
    elif why == "test":
        from app.models.models import Producer

        db.get(Producer, told_of(db).producer_id).is_test = True
    elif why == "never told of a start":
        told_of(db, kind="unpaid")
    else:
        who = told_of(db)
        first = db.query(BillingNotice).filter_by(producer_id=who.producer_id).one()
        first.sent_at = first.ends_on = None
    db.commit()
    assert tell(db) == 1
    assert [to for to, _, _ in mail["sent"]] == ["owner@farm.co.il"]


def test_with_nobody_to_tell_nothing_is_said_to_be_sent(db, announced, mail):  # noqa: F811
    charged(db).email_verified = False
    told_of(db).is_test = True
    db.commit()
    assert tell(db) == 0
    nobody = make_producer(db, name="לא קיבלו דבר")
    db.commit()
    assert billing_price_change._tell(db, nobody) is False
    assert mail["sent"] == []


@pytest.mark.parametrize(
    ("starts_on", "says"),
    [
        (date(2027, 7, 1), ""),  # its year ends as the new prices start
        (date(2027, 6, 1), ""),
        (
            date(2027, 7, 2),
            "אצלכם: יש לכם מנוי שנתי, ולכן עד 01.07.2028, כולל, לא משתנה דבר. "
            "אחרי התאריך הזה יחולו גם עליכם המחירים החדשים.",
        ),
    ],
)
def test_a_paid_year_is_named_only_while_it_protects(db, announced, starts_on, says):  # noqa: F811
    from app.models.models import Producer

    who = charged(db, track="yearly", starts_on=starts_on)
    producer = db.get(Producer, who.producer_id)
    words = billing_price_change._own_words(db, producer, STARTS, BASE, NEW)
    assert words == says


def test_a_business_that_may_still_choose_is_told_of_every_line(db, announced):  # noqa: F811
    producer = make_producer(db, name="עוד לא בחרו")
    db.commit()
    assert billing_price_change._own_words(db, producer, STARTS, BASE, NEW) == ""


def test_a_monthly_fee_that_stays_is_not_mentioned(db, announced):  # noqa: F811
    from dataclasses import replace

    from app.models.models import Producer

    who = charged(db, track="monthly")
    same = replace(NEW, subscription_monthly_agorot=BASE.subscription_monthly_agorot)
    producer = db.get(Producer, who.producer_id)
    assert billing_price_change._own_words(db, producer, STARTS, BASE, same) == (
        "אצלכם: יש לכם מנוי חודשי. העמלה שלכם תהיה 2% במקום 3%. "
        "אפשר לבטל את המנוי בכל רגע, והוא נשאר פעיל עד סוף החודש ששילמתם עליו."
    )


# ---------- the admin's sum of the month ----------


def billing_booking(producer, hour, base, fee):
    return BillableEvent(
        producer_id=producer.id,
        producer_ref=producer.id,
        source_id=uuid4(),
        kind="event_registration",
        price_list_version=2,
        occurred_at=datetime(2027, 4, 11, hour, tzinfo=UTC),
        quantity=1,
        base_amount_agorot=base,
        fee_agorot=fee,
        status="counted",
    )


def test_the_bookings_of_a_month_are_summed_in_the_order_they_came(db):
    """The free amount is used up by the first ones, so the order is money."""
    producer = make_producer(db, name="משק")
    db.commit()
    first = pricing.PRICE_LISTS[2].threshold_paid_bookings_agorot
    for n, (hour, fee) in enumerate([(12, 100), (9, 2500), (11, 100), (10, 100)]):
        booked = billing_booking(producer, hour, first if hour == 9 else 1000, fee)
        booked.id = UUID(int=n + 1)
        db.add(booked)
    db.commit()
    told = billing_track.every_list_told(db)
    month = billing_summary.Month(2027, 4)
    facts = billing_summary._bookings_by_business(db, month, told)[producer.id]
    assert facts[:3] == (4, first + 3000, 300)


# ---------- the admin's list of things worth a look ----------


NOW = datetime(2027, 6, 1, 12, tzinfo=UTC)
SINCE = NOW - 90 * DAY


@pytest.fixture
def at_noon(monkeypatch):
    monkeypatch.setattr(billing_signals, "utc_now", lambda: NOW)


def seen(db):
    return {r["name"]: r for r in billing_signals.signals(db)["rows"]}


def site_order(db, shop, at, status="no_show", **over):
    fields = {
        "slot_start": at,
        "slot_end": at + timedelta(hours=1),
        "confirmed_at": at - DAY,
        "closed_at": at,
    }
    return stored_order(db, shop, status, **{**fields, **over})


def event_row(db, producer, *, at=NOW - DAY, kind="event_registration", **over):
    db.add(
        BillableEvent(
            producer_id=producer.id,
            producer_ref=producer.id,
            source_id=uuid4(),
            price_list_version=1,
            kind=kind,
            occurred_at=at,
            base_amount_agorot=10000,
            **{"status": "counted", **over},
        )
    )
    db.commit()


def called_off(db, producer, at, people=2, **over):
    for _ in range(people):
        event_row(db, producer, status="voided", voided_at=at, **over)


def test_the_window_holds_its_first_moment_and_not_the_present(db, at_noon):
    shop = Shop(db)
    for at in (SINCE, SINCE - timedelta(seconds=1), NOW):
        site_order(db, shop, at)
    (found,) = seen(db).values()
    assert (found["accepted_orders"], found["no_shows"]) == (1, 1)


def test_a_no_show_the_customer_denies_is_counted_apart(db, at_noon):
    shop = Shop(db)
    for said in ("came", None, None):
        site_order(
            db, shop, NOW - 3 * DAY, buyer_answer=said, buyer_answer_at=said and NOW
        )
    (found,) = seen(db).values()
    assert (found["no_shows"], found["contested_no_shows"]) == (3, 1)


@pytest.mark.parametrize("away", [-7 * DAY, 7 * DAY])
def test_an_order_entered_a_week_from_the_cancel_is_still_near_it(db, at_noon, away):
    from app.models.product_orders import ProductOrderEvent

    shop = Shop(db)
    at = NOW - 20 * DAY
    off = site_order(db, shop, at, "cancelled")
    db.add(
        ProductOrderEvent(
            order_id=off.id,
            from_status="confirmed",
            to_status="cancelled",
            actor="business",
        )
    )
    site_order(db, shop, at, "confirmed", source="owner", created_at=at + away)
    assert [r["reentered_orders"] for r in seen(db).values()] == [1]


def test_what_was_called_off_together_is_one_thing_each_time(db, at_noon):
    shop = make_producer(db, name="סדנת לחם")
    called_off(db, shop, NOW - 5 * DAY, people=2)
    called_off(db, shop, SINCE, people=3)
    found = seen(db)["סדנת לחם"]
    assert (found["called_off_items"], found["called_off_sign_ups"]) == (2, 5)
    assert (found["accepted_orders"], found["contested_no_shows"]) == (0, 0)


def test_what_does_not_look_like_an_event_called_off(db, at_noon):
    def shop(name, **about):
        producer = make_producer(db, name=name)
        for key, value in about.items():
            setattr(producer, key, value)
        return producer

    at = NOW - 5 * DAY
    called_off(db, shop("עסק בדיקה", is_test=True), at)
    called_off(db, shop("הזמנות מוצרים"), at, kind="product_order")
    called_off(db, shop("לפני זמן רב"), SINCE - timedelta(seconds=1))
    two_kinds = shop("אירוע וסדנה")
    called_off(db, two_kinds, at, people=1)
    called_off(db, two_kinds, at, people=1, kind=WORKSHOP)
    assert seen(db) == {}


def test_two_that_sell_with_one_phone_come_before_one_cancelled_order(db, at_noon):
    from app.models.product_orders import ProductOrderEvent

    shop = Shop(db)  # one thing to look at
    off = site_order(db, shop, NOW - 3 * DAY, "cancelled")
    db.add(
        ProductOrderEvent(
            order_id=off.id,
            from_status="confirmed",
            to_status="cancelled",
            actor="business",
        )
    )
    first, second = make_producer(db, name="משק א"), make_producer(db, name="משק ב")
    first.phone = second.phone = "0521234987"
    event_row(db, first, at=SINCE)  # the first moment of the window
    event_row(db, second)
    called_off(db, first, NOW - DAY)  # and two things here
    names = [r["name"] for r in billing_signals.signals(db)["rows"]]
    assert names[0] == "משק א"
    shared = seen(db)["משק ב"]
    assert shared["shares_contact_with"] == ["משק א"]
    assert (shared["accepted_orders"], shared["contested_no_shows"]) == (0, 0)


def test_a_seller_from_long_ago_or_with_only_a_like_name_is_no_pair(
    db, at_noon, monkeypatch
):
    first, second = make_producer(db, name="משק א"), make_producer(db, name="משק ב")
    first.phone = second.phone = "0521234987"
    event_row(db, first, at=SINCE - timedelta(seconds=1))
    event_row(db, second)
    event_row(db, make_producer(db, name="משק ג"))
    assert seen(db) == {}
    by_name = SimpleNamespace(
        ids=(second.id, first.id), names=("משק ב", "משק א"), reasons=["name"]
    )
    monkeypatch.setattr(billing_signals, "find_pairs", lambda *_, **__: [by_name])
    assert seen(db) == {}


def test_a_cancelled_order_has_no_delivery_fee_to_look_at(db, at_noon):
    fee = {"estimated_total_agorot": 1000, "delivery_fee_agorot": 1001}
    shop = Shop(db)
    site_order(db, shop, NOW - 3 * DAY, "cancelled", **fee)
    assert seen(db) == {}
    site_order(db, shop, NOW - 3 * DAY, "handed", **fee)
    assert [r["high_delivery_fee"] for r in seen(db).values()] == [1]
