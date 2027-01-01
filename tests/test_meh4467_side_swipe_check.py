"""
MEH-4467: scripts/ios-sim/side_swipe_check.py says when a row that goes
sideways did not follow the finger. The numbers of the first case are the large
card on production in the iPhone simulator (run 52971865326): it stood on the
second photo before any touch, and then did not move.
"""
import importlib.util
import sys
from pathlib import Path

import pytest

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


class _Phone:
    """A driver whose page hears only the touch number `hears`."""

    def __init__(self, hears):
        self.hears, self.touches = hears, 0

    def execute_script(self, script, *_):
        if script.startswith("mobile:"):
            self.touches += 1
        if script == "return window.__y" and self.touches >= self.hears:
            return 300
        return None


def test_the_measuring_touch_is_sent_until_the_page_hears_it(monkeypatch):
    monkeypatch.setattr(side.time, "sleep", lambda _s: None)
    phone = _Phone(hears=3)
    finger = side.Finger(phone)
    finger.calibrate()
    assert (phone.touches, finger.top) == (3, 100)


def test_a_page_that_never_hears_a_touch_stops_the_run(monkeypatch):
    monkeypatch.setattr(side.time, "sleep", lambda _s: None)
    with pytest.raises(RuntimeError, match="nothing was checked"):
        side.Finger(_Phone(hears=99)).calibrate()


def test_a_page_that_is_not_ours_is_never_read_as_checked(monkeypatch):
    class SignIn:
        title = "Log in to Vercel"

        def get(self, _url):
            pass

        def execute_script(self, _script, *_):
            return False

    monkeypatch.setattr(side.time, "sleep", lambda _s: None)
    with pytest.raises(RuntimeError, match="not a page of our site"):
        side.check(SignIn(), "http://127.0.0.1:1")


def test_one_page_that_answers_an_error_stops_the_pass(monkeypatch):
    class Phone:
        """Every page is ours but /events, which is the relay's error page."""

        title, url = "מהמקור", ""

        def get(self, url):
            self.url = url

        def execute_script(self, script, *_):
            return not self.url.endswith("/events") if script == side.OURS_JS else None

    row = {"page": "/", "name": "row", "seen": True, "faults": []}
    monkeypatch.setattr(side.time, "sleep", lambda _s: None)
    monkeypatch.setattr(side.Finger, "calibrate", lambda _self: None)
    monkeypatch.setattr(side, "business_pages", lambda _origin: [])
    monkeypatch.setattr(side, "check_rows", lambda *_: [row])
    results = side.check(Phone(), "http://127.0.0.1:1")
    assert [r["page"] for r in results if "stopped" in r] == ["/events"]
    assert side.report(results) == 2
