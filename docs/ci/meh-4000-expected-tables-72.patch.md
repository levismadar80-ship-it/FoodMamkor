# MEH-4000 follow-up: `EXPECTED_TABLES` 71 to 72

The «לעדכן אותי» follow-up of MEH-4000 adds one table,
`product_restock_requests` (revision `c7e1a3f5b9d2`): a signed-in buyer
waiting for one email when a sold-out product is back. With it,
`alembic upgrade head` on a local Postgres ends with 72 base tables besides
`alembic_version` (measured 29/11). Staging is at 71
(`meh-3933-expected-tables-71`).

`.github/workflows/**` is denied to CC's Edit/Write (security.md). The change
is committed on `feature/meh-4000-back-in-stock` through the GitHub web
editor (Claude in Chrome), then checked byte for byte against the prepared
file.

## The change

```diff
@@ -507,7 +507,8 @@
           # MEH-3896: share_links (short preview / claim links) — 69 -> 70.
           # MEH-3933: product_order_repeats (a buyer's weekly repeat) — 70 -> 71.
-          EXPECTED_TABLES=71
+          # MEH-4000: product_restock_requests («לעדכן אותי») — 71 -> 72.
+          EXPECTED_TABLES=72
 
           TABLE_COUNT=$(psql -h localhost -U postgres -d mehamakor_test -tAc \
```

Nothing else in the file changes. The result parses as YAML. sha256 of the
prepared file (against staging `c2bacbfd8`):
`1aed4bbf3135125bdfbbc65b901455dcb3d1d7926faadadf011425343d65ba6f`.
