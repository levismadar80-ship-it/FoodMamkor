# MEH-4422: `EXPECTED_TABLES` 76 to 78

**Status: superseded, not to be applied (08/12).** The CI thread replaces the hand-kept `EXPECTED_TABLES` number with a check of the migrated table set against `Base.metadata`, so this PR needs no `.github` change.

The catalog sync branch (`feature/meh-4422-catalog-sync-migration`, revision
`fc48a0f70c23`) adds two tables: `catalog_connections` (where a business's
catalog syncs from, with its consent) and `catalog_sync_runs` (one row per
sync run). ADR-044. Staging is at 76 base tables besides `alembic_version`.

`.github/workflows/**` is denied to CC's Edit/Write (security.md). The change
is committed on the branch through the GitHub web editor (Claude in Chrome),
then checked byte for byte against the prepared file.

## The change

```diff
@@ -646,7 +646,8 @@
           # MEH-4210: holiday_campaigns (holiday emails to subscribers) — 74 -> 75.
           # MEH-4237: product_tags (who set each diet tag) — 75 -> 76.
-          EXPECTED_TABLES=76
+          # MEH-4422: catalog_connections, catalog_sync_runs (catalog sync) — 76 -> 78.
+          EXPECTED_TABLES=78
 
```

Nothing else in the file changes. The result parses as YAML.

## How to check it

- Measured locally 08/12: `alembic upgrade head` on an empty database runs to
  `fc48a0f70c23`; downgrade -1 and upgrade again both run; `alembic check`
  finds no drift.
- sha256 of the whole file after the change (staging `a651b01bd`, 08/12):
  `0c8b73d25e1373ff6275e6e48729e8a4bb8edcaeb265b2c37882c5ecb62e43b6`.
  The prepared file: `/mnt/project-files/ci-patches/meh-4422-pr-checks.yml`.
  If `pr-checks.yml` moves before this is committed, re-make the file and the
  hash; don't restore this one.
