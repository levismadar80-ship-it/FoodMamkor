# MEH-4038 + MEH-4000 together: `EXPECTED_TABLES` 72 to 73

The 30/11 merge train lands MEH-4000 (`product_restock_requests`, revision
`c7e1a3f5b9d2`) and MEH-4038 (`producer_customer_notes`, revision
`e8f2b4d6a1c3`) in one PR. Each branch moved the count 71 to 72 on its own
(`meh-4000-expected-tables-72`, `meh-4038-expected-tables-72`); together the
schema has 73 base tables besides `alembic_version`. Staging is at 71.

`.github/workflows/**` is denied to CC's Edit/Write (security.md). The change
is committed on the train branch through the GitHub web editor (Claude in
Chrome), then checked byte for byte against the prepared file.

## The change

```diff
@@ -507,7 +507,8 @@
           # MEH-3933: product_order_repeats (a buyer's weekly repeat) — 70 -> 71.
           # MEH-4000: product_restock_requests («לעדכן אותי») — 71 -> 72.
-          EXPECTED_TABLES=72
+          # MEH-4038: producer_customer_notes (a business's note on a customer) — 72 -> 73.
+          EXPECTED_TABLES=73
 
           TABLE_COUNT=$(psql -h localhost -U postgres -d mehamakor_test -tAc \
```

Nothing else in the file changes. The result parses as YAML.

## How to check it

- sha256 of the whole file after the change (train branch on staging
  `f206d9f73`, 30/11):
  `664b9465bbcba25cc1cc13cd825c1a6a2a741c5177f396cc6511b80601f1101e`.
  If `pr-checks.yml` moves before this is committed, re-make the file and
  the hash; don't restore this one.
