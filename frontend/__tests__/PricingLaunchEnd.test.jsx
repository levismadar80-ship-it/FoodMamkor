/**
 * MEH-3180: business terms §4 «early» promise the end of the launch period on
 * the price page ahead of time. Nothing is shown while no end is set.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import he from "../messages/he.json";
import { launchEnd, pricingCopyValues } from "../lib/pricing";
import { buildPricingMd } from "../lib/pricing-md";

const ends = vi.hoisted(() => ({ on: /** @type {string | null} */ (null) }));
vi.mock("@/lib/pricing-today", async () => {
  const pricing = await vi.importActual("@/lib/pricing");
  return {
    pricingCopyValuesToday: async () => pricing.pricingCopyValues(),
    comingPricesToday: async () => null,
    launchEndToday: async () => ends.on,
  };
});
// The sentence waits for approval, so the key and its value stand for it.
const say = (/** @type {string} */ key, /** @type {any} */ values) => (key === "early_ends" ? `[${key} ${values.until}]` : key);
vi.mock("next-intl/server", () => ({ setRequestLocale: vi.fn(), getTranslations: async () => say }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ children }) => children }));
vi.mock("@/components/BusinessCtaLink", () => ({ default: () => null }));
vi.mock("@/components/ClosingCtaBand", () => ({ default: () => null }));
vi.mock("@/components/ui/BackLink", () => ({ default: () => null }));
vi.mock("@/components/brand/SeedMark", () => ({ default: () => null }));

import PricingPage from "@/app/[locale]/join/pricing/page";

const SET = { launch_last_day: "2027-05-31", launch_end_published_on: "2027-04-01" };
const page = async () => renderToStaticMarkup(await PricingPage({ params: Promise.resolve({ locale: "he" }) }));

beforeEach(() => {
  ends.on = null;
});

describe("launchEnd", () => {
  it.each([
    ["2027-03-31", null],
    ["2027-04-01", "31.5.2027"],
    ["2027-05-31", "31.5.2027"],
    ["2027-06-01", null],
  ])("on %s it is %s", (day, shown) => {
    expect(launchEnd(day, SET)).toBe(shown);
  });

  it.each([
    [{ ...SET, launch_last_day: null }],
    [{ ...SET, launch_end_published_on: null }],
  ])("is nothing while a day is missing", (set) => {
    expect(launchEnd("2027-05-01", set)).toBeNull();
  });
});

describe("the price page and its Markdown copy", () => {
  it("show nothing about an end while none is set", async () => {
    expect(await page()).not.toContain("pricing-launch-end");
    expect(buildPricingMd(say, true, pricingCopyValues())).not.toContain("early_ends");
  });

  it("show the last day once it has to be shown", async () => {
    ends.on = "31.5.2027";
    expect(await page()).toContain("[early_ends 31.5.2027]");
    expect(buildPricingMd(say, true, pricingCopyValues(), null, ends.on)).toContain("early_body\n\n[early_ends 31.5.2027]\n");
  });

  it("the sentence, once written, carries the day", () => {
    const sentence = /** @type {any} */ (he.pricing.page).early_ends;
    expect(sentence === undefined || sentence.includes("{until}")).toBe(true);
  });
});
