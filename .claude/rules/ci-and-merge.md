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

**Read this file before you open a PR, read CI, arm or queue a merge, or close
a PR.** Measurements and stories:
[history](../../docs/rules-history/2026-12-24/ci-and-merge.md).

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

On demand only. Approved: deploy babysit, PR CI
watch, one-shot poll. Forbidden: always-on monitors, no exit condition, 5+
concurrent loops. Tiers + `mehamakor-dod` self-check: ADR-025.

---

25. **Pre-push staging sync (MEH-585, 15 May 2026).** Before every push:
    `git fetch origin` (immediately before) → `git merge origin/staging`
    (default over rebase; never force-push) → confirm expected deletions came
    through → push. Accept-Both on CHANGELOG/HANDOFF only in docs-only PRs.
    Churn loop → add `merge-queue`; the queue tests on the current tip.
    **`bash scripts/merge-staging.sh` does the fetch and merge in one step
    (MEH-4440)** and settles message JSON and `openapi.json` itself. A real
    conflict still stops it with git's markers. If it cannot regenerate
    `openapi.json` (no backend venv) it says so, and the branch is not pushed
    until it is: CI does not catch a stale `openapi.json`.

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
    PR open unless Sapir explicitly drops it.

---

29. **Linear auto-reopen guard — no bare `MEH-XXXX` in docs/HANDOFF PRs that
    only MENTION already-Done issues.** Write `PR #N` or prose for Done cards
    in branch, title and body; the card the PR closes still gets `Closes MEH-X`.
    Run `bash .claude/scripts/check-linear-mentions.sh <title-file> <body-file>`
    **before** opening (the CI job is warn-only).

    ### 29b — branch-name auto-close: the condition is DOCUMENTED. Verify anyway.

    Merge outcome is unpredictable. **Never predict** a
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

    `do-not-merge` is a GitHub **label**, the only marker (the
    `do-not-merge-gate` job). Draft = still in progress; the label = ready,
    don't land. Prose in a body reds nothing.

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
    «go merge» on staging merges).** "Changes what users see" = any rendered
    pixel or copy on any surface, `/admin` included; unsure → treat it as UI.
    All five before the merge:
    1. `CI gate` + `Deploy gate` green on the head. Without `merge-queue` that
       green covers only the light legs («Required status checks» below).
    2. Screenshots, phone 390×844 WebKit + desktop 1280 Chromium (375 / 1440
       equally accepted; this is the one home of the sizes), read by CC.
       `.github/workflows/pr-screenshots.yml` takes them on every ready PR from
       the PR's own build; its artifact link goes on the `Screenshots:` line.
       If it can't, one `[preview]` commit and the Vercel preview (bypass
       headers: testing.md), or CC's own local production build, and the PR
       says so.
       - Choose what is shot with body lines: `Screenshot pages: /a, /b` (a
         dynamic page needs a real URL; `/admin` and `/producer/dashboard` are
         shot as the staging demo account) and `Screenshot state: <route> click
         <selector>` for a state no URL opens. The other steps (a failed load,
         a build setting, a crashed page) are in the
         header of `scripts/ci/pr-screenshots.mjs`.
       - The status `PR screenshots` is green only for a 2xx shot that ended on
         the asked page, in both browsers.
       - `Visual review` (`scripts/ci/visual-review.py`): a Claude that did not
         write the code reads every shot. It runs only with the
         `merge-queue` label or by hand with `pr`; until then it is pending. An
         open finding fails it, except one it marks older than the PR, or a
         floating button over a row another shot shows whole. A finding
         that is the design gets a `Visual review answer: <why>` body line, then
         `bash scripts/ci/reread-shots.sh <pr>`. Leave the label on: toggling it
         runs all of `PR Checks` again.
       - Screen states: in the same run `scripts/ci/screen-states.mjs` draws the
         states no address opens (a rejected, paused or new business), from the
         PR's build and the commit it grew from; only pictures that changed are
         read, 12 at most. A state that opened before the PR and not in it
         fails. A new screen or state is a row in its `SCREENS`.
       - Both statuses are queue conditions. A body that says evidence is
         pending, or a UI PR whose Skills line says screenshot-review did not
         run, fails `pr-evidence-guard.sh`. A VRT diff still fails its own spec.
    3. Every reviewer / CI-bot comment newer than the last push answered.
    4. A fresh reviewer subagent where rule 5a owes one, findings answered.
    5. Every Hebrew string diffed against the card's approved table (generic UI
       copy excepted, rule 22).

    Then add the `merge-queue` label, last, after all five and rules 39–40:
    Mergify reads only checks (`CI gate`, `Deploy gate`, `Staging health`,
    `Repo guards`, `Full checks`, `PR screenshots`, `Visual review` on the PR,
    `Workflow lint` or the migration checks when the diff has them,
    then `E2E gate` and `Full checks` on its batch), never the reviewer.
    `do-not-merge` keeps a PR out of the queue. Confirm the staging deploy is
    green, and report (card · PR · what changed · screenshots · next item).
    **Still gated:** staging → main only on Sapir's «go merge» via
    [RELEASE_CHECKLIST](../../docs/RELEASE_CHECKLIST.md); an Alembic revision
    that deletes or changes existing data waits for her, an addition only for
    its two CI checks (db.md); a `do-not-merge` label, a card or batch that says Sapir
    merges, or new copy not in an approved table still stops CC (rules 22, 30;
    ADR-016 amendment). This adds to rule 23 and replaces none of it.
    `scripts/checks/pr-evidence-guard.sh` (blocking) checks that the evidence of
    rules 5a, 22, 23, 38, 40, the security-review line and the Fable-reviewer
    line is in the PR.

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
    `--fail-on-flaky-tests` stays on for PR runs (off on queue batches); this never loosens the gate. A flake
    with no card gets one before the merge.

---

40. **A PR that touches `frontend/` or `backend/app` gets the full E2E
    before it reaches staging, once per merge-queue batch (Sapir 13/12,
    MEH-4440; was: a `run-e2e` label on every PR, Sapir 11/11).** It gets the
    `merge-queue` label; Mergify tests up to 10 queued PRs together on a
    `mergify/merge-queue/*` draft PR, where `E2E gate` is a merge condition. A
    red batch is split until the PR that broke it leaves the queue.
    - **A PR that left the queue (label `dequeued`) is handled in the turn that
      shows it (MEH-4844):** read why, fix it or bring the branch up to date with
      staging, check its new CI, and see it `queued` again (a `do-not-merge` or
      another hold still wins, rule 30). If it cannot go back, tell Sapir in one
      line.
    - `run-e2e` is an optional early run for a risky PR; the suite is cut to the
      specs the change can reach (`scripts/ci/e2e-select-specs.mjs`). A push to a
      PR starts no suite and no `E2E gate`. A batch, a release PR, the nightly
      and a manual run always run it whole. A landing on staging runs search,
      order, login and dashboard only (`frontend/e2e/after-landing.txt`, Sapir
      30/12), or the whole suite while staging is not green.
    - When a batch is red, quote each shard's `N passed` / `N failed` /
      `N flaky`, or the `✘` lines, never "E2E gate: success".
    - **A gate that aggregated a SKIPPED run is not evidence**. Read
      per-JOB conclusions, not the run's.
    - Rule 39 = when a red may be passed; this = there must be a run at all.
      Unit-test-only PRs follow rule 5a like any other.

---

41. **Nothing merges to staging while staging is red — any session, any PR
    (Sapir 11/11).** The only PR that may merge into a red staging is the one
    that fixes the red, and its body says so. Its label is `fixes-staging-red`:
    first in the queue, and `Staging health` passes it and its Mergify draft
    (docs/DEPLOYMENT.md «only the merge queue writes to `staging`»). A thread
    puts it on without asking, only on a PR that fixes the red, and reports it.
    **Deciding whether staging is red:** `scripts/ci/staging_health.py decide`.
    It reads back through the staging runs to the last one whose `Playwright E2E`
    jobs EXECUTED: a run that skipped them says `E2E gate: success` and proves
    nothing, and what can't be read is not a green. The required `Staging health` status posts it on
    every PR. `pending` (the fix's run is going): PRs are tested, none merges.

---

46. **A PR opens as a draft with its whole body and every label, and is
    marked ready once (Sapir 02/12, MEH-4173).** Open as a draft; write the full body
    (every evidence line the guards read) and add every label, `run-e2e`
    included; then mark it ready, which starts one run (only the light legs
    without `merge-queue` or `run-e2e`, MEH-4782). E2E skips on a
    draft (MEH-4226), so never wait for an E2E result before marking ready; the
    rule-40 quote is a body edit after it. After that, edit the body or labels
    only when a guard asks for it, and batch the edits.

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
    (`send_later`) is allowed. No hook blocks it. The weekly maintenance run
    checks `recurring-checks.md` against `.github/workflows/` only; an Apps
    Script, a Worker or a server job is matched to its row by the rule-5a
    reviewer alone.

---

## Required status checks + docs-only merge (MEH-716)

**Two tiers since MEH-4782 (Sapir 23/12/2026).** A push to a PR with neither
`merge-queue` nor `run-e2e` runs the light legs only: guards, env drift, ruff,
mypy, tsc, Knip, Deploy's lint and API contract, and the audits when a manifest
changed. `CI gate` is green on those and prints the heavy legs (build, AI scan,
pytest, vitest, seed coverage) as `NOT RUN`. The `merge-queue` or `run-e2e`
label, a Mergify batch, a release PR and a manual run are full runs. A batch and
a release PR also ignore the path lists and run every stack. `Full checks` is
green only on a full run (or a docs-only PR run) whose `CI gate` passed, and is
a queue condition. CodeQL runs on the
batch, staging pushes and weekly; the E2E burn-in only with `merge-queue` or
`run-e2e`. Before the label, run the tests the change touches locally
(`python scripts/test_related.py`, `scripts/prepush.sh`).

On a PR's own full run, pytest and vitest run only the files its change can
affect (`scripts/ci/select-unit-tests.mjs`, step `pick`, Sapir 25/12/2026); any
backend code, manifest or shared test file runs the whole suite. The batch, a
release PR and a manual run always run every test, and only there do the
coverage floors apply. So a red unit test or a coverage drop can first show on
the batch: fix it in the PR that caused it.

`protect-staging` (ruleset 15240090) requires exactly two aggregators: `CI gate`
and `Deploy gate`. Named jobs skip on docs/config-only diffs and a skipped leg
still aggregates to success, so docs-only PRs merge with no override and **don't
poll E2E**. A workflow edit runs the frontend legs only when it is
`pr-checks.yml` itself, the deploy legs only for `deploy.yml`, and the backend
legs for any `.github/` change. `E2E gate` carries no ruleset vote (ADR-028); only the Mergify queue merges to staging, and it requires it.
An instruction like "wait for N green E2E runs" is enforced only by **not adding
`merge-queue`** until it is checked (a docs-only PR queues with no label: hold it
as a draft or with `do-not-merge`). A release PR (base `main`) gets the same
E2E run. "Waiting for status / expected" right after a push = gates still
registering; retry once. Re-measure any as-of claim here before acting on it.

**Label and body events reuse the code run (MEH-4173, MEH-4226).** On `labeled`,
`unlabeled` and `edited`, the `reuse` step of `Paths filter` reads the verdict of
an earlier run of the same head and base tip, waiting up to 35 minutes for one
still running. If the PR head moves meanwhile, it stops red on the old commit and
the new push's run decides. A verdict for every leg of the tier is copied;
otherwise every leg runs. A run whose own `Paths filter` failed is not read.
Private mode and Mergify batches never wait.

**Drafts.** E2E skips on a draft, so no `E2E gate` is posted. A run that started
while the PR was a draft, and finds it ready by then, copies the newest finished
`CI gate` of a `pull_request` run of the same commit in which `Env drift`
executed, so `Env drift` executing is load-bearing: it
marks a run with the PR ready. A red is copied as red, and no ready run yet means
red until one posts.

**Two CI modes (MEH-3453), decided per run** (private = private repo or
`CI_MODE=private`). Private runs on Sapir's `self-hosted` runner, with E2E only
on a `run-e2e` PR, the nightly and a manual run: a PR without the label gets no
E2E job and no `E2E gate` at all. That is the mode, not a broken trigger. A
Mergify batch is treated as a ready `run-e2e` PR in both modes. Shard counts and
schedules: `.github/workflows/e2e.yml`.

**WebKit core blocks (MEH-3153).** `e2e-webkit-core` runs the specs in
`frontend/e2e/webkit-core.txt` in WebKit (iPhone 13) at night (public mode), on
every `run-e2e` PR (both modes, on a backend of its own), and after a landing the
lines that are in `after-landing.txt` too. It is a leg of `E2E gate`
and votes in `staging_health.py`; the whole-suite WebKit run stays nightly and
non-voting. Add a spec to the list only after it was green on recent nights. The
nightly skips when the newest nightly or manual run on the same staging commit
that executed the suite was green.

---

**VRT-baseline regen (MEH-991) pushes with the VRT bot App token, which starts CI**. Only when `vrt-update.yml` warns it fell back to `GITHUB_TOKEN` does the PR need a follow-up push (merge staging).
