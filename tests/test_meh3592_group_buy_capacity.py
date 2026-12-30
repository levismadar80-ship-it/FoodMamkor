"""MEH-3592 — a group buy's caps beyond people, the business's stop switch,
quantity edits, the last-24-hours leave rule, the waitlist, and the email to
the business on a late join.

Before: max_participants was the only cap (one participant could take 100
units), nothing could stop joins short of «fulfilled», a quantity could not
change, a last-minute leave could cancel a funded group for everyone, a full
group turned visitors away with nothing, and the business never heard of a
join after the goal.
"""

import json
from datetime import timedelta
from pathlib import Path

import pytest

import app.services.group_buy_capacity as capacity
import app.services.group_buy_goal_flap as goal_flap
from app.models.models import GroupBuyCommit, GroupBuyWaitlist
from app.utils.clock import utc_now
from conftest import auth_header, make_user
from test_group_buys_api import _make_group_buy, _producer_user
from app.api_errors import detail_text


@pytest.fixture
def mail(monkeypatch):
    calls = []
    for name in ("send_waitlist_place", "notify_waitlist_place"):
        monkeypatch.setattr(
            capacity, name, lambda email, *a, **kw: calls.append(("place", email))
        )
    monkeypatch.setattr(
        capacity,
        "send_late_joiner_to_producer",
        lambda owner, title, people, units, *a, **kw: calls.append(("late", owner, people, units)),
    )
    return calls


def _group(db, **kw):
    producer, owner = _producer_user(db, email="owner3592@example.com")
    max_units = kw.pop("max_units", None)
    gb = _make_group_buy(db, producer, **kw)
    gb.max_units = max_units
    db.commit()
    return gb, owner


def _member(db, gb, email, quantity=1):
    user = make_user(db, email=email)
    db.add(GroupBuyCommit(group_buy_id=gb.id, user_id=user.id, quantity=quantity))
    db.commit()
    return user


def _join(client, gb, user, quantity=1):
    return client.post(
        f"/group-buys/{gb.id}/commit", json={"quantity": quantity}, headers=auth_header(user)
    )


# --- units cap -------------------------------------------------------------


def test_units_cap_refuses_a_join_past_it_and_names_what_is_left(client, db, mail):
    gb, _ = _group(db, max_units=10)
    _member(db, gb, "a@example.com", quantity=8)
    r = _join(client, gb, make_user(db, email="b@example.com"), quantity=3)
    assert r.status_code == 400
    assert r.json()["detail"]["params"] == {"units_left": 2}
    assert "2" in detail_text(r.json()["detail"])
    assert _join(client, gb, make_user(db, email="c@example.com"), quantity=2).status_code == 201


def test_units_left_is_in_the_detail_and_null_without_a_cap(client, db):
    gb, _ = _group(db, max_units=10)
    _member(db, gb, "a@example.com", quantity=4)
    assert client.get(f"/group-buys/{gb.id}").json()["units_left"] == 6
    gb.max_units = None
    db.commit()
    assert client.get(f"/group-buys/{gb.id}").json()["units_left"] is None


# --- the business's stop switch and caps -----------------------------------


def test_owner_can_stop_joins_and_a_join_is_then_refused(client, db, mail):
    gb, owner = _group(db)
    r = client.patch(f"/group-buys/{gb.id}/settings", json={"joins_open": False}, headers=auth_header(owner))
    assert r.status_code == 200 and r.json()["joins_closed"] is True
    r = _join(client, gb, make_user(db, email="a@example.com"))
    assert r.status_code == 400 and r.json()["detail"]["code"] == "group_buy_joining_paused"
    client.patch(f"/group-buys/{gb.id}/settings", json={"joins_open": True}, headers=auth_header(owner))
    assert _join(client, gb, make_user(db, email="b@example.com")).status_code == 201


def test_owner_cannot_cap_below_what_already_joined(client, db, mail):
    gb, owner = _group(db, min_participants=2)
    _member(db, gb, "a@example.com", quantity=5)
    _member(db, gb, "b@example.com", quantity=5)
    h = auth_header(owner)
    assert client.patch(f"/group-buys/{gb.id}/settings", json={"max_participants": 2}, headers=h).status_code == 200
    assert client.patch(f"/group-buys/{gb.id}/settings", json={"max_units": 9}, headers=h).status_code == 400
    assert client.patch(f"/group-buys/{gb.id}/settings", json={"max_units": 10}, headers=h).status_code == 200
    db.refresh(gb)
    assert gb.max_participants == 2 and gb.max_units == 10
    # An explicit null clears a cap; a missing field leaves it.
    client.patch(f"/group-buys/{gb.id}/settings", json={"max_units": None}, headers=h)
    db.refresh(gb)
    assert gb.max_units is None and gb.max_participants == 2


def test_a_units_cap_below_the_goal_is_refused_until_it_is_reached(client, db, mail):
    gb, owner = _group(db, min_participants=3)
    _member(db, gb, "a@example.com", quantity=1)
    h = auth_header(owner)
    url = f"/group-buys/{gb.id}/settings"
    r = client.patch(url, json={"max_units": 2}, headers=h)
    assert r.status_code == 400, r.text
    assert r.json()["detail"]["code"] == "group_buy_max_units_below_target"
    assert client.patch(url, json={"max_units": 3}, headers=h).status_code == 200


def test_a_stranger_cannot_change_settings(client, db):
    gb, _ = _group(db)
    other = make_user(db, email="x@example.com")
    r = client.patch(f"/group-buys/{gb.id}/settings", json={"joins_open": False}, headers=auth_header(other))
    assert r.status_code == 403
    db.refresh(gb)
    assert gb.joins_closed_at is None


# --- quantity edits --------------------------------------------------------


def test_a_participant_changes_her_quantity_within_the_cap(client, db, mail):
    gb, _ = _group(db, max_units=10)
    a = _member(db, gb, "a@example.com", quantity=2)
    _member(db, gb, "b@example.com", quantity=6)
    h = auth_header(a)
    assert client.patch(f"/group-buys/{gb.id}/commit", json={"quantity": 4}, headers=h).status_code == 200
    assert client.patch(f"/group-buys/{gb.id}/commit", json={"quantity": 5}, headers=h).status_code == 400
    row = db.query(GroupBuyCommit).filter_by(group_buy_id=gb.id, user_id=a.id).one()
    db.refresh(row)
    assert row.quantity == 4


def test_quantity_edit_after_deadline_is_refused(client, db):
    gb, _ = _group(db)
    a = _member(db, gb, "a@example.com")
    gb.deadline = utc_now() - timedelta(hours=1)
    db.commit()
    r = client.patch(f"/group-buys/{gb.id}/commit", json={"quantity": 3}, headers=auth_header(a))
    assert r.status_code == 400


# --- the last 24 hours -----------------------------------------------------


def test_last_day_leave_that_drops_below_goal_is_refused(client, db, mail):
    gb, _ = _group(db, status="funded", min_participants=2, deadline=utc_now() + timedelta(hours=10))
    a = _member(db, gb, "a@example.com")
    _member(db, gb, "b@example.com")
    r = client.delete(f"/group-buys/{gb.id}/commit", headers=auth_header(a))
    assert r.status_code == 400 and r.json()["detail"]["code"] == "group_buy_last_call_cancel_refused"
    assert db.query(GroupBuyCommit).filter_by(group_buy_id=gb.id).count() == 2


def test_last_day_leave_that_stays_at_goal_is_allowed(client, db, mail):
    gb, _ = _group(db, status="funded", min_participants=2, deadline=utc_now() + timedelta(hours=10))
    a = _member(db, gb, "a@example.com")
    _member(db, gb, "b@example.com")
    _member(db, gb, "c@example.com")
    assert client.delete(f"/group-buys/{gb.id}/commit", headers=auth_header(a)).status_code == 200


def test_leave_below_goal_two_days_out_is_allowed(client, db, mail):
    gb, _ = _group(db, status="funded", min_participants=2, deadline=utc_now() + timedelta(days=2))
    a = _member(db, gb, "a@example.com")
    _member(db, gb, "b@example.com")
    assert client.delete(f"/group-buys/{gb.id}/commit", headers=auth_header(a)).status_code == 200


# --- waitlist --------------------------------------------------------------


def test_waitlist_only_when_full_and_a_leave_offers_the_first_in_line(client, db, mail):
    gb, _ = _group(db, max_participants=2, min_participants=2, status="funded")
    a = _member(db, gb, "a@example.com")
    _member(db, gb, "b@example.com")
    w1, w2 = make_user(db, email="w1@example.com"), make_user(db, email="w2@example.com")
    assert client.post(f"/group-buys/{gb.id}/waitlist", json={"quantity": 1}, headers=auth_header(w1)).status_code == 201
    assert client.post(f"/group-buys/{gb.id}/waitlist", json={"quantity": 1}, headers=auth_header(w2)).status_code == 201
    assert client.get(f"/group-buys/{gb.id}", headers=auth_header(w1)).json()["user_waitlisted"] is True
    assert client.delete(f"/group-buys/{gb.id}/commit", headers=auth_header(a)).status_code == 200
    assert ("place", "w1@example.com") in mail
    assert ("place", "w2@example.com") not in mail
    # She joins: off the waitlist.
    assert _join(client, gb, w1).status_code == 201
    assert db.query(GroupBuyWaitlist).filter_by(group_buy_id=gb.id, user_id=w1.id).count() == 0


def test_waitlist_refused_while_there_is_room(client, db):
    gb, _ = _group(db, max_participants=5)
    r = client.post(f"/group-buys/{gb.id}/waitlist", json={"quantity": 1}, headers=auth_header(make_user(db, email="w@example.com")))
    assert r.status_code == 409


def test_waitlist_is_capped(client, db, monkeypatch):
    gb, _ = _group(db, max_participants=2)
    _member(db, gb, "a@example.com")
    _member(db, gb, "b@example.com")
    monkeypatch.setattr(capacity, "WAITLIST_MAX", 1)
    assert client.post(f"/group-buys/{gb.id}/waitlist", json={}, headers=auth_header(make_user(db, email="w1@example.com"))).status_code == 201
    assert client.post(f"/group-buys/{gb.id}/waitlist", json={}, headers=auth_header(make_user(db, email="w2@example.com"))).status_code == 409


def test_raising_the_cap_offers_a_waitlisted_visitor(client, db, mail):
    gb, owner = _group(db, max_participants=2)
    _member(db, gb, "a@example.com")
    _member(db, gb, "b@example.com")
    w = make_user(db, email="w@example.com")
    client.post(f"/group-buys/{gb.id}/waitlist", json={}, headers=auth_header(w))
    client.patch(f"/group-buys/{gb.id}/settings", json={"max_participants": 3}, headers=auth_header(owner))
    assert ("place", "w@example.com") in mail


def test_leave_waitlist(client, db):
    gb, _ = _group(db, max_participants=2)
    _member(db, gb, "a@example.com")
    _member(db, gb, "b@example.com")
    w = make_user(db, email="w@example.com")
    client.post(f"/group-buys/{gb.id}/waitlist", json={}, headers=auth_header(w))
    assert client.delete(f"/group-buys/{gb.id}/waitlist", headers=auth_header(w)).status_code == 200
    assert client.delete(f"/group-buys/{gb.id}/waitlist", headers=auth_header(w)).status_code == 404


# --- the business hears of a late join -------------------------------------


def test_a_join_after_the_goal_tells_the_business_count_and_units(client, db, mail):
    gb, _ = _group(db, status="funded", min_participants=2)
    gb.funded_notified_at = utc_now()
    db.commit()
    _member(db, gb, "a@example.com", quantity=2)
    _member(db, gb, "b@example.com", quantity=1)
    assert _join(client, gb, make_user(db, email="c@example.com"), quantity=3).status_code == 201
    assert ("late", "owner3592@example.com", 3, 6) in mail


def test_a_join_before_the_goal_does_not_mail_the_business_as_late(client, db, mail):
    gb, _ = _group(db, min_participants=3)
    assert _join(client, gb, make_user(db, email="a@example.com")).status_code == 201
    assert not [c for c in mail if c[0] == "late"]


# --- review round 1 (rule 5a) ----------------------------------------------


def _full_with_waitlist(db, client, n_wait=2, **kw):
    gb, owner = _group(db, max_participants=2, **kw)
    a = _member(db, gb, "a@example.com")
    _member(db, gb, "b@example.com")
    waiters = []
    for i in range(n_wait):
        w = make_user(db, email=f"w{i}@example.com")
        assert client.post(f"/group-buys/{gb.id}/waitlist", json={}, headers=auth_header(w)).status_code == 201
        waiters.append(w)
    return gb, owner, a, waiters


def test_when_she_turns_the_offer_down_the_next_one_waiting_gets_it(client, db, mail):
    # MEH-4467: the place stayed open and the next one was never told.
    gb, _, a, (first, second) = _full_with_waitlist(db, client)
    assert client.delete(f"/group-buys/{gb.id}/commit", headers=auth_header(a)).status_code == 200
    assert [m[1] for m in mail if m[0] == "place"] == [first.email]
    mail.clear()
    assert client.delete(f"/group-buys/{gb.id}/waitlist", headers=auth_header(first)).status_code == 200
    assert [m[1] for m in mail if m[0] == "place"] == [second.email]


def test_a_place_nobody_took_goes_to_the_next_in_line(client, db, mail):
    # MEH-4467: the first one said nothing, and the second never heard.
    gb, _, a, (first, second) = _full_with_waitlist(db, client)

    def offered():
        return [m[1] for m in mail if m[0] == "place"]

    def a_day_later(who):
        row = db.query(GroupBuyWaitlist).filter_by(user_id=who.id).one()
        row.offered_at = utc_now() - capacity.REOFFER_AFTER * 2
        db.commit()

    client.delete(f"/group-buys/{gb.id}/commit", headers=auth_header(a))
    assert offered() == [first.email]
    assert capacity.pass_on_missed_places(db) == 0  # her day is not over
    a_day_later(first)
    assert capacity.pass_on_missed_places(db) == 1
    assert offered() == [first.email, second.email]
    a_day_later(second)
    assert capacity.pass_on_missed_places(db) == 0  # each of them once


def test_admin_can_change_settings(client, db, mail):
    gb, _ = _group(db)
    admin = make_user(db, email="admin3592@example.com", role="admin")
    r = client.patch(f"/group-buys/{gb.id}/settings", json={"joins_open": False}, headers=auth_header(admin))
    assert r.status_code == 200 and r.json()["joins_closed"] is True


def test_stranger_gets_404_on_a_hidden_group(client, db):
    producer, _ = _producer_user(db, email="hidden3592@example.com", status="pending")
    gb = _make_group_buy(db, producer)
    r = client.patch(f"/group-buys/{gb.id}/settings", json={"joins_open": False}, headers=auth_header(make_user(db, email="x@example.com")))
    assert r.status_code == 404


def test_cap_below_the_goal_is_refused(client, db):
    gb, owner = _group(db, min_participants=4)
    r = client.patch(f"/group-buys/{gb.id}/settings", json={"max_participants": 3}, headers=auth_header(owner))
    assert r.status_code == 400 and r.json()["detail"]["params"] == {"min_participants": 4}
    assert "4" in detail_text(r.json()["detail"])


def test_a_quantity_decrease_offers_the_waitlist(client, db, mail):
    gb, owner = _group(db, max_units=4)
    a = _member(db, gb, "a@example.com", quantity=4)
    w = make_user(db, email="w@example.com")
    assert client.post(f"/group-buys/{gb.id}/waitlist", json={}, headers=auth_header(w)).status_code == 201
    assert client.patch(f"/group-buys/{gb.id}/commit", json={"quantity": 3}, headers=auth_header(a)).status_code == 200
    assert ("place", "w@example.com") in mail


def test_toggling_a_quantity_does_not_burn_the_waitlist(client, db, mail):
    """Down, up, down: the first row is offered once; the second is told on the
    second free place, and after 24 h the first can be told again."""
    gb, _ = _group(db, max_units=4)
    a = _member(db, gb, "a@example.com", quantity=4)
    for e in ("w1@example.com", "w2@example.com"):
        client.post(f"/group-buys/{gb.id}/waitlist", json={}, headers=auth_header(make_user(db, email=e)))
    h = auth_header(a)
    for q in (3, 4, 3, 4, 3):
        assert client.patch(f"/group-buys/{gb.id}/commit", json={"quantity": q}, headers=h).status_code == 200
    places = [c[1] for c in mail if c[0] == "place"]
    assert places == ["w1@example.com", "w2@example.com"]
    db.query(GroupBuyWaitlist).filter_by(group_buy_id=gb.id).update(
        {GroupBuyWaitlist.offered_at: utc_now() - timedelta(hours=25)}
    )
    db.commit()
    client.patch(f"/group-buys/{gb.id}/commit", json={"quantity": 4}, headers=h)
    client.patch(f"/group-buys/{gb.id}/commit", json={"quantity": 3}, headers=h)
    assert [c[1] for c in mail if c[0] == "place"][-1] == "w1@example.com"


def test_raising_the_cap_by_two_tells_two(client, db, mail):
    gb, owner, _, _ = _full_with_waitlist(db, client, n_wait=3)
    client.patch(f"/group-buys/{gb.id}/settings", json={"max_participants": 4}, headers=auth_header(owner))
    assert [c[1] for c in mail if c[0] == "place"] == ["w0@example.com", "w1@example.com"]


def test_an_unchanged_save_tells_nobody(client, db, mail):
    gb, owner, _, _ = _full_with_waitlist(db, client)
    client.patch(f"/group-buys/{gb.id}/settings", json={"max_participants": 2}, headers=auth_header(owner))
    client.patch(f"/group-buys/{gb.id}/settings", json={"joins_open": True}, headers=auth_header(owner))
    assert not [c for c in mail if c[0] == "place"]


def test_reopening_joins_tells_the_waitlist(client, db, mail):
    gb, owner = _group(db, max_participants=3)
    _member(db, gb, "a@example.com")
    _member(db, gb, "b@example.com")
    h = auth_header(owner)
    client.patch(f"/group-buys/{gb.id}/settings", json={"max_participants": 2}, headers=h)
    w = make_user(db, email="w@example.com")
    client.post(f"/group-buys/{gb.id}/waitlist", json={}, headers=auth_header(w))
    client.patch(f"/group-buys/{gb.id}/settings", json={"joins_open": False}, headers=h)
    client.patch(f"/group-buys/{gb.id}/settings", json={"joins_open": True, "max_participants": 3}, headers=h)
    assert ("place", "w@example.com") in mail


def test_waitlist_refuses_a_participant_and_a_second_row(client, db):
    gb, _, a, waiters = _full_with_waitlist(db, client, n_wait=1)
    assert client.post(f"/group-buys/{gb.id}/waitlist", json={}, headers=auth_header(a)).status_code == 400
    assert client.post(f"/group-buys/{gb.id}/waitlist", json={}, headers=auth_header(waiters[0])).status_code == 400


@pytest.mark.parametrize("body", [{"quantity": 0}, {"quantity": 101}])
def test_quantity_bounds(client, db, body):
    gb, _ = _group(db)
    a = _member(db, gb, "a@example.com")
    assert client.patch(f"/group-buys/{gb.id}/commit", json=body, headers=auth_header(a)).status_code == 422


def test_cap_bounds(client, db):
    gb, owner = _group(db)
    h = auth_header(owner)
    assert client.patch(f"/group-buys/{gb.id}/settings", json={"max_units": 0}, headers=h).status_code == 422
    assert client.patch(f"/group-buys/{gb.id}/settings", json={"max_participants": 1}, headers=h).status_code == 422


# --- the browser's answer is the server's -----------------------------------

# The same cases lib/group-buy-join.js is tested with (OrderRulesShared.test.jsx).
JOIN_CASES = json.loads(
    (Path(__file__).parent / "fixtures" / "group_buy_join_cases.json").read_text(encoding="utf-8")
)["cases"]
REFUSED_AS = {
    "full": {"group_buy_full"},
    "closed": {"group_buy_joining_paused"},
    "ended": {"group_buy_not_open", "group_buy_deadline_passed"},
}


@pytest.mark.parametrize("case", JOIN_CASES, ids=[c["name"] for c in JOIN_CASES])
def test_a_join_is_taken_or_refused_as_the_page_says(client, db, mail, case):
    gb, _ = _group(
        db,
        status=case["status"],
        deadline=utc_now() + timedelta(hours=case["hours"]),
        max_participants=case["max_people"],
        max_units=case["max_units"],
    )
    gb.outside_participants, gb.outside_units = case["outside"]
    gb.joins_closed_at = utc_now() if case["closed"] else None
    db.commit()
    for i in range(case["joined"]):
        _member(db, gb, f"in{i}@example.com")
    r = _join(client, gb, make_user(db, email="new@example.com"))
    if case["state"] == "open":
        assert r.status_code == 201, r.text
    else:
        assert r.status_code == 400
        assert r.json()["detail"]["code"] in REFUSED_AS[case["state"]]


# --- MEH-4900: a verified address, and a few changes a day ------------------


@pytest.mark.parametrize("path", ["commit", "waitlist"])
def test_joining_needs_a_verified_address(client, db, mail, path):
    gb, _ = _group(db, max_participants=2 if path == "waitlist" else None)
    if path == "waitlist":
        _member(db, gb, "a@example.com")
        _member(db, gb, "b@example.com")
    url = f"/group-buys/{gb.id}/{path}"
    typed = make_user(db, email="typed@example.com", email_verified=False)
    r = client.post(url, json={"quantity": 1}, headers=auth_header(typed))
    assert r.status_code == 403 and r.json()["detail"]["code"] == "email_unverified"
    proved = make_user(db, email="proved@example.com")
    r = client.post(url, json={"quantity": 1}, headers=auth_header(proved))
    assert r.status_code == 201, r.text


def test_one_member_joins_and_leaves_a_few_times_a_day(client, db, mail, monkeypatch):
    monkeypatch.setattr(capacity, "CHANGES_PER_MEMBER", "2/day")
    gb, _ = _group(db)
    her, other = (make_user(db, email=f"{n}@example.com") for n in ("her", "other"))
    for _ in range(2):
        assert _join(client, gb, her).status_code == 201
        r = client.delete(f"/group-buys/{gb.id}/commit", headers=auth_header(her))
        assert r.status_code == 200
    assert _join(client, gb, her).status_code == 429
    assert _join(client, gb, other).status_code == 201


def test_a_new_pickup_time_mails_the_members_a_few_times_a_day(client, db, mail, monkeypatch):
    monkeypatch.setattr(capacity, "NOTICES_PER_GROUP", "2/day")
    gb, owner = _group(db)
    _member(db, gb, "a@example.com")

    def move(hours):
        start = gb.deadline + timedelta(hours=hours)
        return client.patch(
            f"/group-buys/{gb.id}/settings",
            json={
                "pickup_starts_at": start.isoformat(),
                "pickup_ends_at": (start + timedelta(hours=1)).isoformat(),
            },
            headers=auth_header(owner),
        ).status_code

    assert [move(h) for h in (1, 2, 2, 3)] == [200, 200, 200, 429]
    # Another kind of change has a count of its own, and a refused one is free.
    r = client.patch(
        f"/group-buys/{gb.id}/settings",
        json={"allergens": ["milk"]},
        headers=auth_header(owner),
    )
    assert r.status_code == 200, r.text


def test_mails_go_only_to_an_address_that_was_proved(client, db, mail):
    """She joined, then changed the account's address and did not confirm it."""
    gb, _ = _group(db, max_participants=2)
    kept = _member(db, gb, "kept@example.com")
    moved = _member(db, gb, "moved@example.com")
    moved.email_verified = False
    db.commit()
    assert goal_flap.participant_emails(db, gb) == [kept.email]
