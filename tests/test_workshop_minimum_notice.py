"""MEH-4467 — a workshop's page says «נפתחת ב-N נרשמים לפחות». Two evenings
before a day that has fewer, the business gets one email and decides.

Each test counts min_participants against what the page counts: the people who
signed up on the site and the number the business added itself.
"""

from datetime import date, time, timedelta

import pytest

import app.services.registration_emails as emails
import app.services.registration_reminders as mod
from app.models.models import Registration
from app.services.email_dates import in_sentence_he
from app.utils.clock import israel_today
from tests.test_meh3227_delist_cascade import _business, _experience, _signup

AT = time(18, 0)


@pytest.fixture
def mails(monkeypatch):
    out = []
    monkeypatch.setattr(
        emails,
        "send_email",
        lambda to, subject, body, **kw: out.append((to, subject, body, kw)),
    )
    return out


def _workshop(db, *, business="approved", days=2, minimum=4, **kw):
    _, owner = _business(db, status=business)
    kw.setdefault("event_time", AT)
    return owner, _experience(db, owner, days=days, min_participants=minimum, **kw)


def _session(day, at="18:00", off_site=0):
    return {"date": day.isoformat(), "time": at, "participants_count": off_site}


def test_below_the_minimum_tells_the_business_once(db, mails):
    owner, ex = _workshop(db)
    _signup(db, ex, "a@example.com")
    _signup(db, ex, "b@example.com")
    assert mod.send_minimum_notices(db) == 1
    [(to, subject, body, kw)] = mails
    day = in_sentence_he(israel_today() + timedelta(days=2), AT)
    assert to == owner.email
    # Word for word what Sapir approved on 29/12/2026.
    assert subject == "\"סדנת בישול טבעוני\": עוד לא הגעתם למינימום"
    assert body.startswith(
        f"שלום,\nהסדנה \"סדנת בישול טבעוני\" מתקיימת {day}. "
        "נרשמו 2, והמינימום שקבעתם הוא 4.\n\n"
        "אם היא מתקיימת בכל זאת, אין צורך לעשות דבר. אם לא, אפשר לבטל אותה "
        "בלוח הבקרה, ונשלח מייל למי שנרשמו באתר.\n\n"
    )
    assert body.endswith("צוות מהמקור")
    assert "/producer/dashboard/experiences" in kw["html"]
    assert kw["kind"] == "workshop_below_minimum"
    # A second run the same evening sends nothing.
    assert mod.send_minimum_notices(db) == 0
    assert len(mails) == 1


def test_the_day_reads_as_approved():
    day = date(2027, 1, 5)
    assert in_sentence_he(day, AT) == "ביום שלישי, 5 בינואר, בשעה 18:00"
    assert in_sentence_he(day, None) == "ביום שלישי, 5 בינואר"


@pytest.mark.parametrize("off_site, told", [(1, 1), (2, 0)])
def test_people_counted_off_the_site_count(db, mails, off_site, told):
    _, ex = _workshop(db)
    ex.participants_count = off_site
    reg = _signup(db, ex, "a@example.com")
    reg.party_size = 2
    db.commit()
    assert mod.send_minimum_notices(db) == told


def test_a_cancelled_or_waiting_person_does_not_count(db, mails):
    _, ex = _workshop(db, minimum=2)
    _signup(db, ex, "in@example.com")
    _signup(db, ex, "out@example.com").status = "cancelled"
    _signup(db, ex, "wait@example.com").status = "waitlisted"
    db.commit()
    assert mod.send_minimum_notices(db) == 1
    assert "נרשמו 1," in mails[0][2]


@pytest.mark.parametrize(
    "over",
    [
        {"days": 1},
        {"days": 3},
        {"minimum": 1},
        {"minimum": None},
        {"business": "suspended"},
        {"is_recurring": True},  # no dates listed: no one day to speak of
    ],
    ids=["tomorrow", "in-3-days", "min-1", "no-min", "business-off", "no-dates"],
)
def test_who_is_not_written_to(db, mails, over):
    _workshop(db, **over)
    assert mod.send_minimum_notices(db) == 0
    assert mails == []


@pytest.mark.parametrize(
    "field, value",
    [
        ("is_active", False),
        ("status", "rejected"),
        ("status", "pending"),  # never on the site: nobody was promised
        ("registration_method", "whatsapp"),  # the site cannot count them
    ],
)
def test_a_workshop_not_open_on_the_site_is_left_alone(db, mails, field, value):
    _, ex = _workshop(db)
    setattr(ex, field, value)
    db.commit()
    assert mod.send_minimum_notices(db) == 0


def test_the_stamp_does_not_look_like_an_edit(db, mails):
    """An admin's approve is refused when updated_at moved since the list."""
    _, ex = _workshop(db)
    before = ex.updated_at
    assert mod.send_minimum_notices(db) == 1
    db.refresh(ex)
    assert ex.min_notice_for is not None and ex.updated_at == before


def test_an_edit_in_review_does_not_hide_people_who_signed_up(db, mails):
    _, ex = _workshop(db)
    _signup(db, ex, "a@example.com")
    ex.status = "pending"
    db.commit()
    assert mod.send_minimum_notices(db) == 1


def test_each_date_of_a_recurring_workshop_is_counted_alone(db, mails):
    day = israel_today() + timedelta(days=2)
    _, ex = _workshop(
        db,
        days=30,
        minimum=2,
        is_recurring=True,
        sessions=[
            _session(day, "10:00", off_site=2),
            _session(day, "18:00", off_site=1),
            _session(day + timedelta(days=7)),
        ],
    )
    # Two people on another date do not help this one.
    for n in range(2):
        reg = _signup(db, ex, f"later{n}@example.com")
        reg.session_date, reg.session_time = day + timedelta(days=7), AT
    db.commit()
    assert mod.send_minimum_notices(db) == 1
    assert "בשעה 18:00" in mails[0][2] and "נרשמו 1," in mails[0][2]
    # «ביטול» in the list calls off every date, so the button opens the dates.
    assert f"/producer/dashboard/experiences/{ex.id}/edit" in mails[0][3]["html"]
    # The last place is taken on the site.
    reg = _signup(db, ex, "now@example.com")
    reg.session_date, reg.session_time = day, AT
    ex.min_notice_for = None
    db.commit()
    assert mod.send_minimum_notices(db) == 0


def test_a_course_is_told_before_its_first_meeting(db, mails):
    first = israel_today() + timedelta(days=2)
    meetings = [
        {"date": (first + timedelta(days=7 * n)).isoformat(), "time": "18:00"}
        for n in range(3)
    ]
    _workshop(db, course_meetings=meetings)
    assert mod.send_minimum_notices(db) == 1


def test_a_workshop_put_off_is_told_about_its_new_day(db, mails):
    _, ex = _workshop(db)
    assert mod.send_minimum_notices(db) == 1
    ex.event_date = israel_today() + timedelta(days=9)
    db.commit()
    assert mod.send_minimum_notices(db) == 0
    a_week_on = israel_today() + timedelta(days=7)
    assert mod.send_minimum_notices(db, today=a_week_on) == 1
    assert len(mails) == 2


def test_nothing_is_cancelled_by_the_site(db, mails):
    _, ex = _workshop(db)
    reg = _signup(db, ex, "a@example.com")
    mod.send_minimum_notices(db)
    db.expire_all()
    assert ex.is_active is True
    assert db.get(Registration, reg.id).status == "registered"


def test_failed_reminders_do_not_stop_the_notices(db, mails, monkeypatch):
    _workshop(db)

    def boom(_db):
        raise RuntimeError("reminders are down")

    monkeypatch.setattr(mod, "is_evening_run", lambda *a, **k: True)
    monkeypatch.setattr(mod, "send_registration_reminders", boom)
    monkeypatch.setattr("app.database.SessionLocal", lambda: db)
    monkeypatch.setattr(db, "close", lambda: None)
    mod.run_registration_reminder_job()
    assert len(mails) == 1
