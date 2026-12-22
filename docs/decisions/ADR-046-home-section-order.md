# ADR-046: The home page section order, and the reason for each place

**Status:** Accepted
**Date:** 2026-12-12
**Deciders:** Sapir Levi (12/12/2026: «מאשרת תתקן את הכל», on the doc «מהמקור: סדר דף הבית ולמה כל דבר במקומו»; and «כן, להוסיף» to recording it here with a test)
**Source:** MEH-3080; the doc https://claude.ai/artifact/PcDnAPhZKxByMDR7DCZRh3; Sapir's staging review of release train 11 (#6412), 12/12/2026

## Context
Release train 11 moved home sections without Sapir's approval: the trust line «בלי מתווך באמצע…» went into the middle of the businesses grid, and the location buttons left the top of the screen for a row above the list (commit 74606339e). Nothing in the repo said why each section sat where it did, so an agent could move one and every check stayed green. Sapir asked for a root fix: every section has a stated reason for its place, taken from how the large sites do it.

## Decision
Every section answers one visitor question, in the order the visitor asks it: where am I and what is this, what is here, whom do I buy from, and what did I already see. A section that answers no such question does not go on the page. The order is the same on phone and desktop, by DOM position (no CSS reorder, `VisualOrderGuard.test.js`).

| # | Section | In code | Why here |
|---|---|---|---|
| 1 | Sticky header: search, account; on phones also the location | site layout | NN/g: a sticky header holds only what people use again and again, as low as possible, with a small logo or none. In delivery apps (Wolt, DoorDash, Uber Eats) the address is the first line of the screen, because every result depends on it. |
| 2 | Short hero: title and one value sentence | `HomeHero` | Explain what a visitor can order without repeating the destination or occupying more of the first screen. |
| 2b | «צפית לאחרונה» as a short row of links, only with one or two recent views | `HomeRecentRow` | Sapir 22/12 (MEH-3080): a lone card under a big heading after the businesses looked empty. Booking keeps «continue your search» as a small line under the search box; a 48px row does not push the businesses off the first phone screen the way the shelf did (v1.5.47 review). Three or more views stay the shelf in 6b. The stored count decides, so a pre-paint script reserves the row and nothing moves. |
| 3 | Location and filters | `HomeHero>DiscoverySearchBar` | One bar at every width: city, search, filters, in that order (Sapir 22/12/2026; Airbnb and Wolt keep place and search in one bar). Until then desktop had the city and the filters in a second row under the photos, away from the search. City and delivery share a dialog, other filters have their own panel. While no place is chosen, the bar offers the city of an earlier visit («חיפה?», Sapir 23/12/2026), and one tap applies it. The bar docks in the header on scroll. Compact categories only take over after the photos scroll out of view and offset against the measured controls. |
| 4 | Photo categories and results | `HomeProducersGrid>HomeCategoryGrid` | Categories and controls scroll normally; only the site header sticks. On phones the bottom navigation opens the unfiltered map; an inline map entry returns for specific results. Desktop retains the inline entry. The map link preserves the filters the map supports. |
| 6a | Friday strip, Thursday 18:00 to Friday 14:00 only | `FridayDeliveryStrip` · `FridayStripSkeleton` | Seasonal availability keeps its module without pushing the core location and discovery path down. |
| 6b | «להזמין שוב», then «המועדפים שלך», then «צפית לאחרונה» (three or more views; one or two are the row in 2b), only when there are items | `HomeOrderAgainShelf` · `HomeFavoritesStrip` · `HomeRecentlyViewed` | Returning visitors can still resume browsing, but a personal shelf or its loading placeholders must not displace categories and discovery on the first mobile screen (v1.5.47 staging review). «להזמין שוב» leads (MEH-4697, Sapir 16/12): a buyer who ordered before mostly came to order again (Instacart keeps «Buy it again» on its home page). |
| 7 | Secondary content: rescue bags, map, «הכירו את…», season, «מה קורה», review nudge, join call | `RescueHomeModule` · `HomepageMiniMapLazy` · `HomeFeaturedProducer` · `HomeHolidayShelf` · `HomeSeasonalRecipes` · `HomeWhatsOn` · `HomeReviewNudge` · `HomeCTA` | After the list, so it never pushes the businesses off the first screen. Each block hides itself when empty. |
| 8 | Footer | site layout | Links only, grouped by audience, no slogans (Etsy, Airbnb). |

Public routes share the same compact mobile header. On the home and map discovery surfaces, the sticky header exposes the same two tools: search, with a short description of the active location in its label, and a separate filter icon. The page owns its filters; city and delivery appear first inside that route's filter panel, then the other controls. Categories remain an independent row. Desktop search and navigation are unchanged.

The delivery panel keeps a city choice separate from a fresh “near me” fix. When no city is selected, retain four one-tap city shortcuts (including the saved city if distinct). GPS starts only on demand, stays in the current panel until resolved, and never replaces a city after cancellation. Permission denial or failure leaves the city field available. No cross-visit replay of near-me filtering.

Not sections (overlays, no place in the order): `LocationModal` · `HomeActiveOrderBar` · `BackToTop`. `HomeActiveOrderBar` (MEH-4697) is fixed to the bottom of the screen while an order is running, so it moves nothing in the order (Uber Eats and DoorDash keep a running order in view the same way).

## Consequences
**Positive:**
- Every section's place has a reason a reviewer can check, next to the code (`HomeClient.jsx` cites this table) and here.
- `HomeSectionOrderAdr.test.js` reads the «In code» column and fails when `HomeClient.jsx` renders the sections in another order, renders a component this table does not list, or when a nested entry (`Parent>Child`) is no longer inside its parent. Moving a section therefore starts with editing this ADR.
**Negative:**
- One more file to change when the page changes on purpose.
- The old trust-band join claim stays gone. A verified directory total may appear only in the existing join CTA; the unfiltered results toolbar omits its number to avoid repeating it.
**Mitigations:**
- The test's failure message names this file and the row to edit.

## Alternatives considered
- Comments in the code only — rejected: train 11 shows comments are rewritten with the code they describe.
- Locking the order in a test with no written reasons — rejected: a test says what, not why, and the next agent would "fix" the test.
- Order decided by A/B tests, as large sites do — not available at this traffic; the industry sources above stand in for it.
