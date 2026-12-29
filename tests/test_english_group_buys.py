"""
Module:   test_english_group_buys
Purpose:  People in one group buy each get its emails in their own language: a
          member whose account last used the English site reads English and her
          links open English pages; the one beside her reads Hebrew.
Touches:  the test database, through the real routes, jobs and services; the
          send itself is caught.
Does NOT: check that the English says what the Hebrew says: a person read the
          two side by side (the PR). It does check that no text is missing.
Related:  backend/app/services/booking_copy*.py, buyer_language.CustomerEmail,
          group_buy_notifications.py, group_buy_goal_flap.py, group_buy_no_show.py
History:  MEH-4467 (creation)
"""

import re
from dataclasses import replace
from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi import BackgroundTasks

from app.config import settings
from app.data.site_languages import DEFAULT_LANGUAGE, LANGUAGES
from app.models.models import GroupBuyCommit, GroupBuyWaitlist, ProducerLocation
from app.services import (
    buyer_language,
    group_buy_capacity,
    group_buy_expiry,
    group_buy_goal_flap,
    group_buy_no_show,
    group_buy_notifications,
    group_buy_pickup_reminder,
)
from app.services import booking_copy as hebrew
from app.services.buyer_language import CustomerEmail, booking_words, email_language
from app.services.group_buy_delist import cancel_live_group_buys
from app.utils.clock import utc_now
from tests._test_group_buys_api__common import _make_group_buy, _producer_user
from tests.conftest import auth_header, make_user

HEBREW = re.compile(r"[\u0590-\u05FF]")
EN, HE = "en@example.com", "he@example.com"
SHOP, TITLE = "Hill Bakery", "Flour, 25 kg"


@pytest.fixture
def mails(monkeypatch):
    """(to, subject, body, html, kind) of every send."""
    out = []

    def fake(to, subject, body, html=None, **opts):
        out.append((str(to), subject, body, html, opts["kind"]))

    for module in (group_buy_notifications, group_buy_goal_flap, group_buy_no_show):
        monkeypatch.setattr(module, "send_email", fake)
    return out


@pytest.fixture
def group(db):
    producer, owner = _producer_user(db)
    producer.name, producer.city = SHOP, "חיפה"
    gb = _make_group_buy(db, producer, min_participants=2)
    gb.title = TITLE
    db.commit()
    return gb, owner


def _person(db, locale, address):
    user = make_user(db, email=address)
    user.locale, user.email_verified = locale, True
    db.commit()
    return user


def _members(db, gb, status="funded", second="en"):
    """An English reader and a Hebrew one, already in the group."""
    people = [_person(db, second, EN), _person(db, None, HE)]
    for user in people:
        db.add(GroupBuyCommit(group_buy_id=gb.id, user_id=user.id, quantity=1))
    gb.status = status
    gb.funded_notified_at = utc_now()
    db.commit()
    return people


def _join(client, gb, user):
    path = f"/group-buys/{gb.id}/commit"
    r = client.post(path, json={"quantity": 1}, headers=auth_header(user))
    assert r.status_code == 201, r.text


def _run(background_tasks):
    for task in background_tasks.tasks:
        task.func(*task.args, **task.kwargs)


# --- the way to each email ----------------------------------------------------


def _joined(client, db, gb, owner):
    gb.min_participants = 5
    db.commit()
    _join(client, gb, _person(db, None, HE))
    _join(client, gb, _person(db, "en", EN))


def _goal(client, db, gb, owner):
    db.add(
        GroupBuyCommit(group_buy_id=gb.id, user_id=_person(db, None, HE).id, quantity=1)
    )
    db.commit()
    _join(client, gb, _person(db, "en", EN))


def _late(client, db, gb, owner):
    gb.status, gb.funded_notified_at = "funded", utc_now()
    db.commit()
    _join(client, gb, _person(db, None, HE))
    _join(client, gb, _person(db, "en", EN))


def _below(client, db, gb, owner):
    _members(db, gb)
    gone = _person(db, "en", "gone@example.com")
    db.add(GroupBuyCommit(group_buy_id=gb.id, user_id=gone.id, quantity=1))
    gb.min_participants = 3
    db.commit()
    path = f"/group-buys/{gb.id}/commit"
    assert client.delete(path, headers=auth_header(gone)).status_code == 200


def _cancelled(client, db, gb, owner):
    _members(db, gb)
    path = f"/group-buys/{gb.id}/status"
    r = client.patch(path, json={"status": "cancelled"}, headers=auth_header(owner))
    assert r.status_code == 200, r.text


def _delisted(client, db, gb, owner):
    _members(db, gb)
    tasks = BackgroundTasks()
    assert cancel_live_group_buys(db, gb.producer, tasks) == 1
    _run(tasks)


def _expired(client, db, gb, owner):
    _members(db, gb, status="open")
    gb.deadline = utc_now() - timedelta(hours=1)
    db.commit()
    assert group_buy_expiry.expire_unfunded_group_buys(db) == 1


def _final_price(client, db, gb, owner):
    _members(db, gb)
    gb.deadline = utc_now() - timedelta(hours=1)
    gb.bulk_min_units, gb.bulk_price_per_unit = 10, 75
    db.commit()
    assert group_buy_expiry.freeze_tier_prices(db) == 1


def _place(client, db, gb, owner):
    gb.max_participants = 5
    for user in (_person(db, "en", EN), _person(db, None, HE)):
        db.add(GroupBuyWaitlist(group_buy_id=gb.id, user_id=user.id, quantity=1))
    db.commit()
    tasks = BackgroundTasks()
    assert group_buy_capacity.offer_freed_place(db, gb, tasks) == 2
    _run(tasks)


def _settings(client, gb, owner, **fields):
    path = f"/group-buys/{gb.id}/settings"
    r = client.patch(path, json=fields, headers=auth_header(owner))
    assert r.status_code == 200, r.text


def _pickup(client, db, gb, owner):
    _members(db, gb)
    _settings(
        client,
        gb,
        owner,
        pickup_starts_at="2099-12-04T07:00:00Z",
        pickup_ends_at="2099-12-04T11:00:00Z",
    )


def _allergens(client, db, gb, owner):
    _members(db, gb)
    _settings(client, gb, owner, allergens=["gluten"])


def _reminder(client, db, gb, owner):
    _members(db, gb)
    now = datetime(2099, 12, 3, 18, tzinfo=timezone.utc)
    gb.pickup_starts_at = datetime(2099, 12, 4, 7, tzinfo=timezone.utc)
    gb.pickup_ends_at = datetime(2099, 12, 4, 11, tzinfo=timezone.utc)
    db.commit()
    assert group_buy_pickup_reminder.send_pickup_reminders(db, now) == 1


def _no_show(client, db, gb, owner):
    _members(db, gb)
    gb.pickup_starts_at = utc_now() - timedelta(hours=5)
    gb.pickup_ends_at = utc_now() - timedelta(hours=2)
    db.commit()
    for row in db.query(GroupBuyCommit).filter_by(group_buy_id=gb.id).all():
        path = f"/group-buys/{gb.id}/commits/{row.id}/no-show"
        r = client.post(path, headers=auth_header(owner))
        assert r.status_code == 200, r.text


EMAILS = {
    "group_buy_join_confirmed": _joined,
    "group_buy_goal_reached": _goal,
    "group_buy_below_goal": _below,
    "group_buy_cancelled": _cancelled,
    "group_buy_expired": _expired,
    "group_buy_final_price": _final_price,
    "group_buy_waitlist_place": _place,
    "group_buy_pickup_changed": _pickup,
    "group_buy_allergens_changed": _allergens,
    "group_buy_pickup_reminder": _reminder,
    "group_buy_no_show": _no_show,
}
WAYS = [*EMAILS.items(), ("group_buy_goal_reached", _late)]
WAYS += [("group_buy_cancelled", _delisted)]


def _one(mails, address, kind):
    [mail] = [m for m in mails if m[0] == address and m[4] == kind]
    return mail


@pytest.fixture
def told(request, client, db, group, mails):
    """The mails after one way to one kind of email ran for real."""
    kind, way = request.param
    gb, owner = group
    way(client, db, gb, owner)
    return kind, mails


@pytest.mark.parametrize("told", WAYS, indirect=True, ids=lambda w: w[1].__name__)
def test_each_member_reads_her_own_language(told):
    kind, mails = told

    _, subject, body, html, _ = _one(mails, EN, kind)
    assert not HEBREW.search(subject + body + html), body
    assert TITLE in subject + body
    assert '<html dir="ltr" lang="en">' in html
    links = re.findall(re.escape(settings.frontend_url) + r"[^\s\"<]*", body + html)
    assert links and all(x.startswith(f"{settings.frontend_url}/en/") for x in links)

    _, subject, body, html, _ = _one(mails, HE, kind)
    assert HEBREW.search(subject) and "/en/" not in body + (html or "")
    assert "Hello" not in body


def test_the_business_still_reads_hebrew(client, db, group, mails):
    gb, owner = group
    owner.locale = "en"
    db.commit()
    _goal(client, db, gb, owner)
    _, subject, body, html, _ = _one(mails, owner.email, "group_buy_funded")
    assert HEBREW.search(subject) and "Hello" not in body and html is None


def test_the_pickup_point_and_its_note_reach_her_in_english(client, db, group, mails):
    gb, owner = group
    point = ProducerLocation(
        producer_id=gb.producer_id,
        kind="branch",
        address="10 Prophets St",
        city="חיפה",
    )
    db.add(point)
    db.flush()
    gb.pickup_location_id = point.id
    gb.pickup_note = "Map: see https://x.example/m before you come"
    db.commit()
    _pickup(client, db, gb, owner)
    _, subject, body, html, _ = _one(mails, EN, "group_buy_pickup_changed")
    assert "Where: 10 Prophets St, Haifa" in body
    assert "Pickup details: Map: see https://x.example/m" in body
    assert ">Open link<" in html and not HEBREW.search(subject + body + html)
    assert "10 Prophets St, חיפה" in _one(mails, HE, "group_buy_pickup_changed")[2]


def test_a_page_that_cannot_be_drawn_costs_nobody_an_email(mails, monkeypatch):
    def broken(*a, **k):
        raise ValueError("no page")

    monkeypatch.setattr(buyer_language, "text_to_html", broken)
    people = [CustomerEmail(EN, "en"), CustomerEmail("b@example.com", "en")]
    group_buy_goal_flap.send_below_goal_emails(people, TITLE, SHOP, "g")
    assert [m[0] for m in mails] == people and mails[0][3] is None


def test_who_may_have_paid_is_told_in_english_whom_to_ask(mails):
    who = CustomerEmail(EN, "en")
    for delisted in (False, True):
        group_buy_notifications.send_cancelled_notifications(
            [who], TITLE, SHOP, "g", delisted=delisted, payers=[EN], producer_id="p"
        )
    group_buy_notifications.notify_participant_expired(
        who, TITLE, SHOP, may_have_paid=True, producer_id="p"
    )
    assert len(mails) == 3
    for _, _, body, html, _ in mails:
        assert f"the money went straight to {SHOP}" in body
        assert not HEBREW.search(body + html)
    # She has no page left to reach the business by.
    assert "Write to us: contact@" in mails[1][2]


def test_a_second_no_show_says_in_english_when_she_may_join_again(mails):
    group_buy_no_show.send_group_buy_no_show_email(
        CustomerEmail(EN, "en"), SHOP, TITLE, active=2, open_again=date(2027, 1, 8)
    )
    [(_, _, body, html, _)] = mails
    assert "You can join again from Friday, 08.01.2027." in body
    assert not HEBREW.search(body + html)


def test_an_address_stays_an_address():
    english, plain = CustomerEmail(EN, "en"), CustomerEmail(EN, "fr")
    assert english == EN and hash(english) == hash(EN) and english in [EN]
    assert email_language(english) == "en"
    assert email_language(plain) == email_language(EN) == DEFAULT_LANGUAGE


def test_a_new_language_is_one_entry_and_its_texts(
    client, db, group, mails, monkeypatch
):
    entry = replace(LANGUAGES["en"], rtl=True, brand="Marque", team="Equipe")
    monkeypatch.setitem(LANGUAGES, "fr", entry)
    gb, _ = group
    _members(db, gb, second="fr")
    tasks = BackgroundTasks()
    cancel_live_group_buys(db, gb.producer, tasks)
    _run(tasks)
    _, _, body, html, _ = _one(mails, EN, "group_buy_cancelled")
    assert f"{settings.frontend_url}/fr/group-buys" in body
    assert '<html dir="rtl" lang="fr">' in html and ">Marque<" in html


@pytest.mark.parametrize("locale", [k for k in LANGUAGES if k != DEFAULT_LANGUAGE])
def test_no_group_buy_text_is_missing(locale):
    twin = booking_words(locale)
    names = {n for n in vars(hebrew) if re.fullmatch(r"[A-Z][A-Z_]+", n)}
    assert not {n for n in names if not hasattr(twin, n)}
    for name in names:
        ours, theirs = getattr(hebrew, name), getattr(twin, name)
        assert type(ours) is type(theirs) and not HEBREW.search(str(theirs)), name
        if isinstance(ours, str):
            # The same facts are filled in: a missing one is dropped silently.
            facts = re.findall(r"\{(\w+)\}", ours)
            assert sorted(facts) == sorted(re.findall(r"\{(\w+)\}", theirs)), name
        else:
            assert len(ours) == len(theirs), name
