import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import PeriodChange, { periodChange } from "@/components/producer/PeriodChange";

/**
 * MEH-4036 — each «תובנות» number next to the same-length period just before
 * it. States from the card: both periods 0 → nothing · previous 0 → no
 * percent · up / down / unchanged. `total` has no previous period.
 */

function show(props) {
  return render(
    <NextIntlClientProvider locale="he" messages={he}>
      <PeriodChange {...props} />
    </NextIntlClientProvider>,
  );
}
const line = () => screen.queryByTestId("period-change");

describe("periodChange (MEH-4036)", () => {
  it("classifies every state", () => {
    expect(periodChange(0, 0)).toBeNull();
    expect(periodChange(5, 0)).toEqual({ kind: "previous_count", percent: null });
    expect(periodChange(12, 10)).toEqual({ kind: "up", percent: 20 });
    expect(periodChange(5, 10)).toEqual({ kind: "down", percent: 50 });
    expect(periodChange(0, 4)).toEqual({ kind: "previous_count", percent: null });
    expect(periodChange(10, 10)).toEqual({ kind: "same", percent: 0 });
    // MEH-4467: the SMALL_BASE edge — 9 before is a count, 10 before a percent.
    expect(periodChange(30, 9)).toEqual({ kind: "previous_count", percent: null });
    expect(periodChange(0, 9)).toEqual({ kind: "previous_count", percent: null });
    expect(periodChange(0, 10)).toEqual({ kind: "down", percent: 100 });
    // Rounds to 0% → unchanged, never "+0%".
    expect(periodChange(1001, 1000)).toEqual({ kind: "same", percent: 0 });
  });
  it("treats a missing number as no data, not as zero", () => {
    expect(periodChange(5, undefined)).toBeNull();
    expect(periodChange(undefined, 5)).toBeNull();
  });
});

describe("<PeriodChange> (MEH-4036)", () => {
  it("up: +percent against the previous 30 days", () => {
    show({ current: 12, previous: { last_30d: 10 }, period: "last_30d" });
    expect(line().textContent).toBe("+20% לעומת 30 הימים הקודמים");
  });
  it("the signed figure is an LTR run, so RTL never shows 20%+", () => {
    show({ current: 12, previous: { last_30d: 10 }, period: "last_30d" });
    const bdi = line().querySelector("bdi");
    expect(bdi?.getAttribute("dir")).toBe("ltr");
    expect(bdi?.textContent).toBe("+20%");
  });
  it("a large percent gets a thousands separator", () => {
    show({ current: 1600, previous: { last_30d: 100 }, period: "last_30d" });
    expect(line().textContent).toBe("+1,500% לעומת 30 הימים הקודמים");
  });
  it("down: −percent against the previous 7 days", () => {
    show({ current: 5, previous: { last_7d: 10 }, period: "last_7d" });
    expect(line().textContent).toBe("−50% לעומת 7 הימים הקודמים");
  });
  it("unchanged says so, with no percent", () => {
    show({ current: 10, previous: { last_7d: 10 }, period: "last_7d" });
    expect(line().textContent).toBe("ללא שינוי לעומת 7 הימים הקודמים");
  });
  it("previous 0: no percent", () => {
    show({ current: 3, previous: { last_30d: 0 }, period: "last_30d" });
    expect(line().textContent).toBe("ב־30 הימים הקודמים: 0");
    expect(line().textContent).not.toContain("%");
  });
  // MEH-4467 persona walkthrough: 713 views against 1 read «+71,200%».
  // Under 10 in the period before, the count says more than a percent.
  it("a small previous count: the count, no percent", () => {
    show({ current: 713, previous: { last_30d: 1 }, period: "last_30d" });
    expect(line().textContent).toBe("ב־30 הימים הקודמים: 1");
  });
  it("10 or more before: the percent stays", () => {
    show({ current: 20, previous: { last_30d: 10 }, period: "last_30d" });
    expect(line().textContent).toBe("+100% לעומת 30 הימים הקודמים");
  });
  it("both 0: nothing", () => {
    show({ current: 0, previous: { last_30d: 0 }, period: "last_30d" });
    expect(line()).toBeNull();
  });
  it("total: nothing, there is no previous period", () => {
    show({ current: 9, previous: { last_7d: 1, last_30d: 2 }, period: "total" });
    expect(line()).toBeNull();
  });
  it("an older payload without previous_windows: nothing", () => {
    show({ current: 9, previous: undefined, period: "last_30d" });
    expect(line()).toBeNull();
  });
});
