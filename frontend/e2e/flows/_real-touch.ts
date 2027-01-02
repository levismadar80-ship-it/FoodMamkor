import { expect, type Locator, type Page, type Route } from "@playwright/test";
import { layoutSettled } from "./_layout-settled";

/**
 * Module:   _real-touch
 * Purpose:  What a finger does that `locator.click()` does not: two taps on a
 *           send button inside 100 ms, a tap while the network is gone, and a
 *           vertical drag that starts on a card. Shared by flows/69 and 70.
 * Does NOT: decide what a page must do with them; the specs assert that.
 * History:  MEH-4300 parts B, C, D (creation). Part A is `_tap-steal.ts`.
 */

/** Every request to `url` with `method`, held for `holdMs` and then answered. */
export type WriteLog = { count: () => number; release: () => void; firstAt: () => number | null };

/**
 * Counts the writes that LEAVE the browser and answers them from the test, so
 * the run needs no database state and can repeat (burn-in, MEH-4371).
 *
 * The answer is held `holdMs` first: a double tap is a problem only while the
 * first request is still in flight, which on a phone's network is most of a
 * second. `release()` answers whatever is still held at once.
 */
export async function holdWrites(
  page: Page,
  url: string | RegExp,
  method: string,
  answer: () => { status: number; body: unknown },
  holdMs = 1_500,
): Promise<WriteLog> {
  let n = 0;
  let first: number | null = null;
  const held: Array<() => void> = [];
  await page.route(url, async (route: Route) => {
    if (route.request().method() !== method) return route.fallback();
    n += 1;
    first ??= Date.now();
    const { status, body } = answer();
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, holdMs);
      held.push(() => {
        clearTimeout(timer);
        resolve();
      });
    });
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }).catch(() => {});
  });
  return { count: () => n, release: () => held.splice(0).forEach((f) => f()), firstAt: () => first };
}

/** What `rapidTaps` measured: the page's gap between the first two taps, and when (Node clock) the last tap had been sent. */
export type Taps = { gapMs: number; lastSentAt: number };

/**
 * Two taps on `target` with no wait between them, then a third 150 ms later
 * (a finger that "didn't feel it" and tries again while the request is out).
 * On a touch project they are real touch taps; on desktop, mouse clicks.
 *
 * The target is centred first and the tap point is checked to be on it: a raw
 * coordinate tap skips Playwright's hit test, and a tap that lands on the
 * BottomNav would read as "one write" for the wrong reason.
 *
 * The caller's proof that the taps were "rapid" is NOT a wall-clock budget
 * (testing.md, MEH-2972 shape 1): it is that every tap was sent while the
 * first request was still held unanswered (`lastSentAt` before the hold
 * ended). `gapMs` is reported for the record.
 */
export async function rapidTaps(page: Page, target: Locator): Promise<Taps> {
  let x = 0;
  let y = 0;
  // Aimed again when the page moved the button after it was measured: a section
  // above that grew late put the home page's newsletter button lower.
  await expect(async () => {
    await target.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await layoutSettled(target);
    const b = await target.boundingBox();
    expect(b, "the send button has no box to tap").not.toBeNull();
    x = b!.x + b!.width / 2;
    y = b!.y + b!.height / 2;
    const onTarget = await target.evaluate((el, [px, py]) => {
      const hit = document.elementFromPoint(px, py);
      return !!hit && (hit === el || el.contains(hit));
    }, [x, y] as const);
    expect(onTarget, `control: the tap point (${Math.round(x)}, ${Math.round(y)}) is on the send button`).toBe(true);
  }).toPass({ timeout: 10_000 });
  await page.evaluate(() => {
    const w = window as unknown as { __downs: number[]; __rec?: () => void };
    w.__downs = [];
    if (w.__rec) document.removeEventListener("pointerdown", w.__rec, true);
    w.__rec = () => w.__downs.push(performance.now());
    document.addEventListener("pointerdown", w.__rec, true);
  });
  const touch = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
  const tap = () => (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  await tap();
  await tap();
  // eslint-disable-next-line playwright/no-wait-for-timeout -- the gap between two real taps is the input under test
  await page.waitForTimeout(150);
  await tap();
  const lastSentAt = Date.now();
  const downs = await page.evaluate(() => (window as unknown as { __downs: number[] }).__downs);
  expect(downs.length, "control: three taps reached the page").toBeGreaterThanOrEqual(3);
  return { gapMs: Math.round(downs[1] - downs[0]), lastSentAt };
}

/** One Hebrew letter at least: an error a Hebrew reader can read. */
export const HEBREW = /[א-ת]/;

/**
 * A vertical finger drag over CDP (Chromium): Playwright's touchscreen API
 * has tap only. Ten moves, one frame each, like a finger (the
 * `dragSheetUp` precedent, manual/_map-shared.ts — not reused: it is a
 * fixed-direction helper of the map specs, and this one also reports an
 * engine with no CDP). Returns false there, so the caller can fall back to
 * the DOM-event drag.
 */
async function cdpDrag(page: Page, from: { x: number; y: number }, dy: number, dx = 0): Promise<boolean> {
  let cdp;
  try {
    cdp = await page.context().newCDPSession(page);
  } catch {
    return false;
  }
  try {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from.x, y: from.y }] });
    for (let step = 1; step <= 10; step += 1) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: from.x + (dx * step) / 10, y: from.y + (dy * step) / 10 }],
      });
      await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await cdp.detach();
  }
  return true;
}

/**
 * WebKit has no CDP and Playwright cannot move a touch there, so the drag is
 * dispatched as DOM events: pointer + touch down, ten moves, up. The browser
 * does not scroll for synthetic events, so this half checks the page's own
 * code only: no handler may treat a moved finger as a tap. Native scrolling
 * on WebKit is left to the iPhone simulator gate (ios-release-gate).
 */
async function domDrag(page: Page, from: { x: number; y: number }, dy: number): Promise<void> {
  await page.evaluate(
    async ({ x, y, dy }) => {
      const el = document.elementFromPoint(x, y);
      if (!el) throw new Error(`nothing under (${x}, ${y})`);
      const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
      // Touch/TouchEvent constructors are missing in some builds, and Linux
      // WebKit has them as functions that throw «Illegal constructor» (the
      // webkit-iphone13 run of 70-drag-on-card-scrolls failed on that). So try
      // one; pointer events alone still reach every pointer handler.
      const canTouch = (() => {
        try {
          new TouchEvent("touchstart", { touches: [new Touch({ identifier: 0, target: el, clientX: x, clientY: y })] });
          return true;
        } catch {
          return false;
        }
      })();
      const touch = (cy: number) => new Touch({ identifier: 1, target: el, clientX: x, clientY: cy });
      const fire = (type: string, cy: number, ended = false) => {
        const t = canTouch ? touch(cy) : null;
        if (t) el.dispatchEvent(
          new TouchEvent(type, {
            bubbles: true,
            cancelable: true,
            touches: ended ? [] : [t],
            targetTouches: ended ? [] : [t],
            changedTouches: [t],
          }),
        );
        const p = type === "touchstart" ? "pointerdown" : type === "touchend" ? "pointerup" : "pointermove";
        el.dispatchEvent(
          new PointerEvent(p, { bubbles: true, cancelable: true, pointerType: "touch", isPrimary: true, clientX: x, clientY: cy }),
        );
      };
      fire("touchstart", y);
      for (let s = 1; s <= 10; s += 1) {
        fire("touchmove", y + (dy * s) / 10);
        await frame();
      }
      fire("touchend", y + dy, true);
      // A browser sends no click after a moved touch. If the page's own code
      // makes one, it does so from the handlers above.
      await frame();
      await frame();
    },
    { ...from, dy },
  );
}

/**
 * A finger drag the way the engine allows it: a real touch through CDP
 * (Chromium), else DOM touch/pointer events (WebKit has no CDP). Returns true
 * for the real one, so the caller can assert which it got. `dx` moves the real
 * finger sideways too; the DOM events only go up and down.
 */
export async function fingerDrag(page: Page, from: { x: number; y: number }, dy: number, dx = 0): Promise<boolean> {
  if (await cdpDrag(page, from, dy, dx)) return true;
  await domDrag(page, from, dy);
  return false;
}

/** Fixed or sticky chrome at the top and bottom of the screen, now. */
export type ChromeBands = { top: number; bottom: number; vh: number };

/**
 * Where the content band is: below every visible fixed/sticky element that
 * touches the top edge, above every one that touches the bottom edge (the
 * header, BottomNav, a sticky bar, the cookie banner). Measured, not assumed,
 * so a landscape phone's 390 px height is judged by what really covers it.
 */
export function chromeBands(page: Page): Promise<ChromeBands> {
  return page.evaluate(() => {
    const vh = innerHeight;
    let top = 0;
    let bottom = vh;
    for (const el of document.querySelectorAll("body *")) {
      const cs = getComputedStyle(el);
      if (cs.position !== "fixed" && cs.position !== "sticky") continue;
      if (cs.visibility === "hidden" || cs.display === "none" || parseFloat(cs.opacity) === 0) continue;
      if (el.closest("[aria-hidden=true], [inert]")) continue;
      let r: { top: number; bottom: number; width: number; height: number } = el.getBoundingClientRect();
      // A zero-height sticky band whose bar overflows it is as tall as its
      // children (the phone home header was one until spec 74; it now keeps
      // its height, globals.css [data-home-search-header]). A child hidden while the hero search is in view
      // still counts: it comes back as soon as the page scrolls.
      if (r.height < 1 && cs.overflowY === "visible") {
        for (const k of el.children) {
          if (getComputedStyle(k).display === "none") continue;
          const kr = k.getBoundingClientRect();
          if (kr.height < 1) continue;
          r = { top: Math.min(r.top, kr.top), bottom: Math.max(r.bottom, kr.bottom), width: Math.max(r.width, kr.width), height: 0 };
          r.height = r.bottom - r.top;
        }
      }
      if (r.width < document.documentElement.clientWidth / 2 || r.height < 1 || r.bottom <= 0 || r.top >= vh) continue;
      if (r.top <= 1) top = Math.max(top, r.bottom);
      else if (r.bottom >= vh - 1) bottom = Math.min(bottom, r.top);
    }
    return { top: Math.round(top), bottom: Math.round(bottom), vh };
  });
}

/**
 * Controls whose centre, inside the content band, is covered by a DIFFERENT
 * control (a button drawn over a button: the 200% text and landscape cases).
 * The page is walked one band at a time to `maxScroll`. A control covered by
 * fixed chrome only because it is scrolling under it is not reported: only
 * centres inside the measured band are checked. Nor is a control whose centre
 * its own scroller clips (a pill scrolled out of a chip row).
 */
export function findCoveredControls(page: Page, band: ChromeBands, maxScroll = 15_000): Promise<string[]> {
  return page.evaluate(
    async ({ band, max }) => {
      const CTL = 'a[href], button, [role="button"], input:not([type=hidden]), select, textarea, summary';
      const label = (el: Element) => {
        const t = (el as HTMLElement).dataset?.testid || el.getAttribute("aria-label") || (el.textContent || "").trim().slice(0, 25);
        return `${el.tagName.toLowerCase()}${t ? `[${t}]` : ""}`;
      };
      const floating = (el: Element) => {
        for (let a: Element | null = el; a && a !== document.body; a = a.parentElement) {
          const pos = getComputedStyle(a).position;
          if (pos === "fixed" || pos === "sticky") return true;
        }
        return false;
      };
      // A control scrolled out of its own scroller (a chip row with
      // overflow-x) is clipped there, not covered: its centre lies outside
      // the scroller's box, and the hit test finds what is under the row
      // (13/12, the section nav's last pill on a long business page).
      const clipped = (el: Element, x: number, y: number) => {
        // An ancestor clips a control only if it is, or contains, the
        // control's containing block: never a fixed control, and for an
        // absolute one only from its offsetParent up.
        if (getComputedStyle(el).position === "fixed") return false;
        let from: Element | null = el.parentElement;
        if (getComputedStyle(el).position === "absolute") from = (el as HTMLElement).offsetParent;
        for (let a = from; a && a !== document.body; a = a.parentElement) {
          const cs = getComputedStyle(a);
          if (cs.position === "fixed") return false;
          if (cs.display === "contents") continue;
          if (cs.overflowX === "visible" && cs.overflowY === "visible") continue;
          const r = a.getBoundingClientRect();
          if (x < r.left || x > r.right || y < r.top || y > r.bottom) return true;
        }
        return false;
      };
      const atEnd = () => scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
      const out = new Set<string>();
      const step = Math.max(80, band.bottom - band.top - 20);
      const height = Math.min(document.documentElement.scrollHeight, max);
      const stops: number[] = [];
      for (let sy = 0; sy < height; sy += step) stops.push(sy);
      stops.push(document.documentElement.scrollHeight); // the page end, where nothing scrolls out
      for (const sy of stops) {
        scrollTo(0, sy);
        await new Promise((r) => setTimeout(r, 200));
        for (const c of document.querySelectorAll(CTL)) {
          const r = c.getBoundingClientRect();
          const cs = getComputedStyle(c);
          if (r.width < 2 || r.height < 2 || cs.visibility === "hidden" || cs.pointerEvents === "none") continue;
          if (c.closest("[aria-hidden=true], [inert]")) continue;
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          // At the page end nothing scrolls further: a control of the page
          // whose centre is under the bottom chrome can never be reached
          // (the MEH-2824 class, footer under BottomNav).
          if (atEnd() && y > band.bottom - 2 && y < innerHeight && !floating(c)) {
            out.add(`${label(c)} under the bottom chrome (page end)`);
            continue;
          }
          if (y < band.top + 2 || y > band.bottom - 2 || x < 0 || x > document.documentElement.clientWidth) continue;
          if (c.closest(".leaflet-container")) continue; // map pins and attribution overlap by design
          const hit = document.elementFromPoint(x, y);
          const d = hit?.closest(CTL);
          if (!d || d === c || c.contains(d) || d.contains(c)) continue;
          if (clipped(c, x, y)) continue;
          // A floating or stuck control (chat launcher, back-to-top, a sticky
          // chip row) over content that scrolls is the pattern: one more
          // scroll moves the content out. At the end of the page nothing can.
          if (floating(d) && !atEnd()) continue;
          out.add(`${label(d)} covers ${label(c)}${floating(d) ? " (page end)" : ""}`);
        }
      }
      scrollTo(0, 0);
      return [...out];
    },
    { band, max: maxScroll },
  );
}
