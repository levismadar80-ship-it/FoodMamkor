// Refs MEH-4896 (27/12/2026): the admin card «הנחות על מוצרים».
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import AdminProductDiscounts from "../components/admin/AdminProductDiscounts";

const renderCard = (discounts) => render(
  <NextIntlClientProvider locale="he" messages={he}>
    <AdminProductDiscounts discounts={discounts} />
  </NextIntlClientProvider>,
);

describe("AdminProductDiscounts", () => {
  it.each([undefined, { live_businesses: 40, businesses: 0, sale: 0, set: 0, percent: 0 }])("0 businesses: one line and no list", (data) => {
    renderCard(data);
    expect(screen.getByText("אין כרגע בתי עסק עם הנחה על מוצר.")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("1 business: in the singular, with its kind", () => {
    renderCard({ live_businesses: 40, businesses: 1, sale: 1, set: 0, percent: 0 });
    expect(screen.getByText("בית עסק אחד מתוך 40 באתר")).toBeTruthy();
    expect(screen.getByText("מחיר מבצע").nextSibling.textContent).toBe("1");
  });

  it("many: every kind with its count", () => {
    renderCard({ live_businesses: 40, businesses: 5, sale: 3, set: 2, percent: 1 });
    expect(screen.getByText("5 בתי עסק מתוך 40 באתר")).toBeTruthy();
    expect(screen.getByText("כמה יחידות במחיר אחד").nextSibling.textContent).toBe("2");
    expect(screen.getByText("הנחה באחוזים לפי כמות").nextSibling.textContent).toBe("1");
  });
});
