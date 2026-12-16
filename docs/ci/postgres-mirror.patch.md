# postgres-mirror — pull the CI Postgres service from mirror.gcr.io, not Docker Hub (MEH-4440)

State: **pending** (written 16/12/2026). `.github/**` is denied to agent sessions; the Chrome keeper applies it in the GitHub web editor on branch `feature/meh-4440-postgres-mirror`, then the sha256 values below are checked.

## Why
On 16/12 staging went red: the `postgres:18` service container is pulled from Docker Hub without login, and Docker Hub answered `429 Too Many Requests` (anonymous pull limit, counted per IP, and GitHub-hosted runners share IPs). `mirror.gcr.io` is Google's public pull-through cache of Docker Hub's official images, with no login and no such limit for us. Checked 16/12 from the sandbox: `GET https://mirror.gcr.io/v2/library/postgres/manifests/18` → 200. `public.ecr.aws/docker/library/postgres:18` answered 429 to an anonymous token at the same time, so it was not chosen.

The same image (official `library/postgres`, tag `18`), so nothing else changes. `docker-compose.yml` changes in the PR itself.

## What changes
Six lines, one per service container: `image: postgres:18` → `image: mirror.gcr.io/library/postgres:18` in
- `.github/workflows/e2e.yml` (2: the Playwright job and the WebKit core job)
- `.github/workflows/pr-checks.yml` (2: pytest shards and seed coverage)
- `.github/workflows/backup-restore-verify.yml` (2)

## Check after applying
`sha256sum` of each file must match:
- `.github/workflows/e2e.yml`: `8da965c3dca61a79b3c951c66c6226d1ea5ed4ed2b20789ab0675e7cddab7b69`
- `.github/workflows/pr-checks.yml`: `b67c183bdaa612b70e57a1f43f7ed70ac5dc3e4f351de5333725a98c14959805`
- `.github/workflows/backup-restore-verify.yml`: `3fd36badda2b826fa54642ad7f1e939c4851b2a67da7258c25df18dc161bfcea`

Base: staging d647147f7f. If staging moved those files since, re-run the one-line `sed` below and recompute:
`sed -i 's#^\(\s*image: \)postgres:18$#\1mirror.gcr.io/library/postgres:18#' <file>`

## Diff

```diff
--- a/.github/workflows/e2e.yml
+++ b/.github/workflows/e2e.yml
@@ -303,7 +303,7 @@
     # Started on every event (a few seconds), used only by PR runs.
     services:
       postgres:
-        image: postgres:18
+        image: mirror.gcr.io/library/postgres:18
         env:
           POSTGRES_USER: postgres
           POSTGRES_PASSWORD: postgres
@@ -676,7 +676,7 @@
       BURN_IN_MAX_EXECUTIONS: "800"
     services:
       postgres:
-        image: postgres:18
+        image: mirror.gcr.io/library/postgres:18
         env:
           POSTGRES_USER: postgres
           POSTGRES_PASSWORD: postgres
--- a/.github/workflows/pr-checks.yml
+++ b/.github/workflows/pr-checks.yml
@@ -565,7 +565,7 @@
 
     services:
       postgres:
-        image: postgres:18
+        image: mirror.gcr.io/library/postgres:18
         env:
           POSTGRES_USER: postgres
           POSTGRES_PASSWORD: postgres
@@ -844,7 +844,7 @@
 
     services:
       postgres:
-        image: postgres:18
+        image: mirror.gcr.io/library/postgres:18
         env:
           POSTGRES_USER: postgres
           POSTGRES_PASSWORD: postgres
--- a/.github/workflows/backup-restore-verify.yml
+++ b/.github/workflows/backup-restore-verify.yml
@@ -38,7 +38,7 @@
 
     services:
       postgres:
-        image: postgres:18
+        image: mirror.gcr.io/library/postgres:18
         env:
           POSTGRES_USER: postgres
           POSTGRES_PASSWORD: postgres
@@ -134,7 +134,7 @@
       postgres:
         # The same major version as staging (postgres-ssl:18): a dump from 18
         # restores into 18.
-        image: postgres:18
+        image: mirror.gcr.io/library/postgres:18
         env:
           POSTGRES_USER: postgres
           POSTGRES_PASSWORD: postgres
```
