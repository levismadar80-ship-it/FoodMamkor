/**
 * MEH-3180: detail on the price list sits in closed rows (Sapir 23/12). What
 * a business pays must never move into one: price, percent, the month's
 * threshold, and that orders can be stopped to pay no commission.
 */
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import { pricingCopyValues } from "../lib/pricing";

const MESSAGES = { he, en };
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

describe.each(["he", "en"])("price list, closed rows (%s)", (locale) => {
  const v = pricingCopyValues();
  const t = createTranslator({ locale, namespace: "pricing.page", messages: MESSAGES[locale] });
  const render = async () => {
    const root = document.createElement("div");
    root.innerHTML = renderToStaticMarkup(await PricingPage({ params: Promise.resolve({ locale }) }));
    return root;
  };

  it("keeps every price in view with all rows closed", async () => {
    const view = await render();
    const rows = [...view.querySelectorAll("details")];
    expect(rows).toHaveLength(11);
    expect(rows.every((row) => !row.hasAttribute("open"))).toBe(true);
    rows.forEach((row) => row.remove());
    for (const key of ["free_item_page", "results_lead", "table_sub_price", "table_fee_plain", "table_fee_sub", "table_fit_plain", "table_fit_sub", "sub_always", "fee_off", "compare_body", "launch_title", "launch_body", "step2_title", "step2_body", "step3_title", "step3_body"]) {
      expect(view.textContent, key).toContain(t(key, v));
    }
  });

  it("drops no sentence: the detail is inside the rows", async () => {
    const inRows = [...(await render()).querySelectorAll("details")].map((row) => row.textContent).join("\n");
    for (const key of ["early_body_no_rescue", "sub_example", "fee_item_order", "notice_body", "cancel_body", "unpaid_body_no_rescue"]) {
      expect(inRows, key).toContain(t(key, v));
    }
  });
});
