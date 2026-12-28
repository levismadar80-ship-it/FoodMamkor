import { errors, type Locator } from "@playwright/test";
import { test, expect, type Page } from "./_cloudinary-stub";
import { seenState, expectSeen } from "./_seen";

/**
 * MEH-4131 — self-test for `expectSeen` / `seenState` (e2e/flows/_seen.ts).
 * A helper that never goes red proves nothing, so each of its three checks
 * gets a page that must fail on exactly that check, and one clean page that
 * must pass. The real implementation runs on `page.setContent` fixtures, plus
 * two cases on the real /about page and its real FadeInSection CSS: a reveal
 * that runs passes, and the same block with its reveal undone fails on (b).
 * That second case is the v1.5.28 bug (MEH-4129): a block that stayed at
 * opacity 0 while `toBeVisible()` stayed green.
 */

function doc(body: string): string {
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>בדיקה</title>
<style>body{margin:0;font:16px sans-serif;background:#f5f0e8}</style></head>
<body>${body}</body></html>`;
}

async function load(page: Page, body: string) {
  await page.setContent(doc(body), { waitUntil: "load" });
}

/** Replace just the geometry IPC, not the locator or the polling assertion. */
function withEvaluationError(target: Locator, error: Error, repeat = false): Locator {
  let first = true;
  return new Proxy(target, {
    get(locator, key) {
      const value = Reflect.get(locator, key);
      if (key === "evaluate") {
        return (...args: unknown[]) => {
          if (first || repeat) {
            first = false;
            return Promise.reject(error);
          }
          return Reflect.apply(value, locator, args);
        };
      }
      return typeof value === "function" ? value.bind(locator) : value;
    },
  });
}

test.describe("expectSeen self-test (MEH-4131)", () => {
  test("a transient evaluation timeout is polled again before visibility passes", async ({ page }) => {
    await load(page, `<p id="t">טקסט</p>`);
    const target = withEvaluationError(page.locator("#t"), new errors.TimeoutError("synthetic evaluation timeout"));
    await expectSeen(target, "transient sample");
  });

  test("permanent sampling timeout fails and other evaluation errors surface", async ({ page }) => {
    await load(page, `<p id="t">טקסט</p>`);
    const locator = page.locator("#t");
    const timedOut = withEvaluationError(locator, new errors.TimeoutError("synthetic evaluation timeout"), true);
    await expect(expectSeen(timedOut, "never sampled", 1_500)).rejects.toThrow(/not sampled before locator evaluation timed out/);
    const broken = withEvaluationError(locator, new Error("synthetic browser evaluation failure"));
    await expect(expectSeen(broken, "broken evaluation")).rejects.toThrow(/synthetic browser evaluation failure/);
  });

  test("a plain visible block is seen", async ({ page }) => {
    await load(page, `<p id="t">טקסט</p>`);
    expect(await seenState(page.locator("#t"))).toBe("ok");
    await expectSeen(page.locator("#t"), "plain block");
  });

  test("(b) a wrapper at opacity 0 hides a child whose own opacity is 1", async ({ page }) => {
    await load(page, `<section style="opacity:0"><div><p id="t">טקסט</p></div></section>`);
    // toBeVisible() is green here: the gap this helper closes.
    await expect(page.locator("#t")).toBeVisible();
    expect(await seenState(page.locator("#t"))).toMatch(/^\(b\) opaque: <section> has opacity 0$/);
  });

  test("(b) visibility hidden on an ancestor (inherited by the block)", async ({ page }) => {
    await load(page, `<div id="w" style="visibility:hidden"><p id="t">טקסט</p></div>`);
    // visibility inherits, so the block's own computed value is already hidden.
    expect(await seenState(page.locator("#t"))).toMatch(/^\(b\) opaque: <p#t> has visibility hidden$/);
  });

  test("(c) a block covered by an overlay", async ({ page }) => {
    await load(
      page,
      `<p id="t">טקסט</p><div id="cover" style="position:fixed;inset:0;background:#fff"></div>`,
    );
    await expect(page.locator("#t")).toBeVisible();
    expect(await seenState(page.locator("#t"))).toMatch(/^\(c\) on-top: <div#cover> is at the centre/);
  });

  test("(a) a block off-screen that no scroll can reach", async ({ page }) => {
    await load(page, `<p id="t" style="position:fixed;top:-500px;inset-inline-start:0">טקסט</p>`);
    expect(await seenState(page.locator("#t"))).toMatch(/^\(a\) in-viewport:/);
  });

  test("(a) a block of zero size", async ({ page }) => {
    await load(page, `<p id="t" style="height:0;overflow:hidden;margin:0">טקסט</p>`);
    expect(await seenState(page.locator("#t"))).toMatch(/^\(a\) in-viewport:/);
  });

  test("(a) a missing element fails as not attached, inside the poll timeout", async ({ page }) => {
    await load(page, `<p id="t">טקסט</p>`);
    expect(await seenState(page.locator("#nope"))).toBe("(a) in-viewport: element not attached");
    const t0 = Date.now();
    await expect(expectSeen(page.locator("#nope"), "missing block", 1_500)).rejects.toThrow(/not attached/);
    expect(Date.now() - t0).toBeLessThan(10_000);
  });

  test("a block on screen under a fixed bottom bar is scrolled clear and seen", async ({ page }) => {
    const H = page.viewportSize()!.height;
    await load(
      page,
      `<div style="height:${H - 60}px"></div><p id="t" style="height:40px;margin:0">טקסט</p>
       <div style="height:2000px"></div>
       <nav id="bar" style="position:fixed;bottom:0;inset-inline:0;height:72px;background:#fff"></nav>`,
    );
    // Without the re-scroll this block reads (c) under <nav#bar>.
    await expectSeen(page.locator("#t"), "block under a fixed bar");
  });

  test("a tall block half below the fold is seen", async ({ page }) => {
    const H = page.viewportSize()!.height;
    await load(page, `<div style="height:${Math.round(H / 2)}px"></div><p id="t" style="height:${H}px;margin:0">טקסט</p>`);
    await expectSeen(page.locator("#t"), "tall block");
  });

  test("a block below the fold is scrolled to and seen", async ({ page }) => {
    await load(page, `<div style="height:3000px"></div><p id="t">טקסט</p>`);
    await expectSeen(page.locator("#t"), "below-the-fold block");
  });

  test("a fade that finishes passes; the poll waits for it", async ({ page }) => {
    await load(
      page,
      `<p id="t" style="opacity:0;transition:opacity .4s">טקסט</p>
       <script>requestAnimationFrame(()=>requestAnimationFrame(()=>{document.getElementById('t').style.opacity='1'}))</script>`,
    );
    await expectSeen(page.locator("#t"), "fading block");
  });

  test("expectSeen fails, naming the check, when the block never shows", async ({ page }) => {
    await load(page, `<section style="opacity:0"><p id="t">טקסט</p></section>`);
    const err = await expectSeen(page.locator("#t"), "hidden block", 1_500).then(
      () => null,
      (e: Error) => e,
    );
    expect(err, "expectSeen must throw on a block at opacity 0").not.toBeNull();
    expect(String(err?.message)).toContain("hidden block must be seen by the visitor");
    expect(String(err?.message)).toContain("(b) opaque");
  });

  test.describe("anchored to the real FadeInSection on /about", () => {
    // The config runs with reducedMotion "reduce", under which MEH-4135 never
    // hides a reveal block, so the MEH-4129 pose below could not reach
    // opacity 0. Run these two as a visitor with motion on, like
    // 61-reveal-fails-visible.spec.ts does.
    test.use({ reducedMotion: "no-preference" });

    test("a real scroll reveal is seen once it runs", async ({ page }) => {
      await page.goto("/about");
      const blocks = page.locator("#main-content .reveal");
      await expect(blocks.first()).toBeAttached({ timeout: 15_000 });
      await expectSeen(blocks.last(), "last /about reveal block");
    });

    test("the same block with its reveal undone fails on (b) — the MEH-4129 state", async ({ page }) => {
      await page.goto("/about");
      const block = page.locator("#main-content .reveal.reveal-fade").first();
      await expectSeen(block, "first /about reveal block");
      // Put the block back in the pose FadeInSection gives it before the
      // reveal: the class the never-firing useInView never added (MEH-4129).
      await block.evaluate((el) => el.classList.remove("reveal-shown"));
      await expect(block).toBeVisible();
      await expect.poll(() => seenState(block)).toMatch(/^\(b\) opaque: <[^>]+> has opacity 0$/);
    });
  });
});
