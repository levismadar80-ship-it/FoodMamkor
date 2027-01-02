"""MEH-3315 — one sign-up for a party of up to 10, and «הגיעו / לא הגיעו»
for the business.

Before: every sign-up took exactly one place, so a family of four filled
four form submits, and the owner had no way to note who came.
"""

import pytest

import app.routers.registrations as r
from app.models.billing import BillableEvent
from app.models.email_outbox import EmailOutbox
from app.models.models import Registration
from app.services.signup_writes import _COMPOSERS
from conftest import auth_header, make_user
from test_change_notices import _both_at_once
from test_meh2763_registrations import _event, _experience, _owner, _signup


@pytest.fixture(autouse=True)
def _no_mail(monkeypatch):
    from _queued_mail import route_queued_mail_to_senders  # MEH-3535

    route_queued_mail_to_senders(monkeypatch)
    for name in (
        "send_visitor_confirmation",
        "send_owner_new_registration",
        "send_owner_cancellation",
        "send_waitlist_confirmation",
    ):
        monkeypatch.setattr(r, name, lambda *a, **k: None)
    monkeypatch.setattr(r, "send_waitlist_offer", lambda *a, **k: None)


def _post(client, item, email, party, path="events", locale="he", **extra):
    body = {**_signup(email=email), "party_size": party, **extra}
    return client.post(
        f"/{path}/{item.id}/registrations", params={"locale": locale}, json=body
    )


def test_ten_places_eight_taken_three_refused_two_allowed(client, db):
    ev = _event(db, _owner(db), max_participants=10)
    assert _post(client, ev, "a@example.com", 4).status_code == 201
    assert _post(client, ev, "b@example.com", 4).status_code == 201
    three = _post(client, ev, "c@example.com", 3)
    assert three.status_code == 409
    assert three.json()["detail"] == {
        "code": "registration_not_enough",
        "message": "נשארו רק 2 מקומות",
    }
    assert _post(client, ev, "d@example.com", 2).status_code == 201
    full = _post(client, ev, "e@example.com", 1)
    assert full.json()["detail"]["code"] == "registration_full"


def test_places_left_on_the_page_count_people(client, db):
    ev = _event(db, _owner(db), max_participants=10)
    _post(client, ev, "a@example.com", 3)
    assert client.get(f"/events/{ev.id}").json()["spots_left"] == 7


def test_a_workshop_sums_the_party_with_the_host_tally(client, db):
    ex = _experience(db, _owner(db), max_participants=6, participants_count=2)
    assert _post(client, ex, "a@example.com", 5, path="experiences").status_code == 409
    assert _post(client, ex, "a@example.com", 4, path="experiences").status_code == 201


@pytest.mark.parametrize("party", [0, 11])
def test_party_size_is_one_to_ten(client, db, party):
    ev = _event(db, _owner(db), max_participants=40)
    assert _post(client, ev, "a@example.com", party).status_code == 422


def test_a_party_too_big_for_the_places_left_can_join_the_waitlist(client, db):
    ev = _event(db, _owner(db), max_participants=4)
    _post(client, ev, "a@example.com", 3)
    res = _post(client, ev, "b@example.com", 2, waitlist=True)
    assert res.json() == {"status": "waitlisted"}


def _row(db, email):
    return db.query(Registration).filter_by(email=email).one()


def test_the_owner_marks_attendance_and_the_list_shows_it(client, db):
    owner = _owner(db)
    ev = _event(db, owner, max_participants=10)
    _post(client, ev, "a@example.com", 2)
    reg = _row(db, "a@example.com")
    res = client.patch(
        f"/registrations/{reg.id}/attendance",
        json={"attendance": "no_show"},
        headers=auth_header(owner),
    )
    assert res.status_code == 200
    assert res.json()["attendance"] == "no_show"
    rows = client.get(
        f"/events/{ev.id}/registrations", headers=auth_header(owner)
    ).json()
    assert [(x["party_size"], x["attendance"]) for x in rows] == [(2, "no_show")]
    cleared = client.patch(
        f"/registrations/{reg.id}/attendance",
        json={"attendance": None},
        headers=auth_header(owner),
    )
    assert cleared.json()["attendance"] is None


def test_the_workshop_host_marks_attendance(client, db):
    host = _owner(db)
    ex = _experience(db, host, max_participants=10)
    _post(client, ex, "a@example.com", 1, path="experiences")
    reg = _row(db, "a@example.com")
    res = client.patch(
        f"/registrations/{reg.id}/attendance",
        json={"attendance": "attended"},
        headers=auth_header(host),
    )
    assert res.status_code == 200


def test_attendance_is_owner_or_admin_only_else_403(client, db):
    owner = _owner(db)
    ev = _event(db, owner, max_participants=10)
    _post(client, ev, "a@example.com", 1)
    reg = _row(db, "a@example.com")
    stranger = _owner(db, email="other-owner@example.com")
    consumer = make_user(db, email="consumer@example.com")
    for user in (stranger, consumer):
        res = client.patch(
            f"/registrations/{reg.id}/attendance",
            json={"attendance": "attended"},
            headers=auth_header(user),
        )
        assert res.status_code == 403
    admin = make_user(db, role="admin", email="admin3315@example.com")
    res = client.patch(
        f"/registrations/{reg.id}/attendance",
        json={"attendance": "attended"},
        headers=auth_header(admin),
    )
    assert res.status_code == 200
    db.expire_all()
    assert _row(db, "a@example.com").attendance == "attended"


def test_a_no_show_blocks_nothing(client, db):
    owner = _owner(db)
    ev = _event(db, owner, max_participants=10)
    _post(client, ev, "a@example.com", 1)
    reg = _row(db, "a@example.com")
    client.patch(
        f"/registrations/{reg.id}/attendance",
        json={"attendance": "no_show"},
        headers=auth_header(owner),
    )
    other = _event(db, owner, max_participants=10, title="אירוע שני")
    assert _post(client, other, "a@example.com", 1).status_code == 201


@pytest.fixture
def offers(monkeypatch):
    sent = []
    monkeypatch.setattr(r, "send_waitlist_offer", lambda to, *a, **k: sent.append(to))
    return sent


def test_one_place_left_is_said_in_the_singular(client, db):
    ev = _event(db, _owner(db), max_participants=3)
    _post(client, ev, "a@example.com", 2)
    res = _post(client, ev, "b@example.com", 2)
    assert res.json()["detail"]["message"] == "נשאר רק מקום אחד"


def test_a_freed_place_skips_a_party_that_does_not_fit(client, db, offers):
    """Review finding: a party of 4 first in line used up the one offer."""
    ev = _event(db, _owner(db), max_participants=4)
    _post(client, ev, "a@example.com", 3)
    _post(client, ev, "b@example.com", 1)
    _post(client, ev, "big@example.com", 4, waitlist=True)
    _post(client, ev, "one@example.com", 1, waitlist=True)
    b = _row(db, "b@example.com")
    client.post(f"/registrations/{b.cancel_token}/cancel")
    assert offers == ["one@example.com"]
    db.expire_all()
    assert _row(db, "big@example.com").waitlist_offered_at is None


def test_a_cancelled_party_is_offered_to_as_many_as_fit(client, db, offers):
    ev = _event(db, _owner(db), max_participants=4)
    _post(client, ev, "a@example.com", 4)
    for email in ("w1@example.com", "w2@example.com", "w3@example.com"):
        _post(client, ev, email, 2, waitlist=True)
    a = _row(db, "a@example.com")
    client.post(f"/registrations/{a.cancel_token}/cancel")
    assert offers == ["w1@example.com", "w2@example.com"]


def test_the_owner_email_says_how_many_people(monkeypatch):
    from app.services import registration_emails as em

    sent = []
    monkeypatch.setattr(
        em, "send_email", lambda to, subject, body, **k: sent.append(body)
    )
    base = dict(
        title="סדנה",
        name="דנה",
        phone="050",
        email="d@example.com",
        spots_left=3,
        manage_url="https://x",
    )
    em.send_owner_new_registration(
        "o@example.com", em.OwnerNewEmail(**base, party_size=4)
    )
    em.send_owner_new_registration("o@example.com", em.OwnerNewEmail(**base))
    assert "כמה אנשים: 4" in sent[0]
    assert "כמה אנשים" not in sent[1]


@pytest.mark.parametrize(
    "locale, label", [("he", "כמה אנשים"), ("en", "Number of people")]
)
@pytest.mark.parametrize(
    "path, make", [("events", _event), ("experiences", _experience)]
)
def test_every_email_to_her_says_how_many_people_she_wrote(
    client, db, monkeypatch, path, make, locale, label
):
    """Every email to her repeats the number from the form above 1, in the
    words of the form; for one person there is no such line."""
    from app.services import registration_emails as em
    from app.services.booking_cancellations import registrant_message

    told = []
    for name in ("send_visitor_confirmation", "send_waitlist_confirmation"):
        monkeypatch.setattr(r, name, lambda to, m, *a, **k: told.append(m))
    monkeypatch.setattr(
        em,
        "send_email",
        lambda to, subject, body, html="", **k: told.append(body + html),
    )
    item = make(db, _owner(db), max_participants=3)
    for who, party, waitlist in (("a", 3, False), ("b", 2, True)):
        sent = _post(
            client,
            item,
            f"{who}@example.com",
            party,
            path=path,
            waitlist=waitlist,
            locale=locale,
        )
        assert sent.status_code == 201
    confirmed = em.compose_visitor_confirmation(told[0])
    waiting = em.compose_waitlist_confirmation(told[1])
    assert f"{label}: 3" in confirmed.body and f"<b>{label}:</b> 3" in confirmed.html
    assert f"{label}: 2" in waiting.body and f"<b>{label}:</b> 2" in waiting.html

    told.clear()
    reg = db.query(Registration).filter_by(email="a@example.com").one()
    message = registrant_message(reg, item)
    em.send_registration_reminder("a@example.com", message)
    em.send_waitlist_offer("a@example.com", message, "https://x")
    assert len(told) == 2
    assert all(f"{label}: 3" in text and f"<b>{label}:</b> 3" in text for text in told)

    reg.party_size = 1
    em.send_registration_reminder("a@example.com", registrant_message(reg, item))
    assert label not in told[-1]


def test_every_button_in_an_event_email_says_what_it_opens(monkeypatch):
    """MEH-4467: the owner's button carried the event's name, and the only
    button in the waitlist email was the one that leaves the list."""
    from app.services import experience_interest as interest
    from app.services import registration_emails as em

    sent = []
    monkeypatch.setattr(
        em, "send_email", lambda to, subject, body, **k: sent.append(k["html"])
    )
    title = "סדנת לחם"
    em.send_owner_new_registration(
        "o@example.com",
        em.OwnerNewEmail(
            title=title,
            name="דנה",
            phone="050",
            email="d@example.com",
            spots_left=3,
            manage_url="https://x/m",
        ),
    )
    em.send_owner_cancellation(
        "o@example.com",
        em.OwnerCancelEmail(title=title, name="דנה", manage_url="https://x/m"),
    )
    for html in sent:
        assert "לרשימת הנרשמים</a>" in html
        assert f"{title}</a>" not in html

    mail = interest.compose_owner_new_interest(
        interest.OwnerInterestEmail(
            title=title,
            name="דנה",
            phone="050",
            email="d@example.com",
            party_size=1,
            manage_url="https://x/m",
        )
    )
    assert "לרשימת המתעניינים</a>" in mail.html
    assert f"{title}</a>" not in mail.html

    waitlist = em.compose_waitlist_confirmation(
        em.VisitorEmail(
            title=title,
            date_text="17.11.2026",
            time_text="10:00",
            place="חדרה",
            host_name="מאפיית הגליל",
            item_url="https://x/events/1",
            cancel_url="https://x/registration/t",
        )
    ).html
    assert waitlist.index("https://x/events/1") < waitlist.index(
        "https://x/registration/t"
    )
    assert "לדף האירוע</a>" in waitlist


# ---------- MEH-4821: the form sent again with another number of people ----------

BOTH = pytest.mark.parametrize(
    "path, make", [("events", _event), ("experiences", _experience)]
)


@pytest.fixture
def told(monkeypatch):
    """[(kind, address, what the email says)] for every sign-up email."""
    out = []
    for kind in (
        "visitor_confirmation",
        "waitlist_confirmation",
        "owner_new_registration",
    ):
        monkeypatch.setattr(
            r,
            f"send_{kind}",
            lambda to, m, kind=kind, **k: out.append(
                (kind, to, _COMPOSERS[kind](m).body)
            ),
        )
    return out


@BOTH
@pytest.mark.parametrize("before, after", [(3, 5), (5, 3), (3, 1)])
def test_the_form_sent_again_changes_how_many_come(
    client, db, told, path, make, before, after
):
    """One row, the new number, the places that follow from it, and a new
    confirmation to both sides that names the number, also when it is 1."""
    item = make(db, _owner(db), max_participants=5)
    _post(client, item, "a@example.com", before, path=path)
    told.clear()
    # The same phone in another notation is the same phone.
    again = _post(
        client, item, "A@example.com", after, path=path, phone="+972527654321"
    )
    assert (again.status_code, again.json()) == (201, {"status": "registered"})
    db.expire_all()
    assert _row(db, "a@example.com").party_size == after
    assert client.get(f"/{path}/{item.id}").json()["spots_left"] == 5 - after
    assert [kind for kind, _, _ in told] == [
        "visitor_confirmation",
        "owner_new_registration",
    ]
    assert all(f"כמה אנשים: {after}\n" in body for _, _, body in told)
    assert told[1][2].startswith("מספר האנשים השתנה בהרשמה ל")
    left = {5: "לא נשארו מקומות", 3: "נשארו 2 מקומות", 1: "נשארו 4 מקומות"}[after]
    assert left in told[1][2]


@BOTH
@pytest.mark.parametrize("waitlist", [False, True])
def test_no_room_for_the_bigger_number_keeps_the_first(
    client, db, told, path, make, waitlist
):
    """Also when she presses the waitlist button: she has a place already."""
    item = make(db, _owner(db), max_participants=5)
    _post(client, item, "a@example.com", 3, path=path)
    _post(client, item, "b@example.com", 1, path=path, phone="0521234567")
    told.clear()
    res = _post(client, item, "a@example.com", 5, path=path, waitlist=waitlist)
    assert res.status_code == 409
    assert res.json()["detail"] == {
        "code": "registration_change_no_room",
        "message": "יש מקום רק לעוד אדם אחד. ההרשמה שלכם לא השתנתה.",
    }
    db.expire_all()
    assert _row(db, "a@example.com").party_size == 3
    assert told == []
    assert _post(client, item, "a@example.com", 4, path=path).status_code == 201


@pytest.mark.parametrize(
    "others, says",
    [(2, "אין מקום לעוד אנשים"), (0, "יש מקום רק לעוד 2 אנשים")],
)
def test_the_refusal_says_how_many_more_fit(client, db, others, says):
    ev = _event(db, _owner(db), max_participants=5, participants_count=others)
    _post(client, ev, "a@example.com", 3)
    res = _post(client, ev, "a@example.com", 6)
    assert res.json()["detail"]["message"] == f"{says}. ההרשמה שלכם לא השתנתה."


def test_who_moves_up_from_the_waitlist_is_a_new_sign_up_to_the_business(
    client, db, told
):
    ev = _event(db, _owner(db), max_participants=2)
    _post(client, ev, "a@example.com", 1)
    _post(client, ev, "w@example.com", 2, waitlist=True)
    told.clear()
    assert _post(client, ev, "w@example.com", 1).json() == {"status": "registered"}
    assert "כמה אנשים: 1" in told[0][2]
    assert told[1][2].startswith("הרשמה חדשה ל")


def test_another_phone_changes_nothing_and_learns_nothing(client, db, told):
    """The form needs no sign-in: whoever knows only her address must not be
    able to move her number, or to see that she is on the list."""
    ev = _event(db, _owner(db), max_participants=5)
    _post(client, ev, "a@example.com", 2)
    told.clear()
    other = {"phone": "0529999999"}
    assert _post(client, ev, "a@example.com", 3, **other).json() == {
        "status": "registered"
    }
    hers = _post(client, ev, "a@example.com", 4, **other)
    stranger = _post(client, ev, "new@example.com", 4, **other)
    assert (hers.status_code, hers.json()) == (stranger.status_code, stranger.json())
    db.expire_all()
    assert _row(db, "a@example.com").party_size == 2
    assert told == []


def test_the_same_number_again_on_a_full_event_is_still_her_place(client, db, told):
    ev = _event(db, _owner(db), max_participants=3)
    _post(client, ev, "a@example.com", 3)
    told.clear()
    assert _post(client, ev, "a@example.com", 3).json() == {"status": "registered"}
    assert told == []


def test_a_cancelled_sign_up_is_not_changed_but_made_again(client, db, told):
    ev = _event(db, _owner(db), max_participants=10)
    _post(client, ev, "a@example.com", 3)
    first = _row(db, "a@example.com").id
    client.post(f"/registrations/{_row(db, 'a@example.com').cancel_token}/cancel")
    told.clear()
    assert _post(client, ev, "a@example.com", 5).status_code == 201
    db.expire_all()
    rows = {x.id: (x.status, x.party_size) for x in db.query(Registration)}
    assert rows.pop(first) == ("cancelled", 3)
    assert list(rows.values()) == [("registered", 5)]
    assert len(told) == 2


@BOTH
def test_a_paid_place_is_changed_with_both_sides_told_and_counted_once(
    client, db, told, path, make
):
    price = {"price": 120} if path == "events" else {"price_per_person": 120}
    item = make(db, _owner(db), max_participants=10, **price)
    _post(client, item, "a@example.com", 2, path=path)
    told.clear()
    assert _post(client, item, "a@example.com", 4, path=path).status_code == 201
    assert [kind for kind, _, _ in told] == [
        "visitor_confirmation",
        "owner_new_registration",
    ]
    assert "120" in told[0][2]
    assert db.query(BillableEvent).count() == 1


def test_fewer_people_offers_the_places_to_whoever_waits(client, db, told):
    ev = _event(db, _owner(db), max_participants=4)
    _post(client, ev, "a@example.com", 4)
    _post(client, ev, "w1@example.com", 2, waitlist=True)
    _post(client, ev, "w2@example.com", 2, waitlist=True)
    assert _post(client, ev, "a@example.com", 2).status_code == 201
    offered = db.query(EmailOutbox).filter(EmailOutbox.to_email.like("w%")).all()
    assert [row.to_email for row in offered] == ["w1@example.com"]


def test_who_waits_changes_her_number_and_keeps_her_turn(client, db, told):
    ev = _event(db, _owner(db), max_participants=1)
    _post(client, ev, "a@example.com", 1)
    _post(client, ev, "w@example.com", 2, waitlist=True)
    since = _row(db, "w@example.com").created_at
    told.clear()
    res = _post(client, ev, "w@example.com", 3, waitlist=True)
    assert res.json() == {"status": "waitlisted"}
    db.expire_all()
    row = _row(db, "w@example.com")
    assert (row.status, row.party_size, row.created_at) == ("waitlisted", 3, since)
    assert [(kind, "כמה אנשים: 3" in body) for kind, _, body in told] == [
        ("waitlist_confirmation", True)
    ]


def test_a_full_waitlist_still_lets_who_waits_change_her_number(
    client, db, told, monkeypatch
):
    from app.services import registration_waitlist as wl

    ev = _event(db, _owner(db), max_participants=1)
    _post(client, ev, "a@example.com", 1)
    _post(client, ev, "w@example.com", 3, waitlist=True)
    monkeypatch.setattr(wl, "WAITLIST_MAX", 1)
    told.clear()
    assert _post(client, ev, "w@example.com", 2, waitlist=True).status_code == 201
    db.expire_all()
    assert _row(db, "w@example.com").party_size == 2
    assert [kind for kind, _, _ in told] == ["waitlist_confirmation"]
    # Another phone is a stranger: the same answer as a new address gets.
    other = {"waitlist": True, "phone": "0539998877"}
    known = _post(client, ev, "w@example.com", 4, **other)
    new = _post(client, ev, "n@example.com", 4, **other)
    assert (known.status_code, known.json()) == (new.status_code, new.json())
    assert known.status_code == 409


def test_another_phone_does_not_touch_who_was_offered_a_place(client, db, told):
    from app.models.email_outbox import EmailOutbox
    from app.utils.clock import utc_now

    ev = _event(db, _owner(db), max_participants=1)
    _post(client, ev, "a@example.com", 1)
    _post(client, ev, "w@example.com", 2, waitlist=True)
    _row(db, "w@example.com").waitlist_offered_at = utc_now()
    db.commit()

    def stored():
        db.expire_all()
        row = _row(db, "w@example.com")
        return (
            row.name,
            row.phone,
            row.party_size,
            row.note,
            row.created_at,
            row.waitlist_offered_at,
        )

    before = stored()
    other = {"waitlist": True, "phone": "0539998877", "name": "מישהי אחרת"}
    known = _post(client, ev, "w@example.com", 5, **other)
    new = _post(client, ev, "n@example.com", 5, **other)
    assert (known.status_code, known.json()) == (new.status_code, new.json())
    assert stored() == before
    mails = db.query(EmailOutbox).filter_by(kind="registration_repeat").all()
    assert [x.to_email for x in mails] == ["w@example.com"]


def test_who_missed_an_offer_hears_of_her_new_number(client, db, told):
    from app.utils.clock import utc_now

    ev = _event(db, _owner(db), max_participants=1)
    _post(client, ev, "a@example.com", 1)
    _post(client, ev, "w@example.com", 2, waitlist=True)
    _row(db, "w@example.com").waitlist_offered_at = utc_now()
    db.commit()
    told.clear()
    _post(client, ev, "w@example.com", 3, waitlist=True)
    db.expire_all()
    row = _row(db, "w@example.com")
    assert (row.party_size, row.waitlist_offered_at) == (3, None)
    assert [(kind, "כמה אנשים: 3" in body) for kind, _, body in told] == [
        ("waitlist_confirmation", True)
    ]


@BOTH
@pytest.mark.parametrize("change_first", [True, False])
def test_a_change_and_a_sign_up_at_once_never_overbook(
    client, db, path, make, change_first
):
    """One place is left. She asks for it, and so does somebody else."""
    from fastapi import HTTPException

    from app.schemas.experiences import RegistrationCreate

    item = make(db, _owner(db), max_participants=5)
    _post(client, item, "a@example.com", 4, path=path)
    sign_up = r.sign_up_for_event if path == "events" else r.sign_up_for_experience
    item_id, model = item.id, type(item)

    def ask(email, party):
        def run(session):
            form = RegistrationCreate(**{**_signup(email=email), "party_size": party})
            try:
                return sign_up(session, item_id, form).status
            except HTTPException as exc:
                session.rollback()
                return exc.detail["code"]

        return run

    asks = [ask("a@example.com", 5), ask("b@example.com", 1)]
    if not change_first:
        asks.reverse()
    db.rollback()
    db.query(model).filter(model.id == item_id).with_for_update().one()
    first, late = _both_at_once(db, *asks)
    assert first == "registered"
    assert late == (
        "registration_full" if change_first else "registration_change_no_room"
    )
    db.expire_all()
    assert sum(x.party_size for x in db.query(Registration)) == 5
