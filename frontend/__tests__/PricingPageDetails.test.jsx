/**
 * MEH-3180: detail on the price list sits in closed rows (Sapir 23/12). What
 * a business pays must never move into one: price, percent, the month's
 * threshold, and that the page-only track carries a commission too.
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
vi.mock("@/i18n/navigation", () => ({ Link: ({ children, href }) => <a href={href}>{children}</a> }));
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
    const root = await render();
    const rows = [...root.querySelectorAll("details")];
    expect(rows).toHaveLength(11);
    expect(rows.every((row) => !row.hasAttribute("open"))).toBe(true);
    rows.forEach((row) => row.remove());
    for (const key of ["results_lead", "sub_price", "sub_note", "sub_fee_no_rescue", "fee_price", "fee_note", "stay_price", "stay_note", "early_body_no_rescue"]) {
      expect(root.textContent, key).toContain(t(key, v));
    }
  });

  it("drops no sentence: the detail is inside the rows", async () => {
    const inRows = [...(await render()).querySelectorAll("details")].map((row) => row.textContent).join("\n");
    for (const key of ["sub_example", "fee_item_order", "fee_example", "stay_body", "notice_body", "cancel_body", "unpaid_body"]) {
      expect(inRows, key).toContain(t(key, v));
    }
  });
});
