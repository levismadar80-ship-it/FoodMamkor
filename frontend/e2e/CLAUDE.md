# Directory: `frontend/e2e/`

## Purpose
Playwright end-to-end specs running against the deployed Vercel preview
URL on every PR (`.github/workflows/e2e.yml`). Each spec is a real-user
flow — no mocks, no API stubs. Specs at this root cover RTL and
screenshots; named user flows live under `frontend/e2e/flows/`.

## Canonical pattern
`frontend/e2e/flows/01-home-load.spec.ts` — minimal `test.describe`
+ `test()` block using `page.goto("/")`, real selectors
(`[data-testid="hero-search"]`), and `toBeVisible({ timeout: 15_000 })` /
`filter({ visible: true })` + `toHaveCount(1)` where a hidden streamed copy
can share the selector (MEH-3834).
Mirror this shape for new flows; keep timeouts explicit, not implicit.

## Conventions specific to this dir
- **Naming**: `NN-name.spec.ts` (numeric prefix orders the dashboard +
  groups related flows). `flows/` for happy-path user journeys;
  spec root for cross-cutting checks (RTL, screenshots).
- **One concern per spec**: each file owns one flow; failures isolate
  per file. Don't bundle unrelated checks into the same `describe` block.
- **Playwright best practices are linted** (MEH-4707): eslint-plugin-playwright's recommended set runs on all of `e2e/` through `scripts/checks/e2e-playwright-lint-ratchet.mjs` (config `e2e/playwright-recommended.eslint.config.mjs`), and it is at zero findings: any new one fails. Use web-first assertions, not `waitForTimeout`; a wait that is the subject says why in an `eslint-disable-next-line … -- <reason>`. A click on a sticky/fixed control (header, bottom nav, sticky bars; list in `eslint-rules/e2e-sticky.mjs`) waits for it first with a hard `await expect(x).toBeInViewport()` (or `await expectSeen(x)`) in the same block (MEH-3880); `toBeVisible()` passes for a visible control outside the viewport and `expect.soft()` lets the test run on into the click, so neither counts. A control that is below the fold on purpose gets `scrollIntoViewIfNeeded()` before the click. Scroll the page with `scrollPage(page, dy)` (`flows/_scroll-page.ts`), not `mouse.wheel`, which throws in the nightly iPhone project (MEH-4781).
- **Selectors**: prefer `data-testid` attributes over class/text
  selectors — Hebrew strings change; tests should not.
- **Config**: `frontend/playwright.config.ts` sets `baseURL` from the
  Vercel deployment-status webhook payload (no polling).
- **No mocks** since MEH-417 (2026-05-09) — mocks hid real backend bugs
  for 8 CI cycles (HANDOFF.md "Key lessons" #3).
  - **Narrow, deliberate exception — VRT specs only (MEH-1497, ticket §2.4):**
    `e2e/visual/**` may use `page.route()` to freeze a data-dependent shot
    (the subject there is layout/pixels; the data is noise). This is scoped
    to visual specs — **functional specs under `e2e/flows/` stay unmocked**,
    which is exactly what MEH-417 protects. Do not generalise it: mocking a
    flow spec reintroduces the MEH-417 regression. Currently applied in
    `e2e/visual/parity.spec.ts` (`producer detail`).
  - **Second, narrow exception — intercepting a specific endpoint inside a
    `flows/` spec (MEH-1968, ruling 14/08/2026, Sapir delegated: "Option A").**
    Permitted **only** when all three conditions hold (AND, not OR):
    1. The spec does not assert any backend **behaviour** — it exercises a
       frontend state machine (which screen renders, what the UI does with a
       fixed response), never "did the backend compute the right answer."
    2. The mocked endpoint's contract is stable and documented — a Pydantic
       response model, an OpenAPI entry, or an existing test pinning its shape.
    3. The unmocked alternative burns a **shared resource** — e.g. the
       `/auth/register` rate limiter on shared GitHub Actions runner IPs
       across concurrent PRs.
    Precedents this codifies rather than invents: `flows/28-register-success-state.spec.ts`
    (mocks `POST /auth/register/producer`, `/auth/me`, `/categories` — the
    question under test is which screen wins the render, not whether
    registration itself succeeded) and `flows/29-register-journey-a.spec.ts`
    (mocks `POST /auth/register`). `flows/46-owner-invite.spec.ts` answers
    `POST /auth/owner-invite/email-code` and `/accept` with the backend's own
    ack and no-code 422 (5/hour and 10 per 15 min per IP; the E2E burn-in runs
    a changed spec 20 times), both bodies pinned word for word in pytest
    (MEH-4467).
  - **Distinguish a stub from a mock — do not conflate them.** A **stub** that
    removes an *incidental* network call unrelated to what the spec asserts
    (e.g. `flows/29`'s intercept of `POST /auth/check-password`, the
    debounced strength-check `PasswordInput` fires on every keystroke past
    12 characters) is not this exception and needs no justification against
    the three conditions above — it isn't hiding an approved call, it's
    preventing an incidental, timing-dependent one from flaking the test.
    A **mock** that hides a call the spec's own subject depends on is what
    conditions 1–3 gate. If removing the interception would change nothing
    about what the spec is asserting, it's a stub; if it would remove the
    thing under test, it's a mock and needs all three conditions stated in
    the spec file.
  - **Holding a request is neither (MEH-3887).** A spec may delay the
    subject's own request and then `route.continue()` it to the real backend,
    to make a race happen on every run (`flows/64-home-filtered-link-no-swap.spec.ts`
    holds the filtered feed until the reader is at the grid). The answer is
    the real one, so no backend behaviour is hidden; only its timing is held.
  - **Rejected: routing both merged specs to a separate, deploy-target-gated
    suite instead.** `flows/22` already demonstrates where that leads — it
    skips its localhost target and does not run in CI in practice. Widening
    the no-mocks rule's exception is preferred over quietly losing coverage.

## Cloudinary image delivery is stubbed suite-wide in `flows/` (MEH-1925)

Every spec under `e2e/flows/` imports `test`/`expect` from
`flows/_cloudinary-stub.ts` rather than from `@playwright/test`. That fixture
intercepts Cloudinary image delivery and fulfils a 1×1 PNG. **`e2e/visual/**` is
untouched and keeps real images** — a VRT baseline cannot be compared against a
placeholder.

**This is a STUB, and the clause above is what says so.** Per *"Distinguish a
stub from a mock — do not conflate them"*: an interception is a stub when
removing it *"would change nothing about what the spec is asserting"*, and needs
"no justification against the three conditions above." No flow spec asserts on
image bytes, `naturalWidth`/`naturalHeight`, `toHaveScreenshot`, or a rendered
`src` — verified by grep across all 36 specs before the fixture was written. Image
delivery is incidental to every one of them, so this never reaches the
three-condition mock exception.

**It intercepts two things, not one, and the second is the non-obvious half.**
`next.config.js` lists `res.cloudinary.com` under `images.remotePatterns`, so
`next/image` (which `ImageWithFallback.jsx` wraps, and which most producer and
product imagery goes through) does **not** let the browser fetch Cloudinary
directly: the browser requests `/_next/image?url=…` and the **Next.js server**
fetches the origin image. That server-side fetch is invisible to `page.route()`.
A `res.cloudinary.com`-only route therefore catches only CSS `background-image`
and bare `<img>` cases and misses the bulk of the bandwidth. The fixture also
routes `/_next/image`, parses its own `url` param, and stubs only when that
param points at Cloudinary — `images.unsplash.com` falls through via
`route.continue()`.

**Why it exists:** Cloudinary was at 506% of plan (126/25 credits) on 181,681
impressions in 30 days against near-zero real users, tracking CI activity
on and off (0 on quiet days, ~19k on batch-sweep days). Free/Plus/Advanced do not
bill overage — they disable the account, and it had already blocked once.

**Adding a spec to `flows/`:** import from `./_cloudinary-stub`, not
`@playwright/test`. A spec that imports directly still runs and still passes —
it just silently opts out of the stub and bills real bandwidth.
A spec that opens its own context (`browser.newContext`) gets no stub either:
open it with `freshContext(browser, opts)` from `_cloudinary-stub`. Otherwise its images
come from the network, and `page.goto` waits for them (MEH-4708,
`flows/75-fresh-context-stubs-images.spec.ts`).

**`e2e/visual/**` gets the real bytes from a per-worker cache, not from the
page.** `visual/image-cache.ts` routes the same two hosts; Node fetches each
image once per worker with bounded attempts and retries, and `preparePage`
warms the home hero before the first navigation, so a stalled image server
never holds `page.goto`'s `load` (PR #6759: 31 s timeout on «home», 2.3 s on
retry). The answers are the real images, so the baselines do not move. A new
visual spec calls `preparePage` (or `serveImagesFromCache`); guard:
`visual/image-cache.spec.ts`.

## Other `flows/_*` helpers

- **Home specs run on a weekday noon (MEH-3905).** home-01/02/03 pin the browser clock to Wednesday 12:00 (`pinWeekdayNoon` in `flows/manual/_home-shared.ts`, file-level `beforeEach`), so Friday mode (Thu 18:00 → Fri 14:00) appears only where a test forces `friday_mode_override`. Without it the stubbed Friday strip arrives late and the load guard reds every home test in that window.
- **The default `/stats` stub passes the backend's answer through (MEH-4427).** `mockApi` answers `/api/stats` with the real backend unless the test passes `stats`. The server shell reads `/stats` too, so a fixed default (it was 10) took away the count line the shell drew and collapsed the trust band 32px, which the load guard caught as CLS on home tests.
- **`_chunk-route.ts`** (`routeChunks`): read or block a page's own JS chunks by content. End the test with its `settle()`, or a chunk still being read fails it with «Response has been disposed».
- **Split specs (MEH-3540).** `flows/manual/home-NN.spec.ts` and `map-NN.spec.ts` share fixtures and helpers through `flows/manual/_home-shared.ts` / `_map-shared.ts` (not a spec — `testMatch` needs `.spec.ts`). A new home or map test goes in the part whose describes it sits beside; a new fixture goes in the shared file, exported. Each part repeats the top-level `beforeAll` fixture check.
- `flows/_route-map.ts` — installed by the `_cloudinary-stub` fixture. When `E2E_ROUTE_MAP` names a file, every spec appends the pages (document and RSC requests) and `/api` reads it opened, one NDJSON row each; unset, it does nothing. The full staging run uploads the file, and `scripts/ci/e2e-select-specs.mjs` uses it to pick the specs a PR's change can reach (MEH-4467, Sapir 15/12 «smart tests only»; workflow patch `docs/ci/e2e-smart-select.patch.md`). A spec that opens a page only through a helper still records it: the listener is on the browser context, not on `page.goto`.
- `flows/_unstubbed-me-guard.ts` — installed by the `_cloudinary-stub` fixture, so every importing spec has it. A call to `/api/producers/me` or `/api/producers/me/**` that carries a fake (non-JWT) token and that no `page.route` of the spec answered fails the test at once, naming the method, URL and spec (MEH-2957). Before it, such a call reached the real backend, drew a 401, and api.js ended the session, so the test failed later on an unrelated locator. A real login (a JWT, storageState or API login) passes through untouched. A spec route registered later always wins, so adding the stub is the whole fix. Never call `page.unrouteAll()` to swap stubs mid-test: it also removes this guard and the fixture's email-status and Cloudinary stubs, and the 401 that follows ends the fake session at random (#6232, MEH-3880). Register the new stub instead; the newest matching route wins. `scripts/checks/e2e-unroute-all-guard.sh` fails a call. `guardFakeToken401` passively observes same-origin fake-token API 401s on the shared fixture context (including its extra tabs) and intercepts only unclaimed fake-token POST refreshes. Other API responses keep native browser handling. The bounded diagnostic can include stubbed 401s; a refresh still fails if nothing was observed. A test intentionally exercising expiry stubs the refresh explicitly. Independently created contexts are not covered; 401 diagnostics omit queries.
- `flows/_load-guard.ts` — installed by the `_cloudinary-stub` fixture, so every importing spec has it. Fails a passing test on a `pageerror`, an application `console.error` (allowlist `CONSOLE_ALLOW`, reason + card per entry), a hydration mismatch, or CLS > 0.1 on Chromium (MEH-3809). Opt out per spec with `test.use({ loadGuard: "off" })` and a reason. A test that already failed keeps its own error, and the guard prints its problems into the job log (MEH-4710: artifacts cannot be read from a sandbox). Details: `docs/TESTING.md` «Load guard».
- `_verify-finding.mjs` (this root, not `flows/`) is for probes, not specs. `verifyFinding` gives a verdict from a bug control, a clean control and 3 runs with screenshots; `waitForStable` reads a value once per frame until it stops changing; `clickInView` refuses a click that would scroll the page first. A bug measured by a probe is reported only through it (testing.md, MEH-3814). The probe that imports it lives outside every test glob (rule 42); only this library and its unit test are in the tree.
- `_screen-checks.mjs` — `screenChecks(page)` measures the screen a task just captured: MEH-233's seven layout checks (also used by `mobile-audit/mobile-audit.spec.ts`), broken images, missing alt, axe critical/serious. The `screenshot-review` skill runs it on every screenshot (MEH-3816). Self-test: `flows/00-screen-checks-selftest.spec.ts` (`page.setContent`, no server), one broken fixture per check and one clean page. Since 23/12/2026 it also runs `numberRowChecks` (big numbers side by side that sit at different heights). Since 24/12/2026 it also runs `loneButtonChecks` (phone widths: a small button alone on a row in two cards or more; a WARN for the eye). Since 15/12/2026 it also runs `discoveryChecks` (search shown twice, the same label on two or three controls, the same heading twice, layout shift, controls in the first screen; `docs/qa/discovery-page-checklist.md`), and `scripts/qa/discovery-sweep.mjs` runs it on every route of `docs/FEATURES.md`. `placementChecks` adds an initial-screen WARN heuristic for key actions below the fold beside an empty column at 1024px and wider.
- `_discovery-states.mjs` — `discoveryStates(page)` measures what a first-screen check never sees: sticky or fixed bars that overlap after a scroll, a city / search / sort control inside the «סינון» or city dialog that the page already shows, and the address and scroll position after Back (Sapir 15/12). `scripts/qa/discovery-sweep.mjs` runs it after `screenChecks` on every screen. Self-test: `scripts/qa/discovery-states.test.mjs` (node --test, fixtures over `page.route`, one broken and one clean page per state).
- `flows/50-returning-visitor-no-shift.spec.ts` — the one spec that loads with a returning visitor's storage (recently viewed, saved city, dismissed banners, an ended session's favorites hint) and sums layout shift over the whole load (MEH-3858). A new storage read that can change what a page shows gets its key seeded there; the `no-restricted-syntax` lint rule on `localStorage.getItem` / `sessionStorage.getItem` asks for it.
- `flows/57-first-frame-controls.spec.ts` — the pages in its `PAGES` list (the sitemap's static list, the three hubs, four more) are read twice, on the first frame with nothing left to stream and once it is quiet, and the painted links in the header, nav and footer plus the filter chips must be the same set (MEH-4064). One business page, one event, experience and group-buy page (from the public lists) and one story page get the same check (MEH-4059). Back is not covered here: its test ships with MEH-3987. A control that is late on purpose gets a row in `KNOWN` with its card; the list only shrinks. A new public page outside the sitemap is added to `PAGES`.
- `flows/69-viewport-parity.spec.ts` — every page in its `PAGES` list, one business page, one event and one group buy are opened at 390 (touch) and at 1280, and the painted links, h1–h3, buttons and selects inside `<main>` must be the same set (MEH-4547, Sapir 10/12: the desktop business page had no section tab row and the phone map had no sort). Layout may differ; what a visitor can reach may not. A difference that is the design gets a row in `KNOWN` with its reason; a list that is a rail on the phone and its first three on desktop carries `data-parity-trim`; a list that loads more on scroll marks its trigger `data-has-more`. The site chrome (header, bottom nav, footer) is held by the nav registry instead. Runs in the desktop project only (it opens both widths itself).
- `flows/73-owner-dashboard-sweep.spec.ts` — every owner-dashboard page, as the signed-in demo owner (MEH-4503). The page list is read from `lib/business-features.js`, so a new dashboard page is swept unasked. Each page: stays on its path inside the owner frame, no same-origin `/api/` read answered 5xx or 403 (429 is noted, not failed), no error screen, no loader left on screen (`aria-busy` / `data-route-loader`, visible only). A page of a tool behind a build flag (rescue) is read against the same build's public page of that tool: flag off, it must be the 404 page. It writes nothing. Its page list and checks live in `flows/_owner-sweep.ts`, which `golden/08-owner-sweep-and-privacy.spec.ts` reuses weekly for each golden business type (a page outside the type may send her to another dashboard page, not out of it), together with the cross-business refusals.
- `flows/74-home-nav-no-shift.spec.ts` — a client navigation to or from home on a phone does not move `#main-content` (15/12, MEH-3080): its top is the same on every discovery page, and a tap with the next route's RSC payload held 900 ms (commit past the 500 ms input window) keeps it in place every frame, with no layout shift from it or the bottom bar, the home photo at y0 and the bar's highlight under the current tab (RTL and `/en`). Mobile project only.
- `flows/78-cut-labels-phone.spec.ts` + `flows/_cut-labels.ts` — on a phone no button, tab, form label, heading or city name is cut («…»): 16 public pages and the owner dashboard pages of `_owner-sweep.ts`, at 375, 360 and 320 (MEH-4778, Sapir 22/12). Fix a new cut by letting the words wrap or giving them room; words the design cuts (a business name on a card) get an entry with a reason in `CUT_ON_PURPOSE`. It reads each page as it opens, so a screen behind a click is not covered. Mobile project only.
- `flows/94-every-page-big-text.spec.ts` + `flows/_text-scale.ts` — every page of `axe-routes.ts`, as a guest and signed in per role, on a 375 phone with the text at 200% (MEH-4467, WCAG 1.4.4 / 1.4.10): no sideways scroll, no control past the edge, no text squeezed under two letters wide, no two controls' words drawn over each other. A new page is measured once it is in `axe-routes.ts`. A row that does not fit wraps (`flex-wrap` with a `min-w-24` text column) or changes through a container query in rem, which leaves the normal size as it was; the root font size does not move a media query. A window, a menu, a toast or a closed row is measured by spec 96, after the press that opens it. Not seen: words behind another control's background.
- `flows/95-every-page-slow-and-failed.spec.ts` — every page of `axe-routes.ts`, per role, with the browser's reads answered 500 and then held (MEH-4467): a failed read of the page's own is said on screen, a held one shows a loader or content, never a blank page or a short «אין…» line before the answer. A read a page may lose in silence gets a row in `SILENT` with its reason. Not seen: a dialog, a closed row, reads the server makes, and which of several failed reads the message is about.
- `flows/_every-page.ts` — the page list of «every page» specs (guest, per role), the sample path of a dynamic route, and the signed-in session per role; shared by 12 (axe), 94, 95 and 96.
- `flows/96-every-page-press-twice.spec.ts` + `flows/_press-twice.ts` — every button, tab, switch, checkbox and closed row a page of `axe-routes.ts` shows (the header, the bottom bar and the footer on `/` and `/producer/dashboard` only), as a guest and signed in per role, and what it opens (a dialog, a menu; two presses deep) is pressed twice 25 ms apart while every write is held in the browser, and no write may leave twice (MEH-4467). What each press opens is also measured with the text at 200%, by the reader of spec 94 (a menu or a tooltip is opened again at that size). Nothing reaches the backend but the session's own refresh. In CI the self-tests run in every E2E run and the pages at night, a seventh of them a night by the date; run it locally before a PR that adds a button that writes. A new page is pressed once it is in `axe-routes.ts`. Fix a finding with a lock the second press meets before React re-renders (a ref, or `run(key, …)` of `useAdminAction`), not with `disabled` alone. Not seen: a switch whose two presses send «on» and then «off», a write that leaves late (a debounce, a delete with «ביטול»), and a form that refused the values it was given: the test's `pressed` annotation and attachment say what was pressed, what left, and what was not found again.
- `flows/60-first-load-js-budget.spec.ts` — gzip KB of JS answered before `load` on `/he`, `/he/map`, `/he/producers`, against `BUDGET_KB` (a ratchet: lower a line when a page gets lighter, raise one only with a reason in the PR), and no Sentry or PostHog code in that first load (MEH-4277). A new heavy library loads after the page: `next/dynamic`, a dynamic `import()`, or framer's `LazyMotion` + `m` (`lib/motion-features.js`).
- `flows/_empty-hold.ts` + `flows/72-no-empty-hold.spec.ts` — space a page holds for content that never came (Sapir 13/12): a box whose min-height ends 24px or more below the last thing drawn in it, once the page is quiet (frames counted). The desktop footer held seven «גלו» rows and drew four, a 96px band on every production page, which neither the CLS guard (nothing moves) nor spec 57 (the links are right) could see. The spec reads the pages of spec 57 plus a business, event and group-buy page at 390 and 1280, after a self-test (an empty hold is found, a filled and a centred one are not). A hold that is empty on purpose gets a row in its `KNOWN`. It skips page shells (min-height of half the screen or more), centred boxes, form controls and loaders. A hold that is right for the CI seed (every hub has items) and wrong for production is not seen here: hold for what the server said, not for the most there could be.
- `flows/_stable-catalog.ts` — `stableCatalog(list)` drops the businesses other runs create and delete on the shared staging backend (names tagged `E2E-MEH<N>-<ts>` or `e2e-<b36>-<rand>`, by flows/19, 22, 40, 46). A spec that picks "some business" from `GET /api/producers` filters through it; `pickProducer` already does (MEH-3845). It also drops the businesses in `SPEC_ONLY_SLUGS`, seeded for one spec (the PR backend's order-taking `order-journey-demo`, flows/57, MEH-4084).
- `flows/_answered-404.ts` — `gotoAfterAnswered404(page, path)` opens a path whose real 404 is minted by `middleware.js` from a backend lookup (a business slug, `/producer/<id>`, an entity id) only after a plain request has seen that 404, then the spec asserts the `goto` status as before (15/12/2026, MEH-4467). The lookup fails open to 200 when the backend does not answer within 3 s, by design (MEH-1899); answered lookups are cached 60 s per server process, so the browser reads that answer. On 15/12 staging's slow by-slug answers made spec 41 red on try and retry. A middleware that never mints the 404 still fails, naming every status seen. Add `ANSWERED_404_WAIT_MS` to the test's timeout.
- `flows/_settled-field.ts` — `settledField(page, testId)` waits until exactly one React-owned copy of a field exists before it is filled (MEH-2323), or before a block is read (flows/26, MEH-3835).
- `flows/_hydrated.ts` — `hydrated(locator, label)` waits until React owns the element (its `__reactProps$` key is on the node) before a spec types into or clicks it right after `goto`. A field filled before hydration is reset to "" by React and a button has no handler yet, so nothing happens and the retry passes (MEH-4176: the hero search on `/`; MEH-4169: the contact buttons in flows/35).
- `flows/_tap-steal.ts` — `findTapSteals(page)` touches a 6px grid one screen at a time and reports every spot where the invisible part of one control (a `::before` ring, padding or a negative margin around a smaller drawn pill) takes a tap meant for a different control under it (MEH-4300, after MEH-4162's «4 taps to open the business page»). axe `target-size` cannot see this: it measures the control's own box. `flows/65-tap-steal-sweep.spec.ts` runs it on `/` and `/producers` after two self-tests (a known stealing control is found, a clean one is not). Allowed on purpose, each as narrow as its reason (Sapir 04/12): the card heart's 6px ring (within 7px of the circle) and an explicit submit button over a text or email field of its own form (the newsletter arrow). A drawn part smaller than 24px counts as 24px around its centre (the WCAG 2.5.8 minimum; MEH-813's 24px chip around a 20px pill is not a steal). Only a point inside the upper control's own box counts: hit-testing snaps to device pixels (2.75 on Pixel 5), so two controls that merely share an edge at a fractional y used to read as a steal (spec 71 on a business page's product rows, 10/12; self-test «two rows that only share an edge»).
- `flows/_real-touch.ts` — what a finger does that `locator.click()` does not (MEH-4300 B–F). `holdWrites` counts the writes that leave the browser and answers them after a hold (a double tap matters only while the first request is out); `rapidTaps` taps twice with no wait and once more 150 ms later, and returns the gap the page measured between the first two and when the last tap was sent (the spec asserts it was sent while the first request was still held); `fingerDrag` is a real touch drag over CDP where the engine allows it (Chromium), else a DOM-event drag (WebKit: page handlers only, no native scroll), and returns which one it was; `chromeBands` measures the fixed/sticky chrome at the top and bottom; `findCoveredControls` walks the page and reports a control whose centre, inside that band, is covered by another control (a floating one only at the page end, where nothing scrolls out); a control whose centre its own scroller clips (a pill scrolled out of a chip row, 71-big-text E, MEH-4300) is skipped, but a control in view inside a scroller, or a fixed one, is still checked. Used by `flows/69-send-once-and-offline.spec.ts` (double tap and network drop on the newsletter, the order sheet, the contact form, an event sign-up and the owner's break), `flows/70-drag-on-card-scrolls.spec.ts` and `flows/71-big-text-and-landscape.spec.ts` (200% text at 390, 844×390, and the page end at 1280).
- `flows/_random-taps.ts` + `flows/82-random-taps.spec.ts` — the nightly «monkey» (MEH-4300): seeded random taps, double taps, drags, typing and Back on ten pages, looking for a page error, the error screen, a blank page or a frozen one. No write leaves the browser. On a PR only its self-tests run; the walks run nightly, on a manual run, and locally. A red night is a real bug until shown otherwise: replay it with `GITHUB_RUN_ID=<run id> npx playwright test 82-random --project=mobile --trace off` (CI walks one round, so the first 40 steps), fix the cause, and pin it with a test of its own; a random walk is not a regression test. Not gremlins.js: its last release is from 2020 and it dispatches synthetic events, not real touches.
- `flows/_row-menu.ts` — `openRowMenu(trigger)` opens a row's ⋮ (`AdminRowMenu`): the ⋮ to the middle of the screen, still for 10 frames, click, `aria-expanded="true"`, then the panel still for 10 frames. The menu closes on any scroll, and a click that has to scroll first fires that scroll a frame after the menu opened; and a `force` click right after the open was measured landing where the panel first sits (under the ⋮) after it had moved above. The three admin row-menu specs open through it.
- `flows/_layout-settled.ts` — `layoutSettled(locator)` waits until the element's box, the scroll offset and the page height are unchanged for 10 frames. Use it before a click into anything that may still be moving (a deep link that is still resolving, a card that just re-rendered): Playwright checks the click's hit target on mousedown only, so a shift between mousedown and mouseup loses the click with no error (MEH-3449).
- `flows/_check-settled.ts` — `checkSettled(box)` scrolls a checkbox into view, waits for `layoutSettled`, then `check()`s it. The register DETAILS ticks (`register-fulfilment-*`) go through it: on 15/12 a WebKit core run ticked «onsite» right after `pickCity`, Playwright reported the click done and the box stayed empty (MEH-3449 shape, inferred, not reproduced). It came back on 17/12 with the wait in place, and 90 local WebKit iPhone 13 runs (`npx playwright install-deps webkit` makes WebKit run in the sandbox) did not reproduce it; so on a failed tick it now attaches `check-settled-events` and appends to the error every pointer, mouse, click, input and change event with its target, where the box was and whether it was ticked, plus a last line after the click (layout shifts only where the browser reports them, not WebKit). Read that record before changing the helper. The 17/12 cause was outside the helper: spec 28's fake session let the DETAILS step's debounced `POST /producer-identity-check` reach the backend, whose 401 (and the refresh's) sent the page to `/login` mid-tick; spec 28 now answers it (MEH-4467). A spec that seeds a fake token on the register page stubs that check too.
- `flows/_seen.ts` — `expectSeen(locator, label)` asserts what a visitor perceives: the element is in the viewport after a scroll (a), it and every ancestor are opaque and visible (b), and nothing covers its centre (c); polled, so a reveal that runs passes as soon as it ends. `toBeVisible()` counts opacity 0 as visible, which is how v1.5.28 shipped «אודות» blank with every spec green (MEH-4129). **A new assertion that content is on the screen uses `expectSeen`, not `toBeVisible`** (MEH-4131). Self-test: `flows/00-seen-selftest.spec.ts`. A missing element fails as (a); a fixed or sticky bar over an on-screen element triggers one scroll to centre. Its header lists the false greens it cannot catch (text colour, ancestor clip/overflow, `filter`, a `pointer-events:none` overlay) and the false reds (a `pointer-events:none` or `display:contents` target); don't use it on a deliberately dimmed state.
- `flows/_flash-detect.ts` — `recordStrips(page, fps)` collects screen frames through Playwright's documented `page.screencast` (JPEG + timestamp), decodes them in a fresh context of the same browser, and `findFlashes` finds a horizontal strip that changes and comes back within `maxMs` (MEH-4167). The rule is `scripts/ios-sim/flash_detect.py`'s, held equal by `__tests__/E2eFlashDetect.test.js` on the real iPhone recording. Used by `flows/58-back-keeps-the-list.spec.ts` in Chromium, where a band painted at the end of the same recording must be found (so a recorder that stopped early cannot pass). Not ffmpeg: Playwright's bundled build cannot decode its own VP8 videos. Blind to a band painted in the very frame the page swaps. Start it before the step before the one judged (MEH-3983): with video on, a recorder started later opens on the last frame the video had, which can be the page before. The recording it returns also has `newestFrameVs(refs, after)` (MEH-4363): wait with it until the recorder holds the screen a judged step starts from, since a visible element only proves the DOM committed, not that the frame reached the screen.
- `flows/_save-after-edit.ts` — `clickSaveAfterEdit(page, save)` clicks a card's save on `/producer/dashboard/edit` only after the button is enabled, the `unsaved-banner` has mounted and the button is still for 10 frames. The banner mounts one render after an edit (the card reports dirty from an effect) and pushes every card down, which can lose a save click that lands across that render (MEH-3685; the mechanism was found in MEH-3449). `__tests__/E2EClickPreconditionGuard.test.js` fails on a bare `save(…).click()` / `saveBtn(…).click()` in a spec that opens the edit page; `dashboard-locations.spec.ts` is exempt because LocationsEditor reports no dirty state.
- `flows/_pick-city.ts` — `pickCity(scope, typed, option?)` types into a CitySearch field, waits for the row to be still, clicks it, then requires the list closed and the field holding the town (MEH-3488). Every register spec picks its town through it; `__tests__/E2EClickPreconditionGuard.test.js` fails on a bare `getByRole("option")…click()` there, and on a `markerOf(…).click()` in `manual/_map-shared.ts` + `manual/map-NN.spec.ts` outside `tapMarker` (MEH-3486: on a 390×664 phone the PEEK sheet covers the southern pins; `tapMarker` drags the map until the pin clears it, and holds 120 ms before mouseup so Leaflet's inertia does not carry the pin off the map, where markercluster removes it — MEH-3514).
- **A dead or unused origin in a spec uses a port below 32768** (29009 in `flows/00-producer-fixture-*`). A port inside the OS ephemeral range can be handed to any `listen(0)` in the same run; 39009 once was, and the test recorded its own probes (MEH-3451).
- `_redact-reporter.ts` — first in the CI reporter list: cleans env secrets and JWTs out of each test's trace as the test ends, and out of the finished `playwright-report/` and `blob-report/` on exit; a report written elsewhere is not cleaned (the repo is public, so an uploaded trace is too; MEH-3607). A new CI reporter goes after it. Pixels are not cleaned.
- `flows/_login-submit-diagnostics.ts` — `watchLoginSubmit(page)` appends to an already-failing login assertion whether `/api/auth/login` left, its status, and the form state at the click and at the failure. Asserts and waits for nothing (snapshots are capped at 2 s). Written when the trace was `on-first-retry`, so a first-attempt flake had no trace (MEH-3154, MEH-3380). Since MEH-4450 the config keeps a trace of every failed first attempt suite-wide (`retain-on-first-failure`, held by `__tests__/PlaywrightTraceGuard.test.js`), so a new flake needs no per-file override. The two login blocks it watches (`flows/30-login-journey-c.spec.ts`, `flows/25-role-reachability.spec.ts`) now set `trace: "retain-on-failure"` at file level (Playwright refuses it inside a describe), so their failed first attempt keeps a trace in the `playwright-report` artifact. Three more specs do the same for a flake that has not been explained yet (MEH-3467 `flows/manual/admin-users-reviews-categories.spec.ts`, MEH-3051 `flows/manual/footer-nav-clearance.spec.ts`, MEH-3529 `flows/47-products-show-all.spec.ts`); drop it from a file once its flake is closed.

## Authenticated specs — where that coverage actually runs (MEH-999)

`global-setup.ts` provisions `e2e/.auth/{producer,consumer,admin}.json` from the
seeded QA accounts, and a spec opts in with
`test.use({ storageState: "e2e/.auth/<role>.json" })`. **Provisioning is
target-gated** (`global-setup.ts:72-80`):

| Target | `DEMO_*_PASSWORD` | Fixtures | Authed specs |
|---|---|---|---|
| localhost (**the default CI job**) | unset | **not written** | **skip**, with reason |
| localhost (seeded local full stack) | set | written | run |
| `TEST_URL=` staging / preview | set (+ `VERCEL_AUTOMATION_BYPASS_SECRET`) | written | run |
| any remote | **missing** | — | **throws** (never a silent skip) |

**Superseded (26/07) — the CI job now DOES export the three secrets.** Sapir
applied `docs/ci/e2e-auth-fixtures.patch.md` in commit `21ccecc`, so
`e2e.yml:168-170` passes `DEMO_OWNER_PASSWORD` / `DEMO_CONSUMER_PASSWORD` /
`DEMO_ADMIN_PASSWORD` into the run. The job is therefore **row 2, not row 1**:
`PLAYWRIGHT_BASE_URL` is still `http://localhost:3000` (`e2e.yml:161`), but with
the passwords set, `global-setup` provisions all three roles against the seeded
staging backend. **Authenticated coverage runs on every PR.** Proof: run
`30220096957` logged `[global-setup] wrote {producer,consumer,admin}
storageState` and executed all 6 `25-role-reachability` tests, where run
`30211526292` earlier the same day had logged "no `DEMO_*_PASSWORD` is set" and
skipped them.

This paragraph previously said the opposite ("the job exports **no** `DEMO_*`
secret … authed coverage does not run on PRs today"). That was accurate until
`21ccecc`. The table above still describes the mechanism correctly — only which
row the CI job occupies has changed.

**Any new spec that opts into a storageState MUST guard on the fixture**, or it
turns the default CI run permanently red at fixture setup with
`ENOENT: e2e/.auth/<role>.json`. Two guards exist; copy one:

- `flows/21-account-menu-auth.spec.ts:38` — `test.skip(isLocal || !fs.existsSync(...))`
- `flows/25-role-reachability.spec.ts` `skipUnlessProvisioned()` — stricter and
  preferred: skips only when the fixture is missing **and** that role's password
  is unset, so a *set* password with a missing fixture still fails loud (real
  provisioning breakage must not hide behind a skip).

_Source: MEH-1528 added spec 25 without the MEH-1241 guard → 6 red tests on every
PR. Because they died at fixture setup, every other authed spec was skipped too:
the E2E job looked "mostly green with 6 known reds" while providing **zero**
authenticated coverage. Fixed under MEH-999 (26/07)._

## Gotchas
- **Google sign-in in a spec** (MEH-3690): our own button opens Google's
  popup through the GIS code client, which no runner can click through.
  Stub it with `flows/_google-code-stub.ts` (`stubGoogleCodeClient` before
  `goto`, then `sendGoogleCode`); `stubCodeSwap` answers the code swap when
  the spec's subject is what comes after it. The old `google.accounts.id`
  singleton (MEH-274) is gone with Google's rendered button.
- **`.test` TLD trap** (MEH-353): test fixtures must use `@example.com`,
  not `@e2e.test` — Pydantic email-validator rejects `.test` (RFC 6761).
- **CI rate-limit budget**: shared GitHub Actions runner IPs burn the
  `/auth/register` limiter quota across PRs (HANDOFF.md "Key lessons"
  #2). Don't loop registrations in a single spec.

## Cross-refs
- `frontend/playwright.config.ts` — workers, retries, baseURL, reporter.
- `.github/workflows/e2e.yml` — deployment-status trigger, no polling.
- `docs/TESTING.md` — pytest + Playwright guide.
- `.claude/rules/testing.md` — pre-merge pipeline order.
