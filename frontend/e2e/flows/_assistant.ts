import { expect, type Page } from "@playwright/test";

/**
 * The way into the site assistant: the button beside the search in the top bar,
 * at every width. No floating button since 29/12/2026 (Sapir). A business page
 * has one of its own there, about that business.
 */
export const assistantEntry = (page: Page) =>
  page.locator('[data-testid="header-assistant"]:visible, [data-testid="header-business-assistant"]:visible');

const panel = (page: Page) => page.getByRole("dialog", { name: /עוזרת ה.AI (של מהמקור|על )/ });

/**
 * Opens the assistant and closes it: the proof, at any width, that the lazy
 * chat code has arrived (it draws nothing until it is opened).
 */
export async function openAndCloseAssistant(page: Page) {
  await assistantEntry(page).click();
  await expect(panel(page), "the assistant opened").toBeVisible({ timeout: 15_000 });
  await panel(page).getByRole("button", { name: "סגרו את חלון העוזרת" }).first().click();
  await expect(panel(page)).toHaveCount(0);
}
