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
 * History:  13/12: one helper for the four specs that opened the menu three
 *           different ways. Two measured causes, both test-side:
 *           1. Scroll. When the ⋮ is not clear of the sticky header,
 *              Playwright scrolls before it clicks, and the browser fires that
 *              scroll event a frame after the menu opened, which closes it
 *              (dashboard-manage-events, 3 of 20 runs locally; MEH-3827 saw it
 *              in admin-users). So the ⋮ goes to the middle of the screen and
 *              the page is let stop moving before the click.
 *           2. Position. The panel is placed under the ⋮ first and moved
 *              above it when it does not fit. A `click({ force: true })` skips
 *              Playwright's own "stable" wait and can land where the item was
 *              a frame earlier, outside the menu, which closes it
 *              (admin-recipes-kebab «busy menu item», 3-4 of 30 runs locally:
 *              mousedown at y=641 while the item sat at y=471). So the panel
 *              is let stop moving before the helper returns.
 */
export async function openRowMenu(trigger: Locator): Promise<void> {
  await trigger.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await layoutSettled(trigger);
  await trigger.click();
  await expect(trigger, "the ⋮ was clicked and its menu did not open").toHaveAttribute("aria-expanded", "true");
  await layoutSettled(trigger.page().getByRole("menu"));
}
