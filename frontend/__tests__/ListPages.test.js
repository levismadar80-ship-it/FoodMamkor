/** MEH-4821: a page with a list says what the top bar holds on it (lib/list-pages.js). */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LIST_CONTROLS, LIST_PAGES, hasControl, listPageOf } from "@/lib/list-pages";

const ROOT = path.resolve(__dirname, "..");
const APP = path.join(ROOT, "app/[locale]");
/** What a list of businesses is drawn with. */
const DRAWS_LIST = /<(BusinessCardGrid|BusinessListBar|LandingListingPage|ProducersClient|FavoritesClient|ProducerCard)\b/;
/** What registers the page's own actions with the top bar. */
const REGISTERS = /<LandingCityButton\b|cityButton=|useMobileDiscovery(Toolbar|Panel)\(/;

const pages = readdirSync(APP, { recursive: true })
  .map(String)
  .filter((f) => /(^|\/)page\.jsx?$/.test(f) && !/^(admin|dev|producer\/dashboard)\//.test(f));
const read = (file) => readFileSync(path.join(APP, file), "utf8");

describe("list pages and the top bar", () => {
  it("finds the pages it looks for", () => {
    expect(pages.filter((f) => DRAWS_LIST.test(read(f))).length).toBeGreaterThan(6);
  });

  it.each(pages.filter((f) => DRAWS_LIST.test(read(f))))("%s has a line in lib/list-pages.js", (file) => {
    expect(LIST_PAGES.map((p) => p.page)).toContain(file);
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
