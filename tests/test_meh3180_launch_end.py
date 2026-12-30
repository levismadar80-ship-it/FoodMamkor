"""MEH-3180: business terms §4 «early» promise the end of the launch period on the
price page `price_change_notice_days` ahead. Nothing showed or checked it."""

import json
from datetime import date, timedelta
from pathlib import Path

import pytest

from app import pricing

MESSAGES = Path(__file__).parents[1] / "frontend" / "messages"
NOTICE = pricing.current_price_list().price_change_notice_days


def _problems(over, published, has_sentence):
    """What is missing before the launch can end on `over`."""
    if over is None:
        return [] if published is None else ["a day to show with no end"]
    if published is None:
        return ["the price page shows nothing"]
    found = []
    if published + timedelta(days=NOTICE) > over:
        found.append(f"less than {NOTICE} days ahead")
    if not has_sentence:
        found.append("no sentence around the date (pricing.page.early_ends)")
    return found


def _page_has_the_sentence():
    return all(
        "{until}"
        in json.loads((MESSAGES / f"{locale}.json").read_text(encoding="utf-8"))[
            "pricing"
        ]["page"].get("early_ends", "")
        for locale in ("he", "en")
    )


def test_the_launch_does_not_end_without_its_date_on_the_price_page():
    assert (
        _problems(
            pricing.LAUNCH_OVER_FROM,
            pricing.LAUNCH_END_PUBLISHED_ON,
            _page_has_the_sentence(),
        )
        == []
    )


def test_the_blocker_goes_only_when_the_page_shows_the_date():
    """Charging with no date would leave every later business on the reduced
    rate of the launch, for ever."""
    shown = _page_has_the_sentence() and pricing.LAUNCH_END_PUBLISHED_ON is not None
    blocked = "terms11-launch-end-published" in pricing.SWITCH_ON_BLOCKERS
    assert blocked is not shown


@pytest.mark.parametrize(
    "published, sentence, count",
    [
        (date(2027, 4, 2), True, 0),  # exactly 60 days
        (date(2027, 4, 3), True, 1),
        (None, True, 1),
        (date(2027, 4, 2), False, 1),
    ],
)
def test_the_check_sees_each_thing_that_can_be_missing(published, sentence, count):
    assert len(_problems(date(2027, 6, 1), published, sentence)) == count
