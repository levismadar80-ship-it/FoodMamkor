# Patch: a run that started while the PR was a draft does not overwrite the ready verdict (MEH-4178)

**Target:** `.github/workflows/pr-checks.yml`, job `ci-gate`. `.github/**` is denied to CC edits (security.md), so the change is prepared here and committed through the web editor, on this PR's branch.

**Why:** PR #5701, head `ce74980`, 02/12/2026. Its `ready_for_review` run (46939225266) went green at 18:29 UTC. Two runs whose events fired while the PR was still a draft, `opened` (46940175671) and `edited` (46939604786), carry `draft: true` in their payload, so Env drift and the other legs skip there. They sit in other concurrency groups than the ready run (MEH-1653), and the runner queue let them finish after it, at 18:33 and 18:38. Their `CI gate` failed ("Env drift: skipped"), and the newest `CI gate` check on the commit read red, so the PR stayed blocked with auto-merge armed. Rule 46 (MEH-4173) opens every PR as a draft, so every PR can hit this. It is not the MEH-4173 reuse step: none of the three runs took the reuse path for Env drift, which is not a reused leg.

**What changes:**

- A new first step in `ci-gate`, `Stale draft run`. It runs only when the event payload says the PR is a draft. It reads the PR's live state. If the PR is still a draft, or the read fails, nothing changes: the gate judges this run's legs as before.
- If the PR is now ready, the step reads the commit's check runs (not the runs listing: `actions/runs?head_sha=` returned nothing for `ce74980` while three runs existed). Runs where `Env drift (.env.example)` finished `success` or `failure` are runs with the PR ready. The newest finished `CI gate (required)` among them, other than this run's, is the verdict.
- The aggregate step then copies that verdict: `success` → green. `failure`, or no such run yet → red, and the ready run posts its own verdict when it finishes.

No gate is loosened (rule 32): a green is copied only from a gate that judged this commit with every leg running, and a red is copied as red. A draft-payload run on a PR that is still a draft fails exactly as before.

**Expected file sha256 after applying:** `3ec79d2e421bb5603b106168f706670139d2b6d415da01465a0886816e50d858`

**Checked:** `git apply --check` on staging `72a0abf08`; `yaml.safe_load`; `bash -n` on the step. The step ran against real commits, and against a `gh` shim for the cases no live commit shows:

| Case | Result |
|---|---|
| #5701 `ce74980`, as the stale `opened` run 46940175671 | verdict `success` (from 46939225266) |
| #5697 `790d549`, as the stale `edited` run 46907332332 | verdict `success` (from 46907334185) |
| #5699 `df0f2e7`, as the stale code run 46914186342 | verdict `success` (from 46914234821) |
| #5701, as the ready run itself (self excluded, no other ready run) | verdict `none` → red |
| shim: newest ready gate `failure`, older `success` | verdict `failure` → red |
| shim: newest ready gate `success`, older `failure` | verdict `success` |
| shim: PR still a draft | `stale=false`, old behaviour |
| shim: no run with Env drift executed | verdict `none` → red |
| PR read fails (PR 999999) | `stale=false`, old behaviour |
| aggregate with `STALE=true` and verdict `success` / `failure` / `none` | exit 0 / 1 / 1 |

## Diff

```diff
--- a/.github/workflows/pr-checks.yml
+++ b/.github/workflows/pr-checks.yml
@@ -1204,8 +1204,54 @@
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 3
     steps:
+      # MEH-4178: a run whose event fired while the PR was a draft (opened as a
+      # draft, edited or labeled while a draft) skips its legs, and it sits in
+      # another concurrency group than the ready_for_review run (MEH-1653). In
+      # the runner queue it can finish AFTER the ready run and post a red gate
+      # over the ready run's verdict. When the PR is no longer a draft, this run
+      # copies the CI gate of the newest finished run of this commit that ran
+      # with the PR ready (Env drift executed there). No such run yet = red, and
+      # the ready run posts its own verdict when it finishes. A red is copied as
+      # red. Any API error keeps the old behaviour (fail closed).
+      - name: Stale draft run
+        id: stale
+        if: ${{ github.event_name == 'pull_request' && github.event.pull_request.draft == true }}
+        env:
+          GH_TOKEN: ${{ github.token }}
+          GH_REPO: ${{ github.repository }}
+          PR: ${{ github.event.pull_request.number }}
+          HEAD_SHA: ${{ github.event.pull_request.head.sha }}
+          SELF: ${{ github.run_id }}
+        run: |
+          set -uo pipefail
+          live=$(gh api "repos/$GH_REPO/pulls/$PR" --jq .draft) || live=error
+          if [ "$live" != "false" ]; then
+            echo "PR draft now: $live — this run's verdict stands."
+            echo "stale=false" >>"$GITHUB_OUTPUT"
+            exit 0
+          fi
+          # Check runs by commit, not the runs listing: `actions/runs?head_sha=`
+          # was seen to return nothing for a commit with three finished runs
+          # (02/12, ce74980).
+          q="repos/$GH_REPO/commits/$HEAD_SHA/check-runs?filter=all&per_page=100&check_name"
+          ready=$(gh api "$q=Env%20drift%20(.env.example)" \
+            --jq '[.check_runs[] | select(.conclusion == "success" or .conclusion == "failure") | .details_url | capture("/runs/(?<r>[0-9]+)/").r]') || ready='[]'
+          verdict=$(gh api "$q=CI%20gate%20(required)" --jq '.check_runs' \
+            | jq -r --argjson ready "$ready" --arg self "$SELF" '
+                [ .[] | select(.status == "completed")
+                      | . + {run: (.details_url | capture("/runs/(?<r>[0-9]+)/").r)}
+                      | select(.run != $self and (.run as $r | $ready | index($r))) ]
+                | sort_by(.started_at) | last
+                | if . == null then "none" else "\(.conclusion) (run \(.run))" end') || verdict=none
+          echo "Newest finished CI gate of $HEAD_SHA from a run with the PR ready: $verdict"
+          verdict=${verdict%% *}
+          echo "stale=true" >>"$GITHUB_OUTPUT"
+          echo "verdict=$verdict" >>"$GITHUB_OUTPUT"
+
       - name: Aggregate required-check results
         env:
+          STALE: ${{ steps.stale.outputs.stale }}
+          STALE_VERDICT: ${{ steps.stale.outputs.verdict }}
           FRONTEND_TOUCHED: ${{ needs.changes.outputs.frontend }}
           BACKEND_TOUCHED: ${{ needs.changes.outputs.backend }}
           # MEH-1907 F-1: this output was never loaded into the step, so the
@@ -1239,6 +1285,17 @@
           set -euo pipefail
           fail=0
 
+          # MEH-4178: see the step above.
+          if [ "$STALE" = "true" ]; then
+            echo "This run started while the PR was a draft, and the PR is now ready. Its legs were draft-skipped."
+            if [ "$STALE_VERDICT" = "success" ]; then
+              echo "The newest run with the PR ready passed its CI gate — copying that."
+              exit 0
+            fi
+            echo "::error::Stale draft run: the newest finished run with the PR ready has CI gate = $STALE_VERDICT. That run's verdict decides (MEH-4178)."
+            exit 1
+          fi
+
           ok() {
             case "$1" in
               success|skipped) return 0 ;;
```
