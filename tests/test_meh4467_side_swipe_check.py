"""
MEH-4467: scripts/ios-sim/side_swipe_check.py says when a row that goes
sideways did not follow the finger. The numbers of the first case are the large
card on production in the iPhone simulator (run 52971865326): it stood on the
second photo before any touch, and then did not move.
"""
import importlib.util
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts" / "ios-sim"))
_spec = importlib.util.spec_from_file_location("side_swipe_check", ROOT / "scripts" / "ios-sim" / "side_swipe_check.py")
side = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(side)


def _row(left=0, snap="x mandatory", chosen=False):
    return {"left": left, "snap": snap, "width": 388, "all": 1164, "chosen": chosen}


def test_the_card_that_jumped_and_stuck_is_two_faults_and_more():
    faults = side.judge(_row(left=-388), on=388, back=388)
    assert len(faults) == 3
    assert "before any touch" in faults[0]


def test_a_row_that_follows_the_finger_has_no_fault():
    assert side.judge(_row(), on=388, back=0) == []


def test_a_row_that_moves_on_and_not_back_is_a_fault():
    assert side.judge(_row(), on=388, back=388) == ["a finger did not move it back (388 > 388)"]


def test_a_row_opened_on_its_chosen_tab_may_stand_past_the_start():
    assert side.judge(_row(left=-200, chosen=True), on=500, back=120) == []


def test_a_row_already_at_its_end_is_not_asked_to_go_on():
    assert side.judge(_row(left=-776, chosen=True), on=776, back=388) == []


def test_too_little_seen_is_not_a_pass(capsys):
    seen = {"page": "/", "name": "row", "seen": True, "faults": []}
    assert side.report([seen] * 5) == 0
    assert side.report([seen] * 4) == 2
    assert side.report([seen] * 5 + [{"page": "/map", "name": "(the page)", "seen": False, "stopped": "Timeout"}]) == 2
    assert side.report([seen] * 5 + [{**seen, "faults": ["stuck"]}]) == 1
