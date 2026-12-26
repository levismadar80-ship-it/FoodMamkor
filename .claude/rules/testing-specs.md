---
paths:
  - "tests/**"
  - "frontend/e2e/**"
  - "frontend/__tests__/**"
  - "frontend/**/*.test.*"
  - "frontend/**/*.spec.*"
  - "frontend/playwright.config.*"
  - "frontend/scripts/qa-*.mjs"
  - "scripts/qa/**"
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

## Three questions before a new test file (MEH-4467)

In the 30 days to 24/12/2026 the suite grew from 1,768 to 3,012 test files, as
fast as the product code, and 46 were deleted. Each one costs CI time on every
full run and a read whenever the code it covers changes. Before creating one, answer them in the PR body
(`New tests:`; `reuse-line-guard.sh` warns when the line is missing):

1. **Which existing test file covers this code?** Search for the function,
   route or component with `python3 scripts/code_index.py <words>` (code, browser
   checks, scripts and tests; try a synonym too). If one does, the
   case goes there. A new file is for code no file covers.
2. **What real failure does it catch?** Name how a user, a caller or a later
   edit gets into that state. If nothing can, there is no test to write. A test
   that would only fail when someone rewords or reorders the code on purpose
   is not one either («A test runs the code; it does not read it as text»).
3. **Can that failure come back?** (Sapir 25/12/2026.) Only a check that guards
   against a failure that can return is kept. A one-off (did this migration copy
   every row, did this change break the page today) runs from the scratchpad
   (workflow rule 42), its result goes to the PR or to `docs/checks/`
   (`python scripts/ops/check_tracker.py mark`), and the script is not committed.

A case that repeats an existing one with another value is a parameter of it
(`pytest.mark.parametrize`, `it.each`). A test whose code was deleted is deleted
in the same PR. This never justifies dropping a test that still catches
something (workflow rule 32).

### Monthly clean-up of tests (Sapir 25/12/2026)

The report of the 1st (`scripts/ops/quality_report.py`, in the issue «בדיקות
חודשיות») counts test files added and deleted, and lists the pairs that share the
most lines. The thread that takes the issue goes through that list, in its own PR:

- **Read both files.** Shared set-up alone moves to a helper; two files on one
  subject become one; cases that differ by a value become a parameter. Two files
  that check different things stay, and that is a valid result.
- **Prove a case is spare before deleting it.** Break the code it guards on
  purpose, the way the case describes: the case and the test that stays must both
  fail. Delete, break again: the one that stays still fails. Not proven → it
  stays. A test whose code is gone needs no proof.
- **The PR body says it:** `Removed tests: <file> — <what was broken, which test
  failed>` (`reuse-line-guard.sh` warns when a deleted test file has no such line).
  In one study about a fifth of the deletions of tests that looked spare lost
  coverage (hifromajay.github.io/papers/msr25.pdf, summary only).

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
of `e2e.yml` (once the PR has `merge-queue` or `run-e2e`, and on the batch, MEH-4782) runs every spec the PR adds or changes (at most 3) ten times (fewer for a large spec) on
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
- **Open a business card by its name or photo, not by its middle.** A click on
  the whole `producer-card` lands on its centre, and on desktop a wide badge
  can sit there: the badge opens its explanation and no page opens, which reads
  as a frozen click (24/12, run 51556655301). Click
  `card.getByRole("heading", { level: 3 })` or `producer-card-media`.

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

---

<!-- Moved from testing.md (MEH-4736): headings and text unchanged -->

## A test runs the code; it does not read it as text (MEH-3531)

A test that opens a source file and asserts a string is in it (`readFileSync`
on `components/**`, `read_text()` on `backend/app/**`) breaks on every
refactor and passes on most bugs; Google calls it a change-detector test.

- **New test → behaviour.** Render, call, request, then assert what came out.
  Read source text only where nothing runs it (a config shape, a registry
  entry, a docs link) — and say so in one comment line.
- **An existing source-text test that breaks** is replaced by a behavioural
  test or by a lint rule, not patched to the new text.
- A guard in `scripts/checks/` is source-text by nature and is not covered
  here.

---

## Text that says what the site does is backed by code (MEH-4406)

Every string in the namespaces that explain the site (`CLAIM_NAMESPACES` in
`frontend/__tests__/SiteClaimsEnforced.test.js`: /join, /about, the pricing
page, the guides, the business-features list, the home page, …) and every FAQ
answer anywhere is in `frontend/__tests__/site-claims/ledger.js` (the guides and
/about/for-businesses in `ledger-guides.js` beside it), split into
claims, each held by an inline check on a real module or by a named vitest /
pytest that CI runs (a heading or question says why it has none, `noClaim`);
or it is still in `site-claims/unbacked.txt`, a ratchet that only shrinks.
The test fails on new text with no claims, a backed string whose text changed
(its sha), an unbacked string whose text changed, and a claim whose check
fails or names a test that is gone. Sapir 14/12: «תוודא שכל התשובות נאכפות
בקוד … בלי שאני אצטרך להגיד לך», «בכללי באתר, לא רק בשאלות הנפוצות». A
claim with no code to hold it («האתר עוד גדל») is left out or said as an
opinion, never written as a fact. The other direction (code changes, text
does not) is `text-map-guard.sh` plus the claims that run. Whether the claims
cover every sentence, the rule-5a reviewer reads.

## Tests that pass for the wrong reason (MEH-3295)

**A test input is never edited so the test passes (Sapir 10/12).** When a
realistic input fails, the code is fixed. Adding a digit next to a time
written in words («שעתיים וחצי, שעה 2.5») hid the pricing reader's bug
from every run. A fixture that stands for what users write is copied from
what a user wrote (workflow rule 47).

A green test is evidence only if it would go red when the code broke. Four
mechanical checks, then one rule for the threads:

- **A vitest test with no `expect` fails** (`expect.requireAssertions`).
  "Does not throw" is `expect(() => fn()).not.toThrow()`. Never switch it off.
- **`scripts/checks/test-honesty-guard.sh`** (blocking; its header lists what
  it fails). "Not raising is the behaviour" → `# no-assert: <reason>`.
  `test-honesty-baseline.txt` only shrinks.
- **Mutation testing on the money-and-permissions set** (`[tool.mutmut]
  only_mutate` in `backend/pyproject.toml`). A PR that changes one of those
  files runs `bash scripts/mutation/run.sh` (≈2 h) and pastes its table under
  `## Mutation`; `mutation-guard.sh` fails without it, and since MEH-4448 also
  fails a section with no `TOTAL |` line or with a VOID / INCOMPLETE verdict: a
  run that did not run is fixed, never written up as «not measured». Every `NEW SURVIVOR` is
  killed by a new test or explained in `backend/mutation-survivors.txt`.
- **Property tests for pure money and date math** (Hypothesis,
  `tests/test_meh3295_properties.py`). A new fee, rounding, cap or
  business-day function gets a rule checked against an independent oracle,
  not only examples.
- A strict xfail or skip whose card is Done/Canceled has outlived its reason:
  the weekly scan opens a card for it.

---

## A sweep of "every page" starts from the route table (design pass 3, 10/12)

A design or QA pass that claims to cover the whole site takes its page list
from the route table in `docs/FEATURES.md`, never from the menus or memory.
The table is complete by construction (`features-route-guard.sh` fails a PR
that adds a page without a row). Pages reached only from an email or WhatsApp
link appear in no menu. On 10/12 a list built from the menus said «67 pages»
and missed 37 of the 108 that were not the owner dashboard or `dev/`.

- Every row gets a sample URL that was opened, or `skip <route> -- <reason>`.
  `node scripts/qa/sweep-coverage.mjs <list>` names every route with neither
  and exits 1. Its self-test: `node --test scripts/qa/sweep-coverage.test.mjs`.
- The runner is `node scripts/qa/discovery-sweep.mjs --base <url>` (15/12):
  it opens every row at 390, 768, 1024 and 1280, measures each screen and
  compares the widths, writes that list
  and `flagged.md`, and prints this coverage line. What it measures and what
  the reader still checks by eye: `docs/qa/discovery-page-checklist.md`.
- A page that answered 404 or showed the not-found page was not checked. A
  local seed without that category, diet or region does not count as the page
  working: seed it, or say which pages were not seen. Measured 10/12:
  `/producers/bakery` was 404 locally (the seed has no «bakery»), and pass 2
  counted it as checked.
- The count in the reply comes from the tool's line («routes in
  docs/FEATURES.md: N · covered … · not covered …»), not from the list's
  length.

## QA-artifacts screenshot size discipline (MEH-1156)

### QA screenshots live outside the repo (MEH-3534 — the 2 MB-per-PR cap is now 0)

Screenshots and recordings are **never committed**. 242 MB of them had reached
the tip of staging by 20/11; the old ones are in history at the commit named in
[docs/media-archive.md](../../docs/media-archive.md).

- Capture into `qa-artifacts/MEH-XXXX/` as before (the `qa-*.mjs` scripts
  write there; `.gitignore` keeps the images out), compress with
  `node scripts/compress-qa-screenshots.mjs qa-artifacts/MEH-XXXX/` (from
  `frontend/`; WebP q80, ≤ 1440 px), **read** them, then upload them to the
  card's evidence folder `QA-evidence/MEH-XXXX` in the project Drive (parent
  folder id `16cZYv36Y0EoMTCzggHXZU-d2xvPLn4MW`; Google Drive connector,
  `create_file` with a file reference; Sapir's choice 21/11).
- The PR body carries `Screenshots: <https link to that folder>` (or a
  `## Screenshots` section with the links). `pr-evidence-guard.sh` checks it
  for every UI PR (rule 23).
- `scripts/checks/heavy-media-guard.sh` fails any image or video tracked
  outside `frontend/public/`, `frontend/e2e/visual/`,
  `logo/` and `docs/research/screenshots/2026-05/`. A new folder that the
  product or a test really reads goes into its `ALLOW_RE`, with the reason.
- Text evidence (`.md`, `.json`, `.log`) still goes in `qa-artifacts/MEH-XXXX/`.
- No Drive connector in the session → say so in the PR body, describe what
  each screenshot showed, and leave the `Screenshots:` line for the session
  that can upload; never commit the images to get past the guard.

---

## Running the tests a change affects: one command (MEH-4453)

`python scripts/test_related.py` runs the tests a change can affect: files
changed vs `origin/staging` plus the working tree, or the files named. Frontend
goes to `vitest related --run` (vitest walks imports itself); backend picks
every `tests/test_*.py` that imports a changed `app.*` module or a module that
imports one (`--deep`: any distance; `app.main` and `app.router_registry` never
spread a change); a changed `tests/conftest.py` or other non-`test_*` file
under `tests/` runs the whole backend suite; a changed `scripts/checks/*` runs
`run-all.sh`; a backend or frontend file it cannot map is named, never
skipped in silence. Paths are read from where the command runs. `--list`
prints without running. Use it instead of grepping for tests by hand. It is a
fast first pass, not the full suite: CI still runs everything, and a test that
reaches the change only through the HTTP client is not picked.

---

## Every new guard test must be shown failing (MEH-1619)

- Every new/strengthened assertion ships with a **demonstrated failing run**:
  break the guarded thing → red, restore → green; both outcomes in the PR body.
- **The construction must discriminate:** would the OLD assertion have passed
  it? If not, the run is not evidence for the change.
- A classifier ships a **self-test** run first, against the **real**
  implementation (never a copy), with at least one case **anchored to a real
  repo file** (MEH-1909). After synthetic cases pass, run the probe over the
  real corpus and **read the output**, not the exit code.
- Prefer `&&` over `||` between cues; split checks so the failure names the
  missing cue.
- An assertion entailed by the lines above it (or by its own filter) is not a
  check — delete it. Assert counts that the change under test can falsify.
- A guard that consults its own subject (`count()===0 → skip`, `if (!el)
  return`) can never fail; gate on something the product cannot move (project
  name, env var, fixture). Review question: if the element vanished, does this
  go red? In `frontend/e2e/**/*.spec.*` this is held by
  `scripts/checks/e2e-self-skip-ratchet.mjs` + `e2e-self-skip-guard.sh`
  (MEH-3520; an allowed skip takes `// eslint-disable-next-line <rule> --
  <reason>`). Blind spots: an alias (`const t = test`), a `try/catch` around an
  `expect`, a loop that runs zero times.
- A green VRT is not evidence the frame is unchanged (2% tolerance swallows
  copy changes; a pass writes no PNG) — read the rendered text. Tolerance is
  MEH-1765's call only.
- **Restoring an old artifact is not ratification.** Before restoring a
  baseline (or reusing any audited artifact: lock hash, cache, verdict,
  benchmark, screenshot), count what changed since its capture; if not zero,
  **reproduce, don't restore**. Record the as-of next to artifacts.
- Regen by label: [docs/ci/vrt-label-trigger.patch.md](../../docs/ci/vrt-label-trigger.patch.md).

---

## A green that has two possible causes is not a signal

**Check the instrument before the claim.** Before a claim rests on a tool's
output, run that tool once against a case whose answer you already know — that
validates both its green and its red. Read the spec before measuring a
documented system; then check the spec covers the exact token you use.

- Name at least one *other* world where this check is green; if you can, it
  doesn't discriminate yet.
- For any stored reference (baseline, golden file, fixture, hash) ask whether
  reference and subject could be wrong **together**.
- A green that appears the moment a bug is fixed elsewhere is a defect report
  about the check.
- A CI aggregator's `skipped` reads like `success` — a skip it enforces must
  have *run*.
- A citation in a rules file must resolve — check it (`get_issue`) when you
  write it; archived ≠ never existed.
- **A probe must not count itself.** Never `pgrep -f` / `pkill -f` (the invoking
  shell matches). Use `ps -eo pid,comm | grep -iE "node|next"` (control:
  `ps -eo pid,comm | wc -l` is in the tens); `pgrep -x` only for names ≤ 15
  chars. Prefer `run_in_background` over `&` + kill. Verify what the writer
  actually is before killing anything.

### A probe whose null output is also its reassuring output is not evidence

`(none)` / `0 findings` / `no rows` also means "never ran". Such a probe ships
with a **control** that exercises a path known to produce output, runs first,
and fails loudly saying every null in the run is void. Review question: if this
probe were dead, what would it print?

### A bug found by a probe is reported only through `verifyFinding` (MEH-3814)

A thread reports a bug it measured on staging or a preview (to Sapir, in a
card, in a PR) only from the result of `verifyFinding` in
`frontend/e2e/_verify-finding.mjs`. That function runs a known-bug control and
a known-clean control first, then 3 runs, and calls the finding `confirmed`
only if all 3 show the bug and each saved its own screenshot file. Any other verdict
is reported with its label, «חשד, לא מאומת». Measure after `waitForStable`
(counted in frames), not after a fixed wait. Click through `clickInView`,
which throws instead of letting Playwright scroll to the element first.
Precedent, 24/11: a single sweep clicked an off-screen card. Playwright
scrolled to it, and the card's own position (388/250) was reported as a lost
scroll position (MEH-3810).

---

## The artifact that asserts coverage is the one least likely to be checked

A docstring, a count in a log line, a test-case name each read as verification
and are none. **Derive counts** (`len(ran)`), never state them; **name a case
after the input it covers**, not its class; when a reviewer names two sites,
**grep for the third**; show the guard failing against the old code before
claiming it guards.

### Corollary — the control itself is an artifact, and it lies the same way

A red for the wrong reason (invocation error, wrong cwd) is not discrimination;
a no-op edit can print exactly what a working count would. Ask: did the
evidence actually run, against what I think it ran against?

### Why this is stated as a rule and not an anecdote — the count is the argument

Eight instances in one week (August 2026), the first four:

1. **MEH-1909** — `ast` probe, `None` for all 14 real revisions.
2. **ORDERS §3.0 (10/08)** — DNS probe whose own control also returned zero.
3. **ORDERS §3.0 (10/08)** — routes inventory and self-test built on one wrong guess.
4. **#2786 (11/08)** — six "successful" PNGs of an error boundary.

---

## Guarded registries — path-drift validator (MEH-1030)

`scripts/validate-registry-paths.py` (pre-commit) asserts every path listed in
`.claude/central-components.json` and the `PATH EXCEPTIONS` section of
`.claude/hooks/rtl-allowlist.txt` still resolves. Adding a registry takes
**both** steps: an entry in `REGISTRIES` in the script **and** its path in the
hook's `files:` regex in `.pre-commit-config.yaml`.

---

## Driving Playwright against staging from the CC sandbox — TLS **and** the protection bypass

A harness pointed at staging needs both; either alone measures nothing.

### 1. Cap TLS at 1.2

`chromium.launch({ args: ["--ssl-version-max=tls1.2"] })` — sandbox only.
Without it: `ERR_CONNECTION_CLOSED`/`RESET`, which reads like an outage.

### 2. Send the Vercel Deployment Protection headers

Once, from an API request, to get the bypass cookie (MEH-3607):
`await scopeBypassToOrigin(context, BASE, { "x-vercel-protection-bypass":
process.env.VERCEL_AUTOMATION_BYPASS_SECRET })` from
`frontend/e2e/_bypass-scope.mjs`, once per browser context, before the first
`goto`. It sends the secret once, from an API request with no redirects, and
Vercel answers with a host-only `_vercel_jwt` cookie, so the browser never
holds the secret. An API-only harness uses `request.newContext({ baseURL })`
with the header, which reaches the target only. Control: `/he` → 200 with the
cookie, 302 → `vercel.com/sso-api` without.

**Never put the secret in a browser context's `extraHTTPHeaders`.** It goes to
every host the page loads (map tiles, Cloudinary, analytics). A
`route.fallback({ headers })` on the origin is not enough either, because the
header follows a redirect to another origin (MEH-3607, reproduced 21/11).
`scripts/checks/bypass-scope-guard.sh` (Repo guards) blocks the first form.
`staging.mehamakor.online` answers 307 to `staging.mehamakor.co.il`, and the
helper sets the cookie on the host where the redirects stop.
Never write the secret to a file, commit, PR body or log.

### 3. Log in as a seeded demo account — a screen behind login is checked, not skipped (MEH-3140)

Staging carries three QA users. Their passwords are CI secrets, and in a session's env only when its cloud environment sets them (21/12: set in one environment, missing in another; check `env | grep -c '^DEMO_'`):

| Role | Account | Password env var |
|---|---|---|
| business owner (`/producer/dashboard`) | `demo-owner@example.com` | `DEMO_OWNER_PASSWORD` |
| consumer | `demo-consumer@example.com` | `DEMO_CONSUMER_PASSWORD` |
| admin (`/admin`) | `demo-admin@example.com` | `DEMO_ADMIN_PASSWORD` |

Log in inside the same Playwright context (fill `/login`, or POST
`/api/auth/login` as `frontend/e2e/global-setup.ts` does); a token fetched with
curl fails the fingerprint check. `/auth/login` is 5/minute per IP, plus 10 failed attempts per address in 15 minutes (MEH-3372) — one login
per role per run. Never write "I could not see the dashboard / admin": check it
on the demo account, or say which step failed. If a login is refused, that is a
finding to report (the E2E run logs in with the same three on every staging
push). Staging only — the seed refuses production. Details:
[docs/DEPLOYMENT.md](../../docs/DEPLOYMENT.md) «Staging QA auth fixtures».
`DemoAccountsRuleSync.test.js` keeps this table equal to `global-setup.ts`.

### Corollary — a Railway `000` from the sandbox is NOT an outage

`*.up.railway.app` is egress-blocked here. Probe the backend through
`staging.mehamakor.co.il/api/…` with the headers above.
