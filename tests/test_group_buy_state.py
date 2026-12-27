"""MEH-4467: a group buy's status is written in one place, by one table."""

from types import SimpleNamespace

import pytest

from app.services.group_buy_state import TRANSITIONS, move

STATUSES = ("open", "funded", "cancelled", "fulfilled")


@pytest.mark.parametrize("start", STATUSES)
@pytest.mark.parametrize("to", STATUSES)
def test_only_the_moves_in_the_table_are_written(start, to):
    gb = SimpleNamespace(status=start)
    if (start, to) in TRANSITIONS:
        move(gb, to)
        assert gb.status == to
    else:
        with pytest.raises(ValueError):
            move(gb, to)
        assert gb.status == start


def test_what_is_closed_stays_closed():
    assert {start for start, _ in TRANSITIONS} == {"open", "funded"}
