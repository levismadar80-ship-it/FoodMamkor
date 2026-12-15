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
"""

import importlib

import pytest

from app.services import mcp_activities
from app.services.mcp_activities import ACTIVITY_FIELDS as TOOLS
from app.services.mcp_activities import ToolFields
from app.services.mcp_output_docs import OUTPUT_DOCS

# The undecided fields as of 14/12/2026. Remove a name when a decision moves
# it to shown or not_shown; never add one.
UNDECIDED_CEILING = {
    "search_events": 3,
    "search_experiences": 5,
    "search_group_buys": 10,
    "search_rescue_bags": 4,
    "search_recipes": 2,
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
