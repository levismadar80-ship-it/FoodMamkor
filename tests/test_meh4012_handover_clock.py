"""The shared day-order window only uses real, forward Israel times."""

import json
from datetime import UTC, datetime, time
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.services import product_order_handover as handover


CLOCK_COPY_HE = (
    "בגלל המעבר לשעון קיץ או חורף, השעה שבחרתם אינה אפשרית ביום הזה. בחרו שעה אחרת."
)
CLOCK_COPY_EN = (
    "Because the clocks change on this day, the selected time isn't available. "
    "Choose another time."
)
MESSAGES = Path(__file__).resolve().parents[1] / "frontend" / "messages"


def test_clock_copy_matches_approved_locales():
    for locale, expected in (("he", CLOCK_COPY_HE), ("en", CLOCK_COPY_EN)):
        messages = json.loads(
            (MESSAGES / f"{locale}.json").read_text(encoding="utf-8")
        )
        assert messages["error"]["api"]["order_handover_clock"] == expected


def _day_order(month: int, day: int):
    return SimpleNamespace(
        slot_start=datetime(2027, month, day, 10),
        time_coordinated=True,
        items=[],
        handover_start=None,
        handover_end=None,
    )


@pytest.fixture(autouse=True)
def fixed_clock(monkeypatch):
    monkeypatch.setattr(handover, "utc_now", lambda: datetime(2027, 1, 1, tzinfo=UTC))


@pytest.mark.parametrize(
    "starts, ends",
    [
        (time(2, 30), None),  # Start is in the spring gap.
        (time(1, 30), None),  # The default end lands in the gap.
        (time(1, 30), time(2, 45)),  # Explicit end is in the gap.
    ],
)
def test_spring_gap_is_rejected_without_mutating_the_order(starts, ends):
    order = _day_order(3, 26)
    with pytest.raises(HTTPException) as refused:
        handover.set_handover(order, starts, ends, False)
    assert refused.value.status_code == 422
    assert refused.value.detail == {
        "code": "order_handover_clock",
        "message": CLOCK_COPY_HE,
        "params": {},
    }
    assert order.handover_start is None and order.handover_end is None


def test_repeated_hour_keeps_the_default_earlier_fold():
    order = _day_order(10, 31)
    assert handover.handover_window(order, time(1, 30), time(1, 45), False) == (
        datetime(2027, 10, 30, 22, 30, tzinfo=UTC),
        datetime(2027, 10, 30, 22, 45, tzinfo=UTC),
    )


def test_wall_order_is_not_enough_when_absolute_order_reverses():
    order = _day_order(10, 31)
    with pytest.raises(HTTPException) as refused:
        handover.handover_window(order, time(1, 30, fold=1), time(1, 45), False)
    assert refused.value.status_code == 422
    assert refused.value.detail["code"] == "order_handover_order"


def test_ordinary_midnight_default_window_is_unchanged():
    order = _day_order(3, 25)
    assert handover.handover_window(order, time(23, 30), None, False) == (
        datetime(2027, 3, 25, 21, 30, tzinfo=UTC),
        datetime(2027, 3, 25, 22, 30, tzinfo=UTC),
    )
