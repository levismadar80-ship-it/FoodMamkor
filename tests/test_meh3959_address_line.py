"""MEH-3959: a printed pickup line never repeats the city."""

from app.services.address_line import address_line


def test_city_already_last_part_is_not_repeated():
    assert (
        address_line("רחוב המייסדים 12, זכרון יעקב", "זכרון יעקב")
        == "רחוב המייסדים 12, זכרון יעקב"
    )


def test_city_already_last_words_without_comma_is_not_repeated():
    assert address_line("הרצל 5 חיפה", "חיפה") == "הרצל 5 חיפה"


def test_street_named_after_the_city_still_gets_the_city():
    assert address_line("דרך חיפה 5", "חיפה") == "דרך חיפה 5, חיפה"


def test_plain_street_gets_the_city():
    assert address_line("הרצל 5", "חיפה") == "הרצל 5, חיפה"


def test_missing_parts():
    assert address_line(None, "חיפה") == "חיפה"
    assert address_line("הרצל 5", None) == "הרצל 5"
    assert address_line(None, None) == ""
    assert address_line("  ", "") == ""


def test_trailing_comma_and_extra_spaces_are_cleaned():
    assert address_line("הרצל 5,  ", " חיפה ") == "הרצל 5, חיפה"


# The two places the bug was seen, end to end.
from types import SimpleNamespace  # noqa: E402

from app.services import product_order_views as views  # noqa: E402
from app.services.group_buy_pickup_place import place_line  # noqa: E402
from tests import test_meh3263_order_route as route  # noqa: E402
from tests._test_meh3263_order_route__common import Shop, _primary, stored_order  # noqa: E402

flag_on = route.flag_on


def test_a_confirmed_pickup_whose_street_carries_the_city_names_it_once(
    client, db, flag_on
):
    shop = Shop(db)
    _primary(
        db,
        shop,
        address="רחוב המייסדים 12, זכרון יעקב",
        city="זכרון יעקב",
        location_precision="exact",
    )
    order = stored_order(db, shop, status="confirmed", pickup_code="4821")
    assert views.pickup_address(db, order) == "רחוב המייסדים 12, זכרון יעקב"


def test_a_group_buy_email_place_line_names_the_city_once():
    loc = SimpleNamespace(
        id=1,
        label="המאפייה",
        city="זכרון יעקב",
        address="רחוב המייסדים 12, זכרון יעקב",
        lat=None,
        lng=None,
        location_precision="exact",
    )
    assert place_line(loc) == "איפה: המאפייה, רחוב המייסדים 12, זכרון יעקב\n"


def test_a_city_that_ends_another_city_name_is_still_added():
    # «יהוד» is the end of «אור יהודה» only as letters, not as a word.
    assert address_line("הרצל 5, אור יהודה", "יהוד") == "הרצל 5, אור יהודה, יהוד"


def test_a_trailing_full_stop_does_not_hide_the_city():
    assert address_line("הרצל 5, חיפה.", "חיפה") == "הרצל 5, חיפה"


# MEH-4467 (Sapir 27/12, «מופיע כפול»): the owner types the city into a pickup
# point's own name. The same table runs in frontend/__tests__/AddressLine.test.js.
import json  # noqa: E402
from pathlib import Path  # noqa: E402

import pytest  # noqa: E402

from app.services import address_line as lines  # noqa: E402
from app.services import product_order_facts as facts  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
CASES = json.loads(
    (ROOT / "tests/fixtures/label_names_city.json").read_text(encoding="utf-8")
)


@pytest.mark.parametrize(("label", "city", "expected"), CASES["names"])
def test_a_label_names_its_city(label, city, expected):
    assert lines.label_names_city(label, city) is expected


@pytest.mark.parametrize(("text", "shown"), CASES["lines"])
def test_a_place_text_says_its_city_once(text, shown):
    assert lines.place_once(text) == shown


@pytest.mark.parametrize(("street", "city", "line"), CASES["addresses"])
def test_an_event_place_that_ends_in_its_city(street, city, line):
    assert address_line(street, city) == line


def test_the_joined_towns_are_the_screens_own_list():
    towns = json.loads(
        (ROOT / "frontend/lib/towns-holding-a-town.json").read_text(encoding="utf-8")
    )
    assert sorted(lines.CALLED_BY_FIRST_NAME) == sorted(towns["called_by_first_name"])


def test_a_group_buy_email_whose_branch_is_named_after_its_city():
    loc = SimpleNamespace(
        id=1,
        label="הסניף בחיפה",
        city="חיפה",
        address="הנמל 4",
        lat=None,
        lng=None,
        location_precision="exact",
    )
    assert place_line(loc) == "איפה: הסניף בחיפה, הנמל 4\n"
    loc.location_precision = "approximate"
    assert place_line(loc) == "איפה: הסניף בחיפה\n"


@pytest.mark.parametrize("point_id", [None, 7])
def test_an_order_kept_with_a_repeated_city_shows_it_once(point_id):
    point = SimpleNamespace(
        producer_id=1,
        label="דוכן בחיפה",
        address=None,
        city="חיפה",
        location_precision="approximate",
    )
    order = SimpleNamespace(
        fulfilment="pickup",
        status="confirmed",
        producer_id=1,
        pickup_location_id=point_id,
        place_label="דוכן בחיפה, חיפה",
    )
    buyer = views._BuyerFacts(
        producers={},
        settings={},
        primary={},
        points={7: point},
        closing={},
        logged=set(),
        punch={},
        cards={},
    )
    assert buyer.pickup_address(order) == "דוכן בחיפה"
    assert facts.business_pickup_place(order) == "דוכן בחיפה"
    # The kept text stays as it is: orders of one place are matched by it.
    assert order.place_label == "דוכן בחיפה, חיפה"
