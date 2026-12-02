# Patch: a run that started while the PR was a draft does not overwrite the ready verdict (MEH-4178)

**Target:** `.github/workflows/pr-checks.yml`, job `ci-gate`. `.github/**` is denied to CC edits (security.md), so the change is prepared here and committed through the web editor, on this PR's branch.

**Why:** PR #5701, head `ce74980`, 02/12/2026. Its `ready_for_review` run (46939225266) went green at 18:29 UTC. Two runs whose events fired while the PR was still a draft, `opened` (46940175671) and `edited` (46939604786), carry `draft: true` in their payload, so Env drift and the other legs skip there. They sit in other concurrency groups than the ready run (MEH-1653), and the runner queue let them finish after it, at 18:33 and 18:38. Their `CI gate` failed ("Env drift: skipped"), and the newest `CI gate` check on the commit read red, so the PR stayed blocked with auto-merge armed. Rule 46 (MEH-4173) opens every PR as a draft, so every PR can hit this. It is not the MEH-4173 reuse step: none of the three runs took the reuse path for Env drift, which is not a reused leg.

**What changes:**

- New permission `checks: read`, for the commit's check runs.
- A new first step in `ci-gate`, `Stale draft run`. It runs only when the event payload says the PR is a draft. It reads the PR's live state. If the PR is still a draft, or the read fails, nothing changes: the gate judges this run's legs as before.
- If the PR is now ready, the step reads the commit's check runs, paginated (not the runs listing: `actions/runs?head_sha=` returned nothing for `ce74980` while three runs existed). A run "with the PR ready" is one where `Env drift (.env.example)` executed (`success` / `failure`) or has not finished yet; a skipped job finishes at once. Only `pull_request` runs count (a `workflow_dispatch` run measured the branch, not the merge ref). This run is excluded.
- If any such run still has a `CI gate` not finished, the verdict is `none`. Otherwise it is the newest finished `CI gate` among them.
- The aggregate step copies the verdict: `success` → green. `failure` or `none` → red, and the ready run posts its own verdict when it finishes.

No gate is loosened (rule 32): a green is copied only from a finished gate that judged this commit with every leg running, and only when no other ready run of the commit is still going. A red is copied as red. A draft-payload run on a PR that is still a draft fails exactly as before. Every API or jq error ends in red.

**Reviewer (rule 5a, fresh subagent):** no red-to-green path found. Four findings, all fixed before applying: (1) `checks: read` was missing from the token; (2) an older green could be copied while a newer ready run was still running, now `none`; (3) no paging, now `--paginate`; (4) a `workflow_dispatch` run could supply the verdict, now `pull_request` only. Docs it named were updated in this PR: testing.md «Required status checks», workflow.md rule 46, docs/DEPLOYMENT.md (Env drift does skip on a draft, and MEH-4178 relies on it).

**Expected file sha256 after applying:** `648e97dfa91b75d28e72ec49cd3e7f288f4d1772df8a4d99fc8d7300d7369bf3`

**Checked:** `git apply --check` on staging `72a0abf08`; `yaml.safe_load`; `bash -n` on the step. The step ran against real commits with a personal token (the job token's `checks: read` is proven by the first real run after merge), and against a `gh` shim for the cases no live commit shows:

| Case | Result |
|---|---|
| #5701 `ce74980`, as the stale `opened` run 46940175671 | `success` (from 46939225266) |
| #5697 `790d549`, as the stale `edited` run 46907332332 | `success` (from 46907334185) |
| #5699 `df0f2e7`, as the stale code run 46914186342 | `success` (from 46914234821) |
| #5701, as the ready run itself (self excluded, no other ready run) | `none` → red |
| shim: newest ready gate `failure`, older `success` | `failure` → red |
| shim: newest ready gate `success`, older `failure` | `success` |
| shim: the ready run's gate is re-running (queued) | `none` → red |
| shim: a newer ready run still has Env drift running | `none` → red |
| shim: a newer `workflow_dispatch` green, the PR run red | `failure` → red |
| shim: no run with Env drift executed | `none` → red |
| shim: PR still a draft | `stale=false`, old behaviour |
| PR read fails (PR 999999) | `stale=false`, old behaviour |
| aggregate with `STALE=true` and `success` / `failure` / `none` | exit 0 / 1 / 1 |

## Diff

```diff
--- a/.github/workflows/pr-checks.yml
+++ b/.github/workflows/pr-checks.yml
@@ -46,6 +46,9 @@
   # MEH-4173: the Paths filter job looks up the earlier code run of the same
   # commit (Actions runs/jobs API) so a label or body edit can reuse it.
   actions: read
+  # MEH-4178: CI gate reads the commit's check runs to tell a draft-time run
+  # from a run with the PR ready.
+  checks: read
 
 concurrency:
   # MEH-1653: ready_for_review מקבל group נפרד כדי שלא יבטל ריצת synchronize
@@ -1204,8 +1207,72 @@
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
+          # (02/12, ce74980). Paginated: `filter=all` keeps every attempt.
+          q="repos/$GH_REPO/commits/$HEAD_SHA/check-runs?filter=all&per_page=100&check_name"
+          run_of='(.details_url // "") | capture("/runs/(?<r>[0-9]+)/").r'
+          # A run with the PR ready = Env drift executed there, or has not
+          # finished yet (a skipped job finishes at once). Not this run.
+          ready=$(gh api --paginate "$q=Env%20drift%20(.env.example)" \
+            --jq ".check_runs[] | select(.status != \"completed\" or .conclusion == \"success\" or .conclusion == \"failure\") | $run_of" \
+            | sort -u | grep -vx "$SELF") || ready=""
+          gates=$(gh api --paginate "$q=CI%20gate%20(required)" --jq '.check_runs[]' | jq -s '.') || gates=""
+          verdict=none
+          if [ -n "$ready" ] && [ -n "$gates" ]; then
+            ok=true
+            for r in $ready; do
+              ev=$(gh api "repos/$GH_REPO/actions/runs/$r" --jq .event) || { ok=false; break; }
+              # Only a pull_request run measured the merge ref.
+              [ "$ev" = "pull_request" ] || continue
+              g=$(jq -r --arg r "$r" "[.[] | select(($run_of) == \$r)]
+                | if length == 0 then \"none\"
+                  elif any(.status != \"completed\") then \"running\"
+                  else (sort_by(.started_at) | last | \"\\(.status) \\(.conclusion) \\(.started_at)\") end" <<<"$gates") || { ok=false; break; }
+              case "$g" in
+                completed\ *) echo "$g $r" ;;
+                *) echo "Run $r with the PR ready has not finished its CI gate ($g) — waiting for it." >&2; ok=false; break ;;
+              esac
+            done > ready_gates.txt
+            if [ "$ok" = true ] && [ -s ready_gates.txt ]; then
+              verdict=$(sort -k3 ready_gates.txt | tail -1 | awk '{print $2}')
+              echo "Newest finished CI gate of $HEAD_SHA from a run with the PR ready: $(sort -k3 ready_gates.txt | tail -1)"
+            fi
+          fi
+          echo "Verdict copied: $verdict"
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
@@ -1239,6 +1306,17 @@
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
