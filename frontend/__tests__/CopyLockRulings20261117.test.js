// MEH-3381 — copy approved word for word in docs/decisions/rulings-2026-11-17.md
// §א3 (Sapir 17/11 14:39Z «הקופי מאשרת»). A change here needs a new approval.
// sub_example was reworded on 23/12/2026 (PR 7285), when Sapir asked to improve the price page's wording,
// and on 27/12/2026, when she left the wording of the site's copy pass to Claude and Fable.
import { describe, it, expect } from "vitest";
import he from "@/messages/he.json";
import en from "@/messages/en.json";

describe("rulings 17/11 §א3 copy lock (MEH-3381)", () => {
  it("pricing.page.sub_example says when the subscription pays off, in shekels", () => {
    expect(he.pricing.page.sub_example).toBe(
      "בהזמנות מוצרים ובהרשמות, המנוי משתלם כשסכום ההזמנות בחודש עובר {breakEven}\u00A0₪. למשל: על הזמנות ב-{bigMonth}\u00A0₪ משלמים {bigMonthSub}\u00A0₪ עם מנוי, ו-{bigMonthPlain}\u00A0₪ בלי מנוי.",
    );
    expect(en.pricing.page.sub_example).toBe(
      "For product orders and sign-ups, the subscription pays off when the month's orders pass ₪{breakEven}. For example: on ₪{bigMonth} of orders you pay ₪{bigMonthSub} with a subscription, and ₪{bigMonthPlain} without one.",
    );
  });

  it("organizers.page.meta_description_fallback names the organizer and what the page holds", () => {
    expect(he.organizers.page.meta_description_fallback).toBe("{name} במהמקור: שווקים ואירועי אוכל.");
    expect(en.organizers.page.meta_description_fallback).toBe("{name} on Mehamakor: food markets and events.");
  });
});
