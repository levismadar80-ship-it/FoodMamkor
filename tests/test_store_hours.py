"""
Module:   test_store_hours
Purpose:  The server reads the shop's typed hours as the site does
          (MEH-4821): one list of texts and moments, asked of both sides.
Does NOT: ask about vacations or closed dates (test_one_answer_everywhere).
Related:  app/services/store_hours.py · frontend/__tests__/StoreHoursShared.test.js
"""

import json
from datetime import datetime, timedelta
from pathlib import Path

import pytest

from app.services import store_hours
from app.utils.clock import ISRAEL_TZ

CASES = json.loads(
    (Path(__file__).parent / "fixtures" / "store_hours_cases.json").read_text("utf-8")
)["cases"]
SUNDAY = datetime(2026, 12, 27, tzinfo=ISRAEL_TZ)
STATE = {"open": True, "closed": False, "unknown": None}


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_the_server_reads_the_hours_as_the_site_does(case):
    hour, minute = map(int, case["time"].split(":"))
    now = SUNDAY + timedelta(days=case["day"], hours=hour, minutes=minute)
    assert store_hours.open_now(case["text"], now) is STATE[case["state"]]
    told = store_hours.next_opening(case["text"], now)
    if "next" not in case:
        assert told is None
        return
    ahead, time = case["next"]
    names = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"]
    day = {0: "היום", 1: "מחר"}.get(ahead, names[(case["day"] + ahead) % 7])
    assert told == f"{day} {time}"
