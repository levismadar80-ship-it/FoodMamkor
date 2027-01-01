/**
 * MEH-3180: business terms §4 «change» promise that a new price list is on the price
 * page before it applies. Three states: no coming list (nothing is shown), one
 * change, and every value changed.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import { comingPrices, priceListOn, pricingCopyValues } from "../lib/pricing";
import { buildPricingMd } from "../lib/pricing-md";

const MESSAGES = { he, en };
const coming = vi.hoisted(() => ({ value: null }));
vi.mock("@/lib/pricing-today", async () => {
  const pricing = await vi.importActual("@/lib/pricing");
  return {
    pricingCopyValuesToday: async () => pricing.pricingCopyValues(),
    comingPricesToday: async () => coming.value,
    launchEndToday: async () => null,
  };
});
vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async ({ locale, namespace }) =>
    createTranslator({ locale, namespace, messages: MESSAGES[locale] }),
}));
vi.mock("@/i18n/navigation", () => ({ Link: ({ children }) => children }));
vi.mock("@/components/BusinessCtaLink", () => ({ default: () => null }));
vi.mock("@/components/ClosingCtaBand", () => ({ default: () => null }));
vi.mock("@/components/ui/BackLink", () => ({ default: () => null }));
vi.mock("@/components/brand/SeedMark", () => ({ default: () => null }));

import PricingPage from "@/app/[locale]/join/pricing/page";

const NOW = priceListOn("2027-01-01");
const DAY = "2028-04-04";
/** A list where every number a business reads about is different. */
const NEXT = {
  ...NOW,
  version: 3,
  effectiveFrom: "2028-07-01",
  subscription: { monthly: 59, yearly: 590 },
  commission: { paidBookingPercent: 6, rescueBagFee: 3 },
  subscriberCommission: { paidBookingPercent: 4, rescueBagFee: 2 },
  thresholdPaidBookingsPerMonth: 1500,
  minCharge: 30,
  noticeDays: 90,
  launchJoinerMonths: 6,
  disputeDays: 10,
  priceChangeNoticeDays: 90,
  trialDays: 30,
};

async function shown(locale) {
  const root = document.createElement("div");
  root.innerHTML = renderToStaticMarkup(await PricingPage({ params: Promise.resolve({ locale }) }));
  return root.querySelector('[data-testid="pricing-next"]');
}

beforeEach(() => {
  coming.value = null;
});

describe("comingPrices", () => {
  it("is nothing when no list waits, and once the new one applies", () => {
    expect(comingPrices(DAY, true, [NOW])).toBeNull();
    expect(comingPrices("2028-07-01", true, [NOW, NEXT])).toBeNull();
  });

  it("is nothing when the waiting list changes no value", () => {
    expect(comingPrices(DAY, true, [NOW, { ...NOW, version: 3, effectiveFrom: "2028-07-01" }])).toBeNull();
  });

  it("has a line for every value of a list that differs", () => {
    const lines = comingPrices(DAY, true, [NOW, NEXT]).lines;
    // currency, phase, version, the example's month, the start day and the shown day are not terms.
    const leaves = Object.entries(NEXT)
      .filter(([key]) => !["version", "effectiveFrom", "publishedOn", "currency", "phase", "exampleBusyMonth"].includes(key))
      .flatMap(([, value]) => (typeof value === "object" ? Object.values(value) : [value]));
    expect(lines).toHaveLength(leaves.length);
  });

  it("names no bag while bags are off", () => {
    const keys = comingPrices(DAY, false, [NOW, NEXT]).lines.map((line) => line.key);
    expect(keys.filter((key) => /bag/i.test(key))).toEqual([]);
  });
});

describe.each(["he", "en"])("the price page (%s)", (locale) => {
  it("shows no block when no list waits", async () => {
    expect(await shown(locale)).toBeNull();
  });

  it("shows one change", async () => {
    coming.value = comingPrices(DAY, true, [NOW, { ...NOW, effectiveFrom: "2028-07-01", disputeDays: 10 }]);
    const block = await shown(locale);
    expect(block.querySelectorAll("li")).toHaveLength(1);
    expect(block.textContent).toContain("1.7.2028");
  });

  it("shows every change, the new price before the old", async () => {
    coming.value = comingPrices(DAY, true, [NOW, NEXT]);
    const block = await shown(locale);
    expect(block.querySelectorAll("li")).toHaveLength(13);
    expect(block.textContent).toMatch(/59.*49/);
    expect(block.textContent).not.toMatch(/[{}]/);
  });
});

describe("/pricing.md", () => {
  const t = createTranslator({ locale: "he", namespace: "pricing.page", messages: he });
  it("carries the same lines, and none when no list waits", () => {
    const md = buildPricingMd(t, true, pricingCopyValues(NOW), comingPrices(DAY, true, [NOW, NEXT]));
    expect(md).toContain(t("coming_title", { from: "1.7.2028" }));
    expect(md).toContain(`- ${t("coming_monthly", { to: "59", was: "49" })}`);
    expect(buildPricingMd(t, true, pricingCopyValues(NOW))).not.toContain(t("coming_lead"));
  });
});
