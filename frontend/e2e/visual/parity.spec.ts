import { test, expect, type Page } from "@playwright/test";
import * as fs from "fs";
import * as path from "path";
import { openInfoRow } from "../_info-rows";
// MEH-1727: the font gate's decision lives in one place, shared with its
// self-test, so the tested logic and the live logic cannot drift apart.
import { judgeFonts } from "./font-gate";
// MEH-1765: the text layer. Same shape and same reason as the font gate above —
// the decision lives in one importable module shared with its self-test
// (frontend/__tests__/CopyGate.test.js), so the tested logic and the live logic
// cannot drift apart.
import { copyTarget, type Messages } from "./copy-gate";
import { expectElementShot } from "./element-shot";
import { expectStubbed, LIST_CITY, stubCart, stubEventsList, stubProducersList } from "./lists-shots";
// Images come from a per-worker cache, not from the page's own fetch: a
// stalled image server held page.goto's `load` past 30 s (PR #6759).
import { imageRouteStats, serveImagesFromCache, warmImages } from "./image-cache";
import { HERO_RESIZED, HERO_URLS } from "./hero-urls";

// MEH-1497: fixed producer-detail payload for the network-mocked shot (below).
// Read from disk (not `import ... json`) so it works regardless of the spec
// tsconfig's resolveJsonModule setting.
const PRODUCER_FIXTURE = fs.readFileSync(
  path.join(__dirname, "fixtures", "producer-detail.json"),
  "utf-8"
);
// MEH-1552: the "minimal producer" edge-state fixture — phone the only channel,
// no images, no reviews. Freezes the degenerate ContactCard states MEH-1551
// fixed (single labeled row; desktop reveal-in-place) so a regression there is
// caught in pixels, not only in unit tests. Same UUID scheme as above so
// PRODUCER_DETAIL_RE matches.
const MINIMAL_FIXTURE = fs.readFileSync(
  path.join(__dirname, "fixtures", "producer-detail-minimal.json"),
  "utf-8"
);
// MEH-1583: exactly two channels (phone + instagram) — the one matrix cell
// neither fixture above can reach. The 4-channel fixture never shows a reveal
// and the minimal one has no surviving sibling, so "(many x open)" — the state
// in Sapir's 26/07 screenshot — had no pixel coverage at all.
const TWO_CHANNEL_FIXTURE = fs.readFileSync(
  path.join(__dirname, "fixtures", "producer-detail-two-channel.json"),
  "utf-8"
);
// What a business page draws from outside: its photos, and the map. The map is
// masked by its own frame and never by its tiles. A tile is a 256px <img> that
// the frame clips, but a mask covers the tile's whole box, and Leaflet may load
// one more row above the frame on one run than on another. On 24/12 that moved
// the pink area 256px up, over the tabs, the questions and the contact card,
// and the baseline went red with nothing changed on the page.
const externalPixels = (page: Page) => [
  page.locator("main img:not(.leaflet-tile):not(.leaflet-marker-icon)"),
  page.locator(".leaflet-container"),
];

// Matches ONLY the detail call GET /api/producers/{uuid} — not the collection
// (`/api/producers?…`, no id segment), the `…/reviews` sub-resource, or the
// non-UUID siblings (`/count`, `/cities`, `/random`, `/by-slug/*`). Producer
// ids are UUIDs (schemas.py ProducerListOut.id: UUID); the `(?:\?|$)` tail
// stops it swallowing `/api/producers/{uuid}/reviews`.
const PRODUCER_DETAIL_RE = /\/api\/producers\/[0-9a-f-]{36}(?:\?|$)/;

// MEH-2803: the «שעות» section. producer-detail.json carries no order_window and
// no opening_hours, and the producer shots are viewport-only, so neither hours
// block had ever been in a pixel. Two fixtures = producer-detail.json plus hours:
//   · DIFFERENT — the demo seed (seed_demo_business.py): Sun–Thu 7:00–14:00 both
//     sides, Friday split for orders (6:30–10:00, 11:00–13:00) vs 6:30–13:00 to
//     visit, store hours typed in Hebrew → ONE two-column table (design pass 09/12).
//   · IDENTICAL — Sun–Thu 7:00–14:00 both sides (store hours in Hebrew, H:MM,
//     en-dashes) → ONE «הזמנות וביקור במקום» set.
const PRODUCER_HOURS_DIFFERENT_FIXTURE = fs.readFileSync(
  path.join(__dirname, "fixtures", "producer-hours-different.json"),
  "utf-8"
);
const PRODUCER_HOURS_IDENTICAL_FIXTURE = fs.readFileSync(
  path.join(__dirname, "fixtures", "producer-hours-identical.json"),
  "utf-8"
);

// MEH-1591: fixed /map payloads. The map's results rail and category chip row
// are UNMASKED live chrome (only `.leaflet-container` is masked), so the
// baseline moved whenever a business was approved/deactivated — the 26/07 regen
// proved it: a pure 124px vertical shift of the rail, count row 13 → 12, map
// canvas byte-identical. Same fs.readFileSync loading as the MEH-1497 pair above.
const MAP_PRODUCERS_FIXTURE = fs.readFileSync(
  path.join(__dirname, "fixtures", "map-producers.json"),
  "utf-8"
);
// Sapir's call (MEH-1591 §2): mock /categories too, not just /producers. The chip
// row is filtered by what the API returns (`resolveCategoryId`,
// useMapFilters.js:346 — a chip whose category is absent is HIDDEN), it has
// already churned this baseline once (MEH-1440), and the category table is in
// active motion (MEH-1530 seed rekey merged, MEH-1456 chunk 3 pending). Partial
// mocking would reopen this ticket within a week.
// MEH-4467: chips and pins match by `slug` only now. The fixtures carry the
// slugs that reproduce this baseline exactly as it was captured (when rows
// still matched by name): rows 5/6 (honey, oil) of the CATEGORY list stay
// slug-less, because the pantry chip matched by slug only and was hidden then.
// Giving them slugs shows the pantry chip, a baseline change of its own. The
// producers' own rows all carry their slug (their pins were styled by name).
const MAP_CATEGORIES_FIXTURE = fs.readFileSync(
  path.join(__dirname, "fixtures", "map-categories.json"),
  "utf-8"
);
// COLLECTION only — deliberately disjoint from PRODUCER_DETAIL_RE above. The
// `(?:\?[^#]*)?$` tail anchors the end, so this matches `/api/producers` and
// `/api/producers?limit=1` but NOT `/api/producers/{uuid}` (detail — owned by
// the regex above), nor the non-UUID siblings `/count`, `/cities`, `/random`,
// `/by-slug/*`, which all carry a further `/segment`.
const PRODUCERS_COLLECTION_RE = /\/api\/producers(?:\?[^#]*)?$/;
const CATEGORIES_RE = /\/api\/categories(?:\?[^#]*)?$/;

// MEH-2168: the ONE endpoint every parity frame depends on and none of them
// asked for. `lib/use-experiences-nav-gate.js` shows the "חוויות" link in the
// Header AND the Footer only when `GET /experiences/count` answers >= 3 — a
// CLIENT-side fetch (since MEH-4060 it confirms or corrects the answer the
// server already drew; the browser's read still has the last word, which is
// why pinning it here still pins the frame) that resolves after hydration and
// FAILS CLOSED when the server had no answer, so a slow
// or non-2xx response leaves the link hidden and the page 32px shorter. The
// endpoint is rate-limited (`@limiter.limit("60/minute")`,
// backend/app/routers/experiences.py) and in a ~1350-spec parallel run the
// per-IP budget is spent long before the visual files execute. Every fullPage
// frame was therefore a race, in BOTH directions: run 34004395174 received
// exactly 32px less than expected on login/about/register mobile, while the
// 05/09 regen had captured the link PRESENT. Neither state was deterministic.
const EXPERIENCES_COUNT_RE = /\/api\/experiences\/count(?:\?[^#]*)?$/;
// MEH-2369: the Footer's «אירועים» link (lib/use-events-nav-gate.js) and the
// home strip (MEH-2859: HomeWhatsOn, which replaced the events-only
// UpcomingEventsPreview) both read `GET /events/upcoming`. Same race as the
// experiences gate above; pinned to EMPTY so the link and the preview are
// absent on every frame. Measured 2026-10-27: `GET
// https://mehamakor.co.il/api/events/upcoming` → 200 `[]` (no event is live).
// Baselines refreshed 2026-10-27 (about / login / register, both viewports)
// through the vrt-regen labels on the tip that already carried #3654's
// collapsed mobile footer; each PNG was opened and diffed before merge.
const EVENTS_UPCOMING_RE = /\/api\/events\/upcoming(?:\?[^#]*)?$/;
// MEH-2858: the Footer's «קבוצות רכישה» / «סלי הפתעה» links
// (lib/use-hub-nav-gate.js) read `GET /group-buys` and `GET /rescue/offers` —
// live staging supply, so the «גלו» list (in every frame) would grow the day
// a group buy opens or a bag is posted. Pinned EMPTY like events: the links
// are absent, which is what the current baselines hold (staging 09/11: both
// 200 `[]`). Anchored at `$`/`?` so `/group-buys/<id>` is not caught;
// `?producer_id=` IS (producer page activities) — its fixture producer has
// none either.
const GROUP_BUYS_RE = /\/api\/group-buys(?:\?[^#]*)?$/;
const RESCUE_OFFERS_RE = /\/api\/rescue\/offers(?:\?[^#]*)?$/;
// MEH-2859: the home strip reads the experiences LIST, not the count the nav
// gate reads — EXPERIENCES_COUNT_RE above does not match it, so until this pin
// existed the home frame would have grown a row the day staging got one
// upcoming experience. Same race as events / group buys / baskets, same empty
// pin. Anchored at `$`/`?` so `/experiences/count` and `/experiences/<id>`
// (both matched elsewhere) are left alone.
const EXPERIENCES_LIST_RE = /\/api\/experiences(?:\?[^#]*)?$/;
// MEH-2804: GET /stats returns LIVE staging counts («31 בתי עסק», «18 קטגוריות»
// on 07/11), so a frame that shows one moved whenever the data did. Pinned for
// every frame; the numbers are noise, the layout is the subject. (The home trust
// band's count line and its element shot left with ADR-046, 12/12.)
const STATS_RE = /\/api\/stats(?:\?[^#]*)?$/;
const PINNED_STATS = JSON.stringify({ producers_count: 31, categories_count: 18 });

// MEH-2859: the MEH-2802 three-event fixture, its Cloudinary pin and its 1x1
// PNG left with the "home upcoming events" shot. The strip that replaced the
// preview renders text rows with no imagery at all, so there is no photo to
// make deterministic and nothing reads e2e/visual/fixtures/events-upcoming-3.json
// any more — it was deleted with them rather than left looking like live
// coverage of a section the home page no longer has.

/**
 * MEH-991 Chunk 3 — visual parity baselines (VRT).
 * Baselines refreshed 2026-07-12 after MEH-1128 Wave D2 — the consumer
 * /register name + email fields adopted ui/Input (label slot + success
 * state), so register-*.png shifts; this touch retriggers the vrt-update
 * bot to regenerate the baseline on the runner (sandbox fonts differ).
 * Baselines refreshed 2026-07-11 after MEH-1103 (#1592/#1595 header/footer
 * accessibility sizing) landed — the footer grew 20px on every fullPage route.
 * MEH-1135 (2026-07-12): chat FAB migrated to logical `insetInlineEnd`, moving
 * it from bottom-right to bottom-left in RTL — an approved visual change. This
 * touch re-triggers the vrt-update bot to regenerate the affected baselines
 * (map + producer-detail chrome capture the FAB corner). Not a regression.
 *
 * Locks the design-parity sweep (Groups 1-5, gold #896714, header pill,
 * hero CTA, footer, static pages) against silent drift. One screenshot per
 * route per project (desktop 1440x900 + mobile Pixel 5), compared with
 * maxDiffPixelRatio 0.02 (playwright.config.ts expect.toHaveScreenshot).
 *
 * Determinism strategy — three tools, in preference order:
 * - NETWORK MOCK (page.route + a fixed JSON fixture) where the DATA moves but
 *   the layout is the subject: producer detail (MEH-1497) and /map (MEH-1591).
 *   This is a deliberate, NARROW carve-out from the MEH-417 no-mocks rule,
 *   scoped to e2e/visual/** and recorded in frontend/e2e/CLAUDE.md ("No mocks").
 *   Functional specs under e2e/flows/ stay unmocked — that is what MEH-417
 *   actually protects. Prefer this over masking when the region is real chrome
 *   we want under test: a mask hides regressions, a fixture only freezes data.
 *   (The header previously read "no mocks — MEH-417" outright; that has been
 *   stale since MEH-1497 landed on 2026-07-23.)
 * - MASK for regions that are irreducibly non-deterministic and NOT the subject
 *   (Leaflet tiles/markers, the home producers grid, events preview, mini-map).
 * - FROZEN CLOCK (page.clock.setFixedTime, MEH-1531) for wall-clock-dependent
 *   copy — see VRT_FIXED_TIME below.
 * - Calendar-dependent banners (holiday / friday-delivery) are HIDDEN via
 *   parity.css — their *presence* varies, and a mask can't absorb the layout
 *   shift of a section that appears and disappears with the date.
 * - Data-dependent routes shoot the viewport only (below-the-fold sections
 *   self-hide on empty data → fullPage height is unstable). The static trio
 *   (/about /login /register) shoots fullPage.
 *
 * Baseline maintenance: baselines are generated ON THE CI RUNNER via the
 * vrt-update.yml workflow_dispatch (never from a dev machine — font stacks
 * differ). MEH-1103: header sizing recalibration (nav text-base, pill
 * py-1.5/px-6, logo 111×42) intentionally invalidated every header-bearing
 * baseline — this edit rides the vrt-update push trigger to refresh them.
 * MEH-1103 PR-5: refreshed again from post-sweep staging — PR #1595's footer
 * recalibration (utility links 13px + 44px targets) merged without a baseline
 * refresh, so the fullPage trio (/about /login /register) was stale.
 * After an intentional visual change: run vrt-update on the branch,
 * review the committed baseline diff, merge. Staging-data drift that alters
 * a masked region's size (e.g. producer count changes the grid height) is
 * refreshed the same way.
 * MEH-991 (2026-07-13): refresh the fullPage trio (/about /login /register)
 * after MEH-1160 (#1689) added the "ספרו עלינו" → /share footer link — the
 * 8th footer nav entry grows every fullPage route; /login + /register also
 * carry the MEH-1145/MEH-1128 ui/Input adoption (resting-state invisible).
 * Classified intended drift, no regression. This touch re-triggers the
 * vrt-update bot to regenerate the baselines on the runner.
 * MEH-1295 (2026-07-17): the MEH-1177/1278/1281 footer cluster (nav audience
 * split, mobile 2-col grid, 13px semibold group headings) shifted every
 * fullPage route's height (mobile −61px, desktop +82px) since the last regen,
 * red-lining the /about /login /register trio. Verified footer-only (A/B render
 * of 25b990e8 vs staging HEAD — first diff row 62–92% down each page, no shift
 * above). This touch re-fires vrt-update to regenerate the trio on the runner
 * (the earlier delete-trigger run regenerated them but its commit step was
 * skipped when the unrelated /producer/[id] nav flake failed the suite).
 * MEH-1441 (2026-07-22): the category-icon work (PR #2026 unified glyph set →
 * PR #2021 toggle-chip icons → PR #2046 category-chip icons) added 16px leading
 * glyphs to the /map + home chip rows and the register step-2 selector. This
 * touch re-fired vrt-update after those merged to refresh the affected
 * baselines; the runner rendered against staging and reported "Baselines
 * unchanged — nothing to commit" (run #132) — a concurrent vrt-update from the
 * MEH-1388/1446 batch had already regenerated them post-merge, so the parity
 * baselines already reflect the glyphs and the suite is green as-is. Logged
 * here per the convention above; no snapshot bytes changed.
 * MEH-3998 (2026-11-29): the «איך מקבלים הזמנות» → /join/orders footer row
 * grew the desktop fullPage trio (/about /login /register) by +32px. The
 * vrt-regen label refreshed them; each PNG was opened and the diff starts in
 * the footer only. Mobile is unchanged (the footer group is collapsed there).
 */

const STYLE_PATH = path.join(__dirname, "parity.css");

/** Screenshot options shared by every route. */
const SHOT = { stylePath: STYLE_PATH } as const;

/**
 * MEH-1531: the page's wall clock, frozen. The home hero subtitle switches on
 * real time — `HomeHero.jsx` renders both lines and CSS shows
 * `home.hero.friday_subtitle` instead of `home.hero.subtitle` while
 * `data-friday-mode` is on <html> (set before paint from the same clock as
 * `isFridayMode()`, MEH-3860),
 * i.e. Thu 18:00 → Fri 14:00 Asia/Jerusalem. `parity.css` already hides the
 * friday-delivery-strip (presence varies) but nothing froze the SUBTITLE, so
 * the shot differed by day-of-week: any run whose friday state differed from
 * the baseline's red-lined, and a regen inside the window guaranteed failures
 * outside it (and vice versa).
 *
 * WHY page.clock and not a parity.css mask: hiding the subtitle would collapse
 * its box and shift the whole hero, and it would delete the very region hero
 * copy changes land in (MEH-1308/MEH-1328 both moved it). Freezing the clock
 * keeps the subtitle visible AND deterministic. It is also strictly
 * test-harness-side — zero production files touched, so real users' Friday
 * behaviour (MEH-50) is untouched.
 *
 * WHY this instant: Wednesday, comfortably outside the friday window, so the
 * frozen variant is the non-friday subtitle the current baselines already
 * carry. Any fixed non-window instant would do; this one is arbitrary but
 * pinned, which is the whole point.
 */
const VRT_FIXED_TIME = new Date("2026-07-15T09:00:00Z"); // Wed 12:00 IDT

/**
 * Neutralize pre-page state that changes rendering: cookie-consent banner
 * (localStorage) and the verify-email banner's per-session dismiss flag is
 * left unset — logged-out pages never render it. MEH-1531 adds the frozen
 * clock (above) so wall-clock-dependent copy can't drift between runs.
 */
async function preparePage(page: Page): Promise<void> {
  // MEH-1727: start tallying font requests the browser could not fetch BEFORE
  // the first navigation — a listener attached after goto() misses them all.
  // In the broken state (extraHTTPHeaders leaking `x-vercel-skip-toolbar` into
  // cross-origin preflights) this collects all 11 .woff2 files.
  const fontFailures: string[] = [];
  failedFontRequests.set(page, fontFailures);
  page.on("requestfailed", (req) => {
    if (req.resourceType() === "font") {
      fontFailures.push(`${req.url()} — ${req.failure()?.errorText ?? "unknown"}`);
    }
  });

  // setFixedTime (not clock.install): Date.now()/new Date() return the pinned
  // instant while timers keep running normally, so the app's own polling —
  // e.g. use-home-page.js:131's 60s isFridayMode() re-check — still ticks and
  // simply keeps re-deriving the same frozen answer. install() would freeze
  // timers too and risk hanging networkidle/font settle.
  // MEH-2168: pin the experiences nav gate BEFORE the first navigation, so the
  // link is present on every frame instead of depending on how loaded the
  // runner is. Same MEH-417 no-mocks carve-out the /map and producer-detail
  // fixtures use (frontend/e2e/CLAUDE.md -> MEH-1497 §2.4): the subject here is
  // layout, the supply number is noise. DO NOT copy into e2e/flows/.
  //
  // The count is deliberately far above EXPERIENCES_NAV_THRESHOLD (3 today)
  // rather than equal to it: pinning the threshold itself would make every
  // baseline silently flip the day someone raises it, which is the class of
  // trap this stub exists to close.
  await page.route(EXPERIENCES_COUNT_RE, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ count: 999 }),
    });
  });
  await page.route(EVENTS_UPCOMING_RE, async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
  });
  for (const re of [GROUP_BUYS_RE, RESCUE_OFFERS_RE, EXPERIENCES_LIST_RE]) {
    await page.route(re, async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
    });
  }
  await page.route(STATS_RE, async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: PINNED_STATS });
  });

  // The real bytes, so the unmasked hero keeps its baseline pixels; fetched by
  // Node with retries, never by the page itself. The warm-up is best effort:
  // a page that never shows the hero must not go red on it, and the route
  // fetches again (and settle() names the URL) where one does.
  await serveImagesFromCache(page, undefined, HERO_RESIZED);
  await warmImages(HERO_URLS).catch(() => {
    /* the route handler retries and reports; see settle() */
  });

  await page.clock.setFixedTime(VRT_FIXED_TIME);
  await page.addInitScript(() => {
    try {
      localStorage.setItem("cookieConsent", "essential");
    } catch {
      /* storage unavailable — banner hidden by parity.css anyway */
    }
  });
}

/**
 * MEH-1727 — per-page tally of font requests the browser failed to fetch.
 * Populated by preparePage(); read by settle().
 */
const failedFontRequests = new WeakMap<Page, string[]>();

// ─────────────────────────────────────────────────────────────────────────────
// MEH-1765 — the TEXT layer, complementary to the pixel layer.
//
// `maxDiffPixelRatio` stays 0.02 (09/08 ruling, playwright.config.ts untouched).
// That budget is 25,920 px on desktop and 6,688 px on mobile, against ~2,800 px
// for a Hebrew hero line — so a complete copy change fits inside it and the
// shot stays green. Two measured escapes: the home chips prefix (MEH-1758) and
// the producer-detail tab row going 4 -> 2 (MEH-1390). Pixels keep guarding
// geometry; these assertions guard the words.
//
// The expected value is READ FROM he.json AT RUNTIME, never hardcoded:
//   · an approved copy edit moves he.json, the assertion follows it → green
//   · a code change that renders a different key, or nothing, does not move
//     he.json → red. That is the escape being caught.
// ─────────────────────────────────────────────────────────────────────────────
const HE_MESSAGES: Messages = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "..", "messages", "he.json"), "utf-8"),
);

/**
 * Assert that the string `key` names in he.json is rendered on the page.
 *
 * Two failure modes are separated on purpose, because they have opposite fixes:
 *   · the key does not resolve to a usable literal  → the TEST is wrong (a key
 *     was renamed, or it is an ICU plural whose rendered form depends on
 *     `count` and so never appears verbatim). copy-gate refuses those out loud
 *     rather than letting a substring match paper over it.
 *   · the key resolves but the string is not on the page → the PAGE is wrong.
 *     That is the regression this layer exists to catch.
 *
 * Scoped to `main` so a match in the header or footer cannot satisfy an
 * assertion about the page body, and asserted `>= 1` visible rather than
 * `=== 1`: some of these strings legitimately appear twice (a visually-hidden
 * heading beside its visible twin), and pinning an exact count would make the
 * guard brittle in the direction that costs most — red on a healthy page.
 */
async function expectCopy(page: Page, key: string): Promise<void> {
  const target = copyTarget(HE_MESSAGES, key);
  if (!target.ok) {
    throw new Error(`[copy-gate] cannot assert "${key}" — ${target.reason}`);
  }
  await expect(
    page.locator("main").getByText(target.value, { exact: false }).locator("visible=true").first(),
    `[copy-gate] he.json "${key}" = «${target.value}» is not rendered on this page. ` +
      `A green VRT shot does NOT rule this out: the pixel budget (0.02) is wider ` +
      `than the ink of a full copy line — that is MEH-1765.`,
  ).toBeVisible({ timeout: 20_000 });
}

/**
 * MEH-1514 — /about is a fullPage shot of a page whose sections are scroll
 * revealed: every `<FadeInSection {...REVEAL_PRESET}>` mounts with an inline
 * `opacity: 0` and only resolves to 1 once framer-motion's `whileInView`
 * IntersectionObserver sees it (components/FadeInSection.jsx). A fullPage
 * capture extends the canvas past the viewport WITHOUT scrolling it, so the
 * observer never fires for anything below the fold and the baseline freezes a
 * page that is mostly transparent — the same shape as the MEH-1552
 * candidate-baseline trap: a PNG that measures the page's HEIGHT while
 * carrying none of its CONTENT. parity.css cannot help here: it zeroes CSS
 * animation/transition durations, and this reveal is a JS animation gated on
 * intersection, not a CSS one.
 *
 * So: walk the document once, viewport by viewport, so each section enters
 * view and its observer fires; return to the top so the shot starts where the
 * baseline expects; then WAIT for the last inline opacity to resolve, since
 * the reveal is a 250ms JS tween and a shot taken mid-tween is a flake.
 *
 * Under reduced motion (MEH-4135) no block is ever hidden, so the helper
 * requires zero gated sections there and skips the walk.
 *
 * The `before > 0` control is deliberate (testing.md, MEH-1619): if the page
 * ever stops mounting hidden sections — a framer upgrade, a refactor away from
 * whileInView — this helper is dead weight and the assertion says so, instead
 * of a green that has two possible causes.
 */
async function revealScrollSections(page: Page): Promise<void> {
  // Tag the gated set ONCE, from the initial state: framer-motion's whileInView
  // mounts at exactly opacity 0, so `=== 0` is the discriminator (CI reviewer on
  // #3352 — a decorative element sitting at an intentional 0.5 must not be
  // counted, or the poll below burns its full budget on something that never
  // moves). The WAIT then requires those tagged elements to reach 1, not just
  // to leave 0 — a mid-fade 0.4 is still not a settled frame.
  //
  // MEH-1514 (desktop): an element pinned to the viewport — computed
  // `position: fixed` on itself or on any ancestor — is NOT a scroll-revealed
  // section. It never moves with the document, so a scroll pass cannot change
  // whether it is "in view", and whatever holds it at opacity 0 is not this
  // helper's subject. Counting one made the desktop regen fail with
  // `Received: 1` (vrt-update run 34054289535) while mobile passed. The
  // exclusion is by computed style, never by naming an element, so a real
  // in-flow section that stays hidden still fails below.
  const tagGated = (): Promise<number> =>
    page.evaluate(() => {
      const pinned = (el: HTMLElement): boolean => {
        for (let n: HTMLElement | null = el; n; n = n.parentElement) {
          if (getComputedStyle(n).position === "fixed") return true;
        }
        return false;
      };
      let n = 0;
      // MEH-3987: the reveal is a CSS class now (`.reveal-fade`, opacity 0 until
      // the section's observer adds `.reveal-shown`); the inline-style form is
      // kept in the selector for any block that still animates through framer.
      document.querySelectorAll<HTMLElement>('.reveal-fade, [style*="opacity"]').forEach((el) => {
        if (parseFloat(getComputedStyle(el).opacity) === 0 && !pinned(el)) {
          el.dataset.revealGate = "1";
          n += 1;
        }
      });
      return n;
    });
  // Returns WHICH elements are still hidden, not just how many: a bare
  // `Received: 1` is what left the desktop failure undiagnosable for weeks.
  const hidden = (): Promise<string[]> =>
    page.evaluate(() => {
      const out: string[] = [];
      document.querySelectorAll<HTMLElement>("[data-reveal-gate]").forEach((el) => {
        const cs = getComputedStyle(el);
        if (parseFloat(cs.opacity) < 1) {
          const id = el.id ? `#${el.id}` : "";
          const testid = el.dataset.testid ? `[data-testid=${el.dataset.testid}]` : "";
          const cls = (el.getAttribute("class") || "").trim().split(/\s+/).slice(0, 3).join(".");
          out.push(
            `${el.tagName.toLowerCase()}${id}${testid}${cls ? "." + cls : ""} ` +
              `(opacity ${cs.opacity}, position ${cs.position}, display ${cs.display})`,
          );
        }
      });
      return out;
    });

  const before = await tagGated();
  // MEH-4135: under prefers-reduced-motion (the config's default) a reveal
  // block is never hidden, so the premise flips: zero gated sections is the
  // requirement, and the scroll pass below has nothing to wait for. Read from
  // the page, not assumed from the config, so a project that sets
  // "no-preference" still gets the scroll pass and its `> 0` control.
  const reduced = await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  if (reduced) {
    expect(before, "[reveal-gate] reduced motion: no section may start hidden (MEH-4135 fails visible)").toBe(0);
    return;
  }
  expect(
    before,
    "[reveal-gate] /about mounted no opacity-gated sections — the scroll-reveal " +
      "premise this helper exists for is gone; re-derive before trusting the shot",
  ).toBeGreaterThan(0);

  await page.evaluate(async () => {
    const step = Math.max(200, Math.floor(window.innerHeight * 0.6));
    const bottom = () => document.documentElement.scrollHeight - window.innerHeight;
    for (let y = 0; y <= bottom(); y += step) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 40));
    }
    window.scrollTo(0, bottom());
    await new Promise((r) => setTimeout(r, 40));
    window.scrollTo(0, 0);
  });

  await expect
    .poll(hidden, {
      message: "[reveal-gate] sections still at opacity < 1 after a full scroll pass",
      timeout: 10_000,
    })
    .toEqual([]);
}

/**
 * Wait for fonts + a settle beat so text renders identically run-to-run.
 *
 * MEH-1727 — `document.fonts.ready` is NOT a gate. It resolves even when every
 * face failed to download, and (verified 28/07) it resolves with
 * `status === "loaded"` while `document.fonts.size === 0`, i.e. it reports
 * success for a page that loaded no font at all. A VRT baseline captured in
 * that state freezes system-fallback typography as the truth — the MEH-1552
 * candidate-baseline trap. So: keep the await (it still sequences correctly),
 * then assert a POSITIVE count of loaded faces and zero failed font fetches.
 */
async function settle(page: Page, { supplyLinks = true } = {}): Promise<void> {
  // MEH-2168: the experiences nav gate has RESOLVED TO VISIBLE. preparePage()
  // stubs the count endpoint, so this is deterministic rather than a hope — and
  // it asserts the OUTCOME (the link is in the DOM), not that the fetch merely
  // answered: `writeCache` runs before the threshold comparison, so a stub that
  // stopped matching and let a real `{"count": 0}` through would still write the
  // cache key while the link stayed hidden. That is the 32px frame this whole
  // change exists to stop, and only the link itself discriminates it.
  //
  // `toBeAttached`, not `toBeVisible`: the header nav is `hidden md:flex`, so on
  // the mobile project the link is in the DOM and not displayed — and /map has
  // no footer at all (FooterSlot returns null there), which leaves the hidden
  // header copy as the only instance on that route. Both gated links come from
  // the same hook, and no ungated /experiences anchor exists on any parity
  // route (grep: Footer.jsx:89 and lib/nav-registry.js:163, both gated).
  //
  // MEH-2963: since MEH-2859 (#4311) the HEADER's gated link is «מה קורה» →
  // /events, no longer «חוויות» → /experiences; only the Footer still links
  // /experiences. /map has no footer, so the old selector found nothing there
  // and this gate failed on a correct page. The header link is the same
  // outcome of the same stub: preparePage() pins the other three supply feeds
  // (events, group buys, rescue) EMPTY, so `header a[href$="/events"]` exists
  // only when the experiences count resolved to visible. Scoped to `header`
  // because a hub route's own tab row also links /events, ungated.
  //
  // MEH-2975: the header link now lands on the first hub route with supply,
  // and with this stub that is /experiences — so today the FIRST half of the
  // selector matches in the header too. The /events half stays for a stub
  // that pins events to non-empty.
  //
  // A page on the short footer (FooterSlot's SINGLE_TASK, no header nav) holds
  // none of the supply links, so its frame cannot differ by them: its test says
  // so (`supplyLinks: false`), and the wait below still requires the reads.
  if (supplyLinks) {
    await expect(
      page.locator('a[href$="/experiences"], header a[href$="/events"]').first(),
      "[experiences-gate] the gated nav link never entered the DOM — the " +
        "/api/experiences/count stub in preparePage() did not reach " +
        "use-experiences-nav-gate, so this frame would be shot 32px short.",
    ).toBeAttached({ timeout: 10_000 });
  }

  // MEH-4060: the nav now STARTS from the server's answer (the layout reads
  // the supply and the gate hooks are seeded with it), and the browser's own
  // read, which preparePage() pins, then confirms or corrects it. On a PR run
  // the seeded backend has an open group buy, so the footer opens WITH
  // «קבוצות רכישה» and loses it when the pinned-empty read lands. A frame shot
  // between the two would hold a link the baselines pin absent. Each hook
  // writes its session cache in the same tick it takes the answer, so the three
  // keys below mean the pinned reads have reached the hooks (the link check
  // above no longer proves that for experiences on a seeded backend, where
  // the server HTML already holds the link); two frames then
  // let React commit. (Rescue is not waited for: with the pilot off its hook
  // asks nothing and writes no key.)
  await page.waitForFunction(
    (keys) => keys.every((key) => sessionStorage.getItem(key) !== null),
    ["meh_events_upcoming_any", "meh_group_buys_any", "meh_experiences_count"],
    { timeout: 10_000 },
  );
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))),
  );

  await page.evaluate(() => document.fonts.ready);

  const fonts = await page.evaluate(() => {
    let loaded = 0;
    document.fonts.forEach((face) => {
      if (face.status === "loaded") loaded += 1;
    });
    return { total: document.fonts.size, loaded };
  });

  // Single owner for the decision: judgeFonts() is the same function the
  // self-test exercises (frontend/__tests__/FontGate.test.js). Re-implementing
  // the thresholds here would let the tested copy drift from the live one.
  const verdict = judgeFonts(fonts, failedFontRequests.get(page) ?? []);
  expect(verdict.ok, verdict.reason).toBe(true);

  // BOUNDED on purpose (MEH-215). `waitForLoadState("networkidle")` with no
  // timeout falls back to the default navigation timeout, and on the runner the
  // network can simply never go idle — every Cloudinary image 401s there and the
  // Next image optimizer retries, so this would sit for the full default on every
  // shot. The `.catch()` below keeps that non-fatal but does NOT make it cheap.
  // 5s is far above a normal settle, so a healthy run behaves exactly as before
  // and no baseline moves; it only caps the pathological case.
  // An image the cache could not get is named here, not left as a pixel diff.
  expect(imageRouteStats(page).failed, "[image-cache] images the page could not get").toEqual([]);

  await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {
    /* long-polling/streaming must not fail the shot — fonts are the gate */
  });
  // eslint-disable-next-line playwright/no-wait-for-timeout -- element shots measure their box once (snapToWholePixel in element-shot.ts) before toHaveScreenshot; a late shift after this point would be baked into the clip, and the baselines were taken with this beat.
  await page.waitForTimeout(500);
}

test.describe("Visual parity — MEH-991", () => {
  // MEH-1328 (2026-07-18): the home hero/trust copy changed in MEH-1308 (#1904,
  // "עסקים" → "בתי עסק" across home.hero.subtitle / cta_primary / home.trust.lead),
  // red-lining the viewport-only home baseline against the now-stale copy. This
  // touch re-triggers vrt-update.yml so home-{mobile,desktop}-linux.png are
  // regenerated on-runner. Delta is confined to the hero region — the home shot
  // is viewport-only (no fullPage), so the footer/BackToTop/chip changes that
  // also merged 2026-07-18 sit below the fold and out of frame.
  // MEH-1519 (2026-07-26): home-mobile's 17,589 px (ratio 0.07) red line is
  // RESOLVED and RATIFIED. An earlier revision of this note recorded the cause
  // as UNIDENTIFIED and forbade regen; both statements are retracted. The diff
  // was confined to y=466-696 — everything above (header, hero, H1, subtitle,
  // search card) was pixel-identical — and it decomposes into exactly two
  // INTENTIONAL product changes that the baseline predated:
  //   1. MEH-1476 (af62123e, 2026-07-23) relocated "הפתיעו אותי" out of the hero
  //      to the producers-grid end (HomeHero.jsx:49-51), collapsing the CTA row
  //      from two rows to one and shifting everything below it up.
  //   2. MEH-1410 (e4b725a0, 2026-07-21) restored ChatWidget to desktop-only —
  //      ChatWidget.jsx:215 `if (!isDesktop) return null` returns null below
  //      768px, so the chat FAB no longer renders on the mobile project
  //      (Pixel 5, 393x851). The FAB survived in the baseline only because the
  //      baseline predates that commit. NOT a hydration race: ChatWidgetLazy's
  //      route gate does not cover "/", but the viewport gate one component
  //      deeper does, deterministically, on every run.
  //      MEH-2499 (2026-10-28) REVERSED MEH-1410: the 48px launcher renders on
  //      mobile again, above the BottomNav pill. A `vrt-regen:home` run on that
  //      PR (40749759167) PASSED home-mobile within tolerance and rewrote
  //      nothing, so this baseline still predates the launcher — a green here
  //      is not evidence of it. Its presence and hide-on-scroll are pinned by
  //      ChatWidgetMobile.test.jsx and the home.spec "chat launcher on mobile"
  //      flow, not by this image.
  // Ratified by RESTORING the blob 3680b928 already committed — the on-runner
  // regen of 2026-07-23, captured after BOTH changes above, which 52ab77da
  // ("undo PR #2102 contamination") reverted to a 2026-07-21 image by mistake.
  // THAT RESTORE DID NOT HOLD, and the sentence that justified it has been
  // removed rather than softened. It read: "restoring a runner-generated blob
  // is why no new regen was needed here." True only while nothing
  // rendering-relevant had landed since the blob was captured — a condition it
  // never stated, so it read as a standing licence to restore instead of
  // recapture, which is how it was used.
  // By the time 10ed80d7 restored it (26/07 21:42Z) the blob was 3.5 days old
  // and 36 commits touching home-render files had landed unmeasured against it.
  // MEH-1643's fourth hero CTA (6f050547, 27/07 13:30Z) then landed on top, and
  // MEH-1684's hero-search rewrite (96f0f532, 28/07 08:11Z) on top of that.
  // home-mobile has been red since, and no single one of those is "the"
  // regression — the delta accumulated against a reference that stopped
  // tracking the code on 23/07.
  // A runner-generated image carries CREDIBILITY, not CURRENCY. Restoring it
  // returns the first and not the second, and the file name looks identical
  // either way.
  // Before restoring any baseline: count the commits touching that surface
  // since the blob was captured. Non-zero means recapture, not restore.
  // Recapture means on-runner (vrt-update.yml) — a dev-machine capture is
  // still forbidden, font stacks differ, see "Baseline maintenance" above.
  // home-desktop-linux.png needed no change: 3680b928 regenerated 5 baselines
  // and left it untouched, i.e. the runner's post-change desktop render was
  // byte-identical to the existing image (blob 85ba6329 unchanged since
  // bf71e303, 2026-07-11), and the desktop shot has stayed green throughout.
  // Cause: MEH-1410 only gates <768px, and at 1440px the hero CTA row never
  // wrapped, so MEH-1476's relocation cost it no vertical space.
  test("home", async ({ page }) => {
    await preparePage(page);
    await page.goto("/");
    // MEH-3080: the hero has no chips any more; the one location control
    // above the business list is the first block the server renders after it.
    // Below md the hero's city row is that one control (MEH-3080, 15/12): the
    // in-page row is hidden by design, and the header's city button stays
    // invisible until the hero scrolls away.
    const phone = (page.viewportSize()?.width ?? 1280) < 768;
    await expect(page.getByTestId(phone ? "home-entry-location" : "home-bar-location")).toBeVisible({ timeout: 20_000 });
    await settle(page);
    // MEH-1765 — the two home strings, asserted BEFORE the shot so a copy
    // regression names itself instead of arriving as an unexplained pixel diff.
    // The second one guards the HERO CHIP ROW, which is where MEH-1758's
    // regression escaped («מחפשות עכשיו:» -> «פופולרי עכשיו:», ~2,800 px, VRT
    // green). MEH-2634 deleted that row's `chips_prefix` label, so the guard
    // moved to `near_me` — the first chip in the same row, still rendered, so
    // the row keeps a named copy assertion rather than losing one.
    // MEH-3080 (first screen): the hero chips were removed; the near-me button
    // now lives in the one location control. 15/12: «קרוב אליי» moved into the
    // location dialog, so the guard reads the control's own visible title.
    await expectCopy(page, "home.hero.title");
    // eslint-disable-next-line playwright/no-conditional-in-test -- the viewport is the project's constant, not page state
    if (!phone) await expectCopy(page, "home.location.choose_locality");
    // The hero photo reached the page through the cache (image-cache.ts).
    const images = imageRouteStats(page);
    expect(
      images.served.filter((url) => HERO_URLS.includes(url)),
      "[image-cache] the hero photo did not come through the cache",
    ).not.toEqual([]);
    await expect(page).toHaveScreenshot("home.png", {
      ...SHOT,
      // Live data: featured grid + events preview + homepage mini-map.
      mask: [
        page.locator("#producers-grid"),
        page.locator(".leaflet-container"),
        page.locator('[data-testid="producer-card"]'),
      ],
    });
  });

  // MEH-2859 — the «מה קורה אצל בתי העסק» strip as an ELEMENT shot, desktop +
  // mobile. A separate test so the full-page "home" frame above keeps its empty
  // pins and its baseline. Name contains "home" on purpose: `vrt-regen:home`
  // scopes the on-runner regen with --grep home (vrt-update.yml), which must
  // reach it.
  //
  // THREE types, and that is the subject (MEH-2962): an event and an
  // experience share the first row, each under its category label and a
  // calendar tile, and the group buy gets its own row with its heading, its
  // explanation and both prices. None carries a photo, so the frame pins the
  // category icon rather than a third-party image. Baskets stay on preparePage's
  // empty pin — the pilot is a build-time flag, so a basket row is not
  // reproducible from a route fixture alone.
  //
  // It replaces the MEH-2802 "home upcoming events" shot, whose subject (the
  // lg 3-up EventEntryRow compact grid) no longer renders on the home page.
  test("home whats on", async ({ page }) => {
    await preparePage(page);
    // All registered AFTER preparePage, so each wins over the empty pin there.
    // Dates sit after VRT_FIXED_TIME (2026-07-15). The rows come in a fixed
    // order by kind and the event precedes the experience by date, so the
    // baseline is not a function of which fixture happens to parse first.
    await page.route(EVENTS_UPCOMING_RE, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          {
            id: 9201,
            title: "יום פתוח במשק: טעימות גבינות וסיור ברפת",
            event_date: "2026-07-21",
            event_time: "10:00:00",
            category: "טעימות",
            city: "בנימינה",
            producer_id: 9301,
            producer_name: "משק ברק",
            price: 0,
          },
        ]),
      });
    });
    await page.route(EXPERIENCES_LIST_RE, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          {
            id: 9202,
            title: "סדנת אפייה של לחם מחמצת",
            event_date: "2026-07-26",
            event_time: "09:30:00",
            category: "סדנה",
            city: "זכרון יעקב",
            price_per_person: 180,
            host: { producer_name: "מאפיית רוח השדה" },
          },
        ]),
      });
    });
    await page.route(GROUP_BUYS_RE, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          {
            id: 9203,
            title: "שמן זית כתית מהבציר",
            deadline: "2026-07-18T12:00:00Z",
            producer_id: 9302,
            producer_name: "בית הבד של נועה",
            city: "פרדס חנה",
            price_per_unit_group: 38,
            price_per_unit_regular: 48,
          },
        ]),
      });
    });
    await page.goto("/");
    // MEH-3209: Scope to #main-content so a transient second page tree
    // cannot double the rows counted below.
    const main = page.locator("#main-content");
    const section = main.locator('[data-testid="home-whats-on"]');
    // MEH-2961: scroll FIRST, assert the count SECOND. The strip asks its four
    // sources for nothing until it nears the viewport (IntersectionObserver —
    // the MEH-2233 LCP budget), and it sits below the producers grid, so on
    // load the DOM holds only the sentinel and zero rows. Waiting on the count
    // before scrolling therefore waits for a fetch that the wait itself is
    // preventing. Bring the strip's own element into view first: the sentinel
    // is what exists before the fetch, the section is what replaces it after,
    // so the pair matches either state and `.first()` keeps strict mode happy.
    //
    // This spec asserted the count before the scroll from the day it was
    // written until its first real execution (vrt-update dispatch 43104326037,
    // 11/11): `toHaveCount` sat out its full 20s on
    // `43 × locator resolved to 0 elements` and the test went red on both
    // projects with `Expected: 3 Received: 0`. It was never green once.
    //
    // The scroll re-resolves on every attempt and the count is what has to
    // become true. `Locator.scrollIntoViewIfNeeded` resolves a handle ONCE and
    // acts on it — it does not re-resolve the way `click` does — so a sentinel
    // swapped for the section between resolve and act throws `Element is not
    // attached to the DOM` outright (measured under MEH-2961 review: 51 of 60
    // iterations inside a 0–29ms window). That swap cannot land there today
    // while the strip sits below the preload band, but nothing in this spec
    // pins the page length that keeps it there — the producers grid above is
    // server-rendered, so `preparePage` cannot reach it. `toPass` removes the
    // handle identity, making a detach a retry rather than a failure, and it
    // drops the ordering dependency on the lazy MiniMap directly above
    // (HomeClient.jsx:289), which this same scroll also mounts and which then
    // grows the page ABOVE the strip.
    //
    // The inner bounds are deliberately short: a genuine failure then reports
    // `Expected: 3 Received: 0` — the line that diagnosed this bug — instead
    // of burning the action timeout and dying on the 45s test timeout.
    await expect(async () => {
      await main
        .locator('[data-testid="home-whats-on-sentinel"], [data-testid="home-whats-on"]')
        .first()
        .scrollIntoViewIfNeeded({ timeout: 5_000 });
      // MEH-4110: the strip is in the server HTML now, with the CI backend's
      // own rows, and the stubs above arrive as its refresh. Wait for a
      // stubbed title, so three server rows cannot pass the count first.
      await expect(main.getByText("יום פתוח במשק: טעימות גבינות וסיור ברפת")).toBeVisible({ timeout: 2_000 });
      await expect(main.locator('[data-testid="whats-on-row"]')).toHaveCount(3, { timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await section.scrollIntoViewIfNeeded();
    await settle(page);
    // An element shot still paints whatever is fixed/sticky over it (header,
    // BottomNav, back-to-top, chat launcher) at whatever scroll offset the run
    // landed on. Hide that chrome for THIS frame only — it is not the subject,
    // and the "home" shot above keeps covering it. opacity, not visibility
    // (a descendant can set `visibility: visible` and reappear) nor display
    // (the sticky header is in flow); through an !important rule so an inline
    // style written by an animation cannot undo it. NOTE for local runs: the
    // round badge bottom-left under `next dev` is Next's dev-tools indicator —
    // it does not exist under `next start`, which is what CI shoots.
    await page.evaluate(() => {
      const mark = (root: Element) => {
        for (const el of [root, ...Array.from(root.querySelectorAll("*"))]) {
          const pos = getComputedStyle(el).position;
          if (pos === "fixed" || pos === "sticky") el.setAttribute("data-vrt-hide", "");
        }
      };
      mark(document.body);
      // Lazily mounted chrome (the chat launcher) can arrive after this pass.
      new MutationObserver((records) => {
        for (const r of records) r.addedNodes.forEach((n) => n instanceof Element && mark(n));
      }).observe(document.body, { childList: true, subtree: true });
    });
    await page.addStyleTag({ content: "[data-vrt-hide]{opacity:0 !important}" });
    await expectElementShot(section, "home-whats-on.png", SHOT);
  });

  // MEH-1440 (2026-07-22): the /map chrome changed when the toggle-chip
  // Phosphor icons + "רישוי מאומת" label (MEH-1418, #2021) merged with the
  // baseline regen deliberately deferred ("Baseline regen for / + /map is a
  // follow-up if the parity suite is run" — its HANDOFF note). The desktop
  // map shot red-lines at ratio 0.03 — the chip row sits in the unmasked
  // chrome above the masked .leaflet-container; mobile is unaffected (the
  // chips live in the FilterSheet there). The MEH-1432 line regenerated no
  // VRT baseline (its PRs #2030/#2033 touched only the 24-producer-locations
  // spec), so the deferred regen lands here. This touch re-fires
  // vrt-update.yml to regenerate map-desktop-linux.png on-runner.
  // MEH-1440 second touch: the delta is DETERMINISTIC in full-suite e2e runs
  // (byte-identical 33,522 px on runs 29897314926 + 29899891331) yet the
  // vrt-update run 29898987845 rendered within the 0.02 threshold and did not
  // rewrite the baseline (it only rewrites failing shots). The two workflows
  // differ only in suite composition (visual-only vs full parallel suite) —
  // if this second bot pass also declines to rewrite while e2e keeps failing
  // at the same pixel count, the divergence needs eyes on the runner's
  // map-diff.png artifact (CC sandbox cannot download Actions artifacts —
  // proxy-blocked); follow-up-ticket material, not silently absorbable here.
  // MEH-1440 third touch: PR #2046 (category chips gain a 16px CATEGORY_ICONS
  // leading glyph) merged into staging mid-PR, changing the /map chip-row
  // chrome AGAIN and staling the baseline the second bot pass (bf8516b3) had
  // just regenerated. This touch re-fires vrt-update from the post-#2046
  // build. (Root cause of the churn: the desktop rail + chip row are unmasked
  // live chrome — see the follow-up flag in PR #2041.)
  // MEH-999 (2026-07-26): map-desktop red-lines again, and this one IS a real
  // (expected) UI change — no mask needed. Diff→cause: fd20ed41 (MEH-1507,
  // Label Scope Contract) is the ONLY commit between the baseline (1eb89491)
  // and the failing base (397f4466) touching the map's unmasked chrome —
  // lib/map-chips.js, lib/attribute-labels.js, lib/producer-filters.js and
  // components/FilterSheet.jsx. Its FilterSheet change reverted the MEH-1478
  // diet pill grid to full-width role="switch" rows so every diet row carries a
  // scope subtext — and on desktop the FilterSheet IS the unmasked left rail.
  // That also explains the asymmetry this comment block has recorded twice
  // before: desktop fails, mobile passes, because on mobile the FilterSheet is
  // a closed bottom sheet. Correct action is a scoped regen, route = "map";
  // there is nothing to fix in the product.
  test("map", async ({ page }) => {
    test.setTimeout(90_000);
    await preparePage(page);

    // ── MEH-1591: data mock (MEH-417 no-mocks EXCEPTION, e2e/visual/** only) ──
    // Same carve-out the producer-detail shot uses (frontend/e2e/CLAUDE.md
    // "No mocks" → MEH-1497 §2.4): the subject here is layout/pixels, the
    // producer + category data is noise. DO NOT copy into e2e/flows/.
    // Registered BEFORE goto so the mount fetches are intercepted:
    // useProducersFeed.js:65 fires loadProducers() (no params → bare
    // /api/producers) and :64 fires /api/categories.
    // NOTE: the rail and chip row stay UNMASKED on purpose — masking them would
    // hide real layout regressions, which is exactly what this baseline is for.
    // Mocking the data keeps the pixels stable without blinding the shot.
    await page.route(PRODUCERS_COLLECTION_RE, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: MAP_PRODUCERS_FIXTURE,
      });
    });
    await page.route(CATEGORIES_RE, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: MAP_CATEGORIES_FIXTURE,
      });
    });

    await page.goto("/map");
    // MEH-549 pattern (flow 05): __MAP_CENTER__ is race-free across the two
    // MapPane instances; .leaflet-container:visible is not.
    await page.waitForFunction(
      () =>
        (window as unknown as { __MAP_CENTER__?: [number, number] })
          .__MAP_CENTER__ !== undefined,
      { timeout: 45_000 }
    );
    await settle(page);

    // MEH-1591 guard — the fixture must actually REACH the rail. The feed parses
    // the response through ProducersResponseSchema (lib/schemas.js:104) and a
    // malformed payload degrades to an empty list + toast (useProducersFeed.js:36-40)
    // rather than throwing. That failure mode is invisible to VRT: an empty rail
    // is perfectly *stable*, so the baseline would lock in a blank column and the
    // suite would stay green while testing nothing.
    //
    // Two assertions, because count alone is not enough:
    //   1. at least one card per fixture row — kills the empty/short-rail case;
    //   2. a fixture-specific NAME is rendered — proves the pixels came from the
    //      fixture and not from a live backend response that happened to be
    //      non-empty (a count-only check would pass on live data too).
    // NOT an exact-equality count: `cardList` is ONE element rendered in BOTH
    // shells — the desktop grid (MapClient.jsx:457 `hidden lg:grid`) and the
    // mobile sheet (:534 `lg:hidden`) — so every producer yields 2 DOM nodes on
    // both projects, with CSS (not the DOM) hiding the irrelevant shell. Asserting
    // `=== fixture.length` fails with "Received: 12" for 6 rows; asserting `>=`
    // keeps the empty-rail guarantee without hard-coding that ×2 detail.
    const fixtureRows = JSON.parse(MAP_PRODUCERS_FIXTURE) as { name: string }[];
    const cardCount = await page.getByTestId("map-card").count();
    expect(cardCount).toBeGreaterThanOrEqual(fixtureRows.length);
    await expect(page.getByText(fixtureRows[0].name).first()).toHaveCount(1);

    await expect(page).toHaveScreenshot("map.png", {
      ...SHOT,
      // Tiles + markers are live; chrome (header, filters, controls) is not.
      // MEH-1591: the rail + chip row are no longer live — they render from the
      // fixtures mocked above — so they stay unmasked and under test.
      mask: [page.locator(".leaflet-container")],
    });
  });

  // MEH-3080 (22/12): the header's search box, the filter bar, the city tag and
  // the count line of the two list pages, and the cart. The first two changed
  // shape in one week on some pages and not on others, and no frame held them.
  // Data: lists-shots.ts (the MEH-417 exception for e2e/visual, as above).
  test("businesses list", async ({ page }) => {
    await preparePage(page);
    await stubProducersList(page, MAP_PRODUCERS_FIXTURE);
    await page.goto(`/producers?city=${encodeURIComponent(LIST_CITY)}`);
    const rows = JSON.parse(MAP_PRODUCERS_FIXTURE) as { name: string; images: string[] }[];
    await expect(page.getByTestId("producers-grid").getByTestId("producer-card")).toHaveCount(rows.length, { timeout: 20_000 });
    await expectStubbed(page, [rows[0].name]);
    const photos = page.getByTestId("producers-grid").locator('img[src*="/_next/image"]');
    await expect(photos).toHaveCount(rows.filter((r) => r.images.length > 0).length);
    await expect.poll(() => photos.evaluateAll((imgs) => imgs.every((i) => i instanceof HTMLImageElement && i.naturalWidth > 0))).toBe(true);
    await settle(page);
    await expect(page).toHaveScreenshot("producers-list.png", {
      ...SHOT,
      // The categories come from the live catalog. From 100 businesses on it
      // also adds the «התאמה אישית» chip (lib/personal-match.js): regenerate then.
      mask: [page.getByTestId("producers-category-row")],
    });
  });

  test("events list", async ({ page }) => {
    await preparePage(page);
    await stubEventsList(page);
    await page.goto(`/events?city=${encodeURIComponent(LIST_CITY)}`);
    await expectStubbed(page, ["שוק איכרים של ערב", "סדנת לחם מחמצת"]);
    await settle(page);
    await expect(page).toHaveScreenshot("events-list.png", SHOT);
  });

  test("cart with one business", async ({ page }) => {
    await preparePage(page);
    await stubCart(page, PRODUCER_FIXTURE, new Date(VRT_FIXED_TIME));
    await page.goto("/cart");
    await expect(page.getByTestId("cart-business")).toHaveCount(1);
    await expect(page.getByTestId("cart-total")).toContainText("82");
    await expectStubbed(page, ["מאפיית שדה הזהב", "לחם מחמצת", "לחמניות שיפון"]);
    // Both need the business read, which can answer after the products.
    await expect(page.getByTestId("cart-business-link")).toBeVisible();
    await expect(page.getByTestId("cart-continue")).toBeVisible();
    await settle(page);
    await expect(page).toHaveScreenshot("cart.png", SHOT);
  });

  // MEH-1146: the producer detail page IA was rebuilt across PRs #1670/#1673/#1676
  // (editorial contact card, two-tier header, section reorder, discovery loop).
  // This touch re-triggers vrt-update.yml so the producer-detail-*-linux.png
  // baselines are regenerated on-runner against the final design.
  // MEH-1197 follow-up (2026-07-13): the /producers visual language changed again
  // after the 13:37 baseline — MEH-1186 (#1732, one visual language per behavior)
  // and MEH-1173 (#1727) — red-lining producer-detail-mobile against a now-stale
  // snapshot. This touch re-triggers vrt-update.yml to refresh the baselines.
  // MEH-991 regen (2026-07-20): Quiet Direction v3 (MEH-1334, #1936) redesigned
  // the page — both producer-detail baselines are stale by design. Re-trigger.
  // MEH-1336 follow-up (2026-07-20, same day): SHOW_VERIFICATION flipped on in
  // #1982 and exposed the new /about verification section — about-{desktop,mobile}
  // baselines stale (rule 2b miss: should have shipped in #1982). Re-trigger.
  // MEH-1369 (2026-07-21): the producer-detail regen kept red-lining on the nav
  // step, not on a stale pixel diff. Root cause is a stale TEST, not a product
  // regression — #1936 (Quiet Direction v3) redesigned /producer/[id] but left
  // ProducerCard.jsx / ProducersClient.jsx / the /producers route untouched, and
  // the card still exposes real <a href> image + name links. The step clicked the
  // <article> WRAPPER, whose navigation routes through a React onClick
  // (handleRootClick → router.push) that needs hydration; `h-full` grid stretch
  // can also place the wrapper's geometric center in non-anchor padding — the
  // "/producer nav flake" noted above (MEH-1295). Fixed by clicking the inner
  // anchor. This touch also re-fires vrt-update to refresh the stale baselines.
  // MEH-1411 (2026-07-21): producer-detail header polish — the orphan "שמירה"
  // actions row lost its full-width hairline and tightened its top margin
  // (ProducerHeader.jsx), the "חדש" fallback became a small neutral pill, and the
  // mobile StickyContactBar CTA gained the WhatsApp icon. The producer-detail
  // (mobile especially) baseline shifts by design; this touch re-fires
  // vrt-update.yml so producer-detail-{desktop,mobile}-linux regenerate on-runner.
  // Review follow-up: the pill was recolored green→neutral (one-green-per-page);
  // it only renders for reviews_count=0 so it does not change this baseline (the
  // baseline producer has reviews), but this re-touch re-fires vrt-update on the
  // neutral-pill commit so the fresh baseline comes from the final code.
  // MEH-1440 (2026-07-22): both producer-detail baselines red-line on clean
  // staging (desktop ratio 0.21, mobile 0.17, run 29897314926). Desktop was
  // last regenerated by the MEH-1369 flow (#2000) — the MEH-1411 (#2015)
  // header polish committed only the fresh MOBILE png; and the 2026-07-21
  // staging producer_locations re-seed changed which producer the shot lands
  // on (the spec clicks the first /producers card), shifting the unmasked
  // live regions (description, trust strip, products) on BOTH viewports.
  // Classified deferred-regen + staging-data drift per the header note
  // ("staging-data drift ... is refreshed the same way"), pending the
  // old-vs-new baseline diff review on the bot commit. This touch re-fires
  // vrt-update.yml to regenerate producer-detail-{desktop,mobile}-linux.
  // MEH-1497 (2026-07-23): APPROACH CHANGE — the shot no longer renders from
  // whichever business was approved most recently on live staging (the
  // /producers sort is created_at DESC, so the first card, and thus this
  // baseline, drifted on every new approval — ticket §2.1). The producer-detail
  // API call is intercepted with page.route() and fulfilled from a fixed
  // fixture, so a newly approved business can no longer move this baseline.
  // PIN-to-seed and masking were both investigated and rejected (§2.2/§2.3).
  // Mechanism note (resolved from the app, see the in-test file:line trail):
  // the shot must land on the /producer/[id] route (client-fetches → mockable),
  // reached with a REAL borrowed id because middleware.js existence-checks the
  // id against the backend; the /[slug] route SSR-seeds the producer and can't
  // be mocked. The borrowed id only unlocks the page — the pixels are the
  // fixture's.
  // MEH-2168 re-freeze (2026-09-05, vrt-update run 33964228357 on
  // feature/meh-2168-vrt-refreeze): SEVEN baselines regenerated on-runner and
  // eye-reviewed frame by frame — login/register (desktop+mobile) +32px = one
  // new footer link «חוויות» in the גלו column (desktop header also gains the
  // nav item); about-mobile +32px = the same footer link, and the scroll-reveal
  // sections now RENDER where the old frame was blank (MEH-1514 on mobile);
  // map (desktop+mobile) = the second chip row משלוח · איסוף עצמי · סינון
  // (pickup_points promoted to all surfaces) + «בתיאום אישי» on the cards.
  // 27/10/2026 («בתיאום אישי» research follow-up): map-desktop re-captured
  // (vrt-update run 40577844470) — the card tag now reads «בתיאום מראש»; the
  // change sat inside the 2% tolerance, so the old PNG was removed to force a
  // fresh frame, then read: only the five tag labels differ. map-mobile shows
  // no cards and was not regenerated.
  // TWO desktop frames were NOT regenerated because their gates fail before
  // the screenshot is taken, on staging as well: `about` desktop trips the
  // reveal-gate (one section stays at opacity < 1 after the full scroll pass —
  // MEH-1514 is not complete on desktop), and `producer detail` desktop trips
  // the copy-gate on `producer.detail.tabs.about` — the tab row is hidden at
  // 1440 since MEH-1390 (4 tabs -> 2), so expecting its copy VISIBLE on
  // desktop is a spec expectation that no longer matches the page. Both are
  // recorded here and on MEH-2168, deliberately not fixed in a baseline PR.
  // MEH-1514 (2026-10-22): the `about` desktop half is resolved — the
  // reveal-gate now skips viewport-pinned (`position: fixed`) elements, and
  // vrt-update run 39774196249 regenerated about-desktop with every section
  // rendered. The `producer detail` desktop copy-gate note above still stands.
  test("producer detail", async ({ page, baseURL }, testInfo) => {
    await preparePage(page);

    // The fixture gallery uses CSS-sized, masked image cells. Freeze only
    // its three optimizer responses: a 500 otherwise replaces an img with
    // an unmasked fallback. Leave the browser CDN cache and all other routes alone.
    if (!baseURL) throw new Error("producer detail visual fixture needs a baseURL");
    const fixtureOrigin = new URL(baseURL).origin;
    const fixtureImages = (JSON.parse(PRODUCER_FIXTURE) as { images: string[] }).images;
    const fixtureSources = new Set(fixtureImages.flatMap((source) => [
      source,
      source.replace("/upload/", "/upload/f_auto,q_auto,c_limit,w_1200/"),
    ]));
    await page.route(
      (url) => {
        if (url.origin !== fixtureOrigin || url.pathname !== "/_next/image") return false;
        const sources = url.searchParams.getAll("url");
        return sources.length === 1 && fixtureSources.has(sources[0]);
      },
      async (route) => {
        const request = route.request();
        if (request.method() !== "GET" || request.resourceType() !== "image") {
          await route.fallback();
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="100%" height="100%" fill="#ddd"/></svg>',
        });
      },
    );

    // ── MEH-417 no-mocks EXCEPTION — scoped to VRT specs only (ticket §2.4) ──
    // frontend/e2e/CLAUDE.md:25 forbids mocks ("mocks hid real backend bugs for
    // 8 CI cycles"). This spec is a DELIBERATE, NARROW exception: the subject
    // under test here is layout/pixels, and the producer data is noise. The
    // exception is bounded to e2e/visual/** — the functional specs under
    // e2e/flows/ stay unmocked and keep catching real backend contract breaks.
    // DO NOT copy this pattern into e2e/flows/ — that reintroduces MEH-417.
    // If e2e/CLAUDE.md's no-mocks policy is ever updated, record this exception
    // there too (ticket §2.4).
    //
    // Fulfil the producer-detail API call from the fixed fixture so the shot no
    // longer renders whichever business was approved most recently on live
    // staging (ticket §2.1). Registered BEFORE any navigation so the first
    // request is intercepted (acceptance criterion).
    await page.route(PRODUCER_DETAIL_RE, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: PRODUCER_FIXTURE,
      });
    });

    // Borrow ANY real producer id from the live listing. This is NOT a demo /
    // seed dependency (ticket §2.3): any producer works, and the id is used
    // ONLY to satisfy two backend gates on the way to the page — the rendered
    // content is always the fixture, so a newly approved business can't move
    // this baseline. `page.request` bypasses page.route (separate context), so
    // this call hits live staging, not the mock. Same graceful skip-on-empty as
    // the pre-1497 spec (an empty staging DB is a data problem, not a
    // regression).
    const listRes = await page.request.get("/api/producers", {
      params: { limit: 1 },
    });
    const list = listRes.ok() ? await listRes.json().catch(() => []) : [];
    const borrowedId = Array.isArray(list) && list[0]?.id;
    if (!borrowedId) {
      test.skip(true, "No producer on staging to borrow an id from");
      return;
    }

    // Navigate to the /producer/[id] route with the borrowed real id — NOT via
    // a /producers card and NOT to /[slug]. Two reasons this exact path is
    // required (both resolved from the app, not guessed):
    //   1. middleware.js:67-71 rewrites /producer/{id} to a real 404 unless the
    //      backend confirms the id exists (fails OPEN only on a thrown error,
    //      not on a 404 response) — so a synthetic id can't reach the page.
    //      The borrowed real id passes this edge check.
    //   2. The /[slug] route SSR-seeds initialProducer
    //      (app/[locale]/[slug]/page.js:96), which short-circuits the client
    //      fetch (useProducerData.js:33 `if (initialProducer) return`) — the
    //      mock could never intercept it. The /producer/[id] route renders
    //      <ProducerDetail/> with no initialProducer (producer/[id]/page.js:73),
    //      so it CLIENT-fetches /api/producers/{id} (useProducerData.js:32-40),
    //      which the mock above fulfils with the fixture.
    //   3. MEH-3708: a business with a slug now 308s from /producer/{id} to
    //      /{slug} (case 2's SSR-seeded page). ?preview=1 keeps the id page
    //      (middleware.js, lib/owner-preview.js).
    await page.goto(`/producer/${borrowedId}?preview=1`);
    await expect(page.locator("main h1").first()).toBeVisible({ timeout: 20_000 });
    await settle(page);
    // MEH-1765 — the tab row is the surface that escaped in MEH-1390 (4 tabs ->
    // 2, ~3,100 px, VRT green and a scoped regen reporting "baselines
    // unchanged"). `tabs.about` is the one tab this fixture always renders, so
    // it is the only unconditional anchor here; the conditional
    // products/delivery tabs are absent by construction on this payload and
    // asserting them would be a check that cannot fail.
    //
    // MEH-2168 (ruling 06/09, drain כט'): the tab row is hidden at 1440 since
    // MEH-1390 (4 tabs -> 2, deliberate), so this copy CANNOT be in the desktop
    // frame — asserting it there was a spec expectation that no longer matched
    // the page, and it kept the desktop shot from ever being taken. Gate on the
    // static project name, never on the element's own count (testing.md — a
    // guard must not consult its subject): mobile still asserts the tab copy,
    // desktop asserts the h1 above and takes the frame.
    if (testInfo.project.name !== "desktop") {
      await expectCopy(page, "producer.detail.tabs.about");
    }
    await expect(page).toHaveScreenshot("producer-detail.png", {
      ...SHOT,
      // With the fixture, the name, one-liner, meta line and gallery grid
      // geometry are all deterministic, so the former h1 / #reviews masks are
      // dropped (the shot now verifies that header layout — the actual drift
      // per §2.2). Only genuinely external assets stay masked: the Cloudinary
      // photos (pixel bytes vary; the gallery *grid* geometry is locked by the
      // fixed 3-image count, ImageGallery.jsx:179) and any Leaflet tiles.
      mask: externalPixels(page),
    });
  });

  // MEH-1552: edge-state coverage for producer-detail — the states the
  // 4-channel "producer detail" baseline above can't see (MEH-1551's bug was
  // invisible to VRT because the fixture is the ideal case). Same MEH-1497
  // mechanics exactly: borrow a real id ONLY to clear middleware.js:67-71,
  // fulfil the detail call from a fixture (so the pixels are the fixture's),
  // viewport-only, same masks. DO NOT generate these baselines locally (font
  // drift) — vrt-update.yml regenerates them on the runner; they will fail
  // until it does, which is expected.

  // Minimal producer (phone-only, no images, no reviews) on BOTH projects —
  // the degenerate ContactCard layout: a single labeled channel row, not the
  // 3-6 circle row.
  test("producer-detail-minimal", async ({ page }) => {
    await preparePage(page);
    await page.route(PRODUCER_DETAIL_RE, async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: MINIMAL_FIXTURE });
    });
    const listRes = await page.request.get("/api/producers", { params: { limit: 1 } });
    const list = listRes.ok() ? await listRes.json().catch(() => []) : [];
    const borrowedId = Array.isArray(list) && list[0]?.id;
    if (!borrowedId) {
      test.skip(true, "No producer on staging to borrow an id from");
      return;
    }
    await page.goto(`/producer/${borrowedId}?preview=1`);
    await expect(page.locator("main h1").first()).toBeVisible({ timeout: 20_000 });
    await settle(page);
    await expect(page).toHaveScreenshot("producer-detail-minimal.png", {
      ...SHOT,
      mask: externalPixels(page),
    });
  });

  // Desktop-only. On the minimal producer the phone is the sole channel, so it
  // renders as the single row (MEH-1551). MEH-2775: that row now SHOWS the
  // number (no reveal click), as an unboxed line under a hairline — this shot
  // pins it. The reveal itself is still covered by the two-channel shot below.
  test("producer-detail-phone-single", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "sidebar contact card is desktop-only (>=1024px)");
    await preparePage(page);
    await page.route(PRODUCER_DETAIL_RE, async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: MINIMAL_FIXTURE });
    });
    const listRes = await page.request.get("/api/producers", { params: { limit: 1 } });
    const list = listRes.ok() ? await listRes.json().catch(() => []) : [];
    const borrowedId = Array.isArray(list) && list[0]?.id;
    if (!borrowedId) {
      test.skip(true, "No producer on staging to borrow an id from");
      return;
    }
    await page.goto(`/producer/${borrowedId}?preview=1`);
    await expect(page.locator("main h1").first()).toBeVisible({ timeout: 20_000 });
    // The visible ContactCard is the desktop sidebar instance (the inline card
    // is hidden at this width). Its sole row must carry digits, not a label.
    await expect(page.locator('[data-testid="contact-single-row"]:visible').first()).toHaveText(/\d{6,}/);
    await settle(page);
    await expect(page).toHaveScreenshot("producer-detail-phone-single.png", {
      ...SHOT,
      mask: externalPixels(page),
    });
  });

  // Desktop-only, MEH-1583: the missing matrix cell — (many x open). Two
  // channels, phone revealed: the phone leaves the icon row and its number
  // takes a full-width row, so the card must show ONE geometry, never a wide
  // pill parked beside a 44px circle.
  test("producer-detail-two-channel-revealed", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "phone reveal is desktop-only (>=1024px)");
    await preparePage(page);
    await page.route(PRODUCER_DETAIL_RE, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: TWO_CHANNEL_FIXTURE,
      });
    });
    const listRes = await page.request.get("/api/producers", { params: { limit: 1 } });
    const list = listRes.ok() ? await listRes.json().catch(() => []) : [];
    const borrowedId = Array.isArray(list) && list[0]?.id;
    if (!borrowedId) {
      test.skip(true, "No producer on staging to borrow an id from");
      return;
    }
    await page.goto(`/producer/${borrowedId}?preview=1`);
    await expect(page.locator("main h1").first()).toBeVisible({ timeout: 20_000 });
    // Two channels => circles, so the phone is reached by its own channel
    // testid; the single-row testid only exists at exactly one channel.
    await page.locator('[data-testid="contact-channel-phone"]:visible').first().click();
    await page.locator('[data-testid="revealed-phone"]:visible').first().waitFor({ timeout: 5_000 });
    await settle(page);
    await expect(page).toHaveScreenshot("producer-detail-two-channel-revealed.png", {
      ...SHOT,
      mask: externalPixels(page),
    });
  });

  // Mobile-only: the full fixture, with the first ready-made-question
  // disclosure (WhatsAppQuestionChips) expanded — an interaction state that
  // never had a baseline.
  test("producer-detail-disclosure-open", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "disclosure shot is mobile-only");
    await preparePage(page);
    await page.route(PRODUCER_DETAIL_RE, async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: PRODUCER_FIXTURE });
    });
    const listRes = await page.request.get("/api/producers", { params: { limit: 1 } });
    const list = listRes.ok() ? await listRes.json().catch(() => []) : [];
    const borrowedId = Array.isArray(list) && list[0]?.id;
    if (!borrowedId) {
      test.skip(true, "No producer on staging to borrow an id from");
      return;
    }
    await page.goto(`/producer/${borrowedId}?preview=1`);
    await expect(page.locator("main h1").first()).toBeVisible({ timeout: 20_000 });
    // MEH-3460 (20/11): «שאלות נפוצות» is its own section lower on the page,
    // not in the contact card. An ELEMENT shot of that section: a viewport shot
    // after scrollIntoViewIfNeeded landed at a different offset run to run (CI
    // 20/11: 0.23 then 0.31 of the frame differed on the retry), because the
    // sections above it settle at different heights.
    // MEH-3666: the fixture has one in-page answer (pickup only), and a lone
    // answer starts open, so no click: a click would close it.
    await expect(page.locator('details[data-testid="quick-answer"]:visible').first()).toHaveAttribute("open", "");
    const answer = page.locator('[data-testid="quick-answer-content"]:visible').first();
    await answer.waitFor({ timeout: 5_000 });
    await settle(page);
    await expectElementShot(page.locator("#section-faq"), "producer-detail-disclosure-open.png", { ...SHOT });
  });

  // MEH-2803 — ELEMENT shots of the «שעות» section, desktop + mobile, both
  // states (two labelled sets / one merged set), disclosures closed. Named
  // "producer-detail-hours-*" so vrt-regen:producer-detail (--grep
  // producer.detail) reaches them. The OpeningHours «היום» row reads the frozen
  // VRT clock (Wed), so it is deterministic. Existing producer shots untouched.
  // Design pass 09/12: two sets that differ render as ONE table
  // (`hours-table`), so the "different" shot waits for the table.
  for (const [name, fixture, ready] of [
    ["producer-detail-hours-different", PRODUCER_HOURS_DIFFERENT_FIXTURE, '[data-testid="hours-table"]'],
    ["producer-detail-hours-identical", PRODUCER_HOURS_IDENTICAL_FIXTURE, '[data-testid="hours-set"]'],
  ] as const) {
    test(name, async ({ page }) => {
      await preparePage(page);
      await page.route(PRODUCER_DETAIL_RE, async (route) => {
        await route.fulfill({ status: 200, contentType: "application/json", body: fixture });
      });
      const listRes = await page.request.get("/api/producers", { params: { limit: 1 } });
      const list = listRes.ok() ? await listRes.json().catch(() => []) : [];
      const borrowedId = Array.isArray(list) && list[0]?.id;
      if (!borrowedId) {
        test.skip(true, "No producer on staging to borrow an id from");
        return;
      }
      await page.goto(`/producer/${borrowedId}?preview=1`);
      const hours = page.locator('[data-testid="producer-hours"]');
      // The fixture reaches the page through the CLIENT re-fetch, so wait for
      // the section to show the fixture's layout, not merely to exist.
      await expect(hours.locator(ready)).toHaveCount(1, { timeout: 20_000 });
      await openInfoRow(page, "hours");
      await hours.scrollIntoViewIfNeeded();
      await settle(page);
      // Same reason as "home upcoming events": hide fixed/sticky chrome (header,
      // section nav, StickyContactBar, BottomNav) that would paint over the element.
      await page.evaluate(() => {
        for (const el of Array.from(document.querySelectorAll("body *"))) {
          const pos = getComputedStyle(el).position;
          if (pos === "fixed" || pos === "sticky") el.setAttribute("data-vrt-hide", "");
        }
      });
      await page.addStyleTag({ content: "[data-vrt-hide]{opacity:0 !important}" });
      await expectElementShot(hours, `${name}.png`, SHOT);
    });
  }

  // MEH-1112: /about polish (pull-quote column narrowed, testimonials section
  // render-gated off, close-band CTA hierarchy, contact email fallback line)
  // is an intentional visual change — this touch re-rides vrt-update.yml so the
  // about-{desktop,mobile}-linux baselines regenerate on the runner (MEH-991 flow).
  // MEH-1113: the contact form gains a "נושא הפנייה" topic select above the
  // message field — another intentional /about visual change, so the baselines
  // regenerate again on this branch via the same vrt-update re-ride.
  // 15/11/2026 (merge trains 15+16): the footer's business group gained two
  // rows (guides, MEH-3265; price list, MEH-3219), so the about / login /
  // register desktop baselines were regenerated at e7b31e13e and each PNG read.
  test("about", async ({ page }) => {
    await preparePage(page);
    await page.goto("/about");
    await expect(page.locator("h1").first()).toBeVisible({ timeout: 20_000 });
    await settle(page);
    // MEH-1765 — /about is a fullPage shot, so its copy has the LARGEST pixel
    // budget of any route here and is the easiest place for a rewrite to hide.
    await expectCopy(page, "about.consumer.hero.heading");
    await expectCopy(page, "about.consumer.hero.subheading");
    // MEH-1514 — resolve every scroll-revealed section BEFORE the fullPage shot,
    // or the baseline is a transparent page (see revealScrollSections).
    await revealScrollSections(page);
    await expect(page).toHaveScreenshot("about.png", {
      ...SHOT,
      fullPage: true,
      // Cloudinary portrait — external asset, not layout.
      mask: [page.locator("main img")],
    });
  });

  test("login", async ({ page }) => {
    await preparePage(page);
    await page.goto("/login");
    await expect(page.locator("form").first()).toBeVisible({
      timeout: 20_000,
    });
    await settle(page, { supplyLinks: false });
    await expect(page).toHaveScreenshot("login.png", {
      ...SHOT,
      fullPage: true,
    });
  });

  // MEH-2927 (11/11): this baseline was regenerated after the BottomNav was
  // gated off /register*. The PREVIOUS one (393x1807) had the nav pill sitting
  // directly on top of the «הצטרפו» submit button — a frozen picture of the
  // bug B3c reported, which is the MEH-1552 shape testing.md warns about.
  // The replacement (393x1747, -60px: the no-pill clearance is 12px where the
  // pill's was 72px) was opened and reviewed by eye before merge, not taken on
  // the bot's word: the pill is absent and the submit button is unobstructed.
  // MEH-3351 (18/11): regenerated again after the consent line was reworded
  // («גיל 18 ומעלה, והסכמה»). The change sat inside the 2% tolerance, so the
  // old PNGs were deleted first to force a fresh write; both new ones (393x1787,
  // 1440x1781) were opened and read: they show the new line, layout unchanged.
  // MEH-3690 (24/11): login + register regenerated after Google's iframe button
  // was replaced by our own «להמשיך עם Google». Old PNGs deleted first (the
  // desktop change sat inside the 2% tolerance). The new four were opened and
  // read (login 393x1714 / 1440x1781, register 393x1791 / 1440x1781): our
  // button with the full-colour G and the approved label, layout unchanged.
  test("register", async ({ page }) => {
    await preparePage(page);
    await page.goto("/register");
    await expect(page.locator("form").first()).toBeVisible({
      timeout: 20_000,
    });
    await settle(page);
    await expect(page).toHaveScreenshot("register.png", {
      ...SHOT,
      fullPage: true,
    });
  });
});
