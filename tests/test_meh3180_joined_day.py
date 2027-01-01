"""MEH-3180: the day a business joined, which sets its rate for a year.

A page the admin prepared joins on the day its owner takes it. Read from the
page's `created_at` alone, an owner who joined after the launch would get the
launch rate because the admin wrote a draft before it, and one who joined in
the launch and was merged into a later draft would lose it.
"""

from datetime import date, datetime, timedelta, timezone

import pytest

from app import pricing
from app.models.models import Producer
from app.services import billing_track
from app.services.billing_statement import Account
from app.utils.clock import israel_today
from conftest import auth_header, make_user
from test_meh3180_monthly_summary import (  # noqa: F401 — fixtures
    billed,
    book,
    clock,
    mail,
    owner,
    run,
    statement,
    switched_on,
)
from test_meh3256_detach_owner import _detach, _setup
from test_meh3256_owner_invite_existing import _accept, _arm, _consumer, _invited
from test_meh3865_draft_twin_merge import _merge, _ownerless_draft
from test_producer_claim import CLAIM, _body, _draft, _token
from test_producer_owner_invite import accept_invite, approved, invite, own
from conftest import make_submit_ready_producer

LONG_AGO = datetime(2026, 1, 5, tzinfo=timezone.utc)


def aged(db, producer):
    producer.created_at = LONG_AGO
    db.commit()
    return producer


def joined(db, producer_id):
    db.expire_all()
    return billing_track.joined_on(db.get(Producer, producer_id))


def test_a_page_its_owner_opened_joined_when_it_was_opened(db):
    producer = aged(db, approved(db))
    # 22:30 UTC on 5/1 is 6/1 in Israel.
    producer.created_at = datetime(2026, 1, 5, 22, 30, tzinfo=timezone.utc)
    db.commit()
    assert joined(db, producer.id) == date(2026, 1, 6)


def test_a_claimed_draft_joins_on_the_day_it_was_claimed(client, db, monkeypatch):
    draft = aged(db, _draft(db))
    fan = make_user(db, role="consumer", email="claimer@example.com")
    done = client.post(CLAIM, json=_body(_token(draft)), headers=auth_header(fan))
    assert done.status_code == 200, done.text
    assert joined(db, draft.id) == israel_today()


def test_an_invited_owner_joins_on_the_day_it_accepted(client, db):
    producer = aged(db, approved(db))
    _, token = invite(client, db, producer)
    assert accept_invite(client, token).status_code == 200
    assert joined(db, producer.id) == israel_today()


def test_an_invited_owner_with_an_account_joins_on_the_day_it_accepted(client, db):
    producer, token = _invited(client, db)
    aged(db, producer)
    fan = _consumer(db)
    code = _arm(client, token, fan)[2]
    assert _accept(client, token, fan, code).status_code == 200
    assert joined(db, producer.id) == israel_today()


def test_a_merged_draft_keeps_the_owner_s_own_day(client, db, monkeypatch):
    monkeypatch.setattr(
        "app.routers.admin_draft_merge.send_owner_draft_merged",
        lambda *a, **k: None,
    )
    admin = make_user(db, role="admin")
    draft = _ownerless_draft(db)
    page, _ = make_submit_ready_producer(db, status="pending", name="ארז אופה בבית")
    aged(db, page)
    assert _merge(client, admin, draft, page).status_code == 200
    assert joined(db, draft.id) == LONG_AGO.date()


def test_another_owner_does_not_make_the_business_join_again(client, db):
    producer, old_owner, admin = _setup(db)
    aged(db, producer)
    assert _detach(client, producer, old_owner, admin)[0].status_code == 200
    assert joined(db, producer.id) == LONG_AGO.date()
    billing_track.owner_linked(db.get(Producer, producer.id))
    db.commit()
    assert joined(db, producer.id) == LONG_AGO.date()


@pytest.mark.parametrize(("days", "launch"), [(-1, True), (0, False)])
def test_the_rate_follows_the_joining_day_and_not_the_draft_s(
    db, monkeypatch, days, launch
):
    over = date(2027, 1, 1)
    monkeypatch.setattr(pricing, "LAUNCH_OVER_FROM", over)
    producer = aged(db, approved(db))
    own(db, producer, email="taker@example.com")
    producer.owner_joined_on = over + timedelta(days=days)
    db.commit()
    assert billing_track.is_launch_joiner(producer) is launch


def test_a_later_joiner_pays_nothing_for_its_trial_days(
    db,
    owner,  # noqa: F811
    switched_on,  # noqa: F811
):
    """§4 «trial», through the summary that is charged: what was booked in the
    trial is counted to the month's value and carries no commission."""
    joined_day = date(2026, 12, 20)
    trial = pricing.price_list_on(joined_day).trial_days
    paying_from = joined_day + timedelta(days=trial)
    assert date(2027, 3, 1) < paying_from < date(2027, 3, 31)
    owner.producer.owner_joined_on = joined_day
    db.commit()
    book(db, owner, 2000, day=paying_from - timedelta(days=1))
    run()
    assert statement(db, owner).total_agorot == 0


def test_the_first_day_after_the_trial_is_charged(db, owner, switched_on):  # noqa: F811
    joined_day = date(2026, 12, 20)
    trial = pricing.price_list_on(joined_day).trial_days
    owner.producer.owner_joined_on = joined_day
    db.commit()
    book(db, owner, 2000, day=joined_day + timedelta(days=trial))
    run()
    assert statement(db, owner).total_agorot == 7500  # 5% above 500 ₪


def test_the_account_reads_the_joining_day(db, owner):  # noqa: F811
    from app.services import billing_month
    from app.services.billing_summary import Month

    owner.producer.owner_joined_on = date(2027, 2, 15)
    db.commit()
    account = billing_month.account_for(db, owner.producer, Month(2027, 3))
    assert isinstance(account, Account) and account.joined_on == date(2027, 2, 15)


@pytest.mark.parametrize("older", ["keep", "other"])
def test_two_owned_pages_joined_when_the_first_of_them_did(client, db, older):
    """Merged into the page of a staff member who joined after the launch, the
    business keeps the day it joined itself, and its launch rate."""
    from test_meh3885_owned_merge import _merge as merge_owned
    from test_meh3885_owned_merge import _pair

    admin = make_user(db, role="admin")
    keep, _, other, _ = _pair(db)
    early, late = date(2026, 6, 1), date(2027, 2, 1)
    keep.owner_joined_on = early if older == "keep" else late
    other.owner_joined_on = early if older == "other" else late
    db.commit()
    answer = merge_owned(client, admin, keep, other)
    assert answer.status_code == 200, answer.text
    assert joined(db, keep.id) == early
