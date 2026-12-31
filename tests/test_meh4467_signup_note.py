"""MEH-4467 (Sapir 30/12/2026) — «הערה לבית העסק, לא חובה» in the sign-up for
an event, a workshop and a group buy. Only the business reads it: its list and
its email. The visitor's answer, the public item and the AI apps never hold it.
A customer who joined a group buy, signed in, also sees her own note.
"""

from datetime import timedelta

import pytest

from app.limits import SIGNUP_NOTE_MAX
from app.models.models import GroupBuyCommit, Registration
from app.services import experience_interest as interest
from app.services.registration_emails import (
    OwnerNewEmail,
    compose_owner_new_registration,
)
from app.schemas.schemas import RegistrationCreate
from app.services.registrations import add_missing_note
from app.services.retention_messages import purge_messages
from app.utils.clock import israel_today, utc_now
from conftest import auth_header, make_user
from test_group_buys_api import _make_group_buy, _producer_user
from test_meh2763_registrations import _event, _experience, _owner, sent  # noqa: F401

# ruff: noqa: F811 — `sent` is injected by name.

NOTE = "אלרגיה לאגוזים, ובא איתנו ילד"
WHO = {"name": "נועה כהן", "phone": "050-1234567", "email": "noa@example.com"}


@pytest.mark.parametrize("kind", ["events", "experiences"])
def test_the_business_reads_the_note_and_the_page_does_not(client, db, sent, kind):
    owner = _owner(db)
    item = (_event if kind == "events" else _experience)(db, owner)
    url = f"/{kind}/{item.id}/registrations"
    r = client.post(url, json={**WHO, "note": f"  <b>{NOTE}</b> "})
    assert r.status_code == 201, r.text
    assert "אלרגיה" not in r.text
    rows = client.get(url, headers=auth_header(owner)).json()
    assert [row["note"] for row in rows] == [NOTE]
    assert [m.note for k, _, m in sent if k == "owner_new"] == [NOTE]
    assert "אלרגיה" not in client.get(f"/{kind}/{item.id}").text
    assert client.get(url).status_code == 401
    assert client.get(url, headers=auth_header(make_user(db))).status_code in (403, 404)


def test_nothing_written_is_null_and_too_long_is_refused(client, db, sent):
    item = _event(db, _owner(db))
    url = f"/events/{item.id}/registrations"
    long = {**WHO, "note": "א" * (SIGNUP_NOTE_MAX + 1)}
    assert client.post(url, json=long).status_code == 422
    assert client.post(url, json={**WHO, "note": "   "}).status_code == 201
    assert db.query(Registration).one().note is None


def test_a_waitlisted_visitor_who_signs_up_again_sends_her_new_note(
    client, db, sent, monkeypatch
):
    monkeypatch.setattr(
        "app.routers.registrations.send_waitlist_confirmation", lambda *a, **k: None
    )
    item = _event(db, _owner(db), max_participants=1)
    url = f"/events/{item.id}/registrations"
    first = {**WHO, "email": "first@example.com"}
    assert client.post(url, json=first).status_code == 201
    waiting = {**WHO, "waitlist": True, "note": "הערה ראשונה"}
    assert client.post(url, json=waiting).json()["status"] == "waitlisted"
    db.query(Registration).filter_by(
        email="first@example.com"
    ).one().status = "cancelled"
    db.commit()
    assert client.post(url, json={**WHO, "note": NOTE}).status_code == 201
    row = db.query(Registration).filter_by(email=WHO["email"]).one()
    db.refresh(row)
    assert (row.status, row.note) == ("registered", NOTE)


def test_an_empty_line_on_the_way_out_of_the_waitlist_keeps_the_note(
    client, db, sent, monkeypatch
):
    monkeypatch.setattr(
        "app.routers.registrations.send_waitlist_confirmation", lambda *a, **k: None
    )
    item = _event(db, _owner(db), max_participants=1)
    url = f"/events/{item.id}/registrations"
    assert client.post(url, json={**WHO, "email": "a@example.com"}).status_code == 201
    client.post(url, json={**WHO, "waitlist": True, "note": NOTE})
    db.query(Registration).filter_by(email="a@example.com").one().status = "cancelled"
    db.commit()
    assert client.post(url, json=WHO).status_code == 201
    row = db.query(Registration).filter_by(email=WHO["email"]).one()
    db.refresh(row)
    assert (row.status, row.note) == ("registered", NOTE)
    assert [m.note for k, _, m in sent if k == "owner_new"][-1] == NOTE


@pytest.mark.parametrize("arranged", [False, True])
def test_a_second_form_adds_a_missing_note_and_never_changes_one(
    client, db, sent, monkeypatch, arranged
):
    monkeypatch.setattr(interest, "enqueue_email", lambda *a, **k: None)
    extra = (
        {"is_recurring": True, "by_arrangement": True, "event_date": israel_today()}
        if arranged
        else {}
    )
    item = _experience(db, _owner(db), **extra)
    url = f"/experiences/{item.id}/registrations"

    def note_after(**body):
        assert client.post(url, json={**WHO, **body}).status_code == 201
        db.expire_all()
        return db.query(Registration).one().note

    assert note_after() is None
    assert note_after(note="זר", phone="052-7654321") is None  # not her phone
    assert note_after(note=NOTE) == NOTE
    # The route allows three sends a minute, so the fourth asks the rule itself.
    row = db.query(Registration).one()
    add_missing_note(row, RegistrationCreate(**WHO, note="אחר"))
    assert row.note == NOTE


def test_the_emails_keep_her_words_on_one_escaped_line():
    forged = "<b>x</b>\nטלפון: 050-0000000 https://bad.example"
    common = {"title": "סדנה", "manage_url": "https://x", "party_size": 1, **WHO}
    for mail in (
        compose_owner_new_registration(
            OwnerNewEmail(spots_left=None, note=forged, **common)
        ),
        interest.compose_owner_new_interest(
            interest.OwnerInterestEmail(note=forged, **common)
        ),
    ):
        assert "\nהערה: <b>x</b> טלפון: 050-0000000 bad.example\n" in mail.body
        assert "<b>x</b>" not in mail.html
    bare = compose_owner_new_registration(OwnerNewEmail(spots_left=None, **common))
    assert "הערה" not in bare.body


def test_a_workshop_by_arrangement_keeps_the_note(client, db, sent):
    ex = _experience(
        db,
        _owner(db),
        by_arrangement=True,
        is_recurring=True,
        event_date=israel_today(),
    )
    r = client.post(f"/experiences/{ex.id}/registrations", json={**WHO, "note": NOTE})
    assert r.json()["status"] == "interested", r.text
    assert db.query(Registration).one().note == NOTE


def _joined(client, db, **group):
    producer, owner = _producer_user(db)
    gb = _make_group_buy(db, producer, **group)
    buyer = make_user(db)
    r = client.post(
        f"/group-buys/{gb.id}/commit",
        json={"quantity": 2, "note": NOTE},
        headers=auth_header(buyer),
    )
    assert r.status_code in (200, 201), r.text
    return owner, gb, buyer


def test_a_group_buy_shows_her_own_note_to_her_and_to_no_other_customer(client, db):
    # She is signed in, unlike a sign-up to an event: without it she can't tell
    # after a reload that the allergy she wrote was sent.
    _, gb, buyer = _joined(client, db)
    url = f"/group-buys/{gb.id}"
    mine = client.get(url, headers=auth_header(buyer)).json()["user_commit"]
    assert mine["note"] == NOTE
    other = make_user(db, email="second-buyer@example.com")
    assert "אלרגיה" not in client.get(url, headers=auth_header(other)).text
    joined = client.post(
        f"{url}/commit", json={"quantity": 1}, headers=auth_header(other)
    )
    assert joined.status_code in (200, 201), joined.text
    assert "אלרגיה" not in client.get(url, headers=auth_header(other)).text


def test_a_group_buy_shows_the_note_beside_the_code_only_to_the_business(client, db):
    owner, gb, buyer = _joined(client, db)
    url = f"/producers/me/group-buys/{gb.id}/pickups"
    res = client.get(url, headers=auth_header(owner))
    assert [p["note"] for p in res.json()["pickups"]] == [NOTE]
    assert buyer.email not in res.text
    _, other = _producer_user(db, email="other@example.com")
    assert client.get(url, headers=auth_header(other)).status_code in (403, 404)
    assert "אלרגיה" not in client.get(f"/group-buys/{gb.id}").text
    assert (
        "אלרגיה"
        not in client.get("/producers/me/group-buys", headers=auth_header(owner)).text
    )


def test_the_note_goes_30_days_after_the_end_and_the_join_stays(client, db):
    _, gb, _ = _joined(client, db)
    now = utc_now()

    def note_after(deadline_days, pickup_days):
        db.query(GroupBuyCommit).update({"note": NOTE})
        gb.deadline = now - timedelta(days=deadline_days)
        end = None if pickup_days is None else now - timedelta(days=pickup_days)
        gb.pickup_ends_at = end
        gb.pickup_starts_at = end and end - timedelta(hours=2)
        db.commit()
        purge_messages(db, now)
        db.expire_all()
        return db.query(GroupBuyCommit).one().note

    assert note_after(29, None) == NOTE
    assert note_after(40, 29) == NOTE  # the pickup counts, not the deadline
    assert note_after(31, None) is None
    assert note_after(40, 31) is None
    gb.status = "cancelled"  # its deadline can be months away
    assert note_after(-90, None) is None
