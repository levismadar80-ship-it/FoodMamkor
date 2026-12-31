"""
Module:   browserstack_swipe
Purpose:  The same path as swipe_check.py on a REAL iPhone (BrowserStack
          Automate): open the list in Safari, open a business page, swipe
          Back from the left edge, then fetch the session video and look for
          a frame that cuts to dark and back (the 09/12 black frame, MEH-4167).
Touches:  BrowserStack Automate (hub + REST API, BROWSERSTACK_USERNAME /
          BROWSERSTACK_ACCESS_KEY from the environment, never printed), the
          target site (GET only).
Does NOT: prove a clean run when the video's frame rate is under 60: a
          1/60 s frame can fall between two video frames. The fps is printed,
          and a run under 50 fps exits 2 («proves nothing») when it finds
          nothing.
Related:  scripts/ios-sim/swipe_check.py (simulator, same detector),
          .github/workflows/iphone-real-device.yml (the workflow).
History:  MEH-4167 (09/12: Sapir opened the free plan, 100 Automate minutes).
"""
import argparse
import json
import os
import re
import sys
import time
import urllib.request
from base64 import b64encode

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import flash_detect  # noqa: E402
import swipe_check  # noqa: E402

HUB = "https://hub-cloud.browserstack.com/wd/hub"
API = "https://api.browserstack.com/automate/sessions/{}.json"
ROUNDS = 3


def _auth():
    user, key = os.environ["BROWSERSTACK_USERNAME"], os.environ["BROWSERSTACK_ACCESS_KEY"]
    return user, key, "Basic " + b64encode(f"{user}:{key}".encode()).decode()


def _api(url, method="GET", body=None):
    _, _, auth = _auth()
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body else None,
                                 headers={"Authorization": auth, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read() or b"{}")


def open_driver(device, os_version, name):
    from appium import webdriver
    from appium.options.ios import XCUITestOptions

    user, key, _ = _auth()
    o = XCUITestOptions()
    o.browser_name = "Safari"
    o.set_capability("bstack:options", {
        "userName": user, "accessKey": key, "deviceName": device, "osVersion": os_version,
        "realMobile": "true", "video": True, "projectName": "mehamakor", "buildName": "iphone-swipe-back",
        "sessionName": name, "appiumVersion": "2.6.0",
    })
    return webdriver.Remote(HUB, options=o)


def edge_swipe(driver):
    """A finger from the left edge to 85% of the width: Safari's Back gesture.
    Native context, so the touch reaches Safari and not the page."""
    from selenium.webdriver.common.actions import interaction
    from selenium.webdriver.common.actions.action_builder import ActionBuilder
    from selenium.webdriver.common.actions.pointer_input import PointerInput

    web = driver.current_context
    driver.switch_to.context("NATIVE_APP")
    size = driver.get_window_size()
    y = int(size["height"] * 0.5)
    finger = PointerInput(interaction.POINTER_TOUCH, "finger")
    ab = ActionBuilder(driver, mouse=finger)
    print(f"browserstack_swipe: contexts {driver.contexts}, native size {size}", file=sys.stderr)
    ab.pointer_action.move_to_location(3, y).pointer_down()
    ab.pointer_action.pause(0.05).move_to_location(int(size["width"] * 0.85), y)
    ab.pointer_action.release()
    ab.perform()
    driver.switch_to.context(web)


def one_round(driver, origin, i):
    driver.get(origin + "/producers")
    time.sleep(6)
    links = driver.execute_script(
        "return [...document.querySelectorAll('[data-testid=\"producers-grid\"] [data-testid=\"producer-card\"] a')]"
        ".filter(a => a.getBoundingClientRect().top > 0 && a.getBoundingClientRect().bottom < innerHeight)")
    if not links:
        raise RuntimeError("no card in view")
    start = driver.current_url
    try:
        links[i % len(links)].click()  # a real tap: the forward path that takes Safari's snapshot
    except Exception as exc:  # noqa: BLE001 — logged; the JS click below is the fallback
        print(f"browserstack_swipe: tap failed ({exc})", file=sys.stderr)
    for _ in range(20):
        if driver.current_url != start:
            break
        time.sleep(0.25)
    if driver.current_url == start:  # MEH-4167 sim run 3: a WebDriver click may not navigate
        driver.execute_script("arguments[0].click()", links[i % len(links)])
        time.sleep(3)
    opened = driver.current_url
    print(f"browserstack_swipe: round {i}: {start} -> {opened}", file=sys.stderr)
    time.sleep(4)
    edge_swipe(driver)
    time.sleep(4)
    back = driver.current_url
    print(f"browserstack_swipe: round {i}: after the swipe {back}", file=sys.stderr)
    return opened != start and back == start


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
    """One finger, in points of the whole screen."""
    from selenium.webdriver.common.actions import interaction
    from selenium.webdriver.common.actions.action_builder import ActionBuilder
    from selenium.webdriver.common.actions.pointer_input import PointerInput

    web = driver.current_context
    driver.switch_to.context("NATIVE_APP")
    ab = ActionBuilder(driver, mouse=PointerInput(interaction.POINTER_TOUCH, "finger"), duration=ms)
    ab.pointer_action.move_to_location(*start).pointer_down()
    ab.pointer_action.move_to_location(*end)
    ab.pointer_action.release()
    ab.perform()
    driver.switch_to.context(web)


def probe(driver, origin):
    driver.get(origin + "/")
    time.sleep(3)
    driver.execute_script("localStorage.setItem('meh_card_view','large');localStorage.setItem('cookieConsent','essential')")
    driver.get(origin + "/")
    time.sleep(8)
    for card in (0, 1):
        box = driver.execute_script(PROBE_JS, card)
        print("PROBE card", card, json.dumps(box, ensure_ascii=False))
        if not box:
            continue
        time.sleep(1.5)
        off = 60
        y = int(box["y"] + box["h"] / 2 + off)
        lo, hi = int(box["x"] + box["w"] * 0.25), int(box["x"] + box["w"] * 0.75)
        steps = [("right", lo, hi, 250), ("right", lo, hi, 250), ("left", hi, lo, 250), ("left", hi, lo, 250),
                 ("right slow", lo, hi, 900), ("right short", lo, lo + 70, 90), ("left short", hi, hi - 70, 90)]
        for name, a, b, ms in steps:
            finger(driver, (a, y), (b, y + (12 if card else 0)), ms)
            time.sleep(1.8)
            print("PROBE", card, name, json.dumps(driver.execute_script(STATE_JS)))


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--base", default="https://mehamakor.co.il")
    p.add_argument("--device", default="iPhone 17")
    p.add_argument("--os-version", default="26")
    p.add_argument("--out", default="bs-out")
    args = p.parse_args()
    os.makedirs(args.out, exist_ok=True)
    origin, share = swipe_check.split_base(args.base)
    backs = []
    try:
        driver = open_driver(args.device, args.os_version, f"swipe back {time.strftime('%H:%M')}")
    except Exception as exc:  # noqa: BLE001 — no session is "proves nothing", not a flash
        print(f"browserstack_swipe: no session — {type(exc).__name__}: {exc}", file=sys.stderr)
        return 2
    sid = driver.session_id
    try:
        if share:
            driver.get(share)
            time.sleep(4)
        probe(driver, origin)
    except Exception as exc:  # noqa: BLE001 — the video still shows the swipes that ran
        print(f"browserstack_swipe: round {len(backs)} stopped — {type(exc).__name__}: {exc}", file=sys.stderr)
    finally:
        driver.quit()
    print(f"browserstack_swipe: {sum(backs)} of {len(backs)} swipes went Back")
    video = os.path.join(args.out, "real-iphone.mp4")
    url = None
    for _ in range(30):  # the video is ready a little after the session ends
        url = _api(API.format(sid)).get("automation_session", {}).get("video_url")
        if url:
            try:
                urllib.request.urlretrieve(url, video)
                break
            except Exception as exc:  # noqa: BLE001 — not ready yet is a 403/404 here
                print(f"browserstack_swipe: video not ready ({exc})", file=sys.stderr)
                if os.path.exists(video):  # never analyse a half-downloaded file
                    os.remove(video)
        time.sleep(10)
    if not os.path.exists(video):
        print("browserstack_swipe: no video — this run proves nothing", file=sys.stderr)
        return 2
    import subprocess
    err = subprocess.run([flash_detect.ffmpeg_exe(), "-i", video], capture_output=True, text=True).stderr
    fps_line = next((ln for ln in err.splitlines() if "Video:" in ln), "")
    print(f"browserstack_swipe: video {fps_line.strip()}")
    m = re.search(r"([0-9.]+) fps", fps_line)
    fps = float(m.group(1)) if m else 0.0
    try:
        a = flash_detect.frames(video, swipe_check.FPS)
    except Exception as exc:  # noqa: BLE001 — an unreadable video proves nothing
        print(f"browserstack_swipe: video unreadable — {exc}", file=sys.stderr)
        return 2
    found, _ = swipe_check.dark_frames(a)
    print(f"browserstack_swipe: {len(found)} dark frame(s) in {len(a)} frames")
    for f in found:
        print(f"  dark {f['t']:7.2f}s  frame {f['frame']}  luma {f['luma']}")
    with open(os.path.join(args.out, "findings.json"), "w") as fh:
        json.dump({"base": origin, "device": args.device, "os": args.os_version, "backs": backs,
                   "dark": found, "video_line": fps_line.strip()}, fh, indent=1)
    if found:
        return 1
    if fps < 50:
        print(f"browserstack_swipe: video is {fps or 'unknown'} fps — a one-frame flash can fall between frames, "
              "so no flash here proves nothing", file=sys.stderr)
        return 2
    if len(backs) < ROUNDS or not all(backs):
        print("browserstack_swipe: a swipe did not go Back — this run proves nothing", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
