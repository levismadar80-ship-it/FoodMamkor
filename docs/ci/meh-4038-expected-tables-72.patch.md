# MEH-4038: `EXPECTED_TABLES` 71 to 72

MEH-4038 adds one table, `producer_customer_notes` (revision `e8f2b4d6a1c3`): a
business's private note on one of its customers. With it, `alembic upgrade
head` on a local Postgres ends with 72 base tables besides `alembic_version`
(measured 30/11 on a fresh database). Staging is at 71
(`meh-3933-expected-tables-71`).

`.github/workflows/**` is denied to CC's Edit/Write (security.md). The change
is committed on `feature/meh-4038-order-notes` through the GitHub web editor
(Claude in Chrome), then checked byte for byte against the prepared file.

## The change

```diff
@@ -506,7 +506,8 @@
           # MEH-3526: producer_staff (who handles a business's orders) — 68 -> 69.
           # MEH-3896: share_links (short preview / claim links) — 69 -> 70.
           # MEH-3933: product_order_repeats (a buyer's weekly repeat) — 70 -> 71.
-          EXPECTED_TABLES=71
+          # MEH-4038: producer_customer_notes (a business's note on a customer) — 71 -> 72.
+          EXPECTED_TABLES=72
 
           TABLE_COUNT=$(psql -h localhost -U postgres -d mehamakor_test -tAc \
             "SELECT COUNT(*) FROM information_schema.tables
```

Nothing else in the file changes. The result parses as YAML.

## How to check it

- `git diff origin/staging -- .github/` on the branch shows exactly the lines
  above.
- sha256 of the whole file after the change (against staging `5ff08378`,
  30/11): `12c83f7511d62c89b5cc4aafaf3579e8a91111d0f2e5fee2271d70c08b4c46b1`.
  If staging's `pr-checks.yml` moves before this is committed, re-make the
  file and the hash; don't restore this one.
