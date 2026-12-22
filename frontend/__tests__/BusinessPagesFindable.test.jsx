// @ts-check
/**
 * Every page a business owner can learn from has a way in (Sapir 22/12/2026,
 * «כל דף קל למצוא»). Two doors, the two big sites use (shopify.com/tools,
 * Airbnb /host): the footer's business column and the guides index.
 * - The footer names /join/tools, the page with every tool (it had no link
 *   outside /join).
 * - The guides index lists the three /join explainers (orders, group buys,
 *   rescue bags while live), the same rows the dashboard «מדריכים» card shows.
 *   They were reachable only from the dashboard and /join/tools.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import he from "../messages/he.json";
import en from "../messages/en.json";
import { indexGuideCards, dashboardGuideRows } from "@/lib/owner-guides";
import { ORDERS_GUIDE_PATH } from "@/lib/orders-guide";
import { GROUP_BUYS_GUIDE_PATH, RESCUE_GUIDE_PATH } from "@/lib/tool-guides";

const ROOT = path.resolve(__dirname, "..");
/** @param {any} obj @param {string} dotted */
const at = (obj, dotted) => dotted.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);

afterEach(() => vi.unstubAllEnvs());

describe("guides index — the /join explainers are listed too", () => {
  it("lists every dashboard guide row, explainers included, in the same order", () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
    const hrefs = indexGuideCards().flatMap((g) => g.cards.map((c) => c.href));
    expect(hrefs).toEqual(dashboardGuideRows().map((r) => r.href));
    for (const p of [ORDERS_GUIDE_PATH, GROUP_BUYS_GUIDE_PATH, RESCUE_GUIDE_PATH]) expect(hrefs).toContain(p);
  });

  it("leaves the rescue explainer out while rescue bags are off", () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "false");
    const hrefs = indexGuideCards().flatMap((g) => g.cards.map((c) => c.href));
    expect(hrefs).not.toContain(RESCUE_GUIDE_PATH);
  });

  it("every card's title and preview exist in he and en", () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
    for (const card of indexGuideCards().flatMap((g) => g.cards)) {
      for (const [name, msgs] of [["he", he], ["en", en]]) {
        expect(at(msgs, card.title), `${name} ${card.title}`).toBeTruthy();
        expect(at(msgs, card.preview), `${name} ${card.preview}`).toBeTruthy();
      }
    }
  });
});

describe("footer — the business column links /join/tools", () => {
  it("has a /join/tools link with its label in he and en", () => {
    const src = fs.readFileSync(path.join(ROOT, "components/Footer.jsx"), "utf8");
    const business = src.slice(src.indexOf("const businessLinks"), src.indexOf("];", src.indexOf("const businessLinks")));
    expect(business).toMatch(/href: "\/join\/tools", label: t\("nav\.footer\.tools"\)/);
    expect(he.nav.footer.tools).toBe(he.seo.join_tools.title);
    expect(en.nav.footer.tools).toBeTruthy();
  });
});
