"""
Module:   side_swipe_check
Purpose:  A finger moves every row and gallery that goes sideways, in Safari on
          the iOS Simulator. On each page: (1) a row stands at its start until
          someone touches it, (2) a finger moves it on, (3) and back. The same
          for the two galleries that listen to the finger themselves (the
          business page's photo and its full screen).
Touches:  the booted simulator (xcrun simctl), Appium's XCUITest driver
          (swipe_check.install_appium), the target site (GET only).
Does NOT: sign in, so rows inside the dashboard are not seen; judge how a row
          looks; or run on Chromium, where the fault below never shows.
Related:  scripts/ios-sim/swipe_check.py, .github/workflows/ios-safari-check.yml,
          frontend/components/CardPhotoSwipe.jsx.
History:  MEH-4467 (31/12/2026, Sapir: «אי אפשר לגלול בין התמונות בצד»). The
          large card faded a little under the finger, and Safari then dropped the
          swipe; a card whose products came late also opened on its second photo.
          The spec moved the photos with scrollTo, and the iPhone gate only swiped
          Back, so both were green.
"""
import argparse
import json
import os
import sys
import time
import urllib.request

import swipe_check

PAGES = ["/", "/producers", "/producers?q=%D7%9C%D7%97%D7%9D", "/events", "/group-buys", "/rescue", "/map", "/join"]
SETTLE_S = 7       # the late answers (products of the cards) are in by then
MOVED_PX = 20
FIRST_TOUCHES = 4  # the measuring touch, until the page hears one

# Every row that really has more to show, tagged so the later steps find it.
FIND_JS = """
return [...document.querySelectorAll('body *')].filter((el) => {
  const s = getComputedStyle(el), r = el.getBoundingClientRect();
  return /auto|scroll/.test(s.overflowX) && el.scrollWidth > el.clientWidth + 24 && r.width > 150 && r.height > 20
    && s.visibility !== 'hidden' && el.checkVisibility() && !el.closest('.leaflet-container, .maplibregl-map');
}).map((el, i) => {
  el.dataset.sideSwipe = i;
  return { i, name: el.dataset.testid || el.getAttribute('aria-label') || (el.closest('[data-testid]')?.dataset.testid || '?') + ' > ' + el.className.toString().slice(0, 40),
    left: Math.round(el.scrollLeft), snap: getComputedStyle(el).scrollSnapType, width: el.clientWidth, all: el.scrollWidth,
    chosen: !!el.querySelector('[aria-current]:not([aria-current=false]), [aria-checked=true], [aria-selected=true], [aria-pressed=true]') };
});
"""
# Where a finger can take hold of it: the middle of what shows, if nothing covers it.
PLACE_JS = """
const el = document.querySelector(arguments[0]); if (!el) return null;
el.scrollIntoView({ block: 'center', behavior: 'instant' });
const r = el.getBoundingClientRect(), x0 = Math.max(r.left, 0), x1 = Math.min(r.right, document.documentElement.clientWidth), y = (Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2;
const at = (x) => { const hit = document.elementFromPoint(x, y); return !!hit && el.contains(hit); };
const a = x0 + (x1 - x0) * 0.2, b = x0 + (x1 - x0) * 0.8;
return { a: Math.round(a), b: Math.round(b), y: Math.round(y), free: at(a) && at(b), rtl: getComputedStyle(el).direction === 'rtl' };
"""
LEFT_JS = "const el = document.querySelector(arguments[0]); return el ? Math.round(Math.abs(el.scrollLeft)) : null"
# The galleries that listen to the finger: which photo is on.
GALLERY_JS = "return document.querySelector('[data-testid=\"gallery-carousel\"] button')?.getAttribute('aria-label') ?? null"
LIGHTBOX_JS = "return document.querySelector('[data-testid=\"lightbox-counter\"]')?.textContent ?? null"


class Finger:
    """Touches come from XCTest, in screen points; the page counts from under
    the address bar, so the difference is measured once with a short touch."""

    def __init__(self, driver):
        self.driver, self.top = driver, 0

    def drag(self, x0, x1, y):
        self.driver.execute_script("mobile: dragFromToWithVelocity", {
            "pressDuration": 0.02, "holdDuration": 0.02, "velocity": 900,
            "fromX": x0, "fromY": y + self.top, "toX": x1, "toY": y + self.top})

    def calibrate(self):
        self.top = 0
        self.driver.execute_script("window.__y = null; document.addEventListener('touchstart', (e) => { window.__y = e.changedTouches[0].clientY; }, { capture: true, passive: true, once: true })")
        # A fresh simulator can swallow the first touch (1/1/2027, run
        # 53164862567), so this one is sent until the page hears it. It only
        # measures: no row is judged by it.
        for _ in range(FIRST_TOUCHES):
            self.drag(200, 215, 400)
            y = settled(lambda: self.driver.execute_script("return window.__y"), None)
            if y is not None:
                break
        if y is None:
            raise RuntimeError("the first touch did not reach the page: nothing was checked")
        self.top = int(400 - y)


def settled(read, before=None, tries=8):
    """Read until two answers in a row agree (and differ from `before`, when given)."""
    last = read()
    for _ in range(tries):
        time.sleep(0.5)
        now = read()
        if now == last and now != before:
            return now
        last = now
    return last


def judge(row, on, back):
    """The faults of one row, from where it stood, after a finger on and back."""
    faults = []
    if row["left"] and row["snap"] != "none" and not row["chosen"]:
        faults.append(f"stood at {row['left']} before any touch")
    start = abs(row["left"])
    end = row["all"] - row["width"]
    if on <= start + MOVED_PX and start < end - MOVED_PX:
        faults.append(f"a finger did not move it on ({start} > {on})")
    if on > MOVED_PX and back >= on - MOVED_PX:
        faults.append(f"a finger did not move it back ({on} > {back})")
    return faults


def check_rows(driver, finger, page):
    out = []
    for row in driver.execute_script(FIND_JS):
        sel = f'[data-side-swipe="{row["i"]}"]'
        place = driver.execute_script(PLACE_JS, sel)
        time.sleep(0.4)
        if not place or not place["free"]:
            out.append({"page": page, "name": row["name"], "seen": False})
            continue
        lo, hi = (place["a"], place["b"]) if place["rtl"] else (place["b"], place["a"])
        path = driver.current_url
        before = driver.execute_script(LEFT_JS, sel)
        finger.drag(lo, hi, place["y"])
        on = settled(lambda s=sel: driver.execute_script(LEFT_JS, s), before)
        finger.drag(hi, lo, place["y"])
        back = settled(lambda s=sel: driver.execute_script(LEFT_JS, s), on)
        if driver.current_url != path or on is None or back is None:
            out.append({"page": page, "name": row["name"], "seen": True, "faults": ["the row or the page was gone after the finger"]})
            break
        out.append({"page": page, "name": row["name"], "seen": True, "on": on, "back": back, "left": row["left"], "faults": judge(row, on, back)})
    return out


def check_gallery(driver, finger, page, name, sel, read_js):
    place = driver.execute_script(PLACE_JS, sel)
    first = driver.execute_script(read_js)
    if not place or first is None:
        return {"page": page, "name": name, "seen": False}
    finger.drag(place["a"], place["b"], place["y"])
    on = settled(lambda: driver.execute_script(read_js), first)
    finger.drag(place["b"], place["a"], place["y"])
    back = settled(lambda: driver.execute_script(read_js), on)
    faults = ([] if on != first else [f"a finger did not change the photo ({first})"]) + ([] if back == first else [f"a finger did not go back ({on} > {back})"])
    return {"page": page, "name": name, "seen": True, "on": on, "back": back, "faults": faults}


def check_business(driver, finger, page):
    out = [check_gallery(driver, finger, page, "gallery-carousel", '[data-testid="gallery-carousel"]', GALLERY_JS)]
    if out[0]["seen"]:
        driver.execute_script("document.querySelector('[data-testid=\"gallery-carousel\"] button').click()")
        time.sleep(2)
        out.append(check_gallery(driver, finger, page, "lightbox", '[role="dialog"]', LIGHTBOX_JS))
    return out


def open_page(driver, url):
    driver.get(url)
    time.sleep(SETTLE_S)


def bypass_cookies(origin, secret):
    """Staging sits behind Vercel's protection. The secret goes in a header from
    here, never into the browser, a URL or a log; the page gets the cookie."""
    class Stay(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *_):
            return None

    req = urllib.request.Request(origin + "/", headers={"x-vercel-protection-bypass": secret, "x-vercel-set-bypass-cookie": "true"})
    try:
        answer = urllib.request.build_opener(Stay).open(req, timeout=30)
    except urllib.error.HTTPError as exc:
        answer = exc
    pairs = [c.split(";", 1)[0].split("=", 1) for c in answer.headers.get_all("Set-Cookie") or []]
    return [{"name": n, "value": v} for n, v in pairs]


def business_pages(origin, headers):
    """The two shops with the most photos: the most to swipe."""
    with urllib.request.urlopen(urllib.request.Request(origin + "/api/producers?limit=100", headers=headers), timeout=60) as r:
        shops = json.load(r)
    shops.sort(key=lambda p: (len(p.get("images") or []), p.get("products_count") or 0), reverse=True)
    return ["/" + p["slug"] for p in shops[:2]]


def check(driver, origin, headers):
    open_page(driver, origin + "/")
    driver.execute_script("localStorage.setItem('meh_card_view', 'large'); localStorage.setItem('cookieConsent', 'essential')")
    open_page(driver, origin + "/")
    finger = Finger(driver)
    finger.calibrate()
    results = []
    for page in PAGES + business_pages(origin, headers):
        try:
            open_page(driver, origin + page)
            results += check_rows(driver, finger, page)
            if page not in PAGES:
                open_page(driver, origin + page)
                results += check_business(driver, finger, page)
        except Exception as exc:  # noqa: BLE001 — one page that fails must not hide the others
            results.append({"page": page, "name": "(the page)", "seen": False, "stopped": f"{type(exc).__name__}: {str(exc)[:200]}"})
    return results


def report(results):
    """Prints every row. 1 = a fault, 2 = too little was seen to say anything."""
    bad = [r for r in results if r.get("faults")]
    seen = [r for r in results if r["seen"]]
    for r in results:
        state = "FAULT " + "; ".join(r["faults"]) if r.get("faults") else "ok" if r["seen"] else "not checked " + r.get("stopped", "(covered or gone)")
        print(f"side_swipe: {r['page']} · {r['name']} · {state} · {r.get('left', '')} > {r.get('on', '')} > {r.get('back', '')}", flush=True)
    print(f"side_swipe: {len(seen)} of {len(results)} swiped, {len(bad)} with a fault", flush=True)
    if bad:
        return 1
    return 0 if len(seen) >= 5 and not any("stopped" in r for r in results) else 2


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--base", default="https://mehamakor.co.il")
    p.add_argument("--udid", required=True)
    p.add_argument("--out", default="ios-sim-out")
    args = p.parse_args()
    os.makedirs(args.out, exist_ok=True)
    origin = args.base.rstrip("/")
    secret = os.environ.get("VERCEL_AUTOMATION_BYPASS_SECRET", "") if origin == os.environ.get("BYPASS_ORIGIN") else ""
    server, driver = swipe_check.start_safari(args.udid)
    try:
        if secret:
            driver.get(origin + "/robots.txt")
            for cookie in bypass_cookies(origin, secret):
                driver.add_cookie(cookie)
        results = check(driver, origin, {"x-vercel-protection-bypass": secret} if secret else {})
    finally:
        try:
            driver.quit()
        finally:
            server.terminate()
    with open(os.path.join(args.out, "side-swipe.json"), "w") as fh:
        json.dump(results, fh, ensure_ascii=False, indent=1)
    return report(results)


if __name__ == "__main__":
    sys.exit(main())
