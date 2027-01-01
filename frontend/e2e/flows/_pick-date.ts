// Pick a day in ui/DateField in a real browser: open the calendar, page to the
// month, press the day. The field's value is its `data-value` attribute.
import { expect, type Locator, type Page } from "@playwright/test";

const MAX_MONTHS = 36;

export async function pickDate(page: Page, field: Locator, iso: string): Promise<void> {
  await field.click();
  // By its days: the field may sit in a dialog of its own (the custom request),
  // which is the last one again once the calendar closes.
  const dialog = page.getByRole("dialog").filter({ has: page.locator("[data-day]") }).last();
  await expect(dialog).toBeVisible();
  if (!iso) {
    // common.date_field.clear
    await dialog.getByRole("button", { name: "הסרת התאריך" }).click();
    await expect(dialog).toBeHidden();
    return;
  }
  // Days carry their date in `data-day`, so the month shown is known.
  const shown = async () => (await dialog.locator("[data-day]:not([data-outside])").first().getAttribute("data-day")) || "";
  // A far year (a licence that ran out in 2024): Shift+PageUp/Down jumps a
  // year. A jump replaces the focused button. Target an enabled day in the
  // newly rendered month each time, including the second jump across New Year.
  const jumpFrom = dialog.locator("[data-day]:not([data-outside]) button:enabled").first();
  const year = Number(iso.slice(0, 4));
  for (let i = 0; i < 200; i += 1) {
    const from = await shown();
    if (Math.abs(year - Number(from.slice(0, 4))) <= 1) break;
    await jumpFrom.press(iso > from ? "Shift+PageDown" : "Shift+PageUp");
    await expect.poll(shown).not.toBe(from);
  }
  const day = dialog.locator(`[data-day="${iso}"]:not([data-outside]) button`);
  for (let i = 0; i < MAX_MONTHS && (await day.count()) === 0; i += 1) {
    const first = await shown();
    await dialog.getByRole("button", { name: iso > first ? "עבור לחודש הבא" : "עבור לחודש הקודם" }).click();
  }
  await day.click();
  await expect(dialog).toBeHidden();
}

/** Assert the field holds this «YYYY-MM-DD» value. */
export async function expectDate(field: Locator, iso: string): Promise<void> {
  await expect(field).toHaveAttribute("data-value", iso);
}
