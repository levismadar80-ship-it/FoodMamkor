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
| P0 | Home/catalog with search, filters, sort, load more → business → Back/Forward | URL and controls agree; preserve applied filters, selected sort, card and scroll; compact header correct on the first delivered frame; after the list ends its category strip unsticks. |
| P0 | Catalog ⇄ map, before and after changing the area | Shared filters and clear/remove state; same businesses for the same scope; area is an explicit map-only state; clean overlay closure; no leaked scroll lock. |
| P0 | Business detail / products / delivery / contacts | Deep-link and tab positions clear sticky chrome; search remains scoped; contacts and FAQ can be reopened and collapsed with the same focused trigger; photo actions stay visible and usable as a group or hidden and inert. |
| P0 | Mobile public headers across home, catalog, map, event/experience, group buys, rescue, about, login/register, join and recommend | One consistent shared header per surface; direct entry and browser history preserve the expected variant; no raw translation key, clipping or horizontal overflow. |
| P0 | Customer/owner/admin and purchase | Sign in and restore intended route, sign out/session expiry, approval→visibility, pickup/delivery boundaries and sold-out/error cases, cancellation/refund, payment failure/retry, no duplicate order or confirmation. Use only sandbox/test data. |
| P1 | Business cards, curated sections, recent and saved items | One shared save treatment and saved state; test photo/fallback and both states. Category/place and a useful short teaser must be legible on narrow cards. Long or repeated teasers use category/place instead of a fragment. Maintain divider alignment even when text wraps. |
| P1 | Events, experiences, group buys and rescue | Navigate from home to listing to detail and back. Search is scoped, status/stock empty and active states work, and the group-buy explanation and event view switches are operable without hover. |
| P1 | Account and discovery peripheral actions | Favorites, share native/fallback, notification opt-in/off/denied, cookies, accessibility controls, map geolocation granted/denied, external destinations without contacting the business. |

## How this runs continuously

1. Add a browser regression to the existing [Back/navigation spec](../../frontend/e2e/flows/58-back-keeps-the-list.spec.ts) or the relevant existing journey. The Back spec is already on the [blocking WebKit core list](../../frontend/e2e/webkit-core.txt). It measures first frames; its Chromium path additionally checks actual pixels. Add at least one deterministic fixture for each important new state, even when an additional broader test runs against seeded data.
2. For private repo PRs use the repo's existing `run-e2e` trigger; do not interpret an unlabeled, skipped, or pending job as a pass. Follow the existing release approval policy; this document does not change branch protections. Run through checkout, roles and real-device Safari before promotion when affected.
3. Keep screenshot checks for geometry and layering in addition to real click/scroll/navigation assertions. Look at the first failing frame or trace. Review deliberate baseline changes; do not auto-accept differences.

Methods: [ISTQB state transitions, equivalence classes, boundaries and decision tables](https://www.istqb.org/wp-content/uploads/2024/11/ISTQB_CTFL_Syllabus_v4.0.1.pdf#page=39), [WCAG reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow), [WAI disclosure](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/), and [Playwright visual comparisons](https://playwright.dev/docs/test-snapshots). For text hierarchy see [SAP Fiori](https://www.sap.com/design-system/fiori-design-web/v1-139/foundations/interaction/wrapping-and-truncation) and [Carbon](https://www.carbondesignsystem.com/building-blocks/core/patterns/overflow-content).
