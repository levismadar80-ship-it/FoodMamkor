"""
MEH-4167: scripts/ios-sim/swipe_check.py calls a frame dark only when its
content area is dark and the frames around it are light.

The real case is the luma of Sapir's 09/12 iPhone recording around the black
frame after a swipe Back (frames 299-305 of the upload, mean Y measured with
ffmpeg signalstats: 185.9 … 13.5 … 186.3). The synthetic cases pin the edges:
a dark page that stays dark (a dark theme, a video) and a slow fade.
"""
import importlib.util
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts" / "ios-sim"))
_spec = importlib.util.spec_from_file_location("swipe_check", ROOT / "scripts" / "ios-sim" / "swipe_check.py")
sc = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(sc)

SAPIR_0912 = [185.94, 185.98, 185.99, 13.48, 186.34, 186.34, 186.34]


def _frames(lumas, h=40, w=16):
    return np.stack([np.full((h, w), v) for v in lumas]).astype(np.int16)


def test_the_black_frame_of_sapirs_recording_is_found():
    found, _ = sc.dark_frames(_frames(SAPIR_0912))
    assert [f["frame"] for f in found] == [3]


def test_a_page_that_stays_dark_is_not_a_flash():
    found, _ = sc.dark_frames(_frames([20.0] * 7))
    assert found == []


def test_a_slow_fade_is_not_a_flash():
    found, _ = sc.dark_frames(_frames([186, 150, 100, 40, 100, 150, 186]))
    assert found == []


def test_a_share_link_is_opened_once_and_paths_use_its_origin():
    origin, share = sc.split_base("https://x.vercel.app/?_vercel_share=abc")
    assert (origin, share) == ("https://x.vercel.app", "https://x.vercel.app/?_vercel_share=abc")
    assert sc.split_base("https://mehamakor.co.il") == ("https://mehamakor.co.il", None)
