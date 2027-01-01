/** MEH-4821: a page with a list says what the top bar holds on it (lib/list-pages.js). */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LIST_CONTROLS, LIST_PAGES, hasControl, listPageOf } from "@/lib/list-pages";

const ROOT = path.resolve(__dirname, "..");
const APP = path.join(ROOT, "app/[locale]");
/** What a list is drawn with: of businesses, events and workshops, surprise bags, group buys. */
const DRAWS_LIST = /<(BusinessCardGrid|BusinessListBar|(?:Map)?ProducerCard|EventEntryRow|BagRow|GroupBuyListRow)\b/;
/** Parts that draw cards without making their page a list, each with its why. */
const NOT_ITS_LIST = {
  "app/[locale]/producer/[id]/components/OtherBusinesses.jsx": "other businesses at the foot of a business's page",
  "app/[locale]/producer/[id]/components/ProducerActivities.jsx": "what one business holds, on its own page",
  "app/[locale]/events/[id]/EventDetailClient.jsx": "more events under one event",
  "app/[locale]/experiences/[id]/ExperienceBody.jsx": "more workshops under one workshop",
  "app/[locale]/group-buys/[id]/GroupBuyDetailClient.jsx": "more group buys under one",
  "app/[locale]/rescue/[offerId]/RescueOfferPage.jsx": "more bags under one bag",
  "app/[locale]/organizers/[slug]/page.js": "the events of one organizer",
};
/** What registers the page's own actions with the top bar. */
const REGISTERS = /<LandingCityButton\b|cityButton=|useMobileDiscovery(Toolbar|Panel)\(/;

const pages = readdirSync(APP, { recursive: true })
  .map(String)
  .filter((f) => /(^|\/)page\.jsx?$/.test(f) && !/^(admin|dev|producer\/dashboard)\//.test(f));
const read = (file) => readFileSync(path.join(APP, file), "utf8");

const isFile = (file) => existsSync(file) && statSync(file).isFile();
/** The file an import names, when it is ours. */
function fileOf(from, name) {
  if (!/^(@\/|\.)/.test(name)) return undefined;
  const base = name.startsWith("@/") ? path.join(ROOT, name.slice(2)) : path.resolve(path.dirname(from), name);
  return ["", ".jsx", ".js", ".tsx", ".ts"].map((end) => base + end).find((file) => isFile(file) && /\.[jt]sx?$/.test(file));
}
const sources = new Map();
function sourceOf(file) {
  if (!sources.has(file)) sources.set(file, readFileSync(file, "utf8"));
  return sources.get(file);
}
/** The layouts around a page, the site's own apart: events and workshops draw their list in one. */
const layoutsOf = (page) => page.split("/").slice(0, -1)
  .flatMap((_, at, parts) => ["js", "jsx"].map((end) => path.join(APP, ...parts.slice(0, at + 1), `layout.${end}`)))
  .filter((file) => isFile(file));
/** The page, its layouts and all they import: most lists are drawn a few files down. */
function drawnBy(page) {
  const seen = new Set([path.join(APP, page), ...layoutsOf(page)]);
  for (const file of seen) { // a Set goes on to what is added while it is read
    for (const [, name] of sourceOf(file).matchAll(/(?:from|import\()\s*["']([^"']+)["']/g)) {
      const next = fileOf(file, name);
      if (next) seen.add(next);
    }
  }
  return [...seen].filter((file) => DRAWS_LIST.test(sourceOf(file))).map((file) => path.relative(ROOT, file).replaceAll("\\", "/"));
}
const listPages = pages.filter((page) => drawnBy(page).some((file) => !(file in NOT_ITS_LIST)));

describe("list pages and the top bar", () => {
  it("finds the pages it looks for", () => {
    // Drawn in a file of their own, which a look at the page alone does not see.
    expect(listPages).toEqual(expect.arrayContaining(["page.js", "map/page.js", "(whats-on)/events/page.js", "rescue/page.jsx"]));
  });

  it.each(listPages)("%s has a line in lib/list-pages.js", (file) => {
    expect(LIST_PAGES.map((p) => p.page)).toContain(file);
  });

  it.each(Object.keys(NOT_ITS_LIST))("%s still draws cards", (file) => {
    expect(readFileSync(path.join(ROOT, file), "utf8")).toMatch(DRAWS_LIST);
  });

  it.each(LIST_PAGES)("$page exists, and every control it is without says why", ({ page, without = {}, sometimes = {} }) => {
    expect(pages).toContain(page);
    for (const [control, why] of [...Object.entries(without), ...Object.entries(sometimes)]) {
      expect(LIST_CONTROLS).toContain(control);
      expect(why.length, `${page}: why not always ${control}`).toBeGreaterThan(10);
    }
  });

  it.each(LIST_PAGES.filter((p) => (hasControl(p, "city") || hasControl(p, "filters")) && p.page.startsWith("producers/") && p.page !== "producers/page.jsx"))(
    "$page gives the bar its actions, so no button is dead", ({ page }) => {
      expect(read(page)).toMatch(REGISTERS);
    });

  it.each([
    ["/producers/bread", "producers/[category]/page.js"],
    ["/producers/season", "producers/season/page.js"],
    ["/producers/region/haifa", "producers/region/[region]/page.js"],
    ["/producers/bread/haifa", "producers/[category]/[region]/page.js"],
    ["/producers/diet/vegan", "producers/diet/[dietSlug]/page.js"],
  ])("%s is %s", (at, page) => {
    expect(listPageOf(at)?.page).toBe(page);
  });

  it("knows nothing of a business's own page", () => {
    expect(listPageOf("/sivan")).toBeUndefined();
    expect(listPageOf(null)).toBeUndefined();
  });
});
