"""MEH-4802 — people who joined a group buy off the site (WhatsApp, phone).

Before: the caps counted the site's joins only, so a group with 12 places and 5
people from WhatsApp went on selling all 12 on the site.

Sapir's decision (24/12/2026): off-site people count toward the minimum too,
and the page says how many they are. The price and its tiers read the site's
units only.
"""

from datetime import timedelta
from decimal import Decimal

import pytest
from fastapi import BackgroundTasks

import app.services.group_buy_join_mails as group_buys_router
import app.routers.group_buy_capacity as capacity_router
import app.services.group_buy_capacity as capacity
import app.services.group_buy_expiry as expiry
import app.services.group_buy_goal_flap as goal_flap
from app.models.models import GroupBuyCommit, GroupBuyWaitlist
from app.services import group_buy_notifications as notifications
from app.services import group_buy_pricing as pricing
from app.services.group_buy_delist import withdraw_user_commits
from app.services.group_buy_pickup_text import pickup_window
from app.utils.clock import utc_now
from conftest import auth_header, make_user
from test_group_buys_api import _make_group_buy, _producer_user


@pytest.fixture
def mail(monkeypatch):
    calls = []
    monkeypatch.setattr(
        capacity,
        "send_waitlist_place",
        lambda email, *a, **kw: calls.append(("place", email)),
    )
    monkeypatch.setattr(
        capacity,
        "send_late_joiner_to_producer",
        lambda *a, **kw: calls.append(("late",)),
    )
    monkeypatch.setattr(
        group_buys_router,
        "send_funded_notifications",
        lambda owner, emails, *a, **kw: calls.append(("funded", sorted(emails))),
    )
    monkeypatch.setattr(
        group_buys_router,
        "notify_participant_joined",
        lambda email, title, qty, joined, goal, *a, **kw: calls.append(
            ("joined", joined, goal)
        ),
    )
    monkeypatch.setattr(
        goal_flap,
        "send_below_goal_emails",
        lambda emails, *a, **kw: calls.append(("below", emails)),
    )
    return calls


def _group(db, *, outside=(0, 0), **kw):
    producer, owner = _producer_user(db, email="owner4802@example.com")
    max_units = kw.pop("max_units", None)
    kw.setdefault("min_participants", 10)
    gb = _make_group_buy(db, producer, **kw)
    gb.max_units = max_units
    gb.outside_participants, gb.outside_units = outside
    db.commit()
    return gb, owner


def _member(db, gb, email, quantity=1):
    user = make_user(db, email=email)
    db.add(GroupBuyCommit(group_buy_id=gb.id, user_id=user.id, quantity=quantity))
    db.commit()
    return user


def _join(client, gb, user, quantity=1):
    return client.post(
        f"/group-buys/{gb.id}/commit",
        json={"quantity": quantity},
        headers=auth_header(user),
    )


def _settings(client, gb, owner, **body):
    return client.patch(
        f"/group-buys/{gb.id}/settings", json=body, headers=auth_header(owner)
    )


# --- the caps ---------------------------------------------------------------


def test_off_site_people_fill_the_people_cap(client, db, mail):
    gb, _ = _group(
        db, min_participants=5, max_participants=6, outside=(5, 0), status="funded"
    )
    assert _join(client, gb, make_user(db, email="a@example.com")).status_code == 201
    r = _join(client, gb, make_user(db, email="b@example.com"))
    assert r.status_code == 400 and r.json()["detail"]["code"] == "group_buy_full"


def test_off_site_units_fill_the_units_cap(client, db, mail):
    gb, _ = _group(db, max_units=10, outside=(1, 7))
    r = _join(client, gb, make_user(db, email="a@example.com"), quantity=4)
    assert r.status_code == 400 and r.json()["detail"]["params"]["units_left"] == 3
    assert (
        _join(client, gb, make_user(db, email="b@example.com"), quantity=3).status_code
        == 201
    )


def test_the_page_says_how_many_joined_off_the_site_and_keeps_units_private(client, db):
    gb, owner = _group(db, max_units=10, outside=(4, 7))
    page = client.get(f"/group-buys/{gb.id}").json()
    assert (page["commits_count"], page["outside_participants"]) == (0, 4)
    assert page["units_left"] == 3 and page["outside_units"] is None
    mine = client.get("/producers/me/group-buys", headers=auth_header(owner)).json()[0]
    assert mine["outside_units"] == 7


def test_a_number_above_the_free_places_is_lowered_to_them(client, db, mail):
    gb, owner = _group(db, max_participants=12, max_units=8)
    _member(db, gb, "a@example.com", quantity=3)
    r = _settings(client, gb, owner, outside_participants=50, outside_units=50)
    assert r.status_code == 200
    assert (r.json()["outside_participants"], r.json()["outside_units"]) == (11, 5)


@pytest.mark.parametrize("field, taken", [("max_participants", 5), ("max_units", 9)])
def test_a_cap_below_site_and_off_site_together_is_refused(
    client, db, mail, field, taken
):
    gb, owner = _group(db, min_participants=2, outside=(3, 6), status="funded")
    _member(db, gb, "a@example.com", quantity=2)
    _member(db, gb, "b@example.com", quantity=1)
    assert _settings(client, gb, owner, **{field: taken - 1}).status_code == 400
    assert _settings(client, gb, owner, **{field: taken}).status_code == 200


def test_null_leaves_the_number_as_it_was(client, db, mail):
    gb, owner = _group(db, outside=(3, 6))
    assert (
        _settings(
            client, gb, owner, outside_participants=None, outside_units=None
        ).status_code
        == 200
    )
    db.refresh(gb)
    assert (gb.outside_participants, gb.outside_units) == (3, 6)


@pytest.mark.parametrize("value", [-1, 10001, 2.5, "x"])
def test_number_bounds(client, db, value):
    gb, owner = _group(db)
    assert _settings(client, gb, owner, outside_participants=value).status_code == 422


def test_a_stranger_cannot_write_the_number(client, db):
    gb, _ = _group(db)
    stranger = make_user(db, email="stranger@example.com")
    assert _settings(client, gb, stranger, outside_participants=3).status_code == 403


# --- the waitlist -----------------------------------------------------------


@pytest.mark.parametrize(
    "caps, outside, lower",
    [
        ({"max_participants": 12}, (12, 0), {"outside_participants": 11}),
        ({"max_units": 6}, (2, 6), {"outside_units": 5}),
    ],
)
def test_a_lower_number_offers_the_freed_place(  # noqa: PLR0913 — fixtures and cases
    client, db, mail, caps, outside, lower
):
    gb, owner = _group(db, outside=outside, **caps)
    waiting = make_user(db, email="w@example.com")
    r = client.post(
        f"/group-buys/{gb.id}/waitlist", json={}, headers=auth_header(waiting)
    )
    assert r.status_code == 201
    field, value = next(iter(lower.items()))
    _settings(client, gb, owner, **{field: value + 1})
    assert ("place", "w@example.com") not in mail  # unchanged number, no offer
    assert _settings(client, gb, owner, **lower).status_code == 200
    assert ("place", "w@example.com") in mail
    assert (
        db.query(GroupBuyWaitlist).filter_by(group_buy_id=gb.id).one().offered_at
        is not None
    )


# --- the minimum ------------------------------------------------------------


def test_off_site_people_count_toward_the_minimum_when_someone_joins(client, db, mail):
    gb, _ = _group(db, min_participants=10, outside=(8, 0))
    first = _join(client, gb, make_user(db, email="a@example.com", email_verified=True))
    assert first.json()["status"] == "open" and ("joined", 9, 10) in mail
    second = _join(client, gb, make_user(db, email="b@example.com"))
    assert second.json()["status"] == "funded"
    assert ("funded", ["a@example.com", "b@example.com"]) in mail


def test_raising_the_number_to_the_minimum_opens_the_price_and_tells_once(
    client, db, mail
):
    gb, owner = _group(db, min_participants=5)
    _member(db, gb, "a@example.com")
    assert (
        _settings(client, gb, owner, outside_participants=3).json()["status"] == "open"
    )
    assert mail == []
    assert (
        _settings(client, gb, owner, outside_participants=4).json()["status"]
        == "funded"
    )
    assert (
        _settings(client, gb, owner, outside_participants=6).json()["status"]
        == "funded"
    )
    assert [c for c in mail if c[0] == "funded"] == [("funded", ["a@example.com"])]


def test_lowering_the_number_below_the_minimum_reopens_the_group(client, db, mail):
    gb, owner = _group(db, min_participants=5, outside=(4, 0), status="funded")
    gb.funded_notified_at = utc_now()
    db.commit()
    _member(db, gb, "a@example.com")
    assert (
        _settings(client, gb, owner, outside_participants=3).json()["status"] == "open"
    )
    assert ("below", ["a@example.com"]) in mail


def test_the_funded_email_names_a_pickup_time_sent_in_the_same_save(
    client, db, monkeypatch
):
    """MEH-4467: one save moves the pickup and opens the price. The funded
    email used to be queued before the new time was set and named the old one."""
    sent = []
    monkeypatch.setattr(
        group_buys_router,
        "send_funded_notifications",
        lambda *a, **kw: sent.append(kw["pickup"]["he"]),
    )
    monkeypatch.setattr(capacity_router, "send_pickup_changed", lambda *a, **kw: None)
    gb, owner = _group(db, min_participants=2)
    _member(db, gb, "a@example.com")
    starts = gb.deadline + timedelta(days=1)
    ends = starts + timedelta(hours=3)
    r = _settings(
        client,
        gb,
        owner,
        outside_participants=1,
        pickup_starts_at=starts.isoformat(),
        pickup_ends_at=ends.isoformat(),
    )
    assert r.status_code == 200 and r.json()["status"] == "funded"
    assert len(sent) == 1 and pickup_window(starts, ends) in sent[0]


def test_on_the_last_day_the_number_cannot_take_the_group_below_the_minimum(
    client, db, mail
):
    soon = utc_now() + timedelta(hours=5)
    gb, owner = _group(
        db, min_participants=5, outside=(5, 0), status="funded", deadline=soon
    )
    _member(db, gb, "a@example.com")
    assert _settings(client, gb, owner, outside_participants=4).status_code == 200
    r = _settings(client, gb, owner, outside_participants=3)
    assert r.status_code == 400
    assert r.json()["detail"]["code"] == "group_buy_last_call_outside_refused"
    db.refresh(gb)
    assert (gb.outside_participants, gb.status) == (4, "funded")


def test_a_leave_keeps_the_group_at_its_goal_when_off_site_people_cover_it(
    client, db, mail
):
    soon = utc_now() + timedelta(hours=5)
    gb, _ = _group(
        db, min_participants=5, outside=(5, 0), status="funded", deadline=soon
    )
    a = _member(db, gb, "a@example.com")
    assert (
        client.delete(f"/group-buys/{gb.id}/commit", headers=auth_header(a)).status_code
        == 200
    )
    db.refresh(gb)
    assert gb.status == "funded"


def test_a_deleted_account_keeps_the_group_at_its_goal_too(db):
    gb, _ = _group(db, min_participants=5, outside=(5, 0), status="funded")
    withdraw_user_commits(db, _member(db, gb, "a@example.com"), BackgroundTasks())
    assert gb.status == "funded"


# --- the price --------------------------------------------------------------


def test_off_site_units_never_lower_the_price(client, db):
    gb, _ = _group(db, outside=(3, 40))
    gb.price_tiers = [{"min_units": 20, "price": 80}]
    db.commit()
    _member(db, gb, "a@example.com", quantity=5)
    page = client.get(f"/group-buys/{gb.id}").json()
    assert Decimal(page["current_unit_price"]) == 90
    assert page["next_tier"]["units_needed"] == 15
    gb.status = "funded"
    assert pricing.freeze_final_price(gb, pricing.committed_units(gb.commits)) == 90


def test_a_tier_or_bulk_price_the_site_can_no_longer_reach_is_not_promised(client, db):
    gb, _ = _group(db, max_units=30, outside=(3, 15))
    gb.price_tiers = [{"min_units": 20, "price": 80}]
    gb.bulk_min_units, gb.bulk_price_per_unit = 16, 70
    db.commit()
    page = client.get(f"/group-buys/{gb.id}").json()
    assert page["next_tier"] is None and page["bulk_min_units"] is None


@pytest.mark.parametrize(
    "someone_left, says",
    [(True, "מישהו עזב את הקבוצה"), (False, "עדכן את מספר המצטרפים")],
)
def test_the_below_goal_email_says_what_really_happened(
    monkeypatch, someone_left, says
):
    """Nobody left when the business lowered its own number."""
    sent = []
    monkeypatch.setattr(
        goal_flap, "send_email", lambda *a, **kw: sent.append(str((a, kw)))
    )
    goal_flap.send_below_goal_emails(
        ["a@example.com"], "קמח", "טחנה", "gb", someone_left=someone_left
    )
    assert len(sent) == 1 and says in sent[0]
    assert ("מישהו עזב" in sent[0]) is someone_left


# --- an empty group, and the business's own numbers --------------------------


def test_off_site_people_alone_do_not_spend_the_one_time_email(client, db, mail):
    gb, owner = _group(db, min_participants=5)
    first = _settings(client, gb, owner, outside_participants=50)  # a typo for 5
    assert first.json()["status"] == "funded"
    assert (
        _settings(client, gb, owner, outside_participants=4).json()["status"] == "open"
    )
    assert mail == []
    joined = _join(client, gb, make_user(db, email="a@example.com"))
    assert joined.json()["status"] == "funded"
    assert ("funded", ["a@example.com"]) in mail


def test_who_joins_after_off_site_people_opened_the_price_hears_of_a_drop(
    client, db, mail
):
    gb, owner = _group(db, min_participants=5)
    _settings(client, gb, owner, outside_participants=5)
    _join(client, gb, make_user(db, email="a@example.com"))
    assert ("funded", ["a@example.com"]) in mail  # the late joiner's own email
    _settings(client, gb, owner, outside_participants=1)
    assert ("below", ["a@example.com"]) in mail


def test_a_return_to_the_goal_with_nobody_on_the_site_keeps_its_email(client, db, mail):
    gb, owner = _group(db, min_participants=5, outside=(4, 0))
    gb.funded_notified_at = gb.below_goal_notified_at = utc_now()
    db.commit()
    _settings(client, gb, owner, outside_participants=5)
    db.refresh(gb)
    assert gb.status == "funded" and gb.refunded_notified_at is None


def test_the_business_emails_count_everyone(client, db, monkeypatch):
    told = {}
    monkeypatch.setattr(
        group_buys_router,
        "send_funded_notifications",
        lambda *a, **kw: told.update(funded=kw.get("joined", told.get("funded"))),
    )
    monkeypatch.setattr(
        capacity,
        "send_late_joiner_to_producer",
        lambda owner, title, people, units, *a, **kw: told.update(late=(people, units)),
    )
    gb, _ = _group(db, min_participants=5, outside=(4, 7), max_units=50)
    _join(client, gb, make_user(db, email="a@example.com"), quantity=2)
    _join(client, gb, make_user(db, email="b@example.com"), quantity=3)
    assert told == {"funded": 5, "late": (6, 12)}


def test_the_funded_email_to_the_business_carries_the_total(monkeypatch):
    sent = []
    monkeypatch.setattr(
        notifications, "notify_producer_funded", lambda *a, **kw: sent.append(a[2])
    )
    send = notifications.send_funded_notifications
    send("o@example.com", [], "t", "p", "g", "x", joined=9)
    send("o@example.com", [], "t", "p", "g", "x")
    assert sent == [9, 0]


def _news(monkeypatch):
    sent = []
    monkeypatch.setattr(
        goal_flap, "send_business_news", lambda emails, news, **kw: sent.append(news)
    )
    return sent


def test_the_drop_and_return_emails_to_the_business_count_everyone(
    client, db, mail, monkeypatch
):
    sent = _news(monkeypatch)
    gb, _ = _group(db, outside=(5, 0), min_participants=7, status="funded")
    stays, leaves = (_member(db, gb, f"flap{i}-4802@example.com") for i in range(2))
    gb.funded_notified_at = utc_now()
    db.commit()
    url = f"/group-buys/{gb.id}/commit"
    assert client.delete(url, headers=auth_header(leaves)).status_code == 200
    assert _join(client, gb, leaves).status_code == 201
    assert [kind for kind, *_ in sent] == [
        "group_buy_below_goal_business",
        "group_buy_back_at_goal_business",
    ]
    assert "6 הצטרפויות" in sent[0][2] and "7 הצטרפויות" in sent[1][2]


def test_a_drop_by_its_own_number_is_not_mailed_to_the_business(
    client, db, mail, monkeypatch
):
    sent = _news(monkeypatch)
    gb, owner = _group(db, outside=(5, 0), min_participants=6, status="funded")
    member = _member(db, gb, "own4802@example.com")
    gb.funded_notified_at = utc_now()
    db.commit()
    assert _settings(client, gb, owner, outside_participants=2).status_code == 200
    assert sent == []  # its text says a join was cancelled, and none was
    assert ("below", [member.email]) in mail


@pytest.mark.parametrize(
    ("joins", "outside", "end"),
    [
        (3, 0, "שלחנו על זה מייל למי שהצטרפו."),
        (5, 2, "שלחנו על זה מייל רק למי שהצטרפו באתר."),
        (2, 2, "מי שהצטרפו מחוץ לאתר לא קיבלו מאיתנו מייל."),
    ],
)
def test_the_closed_email_says_who_was_told(joins, outside, end):
    _, _, body = notifications.business_closed_below_goal("דבש", joins, 9, outside)
    assert "מתוך 9 הנדרשות" in body and end in body


def test_the_expiry_job_counts_off_site_people(db, monkeypatch):
    seen = []
    monkeypatch.setattr(expiry, "notify_participant_expired", lambda *a, **kw: None)
    monkeypatch.setattr(
        expiry, "send_business_news", lambda emails, news, **kw: seen.append(news[2])
    )
    gb, _ = _group(
        db, outside=(4, 0), min_participants=9, deadline=utc_now() - timedelta(hours=1)
    )
    _member(db, gb, "late4802@example.com")
    assert expiry.expire_unfunded_group_buys(db) == 1
    assert "5 הצטרפויות" in seen[0] and "רק למי שהצטרפו באתר" in seen[0]
