# npm-audit-gate — block a PR whose frontend dependencies have a high CVE (Sapir 20/12)

State: **applied** (20/12, by the Chrome keeper on PR #6959; the workflow file matched the prepared sha256 0017c222…690a).

## Why
`pip-audit` blocks a PR that changes the backend manifests (MEH-1585). The frontend had no twin: `dependency-audit.yml` runs `npm audit`, but on its own paths filter and outside the `CI gate`, so a PR can merge with a new high-severity npm advisory. Sapir asked for npm audit at level high to block like pip-audit.

Measured 20/12 on staging 647ab0d: `npm audit --package-lock-only --audit-level=high` in `frontend/` exits 0 (1 low, 1 moderate, 0 high), so the new leg starts green.

## What changes (`.github/workflows/pr-checks.yml` only)
1. `changes` job: a new filter output `npm_deps` (`frontend/package.json`, `frontend/package-lock.json`), passed to the reuse step as `NPM_DEPS`.
2. A new job `npm-audit` («Frontend dependency audit (npm audit)»), the same `if:` shape as `pip-audit`, running `npm audit --package-lock-only --audit-level=high` in `frontend/`. Lockfile only, so no install (under a minute).
3. `CI gate`: `npm-audit` in `needs`, `R_NPM_AUDIT` / `NPM_DEPS_TOUCHED` in env, a `check_ran` when the frontend manifests changed, and the leg in the MEH-4173 reuse map, need list and prior loop.

The leg runs and is enforced only on a PR that changes the frontend manifests, as pip-audit does for the backend ones. A PR that changes nothing there cannot be blocked by a new advisory it did not bring; the weekly `dependency-audit.yml` run still reports those.

## Apply
`git apply docs/ci/npm-audit-gate.diff` on this branch, or paste `/mnt/project-files/ci/pr-checks-npm-audit.yml` over the file. Check: sha256 of `.github/workflows/pr-checks.yml` after applying is `0017c222547c82116d330fe8e04bae4b873af2a379efa18ddb4e7ad9bf1d690a` (valid against staging 647ab0d's copy; if staging's copy moved, use `git apply` and re-check with `git apply --check`). Then set this State line and the register row to `applied`.

The `.diff` stays in the repo as the record of what was applied (agent sessions cannot delete files).
