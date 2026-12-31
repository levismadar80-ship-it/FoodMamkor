// Pick a day in ui/DateField the way a person does: open the calendar, page
// to the month, press the day. The field is a button, so its value is read
// from `data-value` (dateValue), not `.value`.
import { fireEvent, within, screen } from "@testing-library/react";
import { vi } from "vitest";
import { press } from "./press-by-name";
import { loadCalendar } from "@/components/ui/DateField";
import { dateTimeFormat } from "@/lib/intl-cache";

// DateField loads its calendar on first press (async import). Load it with
// the test file, so a press opens the dialog in the same tick, as it does for
// her once the hover/focus preload has landed.
await loadCalendar();

const MAX_MONTHS = 36;
const MAX_YEAR_JUMPS = 200;
const MONTHS = Array.from({ length: 12 }, (_, m) => dateTimeFormat("he-IL", { month: "long" }).format(new Date(2026, m, 1)));
// Day and month buttons are found by their aria-label: a role + name query
// computes every button's name with getComputedStyle, which made a pick 3x slower.
const HIDDEN_OK = { hidden: true };
const DAY_BUTTON = /, \d{1,2} .+ \d{4}$/;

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
  if (!farYear) return press(field);
  const fake = vi.isFakeTimers();
  const before = Date.now();
  vi.setSystemTime(new Date(`${iso}T12:00:00`));
  try {
    press(field);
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
    const clear = scope.queryByTestId(/-clear$/) || scope.getByRole("button", { name: /הסרת התאריך|remove date$|clear$/i });
    fireEvent.click(clear);
    return;
  }
  const [year, month, day] = iso.split("-").map(Number);
  // A day button is labelled «<weekday>, 17 בדצמבר 2026»; the month shown is the
  // caption, the «status» region («דצמבר 2026»).
  const dayName = new RegExp(`, ${day} ב${MONTHS[month - 1]} ${year}$`);
  const shown = () => {
    const name = scope.getByRole("status", HIDDEN_OK).textContent || "";
    const y = Number(name.match(/\d{4}/)?.[0]);
    const m = MONTHS.findIndex((n) => name.includes(n));
    return y * 12 + m;
  };
  const target = year * 12 + (month - 1);
  // Far dates (a fixture's 2099): jump a year at a time with Shift+PageDown/Up
  // (DayPicker's own keyboard), then page the last months with the buttons.
  for (let i = 0; i < MAX_YEAR_JUMPS && Math.abs(target - shown()) > 12; i += 1) {
    const firstDay = scope.getAllByLabelText(DAY_BUTTON).find((b) => !b.disabled);
    // DayPicker moves from the day it knows is focused: focus one first.
    fireEvent.focus(firstDay);
    fireEvent.keyDown(firstDay, { key: target > shown() ? "PageDown" : "PageUp", shiftKey: true });
  }
  for (let i = 0; i < MAX_MONTHS; i += 1) {
    const hit = scope.queryAllByLabelText(dayName)[0];
    if (hit) {
      fireEvent.click(hit);
      return;
    }
    fireEvent.click(scope.getByLabelText(target > shown() ? "עבור לחודש הבא" : "עבור לחודש הקודם"));
  }
  throw new Error(`pickDate: ${iso} not reachable in the calendar`);
}
