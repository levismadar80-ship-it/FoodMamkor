"""
Module:   back_check
Purpose:  In Safari on a booted iOS Simulator, open a list, open a business
          page, go Back, and record the screen; then look for a flash in the
          2.5 s after each Back (MEH-4167). This is the iPhone paint path that
          Chromium and Linux WebKit do not reproduce (MEH-4161).
Touches:  the booted simulator (xcrun simctl), safaridriver, the target site
          (GET only, a public URL: no secret, the address bar is recorded).
Does NOT: boot the simulator (the workflow does), swipe Back (it uses
          history.back(), the path Next's kept page takes; Safari's swipe
          snapshot, the white frame of MEH-4161, is not exercised), or judge
          anything but flashes (flash_detect.py).
Related:  scripts/ios-sim/flash_detect.py, docs/ci/ios-safari-check.patch.md,
          frontend/e2e/flows/58-back-keeps-the-list.spec.ts (the same path,
          DOM only).
History:  MEH-4167 (creation). 09/12: finished rounds are analysed when a later one stops; every flash is printed. 03/12 run 3: the card is clicked from the
          page (JS), the WebDriver click did not navigate. 02/12 run 2: STEP + describe_page name the
          failing step in the log. 02/12: open_session warms Safari up and
          retries (first run: the session timed out finding Safari).
"""
import argparse
import json
import os
import signal
import subprocess
import sys
import threading
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import flash_detect  # noqa: E402
import swipe_check  # noqa: E402
import swipe_host  # noqa: E402

from selenium import webdriver  # noqa: E402
from selenium.webdriver.common.by import By  # noqa: E402
from selenium.webdriver.safari.options import Options  # noqa: E402
from selenium.webdriver.support import expected_conditions as EC  # noqa: E402
from selenium.webdriver.support.ui import WebDriverWait  # noqa: E402

FPS = 60             # the video is resampled to this rate before detection
AFTER_BACK_S = 2.5   # how long after Back a flash counts
BEFORE_BACK_S = 0.5  # clock slack between this script and the video (unmeasured until the first run)
ROUNDS = [("/producers", "producers-grid"), ("/producers", "producers-grid"),
          ("/producers", "producers-grid"), ("/", "home-producers-grid")]


SESSION_TRIES = 3    # the first session after a cold boot often cannot find Safari


def open_session(udid, opts, tries=SESSION_TRIES, run=subprocess.run, make=None):
    """Start the WebDriver session, launching Safari first and retrying.

    First run (02/12, run 46954206698): "The session timed out while
    connecting to a Safari instance" on a freshly booted simulator. Other
    projects on GitHub's macOS runners report the same first-session miss and
    work around it by launching Safari first and retrying, so this does both.
    Unverified until the next run proves it (the search found reports, not a
    documented cause).
    """
    if tries < 1:
        raise ValueError("tries must be at least 1")
    make = make or (lambda: webdriver.Safari(options=opts))
    last = None
    for attempt in range(1, tries + 1):
        run(["xcrun", "simctl", "launch", udid, "com.apple.mobilesafari"], check=False)
        time.sleep(5)
        try:
            return make()
        except Exception as exc:
            last = exc
            print(f"back_check: session attempt {attempt}/{tries} failed — {exc}", file=sys.stderr)
            # a failed session may leave its safaridriver service running
            run(["pkill", "-x", "safaridriver"], check=False)
            run(["xcrun", "simctl", "terminate", udid, "com.apple.mobilesafari"], check=False)
            time.sleep(5)
    raise last


def start_recording(udid, path, log_path):
    """simctl's messages go to a file, polled with a deadline: a pipe could
    block simctl once full, and readline() on it has no timeout."""
    log = open(log_path, "w")
    proc = subprocess.Popen(
        ["xcrun", "simctl", "io", udid, "recordVideo", "--codec=h264", "--force", path],
        stdout=log, stderr=subprocess.STDOUT)
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:  # simctl prints this once frames flow
        with open(log_path) as fh:
            if "Recording started" in fh.read():
                return proc, time.monotonic()
        if proc.poll() is not None:
            break
        time.sleep(0.05)
    stop_recording(proc)
    raise RuntimeError("simctl recordVideo did not start (see simctl.log)")


def stop_recording(proc):
    if proc.poll() is not None:
        return
    proc.send_signal(signal.SIGINT)  # SIGINT lets simctl finish the file
    try:
        proc.wait(timeout=60)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait(timeout=10)


PAGE_READ_S = 15
STEP = {"name": "open the session"}  # the step a failure happened in, for the log (the artifact is not readable from every place)


def one_round(driver, base, path, grid, scroll_y, t0):
    wait = WebDriverWait(driver, 30)
    STEP["name"] = f"{path}: load the list"  # also covers the visible-cards count below
    driver.get(base + path)
    cards = f'[data-testid="{grid}"] [data-testid="producer-card"] a'
    wait.until(EC.presence_of_element_located((By.CSS_SELECTOR, cards)))
    time.sleep(2)
    driver.execute_script("window.scrollTo(0, arguments[0])", scroll_y)
    time.sleep(1)
    links, seen = [], set()
    for e in driver.find_elements(By.CSS_SELECTOR, cards):  # a card has 2 links (image, name) to one page
        href = e.get_attribute("href")
        if e.is_displayed() and href not in seen:
            seen.add(href)
            links.append(e)
    if len(links) < 3:
        raise RuntimeError(f"{path}: {len(links)} visible cards, need 3")
    start_url = driver.current_url
    STEP["name"] = f"{path}: open the 3rd card"
    # MEH-4167 run 3: a safaridriver click on the card did not navigate in the
    # simulator (list loaded, 23 cards, URL unchanged 30 s); click from the page
    driver.execute_script("arguments[0].click()", links[2])
    wait.until(lambda d: d.current_url != start_url)
    STEP["name"] = f"{path}: business page h1"
    wait.until(EC.visibility_of_element_located((By.TAG_NAME, "h1")))
    time.sleep(2)
    # MEH-4167: the home round's Back landed on /producers (09/12); log the
    # history around it so the next run says whether that is the site or the check
    print(f"back_check: {path}: opened {driver.current_url} from {start_url}, history.length "
          f"{driver.execute_script('return history.length')}", file=sys.stderr)
    t_back = time.monotonic() - t0
    STEP["name"] = f"{path}: Back to the list"
    # MEH-4167: not driver.back(). safaridriver goes Back through the WKWebView
    # API, and WebKit skips history items a page added from JS without user
    # interaction on that path (the Back-button intervention, WebKit bug
    # 233876 / commit e7faecc4). The card was opened by a script click, so
    # the home round's Back skipped "/" and landed on /producers (09/12). A
    # person's tap has user interaction; history.back() is the page's own Back.
    driver.execute_script("history.back()")
    wait.until(lambda d: d.current_url == start_url)
    time.sleep(AFTER_BACK_S + 0.5)
    return t_back


def describe_page(driver):
    """Print where the browser was when a step failed (MEH-4167 run 2 died on an empty TimeoutException)."""
    if not driver:
        return
    box = {}
    reader = threading.Thread(target=_read_page, args=(driver, box), daemon=True)
    reader.start()
    reader.join(PAGE_READ_S)  # a wedged session would block for the client's ~120 s
    if "info" in box:
        print(f"back_check: page at failure — {json.dumps(box['info'], ensure_ascii=False, default=str)}", file=sys.stderr)
    else:
        print(f"back_check: could not read the page — {box.get('error', f'no answer in {PAGE_READ_S} s')}", file=sys.stderr)


def _read_page(driver, box):
    try:
        box["info"] = driver.execute_script(
            "return {url: location.href, title: document.title, ready: document.readyState,"
            " grids: document.querySelectorAll('[data-testid$=producers-grid]').length,"
            " cards: document.querySelectorAll('[data-testid=producer-card]').length,"
            " h1: document.querySelectorAll('h1').length, history: history.length,"
            " referrer: document.referrer}")
    except Exception as exc:
        box["error"] = exc


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--base", default="https://mehamakor.co.il")
    p.add_argument("--udid", required=True)
    p.add_argument("--out", default="ios-sim-out")
    args = p.parse_args()
    os.makedirs(args.out, exist_ok=True)
    video = os.path.join(args.out, "back.mp4")

    # MEH-4167: the swipe Back first, with no WebDriver attached. WebKit's
    # own swipe path in a host app (swipe_host); synthesised edge touches in
    # Safari (swipe_check) never started the swipe in five runs, so they run
    # only on request (IOS_SAFARI_SWIPE=1). Counts as much as the Backs below.
    swipe_rc = 0
    phases = [swipe_host.run] + ([swipe_check.run] if os.environ.get("IOS_SAFARI_SWIPE") == "1" else [])
    for phase in phases:
        try:
            swipe_rc = max(swipe_rc, phase(args.udid, args.base, args.out))
        except Exception as exc:
            print(f"back_check: {phase.__module__} stopped — {type(exc).__name__}: {exc}", file=sys.stderr)
            swipe_rc = max(swipe_rc, 2)
    if swipe_host.gate():
        # The release gate checks the swipe only: the history.back() rounds
        # never showed the swipe flash, and their video shows the address bar.
        return swipe_rc
    rc = _backs(args, video)
    return swipe_host.combine(rc, swipe_rc)


def _backs(args, video):
    """The history.back() rounds (MEH-4167), driven by safaridriver."""
    opts = Options()
    opts.set_capability("platformName", "iOS")
    opts.set_capability("safari:useSimulator", True)
    opts.set_capability("safari:deviceUDID", args.udid)
    backs, proc, driver, stopped = [], None, None, None
    try:
        STEP["name"] = "open the session"
        driver = open_session(args.udid, opts)
        STEP["name"] = "start the recording"
        proc, t0 = start_recording(args.udid, video, os.path.join(args.out, "simctl.log"))
        for i, (path, grid) in enumerate(ROUNDS):
            backs.append({"path": path, "t": round(one_round(driver, swipe_check.split_base(args.base)[0], path, grid, 900 + 300 * i, t0), 2)})
    except Exception as exc:  # 09/12: the Backs that finished are still read (run 47069842055 lost three good rounds)
        stopped = STEP["name"]
        print(f"back_check: the run stopped early at step «{stopped}» — {type(exc).__name__}: {exc}", file=sys.stderr)
        describe_page(driver)
        try:
            if driver:
                driver.save_screenshot(os.path.join(args.out, "stopped.png"))
        except Exception:
            pass
        if not backs:
            return 2
    finally:  # each cleanup on its own, so one failing does not skip the other
        try:
            if proc:
                stop_recording(proc)
        except Exception as exc:
            print(f"back_check: stopping the recording failed — {exc}", file=sys.stderr)
        try:
            if driver:
                driver.quit()
        except Exception as exc:
            print(f"back_check: closing Safari failed — {exc}", file=sys.stderr)

    a = flash_detect.frames(video, FPS)
    found = flash_detect.find_flashes(a, FPS, 150)
    windows = [(b["t"] - BEFORE_BACK_S, b["t"] + AFTER_BACK_S) for b in backs]
    counted = [f for f in found if flash_detect.in_windows(f["t"], windows)]
    report = {"base": args.base, "backs": backs, "stopped_at": stopped, "frames": len(a), "all": found, "after_back": counted}
    with open(os.path.join(args.out, "findings.json"), "w") as fh:
        json.dump(report, fh, indent=1)
    print(f"back_check: {len(backs)} Backs, {len(a)} frames, {len(found)} flash(es) in the video, "
          f"{len(counted)} right after a Back")
    for f in counted:
        print(f"  {f['t']:7.2f}s  {f['ms']:4d} ms  rows {f['top']:.2f}-{f['bottom']:.2f} of the height")
    for f in found:  # 09/12: Sapir's iPhone shows whole black frames outside the Back windows too
        print(f"  all {f['t']:7.2f}s  {f['ms']:4d} ms  rows {f['top']:.2f}-{f['bottom']:.2f}")
    if counted:
        return 1
    if stopped:
        print(f"back_check: {len(backs)} of {len(ROUNDS)} rounds ran (stopped at «{stopped}»): no flash in those, the rest unchecked", file=sys.stderr)
        return 2
    if len(a) < FPS * 10:
        print("back_check: under 10 s of video — this run proves nothing", file=sys.stderr)
        return 2
    return 1 if counted else 0


if __name__ == "__main__":
    sys.exit(main())
