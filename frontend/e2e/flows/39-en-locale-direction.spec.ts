import { test, expect } from "./_cloudinary-stub";

/**
 * MEH-1892 — the computed-direction half of the guard.
 *
 * The vitest sibling (`__tests__/EnLocaleDirection.test.js`) asserts the
 * cascade SHAPE — that no `direction` rule sits on a bare `html` selector.
 * It cannot assert the OUTCOME: jsdom gives the `dir` attribute precedence
 * over the author stylesheet, the opposite of a real engine, so it reports
 * `ltr` on /en even against the broken stylesheet. Measured, not assumed.
 *
 * This is where a real browser resolves it. Both cases are required: the /en
 * one is the fix, and the / one is the control that a fix which simply deleted
 * the rule would fail.
 */
test.describe("MEH-1892 — base direction follows the locale", () => {
  test("/en renders LTR end to end", async ({ page }) => {
    await page.goto("/en");
    const html = page.locator("html");
    await expect(html).toHaveAttribute("dir", "ltr");
    const computed = await page.evaluate(
      () => getComputedStyle(document.documentElement).direction,
    );
    expect(computed, "the stylesheet must not override the dir attribute").toBe(
      "ltr",
    );
  });

  test("/ still renders RTL", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const computed = await page.evaluate(
      () => getComputedStyle(document.documentElement).direction,
    );
    expect(computed, "Hebrew is the RTL default and must stay RTL").toBe("rtl");
  });

  // The root was right and the map's filter row still ran backwards: it pinned
  // rtl on itself. The first chip sits at the page's own start in each language.
  for (const { path, side, reads } of [{ path: "/en/map", side: "left", reads: 1 }, { path: "/map", side: "right", reads: -1 }]) {
    test(`${path}: the first filter chip is on the ${side}`, async ({ page }) => {
      await page.goto(path);
      const chips = page.locator("[data-roving-chip]:visible");
      await expect(chips.nth(1)).toBeVisible();
      const [first, second] = await Promise.all([chips.nth(0).boundingBox(), chips.nth(1).boundingBox()]);
      expect((second!.x - first!.x) * reads, "the second chip comes after the first, the way the page reads").toBeGreaterThan(0);
    });
  }

  // jsdom has no bidi. A Hebrew sentence a business wrote ends on its left on
  // /en too, and the paragraph itself stays on the page's side.
  test("/en: Hebrew text keeps its full stop at its own end", async ({ page }) => {
    await page.goto("/en");
    const r = await page.evaluate(() => {
      const p = document.createElement("p");
      p.lang = "he";
      p.style.width = "600px";
      p.textContent = "ירקות מהשדה.";
      document.body.append(p);
      const rect = (from: number, to: number) => {
        const range = document.createRange();
        range.setStart(p.firstChild!, from);
        range.setEnd(p.firstChild!, to);
        return range.getBoundingClientRect();
      };
      const out = { stop: rect(11, 12).left, word: rect(0, 5).left, text: rect(0, 12).left, box: p.getBoundingClientRect().left };
      p.remove();
      return out;
    });
    expect(r.stop, "the full stop is left of the first word").toBeLessThan(r.word);
    expect(r.text - r.box, "the paragraph starts at the page's side").toBeLessThan(2);
  });

  // The browser draws a line-clamp «…» past the end of the last line. With
  // Hebrew set on the left that is outside the box, so clamped text is left as is.
  test("/en: Hebrew cut to a few lines still shows that it is cut", async ({ page }) => {
    await page.goto("/en");
    const bidi = await page.evaluate(() => {
      const read = (className: string) => {
        const p = document.createElement("p");
        p.lang = "he";
        p.className = className;
        document.body.append(p);
        const value = getComputedStyle(p).unicodeBidi;
        p.remove();
        return value;
      };
      return { plain: read(""), clamped: read("line-clamp-2") };
    });
    expect(bidi.plain).toBe("plaintext");
    expect(bidi.clamped).not.toBe("plaintext");
  });
});

// MEH-4467: the hint of a field typed left to right follows its own language.
// A hint has no box of its own in the DOM, so its side is read off a picture. Firefox (not run here) ignores the rule.

for (const [path, side, other] of [["/forgot-password", "right", "left"], ["/en/forgot-password", "left", "right"]] as const) {
  test(`${path}: a hint in an empty email field sits on the ${side}`, async ({ page }) => {
    await page.goto(path);
    const field = page.getByTestId("forgot-email");
    await expect(field).toBeVisible();
    // What is typed stays left to right in both languages.
    await expect(field).toHaveCSS("direction", "ltr");
    // The email field has no hint of its own (EmailField.jsx), so the page's rule is read with one put in.
    await field.evaluate((el, hint) => el.setAttribute("placeholder", hint), side === "right" ? "כתובת המייל" : "Your email");
    const png = (await field.screenshot()).toString("base64");
    const ink = await page.evaluate(async (data) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(img, 0, 0);
      // A strip through the middle, away from the border and its corners.
      const edge = Math.round(img.width * 0.02);
      const { data: px, width } = ctx.getImageData(edge, Math.round(img.height * 0.25), img.width - 2 * edge, Math.round(img.height * 0.5));
      const count = { left: 0, right: 0 };
      for (let i = 0; i < px.length; i += 4) {
        const x = (i / 4) % width;
        if (px[i] + px[i + 1] + px[i + 2] < 540) count[x < width / 2 ? "left" : "right"] += 1;
      }
      return count;
    }, png);
    expect(ink[side], `no hint drawn on the ${side}`).toBeGreaterThan(20);
    expect(ink[side], `the hint sits on the ${other}`).toBeGreaterThan(ink[other] * 2);
  });
}
