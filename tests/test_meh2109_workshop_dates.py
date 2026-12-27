"""MEH-2109: the assistants' date search and the site's date shortcuts answer
the same cases (tests/fixtures/workshop_dates_cases.json, also read by
frontend/__tests__/WorkshopDates.test.js): a recurring workshop happens on
each of its coming dates, not only the first."""

import json
from datetime import timedelta
from pathlib import Path

import pytest

from app.services.mcp_listing_args import moved_to_day
from app.utils.clock import israel_today

CASES = json.loads(
    (Path(__file__).parent / "fixtures" / "workshop_dates_cases.json").read_text(
        encoding="utf-8"
    )
)["cases"]
OFFSET = {"today": 0, "tomorrow": 1}


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_the_assistant_finds_a_workshop_on_the_days_the_site_does(case):
    today = israel_today()
    day = today + timedelta(days=OFFSET[case["ask"]])
    row = {
        "event_date": today + timedelta(days=case["first"]),
        "event_time": None,
        "by_arrangement": case["by_arrangement"],
        "sessions": [
            {"date": (today + timedelta(days=n)).isoformat()} for n in case["sessions"]
        ],
    }
    moved = moved_to_day(row, day, day)
    matched = None if moved is None else (moved["event_date"] - today).days
    assert matched == case["on"]
