"""MEH-2109 (08/12): the agent never falls behind the business page.

Every filter of the public business list (SearchFilters) is either an
argument of search_businesses or listed in NOT_EXPOSED with a reason, and every
field of the business page payload (ProducerDetailOut, ProductOut) is either
shown to the agent or listed with a reason. A new filter or field on the site
fails here until someone decides what the agent sees.
"""

import dataclasses
import typing

from app.schemas.schemas import ProductOut
from app.services import mcp_business_out as out
from app.services import mcp_search_args as args
from app.services.mcp_directory import SEARCH_ARGS
from app.services.producer_detail import detail_payload
from app.services.search_service import SearchFilters


def _covered_axes() -> set[str]:
    axes: set[str] = set()
    for a in args.BASE_ARG_AXES.values():
        axes |= a
    for _parser, a in args.PARSERS.values():
        axes |= a
    return axes


def test_every_search_page_filter_is_an_agent_argument_or_has_a_reason():
    fields = {f.name for f in dataclasses.fields(SearchFilters)}
    assert len(fields) >= 40  # control: the dataclass was read
    covered = _covered_axes()
    missing = sorted(fields - covered - set(args.NOT_EXPOSED))
    assert not missing, (
        f"Site filters the agent can't use and nobody decided: {missing}"
    )
    both = sorted(covered & set(args.NOT_EXPOSED))
    assert not both, f"Both exposed and listed as not exposed: {both}"
    stale = sorted((covered | set(args.NOT_EXPOSED)) - fields)
    assert not stale, f"Names no SearchFilters field: {stale}"


def test_every_argument_has_a_schema_and_a_parser():
    assert set(args.ARG_SCHEMAS) == set(args.PARSERS)
    assert SEARCH_ARGS == set(args.BASE_ARG_AXES) | set(args.ARG_SCHEMAS)


def _check(
    model_fields: set[str], shown: frozenset[str], not_shown: dict[str, str], what: str
):
    missing = sorted(model_fields - shown - set(not_shown))
    assert not missing, (
        f"{what} fields the agent doesn't see and nobody decided: {missing}"
    )
    both = sorted(shown & set(not_shown))
    assert not both, f"{what}: both shown and not shown: {both}"
    stale = sorted((shown | set(not_shown)) - model_fields)
    assert not stale, f"{what}: names no field: {stale}"
    assert all(len(r) > 10 for r in not_shown.values()), f"{what}: a reason is empty"


def test_every_business_page_field_is_shown_or_has_a_reason():
    detail = typing.get_type_hints(detail_payload)["return"]
    fields = set(detail.model_fields)
    assert len(fields) >= 100  # control
    _check(fields, out.BUSINESS_FIELDS_SHOWN, out.BUSINESS_FIELDS_NOT_SHOWN, "Business")


def test_every_product_field_is_shown_or_has_a_reason():
    fields = set(ProductOut.model_fields)
    assert len(fields) >= 25  # control
    _check(fields, out.PRODUCT_FIELDS_SHOWN, out.PRODUCT_FIELDS_NOT_SHOWN, "Product")


# ------------------------------------------------- behaviour of the new filters


def _vegan_and_plain(db):
    from app.models import Product
    from tests.conftest import make_producer

    vegan = make_producer(db, name="מטבח סימונים טבעוני")
    vegan.slug = "marks-vegan"
    plain = make_producer(db, name="מטבח סימונים רגיל")
    plain.slug = "marks-plain"
    db.add_all(
        [
            Product(
                producer_id=vegan.id,
                name="קציצות עדשים",
                price_min=40,
                is_vegan=True,
                is_gluten_free=True,
                ingredients="עדשים, בצל",
                allergens=["sesame"],
            ),
            Product(
                producer_id=plain.id, name="קציצות בשר", price_min=50, no_allergens=True
            ),
            Product(producer_id=plain.id, name="עוגה", price_min=30),
        ]
    )
    db.commit()
    return vegan, plain


def test_diet_filter_returns_only_businesses_with_that_mark(client, db):
    from tests.test_meh2109_mcp_orders import _ok

    _vegan_and_plain(db)
    both = _ok(client, "search_businesses", {"query": "מטבח סימונים"})
    assert both["total"] == 2  # control: the plain one is found without the filter
    vegan = _ok(
        client, "search_businesses", {"query": "מטבח סימונים", "diet": ["vegan"]}
    )
    assert [r["slug"] for r in vegan["results"]] == ["marks-vegan"]
    assert {"gluten_free", "vegan"} <= set(vegan["results"][0]["diet"])
    # vegetarian counts a vegan product, as on the site (MEH-1438)
    veg = _ok(
        client, "search_businesses", {"query": "מטבח סימונים", "diet": ["vegetarian"]}
    )
    assert [r["slug"] for r in veg["results"]] == ["marks-vegan"]


def test_unknown_diet_code_is_a_tool_error_that_names_the_codes(client):
    from tests.test_meh2109_mcp_orders import _call

    result = _call(client, "search_businesses", {"diet": ["keto"]})
    assert result["isError"] is True
    assert "gluten_free" in result["content"][0]["text"]  # it names the valid codes


def test_order_date_out_of_range_is_a_tool_error(client):
    from tests.test_meh2109_mcp_orders import _call

    result = _call(client, "search_businesses", {"order_date": "2001-01-01"})
    assert result["isError"] is True


def test_product_shows_its_diet_ingredients_and_tells_unknown_allergens_from_none(
    client, db
):
    from tests.test_meh2109_mcp_orders import _ok

    _vegan_and_plain(db)
    vegan = _ok(client, "get_business", {"slug": "marks-vegan"})
    dish = vegan["products"][0]
    assert set(dish["diet"]) == {"gluten_free", "vegan"}
    assert dish["ingredients"] == "עדשים, בצל"
    assert dish["allergens"] == ["sesame"]
    plain = {
        p["name"]: p
        for p in _ok(client, "get_business", {"slug": "marks-plain"})["products"]
    }
    assert plain["קציצות בשר"]["allergens"] == []  # declared none
    assert plain["עוגה"]["allergens"] is None  # not declared
    assert plain["עוגה"]["diet"] == []


def test_delivery_area_and_place_fields_are_shown_or_have_a_reason():
    from app.schemas.catalog import DeliveryAreaOut, ProducerLocationOut

    _check(
        set(DeliveryAreaOut.model_fields),
        out.AREA_FIELDS_SHOWN,
        out.AREA_FIELDS_NOT_SHOWN,
        "Delivery area",
    )
    _check(
        set(ProducerLocationOut.model_fields),
        out.PLACE_FIELDS_SHOWN,
        out.PLACE_FIELDS_NOT_SHOWN,
        "Place",
    )


# One valid value per argument; each parser must set only the axes it declares.
SAMPLES = {
    "diet": ["vegan", "gluten_free"],
    "fully": ["vegetarian"],
    "allergen_free": ["sesame"],
    "kosher_level": "mehadrin",
    "kashrut_type": "parve",
    "cuisine": ["mizrahi"],
    "supervisor": ["sup-landa"],
    "service": ["pickup", "walk_in_store"],
    "delivers_to": "חיפה",
    "takes_orders": True,
    "order_hours_open_now": True,
    "offers": ["group_buy"],
    "verified": True,
    "in_season": True,
    "grass_fed": True,
    "delivery_nationwide": True,
    "accessible_entrance": True,
    "well_rated": True,
    "price_up_to": 30,
    "sort": "rating",
}


def test_every_parser_sets_exactly_the_axes_it_declares():
    from app.utils.clock import israel_today

    samples = {**SAMPLES, "order_date": israel_today().isoformat()}
    assert set(samples) == set(args.PARSERS)
    for key, value in samples.items():
        parser, axes = args.PARSERS[key]
        got = parser({key: value})
        assert got, key
        assert set(got) <= axes, (key, got)
    assert args.parse({"kashrut_type": "parve"}) == {"kashrut_dairy": "parve"}
    assert args.parse({"service": ["pickup"]}) == {"pickup_points": True}
    assert args.parse({"takes_orders": False}) == {}  # false = don't filter
