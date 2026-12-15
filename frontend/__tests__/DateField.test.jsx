// The shared date field: Hebrew display, the native «YYYY-MM-DD» value in and
// out, min/max honoured, required keeps its day, clear empties an optional one.
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import DateField, { parseIsoDate, toIsoDate, formatHebrewDate } from "../components/ui/DateField";

const wrap = (ui) => render(<NextIntlClientProvider locale="he" messages={he}>{ui}</NextIntlClientProvider>);

describe("DateField helpers", () => {
  it("round-trips a calendar date through local noon", () => {
    expect(toIsoDate(parseIsoDate("2026-12-17"))).toBe("2026-12-17");
    expect(parseIsoDate("")).toBeUndefined();
    expect(parseIsoDate("17/12/2026")).toBeUndefined();
  });
  it("prints the day in Hebrew, day before month", () => {
    const s = formatHebrewDate(parseIsoDate("2026-12-17"));
    expect(s).toContain("17.12.2026");
    expect(s).toContain("ה׳");
  });
});

describe("DateField", () => {
  it("shows the placeholder, opens a Hebrew calendar and returns the picked day as YYYY-MM-DD", () => {
    const onChange = vi.fn();
    wrap(<DateField label="תאריך פתיחה" value="" min="2026-12-10" max="2026-12-31" onChange={onChange} testId="df" />);
    const button = screen.getByRole("button", { name: "תאריך פתיחה" });
    expect(button).toHaveTextContent(he.common.date_field.choose);
    fireEvent.click(button);
    const dialog = screen.getByTestId("df-calendar");
    fireEvent.click(within(dialog).getByRole("button", { name: /, 17 בדצמבר 2026/ }));
    expect(onChange).toHaveBeenCalledWith("2026-12-17");
    expect(screen.queryByTestId("df-calendar")).toBeNull();
  });

  it("opens with focus on the chosen day (APG date picker dialog)", () => {
    wrap(<DateField label="תאריך" value="2026-12-17" onChange={() => {}} testId="df" />);
    fireEvent.click(screen.getByTestId("df"));
    expect(document.activeElement).toHaveAccessibleName(/, 17 בדצמבר 2026/);
  });

  it("disables days outside min and max", () => {
    wrap(<DateField label="תאריך" value="2026-12-17" min="2026-12-10" max="2026-12-20" onChange={() => {}} testId="df" />);
    fireEvent.click(screen.getByTestId("df"));
    const dialog = screen.getByTestId("df-calendar");
    expect(within(dialog).getByRole("button", { name: /, 9 בדצמבר 2026/ })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: /, 21 בדצמבר 2026/ })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: /, 15 בדצמבר 2026/ })).not.toBeDisabled();
  });

  it("clears an optional field; a required one has no clear button", () => {
    const onChange = vi.fn();
    const { unmount } = wrap(<DateField label="תאריך" value="2026-12-17" onChange={onChange} testId="df" />);
    expect(screen.getByTestId("df")).toHaveAttribute("data-value", "2026-12-17");
    fireEvent.click(screen.getByTestId("df"));
    fireEvent.click(screen.getByTestId("df-clear"));
    expect(onChange).toHaveBeenCalledWith("");
    unmount();
    wrap(<DateField label="תאריך" required value="2026-12-17" onChange={onChange} testId="df" />);
    fireEvent.click(screen.getByTestId("df"));
    expect(screen.queryByTestId("df-clear")).toBeNull();
  });
});
