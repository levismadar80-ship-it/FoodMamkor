import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";

/**
 * #7100 review: focus after a press that hides or turns off the pressed button.
 * S1 — at the per-item cap «+» turns off, so focus moves to «−», not <body>.
 * S2 — a refused add (the cart is full) changes nothing, and a later change
 * from elsewhere must not pull focus into the stepper.
 */

vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
vi.mock("@phosphor-icons/react", () => ({ Trash: () => null, Minus: () => null, Plus: () => null }));

import OrderStepper from "@/components/public/OrderStepper";
import { MAX_QTY_PER_ITEM } from "@/lib/order-cart-picks";

const product = { id: "p1", name: "לחם", in_stock: true };

function Harness({ start, refuse = false }) {
  const [qty, setQty] = useState(start);
  return (
    <>
      <OrderStepper product={product} qty={qty} onChange={(_, n) => { if (!refuse) setQty(n); }} />
      {/* eslint-disable-next-line design-system/no-html-button -- a plain focusable control outside the stepper is the fixture */}
      <button type="button" data-testid="elsewhere" onClick={() => setQty(1)}>x</button>
    </>
  );
}

describe("OrderStepper focus", () => {
  it("moves focus to «−» when «+» reaches the per-item cap", () => {
    render(<Harness start={MAX_QTY_PER_ITEM - 1} />);
    const plus = screen.getByTestId("order-plus");
    plus.focus();
    fireEvent.click(plus);
    expect(screen.getByTestId("order-plus").disabled).toBe(true);
    expect(document.activeElement).toBe(screen.getByTestId("order-minus"));
  });

  it("a refused add leaves focus alone, also after a later change elsewhere", () => {
    render(<Harness start={0} refuse />);
    fireEvent.click(screen.getByTestId("order-add"));
    expect(screen.getByTestId("order-add")).toBeTruthy();
    const elsewhere = screen.getByTestId("elsewhere");
    elsewhere.focus();
    fireEvent.click(elsewhere);
    expect(screen.getByTestId("order-qty").textContent).toBe("1");
    expect(document.activeElement).toBe(elsewhere);
  });
});
