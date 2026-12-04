# MEH-4237: `EXPECTED_TABLES` 75 to 76

MEH-4237 §6 part A adds one table, `product_tags` (revision `4237a1d0c9e2`):
a row per diet tag on a product, with who set it. It lands in release train 3
(1.5.34) after MEH-4210's `holiday_campaigns` took staging to 75, so the
revision is re-pointed onto the train's chain (down_revision `d8b2f4a6c1e9`)
and the count goes 75 to 76.

`.github/workflows/**` is denied to CC's Edit/Write (security.md). The change
is committed on `feature/meh-4186-train-3` through the GitHub web editor
(Claude in Chrome), then checked byte for byte against the prepared file.

## The change

```diff
@@ -587,7 +587,8 @@
           # Owner MCP: oauth_grants (an owner's connection of an AI app) — 73 -> 74.
           # MEH-4210: holiday_campaigns (holiday emails to subscribers) — 74 -> 75.
-          EXPECTED_TABLES=75
+          # MEH-4237: product_tags (who set each diet tag) — 75 -> 76.
+          EXPECTED_TABLES=76
 
           TABLE_COUNT=$(psql -h localhost -U postgres -d mehamakor_test -tAc \
```

Nothing else in the file changes. The result parses as YAML.

## How to check it

- Measured 04/12 on the train-3 tree: `Base.metadata` holds 76 tables
  besides `alembic_version`, and `alembic heads` prints one head.
- Prepared file: `/mnt/project-files/release/patches/pr-checks-expected-tables-76.yml`,
  sha256 `8af35e23f0ee8d5187f5ac851cf47dcf758309aa4526bbafd55e44b0fe548d94`
  (from `pr-checks.yml` at train-3 a0eb7891a0). If `pr-checks.yml` moves
  before this is committed, re-make the file and the hash; don't restore this one.
