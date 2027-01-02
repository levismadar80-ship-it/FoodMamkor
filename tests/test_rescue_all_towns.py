"""MEH-4160 — RESCUE_BAGS_CITIES="*" opens surprise bags in every town.

Empty still means no town (tests/test_rescue_pilot.py holds that); a list
still means only those towns. Only the explicit "*" means all of them.
"""

from app.config import settings
from app.routers import chat
from app.services import chat_shared
from app.services import rescue_reads
from app.services.offer_supply import rescue_today_query
from tests.conftest import auth_header
from tests.test_rescue_pilot import _payload, _seed_offer, rescue_on, shop  # noqa: F401


def _cities(monkeypatch, value):
    monkeypatch.setattr(settings, "rescue_bags_cities", ",".join(value), raising=False)


def test_star_parses_to_every_town(monkeypatch):
    monkeypatch.setattr(settings, "rescue_bags_cities", "*", raising=False)
    assert rescue_reads.rescue_cities() == ("*",)
    assert rescue_reads.city_in_pilot("אילת")
    assert rescue_reads.city_in_pilot(None)


def test_a_list_still_means_only_those_towns(monkeypatch):
    monkeypatch.setattr(settings, "rescue_bags_cities", "חיפה", raising=False)
    assert rescue_reads.city_in_pilot("חיפה")
    assert not rescue_reads.city_in_pilot("אילת")
    assert not rescue_reads.city_in_pilot(None)


def test_star_lets_any_town_publish_list_and_open(
    client, db, shop, monkeypatch, rescue_on  # noqa: F811
):
    shop["location"].city = "אילת"  # a town no list ever named
    db.commit()
    _cities(monkeypatch, ())  # control: closed everywhere
    r = client.post(
        "/rescue/offers", json=_payload(shop["location"]), headers=auth_header(shop["owner"])
    )
    assert r.status_code == 403
    _cities(monkeypatch, ("*",))
    r = client.post(
        "/rescue/offers", json=_payload(shop["location"]), headers=auth_header(shop["owner"])
    )
    assert r.status_code == 201, r.text
    listed = client.get("/rescue/offers").json()
    assert len(listed) == 1
    assert client.get(f"/rescue/offers/{listed[0]['id']}").status_code == 200


def test_star_keeps_the_city_filter(client, db, shop, monkeypatch, rescue_on):  # noqa: F811
    _seed_offer(db, shop["location"])
    _cities(monkeypatch, ("*",))
    assert len(client.get("/rescue/offers", params={"city": "חיפה"}).json()) == 1
    assert client.get("/rescue/offers", params={"city": "אילת"}).json() == []


def test_star_reaches_the_map_supply(db, shop, monkeypatch, rescue_on):  # noqa: F811
    shop["location"].city = "אילת"
    db.commit()
    _seed_offer(db, shop["location"])
    monkeypatch.setattr(settings, "rescue_bags_enabled", True, raising=False)
    _cities(monkeypatch, ("חיפה",))  # control: Eilat is not open
    assert rescue_today_query(db).count() == 0
    _cities(monkeypatch, ("*",))
    assert rescue_today_query(db).count() == 1


def test_chat_says_every_town_and_never_prints_the_star(monkeypatch):
    monkeypatch.setattr(settings, "rescue_bags_enabled", True, raising=False)
    monkeypatch.setattr(settings, "rescue_bags_cities", "*", raising=False)
    prompt = chat_shared._base_system_prompt()
    assert "הם פועלים בכל הארץ." in prompt
    assert "*." not in prompt and ": *" not in prompt


def test_star_lists_the_owners_pickup_point_as_open(
    client, db, shop, monkeypatch, rescue_on  # noqa: F811
):
    shop["location"].city = "אילת"
    db.commit()
    url = "/producers/me/rescue/pilot-locations"
    _cities(monkeypatch, ("חיפה",))  # control
    assert client.get(url, headers=auth_header(shop["owner"])).json()["location_ids"] == []
    _cities(monkeypatch, ("*",))
    ids = client.get(url, headers=auth_header(shop["owner"])).json()["location_ids"]
    assert ids == [str(shop["location"].id)]
