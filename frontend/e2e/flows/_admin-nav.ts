/**
 * Module:   _admin-nav
 * Purpose:  The admin navigation as a person on this screen meets it: the
 *           sidebar on a desktop; on a phone the menu behind the header's
 *           button, opened first. One place, so a spec that asserts a count or
 *           an entry does not carry the shape of the menu.
 * Does NOT: assert anything about the entries; the spec does.
 * Related:  app/[locale]/admin/AdminLayoutClient.jsx.
 * guard-ok: a helper, not a spec; the specs that call it import test from
 *           _cloudinary-stub.
 * History:  MEH-4467 (the phone's tab strip became one menu button, #7555).
 *           The strip is still matched, so the specs pass on both sides of that
 *           merge; drop `div.md\:hidden > nav` once #7555 is on staging.
 */
import { expect, type Locator, type Page } from "@playwright/test";

export const adminMenuToggle = (page: Page) => page.locator('[data-testid="admin-menu-toggle"]:visible');

export async function openAdminNav(page: Page): Promise<Locator> {
  const bar = page.locator("aside nav:visible, div.md\\:hidden > nav:visible");
  const menu = page.getByTestId("admin-menu");
  await expect(bar.or(adminMenuToggle(page)).first(), "the admin navigation never rendered").toBeVisible({ timeout: 15_000 });
  if (await bar.count()) return bar;
  if (!(await menu.count())) await adminMenuToggle(page).click();
  await expect(menu, "the menu button opened nothing").toBeVisible();
  return menu;
}
