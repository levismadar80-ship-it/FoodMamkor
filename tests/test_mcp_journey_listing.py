"""mcp_journey.listing_problems: the answer of a search_* tool is checked,
not only that one came back (Sapir 16/12/2026, recurring checks). The live
run is in uptime.yml through smoke_production.py; this runs the classifier.
Case `real-search-events` is the answer production gave on 16/12/2026."""

from __future__ import annotations

import importlib
import sys
from pathlib import Path

import pytest

CHECKS = Path(__file__).resolve().parents[1] / "scripts" / "checks"
SITE = "https://mehamakor.co.il/"


@pytest.fixture
def journey(monkeypatch):
    monkeypatch.syspath_prepend(str(CHECKS))
    sys.modules.pop("mcp_journey", None)
    return importlib.import_module("mcp_journey")


REAL_EVENTS = {
    "total": 3,
    "returned": 1,
    "next_offset": None,
    "results": [
        {
            "title": "קטיף",
            "url": "https://mehamakor.co.il/forer/events/1",
            "date": "2026-12-20",
        }
    ],
    "more_results_url": "https://mehamakor.co.il/events",
}


def test_real_search_events_answer_is_right(journey):
    assert journey.listing_problems(REAL_EVENTS, SITE) == []


def test_an_empty_list_is_right(journey):
    empty = {"total": 0, "returned": 0, "results": []}
    assert journey.listing_problems(empty, SITE) == []


@pytest.mark.parametrize(
    ("change", "cue"),
    [
        ({"results": None}, "no results list"),
        ({"total": "3"}, "no results list"),
        ({"returned": 2}, "returned=2"),
        ({"total": 0, "returned": 1}, "but total=0"),
        (
            {"results": [{"url": "https://evil.example/x"}]},
            "without a site URL",
        ),
    ],
    ids=[
        "no-list",
        "total-not-int",
        "returned-mismatch",
        "more-than-total",
        "off-site-url",
    ],
)
def test_each_wrong_answer_is_named(journey, change, cue):
    bad = {**REAL_EVENTS, **change}
    problems = journey.listing_problems(bad, SITE)
    assert any(cue in p for p in problems), problems


def test_a_result_with_no_page_is_right(journey):
    """search_recipes answers url=None for a recipe with no business
    (mcp_activities.py); that is a real state, not a broken link."""
    body = {"total": 1, "returned": 1, "results": [{"title": "x", "url": None}]}
    assert journey.listing_problems(body, SITE) == []


def test_the_site_is_the_origin_of_the_mcp_url(journey):
    assert journey.site_prefix("https://mehamakor.co.il/api/mcp") == SITE
    assert journey.site_prefix("http://localhost:8000/mcp") == "http://localhost:8000/"
