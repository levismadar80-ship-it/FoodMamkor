"""MEH-4467: what a business reports about its month, and what the admin answers.

Each test here fails on a planted fault (mutmut) that every other billing test
let through. The rules: a list shows only its own business, month and kind of
row, with the right name on every booking; an answer reaches the owner in the
words that fit it; nothing is lowered by more than what is left.
"""

from datetime import date, datetime, timedelta, timezone
from uuid import uuid4

import pytest

from app.models.billing import BillableEvent
from app.models.billing_accounts import BillingAdjustment
from app.models.billing_payments import BillingAccountEntry
from app.models.email_outbox import EmailOutbox
from app.models.events import GroupBuy, GroupBuyCommit
from app.models.models import Producer
from app.services import (
    billing_account,
    billing_objection,
    billing_payments,
    billing_report,
)
from app.services.billing_report import ReportRefused
from app.services.billing_summary import Month
from app.utils.clock import utc_now
from conftest import make_producer
from test_meh2763_registrations import _event, _experience
from test_meh3180_debt_stop import DUE_ON, send_bill, today  # noqa: F401 — fixture
from test_meh3180_monthly_summary import (  # noqa: F401 — fixtures
    admin,
    answer,
    billed,
    book,
    clock,
    mail,
    owner,
    run,
    sent,
    statement,
    switched_on,
)
from test_meh3180_only_this_booking import signup
from test_meh3180_running_account import (  # noqa: F401 — fixtures
    close_march,
    days,
    open_bills,
)
from test_meh4467_charged_money import adjust, drafted, neighbour

MARCH = Month(2027, 3)
WHEN = datetime(2027, 3, 10, 9, tzinfo=timezone.utc)


def claim(db, month, booking, *, status="open", refunded=None, **more):
    """The business's report on one booking, as the site keeps it."""
    return adjust(
        db,
        month,
        "dispute",
        0,
        status=status,
        billable_event_id=booking.id,
        refunded_agorot=refunded,
        **more,
    )


# ---------- the names of what was booked ----------


def test_every_booking_carries_the_name_of_its_own_item(db, owner):  # noqa: F811
    def group(title):
        row = GroupBuy(
            producer_id=owner.producer_id,
            title=title,
            product_name="קמח",
            unit="שק",
            price_per_unit_regular=120,
            price_per_unit_group=90,
            min_participants=2,
            deadline=utc_now(),
            city="חיפה",
            status="open",
        )
        db.add(row)
        db.commit()
        commit = GroupBuyCommit(group_buy_id=row.id, user_id=owner.id)
        db.add(commit)
        db.commit()
        return commit

    sources = {}
    for title in ("אפיית לחם", "אפיית עוגות"):
        event = _event(db, owner, title=f"יום {title}")
        workshop = _experience(db, owner, title=f"סדנת {title}")
        sources[signup(db, event_id=event.id).id] = event.title
        sources[signup(db, experience_id=workshop.id).id] = workshop.title
        bought = group(f"קבוצת {title}")
        sources[bought.id] = f"קבוצת {title}"
    rows = [BillableEvent(id=uuid4(), source_id=source) for source in sources]
    nameless = BillableEvent(id=uuid4(), source_id=uuid4())
    assert billing_report._item_names(db, [*rows, nameless]) == {
        row.id: sources[row.source_id] for row in rows
    }


# ---------- the lists ----------


def test_a_business_lists_only_its_own_months_with_their_own_reports(db, sent):  # noqa: F811
    march, rows = sent
    february = drafted(db, march.producer_id, month=date(2027, 2, 1))
    february.status = "nothing_due"
    db.commit()
    other = neighbour(db)
    run()
    assert statement(db, other) is not None
    claim(db, march, rows[0])
    listed = billing_report.list_statements(db, march.producer_id)
    assert [(s["month"], s["open_reports"]) for s in listed] == [
        ("2027-03", 1),
        ("2027-02", 0),
    ]
    for wanted in (march, february):
        found = billing_report.own_statement(db, march.producer_id, wanted.id)
        assert found.id == wanted.id
    assert billing_report.own_statement(db, other.producer_id, march.id) is None


def test_the_admin_lists_one_month_of_every_business_by_its_name(db, sent, owner):  # noqa: F811
    march, rows = sent
    other = neighbour(db, 2000)
    run()
    drafted(db, other.producer_id, 100, month=date(2027, 2, 1))
    gone = drafted(db, None, 700, producer_ref=uuid4())
    claim(db, march, rows[0])
    claim(db, march, rows[1])
    listed = billing_report.admin_statements(db, MARCH)
    assert [(s["business"], s["id"], s["open_reports"]) for s in listed] == [
        ("משק שכן", statement(db, other).id, 0),
        ("משק הדגן", statement(db, owner).id, 2),
        (billing_payments.DELETED_NAME, gone.id, 0),
    ]


def test_the_admin_sees_the_open_reports_with_the_day_in_israel(db, sent, owner):  # noqa: F811
    march, rows = sent
    late = datetime(2027, 4, 1, 22, 30, tzinfo=timezone.utc)  # past midnight in Israel
    event = _event(db, owner, title="יום אפייה")
    rows[0].source_id = signup(db, event_id=event.id).id
    open_one = claim(db, march, rows[0], created_at=late)
    claim(db, march, rows[1], status="rejected")
    adjust(db, march, "objection", 0, status="open", billable_event_id=rows[2].id)
    neighbour(db)
    (listed,) = billing_report.list_open_reports(db)
    assert (listed["id"], listed["business"]) == (open_one.id, "משק הדגן")
    assert (listed["name"], listed["value_agorot"]) == ("יום אפייה", 80000)
    assert listed["reported_on"] == date(2027, 4, 2)


# ---------- one month, booking by booking ----------


def test_every_list_is_in_its_own_order_whatever_was_written_first(db, sent, owner):  # noqa: F811
    march, rows = sent
    waiting = {}
    for n in (1, 0, 2):  # the middle one is written first
        at = WHEN + timedelta(days=n)
        waiting[n] = claim(db, march, rows[n], created_at=at)
    found = [r["id"] for r in billing_report.list_open_reports(db)]
    assert found == [waiting[n].id for n in (0, 1, 2)]

    for month in (1, 2):  # January is written before February
        early = drafted(db, owner.producer_id, month=date(2027, month, 1))
        early.status = "nothing_due"
    db.commit()
    listed = billing_report.list_statements(db, owner.producer_id)
    assert [s["month"] for s in listed] == ["2027-03", "2027-02", "2027-01"]

    names = ("משק ב", "משק א", "משק ג")
    for name in names:
        drafted(db, make_producer(db, name=name).id, 100)
    of_all = billing_report.admin_statements(db, MARCH)
    assert [s["business"] for s in of_all] == ["משק הדגן", *sorted(names)]


def test_a_second_report_on_one_booking_is_the_one_shown(db, sent):  # noqa: F811
    march, rows = sent
    claim(db, march, rows[0], created_at=WHEN + timedelta(days=1), answer="שנייה")
    claim(db, march, rows[0], status="rejected", created_at=WHEN, answer="ראשונה")
    shown = billing_report.statement_detail(db, march)["rows"][0]["report"]
    assert shown["answer"] == "שנייה"


def test_the_detail_shows_this_months_reports_and_names(db, sent, owner):  # noqa: F811
    march, rows = sent
    event = _event(db, owner, title="יום אפייה")
    rows[0].source_id = signup(db, event_id=event.id).id
    february = drafted(db, march.producer_id, month=date(2027, 2, 1))
    claim(db, february, rows[1])
    adjust(db, march, "objection", 0, status="open", billable_event_id=rows[2].id)
    detail = billing_report.statement_detail(db, march)
    assert detail["open_reports"] == 1  # the objection waits for an answer too
    assert [r["report"] for r in detail["rows"]] == [None, None, None]
    assert [r["name"] for r in detail["rows"]] == ["יום אפייה", None, None]
    assert [r["cancelled"] for r in detail["rows"]] == [False, False, False]


def test_a_booking_cancelled_since_is_shown_and_pays_nothing(db, sent):  # noqa: F811
    march, rows = sent
    rows[1].status, rows[1].voided_at = "voided", march.sent_at  # the same moment
    db.commit()
    shown = billing_report.statement_detail(db, march)["rows"]
    assert [(r["cancelled"], r["commission_agorot"]) for r in shown] == [
        (False, 1500),
        (True, 0),
        (False, 1500),
    ]


def test_a_month_that_owes_no_commission_shows_none(db, sent):  # noqa: F811
    march, _ = sent
    march.adjustment_agorot = -march.commission_agorot
    march.total_agorot = 0
    db.commit()
    shown = billing_report.statement_detail(db, march)["rows"]
    assert [r["commission_agorot"] for r in shown] == [0, 0, 0]
    assert billing_report.statement_detail(db, march)["open_reports"] == 0


# ---------- the business reports ----------


def test_what_can_be_reported_and_how_much_was_given_back(db, sent, owner):  # noqa: F811
    march, rows = sent
    producer = db.get(Producer, owner.producer_id)

    def say(row, refunded=None):
        billing_report.report_booking(
            db, producer, march, row.id, "החזרנו", refunded=refunded
        )

    with pytest.raises(ReportRefused, match="billing_report_refund_amount"):
        say(rows[0], refunded=0)
    say(rows[0], refunded=1)  # one agora is an amount too
    rows[1].status, rows[1].voided_at = "voided", utc_now()
    adjust(db, march, "refund", 0, billable_event_id=rows[2].id)
    with pytest.raises(ReportRefused, match="billing_report_no_booking"):
        say(rows[1])
    say(rows[2])  # money given back on it is not a report


@pytest.mark.parametrize(
    ("refunded", "about"), [(None, "הזמנה שלא התקיימה"), (500, "החזר ללקוח")]
)
def test_the_admin_is_told_what_the_report_is_about(  # noqa: PLR0913
    db,
    sent,  # noqa: F811
    owner,  # noqa: F811
    monkeypatch,
    refunded,
    about,
):
    monkeypatch.setattr("app.config.settings.admin_email", "boss@mehamakor.co.il")
    monkeypatch.setattr("app.config.settings.frontend_url", "https://site.test/")
    march, rows = sent
    producer = db.get(Producer, owner.producer_id)
    billing_report.report_booking(
        db, producer, march, rows[0].id, "סיבה", refunded=refunded
    )
    (told,) = db.query(EmailOutbox).filter(EmailOutbox.kind == "admin_digest")
    assert told.body == (
        f"משק הדגן: דיווח על {about}, מהסיכום של מרץ 2027. "
        "לתשובה: https://site.test/admin/billing"
    )


# ---------- the admin answers ----------


@pytest.mark.parametrize(
    ("accept", "refunded", "about", "result", "left"),
    [
        (
            True,
            20000,
            "על החזר ללקוח",
            "בדקנו, והעמלה מחושבת רק על הסכום שלא הוחזר.",
            "40 ₪",
        ),
        (
            True,
            None,
            "על הזמנה שלא התקיימה",
            "בדקנו, והורדנו את ההזמנה מהסכום לתשלום.",
            "10 ₪",
        ),
        (
            False,
            20000,
            "על החזר ללקוח",
            "בדקנו, וההזמנה נשארת בסכום לתשלום.",
            "50 ₪",
        ),
    ],
)
def test_the_owner_is_answered_in_the_words_that_fit(  # noqa: PLR0913
    db,
    sent,  # noqa: F811
    accept,
    refunded,
    about,
    result,
    left,
):
    march, rows = sent
    waiting = claim(db, march, rows[0], refunded=refunded)
    billing_report.answer_report(db, waiting.id, accept=accept, answer="בדקנו מולם")
    (told,) = db.query(EmailOutbox).filter(EmailOutbox.kind == "billing_report_answer")
    assert (told.to_email, told.subject) == (
        "owner@farm.co.il",
        "מהמקור: תשובה על הדיווח שלכם, מרץ 2027",
    )
    assert told.body.split("\n\n")[:4] == [
        "שלום משק הדגן,",
        f"קיבלנו את הדיווח {about}, מהסיכום של מרץ 2027. {result}",
        "התשובה שלנו: בדקנו מולם",
        f"סך הכול לתשלום על מרץ 2027: {left}",
    ]
    assert told.body.endswith("/he/producer/dashboard/billing\n\nצוות מהמקור")


@pytest.mark.parametrize("test_row", ["business", "owner"])
def test_a_test_business_gets_no_answer_by_email(db, sent, owner, test_row):  # noqa: F811
    march, rows = sent
    row = db.get(Producer, owner.producer_id) if test_row == "business" else owner
    row.is_test = True
    waiting = claim(db, march, rows[0])
    billing_report.answer_report(db, waiting.id, accept=False, answer="בדקנו")
    assert db.query(EmailOutbox).count() == 0


def test_only_a_report_that_exists_is_answered(db, sent):  # noqa: F811
    march, rows = sent
    objection = adjust(db, march, "objection", 0, status="open")
    for wrong in (uuid4(), objection.id):
        with pytest.raises(ReportRefused, match="^billing_report_not_found$"):
            billing_report.answer_report(db, wrong, accept=True, answer="בדקנו")


def test_a_report_of_a_page_that_is_gone_is_refused_by_name(db, sent):  # noqa: F811
    march, rows = sent
    waiting = claim(db, march, rows[0])
    march.producer_id = None
    db.commit()
    with pytest.raises(ReportRefused, match="^billing_statement_closed$"):
        billing_report.answer_report(db, waiting.id, accept=True, answer="בדקנו")


def test_a_business_that_leaves_has_only_its_own_open_reports_accepted(db, sent):  # noqa: F811
    march, rows = sent
    other = neighbour(db)
    run()
    theirs = statement(db, other)
    booked = db.query(BillableEvent).filter_by(producer_id=other.producer_id).one()
    mine, kept = claim(db, march, rows[0]), claim(db, theirs, booked)
    objection = adjust(db, march, "objection", 0, status="open")
    billing_report.accept_open(db, march, db.get(Producer, march.producer_id))
    db.commit()
    assert (mine.status, kept.status, objection.status) == ("accepted", "open", "open")


# ---------- the admin lowers a month ----------


def test_a_month_is_lowered_by_what_is_left_of_it_at_most(db, sent, monkeypatch):  # noqa: F811
    march, _ = sent
    locked = []
    lock = billing_account.lock_billing
    monkeypatch.setattr(
        billing_account,
        "lock_billing",
        lambda db, ref: (locked.append(ref), lock(db, ref)),
    )
    adjust(db, march, "refund", -2000)

    def lower(amount):
        billing_report.lower_statement(
            db, march.id, amount=amount, reason="הסכם", seen_total=5000
        )

    with pytest.raises(ReportRefused, match="billing_lower_too_much"):
        lower(3001)
    lower(3000)
    row = db.query(BillingAdjustment).filter_by(kind="manual").one()
    assert (row.producer_id, row.producer_ref) == (march.producer_id,) * 2
    assert (row.amount_agorot, row.reason) == (-3000, "הסכם")
    assert set(locked) == {march.producer_ref}


def test_a_month_that_does_not_exist_is_refused(db):
    with pytest.raises(ReportRefused, match="billing_statement_closed"):
        billing_report.lower_statement(
            db, uuid4(), amount=1, reason="הסכם", seen_total=1
        )


# ---------- an objection to a bill ----------


@pytest.fixture
def objected(db, owner, today):  # noqa: F811
    close_march(db, owner, today)
    send_bill(db, owner)
    march = statement(db, owner)
    today(DUE_ON)
    row = billing_objection.object_to_bill(db, march, "לא הסכמנו לסכום")
    db.commit()
    return march, row


def test_an_objection_is_kept_under_its_own_business(db, objected):
    march, row = objected
    assert (row.producer_id, row.producer_ref) == (march.producer_id,) * 2


def test_an_objection_is_answered_in_writing_and_lowers_what_is_left(
    db, objected, monkeypatch
):
    march, row = objected
    locked = []
    lock = billing_account.lock_billing
    monkeypatch.setattr(
        billing_account,
        "lock_billing",
        lambda db, ref: (locked.append(ref), lock(db, ref)),
    )
    billing_account.credit(db, adjust(db, march, "refund", -2000))
    db.commit()

    def reply(lower_by):
        billing_objection.answer_objection(
            db, row, answer="צודקים", lower_by=lower_by, about_no_booking=True
        )

    with pytest.raises(
        billing_objection.ObjectionRefused, match="billing_objection_answer"
    ):
        reply(march.total_agorot - 1999)
    reply(1000)
    db.commit()
    assert (row.status, row.answer, row.amount_agorot) == ("accepted", "צודקים", -1000)
    assert set(locked) == {march.producer_ref}


def test_an_objection_with_nothing_to_lower_is_refused_in_writing(db, objected):
    march, row = objected
    before = march.total_agorot
    billing_objection.answer_objection(db, row, answer="הסכום נכון")
    db.commit()
    assert (row.status, row.answer, march.total_agorot) == (
        "rejected",
        "הסכום נכון",
        before,
    )


def test_a_booking_that_paid_nothing_lowers_nothing_when_taken_off(db, owner, objected):  # noqa: F811
    """The objection was right about the booking, so it is accepted at 0."""
    march, row = objected
    free = book(db, owner, 0, hour=5)
    before = march.total_agorot
    billing_objection.answer_objection(db, row, answer="צודקים", booking=free)
    db.commit()
    assert (row.status, row.amount_agorot, march.total_agorot) == (
        "accepted",
        0,
        before,
    )
    assert db.query(BillingAccountEntry).filter_by(kind="credit").count() == 0
