// MEH-4875 — «אם משהו נגמר». Matrix: closed (the default) / opened / a choice
// that is not the default; one product sends nothing; the business's line.
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";
import OrderSheetRunsOut from "@/components/public/OrderSheetRunsOut";
import RunsOutLine from "@/components/dashboard/orders/RunsOutLine";
import { orderBody, productCount } from "@/lib/order-sheet";

const wrap = (/** @type {any} */ node) => render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{node}</NextIntlClientProvider>);
/** @param {{ start?: any }} props */
function Host({ start = "remove" }) {
  const [value, setValue] = useState(start);
  return <OrderSheetRunsOut value={value} onChange={setValue} />;
}
const A = "0a000000-0000-4000-8000-00000000000a";
const B = "0b000000-0000-4000-8000-00000000000b";
const FORM = { producerId: "p", fulfilment: /** @type {const} */ ("pickup"), slotStart: "", name: "", phone: "", code: "", city: "", address: "", note: "", ageDeclared: false };

describe("«אם משהו נגמר» in the order sheet", () => {
  it("closed: says the default, and only «לשנות» is a control", () => {
    wrap(<Host />);
    expect(screen.getByTestId("order-sheet-runs-out")).toHaveTextContent("אם משהו נגמר, מורידים אותו מההזמנה ומהסכום לשנות");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
  });

  it("opened: three choices, the default picked and focused; it stays open", () => {
    wrap(<Host />);
    fireEvent.click(screen.getByTestId("order-sheet-runs-out-change"));
    const names = screen.getAllByRole("radio").map((el) => el.textContent);
    expect(names).toEqual(["להוריד מההזמנה", "להחליף במשהו דומה", "לדבר איתי קודם"]);
    expect(screen.getByRole("radio", { checked: true })).toHaveFocus();
    fireEvent.click(screen.getByText("לדבר איתי קודם"));
    expect(screen.getByRole("radio", { checked: true })).toHaveTextContent("לדבר איתי קודם");
    fireEvent.click(screen.getByText("להוריד מההזמנה"));
    expect(screen.getAllByRole("radio")).toHaveLength(3);
  });

  it("a kept choice that is not the default is in view without a tap", () => {
    wrap(<Host start="replace" />);
    expect(screen.getByRole("radio", { checked: true })).toHaveTextContent("להחליף במשהו דומה");
  });
});

describe("the request", () => {
  it("carries the choice only when it is not the default and there are two products", () => {
    expect(orderBody({ ...FORM, picks: { [A]: 1, [B]: 1 }, runsOut: "ask" })).toMatchObject({ runs_out: "ask" });
    expect(orderBody({ ...FORM, picks: { [A]: 1, [B]: 1 }, runsOut: "remove" })).not.toHaveProperty("runs_out");
    expect(orderBody({ ...FORM, picks: { [A]: 3 }, runsOut: "ask" })).not.toHaveProperty("runs_out");
    expect(productCount({ [A]: 3 })).toBe(1);
  });
});

describe("the business's side", () => {
  it.each([["replace", "אם משהו נגמר: להחליף במשהו דומה"], ["ask", "אם משהו נגמר: לדבר קודם עם הלקוח"]])("%s is said", (runs_out, text) => {
    wrap(<RunsOutLine order={{ runs_out }} />);
    expect(screen.getByTestId("order-runs-out")).toHaveTextContent(text);
  });
  it("the default is not", () => {
    const { container } = wrap(<RunsOutLine order={{ runs_out: null }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
