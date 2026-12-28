import { test, expect, freshContext } from "./_cloudinary-stub";
import type { Browser } from "@playwright/test";
import { liveSitemapStaticPages } from "../../lib/sitemap-static.js";
import { stableCatalog } from "./_stable-catalog";
import { NO_FRAMES, onDrawnPage, openDrawn } from "./_drawn-page";
import { EMPTY_HOLD_PX, findEmptyHolds, quietPage, walkPage } from "./_empty-hold";
import { readList } from "./_list-read";

/**
 * No page holds space for content that never came (Sapir 13/12, «צריך לעשות
 * תיקון שורשי»).
 *
 * WHAT IT CATCHES. A box whose min-height ends 24px or more below the last
 * thing drawn in it, once the page is quiet. The case that started it: the
 * desktop footer's «גלו» held seven rows and drew four, a 96px band on every
 * page of production (MEH-3847's hold, removed with the side-by-side footer groups).
 * Space is held so that late content does not push the page (CLS); this spec
 * is the other half of that trade: the hold must end where the content ends.
 * Neither the CLS guard (nothing moves) nor spec 57 (the links are right)
 * could see it.
 *
 * HOW. Each page at 390 (touch) and 1280, real backend, signed out. After the
 * page is quiet (frames counted, _empty-hold.ts quietPage), the whole page is
 * walked once so lazy parts mount, then every box held by min-height is read
 * (_empty-hold.ts findEmptyHolds says what it skips and why).
 *
 * NOT COVERED: a hold that is right for the CI seed's data and wrong for
 * production's (the seed has every hub, so the footer case could not have
 * failed here; FooterLinkColumns.test.jsx holds the empty-hubs footer);
 * a gap made by margin or a fixed height (only min-height is read); a
 * signed-in visitor; pages outside PAGES and the three record pages below.
 */

const PAGES: string[] = [
  ...liveSitemapStaticPages().map((p) => p.path || "/"),
  "/events",
  "/experiences",
  "/group-buys",
  "/recommend",
  "/contact",
  "/login",
  "/register",
];

type Known = { page: RegExp; where: RegExp; reason: string; card: string };

/** Holds that are empty on purpose. The list only shrinks. */
const KNOWN: readonly Known[] = [];

async function holdsOn(browser: Browser, path: string, phone: boolean) {
  const ctx = await freshContext(
    browser,
    phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 800 } },
  );
  try {
    const page = await ctx.newPage();
    const res = await page.goto(path);
    expect(res?.ok(), `${path} must load 2xx`).toBeTruthy();
    expect(await quietPage(page), `${path}: the page never went quiet`).toBe(true);
    // Lazy parts mount when scrolled to; walk down once, then read.
    await walkPage(page);
    expect(await quietPage(page), `${path}: the page never went quiet after the walk`).toBe(true);
    return await findEmptyHolds(page);
  } finally {
    await ctx.close();
  }
}

async function expectNoEmptyHold(browser: Browser, path: string, knownAs = path) {
  for (const phone of [true, false]) {
    const holds = (await onDrawnPage(() => holdsOn(browser, path, phone))).filter(
      (h) => !KNOWN.some((k) => k.page.test(knownAs) && k.where.test(h.where)),
    );
    expect(holds, `${path} at ${phone ? 390 : 1280}: space held for content that did not come`).toEqual([]);
  }
}

test.describe("no page holds space for content that never came", () => {
  test.beforeEach(({ browserName: _ }, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move
    test.skip(info.project.name !== "desktop", "opens both widths itself; runs in the desktop project only");
  });

  // Control: the probe on a page whose answer is known, so a dead probe
  // (it reads nothing) cannot pass the sweep below.
  test("self-test: an empty hold is found, a filled, centred or painted one is not", async ({ page }) => {
    await page.setContent(`
      <div id="empty" style="min-height:216px;display:flex;flex-direction:column;gap:8px">
        <a>1</a><a>2</a><a>3</a><a>4</a>
      </div>
      <div id="full" style="min-height:64px;display:flex;flex-direction:column;gap:8px">
        <div style="height:28px"></div><div style="height:28px"></div>
      </div>
      <div id="centred" style="min-height:200px;display:flex;justify-content:center;align-items:center">
        <p>empty state</p>
      </div>
      <div id="nothing" style="min-height:120px"></div>
      <div id="skeleton" style="min-height:120px;background:#eee"></div>
      <div id="centred-items" style="min-height:64px;display:flex;align-items:center">
        <span style="height:16px;width:16px;display:block"></span>
      </div>
      <div id="contents" style="min-height:64px">
        <div style="display:contents"><div style="height:60px"></div></div>
      </div>
      <div id="faded" style="min-height:120px">
        <div style="height:24px"></div><div style="height:96px;opacity:0"></div>
      </div>
      <div style="min-height:300px;width:200px" id="footer-like">
        <ul style="margin:0;display:flex;flex-direction:column;gap:8px">
          <li style="height:24px">a</li><li style="height:24px">b</li>
        </ul>
      </div>`);
    const found = (await findEmptyHolds(page)).map((h) => h.where).sort();
    expect(found).toEqual(["#empty", "#faded", "#footer-like", "#nothing"]);
    expect(EMPTY_HOLD_PX).toBe(24);
  });

  // A browser that stops drawing (seen once on CI, 22/12) must cost a few
  // seconds and a fresh page, not the test timeout and not a false green.
  test("self-test: a page that gets no frames is opened again, not read and not waited out", async ({ page }) => {
    const open = async (frames: boolean) => {
      await page.goto("about:blank");
      await page.setContent('<div id="nothing" style="min-height:120px"></div><div style="height:1500px"></div>');
      if (!frames) await page.evaluate(() => void (window.requestAnimationFrame = () => 0));
    };
    let opened = 0;
    const holds = await onDrawnPage(async () => {
      opened++;
      await open(opened > 1);
      await walkPage(page);
      expect(await quietPage(page)).toBe(true);
      return (await findEmptyHolds(page)).map((h) => h.where);
    });
    expect({ opened, holds }).toEqual({ opened: 2, holds: ["#nothing"] });

    // Never drawn: fails by name. Any other error is not tried again.
    await open(false);
    await expect(onDrawnPage(() => walkPage(page), 2)).rejects.toThrow(NO_FRAMES);
    let ran = 0;
    await expect(
      onDrawnPage(async () => {
        ran++;
        throw new Error("a real failure");
      }),
    ).rejects.toThrow("a real failure");
    expect(ran).toBe(1);
  });

  test("self-test: openDrawn leaves a page that does not draw and lands on one that does", async ({ page }) => {
    let served = 0;
    await page.route("http://drawn.test/", (route) => {
      served++;
      const dead = served === 1 ? "<script>window.requestAnimationFrame = () => 0</script>" : "";
      return route.fulfill({ contentType: "text/html", body: `${dead}<p>${served}</p>` });
    });
    await openDrawn(page, "http://drawn.test/");
    await expect(page.locator("p")).toHaveText("2");
  });

  for (const path of PAGES) {
    test(`${path}: no empty held space`, async ({ browser }) => {
      test.setTimeout(120_000);
      await expectNoEmptyHold(browser, path);
    });
  }

  test("a business page: no empty held space", async ({ browser, request }) => {
    test.setTimeout(120_000);
    const res = await readList(request, "/api/producers");
    expect(res.ok(), "GET /producers must respond 2xx").toBeTruthy();
    const slug = stableCatalog((await res.json()) as Array<{ id: string; name?: string; slug?: string }>)
      .map((p) => p.slug)
      .find((s): s is string => !!s);
    expect(slug, "the seeded backend must list a business with a slug").toBeTruthy();
    await expectNoEmptyHold(browser, `/${slug}`, "/[slug]");
  });

  for (const kind of ["events", "group-buys"] as const) {
    test(`one record page of /${kind}: no empty held space`, async ({ browser, request }) => {
      test.setTimeout(120_000);
      const res = await request.get(`/api/${kind}`);
      expect(res.ok(), `GET /${kind} must respond 2xx`).toBeTruthy();
      const id = stableCatalog((await res.json()) as Array<{ id?: string | number; title?: string }>)
        .map((r) => r.id)
        .find((v) => v != null);
      expect(id, `the seeded backend must list a public ${kind} record`).toBeTruthy();
      await expectNoEmptyHold(browser, `/${kind}/${id}`, `/${kind}/[id]`);
    });
  }
});
