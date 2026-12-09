"""Joins to a business's group buys on «תובנות» (slk-inspired stats report).

`group_buy_joins_30d` = {people, units} for joins made in the last 30 days to
THIS business's group buys. Tested at 0 / 1 / many, with an outside-window
join and another business's join as controls.
"""

from datetime import timedelta

from conftest import auth_header, make_producer, make_user

from app.models.models import GroupBuy, GroupBuyCommit
from app.utils.clock import utc_now


def _owner(db, name):
    producer = make_producer(db, name=name)
    owner = make_user(db, role="producer", email=f"gbj-{producer.id}@example.com")
    owner.producer_id = producer.id
    db.commit()
    return producer, owner


def _group(db, producer):
    gb = GroupBuy(
        producer_id=producer.id,
        title="רכש קמח מלא",
        product_name="קמח מלא",
        unit="שק",
        price_per_unit_regular=120,
        price_per_unit_group=90,
        min_participants=5,
        deadline=utc_now() + timedelta(days=7),
        status="open",
    )
    db.add(gb)
    db.commit()
    return gb


def _join(db, gb, email, quantity=1, days_ago=1):
    user = make_user(db, email=email)
    db.add(
        GroupBuyCommit(
            group_buy_id=gb.id,
            user_id=user.id,
            quantity=quantity,
            created_at=utc_now() - timedelta(days=days_ago),
        )
    )
    db.commit()


def _joins(client, owner):
    r = client.get("/producers/me/analytics", headers=auth_header(owner))
    assert r.status_code == 200
    return r.json()["group_buy_joins_30d"]


def test_zero_when_the_business_has_no_joins(client, db):
    _, owner = _owner(db, "משק בלי קבוצות")
    assert _joins(client, owner) == {"people": 0, "units": 0}


def test_one_join(client, db):
    producer, owner = _owner(db, "משק אחד")
    _join(db, _group(db, producer), "gbj-one@example.com", quantity=2)
    assert _joins(client, owner) == {"people": 1, "units": 2}


def test_many_joins_only_this_business_and_only_30_days(client, db):
    producer, owner = _owner(db, "משק רבים")
    gb_a, gb_b = _group(db, producer), _group(db, producer)
    _join(db, gb_a, "gbj-m1@example.com", quantity=1)
    _join(db, gb_a, "gbj-m2@example.com", quantity=3, days_ago=29)
    _join(db, gb_b, "gbj-m3@example.com", quantity=2)
    _join(db, gb_b, "gbj-old@example.com", quantity=5, days_ago=31)  # outside
    other, _ = _owner(db, "משק אחר")
    _join(db, _group(db, other), "gbj-other@example.com", quantity=4)  # other business
    assert _joins(client, owner) == {"people": 3, "units": 6}
