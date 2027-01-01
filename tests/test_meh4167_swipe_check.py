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

import pytest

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
    """Each frame: half the pixels at mean+std, half at mean-std (std exact).

    numpy is not a backend dependency (the detector runs on the macOS
    runner), so the five detector tests skip where it is missing, as
    sentry_sdk / schemathesis do; every other test here needs only stdlib."""
    np = pytest.importorskip("numpy")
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


def _load_host():
    spec = importlib.util.spec_from_file_location("swipe_host", ROOT / "scripts" / "ios-sim" / "swipe_host.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _timeline(blanks, n=600):
    """A page (std 70) with one-frame flat frames at the given indexes."""
    return _frames([(3.0, 0.4) if i in blanks else (186.7, 70.5) for i in range(n)])


def test_host_places_a_blank_frame_after_the_swipe_on_the_apps_clock():
    host = _load_host()
    # control at app time 100.0 → video frame 60 (1.0 s); swipe ends at app
    # 105.0 → video 6.0 s; blank at frame 366 = 6.1 s = 0.1 s after the swipe.
    lines = ["SWIPEHOST 100.000 CONTROL hide", "SWIPEHOST 105.000 ROUND 0 SWIPE_END",
             "SWIPEHOST 111.000 ROUND 0 back /he/producers scrollY 0"]
    rep = host.analyse("site", lines, _timeline({60, 366}))
    assert rep["control"] == 1.0
    assert [f["since_swipe_end"] for f in rep["after_swipe"]] == [0.1]


def test_host_without_the_control_frame_reports_no_placement():
    host = _load_host()
    lines = ["SWIPEHOST 100.000 CONTROL hide", "SWIPEHOST 105.000 ROUND 0 SWIPE_END"]
    rep = host.analyse("site", lines, _timeline(set()))
    assert rep["control"] is None and rep["after_swipe"] == []


# WebKit's own log of one swipe Back on example.com, run 48396704200 (09/12,
# iOS 18.5 simulator): the snapshot goes 23 ms before the page's commit.
WK_BASELINE = """2026-12-09 20:46:48.563 Df SwipeHost[7557:6aed] [com.apple.WebKit:ViewGestures] Swipe Snapshot Removal (0.00 ms) - start
2026-12-09 20:46:48.643 Df SwipeHost[7557:6aed] [com.apple.WebKit:RemoteLayerTree] RemoteLayerTreeDrawingAreaProxy(20)::hideContentUntilPendingUpdate
2026-12-09 20:46:48.703 Df SwipeHost[7557:6aed] [com.apple.WebKit:ViewGestures] Swipe Snapshot Removal (140.62 ms) - outstanding event occurred: ScrollPositionRestoration
2026-12-09 20:46:48.703 Df SwipeHost[7557:6aed] [com.apple.WebKit:ViewGestures] Swipe Snapshot Removal (140.64 ms) - removing snapshot
2026-12-09 20:46:48.726 Df SwipeHost[7557:6aed] [com.apple.WebKit:RemoteLayerTree] RemoteLayerTreeDrawingAreaProxy(20)::hideContentUntilPendingUpdate completed""".splitlines()


def test_webkit_log_gap_when_the_snapshot_goes_before_the_commit():
    host = _load_host()
    [sw] = host.wk_swipes(WK_BASELINE)
    assert sw["gap_ms"] == 23 and sw["commit_ms"] == 83 and sw["last_event"] == "ScrollPositionRestoration"


def test_webkit_log_no_gap_when_the_commit_comes_first():
    host = _load_host()
    order = [WK_BASELINE[0], WK_BASELINE[1], WK_BASELINE[4].replace("48.726", "48.700"), WK_BASELINE[2], WK_BASELINE[3]]
    [sw] = host.wk_swipes(order)
    assert sw["gap_ms"] == 0


# --- exit codes (rule-5a review of PR #6256) ---------------------------------
# Run 53164862567, 1/1/2027: `log stream` dropped the lines between «start» and
# «completed». The page was shown 6 ms before the snapshot went.
_LOST = "2027-01-01 16:23:{} Df SwipeHost[6012:5611] [com.apple.WebKit] {}"
WK_HIDE_LINE_LOST = [
    _LOST.format("54.819", "Swipe Snapshot Removal (0.00 ms) - start"),
    _LOST.format("55.242", "hideContentUntilPendingUpdate completed"),
    _LOST.format("55.248", "Swipe Snapshot Removal (428.69 ms) - removing snapshot"),
]


def test_webkit_log_without_the_hide_line_is_still_timed():
    host = _load_host()
    [sw] = host.wk_swipes(WK_HIDE_LINE_LOST)
    assert sw["gap_ms"] == 0 and sw["commit_ms"] is None


def test_webkit_log_without_the_hide_line_still_shows_a_gap():
    host = _load_host()
    start, shown, removed = WK_HIDE_LINE_LOST
    early = removed.replace("55.248", "55.200")
    [sw] = host.wk_swipes([start, early, shown])
    assert sw["gap_ms"] == 42


@pytest.mark.parametrize("lost", [1, 2])
def test_webkit_log_without_a_deciding_line_proves_nothing(lost):
    host = _load_host()
    lines = [ln for i, ln in enumerate(WK_HIDE_LINE_LOST) if i != lost]
    [sw] = host.wk_swipes(lines)
    assert "incomplete" in sw and "gap_ms" not in sw


def _rep(name, gaps, after=False, missing=False):
    return {"name": name, "after_swipe": after, "missing": missing,
            "webkit": [{"gap_ms": g} if g is not None else {} for g in gaps]}


def test_verdict_gap_wins_over_an_inconclusive_session():
    import swipe_host
    reps = [_rep("default-site", [0, 12, 0, 0]), _rep("ios26-site", [])]
    assert swipe_host.verdict(reps) == 1


def test_verdict_a_session_short_of_swipes_proves_nothing():
    import swipe_host
    full = [0] * swipe_host.ROUNDS
    assert swipe_host.verdict([_rep("default-site", full), _rep("default-site-cache", [0])]) == 2
    assert swipe_host.verdict([_rep("default-site", full), _rep("default-site-cache", full)]) == 0


def test_back_check_combine_keeps_a_found_flash():
    import swipe_host
    assert swipe_host.combine(2, 1) == 1
    assert swipe_host.combine(0, 2) == 2
    assert swipe_host.combine(0, 0) == 0


def test_verdict_a_gap_on_home_events_or_rescue_counts():
    import swipe_host
    full = [0] * swipe_host.ROUNDS
    reps = [_rep("default-site", full), _rep("default-page-events", [0, 7])]
    assert swipe_host.verdict(reps) == 1


def test_verdict_a_page_with_no_card_today_does_not_make_the_run_void():
    import swipe_host
    full = [0] * swipe_host.ROUNDS
    reps = [_rep("default-site", full), _rep("default-page-rescue", [])]
    assert swipe_host.verdict(reps) == 0


def test_release_gate_sends_the_bypass_secret_only_to_the_site_under_test():
    import swipe_host
    src = {"PATH": "/bin", "VERCEL_AUTOMATION_BYPASS_SECRET": "s3cret",
           "BYPASS_ORIGIN": "https://staging.mehamakor.co.il"}
    site = swipe_host.launch_env(None, "https://staging.mehamakor.co.il/producers", src)
    assert site["SIMCTL_CHILD_BYPASS"] == "s3cret"
    assert site["PATH"] == "/bin"
    # the example.com baseline, and a look-alike host, never get it
    assert "SIMCTL_CHILD_BYPASS" not in swipe_host.launch_env(None, "https://example.com/", src)
    assert "SIMCTL_CHILD_BYPASS" not in swipe_host.launch_env(
        None, "https://staging.mehamakor.co.il.evil.example/", src)
    # a device env (the iOS 26 Xcode) is kept, and gets the secret too
    dev = swipe_host.launch_env({"DEVELOPER_DIR": "/x"}, "https://staging.mehamakor.co.il/", src)
    assert dev == {"DEVELOPER_DIR": "/x", "SIMCTL_CHILD_BYPASS": "s3cret"}


def test_without_a_secret_or_an_origin_nothing_is_passed():
    import swipe_host
    url = "https://mehamakor.co.il/producers"
    assert "SIMCTL_CHILD_BYPASS" not in swipe_host.launch_env(None, url, {"BYPASS_ORIGIN": "https://mehamakor.co.il"})
    assert "SIMCTL_CHILD_BYPASS" not in swipe_host.launch_env(None, url, {"VERCEL_AUTOMATION_BYPASS_SECRET": "s"})


def test_release_gate_flag(monkeypatch):
    import swipe_host
    monkeypatch.setenv("IOS_GATE", "1")
    assert swipe_host.gate()
    monkeypatch.setenv("IOS_GATE", "0")
    assert not swipe_host.gate()


# MEH-4167 11/12: on a cold runner simulator the first app launches hung
# without one line for 180-240 s each (runs 48683900974, 48704982309), and the
# gate ran out of its 20 minutes. launch() stops a launch that prints no LOAD
# within silent_s. Real child processes stand in for `simctl launch`.
def _py(code):
    return [sys.executable, "-c", code]


def test_a_launch_that_never_prints_load_is_cut_at_the_silent_limit():
    import time

    import swipe_host
    t0 = time.monotonic()
    out, silent = swipe_host.launch(_py("import time; time.sleep(30)"), None, timeout=30, silent_s=1)
    assert silent
    assert time.monotonic() - t0 < 10
    assert "SWIPEHOST silent" in out


def test_a_launch_that_prints_load_runs_to_its_end_and_keeps_its_log():
    import swipe_host
    code = ("import time, sys; print('SWIPEHOST 1.0 LOAD https://x rounds 2', flush=True); "
            "time.sleep(2); print('SWIPEHOST 3.0 ROUND 0 canGoBack true', flush=True)")
    out, silent = swipe_host.launch(_py(code), None, timeout=30, silent_s=5)
    assert not silent
    assert "ROUND 0" in out
    assert "timeout" not in out


def test_a_launch_past_its_timeout_is_marked_timeout_not_silent():
    import swipe_host
    code = "import time; print('SWIPEHOST 1.0 LOAD https://x', flush=True); time.sleep(30)"
    out, silent = swipe_host.launch(_py(code), None, timeout=2, silent_s=1.5)
    assert not silent
    assert out.rstrip().endswith("SWIPEHOST timeout")


def test_warm_up_stops_at_the_first_load():
    import time

    import swipe_host
    code = "import time; print('SWIPEHOST 1.0 LOAD https://x', flush=True); time.sleep(30)"
    t0 = time.monotonic()
    out, silent = swipe_host.launch(_py(code), None, timeout=30, silent_s=5, stop_on_load=True)
    assert not silent
    assert time.monotonic() - t0 < 5
    assert "timeout" not in out


def test_a_launch_that_ends_without_load_counts_as_silent():
    import swipe_host
    out, silent = swipe_host.launch(_py("print('simctl: failed to launch', flush=True)"), None, timeout=30, silent_s=5)
    assert silent
    assert "failed to launch" in out


def test_bad_bytes_from_the_app_do_not_stop_the_reader():
    import swipe_host
    code = ("import sys, time; sys.stdout.buffer.write(b'\\xff\\xfe junk\\n'); sys.stdout.flush(); "
            "time.sleep(0.5); print('SWIPEHOST 1.0 LOAD https://x', flush=True)")
    out, silent = swipe_host.launch(_py(code), None, timeout=30, silent_s=3)
    assert not silent
    assert " LOAD " in out
