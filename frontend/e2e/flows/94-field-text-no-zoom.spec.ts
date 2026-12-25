import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import postcss from "postcss";
import tailwindcss from "tailwindcss";
import { test, expect, freshContext, type Page } from "./_cloudinary-stub";

/**
 * MEH-4835 — iPhone Safari zooms the page in when a tapped field's text is
 * under 16px, and leaves it zoomed. On a phone every field must compute to at
 * least 16px; on a computer the field keeps its own size (`text-sm` = 14px).
 *
 * The real `app/globals.css`, compiled by Tailwind with the repo's config, on a
 * `setContent` fixture: no server, no network. The fixture uses the classes the
 * site uses (components/ui/field.jsx size sm, the chat box, a field with no size
 * class inside a `text-sm` parent, and a `text-lg` field that must stay larger).
 */

const FRONTEND = path.resolve(__dirname, "..", "..");
const tailwindConfig = createRequire(__filename)(path.join(FRONTEND, "tailwind.config.js"));

let css = "";

test.beforeAll(async () => {
  const source = readFileSync(path.join(FRONTEND, "app", "globals.css"), "utf8");
  const fixtureClasses = "text-2xs text-sm text-xs text-lg md:text-sm sm:text-sm";
  const result = await postcss([
    tailwindcss({ ...tailwindConfig, content: [{ raw: fixtureClasses, extension: "html" }] }),
  ]).process(source, { from: path.join(FRONTEND, "app", "globals.css") });
  css = result.css;
});

const FIELDS = `
  <input id="sm" class="text-sm" type="text">
  <input id="xs" class="text-xs" type="search">
  <textarea id="ta" class="text-sm"></textarea>
  <select id="sel" class="text-sm"><option>א</option></select>
  <div class="text-sm"><input id="inherit" type="text"></div>
  <input id="lg" class="text-lg" type="text">
  <input id="base-md-sm" class="md:text-sm" type="text">
  <input id="sm-sm" class="text-base sm:text-sm" type="text">
  <input id="xxs" class="text-2xs" type="text">
  <input id="file" class="text-sm" type="file">
`;

async function sizes(page: Page, width: number) {
  await page.setViewportSize({ width, height: 800 });
  await page.setContent(
    `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head>
<body>${FIELDS}</body></html>`,
  );
  return page.evaluate(() =>
    Object.fromEntries(
      ["sm", "xs", "ta", "sel", "inherit", "lg", "base-md-sm", "sm-sm", "xxs", "file"].map((id) => [
        id,
        parseFloat(getComputedStyle(document.getElementById(id) as Element).fontSize),
      ]),
    ),
  );
}

// Each test opens its own context, so the answer does not depend on the project
// (desktop, mobile, webkit-iphone13): pointer and touch are part of the subject.
const MOUSE = { hasTouch: false, isMobile: false };
const TOUCH = { hasTouch: true, isMobile: true };
const SMALL = ["sm", "xs", "ta", "sel", "inherit", "base-md-sm", "sm-sm", "xxs"];

test.describe("form fields do not make iPhone Safari zoom (MEH-4835)", () => {
  test("on a phone (390) every field is at least 16px, a larger one stays larger", async ({ browser }) => {
    const ctx = await freshContext(browser, TOUCH);
    const s = await sizes(await ctx.newPage(), 390);
    for (const id of SMALL) expect(s[id], `#${id} on a phone`).toBeGreaterThanOrEqual(16);
    expect(s.lg, "#lg keeps text-lg").toBe(18);
    expect(s.file, "a file picker never zooms, so it keeps its size").toBe(14);
    await ctx.close();
  });

  test("on a touch screen held sideways (1280) every field is still at least 16px", async ({ browser }) => {
    const ctx = await freshContext(browser, TOUCH);
    const s = await sizes(await ctx.newPage(), 1280);
    for (const id of SMALL) expect(s[id], `#${id} on a wide touch screen`).toBeGreaterThanOrEqual(16);
    await ctx.close();
  });

  test("a narrow mouse window (390) is lifted too", async ({ browser }) => {
    const ctx = await freshContext(browser, MOUSE);
    const s = await sizes(await ctx.newPage(), 390);
    for (const id of SMALL) expect(s[id], `#${id} at 390`).toBeGreaterThanOrEqual(16);
    await ctx.close();
  });

  test("on a computer with a mouse (1280) the fields keep their own size", async ({ browser }) => {
    const ctx = await freshContext(browser, MOUSE);
    const s = await sizes(await ctx.newPage(), 1280);
    expect(s.sm).toBe(14);
    expect(s.xs).toBe(12);
    expect(s["base-md-sm"]).toBe(14);
    expect(s["sm-sm"]).toBe(14);
    expect(s.lg).toBe(18);
    await ctx.close();
  });
});
