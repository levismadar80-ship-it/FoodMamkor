import { expect, type Page } from "@playwright/test";

/**
 * The way into the site assistant at this width: the corner button from 768px
 * up, the round button beside the search on a phone (MEH-4821). A business page
 * has one at every width, beside the search, about that business.
 */
export const assistantEntry = (page: Page) =>
  page.locator('[data-testid="chat-launcher"]:visible, [data-testid="header-assistant"]:visible, [data-testid="header-business-assistant"]:visible');

const panel = (page: Page) => page.getByRole("dialog", { name: /עוזרת ה.AI (של מהמקור|על )/ });

/**
 * Opens the assistant and closes it: the proof, at any width, that the lazy
 * chat code has arrived (on a phone it draws nothing until it is opened).
 */
export async function openAndCloseAssistant(page: Page) {
  await assistantEntry(page).click();
  await expect(panel(page), "the assistant opened").toBeVisible({ timeout: 15_000 });
  await panel(page).getByRole("button", { name: "סגרו את חלון העוזרת" }).first().click();
  await expect(panel(page)).toHaveCount(0);
}
