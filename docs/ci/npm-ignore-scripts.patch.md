# npm install scripts off in CI and on Vercel (`npm ci --ignore-scripts`)

> **Pending.** Prepared 07/12/2026. The six workflow files and
> `frontend/vercel.json` are permission-denied to Claude Code (security.md
> «`permissions.deny` is tool × path»), so the Chrome keeper thread commits
> them through the GitHub web editor onto this PR's branch, from the prepared
> copies in the project files (`ci-patches/npm-ignore-scripts/`), and checks
> the sha256 below. Sapir approved the change on 07/12/2026.

## Why

npm runs every dependency's `preinstall` / `install` / `postinstall` script on
`npm ci`. That is how the Shai-Hulud worm (September and November 2025) spread:
a hijacked package's install script read the CI runner's tokens and published
itself again. Our CI jobs hold `GITHUB_TOKEN`, the Railway deploy tokens and,
on Vercel, every production env var. With `--ignore-scripts` a poisoned
package is downloaded but never run during install. Dependabot's 7-day
cooldown (`.github/dependabot.yml`) already delays new versions; this closes
the install path itself. npm's own docs and GitHub's guidance after Shai-Hulud
recommend exactly this flag.

## Measured before writing it (07/12/2026, `frontend/`, node 22)

Six packages in `package-lock.json` have install scripts: `@parcel/watcher`,
`@swc/core`, `core-js`, `esbuild` (dev), `unrs-resolver` (dev), `fsevents`
(optional, macOS). After `npm ci --ignore-scripts`:

- `esbuild.transformSync`, `@swc/core.transformSync`, `unrs-resolver` and
  `@parcel/watcher` all load and run: each ships its native binary as an
  optional platform package, and its install script only checks it.
  `core-js`'s script prints a funding message.
- The one script we need is our own root `postinstall`
  (`scripts/build-copy-screens.mjs`, writes the gitignored
  `lib/copy-screens.json`). It is run explicitly: `npm run postinstall`.
  `prebuild` still runs it before `next build`, as before.
- Full vitest suite and `next build` on that install: see the PR body.

## The change

Every `npm ci` in a workflow becomes
`npm ci --ignore-scripts && npm run postinstall` (15 lines in
`cls-measure.yml`, `deploy.yml`, `dependency-audit.yml`, `pr-checks.yml`
×6, `vrt-update.yml`, `e2e.yml` ×5). `post-deploy-checks.yml` already uses
`--ignore-scripts`. `npm install -g @railway/cli` (deploy, staging-smoke) is
left alone: the Railway CLI's own install script downloads its binary.

`frontend/vercel.json` gets the same command as its `installCommand`, so the
production build on Vercel installs the same way.

Not changed: `frontend/Dockerfile` (`npm install`), which nothing deploys
(Vercel builds the frontend).

## Diff

```diff
--- a/.github/workflows/cls-measure.yml
+++ b/.github/workflows/cls-measure.yml
@@ -43,7 +43,7 @@
           cache: npm
           cache-dependency-path: frontend/package-lock.json
 
-      - run: npm ci
+      - run: npm ci --ignore-scripts && npm run postinstall
 
       - run: npx playwright install --with-deps chromium
 
--- a/.github/workflows/deploy.yml
+++ b/.github/workflows/deploy.yml
@@ -146,7 +146,7 @@
           cache-dependency-path: frontend/package-lock.json
 
       - name: Install dependencies
-        run: npm ci
+        run: npm ci --ignore-scripts && npm run postinstall
 
       - name: Run ESLint
         run: npm run lint
--- a/.github/workflows/dependency-audit.yml
+++ b/.github/workflows/dependency-audit.yml
@@ -99,7 +99,7 @@
           cache-dependency-path: frontend/package-lock.json
 
       - name: Install dependencies (npm ci)
-        run: npm ci
+        run: npm ci --ignore-scripts && npm run postinstall
         working-directory: frontend
 
       # Spec: --audit-level=high, NO --omit=dev. Dev-tool CVEs (e.g. glob
--- a/.github/workflows/pr-checks.yml
+++ b/.github/workflows/pr-checks.yml
@@ -369,7 +369,7 @@
           cache-dependency-path: frontend/package-lock.json
 
       - name: Install dependencies
-        run: npm ci
+        run: npm ci --ignore-scripts && npm run postinstall
 
       - name: Build
         run: npm run build
@@ -426,7 +426,7 @@
           cache-dependency-path: frontend/package-lock.json
 
       - name: Install dependencies
-        run: npm ci
+        run: npm ci --ignore-scripts && npm run postinstall
 
       - name: Build (scan target)
         run: npm run build
@@ -973,7 +973,7 @@
           cache-dependency-path: frontend/package-lock.json
 
       - name: Install dependencies
-        run: npm ci
+        run: npm ci --ignore-scripts && npm run postinstall
 
       - name: Ratchet self-test (the comparator must still discriminate)
         run: node ../scripts/checks/lint-ratchet.mjs --self-test
@@ -1011,7 +1011,7 @@
           cache-dependency-path: frontend/package-lock.json
 
       - name: Install dependencies
-        run: npm ci
+        run: npm ci --ignore-scripts && npm run postinstall
 
       - name: Run tsc strict (e2e files, warn-only — errors logged, check passes)
         run: npx tsc --project tsconfig.e2e.json --noEmit || true
@@ -1044,7 +1044,7 @@
           cache: "npm"
           cache-dependency-path: frontend/package-lock.json
       - name: Install dependencies
-        run: npm ci
+        run: npm ci --ignore-scripts && npm run postinstall
       - name: Run vitest shard ${{ matrix.shard }}/${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 1 || 3 }} (with coverage — merged below)
         run: npx vitest run --coverage --shard=${{ matrix.shard }}/${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 1 || 3 }} --reporter=blob --reporter=default
       - name: Upload blob report
@@ -1085,7 +1085,7 @@
           cache: "npm"
           cache-dependency-path: frontend/package-lock.json
       - name: Install dependencies
-        run: npm ci
+        run: npm ci --ignore-scripts && npm run postinstall
       - name: Download blob reports
         uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2
         with:
--- a/.github/workflows/vrt-update.yml
+++ b/.github/workflows/vrt-update.yml
@@ -161,7 +161,7 @@
 
       - name: Install frontend dependencies
         if: steps.scope.outputs.skip != 'true'
-        run: npm ci
+        run: npm ci --ignore-scripts && npm run postinstall
         working-directory: frontend
 
       - name: Install Playwright (Chromium only)
--- a/.github/workflows/e2e.yml
+++ b/.github/workflows/e2e.yml
@@ -354,7 +354,7 @@
           key: playwright-${{ runner.os }}-chromium-${{ hashFiles('frontend/package-lock.json') }}
 
       - name: Install frontend dependencies
-        run: npm ci
+        run: npm ci --ignore-scripts && npm run postinstall
         working-directory: frontend
 
       - name: Install Playwright (Chromium only)
@@ -753,7 +753,7 @@
 
       - name: Install frontend dependencies
         if: steps.select.outputs.specs != ''
-        run: npm ci
+        run: npm ci --ignore-scripts && npm run postinstall
         working-directory: frontend
 
       - name: Install Playwright (Chromium only)
@@ -903,7 +903,7 @@
           cache-dependency-path: frontend/package-lock.json
 
       - name: Install frontend dependencies
-        run: npm ci
+        run: npm ci --ignore-scripts && npm run postinstall
         working-directory: frontend
 
       # One directory per shard (no merge-multiple), so a missing shard can be
@@ -1236,7 +1236,7 @@
           key: playwright-${{ runner.os }}-webkit-${{ hashFiles('frontend/package-lock.json') }}
 
       - name: Install frontend dependencies
-        run: npm ci
+        run: npm ci --ignore-scripts && npm run postinstall
         working-directory: frontend
 
       # MEH-3153 webkit deps: runs on a cache hit too. The cache holds the
@@ -1442,7 +1442,7 @@
           key: playwright-${{ runner.os }}-webkit-${{ hashFiles('frontend/package-lock.json') }}
 
       - name: Install frontend dependencies
-        run: npm ci
+        run: npm ci --ignore-scripts && npm run postinstall
         working-directory: frontend
 
       # MEH-3153 webkit deps: runs on a cache hit too. The cache holds the
--- a/frontend/vercel.json
+++ b/frontend/vercel.json
@@ -1,6 +1,7 @@
 {
   "$schema": "https://openapi.vercel.sh/vercel.json",
   "framework": "nextjs",
+  "installCommand": "npm ci --ignore-scripts && npm run postinstall",
   "regions": [
     "fra1"
   ],
```

## sha256 of the prepared files (project files `ci-patches/npm-ignore-scripts/`)

```
f815d84523e589172700d8ed5abe631f68d430ee7bd373bb1293ee7f8d687952  cls-measure.yml
fed05ca9513f0743ad3795fab2dda11a0124f675f5eb9f6bd67f91db537998aa  dependency-audit.yml
7a3299e5e2a4e6f41200f9a7796308e2075ad0ca10fa1d3931360daba03d0ad8  deploy.yml
98dc492b6e9ee546fb9e22bc154ef94e3c4c6e192b8df5e6a8b9b12dd38ef6d4  e2e.yml
25bb74926649d42eb36dfac2b5197cf7d305d5aae6b9b09af08fe83a41c15eec  pr-checks.yml
022adab18a4ccf4c193872e46acd7cf11147a6142f6257494b2284d7e10e2221  vrt-update.yml
```

814dac98d7ab2108a6703abfb0ef60d1a4cdada9c7948ce79a39b3d75d1bb81f  vercel.json (frontend/vercel.json)

## After applying

Move the row in `docs/ci/patch-register.tsv` to `applied` in the same PR.
Check: the PR's own `PR Checks` and `E2E` runs install with the new command
(look for `npm ci --ignore-scripts` in the install step's log) and go green;
a `[preview]` commit builds on Vercel.
