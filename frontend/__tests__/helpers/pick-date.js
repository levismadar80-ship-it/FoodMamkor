// Pick a day in ui/DateField the way a person does: open the calendar, page
// to the month, press the day. The field is a button, so its value is read
// from `data-value` (dateValue), not `.value`.
import { fireEvent, within, screen } from "@testing-library/react";

const MAX_MONTHS = 36;
const MAX_YEAR_JUMPS = 200;

/** The value a DateField holds. @param {HTMLElement} field */
export const dateValue = (field) => field.getAttribute("data-value") || "";

/**
 * @param {HTMLElement} field the DateField button (by label, id or testId)
 * @param {string} iso «YYYY-MM-DD», or "" to clear an optional field
 */
export function pickDate(field, iso) {
  fireEvent.click(field);
  const dialog = screen.getAllByRole("dialog").at(-1);
  const scope = within(dialog);
  if (!iso) {
    // By test id when the field has one (tests that mock translations), else by its Hebrew name.
    const clear = dialog.querySelector('[data-testid$="-clear"]') || scope.getByRole("button", { name: /הסרת התאריך|remove date$|clear$/i });
    fireEvent.click(clear);
    return;
  }
  // Far dates (a fixture's 2099): jump a year at a time with Shift+PageDown/Up
  // (DayPicker's own keyboard), then page the last months with the buttons.
  const shown = () => dialog.querySelector("[data-day]:not([data-outside])")?.getAttribute("data-day") || "";
  for (let i = 0; i < MAX_YEAR_JUMPS && Math.abs(Number(iso.slice(0, 4)) - Number(shown().slice(0, 4))) > 1; i += 1) {
    const focused = document.activeElement?.closest?.("[data-day]") ? document.activeElement : null;
    const key = iso > shown() ? "PageDown" : "PageUp";
    const target = focused || dialog.querySelector("[data-day]:not([data-outside]) button:not([disabled])");
    // DayPicker moves from the day it knows is focused: focus one first.
    if (target !== document.activeElement) fireEvent.focus(target);
    fireEvent.keyDown(target, { key, shiftKey: true });
  }
  for (let i = 0; i < MAX_MONTHS; i += 1) {
    const cell = dialog.querySelector(`[data-day="${iso}"]:not([data-outside])`);
    if (cell) {
      fireEvent.click(within(cell).getByRole("button"));
      return;
    }
    // Days carry their date in `data-day`, so the month shown is known.
    const first = dialog.querySelector("[data-day]:not([data-outside])")?.getAttribute("data-day") || "";
    fireEvent.click(scope.getByRole("button", { name: iso > first ? "עבור לחודש הבא" : "עבור לחודש הקודם" }));
  }
  throw new Error(`pickDate: ${iso} not reachable in the calendar`);
}
