// Pick a day in ui/DateField in a real browser: open the calendar, page to the
// month, press the day. The field's value is its `data-value` attribute.
import { expect, type Locator, type Page } from "@playwright/test";

const MAX_MONTHS = 36;

export async function pickDate(page: Page, field: Locator, iso: string): Promise<void> {
  await field.click();
  const dialog = page.getByRole("dialog").last();
  await expect(dialog).toBeVisible();
  if (!iso) {
    await dialog.getByRole("button", { name: "ניקוי" }).click();
    return;
  }
  // Days carry their date in `data-day`, so the month shown is known.
  const day = dialog.locator(`[data-day="${iso}"]:not([data-outside]) button`);
  for (let i = 0; i < MAX_MONTHS && (await day.count()) === 0; i += 1) {
    const first = (await dialog.locator("[data-day]:not([data-outside])").first().getAttribute("data-day")) || "";
    await dialog.getByRole("button", { name: iso > first ? "עבור לחודש הבא" : "עבור לחודש הקודם" }).click();
  }
  await day.click();
  await expect(dialog).toBeHidden();
}

/** Assert the field holds this «YYYY-MM-DD» value. */
export async function expectDate(field: Locator, iso: string): Promise<void> {
  await expect(field).toHaveAttribute("data-value", iso);
}
