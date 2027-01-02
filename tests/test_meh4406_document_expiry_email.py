"""MEH-4406 — the owner is told by the site itself that her licence or
kashrut certificate runs out: 30 and 7 days before, by email, once a day.

Sapir 14/12: «כל דבר שאני צריכה לזכור או לעשות ידנית זה לא טוב». Before
this, the reminder ran only when an admin pressed a button.
"""

from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

from app.models.email_outbox import EmailOutbox
from app.services import document_expiry_email as expiry
from app.utils.clock import ISRAEL_TZ
from tests.conftest import make_producer, make_user

# Monday 14/12/2026 09:00 Israel = 07:00 UTC (winter, +2).
MON_9 = datetime(2026, 12, 14, 7, 0)
TODAY = date(2026, 12, 14)


def _naive_utc(day: date, hour: int) -> datetime:
    local = datetime(day.year, day.month, day.day, hour, tzinfo=ISRAEL_TZ)
    return local.astimezone(timezone.utc).replace(tzinfo=None)


def _biz(licence=None, kashrut=None, verified=True, kashrut_verified=True):
    return SimpleNamespace(
        license_expires_at=licence,
        kashrut_expires_at=kashrut,
        verified_at=TODAY if verified else None,
        kashrut_verified_at=MON_9 if kashrut_verified else None,
    )


def test_a_document_is_due_30_and_7_days_before_only():
    for days, due in [(30, True), (7, True), (29, False), (8, False), (0, False), (31, False)]:
        got = expiry.due_documents(_biz(licence=TODAY + timedelta(days=days)), TODAY)
        assert bool(got) is due, days


def test_kashrut_reads_the_israel_date_and_needs_an_active_badge():
    # 23:30 Israel on day +7 is 21:30 UTC the same day; still day +7.
    late = _naive_utc(TODAY + timedelta(days=7), 23)
    assert expiry.due_documents(_biz(kashrut=late), TODAY) == [
        ("kashrut", TODAY + timedelta(days=7))
    ]
    assert expiry.due_documents(_biz(kashrut=late, kashrut_verified=False), TODAY) == []


def test_an_unchecked_licence_gets_no_email_about_a_badge_it_does_not_have():
    # «התג «מאומת» יורד» would be untrue for a business that was never verified.
    soon = TODAY + timedelta(days=7)
    assert expiry.due_documents(_biz(licence=soon, verified=False), TODAY) == []


def test_a_reminder_due_on_shabbat_goes_out_on_sunday_not_never():
    friday, saturday, sunday = date(2026, 12, 18), date(2026, 12, 19), date(2026, 12, 20)
    on_saturday = saturday + timedelta(days=7)
    # Friday covers only Friday's target; Sunday covers Saturday's and its own.
    assert expiry.due_documents(_biz(licence=on_saturday), friday) == []
    assert expiry.due_documents(_biz(licence=on_saturday), sunday) == [("license", on_saturday)]
    assert expiry.due_documents(_biz(licence=sunday + timedelta(days=7)), sunday)
    # The 30-day one the same way, and nothing twice.
    thirty = saturday + timedelta(days=30)
    assert expiry.due_documents(_biz(licence=thirty), sunday) == [("license", thirty)]
    assert expiry.due_documents(_biz(licence=thirty), sunday + timedelta(days=1)) == []


def test_after_a_festival_the_next_sending_day_covers_every_skipped_day():
    # Rosh Hashana 2026: Sat 12/9 and Sun 13/9 are both rest days.
    monday = date(2026, 9, 14)
    assert expiry.previous_sending_day(monday) == date(2026, 9, 11)
    for skipped in (date(2026, 9, 12), date(2026, 9, 13), monday):
        assert expiry.due_documents(_biz(licence=skipped + timedelta(days=7)), monday)


def test_the_email_names_the_document_the_date_and_the_card():
    subject, body = expiry.build_expiry_email("license", "מאפיית הגבעה", date(2027, 1, 13))
    assert subject == "רישיון העסק של מאפיית הגבעה בתוקף עד 13.01.2027"
    assert "התג \"מאומת\" יורד מהחנות שלכם מעצמו" in body
    assert body.rstrip().endswith("צוות מהמקור")
    assert "/he/producer/dashboard/edit#license" in body
    _, kashrut = expiry.build_expiry_email("kashrut", "מאפיית הגבעה", date(2027, 1, 13))
    assert "תג הכשרות" in kashrut and "edit#kashrut" in kashrut
    assert "!" not in body + kashrut


def test_a_run_outside_9_or_on_a_rest_day_does_nothing(db):
    assert expiry.send_document_expiry_emails(db, now=MON_9 + timedelta(hours=1)) == 0
    saturday_9 = _naive_utc(date(2026, 12, 19), 9)
    assert expiry.send_document_expiry_emails(db, now=saturday_9) == 0
    yom_kippur_9 = _naive_utc(date(2026, 9, 21), 9)
    assert expiry.send_document_expiry_emails(db, now=yom_kippur_9) == 0


def _owned(db, name, **fields):
    producer = make_producer(db, name=name)
    for key, value in fields.items():
        setattr(producer, key, value)
    owner = make_user(db, email=f"{name}@example.com", role="producer")
    owner.producer_id = producer.id
    db.commit()
    return producer, owner


def test_the_run_emails_each_due_owner_once_a_day(db):
    _owned(db, "due30", license_expires_at=TODAY + timedelta(days=30), verified_at=TODAY)
    _owned(
        db,
        "due7k",
        kashrut_expires_at=_naive_utc(TODAY + timedelta(days=7), 12),
        kashrut_verified_at=MON_9,
    )
    _owned(db, "notdue", license_expires_at=TODAY + timedelta(days=20), verified_at=TODAY)
    _owned(db, "unverified", license_expires_at=TODAY + timedelta(days=30))

    assert expiry.send_document_expiry_emails(db, now=MON_9) == 2
    rows = db.query(EmailOutbox).filter(EmailOutbox.kind == expiry.KIND).all()
    assert sorted(r.to_email for r in rows) == ["due30@example.com", "due7k@example.com"]

    # A second run the same day (another replica, a restart) sends nothing.
    assert expiry.send_document_expiry_emails(db, now=MON_9 + timedelta(minutes=5)) == 0
    assert db.query(EmailOutbox).filter(EmailOutbox.kind == expiry.KIND).count() == 2


def _last_email_on(db, day: date):
    """An earlier run's email of this kind, queued at 09:00 on `day`."""
    from app.services.email_outbox import enqueue_email

    enqueue_email(db, expiry.KIND, "earlier@example.com", "s", "b")
    db.flush()
    db.query(EmailOutbox).filter(EmailOutbox.kind == expiry.KIND).update(
        {"created_at": _naive_utc(day, 9)}
    )
    db.commit()


def test_a_missed_sending_day_is_covered_by_the_next_run(db):
    # Review of #6530: the job did not run on Thursday 10/12 (a deploy at
    # 09:00); the last email went out on Wednesday. Monday's run covers
    # Thursday's 30-day mark instead of dropping it.
    thursday = date(2026, 12, 10)
    _last_email_on(db, date(2026, 12, 9))
    _owned(
        db,
        "missed",
        license_expires_at=thursday + timedelta(days=30),
        verified_at=TODAY,
    )
    assert expiry.catch_up_since(db, TODAY) == date(2026, 12, 9)
    assert expiry.send_document_expiry_emails(db, now=MON_9) == 1


def test_a_day_that_already_sent_is_not_sent_again(db):
    # Thursday's run did send (its email is in the outbox), so Monday covers
    # only the days after the previous sending day.
    thursday = date(2026, 12, 10)
    _last_email_on(db, date(2026, 12, 13))
    _owned(
        db,
        "sentthursday",
        license_expires_at=thursday + timedelta(days=30),
        verified_at=TODAY,
    )
    assert expiry.catch_up_since(db, TODAY) == date(2026, 12, 13)
    assert expiry.send_document_expiry_emails(db, now=MON_9) == 0
