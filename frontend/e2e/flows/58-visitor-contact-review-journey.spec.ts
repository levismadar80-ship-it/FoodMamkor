import { test, expect } from "./_cloudinary-stub";
import { pickProducer, openDetail, watchPageErrors, detailPath, REQUIREMENTS } from "./_producer-fixture";
import { layoutSettled } from "./_layout-settled";

/**
 * Spec:     58-visitor-contact-review-journey
 * Purpose:  The visitor's journey across pages (MEH-4097): home with nothing
 *           to ask → a business page → a WhatsApp tap → days later, home asks
 *           «איך היה אצל X?» → «כתבו ביקורת» leads to that business's reviews →
 *           «לא עכשיו» closes it, and home does not ask again.
 * Touches:  the REAL backend through the `/api` proxy (feed + one business),
 *           and the browser's localStorage. No registration, no DB write
 *           beyond the anonymous WhatsApp-click row spec 04 already makes.
 * Does NOT: wait real days. After the tap, the stored contact time is moved
 *           back 3 days in the browser — injecting the end state, not a fake
 *           clock (a fake clock would also freeze the app's own timers). The
 *           2–14 day window itself is unit-tested in
 *           __tests__/ContactHistoryReviewNudge.test.js.
 * Related:  04-whatsapp-click (same CTA and the same pick), owner journey in
 *           19-publish-approve-visible, admin lead journey in
 *           37-outreach-prefill.
 * History:  MEH-4097 (creation).
 */

const NUDGE = '[data-testid="home-review-nudge"]';
const DAY_MS = 86_400_000;
const NUDGE_AGE_DAYS = 3;
// Proving the card does NOT come: give it longer than it needs to appear
// (one /api/producers/{id} read after mount) and require that it never does.
const ABSENT_BOUND_MS = 6_000;
// Five page loads (each allowed 20 s) and two 6 s absence bounds do not fit
// the 45 s default of playwright.config.ts on a loaded runner.
const JOURNEY_TIMEOUT_MS = 120_000;

test.describe("Visitor journey: contact → home asks for a review", () => {
  test("home asks about a business contacted 3 days ago, once", async ({ page }) => {
    test.setTimeout(JOURNEY_TIMEOUT_MS);
    const pageErrors = watchPageErrors(page);
    const producer = await pickProducer(page.request, REQUIREMENTS.whatsappPrimary);
    await page.route("https://wa.me/**", (route) => route.abort());
    await page.route("https://api.whatsapp.com/**", (route) => route.abort());

    // 1. A new visitor: home renders, and asks about nothing.
    await page.goto("/");
    await expect(page.locator('[data-testid="home-cta"]')).toBeVisible({ timeout: 20_000 });
    await expect(
      page.locator(NUDGE).first().waitFor({ timeout: ABSENT_BOUND_MS }),
      "a visitor who contacted no one was asked for a review",
    ).rejects.toThrow(/Timeout/);

    // 2. The business page, and a tap on its WhatsApp button.
    await openDetail(page, producer, pageErrors);
    const cta = page.locator('[data-testid="primary-contact-button"]:visible').first();
    await expect(cta).toHaveAttribute("data-method", "whatsapp", { timeout: 20_000 });
    // The tap opens WhatsApp in this tab; keep the visitor on the page (a
    // stub of the navigation only — the click handlers still run, which is
    // what records the contact).
    await page.evaluate(() =>
      document.addEventListener(
        "click",
        (ev) => {
          const a = (ev.target as Element | null)?.closest?.("a");
          if (a && /wa\.me|whatsapp\.com/.test(a.getAttribute("href") || "")) ev.preventDefault();
        },
        true,
      ),
    );
    await layoutSettled(cta);
    await cta.click();
    await expect
      .poll(
        () => page.evaluate(() => localStorage.getItem("contact_history")),
        { message: "the WhatsApp tap did not record the contact", timeout: 10_000 },
      )
      .toContain(String(producer.id));

    // 3. Three days later (the stored time moved back, see the header).
    await page.evaluate(
      ([id, ageMs]) => {
        const list = JSON.parse(localStorage.getItem("contact_history") || "[]");
        const moved = list.map((e: { id: string; at: number }) =>
          e.id === id ? { ...e, at: Date.now() - ageMs } : e,
        );
        localStorage.setItem("contact_history", JSON.stringify(moved));
      },
      [String(producer.id), NUDGE_AGE_DAYS * DAY_MS] as const,
    );

    // 4. Home asks about that business, by name.
    await page.goto("/");
    const card = page.locator(NUDGE);
    await expect(card, "home did not ask about the business contacted 3 days ago").toBeVisible({
      timeout: 20_000,
    });
    expect(producer.name, "the picked business has no name to look for").toBeTruthy();
    await expect(card).toContainText(producer.name!);

    // 5. «כתבו ביקורת» points at that business's reviews, and the address
    //    opens them. Followed with goto, not a click: the Link routes
    //    client-side, and when that lands more than 500 ms after the click
    //    the load guard counts home's sections leaving the page as a shift
    //    on "/" (measured locally: CLS 0.70, every shifted box ending 0×0).
    //    The CTA closing the card on click is unit-tested
    //    (__tests__/HomeReviewNudge.test.jsx, "closed by the CTA").
    const href = await card.locator('[data-testid="home-review-nudge-write"]').getAttribute("href");
    // Decoded: a Hebrew slug reaches the attribute and the URL percent-encoded.
    const ownReviews = `${detailPath(producer)}#reviews`;
    expect(decodeURI(href || ""), "the CTA does not point at this business's reviews").toMatch(
      new RegExp(`(^|/[a-z]{2})${ownReviews.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`),
    );
    await page.goto(href!);
    await expect(page.locator("#reviews")).toBeAttached({ timeout: 20_000 });
    expect(decodeURI(new URL(page.url()).pathname), "the CTA opened another page").toMatch(
      new RegExp(`${detailPath(producer).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`),
    );

    // 6. Back home the card is still there (nothing closed it yet); «לא
    //    עכשיו» closes it, and the next visit does not ask again.
    await page.goto("/");
    await expect(card).toBeVisible({ timeout: 20_000 });
    // «לא עכשיו» is clicked without scrolling to it. Scrolling home to the
    // bottom shifts the page with or without this card: «מה קורה» mounts as
    // it nears the viewport with no reserved height (measured locally, CLS
    // 0.68 with no contact stored; MEH-4059). The load guard would count
    // that here. Once the block reserves its height, use a plain click.
    const later = card.locator('[data-testid="home-review-nudge-later"]');
    await later.dispatchEvent("click");
    await expect(card).toHaveCount(0);
    await page.goto("/");
    await expect(page.locator('[data-testid="home-cta"]')).toBeVisible({ timeout: 20_000 });
    await expect(
      page.locator(NUDGE).first().waitFor({ timeout: ABSENT_BOUND_MS }),
      "home asked again about a business whose card was closed",
    ).rejects.toThrow(/Timeout/);
  });
});
