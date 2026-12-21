"""MEH-4057 — form=delivery on the shared fill engine (MEH-3740).

An owner writes her delivery terms in a sentence («משלוח לכל הארץ 29 ש״ח,
חינם מעל 500, ומפרדס חנה עד זכרון יעקב חינם מעל 250») and gets a draft of the
delivery card: nationwide or cities, the fee, free-above, the minimum, and
areas on other terms. Hard lines: a city only when the text writes it and it
is on the site's list; a number only when the text states it for that term; a
zone only with a city and a term; a city in one zone. The model is never
called: each test patches the client.
"""

import json
import uuid
from types import SimpleNamespace

from app.data.cities import city_key
from app.limits import MAX_CITIES_PER_ZONE, MAX_DELIVERY_ZONES
from app.models.models import City
from app.services import form_filler
from tests.conftest import auth_header, make_producer, make_user
from app.api_errors import detail_text

URL = "/producers/me/ai-fill/delivery"
TEXT = (
    "משלוחים לכל הארץ חוץ מאילת, 29 ש״ח למשלוח, חינם מעל 500 ש״ח, מינימום הזמנה 250 ש״ח. "
    "מפרדס חנה עד זכרון יעקב משלוח חינם מעל 250."
)
# The model answers with the cities as the text writes them; the draft
# carries the site's own spelling (canonical_city).
ZONE = {
    "cities": ["פרדס חנה", "זכרון יעקב"],
    "delivery_fee": None,
    "free_delivery_above": 250,
    "delivery_min_order": None,
}


def _answer(**over):
    base = {
        "nationwide": "nationwide",
        "delivery_cities": [],
        "excluded_cities": ["אילת"],
        "delivery_fee": 29,
        "free_delivery_above": 500,
        "delivery_min_order": 250,
        "zones": [ZONE],
    }
    base.update(over)
    return base


# What the route passes from the seeded cities table (models.City).
KNOWN = {
    form_filler.KNOWN_CITIES: [
        (city_key(n), n) for n in ("פרדס חנה-כרכור", "אור עקיבא")
    ]
}


def _draft(data, source=TEXT, choices=KNOWN):
    return form_filler.form_to_draft(
        form_filler.load_map("delivery"), data, source, choices
    )


def _patch(monkeypatch, answer):
    calls = []

    class _C:
        class messages:
            @staticmethod
            def create(**kwargs):
                calls.append(kwargs)
                return SimpleNamespace(
                    content=[SimpleNamespace(type="text", text=json.dumps(answer))],
                    stop_reason="end_turn",
                )

    monkeypatch.setattr(form_filler, "_get_client", lambda: _C())
    return calls


def _owner(db):
    producer = make_producer(db)
    user = make_user(db, role="producer", email=f"o{uuid.uuid4().hex[:8]}@example.com")
    user.producer_id = producer.id
    user.is_producer = True
    db.commit()
    db.refresh(user)
    return user


# --- the map ---------------------------------------------------------------


def test_the_schema_is_closed_and_a_zone_has_exactly_its_cities_and_terms():
    fmap = form_filler.load_map("delivery")
    schema = form_filler.schema(fmap)
    assert schema["additionalProperties"] is False
    item = schema["properties"]["zones"]["items"]
    assert item["additionalProperties"] is False
    assert set(item["required"]) == {
        "cities",
        "delivery_fee",
        "free_delivery_above",
        "delivery_min_order",
    }


def test_the_map_limits_are_the_save_routes_limits():
    zones = next(
        f for f in form_filler.load_map("delivery")["fields"] if f["key"] == "zones"
    )
    assert zones["max"] == MAX_DELIVERY_ZONES
    assert form_filler.ZONE_CITIES_MAX == MAX_CITIES_PER_ZONE


# --- the engine --------------------------------------------------------------


def test_meshek_24s_sentence_becomes_the_whole_card():
    draft = _draft(_answer())
    assert draft == {
        "nationwide": "nationwide",
        "delivery_cities": [],
        "excluded_cities": ["אילת"],
        "delivery_fee": 29,
        "free_delivery_above": 500,
        "delivery_min_order": 250,
        "zones": [{**ZONE, "cities": ["פרדס חנה-כרכור", "זכרון יעקב"]}],
    }


def test_a_city_the_text_does_not_write_is_dropped_from_a_zone():
    # «עד זכרון» is a range: the model must not fill in the cities between.
    zone = {**ZONE, "cities": ["פרדס חנה", "בנימינה", "זכרון יעקב"]}
    assert _draft(_answer(zones=[zone]))["zones"][0]["cities"] == [
        "פרדס חנה-כרכור",
        "זכרון יעקב",
    ]


def test_a_city_only_in_the_cities_table_is_kept_when_the_route_passes_it():
    # The static list has no «עין שמר»; without the table it is lost.
    # MEH-4158: «פרדס חנה-כרכור» joined the static list, so it no longer
    # tells the two paths apart.
    zone = {**ZONE, "cities": ["עין שמר", "זכרון יעקב"]}
    text = "מעין שמר עד זכרון יעקב משלוח חינם מעל 250."
    table = {form_filler.KNOWN_CITIES: [(city_key("עין שמר"), "עין שמר")]}
    data = _answer(zones=[zone])
    assert _draft(data, text, {})["zones"][0]["cities"] == ["זכרון יעקב"]
    assert _draft(data, text, table)["zones"][0]["cities"] == ["עין שמר", "זכרון יעקב"]


def test_the_cities_table_never_reaches_the_prompt():
    fields = form_filler._fields_block(form_filler.load_map("delivery"), KNOWN)
    assert "אור עקיבא" not in fields


def test_a_city_not_on_the_sites_list_is_dropped():
    text = "משלוחים לחיפה ולכפר הדמיוני, 20 ש״ח."
    draft = _draft(
        _answer(nationwide=None, delivery_cities=["חיפה", "כפר הדמיוני"], zones=[]),
        text,
    )
    assert draft["delivery_cities"] == ["חיפה"]


def test_a_number_the_text_does_not_state_for_that_term_is_dropped():
    draft = _draft(_answer(delivery_fee=35, delivery_min_order=300))
    assert draft["delivery_fee"] is None
    assert draft["delivery_min_order"] is None
    assert draft["free_delivery_above"] == 500


def test_a_number_written_for_another_term_does_not_back_this_one():
    # Review finding: «500 ש״ח» is the free-above amount, «250 ש״ח» the minimum.
    # A model that swaps them is not believed, whatever currency sits beside.
    swapped = _draft(
        _answer(delivery_fee=250, free_delivery_above=250, delivery_min_order=500)
    )
    assert swapped["delivery_fee"] is None
    assert swapped["delivery_min_order"] is None
    # «מעל 250» is also written, for the zone: the text states it, so it is kept.
    # Telling a zone's clause from the root's is the prompt's job, not the check's.
    right = _draft(_answer())
    assert (
        right["delivery_fee"],
        right["free_delivery_above"],
        right["delivery_min_order"],
    ) == (29, 500, 250)


def test_a_number_ending_a_sentence_is_kept():
    text = "משלוח לכל הארץ, חינם מעל 300."
    draft = _draft(
        _answer(
            delivery_fee=None,
            delivery_min_order=None,
            free_delivery_above=300,
            zones=[],
        ),
        text,
    )
    assert draft["free_delivery_above"] == 300


def test_a_zones_terms_are_checked_in_the_zones_own_sentence():
    zone = {**ZONE, "delivery_fee": 500, "free_delivery_above": 250}
    got = _draft(_answer(zones=[zone]))["zones"][0]
    assert got["delivery_fee"] is None and got["free_delivery_above"] == 250


def test_free_above_written_without_a_currency_is_kept():
    assert _draft(_answer())["zones"][0]["free_delivery_above"] == 250  # «מעל 250»


def test_zone_states_0_1_many():
    assert _draft(_answer(zones=[]))["zones"] == []
    assert len(_draft(_answer())["zones"]) == 1
    text = TEXT + " לחיפה משלוח 15 ש״ח."
    north = {
        "cities": ["חיפה"],
        "delivery_fee": 15,
        "free_delivery_above": None,
        "delivery_min_order": None,
    }
    assert [
        z["cities"] for z in _draft(_answer(zones=[ZONE, north]), text)["zones"]
    ] == [
        ["פרדס חנה-כרכור", "זכרון יעקב"],
        ["חיפה"],
    ]


def test_a_zone_with_no_city_or_no_term_is_dropped():
    no_city = {**ZONE, "cities": ["עיר שלא כתובה"]}
    no_term = {**ZONE, "free_delivery_above": None}
    assert _draft(_answer(zones=[no_city, no_term]))["zones"] == []


def test_a_city_sits_in_one_zone():
    second = {**ZONE, "cities": ["זכרון יעקב"], "free_delivery_above": 500}
    zones = _draft(_answer(zones=[ZONE, second]))["zones"]
    assert len(zones) == 1  # the second zone's only city was already taken


def test_a_bad_shape_from_the_model_is_dropped_not_raised():
    draft = _draft(
        _answer(zones=["פרדס חנה", None, {"cities": "זכרון"}], delivery_cities="חיפה")
    )
    assert draft["zones"] == [] and draft["delivery_cities"] == []


# --- the route ---------------------------------------------------------------


def test_the_route_returns_the_delivery_draft(client, db, monkeypatch):
    db.add(City(name_he="פרדס חנה-כרכור"))
    db.commit()
    user = _owner(db)
    calls = _patch(monkeypatch, _answer())
    r = client.post(URL, json={"text": TEXT}, headers=auth_header(user))
    assert r.status_code == 200, r.text
    assert r.json()["form"] == "delivery"
    assert r.json()["draft"]["zones"][0]["cities"] == ["פרדס חנה-כרכור", "זכרון יעקב"]
    assert "zones" in calls[0]["messages"][0]["content"]


def test_no_key_is_the_hebrew_503(client, db, monkeypatch):
    monkeypatch.setattr(form_filler, "_get_client", lambda: None)
    user = _owner(db)
    r = client.post(URL, json={"text": TEXT}, headers=auth_header(user))
    assert r.status_code == 503
    assert "ידנית" in detail_text(r.json()["detail"])
