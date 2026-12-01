/**
 * MEH-4119 — the order page's four steps (נשלחה · אושרה · מוכנה · נמסרה):
 * every status lands on its step, a change proposal stays on the first, and an
 * order that ended without a hand-over has no bar. Real he.json.
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

import OrderProgress from "@/app/[locale]/order/[id]/OrderProgress";
import { PROGRESS_STEPS, progressStep } from "@/lib/buyer-order";

const show = (status) =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <OrderProgress status={status} />
    </NextIntlClientProvider>,
  );

const states = () => PROGRESS_STEPS.map((k) => screen.getByTestId(`order-progress-${k}`).dataset.state);

describe("OrderProgress", () => {
  it("names the four steps in order, in Hebrew", () => {
    show("pending");
    const bar = screen.getByTestId("order-progress");
    expect(bar.getAttribute("aria-label")).toBe("מצב ההזמנה");
    expect([...bar.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["נשלחה", "אושרה", "מוכנה", "נמסרה"]);
  });

  it.each([
    ["pending", ["current", "todo", "todo", "todo"]],
    ["change_proposed", ["current", "todo", "todo", "todo"]],
    ["confirmed", ["done", "current", "todo", "todo"]],
    ["ready", ["done", "done", "current", "todo"]],
    ["handed", ["done", "done", "done", "done"]],
  ])("%s → %j", (status, expected) => {
    show(status);
    expect(states()).toEqual(expected);
    const marked = screen.getByTestId("order-progress").querySelectorAll('[aria-current="step"]');
    expect(marked).toHaveLength(1);
    const current = marked[0];
    const key = PROGRESS_STEPS[progressStep(status)];
    expect(current?.textContent).toBe(key === "sent" ? he.order_status.progress.sent : he.my_orders.status[key]);
  });

  it.each(["declined", "cancelled", "expired", "no_show", "something_new", "constructor", "toString"])("%s → no bar", (status) => {
    show(status);
    expect(screen.queryByTestId("order-progress")).toBeNull();
  });
});
