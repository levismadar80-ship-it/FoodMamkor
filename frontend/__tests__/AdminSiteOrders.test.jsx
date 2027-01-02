// Refs MEH-2109 (20/12/2026): the admin card «הזמנות דרך האתר».
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import AdminSiteOrders from "../components/admin/AdminSiteOrders";

function renderCard(orders) {
  return render(
    <NextIntlClientProvider locale="he" messages={he}>
      <AdminSiteOrders orders={orders} />
    </NextIntlClientProvider>,
  );
}

const zero = { total: 0, businesses: 0, handed: 0, open: 0, not_done: 0, via_ai: 0 };

describe("AdminSiteOrders", () => {
  it("0 orders: says none were sent, and shows no list", () => {
    renderCard(zero);
    expect(screen.getByText("לא נשלחו הזמנות ב-30 הימים האחרונים.")).toBeTruthy();
    expect(screen.queryByText("נמסרו או נשלחו ללקוח")).toBeNull();
  });

  it("1 order: the total in the singular, and where it stands", () => {
    renderCard({ ...zero, total: 1, businesses: 1, handed: 1 });
    expect(screen.getByText("הזמנה אחת לבית עסק אחד")).toBeTruthy();
    expect(screen.getByText("נמסרו או נשלחו ללקוח").nextSibling.textContent).toBe("1");
    expect(screen.queryByText(/דרך סוכן AI/)).toBeNull();
  });

  it("many orders: every state with its count, and the AI line", () => {
    renderCard({ total: 7, businesses: 3, handed: 2, open: 3, not_done: 2, via_ai: 2 });
    expect(screen.getByText("7 הזמנות ל-3 בתי עסק")).toBeTruthy();
    expect(screen.getByText("עדיין פתוחות").nextSibling.textContent).toBe("3");
    expect(screen.getByText("לא יצאו לפועל (נדחו, בוטלו, הלקוח לא הגיע)").nextSibling.textContent).toBe("2");
    expect(screen.getByText("מתוכן, 2 נשלחו דרך סוכן AI.")).toBeTruthy();
  });

  it("no data from the server reads as no orders", () => {
    renderCard(undefined);
    expect(screen.getByText("לא נשלחו הזמנות ב-30 הימים האחרונים.")).toBeTruthy();
  });
});
