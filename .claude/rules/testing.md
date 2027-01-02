---
paths:
  - "tests/**"
  - "frontend/e2e/**"
  - "frontend/__tests__/**"
  - "frontend/**/*.test.*"
  - "frontend/**/*.spec.*"
  - "docs/TESTING.md"
  - ".claude/commands/adversarial-review*.md"
  - "scripts/checks/**"
---

# Testing rules

Rules 5, 5a, 20 and the pre-merge pipeline. A heading whose body is in
[testing-specs.md](./testing-specs.md) points there: read that file before you
write or run a test, guard, probe or staging script, or read a CI result (it
also loads when a test, spec, check or QA script is read). Why a rule exists:
[docs/rules-history/](../../docs/rules-history/README.md).

---

## Rule 5 — Tests before implementation

Failing test first (pytest backend, playwright/component frontend), then make
it pass. See [docs/TESTING.md](../../docs/TESTING.md).

### Frontend critical flows — Playwright test required before writing code

login / register · WhatsApp button click · טופס הרשמת עסק.

### NOT required for

Styling, color/spacing tweaks, minor UI adjustments.

### Test dummy URLs must be real backend routes with a matching method

`scripts/check_api_contract.py` (Deploy gate) scans `frontend/__tests__/**` too.
Use a real route with the verb you call (`GET /auth/me`, not PATCH-only
`/users/me`). Before pushing: `python scripts/check_api_contract.py` → 0
mismatches, 0 orphans.

---

## Running the tests a change affects: one command (MEH-4453)

→ testing-specs.md

---

## Every new guard test must be shown failing (MEH-1619)

→ testing-specs.md. Which stage it joins: docs/CI_CATALOG.md

---

## Clock-dependent tests seed from the Israel clock (MEH-2290 · MEH-2380)

→ testing-specs.md

---

## `networkidle` is banned in specs (MEH-215)

→ testing-specs.md

---

## E2E flake prevention — four shapes that kept staging red (MEH-2972)

→ testing-specs.md

What a session does when it sees a flake applies to every session:

- **A test that passed only on retry** (PR run, staging, nightly, a merge-queue
  batch, unit tests too) **is fixed at the root the same day by the session that
  saw it, unasked** (MEH-4365): reproduce it (`--repeat-each`, retries 0; a
  local copy of the CI stack when staging is out of reach), find the cause, fix
  the cause. More retries, a longer timeout or a skip is not a fix. A session
  that cannot do it asks for a fix thread the same day.
- **Every flaky warning becomes a Linear card the same day.** CI opens it
  (`scripts/ci/flaky-to-linear.mjs`, due in 14 days, or a comment on the open
  card); without `LINEAR_API_KEY` it only logs, and the card is opened by hand:
  name the test and the line, link the run.

---

## vitest: a findBy* spends its 1 s on the work, not on a wall clock (MEH-4431)

→ testing-specs.md

---

## A green that has two possible causes is not a signal

→ testing-specs.md

### A probe whose null output is also its reassuring output is not evidence

### A bug found by a probe is reported only through `verifyFinding` (MEH-3814)

---

## The artifact that asserts coverage is the one least likely to be checked

→ testing-specs.md

### Corollary — the control itself is an artifact, and it lies the same way

### Why this is stated as a rule and not an anecdote — the count is the argument

1. **MEH-1909**

2. **ORDERS §3.0 (10/08)**

3. **ORDERS §3.0 (10/08)**

4. **#2786 (11/08)**

---

## A test runs the code; it does not read it as text (MEH-3531)

→ testing-specs.md

## Tests that pass for the wrong reason (MEH-3295)

→ testing-specs.md

## Rule 5a — Adversarial review before every merge to staging

**A model review only for money, sign-in and permissions, privacy, uploads and
stored data (Alembic, changing or deleting rows) (Sapir 25/12/2026).** Other PRs
pass on the automatic checks: `Reviewer: not needed — <why>`.

**One review, once, at the end.** After CI is green, a **fresh reviewer
subagent** gets the diff, the card's acceptance_criteria and, as its checklist,
`.claude/commands/adversarial-review.md` plus every variant that fits
(workflow.md "PR Review Workflow"). Its findings are fixed or answered in the
PR. No separate in-session `/adversarial-review` run before it. Its brief always
asks also:

- which docs describe what this diff changed (rule 11), and were they updated
  in it (MEH-3192; no guard sees this);
- which sentence a business or a customer reads on the site (the FAQs, /join,
  emails, the chat prompt) this diff makes untrue (MEH-4459);
- whether a new component or helper already exists under another name
  (`scripts/code_index.py <words>`, the `frontend/components/CLAUDE.md` catalog), or shows
  a concept a second feature now shows, which the rule of two moves to `ui/`
  (MEH-3612; a re-implementation in other words passes `clone-ratchet`).

`auth.py` / `upload.py` / permissions / `backend/app/routers/**` also get the
built-in `/security-review`, and the first three a web-search CVE check
([security-code.md](./security-code.md)).

**The cold read: Hebrew copy is read by someone who did not write it (MEH-4124).**
A PR that adds or changes Hebrew in `frontend/messages/he.json` gets a fresh
subagent that sees only the strings of each screen the diff touches (every
string on that screen, the old ones next to the new, never the code). As a
business owner or a customer it says in its own words what each string asks or
tells, and which words can go without losing anything (COPY_STYLE.md §9, four
questions). A string it explains wrongly, or one whose "ממנה" / "הזאת" / "זה"
points at nothing on the screen, is rewritten and read again. A reader that did
not write them also judges the new strings by COPY_STYLE.md §10. The PR body:
`Cold read: <who read, screens, N strings, K judged, M fixed>`; a finding left
for later names its card (`hebrew-copy-skills-guard.sh`).

**RED-tier PRs: Sonnet first (Sapir 15/12, 25/12/2026).** A review that is owed on
a RED-tier PR (ADR-016) runs as **narrow Sonnet passes**: each gets one question
and its files, and writes its findings to a file. Opus gets only what Sonnet
cannot settle. No Fable review. The PR body says `Reviewer: Sonnet ×N passes (…)`
and `Fable: not needed — Sapir 25/12` (the guard asks for both lines). Never skip
a review that is owed. On YELLOW/GREEN it is the default reviewer.

**Round cap (MEH-2334):** if a 3rd adversarial round on one PR still produces new
findings, stop the fix loop and hand Sapir the remaining findings as one list,
never dropped.

---

## Rule 20 — Review order: CI before adversarial (mandatory)

`npm run build → pytest tests/test_api.py → rule-5a reviewer → merge`.
Never review before CI passes. A push without `merge-queue` gets only CI's light legs (MEH-4782): run `npm run build` and `scripts/prepush.sh` first.

### Exception — central components

`MapClient.jsx`, `ProducerDetail`, `main.py` (`.claude/central-components.json`):
an owed review runs even if the build fails.

---

## Definition of Done (every PR, no exceptions)

- [ ] `npm run build` passes
- [ ] `pytest tests/test_api.py` passes
- [ ] an owed rule-5a review ran — every finding fixed or answered

---

## Required status checks + docs-only merge (MEH-716)

Full text: [ci-and-merge.md](./ci-and-merge.md) "Required status checks + docs-only merge (MEH-716)"; read it before a PR, CI read or merge.

---

## Guarded registries — path-drift validator (MEH-1030)

→ testing-specs.md

---

## Driving Playwright against staging from the CC sandbox — TLS **and** the protection bypass

→ testing-specs.md

### 1. Cap TLS at 1.2

### 2. Send the Vercel Deployment Protection headers

### 3. Log in as a seeded demo account — a screen behind login is checked, not skipped (MEH-3140)

### Corollary — a Railway `000` from the sandbox is NOT an outage

---

## A sweep of "every page" starts from the route table (design pass 3, 10/12)

→ testing-specs.md

## QA-artifacts screenshot size discipline (MEH-1156)

→ testing-specs.md

### QA screenshots live outside the repo (MEH-3534 — the 2 MB-per-PR cap is now 0)

→ testing-specs.md
