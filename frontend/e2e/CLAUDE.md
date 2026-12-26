# Directory: `frontend/e2e/`

## Purpose
Playwright end-to-end specs (`.github/workflows/e2e.yml`; when they run:
`.claude/rules/ci-and-merge.md` rule 40). Each spec is a real-user flow, no
mocks. Specs at this root cover RTL and screenshots; named user flows live under
`frontend/e2e/flows/`. Why a rule or helper here exists:
[history](../../docs/rules-history/2026-12-24/root/frontend-e2e-CLAUDE.md); a
helper's full contract is in its own header.

## Canonical pattern
`frontend/e2e/flows/01-home-load.spec.ts` — minimal `test.describe`
+ `test()` block using `page.goto("/")`, real selectors
(`[data-testid="hero-search"]`), and `toBeVisible({ timeout: 15_000 })` /
`filter({ visible: true })` + `toHaveCount(1)` where a hidden streamed copy
can share the selector.
Mirror this shape for new flows; keep timeouts explicit, not implicit.

## Conventions specific to this dir
- **Naming**: `NN-name.spec.ts` (numeric prefix orders the dashboard +
  groups related flows). `flows/` for happy-path user journeys;
  spec root for cross-cutting checks (RTL, screenshots).
- **One concern per spec**: each file owns one flow; failures isolate
  per file. Don't bundle unrelated checks into the same `describe` block.
- **Playwright best practices are linted**, at zero findings
  (`scripts/checks/e2e-playwright-lint-ratchet.mjs`): web-first assertions, not
  `waitForTimeout`; a wait that is the subject says why in an
  `eslint-disable-next-line … -- <reason>`.
- **A click on a sticky or fixed control** (list in `eslint-rules/e2e-sticky.mjs`)
  waits first with a hard `await expect(x).toBeInViewport()` (or
  `await expectSeen(x)`) in the same block; `toBeVisible()` and
  `expect.soft()` do not count. A control below the fold on purpose gets
  `scrollIntoViewIfNeeded()` before the click.
- **Scroll the page with `scrollPage(page, dy)`** (`flows/_scroll-page.ts`), not
  `mouse.wheel`, which throws in the nightly iPhone project.
- **Selectors**: prefer `data-testid` attributes over class/text
  selectors — Hebrew strings change; tests should not.
- **Config**: `frontend/playwright.config.ts` sets `baseURL` (`PLAYWRIGHT_BASE_URL`,
  else `TEST_URL`, else localhost).
- **No mocks.** Two exceptions:
  - **VRT specs only (MEH-1497):** `e2e/visual/**` may use `page.route()` to
    freeze a data-dependent shot. Specs under `e2e/flows/` stay unmocked.
  - **One endpoint inside a `flows/` spec (MEH-1968)**, only when all three hold,
    and the spec file states them:
    1. The spec asserts no backend **behaviour**, only a frontend state machine.
    2. The endpoint's contract is stable and documented (a Pydantic response
       model, an OpenAPI entry, or a test pinning its shape).
    3. The unmocked alternative burns a **shared resource** (e.g. the
       `/auth/register` limiter on shared runner IPs).
    Precedents: `flows/28`, `flows/29`, `flows/46`.
  - **A stub is not a mock.** A stub removes an *incidental* call; removing the
    interception would change nothing the spec asserts, and it needs no
    justification. If it would remove the thing under test, it is a mock and
    needs all three.
  - **Holding a request is neither (MEH-3887):** a spec may delay its own request
    and then `route.continue()` it to the real backend, to make a race happen on
    every run.
  - Never move a spec to a separate, deploy-target-gated suite to avoid the rule:
    it stops running in CI.

## Cloudinary image delivery is stubbed suite-wide in `flows/` (MEH-1925)

Every spec under `e2e/flows/` imports `test`/`expect` from
`flows/_cloudinary-stub.ts`, not from `@playwright/test`. The fixture answers
Cloudinary image delivery with a 1×1 PNG, both direct requests and
`/_next/image?url=…` ones (which the Next.js server fetches, out of sight of a
`res.cloudinary.com` route). It is a stub: do not assert on image bytes, `naturalWidth` or
`toHaveScreenshot` in a flow spec (spec 75, which tests the stub, is the exception). **`e2e/visual/**` keeps real images.**

**Adding a spec to `flows/`:** one that imports `@playwright/test` directly still
passes, but silently bills real bandwidth. A spec that opens its own context uses
`freshContext(browser, opts)` from `_cloudinary-stub`, never
`browser.newContext`.

**`e2e/visual/**` gets the real bytes from a per-worker cache**
(`visual/image-cache.ts`). A new visual spec calls `preparePage` (or
`serveImagesFromCache`); guard: `visual/image-cache.spec.ts`.

## Other `flows/_*` helpers

- **Home specs run on a weekday noon (MEH-3905).** home-01/02/03 pin the browser clock to Wednesday 12:00 (`pinWeekdayNoon` in `flows/manual/_home-shared.ts`), so Friday mode appears only where a test forces `friday_mode_override`.
- **The default `/stats` stub passes the backend's answer through (MEH-4427)** unless the test passes `stats`: the server shell reads `/stats` too, and a fixed default made the page shift.
- **`_chunk-route.ts`** (`routeChunks`): read or block a page's own JS chunks by content. End the test with its `settle()`, or a chunk still being read fails it with «Response has been disposed».
- **Split specs (MEH-3540).** `flows/manual/home-NN.spec.ts` and `map-NN.spec.ts` share fixtures and helpers through `flows/manual/_home-shared.ts` / `_map-shared.ts` (not a spec — `testMatch` needs `.spec.ts`). A new home or map test goes in the part whose describes it sits beside; a new fixture goes in the shared file, exported. Each part repeats the top-level `beforeAll` fixture check.
- `flows/_route-map.ts` (installed by `_cloudinary-stub`) — with `E2E_ROUTE_MAP` set, records the pages and `/api` reads each spec opened; `scripts/ci/e2e-select-specs.mjs` uses it to pick the specs a change can reach.
- `flows/_unstubbed-me-guard.ts` (installed by `_cloudinary-stub`) — a call to `/api/producers/me` or `/me/**` with a fake (non-JWT) token that no `page.route` answered fails the test at once, naming the method, URL and spec. Fix: add the stub; a route registered later wins. Never `page.unrouteAll()` to swap stubs: it removes this guard and the fixture's own stubs (`scripts/checks/e2e-unroute-all-guard.sh`). `guardFakeToken401` reports other fake-token 401s and unclaimed refreshes; a test that exercises expiry stubs the refresh explicitly. Contexts a spec creates itself are not covered.
- `flows/_load-guard.ts` (installed by `_cloudinary-stub`) — fails a passing test on a `pageerror`, an application `console.error` (`CONSOLE_ALLOW`: reason + card per entry), a hydration mismatch, or CLS > 0.1 on Chromium. Opt out per spec with `test.use({ loadGuard: "off" })` and a reason. Details: `docs/TESTING.md` «Load guard».
- `_verify-finding.mjs` (this root) is for probes, not specs: `verifyFinding` (bug control, clean control, 3 runs), `waitForStable`, `clickInView`. A bug measured by a probe is reported only through it (testing.md); the probe itself lives outside every test glob (rule 42).
- `_screen-checks.mjs` — `screenChecks(page)` measures a captured screen: layout, broken images, missing alt, axe critical/serious, big numbers in one row, a small button alone on a row in two cards (phone; WARN), buttons of uneven size or two filled ones in one card (WARN), `discoveryChecks` (search shown twice, repeated labels and headings, layout shift, first-screen controls; `docs/qa/discovery-page-checklist.md`), and a WARN for a key action below the fold beside an empty column. The `screenshot-review` skill runs it on every screenshot; `scripts/qa/discovery-sweep.mjs` runs it on every route. Self-test: `flows/00-screen-checks-selftest.spec.ts`.
- `_discovery-states.mjs` — `discoveryStates(page)` measures the states after an action: bars that overlap after a scroll, a control in the «סינון» or city dialog that the page already shows, the address and scroll after Back. Run by `discovery-sweep.mjs`; self-test `scripts/qa/discovery-states.test.mjs`.
- `flows/50-returning-visitor-no-shift.spec.ts` — loads with a returning visitor's storage and sums layout shift. A new storage read that can change what a page shows gets its key seeded there; the lint rule on `localStorage.getItem` / `sessionStorage.getItem` asks for it.
- `flows/57-first-frame-controls.spec.ts` — on the pages in `PAGES`, plus a business, event, experience, group-buy and story page, the links in the header, nav and footer and the filter chips must be the same on the first frame and once quiet. A control late on purpose gets a row in `KNOWN` with its card; the list only shrinks. A new public page outside the sitemap is added to `PAGES`.
- `flows/69-viewport-parity.spec.ts` — at 390 and at 1280 the links, h1–h3, buttons and selects inside `<main>` must be the same set. A difference that is the design gets a row in `KNOWN` with its reason; a list trimmed on desktop carries `data-parity-trim`; a list that loads more on scroll marks its trigger `data-has-more`. Desktop project only.
- `flows/73-owner-dashboard-sweep.spec.ts` — every owner-dashboard page as the demo owner, the list read from `lib/business-features.js`, so a new page is swept unasked: right path and frame, no 5xx or 403 on an `/api/` read, no error screen, no loader left. It writes nothing. Shared parts: `flows/_owner-sweep.ts`, also used by `golden/08-owner-sweep-and-privacy.spec.ts`.
- `flows/74-home-nav-no-shift.spec.ts` — a client navigation to or from home on a phone does not move `#main-content`. Mobile project only.
- `flows/78-cut-labels-phone.spec.ts` + `flows/_cut-labels.ts` — on a phone no button, tab, form label, heading or city name is cut («…») at 375, 360 and 320. Fix a new cut by letting the words wrap or giving them room; words the design cuts get an entry with a reason in `CUT_ON_PURPOSE`. A screen behind a click is not covered. Mobile project only.
- `flows/60-first-load-js-budget.spec.ts` — gzip KB of JS answered before `load` on `/he`, `/he/map`, `/he/producers`, against `BUDGET_KB` (a ratchet: lower a line when a page gets lighter, raise one only with a reason in the PR), and no Sentry or PostHog code in that first load. A new heavy library loads after the page: `next/dynamic`, a dynamic `import()`, or framer's `LazyMotion` + `m` (`lib/motion-features.js`).
- `flows/88-focus-not-covered.spec.ts` — every page of `axe-routes.ts`, per role, walked with Tab and Shift+Tab (WCAG 2.4.11 / 2.4.7): a control that gets the focus is on the screen, not under a bar or the map's sheet. A page's turn comes by `pageTurns()` in `_every-page.ts`. Not seen: whether a ring is drawn, and what only a press opens (91).
- `flows/94-every-page-big-text.spec.ts` + `flows/_text-scale.ts` — every page of `axe-routes.ts`, as a guest and signed in per role, on a 375 phone with the text at 200% (MEH-4467, WCAG 1.4.4 / 1.4.10): no sideways scroll, no control past the edge, no text squeezed under two letters wide, no words cut by a card's edge, no two controls' words over each other. A row that does not fit wraps (`flex-wrap` with a `min-w-24` text column) or changes through a container query in rem; the root font size does not move a media query. Not seen: words behind another control's background; what a press opens (spec 96), but a window any flow opens is read too (`_state-checks.ts`).
- `gallery/every-page.pictures.mts` + `scripts/qa/gallery-site.mjs` — a picture of every page per role, and of the owner home's states, on a phone and a computer, compared by reg-cli with the last night's and published on GitHub Pages by the nightly job «Every form» (MEH-4467). It is not a test and blocks nothing. The pages are public: it refuses any address but localhost, and the job's backend is its own, so no picture of staging or production goes in (never point a local site at another API and publish). To read it as a list, open `reg.json` beside the page.
- `flows/95-every-page-slow-and-failed.spec.ts` — the same pages, per role, with the browser's reads answered 500 and then held: a failed read is said on screen, a held one shows a loader or content, never a blank page or a short «אין…» line before the answer. A read a page may lose in silence gets a row in `SILENT` with its reason. Not seen: a dialog, a closed row, reads the server makes, and which of several failed reads the message is about.
- `flows/_every-page.ts` — the page list of «every page» specs (guest, per role), the sample path of a dynamic route, and the signed-in session per role; shared by 12 (axe), 94, 95 and 96. A new page is measured once it is in `axe-routes.ts`.
- `flows/96-every-page-press-twice.spec.ts` + `flows/_press-twice.ts` — every button, tab, switch, checkbox and closed row on those pages (header, bottom bar and footer on `/` and `/producer/dashboard` only), and what it opens, two presses deep, at 375 and 1280, is pressed twice 25 ms apart while every write is held in the browser; no write may leave twice. What each press opens is also measured at 200% text. In CI the self-tests run in every E2E run and a seventh of the pages each night, by the date; run it locally before a PR that adds a button that writes. Fix a finding with a lock the second press meets before React re-renders (a ref, or `run(key, …)` of `useAdminAction`), not with `disabled` alone. Not seen: a switch whose two presses send «on» then «off», a write that leaves late (a debounce, a delete with «ביטול»), and a form that refused its values; the test's `pressed` attachment lists it all.
- `flows/_empty-hold.ts` + `flows/72-no-empty-hold.spec.ts` — a box whose min-height ends 24px or more below the last thing drawn in it, once the page is quiet. A hold empty on purpose gets a row in `KNOWN`. A hold right for the CI seed and wrong for production is not seen: hold for what the server said, not for the most there could be.
- `flows/_stable-catalog.ts` — a spec that picks "some business" from `GET /api/producers` filters through `stableCatalog(list)`, which drops the businesses other runs create and delete and those in `SPEC_ONLY_SLUGS`; `pickProducer` already does.
- `flows/_answered-404.ts` — `gotoAfterAnswered404(page, path)` opens a path whose real 404 comes from a backend lookup in `middleware.js` only after a plain request has seen that 404 (the lookup fails open to 200 after 3 s). Add `ANSWERED_404_WAIT_MS` to the test's timeout.
- `flows/_settled-field.ts` — `settledField(page, testId)` waits until exactly one React-owned copy of a field exists before it is filled, or before a block is read (flows/26).
- `flows/_hydrated.ts` — `hydrated(locator, label)` waits until React owns the element before a spec types into or clicks it right after `goto`; before that a typed value is reset and a button has no handler.
- `flows/_tap-steal.ts` — `findTapSteals(page)` reports every spot where the invisible part of one control takes a tap meant for another; axe `target-size` cannot see it. `flows/65-tap-steal-sweep.spec.ts` runs it on `/` and `/producers`. The two allowed cases (Sapir 04/12: the card heart's 6px ring, a submit button over a field of its own form) are in its header.
- `flows/_real-touch.ts` — what a finger does that `locator.click()` does not: `holdWrites`, `rapidTaps`, `fingerDrag` (returns whether it was a real CDP touch drag or DOM events), `chromeBands`, `findCoveredControls`. Used by specs 69-send-once, 70 and 71 (200% text, landscape).
- `flows/_random-taps.ts` + `flows/82-random-taps.spec.ts` — the nightly «monkey». A red night is a real bug until shown otherwise: replay it with `GITHUB_RUN_ID=<run id> npx playwright test 82-random --project=mobile --trace off`, fix the cause, and pin it with a test of its own.
- `flows/_row-menu.ts` — `openRowMenu(trigger)` opens a row's ⋮ (`AdminRowMenu`) once it is still; the menu closes on any scroll. Every admin row-menu spec opens through it.
- `flows/_layout-settled.ts` — `layoutSettled(locator)` waits until the element's box, the scroll offset and the page height are unchanged for 10 frames. Use it before a click into anything that may still be moving (a deep link that is still resolving, a card that just re-rendered): Playwright checks the click's hit target on mousedown only, so a shift between mousedown and mouseup loses the click with no error.
- `flows/_check-settled.ts` — `checkSettled(box)` scrolls a checkbox into view, waits for `layoutSettled`, then ticks it (the register DETAILS ticks go through it). On a failed tick it attaches `check-settled-events`: read that record before changing the helper. A spec that seeds a fake token on the register page also stubs `POST /producer-identity-check`, whose 401 sends the page to `/login`. To run WebKit in the sandbox: `npx playwright install-deps webkit`.
- `flows/_seen.ts` — `expectSeen(locator, label)` asserts what a visitor perceives: in the viewport, opaque with every ancestor, nothing covering its centre. **A new assertion that content is on the screen uses `expectSeen`, not `toBeVisible`**, which counts opacity 0 as visible. Its header lists what it cannot catch; don't use it on a deliberately dimmed state.
- `flows/_flash-detect.ts` — `recordStrips(page, fps)` + `findFlashes`: a horizontal strip that changes and comes back within `maxMs`, the same rule as `scripts/ios-sim/flash_detect.py` (`E2eFlashDetect.test.js`). Start the recorder before the step before the one judged, and wait with `newestFrameVs(refs, after)` until it holds the screen the step starts from. Blind to a band painted in the very frame the page swaps.
- `flows/_save-after-edit.ts` — `clickSaveAfterEdit(page, save)` for every card save on `/producer/dashboard/edit`: the unsaved banner mounts a render after the edit and pushes the cards down. `E2EClickPreconditionGuard.test.js` fails on a bare save click there (`dashboard-locations.spec.ts` is exempt).
- `flows/_pick-city.ts` — `pickCity(scope, typed, option?)`: every register spec picks its town through it. `tapMarker` in `manual/_map-shared.ts` does the same for a map pin under the sheet. `E2EClickPreconditionGuard.test.js` fails on a bare click of either.
- **A dead or unused origin in a spec uses a port below 32768**: one in the OS ephemeral range can be handed to any `listen(0)` in the same run.
- `_redact-reporter.ts` — first in the CI reporter list: cleans env secrets and JWTs out of traces and reports (the repo is public). A new CI reporter goes after it; a report written elsewhere is not cleaned, and neither are pixels.
- `flows/_login-submit-diagnostics.ts` — `watchLoginSubmit(page)` appends to an already-failing login assertion whether the login request left, its status, and the form state. A failed first attempt keeps its trace suite-wide (`retain-on-first-failure`, `PlaywrightTraceGuard.test.js`), so a new flake needs no per-file override. Some specs still set `trace: "retain-on-failure"` for a flake not yet explained; drop it from a file once its flake is closed.

## Authenticated specs — where that coverage actually runs (MEH-999)

`global-setup.ts` provisions `e2e/.auth/{producer,consumer,admin}.json` from the
seeded QA accounts, and a spec opts in with
`test.use({ storageState: "e2e/.auth/<role>.json" })`. **Provisioning is
target-gated** (`global-setup.ts`):

| Target | `DEMO_*_PASSWORD` | Fixtures | Authed specs |
|---|---|---|---|
| localhost, no secrets (a fork, a bare local run) | unset | **not written** | **skip**, with reason |
| localhost (seeded local full stack) | set | written | run |
| `TEST_URL=` staging / preview | set (+ `VERCEL_AUTOMATION_BYPASS_SECRET`) | written | run |
| any remote | **missing** | — | **throws** (never a silent skip) |

The CI job is **row 2**: `e2e.yml` passes the three passwords, so authenticated
coverage runs on every E2E run.

**Any new spec that opts into a storageState MUST guard on the fixture**, or it
turns the default CI run permanently red at fixture setup with
`ENOENT: e2e/.auth/<role>.json`. Two guards exist; copy one:

- `flows/21-account-menu-auth.spec.ts` — `test.skip(isLocal || !fs.existsSync(...))`
- `flows/25-role-reachability.spec.ts` `skipUnlessProvisioned()` — stricter and
- `flows/97-every-form.spec.ts`: every form, nightly, never on staging. A new form or photo field gets a line in `form-list.ts` (`FormListCoverage.test.js`).
  preferred: skips only when the fixture is missing **and** that role's password
  is unset, so a *set* password with a missing fixture still fails loud (real
  provisioning breakage must not hide behind a skip).

## Gotchas
- **Google sign-in in a spec**: our own button opens Google's
  popup through the GIS code client, which no runner can click through.
  Stub it with `flows/_google-code-stub.ts` (`stubGoogleCodeClient` before
  `goto`, then `sendGoogleCode`); `stubCodeSwap` answers the code swap when
  the spec's subject is what comes after it. The old `google.accounts.id`
  singleton is gone with Google's rendered button.
- **`.test` TLD trap**: test fixtures must use `@example.com`,
  not `@e2e.test` — Pydantic email-validator rejects `.test` (RFC 6761).
- **CI rate-limit budget**: shared GitHub Actions runner IPs burn the
  `/auth/register` limiter quota across PRs (HANDOFF.md "Key lessons"
  #2). Don't loop registrations in a single spec.

## Cross-refs
- `frontend/playwright.config.ts` — workers, retries, baseURL, reporter.
- `.github/workflows/e2e.yml` — PR, staging push, nightly and manual triggers.
- `docs/TESTING.md` — pytest + Playwright guide.
- `.claude/rules/testing.md` — pre-merge pipeline order.
