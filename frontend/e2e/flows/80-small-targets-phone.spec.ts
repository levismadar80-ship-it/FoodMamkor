/**
 * Spec:     80-small-targets-phone
 * Purpose:  On a phone, every control on the listed pages has a hit area of at
 *           least 44×44 (DESIGN.md «Interactive sizing minimums»). There is no
 *           list of known debt: a new small control fails here and is named.
 * How:      each page at the project's phone width; runLayoutChecks CHECK 3
 *           measures (the CI screen reviewer uses the same check, and its
 *           exceptions live there, each with its reason). Fix a finding with
 *           `min-h-touch md:min-h-0` or `.tap-area`, not with an exception.
 *           On the public pages also headingSpaceChecks: a heading nearer to
 *           the block above it than to its own content fails.
 * Touches:  nothing, reads only (the lead on /admin/outreach is a stubbed answer).
 * Does NOT: open menus and dialogs, look at /en, or see whether two hit areas
 *           overlap (65-tap-steal-sweep does, on the pages with cards).
 * Related:  e2e/_screen-checks.mjs · 00-screen-checks-selftest (its controls) ·
 *           78-cut-labels-phone (the same page lists)
 * History:  MEH-4482 (creation, after 615 → 0).
 */
import { test, expect, type Locator, type Page } from "./_cloudinary-stub";
import { headingSpaceChecks, runLayoutChecks } from "../_screen-checks.mjs";
import { answerOrderSeen, barePath, FLAGGED, OWNER_FRAME, PAGES, settled, watchFailedReads } from "./_owner-sweep";
import { signInAs } from "./_real-session";
import { LOCAL_BACKEND, MANY } from "./_delivery-days-shared";

const PUBLIC = [
  "/", "/producers", "/map", "/events", "/experiences", "/group-buys", "/categories", "/producers/season",
  "/about", "/about/badges", "/about/process", "/about/why-local", "/about/for-businesses",
  "/about/for-businesses/guides", "/about/for-businesses/guides/product-pricing",
  "/about/for-businesses/guides/self-check", "/join", "/join/check", "/join/tools", "/join/pricing",
  "/join/orders", "/join/group-buys", "/login", "/register", "/register/producer", "/register/organizer",
  "/contact", "/recommend", "/ruach-hasadeh",
  // Seeded on the run's own backend only; on staging this address is a 404.
  ...(LOCAL_BACKEND ? [`/${MANY.slug}`] : []),
];
// A preview leaves on its own (_owner-sweep.ts expectedLanding); a flagged page
// is a 404 by design when its build flag is off.
const OWNER = PAGES.filter((p) => !p.endsWith("/preview") && !FLAGGED[p]);
const ADMIN = [
  "/admin", "/admin/producers", "/admin/producers/new", "/admin/reviews", "/admin/reports", "/admin/outreach",
  "/admin/settings", "/admin/users", "/admin/group-buys", "/admin/content", "/admin/experiences",
  "/admin/kashrut", "/admin/recipes",
];

async function expectNoSmallTarget(page: Page, path: string, baseURL: string | undefined): Promise<void> {
  if (!baseURL) throw new Error("playwright config must set baseURL");
  const failed = watchFailedReads(page, new URL(baseURL).origin);
  const answer = await page.goto(path);
  expect(answer?.status(), `control: ${path} answered`).toBe(200);
  await settled(page);
  expect(barePath(page), "control: still on the page asked for").toBe(path);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // A failed read leaves an error state, whose rows were never drawn or measured.
  expect(failed, `control: every read answered on ${path}`).toEqual([]);
  const { out } = await runLayoutChecks(page, "mobile");
  expect(out.filter((f) => f.check === 3).map((f) => f.detail), `small targets on ${path}`).toEqual([]);
}

/** How tall the unbroken strip through the link's middle is where a finger hits the link itself. */
async function hitHeight(link: Locator): Promise<number> {
  await link.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  return link.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const hits = (y: number) => el.contains(document.elementFromPoint(x, y));
    const middle = Math.round(r.top + r.height / 2);
    if (!hits(middle)) return 0;
    let top = middle;
    let bottom = middle;
    while (hits(top - 1)) top -= 1;
    while (hits(bottom + 1)) bottom += 1;
    return bottom - top + 1;
  });
}

test.describe("every control on a phone is at least 44px to the finger (MEH-4482)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- a phone check; the desktop floor is 32 and is not this spec's
  test.skip(({ isMobile }) => !isMobile, "phone widths only");

  for (const path of PUBLIC) {
    test(`${path}`, async ({ page, baseURL }) => {
      await expectNoSmallTarget(page, path, baseURL);
      // Same visit, second measure (Sapir 27/12: «עכשיו בעונה» 5px under the green band).
      const { out } = await headingSpaceChecks(page);
      expect(out.map((f) => f.detail), `headings pressed under the block above on ${path}`).toEqual([]);
    });
  }

  // The two lines are 28px apart, so 44px centred on each would overlap, and
  // the check above skips a link with words beside it (MEH-4821).
  test("/contact: WhatsApp and email each answer 44px, neither over the other", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
    await page.goto("/contact");
    await settled(page);
    expect(await hitHeight(page.getByTestId("contact-whatsapp"))).toBeGreaterThanOrEqual(44);
    expect(await hitHeight(page.locator('main a[href^="mailto:"]').first())).toBeGreaterThanOrEqual(44);
  });

  for (const path of OWNER) {
    test(`${path}`, async ({ page, baseURL }) => {
      await signInAs(page, "producer");
      await answerOrderSeen(page);
      await expectNoSmallTarget(page, path, baseURL);
      await expect(page.locator(OWNER_FRAME).first(), "control: inside the owner dashboard").toBeAttached();
    });
  }

  // The seeded list is empty: the page above has rows only while spec 37 holds
  // its leads open in another worker, so the row's links were seen by luck.
  test("/admin/outreach with a lead: every link of its card", async ({ page, baseURL }) => {
    await signInAs(page, "admin");
    const lead = {
      id: "00000000-0000-4000-8000-000000004821",
      name: "חוות הדוגמה",
      city: "חיפה",
      category: "ירקות",
      phone: "0501234567",
      instagram: "@farm_example",
      website: "https://example.com",
      status: "new",
      source: "self_request",
      notes: "https://example.com/menu",
      suggested_by_name: "דנה",
      suggested_by_email: "d@example.com",
      matching_draft: { id: "00000000-0000-4000-8000-000000004822", name: "דף", status: "draft", sendable: true },
    };
    await page.route(/\/api\/admin\/outreach(\?.*)?$/, (route) => route.fulfill({ json: [lead] }));
    await expectNoSmallTarget(page, "/admin/outreach", baseURL);
    await expect(page.getByTestId(`matching-draft-${lead.id}`).getByRole("link"), "control: the row was drawn").toBeVisible();
    await expect(page.locator('main a[href="tel:+972501234567"], main a[href="tel:0501234567"]').first()).toBeVisible();
  });

  for (const path of ADMIN) {
    test(`${path}`, async ({ page, baseURL }) => {
      await signInAs(page, "admin");
      await expectNoSmallTarget(page, path, baseURL);
      await expect(page.locator('a[href$="/admin/producers"]').first(), "control: inside the admin").toBeAttached();
    });
  }
});
