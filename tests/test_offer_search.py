"""The general search also finds events, experiences, open group buys and
surprise bags (Sapir 22/12/2026: a search typed on /events looked only in
businesses, so a workshop or a market's name found nothing).

Search must never show an offer its own public list hides, so every hidden
case below is also asked of that list.
"""

# ruff: noqa: F811 — fixtures reused from test_rescue_pilot.py are injected by name.
from datetime import timedelta

import pytest

from app.services.offer_search import PER_KIND
from app.utils.clock import israel_today, utc_now
from conftest import make_producer
from test_meh3824_offer_filters import _event, _experience, _group_buy
from test_rescue_pilot import _seed_offer, rescue_on, shop  # noqa: F401


def _offers(client, q, **params):
    resp = client.get("/search", params={"q": q, "offers": True, **params})
    assert resp.status_code == 200, resp.text
    return resp.json()["offers"]


def _farm(db, name="חוות הגדי", **over):
    producer = make_producer(db, name=name, city="חיפה")
    for field, value in over.items():
        setattr(producer, field, value)
    db.commit()
    return producer


def test_one_of_each_kind_by_its_own_words(client, db):
    farm = _farm(db)
    event = _event(db, farm, title="שוק איכרים")
    workshop = _experience(db, farm, title="סדנת מחמצת")
    group = _group_buy(db, farm, title="רכש קמח מלא")
    assert _offers(client, "שוק") == [
        {
            "kind": "event",
            "id": str(event.id),
            "title": "שוק איכרים",
            "producer_name": "חוות הגדי",
            "city": "חיפה",
            "date": event.event_date.isoformat(),
        }
    ]
    assert [h["id"] for h in _offers(client, "סדנה")] == [str(workshop.id)]
    assert [h["id"] for h in _offers(client, "קמח")] == [str(group.id)]


def test_a_market_is_found_by_its_organizer(client, db):
    organizer = _farm(db, name="שוק הנמל", kind="organizer")
    event = _event(db, organizer, title="בוקר של טעימות")
    body = client.get("/search", params={"q": "הנמל", "offers": True}).json()
    assert body["producers"] == []  # still not a business (ADR-036)
    assert [h["id"] for h in body["offers"]] == [str(event.id)]


def test_a_bag_with_no_named_item_has_no_title(client, db, shop, rescue_on):
    offer = _seed_offer(db, shop["location"])
    hits = [h for h in _offers(client, shop["producer"].name) if h["kind"] == "rescue"]
    assert [(h["id"], h["title"]) for h in hits] == [(str(offer.id), None)]


def test_no_bags_while_the_pilot_is_off(client, db, shop):
    _seed_offer(db, shop["location"])
    assert _offers(client, shop["producer"].name) == []


@pytest.mark.parametrize(
    "seed, path",
    [
        (
            lambda db, b: _event(db, b, event_date=israel_today() - timedelta(days=1)),
            "/events",
        ),
        (lambda db, b: _event(db, b, is_active=False), "/events"),
        (lambda db, b: _experience(db, b, status="pending"), "/experiences"),
        (lambda db, b: _group_buy(db, b, status="funded"), "/group-buys"),
        (
            lambda db, b: _group_buy(db, b, deadline=utc_now() - timedelta(hours=1)),
            "/group-buys",
        ),
    ],
    ids=["past", "hidden", "pending", "funded", "past-deadline"],
)
def test_what_the_list_hides_the_search_hides(client, db, seed, path):
    farm = _farm(db)
    seed(db, farm)
    assert client.get(path).json() == []
    assert _offers(client, "הגדי") == []


@pytest.mark.parametrize("over", [{"status": "pending"}, {"is_test": True}])
def test_nothing_of_a_business_that_is_not_public(client, db, over):
    farm = _farm(db, **over)
    _event(db, farm)
    _experience(db, farm)
    _group_buy(db, farm)
    assert _offers(client, "הגדי") == []


def test_a_workshop_by_arrangement_shows_no_date(client, db):
    _experience(db, _farm(db), title="סדנת מחמצת", by_arrangement=True)
    assert [h["date"] for h in _offers(client, "מחמצת")] == [None]


def test_many_events_leave_room_for_the_one_group_buy(client, db):
    farm = _farm(db)
    for i in range(PER_KIND + 2):
        _event(db, farm, title=f"קטיף {i}")
    _group_buy(db, farm)
    kinds = [h["kind"] for h in _offers(client, "הגדי", limit=2)]
    assert kinds == ["event", "group_buy"]
    kinds = [h["kind"] for h in _offers(client, "הגדי", limit=8)]
    assert kinds.count("event") == PER_KIND


def test_a_title_match_comes_before_an_earlier_event(client, db):
    farm = _farm(db, name="דבש השדה")
    _event(db, farm, title="יום פתוח", event_date=israel_today())
    _event(db, farm, title="רדיית דבש", event_date=israel_today() + timedelta(days=9))
    assert [h["title"] for h in _offers(client, "דבש")] == ["רדיית דבש", "יום פתוח"]


def test_a_word_no_offer_has_finds_none(client, db):
    _event(db, _farm(db))
    assert _offers(client, "אננס") == []


@pytest.mark.parametrize(
    "q", ["סדנאות", "סדנאות יין", "חוויות", "סדנה בחיפה", "הסדנאות"]
)
def test_a_workshop_by_its_kind_and_number(client, db, q):
    workshop = _experience(db, _farm(db), title="סדנת יין")
    assert [h["id"] for h in _offers(client, q)] == [str(workshop.id)]


@pytest.mark.parametrize("q", ["שווקים", "אירועים", "אירועים בחיפה"])
def test_a_market_by_its_kind_and_number(client, db, q):
    event = _event(db, _farm(db), title="שוק גבינה")
    assert [h["id"] for h in _offers(client, q)] == [str(event.id)]


def test_group_buys_by_name_and_the_other_words_still_count(client, db):
    group = _group_buy(db, _farm(db), title="קמח מלא")
    assert [h["id"] for h in _offers(client, "קבוצת רכישה")] == [str(group.id)]
    assert _offers(client, "קבוצת רכישה אננס", as_typed=True) == []


def test_an_unnamed_bag_by_the_name_the_site_gives_it(client, db, shop, rescue_on):
    offer = _seed_offer(db, shop["location"])
    assert [h["id"] for h in _offers(client, "סל הפתעה")] == [str(offer.id)]


def test_a_client_that_draws_no_offers_keeps_its_shortened_query(client, db):
    _event(db, _farm(db, name="שוק הנמל", kind="organizer"), title="שוק לחם")
    make_producer(db, name="מאפיית לחם", city="חיפה")
    body = client.get("/search", params={"q": "לחם שוק"}).json()
    assert body["offers"] == []
    assert body["corrected_query"] == "לחם"
    assert [p["name"] for p in body["producers"]] == ["מאפיית לחם"]
