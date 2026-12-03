"""
MEH-4167: scripts/ios-sim/flash_detect.py finds a strip of the screen that
changes and comes back within 150 ms, and nothing else.

The real-data cases are strip means cut from Sapir's iPhone recording of
02/12 (MEH-4161, tests/fixtures/meh4167_iphone_back_strips.json): the header
band missing at 13.30 s and 16.15 s, the iOS swipe at 19.3 s and a still
moment. The synthetic cases pin the edges: too long, never back, too small.
"""
import importlib.util
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("flash_detect", ROOT / "scripts" / "ios-sim" / "flash_detect.py")
fd = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(fd)

FIXTURE = json.loads((ROOT / "tests" / "fixtures" / "meh4167_iphone_back_strips.json").read_text())
FPS = 60
STRIPS = 10
BASE = [200.0] * STRIPS


def clip(frames):
    return [list(f) for f in frames]


def with_top(value):
    f = list(BASE)
    f[0] = value
    return f


@pytest.mark.parametrize("name", sorted(FIXTURE["clips"]))
def test_iphone_recording_clips(name):
    c = FIXTURE["clips"][name]
    found = fd.find_flashes_in_strips(c["strips"], FIXTURE["fps"], 150)
    assert len(found) == c["flashes"], found


def test_iphone_band_flash_is_in_the_top_strips():
    c = FIXTURE["clips"]["band_13_3"]
    (f,) = fd.find_flashes_in_strips(c["strips"], FIXTURE["fps"], 150)
    assert f["top"] == 0.0 and f["bottom"] <= 0.2, f
    assert 30 <= f["ms"] <= 100, f


def test_the_swipe_clip_moves():
    """Its 0 is evidence only if something changed in it."""
    s = FIXTURE["clips"]["swipe_19_3"]["strips"]
    biggest = max(max(abs(p - q) for p, q in zip(s[i], s[i - 1])) for i in range(1, len(s)))
    assert biggest >= fd.CHANGED


def test_two_frame_flash_found():
    frames = [BASE] * 10 + [with_top(120.0)] * 2 + [BASE] * 10
    (f,) = fd.find_flashes_in_strips(clip(frames), FPS, 150)
    assert f == {"t": round(10 / FPS, 2), "ms": 33, "top": 0.0, "bottom": 0.1}


def test_longer_than_the_limit_is_not_a_flash():
    frames = [BASE] * 10 + [with_top(120.0)] * 20 + [BASE] * 10  # 333 ms
    assert fd.find_flashes_in_strips(clip(frames), FPS, 150) == []


def test_a_change_that_stays_is_not_a_flash():
    frames = [BASE] * 10 + [with_top(120.0)] * 30
    assert fd.find_flashes_in_strips(clip(frames), FPS, 150) == []


def test_a_small_change_is_not_a_flash():
    frames = [BASE] * 10 + [with_top(200.0 + fd.CHANGED - 1)] * 2 + [BASE] * 10
    assert fd.find_flashes_in_strips(clip(frames), FPS, 150) == []


def test_windows():
    assert fd.in_windows(5.0, [(4.8, 7.5)])
    assert not fd.in_windows(8.0, [(4.8, 7.5)])
