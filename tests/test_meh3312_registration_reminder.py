"""MEH-3312 — the evening before, each on-site registrant gets one reminder.

The clock is passed in (`today=`), never read from the runner (testing.md,
MEH-2290): "tomorrow" is an Israel date.
"""

from datetime import date, datetime, time, timedelta

import pytest

import app.services.registration_reminders as mod
from app.models.models import Registration
from app.utils.clock import ISRAEL_TZ
from tests.test_meh3227_delist_cascade import _business, _event, _experience, _signup

TODAY = date(2026, 11, 16)
TOMORROW = TODAY + timedelta(days=1)


@pytest.fixture
def sent(monkeypatch):
    calls = []
    monkeypatch.setattr(
        mod,
        "send_registration_reminder",
        lambda to, m, test_cause=False: calls.append((to, m, test_cause)),
    )
    return calls


def _on(db, item, when):
    item.event_date = when
    db.commit()
    return item


def test_tomorrows_event_reminds_each_registrant_once(db, sent):
    producer, _ = _business(db)
    ev = _on(db, _event(db, producer, event_time=time(10, 0)), TOMORROW)
    _signup(db, ev, "a@example.com")
    _signup(db, ev, "b@example.com")
    assert mod.send_registration_reminders(db, today=TODAY) == 2
    assert sorted(to for to, _, _ in sent) == ["a@example.com", "b@example.com"]
    m = sent[0][1]
    assert m.date_text == "יום שלישי, 17.11.2026" and m.time_text == "10:00"
    assert m.cancel_url.endswith("/registration/tok-" + sent[0][0])
    # a second run the same evening sends nothing
    assert mod.send_registration_reminders(db, today=TODAY) == 0
    assert len(sent) == 2


def test_the_day_after_tomorrow_and_today_send_nothing(db, sent):
    producer, _ = _business(db)
    _signup(
        db, _on(db, _event(db, producer), TOMORROW + timedelta(days=1)), "a@example.com"
    )
    _signup(db, _on(db, _event(db, producer), TODAY), "b@example.com")
    assert mod.send_registration_reminders(db, today=TODAY) == 0


def test_cancelled_signup_or_cancelled_event_is_skipped(db, sent):
    producer, _ = _business(db)
    ev = _on(db, _event(db, producer), TOMORROW)
    gone = _signup(db, ev, "gone@example.com")
    gone.status = "cancelled"
    off = _on(db, _event(db, producer), TOMORROW)
    _signup(db, off, "off@example.com")
    off.is_active = False
    db.commit()
    assert mod.send_registration_reminders(db, today=TODAY) == 0


def test_one_off_workshop_is_reminded_recurring_is_not(db, sent):
    _, owner = _business(db)
    once = _on(db, _experience(db, owner), TOMORROW)
    _signup(db, once, "once@example.com")
    weekly = _on(db, _experience(db, owner, is_recurring=True), TOMORROW)
    _signup(db, weekly, "weekly@example.com")
    assert mod.send_registration_reminders(db, today=TODAY) == 1
    assert [to for to, _, _ in sent] == ["once@example.com"]
    assert (
        sent[0][1].place == "בנימינה-גבעת עדה"
    )  # the official name; a home address stays private


def test_rejected_or_inactive_workshop_is_skipped(db, sent):
    _, owner = _business(db)
    rejected = _on(db, _experience(db, owner), TOMORROW)
    rejected.status = "rejected"
    _signup(db, rejected, "rejected@example.com")
    off = _on(db, _experience(db, owner), TOMORROW)
    off.is_active = False
    _signup(db, off, "off@example.com")
    db.commit()
    assert mod.send_registration_reminders(db, today=TODAY) == 0
    assert sent == []


@pytest.mark.parametrize("status", ["pending", "changes_requested"])
def test_a_workshop_whose_edit_waits_for_review_still_reminds(db, sent, status):
    """MEH-4467 (24): an edit in review hides the page, not the day. Its
    sign-ups were made while it was public, and the workshop happens."""
    _, owner = _business(db)
    ex = _on(db, _experience(db, owner), TOMORROW)
    _signup(db, ex, "a@example.com")
    ex.status = status
    db.commit()
    assert mod.send_registration_reminders(db, today=TODAY) == 1
    assert [to for to, *_ in sent] == ["a@example.com"]


def test_a_test_business_mails_the_test_sink(db, sent):
    producer, _ = _business(db)
    producer.is_test = True
    db.commit()
    _signup(db, _on(db, _event(db, producer), TOMORROW), "a@example.com")
    mod.send_registration_reminders(db, today=TODAY)
    assert [tc for _, _, tc in sent] == [True]


def test_one_failing_row_does_not_drop_the_rest(db, monkeypatch):
    producer, _ = _business(db)
    ev = _on(db, _event(db, producer), TOMORROW)
    _signup(db, ev, "a@example.com")
    _signup(db, ev, "b@example.com")
    got = []

    def flaky(to, m, test_cause=False):
        if not got:
            got.append("boom")
            raise RuntimeError("render failed")
        got.append(to)

    monkeypatch.setattr(mod, "send_registration_reminder", flaky)
    assert mod.send_registration_reminders(db, today=TODAY) == 1
    assert len(got) == 2


def test_rows_are_stamped(db, sent):
    producer, _ = _business(db)
    ev = _on(db, _event(db, producer), TOMORROW)
    reg = _signup(db, ev, "a@example.com")
    mod.send_registration_reminders(db, today=TODAY)
    db.expire_all()
    assert db.get(Registration, reg.id).reminder_sent_at is not None


@pytest.mark.parametrize("kind", ["event", "workshop"])
def test_an_item_put_off_after_its_reminder_is_reminded_for_the_new_date(
    db, sent, kind
):
    """MEH-4467: the stamp says «a reminder went out», not for which date."""
    producer, owner = _business(db)
    item = _event(db, producer) if kind == "event" else _experience(db, owner)
    reg = _signup(db, _on(db, item, TODAY), "a@example.com")
    # Last evening's run told her about today; this morning it moved a day.
    reg.reminder_sent_at = datetime.combine(
        TODAY - timedelta(days=1), time(17), tzinfo=ISRAEL_TZ
    )
    _on(db, item, TOMORROW)
    assert mod.send_registration_reminders(db, today=TODAY) == 1
    assert sent[0][1].date_text == "יום שלישי, 17.11.2026"
    # Once for the new date too.
    assert mod.send_registration_reminders(db, today=TODAY) == 0


def test_reminder_copy(monkeypatch):
    from app.services import registration_emails as re_mod
    from app.services.registration_emails import RegistrantEmail

    out = []
    monkeypatch.setattr(re_mod, "send_email", lambda *a, **k: out.append(a))
    re_mod.send_registration_reminder(
        "a@example.com",
        RegistrantEmail(
            title="יום פתוח",
            date_text="17.11.2026",
            time_text="10:00",
            place="חדרה",
            host_name="מאפיית הגליל",
            cancel_url="https://mehamakor.co.il/registration/t",
        ),
    )
    _to, subject, body = out[0][:3]
    assert subject == "תזכורת: \"יום פתוח\" מחר"
    assert "מחכים לכם מחר ב\"יום פתוח\"." in body
    assert "מתי: 17.11.2026, 10:00" in body
    assert "לבטל" not in body  # MEH-4337: no invitation, only the link
    assert "ביטול ההרשמה: https://mehamakor.co.il/registration/t" in body
