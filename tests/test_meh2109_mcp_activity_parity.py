"""MEH-2109 (14/12/2026): the activity tools never fall behind the site.

The business tools already hold every field of the business page to a
decision (test_meh2109_mcp_parity.py). The five activity tools of the public
MCP server (events, experiences, group buys, rescue bags, recipes) had no such
check: a field added to the site's public schema reached the page and never
the agent, and no test asked whether that was meant.

Each field of each tool's site schema must be shown (and the agent's key it
goes to must be documented in the tool's outputSchema), not shown with a
reason, or in the frozen `undecided` list of 14/12, which only shrinks.
Read as data (MEH-3531): nothing runs these lists but this file.

The filters (26/12): every filter of a listing page (app/listing_filters.py)
is answered by arguments the tool really takes (services/mcp_listing_args.py),
and every query parameter of the page's list route is one of those filters.
"""

import importlib

import pytest

from app.services import mcp_activities
from app.listing_filters import (
    LISTING_FILTERS,
    RESCUE_BAG_TYPE_BY_CATEGORY,
    RESCUE_BAG_TYPES,
    RESCUE_DAYS,
    RESCUE_DIETS,
)
from app.main import app
from app.services.mcp_activities import ACTIVITY_FIELDS as TOOLS
from app.services.mcp_activities import ToolFields
from app.services.mcp_listing_args import (
    DAY_OFFSETS,
    DIET_FIELDS,
    LIST_ROUTES,
    LISTING_ARGS,
    LISTING_TOOLS,
    PARAMS_NOT_EXPOSED,
    ROUTE_PARAMS,
    VALUES_NOT_EXPOSED,
)
from app.services.mcp_output_docs import OUTPUT_DOCS

# The undecided fields as of 14/12/2026. Remove a name when a decision moves
# it to shown or not_shown; never add one.
UNDECIDED_CEILING = {
    "search_events": 0,
    "search_experiences": 0,
    "search_group_buys": 0,
    "search_rescue_bags": 0,
    "search_recipes": 0,
}


def _schema_fields(spec: str) -> set[str]:
    module, name = spec.split(":")
    return set(getattr(importlib.import_module(module), name).model_fields)


@pytest.mark.parametrize("tf", TOOLS, ids=[t.tool for t in TOOLS])
def test_every_site_field_is_shown_not_shown_or_already_undecided(tf: ToolFields):
    fields = _schema_fields(tf.schema)
    assert len(fields) >= 10  # control: the schema was read
    shown, not_shown, undecided = set(tf.shown), set(tf.not_shown), tf.undecided
    missing = sorted(fields - shown - not_shown - undecided)
    assert not missing, (
        f"{tf.tool}: site fields the agent doesn't get and nobody decided: "
        f"{missing}. Add each to shown (and to the tool's row) or to not_shown "
        "with a reason in services/mcp_activities.py."
    )
    overlap = sorted(
        (shown & not_shown) | (shown & undecided) | (not_shown & undecided)
    )
    assert not overlap, f"{tf.tool}: listed twice: {overlap}"
    stale = sorted((shown | not_shown | undecided) - fields)
    assert not stale, f"{tf.tool}: names no field of {tf.schema}: {stale}"
    assert all(len(r) > 10 for r in tf.not_shown.values()), f"{tf.tool}: empty reason"


@pytest.mark.parametrize("tf", TOOLS, ids=[t.tool for t in TOOLS])
def test_the_undecided_list_only_shrinks(tf: ToolFields):
    assert len(tf.undecided) <= UNDECIDED_CEILING[tf.tool], (
        f"{tf.tool}: a new field went into undecided. Decide it: shown or not_shown."
    )


@pytest.mark.parametrize("tf", TOOLS, ids=[t.tool for t in TOOLS])
def test_every_shown_field_lands_on_a_documented_key(tf: ToolFields):
    docs = OUTPUT_DOCS[tf.tool]
    unknown = sorted(
        f"{site} -> {key}"
        for site, key in tf.shown.items()
        if f"results[].{key}" not in docs
    )
    assert not unknown, (
        f"{tf.tool}: shown on a key the tool's outputSchema doesn't have: {unknown}"
    )


def test_every_activity_tool_is_held():
    """Every search tool of services/mcp_activities.py, so a sixth one is
    held the day it is added."""
    activity = {name for name in mcp_activities.HANDLERS if name.startswith("search_")}
    assert len(activity) >= 5  # control
    assert activity == {t.tool for t in TOOLS}
    assert set(UNDECIDED_CEILING) == {t.tool for t in TOOLS}


# ---------- the listing pages' filters ----------

PAGES = sorted(LISTING_FILTERS)


def _arguments(page: str) -> dict:
    tool = LISTING_TOOLS[page]
    schema = next(t for t in mcp_activities.TOOLS if t["name"] == tool)
    return schema["inputSchema"]["properties"]


def _enum(spec: dict) -> set[str]:
    return set(spec.get("enum") or spec.get("items", {}).get("enum") or [])


def test_every_listing_page_is_held():
    assert len(PAGES) >= 4  # control
    assert set(PAGES) == set(LISTING_ARGS) == set(LISTING_TOOLS) == set(LIST_ROUTES)
    assert set(LISTING_TOOLS.values()) <= {t.tool for t in TOOLS}


@pytest.mark.parametrize("page", PAGES)
def test_every_filter_of_a_page_is_an_argument_of_its_tool(page):
    filters, answered = LISTING_FILTERS[page], LISTING_ARGS[page]
    assert set(filters) == set(answered), (
        f"{page}: the page and the tool name different filters: "
        f"{sorted(set(filters) ^ set(answered))}. A new chip needs an argument "
        "in services/mcp_listing_args.py."
    )
    taken = _arguments(page)
    for name, args in answered.items():
        missing = [a for a in args if a not in taken]
        assert args and not missing, f"{page}.{name}: the tool doesn't take {missing}"


# Their only fixed chips are the dates, so the test below has nothing to compare.
PAGES_WITHOUT_FIXED_CHIPS = {"events", "experiences"}


@pytest.mark.parametrize("page", PAGES)
def test_every_chip_value_can_be_asked_for(page):
    taken = _arguments(page)
    compared = 0
    for name, values in LISTING_FILTERS[page].items():
        if not values or name == "when":  # the date chips are two free dates
            continue
        compared += 1
        offered = set().union(*(_enum(taken[a]) for a in LISTING_ARGS[page][name]))
        withheld = {v for p, f, v in VALUES_NOT_EXPOSED if (p, f) == (page, name)}
        assert set(values) - offered == withheld, (
            f"{page}.{name}: chips the agent can't ask for, without a reason in "
            f"VALUES_NOT_EXPOSED: {sorted(set(values) - offered - withheld)}"
        )
    # control: a page whose lists came back empty is not a pass
    assert (compared == 0) is (page in PAGES_WITHOUT_FIXED_CHIPS), (
        f"{page}: {compared} chip lists compared"
    )


def test_every_bag_chip_has_a_rule_behind_it():
    """The arguments' allowed values come from the same list as the chips, so
    a new chip is accepted at once; this says it also filters."""
    assert set(DAY_OFFSETS) == set(RESCUE_DAYS)
    assert set(DIET_FIELDS) == set(RESCUE_DIETS)
    assert set(RESCUE_BAG_TYPE_BY_CATEGORY.values()) == set(RESCUE_BAG_TYPES)


@pytest.mark.parametrize("page", PAGES)
def test_every_parameter_of_the_list_route_is_a_held_filter(page):
    parameters = app.openapi()["paths"][LIST_ROUTES[page]]["get"]["parameters"]
    names = {p["name"] for p in parameters if p["in"] == "query"}
    assert names  # control: the route was read
    unknown = sorted(
        n
        for n in names - set(PARAMS_NOT_EXPOSED)
        if ROUTE_PARAMS.get(n) not in LISTING_FILTERS[page]
    )
    assert not unknown, (
        f"{LIST_ROUTES[page]}: parameters no assistant filter answers: {unknown}. "
        "Add the filter to app/listing_filters.py and LISTING_ARGS, or say why "
        "not in PARAMS_NOT_EXPOSED."
    )
