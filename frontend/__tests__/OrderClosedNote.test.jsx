import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it } from "vitest";

import OrderClosedNote from "@/app/[locale]/order/[id]/OrderClosedNote";
import he from "@/messages/he.json";

const START = "2026-12-20T08:00:00Z";
const draw = (over) =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <OrderClosedNote order={{ slot_start: START, slot_end: START, ...over }} />
    </NextIntlClientProvider>,
  );

afterEach(cleanup);

describe("OrderClosedNote (MEH-4467)", () => {
  it.each(["handed", "declined", "cancelled", "expired", "no_show"])("%s says what day the order was for", (status) => {
    draw({ status });
    expect(screen.getByTestId("order-was-for").textContent).toMatch(/^ההזמנה הייתה ל/);
  });

  it.each(["pending", "confirmed", "ready"])("%s shows nothing", (status) => {
    const { container } = draw({ status });
    expect(container.firstChild).toBeNull();
  });

  it("expired keeps «לא חויבתם» under the short headline", () => {
    draw({ status: "expired" });
    expect(screen.getByTestId("order-closed-body").textContent).toBe("הבקשה בוטלה. לא חויבתם.");
  });

  it("a parcel shows no day line", () => {
    draw({ status: "handed", fulfilment: "shipping" });
    expect(screen.queryByTestId("order-was-for")).toBeNull();
  });

  it("an order with no time shows no day line", () => {
    draw({ status: "cancelled", slot_start: null });
    expect(screen.queryByTestId("order-was-for")).toBeNull();
  });
});
