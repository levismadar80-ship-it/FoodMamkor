// MEH-3540: part 1 of 3 of the former home.spec.ts, split mechanically by
// top-level describe block (no test body changed). Shared fixtures and helpers:
// ./_home-shared.ts.
import { test, expect, type Page } from "../_cloudinary-stub";
import he from "../../../messages/he.json";
import { ListCategoriesCategoriesGetResponse, ListProducersProducersGetResponse, GetStatsStatsGetResponse } from "../../../lib/generated/api.zod.js";
import { ProducersResponseSchema } from "../../../lib/schemas.js";
import { R2_IMAGE_HOST } from "../../../lib/cloudinary.js";
import { CategoriesResponseSchema, StatsSchema } from "../../../lib/api-responses.js";
import { axisApiParam, CUISINE_STYLE_CODES, FILTER_AXES, SUPERVISOR_CODES } from "../../../lib/filter-taxonomy.js";
import { CHIPS_CONFIG } from "../../../lib/producer-filters.js";
import { SERVICE_CHIP_KEYS } from "../../../lib/map-chips.js";
import {
  CHAT_LAUNCHER_NAME,
  FIRST_PAINT,
  scope,
  isDesktop,
  mobileOnly,
  HERO,
  SEARCH_PH,
  PROD,
  FILTERS_BTN,
  AXES,
  HOME_CHIPS,
  PROMOTED,
  STALE_VERIFIED_LABEL,
  PLACEHOLDER_DENY,
  CAT_A,
  CATEGORIES,
  CITY,
  CITY_SIBLING,
  DAYS_OUT_OF_ORDER,
  DAYS_IN_ORDER,
  DAY_NOBODY,
  producer,
  P3,
  PRODUCERS,
  PAGE_SIZE,
  CAT_A_MEMBERS,
  feedForCategory,
  STATS_ABOVE,
  stubTiles,
  mockApi,
  consent,
  gotoHome,
  gotoWithFeed,
  cards,
  gotoFixtureFeed,
  activeCategoryFixture,
  litTiles,
  litTileButton,
  settledBackgroundColor,
  setPickupOnly,
  pickupInUrl,
  filtersButton,
  sheetPanel,
  counter,
  heroSearch,
  openSearch,
  backToTop,
  box,
  overlaps,
  noHorizontalOverflow,
  pinWeekdayNoon,
} from "./_home-shared";
import { icu } from "./_map-shared";
import { layoutSettled } from "../_layout-settled";
import { assistantEntry, openAndCloseAssistant } from "../_assistant";


test.beforeAll(() => {
  // A schema change reds the spec HERE, loudly, instead of letting the fixture
  // drift away from what the app is actually given — BOTH contracts: the
  // generated one (what the backend emits) and the app-side one the page
  // validates with before a single card is created.
  ListProducersProducersGetResponse.parse(PRODUCERS);
  ListCategoriesCategoriesGetResponse.parse(CATEGORIES);
  GetStatsStatsGetResponse.parse(STATS_ABOVE);
  ProducersResponseSchema.parse(PRODUCERS);
  CategoriesResponseSchema.parse(CATEGORIES);
  StatsSchema.parse(STATS_ABOVE);
  // Guards on the fixture's own premises — each is a condition a row below
  // depends on, so a fixture edit that breaks one fails here rather than
  // producing a test that is green for the wrong reason.
  if (!PRODUCERS.some((p) => p.no_kashrut_certificate))
    throw new Error("no_kashrut_certificate is gated (gateMin 1): one fixture business must declare it (MEH-4476)");
  if (PRODUCERS.length <= PAGE_SIZE) throw new Error("the feed must overflow PAGE_SIZE for the load-more row");
  if (CAT_A_MEMBERS.length !== 2) throw new Error(`CAT_A must hold exactly 2 businesses, got ${CAT_A_MEMBERS.length}`);
  if (PRODUCERS.some((p) => p.delivery_areas.some((a) => a.delivery_day === DAY_NOBODY)))
    throw new Error("DAY_NOBODY must be a day no fixture business delivers on");
  if (P3.delivery_areas.some((a) => a.city === CITY))
    throw new Error("P3 must carry NO delivery_areas row for CITY — that is MT:2197:7's whole subject");
  if (DAYS_OUT_OF_ORDER[0] === DAYS_IN_ORDER[0])
    throw new Error("the day fixture must be declared out of week order or MT:2197:5 cannot discriminate");
  if (PROMOTED.some((k) => !HOME_CHIPS.find((c) => c.key === k)))
    throw new Error("a promoted key vanished from CHIPS_CONFIG");
  const sugarDeclared = PRODUCERS.filter((p) => p.has_no_added_sugar_products).length;
  if (sugarDeclared < 5)
    throw new Error(`DIET_CHIP_MIN = 5 declared businesses are needed to un-gate no_added_sugar, got ${sugarDeclared}`);
  const grassFed = PRODUCERS.filter((p) => p.grass_fed).length;
  if (grassFed < 5)
    throw new Error(`DIET_CHIP_MIN = 5 grass-fed businesses are needed to un-gate grass_fed, got ${grassFed}`);
  const styles = new Set(PRODUCERS.flatMap((p) => (p.cuisine_styles as string[] | undefined) ?? []));
  if ((CUISINE_STYLE_CODES as string[]).some((code) => !styles.has(code)))
    throw new Error("every \"סגנון מטבח\" code needs one fixture business declaring it, or its gated chip is absent (MEH-4368)");
  const bodies = new Set(PRODUCERS.flatMap((p) => ((p.kashrut_supervision as { bodies: { code: string }[] } | undefined)?.bodies ?? []).map((b) => b.code)));
  if ((SUPERVISOR_CODES as string[]).some((code) => !bodies.has(code)))
    throw new Error("every \"השגחה של בד״ץ או רב\" body needs one fixture business, or its gated chip is absent (MEH-4467)");
  const onSite = PRODUCERS.filter((p) => p.sells_on_site).length;
  if (onSite < 5)
    throw new Error(`DIET_CHIP_MIN = 5 businesses selling on site are needed to un-gate on_site, got ${onSite}`);
  if (PROMOTED.includes("verified"))
    throw new Error("\"מאומת\" is promoted again — MT:1418:2 below asserts it lives in the sheet only (MEH-2598)");
  if (!PRODUCERS.some((p) => p.open_saturday))
    throw new Error("open_saturday is gated (gateMin 1): one fixture business must be open on Saturday (MEH-4475)");
  if (!PRODUCERS.some((p) => p.offers_delivery && p.delivery_nationwide && p.free_delivery_above))
    throw new Error("free_delivery is gated (gateMin 1): one fixture business must deliver free (MEH-4074)");
  const windowed = PRODUCERS.filter((p) => p.order_window).length;
  if (windowed < 5)
    throw new Error(`OPEN_NOW_CHIP_MIN = 5 declared windows are needed to un-gate open_for_orders_now, got ${windowed}`);
});

// MEH-3905: not Friday mode unless a test forces it (_home-shared.ts).
test.beforeEach(({ page }) => pinWeekdayNoon(page));

// ════════════════════════════════════════════════════════════════════════════
test.describe("manual › hero — produce photo + Ken Burns (MEH-788)", () => {
  // MT:788:1 — the hero band carries the Cloudinary produce photo at full width
  //   with the slow Ken Burns drift.
  // NOTE the drift assertion MUST override `reducedMotion`: playwright.config.ts
  //   sets `reducedMotion: "reduce"` suite-wide, and globals.css:601-604 disables
  //   both kenburns keyframes under that query — so without the override this
  //   test would be green for the wrong reason on an app that had lost the
  //   animation entirely.
  test("the hero shows the produce photo from our R2 copy and drifts (Ken Burns) when motion is allowed", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await consent(page);
    await stubTiles(page);
    await gotoHome(page);
    const layer = scope(page).getByTestId("hero-image-layer");
    await expect(layer).toHaveCount(1, FIRST_PAINT);
    // MEH-3838: the first try read backgroundImage "" — what a DETACHED node
    // reports (an unset image reads "none"; probe-measured). Probable cause,
    // not proven on CI: one read landed on the node React was replacing (the
    // hidden server copy of MEH-3834). So the read is one atomic snapshot,
    // retried until the layer in the page reports its photo; every assert
    // below reads that same snapshot. A layer that never gets the photo fails.
    let style = { image: "", animation: "", size: "" };
    await expect
      .poll(
        async () => {
          style = await layer.evaluate((el) => {
            const cs = getComputedStyle(el as HTMLElement);
            return { image: cs.backgroundImage, animation: cs.animationName, size: cs.backgroundSize };
          });
          // The site's own optimizer makes the photo smaller (MEH-4467) and names
          // the R2 copy, encoded, in its `url`.
          style.image = decodeURIComponent(style.image);
          return style.image;
        },
        { message: "the hero photo is served from our R2 copy (MEH-4190)", timeout: 10_000 },
      )
      // Every width, phones up to 420px included (MEH-4190, 14/12: the 4:3
      // Cloudinary chain they used to get is gone).
      .toContain(`${R2_IMAGE_HOST}/16x9/`);
    expect(style.image, "…and is the produce hero, not the old stock frame").toContain("home/hero-produce");
    expect(style.size).toBe("cover");
    expect(style.animation, "the Ken Burns drift is running").toBe("kenburns-right");
  });

  // MT:788:4 — device "reduce motion" ⇒ the image is static.
  //   This is ALSO the automatable half of MT:IOS:5, whose matrix verdict is
  //   DEVICE-ONLY while its own note says the media-query branch is PW-testable.
  //   Asserted once, here, and cited there rather than duplicated.
  test("with reduce-motion the hero photo is static", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await consent(page);
    await stubTiles(page);
    await gotoHome(page);
    const layer = scope(page).getByTestId("hero-image-layer");
    await expect(layer).toHaveCount(1, FIRST_PAINT);
    await expect(layer).toHaveCSS("animation-name", "none");
  });

  // MT:788:2 — headline + the value line are readable OVER the photo.
  //   (MEH-3080 11/12: the chips row left the hero for the location control
  //   above the list. ADR-046 row 2 since the preview train: the hero is the
  //   title and one value sentence, so the greeting tag and the trust line
  //   left it; the value line now says "direct, delivery or pickup".)
  //   "Readable" / "no glare" is subjective and is NOT asserted; what IS
  //   asserted is the structural claim underneath it — both sit inside the
  //   hero band and neither is clipped out of the first viewport.
  test("the headline and the value line sit inside the hero band and in the viewport", async ({ page }) => {
    // MEH-2979: the subtitle swaps to home.hero.friday_subtitle Thu 18:00 →
    // Fri 14:00 Israel (lib/friday-mode.js), so an unfrozen clock reds this
    // every week in that window. Pin a weekday noon, as parity.spec.ts does
    // (MEH-1531). Real users' Friday behaviour is untouched.
    await page.clock.setFixedTime(new Date("2026-07-15T09:00:00Z")); // Wed 12:00 IDT
    await consent(page);
    await stubTiles(page);
    await gotoHome(page);
    const hero = scope(page).getByTestId("home-hero");
    await expect(hero).toHaveCount(1, FIRST_PAINT);
    await expect(hero.getByRole("heading", { level: 1, name: HERO.title })).toBeVisible();
    const value = hero.getByTestId("hero-value-line");
    await expect(value).toHaveText(HERO.subtitle);
    const vh = await page.evaluate(() => window.innerHeight);
    const heroBox = await box(hero);
    for (const [name, l] of [
      ["h1", hero.getByRole("heading", { level: 1 })],
      ["value line", value],
    ] as const) {
      const b = await box(l);
      expect(b.y, `${name} starts inside the hero band`).toBeGreaterThanOrEqual(heroBox.y - 1);
      expect(b.y + b.height, `${name} ends inside the hero band`).toBeLessThanOrEqual(heroBox.y + heroBox.height + 1);
      expect(b.y + b.height, `${name} ends within the first viewport`).toBeLessThanOrEqual(vh + 1);
    }
  });

  // MT:788:3 — RETIRED by MEH-3080: the search field left the hero for the
  //   header's sheet, so there is no hero edge for the dropdown to cross. The
  //   sheet's own rows are in home-03 («hero search» describe).

  // MT:788:5 — no horizontal overflow. Runs on BOTH projects: the row names
  //   375, and the mobile project is 393 wide, which is the same claim one
  //   notch wider — a desktop pass is not evidence for it, so both are asserted.
  test("the page does not scroll horizontally", async ({ page }) => {
    await consent(page);
    await stubTiles(page);
    await gotoHome(page);
    await noHorizontalOverflow(page);
  });
});

// ════════════════════════════════════════════════════════════════════════════
test.describe("manual › hero search placeholders (MEH-1800)", () => {
  // MT:1800:3 — the home hero rotates FOUR placeholder strings, and the rotation
  //   stops while the field is focused. The row's other half ("each returns at
  //   least one result") is a BACKEND assertion and is deliberately NOT
  //   converted — see the header's MEH-1968 condition 1.
  test("the hero rotates exactly the four he.json placeholders and pauses on focus", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" }); // HeroSearch.jsx:123 skips rotation under reduce
    await consent(page);
    await stubTiles(page);
    await mockApi(page);
    await gotoHome(page);
    await openSearch(page);
    // The sheet opens with the field focused, which pauses the rotation.
    await heroSearch(page).blur();
    const pool = [SEARCH_PH.q1, SEARCH_PH.q2, SEARCH_PH.q3, SEARCH_PH.q4];
    expect(new Set(pool).size, "the pool must hold four DISTINCT strings or rotation is unobservable").toBe(4);
    // The first paint is q1 (HeroSearch.jsx: phIdx starts at 0, SSR-stable).
    await expect(heroSearch(page)).toHaveAttribute("placeholder", pool[0]);
    // It rotates: within the interval the placeholder becomes a DIFFERENT pool member.
    await expect
      .poll(async () => heroSearch(page).getAttribute("placeholder"), { timeout: 12_000, message: "placeholder rotates" })
      .not.toBe(pool[0]);
    const afterRotate = await heroSearch(page).getAttribute("placeholder");
    expect(pool, "every rotated value comes from the he.json pool").toContain(afterRotate);
    // Focus freezes it (the row says so explicitly: "הרוטציה נעצרת בפוקוס").
    await heroSearch(page).focus();
    const frozen = await heroSearch(page).getAttribute("placeholder");
    await expect
      .poll(async () => heroSearch(page).getAttribute("placeholder"), { timeout: 8_000, message: "frozen while focused" })
      .toBe(frozen);
  });

  // MT:1800:4 — the known-broken string must not be back in the field. The row's
  //   other half ("typing it returns zero results") is backend behaviour.
  test("the broken query is not in the placeholder pool", async ({ page }) => {
    await consent(page);
    await stubTiles(page);
    await gotoHome(page);
    const pool = [SEARCH_PH.q1, SEARCH_PH.q2, SEARCH_PH.q3, SEARCH_PH.q4];
    expect(pool, "the MEH-1800 regression string must stay out of the pool").not.toContain(PLACEHOLDER_DENY);
    // …and it is not the static fallback either (the search sheet passes both).
    expect(he.home.search.placeholder).not.toBe(PLACEHOLDER_DENY);
    // The live pool is what the field actually shows — asserted, not assumed.
    await openSearch(page);
    expect(pool).toContain(await heroSearch(page).getAttribute("placeholder"));
  });
});

// ════════════════════════════════════════════════════════════════════════════
test.describe("manual › the assistant on a phone (MEH-4821)", () => {
  test("mobile: no floating button; the button beside the search opens it, at the top and after a scroll", async ({ page }, info) => {
    mobileOnly(info, "from 768px up the assistant is the corner button");
    await consent(page);
    await stubTiles(page);
    await mockApi(page);
    await gotoHome(page);
    await expect(assistantEntry(page)).toHaveAttribute("data-testid", "header-assistant", FIRST_PAINT);
    await openAndCloseAssistant(page);
    await page.evaluate(() => window.scrollTo(0, 900));
    await expect(assistantEntry(page)).toBeInViewport();
    await openAndCloseAssistant(page);
    await expect(page.getByTestId("chat-launcher")).toHaveCount(0);
  });
});

// ════════════════════════════════════════════════════════════════════════════
test.describe("manual › floating back-to-top (MEH-1309)", () => {
  // The discovery design made the desktop home about three 900px screens tall,
  // so two screens down the footer is already in view, where the button steps
  // aside on purpose (MEH-2417). A lower window keeps the two rules apart.
  test.beforeEach(async ({ page }, info) => {
    if (isDesktop(info)) await page.setViewportSize({ width: 1440, height: 640 });
  });

  // MT:1309:1 — hidden on load, before any scroll.
  test("it is absent before the page is scrolled", async ({ page }) => {
    await consent(page);
    await stubTiles(page);
    await gotoHome(page);
    await expect(backToTop(page)).toHaveCount(0);
  });

  // MT:1309:2 — appears past two viewport heights, in the bottom inline-END
  //   corner (the LEFT half under RTL), ABOVE the chat FAB with no overlap.
  test("past two viewport heights it appears in the bottom inline-end corner, clear of the chat FAB", async ({ page }, info) => {
    await consent(page);
    await stubTiles(page);
    await mockApi(page);
    await gotoHome(page);
    await expect(backToTop(page)).toHaveCount(0);
    const vh = await page.evaluate(() => window.innerHeight);
    // The feed above lands first, or its growth is a layout shift mid-page.
    await expect(cards(page).first()).toBeVisible(FIRST_PAINT);
    await layoutSettled(page.getByTestId("home-minimap"));
    await page.evaluate((y) => window.scrollTo(0, y), vh * 2 + 40);
    await expect(backToTop(page)).toBeVisible(FIRST_PAINT);
    const b = await box(backToTop(page));
    const vw = await page.evaluate(() => window.innerWidth);
    expect(b.x + b.width / 2, "the button sits in the inline-END half of an RTL page").toBeLessThan(vw / 2);
    expect(b.y + b.height / 2, "…and in the bottom half").toBeGreaterThan(vh / 2);
    if (isDesktop(info)) {
      // Desktop only: on mobile the chat FAB steps aside on scroll-down
      // (MEH-2499, ChatWidgetMobile.test.jsx), so at this scroll depth it is
      // hidden and there is nothing to overlap.
      const fab = page.getByRole("button", { name: CHAT_LAUNCHER_NAME });
      await expect(fab).toHaveCount(1);
      const f = await box(fab);
      expect(overlaps(b, f), "back-to-top must not overlap the chat FAB").toBe(false);
      expect(b.y + b.height, "…and stacks ABOVE it").toBeLessThanOrEqual(f.y + 1);
    }
  });

  // MT:1309:3 — with the cookie banner up, the back-to-top button rides above it
  //   (via `--cookie-banner-h`) and stays clear of the other floating element in
  //   its corner.
  //
  //   On desktop the chat FAB used to overlap the banner by ~46px (measured
  //   1440×900: banner y 832…900, FAB 830…876). MEH-4282 lifted the FAB (and
  //   back-to-top with it) by --cookie-banner-h, so all three are asserted
  //   apart below.
  test("with the cookie banner showing, back-to-top clears the banner and its corner neighbour", async ({ page }, info) => {
    // NO consent seed here — the banner is the subject.
    await stubTiles(page);
    await mockApi(page);
    await gotoHome(page);
    const banner = page.getByTestId("cookie-banner");
    await expect(banner).toBeVisible(FIRST_PAINT);
    const vh = await page.evaluate(() => window.innerHeight);
    // The feed above lands first, or its growth is a layout shift mid-page.
    await expect(cards(page).first()).toBeVisible(FIRST_PAINT);
    await layoutSettled(page.getByTestId("home-minimap"));
    await page.evaluate((y) => window.scrollTo(0, y), vh * 2 + 40);
    await expect(backToTop(page)).toBeVisible(FIRST_PAINT);
    const btt = await box(backToTop(page));
    const bannerBox = await box(banner);
    expect(overlaps(btt, bannerBox), "back-to-top must not overlap the cookie banner").toBe(false);
    expect(btt.y + btt.height, "…it rides ABOVE it, via --cookie-banner-h").toBeLessThanOrEqual(bannerBox.y + 1);
    const neighbour = isDesktop(info)
      ? page.getByRole("button", { name: CHAT_LAUNCHER_NAME })
      : page.getByTestId("bottom-nav");
    const n = await box(neighbour);
    expect(overlaps(btt, n), "back-to-top must not overlap its corner neighbour").toBe(false);
    // eslint-disable-next-line playwright/no-conditional-in-test -- gated on the project (viewport), which the product cannot move; on the phone the neighbour is BottomNav, not the launcher
    if (isDesktop(info)) {
      // MEH-4282: the launcher covered «רק הכרחיים».
      // eslint-disable-next-line playwright/no-conditional-expect -- same project gate as the line above
      expect(overlaps(n, bannerBox), "the chat launcher must not overlap the cookie banner").toBe(false);
    }
  });

  // MT:1309:4 — a tap returns the page to the top. The row also names the
  //   smooth-vs-instant distinction; only the END STATE is asserted, because the
  //   suite runs under `reducedMotion: reduce` (playwright.config.ts), which is
  //   the branch BackToTop.jsx:74 reads — so a "smooth" assertion here would be
  //   measuring the harness, not the app.
  test("tapping it returns the page to the top", async ({ page }) => {
    await consent(page);
    await stubTiles(page);
    await mockApi(page);
    await gotoHome(page);
    const vh = await page.evaluate(() => window.innerHeight);
    // The feed above lands first, or its growth is a layout shift mid-page.
    await expect(cards(page).first()).toBeVisible(FIRST_PAINT);
    await layoutSettled(page.getByTestId("home-minimap"));
    await page.evaluate((y) => window.scrollTo(0, y), vh * 2 + 40);
    await expect(backToTop(page)).toBeVisible(FIRST_PAINT);
    await backToTop(page).click();
    await expect.poll(() => page.evaluate(() => window.scrollY), { message: "back at the top" }).toBeLessThanOrEqual(2);
  });

  // MT:1309:5 — «חזרי על הבדיקות ב-/producers» is NOT converted here, and the
  //   reason is measured rather than a scope preference. `/producers` renders
  //   its own catalog; with the sandbox's empty backend the document is
  //   **1456px** tall at 1440×900, below the 2 × viewport + 40 = 1840px this
  //   button reveals at (BackToTop.jsx REVEAL_VIEWPORTS), so the control cannot
  //   be driven at all without a `/producers` fixture — and `/producers` is
  //   chunk 5's route, with chunk 5's fixture. Re-homed there rather than
  //   duplicated here. ProducersClient.jsx:996 mounts the same <BackToTop />,
  //   so the component itself is already covered by the four rows above.
});

// ════════════════════════════════════════════════════════════════════════════
test.describe("manual › filter chips + FilterSheet (MEH-1418 · task 12)", () => {
  // MT:1418:1 + MT:T12:1 — DRIFT, twice now. MEH-2173 replaced the flat chip
  //   row with two promoted chips plus one «סינון» trigger; the preview train
  //   (MEH-3080, ADR-046 row 3) replaced the promoted chips with ONE location
  //   control (place, delivery or pickup, days) beside the same trigger. On a
  //   phone both controls sit under the hero's search (the list's row is the
  //   desktop one). What survives from MEH-1418 is the claim under test: each
  //   control's glyph is aria-hidden, so its name is its words alone, and no
  //   promoted chip is left on any home surface.
  test("the home controls are the location control plus the sheet trigger, each glyph aria-hidden, and no promoted chip is left", async ({ page }) => {
    await consent(page);
    await stubTiles(page);
    await gotoFixtureFeed(page, "/", PRODUCERS);
    const phone = (page.viewportSize()?.width ?? 1280) < 768;
    // eslint-disable-next-line playwright/no-conditional-in-test -- gated on the project's viewport, which the product cannot move (phone and desktop show different controls)
    const place = phone ? scope(page).getByTestId("home-entry-location") : scope(page).getByTestId("home-bar-location");
    await expect(place).toBeVisible(FIRST_PAINT);
    await expect(filtersButton(page)).toHaveCount(1);
    await expect(filtersButton(page)).toHaveAccessibleName(new RegExp(FILTERS_BTN));
    for (const control of [place, filtersButton(page)]) {
      await expect(control.locator("svg").first()).toHaveAttribute("aria-hidden", "true");
    }
    await expect(page.locator('[data-testid^="home-promoted-chip-"]')).toHaveCount(0);
    // eslint-disable-next-line playwright/no-conditional-in-test -- gated on the project's viewport, which the product cannot move (phone and desktop show different controls)
    if (!phone) {
      const bar = page.locator("[data-home-search-entry-desktop]");
      await expect(bar.getByTestId("home-bar-location")).toHaveCount(1);
      await expect(bar.getByTestId("home-filters-button")).toHaveCount(1);
    }
  });

  // MT:1418:2 — the pre-MEH-1418 label must be gone from every home surface.
  //   DRIFT: the row expects «רישוי מאומת»; MEH-2214 shortened the axis label to
  //   «מאומת» (filter-taxonomy.js:123). The live label is asserted from the
  //   taxonomy, and the DENY-list half of the row — no «מאומתים» — is asserted
  //   as written, since that is the part that is actually a regression guard.
  //   MEH-2598 (Sapir 29/10, «אחיד, מאומת בסינון»): «מאומת» lives in the sheet only.
  test("the verification chip carries the taxonomy label and «מאומתים» appears nowhere on the page", async ({ page }) => {
    await consent(page);
    await stubTiles(page);
    await mockApi(page);
    await gotoHome(page);
    await expect(filtersButton(page)).toBeVisible(FIRST_PAINT);
    await filtersButton(page).click();
    await expect(sheetPanel(page)).toBeVisible(FIRST_PAINT);
    await expect(sheetPanel(page).getByTestId("chip-verified")).toContainText(AXES.verified.label);
    const body = await page.locator("body").innerText();
    expect(body, "the superseded verification label must not come back").not.toContain(STALE_VERIFIED_LABEL);
  });

  // MT:1418:5 — every toggle in the sheet shows a glyph + label with its
  //   explanation reachable beside it; the sheet opens and closes normally (Esc).
  //
  //   DRIFT: the row describes a permanent muted line UNDER each toggle. MEH-2169
  //   replaced that with two shapes, and the split is by GROUP, not by axis:
  //     · non-diet rows  → an ⓘ (`chip-<key>-info`) that opens the string
  //                        under the option (`chip-subtext-<key>`, Sapir 23/12) (FilterSheet.jsx:390); `verified` has no
  //                        subtext of its own and falls back to the badge tooltip
  //                        (`chipSubtext`, :68-70), so it gets one too.
  //     · the diet group → a list of rows with NO per-row ⓘ and ONE group-level
  //                        scope line, `filters.sheet.diet_scope` (:279-283).
  //       MEH-1508 chunk 3ב-2 added two business-scope pills after the line;
  //       MEH-2677 removed them again (card badge only).
  //   All live shapes are asserted, derived from `FILTER_AXES[...].group/scope`.
  test("the FilterSheet gives every toggle a label, keeps every explanation reachable, and Esc closes it", async ({ page }) => {
    // The sheet's diet group is RUNTIME-GATED on the loaded catalog
    // (`visibleGatedDietKeys`, DIET_CHIP_MIN = 5 — `producer-filters.js:169-176`),
    // so which toggles exist is a function of the FEED, not of CHIPS_CONFIG
    // alone. `beforeAll` already guarantees the fixture clears that bar; the
    // fixture therefore has to be the thing that loaded, which on a live-backend
    // runner needs `gotoFixtureFeed` rather than a bare `gotoHome`. Without it
    // the backend's catalog gates `no_added_sugar` off and the loop below asks
    // for a toggle that was never rendered — the CI failure, verbatim.
    // `open_for_orders_now` is clock-gated (see the fixture's order_window): freeze
    // the clock inside the window, or the suite reds for one minute a day.
    await page.clock.setFixedTime(new Date("2026-07-15T09:00:00Z")); // Wed 12:00 IDT
    // `gate: "facet"` choices (allergens, prices) wait for a number of their own.
    const facets = Object.fromEntries(HOME_CHIPS.filter((c) => AXES[c.key]?.gate === "facet").map((c) => {
      const [name, value] = axisApiParam(c.key);
      return [value === true ? name : `${name}:${value}`, PRODUCERS.length];
    }));
    // Two gated choices no other row here needs: stars, and an entrance without a step.
    const place = { id: "00000000-0000-4000-8000-000000000901", city: CITY, precision: "exact", is_primary: true, place_features: ["accessible_entrance"] };
    const feed = PRODUCERS.map((p, i) => (i < 5 ? { ...p, avg_rating: 4.8, reviews_count: 9, locations: [place] } : p));
    await gotoFixtureFeed(page, "/", feed, { facets });
    await filtersButton(page).click();
    const panel = sheetPanel(page);
    await expect(panel).toBeVisible(FIRST_PAINT);
    // MEH-3080 (ADR-046 row 3): delivery and pickup live in the location
    // dialog («איך מקבלים?») at every width, so the generic «סינון» sheet
    // lists neither.
    const locationOwned = ["has_delivery", "pickup_points"];
    for (const key of locationOwned) {
      await expect(panel.getByTestId(`chip-${key}`), `${key} belongs to the location control`).toHaveCount(0);
    }
    const sheetChips = HOME_CHIPS.filter((c) => !locationOwned.includes(c.key));
    const diet = sheetChips.filter((c) => AXES[c.key]?.group === "diet");
    const rows = sheetChips.filter((c) => AXES[c.key]?.group !== "diet");
    expect(diet.length, "the diet group must be non-empty or its branch asserts nothing").toBeGreaterThan(0);
    expect(rows.length, "the row group must be non-empty or its branch asserts nothing").toBeGreaterThan(0);
    // Every top-level home axis is present and labelled, whichever shape it
    // takes. A refinement axis (`parent`, MEH-4379) renders only under its
    // active parent row: closed → absent, open → present and labelled.
    const children = sheetChips.filter((c) => AXES[c.key]?.parent);
    // A topic that matters to a few waits closed behind its heading (Sapir 28/12).
    const folds = await panel.locator('[data-testid^="filter-fold-"][aria-expanded="false"]').evaluateAll((all) => all.map((el) => el.getAttribute("data-testid")!));
    for (const id of folds) await panel.getByTestId(id).click();
    for (const chip of sheetChips.filter((c) => !AXES[c.key]?.parent)) {
      await expect(panel.getByTestId(`chip-${chip.key}`)).toContainText(chip.label);
    }
    const parents = [...new Set(children.map((c) => String(AXES[c.key].parent)))];
    for (const parent of parents) {
      const kids = children.filter((c) => AXES[c.key].parent === parent);
      for (const chip of kids) await expect(panel.getByTestId(`chip-${chip.key}`), `${chip.key} shows before ${parent} is on`).toHaveCount(0);
      await panel.getByTestId(`chip-${parent}`).click();
      for (const chip of kids) await expect(panel.getByTestId(`chip-${chip.key}`)).toContainText(chip.label);
      await panel.getByTestId(`chip-${parent}`).click();
      await expect(panel.getByTestId(`chip-children-${parent}`)).toHaveCount(0);
    }
    // Non-diet rows: the explanation is behind an ⓘ (Sapir 23/12). A tap opens
    // it under the option and leaves the filter as it was.
    const withInfo = rows.find((c) => AXES[c.key]?.subtext);
    if (!withInfo) throw new Error("no non-diet home axis declares a subtext — the premise is gone");
    const line = panel.getByTestId(`chip-subtext-${withInfo.key}`);
    const info = panel.getByTestId(`chip-${withInfo.key}-info`);
    await expect(line).toBeHidden();
    await info.click();
    await expect(line).toBeVisible();
    await expect(line).toHaveText(String(AXES[withInfo.key].subtext));
    await expect(panel.getByTestId(`chip-${withInfo.key}`)).toHaveAttribute("aria-checked", "false");
    const box = await info.boundingBox();
    const hit = await info.evaluate((el) => {
      const s = getComputedStyle(el, "::before");
      return { width: parseFloat(s.width), height: parseFloat(s.height) };
    });
    for (const side of ["width", "height"] as const) {
      expect(Math.max(box?.[side] ?? 0, hit[side]), `the ⓘ is a 44px target (${side})`).toBeGreaterThanOrEqual(44);
    }
    // The diet group carries its one shared scope line for the any-product pills
    // instead of per-row ones.
    const dietAnyProduct = diet.filter((c) => AXES[c.key]?.scope === "any-product");
    const dietDeclared = diet.filter((c) => AXES[c.key]?.scope !== "any-product");
    expect(dietAnyProduct.length, "the any-product diet pills must be non-empty or the no-ⓘ branch asserts nothing").toBeGreaterThan(0);
    // MEH-2677: no business-scope diet pill — one chip per diet.
    expect(dietDeclared.map((c) => c.key), "no business-scope diet pill (MEH-2677)").toEqual([]);
    for (const key of ["vegan_all", "vegetarian_all"]) {
      await expect(panel.getByTestId(`chip-${key}`), `${key} left the sheet (MEH-2677)`).toHaveCount(0);
    }
    await expect(panel).toContainText(he.filters.sheet.diet_scope);
    for (const chip of dietAnyProduct) {
      await expect(panel.getByTestId(`chip-subtext-${chip.key}`), "an any-product diet pill carries no line of its own").toHaveCount(0);
    }
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  });

  // MT:1418:6 — a screen reader hears the LABEL only: the glyph is aria-hidden
  //   and the explanation is not part of the toggle's accessible name. The ⓘ is a
  //   SIBLING button (FilterSheet.jsx:349-352 — a button inside a button is
  //   invalid HTML), which is exactly why the name stays clean.
  test("a toggle's accessible name is its label alone — not the glyph, not the explanation", async ({ page }) => {
    await consent(page);
    await stubTiles(page);
    // Which toggles exist is gated on the loaded catalog. On a default home
    // load that catalog is the server's (MEH-4088 seeds it), so the fixture
    // has to be what loaded — gotoFixtureFeed, as in the row above.
    await gotoFixtureFeed(page, "/", PRODUCERS);
    await filtersButton(page).click();
    await expect(sheetPanel(page)).toBeVisible(FIRST_PAINT);
    const target = HOME_CHIPS.find((c) => AXES[c.key]?.group !== "diet" && AXES[c.key]?.subtext);
    if (!target) throw new Error("no non-diet home axis declares a subtext — the premise is gone");
    const row = sheetPanel(page).getByTestId(`chip-${target.key}`);
    // The explanation is the switch's description, open or closed.
    await expect(row, "the accessible name is the label alone").toHaveAccessibleName(target.label);
    await expect(row).toHaveAccessibleDescription(String(AXES[target.key].subtext));
    // The glyph beside the label is hidden from the name.
    await expect(row.locator("[aria-hidden='true']").first()).toBeAttached();
    // Its text is on screen only after a tap on the ⓘ.
    await expect(sheetPanel(page).getByTestId(`chip-subtext-${target.key}`)).toBeHidden();
  });

  // MT:T12:4 + MT:T12:5 — inactive vs active presentation of the pickup
  //   control. Asserted as the checked STATE plus a background-colour CHANGE,
  //   not as literal hex. The control is the location dialog's «איך מקבלים?»
  //   choice at every width (MEH-3080, 15/12), not a promoted chip.
  test("the pickup control toggles its checked state and its fill", async ({ page }) => {
    // Gate on the mount effect having run before touching a control: the
    // fixture feed cannot be on screen until `loadProducers` has been called,
    // and that is the same effect that writes `setChips` from the URL. The
    // fill reads go through `settledBackgroundColor` (MEH-3468).
    await gotoFixtureFeed(page, "/", PRODUCERS);
    const phone = (page.viewportSize()?.width ?? 1280) < 768;
    await scope(page).getByTestId(phone ? "home-entry-location" : "home-bar-location").click();
    const control = page.getByRole("radiogroup", { name: he.home.location.fulfillment_prompt })
      .getByRole("radio", { name: he.home.location.fulfillment_pickup_only, exact: true });
    await expect(control).toHaveAttribute("aria-checked", "false", FIRST_PAINT);
    const inactiveFill = await settledBackgroundColor(control);
    await control.click();
    await expect(control).toHaveAttribute("aria-checked", "true");
    const activeFill = await settledBackgroundColor(control);
    expect(activeFill, "an active control is filled differently from an inactive one").not.toBe(inactiveFill);
    await expect.poll(() => pickupInUrl(page), { message: "the page holds the pickup filter" }).toBe(true);
  });

  // MT:T12:6 + MT:T12:7 + MT:T12:9 — turning pickup on re-queries with that
  //   axis's own param, and turning it off drops the param again.
  test("turning pickup on adds its query param, turning it off removes it", async ({ page }) => {
    const seen = await gotoWithFeed(page);
    await expect(cards(page)).toHaveCount(PAGE_SIZE, FIRST_PAINT);
    const before = seen.producers.length;
    await setPickupOnly(page, true);
    await expect.poll(() => seen.producers.length, { message: "a pickup change re-queries" }).toBeGreaterThan(before);
    await expect
      .poll(() => seen.producers[seen.producers.length - 1].searchParams.has("pickup_points"), {
        message: "the request carries pickup_points",
      })
      .toBe(true);
    const afterOn = seen.producers.length;
    await setPickupOnly(page, false);
    // `some` over the window: a request fired AFTER the change must be free of
    // the param. Indexing the last entry would make this hostage to a
    // trailing re-query.
    await expect
      .poll(() => seen.producers.slice(afterOn).some((u) => !u.searchParams.has("pickup_points")), {
        message: "…and a request without the param follows the change",
      })
      .toBe(true);
  });

  // MT:T12:8 — multi-select: two axes at once compose into ONE request carrying
  //   BOTH params. The row names כשר + אורגני; `organic` was removed outright
  //   (MEH-1259) and `kosher` is verified-only since MEH-986, so the pair used
  //   here is pickup (the location control) and «מאומת» (the «סינון» sheet).
  //   The claim under test — composition — is unchanged.
  test("two active filters compose into one request carrying both params", async ({ page }) => {
    const seen = await gotoWithFeed(page);
    await expect(cards(page)).toHaveCount(PAGE_SIZE, FIRST_PAINT);
    // Gate on the FIRST axis having been applied before the second is set:
    // back-to-back, the second handler can run against the pre-first render.
    await setPickupOnly(page, true);
    await expect
      .poll(() => seen.producers[seen.producers.length - 1]?.searchParams.has("pickup_points"), {
        message: "the first axis is applied before the second is pressed",
      })
      .toBe(true);
    await filtersButton(page).click();
    // «מחיר ואיכות» waits closed behind its heading (MEH-4467).
    await sheetPanel(page).getByTestId("filter-fold-quality").click();
    const verified = sheetPanel(page).getByTestId("chip-verified");
    await expect(verified).toBeVisible();
    await verified.click();
    await expect(verified).toHaveAttribute("aria-checked", "true");
    // `some`, not "the LAST request": the claim is that the two axes leave
    // together on ONE request.
    await expect
      .poll(
        () =>
          seen.producers.some(
            (u) => u.searchParams.has("pickup_points") && u.searchParams.has("verified"),
          ),
        { message: "one request carries BOTH params" },
      )
      .toBe(true);
    await page.keyboard.press("Escape");
    expect(pickupInUrl(page), "pickup stays on after the second filter").toBe(true);
  });

  // MT:T12:13 — clearing the CATEGORY leaves the attribute filters standing.
  test("clearing the category keeps the attribute filters active", async ({ page }) => {
    const cat = await activeCategoryFixture(page);
    await gotoFixtureFeed(page, `/?category=${cat.id}`, feedForCategory(cat.id));
    await expect(cards(page)).toHaveCount(CAT_A_MEMBERS.length, FIRST_PAINT);
    await setPickupOnly(page, true);
    await expect.poll(() => pickupInUrl(page)).toBe(true);
    // MEH-3427: name the precondition, so a category the page does not hold
    // reds here with its cause instead of as a missing clear button.
    await expect(
      litTiles(page),
      `the page resolved category ${cat.id} ("${cat.name}") from its own list`,
    ).toHaveCount(1);
    // 13/12: a tile opens the category page; on a home ?category= URL the
    // lit tile is a pressed button, and a tap clears it.
    await litTileButton(page).click();
    await expect(scope(page).getByRole("heading", { level: 2, name: PROD.heading })).toBeAttached();
    await expect.poll(() => new URL(page.url()).searchParams.has("category"), { message: "the category cleared" }).toBe(false);
    expect(pickupInUrl(page), "pickup survives a category clear").toBe(true);
  });

  // MT:T12:20 — "load more" still works after a filtered result. DRIFT: the
  //   row calls it «הצגי עוד»; the live label is `home.producers.load_more`
  //   («הצגת עוד 4 בתי עסק» since MEH-3080), read from the JSON so a copy edit moves it.
  test("load-more expands a filtered grid", async ({ page }, testInfo) => {
    await gotoWithFeed(page);
    await expect(cards(page)).toHaveCount(PAGE_SIZE, FIRST_PAINT);
    await setPickupOnly(page, true);
    await expect(cards(page)).toHaveCount(PAGE_SIZE);
    // A phone keeps the short words (components/ui/ListCount): read what is seen.
    await expect(counter(page)).toHaveText(
      isDesktop(testInfo)
        ? he.producers.discovery.showing_count.replace("{loaded}", String(PAGE_SIZE)).replace("{total}", String(PRODUCERS.length))
        : icu(he.producers.discovery.result_count, PRODUCERS.length),
      { useInnerText: true },
    );
    // MEH-3080: the label names how many it adds (the rest of the 16, under the cap of 24).
    await scope(page).getByRole("button", { name: icu(PROD.load_more, PRODUCERS.length - PAGE_SIZE) }).click();
    await expect(cards(page)).toHaveCount(PRODUCERS.length);
  });
});

// ════════════════════════════════════════════════════════════════════════════
test.describe("manual › discovery seam — dynamic heading + the category chip (MEH-1174 · MEH-3080)", () => {
  // MT:1174:2 — no active category ⇒ the default heading.
  test("with no category active the section heading is the default", async ({ page }) => {
    await gotoWithFeed(page);
    await expect(scope(page).getByRole("heading", { level: 2, name: PROD.heading })).toBeAttached(FIRST_PAINT);
    await expect(scope(page).getByRole("heading", { level: 2, name: PROD.heading }), "screen readers only (Sapir 12/12)").toHaveClass(/\bsr-only\b/);
  });

  // MT:1174:3 + MT:1174:4 — `/?category=<id>` ⇒ the category heading and a
  //   mark you can clear. Sapir 11/12: the mark is the lit photo tile (no
  //   tag). 13/12: a tile opens the category page (ADR-046 row 5); the lit
  //   tile of an old ?category= link is a pressed button that clears it.
  test("a category deep-link lights its tile; a tap on the lit tile clears it", async ({ page }) => {
    const cat = await activeCategoryFixture(page);
    await gotoFixtureFeed(page, `/?category=${cat.id}`, feedForCategory(cat.id));
    // Sapir 11/12: the heading stays put; the lit tile names the category.
    await expect(litTiles(page)).toHaveCount(1, FIRST_PAINT);
    await expect(scope(page).getByRole("heading", { level: 2, name: PROD.heading })).toBeAttached();
    await expect(cards(page)).toHaveCount(CAT_A_MEMBERS.length);
    const lit = litTiles(page);
    await expect(lit).toHaveCount(1);
    await expect(
      page.getByTestId("home-active-filter-summary").getByText(cat.name),
      "no second mark for the category in the applied-filters row",
    ).toHaveCount(0);
    await expect(litTileButton(page)).toHaveCount(1);
    await litTileButton(page).click();
    await expect(scope(page).getByRole("heading", { level: 2, name: PROD.heading })).toBeAttached();
    await expect(lit).toHaveCount(0);
    // The clear drops `category` from the URL. Asserted as the PARAM's absence, not
    // as a whole-URL shape: the old `/\/(he\/?)?(\?|$)/` also matched any URL
    // that still carried a query string, so it could not have distinguished a
    // cleared category from a surviving one.
    await expect
      .poll(() => new URL(page.url()).searchParams.has("category"), {
        message: "the ✕ must remove the category param from the URL",
      })
      .toBe(false);
  });

  // MT:1174:5 — a chip AND a category are both marked, and the counter keeps
  //   counting. Sapir 11/12: the category's mark is its lit photo tile.
  test("an active sheet chip is tagged and an active category is lit in its row", async ({ page }) => {
    const cat = await activeCategoryFixture(page);
    await gotoFixtureFeed(page, `/?category=${cat.id}`, feedForCategory(cat.id));
    await expect(cards(page)).toHaveCount(CAT_A_MEMBERS.length, FIRST_PAINT);
    // `has_delivery` is PROMOTED, so its tag lives on the chip itself
    // (HomeProducersGrid.jsx:249-251 excludes promoted keys from the tag row) —
    // the tag row is exercised through the sheet, with a NON-promoted axis.
    await filtersButton(page).click();
    await expect(sheetPanel(page)).toBeVisible(FIRST_PAINT);
    const nonPromoted = HOME_CHIPS.find((c) => !(PROMOTED as readonly string[]).includes(c.key));
    if (!nonPromoted) throw new Error("every home axis is promoted — the tag row has no possible subject");
    const row = sheetPanel(page).getByTestId(`chip-${nonPromoted.key}`);
    // Staging run 50600567593 (20/12): this click waited its whole 20 s on
    // "visible, enabled and stable" and passed on retry, with no line saying
    // which of the three never held. Each is now its own gate, so a repeat names
    // its cause. The panel is anchored to the filter bar, and a loaded local run
    // saw that bar move 152 px up 3.3 s after load with the sheet open, so the
    // row is also let settle (MEH-3449's gate, which also fails by name when
    // animation frames stop: `last` stays empty) before the click.
    await expect(row, "the sheet's row is on screen").toBeVisible();
    await expect(row, "the sheet's row is enabled").toBeEnabled();
    await layoutSettled(row);
    await row.click();
    await page.keyboard.press("Escape");
    await expect(scope(page).getByTestId(`home-active-filter-${nonPromoted.key}`)).toBeVisible();
    await expect(litTiles(page)).toHaveCount(1);
    await expect(counter(page)).toBeVisible();
  });

  // MT:1174:6 — the applied row reads in the RTL direction and nothing overflows.
  test("the applied-filters row is RTL and does not overflow", async ({ page }) => {
    const cat = await activeCategoryFixture(page);
    await gotoFixtureFeed(page, `/?category=${cat.id}`, feedForCategory(cat.id));
    await expect(litTiles(page)).toHaveCount(1, FIRST_PAINT);
    const heading = scope(page).getByRole("heading", { level: 2, name: PROD.heading });
    await expect(heading).toBeAttached();
    await expect(heading, "screen readers only (Sapir 12/12)").toHaveClass(/\bsr-only\b/);
    await expect(heading).toHaveCSS("direction", "rtl");
    await noHorizontalOverflow(page);
  });

});
