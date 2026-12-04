# Owner MCP: `EXPECTED_TABLES` 73 to 74

The owner MCP branch (`feature/meh-2109-owner-mcp-oauth`, revision
`e5b8d2f4a6c1`) adds one table, `oauth_grants` (a business owner's connection
of an AI app). Staging is at 73 base tables besides `alembic_version`.

`.github/workflows/**` is denied to CC's Edit/Write (security.md). The change
is committed on the branch through the GitHub web editor (Claude in Chrome),
then checked byte for byte against the prepared file.

## The change

```diff
@@ -584,7 +584,8 @@
           # MEH-3933: product_order_repeats (a buyer's weekly repeat) — 70 -> 71.
           # MEH-4000: product_restock_requests («לעדכן אותי») — 71 -> 72.
           # MEH-4038: producer_customer_notes (a business's note on a customer) — 72 -> 73.
-          EXPECTED_TABLES=73
+          # Owner MCP: oauth_grants (an owner's connection of an AI app) — 73 -> 74.
+          EXPECTED_TABLES=74
 
           TABLE_COUNT=$(psql -h localhost -U postgres -d mehamakor_test -tAc \
```

Nothing else in the file changes. The result parses as YAML.

## How to check it

- Measured locally 03/12: `alembic upgrade head` on an empty database gives 74
  base tables besides `alembic_version`.
- sha256 of the whole file after the change (branch on staging `291d71553`,
  03/12): `498e8936af82f8930d1783d848ade734a0e91977a15ccd3b6a86de3e1e62e25a`.
  If `pr-checks.yml` moves before this is committed, re-make the file and the
  hash; don't restore this one.
