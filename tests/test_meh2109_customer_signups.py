"""MEH-2109: the customer MCP server takes a place for her.

Over HTTP, as an assistant calls it: an event, a workshop and a surprise bag.
Every write is preview then confirm; her name, phone and email come from the
connection's account; the registration's cancel link never appears in an
answer; a repeated confirm books nothing twice.
"""

import json
from datetime import timedelta

import pytest

from app.config import settings
from app.models.events import Registration
from app.models.models import RescueOrder
from app.routers import registrations as registrations_module
from app.services.mcp_output_docs import undocumented
from app.utils.clock import israel_today
from tests._queued_mail import route_queued_mail_to_senders
from tests.test_meh2109_customer_order_tools import (
    _buyer,
    _call,
    _connect,
    _error,
    _ok,
)
from tests.test_meh2763_registrations import _event, _experience, _owner, _signup
from tests.test_rescue import _seed_offer, rescue_on, shop  # noqa: F401

SCOPES = "orders:read orders:write signups:write"


@pytest.fixture
def mails(monkeypatch):
    route_queued_mail_to_senders(monkeypatch)
    sent = []
    for name in (
        "send_visitor_confirmation",
        "send_waitlist_confirmation",
        "send_owner_new_registration",
    ):
        monkeypatch.setattr(
            registrations_module,
            name,
            lambda to, m, test_cause=False, _n=name: sent.append((_n, to)),
        )
    monkeypatch.setenv("MCP_CUSTOMER_ENABLED", "1")
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)
    return sent


def _her(client, db, scope=SCOPES, **over):
    user = _buyer(db)
    user.email_verified = True
    for key, value in over.items():
        setattr(user, key, value)
    db.commit()
    return user, _connect(client, user, scope)


def _rows(db, user):
    db.expire_all()
    return db.query(Registration).filter(Registration.email == user.email).all()


def _confirm(client, token, name, args):
    preview = _ok(_call(client, token, name, args))
    return preview, {
        **args,
        "confirm": True,
        "confirm_token": preview["confirm_token"],
    }


# --- events -------------------------------------------------------------------


def test_an_event_is_previewed_then_booked_once(client, db, mails):
    owner = _owner(db, email="o1@example.com")
    ev = _event(db, owner, max_participants=10)
    user, token = _her(client, db)
    args = {"event_id": str(ev.id), "party_size": 2}

    preview, confirmed = _confirm(client, token, "sign_up_for_event", args)
    assert preview["applied"] is False and preview["outcome"] == "registered"
    assert preview["sent_to_business"] == ["name", "phone", "email"]
    assert "0501234567" not in json.dumps(preview)
    assert user.email not in json.dumps(preview)
    assert preview["places_left"] == 10
    assert _rows(db, user) == [] and mails == []

    done = _ok(_call(client, token, "sign_up_for_event", confirmed))
    assert done["applied"] is True and done["outcome"] == "registered"
    (row,) = _rows(db, user)
    assert row.party_size == 2
    # The cancel link is in her email only.
    assert str(row.cancel_token) not in json.dumps([preview, done])
    assert {kind for kind, _ in mails} == {
        "send_visitor_confirmation",
        "send_owner_new_registration",
    }

    again = _ok(_call(client, token, "sign_up_for_event", confirmed))
    assert again["already_signed_up"] is True
    assert "party size 2" in again["next_step"]
    assert "not saved" not in again["next_step"]
    # MEH-4821: another number changes nothing, and the answer says so.
    more = _ok(_call(client, token, "sign_up_for_event", args | {"party_size": 3}))
    assert "party size 2" in more["next_step"]
    assert "new number (3) was not saved" in more["next_step"]
    assert "same email and phone and the new number" in more["next_step"]
    # An app that gives no number asked for nothing new.
    no_number = {key: value for key, value in args.items() if key != "party_size"}
    plain = _ok(_call(client, token, "sign_up_for_event", no_number))
    assert "party size 2" in plain["next_step"]
    assert "not saved" not in plain["next_step"]
    for answer in (preview, done, again, more):
        assert undocumented("sign_up_for_event", answer) == []
    assert len(_rows(db, user)) == 1


def test_confirm_without_the_preview_token_books_nothing(client, db, mails):
    owner = _owner(db, email="o2@example.com")
    ev = _event(db, owner)
    user, token = _her(client, db)
    args = {"event_id": str(ev.id), "confirm": True, "confirm_token": "x"}
    assert "preview" in _error(_call(client, token, "sign_up_for_event", args))
    assert _rows(db, user) == []


def test_a_changed_count_needs_a_new_preview(client, db, mails):
    owner = _owner(db, email="o3@example.com")
    ev = _event(db, owner)
    user, token = _her(client, db)
    _, confirmed = _confirm(client, token, "sign_up_for_event", {"event_id": str(ev.id)})
    confirmed["party_size"] = 3
    _error(_call(client, token, "sign_up_for_event", confirmed))
    assert _rows(db, user) == []


def test_a_full_event_books_the_waitlist_only_when_she_asks(client, db, mails):
    owner = _owner(db, email="o4@example.com")
    ev = _event(db, owner, max_participants=1)
    user, token = _her(client, db)
    args = {"event_id": str(ev.id), "party_size": 2}

    preview = _ok(_call(client, token, "sign_up_for_event", args))
    assert preview["outcome"] == "waitlisted" and "confirm_token" not in preview

    _, confirmed = _confirm(
        client, token, "sign_up_for_event", {**args, "waitlist": True}
    )
    done = _ok(_call(client, token, "sign_up_for_event", confirmed))
    assert done["outcome"] == "waitlisted"
    assert [r.status for r in _rows(db, user)] == ["waitlisted"]


def test_a_connection_without_the_scope_is_told_to_reconnect(client, db, mails):
    owner = _owner(db, email="o5@example.com")
    ev = _event(db, owner)
    user, token = _her(client, db, scope="orders:read orders:write")
    text = _error(_call(client, token, "sign_up_for_event", {"event_id": str(ev.id)}))
    assert "connect" in text.lower()
    assert _rows(db, user) == []


@pytest.mark.parametrize("over", [{"email_verified": False}, {"phone": None}])
def test_an_account_missing_a_detail_is_sent_to_the_site(client, db, mails, over):
    owner = _owner(db, email="o6@example.com")
    ev = _event(db, owner)
    user, token = _her(client, db, **over)
    _error(_call(client, token, "sign_up_for_event", {"event_id": str(ev.id)}))
    assert _rows(db, user) == []


def test_an_argument_cannot_name_somebody_else(client, db, mails):
    owner = _owner(db, email="o7@example.com")
    ev = _event(db, owner)
    _, token = _her(client, db)
    args = {"event_id": str(ev.id), "email": "someone@example.com"}
    assert "email" in _error(_call(client, token, "sign_up_for_event", args))


def test_the_fourth_sign_up_in_an_hour_is_refused(client, db, mails):
    owner = _owner(db, email="o8@example.com")
    user, token = _her(client, db)
    for n in range(4):
        ev = _event(db, owner, title=f"אירוע {n}")
        _, confirmed = _confirm(
            client, token, "sign_up_for_event", {"event_id": str(ev.id)}
        )
        response = _call(client, token, "sign_up_for_event", confirmed)
        if n < 3:
            _ok(response)
        else:
            _error(response)
    assert len(_rows(db, user)) == 3


def _cancel(db, user):
    for row in _rows(db, user):
        row.status = "cancelled"
    db.commit()


def test_a_replayed_confirm_does_not_book_again_after_a_cancel(client, db, mails):
    owner = _owner(db, email="o11@example.com")
    ev = _event(db, owner)
    user, token = _her(client, db)
    _, confirmed = _confirm(client, token, "sign_up_for_event", {"event_id": str(ev.id)})
    _ok(_call(client, token, "sign_up_for_event", confirmed))
    _cancel(db, user)
    _error(_call(client, token, "sign_up_for_event", confirmed))
    assert [r.status for r in _rows(db, user)] == ["cancelled"]


def test_a_waitlisted_customer_takes_a_freed_place(client, db, mails):
    owner = _owner(db, email="o12@example.com")
    ev = _event(db, owner, max_participants=1)
    other = client.post(f"/events/{ev.id}/registrations", json=_signup())
    assert other.status_code == 201, other.text
    user, token = _her(client, db)
    args = {"event_id": str(ev.id), "waitlist": True}
    _, confirmed = _confirm(client, token, "sign_up_for_event", args)
    _ok(_call(client, token, "sign_up_for_event", confirmed))
    still = _ok(_call(client, token, "sign_up_for_event", {"event_id": str(ev.id)}))
    assert still["already_signed_up"] is True and still["outcome"] == "waitlisted"

    ev.max_participants = 5
    db.commit()
    _, confirmed = _confirm(client, token, "sign_up_for_event", {"event_id": str(ev.id)})
    done = _ok(_call(client, token, "sign_up_for_event", confirmed))
    assert done["outcome"] == "registered"
    assert [r.status for r in _rows(db, user)] == ["registered"]


# --- workshops ----------------------------------------------------------------


def test_a_workshop_with_dates_asks_which_one_then_books_it(client, db, mails):
    owner = _owner(db, email="o9@example.com")
    first = str(israel_today() + timedelta(days=3))
    second = str(israel_today() + timedelta(days=10))
    ex = _experience(
        db,
        owner,
        event_date=israel_today() + timedelta(days=3),
        is_recurring=True,
        sessions=[
            {"date": first, "time": "18:00"},
            {"date": second, "time": "18:00"},
        ],
    )
    user, token = _her(client, db)
    args = {"experience_id": str(ex.id)}

    asked = _ok(_call(client, token, "sign_up_for_experience", args))
    assert [d["session_date"] for d in asked["choose_a_date"]] == [first, second]
    assert undocumented("sign_up_for_experience", asked) == []

    chosen = {**args, "session_date": second, "session_time": "18:00"}
    preview, confirmed = _confirm(client, token, "sign_up_for_experience", chosen)
    assert preview["date"] == second
    done = _ok(_call(client, token, "sign_up_for_experience", confirmed))
    assert done["outcome"] == "registered"
    (row,) = _rows(db, user)
    assert str(row.session_date) == second


def test_a_workshop_by_arrangement_records_her_interest(client, db, mails):
    owner = _owner(db, email="o10@example.com")
    ex = _experience(db, owner, by_arrangement=True)
    user, token = _her(client, db)
    preview, confirmed = _confirm(
        client, token, "sign_up_for_experience", {"experience_id": str(ex.id)}
    )
    assert preview["outcome"] == "interested" and preview["date"] is None
    done = _ok(_call(client, token, "sign_up_for_experience", confirmed))
    assert done["outcome"] == "interested"
    more = {"experience_id": str(ex.id), "party_size": 3}
    again = _ok(_call(client, token, "sign_up_for_experience", more))
    assert "party size 1" in again["next_step"]
    assert "new number (3) was not saved" in again["next_step"]
    assert "sends the sign-up form" not in again["next_step"]
    assert "No email" in done["next_step"]
    again = _ok(_call(client, token, "sign_up_for_experience", confirmed))
    assert again["already_signed_up"] is True


def test_a_date_on_a_one_off_workshop_is_not_shown_back_to_her(client, db, mails):
    owner = _owner(db, email="o13@example.com")
    ex = _experience(db, owner)
    _, token = _her(client, db)
    args = {
        "experience_id": str(ex.id),
        "session_date": str(israel_today() + timedelta(days=20)),
        "session_time": "18:00",
    }
    preview = _ok(_call(client, token, "sign_up_for_experience", args))
    assert preview["date"] == str(ex.event_date)


def test_a_bad_count_is_named(client, db, mails):
    owner = _owner(db, email="o14@example.com")
    ev = _event(db, owner)
    _, token = _her(client, db)
    args = {"event_id": str(ev.id), "party_size": "two"}
    assert "party_size" in _error(_call(client, token, "sign_up_for_event", args))


# --- surprise bags ------------------------------------------------------------


@pytest.fixture
def bag(db, shop, rescue_on, mails, monkeypatch):  # noqa: F811
    monkeypatch.setattr(
        "app.services.rescue_emails.send_email",
        lambda *a, **kw: mails.append(("rescue", a, kw)),
    )
    monkeypatch.setattr(
        "app.services.rescue_business_emails.send_email",
        lambda *a, **kw: mails.append(("rescue_business", a, kw)),
    )
    return _seed_offer(db, shop["location"], qty_total=4)


def _orders(db, user):
    db.expire_all()
    return db.query(RescueOrder).filter(RescueOrder.user_id == user.id).all()


def test_a_bag_is_previewed_then_reserved_once(client, db, bag, mails):
    user, token = _her(client, db)
    args = {"offer_id": str(bag.id), "qty": 1}

    preview, confirmed = _confirm(client, token, "reserve_rescue_bag", args)
    assert preview["total_ils"] == 15 and preview["you_already_hold"] == 0
    assert _orders(db, user) == [] and mails == []

    done = _ok(_call(client, token, "reserve_rescue_bag", confirmed))
    (order,) = _orders(db, user)
    assert done["pickup_code"] == order.pickup_code
    recipients = json.dumps([m[1:] for m in mails], default=str, ensure_ascii=False)
    assert user.email in recipients and "owner@example.com" in recipients

    again = _ok(_call(client, token, "reserve_rescue_bag", confirmed))
    assert again["already_reserved"] is True
    for answer in (preview, done, again):
        assert undocumented("reserve_rescue_bag", answer) == []
    assert len(_orders(db, user)) == 1


def test_a_second_bag_needs_its_own_preview(client, db, bag, mails):
    user, token = _her(client, db)
    args = {"offer_id": str(bag.id), "qty": 1}
    _, confirmed = _confirm(client, token, "reserve_rescue_bag", args)
    _ok(_call(client, token, "reserve_rescue_bag", confirmed))

    preview, second = _confirm(client, token, "reserve_rescue_bag", args)
    assert preview["you_already_hold"] == 1
    _ok(_call(client, token, "reserve_rescue_bag", second))
    assert len(_orders(db, user)) == 2


def test_a_replayed_bag_confirm_does_not_reserve_after_a_cancel(client, db, bag, mails):
    user, token = _her(client, db)
    args = {"offer_id": str(bag.id), "qty": 1}
    _, confirmed = _confirm(client, token, "reserve_rescue_bag", args)
    _ok(_call(client, token, "reserve_rescue_bag", confirmed))
    (order,) = _orders(db, user)
    order.status = "cancelled"
    db.commit()
    _error(_call(client, token, "reserve_rescue_bag", confirmed))
    assert len(_orders(db, user)) == 1


def test_the_bag_preview_refuses_what_reserving_would(client, db, bag, mails):
    user, token = _her(client, db)
    args = {"offer_id": str(bag.id), "qty": 2}
    preview, confirmed = _confirm(client, token, "reserve_rescue_bag", args)
    assert "sent_to_business" not in preview
    _ok(_call(client, token, "reserve_rescue_bag", confirmed))
    one_more = {"offer_id": str(bag.id), "qty": 1}
    assert "שני סלים" in _error(_call(client, token, "reserve_rescue_bag", one_more))


def test_a_bag_with_the_wrong_token_is_not_reserved(client, db, bag, mails):
    user, token = _her(client, db)
    args = {"offer_id": str(bag.id), "confirm": True, "confirm_token": "x"}
    _error(_call(client, token, "reserve_rescue_bag", args))
    assert _orders(db, user) == []


def test_a_bag_needs_only_a_verified_email(client, db, bag, mails):
    """The connect page says so: no phone on the account, the bag still books."""
    user, token = _her(client, db, phone=None)
    args = {"offer_id": str(bag.id), "qty": 1}
    _, confirmed = _confirm(client, token, "reserve_rescue_bag", args)
    _ok(_call(client, token, "reserve_rescue_bag", confirmed))
    assert len(_orders(db, user)) == 1
