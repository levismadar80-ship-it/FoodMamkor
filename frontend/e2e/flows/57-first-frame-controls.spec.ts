import { test, expect } from "./_cloudinary-stub";
import { SITEMAP_STATIC_PAGES } from "../../lib/sitemap-static.js";
import { stableCatalog } from "./_stable-catalog";

/**
 * MEH-4064 — the controls a page opens with are the controls it keeps.
 *
 * WHAT THE REST OF THE SUITE CANNOT SEE. The load guard (_load-guard.ts) fails
 * at CLS 0.1 and spec 50 sums layout shift. Neither sees a control that
 * arrives or leaves IN PLACE after the first paint: a nav link that swaps, a
 * filter chip or a category row that appears once a browser request answers.
 * Nothing moves far enough to count, and the visitor still sees the page
 * "re-render". On 30/11 production did this on every page (the «אירועים» link
 * took «אודות»'s place in the bottom nav; «הזמנה במהמקור» and the whole
 * /producers category row arrived late) with the suite green.
 *
 * HOW. One read of the page's controls on the first frame in which React has
 * revealed everything it streamed (no pending boundary left in the DOM), one
 * read after the page has been quiet for STILL_FRAMES frames. The two must be
 * the same set. A control is a visible link inside <header>, <nav> or
 * <footer>, or a visible filter chip.
 *
 * The same page-load sums its layout shift under SHIFT_LIMIT, half the load
 * guard's (Chromium only: WebKit reports no layout-shift entries, and the
 * controls check runs there on its own).
 *
 * Back: a list reopened from history must show its cards on the first frame
 * and where the visitor left it. The page height may still change after that
 * frame up to a known ceiling (KNOWN_BACK), which only shrinks.
 *
 * NO MOCKS (e2e/CLAUDE.md): real backend, signed-out visitor, empty storage.
 * NOT COVERED: a real iPhone. WebKit here is Playwright's build on Linux.
 */

const STILL_FRAMES = 90;
const MAX_FRAMES = 900;
const SHIFT_LIMIT = 0.05;

/** Fixed public pages (the sitemap's own list), the three always-on hubs
 *  (their paths are spelled here: lib/listing-supply.js is server-only) and
 *  four pages the sitemap leaves out. /rescue is behind a pilot flag and
 *  answers 404 where it is off. */
const PAGES: string[] = [
  ...SITEMAP_STATIC_PAGES.map((p) => p.path || "/"),
  "/events",
  "/experiences",
  "/group-buys",
  "/recommend",
  "/contact",
  "/login",
  "/register",
];

type Known = { page: RegExp; project?: RegExp; control: RegExp; reason: string; card: string };

/** Controls that still arrive or leave after the first frame. Each row names
 *  its card. The list only shrinks: a fix removes its row, and a new late
 *  control gets a fix, never a row. */
const KNOWN: readonly Known[] = [
  {
    page: /./,
    project: /^desktop$/,
    control: /^(header|nav) link \/(login|register)$/,
    reason: "The desktop header shows «כניסה» / «הרשמה» only after the browser has checked for a session.",
    card: "MEH-4059",
  },
  {
    page: /^\/events$/,
    control: /^chip /,
    reason: "The events hub drops the category chips that have no upcoming event after its list loads.",
    card: "MEH-4059",
  },
  {
    page: /^\/map$/,
    control: /^chip map-service-chip-/,
    reason: "/map decides its count-gated chips from its own snapshot in the browser (lib/map-chips.js).",
    card: "MEH-4059",
  },
];

type Read = { first: string[] | null; last: string[]; shift: number; shiftObserved: boolean };

async function watchFirstFrame(page: import("@playwright/test").Page) {
  await page.addInitScript(() => {
    const controls = () => {
      const out = new Set<string>();
      const seen = (el: Element) => (el as HTMLElement).checkVisibility({ visibilityProperty: true });
      for (const region of ["header", "nav", "footer"]) {
        for (const root of document.querySelectorAll(region)) {
          for (const a of root.querySelectorAll<HTMLAnchorElement>("a[href]")) {
            if (seen(a)) out.add(`${region} link ${new URL(a.href, location.href).pathname}`);
          }
        }
      }
      const chips = '[data-testid*="chip"], [role="toolbar"] button, [role="radiogroup"] [role="radio"]';
      for (const el of document.querySelectorAll(chips)) {
        if (seen(el)) out.add(`chip ${el.getAttribute("data-testid") || (el.textContent || "").trim().slice(0, 30)}`);
      }
      return [...out].sort();
    };
    const w = window as unknown as {
      __meh4064: { first: string[] | null; controls: () => string[]; shift: number; shiftObserved: boolean };
    };
    w.__meh4064 = { first: null, controls, shift: 0, shiftObserved: false };
    // React streams late boundaries as <template id="B:…"> placeholders and
    // hidden <div id="S:…"> segments, and swaps them in on a later frame. The
    // first frame worth reading is the first one with none left.
    const take = () => {
      if (document.querySelector('template[id^="B:"], div[hidden][id^="S:"]')) {
        requestAnimationFrame(take);
        return;
      }
      w.__meh4064.first = controls();
    };
    document.addEventListener("DOMContentLoaded", take);
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as Array<PerformanceEntry & { value: number; hadRecentInput: boolean }>) {
          if (!e.hadRecentInput) w.__meh4064.shift += e.value;
        }
      }).observe({ type: "layout-shift", buffered: true });
      w.__meh4064.shiftObserved = PerformanceObserver.supportedEntryTypes.includes("layout-shift");
    } catch {
      /* WebKit: no layout-shift entries; shiftObserved stays false */
    }
  });
}

/** Reads the controls once they have been the same for STILL_FRAMES frames. */
function settle(page: import("@playwright/test").Page): Promise<Read> {
  return page.evaluate(
    ({ still, max }) =>
      new Promise<Read>((resolve) => {
        const w = window as unknown as {
          __meh4064: { first: string[] | null; controls: () => string[]; shift: number; shiftObserved: boolean };
        };
        let last = w.__meh4064.controls().join("\n");
        let quiet = 0;
        let frames = 0;
        const tick = () => {
          frames += 1;
          const now = w.__meh4064.controls().join("\n");
          quiet = now === last ? quiet + 1 : 0;
          last = now;
          if (quiet >= still || frames >= max) {
            const s = w.__meh4064;
            resolve({ first: s.first, last: s.controls(), shift: s.shift, shiftObserved: s.shiftObserved });
            return;
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    { still: STILL_FRAMES, max: MAX_FRAMES },
  );
}

function unexpected(changed: string[], path: string, project: string) {
  return changed.filter(
    (c) => !KNOWN.some((k) => k.page.test(path) && (!k.project || k.project.test(project)) && k.control.test(c)),
  );
}

test.describe("MEH-4064 the controls of the first frame are the controls of the page", () => {
  test("the page list is the sitemap's, and it is not empty", () => {
    expect(SITEMAP_STATIC_PAGES.length).toBeGreaterThan(10);
    expect(new Set(PAGES).size).toBe(PAGES.length);
  });

  for (const path of PAGES) {
    test(`${path}: no control arrives or leaves after the first frame`, async ({ page }, testInfo) => {
      await watchFirstFrame(page);
      const res = await page.goto(path);
      expect(res?.ok(), `${path} must load 2xx`).toBeTruthy();
      const r = await settle(page);

      expect(r.first, "the first frame must have been read").not.toBeNull();
      const first = r.first ?? [];
      // Control for the probe itself: every public page has a header or a nav
      // with links. An empty first read means the selector died, not a pass.
      expect(first.length, "the first frame must contain controls").toBeGreaterThan(0);

      const added = unexpected(r.last.filter((c) => !first.includes(c)), path, testInfo.project.name);
      const removed = unexpected(first.filter((c) => !r.last.includes(c)), path, testInfo.project.name);
      expect(added, "controls that arrived after the first frame").toEqual([]);
      expect(removed, "controls that left after the first frame").toEqual([]);

      // eslint-disable-next-line playwright/no-conditional-in-test -- the engine decides whether the entry type exists; the product cannot move it
      if (r.shiftObserved) expect(r.shift).toBeLessThanOrEqual(SHIFT_LIMIT);
    });
  }
});

type BackFrame = { y: number; cards: number; height: number };

/** How far the page height may still change after the first frame back.
 *  1.5 × the largest value measured (30/11, local production build and prod).
 *  Keeping the list page alive (MEH-3987) is what brings these to 0. */
const KNOWN_BACK: Record<string, { ceiling: number; card: string }> = {
  "/producers": { ceiling: 96, card: "MEH-3987" },
  "/": { ceiling: 405, card: "MEH-3987" },
};
const BACK_FRAMES = 120;
/** MEH-2714's own tolerance for a restored scroll position. */
const SCROLL_TOLERANCE = 120;

test.describe("MEH-4064 Back to a list: cards and position on the first frame", () => {
  let slugs: string[] = [];
  test.beforeAll(async ({ request }) => {
    const res = await request.get("/api/producers");
    expect(res.ok(), "GET /producers must respond 2xx").toBeTruthy();
    slugs = stableCatalog((await res.json()) as Array<{ id: string; name?: string; slug?: string }>)
      .map((p) => p.slug)
      .filter((s): s is string => !!s);
    expect(slugs.length, "the seeded backend must list businesses").toBeGreaterThan(0);
  });

  for (const [start, grid] of [
    ["/producers", "producers-grid"],
    ["/", "home-producers-grid"],
  ] as const) {
    test(`${start}: Back from a business page`, async ({ page }) => {
      await page.goto(start);
      const cards = page.getByTestId(grid).getByTestId("producer-card");
      await expect(cards.first()).toBeVisible({ timeout: 15_000 });
      // A stable business (not another run's temporary one), as far down the
      // grid as the first screenful allows.
      const link = page
        .getByTestId(grid)
        .locator(slugs.map((s) => `a[href^="/${s}?"]`).join(", "))
        .filter({ visible: true })
        .last();
      await link.scrollIntoViewIfNeeded();
      // Armed before the click: what she saw at the moment she left.
      const leaving = page.evaluate(
        (sel) =>
          new Promise<{ y: number; cards: number }>((resolve) => {
            document.addEventListener(
              "click",
              () => resolve({ y: Math.round(scrollY), cards: document.querySelectorAll(sel).length }),
              { capture: true, once: true },
            );
          }),
        `[data-testid="${grid}"] [data-testid="producer-card"]`,
      );
      await link.click();
      const before = await leaving;
      await page.waitForURL((u) => u.pathname !== start && !u.pathname.endsWith("/producers"));
      await expect(page.locator("h1").filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });

      await page.evaluate(
        ({ sel, n }) => {
          const w = window as unknown as { __meh4064back: BackFrame[] };
          w.__meh4064back = [];
          window.addEventListener(
            "popstate",
            () => {
              let i = 0;
              const tick = () => {
                w.__meh4064back.push({
                  y: Math.round(scrollY),
                  cards: document.querySelectorAll(sel).length,
                  height: document.documentElement.scrollHeight,
                });
                i += 1;
                if (i < n) requestAnimationFrame(tick);
              };
              requestAnimationFrame(tick);
            },
            { once: true },
          );
        },
        { sel: `[data-testid="${grid}"] [data-testid="producer-card"]`, n: BACK_FRAMES },
      );
      await page.goBack();
      await expect
        .poll(() => page.evaluate(() => (window as unknown as { __meh4064back: BackFrame[] }).__meh4064back.length))
        .toBe(BACK_FRAMES);
      const frames = await page.evaluate(() => (window as unknown as { __meh4064back: BackFrame[] }).__meh4064back);

      expect(before.cards, "the list had cards when she left").toBeGreaterThan(0);
      expect(frames[0].cards, "the first frame back shows the cards she left").toBe(before.cards);
      expect(Math.abs(frames[0].y - before.y), "the first frame back is where she left").toBeLessThanOrEqual(SCROLL_TOLERANCE);
      const heights = frames.map((f) => f.height);
      const drift = Math.max(...heights) - Math.min(...heights);
      expect(drift, `page height after Back (${KNOWN_BACK[start].card})`).toBeLessThanOrEqual(KNOWN_BACK[start].ceiling);
    });
  }
});
