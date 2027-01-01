import type { Locator } from "@playwright/test";
import { test, expect, type Page } from "../_cloudinary-stub";
import { layoutSettled } from "../_layout-settled";
import he from "../../../messages/he.json";
import en from "../../../messages/en.json";
import PRODUCT_SHOTS from "../../../lib/product-shots.json";
import { pricingCopyValues } from "../../../lib/pricing";

/**
 * Spec:     manual/join
 * Purpose:  docs/MANUAL_TESTING.md § `MEH-995 — /join: דף הצטרפות כבית עסק`,
 *           converted under MEH-1249 stage 2 (chunk 2 — one page per PR).
 *           Every test carries `// MT:MEH-995:<n>` — the matrix row it
 *           discharges (docs/qa/manual-testing-matrix.md, all eight rows
 *           CONVERT-PW, destructive = no).
 * Touches:  static SSG routes only (`/join`, `/about/for-businesses`,
 *           `/en/about/for-businesses`) — no API writes, no auth. Item 6
 *           navigates into `/register/producer` and stops at the first
 *           frame; nothing is submitted.
 * Locators: `getByTestId` only (docs/E2E-LOCATORS.md). /join already shipped
 *           `join-cta` / `join-how` / `join-prepare` / `join-card` /
 *           `join-testimonial` / `join-faq`; this chunk adds three
 *           attribute-only ids — `join-hero`, `join-step-numeral`
 *           (frontend/app/[locale]/join/page.js) and
 *           `about-business-showcase`
 *           (frontend/app/[locale]/about/for-businesses/page.js). Inside a
 *           section the spec scopes by element/role (`h1`, `h3`, `link`,
 *           `blockquote`, `figure li`), never by text.
 * Copy:     expected strings come from messages/he.json (`join.*`,
 *           `about_business.showcase.*`) and, for item 5, messages/en.json —
 *           a copy edit moves the expectation with it. The ONE literal
 *           Hebrew list in this file (`HERO_FEES_VOCAB`) is a DENY-list, not
 *           expected copy: item 1 asserts the hero carries no premium / fee
 *           language, and a deny-list cannot be derived from the copy it
 *           forbids.
 * Does NOT: assert item 7 (footer "הוסיפו את העסק שלכם" → `/join`) — COVERED
 *           at component level by
 *           frontend/__tests__/FooterNavGroups.test.jsx:62 (the business
 *           group's href list is exactly ["/join", "/about/process",
 *           "/about/for-businesses"]); the footer link carries no testid, so
 *           no PW duplicate was written. Item 4 counts FIVE showcase
 *           components, not the six the checklist row names: the `verified`
 *           entry is absent from the page's item list under MEH-1285
 *           (legal-gated — for-businesses/page.js:238-239), so six is a stale
 *           expectation in the doc, not a bug in the page — recorded in
 *           docs/qa/conversion-progress.md.
 * Related:  frontend/__tests__/BusinessCtaLink.test.jsx (the auth-state CTA
 *           swap, vitest), frontend/__tests__/RegisterProducerClient-01.test.jsx:232
 *           (the pre-flight screen item 6 lands on), docs/qa/conversion-page-map.md.
 * History:  MEH-1249 chunk 2 (creation, 04/09). MEH-2799 (v2): FAQ case
 *           follows the new section; item 8 moved to vitest (the slot is gone);
 *           four v2 cases added — one «פותחים חנות» on screen at 390 + 1280, no
 *           horizontal overflow at 390/768/1024/1280, no video bytes on load,
 *           toggletip overlays without reflow. Locators: `join-sticky-bar`,
 *           `join-sticky-cta`, `join-closing-cta`, `join-features`,
 *           `join-group-card`, `join-panel`, `join-check-item`, `join-clip`,
 *           `join-feature-tip(-button)` (all attribute-only).
 */

const COPY = he.join;
// MEH-3166: the cost answer takes its numbers from lib/pricing.js as ICU values.
const PRICING_VALUES: Record<string, string> = pricingCopyValues();
const COST_ANSWER = COPY.faq.a_cost.replace(/\{(\w+)\}/g, (_m, name: string) => PRICING_VALUES[name]);
const SHOWCASE_HE = he.about_business.showcase;
const SHOWCASE_EN = en.about_business.showcase;
const FIRST_PAINT = { timeout: 15_000 };

// MEH-1792 (re-measured 2026-09-04 on this spec): during the app's page-transition
// window a second copy of the page tree exists briefly OUTSIDE `#main-content`,
// so a page-wide `getByTestId` can resolve to TWO elements and fail strict mode
// ("resolved to 2 elements … unexpected value hidden") — seen on the mobile
// project in both a red-control run and a green run. Scoping every locator to
// the `#main-content` landmark (layout.js) names the live tree only. Same fix
// as e2e/flows/27-delivery-day-discoverability.spec.ts:73.
const scope = (page: Page) => page.locator("#main-content");

/** Deny-list for item 1 — the hero must not mention premium tiers or fees (MEH-617: the price answer lives in the FAQ, Etsy pattern). */
const HERO_FEES_VOCAB = ["פרימיום", "עמלה", "עמלות"];

/** The numerals the page renders: 1..3 (step 4 repeated a benefit, removed 26/12; MEH-2564 dropped the «01–04» zero-pad). */
const STEP_NUMERALS = ["1", "2", "3"];

/** The five showcase item titles the page renders today (verified is MEH-1285 gated). */
const SHOWCASE_ITEM_TITLES_HE = Object.values(SHOWCASE_HE.items).map((item) => item.title);

async function noHorizontalOverflow(el: Locator): Promise<void> {
  const [scrollWidth, clientWidth] = await el.evaluate((node: HTMLElement) => [
    node.scrollWidth,
    node.clientWidth,
  ]);
  expect(scrollWidth, "section must not overflow its own box horizontally").toBeLessThanOrEqual(
    clientWidth + 1,
  );
}

async function computedDirection(el: Locator): Promise<string> {
  return el.evaluate((node: HTMLElement) => getComputedStyle(node).direction);
}

/** True when the element at `el`'s centre is `el` or inside it — i.e. nothing is painted over it. */
async function isOnTop(el: Locator): Promise<boolean> {
  return el.evaluate((node: HTMLElement) => {
    const r = node.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return Boolean(hit && node.contains(hit));
  });
}

/** «פותחים חנות» controls a visitor can press: painted, on screen, and at least half out from under the
 * sticky header, where the bar already takes over (MEH-4821). The sticky bar fades, so opacity counts. */
async function visibleJoinCtas(page: Page): Promise<number> {
  return page.evaluate(() => {
    const ids = ["join-cta", "join-sticky-cta", "join-closing-cta"];
    const vh = window.innerHeight;
    const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--chrome-top")) || 0;
    let n = 0;
    for (const id of ids) {
      for (const el of document.querySelectorAll(`#main-content [data-testid="${id}"]`)) {
        const r = el.getBoundingClientRect();
        let node: Element | null = el;
        let painted = true;
        while (node) {
          const cs = getComputedStyle(node);
          if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) < 0.5) painted = false;
          node = node.parentElement;
        }
        if (painted && r.height > 0 && r.bottom > header + r.height / 2 && r.top < vh) n += 1;
      }
    }
    return n;
  });
}

async function gotoJoin(page: Page): Promise<void> {
  await page.goto("/join");
  // Count gate first (retries; the strict visibility check below would throw
  // instead of waiting if a stray copy ever landed INSIDE the landmark).
  await expect(scope(page).getByTestId("join-hero")).toHaveCount(1, FIRST_PAINT);
  await expect(scope(page).getByTestId("join-hero")).toBeVisible(FIRST_PAINT);
}

// MEH-4024: the tool list (JoinFeatures) moved from /join to /join/tools; the
// shelf, clip, panel and toggletip cases below run there.
async function gotoTools(page: Page): Promise<void> {
  await page.goto("/join/tools");
  await expect(scope(page).getByTestId("join-features")).toHaveCount(1, FIRST_PAINT);
  await expect(scope(page).getByTestId("join-features")).toBeVisible(FIRST_PAINT);
}

test.describe("manual › /join (MEH-995)", () => {
  // MT:MEH-995:1 — /join is live: hero h1, gold eyebrow, ONE "פותחים חנות" CTA with the free-to-join hint; no premium/fees copy in the hero.
  test("hero: h1 + eyebrow, a single CTA with the trust hint, no fees vocabulary", async ({ page }) => {
    await gotoJoin(page);
    const hero = scope(page).getByTestId("join-hero");
    await expect(hero.getByRole("heading", { level: 1 })).toHaveText(COPY.h1);
    await expect(hero).toContainText(COPY.eyebrow);
    // toHaveCount(1) page-wide, not just "visible": the page's whole point is
    // ONE door to the wizard, so a second CTA anywhere must fail here.
    const cta = scope(page).getByTestId("join-cta");
    await expect(cta).toHaveCount(1);
    await expect(hero.getByTestId("join-cta")).toHaveText(COPY.cta);
    await expect(cta).toHaveAttribute("href", /\/register\/producer(?:[/?#]|$)/);
    await expect(hero).toContainText(COPY.import_link);
    // MEH-3166 (ADR-042): the hint under the button is «חינם להצטרף» and no
    // longer names fees, so the whole hero is checked — nothing is taken out
    // first. The price answer lives in the FAQ and on /join/pricing.
    const heroText = (await hero.textContent()) ?? "";
    for (const word of HERO_FEES_VOCAB) {
      expect(heroText, `hero must not mention "${word}"`).not.toContain(word);
    }
  });

  // MT:MEH-995:2 — "איך זה עובד": numerals 1–3 intact (not clipped, even at 320px), 3 titles + texts, link → /about/process.
  // MEH-2564: the numerals are 36px round badges now, not 01–04 in Cormorant.
  test("three steps: numerals 1–3 unclipped at 320px, titles from copy, process link", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await gotoJoin(page);
    const how = scope(page).getByTestId("join-how");
    await how.scrollIntoViewIfNeeded();
    await expect(how).toContainText(COPY.how.heading);

    const numerals = how.getByTestId("join-step-numeral");
    await expect(numerals).toHaveCount(STEP_NUMERALS.length);
    for (let i = 0; i < STEP_NUMERALS.length; i += 1) {
      const numeral = numerals.nth(i);
      await expect(numeral).toHaveText(STEP_NUMERALS[i]);
      await numeral.scrollIntoViewIfNeeded();
      const box = await numeral.boundingBox();
      expect(box, `numeral ${STEP_NUMERALS[i]} must render a box`).not.toBeNull();
      // Inside the 320px viewport on both edges — a glyph pushed past x=0 or
      // past 320 is what "clipped" looks like in RTL flow.
      expect(box!.x, `numeral ${STEP_NUMERALS[i]} left edge`).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width, `numeral ${STEP_NUMERALS[i]} right edge`).toBeLessThanOrEqual(320);
      // MEH-2564: a round badge — as tall as it is wide. A squeezed or wrapped
      // badge breaks that ratio.
      expect(Math.abs(box!.height - box!.width), `numeral ${STEP_NUMERALS[i]} badge must stay round`).toBeLessThan(1);
      await noHorizontalOverflow(numeral);
    }
    await noHorizontalOverflow(how);

    const titles = how.getByRole("heading", { level: 3 });
    await expect(titles).toHaveCount(3);
    for (const n of ["1", "2", "3"] as const) {
      await expect(titles.nth(Number(n) - 1)).toHaveText(COPY.how[`step${n}_title`]);
      await expect(how).toContainText(COPY.how[`step${n}_text`]);
    }

    const processLink = how.getByRole("link");
    await expect(processLink).toHaveCount(1);
    await expect(processLink).toHaveText(COPY.how.process_link);
    await expect(processLink).toHaveAttribute("href", /\/about\/process(?:[/?#]|$)/);
  });

  // MT:MEH-995:3 — FAQ at the end: "כמה זה עולה?" with the ADR-042 answer (MEH-3166), link "לכל השאלות" → /about/for-businesses.
  // MEH-2799: the section now has its own h2 and its questions are h3.
  test("FAQ: heading, two closed blocks and five questions, the locked cost answer, link to the full FAQ", async ({ page }) => {
    await gotoJoin(page);
    const faq = scope(page).getByTestId("join-faq");
    await faq.scrollIntoViewIfNeeded();
    await expect(faq.getByRole("heading", { level: 2 })).toHaveText(COPY.faq.heading);
    const questions = faq.getByRole("heading", { level: 3 });
    // Sapir 23/12: the comparison and the draft offer are closed rows above the questions.
    await expect(questions).toHaveCount(7); // Sapir 22/12 («לקצר ולאחד»): five questions; licence, new site, Google and no-time are on the full FAQ or elsewhere on /join
    await expect(questions).toHaveText([/./, /./, COPY.faq.q_cost, /./, /./, /./, /./]);
    // Accordion (Sapir, 07/11): every answer closed on load; a tap on a
    // question opens its answer.
    const items = faq.getByTestId("join-faq-item");
    const first = items.nth(0);
    await expect(first.getByText(COST_ANSWER)).toBeHidden();
    // The ticket named only the count; this positional assertion is the
    // other half, and it would have gone red on the wrong text. Sapir 22/12:
    // FAQ_KEYS starts [cost, integrations, …], so index 1 is the
    // existing-site answer.
    await expect(items.nth(1).getByText(COPY.faq.a_integrations)).toBeHidden();
    await first.locator("summary").click();
    await expect(first.getByText(COST_ANSWER)).toBeVisible();
    // MEH-3166: the cost answer carries the one link to the price list.
    await expect(first.getByTestId("join-pricing-link")).toHaveAttribute("href", /\/join\/pricing(?:[/?#]|$)/);
    const allLink = faq.getByRole("link", { name: COPY.faq.all_link });
    await expect(allLink).toHaveCount(1);
    await expect(allLink).toHaveAttribute("href", /\/about\/for-businesses(?:[/?#]|$)/);
  });

  // MT:MEH-995:4 — "כך נראית חנות מלאה במהמקור" (MEH-1074 W3.5) on /about/for-businesses: heading, sample screen, component list, nudge; RTL at 375px.
  test("showcase section on /about/for-businesses: example card, components, nudge, RTL at 375px", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/about/for-businesses");
    const showcase = scope(page).getByTestId("about-business-showcase");
    await expect(showcase).toBeAttached(FIRST_PAINT);
    await showcase.scrollIntoViewIfNeeded();
    await expect(showcase).toBeVisible();

    await expect(showcase.getByRole("heading", { level: 2 })).toHaveText(SHOWCASE_HE.heading);
    await expect(showcase).toContainText(SHOWCASE_HE.intro);

    // MEH-4467: the demo shop's own product list, with the mark that it is a sample.
    const card = showcase.locator("figure");
    await expect(card).toHaveCount(1);
    await expect(card.locator("figcaption")).toHaveText(COPY.features.sample_label);
    await expect(card.locator("img")).toHaveAttribute("alt", SHOWCASE_HE.products_alt);

    // FIVE, not six: `verified` is absent from the list under MEH-1285 (legal-gated).
    // When that entry is restored this count — and the checklist row — move to 6.
    const items = showcase.locator("li");
    await expect(items).toHaveCount(5);
    for (let i = 0; i < 5; i += 1) {
      const title = (await items.nth(i).locator("p").first().textContent())?.trim() ?? "";
      expect(SHOWCASE_ITEM_TITLES_HE, `item ${i} title "${title}" must be a showcase item`).toContain(title);
    }
    await expect(showcase).toContainText(SHOWCASE_HE.nudge);

    // RTL at 375px rides this spec: document direction, the section's own
    // computed direction, and no horizontal spill out of the section box.
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    expect(await computedDirection(showcase)).toBe("rtl");
    await noHorizontalOverflow(showcase);
  });

  // MT:MEH-995:5 — English twin: /en/about/for-businesses renders "What a complete profile looks like" + "Example" labels.
  test("English twin: /en/about/for-businesses renders the showcase in English", async ({ page }) => {
    await page.goto("/en/about/for-businesses");
    await expect(page).toHaveURL(/\/en\/about\/for-businesses(?:[/?#]|$)/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    const showcase = scope(page).getByTestId("about-business-showcase");
    await expect(showcase).toBeAttached(FIRST_PAINT);
    await showcase.scrollIntoViewIfNeeded();
    await expect(showcase.getByRole("heading", { level: 2 })).toHaveText(SHOWCASE_EN.heading);
    await expect(showcase.locator("figure img")).toHaveAttribute("alt", SHOWCASE_EN.products_alt);
    expect(await computedDirection(showcase)).toBe("ltr");
  });

  // MT:MEH-995:6 — clicking "פותחים חנות" lands on /register/producer (MEH-4590: on the list of ways, one tap from frame 01).
  test("CTA → wizard: the join CTA lands on the list of ways, and «אמלא בעצמי» opens the first frame", async ({ page }) => {
    await gotoJoin(page);
    await scope(page).getByTestId("join-cta").click();
    await page.waitForURL(/\/register\/producer(?:[/?#]|$)/);
    // The frame itself is covered by RegisterProducerClient-01/-02.test.jsx;
    // here it is only the landing marker — proof the navigation reached the wizard.
    await scope(page).getByTestId("import-way-self").click(FIRST_PAINT);
    await expect(scope(page).getByTestId("register-frame-account")).toBeVisible(FIRST_PAINT);
  });

  // MT:MEH-995:7 — footer "הוסיפו את העסק שלכם" → /join: COVERED by frontend/__tests__/FooterNavGroups.test.jsx:62 (not duplicated here).

  // MT:MEH-995:8 — MEH-2799 removed the testimonial slot outright (it was
  // render-gated off since MEH-2419). Coverage MOVED, not dropped:
  // __tests__/JoinStepNumerals.test.jsx › "the testimonial slot and the
  // duplicate introduction card are gone".

  // ── MEH-2799 · /join v2 ─────────────────────────────────────────────────

  // Never two «פותחים חנות» on screen: hero CTA, sticky bar, closing band — one at
  // a time, at every scroll position, on phone and desktop.
  for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    test(`one «פותחים חנות» on screen at a time, top to bottom — ${size.width}px`, async ({ page }) => {
      await page.setViewportSize(size);
      // A consent choice already made: the cookie banner (z-1100) would
      // otherwise cover the bar on purpose, and the on-top check below is about
      // the chat launcher, not the banner (CookieBanner.jsx: "cookieConsent").
      await page.addInitScript(() => {
        try {
          localStorage.setItem("cookieConsent", "essential");
        } catch {
          /* storage blocked: the banner then shows and this case reports it */
        }
      });
      await gotoJoin(page);
      const scrollHeight = await page.evaluate(() => document.documentElement.scrollHeight);
      const step = Math.round(size.height / 2);
      // MEH-3454: each step below may legitimately take up to its two 2 s polls,
      // so the walk's own worst case is steps × 4 s — 64 s for the 16 steps at
      // 390px (measured locally), more than the 45 s default. The CI failure
      // was a TEST timeout inside scrollTo, not a poll failure, so every poll
      // up to then had passed inside its bound: the walk ran out of the shared
      // budget. The budget is now sized from the bounds the walk declares; no
      // poll bound is loosened and no step is skipped.
      const steps = Math.floor(scrollHeight / step) + 1;
      test.setTimeout(test.info().timeout + steps * 2 * 2_000);
      let sawBar = false;
      for (let y = 0; y <= scrollHeight; y += step) {
        // MEH-3546: the bar's state comes from IntersectionObserver, whose
        // callback is queued after the next rendering update. The reads below
        // could all run before it, so a step could read data-visible before
        // the observer ran for it, and the walk missed the bar (21/11 nightly, WebKit
        // 1280px: failed in 3.8 s, passed on retry; locally 2 of 20 on WebKit,
        // at 390 and 1280). Wait two frames and a task after the scroll, so the
        // observer has delivered for THIS position. Frames, not a timer
        // (testing.md, MEH-2972).
        await page.evaluate(
          (top) =>
            new Promise<void>((resolve) => {
              window.scrollTo(0, top);
              requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0)));
            }),
          y,
        );
        // Gate on settled state, not a timer: the count must come down to <= 1.
        await expect.poll(() => visibleJoinCtas(page), { timeout: 2_000 }).toBeLessThanOrEqual(1);
        // The chat launcher floats in the bottom-END corner over this bar
        // (rtl.md, MEH-1135) from md up; on a phone it steps aside (MEH-3080).
        // Whenever the bar is SHOWN, the hit at its CTA's
        // centre must be the CTA (measured covered at both widths before the
        // fix). One polled condition, not "read visible, then check": near the
        // closing band the bar can flip off between the two reads.
        const bar = scope(page).getByTestId("join-sticky-bar");
        const cta = scope(page).getByTestId("join-sticky-cta");
        await expect
          .poll(async () => (await bar.getAttribute("data-visible")) !== "true" || isOnTop(cta), { timeout: 2_000 })
          .toBe(true);
        if ((await bar.getAttribute("data-visible")) === "true") sawBar = true;
      }
      // Control: the walk really reached the middle of the page, where the bar
      // must have been the one CTA — otherwise "<= 1" could mean "never scrolled".
      expect(sawBar, "the sticky bar never appeared mid-page").toBe(true);
    });
  }

  // No horizontal overflow at the four widths the design was checked at.
  for (const width of [390, 768, 1024, 1280]) {
    test(`no horizontal overflow — ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await gotoJoin(page);
      const [scrollWidth, clientWidth] = await page.evaluate(() => [
        document.documentElement.scrollWidth,
        document.documentElement.clientWidth,
      ]);
      expect(scrollWidth, "the page scrolls sideways").toBeLessThanOrEqual(clientWidth + 1);
      await noHorizontalOverflow(scope(page).getByTestId("join-benefits"));
    });
  }

  // MEH-4024: the tool list (the wide, shelf-based part) now lives on /join/tools.
  for (const width of [390, 768, 1024, 1280]) {
    test(`/join/tools: no horizontal overflow — ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await gotoTools(page);
      const [scrollWidth, clientWidth] = await page.evaluate(() => [
        document.documentElement.scrollWidth,
        document.documentElement.clientWidth,
      ]);
      expect(scrollWidth, "the page scrolls sideways").toBeLessThanOrEqual(clientWidth + 1);
      await noHorizontalOverflow(scope(page).getByTestId("join-features"));
    });
  }

  // Zero video bytes before the features are seen; then only the selected clip.
  // Runs with motion on. The suite default is reducedMotion: "reduce", and under
  // it the clip is paused on purpose (JoinFeatures.jsx, `if (reducedMotion)
  // setClipPaused(true)`), so play() is never called and a preload="none" clip
  // is never fetched. That is the intended product: reduced motion shows the
  // poster and spends no video bytes. The row passed under "reduce" on the
  // Chromium of Playwright 1.62 (why is not measured: that build is not
  // downloadable from the sandbox) and fails on 1.65's (#4762) and on Chromium
  // 153 (measured: 0 requests after the scroll). The row is about the motion
  // path, where play() is what starts the download.
  test.describe("video, with motion", () => {
    test.use({ reducedMotion: "no-preference" });

    test("video requests: none on load, then only the selected clip once the section is in view", async ({ page, browserName }) => {
      const videoUrls: string[] = [];
      const bodyBytes = new Map<string, number>();
      page.on("request", (req) => {
        if (/\.mp4(?:$|\?)/.test(req.url())) videoUrls.push(new URL(req.url()).pathname);
      });
      page.on("requestfinished", async (req) => {
        if (!/\.mp4(?:$|\?)/.test(req.url())) return;
        // sizes() rejects if the page closes mid-call; a lost sample must not
        // surface as an unhandled rejection after the test ended.
        const responseBodySize = await req.sizes().then((s) => s.responseBodySize, () => 0);
        const path = new URL(req.url()).pathname;
        bodyBytes.set(path, (bodyBytes.get(path) ?? 0) + responseBodySize);
      });
      // MEH-4081: since MEH-4024 moved the tools to /join/tools, the clip sits at
      // y≈455 on a 390-wide phone, so at 390×844 it is in view on load and
      // playing it is correct. That read only passed when it beat hydration
      // (measured on staging, 01/12: 5/5 loads at 844 high requested the clip
      // within ~1.1–3 s; 3/3 at 400 high requested nothing). Since 24/12/2026
      // the tools open the page and the clip sits at y≈337, so a 310-high
      // viewport keeps it below the fold, and the control below checks it.
      await page.setViewportSize({ width: 390, height: 310 });
      await gotoTools(page);
      // Gate on a real readiness signal: the features section is hydrated (its
      // selected card exists) before the "nothing yet" read is trusted.
      await expect(scope(page).locator('[data-testid="join-group-card"][data-selected="true"]')).toHaveCount(1);
      // Control: the premise of "none on load" is that the clip is out of view.
      const clipTop = await scope(page).getByTestId("join-clip").evaluate((el) => el.getBoundingClientRect().top);
      const viewportHeight = page.viewportSize()?.height ?? 0;
      expect(clipTop, "the clip is already in view on load, so a request is correct").toBeGreaterThanOrEqual(viewportHeight);
      if (browserName === "chromium") {
        // Proving a request did NOT happen: wait for one with a bound (testing.md,
        // MEH-215). Any request in that window lands in videoUrls through the
        // listener above, so the one read below covers it.
        await page
          .waitForRequest((req) => /\.mp4(?:$|\?)/.test(req.url()), { timeout: 2_000 })
          .catch(() => null);
        expect(videoUrls, "a video was requested before any interaction").toEqual([]);
      } else {
        // MEH-3153: Playwright's WebKit opens a request for every preload="none"
        // <video src> at parse time, even with JavaScript off, and reads no body
        // (measured: responseBodySize 0 for both /join videos). The promise of
        // this row is zero video BYTES before interaction, so on WebKit each early
        // request must finish having transferred nothing.
        const early = [...new Set(videoUrls)];
        await expect.poll(() => early.filter((u) => !bodyBytes.has(u)), { timeout: 10_000 }).toEqual([]);
        expect(early.filter((u) => (bodyBytes.get(u) ?? 0) > 0), "video bytes arrived before any interaction").toEqual([]);
        videoUrls.length = 0;
      }
      await scope(page).getByTestId("join-clip").scrollIntoViewIfNeeded();
      await expect.poll(() => videoUrls.length, { timeout: 10_000 }).toBeGreaterThan(0);
      expect([...new Set(videoUrls)]).toEqual([PRODUCT_SHOTS["clip-page"].src]);
      if (browserName !== "chromium") {
        // Positive control for the zero-bytes read above: once the clip is in
        // view, this engine must report bytes for it — otherwise a "0" before
        // interaction would be the instrument, not the page.
        await expect
          .poll(() => bodyBytes.get(PRODUCT_SHOTS["clip-page"].src) ?? 0, { timeout: 15_000 })
          .toBeGreaterThan(0);
      }
    });
  });

  // Phone shelf: a tapped card ends centred. Taps go through dispatchEvent, not
  // click(): Playwright's click() first scrolls its target into view, which
  // moves the shelf by itself and so measures the harness, not the page — an
  // early measurement for this card was misled exactly that way. The block
  // opts back into motion because the suite runs reducedMotion: "reduce"
  // (playwright.config.ts:97), and the smooth path is the one a phone takes.
  test.describe("with motion", () => {
    // MEH-3809: these tests tap with dispatchEvent, which the browser does not
    // count as input, so the selected card's reflow reads as a load shift. A
    // real tap is input and is excluded. Error checks stay on.
    test.use({ reducedMotion: "no-preference", loadGuard: "errors" });

    test("phone shelf: each tapped neighbour ends centred and selected", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await gotoTools(page);
      const shelf = scope(page).getByTestId("join-shelf");
      await shelf.scrollIntoViewIfNeeded();
      const centred = () =>
        shelf.evaluate((node: HTMLElement) => {
          const s = node.getBoundingClientRect();
          const mid = s.left + s.width / 2;
          let best = "";
          let bestDist = Infinity;
          for (const card of node.querySelectorAll<HTMLElement>('[data-testid="join-group-card"]')) {
            const r = card.getBoundingClientRect();
            const d = Math.abs(r.left + r.width / 2 - mid);
            if (d < bestDist) {
              bestDist = d;
              best = card.dataset.group ?? "";
            }
          }
          return best;
        });
      for (const group of ["found", "contact", "return", "trust", "insights"]) {
        const card = shelf.locator(`[data-testid="join-group-card"][data-group="${group}"]`);
        await card.getByRole("button").first().dispatchEvent("click");
        await expect(card).toHaveAttribute("data-selected", "true");
        await expect.poll(centred, { timeout: 3_000 }).toBe(group);
      }
    });
  });

  // Sapir, 07/11 on her phone: swiping the shelf moved the cards and nothing
  // followed. A SWIPE is a scroll of the shelf, not a tap, so this drives the
  // shelf's own scroll (smooth, motion on) and checks that the selection, the
  // dot and the playing clip move to the card that came to rest — and that the
  // page itself did not move.
  test.describe("swipe, with motion", () => {
    test.use({ reducedMotion: "no-preference" });

    test("phone shelf: a swipe selects the card it comes to rest on", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await gotoTools(page);
      const shelf = scope(page).getByTestId("join-shelf");
      await shelf.scrollIntoViewIfNeeded();
      await expect(shelf.locator('[data-testid="join-group-card"][data-selected="true"]')).toHaveAttribute("data-group", "page");
      const pageY = await page.evaluate(() => window.scrollY);
      for (const group of ["found", "contact"]) {
        // One card further along the reading direction (RTL: leftwards).
        await shelf.evaluate((node: HTMLElement, g: string) => {
          const card = node.querySelector<HTMLElement>(`[data-testid="join-group-card"][data-group="${g}"]`)!;
          const s = node.getBoundingClientRect();
          const c = card.getBoundingClientRect();
          node.scrollBy({ left: c.left + c.width / 2 - (s.left + s.width / 2), behavior: "smooth" });
        }, group);
        const card = shelf.locator(`[data-testid="join-group-card"][data-group="${group}"]`);
        await expect(card).toHaveAttribute("data-selected", "true", { timeout: 3_000 });
        await expect(scope(page).getByTestId("join-panel")).toHaveAttribute("data-group", group);
        await expect(scope(page).getByTestId("join-clip")).toHaveAttribute("data-group", group);
      }
      const dots = scope(page).getByTestId("join-shelf-dot");
      await expect(dots.nth(2)).toHaveAttribute("data-active", "true");
      expect(await page.evaluate(() => window.scrollY), "a swipe must not scroll the page").toBe(pageY);
    });
  });

  // Sapir, 07/11: "the move between sections isn't smooth; it looks like it
  // reloads every time". Sampled frame by frame over ONE swipe on the code she
  // saw: the selection flipped while the shelf was still moving (154 of
  // 252px), and the panel's rows went to opacity 0 for ~215ms. This walks the
  // same swipe and pins all three: no selection change mid-motion, the panel
  // never blanks, no card ever shows an unloaded image.
  test.describe("swipe smoothness, with motion", () => {
    test.use({ reducedMotion: "no-preference" });
    // MEH-3153: Playwright's headless WebKit finishes a smooth scrollBy on this
    // scroll-snap shelf in ONE frame (measured 14/11: 1 moving frame; a plain
    // overflow box in the same engine animates over 13). Frame-by-frame
    // sampling has nothing to sample there, so these run on Chromium, where
    // the "Safari-like" case below already emulates Safari's missing scrollend.
    test.skip(({ browserName }) => browserName === "webkit", "headless WebKit jumps the snap shelf in one frame");

    test("one swipe: selection only after the shelf settles, panel never blanks, no blank media", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await gotoTools(page);
      const shelf = scope(page).getByTestId("join-shelf");
      await shelf.scrollIntoViewIfNeeded();
      // The cards ON SCREEN have loaded before the gesture, so the per-frame
      // "no blank" check below measures what the swipe brings in, not first paint.
      await expect
        .poll(() =>
          shelf.evaluate((node: HTMLElement) => {
            const sb = node.getBoundingClientRect();
            return [...node.querySelectorAll<HTMLElement>('[data-testid="join-group-card"]')]
              .filter((k) => {
                const r = k.getBoundingClientRect();
                return r.right > sb.left + 1 && r.left < sb.right - 1;
              })
              .every((k) => {
                const img = k.querySelector("img") as HTMLImageElement | null;
                const vid = k.querySelector("video") as HTMLVideoElement | null;
                return Boolean((img && img.complete && img.naturalWidth > 0) || (vid && vid.readyState >= 2));
              });
          }),
        )
        .toBe(true);
      const frames = await shelf.evaluate(async (node: HTMLElement) => {
        const out: { sl: number; sel: string; minOp: number; blank: number }[] = [];
        const root = node.closest("#main-content")!;
        const card = node.querySelector<HTMLElement>('[data-testid="join-group-card"][data-group="found"]')!;
        const s = node.getBoundingClientRect();
        const c = card.getBoundingClientRect();
        node.scrollBy({ left: c.left + c.width / 2 - (s.left + s.width / 2), behavior: "smooth" });
        const t0 = performance.now();
        await new Promise<void>((done) => {
          const tick = () => {
            const rows = [...root.querySelectorAll<HTMLElement>('[data-testid="join-tile"],[data-testid="join-check-item"]')];
            // Effective opacity = the row's own times every ancestor's, up to the panel.
            const eff = (el: HTMLElement) => {
              let o = 1;
              for (let n: HTMLElement | null = el; n && n !== root; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
              return o;
            };
            const sb = node.getBoundingClientRect();
            const visible = [...node.querySelectorAll<HTMLElement>('[data-testid="join-group-card"]')].filter((k) => {
              const r = k.getBoundingClientRect();
              return r.right > sb.left + 1 && r.left < sb.right - 1;
            });
            const blank = visible.filter((k) => {
              const img = k.querySelector("img") as HTMLImageElement | null;
              return !img || !img.complete || img.naturalWidth === 0;
            }).length;
            out.push({
              sl: Math.round(node.scrollLeft),
              sel: node.querySelector<HTMLElement>('[data-selected="true"]')?.dataset.group ?? "",
              minOp: Math.min(...rows.map(eff)),
              blank,
            });
            if (performance.now() - t0 < 2000) requestAnimationFrame(tick);
            else done();
          };
          requestAnimationFrame(tick);
        });
        return out;
      });
      const finalSl = frames[frames.length - 1].sl;
      const moving = frames.filter((f) => f.sl !== finalSl);
      expect(moving.length, "control: the shelf really moved").toBeGreaterThan(3);
      expect(
        moving.filter((f) => f.sel !== "page").map((f) => `${f.sl}:${f.sel}`),
        "the selection changed while the shelf was still moving",
      ).toEqual([]);
      expect(frames[frames.length - 1].sel).toBe("found");
      expect(Math.min(...frames.map((f) => f.minOp)), "the panel blanked during the swap").toBeGreaterThanOrEqual(0.5);
      expect(frames.filter((f) => f.blank > 0), "a card showed an unloaded image").toHaveLength(0);
    });
  });

  // Sapir, 07/11: "smooth, but a bit slow". Measured Safari-like: the card lit
  // up 167ms AFTER the shelf stopped. Run Safari-like here too (no
  // `scrollend`): the header must light up while the shelf is still moving,
  // and the panel must follow within a few frames of it stopping.
  //
  // MEH-2323: the lag is counted in animation FRAMES, not milliseconds. The
  // old `<= 130ms` budget was red on a loaded CI runner (staging ca44069,
  // 151.5ms) with no code change: every janky frame adds its full length to a
  // wall-clock gap. A frame count does not grow that way — a slow frame makes
  // the 90ms quiet timer (SETTLE_QUIET_MS) expire in FEWER frames, not more —
  // and it still catches the regression this test exists for: the old 150ms
  // quiet period is ~9 frames at 60fps, past the budget below.
  test.describe("swipe responsiveness, Safari-like, with motion", () => {
    // 90ms quiet (~6 frames at 60fps) + one commit frame + one of slack.
    const PANEL_LAG_FRAMES = 8;
    test.use({ reducedMotion: "no-preference" });
    // MEH-3153: Playwright's headless WebKit finishes a smooth scrollBy on this
    // scroll-snap shelf in ONE frame (measured 14/11: 1 moving frame; a plain
    // overflow box in the same engine animates over 13). Frame-by-frame
    // sampling has nothing to sample there, so these run on Chromium, where
    // the "Safari-like" case below already emulates Safari's missing scrollend.
    test.skip(({ browserName }) => browserName === "webkit", "headless WebKit jumps the snap shelf in one frame");

    test("the header lights up mid-swipe; the panel follows soon after the shelf stops", async ({ page }) => {
      await page.addInitScript(() => {
        const orig = EventTarget.prototype.addEventListener;
        EventTarget.prototype.addEventListener = function (type: string, ...rest: unknown[]) {
          if (type === "scrollend") return;
          // @ts-expect-error -- forwarding the original signature
          return orig.call(this, type, ...rest);
        };
      });
      await page.setViewportSize({ width: 390, height: 844 });
      await gotoTools(page);
      const shelf = scope(page).getByTestId("join-shelf");
      await shelf.scrollIntoViewIfNeeded();
      const t = await shelf.evaluate(async (node: HTMLElement) => {
        const root = node.closest("#main-content")!;
        const panel = root.querySelector<HTMLElement>('[data-testid="join-panel"]')!;
        const card = node.querySelector<HTMLElement>('[data-testid="join-group-card"][data-group="found"]')!;
        const s = node.getBoundingClientRect();
        const c = card.getBoundingClientRect();
        const t0 = performance.now();
        node.scrollBy({ left: c.left + c.width / 2 - (s.left + s.width / 2), behavior: "smooth" });
        const ev: { lit?: number; panel?: number; stop?: number } = {};
        let last = node.scrollLeft;
        let frame = 0;
        await new Promise<void>((done) => {
          const tick = () => {
            frame += 1;
            const now = performance.now() - t0;
            if (node.scrollLeft !== last) {
              last = node.scrollLeft;
              ev.stop = frame;
            }
            // "Lit" = the header's green fill, the cue the eye actually sees.
            if (ev.lit === undefined && card.querySelector("button")!.className.includes("bg-state-selected")) ev.lit = frame;
            if (ev.panel === undefined && panel.dataset.group === "found") ev.panel = frame;
            if (now < 2000) requestAnimationFrame(tick);
            else done();
          };
          requestAnimationFrame(tick);
        });
        return ev;
      });
      expect(t.lit, "the header never lit up").toBeDefined();
      // MEH-2978: <= the stop frame, not strictly before it. On a loaded runner
      // the smooth scroll spans only a few long frames, so the frame in which
      // the card crosses the centre can also be the last frame that moved —
      // lit === stop, red once on run 43216127793 with no code change. The
      // regression this guards (lighting only after a quiet period) lands at
      // stop + 1 or later however long the frames are, so it still reds.
      expect(t.lit!, "the header waited for the shelf to stop").toBeLessThanOrEqual(t.stop!);
      expect(t.panel, "the panel never followed the swipe").toBeDefined();
      expect(t.panel! - t.stop!, "the panel lagged the stop (frames)").toBeLessThanOrEqual(PANEL_LAG_FRAMES);
    });
  });

  // The toggletip overlays: opening it moves nothing below it.
  test("toggletip opens over the list without moving it, and closes on Esc", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    // A consent choice already made, as in the «פותחים חנות» case above. 13/12
    // (staging run 49052013199, iPhone/WebKit, 2 of 2 tries; 2 of 2 locally):
    // the panel landed with the first tip at y≈677–763 of 844, and the point at
    // its centre was the cookie banner (z-1100, a fixed bar above everything on
    // purpose), not the next row this check is about.
    await page.addInitScript(() => {
      try {
        localStorage.setItem("cookieConsent", "essential");
      } catch {
        /* storage blocked: the banner then shows and this case reports it */
      }
    });
    await gotoTools(page);
    const panel = scope(page).getByTestId("join-panel");
    // MEH-4024 23/12: the ✓ list, where the tips are, opens with a tap.
    await panel.getByTestId("join-more-tools").locator("summary").click();
    const button = panel.getByTestId("join-feature-tip-button").first();
    // The tip opens below its button, so the button goes to mid-screen: where
    // scrollIntoViewIfNeeded leaves it differs by engine, and near the bottom
    // the tip meets the bottom nav instead of the next row.
    await button.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await layoutSettled(button);
    const lastItem = panel.getByTestId("join-check-item").last();
    const before = await lastItem.boundingBox();
    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    const tip = panel.getByTestId("join-feature-tip").first();
    await expect(tip).toBeVisible();
    // Painted ON TOP: the element at the bubble's centre is the bubble. A tip
    // trapped in its row's stacking context is "visible" yet sits under the
    // next row — toBeVisible() cannot tell the two apart.
    expect(await isOnTop(tip), "the open tip is painted under another element").toBe(true);
    const after = await lastItem.boundingBox();
    expect(after!.y, "opening the tip pushed the list down").toBeCloseTo(before!.y, 0);
    await page.keyboard.press("Escape");
    await expect(button).toHaveAttribute("aria-expanded", "false");
  });
});
