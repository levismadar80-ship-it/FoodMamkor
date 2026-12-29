"""«הזדמנויות» joins the phone's bottom bar by itself once three businesses have
something open at the same time, and never leaves it (Sapir 28/12/2026)."""

# ruff: noqa: F811 — fixtures reused from test_rescue_pilot.py are injected by name.
from datetime import timedelta

from app.models.models import AdminSetting, Event
from app.services.offer_supply import OPPORTUNITIES_TAB_KEY
from app.utils.clock import israel_today
from conftest import auth_header, make_producer, make_user
from test_meh3824_offer_filters import _event, _experience, _group_buy
from test_rescue_pilot import _seed_offer, rescue_on, shop  # noqa: F401


def _shown(client):
    resp = client.get("/opportunities-tab")
    assert resp.status_code == 200, resp.text
    return resp.json()["shown"]


def _farm(db, name):
    return make_producer(db, name=name, city="חיפה")


def test_nothing_open_no_tab(client, db):
    assert _shown(client) is False
    assert db.query(AdminSetting).filter_by(key=OPPORTUNITIES_TAB_KEY).count() == 0


def test_many_offers_of_two_businesses_are_not_enough(client, db):
    first, second = _farm(db, "חווה א"), _farm(db, "חווה ב")
    _event(db, first)
    _group_buy(db, first)
    _event(db, second)
    _experience(db, second)
    assert _shown(client) is False


def test_a_hidden_offer_is_not_counted(client, db):
    _event(db, _farm(db, "חווה א"))
    _experience(db, _farm(db, "חווה ב"))
    _event(db, _farm(db, "חווה ג"), event_date=israel_today() - timedelta(days=1))
    assert _shown(client) is False


def test_three_businesses_bring_the_tab_and_it_stays(client, db):
    _event(db, _farm(db, "חווה א"))
    _experience(db, _farm(db, "חווה ב"))
    _group_buy(db, _farm(db, "חווה ג"))
    assert _shown(client) is True
    # Everything is over: the tab stays, and the row was written once.
    since = db.get(AdminSetting, OPPORTUNITIES_TAB_KEY).value
    db.query(Event).update({Event.is_active: False})
    db.commit()
    assert _shown(client) is True
    db.expire_all()
    assert db.get(AdminSetting, OPPORTUNITIES_TAB_KEY).value == since


def test_a_surprise_bag_counts(client, db, shop, rescue_on):
    _seed_offer(db, shop["location"])
    _event(db, _farm(db, "חווה א"))
    assert _shown(client) is False
    _event(db, _farm(db, "חווה ב"))
    assert _shown(client) is True


def test_an_admin_save_of_the_settings_cannot_touch_it(client, db):
    admin = make_user(db, role="admin")
    resp = client.put(
        "/admin/settings", json={OPPORTUNITIES_TAB_KEY: "x"}, headers=auth_header(admin)
    )
    assert resp.status_code == 200, resp.text
    assert db.query(AdminSetting).filter_by(key=OPPORTUNITIES_TAB_KEY).count() == 0
