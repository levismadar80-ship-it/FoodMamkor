---
paths:
  - "tests/**"
  - "frontend/e2e/**"
  - "frontend/__tests__/**"
  - "frontend/**/*.test.*"
  - "frontend/**/*.spec.*"
  - "frontend/playwright.config.*"
  - "frontend/vitest.config.*"
  - "scripts/checks/**"
---

# Testing rules for writing specs and tests

Moved out of [testing.md](./testing.md) on 10/12/2026 so they load only when a
test, spec or check file is in play (claude.dev «Unhobbling agent harnesses»,
08/12/2026: always-loaded text is paid for on every turn). Nothing was dropped:
testing.md keeps each heading with a pointer here, and
`rules-inventory-guard.sh` still reads those headings.

---

## Clock-dependent tests seed from the Israel clock (MEH-2290 · MEH-2380)

The code measures days in Asia/Jerusalem (`israel_today()`,
`business_days_waiting`, `astimezone(ISRAEL_TZ)`). A test that feeds it a
timestamp built from the UTC clock is green at most hours and red at one.

- **A datetime "N days ago" is `israel_days_ago(N)`** (`tests/conftest.py`),
  never `datetime.now(timezone.utc) - timedelta(days=N)`: N × 24 h is N Israel
  days only while the UTC offset is the same at both ends. The week after a
  DST switch, 21:00–22:00 UTC, it is N ± 1.
- **A date relative to today is `israel_today() ± timedelta(days=N)`**, never
  `date.today()`: the runner is UTC and Israel is already tomorrow from
  21:00/22:00 UTC. Existing `date.today()` seeds survive on margin only.
- **A hard-coded date compared with the clock freezes the clock** —
  `monkeypatch.setattr(<consumer module>, "israel_today", lambda: date(...))`
  — or it expires (MEH-2290).
- **An exact count over a window is pinned with the clock frozen at the window
  edge** (the two `*_NOW` anchors in `tests/test_admin_queue_sla_aging.py`),
  not only at the hour the suite happens to run.
- Review question: what does this assertion read at 21:30 UTC on the Monday
  after the clock change — late October, and late March?
- **An E2E spec picks an order-sheet day by its date, never its position**
  (`pickDay(sheet, israelDayPlus(n))`, `frontend/e2e/flows/_delivery-days-shared.ts`).
  The day row starts with today only while today still has a time left, so
  «the third day» moves with the hour: three staging reds on 04/12 (MEH-4186).
  `scripts/checks/e2e-order-day-guard.sh` fails a positional pick.
- `scripts/checks/test-clock-guard.sh` (blocking since MEH-3160; warn-only
  before, MEH-2382) fails on any `date.today()` in `tests/`; `guard-ok:
  <reason>` within ±1 line is the escape hatch. `israel-clock-guard.sh` does
  the same for a private Israel formatter in `frontend/`.

---

## `networkidle` is banned in specs (MEH-215)

No **unbounded** `waitForLoadState("networkidle")` / `waitUntil: "networkidle"`
in `e2e/flows/**` or `e2e/visual/**` (the globs `playwright.config.ts` runs).
The only sanctioned form is a bounded, caught wait
(`e2e/visual/parity.spec.ts`, ~5 s) — don't "fix" it. `scripts/checks/prose-rules-guard.sh` (R5)
fails a `networkidle` in those globs with no `timeout` in its statement. The `timeout` is the
operative half; a bare `.catch` is not enough. To prove something did **not**
happen, await the unwanted event with a bound and require it times out. To
wait for readiness, gate on that thing (`data-testid`, response, URL). The
Cloudinary-401 cause is unestablished — don't state it as fact.
Only CI-run specs matter; don't bulk-"fix" the `qa-*.mjs` probes (deleted by
MEH-3614 — restore from git, [media-archive.md](../../docs/media-archive.md)).

---

## E2E flake prevention — four shapes that kept staging red (MEH-2972)

With ~1,550 tests, a tiny per-test flake rate makes most full runs red. Review
every new E2E assertion for these shapes (a fifth, MEH-3449, a sixth,
MEH-3486 · MEH-3488, and a seventh, MEH-4408, added since):

**A changed spec is burned in on its PR (MEH-4371).** The `e2e-burn-in` job
of `e2e.yml` runs every spec the PR adds or changes (at most 3) ten times (fewer for a large spec) on
desktop and mobile, retries 0. It does not block yet; a red burn-in is a flake
found before it lands, and the flaky rules below (MEH-4365) apply to it. To
run it locally: `npx playwright test <spec> --project=desktop
--project=mobile --repeat-each=10 --retries=0`.

- **No wall-clock budget on a CI runner.** "X within N ms" fails on a loaded
  runner with no product change. Count frames (`requestAnimationFrame` ticks)
  or assert ordering. `manual/join.spec.ts` swipe test is the worked case.
- **Read a recorded-writes array only after a state that only the save can
  produce,** or with `expect.poll`. A UI assertion that is also true BEFORE the
  action passes instantly; an optimistic UI shows the result before the request
  is sent. Both read the array too early (`dashboard-locations` «קבעו כראשי»,
  `dashboard-manage-events` cancel/reactivate).
- **A stubbed spec goes stale when the product adds a new `/api` read.** When a
  PR adds a fetch to a page, grep the specs that stub that page and stub it too.
- **Playwright's own best practices are linted (MEH-4707, Sapir 17/12).**
  `scripts/checks/e2e-playwright-lint-ratchet.mjs` runs eslint-plugin-playwright's
  recommended set on all of `frontend/e2e`, at zero findings: any new one fails. Wait for
  the outcome with a web-first assertion (`await expect(locator).toHaveCount(n)`,
  `toHaveAttribute`, `toBeHidden`), not `waitForTimeout` or a value read once
  (`expect(await loc.count()).toBe(n)`). A wait whose subject is time itself (a
  thing must NOT happen within a window, a stability check) stays, with
  `// eslint-disable-next-line playwright/no-wait-for-timeout -- <why>`.
  `forbidOnly` fails a CI run that carries a `test.only`.
  The same run holds one house rule, `e2e-sticky/visible-before-click`
  (MEH-3880, `frontend/eslint-rules/e2e-sticky.mjs`): a click on a sticky or
  fixed control (its testid list) needs a hard `await expect(x).toBeInViewport()`
  (or the house `await expectSeen(x)`) before it in the same block, after the last scroll, as a statement of its own on
  the click's own locator (not unawaited, not in a callback, not a parent). PR #6576: Playwright's click
  retry scrolled the sticky header button into view and the page jumped.
- **The whole CI suite comes from one IP.** Per-IP limits (120/min on events
  and group-buys) answer 429 to nav-gate reads; MEH-2947 is the durable fix.
  Don't add a per-page-load read without checking its limit.

- **A click into a moving element can be lost with no error (MEH-3449).**
  Playwright checks the hit target on the first pointer event only; a layout
  shift between mousedown and mouseup sends `click` to a common ancestor and
  the handler never runs, while the click "succeeds". Before clicking into a
  deep-linked or just-re-rendered card, gate on `layoutSettled`
  (`e2e/flows/_layout-settled.ts`). The symptom is a write or request that
  "never left the browser", first attempt only. A save click on
  `/producer/dashboard/edit` goes through `clickSaveAfterEdit`
  (`e2e/flows/_save-after-edit.ts`, MEH-3685): the unsaved banner mounts a
  render after the edit and shifts every card, so `layoutSettled` alone can
  run before it.

- **Hit-test before a click into a layered screen, and prove a pick landed
  (MEH-3486 · MEH-3488).** A click on an element under a sheet or a pill times
  out after 20 s on the device whose geometry covers it and passes everywhere
  else (measured 20/11: Chromium's click retry scrolled the Leaflet pane and
  rescued it, so only WebKit went red). Use the
  spec's helper (`tapMarker` in `manual/_map-shared.ts`, `pickCity` in
  `flows/_pick-city.ts`); `E2EClickPreconditionGuard.test.js` holds both.

- **A seeded row's id is read at run time, never copied from the CI seed
  (MEH-4408).** CI's database is fresh, so its ids follow the seed's order;
  staging's grew by hand and numbers the same rows differently. On 07/12
  `?category=1&category=4` (meat and dairy in CI) went red on staging only,
  where dairy is 2 (#5964, fixed by #5980). Take the id by slug or name from
  the API (`resolveCategoryIds` + `catQuery` in `manual/producers.spec.ts`), or
  from the row the test created. `scripts/checks/e2e-seeded-id-guard.sh` fails
  a navigation or request in `frontend/e2e/` with a numeric id of a seeded
  entity; a call that only a `page.route` stub answers takes `guard-ok:
  <reason>`. It cannot see an id held in a constant.

- **Swap stubs by adding a route, never with `page.unrouteAll()` (MEH-3880).**
  It also removes the fixture's routes (the unstubbed-`/me` guard, the
  email-status answer, Cloudinary); the 401 that follows ends a fake session at
  random. The newest matching route wins, so registering the new stub is the
  whole swap. `scripts/checks/e2e-unroute-all-guard.sh` fails a call.

---

## vitest: a findBy* spends its 1 s on the work, not on a wall clock (MEH-4431)

- **A role query on a whole page is scoped first.** `screen.findByRole` on the
  admin edit page (447 elements) costs ~170 ms per poll, because it computes an
  accessible name for every element; a loaded runner fitted one or two polls
  into the 1 s budget and went red (#6003; old test red 4/6 under CPU load,
  scoped 0/6). Find the section by test id, then `within(section).findByRole`.
- **A real delay inside a findBy is a wall-clock budget.** To make time pass
  inside a request, freeze `Date` (`vi.useFakeTimers({ toFake: ["Date"] })`)
  and move it with `vi.setSystemTime`, never `setTimeout(…, 700)`.
- **Every waitFor / findBy* gets a last check after its 1 s timer**
  (`frontend/__tests__/helpers/waitfor-last-check.js`, loaded by `setup.js`).
  dom-testing-library rejects the moment its timer fires, so a worker pause
  failed a wait whose answer was one event-loop turn away (CI run
  49590841875). The last check runs on up to 20 turns of already-queued work,
  not on a clock, so it is not a budget raise. A wait it saved prints
  `[waitfor-last-check] saved after N turn(s): <test>` on stderr: that test
  lost its 1 s to a pause, so read it like a flaky warning. Keep a waitFor
  callback free of side effects (it may run 20 more times).
  `WaitForLastCheck.test.js` goes red if a version stops waitFor or findBy*
  from reading the patched function.
- **A failed vitest test reports sampled timer lateness**
  (`frontend/__tests__/helpers/stall-report.js`, loaded by `setup.js`,
  MEH-4365 follow-up). `[stall-report]` freezes the observation at failure
  notification, including test/hook time, and does not diagnose its cause.
  A callback may be late because JS blocked the loop, GC or runner scheduling.
  A small sample does not prove the code was waiting; compare exact failing
  evidence before rewriting a test. No timeout or retry changes.
- **A shared test helper or a setup-file patch is written against the
  questions in `.claude/commands/adversarial-review.md` «Extra step for PRs
  that add a shared test helper»**, before the review, not after it.
- No gate can hold this without flaking itself, so the measurement is a tool:
  `npx vitest run --config scripts/slow-finds/vitest.config.mjs` (from
  `frontend/`) logs every wait over 400 ms. Measured 08/12 on the whole suite:
  the two above were the only default-budget waits over 600 ms.
- **Waiting for a call that needs several renders awaits the call.**
  `waitFor` fails when its 1 s timer fires, with no last check, so a pause of
  the worker lands before React's next render (CI run 49590841875). Use
  `nextCall` + `untilCalled` (`frontend/__tests__/helpers/next-call.js`); it
  fails at the test timeout if the call never comes.
