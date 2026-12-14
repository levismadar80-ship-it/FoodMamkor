> **✅ Status: APPLIED — as-of 10/12/2026.** Committed by the Chrome keeper as ece766daf on PR #6293; sha256 of `pr-checks.yml` measured `93d24c9f…261f`, equal to the prepared file.

# `Paths filter` reuse — a timed-out label run must not turn a green code run red (MEH-4545)

Target: `.github/workflows/pr-checks.yml`, job `changes`, step `Reuse the code run of this commit (label / body events)`.

## What went wrong (measured 10/12)

Seen on #6267, #6268, #6261 and #6259.

1. **The 35-minute fallback never ran.** The step has no `shell:`, so GitHub runs it with `bash -e` (the step's own `set -uo pipefail` adds pipefail and leaves `-e` on). When the wait ended without a result, `wait_and_relookup` returned 1. The bare call `wait_and_relookup; rc=$?` then ended the step at exit 1, before `rc` was read, so "running every leg here" never happened. Example: job 149006374617, where the wait ran from 08:44 to 09:19 and then exited 1 with no message. Paths filter went red, every heavy leg was skipped, and the vitest and pytest aggregators (`if: !cancelled()`) still ran. They reported `failure` with "A vitest shard did not pass (result=skipped)".
2. **The next label or body run reused that red.** `lookup()` takes the newest `success` or `failure` of each leg from every finished run of the commit. That run's aggregator `failure` was newer than the code run's `success`. On #6267 (head 090d045), the code run had vitest green, and run 48521569348 still read `R_FRONTEND_VITEST: failure` and posted a red CI gate.

## The change

```diff
--- a/.github/workflows/pr-checks.yml
+++ b/.github/workflows/pr-checks.yml
@@ -328,6 +328,13 @@
             jobs="[]"
             for r in $runs; do
               page=$(gh api "repos/$GH_REPO/actions/runs/$r/jobs?filter=all&per_page=100" --jq '.jobs')
+              # MEH-4545: only a run whose own Paths filter succeeded measured
+              # anything. When it failed (a 35-minute wait that ended red), every
+              # heavy leg there skipped and the vitest / pytest aggregators still
+              # ran and reported `failure` for the skipped shards; reusing that
+              # turned a green code run into a red CI gate (#6267, 10/12).
+              pf=$(jq -r '[.[] | select(.name == "Paths filter")] | max_by(.id) | .conclusion // "missing"' <<<"$page")
+              [ "$pf" = "success" ] || continue
               jobs=$(jq -s 'add' <(printf '%s' "$jobs") <(printf '%s' "$page"))
             done
             jq -c '
@@ -390,7 +397,10 @@
           echo "Earlier results for $HEAD_SHA on this base: $prior"
           if [ -n "$(first_missing)" ]; then
             [ "$PRIVATE_MODE" = "true" ] && no_reuse "Private mode: no wait (one runner) — running every leg here."
-            wait_and_relookup; rc=$?
+            # MEH-4545: the step shell is `bash -e`, so a bare call that returns
+            # 1 or 2 ended the step red before rc was read: the 35-minute
+            # fallback («every leg runs here») never ran.
+            rc=0; wait_and_relookup || rc=$?
             if [ "$rc" = "2" ]; then
               echo "::error::The PR head moved past $HEAD_SHA while this run waited; the newer push's run is the one that counts."
               exit 1
```

* `rc=0; wait_and_relookup || rc=$?` keeps the step alive, so rc 1 takes the existing fallback ("every leg runs here") and rc 2 the existing "head moved" message.
* A run whose own `Paths filter` did not succeed measured nothing, so `lookup()` skips it. A reuse run still counts: its Paths filter succeeds and its heavy legs are `skipped`, which `leg()` already ignores.

## Evidence

* `git apply --check` against `origin/staging` (pr-checks.yml blob `d89e9393b46c`): clean. The YAML parses, and `bash -n` passes on the patched step.
* **Fix 1, shown both ways.** The step script was run with a stub `gh` whose own-run lookup fails, so the wait returns 1, under `bash --noprofile --norc -eo pipefail`. Today's step: `exit=1`, no output. Patched step: `exit=0`, `reuse=false`.
* **Fix 2, replayed on real jobs.** The jobs of every finished run of #6267's head 090d045, run 48521569348 excluded, were put through `lookup()`'s `leg()` filter. Today: `R_FRONTEND_VITEST = failure`. Patched: `success`. Build and Knip are `success` in both.
* sha256 of `pr-checks.yml`: before `215e1e37f49401034fbc2db15dce3d0e9780c25539effc529b3d723877486713`, after `93d24c9fa8ec06e290638da6907773438c1105694fbf01cfcd3f73d92f93261f`. The "after" holds only while staging's `pr-checks.yml` is still blob `d89e9393b46c`. If it moved, apply the two hunks by hand and re-measure.

## How to apply (Chrome keeper)

1. Open `.github/workflows/pr-checks.yml` on this PR's branch in the GitHub web editor.
2. Make the two edits shown in the diff above, byte for byte (indentation is spaces).
3. Commit with the message `ci(pr-checks): reuse skips a run whose Paths filter failed; the wait's rc no longer ends the step (MEH-4545)`.
4. The thread checks the committed blob's sha256 against the "after" value, then moves the register row to `applied` and this banner to APPLIED.

## Not covered

The aggregators still report `failure` when their shards were skipped because Paths filter failed. With fix 1 that path is rare: Paths filter now fails only on an API error or a head move. Fix 2 keeps those runs out of reuse either way.
