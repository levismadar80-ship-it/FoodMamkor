# Release coverage matrix: Mehamakor

This is the execution map for the existing [manual checklist](../MANUAL_TESTING.md) and [risk tiers](manual-testing-tiers.md), not a claim that every combination was tested. Each result should name the commit, environment, engine/device, viewport, fixture/role, and trace or screenshot when available. Record **Pass**, **Fail**, **Blocked**, or **Not run** per scenario. Distinguish a loaded page from an exercised journey.

## Apply to every relevant surface

| Dimension | Minimum transitions and boundaries |
| --- | --- |
| Browser history | Direct link, open via in-app link, browser Back and Forward, repeated Back/Forward, reload then Back, iOS swipe Back. Check first frame and settled layout separately. |
| Scroll and navigation | At top, through sticky switch, at end of section, deep-linked to tab, and return after opening one/two nested pages. No jump, incorrect chrome, retained overlays, or unexpected scroll lock. |
| Data and network | Loading → ready, no results, one vs many, delayed and failed responses, stale cache or different data after reload, missing/broken image, optional fields absent, extreme strings and mixed direction, feature off/on. |
| Device and input | Chromium desktop/mobile, WebKit at 320/390 CSS px, physical iPhone Safari and in-app browser, portrait/landscape, software keyboard, safe areas, 200% text zoom, keyboard/visible focus, Hebrew RTL and English LTR. |
| Overlay and focus | Open → close → reopen; outside tap/backdrop if allowed, Escape, browser Back while open, focus return, internal vs page scroll, cookie banner or second overlay present. |
| Identity | Anonymous, returning signed-in customer, business owner, administrator, expired session, access denied. Use fixtures or sandbox accounts and no real transactions. |

## Priority journeys

| Priority | Journey | Pass conditions |
| --- | --- | --- |
| P0 | Home location entry | On a new visit location is optional and GPS is never requested on load. Town and fulfillment appear before search. Town + All searches local or delivers here; Delivery checks service to town; Pickup scopes pickup to town. Search and map carry that same scope; the advanced sheet does not duplicate location or fulfillment, and no-delivery state offers to check pickup without promising availability. |
| P0 | Home/catalog with search, filters, sort, load more → business → Back/Forward | URL and controls agree; preserve applied filters, selected sort, card and scroll; compact header correct on the first delivered frame; after the list ends its category strip unsticks. |
| P0 | Catalog ⇄ map, before and after changing the area | Shared filters and clear/remove state; same businesses for the same scope; area is an explicit map-only state; clean overlay closure; no leaked scroll lock. |
| P0 | Business detail / products / delivery / contacts | Deep-link and tab positions clear sticky chrome; search remains scoped; contacts and FAQ can be reopened and collapsed with the same focused trigger; photo actions stay visible and usable as a group or hidden and inert. |
| P0 | Mobile public headers across home, catalog, map, event/experience, group buys, rescue, about, login/register, join and recommend | One consistent shared header per surface; direct entry and browser history preserve the expected variant; no raw translation key, clipping or horizontal overflow. |
| P0 | Customer/owner/admin and purchase | Sign in and restore intended route, sign out/session expiry, approval→visibility, pickup/delivery boundaries and sold-out/error cases, cancellation/refund, payment failure/retry, no duplicate order or confirmation. Use only sandbox/test data. |
| P1 | Business cards, curated sections, recent and saved items | One shared save treatment and saved state; test photo/fallback and both states. Category/place and a useful short teaser must be legible on narrow cards. Long or repeated teasers use category/place instead of a fragment. Maintain divider alignment even when text wraps. |
| P1 | Events, experiences, group buys and rescue | Navigate from home to listing to detail and back. Exercise at least the second card separately, not only the first; assert the exact item, URL, viewport position and Back/Forward. Search is scoped, status/stock empty and active states work, and the group-buy explanation and event view switches are operable without hover. |
| P1 | Account and discovery peripheral actions | Favorites, share native/fallback, notification opt-in/off/denied, cookies, accessibility controls, map geolocation granted/denied, external destinations without contacting the business. |

## Preview run, 2026-12-14

- **Pass, WebKit with deterministic local catalog and no external writes:** 14 public entry surfaces at 320/390 CSS px: home; filtered directory; filtered map; business detail; events; experiences; group buys; rescue with its local flag enabled; about; login; register; business join; recommend; English directory. For the 13 non-home entries, an in-app logo navigation followed by browser Back also restored the entry route and rendered the expected shared chrome.
- **Pass, targeted WebKit:** scoped business search and a delivery tab deep enough to hit the sticky chrome; Back from business to the list with first-frame header checks; list ↔ map with committed filters and no stale open sheet; dark-photo and missing-photo save contrast; narrow home and catalog cards with intact teaser, category/place fallback and aligned separators; editing the public preview did not change catalog data.
- **Reproduced then passed locally:** the home mini-map link used to return 35 CSS px off the actual click position. After the link and canvas use the same navigation, the WebKit return from the text link was within 1 px and from the canvas within 0 px; all 33 fixture markers redrew, without a retained scroll lock. Repeat the trip with physical Safari before sign-off.
- **Pass, home location entry:** WebKit 320 and 390 CSS px verified town chooser and Pickup, a city-scoped backend request, no automatic GPS, no duplicated city/method in advanced filters, and no page-width overflow. URL tests also cover sharing the same scope through search and map.
- **Pass, deep business cards in the local fixture:** verified each side of the first and second rows, card 9, and card 15 after expanding from 12 to 24. All six restored the same card height, viewport position and 260 px search bar. This measures browser geometry, not physical iPhone frame pixels. The second experience returned HTTP 200 on the hosted preview; its complete history journey remains open after a local development chunk reload (not counted as pass).
- **Blocked/not run:** this environment could not launch Chromium. Physical iPhone and in-app Safari gestures, virtual keyboard and toolbar resizing are still unverified. Full account/workspace roles, order, payment, notification delivery and provider integration were not exercised in these public-facing runs. A local mocked/backend route is not proof that a real transaction works.

## How this runs continuously

1. Add a browser regression to the existing [Back/navigation spec](../../frontend/e2e/flows/58-back-keeps-the-list.spec.ts) or the relevant existing journey. The Back spec is already on the [blocking WebKit core list](../../frontend/e2e/webkit-core.txt). It measures first frames; its Chromium path additionally checks actual pixels. Add at least one deterministic fixture for each important new state, even when an additional broader test runs against seeded data.
2. For private repo PRs use the repo's existing `run-e2e` trigger; do not interpret an unlabeled, skipped, or pending job as a pass. Follow the existing release approval policy; this document does not change branch protections. Run through checkout, roles and real-device Safari before promotion when affected.
3. Keep screenshot checks for geometry and layering in addition to real click/scroll/navigation assertions. Look at the first failing frame or trace. Review deliberate baseline changes; do not auto-accept differences.

Methods: [ISTQB state transitions, equivalence classes, boundaries and decision tables](https://www.istqb.org/wp-content/uploads/2024/11/ISTQB_CTFL_Syllabus_v4.0.1.pdf#page=39), [WCAG reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow), [WAI disclosure](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/), and [Playwright visual comparisons](https://playwright.dev/docs/test-snapshots). For aligning a footer without separating the title and description see [MDN card layout](https://developer.mozilla.org/en-US/docs/Web/CSS/How_to/Layout_cookbook/Card). For text hierarchy see [SAP Fiori](https://www.sap.com/design-system/fiori-design-web/v1-139/foundations/interaction/wrapping-and-truncation) and [Carbon](https://www.carbondesignsystem.com/building-blocks/core/patterns/overflow-content).
