"""
Module:   address_line
Purpose:  One printed «street, city» line for every place the site shows or
          sends: the city is added only when the street a business typed
          does not already end with it, so «הרצל 5, חיפה» is never printed
          as «הרצל 5, חיפה, חיפה» (MEH-3959), nor «הרצל 5, תל אביב,
          תל אביב-יפו».
Does NOT: decide what is public. Callers pass the street only when the
          location is `exact` (product_order_views.pickup_address,
          group_buy_pickup_place.location_out).
          Nor change a text that is kept: orders of one place are matched by
          product_orders.place_label, so place_once cleans what is shown only.
Related:  frontend/lib/address-line.js (the same rule for the screens;
          tests/fixtures/address_line_cases.json holds the two together);
          frontend/lib/label-names-city.js and pickup-point-name.js placeOnce
          (the twins of label_names_city and place_once, held to one table:
          tests/fixtures/label_names_city.json).
History:  MEH-3959 (creation, after a pickup line read «…, זכרון יעקב,
          זכרון יעקב»). MEH-4467 (a pickup point whose own name says its city;
          another spelling of the town is the same town).
"""

import re
from functools import lru_cache

from app.data.cities import town_key
from app.services.city_centroid import bundled_city_names

# MEH-4467: joined towns that people call by the first name. The screens' list
# (frontend/lib/towns-holding-a-town.json) is written from this one by
# scripts/shared_constants.py.
CALLED_BY_FIRST_NAME = frozenset(
    {
        "בית יצחק-שער חפר",
        "בנימינה-גבעת עדה",
        "כוכב יאיר-צור יגאל",
        "מודיעין-מכבים-רעות",
        "מעלות-תרשיחא",
        "פרדס חנה-כרכור",
        "קדימה-צורן",
        "תל אביב-יפו",
    }
)
_LABEL_SEPARATOR = re.compile(r" [-–] |[·,|/()]")


@lru_cache(maxsize=512)
def _longer_towns(town: str) -> tuple[str, ...]:
    """The towns that hold this one as a whole word: «גן יבנה» for «יבנה»."""
    return tuple(
        name
        for name in bundled_city_names()
        if name.startswith(town + " ") or name.endswith(" " + town)
    )


def _one_space(text: str | None) -> str:
    return " ".join((text or "").split())


def _ends_with_city(address: str, city: str) -> bool:
    """True when the city is the last comma part of the address, its last
    words, alone or after «ב» («שוק האיכרים בחיפה»), or what follows a house
    number. A street NAMED after a city («דרך חיפה 5») does not end with it, so
    it still gets the city. Without a comma or a number another spelling does
    not count: «שדרות רעות» is a street in מודיעין-מכבים-רעות."""
    last = address.rsplit(",", 1)[-1].strip()
    key = town_key(city)
    if town_key(last) == key or address.endswith((" " + city, " ב" + city)):
        return True
    words = last.split()
    numbers = [i for i, word in enumerate(words) if any(map(str.isdigit, word))]
    return bool(numbers) and town_key(" ".join(words[numbers[-1] + 1 :])) == key


def address_line(address: str | None, city: str | None) -> str:
    """«<address>, <city>», without repeating a city the address already
    carries. Either part may be missing; both missing gives ""."""
    street = " ".join((address or "").split()).rstrip(" ,.")
    town = " ".join((city or "").split())
    if street and town and _ends_with_city(street, town):
        return street
    return ", ".join(p for p in (street, town) if p)


def label_names_city(label: str | None, city: str | None) -> bool:
    """True when an owner's own name for a place already says its city
    («דוכן בחיפה», city «חיפה»). Whole words only; «גן יבנה» does not name
    «יבנה». The «ב» counts at the end of a part only: «בעלי המשק» does not
    name «עלי»."""
    town = _one_space(city)
    if not town:
        return False
    joined = re.sub(r" [-–] ", "-", town)
    if joined in CALLED_BY_FIRST_NAME and label_names_city(label, joined.split("-")[0]):
        return True
    for part in _LABEL_SEPARATOR.split(_one_space(label)):
        said = part.strip()
        if said in (town, "ב" + town):
            return True
        if (
            said.startswith(town + " ") or said.endswith((" " + town, " ב" + town))
        ) and not any(longer in said for longer in _longer_towns(town)):
            return True
    return False


def place_once(text: str | None) -> str:
    """A kept «name, street, city» line without a last city that the text
    before it already says. A street NAMED after the city («חיפה 5, חיפה»)
    does not say it, so the city stays."""
    before, comma, city = (text or "").rpartition(", ")
    said = ",".join(
        part
        for part in before.split(",")
        if not re.match(rf"\s*{re.escape(city.strip())} .*\d", part)
    )
    return before if comma and label_names_city(said, city) else text or ""
