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

Full text: [testing-specs.md](./testing-specs.md) «Running the tests a change affects: one command (MEH-4453)»; read it before running tests.

---

## Every new guard test must be shown failing (MEH-1619)

Full text: [testing-specs.md](./testing-specs.md) «Every new guard test must be shown failing (MEH-1619)»; read it before writing a test, guard, probe or staging script.

---

## Clock-dependent tests seed from the Israel clock (MEH-2290 · MEH-2380)

Body in [testing-specs.md](./testing-specs.md), same heading; it loads when a test, spec or check file is read or edited.

---

## `networkidle` is banned in specs (MEH-215)

Body in [testing-specs.md](./testing-specs.md), same heading; it loads when a test, spec or check file is read or edited.

---

## E2E flake prevention — four shapes that kept staging red (MEH-2972)

Body in [testing-specs.md](./testing-specs.md), same heading; it loads when a test, spec or check file is read or edited.
What a session does when it sees a flake applies to every session, so it stays here:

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

Body in [testing-specs.md](./testing-specs.md), same heading; it loads when a test, spec or check file is read or edited.

---

## A green that has two possible causes is not a signal

Full text: [testing-specs.md](./testing-specs.md) «A green that has two possible causes is not a signal»; read it before writing a test, guard, probe or staging script, or reading a CI result.

### A probe whose null output is also its reassuring output is not evidence

### A bug found by a probe is reported only through `verifyFinding` (MEH-3814)

---

## The artifact that asserts coverage is the one least likely to be checked

Full text: [testing-specs.md](./testing-specs.md) «The artifact that asserts coverage is the one least likely to be checked»; read it before writing a test, guard, probe or staging script.

### Corollary — the control itself is an artifact, and it lies the same way

### Why this is stated as a rule and not an anecdote — the count is the argument

1. **MEH-1909**

2. **ORDERS §3.0 (10/08)**

3. **ORDERS §3.0 (10/08)**

4. **#2786 (11/08)**

---

## A test runs the code; it does not read it as text (MEH-3531)

Body in [testing-specs.md](./testing-specs.md), same heading; it loads when a test, spec, check or QA script is read or edited.

## Text that says what the site does is backed by code (MEH-4406)

Every string in the namespaces that explain the site (`CLAIM_NAMESPACES` in
`frontend/__tests__/SiteClaimsEnforced.test.js`: /join, /about, the pricing
page, the guides, the business-features list, the home page, …) and every FAQ
answer anywhere is in `frontend/__tests__/site-claims/ledger.js`, split into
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

---

## Tests that pass for the wrong reason (MEH-3295)

Body in [testing-specs.md](./testing-specs.md), same heading; it loads when a test, spec, check or QA script is read or edited.

## Rule 5a — Adversarial review before every merge to staging

**One review, once, at the end (Sapir 10/12, «לתקן מהשורש»; claude.dev
«Unhobbling agent harnesses», 08/12/2026: an added review stage cost ~89% more
per task with no accuracy gain).** The review is a **fresh reviewer subagent**,
started after CI is green, given the diff, the card's acceptance_criteria and,
as its checklist, `.claude/commands/adversarial-review.md` plus every variant
that fits (workflow.md «PR Review Workflow»). Its findings are fixed or
answered in the PR. There is no separate in-session `/adversarial-review` run
before it, and a variant is a checklist for it, not another run. Its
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

**RED-tier PRs: Sonnet first, Fable only when needed (Sapir 15/12/2026, card; replaces
MEH-3271's Fable-always of 15/11).** For a RED-tier PR (auth, schema/Alembic, security,
central components, prod — ADR-016) the rule-5a review runs as **narrow Sonnet passes**:
each pass gets one question (e.g. «where can a naive datetime meet an aware one inside a
broad except»), the files it covers, and writes its findings to a file, so a container
reset loses one pass, not the review. Fable runs only when (a) a Sonnet finding is real
but Sonnet cannot settle it, or (b) the diff is small (under ~300 changed lines) and
touches `auth.py`, `upload.py`, permissions or an Alembic revision. Fable then gets only
that question and those files, never the whole PR with an open brief. Why: on 15/12 a
Fable review of a 90-file PR with a broad brief ran long and was stopped; three narrow
Sonnet passes did the same job in 4 minutes and found five real spots. Cascade research:
two tiers (cheap, then strong) capture nearly all the gain (arxiv 2605.06350). The PR body
says which: `Reviewer: Sonnet ×N passes (…)` plus `Fable: <what it was asked and found>`
or `Fable: not needed — <why>`. Never skip the review. YELLOW/GREEN keep the default
reviewer.

**Round cap (MEH-2334):** if a 3rd adversarial round on one PR still produces new
findings, stop the fix loop and hand Sapir the remaining findings as one list,
never dropped.

---

## Rule 20 — Review order: CI before adversarial (mandatory)

`npm run build → pytest tests/test_api.py → rule-5a reviewer → merge`.
Never review before CI passes.

### Exception — central components

`MapClient.jsx`, `ProducerDetail`, `main.py` (`.claude/central-components.json`):
run the rule-5a reviewer even if the build fails.

---

## Definition of Done (every PR, no exceptions)

- [ ] `npm run build` passes
- [ ] `pytest tests/test_api.py` passes
- [ ] the rule-5a fresh reviewer ran — every finding fixed or answered

---

## Required status checks + docs-only merge (MEH-716)

Full text: [ci-and-merge.md](./ci-and-merge.md) «Required status checks + docs-only merge (MEH-716)»; read it before a PR, CI read or merge.

---

## Guarded registries — path-drift validator (MEH-1030)

Full text: [testing-specs.md](./testing-specs.md) «Guarded registries — path-drift validator (MEH-1030)»; read it before writing a test, guard, probe or staging script.

---

## Driving Playwright against staging from the CC sandbox — TLS **and** the protection bypass

Full text: [testing-specs.md](./testing-specs.md) «Driving Playwright against staging from the CC sandbox — TLS **and** the protection bypass»; read it before writing a test, guard, probe or staging script.

### 1. Cap TLS at 1.2

### 2. Send the Vercel Deployment Protection headers

### 3. Log in as a seeded demo account — a screen behind login is checked, not skipped (MEH-3140)

### Corollary — a Railway `000` from the sandbox is NOT an outage

---

## A sweep of "every page" starts from the route table (design pass 3, 10/12)

Body in [testing-specs.md](./testing-specs.md), same heading; it loads when a test, spec, check or QA script is read or edited.

## QA-artifacts screenshot size discipline (MEH-1156)

Body in [testing-specs.md](./testing-specs.md), same heading; it loads when a test, spec, check or QA script is read or edited.

### QA screenshots live outside the repo (MEH-3534 — the 2 MB-per-PR cap is now 0)

Body in [testing-specs.md](./testing-specs.md), same heading; it loads when a test, spec, check or QA script is read or edited.
