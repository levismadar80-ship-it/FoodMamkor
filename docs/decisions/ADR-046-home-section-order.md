# ADR-046: The home page section order, and the reason for each place

**Status:** Accepted
**Date:** 2026-12-12
**Deciders:** Sapir Levi (12/12/2026: «מאשרת תתקן את הכל», on the doc «מהמקור: סדר דף הבית ולמה כל דבר במקומו»; and «כן, להוסיף» to recording it here with a test)
**Source:** MEH-3080; the doc https://claude.ai/artifact/PcDnAPhZKxByMDR7DCZRh3; Sapir's staging review of release train 11 (#6412), 12/12/2026

## Context
Release train 11 moved home sections without Sapir's approval: the trust line «בלי מתווך באמצע…» went into the middle of the businesses grid, and the location buttons left the top of the screen for a row above the list (commit 74606339e). Nothing in the repo said why each section sat where it did, so an agent could move one and every check stayed green. Sapir asked for a root fix: every section has a stated reason for its place, taken from how the large sites do it.

## Decision
Every section answers one visitor question, in the order the visitor asks it: where am I and what is this, what did I already see, what is here, whom do I buy from. A section that answers no such question does not go on the page. The order is the same on phone and desktop, by DOM position (no CSS reorder, `VisualOrderGuard.test.js`).

| # | Section | In code | Why here |
|---|---|---|---|
| 1 | Sticky header: search, account; on home the search carries the location once the hero search has scrolled away | site layout | NN/g: a sticky header holds only what people use again and again, as low as possible, with a small logo or none. In delivery apps (Wolt, DoorDash, Uber Eats) the address is the first line of the screen, because every result depends on it. |
| 2 | Short hero: title, value line, one trust line («בלי מתווך באמצע…») | `HomeHero` | A new visitor has to understand the site in seconds. Trust works next to the promise it backs, not in the middle of a list. |
| 3 | Location («איפה אתם?», opening «קרוב אליי» / «משלוח ל…»), at the start of the hero's search, and carried up to the header with the search (Sapir 13/12) | `HomeHero>HomeLocationChip` | The filter that changes everything below it, so it comes before any list, at the top of the screen. The page asks for a location once. Inside the search, as Airbnb («Where») and Wolt (the address next to search) do: where and what are one question, and the pair stays on screen after a scroll. |
| 4 | «להזמין שוב», then «המועדפים שלך», then «צפית לאחרונה», only for visitors who have items | `HomeOrderAgainShelf` · `HomeFavoritesStrip` · `HomeRecentlyViewed` | Amazon («Keep shopping for») and Etsy («Jump back in») put the personal "continue" right after the opening, because a returning visitor wants to pick up where they stopped. «להזמין שוב» comes first (MEH-4697, Sapir 16/12): a buyer who ordered before mostly came to order again; Baymard saw a reorder shelf below the fold slow testers down, and Instacart keeps «Buy it again» on its home page. With no items the rows draw nothing and hold no space. |
| 4b | Friday strip, Thursday 18:00 to Friday 14:00 only | `FridayDeliveryStrip` · `FridayStripSkeleton` | Not in the doc; it keeps the place it has had since MEH-50. In those hours "who still delivers for Shabbat" is the most urgent list, so it comes just before the full one. |
| 5 | Category tiles with photos | `HomeProducersGrid>HomeCategoryGrid` | Baymard: visitors infer what a site sells from what is shown high on the home page, and a photo tile draws the eye. A tile opens the category page, which can be shared, returned to and indexed. |
| 6 | Local businesses with their filters | `HomeProducersGrid` | The heart of the page. The filters sit on the list because they change only it. |
| 7 | Secondary content: rescue bags, map, «הכירו את…», season, «מה קורה», review nudge, join call | `RescueHomeModule` · `HomepageMiniMapLazy` · `HomeFeaturedProducer` · `HomeHolidayShelf` · `HomeSeasonalRecipes` · `HomeWhatsOn` · `HomeReviewNudge` · `HomeCTA` | After the list, so it never pushes the businesses off the first screen. Each block hides itself when empty. |
| 8 | Footer | site layout | Links only, grouped by audience, no slogans (Etsy, Airbnb). |

Not sections (overlays, no place in the order): `LocationModal` · `HomeActiveOrderBar` · `BackToTop`. `HomeActiveOrderBar` (MEH-4697) is fixed to the bottom of the screen while an order is running, so it moves nothing in the order (Uber Eats and DoorDash keep a running order in view the same way).

## Consequences
**Positive:**
- Every section's place has a reason a reviewer can check, next to the code (`HomeClient.jsx` cites this table) and here.
- `HomeSectionOrderAdr.test.js` reads the «In code» column and fails when `HomeClient.jsx` renders the sections in another order, renders a component this table does not list, or when a nested entry (`Parent>Child`) is no longer inside its parent. Moving a section therefore starts with editing this ADR.
**Negative:**
- One more file to change when the page changes on purpose.
- The home trust band's business count line («32 בתי עסק שהצטרפו עד היום») is gone: the doc allows one trust line.
**Mitigations:**
- The test's failure message names this file and the row to edit.

## Alternatives considered
- Comments in the code only — rejected: train 11 shows comments are rewritten with the code they describe.
- Locking the order in a test with no written reasons — rejected: a test says what, not why, and the next agent would "fix" the test.
- Order decided by A/B tests, as large sites do — not available at this traffic; the industry sources above stand in for it.
