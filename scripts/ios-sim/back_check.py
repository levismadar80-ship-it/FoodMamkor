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


PROBE_JS = """
const strips = [...document.querySelectorAll('[data-testid="card-photo-swipe"]')];
const el = strips[arguments[0]];
if (!el) return null;
el.scrollIntoView({ block: 'center', behavior: 'instant' });
window.__el = el; window.__log = [];
const t0 = performance.now();
const note = (k, x) => window.__log.push([Math.round(performance.now() - t0), k, x]);
if (!window.__on) {
  window.__on = true;
  for (const k of ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'click', 'contextmenu', 'dragstart'])
    document.addEventListener(k, (e) => { const t = e.changedTouches && e.changedTouches[0];
      window.__log.push([Math.round(performance.now()), k, t ? [Math.round(t.clientX), Math.round(t.clientY)] : 0, e.target.dataset?.testid || e.target.tagName, e.cancelable]); }, { capture: true, passive: true });
  document.addEventListener('scroll', (e) => window.__log.push([Math.round(performance.now()), 'scroll', e.target === document ? 'page' + Math.round(scrollY) : Math.round(e.target.scrollLeft)]), { capture: true, passive: true });
}
const b = el.getBoundingClientRect();
return { n: strips.length, x: b.x, y: b.y, w: b.width, h: b.height, vw: innerWidth, vh: innerHeight, sw: el.scrollWidth, sh: el.scrollHeight, ch: el.clientHeight, name: el.closest('article').innerText.slice(0, 40), dir: getComputedStyle(el).direction, ua: navigator.userAgent };
"""
STATE_JS = """
const el = window.__el; const log = window.__log; window.__log = [];
const kinds = {}; for (const l of log) kinds[l[1]] = (kinds[l[1]] || 0) + 1;
return { left: Math.round(el.scrollLeft), top: el.scrollTop, connected: el.isConnected, path: location.pathname,
  dots: [...el.parentElement.querySelectorAll('[data-testid="card-photo-dot"]')].map((d) => d.className.includes('opacity-50') ? 0 : 1).join(''),
  imgs: [...el.querySelectorAll('img')].map((i) => i.complete && i.naturalWidth), kinds,
  first: log.filter((l) => l[1] !== 'touchmove').slice(0, 6), scrolls: log.filter((l) => l[1] === 'scroll').map((l) => l[2]).filter((v, i, a) => i % 5 === 0 || i === a.length - 1).slice(0, 25) };
"""



def finger(driver, start, end, ms):
    from selenium.webdriver.common.actions import interaction
    from selenium.webdriver.common.actions.action_builder import ActionBuilder
    from selenium.webdriver.common.actions.pointer_input import PointerInput
    ab = ActionBuilder(driver, mouse=PointerInput(interaction.POINTER_TOUCH, "finger"), duration=ms)
    ab.pointer_action.move_to_location(*start).pointer_down()
    ab.pointer_action.move_to_location(*end)
    ab.pointer_action.release()
    ab.perform()


def thumb(driver, out, label, crop="scale=440:-2"):
    import base64
    path = os.path.join(out, label + ".png")
    driver.save_screenshot(path)
    raw = subprocess.run([flash_detect.ffmpeg_exe(), "-v", "error", "-i", path, "-vf", crop, "-q:v", "6",
                          "-f", "image2", "-c:v", "mjpeg", "-"], capture_output=True).stdout
    print(f"THUMB {label} {base64.b64encode(raw).decode()}")


def probe(driver, origin, out):
    driver.get(origin + "/")
    time.sleep(4)
    driver.execute_script("localStorage.setItem('meh_card_view','large');localStorage.setItem('cookieConsent','essential')")
    driver.get(origin + "/")
    time.sleep(12)
    for card in (0, 1, 2):
        box = driver.execute_script(PROBE_JS, card)
        print("PROBE card", card, json.dumps(box, ensure_ascii=False))
        if not box:
            continue
        time.sleep(2)
        y = int(box["y"] + box["h"] / 2)
        lo, hi = int(box["x"] + box["w"] * 0.25), int(box["x"] + box["w"] * 0.75)
        steps = [("right", lo, hi, 250), ("right", lo, hi, 250), ("left", hi, lo, 250), ("left", hi, lo, 250),
                 ("right slow", lo, hi, 900), ("right short", lo, lo + 70, 90), ("left short", hi, hi - 70, 90)]
        for name, a, b, ms in steps:
            try:
                finger(driver, (a, y), (b, y + 12 * card), ms)
            except Exception as exc:  # noqa: BLE001
                print("PROBE", card, name, "gesture failed", str(exc)[:300])
            time.sleep(2)
            print("PROBE", card, name, json.dumps(driver.execute_script(STATE_JS)))
            if card == 0:
                thumb(driver, out, "c0-" + str(steps.index((name, a, b, ms))))


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--base")
    p.add_argument("--udid")
    p.add_argument("--out")
    args = p.parse_args()
    os.makedirs(args.out, exist_ok=True)
    opts = Options()
    opts.set_capability("platformName", "iOS")
    opts.set_capability("safari:useSimulator", True)
    opts.set_capability("safari:deviceUDID", args.udid)
    driver = open_session(args.udid, opts)
    try:
        probe(driver, args.base, args.out)
    finally:
        driver.quit()
    return 0


if __name__ == "__main__":
    sys.exit(main())
