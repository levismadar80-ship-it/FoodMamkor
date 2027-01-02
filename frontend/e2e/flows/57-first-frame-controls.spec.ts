import { test, expect } from "./_cloudinary-stub";
import { SITEMAP_STATIC_PAGES, liveSitemapStaticPages } from "../../lib/sitemap-static.js";
import { stableCatalog } from "./_stable-catalog";
import { publishedStories } from "../../lib/stories.js";
import { readList } from "./_list-read";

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
 * the same set. A control is a painted link inside <header>, <nav> or
 * <footer>, or a painted filter chip (a chip on a business card is data, not
 * a control, and is left out). "Painted" excludes `visibility: hidden` and
 * `opacity: 0`, so a slot that is reserved and filled later still counts as
 * arriving: the visitor sees it appear.
 *
 * NO MOCKS (e2e/CLAUDE.md): real backend, signed-out visitor, empty storage.
 * Layout shift is the load guard's and spec 50's job and is not summed here.
 *
 * NOT COVERED, on purpose or not yet:
 *   - a control identified by more than its path: a link whose label or query
 *     changes in place reads as the same control;
 *   - text and numbers that change in place;
 *   - a control that arrives after the page has been quiet for STILL_FRAMES;
 *   - pages outside PAGES, the one business page and the one event,
 *     experience, group-buy and story page (MEH-4059): /favorites, an
 *     organizer page and the other per-record pages;
 *   - Back to a list. A Back test written for this spec was red on desktop
 *     on 30/11 in one run of two: the load guard read CLS 1.0 on the footer
 *     (0 → 900px tall in a 900px viewport). The cause is not isolated, so the
 *     test ships with the fix, MEH-3987, and not here;
 *   - a signed-in visitor;
 *   - a real iPhone. WebKit here is Playwright's build on Linux.
 */

const STILL_FRAMES = 90;
const MAX_FRAMES = 900;

/** Fixed public pages (the sitemap's own list), the three always-on hubs
 *  (their paths are spelled here: lib/listing-supply.js is server-only) and
 *  four pages the sitemap leaves out. /rescue is behind a pilot flag and
 *  answers 404 where it is off. */
const PAGES: string[] = [
  // MEH-4316: a flagged page (/join/rescue) is checked only where its flag is on.
  ...liveSitemapStaticPages().map((p) => p.path || "/"),
  "/events",
  "/experiences",
  "/group-buys",
  "/recommend",
  "/contact",
  "/login",
  "/register",
];

/** `provenBy` makes the late control happen on purpose, so a row nobody needs
 *  any more fails on every run and not by luck (MEH-4821): "heldScripts" is the
 *  test at the end of this file, otherwise the unit test that plays the cause. */
type Known = { page: RegExp; project?: RegExp; control: RegExp; reason: string; card: string; provenBy: string };

/** Controls that still arrive or leave after the first frame. Each row names
 *  its card. The list only shrinks: a fix removes its row, and a new late
 *  control gets a fix, never a row. */
const KNOWN: readonly Known[] = [
  {
    page: /./,
    project: /^desktop$/,
    control: /^(header|nav) link \/(login|register)$/,
    reason:
      "By design (30/10): the session lives in the browser, so the desktop header keeps the space of \"כניסה\" and paints it once the session check answers. A signed-in visitor otherwise saw it flash before her avatar.",
    card: "MEH-4059",
    provenBy: "heldScripts",
  },
  {
    page: /^\/(events|experiences)$/,
    control: /^chip /,
    reason:
      "The events hub and the experiences hub are one component (app/[locale]/events/EventsClient.jsx); it drops the category chips that have nothing upcoming after its list loads. /experiences passed against production data on 30/11 and lost all eight chips on the staging backend (PR run 46518369815). Since MEH-4109 the first frame has the server's chips, so this happens only when the list changed between the server's read and the browser's.",
    card: "MEH-4059",
    provenBy: "__tests__/EventsServerFirstList.test.jsx",
  },
  {
    page: /^\/map$/,
    control: /^chip map-service-chip-site_orders$/,
    reason: "/map decides its count-gated chip (\"הזמנה באתר\", the only service chip with a gate) from its own snapshot in the browser (lib/map-chips.js). Since MEH-4109 the first frame has the server's counts, so this happens only when the catalog changed between the two reads.",
    card: "MEH-4059",
    provenBy: "__tests__/AxisGateFromServer.test.js",
  },
];

type Read = { first: string[] | null; last: string[]; quiet: boolean };

async function watchFirstFrame(page: import("@playwright/test").Page) {
  await page.addInitScript(() => {
    const controls = () => {
      const out = new Set<string>();
      const seen = (el: Element) =>
        (el as HTMLElement).checkVisibility({ visibilityProperty: true, opacityProperty: true });
      for (const region of ["header", "nav", "footer"]) {
        for (const root of document.querySelectorAll(region)) {
          for (const a of root.querySelectorAll<HTMLAnchorElement>("a[href]")) {
            if (seen(a)) out.add(`${region} link ${new URL(a.href, location.href).pathname}`);
          }
        }
      }
      const chips = '[data-testid*="chip"], [role="toolbar"] button, [role="radiogroup"] [role="radio"]';
      for (const el of document.querySelectorAll(chips)) {
        if (el.closest('[data-testid="producer-card"], article')) continue;
        // An aria-hidden placeholder is not a control: the Google rating's empty
        // line (GoogleRatingChipSlot) leaves by design when there is no rating.
        if (el.closest('[aria-hidden="true"]')) continue;
        if (seen(el)) out.add(`chip ${el.getAttribute("data-testid") || (el.textContent || "").trim().slice(0, 30)}`);
      }
      return [...out].sort();
    };
    const w = window as unknown as { __meh4064: { first: string[] | null; controls: () => string[] } };
    w.__meh4064 = { first: null, controls };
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
  });
}

/** Reads the controls once they have been the same for STILL_FRAMES frames. */
function settle(page: import("@playwright/test").Page): Promise<Read> {
  return page.evaluate(
    ({ still, max }) =>
      new Promise<Read>((resolve) => {
        const w = window as unknown as { __meh4064: { first: string[] | null; controls: () => string[] } };
        let last = w.__meh4064.controls().join("\n");
        let quiet = 0;
        let frames = 0;
        const tick = () => {
          frames += 1;
          const now = w.__meh4064.controls().join("\n");
          quiet = now === last ? quiet + 1 : 0;
          last = now;
          if (quiet >= still || frames >= max) {
            resolve({ first: w.__meh4064.first, last: w.__meh4064.controls(), quiet: quiet >= still });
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

/** Loads `path` and requires the settled controls to equal the first frame's.
 *  `knownAs` is the name KNOWN rows match (a pattern for a per-record page). */
async function expectSameControls(
  page: import("@playwright/test").Page,
  path: string,
  project: string,
  knownAs = path,
): Promise<Read> {
  await watchFirstFrame(page);
  // MEH-4400: a business the browser's schema drops changes the count-gated
  // chips. When a chip moves, the failure names the dropped rows (the schema
  // logs them, lib/schemas.js ProducersFeedSchema) instead of leaving a guess.
  const dropped: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && m.text().includes("[producers feed]")) dropped.push(m.text().slice(0, 500));
  });
  const res = await page.goto(path);
  expect(res?.ok(), `${path} must load 2xx`).toBeTruthy();
  const r = await settle(page);

  expect(r.quiet, `${path} never went quiet for ${STILL_FRAMES} frames within ${MAX_FRAMES}`).toBe(true);
  expect(r.first, "the first frame must have been read").not.toBeNull();
  const first = r.first ?? [];
  // Control for the probe itself: every public page has a header or a nav
  // with links. An empty first read means the selector died, not a pass.
  expect(first.length, "the first frame must contain controls").toBeGreaterThan(0);

  const added = unexpected(r.last.filter((c) => !first.includes(c)), knownAs, project);
  const removed = unexpected(first.filter((c) => !r.last.includes(c)), knownAs, project);
  const cause = dropped.length ? ` (browser schema: ${dropped.join(" | ")})` : "";
  expect(added, `controls that arrived after the first frame${cause}`).toEqual([]);
  expect(removed, `controls that left after the first frame${cause}`).toEqual([]);
  return r;
}

test.describe("MEH-4064 the controls of the first frame are the controls of the page", () => {
  test("the page list is the sitemap's, and it is not empty", () => {
    expect(SITEMAP_STATIC_PAGES.length).toBeGreaterThan(10);
    expect(new Set(PAGES).size).toBe(PAGES.length);
  });

  for (const path of PAGES) {
    test(`${path}: no control arrives or leaves after the first frame`, async ({ page }, testInfo) => {
      await expectSameControls(page, path, testInfo.project.name);
    });
  }

  // Control for the chip half of the probe: links alone satisfy "the first
  // frame contains controls", so a dead chip selector would pass every page.
  test("/producers: the probe finds the filter chips on the first frame", async ({ page }) => {
    const r = await expectSameControls(page, "/producers", test.info().project.name);
    expect(r.first?.filter((c) => c.startsWith("chip ")).length ?? 0).toBeGreaterThan(0);
  });

  test("a business page: no control arrives or leaves after the first frame", async ({ page, request }, testInfo) => {
    const res = await readList(request, "/api/producers");
    expect(res.ok(), "GET /producers must respond 2xx").toBeTruthy();
    const slug = stableCatalog((await res.json()) as Array<{ id: string; name?: string; slug?: string }>)
      .map((p) => p.slug)
      .find((s): s is string => !!s);
    expect(slug, "the seeded backend must list a business with a slug").toBeTruthy();
    await expectSameControls(page, `/${slug}`, testInfo.project.name, "/[slug]");
  });

  // MEH-4059: the per-record pages a visitor opens from a hub or a card. Each
  // takes its record from the same public list the hub reads, so the record is
  // one the site itself links to. The seed (backend/scripts/seed_demo_business.py
  // --refresh) gives the CI backend an upcoming event, experiences and a group
  // buy; an empty list fails here, loudly, instead of passing on nothing.
  for (const kind of ["events", "experiences", "group-buys"] as const) {
    test(`one record page of /${kind}: no control arrives or leaves after the first frame`, async ({ page, request }, testInfo) => {
      const res = await request.get(`/api/${kind}`);
      expect(res.ok(), `GET /${kind} must respond 2xx`).toBeTruthy();
      // Through stableCatalog: other specs create and delete E2E-tagged events and
      // group buys on the same backend, and one can sort first (MEH-3845).
      const id = stableCatalog((await res.json()) as Array<{ id?: string | number; title?: string }>)
        .map((r) => r.id)
        .find((v) => v != null);
      expect(id, `the seeded backend must list at least one public ${kind} record`).toBeTruthy();
      await expectSameControls(page, `/${kind}/${id}`, testInfo.project.name, `/${kind}/[id]`);
    });
  }

  test("a story page: no control arrives or leaves after the first frame", async ({ page }, testInfo) => {
    const story = publishedStories()[0];
    expect(story, "lib/stories.js must publish at least one story").toBeTruthy();
    await expectSameControls(page, `/stories/${story.slug}`, testInfo.project.name, "/stories/[slug]");
  });

  // MEH-4821: the page's scripts are held, so the first frame is the server's
  // HTML alone on every run. A row that says "late" and is not, is stale.
  test("each KNOWN row held back by the page's scripts still arrives late", async ({ page }, testInfo) => {
    let release = () => {};
    const released = new Promise<void>((resolve) => { release = resolve; });
    await page.route(/\/_next\/static\/.*\.js/, async (route) => {
      await released;
      await route.continue();
    });
    await watchFirstFrame(page);
    await page.goto("/about", { waitUntil: "commit" });
    await page.waitForFunction(() => (window as unknown as { __meh4064: { first: string[] | null } }).__meh4064.first !== null);
    release();
    const rows = KNOWN.filter((k) => k.provenBy === "heldScripts" && (!k.project || k.project.test(testInfo.project.name)));
    // Polled, not read once: how long the released scripts take is the machine's.
    await expect.poll(async () => {
      const late = await page.evaluate(() => {
        const probe = (window as unknown as { __meh4064: { first: string[] | null; controls: () => string[] } }).__meh4064;
        return probe.controls().filter((c) => !(probe.first ?? []).includes(c));
      });
      return rows.filter((k) => !late.some((c) => k.control.test(c))).map((k) => k.reason);
    }, { message: "stale KNOWN rows, delete them", timeout: 15_000 }).toEqual([]);
  });
});
