# Patch — workflow audit with zizmor, and four template-injection fixes (MEH-4250)

> **Status: pending.** Five targets, one register row each (the four short
> docs `meh-4250-*-env.patch.md` point here). Applied by Claude in Chrome through
> the web editor, sha256 checked in the page.

| Target | Prepared file | sha256 |
|---|---|---|
| `.github/workflows/workflow-audit.yml` (new) | `docs/ci/meh-4250-workflow-audit.yml` | `3e31bd4f7e1b74dcd845b09a4f890b7d539f3c5e363edb9081324b921d96c223` |
| `.github/workflows/pr-checks.yml` | `docs/ci/meh-4250-pr-checks.yml` | `9ea0c771bff357c93cff0305b184d6d1414ef1693e9426d5c71ec46ea510b4a4` |
| `.github/workflows/cls-measure.yml` | `docs/ci/meh-4250-cls-measure.yml` | `e65b42b7b4a1166575adf87a5d460527fff33cfd3218e0c88c60c3561fea997a` |
| `.github/workflows/staging-smoke.yml` | `docs/ci/meh-4250-staging-smoke.yml` | `b5f386cc8fbac4b3dda66efd3588e714d32ae758ffadb5c284ebbad8d06ecf7e` |
| `.github/workflows/post-deploy-checks.yml` | `docs/ci/meh-4250-post-deploy-checks.yml` | `9f23662945985030d78df5c61342c6d0adc1774348477d4de1f247eca7602f62` |

## Why

Sapir asked whether a tool checks CI/CD the way the agent-readiness scan checked
the code. Two do, and neither ran here:
- [zizmor](https://docs.zizmor.sh) does static security analysis of Actions workflows.
- [actionlint](https://github.com/rhysd/actionlint) lints them.

Measured 03/12 on staging with zizmor 1.33.1 and actionlint 1.7.12:

- **template-injection (high), 6 sites.** A `${{ }}` expression pasted into `run:`
  text. `pr-checks.yml` puts `github.head_ref` there, so a branch named `a$(cmd)`
  runs `cmd` in the Branch name gate job. `cls-measure.yml` (3 inputs) and
  `staging-smoke.yml` (1 input) are dispatch-only. `post-deploy-checks.yml`
  (`github.ref_name`, `github.sha`) runs on staging/main only. The fix is the
  one GitHub documents: the value goes in via `env:` or the runner's own
  `$GITHUB_*` variables
  ([secure use](https://docs.github.com/en/actions/reference/security/secure-use#good-practices-for-mitigating-script-injection-attacks)).
- **dangerous-triggers (`staging-health.yml`) is not exploitable.** The job checks
  out `ref: staging`, never the PR head. It is ignored in `zizmor.yml` with that reason.
- **excessive-permissions (`e2e.yml`).** It is ignored with a reason, and the
  real fix is MEH-4252.
- **44 × artipacked (medium).** Tracked in MEH-4252.
- **actionlint `queue: max` in `e2e.yml`.** The tool's schema is older than
  GitHub's. GitHub accepts the file, and the runs pass.

## What the new workflow does

On a PR or a staging push that touches `.github/workflows/**` or `zizmor.yml`,
it runs `pipx run zizmor==1.33.1 --offline --config zizmor.yml --min-severity
high --format github`. Offline means no API calls; the token is `contents:
read`, and checkout uses `persist-credentials: false`. It is not a required
check.

## Shown failing

The same command was run on a copy of the tree:
- Old `pr-checks.yml`: exit 14, with
  `::error file=.github/workflows/pr-checks.yml,line=82,title=template-injection`.
- Patched files: exit 0, "No findings".
- No config: the two ignored findings print, so the ignores are what keeps them quiet.

After the patch, actionlint on the five files exits 0.

## Diffs

```diff
--- .github/workflows/pr-checks.yml	2026-12-03 22:26:03.617202915 +0000
+++ docs/ci/meh-4250-pr-checks.yml	2026-12-03 22:26:58.771107764 +0000
@@ -79,7 +79,10 @@
     steps:
       - name: Assert branch name matches the locked convention (MEH-1141)
         run: |
-          BRANCH="${{ github.head_ref }}"
+          # MEH-4250: the runner's own $GITHUB_HEAD_REF, never an expression inside
+          # run: — a branch named `a$(cmd)` would otherwise run `cmd` (zizmor
+          # template-injection).
+          BRANCH="$GITHUB_HEAD_REF"
           if ! printf '%s' "$BRANCH" | grep -Eq '^(feature|levismadar80)/meh-[0-9]+(-[a-z0-9]+)*$|^dependabot/.*'; then
             echo "::error::Branch '$BRANCH' violates the locked naming convention (workflow rule 3, MEH-1141)."
             echo "Allowed: feature/meh-{N}-{slug} | levismadar80/meh-{N}-{slug} | dependabot/*"
--- .github/workflows/cls-measure.yml	2026-12-03 15:13:27.341444340 +0000
+++ docs/ci/meh-4250-cls-measure.yml	2026-12-03 22:26:26.362836173 +0000
@@ -50,11 +50,15 @@
       - name: Measure CLS (control first, then 3 loads x 2 viewports)
         env:
           VERCEL_AUTOMATION_BYPASS_SECRET: ${{ secrets.VERCEL_AUTOMATION_BYPASS_SECRET }}
+          # MEH-4250: inputs reach the shell as env vars, not pasted script text.
+          IN_URL: ${{ inputs.url }}
+          IN_PATH: ${{ inputs.path }}
+          IN_RUNS: ${{ inputs.runs }}
         run: |
           node e2e/qa-meh1853-cls.mjs \
-            --url "${{ inputs.url }}" \
-            --path "${{ inputs.path }}" \
-            --runs "${{ inputs.runs }}" \
+            --url "$IN_URL" \
+            --path "$IN_PATH" \
+            --runs "$IN_RUNS" \
             --out cls-results.json
 
       - name: Upload numbers
--- .github/workflows/staging-smoke.yml	2026-12-03 15:13:27.341444340 +0000
+++ docs/ci/meh-4250-staging-smoke.yml	2026-12-03 22:26:26.362879139 +0000
@@ -74,7 +74,10 @@
           railway --version
 
       - name: Optional pre-wait for redeploy
-        run: sleep "${{ github.event.inputs.pre_wait_seconds || '0' }}"
+        # MEH-4250: the input reaches the shell as an env var, not script text.
+        env:
+          PRE_WAIT: ${{ github.event.inputs.pre_wait_seconds || '0' }}
+        run: sleep "$PRE_WAIT"
 
       - name: Run smoke
         env:
--- .github/workflows/post-deploy-checks.yml	2026-12-03 15:13:27.341444340 +0000
+++ docs/ci/meh-4250-post-deploy-checks.yml	2026-12-03 22:26:58.774184787 +0000
@@ -117,8 +117,8 @@
               # 18/11 v1.5.6: Railway never deployed the merge to main and the
               # workflow's redeploy rebuilt the OLD build. On main a timeout
               # means production is not on the released commit: red, not a warning.
-              if [ "${{ github.ref_name }}" = "main" ]; then
-                echo "::error title=Production not on this commit::after the timeout the live build still is not ${{ github.sha }}"
+              if [ "$GITHUB_REF_NAME" = "main" ]; then  # MEH-4250: runner env, not an expression
+                echo "::error title=Production not on this commit::after the timeout the live build still is not $GITHUB_SHA"
                 exit 1
               fi
               echo "::warning title=Deploy not detected::the checks below may describe the previous build" ;;
```
