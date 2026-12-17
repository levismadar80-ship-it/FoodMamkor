// The shared date field: Hebrew display, the native «YYYY-MM-DD» value in and
// out, min/max honoured, required keeps its day, clear empties an optional one.
import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, fireEvent, within, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import Dialog from "../components/ui/Dialog";
import DateField, { parseIsoDate, toIsoDate, formatHebrewDate, loadCalendar } from "../components/ui/DateField";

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

// Runs before anything in this file loads the calendar module.
describe("DateField — the calendar is loaded on first press, not with the page", () => {
  it("opens once the grid is in, with focus on the chosen day", async () => {
    wrap(<DateField label="תאריך" value="2026-12-17" onChange={() => {}} testId="df" />);
    expect(screen.queryByTestId("df-calendar")).toBeNull();
    // The press starts the import and opens the dialog from its .then, outside
    // any render. Wrap press + the same memoised import promise in an async
    // act: it flushes that state update AND the dialog's focus effect (a
    // passive effect, which a findBy resolving on the DOM mutation can beat on
    // a loaded runner). No wall clock involved (MEH-4431).
    await act(async () => {
      fireEvent.click(screen.getByTestId("df"));
      await loadCalendar();
    });
    const dialog = screen.getByTestId("df-calendar");
    expect(within(dialog).getByRole("button", { name: /, 17 בדצמבר 2026/ })).toHaveFocus();
  });
});

describe("DateField", () => {
  beforeAll(async () => {
    await loadCalendar();
  });

  it("an invalid field says so to a screen reader (aria-invalid on the button)", () => {
    const { rerender } = wrap(<DateField label="חזרה ב:" value="" onChange={() => {}} testId="df" />);
    expect(screen.getByTestId("df")).not.toHaveAttribute("aria-invalid");
    rerender(
      <NextIntlClientProvider locale="he" messages={he}>
        <DateField label="חזרה ב:" value="" invalid onChange={() => {}} testId="df" />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("df")).toHaveAttribute("aria-invalid", "true");
  });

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
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: /, 17 בדצמבר 2026/ })).toHaveFocus();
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

  it("Escape closes only the calendar, not the form sheet it was opened from", () => {
    const closeSheet = vi.fn();
    wrap(
      <Dialog open onClose={closeSheet} label="בקשה">
        <DateField label="יום" value="2026-12-17" onChange={() => {}} testId="df" />
      </Dialog>,
    );
    fireEvent.click(screen.getByTestId("df"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("df-calendar")).toBeNull();
    expect(closeSheet).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(closeSheet).toHaveBeenCalledTimes(1);
  });

  it("a required field's hidden check hands focus to the button without reopening the calendar", () => {
    wrap(<DateField label="יום" required value="" onChange={() => {}} testId="df" />);
    // The hidden «please fill» input is the only text input here.
    const hidden = screen.getByDisplayValue("");
    expect(hidden).toBeRequired();
    fireEvent.focus(hidden);
    expect(screen.queryByTestId("df-calendar")).toBeNull();
    expect(screen.getByTestId("df")).toHaveFocus();
  });

  it("clearable={false} offers no clear and keeps the day when it is pressed again", () => {
    const onChange = vi.fn();
    wrap(<DateField label="יום" clearable={false} value="2026-12-17" onChange={onChange} testId="df" />);
    fireEvent.click(screen.getByTestId("df"));
    expect(screen.queryByTestId("df-clear")).toBeNull();
    fireEvent.click(within(screen.getByTestId("df-calendar")).getByRole("button", { name: /, 17 בדצמבר 2026/ }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
