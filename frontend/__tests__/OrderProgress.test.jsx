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

  // MEH-4034: a delivery never stops at «מוכנה» (OrderActions.jsx offers no
  // «ready» for it), so its bar has three steps.
  it.each([
    ["pending", ["current", "todo", "todo"]],
    ["change_proposed", ["current", "todo", "todo"]],
    ["confirmed", ["done", "current", "todo"]],
    // The API lets a delivery be marked ready; it stays on «אושרה».
    ["ready", ["done", "current", "todo"]],
    ["handed", ["done", "done", "done"]],
  ])("delivery, %s → %j", (status, expected) => {
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <OrderProgress status={status} fulfilment="delivery" />
      </NextIntlClientProvider>,
    );
    const items = [...screen.getByTestId("order-progress").querySelectorAll("li")];
    expect(items.map((li) => li.textContent)).toEqual(["נשלחה", "אושרה", "נמסרה"]);
    expect(items.map((li) => li.dataset.state)).toEqual(expected);
    expect(screen.getByTestId("order-progress").querySelectorAll('[aria-current="step"]')).toHaveLength(1);
  });

  it("pickup keeps all four steps", () => {
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <OrderProgress status="confirmed" fulfilment="pickup" />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("order-progress").querySelectorAll("li")).toHaveLength(4);
  });

  // 27/12: a picture in every step's circle (Crumbl), filled up to the current step.
  it.each([
    ["pickup", "confirmed", ["PaperPlaneTilt", "ThumbsUp", "ShoppingBagOpen", "HandHeart"]],
    ["delivery", "confirmed", ["PaperPlaneTilt", "ThumbsUp", "HouseLine"]],
    ["shipping", "handed", ["PaperPlaneTilt", "ThumbsUp", "HouseLine"]],
  ])("%s, %s: one picture per step", (fulfilment, status, icons) => {
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <OrderProgress status={status} fulfilment={fulfilment} />
      </NextIntlClientProvider>,
    );
    const circles = [...screen.getByTestId("order-progress").querySelectorAll('[data-testid^="order-progress-icon-"]')];
    expect(circles.map((c) => c.getAttribute("data-icon"))).toEqual(icons);
    for (const c of circles) expect(c.querySelector("svg")).not.toBeNull();
    const filled = circles.map((c) => c.className.includes("bg-primary"));
    const at = status === "handed" ? circles.length - 1 : 1;
    expect(filled).toEqual(circles.map((_, i) => i <= at));
    // the ring marks «here» on a step not yet passed; a handed order has none
    const ringed = circles.map((c) => c.className.includes("ring-4"));
    expect(ringed).toEqual(circles.map((_, i) => status !== "handed" && i === at));
  });

  // MEH-4858: the business's board showed it while it waits.
  it.each([
    ["pending", true, "בית העסק ראה את הבקשה"],
    ["pending", false, null],
    ["change_proposed", true, null], // also stands on «נשלחה», but the business has answered
    ["confirmed", true, null],
  ])("%s, seen %s → %j under «נשלחה»", (status, seen, expected) => {
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <OrderProgress status={status} seen={seen} />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByTestId("order-progress-seen")?.textContent ?? null).toBe(expected);
  });

  it.each(["declined", "cancelled", "expired", "no_show", "something_new", "constructor", "toString"])("%s → no bar", (status) => {
    show(status);
    expect(screen.queryByTestId("order-progress")).toBeNull();
  });
});
