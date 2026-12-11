# Testing rules

Rules 5, 5a, 20 and the pre-merge pipeline. Incidents and measurements live
verbatim in [docs/rules-history/testing.md](../../docs/rules-history/testing.md)
(to 26/10) and [2026-11-13/testing.md](../../docs/rules-history/2026-11-13/testing.md)
(to 13/11) — same headings; read them before re-opening a rule.

---

## Rule 5 — Tests before implementation

Failing test first (pytest backend, playwright/component frontend), then make
it pass. See [docs/TESTING.md](../../docs/TESTING.md).

### Frontend critical flows — Playwright test required before writing code

login / register · WhatsApp button click · פרסום מוצר שכנה · טופס הרשמת עסק.

### NOT required for

Styling, color/spacing tweaks, minor UI adjustments.

### Test dummy URLs must be real backend routes with a matching method

`scripts/check_api_contract.py` (Deploy gate) scans `frontend/__tests__/**` too.
Use a real route with the verb you call (`GET /auth/me`, not PATCH-only
`/users/me`). Before pushing: `python scripts/check_api_contract.py` → 0
mismatches, 0 orphans.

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

**A flaky warning on staging gets a Linear card the same day; CI opens it (MEH-4374, `scripts/ci/flaky-to-linear.mjs`, due in 14 days, or a comment on the open card; without `LINEAR_API_KEY` it only logs and the card is opened by hand).** From the
MEH-2972 workflow change on, a test that passes only on retry no longer fails a
staging or nightly run; `e2e-report` prints a `::warning::` with the count
instead. That trade only holds if every warning becomes a card — name the test
and the line, and link the run.
**A card is not the end: the session that sees a flake fixes it (Sapir 06/12,
MEH-4365).** On a PR run, staging or the nightly, a test that passed only on
retry is fixed at the root the same day by the session that saw it, unasked:
reproduce it (`--repeat-each`, retries 0; a local copy of the CI stack when
staging is out of reach), find the cause, fix the cause. More retries, a longer
timeout or a skip is not a fix. A session that cannot do it asks for a fix
thread the same day. Industry: GitHub files the issue itself and assigns the
last author of the test (github.blog «Reducing flaky builds by 18x»);
Atlassian's Flakinator quarantines and notifies the owning team.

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
- No gate can hold this without flaking itself, so the measurement is a tool:
  `npx vitest run --config scripts/slow-finds/vitest.config.mjs` (from
  `frontend/`) logs every wait over 400 ms. Measured 08/12 on the whole suite:
  the two above were the only default-budget waits over 600 ms.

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
  files runs `bash scripts/mutation/run.sh` (≈1 h) and pastes its table under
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

## Rule 5a — Adversarial review before every merge to staging

Run `/adversarial-review` on all changed files; fix every REFEREE verdict before
the PR. The independent pass is a **fresh reviewer subagent** given the diff and
the card's acceptance_criteria; its findings are fixed or answered in the PR. Its
brief always asks one more question: which docs describe what this diff changed
(rule 11), and were they updated in it (MEH-3192 — no guard can see this); and which sentence a business or a customer reads on the site (the FAQs, /join, emails, the chat prompt) this diff makes untrue (MEH-4459, Sapir 08/12: «איך זה לא התבסס על הקוד?»). It
also asks whether a new component or helper in the diff already exists under
another name (`docs/CODE_INDEX.md`, the `frontend/components/CLAUDE.md` catalog),
or shows a concept a second feature now shows, which the rule of two moves to
`ui/` (MEH-3612; a re-implementation in other words passes `clone-ratchet`). The
`claude[bot]` CI review is off since 08/11 (Sapir, until MEH-569) — don't wait for
its comment. `auth.py` / `upload.py` / permissions / `backend/app/routers/**` also get
the built-in `/security-review`, and `auth.py` / `upload.py` / permissions a
web-search CVE check ([security.md](./security.md)).

**The cold read: Hebrew copy is read by someone who did not write it (MEH-4124, Sapir 10/12).**
A PR that adds or changes Hebrew in `frontend/messages/he.json` gets a reader that
did not write the copy: a fresh subagent, given only the strings of each screen the
diff touches (every string on that screen, the old ones next to the new, never the
code). As a business owner or a customer, it says in its own words what each string
asks or tells. A string it explains wrongly, or one whose «ממנה» / «הזאת» / «זה»
points at nothing on the screen, is rewritten and read again. The PR body records it:
`Cold read: <who read, which screens, N strings, M fixed>`
(`hebrew-copy-skills-guard.sh`, blocking from 17/12). Why a second reader: the
author knows what she meant, so her own words always read as clear to her; the
skills (`hebrew-content-writer`, `clarify`) let the author check herself, and on
10/12 the pricing calculator passed both and still shipped «כמה יחידות יוצאות
ממנה» and «לאן הולך המחיר». Industry: GOV.UK «2i», no content goes live before a
second person who did not write it reads it; GOV.UK and 18F test words by asking a
reader what a sentence means. The persona pass chosen on 04/12 (MEH-4320) lived
only in project memory and never ran again; this is that pass, written down.

**RED-tier PRs: the fresh reviewer runs on Fable (Sapir 15/11, MEH-3271).** For a
RED-tier PR (auth, schema/Alembic, security, central components, prod — ADR-016)
the rule-5a reviewer subagent is started with `model: "fable"`. If Fable is
refused or its usage is exhausted, run the same reviewer on Opus and say so in
the PR body — never skip the review. YELLOW/GREEN keep the default reviewer.

**Round cap (MEH-2334):** if a 3rd adversarial round on one PR still produces new
findings, stop the fix loop and hand Sapir the remaining findings as one list,
never dropped.

---

## Rule 20 — Review order: CI before adversarial (mandatory)

`npm run build → pytest tests/test_api.py → /adversarial-review → merge`.
Never adversarial before CI passes.

### Exception — central components

`MapClient.jsx`, `ProducerDetail`, `main.py` (`.claude/central-components.json`):
run adversarial even if the build fails.

---

## Definition of Done (every PR, no exceptions)

- [ ] `npm run build` passes
- [ ] `pytest tests/test_api.py` passes
- [ ] `/adversarial-review` עבר — all REFEREE verdicts fixed

---

## Required status checks + docs-only merge (MEH-716)

`protect-staging` (ruleset 15240090) requires exactly two aggregators:
`CI gate` and `Deploy gate`. Named jobs skip on docs/config-only diffs and a
skipped leg still aggregates to success — docs-only PRs merge with no override
and **don't poll E2E**. `Playwright E2E` runs on a PR whose diff touches the
frontend or backend paths, or that carries the `run-e2e` label (MEH-2956 —
until then label-only, MEH-2779; staging pushes always); a PR whose frontend
files are all unit tests does not count as touching the frontend (MEH-3694).
A workflow edit runs the frontend legs only when it is `pr-checks.yml` itself,
the deploy legs only for `deploy.yml`, and the backend legs for any `.github/`
change (pytest reads the crons). `Playwright E2E` carries no ruleset vote:
the `E2E gate` aggregator is applied (`docs/ci/e2e-gate.patch.md`), and adding
it to the ruleset was decided against (ADR-028, amendment 27/07). So with
auto-merge armed a PR lands on the two gates
alone — an instruction like "wait for N green E2E runs" is enforced only by
**not arming auto-merge** until it is checked. A release PR (base `main`) gets
the same E2E run since 20/11 (MEH-1932); before that GitHub never created one. "Waiting for status / expected"
right after a push = gates still registering; retry once. Re-measure any
as-of claim here before acting on it.

**Label and body events reuse the code run (MEH-4173).** On `labeled`,
`unlabeled` and `edited`, the `reuse` step of `Paths filter` looks for a
finished earlier `pr-checks.yml` run on the same head commit and the same base
tip. When it has a success or failure for every heavy leg this stack enforces
(build, pytest, ruff, mypy, vitest, knip, tsc, seed coverage, pip-audit), those
jobs skip and `CI gate` reads them from that run. A run whose own `Paths
filter` failed is not read (MEH-4545: its skipped shards made the aggregators
report `failure`). Otherwise every leg runs, as before. Workflow rule 46: open as a draft, then mark ready once.
**Since MEH-4226 such an event waits for the code run instead of running beside
it.** When a leg is missing, the reuse step waits (up to 35 minutes, `Paths
filter` timeout 45) for the runs of the same commit that were created before
it, and stops as soon as every leg has a result. A label or body run no longer
cancels the one before it: it waits in the queue. If the PR head moves while it
waits, it stops red on that old commit; the new push's run decides. Private
mode never waits (one runner). **E2E skips on a draft PR (MEH-4226):**
`ready_for_review` starts the suite, so on a draft no `E2E gate` is posted.
**A run started while the PR was a draft does not overwrite the ready verdict
(MEH-4178).** Its legs skip on the draft payload, and the queue can finish it
after the `ready_for_review` run (other concurrency group, MEH-1653). When the
PR is ready by then, its `CI gate` copies the newest finished `CI gate` of a
`pull_request` run of the same commit in which `Env drift` executed. A red is
copied as red; a ready run still running, or none at all, means red until that
run posts. So `Env drift` executing is load-bearing: it marks a run with the PR
ready.
**Two CI modes (MEH-3453), decided per run** (private = private repo or
`CI_MODE=private`). Private runs on Sapir's `self-hosted` runner, with E2E only
on a `run-e2e` PR, the nightly and a manual run: a PR without the label gets no
E2E job and no `E2E gate` at all — that is the mode, not a broken trigger.
Shard counts and schedules: `.github/workflows/e2e.yml`.
**WebKit core blocks (MEH-3153).** `e2e-webkit-core` runs the specs in
`frontend/e2e/webkit-core.txt` in WebKit (iPhone 13) on every push to staging
(public mode) and on every `run-e2e` PR (both modes). It is a leg of `E2E gate`
and votes in `staging_health.py`; the whole-suite WebKit run stays nightly and
non-voting. Add a spec to the list only after it was green on recent nights.
In both modes the nightly skips (Chromium, WebKit and `E2E gate`) when the
newest nightly or manual run on the same staging commit that executed the
suite was green (MEH-3507); push runs do not count, and any probe error runs it.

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

Staging carries three QA users, and their passwords are in every session's env:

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
