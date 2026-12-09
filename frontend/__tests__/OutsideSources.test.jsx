import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";
import SellerDetails from "@/components/public/SellerDetails";
import * as SRC from "@/lib/outside-sources";

/**
 * MEH-4459 (Sapir approved the five link labels word for word, 9/12/2026
 * 00:36): an outside fact links to where it comes from, in a new tab.
 */
describe("outside-fact source links (MEH-4459)", () => {
  it("the approved Hebrew labels", () => {
    expect(he.guides.asking_for_reviews.body.b1_source).toBe("למחקר המלא (באנגלית)");
    expect(he.guides.pricing_calculator.vat.source).toBe("מה זה עוסק פטור ומה התקרה השנה (כל זכות)");
    expect(he.producer.detail.order_sheet.seller_law_source).toBe("מה החוק דורש מעסק שמוכר אונליין (כל זכות)");
    expect(he.badges.kosher.portal_link).toBe("לבדיקת תעודת כשרות בפורטל של הרבנות");
    expect(he.dashboard.producer.license.how_to_get).toBe("איך מקבלים רישיון ייצור (משרד הבריאות)");
  });

  it("every source is an https URL", () => {
    for (const url of Object.values(SRC)) expect(url).toMatch(/^https:\/\//);
  });

  it("seller details link the consumer-protection explainer in a new tab", () => {
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <SellerDetails name="מאפיית בדיקה" number="123456789" city="חיפה" />
      </NextIntlClientProvider>,
    );
    const a = screen.getByTestId("order-sheet-seller-law-source");
    expect(a.getAttribute("href")).toBe(SRC.REMOTE_SALE_LAW_URL);
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.textContent).toBe(`${he.producer.detail.order_sheet.seller_law_source} (${he.guides.article.new_window})`);
  });
});
