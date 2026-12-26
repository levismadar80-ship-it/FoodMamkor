// The shared date field: Hebrew display, the native «YYYY-MM-DD» value in and
// out, min/max honoured, required keeps its day, clear empties an optional one.
import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import Dialog from "../components/ui/Dialog";
import DateField, { parseIsoDate, toIsoDate, formatFieldDate, loadCalendar } from "../components/ui/DateField";

const wrap = (ui) => render(<NextIntlClientProvider locale="he" messages={he}>{ui}</NextIntlClientProvider>);

describe("DateField helpers", () => {
  it("round-trips a calendar date through local noon", () => {
    expect(toIsoDate(parseIsoDate("2026-12-17"))).toBe("2026-12-17");
    expect(parseIsoDate("")).toBeUndefined();
    expect(parseIsoDate("17/12/2026")).toBeUndefined();
    expect(parseIsoDate("2026-02-31")).toBeUndefined();
    expect(parseIsoDate("2026-13-01")).toBeUndefined();
    expect(toIsoDate(parseIsoDate("0099-12-17"))).toBe("0099-12-17");
  });
  it("prints the day in Hebrew, day before month", () => {
    const s = formatFieldDate(parseIsoDate("2026-12-17"));
    expect(s).toContain("17.12.2026");
    expect(s).toContain("ה׳");
  });
});

// Runs before anything in this file loads the calendar module.
describe("DateField — the calendar is loaded on first press, not with the page", () => {
  it("opens once the grid is in, with focus on the chosen day", async () => {
    wrap(<DateField label="תאריך" value="2026-12-17" onChange={() => {}} testId="df" />);
    expect(screen.queryByTestId("df-calendar")).toBeNull();
    fireEvent.click(screen.getByTestId("df"));
    // Await the import the press started (the same memoised promise), not a
    // 1 s wall clock (MEH-4431). The dialog opens from that promise's .then,
    // and ui/Dialog focuses the day in a passive effect that runs after the
    // DOM mutation a findBy resolves on, so wait for the focus itself.
    await loadCalendar();
    const dialog = await screen.findByTestId("df-calendar");
    const day = within(dialog).getByRole("button", { name: /, 17 בדצמבר 2026/ });
    await waitFor(() => expect(day).toHaveFocus());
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

  it("Escape closes only the calendar after the form sheet rerenders with a new close callback", () => {
    const initialClose = vi.fn();
    const closeSheet = vi.fn();
    const sheet = (onClose) => (
      <NextIntlClientProvider locale="he" messages={he}>
        <Dialog open onClose={onClose} label="בקשה">
          <DateField label="יום" value="2026-12-17" onChange={() => {}} testId="df" />
        </Dialog>
      </NextIntlClientProvider>
    );
    const { rerender } = render(sheet(initialClose));
    fireEvent.click(screen.getByTestId("df"));
    rerender(sheet(closeSheet));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("df-calendar")).toBeNull();
    expect(initialClose).not.toHaveBeenCalled();
    expect(closeSheet).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(closeSheet).toHaveBeenCalledTimes(1);
  });

  it("keeps native form bounds, disabled validity and named date values", () => {
    const control = (props) => (
      <NextIntlClientProvider locale="he" messages={he}>
        <form data-testid="date-form">
          <DateField label="יום" name="day" onChange={() => {}} {...props} />
        </form>
      </NextIntlClientProvider>
    );
    const { rerender } = render(control({ value: "2026-12-17", min: "2026-12-18" }));
    const form = screen.getByTestId("date-form");
    expect(form).toBeInvalid();
    rerender(control({ value: "2026-12-19", max: "2026-12-18" }));
    expect(form).toBeInvalid();
    rerender(control({ value: "", required: true, disabled: true }));
    expect(form).toBeValid();
    expect(new window.FormData(form).has("day")).toBe(false);
    rerender(control({ value: "2026-12-18", min: "2026-12-18", required: true }));
    expect(form).toBeValid();
    expect(new window.FormData(form).get("day")).toBe("2026-12-18");
  });

  it("keeps Tab inside a dialog that has only a date button and a validation proxy", () => {
    wrap(
      <Dialog open onClose={() => {}} label="בקשה">
        <DateField label="יום" required value="" onChange={() => {}} testId="df" />
      </Dialog>,
    );
    expect(screen.getByTestId("df")).toHaveFocus();
    expect(fireEvent.keyDown(window, { key: "Tab" })).toBe(false);
    expect(screen.getByTestId("df")).toHaveFocus();
  });

  it("moves focus after native validation settles, without opening the calendar or taking focus from another field", () => {
    const frames = [];
    const requestFrame = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => frames.push(callback));
    try {
      wrap(
        <form aria-label="בדיקת תאריך">
          <input aria-label="שדה אחר" required />
          <DateField label="יום" name="day" required value="" onChange={() => {}} testId="df" />
        </form>,
      );
      const hidden = screen.getByRole("form", { name: "בדיקת תאריך" }).elements.namedItem("day");
      expect(hidden).toHaveAttribute("type", "date");
      const other = screen.getByRole("textbox", { name: "שדה אחר" });
      const button = screen.getByTestId("df");
      expect(hidden).toBeRequired();
      fireEvent.invalid(hidden);
      hidden.focus();
      expect(hidden).toHaveFocus();
      frames.shift()(0);
      expect(button).toHaveFocus();
      expect(screen.queryByTestId("df-calendar")).toBeNull();

      fireEvent.invalid(hidden);
      other.focus();
      frames.shift()(0);
      expect(other).toHaveFocus();
    } finally {
      requestFrame.mockRestore();
    }
  });

  it("clearable={false} offers no clear and keeps the day when it is pressed again", () => {
    const onChange = vi.fn();
    wrap(<DateField label="יום" clearable={false} value="2026-12-17" onChange={onChange} testId="df" />);
    fireEvent.click(screen.getByTestId("df"));
    expect(screen.queryByTestId("df-clear")).toBeNull();
    fireEvent.click(within(screen.getByTestId("df-calendar")).getByRole("button", { name: /, 17 בדצמבר 2026/ }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("a form sent with no day says so at the field, until a day is chosen (MEH-4467)", () => {
    const field = (props) => (
      <NextIntlClientProvider locale="he" messages={he}>
        <form data-testid="df-form"><DateField label="יום" onChange={() => {}} testId="df" {...props} /></form>
      </NextIntlClientProvider>
    );
    const { rerender } = render(field({ required: true, value: "" }));
    expect(screen.queryByRole("alert")).toBeNull();
    screen.getByTestId("df-form").reportValidity();
    return waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(he.common.date_field.required)).then(() => {
      const button = screen.getByTestId("df");
      expect(button).toHaveAttribute("aria-invalid", "true");
      expect(button.getAttribute("aria-describedby")).toContain(screen.getByRole("alert").id);
      rerender(field({ required: true, value: "2026-12-17" }));
      expect(screen.queryByRole("alert")).toBeNull();
      expect(button).not.toHaveAttribute("aria-invalid");
      rerender(field({ required: true, value: "2026-12-17", min: "2026-12-20" }));
      screen.getByTestId("df-form").reportValidity();
      return waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(he.common.date_field.out_of_range));
    });
  });
});
