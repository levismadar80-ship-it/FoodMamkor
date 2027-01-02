// MEH-3540: part 2 of 3 of the former home.spec.ts, split mechanically by
// top-level describe block (no test body changed). Shared fixtures and helpers:
// ./_home-shared.ts.
import type { Locator } from "@playwright/test";
import { test, expect, type Page } from "../_cloudinary-stub";
import he from "../../../messages/he.json";
import { ListCategoriesCategoriesGetResponse, ListProducersProducersGetResponse, GetStatsStatsGetResponse } from "../../../lib/generated/api.zod.js";
import { ProducersResponseSchema } from "../../../lib/schemas.js";
import { CategoriesResponseSchema, StatsSchema } from "../../../lib/api-responses.js";
import { CHIPS_CONFIG } from "../../../lib/producer-filters.js";
import {
  FIRST_PAINT,
  scope,
  isDesktop,
  desktopOnly,
  mobileOnly,
  LOCATION,
  PROD,
  CTA,
  LOC_MODAL,
  HOME_CHIPS,
  PROMOTED,
  CAT_A,
  CAT_EMPTY,
  CATEGORIES,
  REGION,
  CITY,
  DAYS_OUT_OF_ORDER,
  DAYS_IN_ORDER,
  DAY_NOBODY,
  Producer,
  producer,
  P1,
  P2,
  P3,
  P5,
  PRODUCERS,
  PAGE_SIZE,
  CAT_A_MEMBERS,
  REGION_FALLBACK,
  STATS_ABOVE,
  stubTiles,
  mockApi,
  seedStorage,
  consent,
  gotoHome,
  gotoWithFeed,
  cards,
  gotoFixtureFeed,
  box,
  scaleX,
  columnCount,
  installGeo,
  geoCalls,
  GPS,
  grantGps,
  pinWeekdayNoon,
} from "./_home-shared";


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
  const onSite = PRODUCERS.filter((p) => p.sells_on_site).length;
  if (onSite < 5)
    throw new Error(`DIET_CHIP_MIN = 5 businesses selling on site are needed to un-gate on_site, got ${onSite}`);
  if (PROMOTED.includes("verified"))
    throw new Error("\"מאומת\" is promoted again — MT:1418:2 below asserts it lives in the sheet only (MEH-2598)");
  const windowed = PRODUCERS.filter((p) => p.order_window).length;
  if (windowed < 5)
    throw new Error(`OPEN_NOW_CHIP_MIN = 5 declared windows are needed to un-gate open_for_orders_now, got ${windowed}`);
});

// MEH-3905: not Friday mode unless a test forces it (_home-shared.ts).
test.beforeEach(({ page }) => pinWeekdayNoon(page));

// ════════════════════════════════════════════════════════════════════════════
test.describe("manual › cause-aware empty state (MEH-1085)", () => {
  // MT:1085:2 — the empty state's «נקו את הסינון» drops the category from the
  //   URL and brings the grid back. Rows 1, 3-9 are COVERED at component level
  //   (HomeEmptyStateCauseAware.test.jsx:44-77, ProducersClientCategoryAxis
  //   .test.jsx:91-145, attributeLabels/mapChips.test.js, EventsUrlSync.test.jsx)
  //   and are cited, not duplicated.
  test("«נקו את הסינון» clears the category from the URL and restores the grid", async ({ page }) => {
    // The feed answers the FILTERED query with nothing and the unfiltered one
    // with everything — which is what makes the CTA's effect observable.
    await gotoWithFeed(page, `/?category=${CAT_EMPTY.id}`, (u: URL) =>
      u.searchParams.has("category") ? [] : PRODUCERS,
    );
    const empty = scope(page).getByTestId("empty-generic");
    await expect(empty).toBeVisible(FIRST_PAINT);
    await expect(empty.getByRole("heading", { level: 3, name: PROD.empty_heading_category })).toBeVisible();
    await empty.getByRole("button", { name: he.producers.filters.category_all }).click();
    await expect(cards(page)).toHaveCount(PAGE_SIZE);
    await expect(page).toHaveURL(/\/(he\/?)?(\?|$)/);
    await expect(scope(page).getByRole("heading", { level: 2, name: PROD.heading })).toBeAttached();
  });
});

// ════════════════════════════════════════════════════════════════════════════
test.describe("manual › day-filter zero state (MEH-2197 + MEH-2198)", () => {
  /**
   * A city+day query that returns nothing, with the REGION fallback answering.
   * `use-home-page.js:441` issues the region query as
   * `?delivery_cities=<region cities>`; the city+day query carries the day.
   */
  const dayZeroFeed = (u: URL): Producer[] => {
    if (u.searchParams.getAll("delivery_cities").length > 0) return REGION_FALLBACK;
    if (u.searchParams.getAll("delivery_days").length > 0 || u.searchParams.getAll("day").length > 0) return [];
    if (u.searchParams.has("delivery_city")) return [];
    return PRODUCERS;
  };

  /** Drive the UI into "city chosen" before the URL applies the day. */
  const seedCity = (page: Page) => seedStorage(page, "user_city", CITY); // lib/use-user-city.js STORAGE_KEY
  const dayUrl = `/?city=${encodeURIComponent(CITY)}&day=${encodeURIComponent(DAY_NOBODY)}`;
  const cityUrl = `/?city=${encodeURIComponent(CITY)}`;

  // MT:2197:1 + MT:2197:3 — the message is ONE compact line carrying an inline
  //   clear-day link, and it is the ONLY zero state on screen: the generic
  //   leaf-and-map block must not stack under it. The row's 36px/56px
  //   measurements are NOT asserted — a px height is a font-metric claim,
  //   recorded as residual in conversion-progress.md.
  test("a day that nobody delivers on shows one compact line with an inline clear-day link, and no second empty block", async ({ page }) => {
    await seedCity(page);
    await gotoWithFeed(page, dayUrl, dayZeroFeed);
    const note = scope(page).getByTestId("day-empty-suggestion");
    await expect(note).toBeVisible(FIRST_PAINT);
    await expect(note).toContainText(
      PROD.day_empty_suggestion.replace("{city}", CITY).replace("{day}", PROD.day_in.replace("{day}", DAY_NOBODY)),
    );
    await expect(note.getByRole("button", { name: PROD.day_empty_clear_cta })).toBeVisible();
    // The discriminating half: exactly ONE zero state.
    await expect(
      scope(page).getByTestId("empty-generic"),
      "the generic empty block must not stack under it",
    ).toHaveCount(0);
  });

  // MT:2197:2 — the header must not claim the city is unserved: with a day
  //   active it reads the "בינתיים" variant, never the "אין עדיין משלוחים" one.
  test("with a day active the fallback header is the region variant, not the unserved-city one", async ({ page }) => {
    await seedCity(page);
    await gotoWithFeed(page, dayUrl, dayZeroFeed);
    const fallback = scope(page).getByTestId("region-fallback");
    await expect(fallback).toBeVisible(FIRST_PAINT);
    const header = fallback.locator("> h3");
    await expect(header).toHaveText(PROD.region_fallback_header_days.replace("{region}", REGION.name));
    await expect(header).not.toContainText(PROD.region_fallback_header.split("{city}")[0]);
  });

  // MT:2197:4 — the CITY-ONLY path is untouched: the old header, and ZERO day
  //   captions on the fallback cards.
  test("the city-only path keeps the old header and shows no day captions", async ({ page }) => {
    await seedCity(page);
    await gotoWithFeed(page, cityUrl, dayZeroFeed);
    const fallback = scope(page).getByTestId("region-fallback");
    await expect(fallback).toBeVisible(FIRST_PAINT);
    await expect(fallback.locator("> h3")).toHaveText(
      PROD.region_fallback_header.replace("{city}", CITY).replace("{region}", REGION.name),
    );
    await expect(
      scope(page).getByTestId("fallback-day-caption"),
      "no day captions on the city-only path",
    ).toHaveCount(0);
  });

  // MT:2197:5 + MT:2197:6 + MT:2197:7 — the caption matrix, all three cells in
  //   one test because the third cell is an ABSENCE that only discriminates
  //   beside the two presences (a "no caption" assertion alone is green when the
  //   feature is deleted entirely).
  test("fallback captions: week-ordered days · by-arrangement · and NO caption for a business with no row for the city", async ({ page }) => {
    await seedCity(page);
    await gotoWithFeed(page, dayUrl, dayZeroFeed);
    const fallback = scope(page).getByTestId("region-fallback");
    await expect(fallback).toBeVisible(FIRST_PAINT);
    await expect(fallback.getByTestId("producer-card")).toHaveCount(REGION_FALLBACK.length);
    // Exactly two of the three fallback cards carry a caption — P3 has no
    // delivery_areas row for CITY, and inventing one there would be an
    // unverifiable delivery promise (HomeProducersGrid.jsx:55-68).
    await expect(fallback.getByTestId("fallback-day-caption")).toHaveCount(2);
    // (a) days in WEEK order, `·`-separated — the fixture declares them out of order.
    await expect(fallback.getByTestId("fallback-day-caption").first()).toHaveText(
      PROD.fallback_day_caption.replace("{city}", CITY).replace("{days}", DAYS_IN_ORDER.join(" · ")),
    );
    // (b) a row with a null day = by arrangement.
    await expect(fallback.getByTestId("fallback-day-caption").nth(1)).toHaveText(
      PROD.fallback_day_caption_flexible.replace("{city}", CITY),
    );
    // (c) the card with no row for the city carries NOTHING.
    const bare = fallback
      .getByTestId("producer-card")
      .filter({ has: page.getByRole("heading", { level: 3, name: P3.name, exact: true }) });
    await expect(bare).toHaveCount(1);
    await expect(bare.getByTestId("fallback-day-caption")).toHaveCount(0);
  });

  // MT:2197:8 — the caption stays INSIDE its own grid cell and does not run over
  //   the row beneath it (the 44px overflow this ticket fixed).
  test("a caption stays inside its own grid cell", async ({ page }, info) => {
    mobileOnly(info, "the row specifies 375; the overflow it names is a narrow-viewport failure");
    await seedCity(page);
    await gotoWithFeed(page, dayUrl, dayZeroFeed);
    const fallback = scope(page).getByTestId("region-fallback");
    await expect(fallback).toBeVisible(FIRST_PAINT);
    const caption = fallback.getByTestId("fallback-day-caption").first();
    const cell = fallback.locator("div.grid > div").first();
    const [c, cellBox] = [await box(caption), await box(cell)];
    expect(c.y + c.height, "the caption ends inside its own cell").toBeLessThanOrEqual(cellBox.y + cellBox.height + 1);
    expect(c.x, "…and inside it horizontally").toBeGreaterThanOrEqual(cellBox.x - 1);
  });
});

// ════════════════════════════════════════════════════════════════════════════
test.describe("manual › «קרוב אליי» is real geolocation (MEH-1269 · task 11)", () => {
  // MEH-3080 (15/12): one location dialog at every width. The hero's place row
  // opens it on a phone, the bar's city chip on desktop; both hold «קרוב אליי»
  // and the city field.
  const phone = (page: Page) => (page.viewportSize()?.width ?? 1280) < 768;
  const nearMe = (page: Page) => page.getByTestId("location-modal-near-me");
  const openLocationDialog = (page: Page) =>
    scope(page).getByTestId(phone(page) ? "home-entry-location" : "home-bar-location").click();
  const locationPanel = (page: Page) => page.getByRole("dialog", { name: LOC_MODAL.title });

  // MT:1269:1 + MT:T11:1 — the button is in the one location control above
  //   the list (MEH-3080 11/12; it was in the hero chips row), with a glyph,
  //   and no location chip exists before it is pressed.
  test("the near-me button is in the location control and no location chip exists yet", async ({ page }) => {
    await gotoWithFeed(page);
    await expect(nearMe(page)).toHaveCount(0);
    await openLocationDialog(page);
    await expect(nearMe(page)).toBeVisible(FIRST_PAINT);
    await expect(nearMe(page)).toHaveText(LOCATION.near_me);
    await expect(nearMe(page).locator("svg")).toHaveCount(1);
    await expect(scope(page).getByTestId("location-filter-chip")).toHaveCount(0);
  });

  // MT:1269:2 + MT:T11:6 + MT:T11:7 — a GRANTED fix re-queries at radius 15,
  //   shows the location chip, and does it WITHOUT a reload.
  //   DRIFT, recorded: the whole task-11 block (rows 4-11) is marked STALE in
  //   the frozen matrix on the evidence that «handleNearMe no longer calls
  //   navigator.geolocation». That was true at the 13/07 triage and is FALSE
  //   today — MEH-1269 restored real geolocation four days later
  //   (use-home-page.js:645). The live behaviour is asserted.
  test("granting location re-queries at radius 15 and raises the location chip, with no reload", async ({ page, context }) => {
    await installGeo(page);
    await grantGps(context);
    const seen = await gotoWithFeed(page, "/", (u: URL) => (u.searchParams.has("lat") ? [P1, P2] : PRODUCERS));
    await expect(cards(page)).toHaveCount(PAGE_SIZE, FIRST_PAINT);
    await openLocationDialog(page);
    await nearMe(page).click();
    const chip = scope(page).getByTestId("location-filter-chip");
    await expect(chip).toBeVisible(FIRST_PAINT);
    await expect(chip).toContainText(PROD.geo_chip);
    await expect(cards(page)).toHaveCount(2);
    const geoReq = seen.producers.filter((u) => u.searchParams.has("lat"));
    expect(geoReq.length, "a geo query fired").toBeGreaterThan(0);
    expect(geoReq[0].searchParams.get("radius_km"), "GEO_RADIUS_KM = 15 (use-home-page.js:66)").toBe("15");
    expect(geoReq[0].searchParams.get("lat")).toBe(String(GPS.latitude));
  });

  // MT:1269:3 — the chip's ✕ drops the location filter and reloads unfiltered.
  test("the location chip's ✕ clears the filter and reloads the full grid", async ({ page, context }) => {
    await installGeo(page);
    await grantGps(context);
    await gotoWithFeed(page, "/", (u: URL) => (u.searchParams.has("lat") ? [P1, P2] : PRODUCERS));
    await expect(cards(page)).toHaveCount(PAGE_SIZE, FIRST_PAINT);
    await openLocationDialog(page);
    await nearMe(page).click();
    await expect(cards(page)).toHaveCount(2, FIRST_PAINT);
    await scope(page).getByTestId("location-filter-chip").click();
    await expect(scope(page).getByTestId("location-filter-chip")).toHaveCount(0);
    await expect(cards(page)).toHaveCount(PAGE_SIZE);
  });

  for (const [code, message] of [[1, LOC_MODAL.geo_denied], [2, LOC_MODAL.geo_failure], [3, LOC_MODAL.geo_failure]] as const) {
    test(`GPS error ${code} keeps the delivery panel and city choice available`, async ({ page }) => {
      await installGeo(page, code);
      await gotoWithFeed(page);
      await expect(cards(page)).toHaveCount(PAGE_SIZE, FIRST_PAINT);
      await openLocationDialog(page);
      await nearMe(page).click();
      const dialog = locationPanel(page);
      await expect(dialog.getByText(message, { exact: true })).toBeVisible(FIRST_PAINT);
      // The dialog moves focus to its city field so a city can be typed at once.
      await expect(dialog.getByRole("combobox")).toBeFocused();
      await expect(dialog.getByRole("combobox")).toBeEnabled();
      await expect(cards(page)).toHaveCount(PAGE_SIZE);
      await expect(scope(page).getByTestId("location-filter-chip")).toHaveCount(0);
    });
  }

  // MT:1269:6 — the empty-grid guard: nothing at 15 km ⇒ ONE automatic retry at
  //   30 km ⇒ still nothing ⇒ the chip goes, every business is shown, and the
  //   persistent notice explains why. The grid is never left silently empty.
  test("an empty near-me result retries once at 30 km, then falls back to the full list with a notice", async ({ page, context }) => {
    await installGeo(page);
    await grantGps(context);
    // Only the radius searches come back empty: the fallback asks for everyone,
    // nearest first (sort=distance with lat/lng and no radius, Sapir 13/12).
    const seen = await gotoWithFeed(page, "/", (u: URL) => (u.searchParams.has("radius_km") ? [] : PRODUCERS));
    await expect(cards(page)).toHaveCount(PAGE_SIZE, FIRST_PAINT);
    await openLocationDialog(page);
    await nearMe(page).click();
    await expect(scope(page).getByTestId("geo-empty-notice")).toBeVisible(FIRST_PAINT);
    await expect(scope(page).getByTestId("geo-empty-notice")).toHaveText(PROD.geo_empty);
    await expect(scope(page).getByTestId("location-filter-chip"), "the location chip is dropped").toHaveCount(0);
    await expect(cards(page), "the grid is never left empty").toHaveCount(PAGE_SIZE);
    // The «סינון» numbers are asked of the list on screen when the browser is
    // idle (facets=true&limit=1, lib/use-facet-counts.js, Sapir 26/12): not a search.
    const searches = seen.producers.filter((u) => u.searchParams.get("facets") !== "true");
    const radii = searches.filter((u) => u.searchParams.has("radius_km")).map((u) => u.searchParams.get("radius_km"));
    // The «היכרות» band asks once for itself, always at 30 km (HomeFeaturedForPlace.jsx),
    // with the same parameters as the grid's retry. A second retry would make a third «30».
    expect([...radii].sort(), "one search at 15, one widening retry at 30, and the band's own at 30").toEqual(["15", "30", "30"]);
    const fallback = searches.filter((u) => u.searchParams.has("lat") && !u.searchParams.has("radius_km"));
    expect(fallback.map((u) => u.searchParams.get("sort")), "the fallback lists everyone, nearest first").toEqual(["distance"]);
  });

  test("a stored coordinate neither filters on load nor replaces a fresh explicit fix", async ({ page, context }) => {
    await installGeo(page);
    await grantGps(context);
    await seedStorage(page, "user_location", JSON.stringify({ lat: 31.25, lng: 34.8 }));
    const seen = await gotoWithFeed(page, "/", (u: URL) => (u.searchParams.has("lat") ? [P1, P2] : PRODUCERS));
    await expect(cards(page)).toHaveCount(PAGE_SIZE, FIRST_PAINT);
    expect(await geoCalls(page)).toBe(0);
    expect(seen.producers.some((u) => u.searchParams.has("lat"))).toBe(false);
    await openLocationDialog(page);
    await nearMe(page).click();
    await expect(cards(page)).toHaveCount(2);
    expect(await geoCalls(page)).toBe(1);
    expect(seen.producers.find((u) => u.searchParams.has("lat"))?.searchParams.get("lat")).toBe(String(GPS.latitude));
  });

  // MT:1269:7 — choosing a city from the modal filters by it and raises the city
  //   variant of the chip; its ✕ clears.
  test("choosing a city from the modal raises the city chip, and its ✕ clears it", async ({ page }) => {
    await installGeo(page, 1); // denial is the documented route into the modal
    await gotoWithFeed(page, "/", (u: URL) => (u.searchParams.has("delivery_city") ? [P1] : PRODUCERS));
    await openLocationDialog(page);
    await nearMe(page).click();
    const modal = locationPanel(page);
    await expect(modal).toBeVisible(FIRST_PAINT);
    await modal.getByRole("combobox").fill(CITY);
    await modal.getByRole("option", { name: CITY, exact: true }).first().click();
    await page.keyboard.press("Escape");
    await expect(modal).toHaveCount(0);
    const chip = scope(page).getByTestId("location-filter-chip");
    await expect(chip).toBeVisible(FIRST_PAINT);
    // The dialog keeps its default «משלוח או איסוף» at every width, so a town
    // reads as the area («עסקים באזור …»).
    const label = PROD.city_chip_nearby;
    await expect(chip).toContainText(label.replace("{city}", CITY));
    await chip.click();
    await expect(chip).toHaveCount(0);
  });

  // MT:T11:5 — the in-flight label. DRIFT: the row quotes «מחפשת...»; the live
  //   string is `home.location.searching` (MEH-3080; was home.hero.searching),
  //   read from he.json. The matrix marks this
  //   row STALE on the grounds that the loading state can never engage —
  //   refuted: use-home-page.js:643 sets it before the prompt.
  test("while locating, the button shows the searching label and is disabled", async ({ page }) => {
    // A prompt that never resolves holds the in-flight state open — the only
    // deterministic way to observe a state whose exit is a callback.
    await page.addInitScript(() => {
      Object.defineProperty(Geolocation.prototype, "getCurrentPosition", {
        configurable: true,
        value: () => {
          /* never calls back — the in-flight state stays up */
        },
      });
    });
    await gotoWithFeed(page);
    await openLocationDialog(page);
    await nearMe(page).click();
    const busy = nearMe(page);
    await expect(busy).toHaveText(LOC_MODAL.geo_loading);
    await expect(busy).toBeVisible(FIRST_PAINT);
    await expect(busy).toBeDisabled();
  });
});

// ════════════════════════════════════════════════════════════════════════════
// Sapir 11/12 («כמו wolt»): ONE category row on home. The photo tiles sit at
// the top of «בתי עסק מקומיים», one per department group of the chip row, and
// a tap opens the dedicated list. A separate directory exposes all groups.
test.describe("manual › category tiles — photo, caption, result page (MEH-1224 · Sapir 11/12)", () => {
  const catCards = (page: Page) => scope(page).getByTestId("home-category-card");
  const open = async (page: Page) => {
    await consent(page);
    await stubTiles(page);
    await mockApi(page);
    await gotoHome(page);
    await expect(catCards(page).first()).toBeVisible(FIRST_PAINT);
  };

  // MT:1224:1 — the name sits BELOW the photo, never over it.
  test("the caption sits below the photo, never over it", async ({ page }) => {
    await open(page);
    const card = catCards(page).first();
    await card.scrollIntoViewIfNeeded();
    const rects = await card.evaluate((el) => {
      const f = el.querySelector('[data-testid="home-category-image-frame"]')!.getBoundingClientRect();
      const c = el.querySelector('[data-testid="home-category-caption"]')!.getBoundingClientRect();
      return { frameBottom: f.y + f.height, captionTop: c.y };
    });
    await expect(card.getByTestId("home-category-image-frame")).toHaveCount(1);
    expect(rects.captionTop, "the caption starts at or below the image's bottom edge").toBeGreaterThanOrEqual(
      rects.frameBottom - 1,
    );
    await expect(card.getByTestId("home-category-caption")).not.toHaveCSS("position", "absolute");
  });

  // MT:1224:2 — a motion-safe hover zoom on the photo (desktop).
  test("hovering an image card zooms the photo when motion is allowed", async ({ page }, info) => {
    desktopOnly(info, "there is no hover state on the touch project");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await open(page);
    const card = catCards(page).first();
    const img = card.getByTestId("home-category-image");
    await card.scrollIntoViewIfNeeded();
    expect(await scaleX(img), "the photo is at rest before the hover").toBe(1);
    await card.hover();
    await expect
      .poll(() => scaleX(img), { message: "the photo scales UP on hover (motion-safe:group-hover:scale-105)" })
      .toBeGreaterThan(1);
  });

  // MT:1224:3 — under reduce-motion the photo does NOT zoom (the pair discriminates).
  test("under reduce-motion the photo does not zoom on hover", async ({ page }, info) => {
    desktopOnly(info, "there is no hover state on the touch project");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page);
    const card = catCards(page).first();
    await card.scrollIntoViewIfNeeded();
    expect(await scaleX(card.getByTestId("home-category-image")), "at rest before the hover").toBe(1);
    await card.hover();
    // Inverted bounded wait: await the UNWANTED zoom and require a timeout.
    const zoomed = await page
      .waitForFunction(
        () => {
          const el = document.querySelector('[data-testid="home-category-image"]');
          if (!el) return false;
          const m = /matrix\(([^,]+),/.exec(getComputedStyle(el).transform);
          return m ? Number(m[1]) > 1.001 : false;
        },
        null,
        { timeout: 2_000 },
      )
      .then(() => true)
      .catch(() => false);
    expect(zoomed, "the photo must stay at rest under reduce-motion").toBe(false);
  });

  // MT:1224:4 — every frame holds its proportion from the first paint (zero CLS).
  test("every image frame locks an aspect ratio, so the tiles cannot jump as photos load", async ({ page }) => {
    await open(page);
    const ratios = await catCards(page)
      .getByTestId("home-category-image-frame")
      .evaluateAll((els) => els.map((el) => getComputedStyle(el as HTMLElement).aspectRatio));
    expect(ratios.length).toBeGreaterThan(0);
    for (const r of ratios) expect(r, "every image frame declares an aspect-ratio").not.toBe("auto");
  });

  test("a photo opens the dedicated filtered results, and Back returns home", async ({ page }) => {
    await open(page);
    const tile = catCards(page).first();
    await expect(tile).toBeVisible();
    await expect(tile).toHaveAttribute("href", /\/producers\?(?:.*&)?category=/);
    const href = await tile.getAttribute("href");
    const expected = new URL(href!, page.url());
    expect(expected.pathname).toMatch(/\/producers$/);
    const categoryIds = expected.searchParams.getAll("category");
    expect(categoryIds.length).toBeGreaterThan(0);
    // The tiles come from the server's categories, which on a Vercel preview
    // are the real ones, while the browser's catalog is the fixture. Once
    // /producers completes the catalog snapshot, home offers only categories
    // that catalog holds, so a fixture with other ids empties the shelf on
    // Back. Give the fixture the ids the server drew (routes registered last
    // win), so the shelf is judged on the Back, not on mismatched data.
    const drawn = await catCards(page).evaluateAll((els) => els.flatMap((el) =>
      new URL((el as HTMLAnchorElement).href).searchParams.getAll("category")));
    await page.route("**/api/producers**", (route) => {
      if (/\/api\/producers\/[0-9a-f-]{36}$/.test(route.request().url())) return route.fallback();
      const body = PRODUCERS.map((p, i) => ({ ...p, categories: [{ ...((p.categories as object[] | undefined)?.[0] ?? {}), id: drawn[i % drawn.length] }] }));
      return route.fulfill({ json: body, headers: { "x-total-count": String(body.length) } });
    });
    // The same mismatch in the category names: the server drew /producers with
    // its own categories, then the browser asked again and got the fixture's,
    // which hold none of the ids in the address. The trail above the list was
    // taken away and the list jumped 40px (a load-guard failure only when the
    // answer came more than 500ms after the click). One source for both.
    await page.route("**/api/categories**", (route) => route.continue());
    await tile.click();
    await expect.poll(() => new URL(page.url()).pathname).toMatch(/\/producers$/);
    await expect.poll(() => new URL(page.url()).searchParams.getAll("category")).toEqual(categoryIds);
    await page.goBack();
    await expect(catCards(page).first()).toBeVisible();
  });
});

// ════════════════════════════════════════════════════════════════════════════
// A compact swipable shelf leaves room for results; the full grid opens on demand.
test.describe("manual › category shelf and full directory", () => {
  test("keeps the directory trigger outside horizontal scroll and never overflows the page", async ({ page }, info) => {
    mobileOnly(info, "the narrow category shelf");
    await page.setViewportSize({ width: 320, height: 750 });
    await consent(page);
    await stubTiles(page);
    await mockApi(page);
    await gotoHome(page);
    const shelf = scope(page).getByTestId("home-category-shelf");
    const trigger = scope(page).getByTestId("home-all-categories-tile");
    await expect(shelf.getByTestId("home-category-card").first()).toBeVisible(FIRST_PAINT);
    await expect(trigger).toBeVisible();
    await expect(shelf.getByTestId("home-all-categories")).toHaveCount(0);
    expect(await shelf.evaluate((el) => ({
      row: new Set([...el.children].map((x) => x.getBoundingClientRect().top)).size,
      documentFits: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    }))).toEqual({ row: 1, documentFits: true });

    await trigger.click();
    const directory = page.getByTestId("home-category-directory");
    const grid = directory.getByTestId("home-category-directory-grid");
    await expect(directory).toBeVisible();
    await expect(grid).toHaveCSS("display", "grid");
    expect(await grid.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    expect(await grid.getByTestId("home-category-directory-card").count())
      .toBeGreaterThanOrEqual(await shelf.getByTestId("home-category-card").count());
    await page.keyboard.press("Escape");
    await expect(directory).toBeHidden();
    await expect(trigger).toBeFocused();
  });
});

// ════════════════════════════════════════════════════════════════════════════
test.describe("manual › producer grid geometry (MEH-1142 · task 9)", () => {
  // MT:T9:1 + MT:T9:6 — 2 columns on mobile, 4 on desktop.
  test("the producer grid is 2 columns on mobile and 4 on desktop", async ({ page }, info) => {
    await gotoWithFeed(page);
    await expect(cards(page)).toHaveCount(PAGE_SIZE, FIRST_PAINT);
    const grid = scope(page).getByTestId("home-producers-grid");
    await expect(grid).toHaveCount(1);
    expect(await columnCount(grid)).toBe(isDesktop(info) ? 4 : 2);
  });

  // MT:T9:5 — the tablet band (768–1023) stays 2 columns. Asserted by resizing
  //   INSIDE the desktop project rather than adding a third project.
  test("the tablet band stays 2 columns", async ({ page }, info) => {
    desktopOnly(info, "resizing is done from the desktop project so the mobile project keeps its device metrics");
    await gotoWithFeed(page);
    await expect(cards(page)).toHaveCount(PAGE_SIZE, FIRST_PAINT);
    const grid = scope(page).getByTestId("home-producers-grid");
    await page.setViewportSize({ width: 800, height: 900 });
    await expect.poll(() => columnCount(grid), { message: "tablet = 2 columns" }).toBe(2);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(() => columnCount(grid), { message: "desktop = 4 columns" }).toBe(4);
  });

  // MT:T9:2 — the gap is tighter on mobile than on desktop (gap-3 → md:gap-6).
  test("the grid gap is tighter on mobile than on desktop", async ({ page }, info) => {
    desktopOnly(info, "the row compares two viewports; the comparison is done in one run rather than across projects");
    await gotoWithFeed(page);
    await expect(cards(page)).toHaveCount(PAGE_SIZE, FIRST_PAINT);
    const grid = scope(page).getByTestId("home-producers-grid");
    const gapAt = (l: Locator) => l.evaluate((el) => parseFloat(getComputedStyle(el as HTMLElement).columnGap));
    // MEH-4163: the computed gap is read after the resize has re-laid the
    // grid out (a poll), not on the next tick — a read right after
    // setViewportSize returned the old 12px once on a loaded runner
    // (staging run 46889447063, shard 2/4).
    await page.setViewportSize({ width: 390, height: 900 });
    await expect.poll(() => gapAt(grid), { message: "mobile gap is 12px (gap-3)" }).toBe(12);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(() => gapAt(grid), { message: "desktop gap is 24px (md:gap-6)" }).toBe(24);
  });

  // MT:1142:1 — every card in a row ends at the same height, including cards
  //   with no description or rating. Asserted as an EQUALITY across the row, not
  //   as a literal height.
  test("cards in the same row are the same height", async ({ page }, info) => {
    await gotoWithFeed(page);
    await expect(cards(page)).toHaveCount(PAGE_SIZE, FIRST_PAINT);
    const perRow = isDesktop(info) ? 4 : 2;
    const boxes = await cards(page).evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { top: Math.round(r.top), height: Math.round(r.height) };
      }),
    );
    // Group by row (same rounded top), then require ONE distinct height per row.
    const rows = new Map<number, number[]>();
    for (const b of boxes) rows.set(b.top, [...(rows.get(b.top) ?? []), b.height]);
    expect(rows.size, `${PAGE_SIZE} cards at ${perRow} per row`).toBe(Math.ceil(PAGE_SIZE / perRow));
    for (const [top, heights] of rows) {
      expect(new Set(heights).size, `row at y=${top} must have ONE card height, got ${heights.join("/")}`).toBe(1);
    }
  });

  // MT:T9:9 + MT:T9:11 — the photo fills its frame with object-cover, and the
  //   city line stays inside the card. DRIFT (preview train, MEH-3080 cards):
  //   the place line is no longer one truncated row; the card's context line
  //   (`card-context`) wraps a long city with overflow-wrap:anywhere, so the
  //   whole name is readable. What is asserted is the claim under the old
  //   row: nothing of the line spills out of the card.
  test("card photos are object-cover and a long city stays inside the card", async ({ page }) => {
    // P5 — the deliberately over-long name and the one card carrying a photo —
    // exists only in the fixture, so this row needs the fixture to be what
    // rendered. `gotoFixtureFeed` both forces the client fetch and proves the
    // feed is ours; the count below then measures the fixture's page, not a
    // backend catalog that also happens to hold ≥ 8 businesses.
    await gotoFixtureFeed(page);
    await expect(cards(page)).toHaveCount(PAGE_SIZE, FIRST_PAINT);
    const long = cards(page).filter({ has: page.getByRole("heading", { level: 3, name: P5.name, exact: true }) });
    await expect(long).toHaveCount(1);
    await long.scrollIntoViewIfNeeded();
    await expect(long.locator("img").first()).toHaveCSS("object-fit", "cover");
    const line = long.getByTestId("card-context");
    await expect(line.getByTestId("card-place")).toContainText(String(P5.city));
    // One line at every width, so every card is one size (Sapir 28/12): a city
    // longer than the line ends in «…», and the business page shows it whole.
    await expect(line.getByTestId("card-place")).toHaveCSS("text-overflow", "ellipsis");
    const [scrollW, clientW] = await line.evaluate((el) => [el.scrollWidth, (el as HTMLElement).clientWidth]);
    expect(scrollW, "the long city line does not spill sideways").toBeLessThanOrEqual(clientW + 1);
    const [lineBox, cardBox] = [await box(line), await box(long)];
    expect(lineBox.x, "…and starts inside the card").toBeGreaterThanOrEqual(cardBox.x - 1);
    expect(lineBox.x + lineBox.width, "…and ends inside the card").toBeLessThanOrEqual(cardBox.x + cardBox.width + 1);
  });

  // MEH-2487 — the description under the card is at most two lines, on a phone too (23/12).
  //   After a name of two lines it has one, and on a phone the category stands there (Sapir 28/12).
  //   `sm:block` used to replace line-clamp's display:-webkit-box, so the clamp
  //   never applied and the text wrapped without limit.
  test("after a name of two lines a phone card shows the category, not the description", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoFixtureFeed(page);
    const long = cards(page).filter({ has: page.getByRole("heading", { level: 3, name: P5.name, exact: true }) });
    await expect(long).toHaveCount(1, FIRST_PAINT);
    await long.scrollIntoViewIfNeeded();
    await expect(long.getByTestId("card-description")).toBeHidden();
    await expect(long.getByTestId("card-category-short")).toBeVisible();
  });

  test("the card description is clamped to two lines", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoFixtureFeed(page);
    const long = cards(page).filter({ has: page.getByRole("heading", { level: 3, name: P5.name, exact: true }) });
    await expect(long).toHaveCount(1, FIRST_PAINT);
    const desc = long.getByTestId("card-description");
    await expect(desc).toHaveCount(1);
    await long.scrollIntoViewIfNeeded();
    const m = await desc.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        display: cs.display,
        clamp: cs.getPropertyValue("-webkit-line-clamp"),
        height: el.getBoundingClientRect().height,
        lineHeight: parseFloat(cs.lineHeight),
      };
    });
    // An active clamp reads "-webkit-box", or "flow-root" in newer Chromium
    // (measured on 153); the bug read "block", where the clamp does nothing.
    expect(["-webkit-box", "flow-root"], "line-clamp needs display:-webkit-box").toContain(m.display);
    expect(m.clamp, "this name takes two of the three lines").toBe("1");
    expect(m.height, `one line of ${m.lineHeight}px`).toBeLessThanOrEqual(m.lineHeight + 1);
  });
});

// ════════════════════════════════════════════════════════════════════════════
test.describe("manual › search and discovery controls remain reachable on phones", () => {
  for (const width of [320, 390]) {
    test(`at ${width}px map stays in nav and compact categories appear only after scroll`, async ({ page }, info) => {
      mobileOnly(info, "the bottom navigation is a phone surface");
      await page.setViewportSize({ width, height: 844 });
      await gotoWithFeed(page);
      // Let the catalog and its localized category IDs come from the same source.
      await page.route(
        (url) => url.pathname.endsWith("/api/producers") && url.search === "",
        (route) => route.continue(),
      );
      await expect(cards(page)).toHaveCount(PAGE_SIZE, FIRST_PAINT);
      const bar = page.getByRole("banner");
      const tools = page.getByTestId("home-hero-filter-button");
      const tiles = scope(page).getByTestId("home-category-grid");
      await expect(tiles).toBeVisible(FIRST_PAINT);
      await expect(scope(page).getByTestId("home-category-row")).toBeHidden();
      await expect(bar).toHaveCSS("position", "sticky");
      await expect(scope(page).getByTestId("home-filter-row")).toHaveCount(0);
      await expect(tools).toBeVisible();
      // One bar (Sapir 15/12): the hero's search, city and filter dock into the
      // header row on scroll, so home has no second set in the header.
      await expect(page.getByTestId("header-discovery-filters")).toHaveCount(0);
      await expect(page.getByTestId("header-search-mobile")).toHaveCount(0);
      const search = page.getByTestId("home-search-entry");
      const [field, filter] = await Promise.all([search.boundingBox(), tools.boundingBox()]);
      expect(Math.abs(field!.y + field!.height / 2 - filter!.y - filter!.height / 2)).toBeLessThan(2);
      await search.click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(search).toBeFocused();
      await expect(scope(page).getByTestId("home-map-link")).toBeHidden();
      const map = page.getByTestId("bottom-nav").getByRole("link", { name: "מפה" });
      await expect(map).toBeVisible(FIRST_PAINT);
      await expect(map).toHaveAttribute("href", /\/map(?:\?|$)/);
      await cards(page).last().scrollIntoViewIfNeeded();
      await expect(tools).toBeInViewport();
      await expect(search).toBeInViewport();
      await expect(scope(page).getByTestId("home-category-row")).toBeVisible();
      const compact = scope(page).getByTestId("home-category-row");
      await expect(scope(page).getByTestId("home-category-sticky")).toHaveCSS("position", "sticky");
      await expect(scope(page).getByTestId("home-category-sticky")).toHaveCSS("height", "0px");
      const barBox = (await bar.boundingBox())!;
      const categoryBox = (await compact.boundingBox())!;
      expect(categoryBox.y).toBeGreaterThanOrEqual(barBox.y + barBox.height - 1);
      // 03854beab (final preview design): the docked filter icon opens the
      // advanced «סינון» sheet, which holds no town or fulfilment; those live
      // behind the sticky place button, as in the hero entry row.
      await tools.click();
      const sheet = page.getByRole("dialog", { name: "סינון" });
      await expect(sheet).toBeVisible();
      await expect(sheet.getByRole("region", { name: "עיר ומשלוח" })).toHaveCount(0);
      await expect(sheet.getByTestId("chip-pickup_points")).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(tools).toBeFocused();
      const place = page.getByTestId("home-entry-location");
      await expect(place).toBeVisible();
      await expect(place).toBeInViewport();
      await place.click();
      await expect(page.getByRole("radiogroup", { name: he.home.location.fulfillment_prompt })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(place).toBeFocused();
    });
  }
});
