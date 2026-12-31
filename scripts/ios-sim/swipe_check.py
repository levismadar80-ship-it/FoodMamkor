"""
Module:   swipe_check
Purpose:  The iPhone path back_check.py cannot take: a real edge swipe Back
          in Safari on the iOS Simulator, with no WebDriver attached (a
          WebDriver session blocks touch input). Open a list, tap a business
          card, swipe Back from the left edge, record the screen, and look
          for a whole frame that goes dark (09/12 black frame, MEH-4167).
Touches:  the booted simulator (xcrun simctl openurl / recordVideo), idb
          (installed here: idb-companion from Homebrew, fb-idb from pip) for
          the tap and the swipe, the target site (GET only).
Does NOT: read the DOM (no WebDriver); a tap that misses a card is caught by
          comparing frames before and after it.
Related:  scripts/ios-sim/back_check.py (calls this first), flash_detect.py.
History:  MEH-4167 (creation, 09/12): Sapir's recording shows the black frame
          only after a swipe Back, the moment Safari drops its swipe snapshot
          for the live page; back_check.py's history.back() never shows one.
"""
import glob
import os
import re
import subprocess
import sys
import time
from urllib.parse import urlsplit, urlunsplit

import flash_detect

FPS = 60
FLAT = 4.0         # luma std under which a content area is one flat colour
MAX_DARK_FRAMES = 3  # 50 ms at 60 fps
TOP_SKIP = 0.07    # the status bar keeps its colour in a black frame; skip it
ROUNDS = 4


def sh(cmd, check=True, timeout=600):
    # A _vercel_share link is a credential: never into a public log.
    print("swipe_check: $ " + re.sub(r"_vercel_share=[^&\s]+", "_vercel_share=***", " ".join(cmd)), file=sys.stderr)
    r = subprocess.run(cmd, check=False, timeout=timeout, capture_output=True, text=True)
    if r.returncode != 0:  # the log is the only place a CI failure can be read
        print(f"swipe_check: exit {r.returncode}\n{r.stdout[-1500:]}\n{r.stderr[-1500:]}", file=sys.stderr)
        if check:
            raise subprocess.CalledProcessError(r.returncode, cmd)
    return r


def install_idb():
    """idb drives touches through the simulator's HID, which a real swipe
    needs (simctl has no touch command)."""
    if subprocess.run(["which", "idb"], capture_output=True).returncode == 0:
        return
    env_ok = {"HOMEBREW_NO_AUTO_UPDATE": "1", "HOMEBREW_NO_INSTALL_CLEANUP": "1"}
    os.environ.update(env_ok)
    # 09/12 run 48362316369: Homebrew builds idb-companion from source and
    # refuses with only the Command Line Tools selected ("A full installation
    # of Xcode.app 26.0 is required"); the runner has Xcode apps installed.
    apps = sorted(glob.glob("/Applications/Xcode_26*.app")) or sorted(glob.glob("/Applications/Xcode*.app"))
    if apps:
        sh(["sudo", "xcode-select", "-s", apps[-1]], check=False)
    sh(["brew", "tap", "facebook/fb"], check=False)
    sh(["brew", "install", "facebook/fb/idb-companion"], timeout=900)
    sh([sys.executable, "-m", "pip", "install", "fb-idb==1.1.7"])


def start_companion(udid, out):
    """09/12 run 48366768400: `idb ui tap` hung 60 s with no companion running
    for the simulator. Start one and connect the CLI to its gRPC port."""
    log_path = os.path.join(out, "idb-companion.log")
    log = open(log_path, "w")  # noqa: SIM115 — lives as long as the companion
    proc = subprocess.Popen(["idb_companion", "--udid", udid], stdout=log, stderr=subprocess.STDOUT)
    port = None
    for _ in range(120):
        time.sleep(0.5)
        with open(log_path) as fh:
            text = fh.read()
        m = re.search(r'"grpc_port"\s*:\s*(\d+)', text) or re.search(r"grpc_port[=: ]+(\d+)", text)
        if m:
            port = m.group(1)
            break
        if proc.poll() is not None:
            break
    if not port:
        with open(log_path) as fh:
            print(f"swipe_check: idb_companion did not start:\n{fh.read()[-1500:]}", file=sys.stderr)
        raise RuntimeError("idb_companion did not report a gRPC port")
    sh(["idb", "connect", "localhost", port])
    return proc


def install_appium(log_path):
    """Appium with its XCUITest driver, answering on port 4723."""
    # Appium 4 needs Node 22.22+ / 24.15+; the runner's default may be older.
    sh(["brew", "install", "node@24"], check=False, timeout=900)
    os.environ["PATH"] = "/opt/homebrew/opt/node@24/bin:" + os.environ["PATH"]
    sh(["node", "--version"], check=False)
    sh([sys.executable, "-m", "pip", "install", "Appium-Python-Client==6.7.0"])
    sh(["npm", "install", "-g", "appium@4.1.0"], timeout=600)
    sh(["appium", "driver", "install", "xcuitest@13.9.1"], check=False, timeout=600)
    log = open(log_path, "w")  # noqa: SIM115 — lives as long as the server
    server = subprocess.Popen(["appium", "--port", "4723"], stdout=log, stderr=subprocess.STDOUT)
    time.sleep(8)
    return server


def start_safari(udid, tries=3):
    """Safari driven as a web page, with XCTest's touches (side_swipe_check).
    The log stays out of the artifact: it holds the staging cookie."""
    server = install_appium(os.devnull)
    from appium import webdriver
    from appium.options.ios import XCUITestOptions

    o = XCUITestOptions()
    o.udid = udid
    o.set_capability("browserName", "Safari")
    o.set_capability("appium:noReset", True)
    o.set_capability("appium:wdaLaunchTimeout", 600000)
    o.set_capability("appium:simulatorStartupTimeout", 400000)
    o.set_capability("appium:newCommandTimeout", 600)
    o.set_capability("appium:webviewConnectTimeout", 60000)
    for attempt in range(1, tries + 1):
        try:
            return server, webdriver.Remote("http://127.0.0.1:4723", options=o)
        except Exception as exc:
            print(f"swipe_check: Safari session {attempt}/{tries} failed, {str(exc)[:200]}", file=sys.stderr)
            if attempt == tries:
                server.terminate()
                raise
            subprocess.run(["xcrun", "simctl", "bootstatus", udid, "-b"], capture_output=True, timeout=300)


def start_appium(udid, out):
    """09/12 runs 48375538735 and 48377047152: idb's swipe from x=2 and from
    x=0 never made Safari go Back (4 of 4 rounds each). XCUITest synthesises
    touches through XCTest, the path UI tests use for edge gestures; Appium's
    XCUITest driver is the scriptable way to it. Native session on Safari:
    no web automation is attached to the page."""
    server = install_appium(os.path.join(out, "appium.log"))
    from appium import webdriver
    from appium.options.ios import XCUITestOptions

    o = XCUITestOptions()
    o.udid = udid
    o.bundle_id = "com.apple.mobilesafari"
    o.set_capability("appium:wdaLaunchTimeout", 600000)
    o.set_capability("appium:newCommandTimeout", 600)
    o.set_capability("appium:noReset", True)
    driver = webdriver.Remote("http://127.0.0.1:4723", options=o)
    return server, driver


def appium_edge_swipe(driver, w, h, variant):
    """Variants, tried in order until one goes Back (09/12 Fable research:
    WebKit's recogniser is the private _UIParallaxTransitionPanGestureRecognizer,
    thresholds not public; Back is the RIGHT edge when the UI language is RTL):
      0 XCTest press-then-drag with velocity from x=1 (Appium dragFromToWithVelocity)
      1 W3C touch: down at x=1, 80 ms hold, the move in 8 steps
      2 as 0 from the right edge (an RTL system language)"""
    y = int(h * 0.5)
    if variant in (0, 2):
        fx, tx = (1, int(w * 0.8)) if variant == 0 else (w - 1, int(w * 0.2))
        driver.execute_script("mobile: dragFromToWithVelocity", {
            "pressDuration": 0.05, "holdDuration": 0.1, "velocity": 600,
            "fromX": fx, "fromY": y, "toX": tx, "toY": y})
        return
    from selenium.webdriver.common.actions import interaction
    from selenium.webdriver.common.actions.action_builder import ActionBuilder
    from selenium.webdriver.common.actions.pointer_input import PointerInput

    finger = PointerInput(interaction.POINTER_TOUCH, "finger")
    ab = ActionBuilder(driver, mouse=finger, duration=40)
    ab.pointer_action.move_to_location(1, y).pointer_down().pause(0.08)
    for k in range(1, 9):
        ab.pointer_action.move_to_location(int(w * 0.8 * k / 8), y)
    ab.pointer_action.release()
    ab.perform()


def idb(udid, *args):
    return sh(["idb", *args, "--udid", udid], timeout=60)


def open_url(udid, url):
    """09/12 run 48364307624: the first openurl after boot timed out (exit 60)
    with Safari never launched. Launch it first and retry, as back_check.py's
    open_session does for its session."""
    for attempt in range(3):
        sh(["xcrun", "simctl", "launch", udid, "com.apple.mobilesafari"], check=False)
        time.sleep(5 + 10 * attempt)
        if sh(["xcrun", "simctl", "openurl", udid, url], check=False, timeout=120).returncode == 0:
            return
    raise RuntimeError(f"simctl openurl failed 3 times: {url}")


def split_base(base):
    """A base may carry a query (a Vercel share link, ?_vercel_share=…): open
    it once so the cookie is set, then build paths on the origin."""
    u = urlsplit(base)
    origin = urlunsplit((u.scheme, u.netloc, "", "", ""))
    return origin, (base if u.query else None)


def screen_points(udid):
    out = sh(["idb", "describe", "--udid", udid, "--json"], check=False).stdout
    import json
    try:
        d = json.loads(out)
        sd = d.get("screen_dimensions") or {}
        return int(sd["width_points"]), int(sd["height_points"])
    except Exception:
        return 420, 912  # iPhone Air


def shot(udid, path):
    """A screenshot as a small gray array (the artifact cannot be read from
    every place, so each round says in the log whether it navigated)."""
    import numpy as np

    sh(["xcrun", "simctl", "io", udid, "screenshot", path])
    raw = subprocess.run([flash_detect.ffmpeg_exe(), "-v", "error", "-i", path, "-vf", "scale=48:104",
                          "-f", "rawvideo", "-pix_fmt", "gray", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).astype(np.int16).reshape(104, 48)


def log_thumb(path, label):
    """The artifact host is not reachable from every place that reads the
    log, so a small JPEG of each step goes into the log as base64."""
    import base64

    raw = subprocess.run([flash_detect.ffmpeg_exe(), "-v", "error", "-i", path, "-vf", "scale=180:-2",
                          "-q:v", "8", "-f", "image2", "-c:v", "mjpeg", "-"], capture_output=True).stdout
    print(f"THUMB {label} {base64.b64encode(raw).decode()}")


def differs(a, b):
    return float(abs(a[8:] - b[8:]).mean())


def dark_frames(a):
    """A cut to a blank content area and back within MAX_DARK_FRAMES.

    Blank = one flat colour (std under FLAT): black on Sapir's phone in dark
    appearance, white in light appearance (the «white frame» of the 02/12
    recording, MEH-4161 notes). The page itself, cream with cards and photos,
    is never flat. A fade keeps the content's texture; a dark page never
    returns to the page. Name kept for the 09/12 black frame."""
    n, h, _ = a.shape
    top = int(h * TOP_SKIP)
    body = a[:, top:, :]
    means = body.mean(axis=(1, 2)).tolist()
    stds = body.std(axis=(1, 2)).tolist()
    flat = [sd < FLAT for sd in stds]
    found = []
    for i in range(1, n):
        if not flat[i] or flat[i - 1]:
            continue  # not the first frame of a cut to blank
        j = i
        while j < n and flat[j]:
            j += 1
        if j < n and j - i <= MAX_DARK_FRAMES:  # back to the page, soon
            found.append({"frame": i, "t": round(i / FPS, 3), "luma": round(means[i], 1), "frames": j - i})
    return found, means


def run(udid, base, out):
    install_idb()
    companion = start_companion(udid, out)
    # Sapir's phone shows the blank frame black: dark appearance, as hers.
    sh(["xcrun", "simctl", "ui", udid, "appearance", "dark"], check=False)
    origin, share = split_base(base)
    w, h = screen_points(udid)
    server, driver = start_appium(udid, out)
    video = os.path.join(out, "swipe.mp4")
    if share:
        open_url(udid, share)
        time.sleep(8)
    # WebKit release-logs why it removed the swipe snapshot and when the
    # page's root layer was hidden and shown again (ViewGestureController.cpp,
    # RemoteLayerTreeDrawingAreaProxy.mm). The last event before removal names
    # what kept the page from painting.
    wk_path = os.path.join(out, "webkit-swipe.log")
    wk_log = open(wk_path, "w")  # noqa: SIM115 — lives as long as the stream
    pred = ('eventMessage CONTAINS "Swipe Snapshot" OR eventMessage CONTAINS "hideContentUntilPendingUpdate"'
            ' OR eventMessage CONTAINS "SnapshotRemoval" OR eventMessage CONTAINS "ViewGestureController"')
    wk = subprocess.Popen(["xcrun", "simctl", "spawn", udid, "log", "stream", "--level", "debug",
                           "--style", "compact", "--predicate", pred], stdout=wk_log, stderr=subprocess.STDOUT)
    log = open(os.path.join(out, "swipe-simctl.log"), "w")
    proc = subprocess.Popen(["xcrun", "simctl", "io", udid, "recordVideo", "--codec=h264", "--force", video],
                            stdout=log, stderr=subprocess.STDOUT)
    time.sleep(3)
    swipes = []
    t0 = time.monotonic()
    try:
        for i in range(ROUNDS):
            open_url(udid, origin + "/producers")
            time.sleep(7)
            # a card in the first row, in the second column on the left
            x = int(w * (0.28 if i % 2 else 0.72))
            listed = shot(udid, os.path.join(out, f"r{i}-list.png"))
            if i == 0:
                log_thumb(os.path.join(out, "r0-list.png"), "r0-list")
            idb(udid, "ui", "tap", str(x), str(int(h * 0.42)))
            time.sleep(6)
            opened = shot(udid, os.path.join(out, f"r{i}-page.png"))
            if i == 0:
                log_thumb(os.path.join(out, "r0-page.png"), "r0-page")
            t = time.monotonic() - t0
            went = differs(listed, opened)
            came, used = went, None
            for variant in (0, 1, 2):
                try:
                    appium_edge_swipe(driver, w, h, variant)
                except Exception as exc:  # noqa: BLE001 — logged; next variant
                    print(f"swipe_check: variant {variant} failed — {exc}", file=sys.stderr)
                time.sleep(4)
                back = shot(udid, os.path.join(out, f"r{i}-back{variant}.png"))
                came = differs(listed, back)
                if i == 0:
                    log_thumb(os.path.join(out, f"r0-back{variant}.png"), f"r0-back{variant}")
                if came < went / 3:
                    used = variant
                    break
            print(f"swipe_check: round {i}: Back by variant {used}", file=sys.stderr)
            print(f"swipe_check: round {i}: list→page diff {went:.1f}, list→after-swipe diff {came:.1f}", file=sys.stderr)
            swipes.append({"t": round(t, 2), "opened": went > 12, "back": came < went / 3})
    finally:
        for stop in (driver.quit, server.terminate):
            try:
                stop()
            except Exception as exc:  # noqa: BLE001 — cleanup; logged
                print(f"swipe_check: cleanup — {exc}", file=sys.stderr)
        wk.terminate()
        companion.terminate()
        proc.send_signal(2)
        try:
            proc.wait(timeout=60)
        except subprocess.TimeoutExpired:
            proc.kill()
    with open(wk_path) as fh:
        wk_lines = [ln.rstrip() for ln in fh if "Snapshot" in ln or "hideContent" in ln or "Gesture" in ln]
    print(f"swipe_check: WebKit log, {len(wk_lines)} lines:")
    for ln in wk_lines[-80:]:
        print("  wk " + ln[-260:])
    a = flash_detect.frames(video, FPS)
    found, means = dark_frames(a)
    ok = sum(1 for r in swipes if r["opened"] and r["back"])
    print(f"swipe_check: {ok} of {len(swipes)} rounds opened a page and swiped Back; {len(a)} frames, {len(found)} blank frame(s)")
    for f in found:
        print(f"  dark {f['t']:7.2f}s  frame {f['frame']}  luma {f['luma']}")
    with open(os.path.join(out, "swipe-findings.json"), "w") as fh:
        import json
        json.dump({"base": base, "swipes": swipes, "dark": found,
                   "luma_min": round(min(means), 1) if means else None}, fh, indent=1)
    if found:
        return 1
    if len(a) < FPS * 10 or ok == 0:
        print("swipe_check: no round both opened a page and swiped Back — this run proves nothing", file=sys.stderr)
        return 2
    return 0
