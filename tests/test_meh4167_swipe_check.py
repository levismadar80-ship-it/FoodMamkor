"""
MEH-4167: scripts/ios-sim/swipe_check.py finds a cut to a blank (one-colour)
content area that returns to the page within 3 frames.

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

# (mean, std) of the content area, frames 299-305 of Sapir's 09/12 upload at
# the detector's own scale (flash_detect.frames, 60 fps): the page is cream
# with photos (std ~70), the black frame is flat (std 0.4). On the whole
# recording the detector finds frames 302 and 496 and nothing else; the
# flattest other frame has std 24.9.
SAPIR_0912 = [(186.6, 70.4), (186.7, 70.5), (186.7, 70.5), (3.0, 0.4), (186.9, 70.6), (186.9, 70.6), (186.9, 70.6)]


def _frames(pairs, h=40, w=16):
    """Each frame: half the pixels at mean+std, half at mean-std (std exact)."""
    out = []
    for mean, std in pairs:
        f = np.full((h, w), mean - std)
        f[:, ::2] = mean + std
        out.append(f)
    return np.stack(out).astype(np.int16)


def test_the_black_frame_of_sapirs_recording_is_found():
    found, _ = sc.dark_frames(_frames(SAPIR_0912))
    assert [f["frame"] for f in found] == [3]


def test_a_white_frame_is_found_too():
    pairs = list(SAPIR_0912)
    pairs[3] = (250.0, 0.5)
    found, _ = sc.dark_frames(_frames(pairs))
    assert [f["frame"] for f in found] == [3]


def test_a_page_that_stays_blank_is_not_a_flash():
    found, _ = sc.dark_frames(_frames([(20.0, 0.0)] * 7))
    assert found == []


def test_a_fade_keeps_the_texture_and_is_not_a_flash():
    found, _ = sc.dark_frames(_frames([(186, 70), (150, 56), (100, 38), (40, 15), (100, 38), (150, 56), (186, 70)]))
    assert found == []


def test_a_long_blank_is_a_page_change_not_a_flash():
    found, _ = sc.dark_frames(_frames([(186, 70)] + [(3.0, 0.4)] * 5 + [(186, 70)]))
    assert found == []


def test_a_share_link_is_opened_once_and_paths_use_its_origin():
    origin, share = sc.split_base("https://x.vercel.app/?_vercel_share=abc")
    assert (origin, share) == ("https://x.vercel.app", "https://x.vercel.app/?_vercel_share=abc")
    assert sc.split_base("https://mehamakor.co.il") == ("https://mehamakor.co.il", None)
