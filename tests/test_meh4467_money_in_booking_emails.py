"""MEH-4467: an email about something she pays for says how much and to whom,
and one that calls it off says where the money is. Each case plays the real
route or job and reads what left. Wording: Sapir, 30/12/2026."""

from datetime import timedelta
from decimal import Decimal

import pytest
from app.models.models import GroupBuyCommit
from app.services import registration_reminders
from app.services.group_buy_pickup_reminder import send_pickup_reminders
from app.services.group_buy_pricing import freeze_final_price
from app.utils.clock import israel_today, utc_now

from tests.conftest import auth_header, make_user
from tests.test_email_quota_wait import resend  # noqa: F401 — a fixture
from tests.test_email_still_true import HER, _later, _sign_up, _site_event, out  # noqa: F401 — a fixture
from tests.test_meh3227_delist_cascade import _admin, _business, _signup
from tests.test_meh3610_group_buy_bag_parity import _make_group_buy, _producer_user

REFUND = "אם כבר שילמתם, הכסף עבר ישירות אל מאפיית הגליל. פנו אליהם לגבי ההחזר."


def _text(out, kind):  # noqa: F811
    [text] = [text for k, text in out if k == kind]
    return text


# ---------- a sign-up ----------

PRICES = pytest.mark.parametrize(
    ("price", "said"),
    [
        ({"price": 120}, "מחיר לאדם: 120 ₪\nהתשלום ישירות לבית העסק."),
        ({"price": 0}, None),
        ({"price": 0, "price_on_request": True}, None),
    ],
    ids=["paid", "free", "on request"],
)


@PRICES
def test_the_confirmation_says_the_price(client, db, resend, out, price, said):  # noqa: F811, PLR0913
    event, _ = _site_event(db, **price)
    _sign_up(client, event)
    _later(db)
    text = _text(out, "visitor_confirmation")
    assert said in text if said else "מחיר" not in text


@PRICES
def test_the_reminder_says_the_price(db, resend, out, price, said):  # noqa: F811
    event, _ = _site_event(db, days=1, **price)
    _signup(db, event, HER)
    registration_reminders.send_registration_reminders(db, today=israel_today())
    text = _text(out, "registration_reminder")
    if said:
        price_line, pay_line = said.splitlines()
        assert price_line in text and pay_line in text
    else:
        assert "מחיר" not in text and "התשלום" not in text


@pytest.mark.parametrize("status", ["registered", "waitlisted"])
@pytest.mark.parametrize("price", [120, 0])
def test_a_cancelled_event_says_where_the_money_is(  # noqa: PLR0913
    client,
    db,
    resend,  # noqa: F811
    out,  # noqa: F811
    status,
    price,
):
    event, owner = _site_event(db, price=price)
    _signup(db, event, HER).status = status
    db.commit()
    r = client.put(
        f"/events/{event.id}", json={"is_active": False}, headers=auth_header(owner)
    )
    assert r.status_code == 200, r.text
    text = _text(out, "registration_dropped")
    paid = price and status == "registered"
    assert (REFUND in text) == bool(paid)
    assert ("לשאלות אפשר לפנות ישירות למאפיית הגליל." in text) != bool(paid)


@pytest.mark.parametrize("price", [120, 0])
def test_a_business_that_left_the_site(client, db, resend, out, price):  # noqa: F811
    event, owner = _site_event(db, price=price)
    _signup(db, event, HER)
    r = client.post(
        f"/admin/producers/{event.producer_id}/toggle-status",
        headers=auth_header(_admin(db)),
    )
    assert r.status_code == 200, r.text
    hers = _text(out, "registration_dropped")
    # Her page to reach the business is gone, so she gets our address too.
    assert (REFUND in hers and "contact@" in hers) == bool(price)
    assert ("אפשר להמשיך מולו כרגיל" in hers) != bool(price)
    assert "אם כבר קיבלתם תשלום על משהו שבוטל" in _text(out, "page_hidden")


def test_a_business_that_left_with_nothing_open(client, db, resend, out):  # noqa: F811
    producer, _ = _business(db)
    client.post(
        f"/admin/producers/{producer.id}/toggle-status", headers=auth_header(_admin(db))
    )
    assert "תשלום" not in _text(out, "page_hidden")


def test_a_moved_event_keeps_the_sign_up_and_the_link(client, db, resend, out):  # noqa: F811
    event, owner = _site_event(db)
    _signup(db, event, HER)
    day = (israel_today() + timedelta(days=12)).isoformat()
    r = client.put(
        f"/events/{event.id}", json={"event_date": day}, headers=auth_header(owner)
    )
    assert r.status_code == 200, r.text
    text = _text(out, "registration_moved")
    assert "נשארת בתוקף." in text
    assert "ביטול ההרשמה: http" in text


# ---------- a group buy ----------


@pytest.fixture()
def group(db):
    producer, owner = _producer_user(db, email="own4467m@example.com")
    gb = _make_group_buy(db, producer)
    gb.min_participants, gb.max_participants = 1, 10
    gb.price_per_unit_group = Decimal("45")
    gb.owner = owner
    db.commit()
    return gb


def _join(client, db, gb, quantity, locale="he"):
    user = make_user(db, email=HER, email_verified=True)
    user.locale = locale
    db.commit()
    r = client.post(
        f"/group-buys/{gb.id}/commit",
        json={"quantity": quantity},
        headers=auth_header(user),
    )
    assert r.status_code == 201, r.text


@pytest.mark.parametrize(
    ("over", "quantity", "said"),
    [
        ({}, 2, "המחיר ליחידה: 45₪."),
        (
            {"price_tiers": [{"min_units": 20, "price": "40"}]},
            2,
            "המחיר ליחידה כרגע: 45₪. המחיר הסופי ייקבע כשההצטרפות תיסגר.",
        ),
        # The join that opened the lower price is counted in it.
        (
            {"price_tiers": [{"min_units": 5, "price": "40"}]},
            5,
            "המחיר ליחידה כרגע: 40₪.",
        ),
        (
            {"bulk_min_units": 5, "bulk_price_per_unit": Decimal("38")},
            6,
            "המחיר ליחידה כרגע: 38₪.",
        ),
    ],
    ids=["one price", "a lower one ahead", "a lower one reached", "a big buyer"],
)
def test_the_goal_email_says_the_price(  # noqa: PLR0913
    client,
    db,
    group,
    resend,  # noqa: F811
    out,  # noqa: F811
    over,
    quantity,
    said,
):
    for key, value in over.items():
        setattr(group, key, value)
    db.commit()
    _join(client, db, group, quantity)
    assert said in _text(out, "group_buy_goal_reached")


def test_the_goal_email_in_english(client, db, group, resend, out):  # noqa: F811
    _join(client, db, group, 1, locale="en")
    assert "Price per unit: 45₪." in _text(out, "group_buy_goal_reached")


@pytest.mark.parametrize(
    ("quantity", "tiers", "closed", "said"),
    [
        (1, None, False, "ההזמנה שלכם: יחידה אחת, 45₪."),
        (3, None, False, "ההזמנה שלכם: 3 יחידות, 135₪."),
        # Still open and the price can move: no sum that may be wrong.
        (3, [{"min_units": 3, "price": "40"}], False, "ההזמנה שלכם: 3 יחידות."),
        (3, [{"min_units": 3, "price": "40"}], True, "ההזמנה שלכם: 3 יחידות, 120₪."),
    ],
    ids=["one", "many", "price not final", "price final"],
)
def test_the_pickup_reminder_says_her_order(  # noqa: PLR0913
    db,
    group,
    resend,  # noqa: F811
    out,  # noqa: F811
    quantity,
    tiers,
    closed,
    said,
):
    user = make_user(db, email=HER, email_verified=True)
    db.add(GroupBuyCommit(group_buy_id=group.id, user_id=user.id, quantity=quantity))
    group.status, group.price_tiers = "funded", tiers
    group.pickup_starts_at = utc_now() + timedelta(hours=1)
    group.pickup_ends_at = utc_now() + timedelta(hours=3)
    if closed:
        freeze_final_price(group, quantity)
    db.commit()
    assert send_pickup_reminders(db) == 1
    assert said in _text(out, "group_buy_pickup_reminder")


def test_a_new_pickup_time_says_what_to_do_if_it_does_not_suit(  # noqa: PLR0913
    client,
    db,
    group,
    resend,  # noqa: F811
    out,  # noqa: F811
):
    _join(client, db, group, 1)
    line = "אם המועד החדש לא מתאים לכם, פנו ישירות לבית העסק."
    for hour, there in ((7, False), (9, True)):  # set, then moved
        out.clear()
        r = client.patch(
            f"/group-buys/{group.id}/settings",
            json={
                "pickup_starts_at": f"2099-12-05T0{hour}:00:00Z",
                "pickup_ends_at": "2099-12-05T11:00:00Z",
            },
            headers=auth_header(group.owner),
        )
        assert r.status_code == 200, r.text
        assert (line in _text(out, "group_buy_pickup_changed")) == there
