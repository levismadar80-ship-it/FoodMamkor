"""MEH-4467: when a place on a waiting list is offered, and to whom.

A freed place goes to the first one waiting only while the form would take
her: the page is public and the date she waits for is ahead. Otherwise she
keeps her turn, and the offer goes out when the page is back.
"""

import threading
from datetime import timedelta

import pytest
from sqlalchemy import text
from sqlalchemy.orm import sessionmaker

from app.models.email_outbox import EmailOutbox
from app.models.models import Experience, GroupBuyWaitlist, Registration
from app.services import email_outbox, group_buy_capacity as capacity
import app.services.experience_writes as ew
import app.services.registration_waitlist as wl
from app.utils.clock import israel_today, utc_now
from conftest import auth_header, make_user
from test_meh2763_registrations import _event, _owner, _signup
from test_meh3441_session_signups import D1, _join, _s, _workshop, mail  # noqa: F401
from tests.test_meh3610_group_buy_bag_parity import _make_group_buy, _producer_user
from tests.test_meh2109_customer_signups import _call, _confirm, _her, _ok, mails  # noqa: F401


def _join_event(client, ev, email, **extra):
    return client.post(
        f"/events/{ev.id}/registrations", json={**_signup(email=email), **extra}
    )


def _offers(mail):
    return [to for kind, to, _ in mail if kind == "offer"]


def _cancel(client, db, email):
    reg = db.query(Registration).filter_by(email=email).one()
    return client.post(f"/registrations/{reg.cancel_token}/cancel")


class TestNoOfferTheFormWouldRefuse:
    def test_in_review_she_keeps_her_turn_until_the_page_is_back(
        self, client, db, mail, monkeypatch
    ):
        host, ex = _workshop(db)
        assert _join(client, ex, "a@example.com", D1).status_code == 201
        assert _join(client, ex, "w@example.com", D1, waitlist=True).status_code == 201
        monkeypatch.setattr(
            ew,
            "validate_experience",
            lambda *_a, **_k: {"status": "FLAGGED", "reason": "x", "suggestion": None},
        )
        res = client.put(
            f"/experiences/{ex.id}",
            json={"requirements": "להביא סינר"},
            headers=auth_header(host),
        )
        assert res.json()["status"] == "pending"
        assert _cancel(client, db, "a@example.com").status_code == 200
        assert _offers(mail) == []  # its link would open a 404

        db.expire_all()
        ex = db.get(Experience, ex.id)
        ex.status = "approved"
        db.commit()
        offered = wl.offer_open_places(db, ex)
        assert [to for to, *_ in offered] == ["w@example.com"]

    def test_a_date_that_passed_offers_nobody(self, client, db, mail):
        host, ex = _workshop(db, sessions=[_s(D1)])
        assert _join(client, ex, "a@example.com", D1).status_code == 201
        assert _join(client, ex, "w@example.com", D1, waitlist=True).status_code == 201
        yesterday = israel_today() - timedelta(days=1)
        ex.sessions = [_s(yesterday)]
        db.query(Registration).update({"session_date": yesterday})
        db.commit()
        assert _cancel(client, db, "a@example.com").status_code == 200
        assert _offers(mail) == []

    def test_an_upcoming_date_is_still_offered(self, client, db, mail):
        host, ex = _workshop(db)
        assert _join(client, ex, "a@example.com", D1).status_code == 201
        assert _join(client, ex, "w@example.com", D1, waitlist=True).status_code == 201
        assert _cancel(client, db, "a@example.com").status_code == 200
        assert _offers(mail) == ["w@example.com"]


class TestAnOfferThatWasLostIsMadeAgain:
    """Bug 23: the day's email quota swallowed the offer, but the row was
    stamped, and an offer was once per row, ever."""

    def _event_full(self, client, db, waiting):
        owner = _owner(db, email="o@example.com")
        ev = _event(db, owner, max_participants=2)
        for who in ("a@example.com", "b@example.com"):
            assert _join_event(client, ev, who).status_code == 201
        for who in waiting:
            res = _join_event(client, ev, who, waitlist=True)
            assert res.status_code == 201
        return ev

    def _stamp(self, db, email, ago):
        row = db.query(Registration).filter_by(email=email).one()
        row.waitlist_offered_at = utc_now() - ago
        db.commit()

    def test_a_day_later_the_next_free_place_reaches_her_again(self, client, db, mail):
        self._event_full(client, db, ["w@example.com"])
        assert _cancel(client, db, "a@example.com").status_code == 200
        assert _offers(mail) == ["w@example.com"]
        self._stamp(db, "w@example.com", timedelta(hours=25))
        assert _cancel(client, db, "b@example.com").status_code == 200
        assert _offers(mail) == ["w@example.com", "w@example.com"]

    def test_within_the_day_she_is_not_asked_twice(self, client, db, mail):
        self._event_full(client, db, ["w@example.com"])
        assert _cancel(client, db, "a@example.com").status_code == 200
        self._stamp(db, "w@example.com", timedelta(hours=2))
        assert _cancel(client, db, "b@example.com").status_code == 200
        assert _offers(mail) == ["w@example.com"]

    def test_whoever_was_never_asked_comes_first(self, client, db, mail):
        self._event_full(client, db, ["w@example.com", "x@example.com"])
        self._stamp(db, "w@example.com", timedelta(days=2))
        assert _cancel(client, db, "a@example.com").status_code == 200
        assert _offers(mail) == ["x@example.com"]

    def test_a_place_nobody_took_goes_to_the_next_in_line(
        self, client, db, mail, monkeypatch
    ):
        """One a day, each of them once, and it stops when nobody is left."""
        monkeypatch.setattr(
            wl,
            "send_waitlist_offer",
            lambda to, m, url, test_cause=False: mail.append(("offer", to, m)),
        )
        self._event_full(client, db, ["w@example.com", "x@example.com"])
        assert _cancel(client, db, "a@example.com").status_code == 200
        assert _offers(mail) == ["w@example.com"]
        assert wl.pass_on_missed_offers(db) == 0  # her day is not over
        # Yesterday's evening run, a moment later than today's.
        self._stamp(db, "w@example.com", timedelta(hours=23, minutes=59))
        assert wl.pass_on_missed_offers(db) == 1
        assert _offers(mail) == ["w@example.com", "x@example.com"]
        self._stamp(db, "x@example.com", timedelta(hours=25))
        assert wl.pass_on_missed_offers(db) == 0

    def test_a_place_that_was_taken_is_offered_to_nobody(self, client, db, mail):
        ev = self._event_full(client, db, ["w@example.com", "x@example.com"])
        assert _cancel(client, db, "a@example.com").status_code == 200
        self._stamp(db, "w@example.com", timedelta(hours=25))
        assert _join_event(client, ev, "stranger@example.com").status_code == 201
        assert wl.pass_on_missed_offers(db) == 0


def _missed_place(client, db, kind):
    """One place free, its offer a day old, and two more who were never asked.
    → (the item, the job)."""
    if kind == "event":
        ev = _event(db, _owner(db, email="o@example.com"), max_participants=1)
        for i, who in enumerate(("w@example.com", "x@example.com", "y@example.com")):
            db.add(
                Registration(
                    event_id=ev.id,
                    name="דנה כהן",
                    phone="0527654321",
                    email=who,
                    cancel_token=f"t{i}",
                    status="waitlisted",
                    waitlist_offered_at=None if i else utc_now() - timedelta(days=2),
                )
            )
        db.commit()
        return ev, wl.pass_on_missed_offers
    producer, _ = _producer_user(db, email="g@example.com")
    gb = _make_group_buy(db, producer)
    gb.min_participants, gb.max_participants = 1, 1
    for i, who in enumerate(("w@example.com", "x@example.com", "y@example.com")):
        user = make_user(db, email=who, email_verified=True)
        at = None if i else utc_now() - timedelta(days=2)
        db.add(GroupBuyWaitlist(group_buy_id=gb.id, user_id=user.id, offered_at=at))
    db.commit()
    return gb, capacity.pass_on_missed_places


KINDS = pytest.mark.parametrize("kind", ["event", "group buy"])


@KINDS
def test_the_offer_and_its_email_are_saved_together(client, db, monkeypatch, kind):
    """A restart after the stamp must not leave her stamped and not told."""
    _, job = _missed_place(client, db, kind)
    at_commit, commit = [], db.commit

    def seen():
        at_commit.append(sorted(r.to_email for r in db.query(EmailOutbox)))
        commit()

    monkeypatch.setattr(db, "commit", seen)
    assert job(db) == 1
    assert at_commit == [["x@example.com"]]
    # It says what it is about, so it is checked again before it leaves.
    assert db.query(EmailOutbox).one().about


@KINDS
def test_an_email_that_cannot_be_saved_leaves_her_turn(client, db, monkeypatch, kind):
    _, job = _missed_place(client, db, kind)

    def broken(*_a, **_k):
        raise RuntimeError("no queue")

    with monkeypatch.context() as m:
        m.setattr(email_outbox, "enqueue_email", broken)
        assert job(db) == 0
    assert job(db) == 1


@KINDS
def test_two_runs_at_once_make_one_offer(client, db, kind):
    """During a restart two processes may run the job at the same minute."""
    item, job = _missed_place(client, db, kind)
    maker = sessionmaker(bind=db.get_bind(), autoflush=False)
    told = []

    def second():
        with maker() as other:
            told.append(job(other))

    db.query(type(item)).filter_by(id=item.id).with_for_update().one()
    run = threading.Thread(target=second)
    run.start()
    waiting = text(
        "SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock'"
        " AND datname = current_database()"
    )
    with db.get_bind().connect() as watch:
        while run.is_alive() and not watch.execute(waiting).scalar():
            watch.rollback()
    told.append(job(db))
    run.join(timeout=20)
    assert sorted(told) == [0, 1]
    assert db.query(EmailOutbox).count() == 1


@pytest.mark.parametrize("cap", [3, None], ids=["higher", "removed"])
def test_an_event_whose_cap_is_raised_offers_its_waitlist(
    client, db, monkeypatch, cap
):
    """Bug 25: workshops and group buys offered a raised cap, events not."""
    owner = _owner(db, email="o@example.com")
    ev = _event(db, owner, max_participants=1)
    assert _join_event(client, ev, "a@example.com").status_code == 201
    res = _join_event(client, ev, "w@example.com", waitlist=True)
    assert res.json()["status"] == "waitlisted"
    sent = []
    monkeypatch.setattr(wl, "send_waitlist_offer", lambda to, *_a, **_k: sent.append(to))
    res = client.put(
        f"/events/{ev.id}", json={"max_participants": cap}, headers=auth_header(owner)
    )
    assert res.status_code == 200, res.text
    assert sent == ["w@example.com"]


def test_from_the_list_to_a_place_she_keeps_the_phone_she_typed(client, db):
    """Bug 32: the business got the phone she gave when she joined the list."""
    owner = _owner(db, email="o@example.com")
    ev = _event(db, owner, max_participants=1)
    assert _join_event(client, ev, "a@example.com").status_code == 201
    assert _join_event(client, ev, "w@example.com", waitlist=True).status_code == 201
    assert _cancel(client, db, "a@example.com").status_code == 200
    # MEH-4821: a new phone goes through the link in her offer email.
    link = db.query(Registration.cancel_token).filter_by(email="w@example.com").scalar()
    body = _signup(name="שם חדש", phone="054-1112233", email="w@example.com")
    body["link_token"] = link
    res = client.post(f"/events/{ev.id}/registrations", json=body)
    assert res.json()["status"] == "registered"
    db.expire_all()
    row = db.query(Registration).filter_by(email="w@example.com").one()
    assert (row.status, row.name, row.phone) == ("registered", "שם חדש", "0541112233")


def test_the_assistant_puts_her_back_in_line_after_a_missed_offer(client, db, mails):
    """Bug 19: the assistant said she was waiting already, and her row went
    on waiting for an offer that was spent. Her yes now does what the site's
    form does."""
    owner = _owner(db, email="oo@example.com")
    ev = _event(db, owner, max_participants=1)
    user, token = _her(client, db)
    assert _join_event(client, ev, "first@example.com").status_code == 201
    args = {"event_id": str(ev.id), "waitlist": True}
    _, yes = _confirm(client, token, "sign_up_for_event", args)
    _ok(_call(client, token, "sign_up_for_event", yes))
    row = db.query(Registration).filter_by(email=user.email).one()
    row.waitlist_offered_at = utc_now() - timedelta(days=2)
    db.commit()

    preview, yes = _confirm(client, token, "sign_up_for_event", args)
    assert preview["applied"] is False and preview["outcome"] == "waitlisted"
    done = _ok(_call(client, token, "sign_up_for_event", yes))
    assert done["applied"] is True
    db.expire_all()
    row = db.query(Registration).filter_by(email=user.email).one()
    assert (row.status, row.waitlist_offered_at) == ("waitlisted", None)


def test_the_assistant_still_answers_once_for_a_row_that_waits(client, db, mails):
    owner = _owner(db, email="oo@example.com")
    ev = _event(db, owner, max_participants=1)
    user, token = _her(client, db)
    assert _join_event(client, ev, "first@example.com").status_code == 201
    args = {"event_id": str(ev.id), "waitlist": True}
    _, yes = _confirm(client, token, "sign_up_for_event", args)
    _ok(_call(client, token, "sign_up_for_event", yes))
    again = _ok(_call(client, token, "sign_up_for_event", args))
    assert again["already_signed_up"] is True


def test_a_sign_up_during_a_cancel_gets_the_place(client, db):
    """Bug 46: the cancel did not take the item's lock. A sign-up that came
    while it was open counted the place as taken and joined the list, after
    the cancel had found nobody there to offer it to."""
    import threading

    from sqlalchemy.orm import sessionmaker

    from app.routers.registrations import _by_token
    from app.services.signup_writes import sign_up_for_event
    from app.schemas.schemas import RegistrationCreate
    from app.services.registration_cancel import cancel_signup

    owner = _owner(db, email="o@example.com")
    ev = _event(db, owner, max_participants=1)
    assert _join_event(client, ev, "a@example.com").status_code == 201
    ev_id = ev.id
    token = db.query(Registration).filter_by(event_id=ev_id).one().cancel_token
    db.commit()
    make = sessionmaker(bind=db.get_bind())
    cancelling, signing = make(), make()
    try:
        cancel_signup(cancelling, _by_token(cancelling, token, lock=True))
        form = RegistrationCreate(**_signup(email="n@example.com"), waitlist=True)
        out = []
        late = threading.Thread(
            target=lambda: out.append(sign_up_for_event(signing, ev_id, form).status)
        )
        late.start()
        late.join(1)
        assert out == []  # it waits for the cancel's lock
        cancelling.commit()
        late.join(10)
        assert out == ["registered"]
    finally:
        cancelling.close()
        signing.close()
