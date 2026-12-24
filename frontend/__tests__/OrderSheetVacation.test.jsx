/** MEH-4467: the order sheet of a business on vacation says so, in the page's words. */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import OrderSheetVacation from "@/components/public/OrderSheetVacation";

const show = (producer) =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <OrderSheetVacation producer={producer} />
    </NextIntlClientProvider>,
  );

describe("OrderSheetVacation", () => {
  it("on vacation with a return date: says when the business is back", () => {
    show({ availability_state: "on_vacation", vacation_until: "2099-01-02" });
    expect(screen.getByTestId("order-sheet-vacation").textContent).toMatch(/^בחופשה · חוזרים ב/);
  });

  it("no return date: «סגור זמנית»", () => {
    show({ availability_state: "on_vacation", vacation_until: null });
    expect(screen.getByTestId("order-sheet-vacation").textContent).toBe("סגור זמנית");
  });

  it("accepting orders: no line", () => {
    show({ availability_state: "accepting_orders", vacation_until: null });
    expect(screen.queryByTestId("order-sheet-vacation")).toBeNull();
  });
});
