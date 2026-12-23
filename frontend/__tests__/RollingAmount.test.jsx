import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";

import { NextIntlClientProvider } from "next-intl";

import OrderBar from "@/components/public/OrderBar";
import RollingAmount from "@/components/ui/RollingAmount";
import { rollingColumns } from "@/lib/rolling-digits";
import he from "@/messages/he.json";

/** The digits of a sum roll to the new ones (Sapir 23/12/2026). */

const steps = (prev, next) => rollingColumns(prev, next).map((c) => [c.index, c.steps.join("")]);

describe("rollingColumns", () => {
  it.each([
    ["only the digit that changed", "120", "124", [[2, "01234"]]],
    ["down as well as up", "45", "52", [[0, "45"], [1, "5432"]]],
    ["a new place grows from 0", "95", "105", [[0, "01"], [1, "9876543210"]]],
    ["places line up on the point", "45", "45.50", [[3, "012345"]]],
    ["and back", "45.50", "46", [[1, "56"]]],
    ["a shorter sum", "105", "95", [[0, "0123456789"]]],
    ["the same sum", "45", "45", []],
  ])("%s", (_name, prev, next, want) => {
    expect(steps(prev, next)).toEqual(want);
  });
});

describe("RollingAmount", () => {
  let reduced;
  let calls;
  let finish;
  let ends;
  beforeEach(() => {
    reduced = false;
    calls = 0;
    window.matchMedia = vi.fn().mockImplementation((query) => ({ matches: query.includes("reduced-motion") && reduced }));
    ends = [];
    Element.prototype.animate = () => {
      calls += 1;
      return { finished: new Promise((resolve) => { ends.push(resolve); }) };
    };
    finish = (count = ends.length) => ends.slice(0, count).forEach((end) => end());
    Range.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 8, height: 20 });
  });
  afterEach(() => {
    delete Element.prototype.animate;
    delete Range.prototype.getBoundingClientRect;
  });
  const bar = (count, sum) => <RollingAmount text={`להזמנה · ${count} פריטים · ${sum} ₪`} amount={String(sum)} />;
  const spoken = (container) => {
    // The rolling copy is the last thing drawn and is hidden from a reader.
    const stage = screen.getByTestId("rolling-stage");
    expect(stage.getAttribute("aria-hidden")).toBe("true");
    expect(stage.textContent).not.toBe("");
    return container.textContent.slice(0, -stage.textContent.length);
  };

  it("draws the sentence as it is, with no movement on the first render", () => {
    const { container } = render(bar(3, 120));
    expect(container.textContent).toBe("להזמנה · 3 פריטים · 120 ₪");
    expect(calls).toBe(0);
  });

  it("rolls a changed sum over the same text, then leaves plain text", async () => {
    const { container, rerender } = render(bar(3, 120));
    rerender(bar(4, 134));
    expect(calls).toBe(2);
    expect(spoken(container)).toBe("להזמנה · 4 פריטים · 134 ₪");
    await act(async () => finish());
    expect(container.textContent).toBe("להזמנה · 4 פריטים · 134 ₪");
    expect(container.innerHTML).not.toContain("opacity");
  });

  it("quick taps: the end of the first roll does not cut the second", async () => {
    const { rerender } = render(bar(1, 25));
    rerender(bar(2, 50));
    const first = calls;
    rerender(bar(3, 75));
    const stage = screen.getByTestId("rolling-stage");
    await act(async () => finish(first));
    expect(stage.textContent).not.toBe("");
    await act(async () => finish());
    expect(stage.textContent).toBe("");
  });

  it("the order bar rolls its sum", () => {
    const draw = (sum) => (
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderBar producer={{ id: "p", name: "מאפייה" }} count={2} totalAgorot={sum} onOpen={() => {}} />
      </NextIntlClientProvider>
    );
    const { rerender } = render(draw(2500));
    rerender(draw(5000));
    expect(calls).toBe(2);
  });

  it("the sum rolls, not a count with the same digits", () => {
    const { container } = render(bar(45, 45));
    expect(container.innerHTML).toContain("להזמנה · 45 פריטים · <span>45</span>");
  });

  it("a count alone does not roll, and nothing does under reduced motion", () => {
    const { rerender, container } = render(bar(3, 120));
    rerender(bar(4, 120));
    reduced = true;
    rerender(bar(5, 150));
    expect(calls).toBe(0);
    expect(container.textContent).toBe("להזמנה · 5 פריטים · 150 ₪");
  });
});
