import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import DateCalendar from "@/components/ui/DateCalendar";

vi.mock("next-intl", () => ({ useLocale: () => "he" }));

// MEH-3531: every <table> in the admin shell stacks into cards on a phone,
// except an ARIA grid (globals.css, `:not(.table-keep, [role="grid"])`). The
// date picker's month is a <table>; if react-day-picker ever drops
// role="grid", the admin calendar would stack and its month buttons would be
// covered (E2E admin-settings on a phone, 20/12/2026).
describe("DateCalendar month grid", () => {
  it("renders its month as a table with role=grid", () => {
    render(<DateCalendar onSelect={() => {}} />);
    const grids = screen.getAllByRole("grid");
    for (const grid of grids) expect(grid).toBeInstanceOf(HTMLTableElement);
    expect(screen.queryAllByRole("table", { hidden: true })).toHaveLength(0);
  });

  // 1/1/2027: at 200% text the digits are taller than 44px, and the days of two
  // weeks overlapped. jsdom draws no boxes, so the rule itself is read here.
  it("a week's row grows with its digits, and is never under 44px", () => {
    const { container } = render(<DateCalendar onSelect={() => {}} />);
    const style = container.firstChild.style;
    for (const name of ["--rdp-day-height", "--rdp-day_button-height"]) {
      const [, px, em] = style.getPropertyValue(name).match(/^max\((\d+)px, ([\d.]+)em\)$/) ?? [];
      expect(Number(px), name).toBeGreaterThanOrEqual(44);
      expect(Number(em), name).toBeGreaterThanOrEqual(1.5);
    }
  });

  // 1/1/2027: at 200% text «20», «24», «28» and «30» are wider than their box, and
  // the site's overflow-wrap put the second digit on a second line.
  it("a day's number never breaks into two lines", () => {
    render(<DateCalendar onSelect={() => {}} />);
    const days = screen.getAllByRole("button").filter((button) => /^\d+$/.test(button.textContent));
    expect(days.length).toBeGreaterThan(27);
    for (const day of days) expect(day.style.whiteSpace, day.textContent).toBe("nowrap");
  });
});
