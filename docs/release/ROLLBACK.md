# Rolling production back to a recorded release

> MEH-2893 (`docs/release/anchor-plan.md` §A.2). The ids come from
> `docs/release/anchors/v<X.Y.Z>.md`. Never use an id from memory, and never use
> "the one before".
>
> **Frontend and backend are reversible. Schema and data are not**: a schema
> downgrade drops what the revision added, and a restore loses everything
> written after the backup.
>
> **Current anchor: v1.5.0** (main `7e2b07b33`, 11/11/2026). Its ids are in
> `docs/release/anchors/v1.5.0.md`. Rolling back *from* v1.5.0 goes to v1.4.0
> (§2b: v1.5.0 adds revision `e4c9a2f71b58`). Rolling back *to* v1.5.0 after a
> later revision is §2c.
>
> ⚠️ **Drilled on staging:** backend rollback mode (§2d), 11/11/2026 (record in
> §2e); frontend rollback by deployment id, 09/12/2026 (record in §2f); and the
> restore of the real staging data into a scratch database, every week since
> MEH-1517 (`backup-restore-verify.yml`, job `staging-drill`: every row count
> matches, e.g. run 47747711357 on 07/12/2026). **Not drilled:** the manual
> procedures (§2b, §2c) and the schema downgrade (§3) on real rows. Until they
> are, those steps are a plan, not a proven path.

## 0 · Decide what is broken

| Symptom | Layer |
|---|---|
| Pages look or behave wrong; the API answers correctly | frontend only |
| The API errors or answers wrong; `/api/health` shows the new `git_sha` | backend |
| Right answers, only slow, and `/health/readiness` slowed down too | the machine: redeploy the same release first (`docs/SLO.md` "After a release") |
| The backend fails on a column or table | schema |
| Rows are wrong or missing | data |

## 1 · Frontend (Vercel): reversible

- **Who:** Sapir. CC can prepare the exact deployment id.
- **How:** Vercel → project `food-mamkor` → Deployments → the recorded production deployment (`dpl_…`) → **Promote** (preferred, by that exact id) or **Instant Rollback**. There is no rebuild.
- **Plan:** Pro since 10/11/2026 (HANDOFF), so any earlier production deployment can be the target. On Hobby, Instant Rollback reaches only the previous one.
- **Verify:** the page shows the old behaviour, and the deployment's commit SHA in Vercel is the recorded one.
- **Afterwards:** after an Instant Rollback, Vercel **stops assigning the production domain automatically**. The fix merged to `main` later will build but **will not go live** until someone promotes it. See "After any rollback".

## 2 · Backend (Railway): depends on whether the release added a revision

**Why it depends.** v1.5.0, and every image before MEH-2903 chunk 2, boots with `alembic upgrade head && exec uvicorn …`. An older image does not contain the newer revision file. If the database is still at the newer revision, `alembic upgrade head` stops with *Can't locate revision*, uvicorn never starts, the `/health/readiness` healthcheck fails, and Railway keeps the **current** deployment live. **The rollback silently does not happen.**

### 2a · The release added no revision

- **Who:** Sapir.
- **How:** Railway → project `believable-tenderness` → production → backend service → Deployments → the recorded deployment → **Rollback**.
- **Rollback restores both the image and that deployment's variables.** Any variable changed or rotated since then goes back to its old value, including rotated secrets. (Redeploy is a different action: it rebuilds the *current* code.)
- **Verify:**
  - `https://mehamakor.co.il/api/health` → `version.git_sha` equals the recorded commit, and `/api/health/readiness` returns 200.
  - Railway → Variables: every variable rotated since the release is set again to its current value.

### 2b · The release added a revision (v1.5.0 does: `e4c9a2f71b58`)

The schema has to go back **before** the old image can boot. That means data loss (§3) and a narrow order:

1. Take the manual dump (`docs/BACKUPS.md` §2).
2. Dry run: restore that dump into a scratch database (`docs/BACKUPS.md` §3) and run `alembic downgrade <recorded head>` there. If it fails, **stop**.
3. Downgrade production from inside the **running** container: `railway ssh` into the FoodMamkor production service, then `cd /app && alembic downgrade <recorded head> && alembic current`. (`railway run` / `railway shell` run on your own machine, where the internal `DATABASE_URL` does not resolve.)
4. **Immediately** roll the backend back (2a). Any restart of the newer container before then re-applies the revision, because its boot runs `upgrade head`.
5. Verify as in 2a. Also: `version.alembic_head` equals the recorded head.
6. **Rolling back past `e0436e1e20e3` (MEH-3624) without step 3:** first run `UPDATE product_order_notifications SET outcome = 'skipped', last_error = 'rollback' WHERE kind = 'review_request' AND outcome = 'pending'`. The older dispatcher has no branch for that kind and would send each buyer the "ההזמנה נסגרה" WhatsApp instead. The downgrade in step 3 deletes those rows itself. That value is read once at boot (`startup.py`), so only trust it on the rolled-back container. Right after step 3, trust `alembic current`.

7. **Downgrading past `e5b7c3d9a1f4` (MEH-4182) deletes every report on a recipe, experience, event or group buy** (`target_kind <> 'business'`): the old one-report-per-business constraint cannot come back while they exist. Before step 3, export them if they are still open: `SELECT * FROM reports WHERE target_kind <> 'business' AND status = 'open'`.

**This order is fragile.** Sapir decides the lasting fix (it touches the Dockerfile, HIGH-RISK). The options are on MEH-2892:

- (א) keep 2b as is;
- (ב) let boot tolerate a database that is ahead of the image (skip `upgrade head` when the current revision is a known descendant);
- (ג) roll back by deploying the old code **with** the newer revision files.

Sapir chose (ב) on 10/11: MEH-2903, `backend/scripts/migrate_on_boot.py`. Until its Dockerfile wiring ships (chunk 2, after v1.5.0, on Sapir's go), 2b is the only procedure.

### 2c · Back to v1.5.0 after `19ac967d78fb` (or any later revision) was applied

**Why 2a alone fails here.** v1.5.0's image has **no** `migrate_on_boot.py`. It boots with plain `alembic upgrade head` (`Dockerfile:61`) and knows head `e4c9a2f71b58`. It has no file for `19ac967d78fb` (`alembic_lineage`, MEH-2903) or for anything after it. On a database at one of those revisions it stops at *Can't locate revision*, and Railway keeps the current deployment. The newer image's `migrate_on_boot.py` does not help, because the image that boots after a rollback is the **old** one.

**Procedure: 2b with `<recorded head>` = `e4c9a2f71b58`.**

1. Take the manual dump (`docs/BACKUPS.md` §2).
2. Dry run on a scratch restore: `alembic downgrade e4c9a2f71b58`. Run it with the **current (newer)** image's files: only that image has the files of the revisions being undone. If it fails, **stop**.
3. Production: `railway ssh` into the **running, newer** container, then `cd /app && alembic downgrade e4c9a2f71b58 && alembic current`. It must print `e4c9a2f71b58`.
4. **Immediately** roll back to the recorded v1.5.0 deployment (2a). A restart of the newer container before that re-applies the revisions. With or without `migrate_on_boot.py`, its boot runs `upgrade head` on a database that is behind it.
5. Verify as in 2a, plus: `version.alembic_head` = `e4c9a2f71b58` on the rolled-back container.

**What is lost:**

- `19ac967d78fb`: its downgrade drops `alembic_lineage`. That is boot bookkeeping only, not user data. The next boot of a `migrate_on_boot.py` image writes it again.
- `b8cb5480552f` (MEH-2952): its downgrade drops `producers.is_test` and `users.is_test`. Only the test markers are lost; no real user data lives there. Any test row then becomes an ordinary row and shows publicly, so delete the seeded test businesses **before** step 3.
- Each later revision: whatever its own `downgrade()` drops, including the data written into it since. Read every one in the dry run (step 2) before step 3.

### 2d · The first rollback-safe release

**Rollback mode needs `migrate_on_boot.py` in the image you roll back *to*.** It is the older image that has to tolerate a newer database. Having the lineage table in the database is not enough.

- **The first release you can roll back to without 2b/2c** is the first release whose `Dockerfile` runs `python -u scripts/migrate_on_boot.py` (MEH-2903 chunk 2: on staging since 11/11/2026; the rollback drill passed on staging the same day, §2e). **R is v1.5.1, the first rollback-safe anchor.** Call it **R**.
  - It is **not** v1.5.0.
  - It is **not** a release that has `19ac967d78fb` but still boots with plain `alembic upgrade head`.
- **Rolling back from a later release to R is automatic when both hold:**
  - **R's head is recorded in `alembic_lineage`.** That happens on the first successful boot of R, or of any later `migrate_on_boot.py` image, on that database.
  - **Every revision after R's head is expand-only (ADR-007).** Rollback mode starts R's code on the newer schema and undoes nothing.
  - **Rolling back below `b8cb5480552f` (MEH-2952) un-hides test rows.** The older code has no `is_test` filter, so every seeded test business would show publicly. Suspend them (`status` away from `approved`) before the rollback.
- **`ROLLBACK MODE` in the log does not by itself mean someone rolled back.** During a normal deploy, the old deployment's container can restart after the new image has already upgraded the database (`restartPolicyType ON_FAILURE`). It then starts in rollback mode on the code it was already serving. With expand-only revisions that is harmless. Before reading the line as a rollback, check which deployment logged it.
- **If R's head is not recorded,** R's boot exits 3 (`SPLIT HISTORY`, naming both revisions) and the current deployment stays live. Use 2b.
- **Two edges the check does not cover.** Neither can happen while revisions are never deleted and the history stays linear (the alembic head guard).
  - A row in `alembic_lineage` means "applied at some point". A downgrade does not remove it. So after a downgrade below R's head and a *different* revision applied on top, R would still take rollback mode on a stale row.
  - The check reads `alembic_lineage` only, not `alembic_version`. With several database heads, one of them R's own, R still exits 3 if the lineage row is missing.
- **Rolling back to anything older than R** (v1.5.0 included) is always 2b or 2c. **Returning to v1.5.0 stays the manual §2c procedure.**

### 2e · Drill record: rollback mode on staging (11/11/2026)

Acceptance test of MEH-2903 chunk 2, run on staging only.

| Step | Deployment | Image | Database |
|---|---|---|---|
| Newer image boots | `bddccdd8` | `117defbf9` (#4325), head `b8cb5480552f` | `19ac967d78fb` → `b8cb5480552f` |
| Older image redeployed | `c9a2386e` | build of `f20c22f2` (#4324), head `19ac967d78fb` | `b8cb5480552f` (unchanged) |
| Roll forward | `4ba2bc9c` | build of `52db54727` (#4327), head `b8cb5480552f` | `b8cb5480552f` |

The newer image's boot, which recorded the chain the older image needs:
```
INFO migrate_on_boot: database at 19ac967d78fb; running `alembic upgrade head` (image head b8cb5480552f)
INFO  [migrate_on_boot] recorded 104 applied revisions in alembic_lineage
```

The older image on the newer database (19:41:59 UTC):
```
ERROR migrate_on_boot: ROLLBACK MODE: the database is at b8cb5480552f, a revision this image does not know (this image's head is 19ac967d78fb). Skipping `alembic upgrade head` and starting anyway: expand-only revisions (ADR-007) keep this code safe on the newer schema. If this is not a deliberate rollback, deploy the newer image (docs/release/ROLLBACK.md).
INFO:     Uvicorn running on http://0.0.0.0:8080
```

`/api/health` during the rollback (old code, newer schema):
```
{"git_sha": "f20c22f2debadf0612a4fdaa655d8547fa73fe3c", "git_branch": "staging", "alembic_head": "b8cb5480552f", "booted_at": "2026-11-11T19:42:04.131662+00:00"}
```

`/api/health` after rolling forward:
```
{"git_sha": "52db54727b50bd3bc8da58f3fd24ed3d85a33f6f", "git_branch": "staging", "alembic_head": "b8cb5480552f", "booted_at": "2026-11-11T19:43:52.115557+00:00"}
```

E2E on staging `52db547`, run 43088988697, 19:39–19:49 UTC, which spans the rollback window. From the merged report: `executed=1553 (expected=1553 unexpected=0 flaky=0 skipped=119)`. Both blocking shards: `success`.

What this proves: an image with `migrate_on_boot.py` boots in rollback mode on a database one expand-only revision ahead of it, and serves. What it does not prove: a downgrade (§2b, §2c, §3), a data restore (§4), or rollback mode on production.

### 2f · Drill record: frontend rollback on staging (09/12/2026)

Anchor plan §A.4 step 3, run on staging only (MEH-2892). The staging domain is a Vercel alias, so a rollback is the same move as on production: point the domain at an earlier deployment by its id, with no rebuild.

**Marker:** every HTML page names the deployment that served it: `<html data-dpl-id="dpl_…">`, and `dpl=dpl_…` on its image URLs (12 hits on the page read). The drill read it from `https://staging.mehamakor.co.il/he/drill-marker-404` through the Vercel MCP `web_fetch_vercel_url`, which reaches the protected host.

| Time (UTC) | Step | Deployment the page named |
|---|---|---|
| 18:55:05 | Before: alias `staging.mehamakor.co.il` on `dpl_FKnZydDh98vNKGFEzs4a7wsBz3iX` (staging `7ca7ee7`, #6203) | `dpl_FKnZ…` ×12 |
| 18:55:41 | Rollback: `assign_alias` → `dpl_2HuZiVoTg3T5zVKtxoodLN17QHp4` (staging `6e7abb3`, #6135, the READY deployment before it) | — |
| 18:55:45 | Read back | `dpl_2HuZ…` ×12 (4 s after the call) |
| 18:55:58 | Roll forward: `assign_alias` → `dpl_FKnZ…`, still the newest READY staging deployment (the later `624e33c` build was CANCELED, docs only) | — |
| 18:56:00 | Read back | `dpl_FKnZ…` ×12 |

Total time on the older frontend: 19 s. No E2E job was running against staging (PR runs use their own local stack; checked in the Actions list first).

What this proves: a frontend rollback by deployment id takes effect within seconds and is undone the same way. What it does not prove: the production promote path (§1, Vercel "Promote" / Instant Rollback, which also stops auto-assigning the domain), which stays Sapir's.

**On production use the dashboard steps of §1, not `assign_alias`:** an alias assigned by hand is overwritten by the next production deployment, while Instant Rollback pins the domain until someone promotes.

## 3 · Schema (Alembic): only if a revision itself is the problem

- **Who:** Sapir. CC is denied `alembic downgrade`.
- **What the test proves:** `tests/test_alembic_roundtrip.py` proves the schema change can be undone **on an empty database only**. It does not prove the downgrade succeeds on production rows (a re-added NOT NULL / UNIQUE / CHECK can fail). It also cannot catch a data-only revision that does not restore its data. So the dry run in 2b step 2 is required here too.
- **How:** as 2b steps 1–3.
- **Irreversible:** a downgrade drops what the revision added, **including any data written into it since the release.**
  - v1.5.0's only revision, `e4c9a2f71b58`, drops `favorite_alerts.notify_new_group_buy`. Every alert preference set after the release is lost.

## 4 · Data (Postgres): not reversible

- **Who:** Sapir.
- **Never restore over production directly.**
- Restore the recorded backup into a **scratch** database first (`docs/BACKUPS.md` §3), compare it with production, and decide what to copy back.
- **Irreversible:** everything written to production after the backup time is lost by a full restore.

## After any rollback

A production release can also be rolled back **automatically**: `post-deploy-checks.yml` runs `scripts/checks/render_smoke.mjs` on 3 business pages and, when a page renders wrong twice (a section stays invisible or the body is nearly empty; an HTTP error does not count), `scripts/checks/vercel_rollback.mjs --rollback` goes back to the deployment that was live before the release, unless production was already changed by hand (MEH-4134, `docs/ci/render-smoke-rollback.patch.md`). Its error line names both deployments. Everything below still applies to it.

1. Write what was rolled back, when and why into the release record, under a "Rollback" heading.
2. Open a card for the root cause.
3. Verify that production serves the rollback target, then use the read-only smoke checks in [release checklist §ו](../RELEASE_CHECKLIST.md) and check production monitoring. Reuse automated results only if they apply to the active rollback target. Check workflows that write data on staging (§ב).
4. **When the fix ships:**
   - Vercel: **Promote** the fixed deployment by id. After an Instant Rollback nothing goes live on its own.
   - Railway: check that the fixed deployment is the active one and the variables are current.
