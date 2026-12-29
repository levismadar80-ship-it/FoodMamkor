"""MEH-4467 (Fable's check of the emails, 24/12/2026): what a customer email
has to say so she knows where to go next, when a block ends, and what changed."""

from datetime import date, time, timedelta, timezone
from types import SimpleNamespace

import pytest

import app.services.group_buy_notifications as notes
import app.services.registration_emails as reg_mail
from app.services import group_buy_no_show, rescue_no_show
from app.services.booking_cancellations import _meeting_changes
from app.services.email_dates import day_he, day_time_he
from app.services.email_layout import text_to_html
from app.services.registration_emails import RegistrantEmail, linked_name
from app.utils.clock import utc_now
from conftest import auth_header, make_user
from test_meh3610_group_buy_bag_parity import _branch, _make_group_buy, _producer_user


def test_one_form_for_a_day():
    assert day_he(date(2027, 1, 8)) == "יום שישי, 08.01.2027"
    assert day_he(date(2027, 1, 9)) == "יום שבת, 09.01.2027"
    assert day_he(None) == ""
    assert day_time_he(date(2027, 1, 8), time(10)) == "יום שישי, 08.01.2027, 10:00"
    assert day_time_he(date(2027, 1, 8), None) == "יום שישי, 08.01.2027"


def test_the_business_name_is_a_link_and_everything_is_escaped():
    html = linked_name("פנו אל <משק>.", "<משק>", "https://x.example/p?a=1&b=2")
    assert 'href="https://x.example/p?a=1&amp;b=2"' in html
    assert "&lt;משק&gt;</a>." in html and "<משק>" not in html
    # No page, no name, or a name the sentence does not have: plain text.
    for name, url in (
        ("משק", ""),
        ("", "https://x.example"),
        ("אחר", "https://x.example"),
    ):
        assert linked_name("פנו אל משק.", name, url) == "פנו אל משק."


def _m(day, at="10:00"):
    return {"date": day, "time": at}


@pytest.mark.parametrize(
    ("old", "new", "lines", "dropped"),
    [
        (
            [_m("2027-01-08"), _m("2027-01-15")],
            [_m("2027-01-08"), _m("2027-01-17", "18:00")],
            (
                "יום שישי, 08.01.2027, 10:00",
                "יום ראשון, 17.01.2027, 18:00 (במקום יום שישי, 15.01.2027, 10:00)",
            ),
            (),
        ),
        (
            [_m("2027-01-08")],
            [_m("2027-01-08"), _m("2027-01-15")],
            (
                "יום שישי, 08.01.2027, 10:00",
                "יום שישי, 15.01.2027, 10:00 (מפגש חדש)",
            ),
            (),
        ),
        (
            [_m("2027-01-08"), _m("2027-01-15")],
            [_m("2027-01-08")],
            ("יום שישי, 08.01.2027, 10:00",),
            ("יום שישי, 15.01.2027, 10:00",),
        ),
    ],
    ids=["replaced", "added", "dropped"],
)
def test_a_changed_course_says_which_meeting_changed(old, new, lines, dropped):
    assert _meeting_changes(old, new, "he") == (lines, dropped)


def test_a_moved_event_names_the_old_time_too(monkeypatch):
    sent = {}
    monkeypatch.setattr(
        reg_mail,
        "send_email",
        lambda to, subject, body, **kw: sent.update(body=body, **kw),
    )
    base = dict(
        title="יום פתוח",
        date_text="יום שישי, 08.01.2027",
        time_text="10:00",
        place="גדרה",
        host_name="משק",
        cancel_url="https://x.example/c",
        item_url="https://x.example/events/1",
    )
    reg_mail.send_registrant_moved(
        "a@example.com", RegistrantEmail(**base, was="יום שבת, 02.01.2027, 09:00")
    )
    line = "יום שישי, 08.01.2027, 10:00 (במקום יום שבת, 02.01.2027, 09:00)"
    assert line in sent["body"] and line in sent["html"]
    reg_mail.send_registrant_moved("a@example.com", RegistrantEmail(**base))
    assert "במקום" not in sent["body"] + sent["html"]


def test_a_new_pickup_time_sent_with_a_new_branch_names_the_new_branch(
    client, db, monkeypatch
):
    """One save changes both: the mail must not send her to the old address."""
    from app.routers import group_buy_capacity

    calls = []
    monkeypatch.setattr(
        group_buy_capacity, "send_pickup_changed", lambda *a, **kw: calls.append(kw)
    )
    producer, owner = _producer_user(db, email="p4467a@example.com")
    old, new = _branch(db, producer), _branch(db, producer)
    old.label, new.label = "הסניף הישן", "הסניף החדש"
    gb = _make_group_buy(db, producer)
    gb.pickup_location_id, gb.pickup_note = old.id, "מהסניף"
    db.commit()
    buyer = make_user(db, email="b4467a@example.com")
    joined = client.post(
        f"/group-buys/{gb.id}/commit", json={"quantity": 1}, headers=auth_header(buyer)
    )
    assert joined.status_code == 201, joined.text
    res = client.patch(
        f"/group-buys/{gb.id}/settings",
        json={
            "pickup_starts_at": "2099-12-05T07:00:00Z",
            "pickup_ends_at": "2099-12-05T11:00:00Z",
            "pickup_location_id": str(new.id),
        },
        headers=auth_header(owner),
    )
    assert res.status_code == 200, res.text
    assert len(calls) == 1 and "הסניף החדש" in calls[0]["place"]["he"]
    assert "הסניף הישן" not in calls[0]["place"]


def test_a_cancelled_group_leads_to_the_business_and_to_other_groups(monkeypatch):
    sent = []
    monkeypatch.setattr(
        notes, "_send_email", lambda to, subject, body, **kw: sent.append(body)
    )
    notes.send_cancelled_notifications(
        ["a@example.com"], "קמח", "טחנה", "g-1", producer_id="p-1"
    )
    notes.send_cancelled_notifications(
        ["a@example.com"], "קמח", "טחנה", "g-1", delisted=True, producer_id="p-1"
    )
    assert "לדף של טחנה: " in sent[0] and "/producer/p-1" in sent[0]
    # A delisted business has no page to send her to.
    assert "/producer/" not in sent[1]
    assert all(b.count("לקבוצות רכישה פתוחות: ") == 1 for b in sent)


def test_a_group_block_says_from_which_day_joining_is_open(monkeypatch):
    now = utc_now()
    marks = [(now - timedelta(days=20),), (now - timedelta(days=3),)]
    monkeypatch.setattr(group_buy_no_show, "_counting_marks", lambda *a: marks)
    # Two block her; the older one leaves the window first.
    day = group_buy_no_show.join_block_ends_on(None, "u")
    leaves = marks[0][0] + timedelta(days=group_buy_no_show.NO_SHOW_WINDOW_DAYS)
    aware = leaves if leaves.tzinfo else leaves.replace(tzinfo=timezone.utc)
    assert day == aware.astimezone(group_buy_no_show.ISRAEL_TZ).date() + timedelta(
        days=1
    )
    monkeypatch.setattr(group_buy_no_show, "_counting_marks", lambda *a: marks[:1])
    assert group_buy_no_show.join_block_ends_on(None, "u") is None


def test_a_bag_block_says_from_which_day_saving_is_open(monkeypatch):
    now = utc_now()
    ends = [now - timedelta(days=20), now - timedelta(days=3)]
    monkeypatch.setattr(rescue_no_show, "_order_ends", lambda *a: ends[:1])
    monkeypatch.setattr(rescue_no_show, "_tombstone_ends", lambda *a: ends[1:])
    user = SimpleNamespace(id="u", rescue_block_cleared_at=None)
    day = rescue_no_show.block_ends_on(None, user)
    leaves = ends[0] + timedelta(days=30)
    aware = leaves if leaves.tzinfo else leaves.replace(tzinfo=timezone.utc)
    assert day == aware.astimezone(group_buy_no_show.ISRAEL_TZ).date() + timedelta(
        days=1
    )
    monkeypatch.setattr(rescue_no_show, "_tombstone_ends", lambda *a: [])
    assert rescue_no_show.block_ends_on(None, user) is None


def test_the_last_block_leaves_one_gap_above_the_edge():
    """A button that ends the email had 44px under it, 24 in the others."""
    html = text_to_html(
        "נושא", "שלום,\n\nלדף הקבוצה: https://x.example/p\n\nצוות מהמקור"
    )
    assert "padding:8px 22px 2px;" in html
    assert html.count("margin:0 0 14px;") == 1  # the greeting, not the last block


@pytest.mark.parametrize(
    ("kind", "status", "slug", "path"),
    [
        ("producer", "approved", "meshek", "/producer/p-1"),
        ("producer", "suspended", "meshek", ""),
        ("organizer", "approved", "shuk", "/organizers/shuk"),
        ("organizer", "approved", None, ""),
    ],
)
def test_the_host_link_never_leads_to_a_page_that_is_not_there(
    kind, status, slug, path
):
    """/producer/{id} answers 404 for an organizer and for a business off the site."""
    from app.config import settings
    from app.services.booking_cancellations import _host_url

    host = SimpleNamespace(id="p-1", kind=kind, status=status, slug=slug, is_test=False)
    item = SimpleNamespace(host=SimpleNamespace(producer=host))
    assert _host_url(item, settings.frontend_url) == (settings.frontend_url + path if path else "")
    assert _host_url(SimpleNamespace(host=None), "") == ""


def test_the_two_waiting_list_mails_have_a_button_and_a_quiet_way_out():
    from uuid import uuid4

    from app.services import delivery_waitlist
    from app.services.experience_interest import DateOpenedEmail, compose_date_opened

    producer, entry = uuid4(), uuid4()
    subject, body, html = delivery_waitlist._email_copy(
        "משק <א>", "גדרה", producer, entry
    )
    assert subject == "המשלוחים של משק <א> מגיעים עכשיו גם לגדרה"
    assert str(producer) in html
    assert delivery_waitlist._unsubscribe_url(entry, "he") in html
    assert "משק &lt;א&gt;" in html and "משק <א>" not in html
    assert "\nלהסרה מהעדכונים: " in body

    mail = compose_date_opened(
        DateOpenedEmail(
            title="לחם",
            host_name="משק",
            date_text="יום שישי, 08.01.2027",
            item_url="https://x.example/experiences/1",
            remove_url="https://x.example/off",
        )
    )
    assert "https://x.example/experiences/1" in mail.html
    assert ">להסרה מהעדכונים</a>" in mail.html
    assert "\nלהסרה מהעדכונים: https://x.example/off" in mail.body
