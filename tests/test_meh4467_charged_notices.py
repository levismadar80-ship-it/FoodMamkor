"""MEH-4467: who gets which letter about the charge, and when.

Each test here fails on a planted fault (mutmut) that every other billing test
let through. The rules: a letter goes to every business it is about and to no
other, names that business, is by the prices it was told of, and a test
business is never written to.
"""

from datetime import date, datetime, timedelta, timezone
from uuid import uuid4

import pytest

from app import pricing
from app.models.billing import BusinessBilling
from app.models.billing_accounts import (
    BillingNotice,
    BillingStateChange,
    BillingStatement,
    BillingTrack,
)
from app.models.email_outbox import EmailOutbox
from app.models.models import Producer
from app.services import (
    billing_notice,
    billing_notice_reach,
    billing_price_change,
)
from conftest import make_producer, make_user
from test_meh3180_billing_notice import (  # noqa: F401 — fixtures
    FIRST_DAY,
    LAST_DAY,
    VERSION,
    charged_months,
    clock,
    later_joiner,
    mail,
    notices_open,
    owner,
    subscriptions_on_sale,
)
from test_meh3180_price_change import NEW

OTHER = "owner2@farm.co.il"
ALL_OPEN = pytest.mark.usefixtures("notices_open")


def second(db, name="משק שכן", email=OTHER, **about):
    producer = make_producer(db, name=name)
    for key, value in about.items():
        setattr(producer, key, value)
    user = make_user(db, role="producer", email=email)
    user.producer_id = producer.id
    db.commit()
    return user


def business(db, who):
    return db.get(Producer, who.producer_id)


def under_notice(db, who, *, kind="start", state="notice", ends_on=LAST_DAY, **more):
    row = BillingNotice(
        producer_id=who.producer_id,
        producer_ref=who.producer_id,
        kind=kind,
        price_list_version=VERSION,
        sent_at=datetime(2027, 3, 2, tzinfo=timezone.utc),
        ends_on=ends_on,
        **more,
    )
    db.add(row)
    if db.get(BusinessBilling, who.producer_id) is None:
        db.add(BusinessBilling(producer_id=who.producer_id, state=state))
    db.commit()
    return row


def letters(db, kind):
    db.expire_all()
    found = db.query(EmailOutbox).filter_by(kind=kind).order_by(EmailOutbox.to_email)
    return [(r.to_email, r.subject, r.body.split("\n", 1)[0]) for r in found]


# ---------- the first notice ----------


@pytest.fixture
def sender(monkeypatch):
    """What the mail service is asked, with everything beside the text."""
    asked = []

    def fake(to, subject, body, **kwargs):
        asked.append((to, body.split("\n", 1)[0], kwargs))
        return "sent"

    monkeypatch.setattr(billing_notice, "send_email_result", fake)
    return asked


@ALL_OPEN
def test_the_notice_names_the_business_and_moves_it(db, owner, sender):  # noqa: F811
    neighbour = second(db)
    under_notice(db, neighbour, about="start")
    row = billing_notice.send_start_notice(db, business(db, owner))
    assert sender == [
        (
            "owner@farm.co.il",
            "שלום משק הדגן,",
            {"kind": billing_notice.KIND_NOTICE, "test_cause": False},
        )
    ]
    assert row.producer_ref == owner.producer_id
    now = db.get(BusinessBilling, owner.producer_id)
    assert (now.state, now.price_list_version) == ("notice", VERSION)
    change = db.query(BillingStateChange).filter_by(producer_ref=owner.producer_id)
    assert change.one().reason == "notice_sent"


@ALL_OPEN
def test_the_notice_is_by_the_list_of_its_first_day(db, owner, monkeypatch):  # noqa: F811
    asked = []
    published = pricing.price_list_on
    monkeypatch.setattr(
        pricing, "price_list_on", lambda day: (asked.append(day), published(day))[1]
    )
    billing_notice.send_start_notice(db, business(db, owner))
    assert FIRST_DAY in asked
    assert FIRST_DAY + timedelta(days=1) not in asked


@ALL_OPEN
@pytest.mark.parametrize("test_row", ["business", "owner"])
def test_a_letter_of_a_test_row_is_marked_as_one(db, owner, sender, test_row):  # noqa: F811
    producer = business(db, owner)
    (producer if test_row == "business" else owner).is_test = True
    db.commit()
    day = date(2027, 6, 1)
    letter = billing_notice._Letter(
        "start", "נושא", "גוף", day, 2, datetime.now(timezone.utc)
    )
    billing_notice._send_letter(db, producer, owner, letter)
    assert [kwargs["test_cause"] for _, _, kwargs in sender] == [True]
    billing_notice._queue_letter(db, producer, billing_notice.KIND_TRACK, ("נ", "ג"))
    assert db.query(EmailOutbox).count() == 0


@ALL_OPEN
def test_a_business_with_no_owner_is_not_written_to(db):
    nobody = make_producer(db, name="משק בלי בעלים")
    second(db)  # the owner of another business is not its owner
    done = billing_notice._queue_letter(
        db, nobody, billing_notice.KIND_TRACK, ("נושא", "גוף")
    )
    assert (done, db.query(EmailOutbox).count()) == (False, 0)


# ---------- the end of the launch joiner's months ----------


@pytest.fixture
def two_joiners(db, owner, notices_open, clock):  # noqa: F811
    """Both paid twelve reduced months; it is 15/3/2028."""
    both = (owner, second(db))
    for who in both:
        under_notice(db, who, state="active")
        charged_months(db, who, 12)
    clock(date(2028, 3, 15))
    return both


def test_every_joiner_whose_months_are_over_is_told_by_name(db, two_joiners, mail):  # noqa: F811
    assert billing_notice.send_joiner_end_notices(db) == 2
    assert sorted((to, body.split("\n", 1)[0]) for to, _, body in mail["sent"]) == [
        ("owner2@farm.co.il", "שלום משק שכן,"),
        ("owner@farm.co.il", "שלום משק הדגן,"),
    ]


def test_a_neighbour_that_was_told_does_not_silence_this_one(db, two_joiners, mail):  # noqa: F811
    owner, neighbour = two_joiners  # noqa: F811
    under_notice(db, neighbour, kind="joiner_end", ends_on=date(2028, 5, 31), about="x")
    # Written for this one, but it never left; long enough ago to try again.
    db.add(
        BillingNotice(
            producer_id=owner.producer_id,
            producer_ref=owner.producer_id,
            kind="joiner_end",
            about="earlier",
            price_list_version=VERSION,
        )
    )
    db.commit()
    assert billing_notice.send_joiner_end_notices(db) == 1
    assert [to for to, _, _ in mail["sent"]] == ["owner@farm.co.il"]


@pytest.mark.parametrize(
    "why", ["test", "stopped", "full rate", "no owner", "test owner"]
)
def test_who_is_not_told_that_the_reduced_months_ended(db, two_joiners, mail, why):  # noqa: F811
    _, neighbour = two_joiners
    if why == "test":
        business(db, neighbour).is_test = True
    elif why == "stopped":
        db.get(BusinessBilling, neighbour.producer_id).state = "page_only"
    elif why == "full rate":
        month = db.query(BillingStatement).filter_by(producer_id=neighbour.producer_id)
        month.first().uses_joiner_month = False
    elif why == "no owner":
        neighbour.email_verified = False
    else:
        neighbour.is_test = True
    db.commit()
    assert billing_notice.send_joiner_end_notices(db) == 1
    assert [to for to, _, _ in mail["sent"]] == ["owner@farm.co.il"]


def test_the_end_of_the_months_is_counted_from_the_day_in_israel(
    db, two_joiners, monkeypatch
):
    """22:30 UTC on 1/4 is already 2/4 here, and sixty days later is June."""
    late = datetime(2028, 4, 1, 22, 30, tzinfo=timezone.utc)
    monkeypatch.setattr(billing_notice, "utc_now", lambda: late)
    billing_notice.send_joiner_end_notices(db)
    ends = {n.ends_on for n in db.query(BillingNotice).filter_by(kind="joiner_end")}
    days = pricing.price_list_on(date(2028, 4, 2)).notice_days
    assert ends == {billing_notice._month_end(date(2028, 4, 2) + timedelta(days=days))}
    assert ends != {billing_notice._month_end(date(2028, 4, 1) + timedelta(days=days))}


@pytest.mark.parametrize("last", ["due", "paid", "unpaid"])
def test_a_month_that_was_charged_is_used_paid_or_not(db, owner, clock, last):  # noqa: F811
    under_notice(db, owner, state="active")
    charged_months(db, owner, 12, last=last)
    assert billing_notice._months_are_over(db, business(db, owner)) is True


def test_the_letter_is_by_the_list_that_starts_the_day_after(
    db,
    two_joiners,
    mail,  # noqa: F811
    monkeypatch,
):
    """Told of a new list, from the first day at the full rate."""
    who, _ = two_joiners
    monkeypatch.setitem(pricing.PRICE_LISTS, 3, NEW)
    billing_notice.send_joiner_end_notices(db)
    sent = db.query(BillingNotice).filter_by(
        producer_id=who.producer_id, kind="joiner_end"
    )
    ends_on = sent.one().ends_on
    assert sent.one().price_list_version == VERSION
    db.delete(sent.one())
    under_notice(db, who, kind="price_change", ends_on=ends_on, about="3")
    db.query(BillingNotice).filter_by(kind="price_change").one().price_list_version = 3
    db.commit()
    assert billing_notice.send_joiner_end_notices(db) == 1
    assert sent.one().price_list_version == 3


# ---------- the approval, the reminder and the end ----------


@pytest.mark.parametrize("test_row", [None, "owner", "business"])
def test_a_letter_about_a_test_row_is_not_queued(db, owner, test_row):  # noqa: F811
    producer = business(db, owner)
    if test_row:
        (owner if test_row == "owner" else producer).is_test = True
        db.commit()
    kind = billing_notice.KIND_REMINDER
    assert billing_notice._queue_letter(db, producer, kind, ("נושא", "גוף")) is True
    db.commit()
    assert len(letters(db, kind)) == (0 if test_row else 1)


def test_the_newest_notice_is_the_one_that_counts(db, owner, clock):  # noqa: F811
    clock(date(2028, 4, 1))
    newest = under_notice(
        db, owner, kind="joiner_end", ends_on=date(2028, 5, 31), about="later"
    )
    under_notice(db, owner)  # an old one, written to the table after it
    waiting = billing_notice._in_notice(db, ended=False)
    assert [notice.id for notice, _ in waiting] == [newest.id]
    assert billing_notice._in_notice(db, ended=True) == []


@ALL_OPEN
@pytest.mark.parametrize("joins", ["later", "in launch"])
def test_the_approval_is_confirmed_by_name_with_the_day_it_can_change(
    db,
    owner,  # noqa: F811
    monkeypatch,
    joins,
):
    if joins == "later":
        monkeypatch.setattr(pricing, "LAUNCH_OVER_FROM", date(2020, 1, 1))
    under_notice(db, owner)
    billing_notice.record_choice(
        db, business(db, owner), "commission", VERSION, owner.id
    )
    (told,) = db.query(EmailOutbox).filter_by(kind=billing_notice.KIND_TRACK)
    subject, body = billing_notice.build_track_email(
        "משק הדגן",
        "commission",
        FIRST_DAY,
        pricing.PRICE_LISTS[VERSION],
        joiner=joins == "in launch",
        approved_on=date(2027, 3, 2),
        change_until=LAST_DAY if joins == "later" else None,
    )
    assert (told.to_email, told.subject, told.body) == (
        "owner@farm.co.il",
        subject,
        body,
    )


@ALL_OPEN
def test_after_a_notice_the_joiner_is_confirmed_at_the_rate_that_runs(db, owner, clock):  # noqa: F811
    """The notice of the end of its months runs: the choice is at full rates."""
    under_notice(db, owner, state="active")
    under_notice(db, owner, kind="joiner_end", ends_on=date(2027, 6, 30), about="end")
    billing_notice.record_choice(db, business(db, owner), "monthly", VERSION, owner.id)
    (told,) = db.query(EmailOutbox).filter_by(kind=billing_notice.KIND_TRACK)
    assert "אפשר לשנות עד 30.06.2027, כולל." in told.body
    assert "מנוי חודשי" in told.body


@ALL_OPEN
@pytest.mark.parametrize("joins", ["later", "in launch"])
@pytest.mark.parametrize("chosen", [None, "commission"])
def test_everyone_who_is_due_is_reminded_by_name(  # noqa: PLR0913
    db,
    owner,  # noqa: F811
    clock,  # noqa: F811
    joins,
    chosen,
    monkeypatch,
):
    if joins == "later":
        monkeypatch.setattr(pricing, "LAUNCH_OVER_FROM", date(2020, 1, 1))
    far, neighbour = second(db, "משק רחוק", "far@farm.co.il"), second(db)
    under_notice(db, far, ends_on=LAST_DAY - timedelta(days=10))  # not today
    for who in (owner, neighbour):
        under_notice(db, who)
        if chosen:
            db.add(
                BillingTrack(
                    producer_id=who.producer_id,
                    track=chosen,
                    starts_on=FIRST_DAY,
                    price_list_version=VERSION,
                    chosen_by="owner",
                )
            )
    db.commit()
    clock(LAST_DAY - timedelta(days=14))
    assert billing_notice.send_notice_reminders(db) == 2
    told = {r.to_email: (r.subject, r.body) for r in db.query(EmailOutbox)}
    assert told == {
        to: billing_notice.build_reminder_email(
            name,
            LAST_DAY,
            chosen,
            pricing.PRICE_LISTS[VERSION],
            joiner=joins == "in launch",
        )
        for to, name in (("owner@farm.co.il", "משק הדגן"), (OTHER, "משק שכן"))
    }


def test_a_reminder_belongs_to_one_run():
    day = date(2027, 5, 1) - timedelta(days=billing_notice.REMIND_DAYS_BEFORE[0])
    due = billing_notice._reminder_is_due
    assert due(date(2027, 5, 1), day, day - timedelta(days=1))
    # The run of that day already told it.
    assert not due(date(2027, 5, 1), day, day)


@ALL_OPEN
def test_each_business_that_did_not_approve_is_stopped_and_told_by_name(
    db,
    owner,  # noqa: F811
    clock,  # noqa: F811
):
    neighbour = second(db)
    under_notice(db, owner)
    under_notice(db, neighbour)
    clock(FIRST_DAY)
    assert billing_notice.end_due_notices(db) == 2
    assert letters(db, billing_notice.KIND_STOPPED) == [
        (OTHER, "מהמקור: ההזמנות בתשלום נעצרו עד שתאשרו", "שלום משק שכן,"),
        (
            "owner@farm.co.il",
            "מהמקור: ההזמנות בתשלום נעצרו עד שתאשרו",
            "שלום משק הדגן,",
        ),
    ]


@ALL_OPEN
def test_only_a_notice_that_ends_in_a_track_is_under_way(db, owner):  # noqa: F811
    neighbour = second(db)
    mine = under_notice(db, owner)
    under_notice(db, owner, kind="unpaid", ends_on=date(2027, 6, 1), about="bill")
    # A business that is already charged: the first notice is behind it.
    under_notice(db, neighbour, state="active")
    db.add(
        BillingNotice(  # written, and never left
            producer_id=owner.producer_id,
            producer_ref=owner.producer_id,
            kind="joiner_end",
            about="later",
            price_list_version=VERSION,
        )
    )
    db.commit()
    waiting = billing_notice._in_notice(db, ended=False)
    assert [(n.id, p.id) for n, p in waiting] == [(mine.id, owner.producer_id)]


# ---------- the admin's list of who was told ----------


def test_the_admin_sees_who_was_not_told_yet(db, owner):  # noqa: F811
    under_notice(db, owner, state="active")
    second(db)
    late = second(db, "משק שלישי", "third@farm.co.il")
    under_notice(db, late, kind="price_change", state="active", about="3")
    db.add(
        BillingNotice(  # of a page that was deleted since
            producer_id=None,
            producer_ref=uuid4(),
            kind="start",
            price_list_version=VERSION,
            sent_at=datetime(2027, 3, 2, tzinfo=timezone.utc),
            ends_on=LAST_DAY,
        )
    )
    db.commit()
    assert None not in billing_notice_reach._sent_notices(db)
    seen = {
        r["name"]: (r["notice_ends_on"], r["undelivered"], r["billing_state"])
        for r in billing_notice_reach.everyone(db)
    }
    assert seen == {
        "משק הדגן": (LAST_DAY, False, "active"),
        "משק שכן": (None, False, "launch"),
        "משק שלישי": (None, False, "active"),
    }


def test_the_admins_list_is_by_name(db):
    names = ["ג", "א", "ה", "ב", "ד"]
    for name in names:
        make_producer(db, name=name)
    db.commit()
    assert [r["name"] for r in billing_notice_reach.everyone(db)] == sorted(names)


# ---------- a price change ----------


def test_a_change_starts_on_the_first_of_a_month(monkeypatch):
    from test_meh3180_price_change import NEW

    days = pricing.price_list_on(date(2028, 11, 1)).price_change_notice_days
    for wanted, starts in (
        (date(2028, 12, 31), date(2029, 1, 1)),
        (date(2029, 1, 30), date(2029, 2, 1)),
        (date(2029, 1, 31), date(2029, 2, 1)),
        (date(2029, 2, 1), date(2029, 2, 1)),
    ):
        sent_on = wanted - timedelta(days=days + 1)
        assert billing_price_change.first_day_of(NEW, sent_on) == starts


@ALL_OPEN
def test_a_first_notice_that_came_back_may_be_sent_again_at_once(db, owner, sender):  # noqa: F811
    """The admin sends it by hand, so it does not wait like the daily letters."""
    row = under_notice(db, owner)
    row.sent_at, row.ends_on = None, None
    row.undelivered_at, row.bounces = billing_notice.utc_now(), 1
    row.updated_at = row.undelivered_at - timedelta(days=1)
    db.commit()
    again = billing_notice.send_start_notice(db, business(db, owner))
    assert (again.id, len(sender)) == (row.id, 1)
    assert again.sent_at is not None
