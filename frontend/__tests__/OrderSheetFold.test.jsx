/**
 * MEH-4467 — more than three lines fold into one row in the order sheet.
 * Cells: 3 lines (no row) · 4 lines closed and open · the owner's manual order.
 */
import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import OrderSheetFold from "@/components/public/OrderSheetFold";

const show = (count, fold = true) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderSheetFold count={count} names={Array.from({ length: count }, (_, i) => `מוצר ${i + 1}`)} fold={fold}><p>השורות</p></OrderSheetFold>
    </NextIntlClientProvider>,
  );

describe("OrderSheetFold", () => {
  it("three lines are simply shown", () => {
    show(3);
    expect(screen.queryByTestId("order-sheet-fold")).toBeNull();
    expect(screen.getByText("השורות")).toBeVisible();
  });

  it("four lines are closed behind one row that opens and closes them", () => {
    show(4);
    const row = screen.getByTestId("order-sheet-fold");
    expect(row).toHaveTextContent("4 מוצרים: מוצר 1, מוצר 2, מוצר 3, מוצר 4");
    expect(row).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("השורות")).not.toBeVisible();
    fireEvent.click(row);
    expect(row).toHaveAttribute("aria-expanded", "true");
    expect(row).toHaveTextContent("4 מוצרים בהזמנה");
    expect(screen.getByText("השורות")).toBeVisible();
  });

  it("a line with something to fix opens the lines, and they stay open once it is fixed", () => {
    const view = (show) => (
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderSheetFold count={4} names={["א", "ב", "ג", "ד"]} fold show={show}><p>השורות</p></OrderSheetFold>
      </NextIntlClientProvider>
    );
    const { rerender } = render(view(true));
    expect(screen.getByText("השורות")).toBeVisible();
    rerender(view(false));
    expect(screen.getByText("השורות")).toBeVisible();
  });

  it("the owner's manual order is never folded", () => {
    show(8, false);
    expect(screen.queryByTestId("order-sheet-fold")).toBeNull();
  });
});
