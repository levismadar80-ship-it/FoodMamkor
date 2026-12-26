"""MEH-3637 — a town typed in English finds the Hebrew town.

/en shows towns in English («Haifa»), so a visitor types what they read. The
stored values stay Hebrew; only the reading of the query is new. The Hebrew
controls below prove a Hebrew query is read as before.
"""

import json
from pathlib import Path

import pytest

from app.data.english_places import places_named, places_starting
from app.models.models import City
from app.services.natural_search import parse_query
from conftest import make_producer

ROOT = Path(__file__).resolve().parents[1]


def test_the_backend_copy_equals_the_display_list():
    """SYNC DUTY: what /en shows is what the search reads."""
    shown = json.loads((ROOT / "frontend/data/place-names-en.json").read_text("utf-8"))
    read = json.loads(
        (ROOT / "backend/app/data/place_names_shown_en.json").read_text("utf-8")
    )
    assert read == shown


@pytest.mark.parametrize(
    ("typed", "hebrew"),
    [
        ("Haifa", "חיפה"),
        ("haifa", "חיפה"),
        ("Tel Aviv", "תל אביב-יפו"),
        ("Petach Tikvah", "פתח תקווה"),
        ("Zikhron Yaakov", "זכרון יעקב"),
        ("Zichron Ya'akov", "זכרון יעקב"),
        ("Raanana", "רעננה"),
        ("Beer Sheva", "באר שבע"),
        ("Be'er Sheva", "באר שבע"),
        ("Tzfat", "צפת"),
        ("Safed", "צפת"),
        ("Akko", "עכו"),
        ("Rishon LeTzion", "ראשון לציון"),
        ("Kefar Saba", "כפר סבא"),
    ],
)
def test_common_spellings_reach_the_stored_name(typed, hebrew):
    assert hebrew in places_named(typed)


@pytest.mark.parametrize("typed", ["", "ha", "חיפה", "honey", "xyzzy", "Haif חיפה"])
def test_what_is_not_an_english_town_names_nothing(typed):
    assert places_named(typed) == ()


def test_every_shown_name_is_read_back():
    """No label on the site is a dead query."""
    places = json.loads((ROOT / "frontend/data/place-names-en.json").read_text("utf-8"))
    dead = [en for en in places["places"].values() if not places_named(en)]
    assert dead == []


def test_a_started_name_offers_the_town_and_two_letters_offer_nothing():
    assert "חיפה" in places_starting("Haif")
    assert places_starting("Ha") == []


def test_city_field_finds_the_town(client, db):
    db.add_all([City(name_he="חיפה"), City(name_he="חדרה")])
    db.commit()
    assert client.get("/cities", params={"q": "Haif"}).json() == ["חיפה"]
    assert client.get("/cities", params={"q": "חיפ"}).json() == ["חיפה"]


def test_city_field_finds_the_town_before_the_table_is_seeded(client, db):
    assert "חיפה" in client.get("/cities", params={"q": "Haifa"}).json()


def test_dropdown_and_results_page_find_the_business(client, db):
    haifa = make_producer(db, name="מאפיית הכרמל", city="חיפה")
    make_producer(db, name="מאפיית הדרום", city="אשדוד")
    db.commit()

    dropdown = client.get("/search", params={"q": "Haifa"}).json()
    assert dropdown["cities"] == ["חיפה"]
    assert [p["name"] for p in dropdown["producers"]] == [haifa.name]
    assert client.get("/search", params={"q": "Haif"}).json()["cities"] == ["חיפה"]

    page = client.get("/producers", params={"q": "Haifa"}).json()
    rows = page["items"] if isinstance(page, dict) else page
    assert [p["name"] for p in rows] == [haifa.name]


def test_an_english_product_and_town_are_read_together():
    kinds = [g.kind for g in parse_query("honey in Petach Tikva").groups]
    assert "city" in kinds
    city = next(
        g for g in parse_query("honey in Petach Tikva").groups if g.kind == "city"
    )
    assert city.city == "פתח תקווה"


@pytest.mark.parametrize(
    ("typed", "town"),
    [
        ("the Sharon", "רעננה"),
        ("Galilee", "כרמיאל"),
        ("the Galilee", "כרמיאל"),
        ("Negev", "באר שבע"),
        ("south", "באר שבע"),
    ],
)
def test_a_region_in_english_is_its_towns(typed, town):
    (group,) = parse_query(typed).groups
    assert group.kind == "region"
    assert town in group.cities


@pytest.mark.parametrize("typed", ["Carmel בחיפה", "Adi cakes Haifa"])
def test_a_second_place_word_does_not_take_the_town(typed):
    cities = [g.city for g in parse_query(typed).groups if g.kind == "city"]
    assert cities == ["חיפה"]


def test_tel_aviv_does_not_reach_towns_that_start_like_its_short_form():
    assert "תא" not in places_starting("Tel Aviv")
    assert places_starting("Tel Aviv") == ["תל אביב-יפו"]


def test_a_business_with_a_latin_town_word_in_its_name_is_still_found(client, db):
    named = make_producer(db, name="Haifa Coffee", city="אשדוד")
    db.commit()
    names = [
        p["name"]
        for p in client.get("/search", params={"q": "Haifa"}).json()["producers"]
    ]
    assert named.name in names
