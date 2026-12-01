# Patch — `post-deploy-checks.yml`: render check on production, automatic rollback (MEH-4134)

> **Status: pending (second commit).** First version applied in 589e3a6c8
> (web editor, Claude in Chrome, sha256 matched). The rule-5a review of #5637
> asked for four workflow fixes (§2a); the prepared file now carries them and
> waits for the second web-editor commit. Prepared 01/12/2026 after MEH-4129. Sapir approved the
> automatic rollback the same night (thread «Fix blank business page on
> production», 23:20, option «Check + automatic rollback») and asked for it to
> be applied through Claude in Chrome. The register row moves to `applied` in
> the PR that carries the workflow change.

## 1 · Why

v1.5.28 (01/12) shipped every business page with «אודות» at opacity 0
(MEH-4129). It stayed that way for about 20 minutes, until Sapir saw it on her
phone. Nothing in the pipeline could see it:

- `scripts/checks/smoke_production.py` is HTTP only. It never renders a page.
- The E2E check on `#section-bio` used `toBeVisible()`, which Playwright
  treats as true at opacity 0 (fixed in #5636 with a computed-opacity test).

## 2 · What it adds (`.github/workflows/post-deploy-checks.yml`)

Three steps after «Production smoke», on a push to `main` only, plus two lines
in «Verdict». Exact diff: §5.

### 2a · Changes after the rule-5a review (second commit)

- The install step and the render check run only when «Wait for the new build
  to be live» succeeded: a deploy that did not land is not a render verdict.
- npm and Playwright install in their own step, before the wait and without
  `VERCEL_TOKEN`; `render_smoke.mjs` also runs with the token removed.
- When `--wait-live` did not confirm the release, the result is 2 whatever
  render_smoke returned (a green from the old build is not a green).
- Header comment lists the render check as item 4.

In the scripts (no workflow edit): an HTTP error on a page is exit 2, not 1;
the rollback target is the deployment the site served before the release;
`--rollback` re-reads the live deployment right before the POST and does
nothing if someone changed production by hand; a failed API call inside
`--wait-live` is retried, not fatal.

| step | does | rolls back? |
|---|---|---|
| Render check | `vercel_rollback.mjs --wait-live` (up to 15 min, until the site serves this commit's deployment), then `render_smoke.mjs` on 3 business pages at iPhone size | — |
| Roll production back | only when the render check returned **1** (a page rendered wrong twice from a fresh load) and the release was confirmed live | yes, `POST /v1/projects/{id}/rollback/{the deployment live before the release}` |

Exit 2 (could not run, no token, release not live, a page answered an HTTP
error twice) never rolls back. The render step then fails, so «Verdict» reds
the job.

## 3 · What it needs

- **Secret `VERCEL_TOKEN`** (new): a Vercel access token for the
  `levismadar80-ship-its-projects` team. Without it the render check still runs
  but cannot confirm the release is live, so it can never roll back.
- Project and team ids are not secret and are written in the step.

## 4 · Evidence (01/12/2026)

- `render_smoke.mjs --self-test`: 5/5 (a reveal that never fires → red; a
  reveal that fires → green; a hidden fixed banner → green; an empty body → red;
  an HTTP 500 → no verdict, not a render red).
- Against staging with the bug: **red**, 3/3 pages `section#section-bio opacity=0`, twice each.
- Against the #5636 preview (fix): green 3/3. Against production v1.5.27: green 3/3.
- `vercel_rollback.mjs --self-test`: 8/8; with the "earlier than the release"
  condition removed: 1 wrong (it would roll forward to a newer build); with the
  previously-live preference removed: 1 wrong (it would go back to the bad
  build between two releases).

## 5 · The change

Prepared file: sha256 recorded in the PR body. Diff against `origin/staging`:

```diff
--- a/.github/workflows/post-deploy-checks.yml
+++ b/.github/workflows/post-deploy-checks.yml
@@ -5,6 +5,9 @@
 #   2. broken-link crawl — scripts/link-check.mjs (MEH-1963, reused) +
 #      live security headers — scripts/checks/live_security_headers.py
 #   3. Lighthouse performance budget — scripts/checks/lighthouserc.cjs
+#   4. render check on production (MEH-4134) — scripts/checks/render_smoke.mjs
+#      in a browser; a release that renders wrong is rolled back on Vercel
+#      (scripts/checks/vercel_rollback.mjs, docs/release/ROLLBACK.md)
 # MEH-2864 («ייעול הבדיקות»): a push checks the live site with a SMOKE of
 # ≤10 URLs (link-check --smoke), and only when something it checks changed
 # since the last checked push — frontend/, backend/ or the checks themselves
@@ -127,6 +130,54 @@
         continue-on-error: true
         run: python scripts/checks/smoke_production.py --base-url "$BASE_URL"
 
+      # MEH-4134 (after MEH-4129): a real browser opens 3 business pages at
+      # phone size on every production release. smoke_production.py is HTTP
+      # only and never saw v1.5.28's invisible «אודות». render_smoke.mjs exit
+      # 1 (a page failed twice) is the only result that rolls production back;
+      # exit 2 (could not run, or the release is not live yet) never does.
+      # Installed before the wait and without VERCEL_TOKEN in its environment,
+      # so the measurement starts right after the release is confirmed live
+      # and npm / Playwright never see the token. A failed install leaves no
+      # browser: render_smoke.mjs then exits 2 (no verdict, no rollback).
+      - name: Install the browser for the render check
+        id: render_setup
+        if: env.IS_PRODUCTION == 'true' && github.event_name == 'push' && steps.touched.outputs.touched == 'true' && steps.deploy.outcome == 'success'
+        continue-on-error: true
+        working-directory: frontend
+        run: npm ci --ignore-scripts --no-audit --no-fund >/dev/null && npx playwright install --with-deps chromium >/dev/null
+
+      - name: Render check (business pages in a browser)
+        id: render
+        # Only when the release itself deployed: a red caused by a deploy that
+        # did not land must not roll a healthy frontend back.
+        if: env.IS_PRODUCTION == 'true' && github.event_name == 'push' && steps.touched.outputs.touched == 'true' && steps.deploy.outcome == 'success'
+        continue-on-error: true
+        env:
+          VERCEL_TOKEN: ${{ secrets.VERCEL_TOKEN }}
+          VERCEL_PROJECT_ID: prj_6nq7E3isO2ojpGNUN2SIEBLEPxL4
+          VERCEL_TEAM_ID: team_QOQUotEaO2TFqPyPnNI3aFyz
+        run: |
+          set +e
+          node scripts/checks/vercel_rollback.mjs --wait-live
+          live=$?
+          env -u VERCEL_TOKEN node scripts/checks/render_smoke.mjs --base-url "$BASE_URL"
+          rc=$?
+          # A result measured before the release was live describes the old
+          # build, green or red: no verdict on this release, never a rollback.
+          if [ "$live" != "0" ]; then rc=2; echo "::warning::the release was not confirmed live: the render check describes the old build, no verdict, no rollback"; fi
+          echo "rc=$rc" >> "$GITHUB_OUTPUT"
+          exit $rc
+
+      - name: Roll production back (render check failed)
+        id: rollback
+        if: steps.render.outputs.rc == '1'
+        continue-on-error: true
+        env:
+          VERCEL_TOKEN: ${{ secrets.VERCEL_TOKEN }}
+          VERCEL_PROJECT_ID: prj_6nq7E3isO2ojpGNUN2SIEBLEPxL4
+          VERCEL_TEAM_ID: team_QOQUotEaO2TFqPyPnNI3aFyz
+        run: node scripts/checks/vercel_rollback.mjs --rollback
+
       - name: Broken links
         id: links
         if: steps.touched.outputs.touched == 'true'
@@ -188,9 +239,11 @@
           R_LINKS: ${{ steps.links.outcome }}
           R_HEADERS: ${{ steps.headers.outcome }}
           R_LH: ${{ steps.lighthouse.outcome }}
+          R_RENDER: ${{ steps.render.outcome }}
+          R_ROLLBACK: ${{ steps.rollback.outcome }}
         run: |
           fail=0
-          for pair in "Deploy is this commit:$R_DEPLOY" "Production smoke:$R_SMOKE" "Broken links:$R_LINKS" "Security headers:$R_HEADERS" "Lighthouse budget:$R_LH"; do
+          for pair in "Deploy is this commit:$R_DEPLOY" "Production smoke:$R_SMOKE" "Broken links:$R_LINKS" "Security headers:$R_HEADERS" "Lighthouse budget:$R_LH" "Render check:$R_RENDER" "Rollback:$R_ROLLBACK"; do
             name="${pair%%:*}"; res="${pair##*:}"
             case "$res" in
               success|skipped) echo "  OK   $name: $res" ;;
```

## 6 · After a rollback

Vercel stops assigning the production domain to new deployments after an
instant rollback. The next release must be **promoted by hand**
(`docs/release/ROLLBACK.md` «After any rollback»). The workflow's error line
says so.
