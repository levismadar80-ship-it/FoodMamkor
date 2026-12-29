import { test, expect, type Page } from "./_cloudinary-stub";
import { FOOTER_PROFILES } from "../../lib/brand-profiles";
import { hydrated } from "./_hydrated";
import { readList } from "./_list-read";

/**
 * Spec:  44-text-scale (MEH-2522)
 *
 * Readers who enlarge text, rather than zooming the whole page, get a bigger
 * root font size and the same viewport: Firefox "zoom text only", Safari text
 * size, Android font scale. Every `rem` in the layout grows and every `px`
 * stays put. WCAG 1.4.4 asks for 200% text without loss of content.
 *
 * The 28/10 sweep found that class on five surfaces, and each was a control
 * pushed out of the viewport:
 *   - the home filter row: «סינון» at x -186;
 *   - the /producers search button, at x -230;
 *   - the /group-buys city filter and status pills;
 *   - the /about/process CTA;
 *   - at 768px with 150% text, the header's «הרשמה» at x -90.
 *
 * Pass:  mobile project, 375px with 200% text; desktop project, 768px with 150%
 *        text and 1024px with 200% text. On each:
 *          - no horizontal page scroll;
 *          - no control outside the viewport's width (a control inside a
 *            horizontal scroller is skipped, since scrolling reaches it).
 * Control: the root font size really is the target, and the page measured
 *        more than 3 controls. A page that did not scale, or did not render,
 *        cannot pass by being empty.
 * Limit: the root size is set after load, so this sees CSS reflow only. A
 *        layout that measures the font size once in JS at mount would not see
 *        it. Every fix in MEH-2522 is CSS, and no such measurement exists today.
 * Settle: since MEH-2856 (#4233) one layout here IS measured in JS — the
 *        ProducerCard badge line (`useBadgesThatFit`) drops pills into «+N»
 *        from a layout effect, and re-fits on a root-font change through a
 *        ResizeObserver → React render. That converges, but not inside the two
 *        frames the probe used to wait: on /producers the cards are
 *        server-rendered, so a probe taken before hydration (or before the
 *        observer's render lands) sees the server's un-fitted cap of 2 pills.
 *        Staging run 42845330925 (mobile, /producers) reported that state on
 *        three cards — pills at negative x beside «הצגת עוד 1 תגיות», i.e. 2
 *        shown + 1 hidden, the un-fitted cap (a fit at 200% would have hidden
 *        more) — and passed on retry on the same build. Which of the two
 *        windows it hit is inferred, not reproduced: the sandbox cannot serve
 *        /producers with server-rendered cards (no backend). So the
 *        two control checks read the first sample, and the two layout checks
 *        retry until the layout has settled, bounded by SETTLE_MS. Settled
 *        means two probes STABLE_MS apart agree and the second is clean, so a
 *        layout that oscillates between a clean and a broken state cannot
 *        pass on one lucky sample. A control that stays outside the viewport
 *        still fails, with its name, and a layout that only reaches the
 *        viewport after the bound fails too.
 */

/** How long a JS-fitted layout may take to reach its final state. */
const SETTLE_MS = 5_000;
/** Gap between the two probes of one settle attempt; both must agree. */
const STABLE_MS = 250;

const ROUTES = ["/", "/producers", "/group-buys", "/events", "/about/process", "/join"];

// MEH-3985: the home holiday banner shows only around a holiday, so a check
// that ran on whatever day the suite ran on saw it some weeks and not others.
// It went red on 28/11 the hour the Hanukkah banner appeared. "/" now always
// runs on a day the banner is up (Tuesday 8/12/2026, Hanukkah), and the test
// requires the banner to be on screen before it measures.
// MEH-3993: the banner is the holiday shelf now, a row of business cards that
// shows only with 3+ businesses for «שמן זית». Whether staging has three is
// data, not product, so the shelf's request is answered with the first three
// businesses of the real feed (real rows, real schema), and the test scrolls to
// the shelf (it fetches when near the viewport) before it measures.
// MEH-4051: the shelf asks for the holiday's category first (?category=) and
// fills from ?q=, so both requests are answered that way.
const HOLIDAY_DAY = new Date("2026-12-08T10:00:00+02:00");

type Probe = { rootPx: number; controls: number; offscreen: string[]; overflowX: number; wide: string[] };

async function scale(page: Page, size: string): Promise<void> {
  await page.evaluate((s) => {
    document.documentElement.style.fontSize = s;
  }, size);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/**
 * 24/12: words for screen readers only (`sr-only`) are position:absolute. In a
 * row that scrolls sideways and is not itself positioned, they belong to the
 * page and not to the row, so a card far along the row widens the whole page.
 * Which card carries such words is data (run 51588882926: the third one did),
 * so every run plants them at the end of every such row and then measures.
 * Returns how many rows it planted in.
 *
 * It waits until React owns every row: an item added to the server's copy is
 * one React did not expect, and it answers with error 418 (25/12/2026, the
 * /producers test in WebKit, run 51732233225; reproduced 3 of 3 by holding the
 * scripts back, 0 of 3 without the planted item).
 */
async function plantHiddenTextInRows(page: Page): Promise<number> {
  let planted = NOT_HYDRATED;
  await expect
    .poll(async () => (planted = await plantOnce(page)), { message: "React owns the rows that scroll sideways", timeout: 15_000 })
    .not.toBe(NOT_HYDRATED);
  return planted;
}

const NOT_HYDRATED = -1;

/** The part of a React fiber the lookup below walks. */
type Fiber = { stateNode: unknown; child: Fiber | null; sibling: Fiber | null };

/** Checks and plants in one step, so nothing can change in between. */
function plantOnce(page: Page): Promise<number> {
  return page.evaluate((notHydrated) => {
    document.querySelectorAll("[data-planted]").forEach((el) => el.remove());
    const rows = [...document.querySelectorAll("main *")].filter((el) => {
      const ox = getComputedStyle(el).overflowX;
      return (ox === "auto" || ox === "scroll") && el.scrollWidth > el.clientWidth + 1 && el.lastElementChild;
    });
    // Not the `__reactProps$` key of flows/_hydrated.ts: React writes it while
    // it renders, and a render it interrupts starts over and then meets the
    // planted item (2 of 12 runs of /producers still gave error 418). So the
    // rows are looked up in the tree React has committed.
    const doc = document as unknown as Record<string, { stateNode: { current: Fiber } }>;
    const rootKey = Object.keys(doc).find((k) => k.startsWith("__reactContainer$"));
    if (!rootKey) return notHydrated;
    // The last item too: a committed row can still hold a part React has not reached.
    const waiting = new Set<unknown>(rows.flatMap((row) => [row, row.lastElementChild]));
    const stack: Fiber[] = [doc[rootKey].stateNode.current];
    while (stack.length > 0 && waiting.size > 0) {
      const fiber = stack.pop()!;
      waiting.delete(fiber.stateNode);
      if (fiber.sibling) stack.push(fiber.sibling);
      if (fiber.child) stack.push(fiber.child);
    }
    if (waiting.size > 0) return notHydrated;
    for (const row of rows) {
      const hidden = document.createElement("p");
      hidden.className = "sr-only";
      hidden.textContent = "x";
      // In an item of its own: a card that is itself positioned would hold the
      // text, and the row would pass for the wrong reason.
      const item = document.createElement(row.matches("ul, ol") ? "li" : "div");
      item.dataset.planted = "";
      item.append(hidden);
      row.append(item);
    }
    return rows.length;
  }, NOT_HYDRATED);
}

function probe(page: Page): Promise<Probe> {
  return page.evaluate(() => {
    const W = document.documentElement.clientWidth;
    const out = {
      rootPx: parseFloat(getComputedStyle(document.documentElement).fontSize),
      controls: 0,
      offscreen: [] as string[],
      // Against clientWidth: a phone grows innerWidth to fit a page that is too
      // wide, so innerWidth said 0 while the page was 214 px wider (24/12).
      overflowX: document.documentElement.scrollWidth - W,
      wide: [] as string[],
    };
    const inScroller = (el: Element) => {
      for (let a = el.parentElement; a; a = a.parentElement) {
        const ox = getComputedStyle(a).overflowX;
        if ((ox === "auto" || ox === "scroll") && a.scrollWidth > a.clientWidth) return true;
      }
      return false;
    };
    // MEH-4800: when the page scrolls sideways with no control outside the
    // viewport (run 50923838578: 11 px at 768px / 150%, «off-screen: []»), the
    // failure named nothing. List what reaches past either edge and is not
    // inside a clipping ancestor or a sideways scroller, so the log says who.
    // Skipped for sr-only text, which is meant to sit off to the side.
    if (out.overflowX > 0) {
      for (const el of document.body.querySelectorAll("*")) {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0 || (r.right <= W + 0.5 && r.left >= -0.5)) continue;
        if (el.closest(".sr-only")) continue;
        let clipped = false;
        for (let a = el.parentElement; a; a = a.parentElement) {
          if (getComputedStyle(a).overflowX !== "visible") { clipped = true; break; }
        }
        if (clipped) continue;
        const tid = el.closest("[data-testid]")?.getAttribute("data-testid") || "";
        out.wide.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} [${Math.round(r.left)}, ${Math.round(r.right)}] @${tid}`);
        if (out.wide.length >= 8) break;
      }
    }
    const sel = "a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab]";
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width <= 1 || r.height <= 1 || cs.visibility === "hidden") continue;
      if (el.closest("[aria-hidden=true], [inert]")) continue;
      out.controls++;
      if ((r.left < -0.5 || r.right > W + 0.5) && !inScroller(el)) {
        const name = (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 30);
        const where = el.closest("[data-testid]")?.getAttribute("data-testid") || "";
        out.offscreen.push(`${el.tagName.toLowerCase()} "${name}" @${where} [${Math.round(r.left)}, ${Math.round(r.right)}]`);
      }
    }
    return out;
  });
}

/**
 * MEH-3993: the holiday shelf fetches only near the viewport, so scroll down
 * until it mounts, then require it on screen before the page is measured.
 */
async function bringHolidayShelfIntoView(page: Page): Promise<void> {
  const shelf = page.getByTestId("home-holiday-shelf");
  await expect(async () => {
    await page.evaluate(() => window.scrollBy(0, 1200));
    await expect(shelf).toBeAttached({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await shelf.scrollIntoViewIfNeeded();
  await expect(shelf).toBeVisible();
}

/**
 * The holiday shelf's businesses, read once, before the page opens. The shelf
 * asks twice, one request after the other, and each used to wait for staging on
 * its own: with staging at 7 s an answer (29/12, several CI runs at once) the
 * page gave up on them and no shelf came. The spec measures the look, not the
 * server's speed.
 */
async function shelfRows(page: Page): Promise<Record<string, unknown>[]> {
  const res = await readList(page.request, "/api/producers?limit=3");
  expect(res.ok(), `GET /producers must respond 2xx, got ${res.status()}`).toBeTruthy();
  return res.json();
}

test.describe("text scale: 200% text without lost controls (MEH-2522)", () => {
  // MEH-3809: this spec enlarges the root font on a loaded page, so the page
  // reflows by design and every reflow is a layout shift with no input. The
  // error checks stay on; CLS is measured by every other spec on these pages.
  test.use({ loadGuard: "errors" });
  for (const path of ROUTES) {
    test(path, async ({ page }, info) => {
      const passes = info.project.use.isMobile
        ? [{ width: 375, height: 812, scale: "200%" }]
        : [
            { width: 768, height: 1024, scale: "150%" },
            { width: 1024, height: 768, scale: "200%" },
          ];
      await page.setViewportSize({ width: passes[0].width, height: passes[0].height });
      // eslint-disable-next-line playwright/no-conditional-in-test -- gated on the route under test (a fixture), not on anything the product renders
      if (path === "/") {
        await page.clock.setFixedTime(HOLIDAY_DAY);
        const rows = await shelfRows(page);
        await page.route("**/api/producers?*", async (route) => {
          const url = new URL(route.request().url());
          if (!url.searchParams.has("q") && !url.searchParams.has("category")) return route.fallback();
          // Every shelf card gets a favorites count: from 5 up the card carries
          // a hidden line for screen readers, which used to widen the page when
          // the card sat off-screen in the shelf (24/12: red only on the runs
          // whose first three businesses included a popular one).
          return route.fulfill({ json: rows.map((row) => ({ ...row, favorites_count: 9 })) });
        });
      }
      await page.goto(path);
      await page.waitForLoadState("domcontentloaded");
      await expect(page.locator("main").first()).toBeVisible({ timeout: 15_000 });
      // eslint-disable-next-line playwright/no-conditional-in-test -- same route gate: only "/" carries the holiday shelf
      if (path === "/") {
        await bringHolidayShelfIntoView(page);
        // The featured business changes from run to run, so whether its line
        // held a long word was luck (22/12: red only on some runs). Every run
        // now measures the line that overflowed, in whichever business shows.
        await page.getByTestId("home-featured-quote").evaluateAll((nodes) => {
          for (const node of nodes) node.textContent = "מתקן משותף, חלק מהמוצרים טבעוניים/צמחוניים.";
        });
      }
      for (const p of passes) {
        const tag = `${p.width}px, ${p.scale} text`;
        await page.setViewportSize({ width: p.width, height: p.height });
        // MEH-3436: on "/" one first attempt read rootPx 16 right after the
        // write — something re-rendered <html> after it and dropped the inline
        // style (unverified which). Re-apply until the root reads the scaled
        // size, then keep asserting it inside the settle loop below so a reset
        // AFTER this point cannot let the layout checks run at 100% and pass.
        const wantPx = 16 * (parseFloat(p.scale) / 100);
        let r!: Probe;
        await expect(async () => {
          await scale(page, p.scale);
          r = await probe(page);
          expect(r.rootPx, `control (${tag}): the root font size scaled`).toBe(wantPx);
        }).toPass({ timeout: SETTLE_MS });
        const planted = await plantHiddenTextInRows(page);
        // eslint-disable-next-line playwright/no-conditional-in-test -- the phone home always has the category row and the shelf
        if (path === "/" && p.width === 375) {
          expect(planted, "control: the home page's sideways rows were found").toBeGreaterThan(1);
        }
        expect(r.controls, `control (${tag}): the probe measured controls`).toBeGreaterThan(3);
        // Settled, not sampled once — see "Settle" in the header. One attempt
        // is two probes STABLE_MS apart: the second must be clean AND equal to
        // the first. Two independent polls would each pass on the first clean
        // sample, so a fit that oscillates (2 → 1 → 2 pills, MEH-2856) passed
        // whenever one sample landed on the clean phase; here a layout still
        // moving between the probes fails the attempt. On timeout the last
        // attempt's error is what prints, and every check in it carries the
        // off-screen list, so a control that never comes back is named.
        await expect(async () => {
          const first = await probe(page);
          // eslint-disable-next-line playwright/no-wait-for-timeout -- two reads STABLE_MS apart inside a retrying expect: the stability check itself
          await page.waitForTimeout(STABLE_MS);
          const second = await probe(page);
          expect(second.rootPx, `control (${tag}): the root font size stayed scaled`).toBe(wantPx);
          expect(second.offscreen, `control outside the viewport width (${tag})`).toEqual([]);
          expect(
            second.overflowX,
            `horizontal page scroll (${tag}, px); off-screen: ${JSON.stringify(second.offscreen)}; reaching past the edge: ${JSON.stringify(second.wide)}`,
          ).toBeLessThanOrEqual(0);
          expect(
            first.offscreen,
            `layout still moving (${tag}): off-screen controls ${STABLE_MS} ms before a clean sample`,
          ).toEqual(second.offscreen);
          expect(
            first.overflowX,
            `layout still moving (${tag}): page scroll (px) ${STABLE_MS} ms before a clean sample; off-screen then: ${JSON.stringify(first.offscreen)}`,
          ).toBe(second.overflowX);
        }).toPass({ timeout: SETTLE_MS });
        // The broad viewport check can pass with an 88px target when it wraps.
        // On the mobile home page keep all four icon-only targets at the
        // design system's 44px touch size without changing text zoom.
        // eslint-disable-next-line playwright/no-conditional-in-test -- fixed route and viewport inputs, not a product branch
        if (path === "/" && p.width === 375) {
          const profileSelector = FOOTER_PROFILES.map(({ url }: { url: string }) =>
            `footer[data-site-footer] a[href=${JSON.stringify(url)}]`,
          ).join(", ");
          const profiles = page.locator(profileSelector);
          await expect(profiles).toHaveCount(4);
          const dimensions = await profiles.evaluateAll((links) => links.map((link) => {
            const { width, height } = link.getBoundingClientRect();
            return [Math.round(width), Math.round(height)];
          }));
          expect(dimensions).toEqual(Array.from({ length: 4 }, () => [44, 44]));
        }
      }
    });
  }

  test("control: the planted words wait for a page whose scripts are late", async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    await page.route(/\/_next\/static\/chunks\/.*\.js/, async (route) => {
      await held;
      await route.fallback();
    });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/producers", { waitUntil: "commit" });
    await expect(page.locator("main h1").first()).toBeVisible();
    const planting = plantHiddenTextInRows(page);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await expect(page.locator("[data-planted]"), "nothing is planted in the server's copy").toHaveCount(0);
    release();
    expect(await planting).toBeGreaterThan(0);
    // Unmarked, it is a last item that is not in React's tree.
    await page.locator("[data-planted]").first().evaluate((el) => el.removeAttribute("data-planted"));
    expect(await plantOnce(page), "a last item React does not own yet is waited for").toBe(NOT_HYDRATED);
    // A mismatch fails this test through the load guard.
    await hydrated(page.locator("main h1").first(), "the page's title");
  });
});

// MEH-3986: a control can stay inside the viewport and still be lost — the
// city banner's «בחרו עיר» stayed beside its text at 200%, squeezed the text to
// one word a line and was painted over it. Nothing went off-screen, so the
// checks above passed. MEH-3080 (11/12) removed that banner; the home page asks
// for a location in one row above the list (HomeLocationControl), and this
// check moved to it. Mobile preview (15/12): on the phone that row is the
// hero's one search bar (the place button, then search and the filter icon); at
// 200% none of them leaves the screen or covers another.
const PLAIN_WEDNESDAY = new Date("2026-11-11T12:00:00+02:00");

test.describe("text scale: the home location control stays readable (MEH-3986, MEH-3080)", () => {
  // Same reason as above (MEH-3809): the root font changes after load by design.
  test.use({ loadGuard: "errors" });

  test("/ location control: at 200% text no button covers the label or the other button", async ({ page }, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gates on the Playwright project (phone vs desktop), which the product cannot move
    test.skip(!info.project.use.isMobile, "the 375px pass is the phone project's");
    await page.clock.setFixedTime(PLAIN_WEDNESDAY);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/");
    const control = page.getByTestId("home-entry-location");
    await expect(control).toBeVisible({ timeout: 20_000 });
    await scale(page, "200%");
    await expect(async () => {
      const r = await page.evaluate(() => {
        const W = document.documentElement.clientWidth;
        const q = (id: string) => document.querySelector(`[data-testid="${id}"]`);
        const place = q("home-entry-location");
        const items = [
          place?.querySelector(":scope > span:not([data-testid])"),
          q("home-search-entry"),
          q("home-hero-filter-button"),
        ].filter(Boolean) as Element[];
        return {
          W,
          rootPx: parseFloat(getComputedStyle(document.documentElement).fontSize),
          boxes: items.map((c) => c.getBoundingClientRect()),
        };
      });
      expect(r.rootPx, "control: the root font size scaled").toBe(32);
      expect(r.boxes, "control: the place label, search and filters were measured").toHaveLength(3);
      for (let i = 0; i < r.boxes.length; i += 1) {
        const a = r.boxes[i];
        expect(a.left, `item ${i} starts inside the viewport`).toBeGreaterThanOrEqual(-0.5);
        expect(a.right, `item ${i} ends inside the viewport`).toBeLessThanOrEqual(r.W + 0.5);
        for (let j = i + 1; j < r.boxes.length; j += 1) {
          const b = r.boxes[j];
          const overlap =
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
          expect(overlap, `items ${i} and ${j} overlap`).toBe(false);
        }
      }
    }).toPass({ timeout: SETTLE_MS });
  });
});
