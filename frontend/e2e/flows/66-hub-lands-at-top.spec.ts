import { test, expect } from "./_cloudinary-stub";
import { layoutSettled } from "./_layout-settled";

// MEH-4338: a link into the events hub lands at its TOP.
//
// The hub is rendered by app/[locale]/(whats-on)/layout.js, and the /events
// and /experiences pages used to return null. Next scrolls a navigation to the
// first DOM node of the page segment that changed, so with no node it did not
// scroll at all: Sapir tapped «לכל מה שקורה» low on the home page (05/12) and
// the hub opened at its footer, the old offset clamped to the shorter page.
//
// The entry here is the footer's «אירועים» link from the bottom of /about: a
// client navigation from a scrolled page, the same shape as the home strip,
// but present whatever the backend's supply (the gate read is stubbed to
// "there is something upcoming"). Red before the fix: scrollY stayed at the
// hub's maximum scroll offset.

// /experiences is the same page shape (one fix covers both); its footer link
// follows a gate the server answers first, so it is not a stable entry here.
{
  const path = "/events";
  const label = "אירועים";

  test(`footer «${label}» from the bottom of /about opens ${path} at the top`, async ({ page }) => {
    await page.route((u) => /\/api\/events\/upcoming\/?$/.test(u.pathname), (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: "[{}]" })
    );
    await page.goto("/about");
    const footer = page.locator("footer[data-site-footer]");
    await footer.scrollIntoViewIfNeeded();

    // On a phone each footer group is a closed accordion row; on desktop the
    // heading is plain text. Gated on the project, never on the element, and
    // in the `!== "desktop"` form (MEH-1590, 07-gps-button.spec.ts): the
    // `=== "mobile"` form skipped the accordion on webkit-iphone13, also a
    // phone, so the link stayed folded and the iPhone run failed on it.
    // eslint-disable-next-line playwright/no-conditional-in-test -- gated on the project name, which the product cannot move; desktop has no accordion button
    if (test.info().project.name !== "desktop") await footer.getByRole("button", { name: "גלו" }).click();

    const link = footer.getByRole("link", { name: label, exact: true });
    await expect(link).toBeVisible({ timeout: 15_000 });
    await link.scrollIntoViewIfNeeded();
    // The accordion just opened and the gated link just arrived (MEH-3449).
    await layoutSettled(link);
    const before = await page.evaluate(() => window.scrollY);
    expect(before, "the click must start from a scrolled page, or this proves nothing").toBeGreaterThan(300);

    await link.click();
    await page.waitForURL((u) => u.pathname.endsWith(path));
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 10_000 }).toBe(0);

    // Back still returns to where the reader was (Next restores it; the fix
    // must not have traded that away).
    await page.goBack();
    await page.waitForURL((u) => u.pathname.endsWith("/about"));
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 10_000 }).toBeGreaterThan(300);
  });
}
