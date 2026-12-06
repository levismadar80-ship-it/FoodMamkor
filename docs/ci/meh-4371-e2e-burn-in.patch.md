# E2E burn-in: changed specs run 10 times on a PR (MEH-4371, 06/12/2026)

**Target:** `.github/workflows/e2e.yml`. `.github/**` is denied to CC edits
(security.md), so the change is prepared here and committed through the web
editor (Claude in Chrome, the keeper thread).

## Why

On 06/12 three flaky E2E tests were fixed at the root (MEH-4363, MEH-3872 +
MEH-4319, MEH-4335). Each had entered green on its PR and then failed 1 run in
40 to 120 on staging. One run per PR cannot see that. Google and GitLab re-run
new tests before they land; Playwright documents `--repeat-each` for it
(playwright.dev/docs/test-cli). Sapir asked on 06/12 which testing practices of
big sites are missing here; this was the first gap.

## What changes

One new job, `e2e-burn-in`, between `e2e` and `e2e-report`. Nothing else in
the file changes.

- **When:** pull requests in public CI mode only (in private mode the runner is
  Sapir's PC, MEH-3453). Same `labeled` and Dependabot guards as `e2e`.
- **What it runs:** the spec files under `frontend/e2e/flows/` and
  `frontend/e2e/visual/` that the PR adds or changes (`git diff --numstat
  HEAD^1 HEAD` on the merge checkout, `fetch-depth: 2`), at most 3, most
  changed lines first; the log names any left out. Not every importer of a
  changed helper: `_load-guard.ts` is imported by every spec. `--no-renames`,
  so a renamed and edited spec counts as added.
- **How:** `npx playwright test <specs> --project=desktop --project=mobile
  --repeat-each=10 --retries=0`, on the same local backend and build as the
  `e2e` job. The repeat count drops (never below 3) when the specs hold more
  than 80 tests, so a run stays under ~800 executions (a PR shard runs ~775 in
  its 30 minutes); timeout 60 minutes. No `--fail-on-flaky-tests`: with
  retries 0 a failed repeat is `unexpected`, nothing can be flaky.
- **Spec names are PR content:** they reach the shell through `env`
  (`SPECS`, split into an array), never through `${{ }}` inside the script.
- **Report:** `e2e-burn-in-report` artifact (`playwright-report/`,
  `test-results/`), so a red burn-in can be read and quoted (rule 39 c).
- **Shared state:** repeats run in parallel against the same demo accounts and
  database. A test that writes shared state without its own fixture can fail
  against its own repeat; that is a real isolation bug, fixed the same way.
- **No changed spec:** the select step prints «no changed spec» and every
  later step skips (a few seconds).
- **Coverage floor:** specs were selected but 0 tests ran, or no report → red.
- **Not blocking:** not in `e2e-gate`'s needs, not a required check. A red
  burn-in is visible on the PR and is handled under the flaky rule (MEH-4365).
  Promotion to a gate leg is a separate decision after two weeks of runs.
- **New secrets or variables:** none. It reuses `DEMO_*_PASSWORD`.

Measured locally on 06/12: `admin-users-reviews-categories.spec.ts` lists
560 tests under these flags (28 tests × 2 projects × 10), under the cap.

Expected sha256 of the committed file: `61f2aa9a65b4252207e2e8495fcbeab181982680909a23adfe7fd3d815fb13db`
(base: staging `e2e.yml` sha256 `fecb25d413dc0410824658c41376ca78cc60bd0a1c6fcbf07faa8b54ca8ffbe0`).

## Check after applying

The next PR that changes a spec shows «E2E burn-in (changed specs x10)» with a
log line `burn-in: ran=N unexpected=0 flaky=0 (x10)`, N = tests × 2 × 10. A
docs-only PR shows the job green with «no changed spec».

## Diff

```diff
--- a/.github/workflows/e2e.yml
+++ b/.github/workflows/e2e.yml
@@ -636,6 +636,247 @@
           if-no-files-found: warn
 
   # ─────────────────────────────────────────────────────────────────
+  # MEH-4371 — E2E BURN-IN: every spec this PR adds or changes runs 10 times,
+  # retries 0. One run per PR cannot see a 1-in-50 flake; the three flakes fixed
+  # on 06/12 (MEH-4363, MEH-3872, MEH-4335) each entered green and failed 1 run
+  # in 40-120. Google and GitLab re-run new tests before they land; Playwright's
+  # documented `--repeat-each` is the tool (playwright.dev/docs/test-cli).
+  # Only the spec files in the diff (not every importer of a changed helper:
+  # `_load-guard.ts` is imported by all of them). At most 3 specs, the ones with
+  # the most changed lines; the log names any left out. The repeat count drops
+  # below 10 when the specs hold many tests, so one run stays under ~800
+  # executions (a PR shard runs ~775 in its 30 minutes).
+  # NOT a leg of e2e-gate: it reports, it does not block. Promoting it is a
+  # separate decision after two weeks of runs (the e2e-webkit path, MEH-3153).
+  # Public CI mode only: in private mode the runner is Sapir's PC (MEH-3453).
+  # ─────────────────────────────────────────────────────────────────
+  e2e-burn-in:
+    name: E2E burn-in (changed specs x10)
+    runs-on: ubuntu-latest
+    timeout-minutes: 60
+    needs: filter
+    if: |
+      github.event_name == 'pull_request' &&
+      !(vars.CI_MODE == 'private' || github.event.repository.private) &&
+      github.actor != 'dependabot[bot]' &&
+      (github.event.action != 'labeled' || github.event.label.name == 'run-e2e')
+    concurrency:
+      group: e2e-burn-in-pr-${{ github.run_id }}
+      cancel-in-progress: false
+    env:
+      E2E_API_URL: http://localhost:8080
+      BURN_IN_REPEAT: "10"
+      BURN_IN_MAX_SPECS: "3"
+      BURN_IN_MAX_EXECUTIONS: "800"
+    services:
+      postgres:
+        image: postgres:18
+        env:
+          POSTGRES_USER: postgres
+          POSTGRES_PASSWORD: postgres
+          POSTGRES_DB: mehamakor_e2e
+        ports:
+          - 5432:5432
+        options: >-
+          --health-cmd "pg_isready -U postgres -d mehamakor_e2e"
+          --health-interval 5s
+          --health-timeout 5s
+          --health-retries 10
+
+    steps:
+      # fetch-depth 2: the PR checkout is the merge commit, whose first parent
+      # is the base tip, so `HEAD^1..HEAD` is exactly this PR's change.
+      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
+        with:
+          fetch-depth: 2
+
+      - name: Select changed specs
+        id: select
+        run: |
+          set -euo pipefail
+          git diff --numstat --no-renames --diff-filter=AM HEAD^1 HEAD -- \
+            'frontend/e2e/flows/*.spec.ts' 'frontend/e2e/visual/*.spec.ts' \
+            | awk '{ print $1 + $2, $3 }' | sort -rn > /tmp/changed-specs.txt
+          total=$(wc -l < /tmp/changed-specs.txt)
+          if [ "$total" -eq 0 ]; then
+            echo "no changed spec: nothing to burn in"
+            echo "specs=" >> "$GITHUB_OUTPUT"
+            exit 0
+          fi
+          echo "changed specs ($total), most changed lines first:"
+          cat /tmp/changed-specs.txt
+          if [ "$total" -gt "$BURN_IN_MAX_SPECS" ]; then
+            echo "::warning::$total changed specs; burning in the first $BURN_IN_MAX_SPECS. Left out:"
+            tail -n +"$((BURN_IN_MAX_SPECS + 1))" /tmp/changed-specs.txt
+          fi
+          specs=$(head -n "$BURN_IN_MAX_SPECS" /tmp/changed-specs.txt | awk '{ sub(/^frontend\//, "", $2); print $2 }' | tr '\n' ' ')
+          echo "specs=$specs" >> "$GITHUB_OUTPUT"
+
+      - name: Set up uv
+        if: steps.select.outputs.specs != ''
+        uses: astral-sh/setup-uv@1db35dd8eee11c5894872e0b383ae6c406cf738d # v10.4.0
+        with:
+          version: "latest"
+          enable-cache: true
+          cache-dependency-glob: "backend/uv.lock"
+
+      - name: Install backend dependencies
+        if: steps.select.outputs.specs != ''
+        run: uv sync --frozen
+        working-directory: backend
+
+      - name: Start local backend (background)
+        if: steps.select.outputs.specs != ''
+        run: nohup scripts/e2e/start-local-backend.sh > /tmp/backend-setup.log 2>&1 &
+        env:
+          DATABASE_URL: postgresql://postgres:postgres@localhost:5432/mehamakor_e2e
+          BACKEND_LOG: /tmp/backend.log
+          DEMO_OWNER_PASSWORD: ${{ secrets.DEMO_OWNER_PASSWORD }}
+          DEMO_CONSUMER_PASSWORD: ${{ secrets.DEMO_CONSUMER_PASSWORD }}
+          DEMO_ADMIN_PASSWORD: ${{ secrets.DEMO_ADMIN_PASSWORD }}
+
+      - name: Set up Node.js
+        if: steps.select.outputs.specs != ''
+        uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0
+        with:
+          node-version: "22"
+          cache: "npm"
+          cache-dependency-path: frontend/package-lock.json
+
+      - name: Cache Playwright browsers
+        if: steps.select.outputs.specs != ''
+        id: playwright-cache
+        uses: actions/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6.1.0
+        with:
+          path: ~/.cache/ms-playwright
+          key: playwright-${{ runner.os }}-chromium-${{ hashFiles('frontend/package-lock.json') }}
+
+      - name: Install frontend dependencies
+        if: steps.select.outputs.specs != ''
+        run: npm ci
+        working-directory: frontend
+
+      - name: Install Playwright (Chromium only)
+        if: steps.select.outputs.specs != '' && steps.playwright-cache.outputs.cache-hit != 'true'
+        run: npx playwright install --with-deps chromium
+        working-directory: frontend
+
+      - name: Wait for local backend
+        if: steps.select.outputs.specs != ''
+        run: |
+          for i in $(seq 1 120); do
+            if curl -sf -o /dev/null http://127.0.0.1:8080/health; then
+              echo "local backend ready (${i}s)"
+              exit 0
+            fi
+            if [ -s /tmp/backend-setup.status ] && [ "$(cat /tmp/backend-setup.status)" != "0" ]; then
+              echo "::error::local backend setup failed (exit $(cat /tmp/backend-setup.status))"
+              break
+            fi
+            sleep 1
+          done
+          echo "::error::local backend not ready — setup log:"
+          cat /tmp/backend-setup.log
+          tail -50 /tmp/backend.log || true
+          exit 1
+
+      - name: Build frontend
+        if: steps.select.outputs.specs != ''
+        run: npm run build
+        working-directory: frontend
+        env:
+          NEXT_TELEMETRY_DISABLED: "1"
+          NEXT_PUBLIC_API_URL: ${{ env.E2E_API_URL }}
+          NEXT_PUBLIC_GOOGLE_CLIENT_ID: 591935721343-jjrco2vpmok72to1fm8rq1ss0i2s0cj7.apps.googleusercontent.com
+
+      - name: Start Next.js server (background)
+        if: steps.select.outputs.specs != ''
+        run: nohup npm run start > /tmp/next-start.log 2>&1 &
+        working-directory: frontend
+        env:
+          NEXT_PUBLIC_API_URL: ${{ env.E2E_API_URL }}
+
+      - name: Wait for localhost readiness
+        if: steps.select.outputs.specs != ''
+        run: |
+          for i in $(seq 1 30); do
+            code=$(curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/ || echo 000)
+            if [ "$code" = "200" ]; then echo "server ready after ${i} attempt(s)"; exit 0; fi
+            sleep 3
+          done
+          echo "::error::next start did not serve 200 within ~90s."
+          tail -50 /tmp/next-start.log
+          exit 1
+
+      # The specs reach the shell through env, never through ${{ }} in the
+      # script: a file name is PR content.
+      - name: Burn in the changed specs
+        id: burn
+        if: steps.select.outputs.specs != ''
+        working-directory: frontend
+        run: |
+          read -r -a SPEC_ARGS <<< "$SPECS"
+          once=$(npx playwright test "${SPEC_ARGS[@]}" --project=desktop --project=mobile --list \
+            | sed -n 's/^Total: \([0-9]*\) tests\? in .*/\1/p')
+          once=${once:-0}
+          repeat=$BURN_IN_REPEAT
+          if [ "$once" -gt 0 ] && [ $((once * repeat)) -gt "$BURN_IN_MAX_EXECUTIONS" ]; then
+            repeat=$((BURN_IN_MAX_EXECUTIONS / once))
+            [ "$repeat" -lt 3 ] && repeat=3
+          fi
+          echo "burn-in: $once tests x$repeat, retries 0, desktop + mobile: ${SPEC_ARGS[*]}"
+          echo "repeat=$repeat" >> "$GITHUB_OUTPUT"
+          # No --fail-on-flaky-tests: with retries 0 a failed repeat is
+          # `unexpected`, so nothing can be reported flaky.
+          npx playwright test "${SPEC_ARGS[@]}" \
+            --project=desktop --project=mobile \
+            --repeat-each="$repeat" --retries=0
+        env:
+          SPECS: ${{ steps.select.outputs.specs }}
+          PLAYWRIGHT_BASE_URL: http://localhost:3000
+          CI: "true"
+          DEMO_OWNER_PASSWORD: ${{ secrets.DEMO_OWNER_PASSWORD }}
+          DEMO_CONSUMER_PASSWORD: ${{ secrets.DEMO_CONSUMER_PASSWORD }}
+          DEMO_ADMIN_PASSWORD: ${{ secrets.DEMO_ADMIN_PASSWORD }}
+
+      # A burn-in that ran nothing must not read as a pass (testing.md «A probe
+      # whose null output is also its reassuring output»): specs were selected,
+      # so at least one test must have run.
+      - name: Burn-in coverage floor
+        if: always() && steps.burn.outcome != 'skipped' && steps.burn.outcome != 'cancelled'
+        working-directory: frontend
+        env:
+          REPEAT: ${{ steps.burn.outputs.repeat }}
+        run: |
+          REPORT=playwright-report/results.json
+          if [ ! -f "$REPORT" ]; then
+            echo "::error::burn-in wrote no report: nothing is known about the changed specs."
+            exit 1
+          fi
+          read -r ran unexpected flaky < <(node -e '
+            const s = require("./" + process.argv[1]).stats;
+            console.log(s.expected + s.unexpected + s.flaky, s.unexpected, s.flaky);
+          ' "$REPORT")
+          echo "burn-in: ran=$ran unexpected=$unexpected flaky=$flaky (x$REPEAT)"
+          if [ "$ran" -eq 0 ]; then
+            echo "::error::burn-in selected specs but ran 0 tests."
+            exit 1
+          fi
+
+      # The report and traces of a red burn-in, so its failures can be read
+      # and quoted (rule 39 c), as the e2e shards keep theirs.
+      - name: Upload burn-in report
+        if: always() && steps.burn.outcome != 'skipped'
+        uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
+        with:
+          name: e2e-burn-in-report
+          path: |
+            frontend/playwright-report/
+            frontend/test-results/
+          retention-days: 7
+          if-no-files-found: warn
+
+  # ─────────────────────────────────────────────────────────────────
   # MEH-2895 — E2E REPORT: one verdict for the two shards.
   # Merges the shards' blob reports, re-derives the counts the old single job
   # computed (executed / unexpected / flaky / skipped), fails if either shard
```
