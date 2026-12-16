// Pick a day in ui/DateField the way a person does: open the calendar, page
// to the month, press the day. The field is a button, so its value is read
// from `data-value` (dateValue), not `.value`.
import { fireEvent, within, screen } from "@testing-library/react";
import { vi } from "vitest";
import { loadCalendar } from "@/components/ui/DateField";

// DateField loads its calendar on first press (async import). Load it with
// the test file, so a press opens the dialog in the same tick, as it does for
// her once the hover/focus preload has landed.
await loadCalendar();

const MAX_MONTHS = 36;
const MAX_YEAR_JUMPS = 200;

/** The value a DateField holds. @param {HTMLElement} field */
export const dateValue = (field) => field.getAttribute("data-value") || "";

/**
 * Open the calendar. An empty field opens on today's month, so a far date
 * (a fixture's 2099) would need ~70 re-renders of year jumps: over 5 s on a
 * loaded CI runner. Instead the clock reads the target day for the one click
 * that opens it, so the calendar opens on that month, then the clock goes
 * back: fake timers keep their own time, real ones are restored.
 * @param {HTMLElement} field @param {string} iso
 */
function openOn(field, iso) {
  const farYear = iso && !dateValue(field) && Math.abs(Number(iso.slice(0, 4)) - new Date().getFullYear()) > 1;
  if (!farYear) return fireEvent.click(field);
  const fake = vi.isFakeTimers();
  const before = Date.now();
  vi.setSystemTime(new Date(`${iso}T12:00:00`));
  try {
    fireEvent.click(field);
  } finally {
    if (fake) vi.setSystemTime(before);
    else vi.useRealTimers();
  }
}

/**
 * @param {HTMLElement} field the DateField button (by label, id or testId)
 * @param {string} iso «YYYY-MM-DD», or "" to clear an optional field
 */
export function pickDate(field, iso) {
  openOn(field, iso);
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
