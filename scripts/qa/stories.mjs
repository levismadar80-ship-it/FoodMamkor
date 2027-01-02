#!/usr/bin/env node
// @ts-check
/**
 * stories — opens every Storybook story in a browser and tries what a page
 * rarely shows (MEH-4467).
 *
 * Module:   scripts/qa/stories.mjs
 * Purpose:  vitest draws the stories with no layout and no colours, and
 *           Storybook's own accessibility panel reports only to whoever opens
 *           it. Every story, light and dark:
 *             axe      WCAG A and AA, the same tags as 12-axe-a11y.spec.ts
 *             hover    the letters still have contrast under a mouse
 *             open     what a press opens is scanned too
 *             focus    every control shows a ring when Tab lands on it
 *             long     320px wide, long words: nothing runs off the side or is cut
 *             big      letters at 200%: the same
 *             system   high-contrast mode: a button still has an edge
 * Does NOT: compare with yesterday's picture; same-look.mjs and the VRT specs
 *           look at the real pages.
 * Usage:    npm run storybook:build && node ../scripts/qa/stories.mjs storybook-static (in frontend/)
 *           A second word opens only the stories whose name has it.
 * Exit:     0 clean · 1 a fault, or a story file missing from the build
 */
import { createReadStream, existsSync, readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import path from "node:path";

const root = path.resolve(process.argv[2] ?? "storybook-static");
const need = createRequire(path.resolve("package.json"));
const { chromium } = need("@playwright/test");
const { AxeBuilder } = need("@axe-core/playwright");

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const CONTROLS = "#storybook-root :is(a[href], button, summary, input, select, textarea, [tabindex='0']):not(:disabled, [tabindex='-1']), [role=dialog] :is(a[href], button, input, select, textarea):not(:disabled, [tabindex='-1'])";
const LONG = "התאמה־אישית־ארוכה־במיוחד של הזמנה לאיסוף עצמי ביום שישי";

/** Runs in the page: what is wider than the screen, or cut inside its own box. */
function cut() {
  const wide = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  /** @type {string[]} */
  const out = [];
  if (wide > 1) {
    const past = [...document.querySelectorAll("#storybook-root *, [role=dialog] *")].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.left < -1 || r.right > document.documentElement.clientWidth + 1); });
    out.push(`${wide}px wider than the screen: ${past.at(-1)?.closest("[data-state]")?.getAttribute("data-state") ?? ""} ${past.at(-1)?.outerHTML.slice(0, 160)}`);
  }
  // Each word, against every box above it that hides what runs past its edge. Measured by the letters:
  // scrollWidth also counts a finger area drawn past the edge (.tap-area).
  const letters = document.createRange();
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement;
    if (!n.textContent?.trim() || !el?.closest("#storybook-root, [role=dialog]") || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    letters.selectNodeContents(n);
    const word = letters.getBoundingClientRect();
    if (!word.width) continue;
    for (let box = /** @type {HTMLElement | null} */ (el); box && box !== document.body; box = box.parentElement) {
      const css = getComputedStyle(box);
      if (css.clipPath !== "none" || box.clientWidth <= 1) break; // read out only
      const lines = css.webkitLineClamp !== "none";
      const edge = box.getBoundingClientRect();
      const x = css.overflowX === "hidden" || css.overflowX === "clip";
      const y = css.overflowY === "hidden" || css.overflowY === "clip";
      const past = Math.round(Math.max(edge.left - word.left, word.right - edge.right));
      const below = Math.round(Math.max(edge.top - word.top, word.bottom - edge.bottom));
      // «…» and a set number of lines are cut on purpose; a box that scrolls hides nothing.
      if (css.textOverflow === "ellipsis" || lines || ["auto", "scroll"].includes(css.overflowX) || ["auto", "scroll"].includes(css.overflowY)) break;
      if (x && past > 1) out.push(`${el.tagName.toLowerCase()} «${n.textContent.trim().slice(0, 30)}»: ${past}px cut at the side`);
      // Half a line: the tall line box of a one-line pill passes its edge with no letter touched.
      if (y && below > parseFloat(getComputedStyle(el).fontSize) / 2) out.push(`${el.tagName.toLowerCase()} «${n.textContent.trim().slice(0, 30)}»: ${below}px cut at the bottom`);
      if ((x && past > 1) || (y && below > 1)) break;
      if (css.position === "fixed") break;
    }
    // Not hidden, but out of its own button or pill.
    const own = el.closest("button, a, [data-slot], summary") ?? el;
    if (getComputedStyle(own).display !== "inline" && own.clientWidth > 1 && getComputedStyle(own).clipPath === "none") {
      const edge = own.getBoundingClientRect();
      const past = Math.round(Math.max(edge.left - word.left, word.right - edge.right));
      const hides = (() => { for (let b = /** @type {HTMLElement | null} */ (el); b; b = b === own ? null : b.parentElement) if (getComputedStyle(b).overflowX !== "visible") return true; return false; })();
      if (past > 1 && !hides) out.push(`${own.tagName.toLowerCase()} «${n.textContent.trim().slice(0, 30)}»: ${past}px of letters out of the box`);
    }
  }
  return out;
}

const server = createServer((req, res) => {
  const file = path.join(root, decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname));
  if (!file.startsWith(root) || !existsSync(file) || !path.extname(file)) return void res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[/** @type {keyof typeof TYPES} */ (path.extname(file))] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
});
await new Promise((ready) => server.listen(0, "127.0.0.1", () => ready(null)));
const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());

/** @type {Record<string, { importPath: string }>} */
const index = JSON.parse(readFileSync(path.join(root, "index.json"), "utf8")).entries;
const ids = Object.keys(index);
const only = process.argv[3] ?? "";
const jobs = ids.filter((id) => id.includes(only)).flatMap((id) => ["light", "dark"].map((theme) => ({ id, theme })));
const total = jobs.length / 2;
/** @type {Map<string, Set<string>>} */
const faults = new Map();
/** @param {string} what @param {string} where */
const fault = (what, where) => faults.set(what, (faults.get(what) ?? new Set()).add(where));

/** Colours fade in; read them when they have arrived. @param {import("@playwright/test").Page} page */
const still = (page) => page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
let controls = 0;
let opened = 0;

/** @param {{ id: string, theme: string }} job */
async function check({ id, theme }) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 3000 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  const at = `${id} (${theme})`;
  page.on("pageerror", (e) => fault(`threw: ${String(e).slice(0, 200)}`, at));
  const open = async () => {
    await page.goto(`http://127.0.0.1:${port}/iframe.html?id=${id}&viewMode=story&globals=theme:${theme};a11y.manual:!true`);
    await page.waitForFunction(() => document.documentElement.dir && document.querySelector("#storybook-root *, [role=dialog]"));
    await page.evaluate(() => document.fonts.ready);
  };
  await open();
  const axe = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  for (const v of axe.violations) for (const n of v.nodes) fault(`axe ${v.id}: ${n.html.slice(0, 140)}`, at);

  for (const control of await page.locator(CONTROLS).all()) {
    if (!(await control.isVisible())) continue;
    controls += 1;
    await control.hover({ force: true });
    await still(page);
    const { violations, incomplete } = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
    // Letters in the very colour of their ground: axe calls that «not sure».
    const same = incomplete.flatMap((v) => v.nodes).filter((n) => n.any.some((c) => c.data?.messageKey === "equalRatio"));
    for (const n of [...violations.flatMap((v) => v.nodes), ...same]) fault(`hover, contrast: ${n.html.slice(0, 140)}`, at);
  }
  await page.mouse.move(0, 0);

  // Handles, not locators: an opened one no longer matches, and a list of locators would skip its neighbour.
  for (const opener of await page.locator("#storybook-root :is([aria-expanded=false], details:not([open]) > summary)").elementHandles()) {
    if (!(await opener.isVisible())) continue;
    await opener.click();
    opened += 1;
    for (const v of (await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations) for (const n of v.nodes) fault(`opened, axe ${v.id}: ${n.html.slice(0, 140)}`, at);
    await page.keyboard.press("Escape");
  }

  // Known by their ground alone, which high contrast takes away. The chosen one has its own outline there (globals.css).
  const filled = new Set(await page.locator("#storybook-root button, [role=dialog] button").evaluateAll((all) => all.filter((el) => !el.matches("[aria-pressed=true], [aria-selected=true], [aria-checked=true]") && getComputedStyle(el).backgroundColor !== "rgba(0, 0, 0, 0)").map((el) => el.outerHTML)));
  for (const system of /** @type {const} */ (["none", "active"])) {
    await page.emulateMedia({ forcedColors: system });
    for (const control of await page.locator(CONTROLS).all()) {
      if (!(await control.isVisible())) continue;
      await control.scrollIntoViewIfNeeded();
      const own = await control.boundingBox();
      // A field hidden inside its label (a photo to choose) shows its ring on the label.
      const label = control.locator("xpath=ancestor::label[1]");
      const box = own && own.width < 4 && (await label.count()) ? await label.boundingBox() : own;
      if (!box) continue;
      const clip = { x: Math.max(0, box.x - 8), y: Math.max(0, box.y - 8), width: box.width + 16, height: box.height + 16 };
      const shot = () => still(page).then(() => page.screenshot({ clip }));
      await page.evaluate(() => /** @type {HTMLElement | null} */ (document.activeElement)?.blur());
      const before = await shot();
      await page.keyboard.press("Shift");
      await control.focus();
      // The picture, not the styles: a ring may be on the box, on its label or on a part inside it.
      // A button or a link has to show its own: a frame that lights up around a field is the field's.
      const ownRing = await control.evaluate((el) => {
        if (!el.matches("button, a, summary")) return true;
        const css = getComputedStyle(el);
        return (css.outlineStyle !== "none" && css.outlineWidth !== "0px") || css.boxShadow !== "none";
      });
      const ring = ownRing && !before.equals(await shot());
      const { edge, whole } = await control.evaluate((el) => {
        const css = getComputedStyle(el);
        return { edge: css.borderTopStyle !== "none" && css.borderTopWidth !== "0px", whole: el.outerHTML };
      });
      const name = whole.slice(0, 140);
      if (!ring) fault(`${system === "active" ? "high contrast, " : ""}nothing shows the focus: ${name}`, at);
      if (system === "active" && !edge && filled.has(whole)) fault(`high contrast, a button with no edge: ${name}`, at);
    }
  }
  await page.emulateMedia({ forcedColors: "none" });

  if (theme === "light") {
    await page.setViewportSize({ width: 320, height: 800 });
    await open();
    for (const what of await page.evaluate(cut)) fault(`320px: ${what}`, id);
    await page.evaluate((long) => {
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        // Not a letter for a day. A pill is nowrap because its word is short: it gets two words more, not a sentence.
        const short = (n.textContent ?? "").trim().length < 3 || (n.parentElement && getComputedStyle(n.parentElement).whiteSpace === "nowrap");
        if (short && /[א-ת]{3}/.test(n.textContent ?? "")) n.textContent = `${n.textContent?.trim()} ועוד קצת`;
        if (!short && /[א-ת]/.test(n.textContent ?? "")) n.textContent = long;
      }
    }, LONG);
    for (const what of await page.evaluate(cut)) fault(`long words: ${what}`, id);
    await open();
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    for (const what of await page.evaluate(cut)) fault(`letters at 200%: ${what}`, id);
  }
  await context.close();
}

await Promise.all([1, 2, 3, 4].map(async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) await check(job).catch((e) => fault(`did not open: ${String(e).slice(0, 200)}`, `${job?.id} (${job?.theme})`));
}));
await browser.close();
server.close();

console.log(`${total} stories, light and dark, ${controls} controls hovered and focused, ${opened} opened.`);
if (!total || (!controls && !only)) fault("nothing was checked", "every story");
// A build that dropped a story file would pass with the rest.
const written = new Set(readdirSync("stories").filter((name) => name.endsWith(".stories.jsx")));
const built = new Set(Object.values(index).map((entry) => path.basename(entry.importPath)));
for (const name of written) if (!built.has(name)) fault("a story file that is not in the build", name);
for (const [what, where] of faults) console.log(`\n${what}\n    ${[...where].join(", ")}`);
console.log(faults.size ? `\n${faults.size} to fix.` : "No fault.");
process.exitCode = faults.size ? 1 : 0;
