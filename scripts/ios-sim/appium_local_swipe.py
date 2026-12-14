"""Real Safari back swipe over a local Appium/XCUITest session (no device-cloud account).
Exit: 0 checked geometry/video, 1 observed regression, 2 unavailable or inconclusive.
"""
import argparse
from base64 import b64decode
import json
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import urlsplit

from browserstack_swipe import edge_swipe
import flash_detect
import swipe_check

CARD = '[data-testid="home-producers-grid"] [data-testid="producer-card"]'
NAV = '[data-testid="header-search-mobile"]'
JOURNEYS = {
    "home-map": ("/", '[data-testid="home-minimap"] a[href$="/map"]', 0),
    "group-buy": ("/group-buys", '[data-testid="group-buy-card"]', 0),
    "second-experience": ("/experiences", 'main a[href^="/experiences/"]:has(h3)', 1),
}


def video_result(path):
    """Use the recorded rate, never the resampled detector rate, for the clear decision."""
    result = subprocess.run(
        [flash_detect.ffmpeg_exe(), "-i", str(path)], capture_output=True, text=True, check=False
    )
    video_line = next((line for line in result.stderr.splitlines() if "Video:" in line), "")
    match = re.search(r"([0-9.]+) fps", video_line)
    fps = float(match[1]) if match else 0.0
    frames = flash_detect.frames(str(path), swipe_check.FPS)
    if len(frames) < swipe_check.FPS:
        raise ValueError("recording too short to assess the swipe")
    flashes, _ = swipe_check.dark_frames(frames)
    return fps, flashes


def measure(driver, card_index):
    return driver.execute_script(
        """const cards = [...document.querySelectorAll(arguments[0])].filter(e => e.getClientRects().length);
           const card = cards[arguments[2]];
           const nav = [...document.querySelectorAll(arguments[1])].find(e => e.getClientRects().length);
           if (!card || !nav) return null;
           const title = card.querySelector('h3')?.closest('a');
           if (!title) return null;
           return {href: title.href, top: card.getBoundingClientRect().top, y: scrollY,
                   width: nav.getBoundingClientRect().width, total: cards.length};""",
        CARD, NAV, card_index,
    )


def open_local_driver(args):
    from appium import webdriver
    from appium.options.ios import XCUITestOptions

    options = XCUITestOptions()
    options.browser_name = "Safari"
    options.set_capability("platformName", "iOS")
    options.set_capability("appium:automationName", "XCUITest")
    options.set_capability("appium:udid", args.udid)
    options.set_capability("appium:deviceName", args.device)
    if args.xcode_config:
        options.set_capability("appium:xcodeConfigFile", args.xcode_config)
    if args.wda_bundle_id:
        options.set_capability("appium:updatedWDABundleId", args.wda_bundle_id)
    return webdriver.Remote("http://127.0.0.1:4723", options=options)


def run_round(driver, origin, index, out, edge="left"):
    from selenium.webdriver.support.ui import WebDriverWait

    wait = WebDriverWait(driver, 25)
    driver.get(origin + "/")
    # Supplying consent via UI storage avoids re-recording the cookie banner
    # without creating an account or navigating outside the tested origin.
    driver.execute_script("localStorage.setItem('cookieConsent','essential')")
    driver.refresh()
    wait.until(lambda d: d.execute_script("return window.__revealReady === true"))
    if index >= 12:
        button = wait.until(lambda d: d.execute_script(
            "return [...document.querySelectorAll('button')].find(e => /עוד \\d+ בתי עסק/.test(e.innerText))"
        ))
        button.click()
    link = wait.until(lambda d: d.execute_script(
        """const cards = [...document.querySelectorAll(arguments[0])].filter(e => e.getClientRects().length);
           const title = cards[arguments[1]]?.querySelector('h3')?.closest('a');
           if (!title) return null;
           title.scrollIntoView({block:'center',behavior:'instant'});
           return title;""", CARD, index
    ))
    before = wait.until(lambda d: measure(d, index))
    driver.save_screenshot(str(out / f"card-{index + 1}-before.png"))
    start = driver.current_url
    link.click()
    wait.until(lambda d: urlsplit(d.current_url).path == urlsplit(before["href"]).path and d.current_url != start)
    return record_return(driver, wait, start, before, out, f"card-{index + 1}", edge, lambda: measure(driver, index))


def record_return(driver, wait, start, before, out, name, edge, measure_after):
    driver.execute_script("mobile: startXCTestScreenRecording", {"fps": 60, "codec": 0})
    after = None
    try:
        edge_swipe(driver, side=edge)
        wait.until(lambda d: d.current_url == start)
        after = wait.until(lambda d: measure_after())
        driver.save_screenshot(str(out / f"{name}-after.png"))
    finally:
        recording = driver.execute_script("mobile: stopXCTestScreenRecording")
        payload = recording.get("payload") if isinstance(recording, dict) else recording
        if payload:
            (out / f"{name}.mov").write_bytes(b64decode(payload, validate=True))
    path = out / f"{name}.mov"
    if not after or not path.exists():
        raise RuntimeError("native swipe did not return or no native recording was produced")
    fps, dark = video_result(path)
    geometry = (before["href"] == after["href"] and before["total"] == after["total"]
                and abs(before["top"] - after["top"]) <= 8
                and abs(before["width"] - after["width"]) <= 2)
    return {"journey": name, "before": before, "after": after, "geometry": geometry, "fps": fps, "dark": dark}


def run_named_journey(driver, origin, name, out, edge):
    from selenium.webdriver.support.ui import WebDriverWait

    wait = WebDriverWait(driver, 25)
    route, selector, index = JOURNEYS[name]
    driver.get(origin + route)
    wait.until(lambda d: d.execute_script("return window.__revealReady === true"))
    query = """const links = [...document.querySelectorAll(arguments[0])].filter(e => e.getClientRects().length);
               const link = links[arguments[1]];
               if (!link) return null;
               const nav = [...document.querySelectorAll(arguments[2])].find(e => e.getClientRects().length);
               return {href:link.href, top:link.getBoundingClientRect().top, y:scrollY,
                       width:nav?.getBoundingClientRect().width ?? 0, total:links.length};"""
    link = wait.until(lambda d: d.execute_script(
        """const links = [...document.querySelectorAll(arguments[0])].filter(e => e.getClientRects().length);
           const link = links[arguments[1]];
           link?.scrollIntoView({block:'center',behavior:'instant'});
           return link || null;""", selector, index
    ))
    read = lambda: driver.execute_script(query, selector, index, NAV)
    before = wait.until(lambda d: read())
    driver.save_screenshot(str(out / f"{name}-before.png"))
    start = driver.current_url
    link.click()
    wait.until(lambda d: urlsplit(d.current_url).path == urlsplit(before["href"]).path and d.current_url != start)
    return record_return(driver, wait, start, before, out, name, edge, read)


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("--base", required=True, help="Explicit test deployment URL; no credentials in the URL.")
    p.add_argument("--udid", required=True, help="A locally paired iPhone's UDID.")
    p.add_argument("--device", default="iPhone")
    p.add_argument("--xcode-config", help="Local Xcode signing config for WebDriverAgent.")
    p.add_argument("--wda-bundle-id", help="Provisioned WebDriverAgent bundle ID.")
    p.add_argument("--cards", type=int, nargs="+", default=[1, 3, 4, 9, 15])
    p.add_argument("--edge", choices=("left", "right"), default="left", help="Use the native Back edge configured on this phone.")
    p.add_argument("--journeys", nargs="*", choices=tuple(JOURNEYS), default=list(JOURNEYS))
    p.add_argument("--out", type=Path, default=Path("appium-out"))
    args = p.parse_args(argv)
    base = urlsplit(args.base)
    if base.scheme not in {"http", "https"} or not base.hostname or base.username or base.password or base.query or base.fragment:
        p.error("--base must be a test origin without credentials, query parameters, or fragments")
    if base.path not in {"", "/"} or any(not 1 <= i <= 24 for i in args.cards):
        p.error("--base must be an origin and each card number must be between 1 and 24")
    origin = f"{base.scheme}://{base.netloc}"
    args.out.mkdir(parents=True, exist_ok=True)
    results = []
    errors = []
    driver = None
    try:
        driver = open_local_driver(args)
        cases = [(f"card-{card}", lambda card=card: run_round(driver, origin, card - 1, args.out, args.edge))
                 for card in args.cards]
        cases.extend((name, lambda name=name: run_named_journey(driver, origin, name, args.out, args.edge))
                     for name in args.journeys)
        for name, run in cases:
            try:
                results.append(run())
            except Exception as exc:
                errors.append({"journey": name, "error": type(exc).__name__})
                print(f"{name}: inconclusive; inspect local Appium logs.", file=sys.stderr)
    except Exception as exc:
        errors.append({"journey": "device-session", "error": type(exc).__name__})
        print("Local iPhone session unavailable; inspect local Appium logs.", file=sys.stderr)
    finally:
        if driver:
            try:
                driver.quit()
            except Exception:
                errors.append({"journey": "device-session", "error": "SessionCleanupError"})
    (args.out / "findings.json").write_text(json.dumps({"results": results, "inconclusive": errors}, indent=1), encoding="utf-8")
    if any(r["dark"] or not r["geometry"] for r in results):
        return 1
    if errors or len(results) != len(args.cards) + len(args.journeys) or any(r["fps"] < 59 for r in results):
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
