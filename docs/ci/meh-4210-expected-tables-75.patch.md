# MEH-4210: `EXPECTED_TABLES` 74 to 75

The holiday campaign branch (`feature/meh-4210-holiday-campaign-engine`,
revision `f2a6c8e0b4d7`) adds one table, `holiday_campaigns` (holiday emails
to newsletter subscribers, sent only after an admin approves). Staging is at
74 base tables besides `alembic_version`.

`.github/workflows/**` is denied to CC's Edit/Write (security.md). The change
is committed on the branch through the GitHub web editor (Claude in Chrome),
then checked byte for byte against the prepared file.

## The change

```diff
@@ -585,7 +585,8 @@
           # MEH-4038: producer_customer_notes (a business's note on a customer) — 72 -> 73.
           # Owner MCP: oauth_grants (an owner's connection of an AI app) — 73 -> 74.
-          EXPECTED_TABLES=74
+          # MEH-4210: holiday_campaigns (holiday emails to subscribers) — 74 -> 75.
+          EXPECTED_TABLES=75
 
           TABLE_COUNT=$(psql -h localhost -U postgres -d mehamakor_test -tAc \
```

Nothing else in the file changes. The result parses as YAML.

## How to check it

- Measured locally 04/12: `alembic upgrade heads` on an empty database gives
  75 base tables besides `alembic_version`; downgrade of `f2a6c8e0b4d7` and
  upgrade again both run.
- sha256 of the whole file after the change (branch at `0c228af96`, staging
  `6d9b35c3c`, 04/12):
  `daaa0c9b1e85ed78d43c8ca847565c57db14bfee2ba94e0813ac97fb448411c4`.
  The prepared file: `/mnt/project-files/ci-patches/meh-4210-pr-checks.yml`.
  If `pr-checks.yml` moves before this is committed, re-make the file and the
  hash; don't restore this one.
