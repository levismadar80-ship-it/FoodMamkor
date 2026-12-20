import { expect, type Locator } from "@playwright/test";
import { layoutSettled } from "./_layout-settled";

/**
 * Module:   _row-menu
 * Purpose:  Open a row's ⋮ menu (components/admin/AdminRowMenu.jsx) so that it
 *           stays open and holds still while a test reads or clicks it.
 * Does NOT: pick an item or close the menu: each spec does that its own way.
 * Related:  e2e/flows/_layout-settled.ts (the wait both steps use) ·
 *           AdminRowMenu.jsx `handleReflow` (closes on any scroll, MEH-1251)
 *           and its layout effect (moves the panel once its height is known,
 *           MEH-2230).
 * History:  13/12: one helper for the three admin specs that opened the
 *           menu three different ways. Two measured causes, both test-side:
 *           1. Scroll. When the ⋮ is not clear of the sticky header,
 *              Playwright scrolls before it clicks, and the browser fires that
 *              scroll event a frame after the menu opened, which closes it
 *              (dashboard-manage-events, 3 of 20 runs locally, #6449;
 *              MEH-3827 saw it in admin-users). So the ⋮ goes to the middle
 *              of the screen and the page is let stop moving before the click.
 *           2. A click at a stale position. admin-recipes-kebab «busy menu
 *              item» failed 12 of 90 runs locally: its click({ force: true })
 *              came right after the open, and the mousedown landed at y=641
 *              (under the ⋮, where measureCoords first puts the panel) while
 *              every painted frame had the item at y=471 (the layout effect
 *              had moved the panel above, MEH-2230). `force` skips
 *              Playwright's own wait for a stable box. Which read went stale
 *              was not proven; waiting until the panel is still for 10 frames
 *              before returning made it 60 of 60.
 */
export async function openRowMenu(trigger: Locator): Promise<void> {
  await trigger.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await layoutSettled(trigger);
  await trigger.click();
  await expect(trigger, "the ⋮ was clicked and its menu did not open").toHaveAttribute("aria-expanded", "true");
  const panel = trigger.page().getByRole("menu");
  await expect(panel, "the menu opened and closed again before it was used").toBeVisible();
  await layoutSettled(panel);
}
