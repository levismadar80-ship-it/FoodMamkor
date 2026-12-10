# Patch — new workflow `golden-path.yml`: the golden path runs on staging, and its red reaches Linear (MEH-2892)

> **Applied 10/12/2026.** Committed through the GitHub web editor by the Chrome keeper thread (2fea44567, a6fd84d65); sha256 of `golden-path.yml` checked against the value below.
>
> Prepared 09/12/2026 in the thread «להשלים את גרסת העוגן»
> (Sapir: «תעשה גם את … 2892»). Two changes, both pasted through the GitHub web
> editor by the Chrome keeper thread (the sandbox cannot write
> `.github/workflows/**`):
>
> 1. **New file** `.github/workflows/golden-path.yml` = [`golden-path.yml`](./golden-path.yml)
>    byte for byte. sha256 of the prepared file:
>    `5eacd281531d1b6217eb7230e9fb5065378278a329c623ffae8bc6b4153733ad`.
> 2. **One added line** in `.github/workflows/scheduled-failure-alert.yml`, in the
>    `workflows:` list, after `- "E2E Tests"`:
>
>    ```yaml
>          - "Golden path"
>    ```
>
> **Paste only after** the host-check fix (branch `feature/meh-2892-golden-staging-host`)
> is on staging: before it, the suite refuses `staging.mehamakor.co.il` and every
> run would be red.
>
> The register row moves to `applied` in the PR that carries both, together with a
> `docs/ci/catalog.tsv` row for the new file and «Golden path» added to the
> «Watched» list of `docs/MONITORING.md` §7.

## 1 · Why

The golden-path suite (anchor plan §C, MEH-2897) has existed since 10/11, but
nothing runs it: it is defined only for `--project=golden`, and no workflow
passes that. So the anchor record's «Golden path» row has stayed ⏳ since
v1.5.0, and the release checklist's line «חבילת ה-golden … על staging» depends on
a thread with the demo secrets remembering it.

The anchor plan's §D asked for a deliberate staging break that reaches Linear.
Today the only path from a failed run into Linear is `scheduled-failure-alert.yml`
→ a `ci-alert` GitHub issue → the GitHub → Linear sync, and it watches
production and scheduled jobs only. Nothing that runs on a schedule against
staging is on its list. Putting the golden path on a weekly schedule and on
that list gives staging the same path.

## 2 · What it adds

- **When:** Monday 04:00 UTC, and by hand (`workflow_dispatch`, input `url`,
  default staging) before a release.
- **What:** `npx playwright test --project=golden` against staging, with the
  three existing `DEMO_*_PASSWORD` secrets and the existing
  `VERCEL_AUTOMATION_BYPASS_SECRET`. The seven personas log in serially through
  `withRateLimitRetry` (`frontend/e2e/login-retry.ts`); global setup skips the
  demo-role logins on a golden-only run.
- **Guard step:** refuses any target other than the two staging hosts. The
  golden seed refuses production, and the specs create and delete rows.
- **Report:** `playwright-report` and `test-results` uploaded as an artifact for
  14 days.
- **Not a gate:** never added to a ruleset. A red can be «staging was down».
- **No new secret, no new env var, no new account.**

## 3 · What the alert path does with it

A failed **scheduled** run → `scheduled-failure-alert.yml` opens
`CI alert: Golden path failed` (label `ci-alert`, assigned to Sapir) → the sync
copies it into the Mehamakor team in Linear (Triage). A green run closes the
issue. A failed **manual** run opens nothing (someone is watching it), by the
script's design.

Measured 09/12/2026, the same path with a deliberate drill issue (the title,
label, assignee and body the script writes, opened through the REST API):
GitHub #6206 opened 18:56:20Z → Linear MEH-4512 created 18:56:20Z, the same
second. Closed 18:56:40Z. Record: `docs/release/anchor-plan.md` §D.

## 4 · How to check it after the paste

1. `sha256sum .github/workflows/golden-path.yml` equals the value above.
2. Actions → «Golden path» → Run workflow (default URL). Expect seven specs,
   `04-g4-rescue` may skip and say why.
3. Record the run id and the pass line in `docs/release/anchor-plan.md` «Status 09/12» and in the next release's anchor file.
