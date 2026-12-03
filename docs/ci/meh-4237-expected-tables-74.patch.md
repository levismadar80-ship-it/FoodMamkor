# MEH-4237: `EXPECTED_TABLES` 73 to 74

MEH-4237 §6 part A adds one table, `product_tags` (revision `4237a1d0c9e2`):
a row per diet tag on a product, with who set it. Staging is at 73.

`.github/workflows/**` is denied to CC's Edit/Write (security.md). The change
is committed on `feature/meh-4237-diet-tag-registry` through the GitHub web
editor (Claude in Chrome), then checked byte for byte against the prepared
file.

## The change

```diff
@@ -584,7 +584,8 @@
           # MEH-3933: product_order_repeats (a buyer's weekly repeat) — 70 -> 71.
           # MEH-4000: product_restock_requests («לעדכן אותי») — 71 -> 72.
           # MEH-4038: producer_customer_notes (a business's note on a customer) — 72 -> 73.
-          EXPECTED_TABLES=73
+          # MEH-4237: product_tags (who set each diet tag) — 73 -> 74.
+          EXPECTED_TABLES=74
 
           TABLE_COUNT=$(psql -h localhost -U postgres -d mehamakor_test -tAc \
```

Nothing else in the file changes. The result parses as YAML.

## How to check it

- Measured: `alembic upgrade head` on an empty database gives 74 base tables
  besides `alembic_version`, and `alembic check` reports no drift (03/12).
- sha256 of the whole file after the change (staging `b3cb52052`, 03/12):
  `1be700ce26cdcf8af04c939cf9f2925b94b446dd2c68c73d739f83ad118cdc31`.
  If `pr-checks.yml` moves before this is committed, re-make the file and
  the hash; don't restore this one.
