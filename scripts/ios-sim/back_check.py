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
window.__log = window.__log || [];
if (!window.__on) { window.__on = true;
  for (const k of ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'dragstart', 'contextmenu', 'click'])
    document.addEventListener(k, (e) => { const t = e.changedTouches && e.changedTouches[0]; window.__log.push([Math.round(performance.now()), k, t ? Math.round(t.clientX) : 0, e.target.tagName]); }, { capture: true, passive: true });
  document.addEventListener('scroll', (e) => { if (e.target !== document) window.__log.push([Math.round(performance.now()), 'scroll', Math.round(e.target.scrollLeft), e.target.dataset.testid || e.target.id]); }, { capture: true, passive: true });
}
if (arguments[0]) { const st = document.createElement('style'); st.textContent = arguments[0]; document.head.append(st); }
"""
LEFTS_JS = """return [...document.querySelectorAll('[data-testid="card-photo-swipe"]')].map((e) => [Math.round(e.scrollLeft), e.childElementCount, e.querySelectorAll('img').length].join('/')).join(' ')"""
PICK_JS = """
let el;
if (arguments[0] === 'control') {
  el = document.createElement('div'); el.id = 'control';
  el.style.cssText = 'position:fixed;top:250px;left:16px;width:388px;height:290px;z-index:99999;display:flex;overflow-x:auto;scroll-snap-type:x mandatory;direction:rtl;background:#fff';
  el.innerHTML = ['#fcc', '#cfc', '#ccf'].map((c) => '<span style="flex:0 0 100%;height:100%;scroll-snap-align:start;scroll-snap-stop:always;background:' + c + '"></span>').join('');
  document.body.append(el);
} else { el = document.querySelectorAll('[data-testid="card-photo-swipe"]')[arguments[0]]; el.scrollIntoView({ block: 'center', behavior: 'instant' }); }
window.__el = el; const b = el.getBoundingClientRect();
return { x: b.x, y: b.y, w: b.width, h: b.height, left: el.scrollLeft };
"""
STATE_JS = """
const el = window.__el, log = window.__log; window.__log = [];
const out = []; for (const l of log) { const p = out[out.length - 1]; if (p && p[1] === l[1]) { p[2] += '>' + l[2]; p[4] = l[0]; } else out.push([l[0], l[1], '' + l[2], l[3], l[0]]); }
return { left: Math.round(el.scrollLeft), path: location.pathname, log: out.map((l) => l.map((v) => ('' + v).slice(0, 90)).join(' ')) };
"""


def finger(driver, x0, x1, y, steps=8, step_ms=25):
    from selenium.webdriver.common.actions import interaction
    from selenium.webdriver.common.actions.action_builder import ActionBuilder
    from selenium.webdriver.common.actions.pointer_input import PointerInput
    ab = ActionBuilder(driver, mouse=PointerInput(interaction.POINTER_TOUCH, "finger"), duration=step_ms)
    ab.pointer_action.move_to_location(x0, y).pointer_down()
    for i in range(1, steps + 1):
        ab.pointer_action.move_to_location(int(x0 + (x1 - x0) * i / steps), y)
    ab.pointer_action.release()
    ab.perform()


def thumb(driver, out, label, crop="scale=440:-2"):
    import base64
    path = os.path.join(out, label + ".png")
    driver.save_screenshot(path)
    raw = subprocess.run([flash_detect.ffmpeg_exe(), "-v", "error", "-i", path, "-vf", crop, "-q:v", "6",
                          "-f", "image2", "-c:v", "mjpeg", "-"], capture_output=True).stdout
    print(f"THUMB {label} {base64.b64encode(raw).decode()}")


NODRAG = '[data-testid="producer-card"] a, [data-testid="producer-card"] img { -webkit-user-drag: none !important; }'
NOHIT = '[data-testid="card-photo-swipe"] img, [data-testid="producer-card-media"] img { pointer-events: none !important; }'
NOSTOP = '[data-testid="card-photo-swipe"] > span { scroll-snap-stop: normal !important; }'
REATTACH = "document.querySelectorAll('[data-testid=\"card-photo-swipe\"]').forEach((e) => { const n = e.nextSibling, p = e.parentNode; e.remove(); p.insertBefore(e, n); })"
RUNS = [("control", "control", ""), ("base0", 0, ""), ("fresh0", 0, ""), ("fresh0b", 0, "")]


GROW_JS = """
const d = document.createElement('div'); d.dir = 'rtl'; d.style.cssText = 'position:absolute;top:0;left:0;width:300px;height:50px;display:flex;overflow-x:auto;scroll-snap-type:' + (arguments[0] ? 'x mandatory' : 'none');
const add = () => { const s = document.createElement('span'); s.style.cssText = 'flex:0 0 100%;scroll-snap-align:start'; d.append(s); };
add(); add(); document.body.append(d); const a = d.scrollLeft; add(); const b = d.scrollLeft; window.__grow = d; return [a, b];
"""


OFFSET = {"y": 0}


def finger(driver, x0, x1, y, velocity=900):  # noqa: F811 (temporary probe)
    driver.execute_script("mobile: dragFromToWithVelocity", {"pressDuration": 0.02, "holdDuration": 0.02, "velocity": velocity,
                          "fromX": x0, "fromY": y + OFFSET["y"], "toX": x1, "toY": y + OFFSET["y"]})


def calibrate(driver):
    driver.execute_script("window.__log = []; window.__ys = []; document.addEventListener('touchstart', (e) => window.__ys.push(e.changedTouches[0].clientY), { capture: true, passive: true })")
    finger(driver, 200, 220, 400)
    time.sleep(1)
    ys = driver.execute_script("return window.__ys")
    print("PROBE touch at screen 400 arrived at", ys)
    if ys:
        OFFSET["y"] = int(400 - ys[0])


def probe(driver, origin, out):
    driver.get(origin + "/")
    time.sleep(8)
    for snap in ():
        try:
            a = driver.execute_script(GROW_JS, snap)
            print("PROBE grow snap" if snap else "PROBE grow plain", a, end=" ")
            time.sleep(1)
            print(driver.execute_script("return window.__grow ? window.__grow.scrollLeft : 'gone'"))
        except Exception as exc:  # noqa: BLE001
            print("PROBE grow failed", str(exc)[:200])
    time.sleep(3)
    driver.execute_script("localStorage.setItem('meh_card_view','large');localStorage.setItem('cookieConsent','essential')")
    for name, which, css in RUNS:
        try:
            driver.get(origin + "/")
            driver.execute_script(PROBE_JS, css)
            for _ in range(3):
                print("PROBE", name, "untouched", driver.execute_script(LEFTS_JS))
                time.sleep(1.5)
            if name.startswith("fresh"):
                driver.execute_script(REATTACH)
            box = driver.execute_script(PICK_JS, which)
            time.sleep(1.5)
            if name == "control":
                calibrate(driver)
            thumb(driver, out, name + '-0')
            print("PROBE", name, "box", json.dumps(box), json.dumps(driver.execute_script(STATE_JS)))
            y = int(box["y"] + box["h"] / 2)
            lo, hi = int(box["x"] + box["w"] * 0.2), int(box["x"] + box["w"] * 0.8)
            for n, (a, b) in enumerate([(lo, hi), (lo, hi), (hi, lo), (hi, lo)]):
                finger(driver, a, b, y)
                time.sleep(1.5)
                if name in ("control", "base0", "base1"):
                    thumb(driver, out, f"{name}-{n + 1}", "scale=200:-2")
                print("PROBE", name, n, "right" if b > a else "left", json.dumps(driver.execute_script(STATE_JS)))
        except Exception as exc:  # noqa: BLE001
            print("PROBE", name, "failed", str(exc)[:300])


VARIANTS = {
    "base": "",
    "no-active-opacity": "card.classList.remove('active:opacity-95');",
    "no-card-transition": "card.style.transition = 'none';",
    "no-active-no-hover": "card.classList.remove('active:opacity-95', 'group'); for (const c of [...card.classList]) if (c.startsWith('hover:')) card.classList.remove(c);",
    "card-own-layer": "card.style.opacity = '0.99';",
    "out-of-card": "const r = el.getBoundingClientRect(); el.style.cssText = `position:absolute;inset:auto;top:${r.top + scrollY}px;left:${r.left}px;width:${r.width}px;height:${r.height}px;z-index:9999`; document.body.append(el);",
    "no-overlays": "for (let n = link; n && n !== card; n = n.parentElement) for (const x of [...n.parentElement.children]) if (x !== n && x.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_PRECEDING && !x.querySelector('h3, h2')) x.remove(); dots && dots.remove();",
    "overlays-no-hit": "for (const x of card.querySelectorAll('*')) if (!el.contains(x) && !x.contains(el)) x.style.pointerEvents = 'none';",
    "no-pseudo": "const st = document.createElement('style'); st.textContent = '[data-v=no-pseudo] *::before, [data-v=no-pseudo] *::after, [data-v=no-pseudo]::before, [data-v=no-pseudo]::after { content: none !important; }'; document.head.append(st);",
    "no-clip": "for (let n = el.parentElement; n && n !== card.parentElement; n = n.parentElement) { n.style.overflow = 'visible'; n.style.borderRadius = '0'; }",
    "no-href": "link.removeAttribute('href');",
    "no-user-drag": "for (const x of [link, el, ...link.querySelectorAll('*')]) x.style.webkitUserDrag = 'none'; link.draggable = false;",
    "no-render": "for (const k of ['touchstart', 'pointerdown', 'scroll']) window.addEventListener(k, (e) => { if (el.contains(e.target)) e.stopImmediatePropagation(); }, { capture: true, passive: true });",
    "no-snap": "el.style.scrollSnapType = 'none';",
    "snap-normal": "for (const x of el.children) x.style.scrollSnapStop = 'normal';",
    "overscroll-auto": "el.style.overscrollBehavior = 'auto';",
    "touch-auto": "for (let n = el; n && n !== document.body; n = n.parentElement) n.style.touchAction = 'auto';",
    "z1": "el.style.zIndex = '1';",
    "layer": "el.style.transform = 'translateZ(0)';",
    "ltr": "el.style.direction = 'ltr';",
    "no-tabindex": "el.removeAttribute('tabindex');",
    "reflow": "el.style.display = 'none'; el.offsetWidth; el.style.display = '';",
    "overflow-toggle": "el.style.overflowX = 'hidden'; el.offsetWidth; requestAnimationFrame(() => requestAnimationFrame(() => { el.style.overflowX = ''; }));",
    "control-in-photo": "const c = el.cloneNode(false); c.removeAttribute('data-testid'); c.innerHTML = ['#fcc', '#cfc', '#ccf'].map((x) => `<span style=\"flex:0 0 100%;height:100%;scroll-snap-align:start;background:${x}\"></span>`).join(''); el.replaceWith(c); window.__el = c;",
    "control-in-body": "const r = el.getBoundingClientRect(); const c = el.cloneNode(false); c.removeAttribute('data-testid'); c.innerHTML = ['#fcc', '#cfc', '#ccf'].map((x) => `<span style=\"flex:0 0 100%;height:100%;scroll-snap-align:start;background:${x}\"></span>`).join(''); c.style.cssText = `position:absolute;inset:auto;top:${r.top + scrollY}px;left:${r.left}px;width:${r.width}px;height:${r.height}px;z-index:9999`; document.body.append(c); window.__el = c;",
}
APPLY_JS = """
const el = [...document.querySelectorAll('[data-testid="card-photo-swipe"]')].filter((e) => !e.dataset.used && e.scrollLeft === 0 && e.childElementCount > 1)[0];
if (!el) return null;
el.dataset.used = '1'; window.__el = el;
const card = el.closest('[data-testid="producer-card"]'), link = el.closest('a'), dots = el.parentElement.querySelector('[data-testid="card-photo-dots"]');
card.dataset.v = arguments[1];
el.scrollIntoView({ block: 'center', behavior: 'instant' });
new Function('el', 'card', 'link', 'dots', arguments[0])(el, card, link, dots);
return true;
"""
BOX_JS = "const r = window.__el.getBoundingClientRect(); return { x: r.x, y: r.y + r.height / 2, w: r.width, left: Math.round(Math.abs(window.__el.scrollLeft)), n: window.__el.childElementCount };"
CHAIN_JS = """
const out = []; for (let n = document.querySelector('[data-testid="card-photo-swipe"]'); n && n !== document.body; n = n.parentElement) { const s = getComputedStyle(n);
  out.push([n.tagName, n.dataset.testid || '', s.position, 'ov ' + s.overflow, 'ta ' + s.touchAction, 'tf ' + s.transform, 'vt ' + s.viewTransitionName, 'wc ' + s.willChange, 'ct ' + s.contain, 'cv ' + s.contentVisibility, 'an ' + n.getAnimations().length].join(' ')); }
return out;
"""


def variants(driver, base):
    import side_swipe_check as side
    for turn in (1, 2):
        names = list(VARIANTS) if turn == 1 else list(VARIANTS)[::-1]
        side.open_page(driver, base + "/producers")
        if turn == 1:
            driver.execute_script("localStorage.setItem('meh_card_view', 'large'); localStorage.setItem('cookieConsent', 'essential')")
            side.open_page(driver, base + "/producers")
            f = side.Finger(driver)
            f.calibrate()
            for line in driver.execute_script(CHAIN_JS):
                print("PROBE chain", line, flush=True)
        for name in names:
            try:
                if not driver.execute_script(APPLY_JS, VARIANTS[name], name):
                    side.open_page(driver, base + "/producers")
                    driver.execute_script(APPLY_JS, VARIANTS[name], name)
                time.sleep(1)
                b = driver.execute_script(BOX_JS)
                lefts = [b["left"]]
                for a, z in ((0.2, 0.8), (0.2, 0.8), (0.8, 0.2)):
                    if name == "ltr":
                        a, z = z, a
                    f.drag(int(b["x"] + b["w"] * a), int(b["x"] + b["w"] * z), int(b["y"]))
                    time.sleep(1.3)
                    lefts.append(driver.execute_script(BOX_JS)["left"])
                print("PROBE variant", turn, name, b["n"], lefts, flush=True)
            except Exception as exc:  # noqa: BLE001
                print("PROBE variant", turn, name, "failed", str(exc)[:200], flush=True)
                side.open_page(driver, base + "/producers")


FIX_JS = """
const st = document.createElement('style'); st.textContent = '[data-testid=producer-card]:active > [data-row-card-body] { opacity: .95 }'; document.head.append(st);
let cards = 0, jumped = 0;
for (const el of document.querySelectorAll('[data-testid="card-photo-swipe"]')) {
  el.closest('[data-testid="producer-card"]').classList.remove('active:opacity-95'); cards += 1;
  if (el.scrollLeft !== 0) { const p = el.parentNode, n = el.nextSibling; el.remove(); p.insertBefore(el, n); jumped += 1; }
}
return [cards, jumped];
"""


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--base")
    p.add_argument("--udid")
    p.add_argument("--out")
    args = p.parse_args()
    os.makedirs(args.out, exist_ok=True)
    server, driver = swipe_check.start_safari(args.udid)
    try:
        import side_swipe_check as side
        plain = side.open_page

        def fixed(d, url):
            """The page as this branch draws it: no fade on the large card, a new strip where one jumped."""
            plain(d, url)
            print("PROBE fixed", url, d.execute_script(FIX_JS), flush=True)
        side.open_page = fixed
        print("PROBE verdict with the fix", side.report(side.check(driver, args.base, {})), flush=True)
    finally:
        driver.quit()
        server.terminate()
    return 0


if __name__ == "__main__":
    sys.exit(main())
