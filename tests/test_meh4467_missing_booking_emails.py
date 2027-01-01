"""MEH-4467: moments of a sign-up, a surprise bag or a group buy after which
somebody was left with an old email in hand. Each case plays the real route or
job and reads what left. Wording: approved by Sapir, 30/12/2026."""

# ruff: noqa: F811, PLR0913 — fixtures are injected by name.

from datetime import timedelta
from decimal import Decimal

import pytest
from app.models.email_outbox import EmailOutbox
from app.models.models import GroupBuyCommit, GroupBuyWaitlist, Registration
from app.models.rescue import RescueOrder
from app.services.group_buy_closing import close_lists_past_deadline
from app.services.group_buy_expiry import freeze_tier_prices
from app.services.user_deletion import delete_user_and_data
from app.utils.clock import utc_now
from fastapi import BackgroundTasks

from tests.conftest import auth_header, make_user
from tests.test_email_quota_wait import DOWN, resend  # noqa: F401 — a fixture
from tests.test_email_still_true import HER, _kinds, _later, _site_event, out  # noqa: F401 — a fixture
from tests.test_meh3227_delist_cascade import (
    _admin,
    _business,
    _experience,
    _signup,
)
from tests.test_meh3610_group_buy_bag_parity import _make_group_buy, _producer_user
from tests.test_rescue import _seed_offer, rescue_on, shop  # noqa: F401 — fixtures

WAITS = "waits@example.com"
REFUND = "אם כבר שילמתם, הכסף עבר ישירות אל מאפיית הגליל. פנו אליהם לגבי ההחזר."


def _texts(out, *kinds):
    return [text for k, text in out if k in kinds]


# ---------- a sign-up ----------


@pytest.fixture()
def workshop(db):
    _, owner = _business(db)
    ex = _experience(db, owner)
    _signup(db, ex, HER)
    _signup(db, ex, WAITS).status = "waitlisted"
    db.commit()
    return ex


def _reject(client, db, ex):
    r = client.post(
        f"/admin/experiences/{ex.id}/reject",
        json={"feedback": "חסרים פרטים"},
        headers=auth_header(_admin(db)),
    )
    assert r.status_code == 200, r.text


def test_a_workshop_the_site_took_down(client, db, workshop, resend, out):
    """Her sign-up is cancelled with it, the one who waits too (Sapir 31/12/2026)."""
    _reject(client, db, workshop)
    assert len(_texts(out, "registration_dropped")) == 2
    assert not _texts(out, "waitlist_closed")
    db.expire_all()
    assert {s for (s,) in db.query(Registration.status)} == {"cancelled"}


def test_a_workshop_that_was(client, db, workshop, resend, out):
    workshop.event_date -= timedelta(days=30)
    db.commit()
    _reject(client, db, workshop)
    assert not _texts(out, "registration_dropped", "waitlist_closed")


def _signups_go_to(client, event, owner, method):
    phone = {"contact_phone": "0527654321"} if method == "phone" else {}
    r = client.put(
        f"/events/{event.id}",
        json={"registration_method": method, **phone},
        headers=auth_header(owner),
    )
    assert r.status_code == 200, r.text


def test_the_sign_ups_came_back_before_the_email_left(client, db, resend, out):
    event, owner = _site_event(db)
    event.producer.phone = "0527654321"
    _signup(db, event, WAITS).status = "waitlisted"
    db.commit()
    resend["answers"] = [DOWN] * 4
    _signups_go_to(client, event, owner, "phone")
    waiting = {r.kind for r in db.query(EmailOutbox).filter_by(outcome="pending")}
    assert "waitlist_closed" in waiting
    resend["answers"] = []
    out.clear()
    _signups_go_to(client, event, owner, "site_form")
    assert "waitlist_closed" in {kind for kind, _ in _later(db)}
    assert not _texts(out, "waitlist_closed")


def test_sign_ups_left_the_site(client, db, resend, out):
    event, owner = _site_event(db)
    event.producer.phone = "0527654321"
    _signup(db, event, HER)
    _signup(db, event, WAITS).status = "waitlisted"
    db.commit()
    _signups_go_to(client, event, owner, "phone")
    [waits] = _texts(out, "waitlist_closed")
    assert "לשאלות אפשר לפנות ישירות למאפיית הגליל." in waits


@pytest.mark.parametrize("price", [120, 0])
@pytest.mark.parametrize("status", ["registered", "waitlisted"])
def test_she_cancels_her_sign_up(client, db, resend, out, price, status):
    event, _ = _site_event(db, price=price)
    reg = _signup(db, event, HER)
    reg.status = status
    db.commit()
    for _ in range(2):  # the second press changes nothing
        r = client.post(f"/registrations/{reg.cancel_token}/cancel")
        assert r.status_code == 200, r.text
    texts = _texts(out, "signup_cancel_confirmed")
    if status == "waitlisted":
        assert not texts
        return
    [text] = texts
    assert "בוטלה ההרשמה שלכם" in text
    assert (REFUND in text) == bool(price)


# ---------- a surprise bag ----------


def _reserve(db, shop, qty=1):
    offer = _seed_offer(db, shop["location"], qty_left=4 - qty)
    buyer = make_user(db, email=HER, email_verified=True)
    order = RescueOrder(
        offer_id=offer.id, user_id=buyer.id, qty=qty, pickup_code="1234"
    )
    db.add(order)
    db.commit()
    return buyer, order


@pytest.mark.parametrize(
    ("qty", "said"), [(1, "אין צורך לשמור אותו."), (2, "אין צורך לשמור אותם.")]
)
def test_she_cancels_her_bag(client, db, rescue_on, shop, resend, out, qty, said):
    buyer, order = _reserve(db, shop, qty)
    r = client.post(f"/rescue/orders/{order.id}/cancel", headers=auth_header(buyer))
    assert r.status_code == 200, r.text
    [text] = _texts(out, "rescue_released")
    assert "1234" in text and said in text
    assert "prepay_refund" not in _kinds(out)


def test_an_account_with_a_bag_is_deleted(
    db, rescue_on, shop, resend, out, monkeypatch
):
    # The deletion also takes her address off the mailing list, at Resend.
    monkeypatch.setattr(
        "app.services.newsletter_sync.sync_unsubscribe", lambda *_: None
    )
    buyer, _ = _reserve(db, shop)
    _delete(db, buyer)
    assert len(_texts(out, "rescue_released")) == 1


def _delete(db, user):
    tasks = BackgroundTasks()
    delete_user_and_data(db, user, tasks, context="test")
    for task in tasks.tasks:
        task.func(*task.args, **task.kwargs)


# ---------- a group buy ----------


@pytest.fixture()
def group(db):
    """At its goal with three members: 1, 2 and 6 units."""
    producer, owner = _producer_user(db, email="own4467n@example.com")
    gb = _make_group_buy(db, producer)
    gb.min_participants, gb.max_participants = 2, 10
    gb.price_per_unit_group, gb.status = Decimal("45"), "funded"
    gb.deadline = utc_now() + timedelta(days=5)
    gb.people = []
    for i, quantity in enumerate((1, 2, 6)):
        user = make_user(db, email=f"m{i}@example.com", email_verified=True)
        db.add(GroupBuyCommit(group_buy_id=gb.id, user_id=user.id, quantity=quantity))
        gb.people.append(user)
    gb.owner = owner
    db.commit()
    return gb


def _leave(client, gb, user):
    r = client.delete(f"/group-buys/{gb.id}/commit", headers=auth_header(user))
    assert r.status_code == 200, r.text


def test_a_member_leaves_a_group_that_stays_at_its_goal(client, group, resend, out):
    _leave(client, group, group.people[2])
    [news] = _texts(out, "group_buy_units_changed")
    assert "עכשיו יש בקבוצה שתי הצטרפויות, 3 יחידות בסך הכול." in news
    [hers] = _texts(out, "group_buy_left")
    assert "יצאתם מהקבוצה" in hers and "אם כבר שילמתם" not in hers


def test_a_leave_below_the_goal_is_one_email_to_the_business(
    client, db, group, resend, out
):
    group.min_participants, group.funded_notified_at = 3, utc_now()
    db.commit()
    _leave(client, group, group.people[0])
    assert "group_buy_below_goal_business" in _kinds(out)
    assert "group_buy_units_changed" not in _kinds(out)


@pytest.mark.parametrize(
    ("quantity", "said"), [(4, "12 יחידות"), (1, "9 יחידות"), (2, None)]
)
def test_a_member_changes_how_many(client, db, group, resend, out, quantity, said):
    group.outside_participants, group.outside_units = 1, 1  # counted too
    db.commit()
    r = client.patch(
        f"/group-buys/{group.id}/commit",
        json={"quantity": quantity},
        headers=auth_header(group.people[1]),
    )
    assert r.status_code == 200, r.text
    news = _texts(out, "group_buy_units_changed")
    if said is None:
        assert not news
    else:
        assert f"4 הצטרפויות, {said} בסך הכול." in news[0]


def test_a_member_deletes_her_account(db, group, resend, out):
    _delete(db, group.people[0])
    [news] = _texts(out, "group_buy_units_changed")
    assert "שתי הצטרפויות, 8 יחידות בסך הכול." in news


@pytest.mark.parametrize(
    ("bulk", "said"),
    [
        (None, "הוזמנו 9 יחידות, והמחיר הסופי ליחידה הוא 40 ₪."),
        (
            (6, "38"),
            "הוא 40 ₪, ולמי שהזמינו 6 יחידות ומעלה 38 ₪.",
        ),
        ((7, "38"), "הוא 40 ₪.\n"),  # nobody ordered that many
    ],
    ids=["one price", "a big buyer", "no big buyer"],
)
def test_the_business_hears_the_final_price(db, group, resend, out, bulk, said):
    group.price_tiers = [{"min_units": 5, "price": "40"}]
    if bulk:
        group.bulk_min_units, group.bulk_price_per_unit = bulk[0], Decimal(bulk[1])
    group.deadline = utc_now() - timedelta(hours=1)
    db.commit()
    freeze_tier_prices(db)
    freeze_tier_prices(db)
    [text] = _texts(out, "group_buy_final_price_business")
    assert said.replace(" ₪", "₪") in text.replace(" ₪", "₪")


def test_a_final_price_that_was_not_saved_is_told_to_nobody(
    db, group, resend, out, monkeypatch
):
    def too_long(gb, _units):
        gb.final_price_per_unit = Decimal(10) ** 12  # the column refuses it
        return Decimal(40)

    monkeypatch.setattr("app.services.group_buy_expiry.freeze_final_price", too_long)
    group.price_tiers = [{"min_units": 5, "price": "40"}]
    group.deadline = utc_now() - timedelta(hours=1)
    db.commit()
    assert freeze_tier_prices(db) == 0
    assert not [kind for kind in _kinds(out) if "final_price" in kind]


def _wait(db, gb, locale="he"):
    user = make_user(db, email=WAITS, email_verified=True)
    user.locale = locale
    db.add(GroupBuyWaitlist(group_buy_id=gb.id, user_id=user.id))
    db.commit()


@pytest.mark.parametrize(
    ("status", "said"),
    [
        ("cancelled", "לא יוצאת לפועל, ולכן רשימת ההמתנה שלה נסגרה."),
        ("fulfilled", "נסגרה, ולכן גם רשימת ההמתנה שלה נסגרה."),
    ],
)
def test_the_business_closes_a_group_with_a_waiting_list(
    client, db, group, resend, out, status, said
):
    _wait(db, group)
    r = client.patch(
        f"/group-buys/{group.id}/status",
        json={"status": status},
        headers=auth_header(group.owner),
    )
    assert r.status_code == 200, r.text
    [text] = _texts(out, "group_buy_waitlist_closed")
    assert said in text
    assert db.query(GroupBuyWaitlist).count() == 0


@pytest.mark.parametrize(
    ("status", "days", "said"),
    [
        ("funded", 1, "ולכן גם רשימת ההמתנה"),
        ("cancelled", 1, "לא יוצאת לפועל"),
        ("funded", -1, None),  # still open to join
        ("funded", 30, None),  # closed long ago: not out of the blue
    ],
)
def test_the_deadline_closes_the_list(db, group, resend, out, status, days, said):
    _wait(db, group)
    group.status, group.deadline = status, utc_now() - timedelta(days=days)
    db.commit()
    close_lists_past_deadline(db)
    close_lists_past_deadline(db)
    texts = _texts(out, "group_buy_waitlist_closed")
    assert len(texts) == (said is not None)
    if said:
        assert said in texts[0]


def test_the_site_takes_the_business_off(client, db, group, resend, out):
    _wait(db, group, locale="en")
    r = client.post(
        f"/admin/producers/{group.producer_id}/toggle-status",
        headers=auth_header(_admin(db)),
    )
    assert r.status_code == 200, r.text
    [text] = _texts(out, "group_buy_waitlist_closed")
    assert "is not going ahead" in text
