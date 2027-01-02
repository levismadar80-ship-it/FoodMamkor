/**
 * Module:   _page-looks
 * Purpose:  How a loaded page looks to someone on a phone, measured in one
 *           visit: controls a finger can hit, whole words, room above each
 *           heading, no sideways scroll on a tablet, text that can be read in
 *           dark mode, no sentence said on every row, the boxes of one row of
 *           a form on one line, no empty strip between two bands of one colour,
 *           and on the public and owner pages a button alone under a text in
 *           its place (DESIGN.md «A button alone»). One visit for all,
 *           because opening the page is what costs the time.
 * How:      94-every-page-big-text.spec.ts opens every page of ../axe-routes.ts
 *           at 375px and calls expectLooks() before it enlarges the text. A page
 *           a check does not hold yet is a row of ../sweep-pages.ts (NOT_YET),
 *           which only shrinks; the faults of such a page are not reported.
 * Does NOT: open a dialog, a menu or a second tab, or read /en
 *           (101-every-page-in-english.spec.ts does).
 * Related:  _cut-labels.ts · ../_screen-checks.mjs (CHECK 1, CHECK 3,
 *           headingSpaceChecks) · 68, 78, 80, 89: the controls of these finders
 * History:  MEH-4467 (creation).
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import type { ScanEntry, SweepRole } from "../axe-routes";
import { LOOKS, opens, sweepPages } from "../sweep-pages";
import { axeScan } from "../_axe-scan.mjs";
import { loneButtonPlaceChecks } from "../_lone-button-check.mjs";
import { emptyStripChecks } from "../_empty-strip-check.mjs";
import { entityCardChecks } from "../_entity-card-check.mjs";
import { headingSpaceChecks, repeatedCardChecks, runLayoutChecks } from "../_screen-checks.mjs";
import { CUT_ON_PURPOSE, cutLabels } from "./_cut-labels";
import { blockCounts, repeats, textStill } from "./_repeated-copy";
import { unevenFields } from "./_uneven-fields";
import { iconAlone } from "./_icon-alone";
import { FLAGGED, PAGES, staysOpen } from "./_owner-sweep";

export const PHONE_WIDTHS = [375, 360, 320];
const TABLET = { width: 768, height: 1024 };
/** The header, the side columns and the tables of a computer have words of their own. */
const COMPUTER = { width: 1280, height: 800 };

/** The pages the rule of a lone button is held on (Sapir 30/12/2026); the admin screens are not among them. */
const LONE_BUTTON_PAGES = new Set([...sweepPages("small-targets"), ...PAGES.filter((p) => staysOpen(p) && !FLAGGED[p])]);

export type Looks = {
  /** How much there was to measure: 0 means the finder is dead, not that the page is clean. */
  read: { labels: number; darkTexts: number };
  "small-targets": string[];
  "cut-labels": string[];
  "heading-space": string[];
  "tablet-overflow": string[];
  "dark-contrast": string[];
  /** Our own sentence painted on every row (68-repeated-copy.spec.ts). */
  "repeated-copy": string[];
  /** One business in two rows of cards, or one short line on all of them (Sapir 29/12, the empty cart). */
  "repeated-cards": string[];
  /** Two boxes of one row that do not start on one line, or are not one size. */
  "uneven-fields": string[];
  /** An icon left on a line of its own, above its sentence. */
  "icon-alone": string[];
  /** A main button alone under a text that is not full width, or a lone button on the other side. */
  loneButtons: string[];
  /** The page's own colour between two full-width bands of one colour (Sapir 29/12, the home page). */
  "empty-strip": string[];
  /** The head of a page about one thing, against its one shape (Sapir 31/12). */
  "entity-card": string[];
};

/** The new width is laid out and painted. */
async function resize(page: Page, size: { width: number; height: number }): Promise<void> {
  await page.setViewportSize(size);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

const layout = async (page: Page, name: string, check: number): Promise<string[]> =>
  (await runLayoutChecks(page, name)).out.filter((f) => f.check === check).map((f) => f.detail);

export const sidewaysOverflow = (page: Page, name: string): Promise<string[]> => layout(page, name, 1);

export async function cutAt(page: Page, widths: readonly number[]): Promise<{ measured: number; cut: string[] }> {
  let measured = Infinity;
  const cut: string[] = [];
  for (const width of widths) {
    await resize(page, { width, height: 740 });
    const r = await page.evaluate(cutLabels, CUT_ON_PURPOSE.map((e) => e.selector));
    measured = Math.min(measured, r.measured);
    cut.push(...r.cut.map((c) => `${width}px: ${c}`));
  }
  return { measured, cut };
}

/** Text under 4.5:1 (3:1 when large) with the dark theme on, in the page or in one part of it. */
export async function darkContrast(page: Page, within = "html"): Promise<{ texts: number; faint: string[] }> {
  const { violations, passes } = await axeScan(page, new AxeBuilder({ page }).include(within).withRules(["color-contrast"]));
  // A re-render of <html> can drop the attribute; a scan in light finds nothing dark.
  await expect(page.locator("html"), "control: the scan was made in dark").toHaveAttribute("data-theme", "dark");
  return {
    texts: [...passes, ...violations].flatMap((rule) => rule.nodes).length,
    faint: violations.flatMap((rule) => rule.nodes.map((n) => `${n.any[0]?.data?.contrastRatio} ${n.html.slice(0, 120)}`)),
  };
}

/** The page's own switch (lib/theme-choice.js) sets this attribute and nothing else. Colours jump, they do not fade. */
async function dark(page: Page, on: boolean): Promise<void> {
  await page.evaluate((yes) => {
    const id = "looks-no-fade";
    const still = document.getElementById(id) ?? Object.assign(document.createElement("style"), { id });
    // The cookie banner lies over the page's words, and axe does not judge words it cannot see (89 measures the banner).
    still.textContent = '*, *::before, *::after { transition: none !important; } [data-testid="cookie-banner"] { display: none !important; }';
    document.head.append(still);
    if (yes) document.documentElement.setAttribute("data-theme", "dark");
    else document.documentElement.removeAttribute("data-theme");
    if (!yes) still.remove();
  }, on);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/** Every look of the page as it stands, in light and then in dark; the page is left as it was. */
export async function pageLooks(page: Page): Promise<Looks> {
  const before = page.viewportSize()!;
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await textStill(page);
  const said = repeats(await blockCounts(page));
  const small = await layout(page, "mobile", 3);
  const spaces = (await headingSpaceChecks(page)).out.map((f) => f.detail);
  const cards = (await repeatedCardChecks(page)).out.map((f) => f.detail);
  const strips = (await emptyStripChecks(page)).out.map((f) => f.detail);
  const card = (await entityCardChecks(page)).out.map((f) => f.detail);
  const uneven = (await page.evaluate(unevenFields)).uneven;
  const { alone } = await page.evaluate(iconAlone);
  const loneButtons = (await loneButtonPlaceChecks(page)).out.map((f) => `${f.checkName}: ${f.detail}`);
  const labels = await cutAt(page, PHONE_WIDTHS);
  await resize(page, TABLET);
  const wide = await sidewaysOverflow(page, "tablet");
  await resize(page, COMPUTER);
  await textStill(page);
  const saidWide = repeats(await blockCounts(page));
  const cardsWide = (await repeatedCardChecks(page)).out.map((f) => f.detail);
  const cardWide = (await entityCardChecks(page)).out.map((f) => f.detail);
  const unevenWide = (await page.evaluate(unevenFields)).uneven;
  await dark(page, true);
  const desk = await darkContrast(page);
  await resize(page, before);
  const phone = await darkContrast(page);
  await dark(page, false);
  return {
    read: { labels: labels.measured, darkTexts: Math.min(desk.texts, phone.texts) },
    "small-targets": small,
    "cut-labels": labels.cut,
    "heading-space": spaces,
    "tablet-overflow": wide,
    "dark-contrast": [...desk.faint.map((f) => `1280px: ${f}`), ...phone.faint.map((f) => `${before.width}px: ${f}`)],
    "repeated-copy": [...said, ...saidWide.map((s) => `${COMPUTER.width}px: ${s}`)],
    "repeated-cards": [...cards, ...cardsWide.map((s) => `${COMPUTER.width}px: ${s}`)],
    "icon-alone": alone,
    loneButtons,
    "empty-strip": strips,
    "entity-card": [...card, ...cardWide.map((s) => `${COMPUTER.width}px: ${s}`)],
    "uneven-fields": [...uneven, ...unevenWide.map((s) => `${COMPUTER.width}px: ${s}`)],
  };
}

/** The page, as it stands, has none of the faults its row in ../sweep-pages.ts does not name. */
export async function expectLooks(page: Page, role: SweepRole, { route, noControls }: ScanEntry): Promise<void> {
  const looks = await pageLooks(page);
  expect(looks.read.labels, `control: ${route} has labels to measure`).toBeGreaterThan(noControls ? -1 : 3);
  expect(looks.read.darkTexts, `control: ${route} has text to measure in dark mode`).toBeGreaterThan(5);
  if (LONE_BUTTON_PAGES.has(route)) expect.soft(looks.loneButtons, `buttons alone under a text on ${route}`).toEqual([]);
  for (const look of LOOKS) {
    if (opens(look, role, route)) expect.soft(looks[look], `${look} on ${route}`).toEqual([]);
  }
}
