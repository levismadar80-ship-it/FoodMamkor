# tsc-ratchet-gate — make «Frontend tsc strict» blocking through a ratchet (MEH-581, Sapir 20/12)

State: **applied** (20/12, by the Chrome keeper on PR #6960; diff checked against the six edits below). The baseline was then corrected to CI's count: CI generates `lib/generated/api.zod.js`, so five `manual/` specs report TS7016 (untyped import) there instead of TS2307 (missing file); the total stays 96.

## Why
Sapir asked to fix the 24 known errors in `e2e/rtl.spec.ts` and then make the job blocking. Measured 20/12 on staging: `npx tsc --project tsconfig.e2e.json --noEmit` reports **0 errors in rtl.spec.ts** (fixed earlier) but **96 errors in 40 other e2e files** (43 × TS7016 untyped JS imports, 21 × TS7006, 13 × TS2459, others). Making the job blocking as it stands would red every frontend PR. So this freezes the 96 per file and error code (`frontend/scripts/tsc-ratchet-baseline.tsv`) and fails only on a new error, the same design as the Knip and mypy ratchets. Shown failing: one added `const x: number = "x"` in an e2e spec → exit 1 with `new tsc error e2e/rtl.spec.ts TS2322: 0 -> 1`; reverted → exit 0.

## The edits (`.github/workflows/pr-checks.yml`, all in place, nothing else)
1. Job `frontend-tsc-strict`: `name: Frontend tsc strict (warn-only)` → `name: Frontend tsc strict (ratchet)`.
2. Same job: delete the line `    continue-on-error: true`.
3. Same job: replace the last step
   ```yaml
         - name: Run tsc strict (e2e files, warn-only — errors logged, check passes)
           run: npx tsc --project tsconfig.e2e.json --noEmit || true
   ```
   with
   ```yaml
         - name: Ratchet self-test (the comparator must still discriminate)
           run: node scripts/tsc-ratchet.mjs --self-test

         - name: tsc ratchet (baseline frozen; only NEW errors fail)
           run: node scripts/tsc-ratchet.mjs
   ```
4. The comment block above the job (`# JOB 7: frontend-tsc-strict …`): replace its lines about «Baseline: 24 errors in e2e/rtl.spec.ts … Two-layer warn-only» with: `Ratcheted (Sapir 20/12): the 96 errors measured that day are frozen per file and error code in frontend/scripts/tsc-ratchet-baseline.tsv; only a new one fails.`
5. The reuse step's leg map: `R_FRONTEND_TSC: leg("Frontend tsc strict (warn-only)")` → `R_FRONTEND_TSC: leg("Frontend tsc strict (ratchet)")`.
6. `CI gate`: `check "Frontend tsc strict (warn-only)" "$R_FRONTEND_TSC"` → `check_ran "Frontend tsc strict (ratchet)" "$R_FRONTEND_TSC"` (a skipped leg on a frontend PR is then red, as for Knip).

The script and baseline live under `frontend/`, so the existing `frontend/**` filter already runs the job when either changes.

## After applying
In the same commit, `docs/ci/test-layers.tsv` row L0: `Frontend tsc strict (warn-only)` → `Frontend tsc strict (ratchet)`, then `python scripts/ci/ci_catalog.py` (the catalog guard checks every job name there against the workflows, so this row moves together with edit 1; the thread does this part after the keeper's commit if the keeper cannot).

YAML must parse; the PR's run must show the job named «Frontend tsc strict (ratchet)» green with `tsc e2e errors: 96 now, 96 in baseline`. Then set this State line and the register row to `applied`. If `npm-audit-gate` lands first, edits 5 and 6 sit next to its lines; they do not overlap.
