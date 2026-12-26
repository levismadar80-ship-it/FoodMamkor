---
paths:
  - ".github/**"
  - ".mergify.yml"
  - "scripts/ci/**"
  - "scripts/pr/**"
  - "docs/ci/**"
  - "docs/ops/**"
  - "docs/RELEASE_CHECKLIST.md"
  - "HANDOFF.md"
  - "docs/CHANGELOG.md"
---

# CI, PRs and merging: the full text

Moved verbatim from `workflow.md` and `testing.md` on 20/12/2026 so that a
session that opens no PR does not load it (Anthropic: a long always-loaded
instruction file lowers adherence, code.claude.com/docs/en/memory). Each rule
keeps its number and its one-line title where it was, with a pointer here.
**Read this file before you open a PR, read CI, arm or queue a merge, or close
a PR.** It also loads by itself when a file above is read.

---

21. **Never merge without a verified green CI signal.** All jobs failing in <2 s
    with no logs = budget exhaustion, neither pass nor fail — check billing,
    wait. Never merge on a green you cannot explain or a red you cannot read.
    The only exception is rule 39.
    - **Triggers:** a push whose tip SHA already exists on `origin` fires
      nothing; push a NEW SHA (real commit or staging merge, never empty).
    - **Cancelled ≠ failed:** newer run for the head SHA in progress → wait;
      job hung in setup with no newer run → `rerun_failed_jobs` (not a rule-30
      violation) and confirm real output.
    - **Draft PRs skip-green** — mark ready before trusting CI. A draft gets
      no E2E run and no `E2E gate` at all (MEH-4226).
    - **`enable_auto_merge` on an armed PR is a silent no-op** keeping the old
      method: disable → enable → re-read the method.
    - **`merge_pull_request` squash can land a merge commit** (a manual merge,
      outside the `merge-queue` path) — read the landed message.
    - **Docs-only PRs open as drafts too (rule 46)**; a stranded draft red needs a real push.

---

## /ultrareview gate

PR שעומד ב-2+ מ: 500+ שורות · auth / payments / DB migration · refactor של
`main.py` / `MapClient.jsx` / `ProducerDetail.jsx` / `models.py` → `/ultrareview`
לפני merge (ידני, CLI). אסור על PR טריוויאלי.

---

## /loop — usage patterns

Each iteration costs quota — on demand only. Approved: deploy babysit, PR CI
watch, one-shot poll. Forbidden: always-on monitors, no exit condition, 5+
concurrent loops. Tiers + `mehamakor-dod` self-check: ADR-025.

---

25. **Pre-push staging sync (MEH-585, 15 May 2026).** Before every push:
    `git fetch origin` (immediately before) → `git merge origin/staging`
    (default over rebase; never force-push) → confirm expected deletions came
    through → push. Accept-Both on CHANGELOG/HANDOFF only in docs-only PRs.
    Churn loop → add `merge-queue`; the queue tests on the current tip.
    **`bash scripts/merge-staging.sh` does the fetch and merge in one step
    (MEH-4440)** and settles the mechanical conflicts itself: message JSON by
    key (`scripts/git-json-merge.mjs`), and `openapi.json` by regenerating it
    after the merge. `lib/generated/` and the code index are not committed at
    all (made at install / computed on demand, MEH-4440), so they never
    conflict. A real conflict still stops it with git's own markers. If it
    cannot regenerate (no backend venv), it says so and the branch is not
    pushed until it is: CI does not catch an `openapi.json` that is stale
    against the backend. GitHub's merge button and
    Mergify ignore merge drivers, so this helps where the thread merges locally.

---

26. **Verify PR scope before migration or close-without-merge.** List the files
    (`gh pr view N --json files`); anything beyond `*.md`/`docs/` is a code
    change — surface every non-docs file before proceeding. Before a
    close-without-merge, run `python scripts/pr/landed-check.py <pr>` as a
    diagnostic. REMAINING MATCH and REMAINING CARRIED cover only paths changed
    since the current merge base; earlier PR work may have been reverted.
    Independently verify the complete original reviewed scope (for example,
    a preserved full diff or pinned original base and reviewed head) against
    current staging. Record that evidence in the close comment. A carrier
    may be a draft or other-base PR; verify on staging after it merges.
    If the original scope cannot be verified or work is missing, leave the
    PR open unless Sapir explicitly drops it (16/12: «אל תסגור pr סתם»).

---

29. **Linear auto-reopen guard — no bare `MEH-XXXX` in docs/HANDOFF PRs that
    only MENTION already-Done issues.** Write `PR #N` or prose for Done cards
    in branch, title and body; the card the PR closes still gets `Closes MEH-X`.
    Run `bash .claude/scripts/check-linear-mentions.sh <title-file> <body-file>`
    **before** opening — the CI job is warn-only and fires after the damage.

    ### 29b — branch-name auto-close: the condition is DOCUMENTED. Verify anyway.

    Merge outcome is unpredictable (`Refs` closed 2/5). **Never predict** a
    close or non-close; carry the trailer you mean (`Closes` / `Refs`). **After
    every merge, `get_issue` every MEH id in the branch name, both directions**;
    if wrongly closed, reopen with a Hebrew reason and re-read the status.

---

30. **A DO-NOT-MERGE marker (or any blocking gate) is a STOP condition — never
    self-clear it.** Sapir clears it, even after merge is authorized and even on
    CC's own marker, even when it looks stale. Never edit metadata or push a
    no-op to get past a gate; only fix a real cause CC owns. "Auto-merge
    unarmed" is not a substitute for the marker. Narrowly: ADR-032 §2.5 ("RED
    stops until the adversarial reviewer runs") is satisfied by the fresh
    reviewer subagent's pass (rule 5a) with findings fixed or answered — and
    by nothing else; any label or marker is still Sapir's to clear.

    ### 30b — the marker is a LABEL, not a sentence (MEH-1523)

    `do-not-merge` is a GitHub **label**, the only marker
    (the `do-not-merge-gate` job in `pr-checks.yml`, labels only). Draft = still in progress; the label =
    ready, don't land. Prose in a body no longer reds anything.

---

31. **Append-only logs never ride in a code branch — enforced, not advised
    (MEH-1372, gated by MEH-1602).** `docs/CHANGELOG.md` + `HANDOFF.md` only in
    a separate docs-only PR (`changelog-branch-guard.sh`). If it fires:
    `git checkout origin/staging -- docs/CHANGELOG.md HANDOFF.md`.

    ### 31b — separating the FILES did not separate the ORDER (MEH-2103)

    Do not arm auto-merge on a docs PR until every PR it describes has merged.
    Optional `Describes-PRs: #N, #M` trailer is checked (warn-only) by
    `docs-ordering-guard.sh`.

---

38. **A PR that changes what users see: CC queues it for staging after the
    full self-check (Sapir 09/11, MEH-2860 — replaces MEH-2825's wait for
    «go merge» on staging merges).** The self-check, all five before the merge:
    (1) `CI gate` + `Deploy gate` green on the head (since MEH-4782, 23/12,
    a push without `merge-queue` runs only the light legs, so this green
    covers guards, lint and types; build, pytest and vitest run when the
    label goes on, and Mergify queues only after `Full checks` is green);
    (2) one `[preview]` commit,
    then screenshots of the Vercel preview (phone 390×844 WebKit + desktop 1280
    Chromium; 375 / 1440 are equally accepted — this is the one home of the
    screenshot sizes; with
    the protection-bypass headers of testing.md) — if no preview arrives
    (quota, cancelled, unreachable), from CC's own local production build, and
    the PR says so. **Automatic (Topaz 18/12/2026):** on every ready PR, `.github/workflows/pr-screenshots.yml`
    captures these two sizes of the most-affected pages from the PR's own
    build, keeps one PR comment linking them (`scripts/ci/pr-screenshots.mjs`;
    pick pages with a `Screenshot pages: /a, /b` body line) and posts the
    status `PR screenshots` on the head (green only for a 2xx shot that ended
    on the asked page, in WebKit 390 and Chromium 1280; a dynamic page needs a
    real URL on that line; a page behind login, `/admin` or
    `/producer/dashboard`, is shot as the staging demo account, MEH-3816). Nobody captures by hand: the comment's artifact
    link goes on the `Screenshots:` line. A state no URL opens (a picked map
    card, an open sheet) gets a `Screenshot state: <route> click <selector>`
    line; other steps (`fill`, `type`, `drag`, `show`, `answer`, `pretend`, `fail <api path>` for a load or a send that got no answer, `built with NEXT_PUBLIC_X=v` for a part drawn only when a build setting is on, `crash frame` for `app/global-error.js`), `at 320` for another width, `as phone_verified=false` for who is signed in and `hold <api path>` for a loading state are in the header of `scripts/ci/pr-screenshots.mjs`. **Since MEH-3816 follow-up (20/12)** a Claude that did not write the code then
    reads every shot (`scripts/ci/visual-review.py`): is the changed screen
    there, and what looks wrong; since 21/12 it also runs the visual checks
    of `critique`, the design principles and `polish` (items 9 to 13,
    defects only, never taste). Its open findings fail the status
    `Visual review`, except a problem it marks older than the PR and says why
    (listed, does not block, 22/12); a finding that is the design is answered with a
    `Visual review answer: <why>` body line, then the `merge-queue` label is
    removed and added to run it again. It is paid, so it runs only once the PR
    has the `merge-queue` label, or on a manual run with `pr`; until then the
    status is pending (23/12). A reviewer that never answered fails
    the status with its own error text (21/12). It runs over the Claude API
    with `ANTHROPIC_API_KEY_CI` (`scripts/ci/visual_review_api.py`, 22/12), or
    through claude-code-action on the subscription when the key gave no answer or is not set (25/12). `PR screenshots` and `Visual review`
    are both queue conditions. A body that says any evidence is still
    pending, or a UI PR whose Skills line says screenshot-review did not run,
    fails `pr-evidence-guard.sh` (#6413 merged with both). A VRT diff still
    fails its own spec; (3) every reviewer / CI-bot comment newer than the last push
    answered; (4) a fresh reviewer subagent (rule 5a), every finding fixed or
    answered; (5) every Hebrew string diffed against the card's approved table
    (generic UI copy excepted, rule 22).
    Then add the `merge-queue` label: Mergify squash-merges it when the
    required checks are green (`.mergify.yml`, MEH-4440, STANDING_RULES
    «Merge queue»). The label goes on last, after all five and rules 39–40:
    Mergify reads only checks (`CI gate`, `Deploy gate`, `Staging health`,
    `Repo guards` and `Full checks` on the PR, then `E2E gate` and `Full
    checks` on its batch), never the
    reviewer or the screenshots. `do-not-merge` keeps a
    PR out of the queue. Confirm the staging deploy is green, and report (card ·
    PR · what changed · screenshots · next item). "Changes what users see" = any
    rendered pixel or copy on any surface, `/admin` included; unsure → treat it
    as UI. **Still gated:** staging → main only on Sapir's «go merge» via
    [RELEASE_CHECKLIST](../../docs/RELEASE_CHECKLIST.md); an Alembic revision
    that deletes or changes existing data waits for her, an addition only for
    its two CI checks (db.md); a `do-not-merge` label, a card or batch that says Sapir
    merges, or new copy not in an approved table still stops CC (rules 22, 30;
    ADR-016 amendment). This adds to rule 23 (phone + desktop screenshots linked from the PR, not committed) and
    replaces none of it. `scripts/checks/pr-evidence-guard.sh` checks the
    evidence of rules 5a, 22, 23, 38, 40 + the security-review and Fable-reviewer lines is in the PR (blocking).

---

39. **A red E2E gate blocks a merge to staging unless all three hold, and the
    PR body says so, one line each (Sapir 11/11, every PR from then on).**
    (a) **0 failed**: quote each shard's `executed=… unexpected=0 …` line.
    (b) **Every flaky test is in a spec this PR does not touch, and has a
    card**: name the card. (c) **The flaky tests' names and lines are read and
    quoted, not inferred**: the `✘` / `✓ (retry #1)` lines and the error block,
    from the job log or the report. A count, a summary comment, or "not in the
    flaky list" is not (c). If the log can't be read, run the E2E once more and
    quote that run. If any of the three is missing, don't merge.
    `--fail-on-flaky-tests` stays on; this never loosens the gate. A flake
    with no card gets one before the merge (#4316).

---

40. **A PR that touches `frontend/` or `backend/app` gets the full E2E
    before it reaches staging, once per merge-queue batch (Sapir 13/12,
    MEH-4440; was: a `run-e2e` label on every PR, Sapir 11/11).** It gets the
    `merge-queue` label; Mergify tests up to 10 queued PRs together on a
    `mergify/merge-queue/*` draft PR, and `E2E gate` is a merge condition there
    (`.mergify.yml`), so nothing merges without a full run. A red batch is
    split until the PR that broke it leaves the queue. `run-e2e` stays as an
    optional early run for a risky PR; `pr-evidence-guard.sh` no longer
    requires it. Since 21/12 (Sapir) a push to a PR no longer starts the
    suite or `E2E gate` at all: only the batch, `run-e2e`, a push to staging,
    the nightly and a manual run do (`docs/ci/e2e-queue-only.patch.md`). On a `run-e2e` PR run the suite is cut to the specs the change can reach (MEH-4467, `scripts/ci/e2e-select-specs.mjs` with the route map of the last staging runs; anything it cannot place runs everything; `docs/ci/e2e-smart-select.patch.md`); a queue batch, staging, the nightly and a manual run always run it whole. When a batch is red, quote it as before — each shard's
    `N passed` / `N failed` / `N flaky`, or the `✘` lines — never
    "E2E gate: success". **A gate that aggregated a SKIPPED run is not
    evidence** (MEH-2956). Read per-JOB conclusions, not the run's (a cancelled
    shadow job makes the run read `cancelled`). Rule 39 = when a red may be
    passed; this = there must be a run at all. Unit-test-only PRs still need
    the rule-5a reviewer.
    **A PR that left the queue (label `dequeued`) is handled in the turn that
    shows it (MEH-4844):** read why, fix it or bring the branch up to date with
    staging, check its new CI, and see it `queued` again (a `do-not-merge` or
    another hold still wins, rule 30). If it cannot go back, tell Sapir in one
    line. On 25/12 a thread saw the label on #7767 and ended the turn.

---

41. **Nothing merges to staging while staging is red — any session, any PR
    (Sapir 11/11).** The only PR that may merge into a red staging is the one
    that fixes the red, and its body says so. Its label is `fixes-staging-red`:
    first in the queue, and `Staging health` passes it and its Mergify draft
    (docs/DEPLOYMENT.md «only the merge queue writes to `staging`»). A thread
    puts it on without asking, only on a PR that fixes the red, and reports it
    (Sapir 22/12, card «כן, מעכשיו בלי לשאול»).
    **Deciding whether staging is red is the hard half, and the obvious test
    is wrong.** "The latest staging run passed" is not it: a run that SKIPPED
    Playwright reports `E2E gate: success`, so the newest green can mean
    nothing ran. Read back through the staging runs (push, schedule and
    dispatch only; release-PR runs are excluded, MEH-4175) to the last one whose
    `Playwright E2E` jobs actually EXECUTED, and use that conclusion. A gap of
    skips does not clear an earlier failure — it leaves the question open, and
    an open question is not a green.
    A run whose jobs can't be read is unverified, never assumed green.
    `scripts/ci/staging_health.py decide` answers it this way (18/11), and the
    required `Staging health` status posts it on every PR to staging
    ([docs/ci/staging-health.patch.md](../../docs/ci/staging-health.patch.md),
    applied; checked 20/11).

---

46. **A PR opens as a draft with its whole body and every label, and is
    marked ready once (Sapir 02/12, MEH-4173).** Every label, unlabel and body
    edit on a ready PR starts its own `PR Checks` run, and `run-e2e` added after
    the first push cancels the E2E run already going. Measured 02/12: 2.2
    `PR Checks` runs per commit, 52 of 100 E2E runs cancelled, 87 runs queued
    behind the account's cap on concurrent GitHub-hosted jobs. So: open as a
    draft; write the full body (every evidence line the guards read) and add
    every label, `run-e2e` included; then mark it ready, which starts one full
    run, E2E included: E2E skips on a draft since MEH-4226, so never wait for
    an E2E result before marking ready, and the rule-40 quote is a body edit
    after it. After that, edit the body or labels only when a guard asks for it, and
    batch the edits. Since MEH-4173 a label or body event reuses the code run
    of the same commit when staging has not moved since it (testing.md
    «Required status checks»): about 7 light jobs instead of 24. After staging
    moves, a late edit still re-runs everything. A run that started while the
    PR was a draft copies the ready run's verdict instead of posting a red
    over it (MEH-4178).

---

49. **No Claude scheduled task for a recurring check (Sapir 16/12/2026).**
    A thread never creates a recurring scheduled task (`create_trigger` with a
    cron, a «routine»), on any account. A need that repeats becomes, in this
    order: (1) code that runs free on a clock (GitHub Actions `schedule`,
    Apps Script, a Cloudflare Worker) and opens a GitHub issue only when
    something is wrong; (2) if it needs judgement, a monthly or quarterly
    reminder issue that the same code opens, and Sapir decides whether a
    thread runs it. Either way the check gets its row in
    `docs/ops/recurring-checks.md` in the same PR, and a check that is not
    there does not exist. A one-shot reminder for a thread's own follow-up
    (`send_later`) is allowed. Why: on 16/12 two accounts held about 20
    scheduled tasks, most paused, and nobody could say what existed; each run
    spent model quota on work a script does for free (Google SRE «toil»).
    No hook can block it here (project threads load no repo hooks,
    security.md «Runtime guardrails in threads»). The weekly maintenance run
    checks `recurring-checks.md` against `.github/workflows/` only
    (its drift script); an Apps Script, a Worker or a
    server job is matched to its row by the rule-5a reviewer alone.

---

## Required status checks + docs-only merge (MEH-716)

**Two tiers since MEH-4782 (Sapir 23/12/2026, Mergify's two-step CI).** A push
to a PR with neither `merge-queue` nor `run-e2e` runs the light legs only:
guards, env drift, ruff, mypy, tsc, Knip, Deploy's lint and API contract, and
the audits when a manifest changed. `CI gate` is green on those and prints the
heavy legs (build, AI scan, pytest, vitest, seed coverage) as `NOT RUN`. The
`merge-queue` or `run-e2e` label, a Mergify batch, a release PR and a manual
run are full runs: every heavy leg runs and `CI gate` enforces it as before.
On a PR's own full run, pytest and vitest run only the files its change can
affect (`scripts/ci/select-unit-tests.mjs`, step `pick`, Sapir 25/12/2026); any
backend code, manifest or shared test file runs the whole suite. The batch, a
release PR and a manual run always run every test, and only there do the
coverage floors apply. So a red unit test or a coverage drop can first show on
the batch: fix it in the PR that caused it.
The batch and a release PR also ignore the path lists: every stack runs
whatever changed (step `stacks`), because tests read files the lists miss
(pytest reads `frontend/messages`, `docs/`, `scripts/`).
`Full checks` (pr-checks.yml) is green only on a full run (or a docs-only
PR run, which has no heavy leg) whose `CI gate` passed; it is a queue condition,
so the light green never queues a PR. CodeQL runs on the batch, staging pushes
and weekly; the E2E burn-in and `Paths filter` of e2e.yml only with
`merge-queue` or `run-e2e`. Before the label, run the tests the change touches
locally (`python scripts/test_related.py`, `scripts/prepush.sh`).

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
it to the ruleset was decided against (ADR-028, amendment 27/07). Since
18/12/2026 only the Mergify queue merges to staging, and it does require
`E2E gate` on its draft. An instruction like "wait for N green E2E runs" is
enforced only by **not adding `merge-queue`** until it is checked. A release PR (base `main`) gets
the same E2E run since 20/11 (MEH-1932); before that GitHub never created one. "Waiting for status / expected"
right after a push = gates still registering; retry once. Re-measure any
as-of claim here before acting on it.

**Label and body events reuse the code run (MEH-4173).** On `labeled`,
`unlabeled` and `edited`, the `reuse` step of `Paths filter` looks for a
finished earlier `pr-checks.yml` run on the same head commit and the same base
tip. When it has a success or failure for every leg this stack enforces in its tier (on a light run, MEH-4782, only the light legs)
(build, pytest, ruff, mypy, vitest, knip, tsc, seed coverage, pip-audit, npm audit), those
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
A Mergify batch PR (`mergify/merge-queue/*`, MEH-4440) is treated as a ready
`run-e2e` PR in both modes (`docs/ci/merge-queue-batches.patch.md`), so every
batch runs the full E2E, WebKit core included. A body edit on a batch (Mergify
rewrites it as the queue moves) starts no `PR Checks` job.
Shard counts and schedules: `.github/workflows/e2e.yml`.
**WebKit core blocks (MEH-3153).** `e2e-webkit-core` runs the specs in
`frontend/e2e/webkit-core.txt` in WebKit (iPhone 13) on every push to staging
(public mode) and on every `run-e2e` PR (both modes). It is a leg of `E2E gate`
and votes in `staging_health.py`; the whole-suite WebKit run stays nightly and
non-voting. Add a spec to the list only after it was green on recent nights.
In both modes the nightly skips (Chromium, WebKit and `E2E gate`) when the
newest nightly or manual run on the same staging commit that executed the
suite was green (MEH-3507); push runs do not count, and any probe error runs it.
