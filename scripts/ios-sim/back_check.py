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
History:  MEH-4167 (creation).
"""
import argparse
import json
import os
import signal
import subprocess
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import flash_detect  # noqa: E402

from selenium import webdriver  # noqa: E402
from selenium.webdriver.common.by import By  # noqa: E402
from selenium.webdriver.safari.options import Options  # noqa: E402
from selenium.webdriver.support import expected_conditions as EC  # noqa: E402
from selenium.webdriver.support.ui import WebDriverWait  # noqa: E402

AFTER_BACK_S = 2.5   # how long after Back a flash counts
BEFORE_BACK_S = 0.2  # clock slack between this script and the video
ROUNDS = [("/producers", "producers-grid"), ("/producers", "producers-grid"),
          ("/producers", "producers-grid"), ("/", "home-producers-grid")]


def start_recording(udid, path):
    proc = subprocess.Popen(
        ["xcrun", "simctl", "io", udid, "recordVideo", "--codec=h264", "--force", path],
        stderr=subprocess.PIPE, text=True)
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:  # simctl prints this once frames flow
        line = proc.stderr.readline()
        if "Recording started" in line:
            return proc, time.monotonic()
        if proc.poll() is not None:
            break
    raise RuntimeError("simctl recordVideo did not start")


def stop_recording(proc):
    proc.send_signal(signal.SIGINT)
    proc.wait(timeout=60)


def one_round(driver, base, path, grid, scroll_y, t0):
    wait = WebDriverWait(driver, 30)
    driver.get(base + path)
    cards = f'[data-testid="{grid}"] [data-testid="producer-card"] a'
    wait.until(EC.presence_of_element_located((By.CSS_SELECTOR, cards)))
    time.sleep(2)
    driver.execute_script("window.scrollTo(0, arguments[0])", scroll_y)
    time.sleep(1)
    links = [e for e in driver.find_elements(By.CSS_SELECTOR, cards) if e.is_displayed()]
    if len(links) < 3:
        raise RuntimeError(f"{path}: {len(links)} visible cards, need 3")
    start_url = driver.current_url
    links[2].click()
    wait.until(lambda d: d.current_url != start_url)
    wait.until(EC.visibility_of_element_located((By.TAG_NAME, "h1")))
    time.sleep(2)
    t_back = time.monotonic() - t0
    driver.back()
    wait.until(lambda d: d.current_url == start_url)
    time.sleep(AFTER_BACK_S + 0.5)
    return t_back


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--base", default="https://mehamakor.co.il")
    p.add_argument("--udid", required=True)
    p.add_argument("--out", default="ios-sim-out")
    args = p.parse_args()
    os.makedirs(args.out, exist_ok=True)
    video = os.path.join(args.out, "back.mp4")

    opts = Options()
    opts.set_capability("platformName", "iOS")
    opts.set_capability("safari:useSimulator", True)
    opts.set_capability("safari:deviceUDID", args.udid)
    driver = webdriver.Safari(options=opts)
    backs, proc = [], None
    try:
        proc, t0 = start_recording(args.udid, video)
        for i, (path, grid) in enumerate(ROUNDS):
            backs.append({"path": path, "t": round(one_round(driver, args.base, path, grid, 900 + 300 * i, t0), 2)})
    except Exception as exc:  # any step that failed means the run proved nothing
        print(f"back_check: the run stopped early — {exc}", file=sys.stderr)
        try:
            driver.save_screenshot(os.path.join(args.out, "stopped.png"))
        except Exception:
            pass
        return 2
    finally:
        if proc:
            stop_recording(proc)
        driver.quit()

    a = flash_detect.frames(video, 60)
    found = flash_detect.find_flashes(a, 60, 150)
    windows = [(b["t"] - BEFORE_BACK_S, b["t"] + AFTER_BACK_S) for b in backs]
    counted = [f for f in found if flash_detect.in_windows(f["t"], windows)]
    report = {"base": args.base, "backs": backs, "frames": len(a), "all": found, "after_back": counted}
    with open(os.path.join(args.out, "findings.json"), "w") as fh:
        json.dump(report, fh, indent=1)
    print(f"back_check: {len(backs)} Backs, {len(a)} frames, {len(found)} flash(es) in the video, "
          f"{len(counted)} right after a Back")
    for f in counted:
        print(f"  {f['t']:7.2f}s  {f['ms']:4d} ms  rows {f['top']:.2f}-{f['bottom']:.2f} of the height")
    if len(a) < 60 * 10:
        print("back_check: under 10 s of video — this run proves nothing", file=sys.stderr)
        return 2
    return 1 if counted else 0


if __name__ == "__main__":
    sys.exit(main())
