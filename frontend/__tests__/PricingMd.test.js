// @ts-check
/**
 * MEH-2109 — /pricing.md: the business price list in Markdown for AI agents.
 * Runs the real builder and the real route over the real Hebrew messages and
 * the real lib/pricing.js numbers.
 */
import { describe, it, expect, vi } from "vitest";
import { createTranslator } from "next-intl";
import he from "@/messages/he.json";

const translator = () => createTranslator({ locale: "he", messages: he, namespace: "pricing.page" });
vi.mock("next-intl/server", () => ({ getTranslations: async () => translator() }));

import { buildPricingMd } from "@/lib/pricing-md";
import { currentPriceList, pricingCopyValues } from "@/lib/pricing";
import { GET } from "@/app/pricing.md/route";

describe("buildPricingMd", () => {
  it("states every number of the current price list, with no ICU placeholder left", () => {
    const md = buildPricingMd(/** @type {any} */ (translator()), true, pricingCopyValues());
    const list = currentPriceList();
    const v = pricingCopyValues();
    for (const n of [list.subscription.monthly, list.subscription.yearly, v.threshold, list.noticeDays, list.launchJoinerMonths]) {
      expect(md).toContain(String(n));
    }
    expect(md).toContain(`${list.commission.paidBookingPercent}%`);
    expect(md).toContain(`${list.subscriberCommission.paidBookingPercent}%`);
    expect(md).not.toMatch(/\{[a-zA-Z]+\}/);
    expect(md.startsWith("# ")).toBe(true);
    expect(md).toContain("https://mehamakor.co.il/join/pricing");
  });

  it("tells the three steps the page opens with, in its order", () => {
    const t = /** @type {any} */ (translator());
    const md = buildPricingMd(t, false, pricingCopyValues());
    const at = ["launch_title", "step2_title", "step3_title"].map((k) => md.indexOf(t(k, pricingCopyValues())));
    expect(at.every((i) => i > 0)).toBe(true);
    expect(at).toEqual([...at].sort((x, y) => x - y));
  });

  it("prices a product order, as the page does", () => {
    const t = /** @type {any} */ (translator());
    expect(buildPricingMd(t, false, pricingCopyValues())).toContain(t("fee_item_order", pricingCopyValues()));
  });

  it("with rescue bags off, prices no bag — the same rule the page follows", () => {
    const t = /** @type {any} */ (translator());
    const bag = t("fee_item_bag", pricingCopyValues());
    expect(buildPricingMd(t, true, pricingCopyValues())).toContain(bag);
    expect(buildPricingMd(t, false, pricingCopyValues())).not.toContain(bag);
  });
});

describe("GET /pricing.md", () => {
  it("answers Markdown", async () => {
    const res = await GET();
    expect(res.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
    expect((await res.text()).startsWith("# ")).toBe(true);
  });
});
