import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import DateCalendar from "@/components/ui/DateCalendar";

// MEH-3531: every <table> in the admin shell stacks into cards on a phone,
// except an ARIA grid (globals.css, `:not(.table-keep, [role="grid"])`). The
// date picker's month is a <table>; if react-day-picker ever drops
// role="grid", the admin calendar would stack and its month buttons would be
// covered (E2E admin-settings on a phone, 20/12/2026).
describe("DateCalendar month grid", () => {
  it("renders its month as a table with role=grid", () => {
    const { container } = render(<DateCalendar onSelect={() => {}} />);
    const tables = container.querySelectorAll("table");
    expect(tables.length).toBeGreaterThan(0);
    for (const t of tables) expect(t.getAttribute("role")).toBe("grid");
  });
});
