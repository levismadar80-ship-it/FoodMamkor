"""The assistant and the MCP say a rating with the digit the page shows (MEH-4821)."""

import re
from pathlib import Path

import pytest

from app.services import review_conflicts

APP = Path(__file__).resolve().parent.parent / "backend" / "app"


@pytest.mark.parametrize(
    ("average", "shown"),
    # What Number(average).toFixed(1) gives in the browser. 4.35 is stored just
    # under the half, so it goes down there too.
    [
        (4.25, 4.3),
        (4.75, 4.8),
        (4.35, 4.3),
        (4.24, 4.2),
        (5, 5.0),
        (0, 0.0),
        (None, 0.0),
    ],
)
def test_a_half_goes_up_as_on_the_page(average, shown):
    assert review_conflicts.shown_rating(average) == shown


def test_no_service_rounds_a_rating_by_itself():
    own = re.compile(r"round\([^)\n]*(avg|average)_rating")
    files = list(APP.rglob("*.py"))
    assert own.search("round(card.avg_rating, 1)") and len(files) > 100
    assert own.search("round(average_rating, 2)")
    assert [f.name for f in files if own.search(f.read_text("utf-8"))] == []
