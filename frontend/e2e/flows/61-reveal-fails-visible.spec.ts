import { test, expect, type Page } from "./_cloudinary-stub";
import { REVEAL_GATE_TIMEOUT_MS } from "../../lib/reveal-gate-inline";
import { layoutSettled } from "./_layout-settled";

/**
 * MEH-4135 — the FadeInSection reveal fails visible.
 *
 * Before, `.reveal.reveal-fade` was opacity 0 straight from the server HTML,
 * and only the browser's observer brought it back. On v1.5.28 a ref that
 * watched nothing left «אודות» on every business page invisible (MEH-4129).
 * Now a block is hidden only under html[data-reveal], which an inline head
 * script (lib/reveal-gate-inline.js) sets when the browser can run the reveal
 * and removes if the app never hydrates.
 *
 * Three cases, each read from computed styles in a real browser:
 *   1. JavaScript off → every block drawn at opacity 1, no transform.
 *   2. The app's JS never loads (its .js chunks aborted, CSS kept: fault injection of the
 *      subject, not an API mock) → blocks start hidden (the control: the
 *      instrument sees a hidden block) and are visible after the gate's
 *      timeout.
 *   3. Happy path → a block below the fold is still hidden until it is
 *      scrolled to, then fades in: the reveal was not switched off.
 *   4. A page with no FadeInSection (/login) keeps the gate past its
 *      timeout once the app runs (components/RevealReady.jsx).
 *
 * The config runs with reducedMotion "reduce", under which blocks are never
 * hidden at all; these cases set "no-preference" so the gate is exercised.
 * /about is a static page: no backend data decides what is on it.
 *
 * The load guard is off for case 2 only: it aborts every script chunk, and
 * the guard would (rightly) red on the failed loads it is told to cause.
 *
 * Shown failing (PR body): on the staging CSS, cases 1 and 2 are red (blocks
 * stay at opacity 0).
 */

const PATH = "/about";

/** Opacity and transform of every `.reveal` block on the page. */
async function reveals(page: Page) {
  return page.locator(".reveal").evaluateAll((els) =>
    els.map((el) => {
      const cs = getComputedStyle(el);
      return { opacity: cs.opacity, transform: cs.transform };
    }),
  );
}

test.describe("MEH-4135 FadeInSection fails visible", () => {
  test.use({ reducedMotion: "no-preference" });

  test.describe("JavaScript off", () => {
    test.use({ javaScriptEnabled: false });

    test("every block is drawn in place", async ({ page }) => {
      await page.goto(PATH);
      const all = await reveals(page);
      expect(
        all.length,
        "control: /about has FadeInSection blocks",
      ).toBeGreaterThan(2);
      expect(
        all.filter((r) => r.opacity !== "1"),
        "blocks below opacity 1",
      ).toEqual([]);
      expect(
        all.filter((r) => r.transform !== "none"),
        "blocks still slid down",
      ).toEqual([]);
    });
  });

  test.describe("the app's JS never loads", () => {
    test.use({ loadGuard: "off" });

    test("blocks show after the gate's timeout", async ({ page }) => {
      await page.route("**/_next/static/chunks/**/*.js", (route) =>
        route.abort(),
      );
      // Control, read in the page at DOMContentLoaded (not after a round
      // trip, which a loaded runner could stretch past the gate's timeout):
      // the gate did hide something, so a pass below is the failsafe working
      // and not a page that never hid anything.
      await page.addInitScript(() => {
        document.addEventListener("DOMContentLoaded", () => {
          const els = [...document.querySelectorAll(".reveal")];
          (window as unknown as { __ctl: unknown }).__ctl = {
            count: els.length,
            hidden: els.filter((el) => getComputedStyle(el).opacity === "0")
              .length,
            gate: document.documentElement.hasAttribute("data-reveal"),
          };
        });
      });
      await page.goto(PATH, { waitUntil: "domcontentloaded" });
      const ctl = await page.evaluate(
        () =>
          (
            window as unknown as {
              __ctl: { count: number; hidden: number; gate: boolean };
            }
          ).__ctl,
      );
      expect(
        ctl.count,
        "control: /about has FadeInSection blocks",
      ).toBeGreaterThan(2);
      expect(ctl.gate, "control: the gate set data-reveal").toBe(true);
      expect(ctl.hidden, "control: a block starts hidden").toBeGreaterThan(0);
      await expect
        .poll(
          async () =>
            (await reveals(page)).filter((r) => r.opacity !== "1").length,
          {
            timeout: REVEAL_GATE_TIMEOUT_MS + 5_000,
          },
        )
        .toBe(0);
      expect(
        await page.evaluate(() =>
          document.documentElement.hasAttribute("data-reveal"),
        ),
      ).toBe(false);
    });
  });

  test("happy path: a block below the fold still fades in when scrolled to", async ({
    page,
  }) => {
    await page.goto(PATH);
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as { __revealReady?: boolean }).__revealReady === true,
        ),
      )
      .toBe(true);
    // MEH-4140: measure after the page stops moving, and pick a block that is
    // below the fold AND still hidden then. Reading the last block's position
    // right after hydration flaked once a block was in view at that moment.
    const blocks = page.locator(".reveal.reveal-fade");
    await layoutSettled(blocks.last());
    const idx = await blocks.evaluateAll((els) =>
      els.findIndex(
        (el) =>
          el.getBoundingClientRect().top > window.innerHeight &&
          getComputedStyle(el).opacity === "0",
      ),
    );
    expect(
      idx,
      "control: a block below the fold is still hidden",
    ).toBeGreaterThanOrEqual(0);
    const target = blocks.nth(idx);
    await target.scrollIntoViewIfNeeded();
    await expect
      .poll(() => target.evaluate((el) => getComputedStyle(el).opacity))
      .toBe("1");
    // The gate stayed: the app hydrated, so the reveal is still in charge.
    expect(
      await page.evaluate(() =>
        document.documentElement.hasAttribute("data-reveal"),
      ),
    ).toBe(true);
  });

  test("a page without FadeInSection keeps the gate once the app runs", async ({
    page,
  }) => {
    // /login has no reveal block; the visitor who stays there past the
    // timeout and then opens a page that has them must still get the fade.
    await page.goto("/login");
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as { __revealReady?: boolean }).__revealReady === true,
        ),
      )
      .toBe(true);
    // Prove the removal did NOT happen: wait for it with a bound and require
    // the wait to time out (testing.md: to prove something did not happen).
    const removed = await page
      .waitForFunction(
        () => !document.documentElement.hasAttribute("data-reveal"),
        undefined,
        {
          timeout: REVEAL_GATE_TIMEOUT_MS + 1_500,
        },
      )
      .then(() => true)
      .catch(() => false);
    expect(removed, "data-reveal was removed although the app ran").toBe(false);
  });
});

/**
 * 26/12: /producers draws a plain search form for a visitor whose scripts never
 * run. It came in after 4 s and left when the app started, so with slow scripts
 * «סינון» moved 56px twice, and a tap landed beside it. Slow is not broken.
 */
test.describe("/producers: the search form for a page without scripts", () => {
  const FORM = "[data-discovery-search-fallback]";
  const SCRIPTS = "**/_next/static/**/*.js";

  test.describe("scripts slower than the gate", () => {
    test.use({ loadGuard: "off" });

    test("the filter row stays where it was drawn", async ({ page }) => {
      test.slow(); // the scripts are held on purpose, longer than the gate
      await page.addInitScript(() => {
        const tops: number[] = [];
        (window as unknown as { __tops: number[] }).__tops = tops;
        const read = () => {
          const bar = document.querySelector("[data-discovery-bar], [data-testid=producers-sticky-controls]");
          const box = bar?.getBoundingClientRect();
          if (box?.height && tops.at(-1) !== Math.round(box.top)) tops.push(Math.round(box.top));
          requestAnimationFrame(read);
        };
        requestAnimationFrame(read);
      });
      await page.route(SCRIPTS, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, REVEAL_GATE_TIMEOUT_MS + 2_000));
        await route.continue();
      });
      await page.goto("/producers");
      await expect.poll(() => page.evaluate(() => (window as { __revealReady?: boolean }).__revealReady === true), { timeout: 45_000 }).toBe(true);
      await layoutSettled(page.locator("[data-discovery-bar], [data-testid=producers-sticky-controls]").first());
      const tops = await page.evaluate(() => (window as unknown as { __tops: number[] }).__tops);
      expect(tops.length, "control: the row was read").toBeGreaterThan(0);
      expect(Math.max(...tops) - Math.min(...tops), `tops of the row: ${tops.join(", ")}`).toBeLessThanOrEqual(10);
    });

    test("scripts that never arrive: the form shows", async ({ page }) => {
      await page.route(SCRIPTS, (route) => route.abort());
      await page.goto("/producers");
      await expect(page.locator(FORM).first()).toBeVisible({ timeout: REVEAL_GATE_TIMEOUT_MS + 10_000 });
    });
  });
});
