# MEH-4467 — a PR runs only the E2E specs its change can reach

> Status: **applied** (register row `e2e-smart-select`). Prepared 15/12/2026,
> rebuilt on the 21/12 staging file, applied through the GitHub web editor on
> Sapir's word (decision card, 20/12), then checked byte for byte by sha256.

## Why

Sapir, 15/12/2026, chose «smart tests only» on a decision card: a PR runs the
E2E specs related to the files it changes; the full suite runs once on
staging; the repo stays user-owned (no org, no native merge queue, no
Mergify) and GitHub auto-merge stays the merge tool. It replaces the
«one E2E per PR in the Mergify queue» plan of 09/12.

Since then the Mergify queue came back (batches of 5, MEH-4440, #6730). A
queue batch is the last check before staging, so it runs the **full** suite:
a link the selection missed is caught there, and staging stays green
(rule 41). The saving is on every PR run before the queue.

Industry: test impact analysis. GitLab picks E2E tests from source paths
recorded while the suite ran (docs.gitlab.com/development/testing_guide/end_to_end);
Datadog does the same from per-test coverage
(docs.datadoghq.com/tests/test_impact_analysis/how_it_works); Martin Fowler,
«The Rise of Test Impact Analysis». Playwright's own `--only-changed` looks
only at changed test files, with no import graph, so it cannot see an app
change (checked 15/12, Playwright 1.46+ release notes).

## What the repo side already holds (this PR)

- `frontend/e2e/flows/_route-map.ts` — when `E2E_ROUTE_MAP` is set, every
  spec writes the pages and `/api` reads it opened (one NDJSON row each).
  Installed by the shared `_cloudinary-stub` page fixture. Off when unset.
- `scripts/ci/e2e-select-specs.mjs` — maps the PR's changed files to specs:
  reverse import graph to the pages under `app/`, Next's route precedence,
  message keys to the files that name them, a spec or helper to itself and
  its importers. It chooses the **full** suite for backend, global files
  (root layout, middleware, configs, `package*.json`, `public/`, the
  Playwright config and global setup), a deleted file, anything it cannot
  map, no route map, or a selection of half the specs or more. A spec with
  no recorded or literal path always runs. Output: `mode` (selected / full /
  none), `specs`, `count`, `shards`, `shard_total`.
- `scripts/ci/__tests__/e2e-select-specs.test.mjs` — `node --test`, 20 cases,
  one anchored on the real repo.

## What this patch changes — `.github/workflows/e2e.yml`

1. `filter` job: on a PR, fetch the `e2e-route-map-*` artifacts of the
   newest staging run where both shards uploaded one (any error leaves no
   map → full), run the selector against
   `HEAD^1` (the base tip of the merge commit), expose its four outputs.
   If the selector itself fails, the mode is full. A Mergify queue batch
   (`mergify/merge-queue/*`) is always full.
2. `e2e` job: `mode == none` skips the job; `selected` runs only
   `E2E_SPECS` (read through `env`, never interpolated into the script) on
   1, 2 or 4 shards; every other event is unchanged. Full runs (non-PR) set
   `E2E_ROUTE_MAP`; a shard that passed uploads `e2e-route-map-<shard>`
   (14 days). A failed shard uploads nothing, since it may have stopped
   before its later pages.
3. `e2e-report`: the shard count follows the selection. The warn-only
   Lighthouse step, which runs on shard 2 of a PR, runs on shard 1 when the
   selection has only one shard.
4. `e2e-gate`: a skipped suite is accepted when the selection is `none`.
   Every other case is as before (`check_ran`).

Not changed: `e2e-burn-in` (changed specs × 10), `e2e-webkit-core`, the
nightly, staging pushes (always full), private mode's label rule.

### Known limits

- The map is as old as the newest staging run that recorded one. A page
  added since then has no recorded spec; its literal route strings in specs
  still select them, and a change under a new page with no spec selects
  nothing for it (that is true today too: no spec covers it).
- The `run-e2e` label does not force a run when the selection is `none`:
  `none` means no spec CI runs can see the change.
- A selected shard whose specs all skip would read `executed=0` and red the
  report (the coverage floor). With the demo passwords set in CI no
  selected spec skips wholesale; if one does, the floor reds loudly, never
  green.

## Checks run on the patched file

- YAML parses (`python3 -c 'import yaml; yaml.safe_load(...)'`).
- `WF_DIR=<copy> bash scripts/checks/e2e-gate-selftest.sh` → `GUARD PASS`.
- `bash -n` on the three changed step scripts.
- Base file sha256 = `origin/staging` 2a25a12c2 `e2e.yml` (21/12):
  `14965acb0a5e00d387f4bbac961f694aa39cc3274c2c0640b72dd908a3a34aa5`.
  The 15/12 base (`72a786d1…`) changed under it (#6727 postgres mirror,
  #6730 and #6908 Mergify batches, #6770 WebKit image); the patch was
  re-merged on the new file, two conflicts settled by keeping both sides
  (the queue-batch draft rule and flaky flag, and the selection).
- Patched file sha256:
  `e871c6940edb217ee27447197227d62eb7ddf4c834fdf24beec10cdba03e9603`
  (project files `ci-patches/meh-4467-e2e-smart-select.e2e.yml`).

## Applying

1. Re-check the base sha256 against the live `e2e.yml`. Changed → rebuild the
   patch on the new base, never paste over.
2. Web editor commit of the patched file to a `feature/meh-4467-*` branch
   (Chrome keeper), PR to staging.
3. `sha256sum` of the committed file = the patched hash above.
4. Register row → `applied` in that PR.
5. Same PR, the docs that describe the new behaviour: `.claude/rules/testing.md`
   «Required status checks» (a PR runs its related specs; staging runs all),
   workflow rule 40's quote (the `E2E selection` summary line names the
   specs), `docs/ci/catalog.tsv` row `e2e.yml`, `docs/TESTING.md`.
   They change with the behaviour, not before it.

## The diff

```diff
--- a/e2e.yml
+++ b/e2e.yml
@@ -111,6 +111,13 @@
         frontend: ${{ steps.unit_only.outputs.only == 'true' && 'false' || steps.filter.outputs.frontend }}
         backend: ${{ steps.filter.outputs.backend }}
         nightly_unchanged: ${{ steps.nightly.outputs.unchanged }}
+        # MEH-4467 (Sapir 15/12 «smart tests only»): on a PR, which specs run.
+        # selected = only e2e_specs; full = the whole suite; none = nothing the
+        # suite covers was reached. Empty on every other event (= full).
+        e2e_mode: ${{ steps.select.outputs.mode }}
+        e2e_specs: ${{ steps.select.outputs.specs }}
+        e2e_shards: ${{ steps.select.outputs.shards }}
+        e2e_shard_total: ${{ steps.select.outputs.shard_total }}
       steps:
         # MEH-3507 (Sapir 20/11): skip the nightly suite when staging has not
         # moved since a nightly or manual run that executed the Chromium suite
@@ -213,6 +220,70 @@
             if [ -z "$rest" ]; then only=true; else only=false; fi
             echo "only=$only" >> "$GITHUB_OUTPUT"
             echo "frontend files that are not unit tests: ${rest:-none} -> only=$only"
+        # MEH-4467: the full staging and nightly runs record which pages each
+        # spec opens (artifacts e2e-route-map-<shard>, frontend/e2e/flows/_route-map.ts).
+        # Take them from the newest staging run where BOTH shards uploaded one
+        # (a shard uploads only when it passed, so the map is whole). Any error
+        # leaves no map, and no map makes the selector choose the full suite.
+        - name: Fetch the route map (MEH-4467)
+          id: routemap
+          if: github.event_name == 'pull_request'
+          continue-on-error: true
+          env:
+            GH_TOKEN: ${{ github.token }}
+            REPO: ${{ github.repository }}
+          run: |
+            set -euo pipefail
+            rm -f "$RUNNER_TEMP/route-map.ndjson"
+            runs_of() {
+              curl -fsS -H "Authorization: Bearer $GH_TOKEN" -H "Accept: application/vnd.github+json" \
+                "https://api.github.com/repos/$REPO/actions/artifacts?name=$1&per_page=50" \
+                | jq -r '.artifacts[] | select(.expired | not) | select(.workflow_run.head_branch == "staging") | .workflow_run.id'
+            }
+            shard2=" $(runs_of e2e-route-map-2 | tr '\n' ' ') "
+            run_id=""
+            for id in $(runs_of e2e-route-map-1); do
+              case "$shard2" in *" $id "*) run_id="$id"; break ;; esac
+            done
+            [ -n "$run_id" ] || { echo "no whole route map on staging in the last 14 days"; exit 0; }
+            mkdir -p "$RUNNER_TEMP/routemap"
+            curl -fsS -H "Authorization: Bearer $GH_TOKEN" -H "Accept: application/vnd.github+json" \
+              "https://api.github.com/repos/$REPO/actions/runs/$run_id/artifacts?per_page=100" \
+              | jq -r '.artifacts[] | select(.name | startswith("e2e-route-map-")) | select(.expired | not) | .archive_download_url' \
+              | while read -r url; do
+                  curl -fsSL -H "Authorization: Bearer $GH_TOKEN" -o "$RUNNER_TEMP/routemap/part.zip" "$url"
+                  unzip -o -q "$RUNNER_TEMP/routemap/part.zip" -d "$RUNNER_TEMP/routemap/parts"
+                done
+            cat "$RUNNER_TEMP"/routemap/parts/*.ndjson > "$RUNNER_TEMP/route-map.ndjson"
+            echo "route map from run $run_id: $(wc -l < "$RUNNER_TEMP/route-map.ndjson") rows"
+        # The checkout is the PR's merge commit, so HEAD^1 is the base tip and
+        # the diff is exactly this PR. Fails closed: if the selector errors,
+        # the mode is full.
+        - name: Select E2E specs (MEH-4467)
+          id: select
+          if: github.event_name == 'pull_request'
+          env:
+            HEAD_REF: ${{ github.head_ref }}
+          run: |
+            # A Mergify queue batch is the last check before staging: it runs
+            # the full suite, so a missed link in the selection is caught there
+            # and staging stays green (rule 41).
+            case "$HEAD_REF" in
+              mergify/merge-queue/*)
+                echo "queue batch: full suite" > "$RUNNER_TEMP/select-reasons.txt"
+                out="mode=full" ;;
+              *)
+                out=$(node scripts/ci/e2e-select-specs.mjs --base HEAD^1 --map "$RUNNER_TEMP/route-map.ndjson" 2> "$RUNNER_TEMP/select-reasons.txt") || out="mode=full" ;;
+            esac
+            printf '%s\n' "$out" | tee -a "$GITHUB_OUTPUT"
+            cat "$RUNNER_TEMP/select-reasons.txt"
+            {
+              echo "### E2E selection (MEH-4467)"
+              printf '%s\n' "$out" | sed -n 's/^mode=/mode: /p; s/^count=/specs: /p'
+              echo '```'
+              cat "$RUNNER_TEMP/select-reasons.txt"
+              echo '```'
+            } >> "$GITHUB_STEP_SUMMARY"
 
   e2e:
     # NOTE (MEH-1044): job name kept verbatim although the target is now
@@ -226,7 +297,7 @@
     # the two blob reports into ONE verdict. `e2e-gate` still reads
     # `needs.e2e.result`, which GitHub aggregates over the matrix: any red
     # shard is red.
-    name: Playwright E2E (Vercel preview) ${{ matrix.shard }}/${{ github.event_name == 'pull_request' && !(vars.CI_MODE == 'private' || github.event.repository.private) && 4 || 2 }}
+    name: Playwright E2E (Vercel preview) ${{ matrix.shard }}/${{ needs.filter.outputs.e2e_mode == 'selected' && needs.filter.outputs.e2e_shard_total || (github.event_name == 'pull_request' && !(vars.CI_MODE == 'private' || github.event.repository.private) && 4 || 2) }}
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 30
     needs: filter
@@ -237,7 +308,9 @@
         # local backend and its own runner IP, so nothing is shared and the
         # per-IP limits stay per shard. Staging/nightly keep 2: they share the
         # real staging backend (pool 10+5, MEH-2398), so they do not double load.
-        shard: ${{ fromJSON(github.event_name == 'pull_request' && !(vars.CI_MODE == 'private' || github.event.repository.private) && '[1, 2, 3, 4]' || '[1, 2]') }}
+        # MEH-4467: a PR that runs only its related specs gets 1, 2 or 4
+        # shards by how many there are (e2e-select-specs.mjs shardsFor).
+        shard: ${{ fromJSON(needs.filter.outputs.e2e_mode == 'selected' && needs.filter.outputs.e2e_shards || (github.event_name == 'pull_request' && !(vars.CI_MODE == 'private' || github.event.repository.private) && '[1, 2, 3, 4]' || '[1, 2]')) }}
     # MEH-2895: one queue PER SHARD, so the two halves of one run go in
     # parallel. The shared-backend protection stays: at most one run's shard N
     # at a time, so at most two suites hit Railway staging together.
@@ -292,7 +365,8 @@
       github.actor != 'dependabot[bot]' &&
       (github.event.action != 'labeled' || github.event.label.name == 'run-e2e') &&
       (!github.event.pull_request.draft || startsWith(github.head_ref, 'mergify/merge-queue/')) &&
-      needs.filter.outputs.nightly_unchanged != 'true'
+      needs.filter.outputs.nightly_unchanged != 'true' &&
+      needs.filter.outputs.e2e_mode != 'none'
 
     # MEH-2973: PR runs test against a throwaway backend on localhost:8080,
     # seeded from the same scripts as staging; every other event keeps Railway
@@ -500,9 +574,17 @@
         # gets its Linear card, as on staging, instead of ejecting the whole
         # batch (6894 left the queue for Favorites D1 on 19/12, 430 passed, 1
         # flaky). A test that fails both attempts still fails the batch.
-        run: npx playwright test ${{ github.event_name == 'pull_request' && !startsWith(github.head_ref, 'mergify/merge-queue/') && '--fail-on-flaky-tests' || '' }} --shard=${{ matrix.shard }}/${{ github.event_name == 'pull_request' && !(vars.CI_MODE == 'private' || github.event.repository.private) && 4 || 2 }}
+        # MEH-4467: on a PR whose selection is `selected`, only those specs run
+        # (E2E_SPECS, read through env: a file name is PR content). A queue
+        # batch always runs the full suite (Select step). The full runs record
+        # the route map the next PRs select from.
+        run: |
+          read -r -a SPEC_ARGS <<< "${E2E_SPECS:-}"
+          npx playwright test "${SPEC_ARGS[@]}" ${{ github.event_name == 'pull_request' && !startsWith(github.head_ref, 'mergify/merge-queue/') && '--fail-on-flaky-tests' || '' }} --shard=${{ matrix.shard }}/${{ needs.filter.outputs.e2e_mode == 'selected' && needs.filter.outputs.e2e_shard_total || (github.event_name == 'pull_request' && !(vars.CI_MODE == 'private' || github.event.repository.private) && 4 || 2) }}
         working-directory: frontend
         env:
+          E2E_SPECS: ${{ needs.filter.outputs.e2e_mode == 'selected' && needs.filter.outputs.e2e_specs || '' }}
+          E2E_ROUTE_MAP: ${{ github.event_name != 'pull_request' && format('{0}/route-map-{1}.ndjson', runner.temp, matrix.shard) || '' }}
           PLAYWRIGHT_BASE_URL: http://localhost:3000
           CI: "true"
           # MEH-999: unlock the authenticated specs. global-setup.ts provisions
@@ -562,10 +644,13 @@
       # (scripts/checks/lighthouserc.cjs, measured on production); one run
       # per page, so the timing lines are noisy and stay warnings. A line
       # this build crosses prints a ::warning:: and never fails the job.
+      # MEH-4467: a PR whose E2E selection runs on one shard has no shard 2,
+      # so there it runs on shard 1.
       - name: Lighthouse budget (warn-only, this PR's build)
         id: lighthouse-pr
         if: >-
-          always() && github.event_name == 'pull_request' && matrix.shard == 2 &&
+          always() && github.event_name == 'pull_request' &&
+          matrix.shard == ((needs.filter.outputs.e2e_mode == 'selected' && needs.filter.outputs.e2e_shard_total == '1') && 1 || 2) &&
           steps.e2e-run.outcome != 'cancelled' && steps.e2e-run.outcome != 'skipped'
         continue-on-error: true
         timeout-minutes: 8
@@ -618,6 +703,18 @@
           # A "re-run failed jobs" attempt uploads the same name again.
           overwrite: true
 
+      # MEH-4467: the pages each spec opened on this full run, for the PR
+      # selector. Only a passing shard uploads: a failed one may have stopped
+      # early and recorded a part of its pages. Kept 14 days.
+      - name: Upload route map (MEH-4467)
+        if: success() && github.event_name != 'pull_request'
+        uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
+        with:
+          name: e2e-route-map-${{ matrix.shard }}
+          path: ${{ runner.temp }}/route-map-${{ matrix.shard }}.ndjson
+          retention-days: 14
+          if-no-files-found: ignore
+
       - name: Upload Playwright report
         uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
         if: failure()
@@ -950,7 +1047,7 @@
     name: E2E report (merged shards)
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 10
-    needs: e2e
+    needs: [filter, e2e]
     if: >-
       always() && needs.e2e.result != 'skipped' &&
       needs.e2e.result != 'cancelled'
@@ -986,7 +1083,7 @@
         id: coverage-floor
         working-directory: frontend
         env:
-          SHARD_TOTAL: ${{ github.event_name == 'pull_request' && !(vars.CI_MODE == 'private' || github.event.repository.private) && 4 || 2 }}
+          SHARD_TOTAL: ${{ needs.filter.outputs.e2e_mode == 'selected' && needs.filter.outputs.e2e_shard_total || (github.event_name == 'pull_request' && !(vars.CI_MODE == 'private' || github.event.repository.private) && 4 || 2) }}
         run: |
           mkdir -p playwright-report merged-blobs
           PARTIAL=""
@@ -1679,6 +1776,9 @@
           OTHER_LABEL: ${{ github.event.action == 'labeled' && github.event.label.name != 'run-e2e' }}
           # Dependabot is excluded from the suite by the job's own `if:`.
           IS_DEPENDABOT: ${{ github.actor == 'dependabot[bot]' }}
+          # MEH-4467: the selector found no spec that opens a changed page (or
+          # the change reached nothing the suite covers), so skipped is right.
+          E2E_MODE: ${{ needs.filter.outputs.e2e_mode }}
         run: |
           set -euo pipefail
           fail=0
@@ -1713,9 +1813,9 @@
           # is a legitimate reason to accept `skipped`; every other case, `e2e`
           # was supposed to run and must show `success`.
           # MEH-2956 adds backend/app (and the rest of the backend filter) on PRs.
-          echo "Touched -> frontend=$FRONTEND_TOUCHED backend=$BACKEND_TOUCHED other_label=$OTHER_LABEL dependabot=$IS_DEPENDABOT"
+          echo "Touched -> frontend=$FRONTEND_TOUCHED backend=$BACKEND_TOUCHED other_label=$OTHER_LABEL dependabot=$IS_DEPENDABOT selection=${E2E_MODE:-full}"
           # MEH-3453: public -> the paths demand a run; private -> the label/nightly/manual do.
-          if [ "$OTHER_LABEL" != "true" ] && [ "$IS_DEPENDABOT" != "true" ] && { { [ "$PRIVATE_MODE" != "true" ] && { [ "$FRONTEND_TOUCHED" = "true" ] || [ "$BACKEND_TOUCHED" = "true" ]; }; } || { [ "$PRIVATE_MODE" = "true" ] && [ "$MUST_RUN_PRIVATE" = "true" ]; }; }; then
+          if [ "$OTHER_LABEL" != "true" ] && [ "$IS_DEPENDABOT" != "true" ] && [ "$E2E_MODE" != "none" ] && { { [ "$PRIVATE_MODE" != "true" ] && { [ "$FRONTEND_TOUCHED" = "true" ] || [ "$BACKEND_TOUCHED" = "true" ]; }; } || { [ "$PRIVATE_MODE" = "true" ] && [ "$MUST_RUN_PRIVATE" = "true" ]; }; }; then
             check_ran "Playwright E2E (Vercel preview)" "$R_E2E"
           else
             check "Playwright E2E (Vercel preview)" "$R_E2E"
```
