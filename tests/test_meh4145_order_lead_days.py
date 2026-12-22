"""MEH-4145 — «מזמינים לפחות X ימים מראש»: the business states how many days ahead
customers order, on any channel. One fact with the site-order notice
(producer_order_settings.lead_time_hours): each follows the other on save.
"""

import uuid

import pytest
from sqlalchemy.exc import IntegrityError

from app.api_errors import detail_text
from app.models.product_orders import ProducerOrderSettings
from app.services import draft_merge_policy
from tests.conftest import auth_header, make_producer, make_user


@pytest.fixture
def owner(db):
    producer = make_producer(db, name="המטבח של יובל")
    user = make_user(db, role="producer", email=f"o{uuid.uuid4().hex[:8]}@example.com")
    user.producer_id = producer.id
    user.is_producer = True
    db.commit()
    return producer, user


def _put(client, user, **body):
    return client.put("/producers/me", json=body, headers=auth_header(user))


def _page(client, producer):
    return client.get(f"/producers/{producer.id}").json()["order_lead_days"]


def _open_orders(db, producer, hours):
    db.add(ProducerOrderSettings(producer_id=producer.id, lead_time_hours=hours))
    db.commit()


def _notice(db, producer):
    db.expire_all()
    return db.get(ProducerOrderSettings, producer.id).lead_time_hours


def _settings_body(client, user, hours):
    saved = client.get("/producers/me/order-settings", headers=auth_header(user)).json()
    keep = ("enabled", "auto_confirm", "cancel_cutoff_hours", "shabbat_observant")
    keep += ("min_order_agorot", "slot_minutes", "business_id_number")
    keep += ("auto_confirm_slot_cap",)
    return {**{k: saved[k] for k in keep}, "lead_time_hours": hours}


@pytest.fixture
def orders_on(monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)


def test_stated_days_show_on_the_page_and_null_clears(client, db, owner):
    producer, user = owner
    assert _page(client, producer) is None
    assert _put(client, user, order_lead_days=7).status_code == 200
    assert _page(client, producer) == 7
    # An unrelated save leaves it alone.
    assert _put(client, user, delivery_fee=20).status_code == 200
    assert _page(client, producer) == 7
    assert _put(client, user, order_lead_days=None).status_code == 200
    assert _page(client, producer) is None


@pytest.mark.parametrize("days", [0, -1, 31])
def test_out_of_range_is_a_hebrew_422(client, owner, days):
    res = _put(client, owner[1], order_lead_days=days)
    assert res.status_code == 422
    assert "בין 1 ל-30" in detail_text(res.json()["detail"])


def test_admin_edits_the_same_field(client, db, owner):
    producer, _user = owner
    res = client.put(
        f"/admin/producers/{producer.id}",
        json={"order_lead_days": 4},
        headers=auth_header(make_user(db, role="admin", email="a4145@example.com")),
    )
    assert res.status_code == 200, res.text
    assert _page(client, producer) == 4


def test_the_database_refuses_zero(db, owner):
    owner[0].order_lead_days = 0
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()


@pytest.mark.parametrize(("days", "hours"), [(3, 72), (14, 168)])
def test_first_opening_of_orders_starts_at_her_days(
    client, owner, orders_on, days, hours
):
    _producer, user = owner
    _put(client, user, order_lead_days=days)
    saved = client.get("/producers/me/order-settings", headers=auth_header(user))
    assert saved.json()["lead_time_hours"] == hours


def test_changing_the_page_moves_the_site_notice(client, db, owner):
    producer, user = owner
    _open_orders(db, producer, 24)
    _put(client, user, order_lead_days=3)
    assert _notice(db, producer) == 72


def test_resending_the_same_days_keeps_a_finer_notice(client, db, owner):
    producer, user = owner
    _put(client, user, order_lead_days=2)
    _open_orders(db, producer, 36)
    _put(client, user, order_lead_days=2)
    assert _notice(db, producer) == 36
    _put(client, user, order_lead_days=None)
    assert _notice(db, producer) == 36


@pytest.mark.parametrize(
    ("days", "hours", "page"),
    [(3, 48, 2), (3, 36, 2), (3, 0, None), (14, 168, 14), (None, 72, None)],
)
def test_changing_the_site_notice_moves_the_page(
    client, owner, orders_on, days, hours, page
):
    producer, user = owner
    _put(client, user, order_lead_days=days)
    res = client.put(
        "/producers/me/order-settings",
        json=_settings_body(client, user, hours),
        headers=auth_header(user),
    )
    assert res.status_code == 200, res.text
    assert _page(client, producer) == page


@pytest.mark.parametrize(("hers", "drafts", "kept"), [(5, 2, 5), (None, 2, 2)])
def test_draft_merge_keeps_her_days_when_she_stated_them(db, hers, drafts, kept):
    draft, target = make_producer(db, name="טיוטה"), make_producer(db, name="שלה")
    draft.order_lead_days, target.order_lead_days = drafts, hers
    draft_merge_policy._copy_partner_stores(
        draft, target, draft_physical=True, stands=False
    )
    assert draft.order_lead_days == kept
