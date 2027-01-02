/**
 * Module:   58-back-keeps-the-list.spec
 * Purpose:  MEH-3987 — Back from a business page shows the list she left, not
 *           a list built again. The list page stays alive while the business
 *           page is open (Next `cacheComponents` + React Activity), so on Back
 *           it is the same DOM: the cards are there on the first frame, at the
 *           same scroll position, and the page height does not move.
 * Does NOT: cover Back after a full reload of the business page: a reload
 *           drops every kept page, and the list is then built again as before.
 *           Nor, in WebKit, a frame it fails to paint (MEH-4161): there it
 *           reads the DOM on each frame only, and Linux WebKit did not show
 *           that bug. It runs in the blocking WebKit core list (MEH-4165).
 *           In Chromium it also reads the pixels during Back (MEH-4167): a
 *           strip of the screen that changes and comes back within 150 ms is
 *           a flash (`_flash-detect.ts`). A band painted on purpose at the end
 *           of the same recording must be found, so a recorder that stopped
 *           early cannot pass as "no flash". The recorder runs from before
 *           the click on the card (MEH-3983), and only a change that starts
 *           after Back is issued counts.
 * Related:  next.config.js (`cacheComponents`), the Next guide
 *           «preserving UI state», flows/15-map-list-sync.spec.ts (MEH-2714,
 *           scroll restore before this change).
 * History:  MEH-3987 (creation). Drafted under MEH-4064 and held back until
 *           the keep-alive change, because before it the desktop run was
 *           intermittently red (the list was remounted on Back). MEH-4165:
 *           added to e2e/webkit-core.txt. MEH-4167: the pixel check above.
 *           MEH-3983: recorder started before the click (a replayed old frame
 *           read as a flash); the header band it then caught is fixed in
 *           components/Header.jsx (MEH-4059: the band no longer depends on
 *           scroll at all). MEH-4363: Back waits until the recorder
 *           holds a frame of the business page. Waiting for its h1 only
 *           (DOM commit) let Back run before that page reached the screen,
 *           and list → business page → list read as a flash (5 of 80 local
 *           runs, CI 04–06/12). 14/12: the tap waits until no next page of
 *           the list is still to load near the card (a page that landed
 *           after Back grew the held page height by 1085px, WebKit).
 */
import { answerWithOneRow } from "./_whats-on-row";
import { test, expect, type Locator, type Page } from "./_cloudinary-stub";
import { installFrame, onDrawnPage, openDrawn } from "./_drawn-page";
import { RUN_FIXTURE_NAME, stableCards, stableCatalog } from "./_stable-catalog";
import { hydrated } from "./_hydrated";
import { backOnOpenSheet } from "./_sheet-back";
import { CHANGED, findFlashes, recordStrips } from "./_flash-detect";
import { readList } from "./_list-read";

type BackFrame = {
  y: number;
  cards: number;
  height: number;
  same: boolean;
  cardTop: number | null;
  /** Wall clock, to line a frame up with a pixel flash. */
  at: number;
  /** What is under five points down the middle of the screen (MEH-2109 diagnostic). */
  under: string;
};

/**
 * MEH-2109: a flash the pixels saw and the DOM checks did not explain was
 * red on CI only (Vercel preview, 3 of 8 runs) and never in 72 local runs, and
 * the artifact could not be read from the sandbox. Each frame now names what
 * is under five points down the middle of the screen, and a flash failure
 * prints the frames around it, so the red run says what flashed.
 */
const UNDER_POINTS = [0.15, 0.3, 0.45, 0.6, 0.75];
/** ProducersClient's IntersectionObserver rootMargin: a sentinel this close loads the next page. */
const SENTINEL_MARGIN = 300;
/** Frames printed either side of a flash. */
const FLASH_CONTEXT_MS = 120;
/** Frames recorded after Back; ~2 s at 60 fps. */
const BACK_FRAMES = 120;
/** MEH-2714's own tolerance for a restored scroll position. */
const SCROLL_TOLERANCE = 120;
/** A kept page has nothing left to load, so what she looks at may not move. */
const STILL_TOLERANCE = 2;
/**
 * Where the page height is held too. Not on the home page: the business she
 * just opened joins «נצפו לאחרונה» below the grid, which is new content, and
 * the card she tapped is still held in place there.
 */
const HEIGHT_HELD = new Set(["/producers"]);
/** Pixel sampling rate, and the longest change that still counts as a flash. */
const FLASH_FPS = 60;
const FLASH_MS = 150;
/** One strip at FLASH_FPS: the control may be found up to one strip early. */
const STRIP_MS = 1000 / FLASH_FPS;
/** The control band covers the top tenth; the flash it gives must stay in the top quarter. */
const CONTROL_BOTTOM = 0.25;
/**
 * The control: a black band over the top tenth for 3 painted frames, counted
 * in frames, not ms (a loaded runner stretches timers), then 6 more frames so
 * the screen is seen back. A string, so the page runs exactly this.
 */
const PAINT_CONTROL_BAND = `new Promise((done) => {
  const b = document.createElement("div");
  b.style.cssText = "position:fixed;inset:0 0 auto 0;height:10vh;background:#000;z-index:2147483647";
  document.body.append(b);
  let n = 0;
  const tick = () => { n += 1; if (n === 3) b.remove(); if (n < 9) requestAnimationFrame(tick); else done(true); };
  requestAnimationFrame(tick);
})`;

/**
 * The recorded frames within FLASH_CONTEXT_MS of each flash, one line per
 * change of what is on screen, as `+ms y=… under`.
 */
function framesAround(frames: BackFrame[], flashAt: number[]): string {
  const lines: string[] = [];
  for (const t of flashAt) {
    let last = "";
    for (const f of frames) {
      if (Math.abs(f.at - t) > FLASH_CONTEXT_MS) continue;
      const row = `y=${f.y} ${f.under}`;
      if (row !== last) lines.push(`${Math.round(f.at - t)}ms ${row}`);
      last = row;
    }
  }
  return lines.join("\n") || "(no recorded frame near the flash)";
}

test.describe("MEH-3987 Back to a list shows the list she left", () => {
  let slugs: string[] = [];

  test.beforeAll(async ({ request }) => {
    const res = await readList(request, "/api/producers");
    expect(res.ok(), `GET /producers must respond 2xx, got ${res.status()}`).toBeTruthy();
    slugs = stableCatalog((await res.json()) as Array<{ id: string; name?: string; slug?: string }>)
      .map((p) => p.slug)
      .filter((s): s is string => !!s);
    expect(slugs.length, "the seeded backend must list businesses").toBeGreaterThan(0);
  });

  for (const [start, grid] of [
    ["/producers", "producers-grid"],
    ["/", "home-producers-grid"],
  ] as const) {
    test(`${start}: Back from a business page`, async ({ page, browserName }) => {
      const gridSel = `[data-testid="${grid}"]`;
      const cardSel = `${gridSel} [data-testid="producer-card"]`;
      await openDrawn(page, start);
      await expect(page.locator(cardSel).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
      // The last stable business in the grid (not another run's temporary one).
      const link = page
        .locator(gridSel)
        .locator(slugs.map((s) => `a[href^="/${s}?"]`).join(", "))
        .filter({ visible: true })
        .last();
      await link.scrollIntoViewIfNeeded();
      // 14/12: the list is done loading before she leaves it. On /producers
      // the last card of a page is within the sentinel's 300px margin, so
      // scrolling to it fetches the next page. A tap while that fetch is out
      // leaves the answer to land on the hidden kept page, and it is drawn
      // after Back: more cards and no 100svh pad below them, the held page
      // height 1085px taller (WebKit core, CI run 49240323461). So: scroll to
      // the last card until the sentinel is out of reach of its margin or
      // gone (no page left), then tap.
      await expect
        .poll(
          async () => {
            await link.scrollIntoViewIfNeeded();
            return page.evaluate((margin) => {
              const el = document.querySelector("[data-has-more]");
              if (!el) return true;
              const r = el.getBoundingClientRect();
              return r.top > innerHeight + margin || r.bottom < -margin;
            }, SENTINEL_MARGIN);
          },
          { message: "the list has no page left to load near the card she taps", timeout: 20_000, intervals: [250] },
        )
        .toBe(true);
      // Armed before the click: what she saw at the moment she left, and a
      // mark on the grid element itself. A list that is built again on Back
      // is a new element and does not carry the mark.
      await page.evaluate(
        ({ gridSel, cardSel }) => {
          document.addEventListener(
            "click",
            (ev) => {
              const el = document.querySelector(gridSel) as (Element & { __meh3987?: boolean }) | null;
              if (el) el.__meh3987 = true;
              const card = (ev.target as Element).closest('[data-testid="producer-card"]') as
                | (Element & { __meh3987card?: boolean })
                | null;
              if (card) card.__meh3987card = true;
              sessionStorage.setItem(
                "__meh3987left",
                JSON.stringify({
                  y: Math.round(scrollY),
                  cards: document.querySelectorAll(cardSel).length,
                  cardTop: card ? Math.round(card.getBoundingClientRect().top) : null,
                }),
              );
            },
            { capture: true, once: true },
          );
        },
        { gridSel, cardSel },
      );
      // MEH-3983: the pixel recorder starts here, before the click, and not
      // just before Back. With video on, a recorder added later is first handed
      // the last frame the video already had, and on a loaded runner the
      // business page's own frames can still be on their way: that old frame of
      // the list, then the business page, then the list again read as a flash
      // of the whole content area (CI 04/12, four runs). Recording the whole
      // round trip keeps every frame in the order it was painted; only changes
      // that start after Back is issued are judged.
      // eslint-disable-next-line playwright/no-conditional-in-test -- gated on the browser, a constant of the project
      const stopPixels = browserName === "chromium" ? await recordStrips(page, FLASH_FPS) : null;
      // MEH-4363: the list as she leaves it, for the gate after the click.
      // eslint-disable-next-line playwright/no-conditional-in-test -- the same browser gate
      const listShot = stopPixels ? await page.screenshot({ type: "jpeg" }) : null;
      const clickAt = Date.now();
      await link.click();
      await page.waitForURL((u) => u.pathname !== start && !u.pathname.endsWith("/producers"));
      await expect(page.locator("h1").filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
      // MEH-4363: the h1 above is in the DOM once React commits, which can be
      // before the business page reaches the screen. Back issued then makes the
      // recording read list → business page for a few frames → list, the shape
      // of a flash (CI 04–06/12, five runs, all on «/»; reproduced locally 5 of
      // 80, the business page's first frame swapped 9 ms after Back). So Back
      // waits until the recorder itself holds a frame of the business page.
      // eslint-disable-next-line playwright/no-conditional-in-test -- the same browser gate
      if (stopPixels && listShot) {
        // The newest recorded frame is unlike the list AND like the screen now.
        // Like the screen alone could be the list still; unlike the list alone
        // could be a card's pressed state or a late image on the list.
        // eslint-disable-next-line playwright/no-conditional-expect -- same browser gate
        await expect
          .poll(
            async () => {
              const d = await stopPixels.newestFrameVs([listShot, await page.screenshot({ type: "jpeg" })], clickAt);
              return !!d && d[0] >= CHANGED && d[1] < CHANGED;
            },
            { message: "the recorder holds a frame of the business page before Back", timeout: 15_000 },
          )
          .toBe(true);
      }
      const before = await page.evaluate(
        () => JSON.parse(sessionStorage.getItem("__meh3987left") || "null") as {
            y: number;
            cards: number;
            cardTop: number | null;
          } | null,
      );
      expect(before, "the click on the card was recorded").not.toBeNull();
      expect(before!.cards, "the list had cards when she left").toBeGreaterThan(0);
      expect(before!.cardTop, "the card she tapped was found").not.toBeNull();

      await page.evaluate(
        ({ gridSel, cardSel, n, points }) => {
          const w = window as unknown as { __meh3987back: BackFrame[] };
          const name = (el: Element | null): string => {
            if (!el) return "-";
            const tid = el.closest("[data-testid]")?.getAttribute("data-testid") ?? el.tagName.toLowerCase();
            const img = el instanceof HTMLImageElement ? `:img${el.complete && el.naturalWidth > 0 ? "" : "(loading)"}` : "";
            const busy = el.closest('[aria-busy="true"], .skeleton-box, .skeleton-pulse') ? ":busy" : "";
            const hidden = el.closest('[hidden], [style*="display: none"]') ? ":hidden" : "";
            return tid + img + busy + hidden;
          };
          w.__meh3987back = [];
          window.addEventListener(
            "popstate",
            () => {
              let i = 0;
              const tick = () => {
                const el = document.querySelector(gridSel) as (Element & { __meh3987?: boolean }) | null;
                const shown = !!el && el.checkVisibility();
                const card = shown
                  ? ([...document.querySelectorAll(cardSel)] as Array<Element & { __meh3987card?: boolean }>).find(
                      (c) => c.__meh3987card === true,
                    )
                  : undefined;
                w.__meh3987back.push({
                  cardTop: card ? Math.round(card.getBoundingClientRect().top) : null,
                  y: Math.round(scrollY),
                  cards: shown ? document.querySelectorAll(cardSel).length : 0,
                  height: document.documentElement.scrollHeight,
                  same: shown && el!.__meh3987 === true,
                  at: Date.now(),
                  under: points
                    .map((f: number) => name(document.elementFromPoint(innerWidth / 2, innerHeight * f)))
                    .join(" | "),
                });
                i += 1;
                if (i < n) requestAnimationFrame(tick);
              };
              requestAnimationFrame(tick);
            },
            { once: true },
          );
        },
        { gridSel, cardSel, n: BACK_FRAMES, points: UNDER_POINTS },
      );
      // MEH-4167: the pixels too, in Chromium (recording since before the click, above).
      const backAt = Date.now();
      await page.goBack();
      await expect
        .poll(() => page.evaluate(() => (window as unknown as { __meh3987back?: BackFrame[] }).__meh3987back?.length ?? -1))
        .toBe(BACK_FRAMES);
      const frames = await page.evaluate(() => (window as unknown as { __meh3987back: BackFrame[] }).__meh3987back);
      // After the Back window, in every browser (harmless where nothing records).
      const controlAt = Date.now();
      await page.evaluate(PAINT_CONTROL_BAND);
      // eslint-disable-next-line playwright/no-conditional-in-test -- the same browser gate
      const pixels = stopPixels ? await stopPixels() : null;

      // Frame 0 can run before React has committed the restored entry; frame 1
      // is the first one the page is held to.
      const settled = frames.slice(1);
      expect(
        settled.every((f) => f.same),
        `the list on screen after Back is the element she left, on every frame (first other: ${
          settled.find((f) => !f.same)?.under ?? "none"
        })`,
      ).toBe(true);
      // A floor, not an equality: other specs add and remove businesses on
      // the same backend, and a kept list may refresh itself.
      expect(Math.min(...settled.map((f) => f.cards)), "cards on every frame after Back").toBeGreaterThan(0);
      expect(Math.abs(settled[0].y - before!.y), "the list is back where she left it").toBeLessThanOrEqual(
        SCROLL_TOLERANCE,
      );
      // The card she tapped: on screen on every frame, and not moving.
      const tops = settled.map((f) => f.cardTop);
      expect(tops.every((t) => t !== null), "the card she tapped is there on every frame").toBe(true);
      const topsKnown = tops as number[];
      expect(Math.max(...topsKnown) - Math.min(...topsKnown), "the card she tapped does not move").toBeLessThanOrEqual(
        STILL_TOLERANCE,
      );
      expect(Math.abs(topsKnown[0] - before!.cardTop!), "the card is where it was when she tapped it").toBeLessThanOrEqual(
        SCROLL_TOLERANCE,
      );
      // eslint-disable-next-line playwright/no-conditional-in-test -- the list of held pages is a constant of this file, not page state
      if (HEIGHT_HELD.has(start)) {
        const heights = settled.map((f) => f.height);
        // eslint-disable-next-line playwright/no-conditional-expect -- same constant gate as the line above
        expect(Math.max(...heights) - Math.min(...heights), "page height after Back").toBeLessThanOrEqual(
          STILL_TOLERANCE,
        );
      }
      // eslint-disable-next-line playwright/no-conditional-in-test -- gated on the browser (above), not on page state
      if (pixels) {
        const flashes = findFlashes(pixels.strips, FLASH_FPS, FLASH_MS);
        const at = (f: { t: number }) => pixels.start + f.t * 1000;
        const duringBack = flashes.filter((f) => at(f) >= backAt && at(f) < controlAt - STRIP_MS);
        // eslint-disable-next-line playwright/no-conditional-expect -- same browser gate
        expect(
          duringBack,
          `no strip of the screen flashes during Back. Frames around it:\n${framesAround(frames, duringBack.map(at))}`,
        ).toEqual([]);
        // eslint-disable-next-line playwright/no-conditional-expect -- same browser gate
        expect(
          flashes.filter((f) => at(f) >= controlAt - STRIP_MS && f.top === 0 && f.bottom <= CONTROL_BOTTOM),
          "the control band painted after Back is found, so the recorder ran to the end",
        ).toHaveLength(1);
      }
    });
  }
});

/** The phone map's way to its list: the view switch, or the link in the message
 *  the sheet shows when nothing matches (which of them depends on the data). */
const mapToList = (page: Page) =>
  page.getByTestId("map-bottom-sheet").getByTestId("list-view-toggle")
    .or(page.getByTestId("map-matching-list").filter({ visible: true })).first();

test("home results stay painted and in place when scrolling back toward the categories", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const shelf = page.getByTestId("home-category-grid");
  const grid = page.getByTestId("home-producers-grid");
  const card = grid.getByTestId("producer-card").first();
  await expect(shelf).toBeVisible();
  await expect(card).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const documentTop = () => card.evaluate((card) => Math.round(card.getBoundingClientRect().top + scrollY));
  const initialY = await documentTop();
  await page.waitForFunction(() => (window as Window & { __revealReady?: boolean }).__revealReady === true);
  expect(Math.abs(await documentTop() - initialY), "hydration must not pull the first card up when the header takes over").toBeLessThanOrEqual(2);
  const result = await page.evaluate(async () => {
    const grid = document.querySelector('[data-testid="home-producers-grid"]')!;
    const shelf = document.querySelector('[data-testid="home-category-grid"]')!;
    const card = grid.querySelector('[data-testid="producer-card"]')!;
    const rail = document.querySelector('[data-home-category-overlay]');
    const seam = shelf.getBoundingClientRect().bottom + scrollY;
    const painted = () => {
      for (let node: Element | null = card; node && node !== grid; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (Number(style.opacity) < 0.99 || style.visibility !== "visible") return false;
      }
      return true;
    };
    const frames = [];
    for (const y of [Math.max(0, seam - 270), seam + 120, seam + 12, Math.max(0, seam - 270)]) {
      scrollTo({ top: y, behavior: "instant" });
      for (let i = 0; i < 6; i++) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        frames.push({
          docY: Math.round(card.getBoundingClientRect().top + scrollY),
          same: card.isConnected && grid.querySelector('[data-testid="producer-card"]') === card,
          painted: painted(),
          rail: rail?.getAttribute("data-shown") ?? null,
          fallbackHeight: document.querySelector('[data-home-filter-fallback]')?.getBoundingClientRect().height ?? null,
        });
      }
    }
    return { frames, compactExpected: !!rail && matchMedia("(max-width: 1023px)").matches, mobile: matchMedia("(max-width: 767px)").matches };
  });
  expect(result.frames.every((frame) => frame.same && frame.painted), "cards never unmount or replay an entrance while scrolling").toBe(true);
  const positions = result.frames.map((frame) => frame.docY);
  expect(result.mobile ? result.frames.every((frame) => !frame.fallbackHeight) : true, "mobile duplicate filter row must be out of flow from the first frame").toBe(true);
  expect(Math.max(...positions) - Math.min(...positions), `compact category switch must not move the card in the document: ${JSON.stringify(result.frames)}`).toBeLessThanOrEqual(2);
  // eslint-disable-next-line playwright/no-conditional-expect, playwright/no-conditional-in-test -- the compact shelf deliberately does not exist on desktop
  if (result.compactExpected) expect(new Set(result.frames.map((frame) => frame.rail))).toEqual(new Set(["true", "false"]));
});

// On /producers, which always has filters. /events has «סינון» only while a
// date can be chosen, so its place rightly closes when staging's events have
// none: the server's rows settled before a stubbed row, and the search moved (27/12).
test("mobile header keeps the same search slot as the filters load", async ({ page }) => {
  const viewport = page.viewportSize();
  // eslint-disable-next-line playwright/no-skipped-test -- this slot is mobile only
  test.skip(!viewport || viewport.width >= 768, "mobile header");
  await page.addInitScript(() => {
    const samples: number[][] = [];
    (window as Window & { __searchSlot?: number[][] }).__searchSlot = samples;
    function sample() {
      const header = document.querySelector('[data-discovery-chrome-route="/producers"]');
      const search = header?.querySelector('[data-testid="header-search-mobile"]');
      const cluster = header?.querySelector('[data-mobile-discovery-cluster]');
      if (search && cluster && getComputedStyle(cluster).borderTopWidth === "1px") {
        const rect = search.getBoundingClientRect();
        samples.push([rect.x, rect.width, Number(Boolean(header?.querySelector('[data-filter-slot-pending]')))]);
      }
      if (samples.length < 300) requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  });
  await page.route(/\/_next\/static\/.+\.js(?:\?|$)/, async (route) => {
    // Leave a painted pre-hydration frame; don't block or fake the real scripts.
    await new Promise((resolve) => setTimeout(resolve, 450));
    await route.continue();
  });
  await page.goto("/producers");
  await expect(page.getByTestId("header-discovery-filters")).toBeVisible();
  const samples = await page.evaluate(() => (window as Window & { __searchSlot?: number[][] }).__searchSlot ?? []);
  expect(samples.some((r) => r[2] === 1), "saw the reserved pre-hydration slot").toBe(true);
  expect(samples.every((r) => Math.abs(r[0] - samples[0][0]) <= 1 && Math.abs(r[1] - samples[0][1]) <= 1)).toBe(true);
  await expect(page.getByTestId("header-search-mobile")).toBeInViewport();
  await page.getByTestId("header-search-mobile").click();
  // The site's own search opens here, not a list's «offer-scoped-search».
  await expect(page.getByTestId("header-search-sheet").getByRole("combobox")).toBeFocused();
});

test("mobile home, directory and map show the same active services above categories", async ({ page }) => {
  const viewport = page.viewportSize();
  // eslint-disable-next-line playwright/no-skipped-test -- these controls are in the mobile shared header
  test.skip(!viewport || viewport.width >= 768, "mobile discovery headers");
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  const surfaces = [
    ["/", "home-active-filter-summary", "home-category-grid", "home-hero-filter-button"],
    ["/producers", "producers-active-refinements", "producers-filter-row", "header-discovery-filters"],
    ["/map", "map-active-filter-tags", "map-service-row", "header-discovery-filters"],
  ];
  let firstLabels: string[] | null = null;
  for (const [path, stripId, rail, filter] of surfaces) {
    await page.goto(`${path}?has_delivery=1&pickup_points=1`);
    const strip = page.getByTestId(stripId).filter({ visible: true });
    const delivery = strip.locator('[data-filter-key="has_delivery"]');
    const pickup = strip.locator('[data-filter-key="pickup_points"]');
    await expect(delivery).toBeVisible();
    await expect(pickup).toBeVisible();
    const labels = [await delivery.locator("span[title]").innerText(), await pickup.locator("span[title]").innerText()];
    // eslint-disable-next-line playwright/no-conditional-expect, playwright/no-conditional-in-test -- home supplies the comparison's canonical pair
    if (firstLabels) expect(labels).toEqual(firstLabels);
    firstLabels ??= labels;
    const after = page.getByTestId(rail).filter({ visible: true }).first();
    await expect(after).toBeVisible();
    expect((await strip.boundingBox())!.y).toBeLessThan((await after.boundingBox())!.y);
    // Home keeps fulfillment in the Area picker, not in its advanced filter
    // dialog. Count only settings the named control actually exposes.
    const badge = page.getByTestId(filter);
    await expect(badge).toHaveAccessibleName("סינון");
    await delivery.click();
    await expect(delivery).toHaveCount(0);
    await expect(pickup).toBeVisible();
    await expect(badge).toHaveAccessibleName("סינון");
  }
});


/** Press home's «show more» until `card` is drawn or the button is gone. */
async function showMoreUntil(page: Page, card: Locator) {
  const more = page.getByTestId("home-results-more").getByRole("button");
  const cards = page.getByTestId("home-producers-grid").getByTestId("producer-card");
  while ((await card.count()) === 0 && (await more.count()) > 0) {
    const drawn = await cards.count();
    await more.click();
    await expect.poll(() => cards.count()).toBeGreaterThan(drawn);
  }
}

test("mobile card keeps its intact description and place across home, business and Back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as Window & { __revealReady?: boolean }).__revealReady === true);
  const grid = page.getByTestId("home-producers-grid");
  await expect(grid.getByTestId("producer-card").first()).toBeVisible();
  const tagged = stableCards(grid).filter({ has: page.locator('[data-testid="card-description"]:visible') }).first();
  // The list changes order every day (MEH-4467), so a card with a description
  // may be past the first page. A two-line name hides the description
  // (globals.css data-gives-way), so the card has to be one that shows it.
  await showMoreUntil(page, tagged);
  await expect(tagged, "a home card must carry its short description").toBeVisible();
  const context = tagged.getByTestId("card-context");
  const description = tagged.getByTestId("card-description");
  await expect(description).toBeVisible();
  await expect(context.getByTestId("location-line")).toBeHidden();
  const published = (await description.innerText()).trim();
  const dimensions = await context.evaluate(el => {
    const row = el.getBoundingClientRect();
    const card = el.closest('[data-testid="producer-card"]')!.getBoundingClientRect();
    return { fits: row.left >= card.left && row.right <= card.right, overflows: el.scrollWidth > el.clientWidth + 1 };
  });
  expect(dimensions.overflows).toBe(false);
  await expect(context.getByTestId("card-place")).toBeVisible();
  expect(published).not.toMatch(/…$/);
  expect(dimensions.fits).toBe(true);
  const heading = tagged.getByRole("heading", { level: 3 });
  const name = await heading.innerText();
  await heading.click();
  const profile = page.getByTestId("producer-header");
  await expect(profile).toBeVisible();
  // The full text is on the business page too: the short description under the
  // name or, for a business without one, its leading product with the products.
  await expect(page.locator("main").getByText(published, { exact: false }).filter({ visible: true }).first()).toBeVisible();
  await page.goBack({ waitUntil: "commit" });
  await expect(tagged.getByRole("heading", { name, exact: true })).toBeVisible();
  await expect(description).toHaveText(published);
});


// On a phone sort lives in «סינון» (MEH-3080, Sapir 15/12); the count, the view
// switch and the map are the line above the cards (MEH-4467, Sapir 28/12).
test("directory keeps the selected category rail pinned as results scroll, sort in «סינון»", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  // Use real card data, but keep a selected-category result set tall even if
  // this environment only has a few businesses in that particular category.
  const catalog = await readList(page.request, "/api/producers?limit=16");
  expect(catalog.ok()).toBe(true);
  const rows = stableCatalog(await catalog.json());
  expect(rows.length).toBeGreaterThanOrEqual(6);
  await page.route(/\/api\/producers\?/, async (route) => {
    if (!new URL(route.request().url()).searchParams.has("category")) return route.continue();
    return route.fulfill({ json: rows, headers: { "x-total-count": String(rows.length) } });
  });
  await page.goto("/producers");
  const chrome = page.locator("[data-chrome-track]");
  const toolbar = page.getByTestId("producers-results-toolbar");
  const mapLink = page.getByTestId("producers-map-link");
  const sort = toolbar.getByTestId("producers-sort");
  const counter = toolbar.getByTestId("producers-results-counter");
  const rail = page.getByTestId("producers-filter-row");
  const category = page.getByTestId("producers-category-row").locator("button[data-roving-chip]").nth(1);
  await hydrated(category, "category chip");
  await expect(category).toBeInViewport();
  await category.click();
  await expect(category).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => new URL(page.url()).searchParams.has("category")).toBe(true);
  const cards = page.getByTestId("producers-grid").getByTestId("producer-card");
  await expect(cards.nth(5)).toBeAttached();

  for (const y of [220, 420]) {
    await page.evaluate(top => scrollTo({ top, behavior: "instant" }), y);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThanOrEqual(y - 1);
    const header = (await chrome.boundingBox())!;
    const categories = (await rail.boundingBox())!;
    expect(categories.y).toBeGreaterThanOrEqual(header.y + header.height - 2);
    expect(categories.y).toBeLessThanOrEqual(header.y + header.height + 24);
    await expect(category).toBeInViewport();
  }
  // The line with the count, «מיון» and the view has scrolled away: the bottom bar has the
  // map, and the floating button is the wide screens'.
  await expect(page.getByTestId("bottom-nav").getByRole("link", { name: "מפה" })).toBeInViewport();
  await expect(mapLink).toBeHidden();
  // «מיון» is in that line, not in «סינון» (Sapir 31/12).
  await expect(sort).not.toBeInViewport();
  await expect(counter).not.toHaveText("");
  await expect(page.getByTestId("header-discovery-filters")).toBeInViewport();
  await page.getByTestId("header-discovery-filters").click();
  const sheet = page.locator("#filter-sheet-panel").filter({ visible: true });
  await expect(sheet.locator('[data-testid*="sort"]')).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: /^הצגת \d+ בתי עסק$/ })).toBeVisible();
});


for (const width of [320, 390]) for (const count of [1, 3]) {
  test(`a short category list keeps the rail pinned to the end of the page (${width}px, ${count} result)`, async ({ page }) => {
    // 15/12: with 1–3 results the rail's containing block (producers/page.jsx)
    // ended under the cards while <main> went on, so the category row slid
    // under the header over an empty page and the map/sort row stayed alone.
    await page.setViewportSize({ width, height: 700 });
    await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
    const catalog = await readList(page.request, "/api/producers?limit=16");
    expect(catalog.ok()).toBe(true);
    const rows = stableCatalog(await catalog.json()).slice(0, count);
    expect(rows).toHaveLength(count);
    await page.route(/\/api\/producers\?/, async (route) => {
      if (!new URL(route.request().url()).searchParams.has("category")) return route.continue();
      return route.fulfill({ json: rows, headers: { "x-total-count": String(rows.length) } });
    });
    await page.goto("/producers");
    const category = page.getByTestId("producers-category-row").locator("button[data-roving-chip]").nth(1);
    // WebKit core 15/12 (#6576 run 49605435059): a click on the server copy,
    // before React took the chip over, changed nothing for 20 s; the retry
    // passed in 4.8 s. Same shape as MEH-4176.
    await hydrated(category, "category chip");
    await expect(category).toBeInViewport();
    await category.click();
    await expect.poll(() => new URL(page.url()).searchParams.has("category")).toBe(true);
    await expect(page.getByTestId("producers-grid").getByTestId("producer-card")).toHaveCount(count);
    const maxY = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    const measured = [];
    for (let y = 0; y <= maxY; y += 65) {
      await page.evaluate(top => scrollTo({ top, behavior: "instant" }), y);
      await expect.poll(() => page.evaluate(() => Math.round(scrollY))).toBe(Math.min(y, maxY));
      measured.push(await page.evaluate(() => {
        const header = document.querySelector("[data-chrome-track]")!.getBoundingClientRect();
        const controls = document.querySelector('[data-testid="producers-sticky-controls"]')!.getBoundingClientRect();
        const main = document.getElementById("main-content")!.getBoundingClientRect();
        return { y: Math.round(scrollY), gap: Math.round(controls.top - header.bottom), mainBelow: Math.round(main.bottom - controls.bottom) };
      }));
    }
    // While page content (not the footer) is still under the rail, the rail is
    // pinned right under the header. The last 32px of <main> are its own
    // bottom padding, where the rail starts leaving with the page.
    // Above its own place in the page (a notice can be the page's first line)
    // the rail has not reached the header yet.
    const restingY = measured[0].gap;
    const slid = measured.filter(m => m.y >= restingY && m.mainBelow > 40 && (m.gap < -2 || m.gap > 24));
    expect(measured.at(-1)!.y, "the page scrolls past the rail's own place").toBeGreaterThan(restingY);
    expect(slid).toEqual([]);
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    await expect(category).toBeInViewport();
    await expect(category).toHaveAttribute("aria-pressed", "true");
  });
}


test("login and registration keep the shared mobile search and flower geometry", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  const sizes = [];
  for (const route of ["/about", "/login", "/register"]) {
    await page.goto(route, { waitUntil: "domcontentloaded" });
    const chrome = page.locator("[data-chrome-track]");
    const flower = chrome.getByTestId("header-home-mobile-symbol");
    await expect(flower).toBeVisible();
    await expect(chrome.getByTestId("header-logo-lockup")).toBeHidden();
    const search = chrome.getByTestId("header-search-mobile");
    await expect(search).toBeVisible();
    sizes.push((await chrome.boundingBox())!.height);
    const before = (await search.boundingBox())!.width;
    await page.evaluate(() => scrollTo({ top: 360, behavior: "instant" }));
    expect((await search.boundingBox())!.width).toBeCloseTo(before, 0);
  }
  expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
});


test("group-buy hero never renders a translation key when home shelf copy changes", async ({ page }) => {
  await page.goto("/group-buys");
  await expect(page.getByRole("heading", { level: 1, name: "קבוצות רכישה", exact: true })).toBeVisible();
  await expect(page.getByText(/home\.whats_on\.eyebrow|nav\.hub_near_home/)).toHaveCount(0);
});

test("a cached home hero cannot hide the mobile header after browser Back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  const grid = page.getByTestId("home-producers-grid");
  const cards = stableCards(grid);
  const compact = page.locator("[data-home-category-overlay]");
  const card = cards.nth(4);
  // The rail shows itself from a frame after the scroll, so a page the browser
  // stopped drawing never shows it. Such a page is opened again; one that draws
  // and still has no rail fails below.
  await onDrawnPage(async () => {
    await openDrawn(page, "/");
    await page.waitForFunction(() => (window as Window & { __revealReady?: boolean }).__revealReady === true);
    await expect(cards.first()).toBeVisible();
    // The demo seed lists more than five businesses, and the phone home has the rail.
    expect(await cards.count(), "the home list must hold at least five cards").toBeGreaterThanOrEqual(5);
    expect(await compact.count(), "the phone home must have the compact category rail").toBeGreaterThan(0);
    await card.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await installFrame(page);
    await page.evaluate(async () => {
      const frame = (window as unknown as { __drawnFrame: () => Promise<void> }).__drawnFrame;
      for (let f = 0; f < 3; f++) await frame();
    });
  });
  // Home's one search docks into the header row (Sapir 15/12).
  const search = page.getByTestId("home-search-entry").filter({ visible: true });
  await expect(search).toBeVisible();
  await expect(compact).toHaveAttribute("data-shown", "true");
  const width = (await search.boundingBox())!.width;

  // Reproduce a hidden Activity tree holding the previous hero state.
  await page.evaluate(() => {
    const hiddenRoute = document.createElement("div");
    hiddenRoute.style.display = "none";
    hiddenRoute.dataset.backChromeFixture = "";
    const oldHero = document.createElement("div");
    oldHero.dataset.homeSearchEntry = "";
    oldHero.dataset.searchInView = "true";
    hiddenRoute.append(oldHero);
    document.body.append(hiddenRoute);
  });
  await expect(search).toBeVisible();
  await card.getByRole("heading").click();
  await expect(page.getByTestId("producer-header")).toBeVisible();
  await page.evaluate(() => {
    window.addEventListener("popstate", () => {
      requestAnimationFrame(() => {
        const chrome = document.querySelector("[data-discovery-chrome-route]");
        const search = [...document.querySelectorAll('[data-testid="home-search-entry"]')].find((el) => el.getClientRects().length > 0);
        document.documentElement.dataset.firstBackChrome = JSON.stringify({
          route: chrome?.getAttribute("data-discovery-chrome-route"),
          width: search?.getBoundingClientRect().width,
        });
      });
    }, { once: true });
  });
  await page.goBack({ waitUntil: "commit" });
  await expect(page.locator('[data-discovery-chrome-route="/"]')).toBeAttached();
  await expect(search).toBeVisible();
  await expect(compact).toHaveAttribute("data-shown", "true");
  expect((await search.boundingBox())!.width).toBeCloseTo(width, 0);
  // A WebKit full-document restore may not retain the listener from the
  // departing document. When SPA history does retain it, also pin frame one.
  const frame = await page.locator("html").getAttribute("data-first-back-chrome");
  // eslint-disable-next-line playwright/no-conditional-expect, playwright/no-conditional-in-test -- a full-document restore is covered by the visible-width assertions above
  if (frame) expect(JSON.parse(frame)).toEqual({ route: "/", width });
});

test("Back closes an open sheet first, then Back and Forward between list and map keep filters", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  await page.goto("/producers?has_delivery=1&pickup_points=1");
  const listFilters = page.getByTestId("producers-active-refinements").filter({ visible: true });
  const mapFilters = page.getByTestId("map-active-filter-tags").filter({ visible: true });
  const delivery = '[data-filter-key="has_delivery"]';
  const pickup = '[data-filter-key="pickup_points"]';
  const chrome = (route: string) => page.locator(`[data-discovery-chrome-route="${route}"]`);
  await expect(listFilters.locator(delivery)).toBeVisible();
  await expect(listFilters.locator(pickup)).toBeVisible();
  // On a phone the way to the map is «מפה» in the bottom bar, which
  // carries the list's filters.
  const navMap = page.getByTestId("bottom-nav").getByRole("link", { name: "מפה" });
  await expect(navMap).toHaveAttribute("href", /has_delivery=1/);
  await expect(navMap).toBeInViewport();
  await navMap.click();
  await expect(chrome("/map")).toBeAttached();
  await expect(mapFilters.locator(delivery)).toBeVisible();
  await expect(mapFilters.locator(pickup)).toBeVisible();
  await expect(page.getByTestId("header-search-mobile")).toBeInViewport();
  await page.getByTestId("header-search-mobile").click();
  await expect(page.getByTestId("header-search-sheet")).toBeVisible();
  // Sapir 22/12: an open sheet owns one history entry, so the phone's Back
  // closes it first and stays on the map; the next Back leaves the map.
  await backOnOpenSheet(page);
  await expect(page.getByTestId("header-search-sheet")).toBeHidden();
  await expect(chrome("/map")).toBeAttached();
  await page.goBack({ waitUntil: "commit" });
  await expect(chrome("/producers")).toBeAttached();
  await expect(page.getByTestId("header-search-sheet")).toBeHidden();
  await expect(listFilters.locator(delivery)).toBeVisible();
  await expect(listFilters.locator(pickup)).toBeVisible();
  await page.goForward({ waitUntil: "commit" });
  await expect(chrome("/map")).toBeAttached();
  await expect(page.getByTestId("header-search-sheet")).toBeHidden();
  await expect(mapFilters.locator(delivery)).toBeVisible();
  await expect(mapFilters.locator(pickup)).toBeVisible();

  // The map and filter dialog both lock the same root scroll container.
  await expect(page.getByTestId("header-discovery-filters")).toBeInViewport();
  await page.getByTestId("header-discovery-filters").click();
  const apply = page.getByTestId("filter-sheet-apply-footer").filter({ visible: true });
  await expect(apply).toBeVisible();
  await backOnOpenSheet(page);
  await expect(apply).toBeHidden();
  await expect(chrome("/map")).toBeAttached();
  await page.goBack({ waitUntil: "commit" });
  await expect(chrome("/producers")).toBeAttached();
  await expect(apply).toBeHidden();
  await expect.poll(() => page.evaluate(() => ({
    root: document.documentElement.style.overflow,
    body: document.body.style.overflow,
  }))).not.toEqual(expect.objectContaining({ root: "hidden" }));
  expect(await page.evaluate(() => document.body.style.overflow)).not.toBe("hidden");
  await expect(listFilters.locator(delivery)).toBeVisible();
  await expect(listFilters.locator(pickup)).toBeVisible();
  await page.goForward({ waitUntil: "commit" });
  await expect(chrome("/map")).toBeAttached();
  await expect(apply).toBeHidden();
  await expect(mapFilters.locator(delivery)).toBeVisible();
  await expect(mapFilters.locator(pickup)).toBeVisible();
});


test("mobile business controls do not peek out of the sticky header on scroll or return", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  await page.goto("/producers");
  // A business with a photo has the gallery controls this test is about.
  const card = stableCards(page.getByTestId("producers-grid")).filter({ has: page.locator("[data-card-photo]") }).first();
  await expect(card).toBeVisible();
  await card.getByRole("heading").click();
  await expect(page.getByTestId("producer-detail-root")).toBeVisible();
  const actions = page.locator("[data-gallery-actions]").first();
  await expect(actions, "a business with photos has gallery controls").toHaveCount(1);
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await expect(actions).not.toHaveAttribute("data-chrome-clipped", "");
  await actions.evaluate(el => {
    const header = document.querySelector("[data-chrome-track]")!;
    const top = el.getBoundingClientRect().top + scrollY;
    scrollTo({ top: top - header.getBoundingClientRect().bottom + 7, behavior: "instant" });
  });
  await expect(actions).toHaveAttribute("data-chrome-clipped", "");
  await expect(actions).toBeHidden();
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await expect(actions).toBeVisible();
  const search = page.getByTestId("header-search-mobile");
  await expect(search).toHaveText(/^חיפוש$/);
  // Every listed business is approved, and an approved page supplies the
  // assistant and the scoped search (ProducerSections finderEnabled).
  await expect(page.getByTestId("header-business-assistant").filter({ visible: true })).toHaveCount(1);
  await expect(search).toBeInViewport();
  await search.click();
  await expect(page.getByTestId("business-find-scope")).toHaveText(/^חיפוש אצל .+/);
  await page.getByTestId("header-search-sheet-close").click();
});

test("opening the full map from the home preview restores the map section on Back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const mini = page.getByTestId("home-minimap").filter({ visible: true });
  const fullMap = page.getByTestId("map-mobile-shell").filter({ visible: true });
  const previewMap = mini.locator(".leaflet-container");
  const link = mini.getByRole("link", { name: /פתחו מפה מלאה/ });
  await link.scrollIntoViewIfNeeded();
  await expect(previewMap).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const initialHeight = (await previewMap.boundingBox())!.height;
  // Capture where the user actually clicked, after the browser’s focus or
  // Playwright’s automatic scroll-to-target can move the viewport.
  await link.evaluate(el => el.addEventListener("click", () => {
    sessionStorage.setItem("qa-minimap-exit-y", String(scrollY));
  }, { once: true, capture: true }));
  await link.click();
  const initialY = await page.evaluate(() => Number(sessionStorage.getItem("qa-minimap-exit-y")));
  expect(initialY).toBeGreaterThan(0);
  await expect(page).toHaveURL(/\/map(?:\?|$)/);
  await expect(fullMap).toBeVisible();
  await page.goBack({ waitUntil: "commit" });
  await expect(page.locator('[data-discovery-chrome-route="/"]')).toBeAttached();
  await expect(previewMap).toBeVisible();
  await expect(previewMap.locator(".leaflet-marker-icon").first()).toBeVisible();
  await expect.poll(async () => Math.abs(await page.evaluate(() => scrollY) - initialY)).toBeLessThan(8);
  expect((await previewMap.boundingBox())!.height).toBe(initialHeight);
  expect(await page.evaluate(() => document.body.style.overflow)).not.toBe("hidden");
  await page.goForward({ waitUntil: "commit" });
  await expect(fullMap).toBeVisible();
});

test("group-buy navigation restores the listing header and usable help on Back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  await page.goto("/group-buys", { waitUntil: "domcontentloaded" });
  const help = page.getByTestId("hub-faq-link-list").filter({ visible: true });
  const search = page.getByTestId("header-search-mobile");
  await expect(help).toHaveText("איך זה עובד?");
  await expect(search).toBeVisible();
  const width = (await search.boundingBox())!.width;
  await page.locator("[data-chrome-track] nav a").filter({ visible: true }).first().click();
  await expect(page.locator('[data-discovery-chrome-route="/"]')).toBeAttached();
  await page.goBack({ waitUntil: "commit" });
  await expect(page.locator('[data-discovery-chrome-route="/group-buys"]')).toBeAttached();
  await expect(help).toBeVisible();
  await expect(help).toHaveAttribute("href", /\/group-buys#/);
  expect((await search.boundingBox())!.width).toBeCloseTo(width, 0);
});

test("opening the second experience restores that card and the correct header on Back", async ({ page }) => {
  // The staging demo seed has three public, dated experiences. Do not test the
  // first card as a fallback: this covers the second card’s route and position.
  await page.setViewportSize({ width: 390, height: 760 });
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  await page.goto("/experiences", { waitUntil: "domcontentloaded" });
  const rows = page.locator('main a[href^="/experiences/"]').filter({
    has: page.getByRole("heading", { level: 3 }),
    visible: true,
  });
  const second = rows.nth(1);
  await expect(second).toBeVisible();
  const href = (await second.getAttribute("href"))!;
  const title = await second.getByRole("heading", { level: 3 }).innerText();
  await second.scrollIntoViewIfNeeded();
  await second.evaluate(el => el.addEventListener("click", () => {
    sessionStorage.setItem("qa-experience-exit-y", String(scrollY));
  }, { once: true, capture: true }));
  await second.click();
  await expect(page.getByTestId("experience-detail")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(href);
  const y = await page.evaluate(() => Number(sessionStorage.getItem("qa-experience-exit-y")));
  await page.goBack({ waitUntil: "commit" });
  await expect(page.locator('[data-discovery-chrome-route="/experiences"]')).toBeAttached();
  await expect(second).toHaveAttribute("href", href);
  await expect(second.getByRole("heading", { level: 3 })).toHaveText(title);
  await expect.poll(async () => Math.abs(await page.evaluate(() => scrollY) - y)).toBeLessThan(8);
  await page.goForward({ waitUntil: "commit" });
  await expect(page.getByTestId("experience-detail")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(href);
});

test("home Back works independently for each side of the second card row", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as Window & { __revealReady?: boolean }).__revealReady === true);
  const cards = page.getByTestId("home-producers-grid").filter({ visible: true }).getByTestId("producer-card");
  await expect(cards.nth(3)).toBeVisible();
  // Both sides of one row: the second row, or the next one when a business of
  // another run (deleted by the time it is tapped) stands in it.
  const names = await cards.getByRole("heading", { level: 3 }).allInnerTexts();
  const row = [2, 4, 6].find((i) => names.slice(i, i + 2).every((n) => !RUN_FIXTURE_NAME.test(n)));
  expect(row, "a card row without another run's temporary business").toBeDefined();
  for (const index of [row!, row! + 1]) {
    const card = cards.nth(index);
    const heading = card.getByRole("heading", { level: 3 });
    await expect(heading).toBeVisible();
    const name = await heading.innerText();
    await heading.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    const band = page.getByTestId("home-search-entry").filter({ visible: true });
    await expect(band).toBeVisible();
    const width = (await band.boundingBox())!.width;
    const start = await card.boundingBox();
    expect(start).not.toBeNull();
    // VISTA-inspired evidence: the visual reference and the interaction
    // contract are separate. Never accept a new design baseline automatically.
    await testInfo.attach(`card-${index + 1}-reference-before`, {
      body: await page.screenshot({ animations: "disabled" }), contentType: "image/png",
    });
    await heading.click();
    await expect(page.getByTestId("producer-detail-root").filter({ visible: true })).toBeVisible();
    await page.goBack({ waitUntil: "commit" });
    await expect(page.locator('[data-discovery-chrome-route="/"]')).toBeAttached();
    await expect(heading).toHaveText(name);
    await testInfo.attach(`card-${index + 1}-observed-after`, {
      body: await page.screenshot({ animations: "disabled" }), contentType: "image/png",
    });
    await expect.poll(async () => Math.abs((await card.boundingBox())!.y - start!.y)).toBeLessThan(8);
    await expect(card.getByTestId("producer-card-media")).toBeVisible();
    expect((await band.boundingBox())!.width).toBeCloseTo(width, 0);
  }
});

test("home keeps a place control in compact chrome and ends the category rail at the map", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as Window & { __revealReady?: boolean }).__revealReady === true);
  // MEH-3080: with no mode chosen the row names none (the dialog does).
  await expect(page.getByTestId("home-entry-location")).toBeVisible();
  await expect(page.getByTestId("home-entry-fulfillment-summary")).toHaveCount(0);
  const compactPlace = page.getByTestId("home-entry-location");
  const cards = page.getByTestId("home-producers-grid").getByTestId("producer-card");
  await cards.nth(4).evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await expect(compactPlace).toBeVisible();
  const categories = page.locator("[data-home-category-overlay]");
  await expect(categories).toHaveAttribute("data-shown", "true");
  const y = await page.evaluate(() => scrollY);
  await expect(compactPlace).toBeInViewport();
  await compactPlace.click();
  await expect(page.getByTestId("home-dialog-fulfillment")).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "איך מקבלים?" })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("home-dialog-fulfillment")).toHaveCount(0);
  await expect(compactPlace).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(y);
  await page.getByTestId("home-minimap").evaluate(el => el.scrollIntoView({ block: "start", behavior: "instant" }));
  await expect(categories).toHaveAttribute("data-shown", "false");
});

test("phone home: «כל הקטגוריות» ends the category shelf and the map is only the header's (Sapir 15/12, 27/12)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  await page.goto("/?verified=1&site_orders=1", { waitUntil: "domcontentloaded" });
  const shelf = page.getByTestId("home-category-shelf");
  const all = shelf.getByTestId("home-all-categories-tile");
  await expect(all).toBeAttached();
  // The last child of the shelf, one row with the photo tiles.
  expect(await shelf.evaluate((el) => el.lastElementChild?.getAttribute("data-testid"))).toBe("home-all-categories-tile");
  await expect(page.getByTestId("home-category-actions")).toBeHidden();
  await expect(page.getByTestId("home-map-link-inline")).toHaveCount(0);
  // «מפה» in the bottom bar keeps the filters the page shows.
  const navMap = page.getByTestId("bottom-nav").getByRole("link", { name: "מפה" });
  await expect.poll(async () => new URL((await navMap.getAttribute("href"))!, page.url()).searchParams.get("site_orders")).toBe("1");
  const order = page.getByTestId("home-active-filter-site_orders");
  const orderVisual = order.getByTestId("home-active-filter-site_orders-visual");
  await expect(orderVisual).toBeVisible();
  expect((await order.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.waitForFunction(() => (window as Window & { __revealReady?: boolean }).__revealReady === true);
  await all.scrollIntoViewIfNeeded();
  expect((await all.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await all.click();
  await expect(page.getByTestId("home-category-directory")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(all).toBeFocused();
});

// MEH-4821: four whole tiles filled a 375px phone, so nothing said the row goes on.
test("phone home: the category shelf ends in a tile cut at the edge", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const shelf = page.getByTestId("home-category-shelf");
  for (const width of [375, 390, 430]) {
    await page.setViewportSize({ width, height: 812 });
    // How much of each tile is on screen, from the first to the last.
    const shown = () => shelf.evaluate((el) => {
      const row = el.getBoundingClientRect();
      return [...el.children].map((tile) => {
        const t = tile.getBoundingClientRect();
        return Math.max(0, Math.min(t.right, row.right) - Math.max(t.left, row.left)) / t.width;
      });
    });
    await expect.poll(async () => (await shown()).filter((part) => part > 0.99).length, `whole tiles at ${width}`).toBe(4);
    const cut = (await shown())[4];
    expect(cut, `the fifth tile at ${width}`).toBeGreaterThan(0.4);
    expect(cut, `the fifth tile at ${width}`).toBeLessThan(0.7);
    // The narrower tile must not push the cards down: a name stays on one line.
    const names = await shelf.getByTestId("home-category-caption").evaluateAll((els) => els.map((el) => {
      const text = document.createRange();
      text.selectNodeContents(el);
      return Math.round(text.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight));
    }));
    expect(names, `lines per name at ${width}`).toEqual(names.map(() => 1));
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `page overflow at ${width}`).toBeLessThanOrEqual(0);
  }
});

test("home and sticky location open the same single fulfillment picker", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as Window & { __revealReady?: boolean }).__revealReady === true);
  const entry = page.getByTestId("home-entry-location");
  const picker = page.getByRole("radiogroup", { name: "איך מקבלים?" });
  await expect(entry.locator("select, input")).toHaveCount(0);
  await expect(picker).toHaveCount(0);
  await entry.click();
  await expect(picker).toHaveCount(1);
  await expect(picker.getByRole("radio")).toHaveCount(3);
  await picker.getByText("איסוף עצמי בלבד", { exact: true }).click();
  await expect(picker.getByRole("radio", { name: "איסוף עצמי בלבד" })).toBeChecked();
  await expect.poll(() => new URL(page.url()).searchParams.get("pickup_points")).toBe("1");
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  await page.getByTestId("home-category-grid").evaluate(el => scrollTo({ top: el.getBoundingClientRect().bottom + scrollY + 130, behavior: "instant" }));
  // The bar's place button shows only once the hero has reported it left the
  // view (a frame or more after the scroll). Clicked before that, Playwright
  // retries with a forced scrollIntoView({ block: "end" }) on this sticky
  // button, which scrolls the page back to the top: the hero returns, the
  // button hides again and the click times out (CI burn-in, 18/12).
  const place = page.getByTestId("home-entry-location");
  await expect(place).toBeVisible();
  const y = await page.evaluate(() => scrollY);
  await expect(place).toBeInViewport();
  await place.click();
  await expect(picker).toHaveCount(1);
  await expect(picker.getByRole("radio", { name: "איסוף עצמי בלבד" })).toBeChecked();
  expect(await page.evaluate(() => scrollY)).toBe(y);
});

test("typing a search in the directory keeps it through category and map changes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  const query = () => new URL(page.url()).searchParams;
  const header = page.getByTestId("header-search-mobile");
  const sheet = page.getByTestId("header-search-sheet");
  const keyword = "לחם מחמצת";
  const mapKeyword = "מאפים";
  await page.goto("/producers");
  await expect(header).toBeInViewport();
  await header.click();
  await sheet.getByRole("combobox").fill(keyword);
  await sheet.getByTestId("hero-search-submit").click();
  await expect.poll(() => query().get("q")).toBe(keyword);
  await expect(header).toContainText(keyword);
  const category = page.getByTestId("producers-category-row").locator("button[data-roving-chip]").nth(1);
  await hydrated(category, "category chip");
  await expect(category).toBeInViewport();
  await category.click();
  await expect.poll(() => query().has("category")).toBe(true);
  expect(query().get("q")).toBe(keyword);
  const navMap = page.getByTestId("bottom-nav").getByRole("link", { name: "מפה" });
  await expect(navMap).toHaveAttribute("href", /\/map\?/);
  await expect(navMap).toBeInViewport();
  await navMap.click();
  await expect(page.locator('[data-discovery-chrome-route="/map"]')).toBeAttached();
  await expect(header).toContainText(keyword);
  await expect(header).toBeInViewport();
  await header.click();
  const field = sheet.getByRole("combobox");
  await expect(field).toHaveValue(keyword);
  await field.fill(mapKeyword);
  await sheet.getByTestId("hero-search-submit").click();
  await expect(sheet).toHaveCount(0);
  await expect.poll(() => query().get("q")).toBe(mapKeyword);
  await expect(page.locator('[data-discovery-chrome-route="/map"]')).toBeAttached();
  await page.goBack({ waitUntil: "commit" });
  await expect(page.locator('[data-discovery-chrome-route="/producers"]')).toBeAttached();
  await expect(header).toContainText(keyword);
  await page.goForward({ waitUntil: "commit" });
  await expect(page.locator('[data-discovery-chrome-route="/map"]')).toBeAttached();
  await expect(header).toContainText(mapKeyword);
  await mapToList(page).click();
  // No business matches both, so once the list answers the empty state takes the
  // strip's place and carries the same removable tag. The strip's own test id is
  // on screen only until then: waiting for it failed 2 runs of 20.
  await expect(page.locator('[data-discovery-chrome-route="/producers"]')).toBeAttached();
  await expect(page.getByRole("button", { name: `הסירו סינון ${mapKeyword}` })).toBeVisible();
});

// Same filters and browser session; compare the shared control, not map pins,
// cards, home photography or other content that is intentionally different.
for (const width of [320, 390]) {
  test(`mobile discovery contract: filter chips match on home, list and map at ${width}px`, async ({ page }, testInfo) => {
    test.setTimeout(75_000);
    await page.setViewportSize({ width, height: 760 });
    await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
    const surfaces = [
      { path: "/", strip: "home-active-filter-summary" },
      { path: "/producers", strip: "producers-active-refinements" },
      { path: "/map", strip: "map-active-filter-tags" },
    ];
    const measures: unknown[] = [];
    for (const { path, strip } of surfaces) {
      await test.step(path, async () => {
        await page.goto(`${path}?has_delivery=1&pickup_points=1`, { waitUntil: "domcontentloaded" });
        const row = page.getByTestId(strip).filter({ visible: true });
        const pills = row.locator('[data-filter-key="has_delivery"], [data-filter-key="pickup_points"]');
        await expect(pills).toHaveCount(2);
        await expect(pills.first()).toBeVisible();
        await expect(pills.last()).toBeVisible();
        await testInfo.attach(`service-chips-${path === "/" ? "home" : path.slice(1)}-${width}`, {
          body: await row.screenshot({ animations: "disabled" }), contentType: "image/png",
        });
        const chips = await pills.evaluateAll(buttons => buttons.map(button => {
          const visual = button.querySelector('[data-testid$="-visual"]') ?? button;
          const label = button.querySelector("span[title]")!;
          const box = button.getBoundingClientRect();
          const visualBox = visual.getBoundingClientRect();
          const style = getComputedStyle(visual);
          return {
            key: button.getAttribute("data-filter-key"),
            label: label.textContent?.trim(),
            accessible: button.getAttribute("aria-label"),
            hitHeight: Math.round(box.height),
            visualHeight: Math.round(visualBox.height),
            surface: style.backgroundColor,
            border: style.borderTopWidth,
            radius: style.borderTopLeftRadius,
            fits: box.left >= -1 && box.right <= document.documentElement.clientWidth + 1,
          };
        }));
        for (const chip of chips) {
          expect(chip.fits).toBe(true);
          expect(chip.hitHeight).toBeGreaterThanOrEqual(44);
        }
        measures.push(chips);
        await row.locator('[data-filter-key="has_delivery"]').click();
        await expect(row.locator('[data-filter-key="has_delivery"]')).toHaveCount(0);
        await expect(row.locator('[data-filter-key="pickup_points"]')).toBeVisible();
        await expect.poll(() => new URL(page.url()).searchParams.has("has_delivery") || new URL(page.url()).searchParams.has("delivery")).toBe(false);
      });
    }
    expect(measures[1], "directory pills should match home").toEqual(measures[0]);
    expect(measures[2], "map pills should match home").toEqual(measures[0]);
  });
}

test("public route headers share one usable search control at phone widths", async ({ page }) => {
  test.setTimeout(75_000);
  await page.setViewportSize({ width: 390, height: 760 });
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  const widths: number[] = [];
  // Compare full clusters: the city slot is part of the cluster on discovery routes.
  for (const path of ["/producers", "/map", "/events", "/group-buys", "/login"]) {
    await test.step(path, async () => {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await expect(page.locator(`[data-discovery-chrome-route="${path}"]`)).toBeAttached();
      const mobile = page.getByTestId("header-search-mobile").filter({ visible: true });
      await expect(mobile).toHaveCount(1);
      await expect(mobile).toHaveAttribute("aria-haspopup", "dialog");
      await expect.poll(async () => Math.round((await mobile.boundingBox())?.height ?? 0)).toBeGreaterThanOrEqual(44);
      const box = (await mobile.boundingBox())!;
      widths.push((await page.locator("[data-mobile-discovery-cluster]").filter({ visible: true }).boundingBox())!.width);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(391);
      // A click before hydration is dropped (the button is server HTML until then).
      await page.waitForFunction(() => (window as Window & { __revealReady?: boolean }).__revealReady === true);
      await expect(mobile).toBeInViewport();
      await mobile.click();
      const sheet = page.getByTestId("header-search-sheet");
      await expect(sheet).toHaveCount(1);
      await expect(sheet).toBeVisible();
      // The sheet starts listening for Escape in the effect that moves focus
      // into it, a moment after it is visible (WebKit lost the key in run
      // 51167499749).
      await expect(sheet.locator("[data-autofocus]")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(sheet).toHaveCount(0);
    });
  }
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
});

test("the mobile Area dialog asks only for the city on the list and map, with category and pickup preserved from the bottom bar", async ({ page }) => {
  test.setTimeout(75_000);
  await page.setViewportSize({ width: 390, height: 760 });
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  await page.goto("/producers", { waitUntil: "domcontentloaded" });
  const params = () => new URL(page.url()).searchParams;
  const area = page.getByTestId("header-discovery-location");
  const picker = page.getByTestId("home-dialog-fulfillment");
  const dialog = page.getByRole("dialog", { name: "בחירת עיר" });
  const advanced = page.getByTestId("header-discovery-filters");
  const category = page.getByTestId("producers-category-row").locator("button[data-roving-chip]").nth(1);
  await hydrated(category, "category chip");
  await expect(category).toBeInViewport();
  await category.click();
  await expect.poll(() => params().has("category")).toBe(true);
  const categories = params().getAll("category");
  await expect(area).toBeInViewport();
  await area.click();
  await expect(dialog).toBeVisible();
  await expect(picker).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.getByTestId("producers-promoted-chip-pickup_points").click();
  await expect.poll(() => params().get("pickup_points")).toBe("1");
  await expect(advanced).toBeInViewport();
  await advanced.click();
  const filter = page.locator("#filter-sheet-panel").filter({ visible: true });
  await expect(filter).toBeVisible();
  await expect(filter.locator("input#producers-filter-city, [data-testid='chip-pickup_points']")).toHaveCount(0);
  await page.keyboard.press("Escape");
  const tab = page.getByTestId("bottom-nav").getByRole("link", { name: "מפה" });
  await expect(tab).toHaveAttribute("href", /\/map\?/);
  await expect(tab).toBeInViewport();
  await tab.click();
  await expect.poll(() => new URL(page.url()).pathname).toBe("/map");
  await expect.poll(() => params().getAll("category")).toEqual(categories);
  await expect.poll(() => params().get("pickup_points")).toBe("1");
  await expect(page.getByTestId("map-service-row").getByText("הכול", { exact: true })).toBeVisible();
  await expect(area).toBeInViewport();
  await area.click();
  await expect(dialog).toBeVisible();
  await expect(picker).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(advanced).toBeInViewport();
  await advanced.click();
  await expect(filter).toBeVisible();
  await expect(filter.locator("input#map-city-search-mobile, [data-testid='chip-pickup_points']")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await mapToList(page).click();
  await expect.poll(() => params().getAll("category")).toEqual(categories);
  await expect.poll(() => params().get("pickup_points")).toBe("1");
});

test("map area action appears after zoom, keeps the keyword, and cannot replace delivery scope", async ({ page }) => {
  test.setTimeout(75_000);
  await page.setViewportSize({ width: 390, height: 760 });
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  const keyword = "לחם";
  const shell = page.getByTestId("map-mobile-shell");
  const areaAction = shell.getByTestId("map-search-this-area");
  const zoom = shell.getByRole("button", { name: "Zoom in", exact: true });
  const scope = { q: keyword, category: "101", pickup_points: "1" };
  await page.goto(`/map?${new URLSearchParams(scope)}`);
  await expect(zoom).toBeVisible();
  await expect(areaAction).toHaveCount(0);
  // Each zoom has ended once the map saved its new level. The animation class
  // appears a frame after the click, so «no class» also holds before the zoom
  // starts, and a search tapped then is followed by the zoom's own move, which
  // rightly offers the area again.
  const savedZoom = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("map_view_state") || "null")?.zoom ?? 0);
  for (let i = 0; i < 4; i++) {
    const before = await savedZoom();
    await zoom.click();
    await expect.poll(savedZoom).toBeGreaterThan(before);
  }
  await expect(areaAction).toHaveText("חפשו באזור זה");
  await expect(areaAction.locator("svg")).toHaveCount(0);
  const geo = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return url.pathname === "/api/producers" && url.searchParams.has("radius_km");
  });
  await areaAction.click();
  const result = new URL((await geo).url()).searchParams;
  expect(result.get("q")).toBe(keyword);
  expect(result.get("category")).toBe("101");
  expect(result.get("pickup_points")).toBe("true");
  await expect(areaAction).toHaveCount(0);

  const delivery = new URLSearchParams({ q: keyword, city: "חיפה", city_intent: "delivery", has_delivery: "1" });
  await page.goto(`/map?${delivery}`);
  await expect(zoom).toBeVisible();
  await zoom.click();
  await expect(shell.locator(".leaflet-zoom-anim")).toHaveCount(0);
  await expect(areaAction).toHaveCount(0);
  await expect(page.getByTestId("header-discovery-location")).toContainText("חיפה");
  expect(new URL(page.url()).searchParams.get("city")).toBe("חיפה");
});


// Sapir 15/12 (decision card): on desktop the map is a pill floating at the
// bottom centre, still in view after the list scrolls (Baymard: a map link in
// the sort row goes unseen). Phones keep the map beside the search only.
test("desktop: «מפה» floats at the bottom centre and stays in view while the list scrolls", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  await page.goto("/producers");
  const mapLink = page.getByTestId("producers-map-link");
  await expect(mapLink).toBeVisible();
  await expect(page.getByTestId("producers-results-toolbar").getByTestId("producers-map-link")).toHaveCount(0);
  for (const y of [0, 1200]) {
    await page.evaluate(top => scrollTo({ top, behavior: "instant" }), y);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThanOrEqual(y - 1);
    const box = await mapLink.boundingBox();
    expect(box).not.toBeNull();
    expect(Math.abs(box!.x + box!.width / 2 - 640)).toBeLessThan(4);
    expect(box!.y + box!.height).toBeLessThanOrEqual(800);
    expect(box!.y + box!.height).toBeGreaterThan(800 - 60);
  }
  await expect(mapLink).toHaveAttribute("href", /^\/(he\/)?map/);
});
