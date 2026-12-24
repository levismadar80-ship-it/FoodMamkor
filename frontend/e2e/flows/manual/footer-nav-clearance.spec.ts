/**
 * Module:   footer-nav-clearance.spec
 * Purpose:  MEH-2824 PR 3 (Sapir 08/11, option ב): on a phone, the bottom
 *           reserve for the floating BottomNav lives INSIDE the site footer,
 *           so the dark green runs to the screen edge — no cream strip under
 *           the footer behind the nav — and the footer's last line still
 *           clears the nav.
 * Does NOT: test the nav itself (BottomNav specs) or the reserve's value —
 *           `--bottom-inset` (globals.css) owns that sum; this spec only checks
 *           WHERE it is applied.
 * Related:  app/globals.css (MEH-2824 rule next to MEH-2487's) ·
 *           app/[locale]/layout.js body `pb-[var(--bottom-inset)]` ·
 *           components/FooterSlot.jsx (/map renders no footer).
 * History:  MEH-2824 (creation).
 */
import { test, expect, type Page } from "../_cloudinary-stub";

const PHONE = { width: 390, height: 844 };
const PAGES = ["/he/join", "/he", "/he/about"];

const rootVar = (page: Page, name: string) =>
  page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);

async function settle(page: Page, path: string, { phone = false } = {}) {
  // Consent seeded so the cookie banner is not up: its height is a separate,
  // live term of --bottom-inset and would change the numbers below.
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  await page.goto(path);
  await expect(page.locator("footer[data-site-footer]")).toHaveCount(1, { timeout: 15_000 });
  // On a phone, wait until BottomNav has published its height (ResizeObserver
  // + 150ms debounce) rather than sleeping a fixed time.
  if (phone) await expect.poll(() => rootVar(page, "--bottom-nav-clearance"), { timeout: 10_000 }).not.toBe("");
  // Reaching the end changes the page's height: the mobile chat launcher owns a
  // 64px reserve (--chat-fab-clearance, MEH-2835) that lands in the footer's
  // padding. So one scrollTo can measure a page that is still moving (seen as
  // a 64px gap on /he/join and /he/about). Re-scroll until the height has held
  // for two reads in a row AND the viewport sits at the end.
  //
  // MEH-3051 — two equal heights are NOT enough, and the step-aside the
  // paragraph above names is not what moves this page. Traced on this build
  // (390x844, CPU x6, 120ms per response), frame by frame: `settle` returned at
  // scrollHeight 4558 with --chat-fab-clearance unset and the footer's
  // padding-bottom 80px. The page then grew to 5555 as the rest of it arrived,
  // and at ~5.5s the reserve ARRIVED — padding-bottom 80 -> 144, scrollHeight
  // 5555 -> 5619 — leaving the footer's bottom 64px below the viewport in 54-55
  // of the next 60 frames (3 runs). So the two equal heights were taken while
  // two movers were still outstanding. The mover is ChatWidget's LAZY mount
  // (ChatWidgetLazy): it cannot publish its reserve before its chunk evaluates,
  // and a fast runner evaluates it before the poll — which is why this is
  // load-dependent and not a permanent red.
  //
  // Stated exactly, because the distinction matters: what is reproduced here is
  // `settle` declaring a page stable that is still moving. The reported SYMPTOM
  // — a cream bottom-edge pixel — is NOT reproduced. It cannot be caused by the
  // state above: a footer whose bottom sits BELOW the viewport covers the bottom
  // edge, and the pixel read footer green in 42 of 42 reads across those same 3
  // runs. Cream there needs the footer's bottom ABOVE the viewport bottom, i.e.
  // the reserve LEAVING (or --bottom-nav-clearance shrinking) after the scroll,
  // which is the mirror of the transition measured. Both variables are
  // therefore compared below; whether that is the live cause is unverified.
  //
  // The gates are signals the product publishes, the way the line above already
  // waits for BottomNav. Measured on /he, /he/join and /he/about: the launcher
  // is attached at both widths, and --chat-fab-clearance ends at 64px on the
  // phone and unset on desktop, so neither gate can hang on these pages today.
  // Nothing here sleeps, and nothing is weakened — a launcher that never
  // mounts, a reserve that never arrives, or a footer that never reaches the
  // screen bottom each time out and red the test.
  await page.locator('[data-testid="chat-launcher"]').waitFor({ state: "attached", timeout: 15_000 });
  //
  // MEH-3080 (11/12, #6385): on /he the category grid carries data-chat-hide,
  // so at the top of the home page the launcher steps aside and the reserve is
  // unset by design. The reserve this spec cares about is the one at the
  // footer, so read it at the end of the page, where nothing hides the
  // launcher. A reserve that never arrives there still times out and reds.
  //
  // MEH-4467 (24/12, #7352): the phone footer is shorter, so at the foot of
  // /he/about its contact block (data-chat-hide) is still on screen and the
  // launcher steps aside there too. The rule is therefore checked both ways:
  // the reserve is set exactly when no data-chat-hide element is on screen.
  if (phone)
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            window.scrollTo(0, document.documentElement.scrollHeight);
            const hider = [...document.querySelectorAll("[data-chat-hide]")].some((e) => {
              const r = e.getBoundingClientRect();
              return r.height > 0 && r.top < innerHeight && r.bottom > 0;
            });
            const reserve = getComputedStyle(document.documentElement).getPropertyValue("--chat-fab-clearance").trim();
            return (reserve !== "") === !hider;
          }),
        { timeout: 10_000, message: "the chat reserve is set exactly when nothing on screen hides the launcher" },
      )
      .toBe(true);
  let last = -1;
  let lastFab = "";
  let lastNav = "";
  await expect
    .poll(
      async () => {
        const { h, gap, fab, nav, footerGap } = await page.evaluate(() => {
          window.scrollTo(0, document.documentElement.scrollHeight);
          const footer = document.querySelector("footer[data-site-footer]");
          return {
            h: document.documentElement.scrollHeight,
            gap: Math.round(innerHeight + scrollY - document.documentElement.scrollHeight),
            fab: getComputedStyle(document.documentElement).getPropertyValue("--chat-fab-clearance").trim(),
            nav: getComputedStyle(document.documentElement).getPropertyValue("--bottom-nav-clearance").trim(),
            footerGap: footer ? Math.round(footer.getBoundingClientRect().bottom - innerHeight) : null,
          };
        });
        // On a phone the next thing this spec reads is the bottom-edge pixel,
        // so the footer must actually BE at the bottom edge. On desktop the
        // page can be shorter than the viewport and that is not a defect, so
        // only the height + reserve have to hold.
        const atEdge = !phone || (footerGap !== null && Math.abs(footerGap) <= 1);
        const stable = h === last && fab === lastFab && nav === lastNav && gap >= -1 && atEdge;
        last = h;
        lastFab = fab;
        lastNav = nav;
        return stable;
      },
      { intervals: [300], timeout: 20_000 },
    )
    .toBe(true);
}

/**
 * MEH-3322 / MEH-3051 — the map shell the PAGE mounted, not React's streaming
 * staging copy.
 *
 * `/map` streams: the route's `loading.js` fallback is flushed inside
 * `<main id="main-content">`, and the real subtree arrives later in a
 * `<div hidden id="S:0">` appended at the end of `<body>`, which an inline
 * `$RC(...)` then moves into place. Measured on this build (390x844, 120ms per
 * response, 2 of 4 loads): for part of that window BOTH exist —
 * `#main-content` holds a visible shell and `S:0` still holds its hidden twin
 * — so a bare `[data-map-shell=…]` resolves to 2 elements and Playwright fails
 * the assertion on strict mode in under a second, which is exactly the shape
 * reported on runs 43718130979, 43849562936 and 44031075483.
 *
 * A visitor never sees two maps: the staging copy is inside `[hidden]`. The
 * cure is therefore to name the one the page mounted. Scoping to
 * `#main-content` does that and nothing else — the staging container is never
 * inside it — and keeps every assertion falsifiable: a shell that fails to
 * mount, or mounts hidden, still reds `toBeVisible()`.
 */
const mapShell = (page: Page, kind: "mobile" | "desktop") =>
  page.locator(`#main-content [data-map-shell=${kind}]`);

/**
 * Anything else inside that same streamed subtree has the same exposure, and
 * the independent reviewer (rule 5a) found the third site this spec touches:
 * the near-me pill renders once per map tree (NearMePill.jsx), so while the
 * hidden twin is present `getByTestId("map-near-me-pill")` resolves to 2 and
 * `click({ trial: true })` dies on strict mode exactly as the shell locator
 * did. Scoped the same way. `footer[data-site-footer]` is NOT affected — the
 * footer is a sibling of <main>, outside the subtree React stages.
 */
const inMain = (page: Page, testId: string) =>
  page.locator(`#main-content [data-testid="${testId}"]`);

/**
 * MEH-3428: on /map the body reserve is the cookie banner's height
 * (globals.css `body:has([data-map-shell])`). Polled, not read once: one CI
 * run read `body reserve 0 vs banner 92` and passed on retry. A 0 there can
 * only come from the `body:has(footer[data-site-footer])` rule, so for that
 * instant the page carried a site footer; why is unverified. A red names the
 * last read, footer count included, so the next one says which state it hit.
 */
async function expectReserveIsBanner(page: Page) {
  let last = {};
  try {
    await expect
      .poll(
        async () => {
          const m = await page.evaluate(() => ({
            pad: parseFloat(getComputedStyle(document.body).paddingBottom),
            banner: parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--cookie-banner-h")),
            footers: document.querySelectorAll("footer[data-site-footer]").length,
          }));
          last = m;
          return Math.abs(m.pad - m.banner);
        },
        { timeout: 5_000 },
      )
      .toBeLessThanOrEqual(1);
  } catch (error) {
    throw new Error(`body reserve != banner; last read ${JSON.stringify(last)}`, { cause: error });
  }
}

/**
 * RGB of one viewport pixel, read from a real screenshot. Decoded in the page
 * (canvas getImageData) so the spec needs no PNG library — Knip's
 * unlisted-dependency ratchet, and MEH-2824's "no new deps".
 */
async function pixel(page: Page, x: number, y: number): Promise<number[]> {
  const shot = await page.screenshot({ clip: { x, y, width: 1, height: 1 }, scale: "css" });
  return page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, `data:image/png;base64,${shot.toString("base64")}`);
}

const rgb = (css: string) => (css.match(/\d+/g) || []).slice(0, 3).map(Number);

// MEH-3051: the trace is `on-first-retry`, so a first-attempt red has none.
// Keep the trace of a FAILED attempt here (as 30-login-journey-c does), so the
// next one can be read. File level: Playwright refuses `trace` in a describe.
test.use({ trace: "retain-on-failure" });

test.describe("MEH-2824 · footer reaches the screen edge under the floating nav (phone)", () => {
  test.use({ viewport: PHONE, isMobile: true, hasTouch: true });

  for (const path of PAGES) {
    test(`${path}: no cream strip under the footer, last line above the nav`, async ({ page }) => {
      await settle(page, path, { phone: true });
      const m = await page.evaluate(() => {
        const footer = document.querySelector("footer[data-site-footer]")!;
        // The visible pill (BottomNav.jsx `data-testid="bottom-nav"`), not its
        // full-width pointer-events-none shell.
        const nav = document.querySelector('[data-testid="bottom-nav"]');
        const leaves = [...footer.querySelectorAll("p, a, span, li, button")].filter(
          (e) => e.children.length === 0 && e.textContent!.trim() && e.getClientRects().length,
        );
        const lastTextBottom = Math.max(...leaves.map((e) => e.getBoundingClientRect().bottom));
        return {
          footerBottom: footer.getBoundingClientRect().bottom,
          innerHeight,
          navTop: nav ? nav.getBoundingClientRect().top : null,
          lastTextBottom,
          bodyBg: getComputedStyle(document.body).backgroundColor,
          bodyPad: parseFloat(getComputedStyle(document.body).paddingBottom),
          footerPad: parseFloat(getComputedStyle(footer).paddingBottom),
        };
      });
      expect(m.navTop, "control: the floating nav is on screen at this width").not.toBeNull();
      // Control (falsifiable): the cookie banner is down, so its live height —
      // a separate term of --bottom-inset — is not in the numbers below.
      expect(await rootVar(page, "--cookie-banner-h"), "control: no cookie banner up").toBe("");

      // The footer, not <body>, carries the reserve…
      expect.soft(m.footerPad, "the footer carries the bottom reserve").toBeGreaterThan(0);
      expect.soft(m.bodyPad, "body no longer pads under the footer").toBe(0);
      // …so the footer ends at the screen edge…
      expect.soft(Math.abs(m.footerBottom - m.innerHeight), "footer bottom = screen bottom").toBeLessThanOrEqual(1);
      // …and the pixel right above the tab bar is footer green, not cream.
      // Distance, not equality: the nav's shadow tints the cream by ~1 unit
      // (measured 244,239,231 vs 245,240,232), so `not.toEqual` would pass on
      // the very strip this test exists to catch. Footer green is >150 away.
      //
      // MEH-3051, again on a staging push 19/11 (:195, /he, passed on retry):
      // the pixel read pure cream (245,240,232) while the footer-bottom check
      // above, read moments earlier from `m`, passed. Measured 17/11 (MEH-3051):
      // cream there needs the footer's bottom ABOVE the screen's bottom, which
      // `m` had just ruled out, so the page moved between `m` and the
      // screenshot (what moved is not established; the first attempt has no
      // trace). The pixel is therefore read in the same poll as a fresh
      // footer-bottom reading, with the page held at its foot, and only a pixel
      // taken while the footer IS at the screen edge counts. The MEH-2824 strip
      // (body padding under the footer) is a static layout: the footer never
      // reaches the edge and the pixel stays cream, so this still reds on it.
      const bg = rgb(m.bodyBg);
      let edge: number[] = [];
      let footerGap: number | null = null;
      const edgeDistance = async () => {
        footerGap = await page.evaluate(() => {
          window.scrollTo(0, document.documentElement.scrollHeight);
          const f = document.querySelector("footer[data-site-footer]");
          return f ? Math.round(f.getBoundingClientRect().bottom - innerHeight) : null;
        });
        // MEH-3080: the tab bar is a flat, opaque, full-width bar now, so the
        // screen's last row is the bar itself. The strip this test exists for
        // would show between the footer and the bar: read the pixel right
        // above the bar's top edge.
        // A page may stack its own fixed bar on top of it (/join's «מצטרפים»
        // bar): walk up from the tab bar past every fixed layer at x=2.
        const barTop = await page.evaluate(() => {
          const nav = document.querySelector('[data-testid="bottom-nav"]');
          let y = nav ? Math.floor(nav.getBoundingClientRect().top) : innerHeight;
          const inFixed = (el: Element | null) => {
            for (let e = el; e && e !== document.body; e = e.parentElement) {
              if (getComputedStyle(e).position === "fixed") return e;
            }
            return null;
          };
          for (let guard = 0; guard < 10; guard++) {
            const layer = inFixed(document.elementFromPoint(2, y - 3));
            if (!layer) break;
            y = Math.floor(layer.getBoundingClientRect().top);
          }
          return y;
        });
        edge = await pixel(page, 2, Math.min(barTop, PHONE.height) - 3);
        return footerGap !== null && Math.abs(footerGap) <= 1
          ? Math.max(...edge.map((c, i) => Math.abs(c - bg[i])))
          : -1;
      };
      await expect(async () => {
        expect(await edgeDistance(), `bottom-edge pixel ${edge} vs background ${bg}, footer gap ${footerGap}`).toBeGreaterThan(40);
      }).toPass({ timeout: 5_000 });
      // The last line of footer text is still readable above the nav.
      expect.soft(m.lastTextBottom, "last footer line clears the nav").toBeLessThanOrEqual(m.navTop!);
    });
  }

  // MEH-3198: /map renders no site footer, and its shell already fills the
  // viewport (calc(100dvh - header)), so the body reserve only added a scroll —
  // measured 80px on a phone. The map shell drops it (globals.css). This test
  // used to assert the reserve stayed on <body> here; that was the bug.
  test("/map: no site footer, no body reserve, the page does not scroll", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
    await page.goto("/he/map");
    await expect(mapShell(page, "mobile")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("footer[data-site-footer]")).toHaveCount(0);
    // Control: the reserve is live on this page (BottomNav published its height),
    // so a zero below is the rule, not an unset variable.
    await expect.poll(() => rootVar(page, "--bottom-nav-clearance"), { timeout: 10_000 }).not.toBe("");
    expect(await page.evaluate(() => parseFloat(getComputedStyle(document.body).paddingBottom)), "body carries no bottom reserve on /map").toBe(0);
    // Polled: the shell's height is calc(100dvh - header) with the header
    // measured after mount, so the first frames can overflow by a few px
    // (seen: 18px once on CI) before the measurement lands.
    await expect
      .poll(() => page.evaluate(() => document.scrollingElement!.scrollHeight - innerHeight), {
        message: "nothing to scroll below the map",
        timeout: 5_000,
      })
      .toBeLessThanOrEqual(1);
  });

  // MEH-3198 follow-up: with the cookie banner up on a phone, the reserve is
  // the banner alone (not nav + banner), and the near-me pill at the bottom of
  // the map can still be scrolled clear of the banner and tapped.
  test("/map with the cookie banner up: reserve = banner, near-me pill reachable", async ({ page }) => {
    await page.goto("/he/map");
    await expect(mapShell(page, "mobile")).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => rootVar(page, "--cookie-banner-h"), { timeout: 10_000 }).not.toMatch(/^(|0px)$/);
    await expectReserveIsBanner(page);
    // trial: actionability only (no click side effects) — fails if the banner covers the pill.
    await inMain(page, "map-near-me-pill").click({ trial: true, timeout: 5_000 });
  });
});

test.describe("MEH-2824 · desktop unchanged", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  // MEH-4300: no nav reserve on desktop, but the chat launcher's 72px (24px
  // from the bottom + its 48px pill), inside the green footer: without it the
  // launcher covered «צרו קשר» and «הגדרות עוגיות» at the end of every page.
  // The 72px is fixed CSS, not published by the lazy widget (which made the
  // page grow 72px after Back, spec 58), so the widget's var stays empty.
  test("/he/join: on desktop the footer reserves the chat launcher's room only", async ({ page }) => {
    await settle(page, "/he/join");
    await expect(page.getByTestId("chat-launcher")).toBeVisible({ timeout: 10_000 });
    expect(await rootVar(page, "--chat-fab-clearance")).toBe("");
    const m = await page.evaluate(() => ({
      body: getComputedStyle(document.body).paddingBottom,
      footer: getComputedStyle(document.querySelector("footer[data-site-footer]")!).paddingBottom,
    }));
    expect(m).toEqual({ body: "0px", footer: "72px" });
  });

  // MEH-4300 (spec 58): the business page has no launcher, and it still keeps
  // the same 72px, so leaving it with Back does not change the next page's
  // height. With the reserve tied to the launcher this read 0px.
  test("a business page: on desktop the footer keeps the same 72px with no launcher", async ({ page, request }) => {
    const res = await request.get("/api/producers");
    expect(res.ok(), "GET /producers must respond 2xx").toBeTruthy();
    const slug = ((await res.json()) as Array<{ slug?: string }>).map((p) => p.slug).find(Boolean);
    expect(slug, "the seeded backend must list a business with a slug").toBeTruthy();
    // Not settle(): it waits for the launcher, which this page never has. The
    // reserve is static CSS, so the first frame already carries it.
    await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
    await page.goto(`/he/${slug}`);
    await expect(page.locator("footer[data-site-footer]")).toHaveCount(1, { timeout: 15_000 });
    const footer = await page.evaluate(
      () => getComputedStyle(document.querySelector("footer[data-site-footer]")!).paddingBottom,
    );
    expect(footer).toBe("72px");
  });

  // MEH-3198: with the cookie banner up the body reserve on /map is the
  // banner's height and nothing more — the banner floats over the bottom of
  // the map, so that much scroll is what lets its last row be reached. The
  // banner is left showing (no consent stored), so the reserve is live.
  test("/map with the cookie banner up: the reserve is the banner only", async ({ page }) => {
    await page.goto("/he/map");
    await expect(mapShell(page, "desktop")).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => rootVar(page, "--cookie-banner-h"), { timeout: 10_000 }).not.toMatch(/^(|0px)$/);
    await expectReserveIsBanner(page);
  });
});
