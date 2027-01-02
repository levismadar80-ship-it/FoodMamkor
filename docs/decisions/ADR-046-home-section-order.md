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
| 1 | Sticky header: search, account; on list pages also the location and the filters | site layout | NN/g: a sticky header holds only what people use again and again, as low as possible, with a small logo or none. In delivery apps (Wolt, DoorDash, Uber Eats) the address is the first line of the screen, because every result depends on it. |
| 2 | Short hero: title and one value sentence | `HomeHero` | Explain what a visitor can order without repeating the destination or occupying more of the first screen. |
| 3 | Location and filters | `HomeHero>DiscoverySearchBar` | One bar at every width: city, search, filters, in that order (Sapir 22/12/2026; Airbnb and Wolt keep place and search in one bar). Until then desktop had the city and the filters in a second row under the photos, away from the search. City and delivery share a dialog, other filters have their own panel. While no place is chosen, the bar says «בחרו עיר»; the city of an earlier visit is the first choice in the window it opens (Sapir 28/12/2026; from 23/12 the bar itself offered it, «חיפה?»). The bar docks in the header on scroll. Compact categories only take over after the photos scroll out of view and offset against the measured controls. |
| 4 | Photo categories and results, with «עכשיו בעונה» as one sideways row after the first eight businesses | `HomeProducersGrid>HomeCategoryGrid` · `HomeProducersGrid>HomeSeasonalNow` | The photo tiles scroll away; once they do, a compact category row stands under the header at every width (Sapir 26/12/2026: «למה בגלילה במחשב הקטגוריות לא נצמדו?»; until then only phones had it). On phones the map is a tab of the bottom bar and the button in the line above the list (Sapir 28/12/2026); an inline map entry returns for specific results. Desktop retains the inline entry. The map link preserves the filters the map supports. The season row (Sapir 28/12/2026) stands inside the list, where it gets seen: at the bottom of the page it was a second grid of seven that few visitors reached. Eight businesses first, because they are the point of the page and a computer shows four a row; Etsy, Wolt and Airbnb break their long lists with rows the same way, and one row is enough for 34 businesses. A filtered list, or one with fewer than eight businesses, is not cut in the middle: the row follows it. Fewer than three in season: no row. |
| 4a | «הפתיעו אותי», one line and a button that opens the swipe cards on `/surprise` | `HomeSurpriseEntry` | For someone who reached the end of the list and still does not know whom to buy from (Sapir 02/01/2027, the plan «הפתיעו אותי»; the button of 17/07 to 22/12/2026 stood at the same place). Right after the list, which it continues, and only a link: the cards and their photos load on their own page, so nothing here grows or moves. |
| 6a | Friday strip, Thursday 18:00 to Friday 14:00 only | `FridayDeliveryStrip` · `FridayStripSkeleton` | Seasonal availability keeps its module without pushing the core location and discovery path down. |
| 6b | «יש לכם מוצרים בעגלה אצל…», only while this browser holds a cart that was not sent, guests too | `HomeOpenCart` | The nearest thing to a finished order on the page, so it stands before «להזמין שוב» (Sapir 30/12/2026). One row for the cart changed last; /cart lists the rest. After the list, so the businesses stay on the first screen, and its room is held before the first paint. |
| 6c | «להזמין שוב», only for a signed-in buyer with a finished order | `HomeOrderAgainShelf` | A buyer who ordered before mostly came to order again (MEH-4697, Sapir 16/12; Instacart keeps «Buy it again» on its home page), so it stands before «מה קורה» (Sapir 28/12/2026). Everyone else sees nothing here. After the list, so its loading placeholder does not displace discovery on the first mobile screen (v1.5.47 staging review). |
| 6d | «מה קורה אצל בתי העסק»: events and experiences, group buys, surprise baskets | `HomeWhatsOn` | Right after the list, before the other shelves (Sapir 28/12/2026; above the map since 24/12, below it before): events and group buys have dates, and lower down few visitors reach them (NN/g: about 74% of viewing time is in the first two screens). Four businesses stand between it and the season row, so two rows never push the businesses down together. The Friday strip, which lives for a few hours, stays above it. It hides itself when nothing is open. |
| 6e | «המועדפים שלך», then «צפית לאחרונה» (three or more views; with one or two nothing is shown: a lone card looked empty, and a small row under the search, tried on 22/12, was not clear to Sapir), only when there are items | `HomeFavoritesStrip` · `HomeRecentlyViewed` | Returning visitors can still resume browsing, but a personal shelf or its loading placeholders must not displace categories and discovery on the first mobile screen (v1.5.47 staging review). |
| 7 | Secondary content: rescue bags, «הכירו את…», map, the holiday, the season's recipes, review nudge, join call | `RescueHomeModule` · `HomeFeaturedForPlace` · `HomepageMiniMapLazy` · `HomeHolidayShelf` · `HomeSeasonalRecipes` · `HomeReviewNudge` · `HomeCTA` | After the list, so it never pushes the businesses off the first screen. The map stands between «הכירו את…» and the green join call (Sapir 29/12/2026): with nothing between them a bare cream strip showed. Both were green bands then; since 30/12/2026 «הכירו את…» is a photo with a sand panel, and the join call is the page's one green band. Each block hides itself when empty. |
| 8 | Footer | site layout | Links only, grouped by audience, no slogans (Etsy, Airbnb). |

Public routes share the same compact mobile header. On the home and map discovery surfaces, the sticky header exposes the same two tools: search, with a short description of the active location in its label, and a separate filter icon. The page owns its filters; city and delivery appear first inside that route's filter panel, then the other controls. Categories remain an independent row. Since 26/12/2026 (Sapir: one component on every page) a tablet and a desktop show the same bar in the header of every list page and the map: city, search, filters. Until then each page drew its own city and filter buttons above the list.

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
