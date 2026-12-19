# webkit-core-container — run the blocking WebKit job in the Playwright image (MEH-4716)

State: **applied** 18/12 (shell fix below applied in 4c2173eb) by the Chrome keeper: 1e04a531 (patch, tag v1.65.2) and 3bc2eb1f (tag follow-up to v1.66.0 after #6768); sha256 of `.github/workflows/e2e.yml` read back from git equals the sum below.

## Why
`Playwright E2E (WebKit core — blocking)` has a 30-minute timeout. Its step `npx playwright install --with-deps webkit` downloads ~190 MB of apt packages from the Ubuntu mirror on every run, because the browser cache holds the browser but not the system libraries (MEH-3153 note in the job). On 17/12 the mirror served 190 kB/s: the step took 17 minutes (job 154584560798, 19:01:11→19:18:25 UTC) and the job timed out twice (#6763, #6768). On a normal run the step takes 30–45 s and the tests 14–19 minutes (jobs 154562783313, 154543752959, 154479641118), so a slow mirror alone kills the job.

## What changes (job `e2e-webkit-core` only)
- `container: mcr.microsoft.com/playwright:v1.66.0-noble` in public mode (GitHub-hosted, free minutes on a public repo). The image holds WebKit and every library it links, and comes from MCR, not the apt mirror. In private mode the expression is `''`, which runs the job on the host as today (actions/runner#266, «allow container to be null/empty»): the self-hosted runner is not assumed to have Docker.
- In the image, `npx playwright install webkit` without `--with-deps`: a no-op when the tag matches the lock; if it ever does not, a WebKit download from Playwright's CDN, still no apt. On the host the step is unchanged.
- The browser cache step runs on the host only (`!job.container.id`).
- The report step reads `results.json` with node instead of jq (the image has curl, git and zstd, no jq; read from the image config's build history on 17/12).
- Not the shadow job `e2e-webkit`: its alert step uses `gh`, which the image does not have.

The tag must equal `@playwright/test` in `frontend/package-lock.json`. `frontend/__tests__/WebkitCoreImage.test.js` fails otherwise (red on the staging file, and on the 1.65.2 tag once the lock is 1.66.0; green on the prepared file). A Playwright bump (#6768 → 1.66.0) moves the tag in the same PR.

## Check after applying
- (superseded by the follow-up sum below, `79a7a43e…`, after the shell fix; this sum is the file before that fix) `sha256sum .github/workflows/e2e.yml` = `b7e679f2fe396106fe906437b5d5f2f2a3c07e299e189f75c8a622c88e37d8ea` (base staging bdadd21ae2; if staging moved, merge it first and re-run `git apply --check` on the diff, and the sum holds only on this base).
- The PR's own WebKit core run (`run-e2e`): `Initialize containers` pulls the image, the install step takes seconds, and no `apt-get` line appears in its log.

## Diff

```diff
--- a/.github/workflows/e2e.yml
+++ b/.github/workflows/e2e.yml
@@ -1413,6 +1413,17 @@
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 30
     needs: filter
+    # MEH-4716: on GitHub-hosted runners the job runs inside the official
+    # Playwright image, which already holds WebKit and every system library it
+    # links. `install --with-deps` used to pull ~190 MB of apt packages from
+    # the Ubuntu mirror on every run; on 17/12 the mirror served 190 kB/s, the
+    # step took 17 minutes and the 30-minute job timed out twice (#6763,
+    # #6768, job 154584560798). The image comes from MCR, not the apt mirror.
+    # The tag must equal @playwright/test in frontend/package-lock.json
+    # (__tests__/WebkitCoreImage.test.js fails otherwise). An empty value runs
+    # the job on the host (actions/runner#266), which private mode keeps: the
+    # self-hosted runner is not assumed to have Docker.
+    container: ${{ !(vars.CI_MODE == 'private' || github.event.repository.private) && 'mcr.microsoft.com/playwright:v1.66.0-noble' || '' }}
     # Same shape as the Chromium shards: a PR run gets its own group (the
     # workflow-level group already cancels a PR's older run); a push or manual
     # run joins the staging-backend queue the shadow WebKit job uses, so it
@@ -1440,8 +1451,11 @@
           cache: "npm"
           cache-dependency-path: frontend/package-lock.json
 
-      # Same key as the shadow job: both install webkit only.
+      # Same key as the shadow job: both install webkit only. Host runs only:
+      # in the image the browser is in /ms-playwright (PLAYWRIGHT_BROWSERS_PATH,
+      # set by the image, which a step `if:` cannot read, hence job.container).
       - name: Cache Playwright browsers (webkit)
+        if: ${{ !job.container.id }}
         id: playwright-cache-webkit
         uses: actions/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6.1.0
         with:
@@ -1458,8 +1472,16 @@
       # a miss, a cache hit launched MiniBrowser with no libevent and every
       # test failed in 2 ms (run 44841099730). On a hit `install` finds the
       # browser present and only the apt step does work.
+      # In the image (MEH-4716) no apt: the libraries are there, and `install`
+      # is a no-op when the tag matches the lock. If it ever does not, this
+      # downloads the matching WebKit build from Playwright's CDN, not apt.
       - name: Install Playwright (WebKit only)
-        run: npx playwright install --with-deps webkit
+        run: |
+          if [ -n "${PLAYWRIGHT_BROWSERS_PATH:-}" ]; then
+            npx playwright install webkit
+          else
+            npx playwright install --with-deps webkit
+          fi
         working-directory: frontend
 
       - name: Build frontend
@@ -1523,10 +1545,12 @@
             echo "::error::No JSON report at $REPORT — the WebKit core run produced no results."
             exit 1
           fi
-          EXPECTED=$(jq '.stats.expected // 0' "$REPORT")
-          UNEXPECTED=$(jq '.stats.unexpected // 0' "$REPORT")
-          FLAKY=$(jq '.stats.flaky // 0' "$REPORT")
-          SKIPPED=$(jq '.stats.skipped // 0' "$REPORT")
+          # node, not jq: the Playwright image has no jq (MEH-4716).
+          stat() { node -e 'const s=require(process.argv[1]).stats||{};console.log(s[process.argv[2]]||0)' "$PWD/$REPORT" "$1"; }
+          EXPECTED=$(stat expected)
+          UNEXPECTED=$(stat unexpected)
+          FLAKY=$(stat flaky)
+          SKIPPED=$(stat skipped)
           EXECUTED=$((EXPECTED + UNEXPECTED + FLAKY))
           echo "WebKit core — executed=$EXECUTED (passed=$EXPECTED failed=$UNEXPECTED flaky=$FLAKY skipped=$SKIPPED)"
           {
```

## Follow-up 18/12: the container runs `sh`, not bash

First container run (job 155101076868): install took 1 s, but the spec-list step died with `Syntax error: redirection unexpected`. A job in a container runs `run:` steps with `sh -e`, and the step uses `mapfile` and `< <(...)`. Fix: `defaults: run: shell: bash` on `e2e-webkit-core` (7 lines after the `container:` line; the image has bash, host runs already use it).
Prepared file: `/mnt/project-files/ci/webkit-core-container-e2e.yml`, sha256 `79a7a43e0a6c981be34dbda835412be26fe1aa7118418d70bbab4c22715fa369` (on the branch file at cf7ab9e98b). Applied by the Chrome keeper in 4c2173eb, sha256 read back equal. The hunk is in git at 4c2173eb (`git show 4c2173eb -- .github/workflows/e2e.yml`); the Diff block above is the first patch only.
