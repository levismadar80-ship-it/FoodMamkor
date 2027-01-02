/**
 * Module:   88-focus-not-covered
 * Purpose:  Walking a page with the keyboard, the focused control is never
 *           hidden behind a bar that stays on the screen, nor outside the
 *           screen (WCAG 2.4.7 and 2.4.11, MEH-4467). Five pages with Shift+Tab
 *           on every run; every page of ../axe-routes.ts, down and back up, as
 *           a guest and signed in per role, nightly (a seventh a night).
 * Why here: The browser scrolls a focused element only up to the edge of the
 *           window and does not know a header is painted over that edge. axe
 *           reads a page at rest and cannot see it; only pressing the keys can.
 *           Also: a link to a place on a page (`#faq`) lands below the header.
 * Does NOT: check that a focus ring is drawn, or the order of the controls;
 *           open windows (91-keyboard-in-windows), or walk past WALK stops.
 * Control:  the self-tests: a control under a bar is found, a free one is not;
 *           every page must have been walked in its own content, or have
 *           none because what it links to is missing (NO_CONTROLS_WITHOUT);
 *           such a page must still show its text. A list whose only controls
 *           are in its rows may be empty (CONTROLS_IN_ROWS).
 * History:  MEH-4467 (creation; 25/12/2026 every page).
 */
import type { Page } from "@playwright/test";
import { test, expect } from "./_cloudinary-stub";
import { pagesOf } from "../axe-routes";
import { GUEST_PAGES, NOT_TONIGHT, SIGNED_IN_ROLES, expectLoaded, keepRefreshedSession, notProvisioned, openReads, pageTurns, resolvePath, sessionOf } from "./_every-page";
import { hydrated } from "./_hydrated";

const PRESSES = 40;
const ROUTES = ["/", "/producers", "/about", "/terms", "/recommend"];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    // An embedded player that did not load has no storage; the script runs in it too.
    try { localStorage.setItem("cookieConsent", "essential"); } catch { /* not our page */ }
  });
});

type Stop = { name: string; hidden: boolean; inMain: boolean };

/** Press a key once and read where the focus landed: null outside the page's own content. */
async function step(page: Page, key: "Tab" | "Shift+Tab"): Promise<Stop | null> {
  await page.keyboard.press(key);
  return page.evaluate(async () => {
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const pinned = (el: Element | null) => {
      for (let node = el; node; node = node.parentElement) {
        if (/fixed|sticky/.test(getComputedStyle(node).position)) return true;
      }
      return false;
    };
    const el = document.activeElement;
    // The header's own controls are not under anything.
    if (!el || el === document.body || pinned(el)) return null;
    const box = el.getBoundingClientRect();
    const name = (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 40);
    const inMain = Boolean(el.closest("main"));
    // Is the control what a visitor sees this far down it (0 its top, 1 its foot)?
    const seenAt = (part: number) => {
      const y = box.top + 1 + (box.height - 2) * part;
      if (y < 0 || y >= innerHeight) return false;
      const over = document.elementFromPoint(box.left + box.width / 2, y);
      return !over || el.contains(over) || over.contains(el) || !pinned(over);
    };
    // A control cut by the top edge counts as hidden. One over half the window
    // tall (a linked photo, a video, the map itself) cannot always fit between
    // the bars: it is hidden only when no part of it is seen. So is a player:
    // the focus is on a button of its own inside it, which a page cannot read.
    const tall = box.height > innerHeight / 2 || el.matches("video, iframe");
    const hidden = tall ? ![0, 0.25, 0.5, 0.75, 1].some(seenAt) : box.top < 0 || !seenAt(0.5);
    return { name: `${name} (y ${Math.round(box.top)})`, hidden, inMain };
  });
}

async function walk(page: Page, key: "Tab" | "Shift+Tab", presses: number): Promise<Stop[]> {
  const stops: Stop[] = [];
  for (let i = 0; i < presses; i += 1) {
    const stop = await step(page, key);
    if (stop) stops.push(stop);
  }
  return stops;
}

/** «name height» of every marked part of the page. */
const partHeights = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll<HTMLElement>("main [data-testid], main section")].map((el) => `${el.dataset.testid ?? el.id} ${el.offsetHeight}`));

const hiddenNames = (stops: Stop[]) => [...new Set(stops.filter((stop) => stop.hidden).map((stop) => stop.name))];

for (const route of ROUTES) {
  test(`${route}: Shift+Tab never lands under the header`, async ({ page }) => {
    await page.goto(route);
    const last = page.getByRole("contentinfo").getByRole("link").filter({ visible: true }).last();
    await hydrated(last, "last footer link");
    const before = await partHeights(page);
    await last.focus();
    const inPage = await walk(page, "Shift+Tab", PRESSES);
    // Names what moved the page when a control fell off the screen.
    const grew = (await partHeights(page)).filter((part) => !before.includes(part));
    // Without this a walk that never left the header would pass.
    expect(inPage.length, "controls visited in the page").toBeGreaterThan(10);
    expect(hiddenNames(inPage), `focused controls hidden behind a sticky bar (parts that changed height: ${grew.join(", ") || "none"})`).toEqual([]);
  });
}

// Safari scrolls a focused text box only until its typing line shows (nightly run
// 52655393831, /admin/producers/new). In e2e/webkit-core.txt, so Safari tries it before a merge.
test("Tab onto a text box cut by the foot of the screen brings all of it up", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 }); // the night's own: an iPhone 13
  await page.goto("/contact");
  const box = page.getByRole("main").locator("textarea").first();
  await hydrated(box, "the message box");
  const foot = () => box.evaluate((el) => {
    const bar = [...document.querySelectorAll('[data-testid="bottom-nav"]')].find((n) => n.checkVisibility());
    return Math.round(el.getBoundingClientRect().bottom - (bar ? bar.getBoundingClientRect().top : innerHeight));
  });
  await box.focus();
  await page.keyboard.press("Shift+Tab");
  await box.evaluate((el) => scrollBy({ top: el.getBoundingClientRect().top - innerHeight + 49, behavior: "instant" }));
  await expect.poll(foot, "control: the box is cut now").toBeGreaterThan(0);
  await page.keyboard.press("Tab");
  await expect(box).toBeFocused();
  await expect.poll(foot, "the whole box stands above the foot of the screen").toBeLessThanOrEqual(0);
});

// The home walk above failed on Safari only when a row happened to arrive late
// (31/12); here the row always does. Chrome holds the page still by itself, so it is told not to.
test("a part that grows above the footer does not push the link in focus off the screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto("/about");
  await page.addStyleTag({ content: "* { overflow-anchor: none !important; }" });
  const last = page.getByRole("contentinfo").getByRole("link").filter({ visible: true }).last();
  await hydrated(last, "last footer link");
  await last.focus();
  expect(await step(page, "Shift+Tab"), "control: a footer link has the focus, in view").toMatchObject({ hidden: false });
  const focused = page.locator(":focus");
  const grow = () => page.getByRole("main").evaluate((main) => { main.style.paddingTop = `${Number.parseFloat(main.style.paddingTop || "0") + 600}px`; });
  await grow();
  await expect(focused).toBeInViewport({ ratio: 1 });
  // Later than the half second in which a scroll counts as the page's own (run 53262237023:
  // on a slow machine this was so by chance, and the link was lost).
  // eslint-disable-next-line playwright/no-wait-for-timeout -- the passing of time is what is tested, nothing on the page tells it
  await page.waitForTimeout(800);
  // A key that the page ignores: the browser does not count what moves just after one as
  // the page's own jump, and here the test moves it.
  await page.keyboard.press("Shift");
  // The same with a scroll event in the frame of the growth, and one that takes the
  // link away just after it: Safari sent both, and the control was let go.
  await page.getByRole("main").evaluate((main) => {
    main.style.paddingTop = `${Number.parseFloat(main.style.paddingTop) + 600}px`;
    document.dispatchEvent(new Event("scroll"));
    requestAnimationFrame(() => requestAnimationFrame(() => scrollBy({ top: -500, behavior: "instant" })));
  });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))))));
  await expect(focused).toBeInViewport({ ratio: 1 });
  // The same on a phone too busy to draw for over half a second between the two (run 53262237023).
  await page.keyboard.press("Shift");
  await page.getByRole("main").evaluate((main) => {
    main.style.paddingTop = `${Number.parseFloat(main.style.paddingTop) + 600}px`;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const until = performance.now() + 700;
      while (performance.now() < until);
      scrollBy({ top: -500, behavior: "instant" });
    }));
  });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))))));
  await expect(focused).toBeInViewport({ ratio: 1 });
  // Scrolled away on purpose: the page stays where the visitor put it. Playwright
  // has no wheel in a phone's Safari, so the event of one comes before the scroll.
  await page.evaluate(() => {
    document.body.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: -5000 }));
    scrollTo({ top: 0, behavior: "instant" });
  });
  await expect(focused).not.toBeInViewport();
  await grow();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

const WALK = 60;

/** Pages that may hold nothing to stop at while the address beside them is a 404, and why. Otherwise they are held like any other. */
const NO_CONTROLS_WITHOUT: Record<string, string> = {
  // Its one link leads to the business; where that is not in the example data, the page leaves the link out (MEH-4300).
  // The page is cached, so the link can outlive the business: the count is then 0 or more.
  "/stories/[slug]": "/api/producers/by-slug/gindi-farm",
};
const CONTROLS = "a[href], button:enabled, input:enabled, select:enabled, textarea:enabled, summary, [tabindex='0']";
const leastStops = async (page: Page, route: string) =>
  route in NO_CONTROLS_WITHOUT && (await page.request.get(NO_CONTROLS_WITHOUT[route])).status() === 404 ? 0 : 1;
/** Lists whose rows bring the only controls: with nothing in them there is nowhere to stop. */
const CONTROLS_IN_ROWS = ["/admin/audit-log", "/admin/videos", "/admin/whatsapp-failures"];
/** What the walk of a signed-in page must reach: something, unless the page is one of those lists and is empty now. */
const leastOwnStops = async (page: Page, route: string) => {
  if (!CONTROLS_IN_ROWS.includes(route)) return 1;
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 }), "an empty list still shows its page").toBeVisible();
  // The side menu is inside <main> too, but it is pinned, and the walk leaves pinned controls out.
  return Math.min(1, await main.locator(CONTROLS).and(page.locator(":not(aside *)")).filter({ visible: true }).count());
};
const pageTurn = pageTurns();

/** Down the page and back up; the count of stops is kept with the test. */
async function walkBothWays(page: Page, path: string, prepare = async () => {}): Promise<{ stops: number; hidden: string[]; names: string[] }> {
  const reads = openReads(page);
  await page.goto(path);
  await expectLoaded(page, reads, path);
  await prepare();
  const stops = [...(await walk(page, "Tab", WALK)), ...(await walk(page, "Shift+Tab", WALK))];
  test.info().annotations.push({ type: "walked", description: `${stops.length} stops` });
  // Footer links alone would pass on a page whose own content never came.
  const own = stops.filter((stop) => stop.inMain);
  return { stops: own.length, hidden: hiddenNames(stops), names: own.map((stop) => stop.name.replace(/ \(y -?\d+\)$/, "")) };
}

// The control for a walk that may rightly find nothing: the page itself came.
for (const entry of GUEST_PAGES.filter(({ route }) => route in NO_CONTROLS_WITHOUT)) {
  test(`${entry.route}: shows its text, with or without the business it links to`, async ({ page }) => {
    await page.goto(await resolvePath(page, entry));
    await expect(page.getByRole("main").getByRole("heading", { level: 2 }).last()).toBeVisible();
  });

  // The example data may lack the business, so the case with a link is made here.
  test(`self-test: ${entry.route} with a link in its text is walked, and the link is reached`, async ({ page }) => {
    const article = page.getByRole("main").getByRole("article").first();
    const { stops, hidden, names } = await walkBothWays(page, await resolvePath(page, entry), async () => {
      await hydrated(article, "the story"); // before that React may drop what it did not draw
      await article.evaluate((el) => {
        el.append(Object.assign(document.createElement("a"), { href: "/producers", textContent: "synthetic business" }));
      });
    });
    expect(stops, "the walk reached the page's own content").toBeGreaterThan(0);
    expect(names, "the link itself was a stop").toContain("synthetic business");
    expect(hidden).toEqual([]);
  });
}

for (const { bar, hidden } of [
  { bar: "top:0", hidden: 1 },
  { bar: "bottom:0", hidden: 1 },
  { bar: "top:0;display:none", hidden: 0 },
]) {
  test(`self-test: a bar at ${bar} hides ${hidden ? "a control and it is found" : "nothing"}`, async ({ page }) => {
    // eslint-disable-next-line playwright/no-conditional-in-test -- `bar` is this self-test's parameter, not page state
    const ends = bar.startsWith("top") ? "margin-top:0" : "margin-top:calc(100vh - 40px)";
    await page.route("https://walk.test/", (r) => r.fulfill({ contentType: "text/html", body: `<body style="margin:0"><div style="position:fixed;${bar};inset-inline:0;height:60px;background:#fff"></div><main style="${ends};height:40px"><button style="height:20px">pay</button></main></body>` }));
    await page.goto("https://walk.test/");
    const stop = await step(page, "Tab");
    expect(stop?.name, "control: the button was reached").toContain("pay");
    expect(stop?.hidden).toBe(hidden === 1);
  });
}

test.describe("every page: the focused control is on the screen, as a guest", () => {
  test.describe.configure({ timeout: 120_000 });
  for (const entry of GUEST_PAGES.filter((page) => !page.noControls)) {
    const myTurn = pageTurn();

    test(entry.route, entry.details ?? {}, async ({ page }) => {
      // eslint-disable-next-line playwright/no-skipped-test -- gated on the CI event and the date, which the product cannot move
      test.skip(!myTurn(), NOT_TONIGHT);
      const { stops, hidden } = await walkBothWays(page, await resolvePath(page, entry));
      expect(stops, "control: the walk reached the page's own content").toBeGreaterThanOrEqual(await leastStops(page, entry.route));
      expect(hidden, "focused controls that cannot be seen").toEqual([]);
    });
  }
});

for (const role of SIGNED_IN_ROLES) {
  test.describe(`every page: the focused control is on the screen, signed in as ${role}`, () => {
    test.describe.configure({ timeout: 120_000 });
    const missing = notProvisioned(role);
    // eslint-disable-next-line playwright/no-skipped-test -- gated on a fixture file and an env var, which the product cannot move
    test.skip(missing !== null, missing ?? "");
    test.use({ storageState: async ({}, use) => use(missing ? undefined : sessionOf(role)) });
    for (const entry of pagesOf(role)) {
      const myTurn = pageTurn();

      test(entry.route, entry.details ?? {}, async ({ page }) => {
        // eslint-disable-next-line playwright/no-skipped-test -- gated on the CI event and the date, which the product cannot move
        test.skip(!myTurn(), NOT_TONIGHT);
        const { stops, hidden } = await walkBothWays(page, await resolvePath(page, entry));
        expect(stops, "control: the walk reached the page's own content").toBeGreaterThanOrEqual(await leastOwnStops(page, entry.route));
        expect(hidden, "focused controls that cannot be seen").toEqual([]);
        await keepRefreshedSession(page, role);
      });
    }
  });
}

// A form that moves to its first empty field does it with focus(), not a key.
// Safari scrolls a text field by its text cursor and ignores the margin.
test("/recommend: sending with no business name shows that field", async ({ page }) => {
  await page.goto("/recommend");
  const send = page.getByTestId("recommend-form").locator('button[type="submit"]');
  await hydrated(send, "send button");
  await send.click();
  const name = page.locator("#recommend-name");
  await expect(name).toBeFocused();
  await expect.poll(() => name.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + 2));
  }), { message: "the top of the field is not under the header" }).toBe(true);
});

// The other side of the same margin: a bar that is stuck to the top is already
// in view, so focusing a link in it must not scroll the page behind it.
for (const route of ["/", "/producers", "/about"]) {
  test(`${route}: focusing a link in a sticky bar does not move the page`, async ({ page }) => {
    await page.goto(route);
    await hydrated(page.getByRole("contentinfo").getByRole("link").filter({ visible: true }).last(), "last footer link");
    const moved = await page.evaluate(async () => {
      const settle = () => new Promise((done) => setTimeout(done, 150));
      const down = async () => { window.scrollTo({ top: 900, behavior: "instant" }); await settle(); };
      await down();
      const stuck = Array.from(document.querySelectorAll<HTMLElement>("a[href],button,input")).filter((el) => {
        const box = el.getBoundingClientRect();
        if (!box.width || box.top < 0 || box.bottom > 200 || box.left < 0 || box.right > document.documentElement.clientWidth) return false;
        for (let node: Element | null = el; node; node = node.parentElement) {
          const style = getComputedStyle(node);
          if (style.position === "sticky" && style.bottom === "auto") return true;
        }
        return false;
      });
      const jumps: string[] = [];
      for (const el of stuck) {
        await down();
        const before = window.scrollY;
        el.focus();
        await settle();
        if (Math.abs(window.scrollY - before) > 2) jumps.push(`${(el.getAttribute("aria-label") || el.textContent || "").trim()} ${before} -> ${window.scrollY}`);
        el.blur();
      }
      return { count: stuck.length, jumps };
    });
    expect(moved.count, "links in a sticky bar").toBeGreaterThan(0);
    expect(moved.jumps).toEqual([]);
  });
}

// The same edge for a link to a place on the page: the browser puts the target
// at the top of the window, under the header, unless the target keeps room.
// The questions on /about and the list on the home page had none.
for (const route of ["/", "/about", "/help", "/terms"]) {
  test(`${route}: every place a link can point to lands below the header`, async ({ page }) => {
    await page.goto(route);
    await hydrated(page.getByRole("contentinfo").getByRole("link").filter({ visible: true }).last(), "last footer link");
    const found = await page.evaluate(async () => {
      const pinnedOver = (target: Element, over: Element | null) => {
        for (let node = over; node; node = node.parentElement) {
          if (/fixed|sticky/.test(getComputedStyle(node).position)) return !node.contains(target);
        }
        return false;
      };
      const targets = Array.from(document.querySelectorAll("main :is(section, article, details, div, form, h1, h2, h3)[id]"))
        // An empty element is a mount point (home's filter panel, inside the sticky
        // search bar on a desktop), not a place a link leads to.
        .filter((el) => el.getBoundingClientRect().height > 0 && !el.closest("[role=dialog], .leaflet-container"));
      const under: string[] = [];
      for (const el of targets) {
        el.scrollIntoView({ block: "start", behavior: "instant" });
        await new Promise((done) => requestAnimationFrame(done));
        const box = el.getBoundingClientRect();
        const over = document.elementFromPoint(box.left + box.width / 2, Math.max(1, box.top + 2));
        if (box.top < 0 || pinnedOver(el, over)) under.push(`${el.id} (y ${Math.round(box.top)})`);
      }
      return { count: targets.length, under };
    });
    expect(found.count, "places with an id").toBeGreaterThan(0);
    expect(found.under, "places that land under a sticky bar").toEqual([]);
  });
}
